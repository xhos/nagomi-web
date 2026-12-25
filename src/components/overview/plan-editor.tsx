"use client";

import { Check, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/forms";
import type { Overview } from "@/hooks/useOverview";
import { useSetTargets } from "@/hooks/usePlan";
import { canHaveTarget, topSlug, UNSORTED } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { field } from "./field";
import { dollars } from "./money";

interface Item {
	key: string;
	name: string;
	usual: number;
}

interface Group {
	name: string;
	usual: number;
	// the main category itself; covers everything in it
	whole?: Item;
	parts: Item[];
}

const step = (amount: number) => (amount < 100 ? 5 : amount < 500 ? 10 : 50);
// a number someone would pick themselves: $649 a month starts at $650
const round = (amount: number) => {
	const by = amount < 100 ? 5 : 10;
	return amount > 0 ? Math.max(5, Math.round(amount / by) * by) : 0;
};

function groupsOf(data: Overview): Group[] {
	const groups = new Map<string, Group>();
	for (const c of data.categories.filter(canHaveTarget)) {
		const top = topSlug(c.slug);
		const group = groups.get(top) ?? { name: top, usual: 0, parts: [] };
		groups.set(top, group);
		const usual = data.usual.get(String(c.id)) ?? 0;
		group.usual += usual;
		const item = { key: String(c.id), usual };
		if (c.slug === top) group.whole = { ...item, name: top };
		else
			group.parts.push({
				...item,
				name: c.slug.slice(top.length + 1).replaceAll(".", " / "),
			});
	}
	for (const g of groups.values())
		g.parts.sort((a, b) => b.usual - a.usual || a.name.localeCompare(b.name));
	return [...groups.values()].sort(
		(a, b) => b.usual - a.usual || a.name.localeCompare(b.name),
	);
}

const clean = (name: string) => name.replaceAll("-", " ");

// pick the main categories worth watching; the rest stay out of the plan
export function PlanEditor({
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
	// a picked category is in here, even while its amount is empty
	const [values, setValues] = useState(before);
	const groups = groupsOf(data);
	const [split, setSplit] = useState(
		() =>
			new Set(
				groups
					.filter((g) => !g.whole || g.parts.some((p) => before.has(p.key)))
					.map((g) => g.name),
			),
	);

	const change = (edit: (next: Map<string, string>) => void) => {
		const next = new Map(values);
		edit(next);
		setValues(next);
	};
	const start = (usual: number) => String(round(usual) || "");
	const toggle = (item: Item, usual: number) =>
		change((next) => {
			if (!next.delete(item.key)) next.set(item.key, start(usual));
		});
	const toggleSplit = (group: Group) => {
		const next = new Set(split);
		if (next.delete(group.name)) {
			// back to one amount: what the parts added up to
			change((v) => {
				const picked = [group.whole, ...group.parts].filter(
					(p) => p && v.has(p.key),
				) as Item[];
				const sum = picked.reduce((n, p) => n + Number(v.get(p.key)), 0);
				for (const p of picked) v.delete(p.key);
				if (group.whole && picked.length)
					v.set(group.whole.key, String(sum || ""));
			});
		} else {
			next.add(group.name);
			change((v) => {
				if (!group.whole || !v.delete(group.whole.key)) return;
				for (const p of group.parts)
					if (p.usual > 0) v.set(p.key, start(p.usual));
			});
		}
		setSplit(next);
	};

	const amounts = [...values.values()];
	const total = amounts.reduce((n, v) => n + Number(v), 0);
	const valid = amounts.every((v) => v.trim() !== "" && Number(v) >= 0);
	const changes = [...new Set([...before.keys(), ...values.keys()])].flatMap(
		(key) => {
			const now = values.get(key);
			if (now === before.get(key)) return [];
			return {
				categoryId: BigInt(key),
				amount: now === undefined ? null : Number(now),
			};
		},
	);
	const unsorted = data.usual.get(UNSORTED) ?? 0;

	const row = (item: Item, usual: number, name: string, after?: Group) => (
		<Row
			key={item.key}
			name={name}
			usual={usual}
			value={values.get(item.key)}
			onToggle={() => toggle(item, usual)}
			onChange={(v) => change((next) => next.set(item.key, v))}
			onSplit={
				after && after.parts.length > 1 && values.has(item.key)
					? () => toggleSplit(after)
					: undefined
			}
		/>
	);

	if (!groups.length)
		return (
			<p className="pt-3 text-muted-foreground">
				Create a few categories first, then you can plan them here.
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
			<p className="max-w-[60ch] pt-1.5 pb-3 text-[14px] text-muted-foreground">
				Pick what to keep in check and the most you'd like to spend on it a
				month. The ring then shows what's left.
			</p>
			<div className="overview-scroll max-h-[460px] min-h-0 flex-1 overflow-y-auto pr-3 fit:max-h-none">
				{groups.map((g) =>
					g.whole && !split.has(g.name) ? (
						row(g.whole, g.usual, g.name, g)
					) : (
						<div key={g.name}>
							<div className="flex items-baseline justify-between gap-4 pt-2.5 pb-0.5 text-muted-foreground">
								<span>{clean(g.name)}</span>
								{g.whole && (
									<button
										type="button"
										className="rounded-sm text-[14px] hover:text-foreground"
										onClick={() => toggleSplit(g)}
									>
										one amount
									</button>
								)}
							</div>
							<div className="pl-4">
								{g.parts.map((p) => row(p, p.usual, p.name))}
								{/* both the main category and a part can have a target */}
								{g.whole &&
									(before.has(g.whole.key) || g.whole.usual > 0) &&
									row(g.whole, g.whole.usual, "everything else")}
							</div>
						</div>
					),
				)}
				{unsorted >= 1 && (
					<p className="pt-3 text-[14px] text-muted-foreground">
						Another {dollars(unsorted)} a month has no category yet, so the
						usual amounts may be too low.
					</p>
				)}
			</div>
			<div className="flex flex-wrap items-center gap-2 pt-3">
				<Button
					type="submit"
					className="rounded-[8px]"
					disabled={
						setTargets.isPending || !valid || (!before.size && !values.size)
					}
				>
					{setTargets.isPending ? "Saving…" : "Save"}
				</Button>
				{before.size > 0 && (
					<Button
						type="button"
						variant="ghost"
						className="rounded-[8px]"
						onClick={onDone}
					>
						Cancel
					</Button>
				)}
				{values.size > 0 && (
					<span className="ml-auto pr-3 text-[14px] text-muted-foreground tabular-nums">
						{dollars(total)} a month
					</span>
				)}
			</div>
			{setTargets.error && <FormError>{setTargets.error.message}</FormError>}
		</form>
	);
}

const nudge =
	"grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30";

function Row({
	name,
	usual,
	value,
	onToggle,
	onChange,
	onSplit,
}: {
	name: string;
	usual: number;
	// undefined when it isn't picked
	value?: string;
	onToggle: () => void;
	onChange: (value: string) => void;
	onSplit?: () => void;
}) {
	const on = value !== undefined;
	const amount = Number(value ?? 0);
	return (
		<div className="flex min-h-11 items-center fit:min-h-[38px] gap-3">
			<label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5">
				<input
					type="checkbox"
					checked={on}
					onChange={onToggle}
					className="peer sr-only"
				/>
				<span
					className={cn(
						"grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-muted-foreground/50 outline-offset-2 outline-ring peer-focus-visible:outline-2",
						on && "border-accent bg-accent text-accent-foreground",
					)}
				>
					{on && <Check className="size-3" strokeWidth={3} />}
				</span>
				<span className={cn("truncate", !on && "text-muted-foreground")}>
					{clean(name)}
				</span>
				<span className="shrink-0 text-[14px] text-muted-foreground tabular-nums">
					{Math.round(usual) > 0 && `usually ${dollars(usual)}`}
				</span>
			</label>
			{onSplit && (
				<button
					type="button"
					onClick={onSplit}
					className="shrink-0 rounded-sm text-[14px] text-muted-foreground hover:text-foreground"
				>
					split up
				</button>
			)}
			{on && (
				<span className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						aria-label={`Less for ${name}`}
						className={nudge}
						disabled={amount <= 0}
						onClick={() =>
							onChange(String(Math.max(0, amount - step(amount - 1))))
						}
					>
						<Minus className="size-3.5" />
					</button>
					<input
						type="number"
						inputMode="numeric"
						min="0"
						step="1"
						placeholder="$"
						aria-label={`Most to spend on ${name}`}
						value={value}
						onChange={(e) => onChange(e.target.value)}
						className={cn(field, "w-[4.6em] text-center")}
					/>
					<button
						type="button"
						aria-label={`More for ${name}`}
						className={nudge}
						onClick={() => onChange(String(amount + step(amount)))}
					>
						<Plus className="size-3.5" />
					</button>
				</span>
			)}
		</div>
	);
}
