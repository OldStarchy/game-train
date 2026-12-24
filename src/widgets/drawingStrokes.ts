import type { Point } from '../protocol/drawing';

/**
 * The fewest points that stay within `tolerance` of a line as drawn
 * (Ramer–Douglas–Peucker). Fingers report far more points than show.
 */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
	const keep = new Set([0, points.length - 1]);
	const spans: [number, number][] = [[0, points.length - 1]];
	for (let span = spans.pop(); span; span = spans.pop()) {
		const [from, to] = span;
		const a = points[from];
		const b = points[to];
		if (!a || !b) continue;
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		let furthest = -1;
		let distance = tolerance;
		for (let i = from + 1; i < to; i++) {
			const p = points[i];
			if (!p) continue;
			const away =
				length === 0
					? Math.hypot(p.x - a.x, p.y - a.y)
					: Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length;
			if (away > distance) {
				distance = away;
				furthest = i;
			}
		}
		if (furthest === -1) continue;
		keep.add(furthest);
		spans.push([from, furthest], [furthest, to]);
	}
	return points.filter((_, i) => keep.has(i));
}
