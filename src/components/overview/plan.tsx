"use client";

import { format } from "date-fns";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/forms";
import type { Overview } from "@/hooks/useOverview";
import { useSetTargets } from "@/hooks/usePlan";
import { canHaveTarget, foldSmall, type Slice } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { dollars } from "./money";
import { isOver, Ring, sliceNote } from "./ring";

export const field =
	"rounded-[8px] bg-muted px-2 py-1 tabular-nums text-foreground outline-offset-2 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none";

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
					<TargetEditor data={data} onDone={() => setView("ring")} />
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

// every category that can have a target, the ones money goes to first
function TargetEditor({
	data,
	onDone,
}: {
	data: Overview;
	onDone: () => void;
}) {
	const setTargets = useSetTargets(data.month);
	const before = new Map(
		data.plan.map((s) => [s.key, String(Math.round(s.target ?? 0))]),
	);
	const [values, setValues] = useState(before);
	const usual = (key: string) => Math.round(data.usual.get(key) ?? 0);
	// what was there on opening decides the order, so rows stay put while typing
	const [rows] = useState(() =>
		data.categories
			.filter(canHaveTarget)
			.map((c) => ({ key: String(c.id), id: c.id, slug: c.slug }))
			.sort(
				(a, b) =>
					Number(before.has(b.key)) - Number(before.has(a.key)) ||
					usual(b.key) - usual(a.key) ||
					a.slug.localeCompare(b.slug),
			),
	);
	const total = [...values.values()].reduce((n, v) => n + (Number(v) || 0), 0);
	const changes = rows.flatMap((r) => {
		const now = values.get(r.key)?.trim() ?? "";
		if (now === (before.get(r.key) ?? "")) return [];
		return { categoryId: r.id, amount: now === "" ? null : Number(now) };
	});
	const valid = changes.every((c) => c.amount === null || c.amount >= 0);

	if (!rows.length)
		return (
			<p className="pt-3 text-muted-foreground">
				Create a few categories first, then give them targets here.
			</p>
		);
	return (
		<form
			className="flex flex-col fit:h-full"
			onSubmit={(e) => {
				e.preventDefault();
				if (!changes.length) return onDone();
				setTargets.mutate(changes, { onSuccess: onDone });
			}}
		>
			<p className="pt-1 pb-2 text-[14px] text-muted-foreground">
				What each should cost a month. Empty ones stay out of the plan.
			</p>
			<div className="overview-scroll max-h-[420px] min-h-0 flex-1 overflow-y-auto pr-3 fit:max-h-none">
				{rows.map((r) => (
					<label
						key={r.key}
						className="grid grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-4 py-1"
					>
						<span className="truncate">{r.slug.split(".").join(" / ")}</span>
						<span className="text-[14px] text-muted-foreground tabular-nums">
							{usual(r.key) > 0 && `usually ${dollars(usual(r.key))}`}
						</span>
						<input
							type="number"
							inputMode="numeric"
							min="0"
							step="1"
							aria-label={`${r.slug} target`}
							value={values.get(r.key) ?? ""}
							onChange={(e) => {
								const next = new Map(values);
								if (e.target.value === "") next.delete(r.key);
								else next.set(r.key, e.target.value);
								setValues(next);
							}}
							className={cn(field, "w-full text-right")}
						/>
					</label>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-2 pt-3">
				<Button
					type="submit"
					className="rounded-[8px]"
					disabled={setTargets.isPending || !valid}
				>
					{setTargets.isPending ? "Saving…" : "Save"}
				</Button>
				{before.size > 0 ? (
					<Button
						type="button"
						variant="ghost"
						className="rounded-[8px]"
						onClick={onDone}
					>
						Cancel
					</Button>
				) : (
					data.usual.size > 0 && (
						<Button
							type="button"
							variant="ghost"
							className="rounded-[8px]"
							onClick={() =>
								setValues(
									new Map(
										rows
											.filter((r) => usual(r.key) > 0)
											.map((r) => [r.key, String(usual(r.key))]),
									),
								)
							}
						>
							Fill in the usual
						</Button>
					)
				)}
				<span className="ml-auto pr-3 text-[14px] text-muted-foreground tabular-nums">
					{dollars(total)} a month
				</span>
			</div>
			{setTargets.error && <FormError>{setTargets.error.message}</FormError>}
		</form>
	);
}
