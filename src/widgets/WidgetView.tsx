import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { assertNever } from '../lib/assertNever';
import type { PromptBlock } from '../protocol/messages';
import type { WidgetInput } from '../protocol/widgetSchemas';
import { CustomWidgetView } from './CustomWidgetView';

/** What a widget can send back. Buzz timestamps are added by the session. */
export type WidgetEmit = (input: Exclude<WidgetInput, { kind: 'buzz' }> | { kind: 'buzz' }) => void;

/** Draft status of a text answer, reported so the host can see who's still writing. */
export interface TypingStatus {
	active: boolean;
	unsent: boolean;
}

/**
 * Renders one widget view on a player's device. Holds no game logic: it shows
 * the state the host sent and reports the player's input.
 */
export function WidgetView({
	view,
	emit,
	reportTyping,
}: {
	view: PromptBlock;
	emit: WidgetEmit;
	reportTyping?: (status: TypingStatus) => void;
}) {
	const { widget, state } = view;
	switch (widget.kind) {
		case 'text':
			return (
				<div className="widget widget-text">
					{widget.title && <h1>{widget.title}</h1>}
					<p className="widget-body">{widget.body}</p>
				</div>
			);
		case 'flash':
			return (
				<div
					className={`widget widget-flash flash-${widget.color} pattern-${widget.pattern}`}
					role="img"
					aria-label={widget.label ?? `${widget.color} screen`}
				>
					{widget.label && <p className="flash-label">{widget.label}</p>}
				</div>
			);
		case 'buzzer':
			return (
				<Buzzer
					// Remount per prompt so a new buzzer starts fresh.
					key={view.promptId}
					label={widget.label}
					status={state.kind === 'buzzer' ? state.status : 'locked'}
					onBuzz={() => {
						emit({ kind: 'buzz' });
					}}
				/>
			);
		case 'text-input':
			return (
				<TextAnswer
					key={view.promptId}
					prompt={widget.prompt}
					maxLength={widget.maxLength}
					submitted={state.kind === 'text-input' ? state.submitted : null}
					locked={state.kind === 'text-input' ? state.locked : true}
					onSubmit={(value) => {
						emit({ kind: 'text', value });
					}}
					onTyping={reportTyping}
				/>
			);
		case 'number-input':
			return (
				<NumberAnswer
					key={view.promptId}
					prompt={widget.prompt}
					unit={widget.unit}
					submitted={state.kind === 'number-input' ? state.submitted : null}
					locked={state.kind === 'number-input' ? state.locked : true}
					onSubmit={(value) => {
						emit({ kind: 'number', value });
					}}
				/>
			);
		case 'custom':
			return (
				<div className="widget widget-custom">
					<CustomWidgetView
						nodes={widget.children}
						onControl={(id, value) => {
							emit({ kind: 'control', id, ...(value !== undefined && { value }) });
						}}
					/>
				</div>
			);
		case 'choice': {
			const selected = state.kind === 'choice' ? state.selected : null;
			const locked = state.kind === 'choice' ? state.locked : true;
			return (
				<div className="widget widget-choice">
					<p className="widget-prompt">{widget.prompt}</p>
					<div className="choices">
						{widget.options.map((option, index) => (
							<button
								// Options are positional; the index is their identity.
								key={index}
								type="button"
								className="choice"
								aria-pressed={selected === index}
								disabled={locked}
								onClick={() => {
									emit({ kind: 'choice', index });
								}}
							>
								{option}
							</button>
						))}
					</div>
					{locked && <p className="muted">Answers are locked.</p>}
				</div>
			);
		}
		default:
			return assertNever(widget);
	}
}

function NumberAnswer({
	prompt,
	unit,
	submitted,
	locked,
	onSubmit,
}: {
	prompt: string;
	unit: string | undefined;
	submitted: number | null;
	locked: boolean;
	onSubmit: (value: number) => void;
}) {
	const [text, setText] = useState(submitted === null ? '' : String(submitted));
	// Thousands separators are how people write big numbers, not part of them.
	const value = Number(text.replace(/[,\s]/g, ''));
	const ok = text.trim() !== '' && Number.isFinite(value);

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (ok && !locked) onSubmit(value);
	}

	return (
		<form className="widget widget-answer" onSubmit={submit}>
			<label className="widget-prompt" htmlFor="number-answer">
				{prompt}
			</label>
			<span className="number-answer">
				<input
					id="number-answer"
					value={text}
					maxLength={24}
					inputMode="decimal"
					autoComplete="off"
					disabled={locked}
					onChange={(e) => {
						setText(e.target.value);
					}}
				/>
				{unit && <span className="muted">{unit}</span>}
			</span>
			<button type="submit" disabled={!ok || locked || value === submitted}>
				{submitted === null ? 'Send' : 'Change answer'}
			</button>
			{submitted !== null && (
				<p className="muted">
					Sent: {submitted}
					{unit ? ` ${unit}` : ''}
				</p>
			)}
			{locked && <p className="muted">Answers are locked.</p>}
		</form>
	);
}

const BUZZER_TEXT = {
	armed: 'BUZZ',
	pressed: 'Buzzed!',
	won: "You're first!",
	lost: 'Too slow',
	locked: 'Locked',
} as const;

function Buzzer({
	label,
	status,
	onBuzz,
}: {
	label: string | undefined;
	status: keyof typeof BUZZER_TEXT;
	onBuzz: () => void;
}) {
	// Show the press immediately rather than waiting for the host's reply.
	const [pressedLocally, setPressedLocally] = useState(false);
	const shown = status === 'armed' && pressedLocally ? 'pressed' : status;
	return (
		<div className="widget widget-buzzer">
			{label && <p className="widget-prompt">{label}</p>}
			<button
				type="button"
				className={`buzzer buzzer-${shown}`}
				disabled={shown !== 'armed'}
				// pointerdown fires sooner than click, which matters for a buzzer.
				onPointerDown={() => {
					if (shown !== 'armed') return;
					setPressedLocally(true);
					// Typed as always present, but iOS Safari doesn't have it.
					if ('vibrate' in navigator) navigator.vibrate(60);
					onBuzz();
				}}
			>
				{BUZZER_TEXT[shown]}
			</button>
		</div>
	);
}

function TextAnswer({
	prompt,
	maxLength,
	submitted,
	locked,
	onSubmit,
	onTyping,
}: {
	prompt: string;
	maxLength: number;
	submitted: string | null;
	locked: boolean;
	onSubmit: (value: string) => void;
	onTyping: ((status: TypingStatus) => void) | undefined;
}) {
	const [value, setValue] = useState(submitted ?? '');
	const trimmed = value.trim();
	const typing = useTypingReporter(onTyping);

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!trimmed || locked) return;
		onSubmit(trimmed);
		typing.update(trimmed, trimmed, false);
	}

	return (
		<form className="widget widget-text-input stack" onSubmit={submit}>
			<label className="widget-prompt" htmlFor="answer">
				{prompt}
			</label>
			<textarea
				id="answer"
				value={value}
				maxLength={maxLength}
				rows={3}
				disabled={locked}
				onChange={(e) => {
					setValue(e.target.value);
					typing.update(e.target.value.trim(), submitted, true);
				}}
			/>
			<button type="submit" disabled={locked || !trimmed || trimmed === submitted}>
				{submitted === null ? 'Send' : 'Change answer'}
			</button>
			{submitted !== null && <p className="muted">Sent: “{submitted}”</p>}
			{locked && <p className="muted">Answers are locked.</p>}
		</form>
	);
}

/** Stop counting as "typing" after this long without a key press. */
const IDLE_MS = 3000;
/** While typing, repeat the status this often so the host doesn't time it out. */
const REPEAT_MS = 2500;

/**
 * Reports draft status when it changes, repeats it while typing, and marks
 * typing as stopped once the player goes idle.
 */
function useTypingReporter(onTyping: ((status: TypingStatus) => void) | undefined) {
	const last = useRef<TypingStatus & { at: number }>({ active: false, unsent: false, at: 0 });
	const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	// Keep the latest callback without recreating the reporter.
	const onTypingRef = useRef(onTyping);
	useEffect(() => {
		onTypingRef.current = onTyping;
	});

	useEffect(
		() => () => {
			clearTimeout(idle.current);
		},
		[],
	);

	const [reporter] = useState(() => {
		const report = (active: boolean, unsent: boolean) => {
			const prev = last.current;
			const now = Date.now();
			const repeat = active && now - prev.at >= REPEAT_MS;
			if (prev.active === active && prev.unsent === unsent && !repeat) return;
			last.current = { active, unsent, at: now };
			onTypingRef.current?.({ active, unsent });
		};
		return {
			/** `draft` and `submitted` are trimmed; `keyPressed` is false when sending. */
			update(draft: string, submitted: string | null, keyPressed: boolean) {
				const unsent = draft !== '' && draft !== submitted;
				clearTimeout(idle.current);
				report(keyPressed, unsent);
				if (keyPressed) {
					idle.current = setTimeout(() => {
						report(false, unsent);
					}, IDLE_MS);
				}
			},
		};
	});

	return reporter;
}
