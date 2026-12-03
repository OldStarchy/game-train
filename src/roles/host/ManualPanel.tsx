import { useState, type SubmitEvent } from 'react';
import type { DraftStatus } from './useManualGame';
import {
	rankBuzzes,
	type BuzzRank,
	type ManualAction,
	type ManualState,
	type Prompt,
} from '../../engine/segments/manual';
import { assertNever } from '../../lib/assertNever';
import { COLORS, type Color, type WidgetKind, type WidgetSpec } from '../../protocol/widgetSchemas';

export interface PanelPlayer {
	userId: string;
	name: string;
	avatar: string | null;
}

const KIND_LABELS: Record<WidgetKind, string> = {
	buzzer: 'Buzzer',
	'text-input': 'Answer',
	choice: 'Choice',
	text: 'Message',
	flash: 'Colour',
};

/** The host's improvisation toolkit: show anything on players' screens and score it. */
export function ManualPanel({
	state,
	dispatch,
	players,
	drafts,
}: {
	state: ManualState;
	dispatch: (action: ManualAction) => void;
	players: readonly PanelPlayer[];
	drafts: ReadonlyMap<string, DraftStatus>;
}) {
	const lastUndo = state.undo.at(-1);
	// Editing loads what's showing into the composer. Each edit gets a fresh
	// composer (keyed by `token`) so its fields start from the current widget.
	const [editing, setEditing] = useState<{ token: number; promptId: number } | null>(null);
	const editingPrompt = editing && state.prompt?.id === editing.promptId ? state.prompt : null;
	return (
		<section className="stack-lg panel">
			<div className="row">
				<h2>Game</h2>
				<button
					type="button"
					className="secondary small"
					disabled={!lastUndo}
					onClick={() => {
						dispatch({ type: 'undo' });
					}}
				>
					{lastUndo ? `Undo ${lastUndo.label}` : 'Undo'}
				</button>
			</div>
			{state.prompt && (
				<NowShowing
					prompt={state.prompt}
					players={players}
					drafts={drafts}
					dispatch={dispatch}
					onEdit={(promptId) => {
						setEditing({ token: Date.now(), promptId });
					}}
				/>
			)}
			<Composer
				key={editing?.token ?? 'new'}
				players={players}
				current={state.prompt}
				editing={editingPrompt}
				drafts={drafts}
				dispatch={dispatch}
				onStopEditing={() => {
					setEditing(null);
				}}
			/>
		</section>
	);
}

// ---------------------------------------------------------------------------
// Now showing
// ---------------------------------------------------------------------------

function NowShowing({
	prompt,
	players,
	drafts,
	dispatch,
	onEdit,
}: {
	prompt: Prompt;
	players: readonly PanelPlayer[];
	drafts: ReadonlyMap<string, DraftStatus>;
	dispatch: (action: ManualAction) => void;
	onEdit: (promptId: number) => void;
}) {
	const nameOf = (id: string) => players.find((p) => p.userId === id)?.name ?? 'Someone';
	const targeted =
		prompt.targets === 'all' ? players : players.filter((p) => prompt.targets.includes(p.userId));
	const award = (userId: string, points = 1) => {
		dispatch({
			type: 'award',
			userId,
			points,
			label: `${points > 0 ? '+' : ''}${points} ${nameOf(userId)}`,
		});
	};
	const { widget } = prompt;

	return (
		<div className="card stack">
			<div className="row">
				<p>
					<span className="muted">Showing </span>
					<strong>{describe(widget)}</strong>
					<span className="muted">
						{' '}
						to {prompt.targets === 'all' ? 'everyone' : targeted.map((p) => p.name).join(', ')}
					</span>
				</p>
			</div>

			{widget.kind === 'buzzer' && (
				<BuzzResults prompt={prompt} nameOf={nameOf} award={award} dispatch={dispatch} />
			)}

			{widget.kind === 'text-input' && (
				<ul className="results">
					{targeted.map((p) => {
						const r = prompt.responses[p.userId];
						const draft = drafts.get(p.userId);
						return (
							<li key={p.userId}>
								<span className="name">{p.name}</span>
								<span className={r ? 'answer' : 'muted'}>
									{r?.kind === 'text' ? r.value : 'No answer yet'}
									<DraftBadge draft={draft} answered={r !== undefined} locked={prompt.locked} />
								</span>
								<button
									type="button"
									className="secondary small"
									onClick={() => {
										award(p.userId);
									}}
								>
									+1
								</button>
							</li>
						);
					})}
				</ul>
			)}

			{widget.kind === 'choice' && (
				<ul className="results">
					{widget.options.map((option, index) => {
						const pickers = targeted.filter((p) => {
							const r = prompt.responses[p.userId];
							return r?.kind === 'choice' && r.index === index;
						});
						return (
							// Options are positional; the index is their identity.
							<li key={index}>
								<span className="name">
									{option} <span className="muted">({pickers.length})</span>
								</span>
								<span className="answer">{pickers.map((p) => p.name).join(', ')}</span>
								<button
									type="button"
									className="secondary small"
									disabled={pickers.length === 0}
									onClick={() => {
										for (const p of pickers) award(p.userId);
									}}
								>
									+1 each
								</button>
							</li>
						);
					})}
				</ul>
			)}

			<div className="actions">
				{(widget.kind === 'text-input' || widget.kind === 'choice' || widget.kind === 'buzzer') && (
					<button
						type="button"
						className="secondary"
						disabled={prompt.locked}
						onClick={() => {
							dispatch({ type: 'lock' });
						}}
					>
						{prompt.locked ? 'Locked' : 'Lock answers'}
					</button>
				)}
				<button
					type="button"
					className="secondary"
					onClick={() => {
						onEdit(prompt.id);
					}}
				>
					Edit
				</button>
				<button
					type="button"
					className="secondary"
					onClick={() => {
						dispatch({ type: 'clear' });
					}}
				>
					Clear screens
				</button>
			</div>
		</div>
	);
}

/** "typing…" / "unsent text" next to a player's answer. */
function DraftBadge({
	draft,
	answered,
	locked,
}: {
	draft: DraftStatus | undefined;
	answered: boolean;
	locked: boolean;
}) {
	if (!draft || locked) return null;
	if (draft.active)
		return <span className="draft typing"> {answered ? 'editing…' : 'typing…'}</span>;
	if (draft.unsent)
		return <span className="draft"> {answered ? 'unsent changes' : 'unsent text'}</span>;
	return null;
}

function BuzzResults({
	prompt,
	nameOf,
	award,
	dispatch,
}: {
	prompt: Prompt;
	nameOf: (id: string) => string;
	award: (userId: string, points?: number) => void;
	dispatch: (action: ManualAction) => void;
}) {
	const { buzz } = prompt;
	const ranks = rankBuzzes(buzz);
	const judging = buzz.judgeAt !== null && buzz.winner === null;

	// One status line that changes in place, so the layout doesn't jump.
	let status: string;
	if (buzz.winner !== null) status = `${nameOf(buzz.winner)} was first`;
	else if (judging) status = 'Judging… waiting a moment for presses still on their way';
	else status = 'Waiting for someone to buzz…';

	return (
		<div className="stack">
			<p className={buzz.winner === null ? 'muted' : undefined} role="status">
				{status}
			</p>
			{ranks.length > 0 && (
				<ol className="results">
					{ranks.map((r) => (
						<li key={r.userId} className={r.winner ? 'winner' : undefined}>
							<span className="name">{nameOf(r.userId)}</span>
							<span className="muted">{buzzDetail(r)}</span>
						</li>
					))}
				</ol>
			)}
			{buzz.winner !== null && (
				<div className="actions">
					<button
						type="button"
						onClick={() => {
							if (buzz.winner) award(buzz.winner);
						}}
					>
						Correct: +1 {nameOf(buzz.winner)}
					</button>
					<button
						type="button"
						className="secondary"
						onClick={() => {
							dispatch({ type: 'rearm' });
						}}
					>
						Wrong: let others buzz
					</button>
				</div>
			)}
			{buzz.excluded.length > 0 && (
				<p className="muted">Locked out: {buzz.excluded.map(nameOf).join(', ')}</p>
			)}
		</div>
	);
}

function buzzDetail(r: BuzzRank): string {
	if (r.behindMs === null) return r.late ? 'buzzed (too late)' : 'buzzed';
	if (r.winner) return 'first';
	const behind = `+${String(Math.round(r.behindMs))} ms`;
	if (r.late) return `${behind} · after judging closed`;
	if (r.tooCloseToCall) return `${behind} · too close to call`;
	return behind;
}

function describe(widget: WidgetSpec): string {
	switch (widget.kind) {
		case 'buzzer':
			return widget.label ? `buzzer: “${widget.label}”` : 'buzzer';
		case 'text-input':
			return `question: “${widget.prompt}”`;
		case 'choice':
			return `choice: “${widget.prompt}”`;
		case 'text':
			return widget.title ? `message: “${widget.title}”` : 'message';
		case 'flash':
			return `${widget.color} ${widget.pattern === 'solid' ? 'screen' : widget.pattern}`;
		default:
			return assertNever(widget);
	}
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

/** Players who would lose text they've typed but not sent if the prompt were replaced. */
function playersWithUnsentText(
	prompt: Prompt | null,
	drafts: ReadonlyMap<string, DraftStatus>,
	players: readonly PanelPlayer[],
): PanelPlayer[] {
	if (prompt?.widget.kind !== 'text-input' || prompt.locked) return [];
	return players.filter((p) => {
		const targeted = prompt.targets === 'all' || prompt.targets.includes(p.userId);
		return targeted && drafts.get(p.userId)?.unsent === true;
	});
}

interface ComposerFields {
	kind: WidgetKind;
	prompt: string;
	body: string;
	options: string;
	color: Color;
	pattern: 'solid' | 'pulse' | 'strobe';
	maxLength: number;
	everyone: boolean;
	chosen: readonly string[];
}

const BLANK: ComposerFields = {
	kind: 'buzzer',
	prompt: '',
	body: '',
	options: '',
	color: 'blue',
	pattern: 'solid',
	maxLength: 140,
	everyone: true,
	chosen: [],
};

/** Composer fields that recreate what a prompt is showing. */
function fieldsFrom(prompt: Prompt): ComposerFields {
	const w = prompt.widget;
	const targets = {
		everyone: prompt.targets === 'all',
		chosen: prompt.targets === 'all' ? [] : prompt.targets,
	};
	switch (w.kind) {
		case 'buzzer':
			return { ...BLANK, ...targets, kind: w.kind, prompt: w.label ?? '' };
		case 'text-input':
			return { ...BLANK, ...targets, kind: w.kind, prompt: w.prompt, maxLength: w.maxLength };
		case 'choice':
			return {
				...BLANK,
				...targets,
				kind: w.kind,
				prompt: w.prompt,
				options: w.options.join('\n'),
			};
		case 'text':
			return { ...BLANK, ...targets, kind: w.kind, prompt: w.title ?? '', body: w.body };
		case 'flash':
			return {
				...BLANK,
				...targets,
				kind: w.kind,
				prompt: w.label ?? '',
				color: w.color,
				pattern: w.pattern,
			};
		default:
			return assertNever(w);
	}
}

function buildWidget(f: ComposerFields): WidgetSpec | null {
	const label = f.prompt.trim() || undefined;
	const optionList = f.options
		.split('\n')
		.map((o) => o.trim())
		.filter(Boolean)
		.slice(0, 8);
	switch (f.kind) {
		case 'buzzer':
			return { kind: f.kind, ...(label && { label }) };
		case 'text-input':
			return label ? { kind: f.kind, prompt: label, maxLength: f.maxLength } : null;
		case 'choice':
			return label && optionList.length >= 2
				? { kind: f.kind, prompt: label, options: optionList }
				: null;
		case 'text':
			return f.body.trim()
				? { kind: f.kind, body: f.body.trim(), ...(label && { title: label }) }
				: null;
		case 'flash':
			return { kind: f.kind, color: f.color, pattern: f.pattern, ...(label && { label }) };
		default:
			return assertNever(f.kind);
	}
}

function Composer({
	players,
	current,
	editing,
	drafts,
	dispatch,
	onStopEditing,
}: {
	players: readonly PanelPlayer[];
	/** What's showing now, if anything. */
	current: Prompt | null;
	/** Set when the host chose to edit what's showing. */
	editing: Prompt | null;
	drafts: ReadonlyMap<string, DraftStatus>;
	dispatch: (action: ManualAction) => void;
	onStopEditing: () => void;
}) {
	const [fields, setFields] = useState<ComposerFields>(() =>
		editing ? fieldsFrom(editing) : BLANK,
	);
	// Set when showing something new would discard players' unsent text.
	const [confirming, setConfirming] = useState<readonly PanelPlayer[] | null>(null);
	const set = (patch: Partial<ComposerFields>) => {
		setFields((f) => ({ ...f, ...patch }));
		setConfirming(null);
	};

	const { kind, everyone, chosen } = fields;
	const widget = buildWidget(fields);
	const targets = everyone ? ('all' as const) : chosen;
	const canSend = widget !== null && (everyone || chosen.length > 0);
	// Updating keeps answers and drafts, so it's only offered for the same kind of widget.
	const canUpdate = canSend && current?.widget.kind === kind;
	const label = KIND_LABELS[kind].toLowerCase();

	function update() {
		if (!widget || !canUpdate) return;
		dispatch({ type: 'update', widget, targets });
		setConfirming(null);
		onStopEditing();
	}

	function showNew(confirmed: boolean) {
		if (!widget || !canSend) return;
		const atRisk = playersWithUnsentText(current, drafts, players);
		if (atRisk.length > 0 && !confirmed) {
			setConfirming(atRisk);
			return;
		}
		dispatch({ type: 'push', widget, targets });
		setConfirming(null);
		onStopEditing();
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (editing) update();
		else showNew(false);
	}

	const promptLabel: Record<WidgetKind, string> = {
		buzzer: 'Label (optional)',
		'text-input': 'Question',
		choice: 'Question',
		text: 'Title (optional)',
		flash: 'Label (optional)',
	};

	return (
		<form className="card stack" onSubmit={submit}>
			{editing && (
				<div className="row">
					<p>
						<strong>Editing what's showing</strong>
					</p>
					<button type="button" className="link" onClick={onStopEditing}>
						Cancel
					</button>
				</div>
			)}

			<div className="tabs" role="tablist">
				{(Object.keys(KIND_LABELS) as WidgetKind[]).map((k) => (
					<button
						key={k}
						type="button"
						role="tab"
						aria-selected={kind === k}
						className="tab"
						onClick={() => {
							set({ kind: k });
						}}
					>
						{KIND_LABELS[k]}
					</button>
				))}
			</div>

			<label htmlFor="composer-prompt">{promptLabel[kind]}</label>
			<input
				id="composer-prompt"
				value={fields.prompt}
				maxLength={kind === 'text-input' || kind === 'choice' ? 300 : 80}
				onChange={(e) => {
					set({ prompt: e.target.value });
				}}
			/>

			{kind === 'text' && (
				<>
					<label htmlFor="composer-body">Message</label>
					<textarea
						id="composer-body"
						rows={3}
						maxLength={500}
						value={fields.body}
						onChange={(e) => {
							set({ body: e.target.value });
						}}
					/>
				</>
			)}

			{kind === 'choice' && (
				<>
					<label htmlFor="composer-options">Options, one per line (2–8)</label>
					<textarea
						id="composer-options"
						rows={4}
						value={fields.options}
						onChange={(e) => {
							set({ options: e.target.value });
						}}
					/>
				</>
			)}

			{kind === 'flash' && (
				<>
					<div className="swatches" role="radiogroup" aria-label="Colour">
						{COLORS.map((c) => (
							<button
								key={c}
								type="button"
								role="radio"
								aria-checked={fields.color === c}
								aria-label={c}
								className={`swatch flash-${c}`}
								onClick={() => {
									set({ color: c });
								}}
							/>
						))}
					</div>
					<div className="tabs" role="radiogroup" aria-label="Pattern">
						{(['solid', 'pulse', 'strobe'] as const).map((p) => (
							<button
								key={p}
								type="button"
								role="radio"
								aria-checked={fields.pattern === p}
								className="tab"
								onClick={() => {
									set({ pattern: p });
								}}
							>
								{p}
							</button>
						))}
					</div>
				</>
			)}

			<fieldset className="targets">
				<legend>Show to</legend>
				<label className="check">
					<input
						type="checkbox"
						checked={everyone}
						onChange={(e) => {
							set({ everyone: e.target.checked });
						}}
					/>
					Everyone
				</label>
				{!everyone && (
					<div className="chips">
						{players.map((p) => (
							<button
								key={p.userId}
								type="button"
								className="chip"
								aria-pressed={chosen.includes(p.userId)}
								onClick={() => {
									set({
										chosen: chosen.includes(p.userId)
											? chosen.filter((id) => id !== p.userId)
											: [...chosen, p.userId],
									});
								}}
							>
								{p.avatar ? `${p.avatar} ` : ''}
								{p.name}
							</button>
						))}
					</div>
				)}
			</fieldset>

			{confirming ? (
				<div className="confirm stack" role="alert">
					<p>
						{confirming.map((p) => p.name).join(', ')} {confirming.length === 1 ? 'has' : 'have'}{' '}
						typed an answer but not sent it. Showing something new will discard it.
					</p>
					<div className="actions">
						{canUpdate && (
							<button type="button" onClick={update}>
								Update instead (keep answers)
							</button>
						)}
						<button
							type="button"
							className="danger"
							onClick={() => {
								showNew(true);
							}}
						>
							Show new {label} anyway
						</button>
						<button
							type="button"
							className="secondary"
							onClick={() => {
								setConfirming(null);
							}}
						>
							Cancel
						</button>
					</div>
				</div>
			) : editing ? (
				<div className="actions">
					<button type="submit" disabled={!canUpdate}>
						Update (keep answers)
					</button>
					<button
						type="button"
						className="secondary"
						disabled={!canSend}
						onClick={() => {
							showNew(false);
						}}
					>
						Show as new
					</button>
				</div>
			) : (
				<button type="submit" disabled={!canSend}>
					Show {label}
				</button>
			)}
		</form>
	);
}
