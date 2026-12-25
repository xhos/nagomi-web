"use client";

import { format } from "date-fns";
import { useState } from "react";
import type { Overview } from "@/hooks/useOverview";
import { foldSmall, type Slice } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { PlanEditor } from "./plan-editor";
import { isOver, Ring, sliceNote } from "./ring";

function Switch<T extends string>({
	options,
	value,
	onChange,
	className,
}: {
	options: [T, string][];
	value: T | undefined;
	onChange: (value: T) => void;
	className?: string;
}) {
	return (
		<div className={cn("flex gap-4", className)}>
			{options.map(([key, label]) => (
				<button
					key={key}
					type="button"
					aria-pressed={key === value}
					onClick={() => onChange(key)}
					className={cn(
						"rounded-sm outline-offset-4 transition-colors hover:text-foreground",
						key === value ? "text-foreground" : "text-muted-foreground",
					)}
				>
					{label}
				</button>
			))}
		</div>
	);
}

type View = "ring" | "list" | "edit";

export function Plan({
	data,
	all,
	onAllChange,
	selected,
	onSelect,
}: {
	data: Overview;
	all: boolean;
	onAllChange: (all: boolean) => void;
	selected?: Slice;
	onSelect: (slice?: Slice) => void;
}) {
	const [view, setView] = useState<View>("ring");
	const month = format(data.month, "MMMM").toLowerCase();
	const slices = all ? data.spending : data.plan;
	// targets are set from the current month on; earlier ones are history
	const editing =
		data.isCurrent && !all && (view === "edit" || !data.plan.length);
	const show = (next: View) => {
		// the ring folds small categories together, the list doesn't
		if (all || next === "edit") onSelect(undefined);
		setView(next);
	};
	const ring = all ? foldSmall(slices) : slices;

	return (
		<section className="flex min-h-0 min-w-0 flex-col fit:[grid-area:plan]">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<Switch
					options={[
						["plan", `${month} plan`],
						["all", "all spending"],
					]}
					value={all ? "all" : "plan"}
					onChange={(v) => {
						onSelect(undefined);
						if (view === "edit") setView("ring");
						onAllChange(v === "all");
					}}
					className="text-[16px] font-medium"
				/>
				{(all || data.plan.length > 0) && (
					<Switch<View>
						options={[
							["ring", "ring"],
							["list", "list"],
							...(all || !data.isCurrent
								? []
								: [["edit", "edit"] as [View, string]]),
						]}
						value={view === "edit" && !editing ? "ring" : view}
						onChange={show}
						className="text-[14px]"
					/>
				)}
			</div>
			<div className="mt-3 min-h-0 flex-1 fit:mt-0">
				{editing ? (
					<PlanEditor data={data} onDone={() => setView("ring")} />
				) : !slices.length ? (
					<p className="pt-3 text-muted-foreground">
						{all
							? `Nothing spent in ${month}${data.isCurrent ? " yet" : ""}.`
							: `No targets were set in ${month}.`}
					</p>
				) : view === "list" ? (
					<List slices={slices} selected={selected?.key} onSelect={onSelect} />
				) : (
					<Ring
						slices={ring}
						selected={selected?.key}
						onSelect={(key) => onSelect(ring.find((s) => s.key === key))}
						label={all ? `Spending in ${month}` : `Plan for ${month}`}
					/>
				)}
			</div>
		</section>
	);
}

function List({
	slices,
	selected,
	onSelect,
}: {
	slices: Slice[];
	selected?: string;
	onSelect: (slice?: Slice) => void;
}) {
	const size = (s: Slice) => Math.max(s.target ?? 0, s.spent);
	const widest = Math.max(...slices.map(size), 1);
	const width = (v: number) => ({ width: `${(v / widest) * 100}%` });
	const bar =
		"absolute inset-y-0 left-0 rounded-full transition-[width] duration-400";
	const rows = [...slices].sort(
		(a, b) => (b.target ?? b.spent) - (a.target ?? a.spent),
	);
	return (
		<div className="overview-scroll py-2 fit:flex fit:h-full fit:flex-col fit:overflow-y-auto fit:pr-3">
			<div className="fit:my-auto">
				{rows.map((s) => {
					const on = s.key === selected;
					return (
						<button
							key={s.key}
							type="button"
							aria-pressed={on}
							onClick={() => onSelect(on ? undefined : s)}
							className="grid w-full grid-cols-[104px_minmax(0,1fr)_84px] items-center gap-3 rounded-sm py-3 text-left -outline-offset-2 sm:grid-cols-[132px_minmax(0,1fr)_84px] sm:gap-[18px] fit:py-[clamp(4px,1dvh,14px)]"
						>
							<span className={cn("truncate", on && "font-medium text-accent")}>
								{s.label}
							</span>
							<span className="relative h-3.5">
								{s.target !== undefined && (
									<span
										className={cn(bar, "bg-muted")}
										style={width(s.target)}
									/>
								)}
								{isOver(s) && (
									<span
										className={cn(bar, "bg-foreground")}
										style={width(s.spent)}
									/>
								)}
								<span
									className={bar}
									style={{
										...width(Math.min(s.spent, s.target ?? s.spent)),
										background: s.color,
									}}
								/>
							</span>
							<span className="text-right text-muted-foreground tabular-nums">
								{sliceNote(s)}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}
