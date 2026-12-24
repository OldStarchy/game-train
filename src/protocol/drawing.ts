import { z } from 'zod';

/**
 * Drawings: strokes on a square sheet of paper. Two layers, as in party games
 * where it has to look good fast: the brush always paints behind, the pen
 * always draws in front, whatever order they were used in.
 */

export const INKS = [
	'#1b1b1f',
	'#6b6f7a',
	'#b9bdc7',
	'#ffffff',
	'#8b1e2d',
	'#ef3e4a',
	'#ff8a1f',
	'#ffd60a',
	'#2e7d32',
	'#7ed957',
	'#12a5a5',
	'#6ec6ff',
	'#1f5fe0',
	'#7a3cf0',
	'#ff6fb5',
	'#a5673f',
] as const;
export const INK_NAMES = [
	'black',
	'grey',
	'light grey',
	'white',
	'dark red',
	'red',
	'orange',
	'yellow',
	'dark green',
	'light green',
	'teal',
	'light blue',
	'blue',
	'purple',
	'pink',
	'brown',
] as const;

export type Tool = 'pen' | 'brush';

/** Points are on a grid of this many steps each way. */
export const GRID = 512;
/** Stroke widths, in grid steps. */
export const WIDTHS: Record<Tool, number> = { pen: 5, brush: 44 };

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Characters per point: 9 bits each for x and y. */
const POINT_CHARS = 3;
/** All strokes' points together, so a drawing fits comfortably in one message. */
export const MAX_POINT_CHARS = 24_000;
export const MAX_STROKES = 400;

export interface Point {
	x: number;
	y: number;
}

export function encodePoints(points: readonly Point[]): string {
	const step = (n: number) => Math.max(0, Math.min(GRID - 1, Math.round(n)));
	return points
		.map((p) => {
			const bits = step(p.x) * GRID + step(p.y);
			return [bits >> 12, (bits >> 6) & 63, bits & 63].map((i) => ALPHABET.charAt(i)).join('');
		})
		.join('');
}

export function decodePoints(encoded: string): Point[] {
	const points: Point[] = [];
	for (let i = 0; i + POINT_CHARS <= encoded.length; i += POINT_CHARS) {
		let bits = 0;
		for (let j = 0; j < POINT_CHARS; j++)
			bits = bits * 64 + Math.max(0, ALPHABET.indexOf(encoded.charAt(i + j)));
		points.push({ x: Math.floor(bits / GRID), y: bits % GRID });
	}
	return points;
}

export const StrokeSchema = z.object({
	tool: z.enum(['pen', 'brush']),
	ink: z
		.number()
		.int()
		.min(0)
		.max(INKS.length - 1),
	points: z
		.string()
		.max(MAX_POINT_CHARS)
		.regex(/^(?:[A-Za-z0-9_-]{3})+$/, 'Not a stroke'),
});
export type Stroke = z.infer<typeof StrokeSchema>;

export const DrawingSchema = z.object({
	strokes: z
		.array(StrokeSchema)
		.min(1)
		.max(MAX_STROKES)
		.refine((s) => sizeOf(s) <= MAX_POINT_CHARS, 'Drawing is too detailed'),
});
export type Drawing = z.infer<typeof DrawingSchema>;

export function sizeOf(strokes: readonly Stroke[]): number {
	return strokes.reduce((sum, s) => sum + s.points.length, 0);
}

/** Identifies a drawing kept by the host; devices are sent each one once. */
export const PictureIdSchema = z.string().regex(/^pic-\d{1,9}$/);
