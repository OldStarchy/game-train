import { faBrush, faPen, faRotateLeft, faTrashCan } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useContext, useRef, useState, type PointerEvent } from 'react';
import {
	encodePoints,
	GRID,
	INK_NAMES,
	INKS,
	MAX_POINT_CHARS,
	MAX_STROKES,
	sizeOf,
	type Drawing,
	type Point,
	type Stroke,
	type Tool,
} from '../protocol/drawing';
import { simplify } from './drawingStrokes';
import { PAPER, Strokes } from './Picture';
import { PicturesContext } from './pictures';
import { useTypingReporter, type TypingStatus } from './typing';

const TOLERANCE = 1.2;
const TOOLS = [
	{ tool: 'pen', label: 'Pen', hint: 'in front', icon: faPen },
	{ tool: 'brush', label: 'Brush', hint: 'behind', icon: faBrush },
] as const;

/** Paper, a pen that draws in front, a brush that paints behind, and sixteen colours. */
export function DrawingPad({
	prompt,
	submitted,
	locked,
	onSubmit,
	onTyping,
}: {
	prompt: string;
	/** The drawing already sent, by id. */
	submitted: string | null;
	locked: boolean;
	onSubmit: (drawing: Drawing) => void;
	onTyping: ((status: TypingStatus) => void) | undefined;
}) {
	const sentBefore = useContext(PicturesContext)[submitted ?? ''];
	// null: untouched here, so whatever was sent (from before a reload, say).
	const [edited, setEdited] = useState<readonly Stroke[] | null>(null);
	const [sent, setSent] = useState<readonly Stroke[] | null>(null);
	const strokes = edited ?? sentBefore?.strokes ?? [];
	const [tool, setTool] = useState<Tool>('pen');
	const [inks, setInks] = useState<Record<Tool, number>>({ pen: 0, brush: 11 });
	const [line, setLine] = useState<readonly Point[] | null>(null);
	const drawing = useRef<{ pointer: number; points: Point[] } | null>(null);
	const typing = useTypingReporter(onTyping);

	const full = strokes.length >= MAX_STROKES || sizeOf(strokes) >= MAX_POINT_CHARS - 600;
	const changed = edited !== null && edited !== sent;
	const canSend = changed && strokes.length > 0 && !locked;

	const report = (next: readonly Stroke[], busy: boolean) => {
		// The reporter compares text; any two different drawings will do.
		typing.update(next === sent || next.length === 0 ? '' : 'drawing', null, busy);
	};
	const change = (next: readonly Stroke[]) => {
		setEdited(next);
		report(next, false);
	};

	const pointAt = (e: { clientX: number; clientY: number }, paper: Element): Point => {
		const box = paper.getBoundingClientRect();
		return {
			x: ((e.clientX - box.left) / box.width) * GRID,
			y: ((e.clientY - box.top) / box.height) * GRID,
		};
	};
	const start = (e: PointerEvent<SVGSVGElement>) => {
		// One finger draws; a second one resting on the screen doesn't.
		if (locked || full || drawing.current || e.button !== 0) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		drawing.current = { pointer: e.pointerId, points: [pointAt(e, e.currentTarget)] };
		setLine(drawing.current.points);
		report([...strokes, { tool, ink: 0, points: '' }], true);
	};
	const move = (e: PointerEvent<SVGSVGElement>) => {
		const current = drawing.current;
		if (current?.pointer !== e.pointerId) return;
		const native = e.nativeEvent;
		// Every point since the last frame, where the browser keeps them.
		const all = 'getCoalescedEvents' in native ? native.getCoalescedEvents() : [];
		for (const p of all.length > 0 ? all : [native])
			current.points.push(pointAt(p, e.currentTarget));
		setLine([...current.points]);
	};
	const finish = (e: PointerEvent<SVGSVGElement>) => {
		const current = drawing.current;
		if (current?.pointer !== e.pointerId) return;
		drawing.current = null;
		setLine(null);
		const room = MAX_POINT_CHARS - sizeOf(strokes);
		const points = encodePoints(simplify(current.points, TOLERANCE)).slice(0, room - (room % 3));
		change([...strokes, { tool, ink: inks[tool], points }]);
	};

	return (
		<div className="widget widget-drawing">
			<p className="widget-prompt">{prompt}</p>
			<svg
				className="picture paper"
				viewBox={PAPER}
				role="img"
				aria-label="Your drawing"
				onPointerDown={start}
				onPointerMove={move}
				onPointerUp={finish}
				onPointerCancel={finish}
			>
				<Strokes
					strokes={
						line ? [...strokes, { tool, ink: inks[tool], points: encodePoints(line) }] : strokes
					}
				/>
			</svg>
			{locked ? (
				<p className="muted">
					{submitted === null ? 'Time’s up.' : 'Time’s up. Your drawing was sent.'}
				</p>
			) : (
				<>
					<div className="draw-tools">
						<div role="radiogroup" aria-label="Tool" className="draw-row">
							{TOOLS.map((t) => (
								<button
									key={t.tool}
									type="button"
									role="radio"
									aria-checked={tool === t.tool}
									aria-label={`${t.label}, draws ${t.hint}`}
									className="tab"
									onClick={() => {
										setTool(t.tool);
									}}
								>
									<FontAwesomeIcon icon={t.icon} /> {t.label}
								</button>
							))}
						</div>
						<div className="draw-row">
							<button
								type="button"
								className="secondary"
								aria-label="Undo last stroke"
								disabled={strokes.length === 0}
								onClick={() => {
									change(strokes.slice(0, -1));
								}}
							>
								<FontAwesomeIcon icon={faRotateLeft} />
							</button>
							<button
								type="button"
								className="secondary"
								aria-label="Clear the paper"
								disabled={strokes.length === 0}
								onClick={() => {
									change([]);
								}}
							>
								<FontAwesomeIcon icon={faTrashCan} />
							</button>
						</div>
					</div>
					<div className="inks" role="radiogroup" aria-label={`${tool} colour`}>
						{INKS.map((colour, i) => (
							<button
								key={colour}
								type="button"
								role="radio"
								aria-checked={inks[tool] === i}
								aria-label={INK_NAMES[i]}
								style={{ background: colour }}
								onClick={() => {
									setInks({ ...inks, [tool]: i });
								}}
							/>
						))}
					</div>
					{full && <p className="muted">That’s all the ink there is.</p>}
					<button
						type="button"
						disabled={!canSend}
						onClick={() => {
							onSubmit({ strokes: [...strokes] });
							setEdited(strokes);
							setSent(strokes);
							typing.update('', null, false);
						}}
					>
						{submitted === null && sent === null
							? 'Send drawing'
							: changed
								? 'Send changes'
								: 'Sent'}
					</button>
				</>
			)}
		</div>
	);
}
