import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { type MoveInput, planApi, type TargetInput } from "@/lib/api/plan";
import { useUserId } from "./useSession";

const key = (month: Date) => ["plan", format(month, "yyyy-MM")];

export function usePlan(month: Date) {
	const userId = useUserId();
	return useQuery({
		queryKey: [...key(month), userId],
		queryFn: () => planApi.get(month),
		enabled: !!userId,
	});
}

export function useSetTargets(month: Date) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (targets: TargetInput[]) => planApi.setTargets(month, targets),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["plan"] }),
	});
}

export function useMoveTarget(month: Date) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (move: MoveInput) => planApi.move(month, move),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: key(month) }),
	});
}
