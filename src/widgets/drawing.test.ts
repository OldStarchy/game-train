import { describe, expect, it } from 'vitest';
import { decodePoints, DrawingSchema, encodePoints, GRID } from '../protocol/drawing';
import { simplify } from './drawingStrokes';

describe('strokes', () => {
	it('survive the trip as text', () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: GRID - 1, y: GRID - 1 },
			{ x: 17, y: 400 },
		];
		expect(decodePoints(encodePoints(points))).toEqual(points);
		expect(encodePoints(points)).toHaveLength(9);
	});

	it('stay on the paper', () => {
		expect(decodePoints(encodePoints([{ x: -50, y: 9999 }]))).toEqual([{ x: 0, y: GRID - 1 }]);
	});

	it('lose only points that make no difference', () => {
		const straight = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i }));
		expect(simplify(straight, 1)).toEqual([straight[0], straight[49]]);
		const corner = [...straight, ...straight.map((p) => ({ x: 49 + p.x, y: 49 }))];
		expect(simplify(corner, 1)).toContainEqual({ x: 49, y: 49 });
		// Back where it started, but not a dot.
		const loop = [...straight, ...straight.toReversed()];
		expect(simplify(loop, 1)).toHaveLength(3);
		expect(simplify([{ x: 1, y: 1 }], 1)).toHaveLength(1);
	});

	it('are refused when there are too many', () => {
		const stroke = { tool: 'pen', ink: 0, points: 'AAA'.repeat(5000) };
		expect(DrawingSchema.safeParse({ strokes: [stroke] }).success).toBe(true);
		expect(DrawingSchema.safeParse({ strokes: [stroke, stroke] }).success).toBe(false);
		expect(DrawingSchema.safeParse({ strokes: [{ ...stroke, points: 'A"' }] }).success).toBe(false);
	});
});
