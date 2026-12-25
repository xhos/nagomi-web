export type Point = [x: number, y: number];

// a curve through every point that never overshoots them (monotone cubic)
export function curve(p: Point[]): string {
	const n = p.length;
	if (!n) return "";
	if (n === 1) return `M${p[0]}`;
	const dx: number[] = [];
	const slope: number[] = [];
	for (let i = 0; i < n - 1; i++) {
		dx[i] = p[i + 1][0] - p[i][0];
		slope[i] = (p[i + 1][1] - p[i][1]) / dx[i];
	}
	const t = p.map((_, i) => {
		if (i === 0) return slope[0];
		if (i === n - 1) return slope[n - 2];
		const [a, b] = [slope[i - 1], slope[i]];
		return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
	});
	let d = `M${p[0]}`;
	for (let i = 0; i < n - 1; i++)
		d += `C${p[i][0] + dx[i] / 3},${p[i][1] + (t[i] * dx[i]) / 3} ${p[i + 1][0] - dx[i] / 3},${p[i + 1][1] - (t[i + 1] * dx[i]) / 3} ${p[i + 1]}`;
	return d;
}

// a slice of a ring from angle a0 to a1 (clockwise from the top) with straight,
// evenly wide gaps to its neighbours
export function wedge(a0: number, a1: number, r0: number, r1: number): string {
	const gap = 4.5;
	// a lone slice would start and end at the same point, which draws nothing
	const end = Math.min(a1, a0 + 2 * Math.PI - 0.001);
	const inner = Math.asin(gap / r0);
	const outer = Math.asin(gap / r1);
	const at = (r: number, a: number) =>
		`${(r * Math.sin(a)).toFixed(2)},${(-r * Math.cos(a)).toFixed(2)}`;
	if (end - a0 < 2 * inner + 0.01) {
		const mid = (a0 + end) / 2;
		return `M${at(r0, mid)}L${at(r1, a0 + outer)}A${r1},${r1} 0 0 1 ${at(r1, Math.max(a0 + outer, end - outer))}Z`;
	}
	const big = end - a0 > Math.PI ? 1 : 0;
	return `M${at(r0, a0 + inner)}L${at(r1, a0 + outer)}A${r1},${r1} 0 ${big} 1 ${at(r1, end - outer)}L${at(r0, end - inner)}A${r0},${r0} 0 ${big} 0 ${at(r0, a0 + inner)}Z`;
}

export interface RingLabel {
	x: number;
	// baseline of the first of two lines
	y: number;
	anchor: "start" | "middle" | "end";
}

// puts a two-line label next to each slice of a ring centred on 0,0. the widest
// slices choose first; one that can't get a clear spot near its slice goes without
export function placeLabels(
	slices: { from: number; to: number; edge: number; width: number }[],
	ring: { radius: number; width: number; height: number },
): (RingLabel | undefined)[] {
	const TURN = 2 * Math.PI;
	const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
	const out: (RingLabel | undefined)[] = slices.map(() => undefined);

	const fits = ({ x, y, anchor }: RingLabel, own: number, w: number) => {
		const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
		const box = { x0, x1: x0 + w, y0: y - 14, y1: y + 21 };
		if (box.y0 < -ring.height / 2 || box.y1 > ring.height / 2) return;
		if (
			placed.some(
				(p) =>
					box.x0 < p.x1 + 8 &&
					p.x0 < box.x1 + 8 &&
					box.y0 < p.y1 + 2 &&
					p.y0 < box.y1 + 2,
			)
		)
			return;
		// slices past their target stick out of the ring
		for (const [i, s] of slices.entries()) {
			if (i === own || s.edge <= ring.radius) continue;
			for (const px of [0, 0.25, 0.5, 0.75, 1])
				for (const py of [box.y0, (box.y0 + box.y1) / 2, box.y1]) {
					const bx = box.x0 + px * w;
					const turn = (((Math.atan2(bx, -py) - s.from) % TURN) + TURN) % TURN;
					if (Math.hypot(bx, py) < s.edge + 6 && turn < s.to - s.from) return;
				}
		}
		return box;
	};

	const order = slices
		.map((s, i) => ({ s, i }))
		.sort((a, b) => b.s.to - b.s.from - (a.s.to - a.s.from));
	for (const { s, i } of order) {
		const mid = (s.from + s.to) / 2;
		const side = Math.sin(mid) >= 0 ? 1 : -1;
		const spots: RingLabel[] = [];
		for (const extra of [0, 8, 16, 24, 32]) {
			const r = s.edge + 16 + extra;
			const y = -r * Math.cos(mid);
			if (Math.abs(Math.sin(mid)) < 0.3)
				spots.push({
					x: r * Math.sin(mid),
					y: y + (y < 0 ? -18 : 12),
					anchor: "middle",
				});
			for (const slide of [0, 8, -8, 16, -16, 24, -24, 32, -32]) {
				const at = y + slide;
				if (Math.abs(at) > r) continue;
				spots.push({
					x: side * Math.sqrt(r * r - at * at),
					y: at - 2,
					anchor: side > 0 ? "start" : "end",
				});
			}
		}
		for (const spot of spots) {
			const box = fits(spot, i, s.width);
			if (!box) continue;
			placed.push(box);
			out[i] = spot;
			break;
		}
	}
	return out;
}

// two to four round gridline values inside a range
export function gridValues(lo: number, hi: number): number[] {
	const rough = (hi - lo) / 3;
	if (!(rough > 0)) return [lo];
	const unit = 10 ** Math.floor(Math.log10(rough));
	const step = unit * ([1, 2, 2.5, 5, 10].find((m) => m * unit >= rough) ?? 10);
	const values: number[] = [];
	for (let v = Math.ceil(lo / step) * step; v <= hi; v += step)
		values.push(Math.round(v * 100) / 100);
	return values;
}
