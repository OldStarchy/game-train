import { useContext, useMemo } from 'react';
import { decodePoints, GRID, INKS, WIDTHS, type Stroke } from '../protocol/drawing';
import { PicturesContext } from './pictures';

/** A stroke as an SVG path; a dot is a line that goes nowhere, which round caps draw. */
function pathOf(points: string): string {
	const [first, ...rest] = decodePoints(points);
	if (!first) return '';
	const line = (rest.length > 0 ? rest : [first]).map((p) => `L${String(p.x)} ${String(p.y)}`);
	return `M${String(first.x)} ${String(first.y)}${line.join('')}`;
}

function StrokePath({ stroke }: { stroke: Stroke }) {
	const d = useMemo(() => pathOf(stroke.points), [stroke.points]);
	return <path d={d} stroke={INKS[stroke.ink]} strokeWidth={WIDTHS[stroke.tool]} />;
}

/** A drawing's strokes: everything brushed, then everything penned. */
export function Strokes({ strokes }: { strokes: readonly Stroke[] }) {
	return (['brush', 'pen'] as const).map((tool) => (
		<g key={tool} fill="none" strokeLinecap="round" strokeLinejoin="round">
			{strokes.map(
				// Strokes are only ever added or taken off the end.
				(s, i) => s.tool === tool && <StrokePath key={i} stroke={s} />,
			)}
		</g>
	));
}

export const PAPER = `0 0 ${String(GRID)} ${String(GRID)}`;

/** A drawing by id, or blank paper until this device has been sent it. */
export function Picture({ id, label = 'A drawing' }: { id: string; label?: string }) {
	const drawing = useContext(PicturesContext)[id];
	return (
		<svg className="picture" viewBox={PAPER} role="img" aria-label={label}>
			{drawing && <Strokes strokes={drawing.strokes} />}
		</svg>
	);
}
