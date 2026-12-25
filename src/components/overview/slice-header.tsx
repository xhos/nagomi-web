"use client";

import { format } from "date-fns";
import { useState } from "react";
import { FormError } from "@/components/ui/forms";
import type { Overview } from "@/hooks/useOverview";
import { useMoveTarget, useSetTargets } from "@/hooks/usePlan";
import type { Slice } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { field } from "./field";
import { dollars } from "./money";
import { isOver, leftOf, sliceNote } from "./ring";

const link =
	"rounded-sm font-medium text-accent underline-offset-4 outline-offset-4 hover:underline disabled:opacity-50";

// a chosen category: its target, and a way to move money in or out of it
export function SliceHeader({
	data,
	slice,
	all,
	onClose,
}: {
	data: Overview;
	slice: Slice;
	all: boolean;
	onClose: () => void;
}) {
	const setTargets = useSetTargets(data.month);
	const move = useMoveTarget(data.month);
	const [undo, setUndo] = useState<(() => void)[]>([]);
	const busy = setTargets.isPending || move.isPending;
	const error = setTargets.error ?? move.error;
	const target = Math.round(slice.target ?? 0);
	const total = data.spending.reduce((n, s) => n + s.spent, 0);

	const usual = slice.keys.reduce((n, k) => n + (data.usual.get(k) ?? 0), 0);

	const saveTarget = (amount: number) => {
		if (amount === target) return;
		const categoryId = BigInt(slice.key);
		setTargets.mutate([{ categoryId, amount }], {
			onSuccess: () =>
				// a typed target replaces this month's moves, and those can't be put back
				setUndo((u) =>
					slice.moved
						? []
						: [...u, () => setTargets.mutate([{ categoryId, amount: target }])],
				),
		});
	};
	const moveMoney = (from: bigint, to: bigint, amount: number) =>
		move.mutate(
			{ from, to, amount },
			{
				onSuccess: () =>
					setUndo((u) => [
						...u,
						() => move.mutate({ from: to, to: from, amount }),
					]),
			},
		);

	return (
		<div>
			<div className="flex items-baseline justify-between gap-4 text-muted-foreground">
				<span className="min-w-0">
					<h2 className="mr-2.5 inline text-[16px] font-medium text-foreground">
						{slice.label}
					</h2>
					{all ? (
						<span className="tabular-nums">
							{dollars(slice.spent)}, {Math.round((slice.spent / total) * 100)}%
							{usual > 0 && `, usually ${dollars(usual)}`}
						</span>
					) : !data.isCurrent ? (
						<span className="tabular-nums">
							{dollars(slice.spent)} of {dollars(target)}, {sliceNote(slice)}
						</span>
					) : (
						<span className="tabular-nums">
							{dollars(slice.spent)} of ${" "}
							<TargetInput
								key={target}
								label={slice.label}
								value={target}
								onSave={saveTarget}
							/>
						</span>
					)}
				</span>
				<span className="flex shrink-0 gap-4 text-[14px]">
					{undo.length > 0 && (
						<button
							type="button"
							disabled={busy}
							className={link}
							onClick={() => {
								undo[undo.length - 1]();
								setUndo(undo.slice(0, -1));
							}}
						>
							undo
						</button>
					)}
					<button type="button" className={link} onClick={onClose}>
						close
					</button>
				</span>
			</div>
			{!all && data.isCurrent && (
				<MoveRow
					// a new balance starts the form over
					key={Math.round(leftOf(slice))}
					data={data}
					slice={slice}
					busy={busy}
					onMove={moveMoney}
				/>
			)}
			{error && <FormError>{error.message}</FormError>}
		</div>
	);
}

function TargetInput({
	label,
	value,
	onSave,
}: {
	label: string;
	value: number;
	onSave: (amount: number) => void;
}) {
	const [text, setText] = useState(String(value));
	const save = () => {
		const amount = Math.round(Number(text));
		// an emptied field is a slip here; "edit" takes a category out of the plan
		if (text.trim() === "" || !(amount >= 0)) setText(String(value));
		else onSave(amount);
	};
	return (
		<input
			type="number"
			inputMode="numeric"
			min="0"
			step="10"
			aria-label={`${label} target`}
			title="Applies from this month on"
			value={text}
			onChange={(e) => setText(e.target.value)}
			onBlur={save}
			onKeyDown={(e) => {
				if (e.key === "Enter") e.currentTarget.blur();
			}}
			className={cn(field, "w-[4.6em]")}
		/>
	);
}

function MoveRow({
	data,
	slice,
	busy,
	onMove,
}: {
	data: Overview;
	slice: Slice;
	busy: boolean;
	onMove: (from: bigint, to: bigint, amount: number) => void;
}) {
	const over = isOver(slice);
	const left = Math.floor(leftOf(slice));
	// taking needs categories with something left; giving can go anywhere
	const others = data.plan.filter(
		(s) => s.key !== slice.key && (!over || Math.floor(leftOf(s)) > 0),
	);
	const [amount, setAmount] = useState(
		String(over ? Math.round(-leftOf(slice)) : Math.min(20, left)),
	);
	const [other, setOther] = useState(others[0]?.key);
	const chosen = others.find((s) => s.key === other) ?? others[0];
	if (!chosen || (!over && left < 1)) return null;

	const available = over ? Math.floor(leftOf(chosen)) : left;
	const wanted = Math.round(Number(amount));
	return (
		<form
			className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-muted-foreground"
			onSubmit={(e) => {
				e.preventDefault();
				const moved = Math.min(wanted, available);
				if (!(moved > 0)) return;
				const [mine, theirs] = [BigInt(slice.key), BigInt(chosen.key)];
				if (over) onMove(theirs, mine, moved);
				else onMove(mine, theirs, moved);
			}}
		>
			{over ? "take" : "move"} $
			<input
				type="number"
				inputMode="numeric"
				min="1"
				aria-label="Amount"
				value={amount}
				onChange={(e) => setAmount(e.target.value)}
				className={cn(field, "w-[4.6em]")}
			/>
			{over ? "from" : "to"}
			<select
				aria-label="Category"
				value={chosen.key}
				onChange={(e) => setOther(e.target.value)}
				className={cn(field, "max-w-[240px] min-w-0 py-[5px]")}
			>
				{others.map((s) => (
					<option key={s.key} value={s.key}>
						{s.label}, {sliceNote(s)}
					</option>
				))}
			</select>
			<button
				type="submit"
				disabled={busy || !(wanted > 0)}
				title={`Only for ${format(data.month, "MMMM")}`}
				className="ml-1 rounded-[8px] bg-accent px-3.5 py-1 font-medium text-accent-foreground outline-offset-2 hover:brightness-110 disabled:opacity-50"
			>
				{over ? "take" : "move"}
			</button>
		</form>
	);
}
