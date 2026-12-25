import assert from "node:assert/strict";
import { test } from "node:test";
import { create } from "@bufbuild/protobuf";
import { CategorySchema } from "@/gen/nagomi/v1/category_pb";
import { GetNetWorthHistoryRequestSchema } from "@/gen/nagomi/v1/dashboard_services_pb";
import { Granularity } from "@/gen/nagomi/v1/enums_pb";
import { dashboardClient, planClient } from "./demo/clients";
import { categoryBySlug, cents, db, money, pdate } from "./demo/data";
import {
	categoryColors,
	categoryLabels,
	foldSmall,
	planSlices,
	type Spend,
	spendingSlices,
	type Target,
	UNSORTED,
} from "./overview";
import { curve, gridValues, placeLabels, wedge } from "./overview-shapes";

const cats = [
	"food",
	"food.coffee",
	"food.groceries",
	"housing.rent",
	"shopping.misc",
].map((slug, i) => create(CategorySchema, { id: BigInt(i + 1), slug }));
const target = (id: number, amount: number): Target => ({
	categoryId: BigInt(id),
	amount,
	moved: 0,
});
const spend = (key: string, amount: number): Spend => ({
	date: new Date(2026, 11, 1),
	key,
	amount,
});

test("spending counts toward the closest category with a target", () => {
	const month = [
		spend("2", 5),
		spend("3", 40),
		spend("4", 1000),
		spend(UNSORTED, 7),
	];
	const slices = (targets: Target[]) =>
		planSlices(cats, targets, month, new Map()).map((s) => [s.label, s.spent]);
	assert.deepEqual(slices([target(1, 100)]), [["food", 45]]);
	assert.deepEqual(slices([target(2, 10), target(1, 100)]), [
		["food", 40],
		["coffee", 5],
	]);
	assert.deepEqual(
		spendingSlices(cats, month, new Map()).map((s) => [s.label, s.spent]),
		[
			["rent", 1000],
			["groceries", 40],
			["unsorted", 7],
			["coffee", 5],
		],
	);
});

test("labels drop the parent unless the name needs it", () => {
	const labels = categoryLabels(cats);
	assert.equal(labels.get("2"), "coffee");
	assert.equal(labels.get("5"), "shopping misc");
});

test("colours follow the category, not how much was spent", () => {
	const targets = [target(3, 10), target(2, 10)];
	const a = categoryColors(cats, targets, [spend("2", 1), spend("3", 9)]);
	const b = categoryColors(cats, targets, [spend("2", 9), spend("3", 1)]);
	assert.deepEqual([...a], [...b]);
	assert.notEqual(a.get("2"), a.get("3"));
	assert.equal(a.get("4"), "var(--bar)");
});

test("small slices fold together without losing money", () => {
	const all = spendingSlices(
		cats,
		[spend("4", 1000), spend("3", 10), spend("2", 5)],
		new Map(),
	);
	const folded = foldSmall(all);
	assert.deepEqual(
		folded.map((s) => [s.label, s.spent]),
		[
			["rent", 1000],
			["small stuff", 15],
		],
	);
	assert.deepEqual(folded[1].keys, ["3", "2"]);
});

test("shapes survive single points, single slices and flat ranges", () => {
	assert.equal(curve([[1, 2]]), "M1,2");
	assert.equal(curve([]), "");
	const whole = wedge(0, 2 * Math.PI, 45, 100);
	assert.ok(!whole.includes("NaN"));
	assert.ok(whole.includes(" 0 1 1 "));
	assert.ok(!wedge(1, 1, 45, 100).includes("NaN"));
	assert.deepEqual(gridValues(5, 5), [5]);
	assert.deepEqual(gridValues(0, 1360), [0, 500, 1000]);
});

test("crowded ring labels give way to the bigger slices", () => {
	const sizes = [10, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 5];
	const total = sizes.reduce((n, v) => n + v, 0);
	let angle = 0;
	const slices = sizes.map((v) => {
		const from = angle;
		angle += (v / total) * 2 * Math.PI;
		return { from, to: angle, edge: 100, width: 80 };
	});
	const labels = placeLabels(slices, { radius: 100, width: 500, height: 300 });
	assert.ok(labels[0] && labels[7]);
	const shown = labels.flatMap((l) => (l ? [l] : []));
	assert.ok(shown.length < sizes.length);
	for (const [i, a] of shown.entries())
		for (const b of shown.slice(i + 1))
			if (a.anchor === b.anchor) assert.ok(Math.abs(a.y - b.y) >= 35);
});

test("demo plan follows core: moves last a month, targets last until changed", async () => {
	const [food, travel, rent] = ["food.groceries", "travel", "housing.rent"].map(
		(s) => categoryBySlug(s)?.id as bigint,
	);
	const dec = pdate(new Date(2026, 11, 25));
	const jan = pdate(new Date(2027, 0, 3));
	const amount = async (month: typeof dec, id: bigint) => {
		const { targets } = await planClient.getPlan({ month });
		const t = targets.find((x) => x.categoryId === id);
		return t && cents(t.target);
	};
	const move = (from: bigint, to: bigint, amount: number) =>
		planClient.moveTarget({
			month: dec,
			fromCategoryId: from,
			toCategoryId: to,
			amount: money(amount),
		});
	await planClient.setTargets({
		month: dec,
		targets: [
			{ categoryId: food, amount: money(40000) },
			{ categoryId: travel, amount: money(10000) },
		],
	});
	await move(food, travel, 2500);
	assert.equal(await amount(dec, food), 37500);
	assert.equal(await amount(dec, travel), 12500);
	assert.equal(await amount(jan, food), 40000);

	await assert.rejects(move(travel, food, 12501));
	await assert.rejects(move(food, rent, 100));
	await assert.rejects(planClient.getPlan({}));

	await planClient.setTargets({
		month: jan,
		targets: [{ categoryId: travel }],
	});
	assert.equal(await amount(dec, travel), 12500);
	assert.equal(await amount(jan, travel), undefined);
});

test("demo net worth history ends at today's converted balances", async () => {
	const today = new Date();
	const { dataPoints } = await dashboardClient.getNetWorthHistory(
		create(GetNetWorthHistoryRequestSchema, {
			startDate: pdate(today),
			endDate: pdate(today),
			granularity: Granularity.DAY,
		}),
	);
	const { rates } = await dashboardClient.getExchangeRates({
		currencies: ["CAD", "USD"],
		reportingCurrency: "CAD",
	});
	const now = db.accounts
		.filter((a) => a.bank !== "friend")
		.reduce((n, a) => n + cents(a.balance) * rates[a.mainCurrency], 0);
	assert.equal(dataPoints.length, 1);
	assert.equal(cents(dataPoints[0].netWorth), Math.round(now));
});
