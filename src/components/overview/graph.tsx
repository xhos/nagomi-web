"use client";

import { format } from "date-fns";
import { useId, useState } from "react";
import { useElementSize } from "@/hooks/useElementSize";
import type { Overview, PacePoint } from "@/hooks/useOverview";
import { curve, gridValues, type Point } from "@/lib/overview-shapes";
import { cn } from "@/lib/utils";
import { dollars } from "./money";

interface Line {
	title: (at?: number) => string;
	note: (at?: number) => { value?: string; good?: boolean; text: string };
	// x is a position on the axis, from 0 to 1
	points: { x: number; value: number }[];
	compare?: { x: number; value: number }[];
	ticks: { x: number; label: string }[];
	range: [low: number, high: number];
}

function paceLine(
	pace: PacePoint[],
	{ month, isCurrent: current }: Overview,
	planOnly: boolean,
): Line {
	const x = (day: number) => (day - 1) / (pace.length - 1);
	const points = pace.flatMap((p) =>
		p.spent === undefined ? [] : { x: x(p.day), value: p.spent },
	);
	const compare = pace.flatMap((p) =>
		p.usual === undefined ? [] : { x: x(p.day), value: p.usual },
	);
	const high = Math.max(...[...points, ...compare].map((p) => p.value), 1);
	return {
		points,
		compare,
		range: [0, high * 1.08],
		ticks: [1, 8, 15, 22, pace.length].map((d) => ({
			x: x(d),
			label: String(d),
		})),
		title: (at) =>
			at === undefined && current
				? planOnly
					? "spending pace, plan only"
					: "spending pace"
				: at === undefined
					? `spent in ${format(month, "MMMM").toLowerCase()}${planOnly ? ", plan only" : ""}`
					: `spent by ${format(month, "MMM").toLowerCase()} ${at + 1}`,
		note: (at = points.length - 1) => {
			const usual = compare[at]?.value;
			if (usual === undefined)
				return { text: "no earlier months to compare with" };
			const diff = Math.round(points[at].value - usual);
			if (!diff) return { text: "same as usual" };
			return diff < 0
				? { value: `${dollars(-diff)} less`, good: true, text: "than usual" }
				: { value: `${dollars(diff)} more`, text: "than usual" };
		},
	};
}

function netWorthLine(history: Overview["netWorth"]): Line {
	const first = +history[0].date;
	const span = +history[history.length - 1].date - first;
	const x = (date: Date) => (span ? (+date - first) / span : 0);
	const values = history.map((p) => p.value);
	const low = Math.min(...values);
	const high = Math.max(...values);
	const pad = (high - low) * 0.12 || Math.max(Math.abs(high) * 0.05, 1);
	const monthly = history.filter(
		(p, i) => i === 0 || p.date.getMonth() !== history[i - 1].date.getMonth(),
	);
	const every = Math.max(1, Math.ceil(monthly.length / 6));
	const year = span > 350 * 86400e3;
	return {
		points: history.map((p) => ({ x: x(p.date), value: p.value })),
		range: [low - pad, high + pad],
		ticks: monthly
			.filter((_, i) => i % every === 0)
			.map((p) => ({
				x: x(p.date),
				label: format(p.date, "MMM").toLowerCase(),
			}))
			// the last label would run off the edge
			.filter((t) => t.x < 0.97),
		title: (at) =>
			at === undefined
				? "net worth"
				: `net worth, ${format(history[at].date, "MMM d").toLowerCase()}`,
		note: (at = history.length - 1) => {
			const since = `since ${format(history[0].date, "MMMM yyyy").toLowerCase()}`;
			const diff = Math.round(history[at].value - history[0].value);
			if (!at || !diff)
				return { text: history.length < 2 ? "today" : `no change ${since}` };
			return {
				value: `${diff > 0 ? "+" : ""}${dollars(diff)}`,
				good: diff > 0,
				text: at === history.length - 1 && year ? "in a year" : since,
			};
		},
	};
}

const LEFT = 38;
const RIGHT = 8;
const TOP = 8;
const BOTTOM = 26;

const short = (v: number) =>
	Math.abs(v) >= 1000
		? `${Math.round(v / 100) / 10}k`.replace("-", "−")
		: String(v).replace("-", "−");

export function Graph({
	data,
	all,
	children,
}: {
	data: Overview;
	all: boolean;
	// sits across from the figures
	children?: React.ReactNode;
}) {
	const [tab, setTab] = useState(0);
	const [at, setAt] = useState<number>();
	const [ref, { width, height }] = useElementSize<SVGSVGElement>();
	const id = useId();

	const lines = [
		paceLine(all ? data.spendingPace : data.planPace, data, !all),
		netWorthLine(data.netWorth),
	];
	const line = lines[tab];
	const { points, compare } = line;
	const last = points.length - 1;
	const hover = at !== undefined && at < last ? at : undefined;

	const px = (x: number) => LEFT + x * Math.max(0, width - LEFT - RIGHT);
	const [low, high] = line.range;
	const py = (v: number) =>
		height - BOTTOM - ((v - low) / (high - low)) * (height - BOTTOM - TOP);
	const place = (ps: { x: number; value: number }[]) =>
		ps.map((p): Point => [px(p.x), py(p.value)]);
	const path = curve(place(points));
	const [dotX, dotY] = place([points[hover ?? last]])[0];

	const choose = (next: number) => {
		setTab(next);
		setAt(undefined);
	};
	const slide = (e: React.PointerEvent<SVGSVGElement>) => {
		const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
		let nearest = 0;
		points.forEach((p, i) => {
			if (Math.abs(px(p.x) - x) < Math.abs(px(points[nearest].x) - x))
				nearest = i;
		});
		setAt(nearest);
	};

	return (
		<>
			<div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-start sm:justify-between">
				<div role="tablist" aria-label="Graph" className="flex gap-8 sm:gap-14">
					{lines.map((l, i) => {
						const active = i === tab;
						const shown = active ? hover : undefined;
						const note = l.note(shown);
						return (
							<button
								key={i}
								type="button"
								role="tab"
								id={`${id}-${i}`}
								aria-selected={active}
								aria-controls={`${id}-panel`}
								tabIndex={active ? 0 : -1}
								onClick={() => choose(i)}
								onKeyDown={(e) => {
									if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
									choose(1 - i);
									document.getElementById(`${id}-${1 - i}`)?.focus();
								}}
								className="group min-w-0 rounded-sm text-left text-muted-foreground outline-offset-4"
							>
								<span className={cn("block", active && "text-foreground")}>
									{l.title(shown)}
								</span>
								<span
									className={cn(
										"block text-[30px] leading-[1.15] font-medium tracking-[-0.045em] transition-opacity sm:text-[38px]",
										active
											? "text-foreground"
											: "opacity-55 group-hover:opacity-100",
									)}
								>
									{dollars(l.points[shown ?? l.points.length - 1].value)}
								</span>
								<span className="block text-[14px]">
									{note.value && (
										<span className={cn(active && note.good && "text-accent")}>
											{note.value}{" "}
										</span>
									)}
									{note.text}
								</span>
							</button>
						);
					})}
				</div>
				{children}
			</div>
			<svg
				ref={ref}
				id={`${id}-panel`}
				role="tabpanel"
				aria-labelledby={`${id}-${tab}`}
				className="mt-3.5 block h-[210px] w-full touch-pan-y overflow-visible sm:h-[270px] fit:h-0 fit:min-h-0 fit:flex-1"
				onPointerMove={slide}
				onPointerDown={slide}
				onPointerLeave={() => setAt(undefined)}
			>
				{width > 0 && height > 0 && (
					<>
						<defs>
							<linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
								<stop stopColor="var(--accent)" stopOpacity="0.22" />
								<stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
							</linearGradient>
						</defs>
						<g className="fill-muted-foreground text-[13px]">
							{gridValues(low, high).map((v) => (
								<g key={v}>
									<line
										x1={LEFT}
										x2={width}
										y1={py(v)}
										y2={py(v)}
										stroke="var(--border)"
									/>
									<text y={py(v) + 4}>{short(v)}</text>
								</g>
							))}
							{line.ticks.map((t) => (
								<text
									key={t.x}
									x={px(t.x)}
									y={height - 4}
									textAnchor={
										t.x > 0.98 ? "end" : t.x < 0.02 ? "start" : "middle"
									}
								>
									{t.label}
								</text>
							))}
							{!!compare?.length && (
								<>
									<path
										d={curve(place(compare))}
										fill="none"
										stroke="var(--bar)"
										strokeWidth="2"
										strokeLinecap="round"
									/>
									<text
										x={px(1)}
										y={Math.max(12, py(compare[compare.length - 1].value) - 12)}
										textAnchor="end"
									>
										usual
									</text>
								</>
							)}
						</g>
						{last > 0 && (
							<>
								<path
									d={`${path}L${px(points[last].x)},${height - BOTTOM}L${px(points[0].x)},${height - BOTTOM}Z`}
									fill={`url(#${id}-fill)`}
								/>
								<path
									key={`${tab}-${all}-${+data.month}`}
									d={path}
									pathLength={1}
									fill="none"
									stroke="var(--accent)"
									strokeWidth="2.5"
									strokeLinecap="round"
									strokeLinejoin="round"
									className="overview-draw"
								/>
							</>
						)}
						{hover !== undefined && (
							<line
								x1={dotX}
								x2={dotX}
								y1={TOP}
								y2={height - BOTTOM}
								stroke="var(--muted-foreground)"
								opacity="0.5"
							/>
						)}
						<circle
							cx={dotX}
							cy={dotY}
							r="5"
							fill="var(--accent)"
							stroke="var(--background)"
							strokeWidth="2"
						/>
					</>
				)}
			</svg>
		</>
	);
}
