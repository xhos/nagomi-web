import { useEffect, useRef, useState } from "react";

const DURATION = 480;

// eases numbers toward new values. a different `id` means different things are
// being shown, so it jumps instead
export function useTween(id: string, values: number[]): number[] {
	const [shown, setShown] = useState({ id, values });
	const current = useRef(shown);
	const goal = JSON.stringify(values);

	useEffect(() => {
		const to: number[] = JSON.parse(goal);
		const from = current.current;
		const set = (next: number[]) => {
			current.current = { id, values: next };
			setShown(current.current);
		};
		if (
			from.id !== id ||
			from.values.length !== to.length ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			set(to);
			return;
		}
		if (from.values.every((v, i) => v === to[i])) return;
		const start = performance.now();
		let frame = requestAnimationFrame(function step(now) {
			const t = Math.min(1, Math.max(0, (now - start) / DURATION));
			const eased = 1 - (1 - t) ** 3;
			set(to.map((v, i) => from.values[i] + (v - from.values[i]) * eased));
			if (t < 1) frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [id, goal]);

	return shown.id === id && shown.values.length === values.length
		? shown.values
		: values;
}
