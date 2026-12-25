import { create } from "@bufbuild/protobuf";
import { DateSchema } from "@/gen/google/type/date_pb";
import { MoneySchema } from "@/gen/google/type/money_pb";
import {
	GetPlanRequestSchema,
	MoveTargetRequestSchema,
	SetTargetsRequestSchema,
} from "@/gen/nagomi/v1/plan_services_pb";
import { planClient } from "@/lib/grpc-client";
import { REPORTING_CURRENCY } from "@/lib/reporting";

const protoMonth = (month: Date) =>
	create(DateSchema, {
		year: month.getFullYear(),
		month: month.getMonth() + 1,
		day: 1,
	});

// targets are typed in whole dollars
const dollars = (n: number) =>
	create(MoneySchema, {
		currencyCode: REPORTING_CURRENCY,
		units: BigInt(Math.round(n)),
	});

export interface TargetInput {
	categoryId: bigint;
	// null takes the category out of the plan
	amount: number | null;
}

export interface MoveInput {
	from: bigint;
	to: bigint;
	amount: number;
}

export const planApi = {
	async get(month: Date) {
		const response = await planClient.getPlan(
			create(GetPlanRequestSchema, { month: protoMonth(month) }),
		);
		return response.targets;
	},

	async setTargets(month: Date, targets: TargetInput[]) {
		await planClient.setTargets(
			create(SetTargetsRequestSchema, {
				month: protoMonth(month),
				targets: targets.map((t) => ({
					categoryId: t.categoryId,
					amount: t.amount === null ? undefined : dollars(t.amount),
				})),
			}),
		);
	},

	async move(month: Date, { from, to, amount }: MoveInput) {
		await planClient.moveTarget(
			create(MoveTargetRequestSchema, {
				month: protoMonth(month),
				fromCategoryId: from,
				toCategoryId: to,
				amount: dollars(amount),
			}),
		);
	},
};
