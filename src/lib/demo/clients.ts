import {
	clone,
	create,
	type DescMethodUnary,
	type DescService,
	type MessageShape,
} from "@bufbuild/protobuf";
import { type Client, Code, ConnectError } from "@connectrpc/connect";
import { DateSchema, type Date as ProtoDate } from "@/gen/google/type/date_pb";
import {
	type Account,
	AccountGroupSchema,
	AccountSchema,
} from "@/gen/nagomi/v1/account_pb";
import {
	AccountService,
	AddAccountAliasResponseSchema,
	CreateAccountGroupResponseSchema,
	CreateAccountResponseSchema,
	DeleteAccountGroupResponseSchema,
	DeleteAccountResponseSchema,
	FindAccountByAliasResponseSchema,
	ListAccountGroupsResponseSchema,
	ListAccountsResponseSchema,
	MergeAccountsResponseSchema,
	RemoveAccountAliasResponseSchema,
	SetAccountAliasesResponseSchema,
	SetAccountsGroupResponseSchema,
	UpdateAccountGroupResponseSchema,
	UpdateAccountResponseSchema,
} from "@/gen/nagomi/v1/account_services_pb";
import { CategorySchema } from "@/gen/nagomi/v1/category_pb";
import {
	CategoryService,
	CreateCategoryResponseSchema,
	DeleteCategoryResponseSchema,
	ListCategoriesResponseSchema,
	UpdateCategoryResponseSchema,
} from "@/gen/nagomi/v1/category_services_pb";
import {
	ConnectionSchema,
	ConnectionsService,
	CreateConnectionResponseSchema,
	DeleteConnectionResponseSchema,
	ListConnectionsResponseSchema,
	SetSyncIntervalResponseSchema,
	TriggerSyncResponseSchema,
} from "@/gen/nagomi/v1/connection_services_pb";
import {
	DashboardService,
	GetCategorySpendingComparisonResponseSchema,
	GetCurrenciesResponseSchema,
	GetDashboardSummaryResponseSchema,
	GetExchangeRatesResponseSchema,
	GetFinancialSummaryResponseSchema,
	GetNetWorthHistoryResponseSchema,
} from "@/gen/nagomi/v1/dashboard_services_pb";
import {
	EmailOutcome,
	EmailService,
	ListRecentEmailsResponseSchema,
	ReceivedEmailSchema,
} from "@/gen/nagomi/v1/email_services_pb";
import {
	AccountType,
	Granularity,
	PeriodType,
	TransactionDirection,
	TransferMethod,
	TransferStatus,
} from "@/gen/nagomi/v1/enums_pb";
import {
	GetPlanResponseSchema,
	MoveTargetResponseSchema,
	PlanService,
	SetTargetsResponseSchema,
} from "@/gen/nagomi/v1/plan_services_pb";
import { ReceiptSchema, ReceiptStatus } from "@/gen/nagomi/v1/receipt_pb";
import {
	DeleteReceiptResponseSchema,
	GetReceiptResponseSchema,
	ListReceiptsResponseSchema,
	ReceiptService,
	RetryParseReceiptResponseSchema,
	UpdateReceiptResponseSchema,
	UploadReceiptResponseSchema,
} from "@/gen/nagomi/v1/receipt_services_pb";
import { RuleSchema } from "@/gen/nagomi/v1/rule_pb";
import {
	CreateRuleResponseSchema,
	DeleteRuleResponseSchema,
	ListRulesResponseSchema,
	RuleService,
	SuggestRulesResponseSchema,
	UpdateRuleResponseSchema,
} from "@/gen/nagomi/v1/rule_services_pb";
import {
	type ParsedStatementLine,
	ParsedStatementLineSchema,
} from "@/gen/nagomi/v1/statement_parser_pb";
import {
	type Statement,
	StatementCoveragePeriodSchema,
	StatementCoverageStatus,
	StatementSchema,
	StatementStatus,
} from "@/gen/nagomi/v1/statement_pb";
import {
	CommitStatementImportResponseSchema,
	DeleteStatementResponseSchema,
	GetStatementCoverageResponseSchema,
	GetStatementResponseSchema,
	ListStatementAlertsResponseSchema,
	ListStatementsResponseSchema,
	PlanStatementImportResponseSchema,
	PreviewStatementImportResponseSchema,
	ReparseStatementResponseSchema,
	StatementService,
} from "@/gen/nagomi/v1/statement_services_pb";
import {
	type Transaction,
	TransactionSchema,
	TransferSchema,
} from "@/gen/nagomi/v1/transaction_pb";
import {
	CreateTransactionResponseSchema,
	DeleteTransactionResponseSchema,
	ForgiveTransactionResponseSchema,
	GetFriendBalancesResponseSchema,
	LinkTransferResponseSchema,
	ListTransactionsResponseSchema,
	ListTransferSuggestionsResponseSchema,
	SplitTransactionResponseSchema,
	TransactionService,
	UnlinkTransferResponseSchema,
	UpdateTransactionResponseSchema,
} from "@/gen/nagomi/v1/transaction_services_pb";
import { generateRandomCategoryColor } from "@/lib/color-utils";
import { planCoverage, utcDay } from "./coverage";
import {
	addTransfer,
	categoryBySlug,
	cents,
	DEMO_HOLD,
	DEMO_TIPPED_CENTS,
	DEMO_USER,
	db,
	demoPdf,
	fromPdate,
	money,
	nextId,
	pdate,
	statementFiles,
	statementLinks,
	syncBalances,
	ts,
	tsDate,
} from "./data";
import {
	applyReconciliation,
	reconcileAccount,
	reconciliationToPb,
	signedCents,
} from "./reconcile";
import { applyRules, suggestRules } from "./rules";

const { DIRECTION_INCOMING: IN, DIRECTION_OUTGOING: OUT } =
	TransactionDirection;

// only the rpcs the api layer calls are implemented; anything else rejects loudly.
// requests are normalized through the method's input schema so handlers see full messages.
type Impl<T extends DescService> = {
	[P in keyof T["method"]]?: T["method"][P] extends DescMethodUnary<
		infer I,
		infer O
	>
		? (req: MessageShape<I>) => Promise<MessageShape<O>>
		: never;
};
function fake<T extends DescService>(svc: T, impl: Impl<T>): Client<T> {
	return new Proxy({} as Client<T>, {
		get: (_, k) => {
			const fn = (impl as Record<string | symbol, unknown>)[k] as
				| ((r: unknown) => Promise<unknown>)
				| undefined;
			const m = (svc.method as Record<string, DescMethodUnary>)[String(k)];
			if (!fn || !m)
				return () =>
					Promise.reject(new Error(`demo: ${String(k)} not implemented`));
			// Network responses are snapshots, not references to mutable server data.
			return async (req: unknown) =>
				clone(m.output, (await fn(create(m.input, req as never))) as never);
		},
	});
}

const now = () => ts(new Date());
const tsDay = (t?: { seconds: bigint }) => {
	const d = new Date(secs(t) * 1000);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
};
const secs = (t?: { seconds: bigint }) => Number(t?.seconds ?? BigInt(0));
const account = (id: bigint) => db.accounts.find((a) => a.id === id);
const category = (id?: bigint) => db.categories.find((c) => c.id === id);
// a category and its children, like core's slug-prefix cascade
const categoryTree = (slug: string) =>
	db.categories.filter((c) => c.slug === slug || c.slug.startsWith(`${slug}.`));
const ensureParentCategories = (slug: string) => {
	const parts = slug.split(".");
	for (let i = 1; i < parts.length; i++) {
		const parent = parts.slice(0, i).join(".");
		if (!categoryBySlug(parent))
			db.categories.push(
				create(CategorySchema, {
					id: nextId(),
					slug: parent,
					color: generateRandomCategoryColor(),
				}),
			);
	}
};
const byDateDesc = (a: Transaction, b: Transaction) =>
	secs(b.txDate) - secs(a.txDate) || Number(b.id - a.id);

// hydrate joined fields the way core does on read
function linkedTransfer(id: bigint) {
	return db.transfers.find(
		(x) =>
			x.status === TransferStatus.LINKED && (x.outId === id || x.inId === id),
	);
}

// core fills in the other side and, in one currency, what was lost on the way
function transferView(t: Transaction) {
	const link = linkedTransfer(t.id);
	if (!link) return undefined;
	const other = db.transactions.find(
		(x) => x.id === (link.outId === t.id ? link.inId : link.outId),
	);
	if (!other) return undefined;
	const out = link.outId === t.id ? t : other;
	const into = link.outId === t.id ? other : t;
	const cur = out.txAmount?.currencyCode;
	const lost = cents(out.txAmount) - cents(into.txAmount);
	return create(TransferSchema, {
		id: link.id,
		counterpartId: other.id,
		counterpartAccountId: other.accountId,
		counterpartAmount: other.txAmount,
		counterpartDate: other.txDate,
		counterpartDescription: other.description || other.merchant,
		method: link.method,
		fee:
			cur === into.txAmount?.currencyCode && lost > 0
				? money(lost, cur)
				: undefined,
	});
}

// core's transaction_report view: a linked transfer only counts what was
// lost or gained on the way, and nothing across currencies
function reportCents(t: Transaction) {
	const link = linkedTransfer(t.id);
	if (!link) return cents(t.txAmount);
	const other = db.transactions.find(
		(x) => x.id === (link.outId === t.id ? link.inId : link.outId),
	);
	if (other?.txAmount?.currencyCode !== t.txAmount?.currencyCode) return 0;
	return Math.max(cents(t.txAmount) - cents(other?.txAmount), 0);
}

function view(t: Transaction): Transaction {
	const v = clone(TransactionSchema, t);
	const acc = account(t.accountId);
	v.category = category(t.categoryId);
	v.transfer = transferView(t);
	v.accountName = acc?.friendlyName ?? acc?.name;
	v.splits =
		t.splitFromId === undefined
			? db.transactions
					.filter((s) => s.splitFromId === t.id)
					.map((s) => clone(TransactionSchema, s))
			: [];
	return v;
}

function removeTransactions(ids: bigint[]) {
	const gone = new Set(ids.map(String));
	const touched = new Set<bigint>();
	db.transactions = db.transactions.filter((t) => {
		const drop =
			gone.has(String(t.id)) ||
			(t.splitFromId !== undefined && gone.has(String(t.splitFromId)));
		if (drop) {
			touched.add(t.accountId);
			statementLinks.delete(t.id);
		}
		return !drop;
	});
	// core's transfers rows cascade with their transactions
	const left = new Set(db.transactions.map((t) => String(t.id)));
	db.transfers = db.transfers.filter(
		(x) => left.has(String(x.outId)) && left.has(String(x.inId)),
	);
	for (const id of touched) syncBalances(id);
	return touched.size;
}

// like core: names are trimmed and unique per user
function groupName(raw: string, id?: bigint) {
	const name = raw.trim();
	if (!name)
		throw new ConnectError("group name is required", Code.InvalidArgument);
	if (db.accountGroups.some((g) => g.name === name && g.id !== id))
		throw new ConnectError(
			"a group with that name already exists",
			Code.AlreadyExists,
		);
	return name;
}

// like core: a group left without accounts goes away
function moveToGroup(accountIds: bigint[], groupId?: bigint) {
	for (const a of db.accounts)
		if (accountIds.includes(a.id)) a.groupId = groupId;
	db.accountGroups = db.accountGroups.filter((g) =>
		db.accounts.some((a) => a.groupId === g.id),
	);
}

export const accountClient = fake(AccountService, {
	async listAccountGroups() {
		return create(ListAccountGroupsResponseSchema, {
			groups: db.accountGroups,
		});
	},
	async createAccountGroup(req) {
		const group = create(AccountGroupSchema, {
			id: nextId(),
			name: groupName(req.name),
			color: req.color ?? "#3b82f6",
			createdAt: now(),
			updatedAt: now(),
		});
		db.accountGroups.push(group);
		if (req.accountIds.length) moveToGroup(req.accountIds, group.id);
		return create(CreateAccountGroupResponseSchema, { group });
	},
	async updateAccountGroup(req) {
		const g = db.accountGroups.find((x) => x.id === req.id);
		if (!g) throw new ConnectError("group not found", Code.NotFound);
		if (req.name !== undefined) g.name = groupName(req.name, g.id);
		if (req.color !== undefined) g.color = req.color;
		g.updatedAt = now();
		return create(UpdateAccountGroupResponseSchema, {});
	},
	async deleteAccountGroup(req) {
		for (const a of db.accounts)
			if (a.groupId === req.id) a.groupId = undefined;
		db.accountGroups = db.accountGroups.filter((g) => g.id !== req.id);
		return create(DeleteAccountGroupResponseSchema, {});
	},
	async setAccountsGroup(req) {
		moveToGroup(req.accountIds, req.groupId);
		return create(SetAccountsGroupResponseSchema, {});
	},
	async listAccounts() {
		return create(ListAccountsResponseSchema, { accounts: db.accounts });
	},
	async createAccount(req) {
		const a = create(AccountSchema, {
			id: nextId(),
			ownerId: DEMO_USER.id,
			name: req.name,
			bank: req.bank,
			type: req.type,
			friendlyName: req.friendlyName,
			mainCurrency: req.mainCurrency || "CAD",
			color: req.color ?? "#3b82f6",
			statementDriven: req.statementDriven,
			anchorBalance: money(cents(req.anchorBalance), req.mainCurrency || "CAD"),
			anchorDate: now(),
			createdAt: now(),
			updatedAt: now(),
		});
		db.accounts.push(a);
		syncBalances(a.id);
		return create(CreateAccountResponseSchema, { account: a });
	},
	async updateAccount(req) {
		const a = account(req.id);
		if (!a) throw new Error("account not found");
		for (const p of req.updateMask?.paths ?? []) {
			if (p === "name" && req.name !== undefined) a.name = req.name;
			if (p === "bank" && req.bank !== undefined) a.bank = req.bank;
			if (p === "account_type" && req.accountType !== undefined)
				a.type = req.accountType;
			if (p === "friendly_name") a.friendlyName = req.friendlyName;
			if (p === "main_currency" && req.mainCurrency)
				a.mainCurrency = req.mainCurrency;
			if (p === "color" && req.color) a.color = req.color;
			if (p === "anchor_balance" && req.anchorBalance)
				a.anchorBalance = money(cents(req.anchorBalance), a.mainCurrency);
			if (p === "anchor_date" && req.anchorDate) a.anchorDate = req.anchorDate;
			if (p === "statement_driven" && req.statementDriven !== undefined)
				a.statementDriven = req.statementDriven;
			// like core: masked and unset clears these two
			if (p === "statements_start") a.statementsStart = req.statementsStart;
			if (p === "closed_at") a.closedAt = req.closedAt;
		}
		a.updatedAt = now();
		syncBalances(a.id);
		return create(UpdateAccountResponseSchema, {});
	},
	async deleteAccount(req) {
		removeTransactions(
			db.transactions.filter((t) => t.accountId === req.id).map((t) => t.id),
		);
		db.accounts = db.accounts.filter((a) => a.id !== req.id);
		return create(DeleteAccountResponseSchema, { affectedRows: BigInt(1) });
	},
	async addAccountAlias(req) {
		const a = account(req.accountId);
		if (a && !a.aliases.includes(req.alias)) a.aliases.push(req.alias);
		return create(AddAccountAliasResponseSchema, {});
	},
	async removeAccountAlias(req) {
		const a = account(req.accountId);
		if (a) a.aliases = a.aliases.filter((x) => x !== req.alias);
		return create(RemoveAccountAliasResponseSchema, {});
	},
	async setAccountAliases(req) {
		const a = account(req.accountId);
		if (a) a.aliases = [...req.aliases];
		return create(SetAccountAliasesResponseSchema, {});
	},
	async findAccountByAlias(req) {
		return create(FindAccountByAliasResponseSchema, {
			account: db.accounts.find((a) => a.aliases.includes(req.alias)),
		});
	},
	async mergeAccounts(req) {
		let moved = BigInt(0);
		for (const t of db.transactions)
			if (t.accountId === req.secondaryAccountId) {
				t.accountId = req.primaryAccountId;
				moved++;
			}
		db.accounts = db.accounts.filter((a) => a.id !== req.secondaryAccountId);
		syncBalances(req.primaryAccountId);
		return create(MergeAccountsResponseSchema, {
			account: account(req.primaryAccountId),
			transactionsMoved: moved,
		});
	},
});

export const transactionClient = fake(TransactionService, {
	async listTransactions(r) {
		const min = r.amountMin ? cents(r.amountMin) : undefined;
		const max = r.amountMax ? cents(r.amountMax) : undefined;
		const mq = r.merchantQuery?.toLowerCase();
		const dq = r.descriptionQuery?.toLowerCase();
		const slugs = [...r.categories];
		// like core: a picked category takes its subcategories, and uncategorized is one more choice
		const inCategories = (t: (typeof db.transactions)[number]) => {
			if (!slugs.length && r.uncategorized !== true) return true;
			const slug = category(t.categoryId)?.slug;
			if (slug && slugs.some((p) => slug === p || slug.startsWith(`${p}.`)))
				return true;
			return (
				r.uncategorized === true &&
				t.categoryId === undefined &&
				!linkedTransfer(t.id)
			);
		};
		let xs = db.transactions.filter((t) => {
			const amt = cents(t.txAmount);
			const d = secs(t.txDate);
			return (
				(r.accountId === undefined || t.accountId === r.accountId) &&
				(!r.accountIds.length || r.accountIds.includes(t.accountId)) &&
				(!r.startDate || d >= secs(r.startDate)) &&
				(!r.endDate || d <= secs(r.endDate)) &&
				(min === undefined || amt >= min) &&
				(max === undefined || amt <= max) &&
				(!r.direction || t.direction === r.direction) &&
				(!mq || (t.merchant ?? "").toLowerCase().includes(mq)) &&
				(!dq || (t.description ?? "").toLowerCase().includes(dq)) &&
				(!r.currency || t.txAmount?.currencyCode === r.currency) &&
				inCategories(t)
			);
		});
		xs.sort(byDateDesc);
		const totalCount = BigInt(xs.length);
		if (r.cursor?.date && r.cursor.id !== undefined) {
			const cd = secs(r.cursor.date);
			const ci = r.cursor.id;
			xs = xs.filter(
				(t) => secs(t.txDate) < cd || (secs(t.txDate) === cd && t.id < ci),
			);
		}
		const limit = r.limit || 50;
		const page = xs.slice(0, limit);
		const last = page[page.length - 1];
		return create(ListTransactionsResponseSchema, {
			transactions: page.map(view),
			totalCount,
			nextCursor:
				xs.length > limit && last
					? { date: last.txDate, id: last.id }
					: undefined,
		});
	},
	async createTransaction(r) {
		const made: Transaction[] = [];
		for (const i of r.transactions) {
			const acc = account(i.accountId);
			const t = create(TransactionSchema, {
				id: nextId(),
				accountId: i.accountId,
				txDate: i.txDate,
				txAmount: money(
					cents(i.txAmount),
					i.txAmount?.currencyCode || acc?.mainCurrency,
				),
				direction: i.direction,
				description: i.description,
				merchant: i.merchant,
				userNotes: i.userNotes,
				categoryId: i.categoryId,
				foreignAmount: i.foreignAmount,
				exchangeRate: i.exchangeRate,
				splitFromId: i.splitFromId,
				externalId: i.externalId,
				categoryManuallySet: i.categoryId !== undefined,
				merchantManuallySet: !!i.merchant,
				createdAt: now(),
				updatedAt: now(),
			});
			db.transactions.push(t);
			made.push(t);
		}
		for (const id of new Set(made.map((t) => t.accountId))) syncBalances(id);
		return create(CreateTransactionResponseSchema, {
			transactions: made.map(view),
			createdCount: made.length,
		});
	},
	async updateTransaction(r) {
		const t = db.transactions.find((x) => x.id === r.id);
		if (!t) throw new Error("transaction not found");
		const before = t.accountId;
		for (const p of r.updateMask?.paths ?? []) {
			if (p === "account_id" && r.accountId !== undefined)
				t.accountId = r.accountId;
			if (p === "tx_date" && r.txDate) t.txDate = r.txDate;
			if (p === "tx_amount" && r.txAmount)
				t.txAmount = money(
					cents(r.txAmount),
					r.txAmount.currencyCode || t.txAmount?.currencyCode,
				);
			if (p === "direction" && r.direction) t.direction = r.direction;
			if (p === "description" && r.description !== undefined)
				t.description = r.description;
			if (p === "merchant" && r.merchant !== undefined) {
				t.merchant = r.merchant;
				t.merchantManuallySet = true;
			}
			if (p === "user_notes" && r.userNotes !== undefined)
				t.userNotes = r.userNotes;
			if (p === "category_id") {
				t.categoryId = r.categoryId;
				t.categoryManuallySet = true;
			}
		}
		t.updatedAt = now();
		syncBalances(before);
		if (t.accountId !== before) syncBalances(t.accountId);
		return create(UpdateTransactionResponseSchema, {});
	},
	async deleteTransaction(req) {
		const n = removeTransactions(req.ids);
		return create(DeleteTransactionResponseSchema, { affectedRows: BigInt(n) });
	},
	async splitTransaction(r) {
		const src = db.transactions.find((t) => t.id === r.sourceTransactionId);
		if (!src) throw new Error("transaction not found");
		removeTransactions(
			db.transactions.filter((t) => t.splitFromId === src.id).map((t) => t.id),
		);
		const made = r.splits.map((s) => {
			const t = create(TransactionSchema, {
				id: nextId(),
				accountId: s.friendAccountId,
				txDate: src.txDate,
				txAmount: money(cents(s.amount), src.txAmount?.currencyCode),
				direction: IN,
				description: src.description,
				merchant: src.merchant,
				categoryId: src.categoryId,
				splitFromId: src.id,
				createdAt: now(),
				updatedAt: now(),
			});
			db.transactions.push(t);
			return t;
		});
		for (const id of new Set(made.map((t) => t.accountId))) syncBalances(id);
		return create(SplitTransactionResponseSchema, {
			createdSplits: made.map(view),
		});
	},
	async forgiveTransaction(req) {
		const t = db.transactions.find((x) => x.id === req.transactionId);
		if (t) {
			t.forgiven = !!req.forgiven;
			syncBalances(t.accountId);
		}
		return create(ForgiveTransactionResponseSchema, {});
	},
	async linkTransfer(r) {
		const out = db.transactions.find((t) => t.id === r.outgoingId);
		const into = db.transactions.find((t) => t.id === r.incomingId);
		if (!out || !into)
			throw new ConnectError("transaction not found", Code.NotFound);
		if (out.direction !== OUT || into.direction !== IN)
			throw new ConnectError(
				"a transfer goes from an outgoing to an incoming transaction",
				Code.InvalidArgument,
			);
		if (out.accountId === into.accountId)
			throw new ConnectError(
				"both sides are on the same account",
				Code.InvalidArgument,
			);
		if (linkedTransfer(out.id) || linkedTransfer(into.id))
			throw new ConnectError(
				"a side is already part of a transfer; unlink it first",
				Code.InvalidArgument,
			);
		db.transfers = db.transfers.filter(
			(x) =>
				!(
					x.status === TransferStatus.SUGGESTED &&
					[out.id, into.id].some((id) => x.outId === id || x.inId === id)
				) && !(x.outId === out.id && x.inId === into.id),
		);
		addTransfer(out, into, TransferStatus.LINKED, TransferMethod.MANUAL);
		return create(LinkTransferResponseSchema, {});
	},
	async unlinkTransfer(r) {
		const a = r.transactionId;
		const b = r.counterpartId;
		const hits = db.transfers.filter((x) =>
			b === undefined
				? x.status === TransferStatus.LINKED && (x.outId === a || x.inId === a)
				: x.status !== TransferStatus.REJECTED &&
					((x.outId === a && x.inId === b) || (x.outId === b && x.inId === a)),
		);
		if (!hits.length)
			throw new ConnectError(
				`transaction ${a} isn't part of a transfer`,
				Code.InvalidArgument,
			);
		for (const x of hits) x.status = TransferStatus.REJECTED;
		return create(UnlinkTransferResponseSchema, {});
	},
	async listTransferSuggestions() {
		const byId = (id: bigint) => db.transactions.find((t) => t.id === id);
		return create(ListTransferSuggestionsResponseSchema, {
			suggestions: db.transfers
				.filter((x) => x.status === TransferStatus.SUGGESTED)
				.flatMap((x) => {
					const out = byId(x.outId);
					const into = byId(x.inId);
					return out && into
						? [{ outgoing: view(out), incoming: view(into) }]
						: [];
				}),
		});
	},
	async getFriendBalances() {
		return create(GetFriendBalancesResponseSchema, {
			balances: db.accounts
				.filter((a) => a.type === AccountType.ACCOUNT_FRIEND)
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((a) => ({
					accountId: a.id,
					friendName: a.name,
					balance: a.balance,
				})),
		});
	},
});

export const categoryClient = fake(CategoryService, {
	async listCategories() {
		return create(ListCategoriesResponseSchema, {
			categories: db.categories,
			totalCount: BigInt(db.categories.length),
		});
	},
	async createCategory(req) {
		if (categoryBySlug(req.slug))
			throw new ConnectError("duplicate key", Code.AlreadyExists);
		ensureParentCategories(req.slug);
		const c = create(CategorySchema, {
			id: nextId(),
			slug: req.slug,
			color: req.color,
		});
		db.categories.push(c);
		return create(CreateCategoryResponseSchema, { category: c });
	},
	async updateCategory(r) {
		const c = category(r.id);
		if (!c) throw new ConnectError("category not found", Code.NotFound);
		const paths = r.updateMask?.paths ?? [];
		const old = c.slug;
		const slug = r.slug;
		if (paths.includes("slug") && slug && slug !== old) {
			if (slug.startsWith(`${old}.`))
				throw new ConnectError(
					`can't move ${old} under itself`,
					Code.InvalidArgument,
				);
			const tree = categoryTree(old);
			const renamed = (s: string) => slug + s.slice(old.length);
			if (
				tree.some((t) => {
					const clash = categoryBySlug(renamed(t.slug));
					return clash && !tree.includes(clash);
				})
			)
				throw new ConnectError("duplicate key", Code.AlreadyExists);
			for (const t of tree) t.slug = renamed(t.slug);
			ensureParentCategories(slug);
		}
		if (paths.includes("color") && r.color) c.color = r.color;
		return create(UpdateCategoryResponseSchema, {});
	},
	async deleteCategory(req) {
		const c = category(req.id);
		if (!c) throw new ConnectError("category not found", Code.NotFound);
		const ids = new Set(categoryTree(c.slug).map((t) => t.id));
		db.categories = db.categories.filter((t) => !ids.has(t.id));
		db.rules = db.rules.filter((r) => !r.categoryId || !ids.has(r.categoryId));
		for (const t of db.transactions)
			if (t.categoryId && ids.has(t.categoryId)) t.categoryId = undefined;
		return create(DeleteCategoryResponseSchema, {
			affectedRows: BigInt(ids.size),
		});
	},
});

const monthOf = (d?: ProtoDate) => {
	if (!d?.year || d.month < 1 || d.month > 12)
		throw new ConnectError("month is required", Code.InvalidArgument);
	return `${d.year}-${String(d.month).padStart(2, "0")}`;
};

function planned(month: string) {
	const targets = new Map<bigint, { cents: number; moved: number }>();
	for (const c of db.categories) {
		const row = db.targets
			.filter((t) => t.categoryId === c.id && t.fromMonth <= month)
			.sort((a, b) => b.fromMonth.localeCompare(a.fromMonth))[0];
		if (row?.cents === undefined || row.cents === null) continue;
		const moved =
			db.targetMoves.find((m) => m.categoryId === c.id && m.month === month)
				?.cents ?? 0;
		targets.set(c.id, { cents: row.cents + moved, moved });
	}
	return targets;
}

export const planClient = fake(PlanService, {
	async getPlan(r) {
		return create(GetPlanResponseSchema, {
			targets: [...planned(monthOf(r.month))].map(([categoryId, t]) => ({
				categoryId,
				target: money(t.cents),
				moved: money(t.moved),
			})),
		});
	},
	async setTargets(r) {
		const month = monthOf(r.month);
		for (const t of r.targets) {
			if (!category(t.categoryId))
				throw new ConnectError("category not found", Code.NotFound);
			if (cents(t.amount) < 0)
				throw new ConnectError(
					"a target can't be negative",
					Code.InvalidArgument,
				);
		}
		for (const { categoryId, amount } of r.targets) {
			db.targets = db.targets.filter(
				(t) => t.categoryId !== categoryId || t.fromMonth !== month,
			);
			db.targets.push({
				categoryId,
				fromMonth: month,
				cents: amount ? cents(amount) : null,
			});
			db.targetMoves = db.targetMoves.filter(
				(m) => m.categoryId !== categoryId || m.month !== month,
			);
		}
		return create(SetTargetsResponseSchema, {});
	},
	async moveTarget(r) {
		const month = monthOf(r.month);
		const targets = planned(month);
		const from = targets.get(r.fromCategoryId);
		const amount = cents(r.amount);
		if (r.fromCategoryId === r.toCategoryId)
			throw new ConnectError(
				"can't move a target to itself",
				Code.InvalidArgument,
			);
		if (!from || !targets.has(r.toCategoryId))
			throw new ConnectError(
				"both categories need a target",
				Code.InvalidArgument,
			);
		if (amount <= 0 || amount > from.cents)
			throw new ConnectError(
				"the target is smaller than that",
				Code.InvalidArgument,
			);
		for (const [categoryId, by] of [
			[r.fromCategoryId, -amount],
			[r.toCategoryId, amount],
		] as const) {
			const row = db.targetMoves.find(
				(m) => m.categoryId === categoryId && m.month === month,
			);
			if (row) row.cents += by;
			else db.targetMoves.push({ categoryId, month, cents: by });
		}
		return create(MoveTargetResponseSchema, {});
	},
});

export const ruleClient = fake(RuleService, {
	async listRules() {
		return create(ListRulesResponseSchema, {
			rules: [...db.rules].sort((a, b) => a.priorityOrder - b.priorityOrder),
		});
	},
	async createRule(req) {
		const r = create(RuleSchema, {
			ruleId: crypto.randomUUID(),
			userId: DEMO_USER.id,
			ruleName: req.ruleName,
			categoryId: req.categoryId,
			merchant: req.merchant,
			conditions: req.conditions,
			isActive: true,
			priorityOrder: req.priorityOrder ?? db.rules.length + 1,
			ruleSource: "user_created",
			createdAt: now(),
			updatedAt: now(),
		});
		db.rules.push(r);
		if (req.applyToExisting) applyRules(db.transactions, db.rules);
		return create(CreateRuleResponseSchema, { rule: r });
	},
	async updateRule(r) {
		const rule = db.rules.find((x) => x.ruleId === r.ruleId);
		if (!rule) throw new Error("rule not found");
		for (const p of r.updateMask?.paths ?? []) {
			if (p === "rule_name" && r.ruleName !== undefined)
				rule.ruleName = r.ruleName;
			if (p === "category_id") rule.categoryId = r.categoryId;
			if (p === "merchant") rule.merchant = r.merchant;
			if (p === "conditions" && r.conditions) rule.conditions = r.conditions;
			if (p === "is_active" && r.isActive !== undefined)
				rule.isActive = r.isActive;
			if (p === "priority_order" && r.priorityOrder !== undefined)
				rule.priorityOrder = r.priorityOrder;
		}
		rule.updatedAt = now();
		if (r.applyToExisting) applyRules(db.transactions, db.rules);
		return create(UpdateRuleResponseSchema, {});
	},
	async deleteRule(req) {
		db.rules = db.rules.filter((r) => r.ruleId !== req.ruleId);
		return create(DeleteRuleResponseSchema, { affectedRows: BigInt(1) });
	},
	async suggestRules(req) {
		const owned = db.transactions.filter(
			(t) => account(t.accountId)?.type !== AccountType.ACCOUNT_FRIEND,
		);
		const uncategorized = owned.filter(
			(t) => t.categoryId === undefined && !linkedTransfer(t.id),
		);
		return create(SuggestRulesResponseSchema, {
			suggestions: suggestRules(
				uncategorized,
				owned.filter((t) => t.categoryId !== undefined),
				req.limit,
			),
			uncategorizedCount: BigInt(uncategorized.length),
		});
	},
});

// dashboard aggregates, computed over the in-memory store

const SPENDABLE = (t: Transaction) =>
	t.direction === OUT &&
	account(t.accountId)?.type !== AccountType.ACCOUNT_FRIEND &&
	category(t.categoryId)?.slug !== "transfers" &&
	reportCents(t) > 0;

function periodBounds(type: PeriodType, custom?: { s?: Date; e?: Date }) {
	const end = new Date();
	end.setHours(23, 59, 59, 999);
	const day = (n: number) => {
		const d = new Date(end);
		d.setDate(d.getDate() - n);
		d.setHours(0, 0, 0, 0);
		return d;
	};
	const month = (n: number) => {
		const d = new Date(end);
		d.setMonth(d.getMonth() - n);
		d.setHours(0, 0, 0, 0);
		return d;
	};
	const span = (cs: Date, ps: Date, cl: string, pl: string) => ({
		cs,
		ce: end,
		ps,
		pe: new Date(cs.getTime() - 1),
		cl,
		pl,
	});
	switch (type) {
		case PeriodType.PERIOD_TYPE_7_DAYS:
			return span(day(6), day(13), "Last 7 Days", "Previous 7 Days");
		case PeriodType.PERIOD_TYPE_90_DAYS:
			return span(day(89), day(179), "Last 90 Days", "Previous 90 Days");
		case PeriodType.PERIOD_TYPE_3_MONTHS:
			return span(month(3), month(6), "Last 3 Months", "Previous 3 Months");
		case PeriodType.PERIOD_TYPE_6_MONTHS:
			return span(month(6), month(12), "Last 6 Months", "Previous 6 Months");
		case PeriodType.PERIOD_TYPE_1_YEAR:
			return span(month(12), month(24), "Last Year", "Previous Year");
		case PeriodType.PERIOD_TYPE_ALL_TIME:
			return span(month(12), month(24), "All Time", "Previous Period");
		case PeriodType.PERIOD_TYPE_CUSTOM: {
			const cs = custom?.s ?? day(29);
			const ce = custom?.e ?? end;
			ce.setHours(23, 59, 59, 999);
			const len = ce.getTime() - cs.getTime();
			const ps = new Date(cs.getTime() - len - 1);
			const fmt = (d: Date) =>
				d.toLocaleDateString("en-US", {
					month: "short",
					day: "numeric",
					year: "numeric",
				});
			return {
				cs,
				ce,
				ps,
				pe: new Date(cs.getTime() - 1),
				cl: `${fmt(cs)} - ${fmt(ce)}`,
				pl: `${fmt(ps)} - ${fmt(new Date(cs.getTime() - 1))}`,
			};
		}
		default:
			return span(day(29), day(59), "Last 30 Days", "Previous 30 Days");
	}
}

// Fixed illustrative rates keep the demo deterministic; live uses core's FX provider.
const cad: Record<string, number> = {
	CAD: 1,
	USD: 1.36,
	EUR: 1.5,
	GBP: 1.75,
	JPY: 0.009,
	MXN: 0.075,
};

export const dashboardClient = fake(DashboardService, {
	async getExchangeRates(r) {
		if (!cad[r.reportingCurrency])
			throw new Error("Unsupported reporting currency");
		const rates: Record<string, number> = {};
		for (const code of r.currencies) {
			// core omits currencies its FX provider doesn't support
			if (cad[code]) rates[code] = cad[code] / cad[r.reportingCurrency];
		}
		return create(GetExchangeRatesResponseSchema, {
			reportingCurrency: r.reportingCurrency,
			rates,
		});
	},
	async getFinancialSummary() {
		let pos = 0;
		let neg = 0;
		for (const a of db.accounts) {
			if (a.type === AccountType.ACCOUNT_FRIEND) continue;
			const b = cents(a.balance);
			if (b > 0) pos += b;
			else neg += -b;
		}
		return create(GetFinancialSummaryResponseSchema, {
			totalBalance: money(pos),
			totalDebt: money(neg),
			netBalance: money(pos - neg),
		});
	},
	async getDashboardSummary(r) {
		const s = r.startDate ? fromPdate(r.startDate).getTime() / 1000 : -Infinity;
		const e = r.endDate
			? fromPdate(r.endDate).getTime() / 1000 + 86400
			: Infinity;
		const cutoff = Date.now() / 1000 - 30 * 86400;
		const real = db.accounts.filter(
			(a) => a.type !== AccountType.ACCOUNT_FRIEND,
		);
		const ids = new Set(real.map((a) => a.id));
		const txs = db.transactions.filter(
			(t) => ids.has(t.accountId) && secs(t.txDate) >= s && secs(t.txDate) <= e,
		);
		return create(GetDashboardSummaryResponseSchema, {
			summary: {
				totalAccounts: BigInt(real.length),
				totalTransactions: BigInt(txs.length),
				totalIncome: money(
					txs
						.filter((t) => t.direction === IN)
						.reduce((n, t) => n + reportCents(t), 0),
				),
				totalExpenses: money(
					txs
						.filter((t) => t.direction === OUT)
						.reduce((n, t) => n + reportCents(t), 0),
				),
				transactionsLast30Days: BigInt(
					txs.filter((t) => secs(t.txDate) >= cutoff).length,
				),
				uncategorizedTransactions: BigInt(
					txs.filter((t) => t.categoryId === undefined && !linkedTransfer(t.id))
						.length,
				),
			},
		});
	},
	async getCategorySpendingComparison(r) {
		const p = periodBounds(r.periodType, {
			s: r.customStartDate && fromPdate(r.customStartDate),
			e: r.customEndDate && fromPdate(r.customEndDate),
		});
		const inRange = (t: Transaction, a: Date, b: Date) => {
			const d = secs(t.txDate) * 1000;
			return d >= a.getTime() && d <= b.getTime();
		};
		const spend = (pred: (t: Transaction) => boolean, a: Date, b: Date) => {
			const xs = db.transactions.filter(
				(t) => SPENDABLE(t) && pred(t) && inRange(t, a, b),
			);
			return {
				amount: money(xs.reduce((n, t) => n + reportCents(t), 0)),
				transactionCount: BigInt(xs.length),
			};
		};
		const cmp = (pred: (t: Transaction) => boolean, categoryId?: bigint) => ({
			categoryId,
			currentPeriod: spend(pred, p.cs, p.ce),
			previousPeriod: spend(pred, p.ps, p.pe),
		});
		const cats = db.categories
			.map((c) => ({
				category: c,
				spending: cmp((t) => t.categoryId === c.id, c.id),
			}))
			.filter(
				(x) =>
					x.spending.currentPeriod.transactionCount ||
					x.spending.previousPeriod.transactionCount,
			)
			.sort(
				(a, b) =>
					cents(b.spending.currentPeriod.amount) -
					cents(a.spending.currentPeriod.amount),
			);
		const unc = cmp((t) => t.categoryId === undefined);
		return create(GetCategorySpendingComparisonResponseSchema, {
			currentPeriod: {
				startDate: pdate(p.cs),
				endDate: pdate(p.ce),
				label: p.cl,
			},
			previousPeriod: {
				startDate: pdate(p.ps),
				endDate: pdate(p.pe),
				label: p.pl,
			},
			categories: cats,
			uncategorized:
				unc.currentPeriod.transactionCount ||
				unc.previousPeriod.transactionCount
					? unc
					: undefined,
			totals: {
				currentPeriodTotal: money(
					cats.reduce((n, c) => n + cents(c.spending.currentPeriod.amount), 0) +
						cents(unc.currentPeriod.amount),
				),
				previousPeriodTotal: money(
					cats.reduce(
						(n, c) => n + cents(c.spending.previousPeriod.amount),
						0,
					) + cents(unc.previousPeriod.amount),
				),
			},
		});
	},
	async getNetWorthHistory(r) {
		if (!r.startDate || !r.endDate)
			return create(GetNetWorthHistoryResponseSchema, {});
		const step = (d: Date) => {
			const x = new Date(d);
			if (r.granularity === Granularity.MONTH) x.setMonth(x.getMonth() + 1);
			else
				x.setDate(x.getDate() + (r.granularity === Granularity.WEEK ? 7 : 1));
			return x;
		};
		const real = db.accounts.filter(
			(a) => a.type !== AccountType.ACCOUNT_FRIEND,
		);
		const sorted = [...db.transactions].sort((a, b) => -byDateDesc(a, b));
		const end = fromPdate(r.endDate);
		end.setHours(23, 59, 59, 999);
		const dataPoints = [];
		// like core: nothing before the first transaction
		const earliest = tsDate(
			sorted.find((t) => real.some((a) => a.id === t.accountId))?.txDate,
		);
		earliest.setHours(0, 0, 0, 0);
		const from = fromPdate(r.startDate);
		for (let d = from < earliest ? earliest : from; d <= end; d = step(d)) {
			const cut =
				secs({ seconds: BigInt(Math.floor(d.getTime() / 1000)) }) + 86399;
			let nw = 0;
			for (const a of real) {
				const mine = sorted.filter((t) => t.accountId === a.id);
				const last = mine.findLast((t) => secs(t.txDate) <= cut);
				// like core: the opening balance counts before the first transaction
				const opening = mine[0]
					? cents(mine[0].balanceAfter) -
						(mine[0].direction === IN ? 1 : -1) * cents(mine[0].txAmount)
					: cents(a.anchorBalance);
				nw +=
					(last ? cents(last.balanceAfter) : opening) *
					(cad[a.mainCurrency] ?? 0);
			}
			dataPoints.push({ date: pdate(d), netWorth: money(Math.round(nw)) });
		}
		return create(GetNetWorthHistoryResponseSchema, { dataPoints });
	},
	async getCurrencies() {
		return create(GetCurrenciesResponseSchema, {
			currencies: [
				{ code: "CAD", name: "Canadian Dollar" },
				{ code: "USD", name: "US Dollar" },
				{ code: "EUR", name: "Euro" },
				{ code: "GBP", name: "Pound Sterling" },
				{ code: "JPY", name: "Japanese Yen" },
				{ code: "MXN", name: "Mexican Peso" },
			],
		});
	},
});

export const receiptClient = fake(ReceiptService, {
	async listReceipts(r) {
		const q = r.query?.toLowerCase();
		const s = r.startDate && fromPdate(r.startDate);
		const e = r.endDate && fromPdate(r.endDate);
		const xs = db.receipts
			.filter((x) => {
				const d = x.bestDate && fromPdate(x.bestDate);
				const total = cents(x.total);
				return (
					(!r.status || x.status === r.status) &&
					(!r.unlinkedOnly || x.transactionId === undefined) &&
					(!s || (d && d >= s)) &&
					(!e || (d && d <= e)) &&
					(!q || (x.merchant ?? "").toLowerCase().includes(q)) &&
					(r.minTotalCents === undefined || BigInt(total) >= r.minTotalCents) &&
					(r.maxTotalCents === undefined || BigInt(total) <= r.maxTotalCents) &&
					(!r.currency || x.currency === r.currency)
				);
			})
			.sort((a, b) => secs(b.createdAt) - secs(a.createdAt));
		const off = r.offset ?? 0;
		return create(ListReceiptsResponseSchema, {
			receipts: xs.slice(off, off + (r.limit || 50)),
			totalCount: BigInt(xs.length),
		});
	},
	async getReceipt(req) {
		const x = db.receipts.find((r) => r.id === req.id);
		if (!x) throw new Error("receipt not found");
		const total = cents(x.total);
		const linkCandidates =
			x.status === ReceiptStatus.PARSED && x.transactionId === undefined
				? db.transactions
						.filter(
							(t) =>
								t.direction === OUT &&
								t.receiptId === undefined &&
								Math.abs(cents(t.txAmount) - total) <= 500,
						)
						.map((t) => {
							const a = account(t.accountId);
							const days = x.bestDate
								? Math.round(
										(tsDay(t.txDate) - fromPdate(x.bestDate).getTime()) /
											86400e3,
									)
								: 0;
							return {
								transactionId: t.id,
								merchant: t.merchant ?? "",
								amount: t.txAmount,
								txDate: t.txDate,
								accountId: t.accountId,
								accountName: a?.friendlyName ?? a?.name ?? "",
								dateDiffDays: Math.abs(days),
								amountDiffCents: BigInt(Math.abs(cents(t.txAmount) - total)),
							};
						})
						.sort(
							(a, b) =>
								a.dateDiffDays - b.dateDiffDays ||
								Number(a.amountDiffCents - b.amountDiffCents),
						)
						.slice(0, 5)
				: [];
		return create(GetReceiptResponseSchema, {
			receipt: x,
			linkCandidates,
			imageData: new Uint8Array(),
		});
	},
	async uploadReceipt(req) {
		const x = create(ReceiptSchema, {
			id: nextId(),
			userId: DEMO_USER.id,
			imagePath: `receipts/${DEMO_USER.id}/${nextId()}.${req.contentType.split("/")[1] || "jpg"}`,
			status: ReceiptStatus.PENDING,
			createdAt: now(),
			updatedAt: now(),
			source: "web",
		});
		db.receipts.unshift(x);
		return create(UploadReceiptResponseSchema, { receipt: x });
	},
	async updateReceipt(r) {
		const x = db.receipts.find((y) => y.id === r.id);
		if (!x) throw new Error("receipt not found");
		if (r.transactionId !== undefined) {
			const t = db.transactions.find((y) => y.id === r.transactionId);
			x.transactionId = r.transactionId;
			x.transactionMerchant = t?.merchant;
			x.transactionAmount = t?.txAmount;
			x.status = ReceiptStatus.LINKED;
			if (t) t.receiptId = x.id;
		}
		x.updatedAt = now();
		return create(UpdateReceiptResponseSchema, { receipt: x });
	},
	async deleteReceipt(req) {
		db.receipts = db.receipts.filter((x) => x.id !== req.id);
		for (const t of db.transactions)
			if (t.receiptId === req.id) t.receiptId = undefined;
		return create(DeleteReceiptResponseSchema, {});
	},
	async retryParseReceipt(req) {
		const x = db.receipts.find((y) => y.id === req.id);
		if (x) {
			x.status = ReceiptStatus.PENDING;
			x.updatedAt = now();
		}
		return create(RetryParseReceiptResponseSchema, { receipt: x });
	},
});

export const connectionsClient = fake(ConnectionsService, {
	async listConnections() {
		return create(ListConnectionsResponseSchema, {
			connections: db.connections,
		});
	},
	async createConnection(req) {
		const c = create(ConnectionSchema, {
			id: nextId(),
			provider: req.provider,
			status: "active",
			createdAt: now(),
			syncIntervalMinutes: req.syncIntervalMinutes,
		});
		db.connections.push(c);
		return create(CreateConnectionResponseSchema, { id: c.id });
	},
	async deleteConnection(req) {
		db.connections = db.connections.filter((c) => c.id !== req.id);
		return create(DeleteConnectionResponseSchema, {});
	},
	async triggerSync(req) {
		const c = db.connections.find((x) => x.id === req.id);
		if (c) {
			c.status = "active";
			c.nextRunAt = now();
			setTimeout(() => {
				c.lastSynced = now();
				c.nextRunAt = c.syncIntervalMinutes
					? {
							...now(),
							seconds: now().seconds + BigInt(c.syncIntervalMinutes * 60),
						}
					: undefined;
			}, 1500);
		}
		return create(TriggerSyncResponseSchema, {});
	},
	async setSyncInterval(req) {
		const c = db.connections.find((x) => x.id === req.id);
		if (c) {
			c.syncIntervalMinutes = req.syncIntervalMinutes;
			c.nextRunAt = req.syncIntervalMinutes
				? {
						...now(),
						seconds: now().seconds + BigInt(req.syncIntervalMinutes * 60),
					}
				: undefined;
		}
		return create(SetSyncIntervalResponseSchema, {});
	},
});

// the demo can't read pdfs, so an upload becomes a plausible statement: a file named
// like a visa statement belongs to an account the user doesn't have yet, anything else
// is the chequing account's missing month, built from that month's email transactions
// with the differences a real statement brings: a tip, a line the emails missed, and a
// cancelled hold the statement leaves out
const STATEMENT_MERCHANTS = [
	"LOBLAWS #1021",
	"PILOT COFFEE ROASTERS",
	"PRESTO FARE",
	"SHOPPERS DRUG MART",
	"UBER EATS",
	"CINEPLEX",
	"HYDRO ONE",
	"NO FRILLS",
];

async function sha256(data: Uint8Array) {
	const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}

const byDate = (a: ParsedStatementLine, b: ParsedStatementLine) =>
	fromPdate(a.date ?? pdate(new Date())).getTime() -
	fromPdate(b.date ?? pdate(new Date())).getTime();

function fakeLines(seed: string, from: Date, to: Date) {
	const days = Math.max(
		1,
		Math.round((to.getTime() - from.getTime()) / 86400e3),
	);
	return Array.from(
		{ length: 6 + (parseInt(seed.slice(0, 2), 16) % 5) },
		(_, i) => {
			const n = parseInt(seed.slice(i * 2, i * 2 + 4), 16);
			const d = new Date(from);
			d.setDate(d.getDate() + (n % days));
			return create(ParsedStatementLineSchema, {
				date: pdate(d),
				postingDate: pdate(d),
				amountCents: BigInt(500 + (n % 9000)),
				direction: OUT,
				description: STATEMENT_MERCHANTS[n % STATEMENT_MERCHANTS.length],
			});
		},
	).sort(byDate);
}

function linesFromTransactions(accountId: bigint, from: Date, to: Date) {
	const txs = db.transactions
		.filter((t) => {
			const d = tsDate(t.txDate);
			return (
				t.accountId === accountId &&
				!t.splitFromId &&
				!statementLinks.has(t.id) &&
				d >= from &&
				d < new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1)
			);
		})
		.sort(
			(a, b) => Number(a.txDate?.seconds ?? 0) - Number(b.txDate?.seconds ?? 0),
		);
	const lines = txs.map((t) =>
		create(ParsedStatementLineSchema, {
			date: pdate(tsDate(t.txDate)),
			postingDate: pdate(tsDate(t.txDate)),
			amountCents: BigInt(cents(t.txAmount)),
			direction: t.direction,
			description: t.description ?? "",
		}),
	);
	// the hotel hold the bank released: emailed, never posted
	const hold = lines.findIndex((l) => l.description === DEMO_HOLD);
	if (hold >= 0) lines.splice(hold, 1);
	// the dinner posts with the tip on top of the emailed bill
	const dinner = lines.find((l) => l.amountCents === BigInt(DEMO_TIPPED_CENTS));
	if (dinner) dinner.amountCents = BigInt(16_756);
	// a charge no email announced
	const mid = new Date(from);
	mid.setDate(mid.getDate() + 12);
	lines.push(
		create(ParsedStatementLineSchema, {
			date: pdate(mid),
			postingDate: pdate(mid),
			amountCents: BigInt(1_295),
			direction: OUT,
			description: "MONTHLY ACCOUNT FEE",
		}),
	);
	return lines.sort(byDate);
}

// the account's balance at the start of a day, from its stored running balances
function balanceBefore(accountId: bigint, day: Date) {
	const acc = account(accountId);
	const before = db.transactions
		.filter((t) => t.accountId === accountId && tsDate(t.txDate) < day)
		.sort(
			(a, b) => Number(a.txDate?.seconds ?? 0) - Number(b.txDate?.seconds ?? 0),
		)
		.at(-1);
	return before ? cents(before.balanceAfter) : cents(acc?.anchorBalance);
}

function statementAndFile(id: bigint) {
	const s = db.statements.find((x) => x.id === id);
	const file = statementFiles.get(id);
	if (!s || !file) throw new Error("statement not found");
	return { s, file };
}

function previewOf(id: bigint) {
	const { s, file } = statementAndFile(id);
	const match = db.accounts.find((a) => a.aliases.includes(s.accountNumber));
	return create(PreviewStatementImportResponseSchema, {
		statement: s,
		lines: file.lines,
		matchedAccountId: match?.id,
		reconciliation:
			match &&
			reconciliationToPb(
				reconcileAccount(file.lines, s.periodStart, s.periodEnd, match.id),
			),
	});
}

const fromUtc = (d: Date) =>
	create(DateSchema, {
		year: d.getUTCFullYear(),
		month: d.getUTCMonth() + 1,
		day: d.getUTCDate(),
	});
const toUtc = (d?: ProtoDate) =>
	d ? utcDay(d.year, d.month, d.day) : undefined;

// core's GetStatementCoverage for one account, as the demo's periods
function coverageOf(acc: Account) {
	const statements = db.statements
		.filter(
			(s) => s.accountId === acc.id && s.status === StatementStatus.IMPORTED,
		)
		.sort(
			(a, b) =>
				(toUtc(a.periodStart)?.getTime() ?? 0) -
					(toUtc(b.periodStart)?.getTime() ?? 0) || Number(a.id - b.id),
		)
		.map((s) => ({
			id: s.id,
			start: toUtc(s.periodStart) ?? new Date(0),
			end: toUtc(s.periodEnd) ?? new Date(0),
			balanceOk: s.balanceOk,
		}));
	const today = new Date();
	return planCoverage(
		statements,
		{
			statementsStart: toUtc(acc.statementsStart),
			closedAt: toUtc(acc.closedAt),
		},
		utcDay(today.getFullYear(), today.getMonth() + 1, today.getDate()),
	).map((p) =>
		create(StatementCoveragePeriodSchema, {
			start: fromUtc(p.start),
			end: fromUtc(p.end),
			status: p.status,
			statementId: p.statementId,
		}),
	);
}

const pendingOnly = (s: Statement, op: string) => {
	if (s.status !== StatementStatus.PENDING)
		throw new ConnectError(
			`StatementService.${op}: statement ${s.id} is already imported: validation failed`,
			Code.InvalidArgument,
		);
};

export const statementClient = fake(StatementService, {
	async previewStatementImport(r) {
		if (new TextDecoder().decode(r.pdfData.slice(0, 5)) !== "%PDF-")
			throw new ConnectError(
				"StatementService.Preview: not a readable pdf: validation failed",
				Code.InvalidArgument,
			);
		const hash = await sha256(r.pdfData);
		const known = db.statements.find(
			(s) => statementFiles.get(s.id)?.hash === hash,
		);
		if (known?.status === StatementStatus.IMPORTED)
			throw new ConnectError(
				"statement has already been imported",
				Code.AlreadyExists,
			);
		if (known) return previewOf(known.id);

		const today = new Date();
		const visa = /visa|credit/i.test(r.fileName);
		const chequing = db.accounts.find((a) => a.aliases.includes("5163878"));
		const from = visa
			? new Date(today.getFullYear(), today.getMonth() - 1, 12)
			: new Date(today.getFullYear(), today.getMonth() - 4, 1);
		const to = visa
			? new Date(today.getFullYear(), today.getMonth(), 11)
			: new Date(today.getFullYear(), today.getMonth() - 3, 0);
		const lines =
			visa || !chequing
				? fakeLines(hash, from, to)
				: linesFromTransactions(chequing.id, from, to);
		const opening = visa || !chequing ? 0 : balanceBefore(chequing.id, from);
		const net = lines.reduce((sum, l) => sum + Number(signedCents(l)), 0);
		const id = nextId();
		db.statements.push(
			create(StatementSchema, {
				id,
				status: StatementStatus.PENDING,
				fileName: r.fileName,
				parser: visa ? "rbc-visa" : "td-chequing",
				bank: visa ? "RBC" : "TD",
				accountType: visa
					? AccountType.ACCOUNT_CREDIT_CARD
					: AccountType.ACCOUNT_CHEQUING,
				accountNumber: visa ? "4821" : "5163878",
				periodStart: pdate(from),
				periodEnd: pdate(to),
				currency: "CAD",
				openingBalanceCents: BigInt(opening),
				closingBalanceCents: BigInt(opening + net),
				balanceOk: true,
				lineCount: lines.length,
				createdAt: now(),
			}),
		);
		statementFiles.set(id, { hash, pdf: r.pdfData, lines });
		return previewOf(id);
	},
	async planStatementImport(r) {
		const { s, file } = statementAndFile(r.statementId);
		pendingOnly(s, "Plan");
		if (!account(r.accountId)) throw new Error("account not found");
		return create(PlanStatementImportResponseSchema, {
			reconciliation: reconciliationToPb(
				reconcileAccount(file.lines, s.periodStart, s.periodEnd, r.accountId),
			),
		});
	},
	async commitStatementImport(r) {
		const { s, file } = statementAndFile(r.statementId);
		pendingOnly(s, "Commit");

		let acc =
			r.account.case === "accountId" ? account(r.account.value) : undefined;
		if (r.account.case === "newAccountName") {
			const name = r.account.value;
			if (db.accounts.some((a) => a.name === name))
				throw new ConnectError(
					`StatementService.Commit: an account named "${name}" already exists: validation failed`,
					Code.InvalidArgument,
				);
			acc = create(AccountSchema, {
				id: nextId(),
				ownerId: DEMO_USER.id,
				name,
				bank: s.bank,
				type: s.accountType,
				mainCurrency: s.currency,
				color: "#3b82f6",
				statementDriven: true,
				anchorBalance: money(0, s.currency),
				anchorDate: now(),
				createdAt: now(),
				updatedAt: now(),
			});
			db.accounts.push(acc);
		}
		if (!acc) throw new Error("account not found");
		if (!acc.statementDriven)
			throw new ConnectError(
				`StatementService.Commit: account "${acc.name}" isn't statement-driven: validation failed`,
				Code.InvalidArgument,
			);
		if (acc.mainCurrency !== s.currency)
			throw new ConnectError(
				`StatementService.Commit: statement is in ${s.currency} but account "${acc.name}" is in ${acc.mainCurrency}: validation failed`,
				Code.InvalidArgument,
			);
		if (s.accountNumber && !acc.aliases.includes(s.accountNumber))
			acc.aliases.push(s.accountNumber);

		const recon = reconcileAccount(
			file.lines,
			s.periodStart,
			s.periodEnd,
			acc.id,
		);
		const result = applyReconciliation(recon, s, removeTransactions);
		syncBalances(acc.id);

		s.status = StatementStatus.IMPORTED;
		s.accountId = acc.id;
		s.accountName = acc.friendlyName ?? acc.name;
		s.importedAt = now();
		return create(CommitStatementImportResponseSchema, {
			statement: s,
			createdCount: result.created,
			duplicateCount: result.duplicates,
			confirmedCount: result.confirmed,
			updatedCount: result.updated,
			deletedCount: result.deleted,
			keptCount: result.kept,
		});
	},
	async listStatements(r) {
		const xs = db.statements
			.filter(
				(s) =>
					(r.accountId === undefined || s.accountId === r.accountId) &&
					(r.status === undefined || s.status === r.status),
			)
			.sort(
				(a, b) =>
					fromPdate(b.periodStart ?? pdate(new Date())).getTime() -
					fromPdate(a.periodStart ?? pdate(new Date())).getTime(),
			);
		return create(ListStatementsResponseSchema, { statements: xs });
	},
	async getStatement(r) {
		const { s, file } = statementAndFile(r.id);
		return create(GetStatementResponseSchema, {
			statement: s,
			pdfData: file.pdf.length ? file.pdf : demoPdf([s.fileName]),
		});
	},
	// the demo has no parser to fix, so a re-parse keeps the stored lines and reads
	// the balances again, which mends the statement seeded as misread
	async reparseStatement(r) {
		const { s, file } = statementAndFile(r.id);
		if (s.status !== StatementStatus.IMPORTED || s.accountId === undefined)
			throw new ConnectError(
				`StatementService.Reparse: statement ${s.id} isn't imported: validation failed`,
				Code.InvalidArgument,
			);
		const opening = Number(s.openingBalanceCents ?? BigInt(0));
		const net = file.lines.reduce((sum, l) => sum + Number(signedCents(l)), 0);
		const reparsed = create(StatementSchema, {
			...s,
			closingBalanceCents: BigInt(opening + net),
			balanceOk: true,
			lineCount: file.lines.length,
		});
		const recon = reconcileAccount(
			file.lines,
			reparsed.periodStart,
			reparsed.periodEnd,
			s.accountId,
			s.id,
		);
		const reconciliation = reconciliationToPb(recon);
		if (r.apply) {
			applyReconciliation(recon, reparsed, removeTransactions);
			syncBalances(s.accountId);
			Object.assign(s, {
				closingBalanceCents: reparsed.closingBalanceCents,
				balanceOk: reparsed.balanceOk,
				lineCount: reparsed.lineCount,
			});
		}
		return create(ReparseStatementResponseSchema, {
			statement: r.apply ? s : reparsed,
			lines: file.lines,
			reconciliation,
		});
	},
	async getStatementCoverage(r) {
		const acc = account(r.accountId);
		if (!acc) throw new Error("account not found");
		if (!acc.statementDriven)
			throw new ConnectError(
				`StatementService.Coverage: account "${acc.name}" isn't statement-driven: validation failed`,
				Code.InvalidArgument,
			);
		return create(GetStatementCoverageResponseSchema, {
			periods: coverageOf(acc),
		});
	},
	async listStatementAlerts() {
		const accounts = db.accounts
			.filter((a) => a.statementDriven)
			.sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id));
		return create(ListStatementAlertsResponseSchema, {
			alerts: accounts.flatMap((acc) =>
				coverageOf(acc)
					.filter((p) => p.status !== StatementCoverageStatus.IMPORTED)
					.map((period) => ({
						accountId: acc.id,
						accountName: acc.name,
						period,
					})),
			),
		});
	},
	async deleteStatement(r) {
		const s = db.statements.find((x) => x.id === r.id);
		if (!s) throw new Error("statement not found");
		const linked = [...statementLinks]
			.filter(([, statementId]) => statementId === r.id)
			.map(([txId]) => txId);
		let deleted = 0;
		if (r.deleteTransactions) {
			deleted = linked.length;
			removeTransactions(linked);
		}
		// core: transactions.statement_id on delete set null
		for (const id of linked) statementLinks.delete(id);
		db.statements = db.statements.filter((x) => x.id !== r.id);
		statementFiles.delete(r.id);
		return create(DeleteStatementResponseSchema, {
			deletedTransactions: deleted,
		});
	},
});

// core keeps the last three emails per user; the demo starts with a forwarding
// confirmation still waiting to be clicked
const minutesAgo = (m: number) => ts(new Date(Date.now() - m * 60_000));
const recentEmails = [
	create(ReceivedEmailSchema, {
		id: nextId(),
		receivedAt: minutesAgo(2),
		from: "Gmail Team <forwarding-noreply@google.com>",
		subject:
			"(#482913570) Gmail Forwarding Confirmation - Receive Mail from demo@nagomi.app",
		outcome: EmailOutcome.UNRECOGNIZED,
		body: [
			"demo@nagomi.app has requested to automatically forward mail to your email",
			"address 00000000-0000-4000-8000-000000000001@mail.nagomi.example.",
			"",
			"Confirmation code: 482913570",
			"",
			"To allow demo@nagomi.app to automatically forward mail to your address,",
			"please click the link below to confirm the request:",
			"",
			"https://mail.google.com/mail/vf-%5BANGjdJ8demo%5D-confirm",
			"",
			"If you click the link and it appears to be broken, please copy and paste it",
			"into a new browser window.",
		].join("\n"),
	}),
	create(ReceivedEmailSchema, {
		id: nextId(),
		receivedAt: minutesAgo(95),
		from: "RBC Royal Bank <notification@rbc.com>",
		subject: "Payment Made",
		outcome: EmailOutcome.IMPORTED,
	}),
	create(ReceivedEmailSchema, {
		id: nextId(),
		receivedAt: minutesAgo(60 * 26),
		from: "RBC Royal Bank <notification@rbc.com>",
		subject: "Deposit Notice",
		outcome: EmailOutcome.FAILED,
		error: "no account number in the email",
		body: "RBC Royal Bank\n\nA deposit of $1,250.00 was made on October 5, 2026.",
	}),
];

export const emailClient = fake(EmailService, {
	async listRecentEmails() {
		return create(ListRecentEmailsResponseSchema, { emails: recentEmails });
	},
});
