import type { Money } from "@/gen/google/type/money_pb";
import { formatAmount } from "@/lib/utils/transaction";

export const REPORTING_CURRENCY = "CAD";

export function reportingAmount(
	amount: Money | undefined,
	rates: Record<string, number>,
): number {
	if (!amount) return 0;
	const rate =
		amount.currencyCode === REPORTING_CURRENCY ? 1 : rates[amount.currencyCode];
	if (!rate || !Number.isFinite(rate) || rate <= 0)
		throw new Error(`No exchange rate for ${amount.currencyCode}`);
	return Math.round(formatAmount(amount) * rate * 100) / 100;
}

// amounts in several currencies summed in the reporting currency; undefined while
// any of them has no rate, so a partial sum never passes for the whole
export function reportingTotal(
	amounts: (Money | undefined)[],
	rates: Record<string, number> | undefined,
): number | undefined {
	if (!rates) return undefined;
	let total = 0;
	for (const amount of amounts) {
		try {
			total += reportingAmount(amount, rates);
		} catch {
			return undefined;
		}
	}
	return Math.round(total * 100) / 100;
}
