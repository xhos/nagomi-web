import { create } from "@bufbuild/protobuf";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
	addDays,
	endOfMonth,
	format,
	getDaysInMonth,
	isSameMonth,
	startOfDay,
	startOfMonth,
	subDays,
	subMonths,
} from "date-fns";
import { useRef } from "react";
import { DateSchema } from "@/gen/google/type/date_pb";
import type { Money } from "@/gen/google/type/money_pb";
import type { Account } from "@/gen/nagomi/v1/account_pb";
import type { Category } from "@/gen/nagomi/v1/category_pb";
import {
	AccountType,
	Granularity,
	TransactionDirection,
} from "@/gen/nagomi/v1/enums_pb";
import type { Transaction } from "@/gen/nagomi/v1/transaction_pb";
import { dashboardApi } from "@/lib/api/dashboard";
import { transactionsApi } from "@/lib/api/transactions";
import {
	categoryColors,
	categoryLabels,
	FEES,
	isMoveSlug,
	planKeys,
	planSlices,
	type Slice,
	type Spend,
	spendingSlices,
	UNSORTED,
} from "@/lib/overview";
import { comparisonMonths } from "@/lib/overview-history";
import { collectPages } from "@/lib/pagination";
import { REPORTING_CURRENCY, reportingAmount } from "@/lib/reporting";
import { formatAmount } from "@/lib/utils/transaction";
import { useAccounts } from "./useAccounts";
import { useCategories } from "./useCategories";
import { useConnections } from "./useConnections";
import { usePlan } from "./usePlan";
import { useUnlinkedReceiptCount } from "./useReceipts";
import { useUserId } from "./useSession";
import { useStatementAlerts } from "./useStatements";
import { useUncategorizedCount } from "./useTransactionsQuery";
import { useTransferSuggestions } from "./useTransfers";

const { DIRECTION_INCOMING: IN, DIRECTION_OUTGOING: OUT } =
	TransactionDirection;
const LOOKBACK_MONTHS = 3;
const RECENT_DAYS = 30;

export interface PacePoint {
	day: number;
	// undefined after today
	spent?: number;
	// undefined without earlier months to compare with
	usual?: number;
}

export interface OverviewTx {
	id: bigint;
	date: Date;
	name: string;
	// a category key as in lib/overview
	key: string;
	label: string;
	color?: string;
	kind: "spend" | "income" | "move";
	amount: number;
	currency: string;
	// what it adds to the day's spending
	spent: number;
}

export interface Overview {
	month: Date;
	isCurrent: boolean;
	hasEarlier: boolean;
	today: Date;
	categories: Category[];
	// what each category costs in a usual month
	usual: Map<string, number>;
	plan: Slice[];
	spending: Slice[];
	planPace: PacePoint[];
	spendingPace: PacePoint[];
	netWorth: { date: Date; value: number }[];
	accountColumns: AccountColumn[];
	transactions: OverviewTx[];
	listFrom: Date;
	attention: { text: string; href: string }[];
}

export interface AccountColumn {
	label: string;
	total: number;
	// the group's total on each of the last 30 days
	series: number[];
	accounts: { account: Account; balance: number; currency: string }[];
}

const COLUMNS: [string, AccountType[]][] = [
	["cash", [AccountType.ACCOUNT_CHEQUING, AccountType.ACCOUNT_SAVINGS]],
	["cards", [AccountType.ACCOUNT_CREDIT_CARD]],
	["investments", [AccountType.ACCOUNT_INVESTMENT]],
	["other", [AccountType.ACCOUNT_OTHER, AccountType.ACCOUNT_UNSPECIFIED]],
	["friends", [AccountType.ACCOUNT_FRIEND]],
];

const txDate = (t: Transaction) =>
	new Date(Number(t.txDate?.seconds ?? BigInt(0)) * 1000);
const protoDate = (d: Date) =>
	create(DateSchema, {
		year: d.getFullYear(),
		month: d.getMonth() + 1,
		day: d.getDate(),
	});
const plural = (n: number, one: string, many = `${one}s`) =>
	`${n} ${n === 1 ? one : many}`;

// `month` is the first day of the month to look at. accounts and net worth are
// always today's
export function useOverview(month: Date) {
	const userId = useUserId();
	const last = useRef<Overview>(undefined);
	const today = startOfDay(new Date());
	const tomorrow = addDays(today, 1);
	const thisMonth = startOfMonth(today);
	const isCurrent = isSameMonth(month, today);

	const accountQuery = useAccounts();
	const { accounts } = accountQuery;
	const categoryQuery = useCategories();
	const { categoryMap, categories } = categoryQuery;
	const connectionQuery = useConnections();
	const planQuery = usePlan(month);
	const currentPlanQuery = usePlan(thisMonth);
	const receipts = useUnlinkedReceiptCount();
	const uncategorized = useUncategorizedCount();
	const transferSuggestions = useTransferSuggestions();
	const statementAlerts = useStatementAlerts();

	// one query per month, so stepping back only loads what's new. the current months
	// are always there for account balances and colours
	const lookback = (m: Date) =>
		Array.from({ length: LOOKBACK_MONTHS + 1 }, (_, i) => +subMonths(m, i));
	const needed = [...new Set([...lookback(thisMonth), ...lookback(month)])];
	// one more, so the next step back is instant
	const ahead = +subMonths(month, LOOKBACK_MONTHS + 1);
	const monthQueries = useQueries({
		queries: [...needed, ...(needed.includes(ahead) ? [] : [ahead])].map(
			(time) => {
				const m = new Date(time);
				return {
					queryKey: ["transactions", "month", userId, format(m, "yyyy-MM")],
					queryFn: async () => {
						const all = await collectPages((cursor) =>
							transactionsApi.list({
								userId: userId as string,
								limit: 500,
								startDate: m,
								endDate: addDays(endOfMonth(m), 1),
								cursor,
							}),
						);
						return all.filter((t) => isSameMonth(txDate(t), m));
					},
					enabled: !!userId,
					staleTime: 60 * 1000,
				};
			},
		),
	});
	const txQueries = monthQueries.slice(0, needed.length);
	// core starts the history at the first transaction, however early it's asked for
	const earliestQuery = useQuery({
		queryKey: ["transactions", "earliest", userId, today.toISOString()],
		queryFn: async () => {
			const { dataPoints } = await dashboardApi.getNetWorthHistory({
				userId: userId as string,
				startDate: protoDate(new Date(2000, 0, 1)),
				endDate: protoDate(today),
				granularity: Granularity.MONTH,
			});
			const first = dataPoints[0]?.date;
			return first ? new Date(first.year, first.month - 1, first.day) : null;
		},
		enabled: !!userId,
	});
	// weekly over a year, landing on today. under "transactions" so that anything
	// that changes a transaction refreshes it too
	const historyQuery = useQuery({
		queryKey: ["transactions", "net-worth", userId, today.toISOString()],
		queryFn: () =>
			dashboardApi.getNetWorthHistory({
				userId: userId as string,
				startDate: protoDate(subDays(today, 364)),
				endDate: protoDate(today),
				granularity: Granularity.WEEK,
			}),
		enabled: !!userId,
	});

	const txs = txQueries.flatMap((q) => q.data ?? []);
	const txLoading = txQueries.some((q) => q.isLoading);
	const currencyOf = (m: Money | undefined, fallback = REPORTING_CURRENCY) =>
		m?.currencyCode || fallback;
	const currencies = [
		...new Set([
			...accounts.map((a) => currencyOf(a.balance, a.mainCurrency)),
			...txs.map((t) => currencyOf(t.txAmount)),
		]),
	].sort();
	const ratesQuery = useQuery({
		queryKey: ["reporting-rates", userId, currencies],
		queryFn: () => dashboardApi.getExchangeRates(currencies),
		enabled: !!userId && !accountQuery.isLoading && !txLoading,
		staleTime: 60 * 60 * 1000,
	});

	const queries = [
		accountQuery,
		categoryQuery,
		connectionQuery,
		planQuery,
		currentPlanQuery,
		receipts,
		uncategorized,
		transferSuggestions,
		statementAlerts,
		...txQueries,
		earliestQuery,
		historyQuery,
		ratesQuery,
	];
	const error = queries.find((q) => q.error)?.error;
	const isLoading = ratesQuery.isPending || queries.some((q) => q.isLoading);
	// while another month loads, the one before it stays on screen
	if (isLoading || error) return { error, data: last.current };

	const rates = ratesQuery.data ?? {};
	// currencies the exchange api can't price are left out of every total
	const unpriced = currencies.filter(
		(c) => c !== REPORTING_CURRENCY && !(c in rates),
	);
	const converted = (m: Money | undefined) =>
		unpriced.includes(currencyOf(m)) ? 0 : reportingAmount(m, rates);

	const real = new Set(
		accounts
			.filter((a) => a.type !== AccountType.ACCOUNT_FRIEND)
			.map((a) => a.id),
	);
	const slugOf = (t: Transaction) =>
		t.category?.slug ?? categoryMap.get(t.categoryId?.toString() ?? "")?.slug;
	// a linked transfer only counts the fee its outgoing side lost on the way
	const counted = (t: Transaction) =>
		!t.transfer ? t.txAmount : t.direction === OUT ? t.transfer.fee : undefined;
	const isMove = (t: Transaction) =>
		isMoveSlug(slugOf(t)) || (!!t.transfer && !counted(t));

	const spending: Spend[] = txs
		.filter(
			(t) =>
				t.direction === OUT &&
				real.has(t.accountId) &&
				!isMove(t) &&
				txDate(t) < tomorrow,
		)
		.map((t) => ({
			date: txDate(t),
			key: t.transfer ? FEES : (t.categoryId?.toString() ?? UNSORTED),
			amount: converted(counted(t)),
		}));
	const inMonth = spending.filter((s) => isSameMonth(s.date, month));
	const prior = comparisonMonths(
		month,
		LOOKBACK_MONTHS,
		earliestQuery.data ? [earliestQuery.data] : [],
	);

	const targetsOf = (plan: typeof planQuery.data) =>
		(plan ?? []).map((t) => ({
			categoryId: t.categoryId,
			amount: formatAmount(t.target),
			moved: formatAmount(t.moved),
		}));
	const targets = targetsOf(planQuery.data);
	const labels = categoryLabels(categories);
	// from today's plan and months, so a category looks the same in every month
	const colors = categoryColors(
		categories,
		targetsOf(currentPlanQuery.data),
		spending.filter((s) => s.date >= subMonths(thisMonth, LOOKBACK_MONTHS)),
	);

	// what each category costs in a usual month
	const usual = new Map<string, number>();
	for (const s of spending)
		if (prior.some((m) => isSameMonth(s.date, m)))
			usual.set(s.key, (usual.get(s.key) ?? 0) + s.amount / prior.length);

	const daysInMonth = getDaysInMonth(month);
	const paceOf = (items: Spend[]): PacePoint[] => {
		const byDay = (m: Date, day: number) =>
			items
				.filter((s) => isSameMonth(s.date, m) && s.date.getDate() <= day)
				.reduce((n, s) => n + s.amount, 0);
		return Array.from({ length: daysInMonth }, (_, i) => {
			const day = i + 1;
			// the last day stands for the whole month, however long the others were
			const cut = day === daysInMonth ? 31 : day;
			return {
				day,
				spent:
					!isCurrent || day <= today.getDate() ? byDay(month, day) : undefined,
				usual: prior.length
					? prior.reduce((n, m) => n + byDay(m, cut), 0) / prior.length
					: undefined,
			};
		});
	};
	const inPlan = planKeys(categories, targets);

	const transactions: OverviewTx[] = txs
		.filter((t) => {
			const date = txDate(t);
			if (!real.has(t.accountId) || date >= tomorrow) return false;
			// one row per linked transfer, at the side the money left
			if (t.transfer && t.direction === IN) return false;
			return (
				isSameMonth(date, month) ||
				(isCurrent && date >= subDays(today, RECENT_DAYS - 1))
			);
		})
		.sort((a, b) => +txDate(b) - +txDate(a) || Number(b.id - a.id))
		.map((t) => {
			const kind = isMove(t) || t.transfer ? "move" : t.direction === IN;
			const key = t.transfer ? FEES : (t.categoryId?.toString() ?? UNSORTED);
			return {
				id: t.id,
				date: txDate(t),
				name: t.merchant || t.description || "no description",
				key,
				label: t.transfer ? "transfer" : (labels.get(key) ?? UNSORTED),
				color: colors.get(key),
				kind: kind === "move" ? kind : kind ? "income" : "spend",
				amount: formatAmount(t.txAmount),
				currency: currencyOf(t.txAmount),
				spent: t.direction === OUT && !isMove(t) ? converted(counted(t)) : 0,
			};
		});

	// balances on each of the last 30 days, walked back from today's
	const series = (account: Account) => {
		const currency = currencyOf(account.balance, account.mainCurrency);
		const rate = currency === REPORTING_CURRENCY ? 1 : (rates[currency] ?? 0);
		const mine = txs.filter((t) => t.accountId === account.id && !t.forgiven);
		const balance = formatAmount(account.balance);
		return Array.from({ length: RECENT_DAYS }, (_, i) => {
			const cut = addDays(today, i - RECENT_DAYS + 2);
			const after = mine
				.filter((t) => txDate(t) >= cut)
				.reduce(
					(n, t) =>
						n + (t.direction === IN ? 1 : -1) * formatAmount(t.txAmount),
					0,
				);
			return (balance - after) * rate;
		});
	};
	const recentlyUsed = new Set(
		txs
			.filter((t) => txDate(t) >= subDays(today, RECENT_DAYS))
			.map((t) => t.accountId),
	);
	const accountColumns: AccountColumn[] = COLUMNS.flatMap(([label, types]) => {
		const group = accounts.filter((a) => types.includes(a.type));
		// empty accounts nobody used lately stay on the accounts page
		const shown = group.filter(
			(a) => formatAmount(a.balance) !== 0 || recentlyUsed.has(a.id),
		);
		if (!shown.length) return [];
		const all = shown.map(series);
		return {
			label,
			total: shown.reduce((n, a) => n + converted(a.balance), 0),
			series: all[0].map((_, day) => all.reduce((n, s) => n + s[day], 0)),
			accounts: shown.map((account) => ({
				account,
				balance: formatAmount(account.balance),
				currency: currencyOf(account.balance, account.mainCurrency),
			})),
		};
	});

	const netWorthNow = accounts
		.filter((a) => real.has(a.id))
		.reduce((n, a) => n + converted(a.balance), 0);
	const netWorth = (historyQuery.data?.dataPoints ?? [])
		.map((p) => ({
			date: new Date(
				p.date?.year ?? 0,
				(p.date?.month ?? 1) - 1,
				p.date?.day ?? 1,
			),
			value: formatAmount(p.netWorth),
		}))
		.filter((p) => p.date < today);
	netWorth.push({ date: today, value: netWorthNow });

	const toSort = uncategorized.data ?? 0;
	const toMatch = receipts.data ?? 0;
	const toConfirm = transferSuggestions.data?.length ?? 0;
	const statements = statementAlerts.data?.length ?? 0;
	const attention: { text: string; href: string }[] = [];
	if (toSort)
		attention.push({
			text: `${toSort} to sort`,
			href: "/transactions?uncategorized=1",
		});
	if (toMatch)
		attention.push({
			text: `${plural(toMatch, "receipt")} to match`,
			href: "/receipts",
		});
	if (toConfirm)
		attention.push({
			text: `${plural(toConfirm, "transfer")} to confirm`,
			href: "/transactions",
		});
	if (statements)
		attention.push({
			text: `${plural(statements, "statement")} to check`,
			href: "/accounts",
		});
	for (const c of connectionQuery.connections) {
		const overdue =
			c.nextRunAt &&
			Date.now() - Number(c.nextRunAt.seconds) * 1000 > 60 * 60 * 1000;
		if (c.status !== "active" || overdue)
			attention.push({
				text: `${c.provider} isn't syncing`,
				href: "/settings",
			});
	}
	if (unpriced.length)
		attention.push({
			text: `no rate for ${unpriced.join(", ")}`,
			href: "/accounts",
		});

	const data: Overview = {
		month,
		isCurrent,
		hasEarlier: !!earliestQuery.data && earliestQuery.data < month,
		today,
		categories,
		usual,
		plan: planSlices(categories, targets, inMonth, colors),
		spending: spendingSlices(categories, inMonth, colors),
		planPace: paceOf(spending.filter((s) => inPlan.has(s.key))),
		spendingPace: paceOf(spending),
		netWorth,
		accountColumns,
		transactions,
		listFrom: isCurrent ? subDays(today, RECENT_DAYS - 1) : month,
		attention,
	};
	last.current = data;
	return { error, data };
}
