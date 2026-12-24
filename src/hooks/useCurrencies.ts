import { useQuery } from "@tanstack/react-query";
import { dashboardApi } from "@/lib/api/dashboard";

export function useCurrencies() {
	const { data, isLoading } = useQuery({
		queryKey: ["currencies"],
		queryFn: () => dashboardApi.getCurrencies(),
		staleTime: Infinity,
	});

	return {
		currencies: data ?? [],
		isLoading,
	};
}

// rates into the reporting currency for the given currencies
export function useReportingRates(currencies: string[]) {
	const key = [...new Set(currencies)].sort();
	const { data } = useQuery({
		queryKey: ["reporting-rates", key],
		queryFn: () => dashboardApi.getExchangeRates(key),
		enabled: key.length > 0,
		staleTime: 60 * 60 * 1000,
	});
	return data;
}
