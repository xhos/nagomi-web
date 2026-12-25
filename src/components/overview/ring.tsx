"use client";

import { useState } from "react";
import { useElementSize } from "@/hooks/useElementSize";
import { useTween } from "@/hooks/useTween";
import type { Slice } from "@/lib/overview";
import { placeLabels, wedge } from "@/lib/overview-shapes";
import { cn } from "@/lib/utils";
import { dollars } from "./money";

export const leftOf = (s: Slice) => (s.target ?? 0) - s.spent;

// a cent over isn't over
export const isOver = (s: Slice) =>
	s.target !== undefined && Math.round(leftOf(s)) < 0;

export function sliceNote(s: Slice): string {
	if (s.target === undefined) return dollars(s.spent);
	const left = Math.round(leftOf(s));
	return left < 0
		? `${dollars(-left)} over`
		: left === 0
			? "all spent"
			: `${dollars(left)} left`;
}

// how far past the rim an overspent slice may reach
const MAX_OVER = 1.9;

export function Ring({
	slices,
	selected,
	onSelect,
	label,
}: {
	slices: Slice[];
	selected?: string;
	onSelect: (key?: string) => void;
	label: string;
}) {
	const [ref, { width, height }] = useElementSize<SVGSVGElement>();
	const planned = slices[0]?.target !== undefined;
	const sizes = useTween(
		slices.map((s) => s.key).join(),
		slices.map((s) => s.target ?? s.spent),
	);
	const total = sizes.reduce((n, v) => n + v, 0) || 1;

	const narrow = width < 480;
	const text = (s: string) =>
		narrow && s.length > 11 ? `${s.slice(0, 10)}…` : s;
	const longest = Math.max(0, ...slices.map((s) => text(s.label).length));
	const side = Math.max(78, Math.min(140, longest * 7.5 + 18));
	const radius = Math.max(60, Math.min(215, width / 2 - side, height / 2 - 46));
	const hole = radius * 0.45;
	// the coloured part's area is proportional to dollars, so slices compare fairly
	const reach = (share: number) =>
		Math.sqrt(hole ** 2 + share * (radius ** 2 - hole ** 2));

	// spending starts with its largest slice on the right, where its label has room
	let angle = planned ? 0 : Math.PI * (0.5 - (sizes[0] ?? 0) / total);
	const drawn = slices.map((slice, i) => {
		const from = angle;
		const to = from + (sizes[i] / total) * 2 * Math.PI;
		angle = to;
		const share =
			slice.target === undefined ? 1 : sizes[i] ? slice.spent / sizes[i] : 0;
		const outer = reach(Math.min(share, MAX_OVER));
		return {
			slice,
			track: sizes[i] > 0 ? wedge(from, to, hole, radius) : "",
			over: share > 1.004 ? wedge(from, to, hole, outer) : "",
			fill:
				share > 0 && sizes[i] > 0
					? wedge(from, to, hole, reach(Math.min(share, 1)))
					: "",
			from,
			to,
			edge: Math.max(radius, share > 1 ? outer : 0),
		};
	});
	const labels = placeLabels(
		drawn.map((d) => ({
			from: d.from,
			to: d.to,
			edge: d.edge,
			width:
				Math.max(text(d.slice.label).length, sliceNote(d.slice).length) * 7.3,
		})),
		{ radius, width, height },
	);

	const [hovered, setHovered] = useState<string>();
	const activeIndex = slices.findIndex((s) => s.key === (hovered ?? selected));
	const active = slices[activeIndex];
	const spent = slices.reduce((n, s) => n + s.spent, 0);
	const centre = active
		? planned
			? leftOf(active)
			: active.spent
		: planned
			? slices.reduce((n, s) => n + leftOf(s), 0)
			: spent;
	const over = planned && Math.round(centre) < 0;
	const caption = !planned
		? active
			? `${Math.round((active.spent / spent) * 100)}% of it`
			: "spent"
		: active
			? over
				? "over"
				: "left"
			: over
				? "over plan"
				: radius < 100
					? "left"
					: "left to spend";

	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset can't be drawn on
		<svg
			ref={ref}
			role="group"
			aria-label={label}
			viewBox={`${-width / 2} ${-height / 2} ${width || 1} ${height || 1}`}
			className="block h-[330px] w-full overflow-visible sm:h-[410px] fit:h-full"
		>
			<rect
				x={-width / 2}
				y={-height / 2}
				width={width}
				height={height}
				fill="transparent"
				onClick={() => onSelect(undefined)}
			/>
			{width > 0 &&
				drawn.map((d, i) => {
					const { slice, track, over, fill } = d;
					const at = labels[i];
					const on = slice.key === selected;
					const toggle = () => onSelect(on ? undefined : slice.key);
					return (
						// biome-ignore lint/a11y/useSemanticElements: svg has no button
						<g
							key={slice.key}
							role="button"
							tabIndex={0}
							aria-pressed={on}
							aria-label={`${slice.label}, ${sliceNote(slice)}`}
							onClick={toggle}
							onPointerEnter={() => setHovered(slice.key)}
							onPointerLeave={() => setHovered(undefined)}
							onFocus={() => setHovered(slice.key)}
							onBlur={() => setHovered(undefined)}
							onKeyDown={(e) => {
								if (e.key !== "Enter" && e.key !== " ") return;
								e.preventDefault();
								toggle();
							}}
							className={cn(
								"group cursor-pointer outline-none transition-opacity duration-200 hover:opacity-100 focus-visible:opacity-100",
								selected && !on && "opacity-40",
							)}
							strokeWidth="5"
							strokeLinejoin="round"
						>
							{planned && (
								<path
									d={track}
									className="fill-muted stroke-muted group-hover:fill-border group-hover:stroke-border"
								/>
							)}
							{over && (
								<path
									d={over}
									fill="var(--foreground)"
									stroke="var(--foreground)"
								/>
							)}
							<path d={fill} fill={slice.color} stroke={slice.color} />
							{at && (
								<g textAnchor={at.anchor} strokeWidth="0">
									<text
										x={at.x}
										y={at.y}
										className="fill-foreground text-[14px] font-medium group-focus-visible:underline"
									>
										{text(slice.label)}
									</text>
									<text
										x={at.x}
										y={at.y + 17}
										className="fill-muted-foreground text-[13px]"
									>
										{sliceNote(slice)}
									</text>
								</g>
							)}
						</g>
					);
				})}
			{width > 0 && (
				<g textAnchor="middle" className="pointer-events-none">
					{/* slices too crowded for a label say their name here */}
					{active && !labels[activeIndex] && (
						<text
							y={-radius * 0.2}
							fontSize={radius < 130 ? 11.5 : 13}
							className="fill-foreground font-medium"
						>
							{active.label.length > 14
								? `${active.label.slice(0, 13)}…`
								: active.label}
						</text>
					)}
					<text
						y={radius * 0.04}
						fontSize={radius * 0.21}
						className="fill-foreground font-medium tracking-[-0.04em]"
					>
						{dollars(planned ? Math.abs(centre) : centre)}
					</text>
					<text
						y={radius * 0.04 + 19}
						fontSize={radius < 130 ? 11.5 : 13}
						className="fill-muted-foreground"
					>
						{caption}
					</text>
				</g>
			)}
		</svg>
	);
}
