"use client";

import { format, isSameDay, isSameMonth, subDays } from "date-fns";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { Overview, OverviewTx } from "@/hooks/useOverview";
import type { Slice } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { dollars } from "./money";
import { SliceHeader } from "./slice-header";

function dayName(date: Date, today: Date) {
	if (isSameDay(date, today)) return "today";
	if (isSameDay(date, subDays(today, 1))) return "yesterday";
	return format(date, "EEEE, MMM d").toLowerCase();
}

export function Transactions({
	data,
	all,
	selected,
	onClose,
}: {
	data: Overview;
	all: boolean;
	selected?: Slice;
	onClose: () => void;
}) {
	const list = useRef<HTMLElement>(null);
	const shown = data.transactions.filter((t) =>
		selected
			? t.spent > 0 &&
				selected.keys.includes(t.key) &&
				isSameMonth(t.date, data.month)
			: t.date >= data.listFrom,
	);
	const days: { date: Date; items: OverviewTx[] }[] = [];
	for (const t of shown) {
		const day = days[days.length - 1];
		if (day && isSameDay(day.date, t.date)) day.items.push(t);
		else days.push({ date: t.date, items: [t] });
	}

	const key = `${+data.month}-${selected?.key}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new selection starts at the top
	useEffect(() => {
		if (list.current) list.current.scrollTop = 0;
	}, [key]);

	return (
		<section className="flex min-h-0 min-w-0 flex-col fit:[grid-area:transactions]">
			{selected ? (
				<SliceHeader
					key={`${+data.month}-${selected.key}`}
					data={data}
					slice={selected}
					all={all}
					onClose={onClose}
				/>
			) : (
				<div className="flex flex-wrap items-baseline gap-x-[18px] gap-y-1 text-[14px]">
					<h2 className="mr-auto text-[16px] font-medium">
						{!data.isCurrent && `${format(data.month, "MMMM").toLowerCase()} `}
						transactions
					</h2>
					<div
						className={cn(
							"flex flex-wrap gap-x-[18px] gap-y-1",
							// more than two get a line of their own
							data.attention.length > 2 && "order-1 w-full",
						)}
					>
						{data.attention.map((a) => (
							<Link
								key={a.text}
								href={a.href}
								className="text-accent underline-offset-4 hover:underline"
							>
								{a.text}
							</Link>
						))}
					</div>
					<Link
						href="/transactions"
						aria-label="All transactions"
						className="text-muted-foreground hover:text-foreground"
					>
						see all
					</Link>
				</div>
			)}
			<section
				ref={list}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable by keyboard
				tabIndex={0}
				aria-label="Transactions"
				className="overview-scroll mt-2 h-[430px] overflow-y-auto pr-3.5 pb-10 [mask-image:linear-gradient(#000_calc(100%-48px),transparent)] fit:h-0 fit:min-h-0 fit:flex-1"
			>
				{days.map(({ date, items }) => {
					const total = items.reduce((n, t) => n + t.spent, 0);
					return (
						<div key={+date}>
							<div className="sticky top-0 flex justify-between bg-background pt-3 pb-[5px] text-[14px] text-muted-foreground">
								<span>{dayName(date, data.today)}</span>
								{total > 0 && (
									<span className="tabular-nums">{dollars(total)}</span>
								)}
							</div>
							{items.map((t) => (
								<Row key={String(t.id)} tx={t} />
							))}
						</div>
					);
				})}
				{!days.length && (
					<p className="pt-3 text-muted-foreground">
						{selected ? "Nothing spent." : "Nothing here."}
					</p>
				)}
			</section>
		</section>
	);
}

function Row({ tx }: { tx: OverviewTx }) {
	const income = tx.kind === "income";
	return (
		<Link
			href={`/transactions?search=${encodeURIComponent(tx.name)}`}
			className="group grid grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_64px] gap-4 py-1.5 -outline-offset-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_80px]"
		>
			<span className="truncate group-hover:text-accent">{tx.name}</span>
			<span className="flex min-w-0 items-center text-muted-foreground">
				<span
					className="mr-[9px] size-[9px] shrink-0 rounded-[3px] bg-bar"
					style={
						income
							? { background: "var(--accent)" }
							: tx.kind === "spend" && tx.color
								? { background: tx.color }
								: undefined
					}
				/>
				<span className="truncate">{tx.label}</span>
			</span>
			<span
				className={cn(
					"text-right tabular-nums",
					income && "text-success",
					tx.kind === "move" && "text-muted-foreground",
				)}
			>
				{income && "+"}
				{dollars(tx.amount, tx.currency)}
			</span>
		</Link>
	);
}
