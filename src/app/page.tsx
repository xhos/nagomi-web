"use client";

import {
	addMonths,
	format,
	isSameMonth,
	startOfMonth,
	subMonths,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Accounts } from "@/components/overview/accounts";
import { Graph } from "@/components/overview/graph";
import { Plan } from "@/components/overview/plan";
import { Transactions } from "@/components/overview/transactions";
import { Skeleton } from "@/components/ui/skeleton";
import { type Overview, useOverview } from "@/hooks/useOverview";
import { useSession } from "@/hooks/useSession";
import type { Slice } from "@/lib/overview";
import { foldSmall } from "@/lib/overview";

// one screen on a desktop ("fit"), a scrolling column anywhere smaller
const GRID =
	"flex flex-col gap-12 fit:grid fit:min-h-0 fit:flex-1 fit:gap-x-[clamp(48px,5vw,96px)] fit:gap-y-[clamp(20px,4.2vh,52px)] fit:[grid-template:'graph_plan'_minmax(0,1fr)_'accounts_transactions'_clamp(222px,34dvh,440px)/minmax(0,1.4fr)_minmax(0,1fr)]";

export default function OverviewPage() {
	const router = useRouter();
	const { data: session, isLoading: sessionLoading } = useSession();
	const [month, setMonth] = useState(() => startOfMonth(new Date()));
	const { data, error } = useOverview(month);

	useEffect(() => {
		if (!sessionLoading && !session?.data?.user) router.push("/login");
	}, [sessionLoading, session, router]);

	return (
		<div className="mx-auto flex min-h-0 w-full max-w-[1760px] flex-1 flex-col px-5 pt-7 pb-10 text-[15px] sm:px-10 fit:pt-[clamp(18px,3.4vh,40px)] fit:pb-5">
			<h1 className="sr-only">Overview</h1>
			{error ? (
				<p className="text-destructive">
					Couldn't load the overview: {String(error)}
				</p>
			) : data ? (
				<Loaded data={data} month={month} onMonthChange={setMonth} />
			) : (
				<Loading />
			)}
		</div>
	);
}

function Loaded({
	data,
	month,
	onMonthChange,
}: {
	data: Overview;
	// the month asked for; data follows once it has loaded
	month: Date;
	onMonthChange: (month: Date) => void;
}) {
	// until someone picks a side: the plan if there is one
	const [side, setSide] = useState<"plan" | "all">();
	const all = side ? side === "all" : !data.plan.length;
	const [key, setKey] = useState<string>();
	const slices = all
		? [...data.spending, ...foldSmall(data.spending)]
		: data.plan;
	const selected: Slice | undefined = slices.find((s) => s.key === key);

	return (
		<div className={GRID}>
			<section className="flex min-h-0 min-w-0 flex-col fit:[grid-area:graph]">
				<Graph data={data} all={all || !data.plan.length}>
					<MonthNav data={data} month={month} onChange={onMonthChange} />
				</Graph>
			</section>
			<Plan
				data={data}
				all={all}
				onAllChange={(v) => setSide(v ? "all" : "plan")}
				selected={selected}
				onSelect={(s) => setKey(s?.key)}
			/>
			<Accounts columns={data.accountColumns} />
			<Transactions
				data={data}
				all={all}
				selected={selected}
				onClose={() => setKey(undefined)}
			/>
		</div>
	);
}

function MonthNav({
	data,
	month,
	onChange,
}: {
	data: Overview;
	month: Date;
	onChange: (month: Date) => void;
}) {
	const thisYear = month.getFullYear() === data.today.getFullYear();
	const arrow =
		"grid size-8 place-items-center rounded-full outline-offset-0 hover:bg-muted disabled:pointer-events-none disabled:opacity-30";
	return (
		<div className="-mx-2 -my-1 flex shrink-0 items-center self-start">
			<button
				type="button"
				aria-label="Previous month"
				className={arrow}
				// waits for the month on its way, which also tells if there is an earlier one
				disabled={+data.month !== +month || !data.hasEarlier}
				onClick={() => onChange(subMonths(month, 1))}
			>
				<ChevronLeft className="size-4" />
			</button>
			<span aria-live="polite" className="min-w-24 text-center">
				{format(month, thisYear ? "MMMM" : "MMMM yyyy").toLowerCase()}
			</span>
			<button
				type="button"
				aria-label="Next month"
				className={arrow}
				disabled={isSameMonth(month, data.today)}
				onClick={() => onChange(addMonths(month, 1))}
			>
				<ChevronRight className="size-4" />
			</button>
		</div>
	);
}

function Loading() {
	return (
		<div className={GRID} aria-busy>
			<div className="flex flex-col gap-4 fit:[grid-area:graph]">
				<Skeleton className="h-[86px] w-80 max-w-full" />
				<Skeleton className="h-[210px] w-full fit:h-auto fit:flex-1" />
			</div>
			<div className="grid place-items-center fit:[grid-area:plan]">
				<Skeleton className="size-64 rounded-full" />
			</div>
			<Skeleton className="order-1 h-48 w-full fit:order-none fit:h-auto fit:[grid-area:accounts]" />
			<Skeleton className="h-48 w-full fit:h-auto fit:[grid-area:transactions]" />
		</div>
	);
}
