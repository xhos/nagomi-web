import { useLayoutEffect, useRef, useState } from "react";

// the size an element is laid out at, for charts drawn to fit it
export function useElementSize<T extends Element>() {
	const ref = useRef<T>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			setSize({ width, height });
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	return [ref, size] as const;
}
