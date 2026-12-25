import type { Category } from "@/gen/nagomi/v1/category_pb";

// how the overview splits spending into categories. a transaction belongs to its
// own category; in the plan it counts toward the closest one with a target, so a
// target on "food" also covers "food.coffee" until coffee gets its own

export const UNSORTED = "unsorted";
export const FEES = "transfer fees";

export interface Spend {
	date: Date;
	// a category id, UNSORTED or FEES
	key: string;
	amount: number;
}

export interface Target {
	categoryId: bigint;
	amount: number;
	moved: number;
}

export interface Slice {
	key: string;
	label: string;
	color: string;
	spent: number;
	// undefined for slices of plain spending
	target?: number;
	moved?: number;
	// the category keys counted in it
	keys: string[];
}

const MOVES = new Set(["transfers", "investing"]);
export const topSlug = (slug?: string) => slug?.split(".")[0] ?? "";
export const isMoveSlug = (slug?: string) => MOVES.has(topSlug(slug));

// what can have a target: not income, not moves between accounts
export const canHaveTarget = (c: Category) =>
	!isMoveSlug(c.slug) && topSlug(c.slug) !== "income";

// "food.coffee" reads "coffee"; names that say nothing alone or clash keep their parent
export function categoryLabels(categories: Category[]): Map<string, string> {
	const leaf = (slug: string) => slug.slice(slug.lastIndexOf(".") + 1);
	const count = new Map<string, number>();
	for (const c of categories)
		count.set(leaf(c.slug), (count.get(leaf(c.slug)) ?? 0) + 1);
	return new Map(
		categories.map((c) => {
			const name = leaf(c.slug);
			const vague = name === "misc" || name === "other";
			const label =
				vague || (count.get(name) ?? 0) > 1
					? c.slug.split(".").slice(-2).join(" ")
					: name;
			return [String(c.id), label.replaceAll("-", " ")];
		}),
	);
}

// hues fan out around the accent, so any accent gives a set that belongs together
const FAN = [0, 55, 28, -52, -78, 112, -26, 84, -104, 140];
const MUTED = "var(--bar)";
const fan = (i: number) =>
	i < FAN.length
		? `oklch(var(--cat-l) var(--cat-c) calc(var(--hue) + ${FAN[i]}))`
		: MUTED;

const byId = (a: string, b: string) => Number(BigInt(a) - BigInt(b));

// category key -> the key of the plan slice it counts toward
export function planKeys(categories: Category[], targets: Target[]) {
	const planned = new Set(targets.map((t) => String(t.categoryId)));
	const idBySlug = new Map(categories.map((c) => [c.slug, String(c.id)]));
	const out = new Map<string, string>();
	for (const c of categories) {
		for (let slug = c.slug; slug; ) {
			const id = idBySlug.get(slug);
			if (id && planned.has(id)) {
				out.set(String(c.id), id);
				break;
			}
			slug = slug.includes(".") ? slug.slice(0, slug.lastIndexOf(".")) : "";
		}
	}
	return out;
}

// category key -> colour. planned categories get their own; the rest stay quiet.
// ordered by id, so spending more or less never repaints anything
export function categoryColors(
	categories: Category[],
	targets: Target[],
	spending: Spend[],
): Map<string, string> {
	const inPlan = planKeys(categories, targets);
	let slices = targets.map((t) => String(t.categoryId));
	if (!slices.length) {
		const totals = new Map<string, number>();
		for (const s of spending)
			if (s.key !== UNSORTED && s.key !== FEES)
				totals.set(s.key, (totals.get(s.key) ?? 0) + s.amount);
		slices = [...totals]
			.sort((a, b) => b[1] - a[1])
			.slice(0, FAN.length)
			.map(([key]) => key);
	}
	const own = new Map(slices.sort(byId).map((key, i) => [key, fan(i)]));
	return new Map(
		categories.map((c) => {
			const key = String(c.id);
			return [key, own.get(inPlan.get(key) ?? key) ?? MUTED];
		}),
	);
}

export function planSlices(
	categories: Category[],
	targets: Target[],
	month: Spend[],
	colors: Map<string, string>,
): Slice[] {
	const labels = categoryLabels(categories);
	const inPlan = planKeys(categories, targets);
	return targets
		.map((t) => {
			const key = String(t.categoryId);
			const keys = [...inPlan].filter(([, p]) => p === key).map(([k]) => k);
			return {
				key,
				label: labels.get(key) ?? "",
				color: colors.get(key) ?? MUTED,
				spent: month
					.filter((s) => keys.includes(s.key))
					.reduce((n, s) => n + s.amount, 0),
				target: t.amount,
				moved: t.moved,
				keys,
			};
		})
		.sort((a, b) => byId(a.key, b.key));
}

export function spendingSlices(
	categories: Category[],
	month: Spend[],
	colors: Map<string, string>,
): Slice[] {
	const labels = categoryLabels(categories);
	const totals = new Map<string, number>();
	for (const s of month) totals.set(s.key, (totals.get(s.key) ?? 0) + s.amount);
	return [...totals]
		.filter(([, spent]) => spent > 0)
		.sort((a, b) => b[1] - a[1])
		.map(([key, spent]) => ({
			key,
			label: labels.get(key) ?? key,
			color: colors.get(key) ?? MUTED,
			spent,
			keys: [key],
		}));
}

// slivers can't be read or clicked in a ring, so they share one slice there
export function foldSmall(slices: Slice[]): Slice[] {
	const total = slices.reduce((n, s) => n + s.spent, 0);
	const small = slices.filter((s) => s.spent < total * 0.03);
	if (small.length < 2) return slices;
	return [
		...slices.filter((s) => !small.includes(s)),
		{
			key: "small stuff",
			label: "small stuff",
			color: MUTED,
			spent: small.reduce((n, s) => n + s.spent, 0),
			keys: small.flatMap((s) => s.keys),
		},
	];
}
