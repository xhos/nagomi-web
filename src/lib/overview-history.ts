import { isSameMonth, startOfMonth, subMonths } from "date-fns";

export function comparisonMonths(month: Date, lookback: number, dates: Date[]) {
	const earliest = dates.reduce<Date | undefined>(
		(first, date) => (!first || date < first ? date : first),
		undefined,
	);
	if (!earliest) return [];
	return Array.from({ length: lookback }, (_, i) =>
		subMonths(startOfMonth(month), i + 1),
	).filter(
		(m) =>
			m > startOfMonth(earliest) ||
			(isSameMonth(m, earliest) && earliest.getDate() === 1),
	);
}
