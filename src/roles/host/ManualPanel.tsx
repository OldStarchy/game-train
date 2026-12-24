import { useState, type SubmitEvent } from 'react';
import type { DraftStatus } from './useGame';
import { playerMatches, selectorError, type GameAction, type GameState } from '../../engine/game';
import {
	isTargeted,
	promptFor,
	rankBuzzes,
	type BuzzRank,
	type ManualAction,
	type Prompt,
	type StagedPrompt,
	type Targets,
} from '../../engine/segments/manual';
import { Picture } from '../../widgets/Picture';
import { assertNever } from '../../lib/assertNever';
import { COLORS, type Color, type WidgetKind, type WidgetSpec } from '../../protocol/widgetSchemas';
import { Panel } from '../shared/Panel';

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
	'number-input': 'Number',
	drawing: 'Drawing',
	picture: 'Picture',
	custom: 'Widget',
};

/** Give points to one or more players as one undoable step. */
type Award = (userIds: readonly string[], points?: number) => void;

/** What the composer is editing: a live prompt, a staged one, or nothing (new). */
type Editing =
	| { token: number; kind: 'live'; id: number }
	| { token: number; kind: 'staged'; id: number }
	| null;

/** The host's improvisation toolkit: show anything on players' screens and score it. */
export function ManualPanel({
	state,
	dispatch,
	players,
	drafts,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
	drafts: ReadonlyMap<string, DraftStatus>;
}) {
	const lastUndo = state.undo.at(-1);
	const { prompts, staged } = state.manual;
	// Editing loads a prompt into the composer. Each edit gets a fresh composer
	// (keyed by `token`) so its fields start from that prompt.
	const [editing, setEditing] = useState<Editing>(null);
	const editingSource =
		editing?.kind === 'live'
			? prompts.find((p) => p.id === editing.id)
			: editing?.kind === 'staged'
				? staged.find((p) => p.id === editing.id)
				: undefined;
	const manual = (action: ManualAction) => {
		dispatch({ type: 'manual', action });
	};
	const matches = (userId: string, selector: string) => playerMatches(state, userId, selector);
	const shownTo = (userId: string) => promptFor(state.manual, userId, matches);
	const award: Award = (userIds, points = 1) => {
		const names = userIds.map((id) => players.find((p) => p.userId === id)?.name ?? 'Someone');
		dispatch({
			type: 'award',
			subjects: userIds.map((id) => ({ player: id })),
			points,
			label: `${points > 0 ? '+' : ''}${points} ${names.join(', ')}`,
		});
	};
	const edit = (kind: 'live' | 'staged', id: number) => {
		setEditing((prev) => ({ token: (prev?.token ?? 0) + 1, kind, id }));
	};
	return (
		<Panel
			// A programme with controls of its own is run from those; this is for
			// stepping outside it.
			{...(state.admin.some((a) => a.kind === 'controls')
				? { title: 'Improvise', hint: 'Show anything, any time', collapsible: true }
				: { title: 'Game' })}
			actions={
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
			}
		>
			{prompts.length > 0 && (
				<div className="stack">
					<div className="row">
						<h3>Showing now</h3>
						<button
							type="button"
							className="secondary small"
							onClick={() => {
								manual({ type: 'clear' });
							}}
						>
							Clear screens
						</button>
					</div>
					{prompts.map((prompt) => (
						<NowShowing
							key={prompt.id}
							prompt={prompt}
							players={players}
							seenBy={players.filter((p) => shownTo(p.userId)?.id === prompt.id)}
							drafts={drafts}
							dispatch={manual}
							award={award}
							onEdit={() => {
								edit('live', prompt.id);
							}}
						/>
					))}
				</div>
			)}
			{staged.length > 0 && (
				<NextScene
					staged={staged}
					players={players}
					matches={matches}
					drafts={drafts}
					dispatch={manual}
					onEdit={(id) => {
						edit('staged', id);
					}}
				/>
			)}
			<Composer
				key={editing?.token ?? 'new'}
				players={players}
				widgets={state.widgets}
				editing={
					editingSource && editing
						? { kind: editing.kind, id: editing.id, source: editingSource }
						: null
				}
				drafts={drafts}
				matches={matches}
				shownTo={shownTo}
				dispatch={manual}
				onStopEditing={() => {
					setEditing(null);
				}}
			/>
		</Panel>
	);
}

function selectorOf(targets: Targets): string | null {
	return typeof targets === 'object' && 'selector' in targets ? targets.selector : null;
}

/** How the panel describes who a prompt is for. */
function describeTargets(
	targets: Targets,
	players: readonly PanelPlayer[],
	matches: (userId: string, selector: string) => boolean,
): string {
	if (targets === 'all') return 'everyone';
	if (targets === 'screens') return 'the shared screen';
	const names = (list: readonly PanelPlayer[]) =>
		list.length > 0 ? list.map((p) => p.name).join(', ') : 'nobody yet';
	if ('selector' in targets) {
		return `${targets.selector} (${names(players.filter((p) => matches(p.userId, targets.selector)))})`;
	}
	return names(players.filter((p) => targets.includes(p.userId)));
}

/**
 * Players who'd lose text they've typed but not sent if `targets` were shown
 * something new: their current prompt is an open question with an unsent draft.
 */
function playersWithUnsentText(
	targets: Targets,
	players: readonly PanelPlayer[],
	drafts: ReadonlyMap<string, DraftStatus>,
	matches: (userId: string, selector: string) => boolean,
	shownTo: (userId: string) => Prompt | null,
): PanelPlayer[] {
	return players.filter((p) => {
		const shown = shownTo(p.userId);
		return (
			(shown?.widget.kind === 'text-input' || shown?.widget.kind === 'drawing') &&
			!shown.locked &&
			drafts.get(p.userId)?.unsent === true &&
			isTargeted({ targets }, p.userId, matches)
		);
	});
}

// ---------------------------------------------------------------------------
// Next scene
// ---------------------------------------------------------------------------

/** Prompts staged to be published together, replacing everything showing. */
function NextScene({
	staged,
	players,
	matches,
	drafts,
	dispatch,
	onEdit,
}: {
	staged: readonly StagedPrompt[];
	players: readonly PanelPlayer[];
	matches: (userId: string, selector: string) => boolean;
	drafts: ReadonlyMap<string, DraftStatus>;
	dispatch: (action: ManualAction) => void;
	onEdit: (stagedId: number) => void;
}) {
	const [confirming, setConfirming] = useState(false);
	// Publishing replaces every screen, so anyone's unsent text would be lost.
	const atRisk = players.filter((p) => drafts.get(p.userId)?.unsent === true);
	const publish = (confirmed: boolean) => {
		if (atRisk.length > 0 && !confirmed) {
			setConfirming(true);
			return;
		}
		dispatch({ type: 'publish' });
		setConfirming(false);
	};
	return (
		<div className="card stack scene" aria-labelledby="next-scene-heading">
			<h3 id="next-scene-heading">Next scene</h3>
			<p className="muted small">
				Publishing replaces everything showing. Players not in the scene see nothing.
			</p>
			<ul className="results">
				{staged.map((s) => (
					<li key={s.id}>
						<span className="name">{describe(s.widget)}</span>
						<span className="muted">to {describeTargets(s.targets, players, matches)}</span>
						<span className="actions">
							<button
								type="button"
								className="secondary small"
								onClick={() => {
									onEdit(s.id);
								}}
							>
								Edit
							</button>
							<button
								type="button"
								className="secondary small"
								aria-label={`Remove ${describe(s.widget)} from the scene`}
								onClick={() => {
									dispatch({ type: 'unstage', stagedId: s.id });
								}}
							>
								Remove
							</button>
						</span>
					</li>
				))}
			</ul>
			{confirming ? (
				<div className="confirm stack" role="alert">
					<p>
						{atRisk.map((p) => p.name).join(', ')} {atRisk.length === 1 ? 'has' : 'have'} typed an
						answer but not sent it. Publishing will discard it.
					</p>
					<div className="actions">
						<button
							type="button"
							className="danger"
							onClick={() => {
								publish(true);
							}}
						>
							Publish anyway
						</button>
						<button
							type="button"
							className="secondary"
							onClick={() => {
								setConfirming(false);
							}}
						>
							Cancel
						</button>
					</div>
				</div>
			) : (
				<button
					type="button"
					onClick={() => {
						publish(false);
					}}
				>
					Publish scene ({staged.length})
				</button>
			)}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Now showing
// ---------------------------------------------------------------------------

function NowShowing({
	prompt,
	players,
	seenBy,
	drafts,
	dispatch,
	award,
	onEdit,
}: {
	prompt: Prompt;
	players: readonly PanelPlayer[];
	/** Players for whom this is the newest prompt aimed at them. */
	seenBy: readonly PanelPlayer[];
	drafts: ReadonlyMap<string, DraftStatus>;
	dispatch: (action: ManualAction) => void;
	award: Award;
	onEdit: () => void;
}) {
	const nameOf = (id: string) => players.find((p) => p.userId === id)?.name ?? 'Someone';
	const { widget } = prompt;
	const targeted = seenBy;
	const audience =
		prompt.targets === 'screens'
			? 'the shared screen'
			: prompt.targets === 'all' && seenBy.length === players.length
				? 'everyone'
				: seenBy.length > 0
					? seenBy.map((p) => p.name).join(', ')
					: 'nobody (newer prompts cover everyone it was for)';

	return (
		<div className="card stack showing">
			<div className="row">
				<p>
					<strong>{describe(widget)}</strong>
					<span className="muted">
						{' '}
						to {audience}
						{selectorOf(prompt.targets) !== null && ` · ${selectorOf(prompt.targets) ?? ''}`}
					</span>
				</p>
			</div>

			{widget.kind === 'buzzer' && (
				<BuzzResults prompt={prompt} nameOf={nameOf} award={award} dispatch={dispatch} />
			)}

			{widget.kind === 'drawing' && (
				<ul className="drawings">
					{targeted.map((p) => {
						const r = prompt.responses[p.userId];
						const show = (targets: Targets) => {
							if (r?.kind !== 'picture') return;
							dispatch({
								type: 'push',
								targets,
								widget: { kind: 'picture', picture: r.picture, caption: p.name },
							});
						};
						return (
							<li key={p.userId} className="stack">
								<span className="name">
									{p.name}
									<DraftBadge
										draft={drafts.get(p.userId)}
										answered={r !== undefined}
										locked={prompt.locked}
										drawing
									/>
								</span>
								{r?.kind === 'picture' ? (
									<>
										<Picture id={r.picture} label={`${p.name}’s drawing`} />
										<span className="actions">
											<button
												type="button"
												className="secondary small"
												aria-label={`+1 ${p.name}`}
												onClick={() => {
													award([p.userId]);
												}}
											>
												+1
											</button>
											<button
												type="button"
												className="secondary small"
												aria-label={`Put ${p.name}’s drawing on the shared screen`}
												onClick={() => {
													show('screens');
												}}
											>
												To the TV
											</button>
										</span>
									</>
								) : (
									<span className="muted small">Nothing yet</span>
								)}
							</li>
						);
					})}
				</ul>
			)}

			{(widget.kind === 'text-input' || widget.kind === 'number-input') && (
				<ul className="results">
					{targeted.map((p) => {
						const r = prompt.responses[p.userId];
						const draft = drafts.get(p.userId);
						return (
							<li key={p.userId}>
								<span className="name">{p.name}</span>
								<span className={r ? 'answer' : 'muted'}>
									{r?.kind === 'text' || r?.kind === 'number' ? r.value : 'No answer yet'}
									<DraftBadge draft={draft} answered={r !== undefined} locked={prompt.locked} />
								</span>
								<button
									type="button"
									className="secondary small"
									onClick={() => {
										award([p.userId]);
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
										award(pickers.map((p) => p.userId));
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
				{['text-input', 'number-input', 'choice', 'buzzer', 'drawing'].includes(widget.kind) && (
					<button
						type="button"
						className="secondary"
						disabled={prompt.locked}
						onClick={() => {
							dispatch({ type: 'lock', promptId: prompt.id });
						}}
					>
						{prompt.locked ? 'Locked' : 'Lock answers'}
					</button>
				)}
				<button type="button" className="secondary" onClick={onEdit}>
					Edit
				</button>
				<button
					type="button"
					className="secondary"
					onClick={() => {
						dispatch({ type: 'clear', promptId: prompt.id });
					}}
				>
					Take down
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
	drawing = false,
}: {
	draft: DraftStatus | undefined;
	answered: boolean;
	locked: boolean;
	drawing?: boolean;
}) {
	if (!draft || locked) return null;
	if (draft.active)
		return (
			<span className="draft typing">
				{' '}
				{answered ? 'editing…' : drawing ? 'drawing…' : 'typing…'}
			</span>
		);
	if (draft.unsent)
		return (
			<span className="draft">
				{' '}
				{answered ? 'unsent changes' : drawing ? 'not sent yet' : 'unsent text'}
			</span>
		);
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
	award: Award;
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
							if (buzz.winner) award([buzz.winner]);
						}}
					>
						Correct: +1 {nameOf(buzz.winner)}
					</button>
					<button
						type="button"
						className="secondary"
						onClick={() => {
							dispatch({ type: 'rearm', promptId: prompt.id });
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

function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function describe(widget: WidgetSpec): string {
	switch (widget.kind) {
		case 'buzzer':
			return widget.label ? `buzzer: “${widget.label}”` : 'buzzer';
		case 'text-input':
		case 'number-input':
			return `question: “${widget.prompt}”`;
		case 'drawing':
			return `drawing: “${widget.prompt}”`;
		case 'picture':
			return `drawing${widget.caption ? `: “${widget.caption}”` : ''}`;
		case 'custom':
			return `widget: “${widget.widget}”`;
		case 'choice':
			return `choice: “${widget.prompt}”`;
		case 'text':
			return `message: “${widget.title ?? clip(widget.body, 40)}”`;
		case 'flash':
			return `${widget.color} ${widget.pattern === 'solid' ? 'screen' : widget.pattern}`;
		default:
			return assertNever(widget);
	}
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

type TargetMode = 'all' | 'screens' | 'players' | 'selector';

interface ComposerFields {
	kind: WidgetKind;
	prompt: string;
	body: string;
	options: string;
	color: Color;
	pattern: 'solid' | 'pulse' | 'strobe';
	maxLength: number;
	/** For a custom widget or a picture: its id. */
	widget: string;
	targetMode: TargetMode;
	chosen: readonly string[];
	selector: string;
}

const BLANK: ComposerFields = {
	kind: 'buzzer',
	prompt: '',
	body: '',
	options: '',
	color: 'blue',
	pattern: 'solid',
	maxLength: 140,
	widget: '',
	targetMode: 'all',
	chosen: [],
	selector: '',
};

function targetFieldsFrom(
	targets: Targets,
): Pick<ComposerFields, 'targetMode' | 'chosen' | 'selector'> {
	if (targets === 'all' || targets === 'screens')
		return { targetMode: targets, chosen: [], selector: '' };
	if ('selector' in targets)
		return { targetMode: 'selector', chosen: [], selector: targets.selector };
	return { targetMode: 'players', chosen: targets, selector: '' };
}

/** The targets the composer's fields describe, or an error to show instead. */
function targetsFrom(f: ComposerFields): { targets: Targets } | { error: string | null } {
	switch (f.targetMode) {
		case 'all':
		case 'screens':
			return { targets: f.targetMode };
		case 'players':
			return f.chosen.length > 0 ? { targets: f.chosen } : { error: null };
		case 'selector': {
			const selector = f.selector.trim();
			if (!selector) return { error: null };
			const error = selectorError(selector);
			return error ? { error } : { targets: { selector } };
		}
		default:
			return assertNever(f.targetMode);
	}
}

/** Composer fields that recreate what a prompt is showing. */
function fieldsFrom(prompt: { widget: WidgetSpec; targets: Targets }): ComposerFields {
	const w = prompt.widget;
	const targets = targetFieldsFrom(prompt.targets);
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
		case 'number-input':
			return { ...BLANK, ...targets, kind: w.kind, prompt: w.prompt, body: w.unit ?? '' };
		case 'drawing':
			return { ...BLANK, ...targets, kind: w.kind, prompt: w.prompt };
		case 'picture':
			return {
				...BLANK,
				...targets,
				kind: w.kind,
				prompt: w.caption ?? '',
				widget: w.picture,
			};
		case 'custom':
			return { ...BLANK, ...targets, kind: w.kind, widget: w.widget };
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
		case 'number-input': {
			const unit = f.body.trim().slice(0, 12);
			return label ? { kind: f.kind, prompt: label, ...(unit && { unit }) } : null;
		}
		case 'drawing':
			return label ? { kind: f.kind, prompt: label } : null;
		case 'picture':
			return { kind: f.kind, picture: f.widget, ...(label && { caption: label }) };
		case 'custom':
			return f.widget ? { kind: f.kind, widget: f.widget } : null;
		default:
			return assertNever(f.kind);
	}
}

function Composer({
	players,
	widgets,
	editing,
	drafts,
	matches,
	shownTo,
	dispatch,
	onStopEditing,
}: {
	players: readonly PanelPlayer[];
	/** The programme's custom widgets. */
	widgets: GameState['widgets'];
	/** Set when the host chose to edit a live or staged prompt. */
	editing: { kind: 'live' | 'staged'; id: number; source: Prompt | StagedPrompt } | null;
	drafts: ReadonlyMap<string, DraftStatus>;
	/** Whether a player matches a tag selector. */
	matches: (userId: string, selector: string) => boolean;
	/** The prompt a player is shown now. */
	shownTo: (userId: string) => Prompt | null;
	dispatch: (action: ManualAction) => void;
	onStopEditing: () => void;
}) {
	const [fields, setFields] = useState<ComposerFields>(() =>
		editing ? fieldsFrom(editing.source) : BLANK,
	);
	// Set when showing something new would discard players' unsent text.
	const [confirming, setConfirming] = useState<readonly PanelPlayer[] | null>(null);
	const set = (patch: Partial<ComposerFields>) => {
		setFields((f) => ({ ...f, ...patch }));
		setConfirming(null);
	};

	const { kind, targetMode, chosen } = fields;
	const widget = buildWidget(fields);
	const resolved = targetsFrom(fields);
	const targets = 'targets' in resolved ? resolved.targets : null;
	const selectorMatches =
		typeof targets === 'object' && targets !== null && 'selector' in targets
			? players.filter((p) => matches(p.userId, targets.selector))
			: null;
	const kinds = (Object.keys(KIND_LABELS) as WidgetKind[]).filter(
		// A picture is shown from where it was drawn, then edited here like anything else.
		(k) => (k !== 'custom' || widgets.length > 0) && (k !== 'picture' || kind === 'picture'),
	);
	const canSend = widget !== null && targets !== null;
	// Updating keeps answers and drafts, so it's only offered for the same kind of widget.
	const canUpdate = canSend && editing?.kind === 'live' && editing.source.widget.kind === kind;
	const label = KIND_LABELS[kind].toLowerCase();

	function update() {
		if (!widget || !targets || !canUpdate) return;
		dispatch({ type: 'update', promptId: editing.id, widget, targets });
		setConfirming(null);
		onStopEditing();
	}

	function showNew(confirmed: boolean) {
		if (!widget || !targets) return;
		const atRisk = playersWithUnsentText(targets, players, drafts, matches, shownTo);
		if (atRisk.length > 0 && !confirmed) {
			setConfirming(atRisk);
			return;
		}
		dispatch({ type: 'push', widget, targets });
		setConfirming(null);
		onStopEditing();
	}

	function stage() {
		if (!widget || !targets) return;
		if (editing?.kind === 'staged') {
			dispatch({ type: 'update-staged', stagedId: editing.id, widget, targets });
		} else {
			dispatch({ type: 'stage', widget, targets });
		}
		setConfirming(null);
		onStopEditing();
		if (!editing) setFields((f) => ({ ...f, prompt: '', body: '', options: '' }));
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (editing?.kind === 'live') update();
		else if (editing?.kind === 'staged') stage();
		else showNew(false);
	}

	const promptLabel: Record<WidgetKind, string> = {
		buzzer: 'Label (optional)',
		'text-input': 'Question',
		choice: 'Question',
		text: 'Title (optional)',
		flash: 'Label (optional)',
		'number-input': 'Question',
		drawing: 'What to draw',
		picture: 'Caption (optional)',
		custom: 'Widget',
	};

	return (
		<form className="card stack" onSubmit={submit}>
			{editing && (
				<div className="row">
					<p>
						<strong>
							{editing.kind === 'live' ? "Editing what's showing" : 'Editing the next scene'}
						</strong>
					</p>
					<button type="button" className="link" onClick={onStopEditing}>
						Cancel
					</button>
				</div>
			)}

			<div className="tabs" role="tablist">
				{kinds.map((k) => (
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
			{kind === 'custom' ? (
				<select
					id="composer-prompt"
					value={fields.widget}
					onChange={(e) => {
						set({ widget: e.target.value });
					}}
				>
					<option value="">Choose a widget…</option>
					{widgets.map((w) => (
						<option key={w.id} value={w.id}>
							{w.name}
						</option>
					))}
				</select>
			) : (
				<input
					id="composer-prompt"
					value={fields.prompt}
					maxLength={kind === 'text' || kind === 'flash' ? 80 : 300}
					onChange={(e) => {
						set({ prompt: e.target.value });
					}}
				/>
			)}

			{kind === 'number-input' && (
				<>
					<label htmlFor="composer-unit">Unit (optional)</label>
					<input
						id="composer-unit"
						value={fields.body}
						maxLength={12}
						placeholder="km"
						onChange={(e) => {
							set({ body: e.target.value });
						}}
					/>
				</>
			)}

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
				<div className="tabs" role="radiogroup" aria-label="Show to">
					{(
						[
							['all', 'Everyone'],
							['screens', 'Shared screen'],
							['players', 'Choose players'],
							['selector', 'Tags'],
						] as const
					).map(([mode, text]) => (
						<button
							key={mode}
							type="button"
							role="radio"
							aria-checked={targetMode === mode}
							className="tab"
							onClick={() => {
								set({ targetMode: mode });
							}}
						>
							{text}
						</button>
					))}
				</div>
				{targetMode === 'players' && (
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
				{targetMode === 'selector' && (
					<>
						<label htmlFor="composer-selector">Tag selector</label>
						<input
							id="composer-selector"
							value={fields.selector}
							maxLength={200}
							placeholder="team::red | captain"
							aria-invalid={'error' in resolved && resolved.error !== null}
							aria-describedby="composer-selector-hint"
							onChange={(e) => {
								set({ selector: e.target.value });
							}}
						/>
						<p id="composer-selector-hint" className="muted small">
							{'error' in resolved && resolved.error
								? resolved.error
								: selectorMatches
									? `Matches ${selectorMatches.length > 0 ? selectorMatches.map((p) => p.name).join(', ') : 'nobody yet'}`
									: 'Combine tags with & (and), | (or), ! (not) and parentheses.'}
						</p>
					</>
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
			) : editing?.kind === 'live' ? (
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
			) : editing?.kind === 'staged' ? (
				<button type="submit" disabled={!canSend}>
					Save to next scene
				</button>
			) : (
				<div className="actions">
					<button type="submit" disabled={!canSend}>
						Show {label}
					</button>
					<button type="button" className="secondary" disabled={!canSend} onClick={stage}>
						Add to next scene
					</button>
				</div>
			)}
		</form>
	);
}
