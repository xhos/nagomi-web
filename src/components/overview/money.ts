import { REPORTING_CURRENCY } from "@/lib/reporting";

// whole dollars: the overview is for reading at a glance. canadian formatting, so
// "$" is the reporting currency and others say what they are ("US$")
export const dollars = (v: number, currency = REPORTING_CURRENCY) => {
	const rounded = Math.round(Math.abs(v));
	const amount = new Intl.NumberFormat("en-CA", {
		style: "currency",
		currency,
		maximumFractionDigits: 0,
	}).format(rounded);
	return v < 0 && rounded ? `−${amount}` : amount;
};
