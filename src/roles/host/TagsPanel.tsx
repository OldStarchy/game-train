import { useState, type SubmitEvent } from 'react';
import {
	definitionFor,
	matchesPattern,
	scopeOf,
	subjectKey,
	TagNameSchema,
	valueOf,
	type CardField,
	type CardsWidget,
	type GameAction,
	type GameState,
	type TagName,
	type Visibility,
} from '../../engine/game';
import { assertNever } from '../../lib/assertNever';
import { ShowMore } from '../../widgets/ShowMore';
import type { PanelPlayer } from './ManualPanel';
import { Panel } from '../shared/Panel';

const TEAM_SCOPE = 'team';

const VISIBILITY_LABELS: Record<Visibility, string> = {
	everyone: 'Everyone sees who has it',
	holders: 'Holders see each other',
	self: 'Holders see only themselves',
	host: 'Only the host',
};

const VISIBILITIES = Object.keys(VISIBILITY_LABELS) as readonly Visibility[];

/** Tags: the game's admin widgets (team cards), who holds what, and new tags. */
export function TagsPanel({
	state,
	dispatch,
	players,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	const holds = (userId: string, tag: TagName) =>
		state.tags.players[userId]?.includes(tag) ?? false;
	// Scoped tags (`team::red`) are picked one per scope; the rest are toggles.
	const scopes = new Map<string, TagName[]>();
	const unscoped: TagName[] = [];
	for (const t of state.tagNames) {
		const scope = scopeOf(t);
		if (scope === null) unscoped.push(t);
		else scopes.set(scope, [...(scopes.get(scope) ?? []), t]);
	}
	const hasTeams = scopes.has(TEAM_SCOPE);

	return (
		<Panel title="Teams and tags" collapsible defaultOpen>
			{state.admin.map(
				(widget) =>
					// The programme's own controls have a panel of their own.
					widget.kind === 'cards' && (
						<TagCards
							key={widget.id}
							widget={widget}
							state={state}
							dispatch={dispatch}
							players={players}
						/>
					),
			)}

			{!hasTeams && <MakeTeams dispatch={dispatch} />}

			{players.length > 0 && state.tagNames.length > 0 && (
				<ShowMore items={players} limit={6} noun="players">
					{(visible) => (
						<ul className="stack tag-players" aria-label="Players' tags">
							{visible.map((p) => (
								<li key={p.userId} className="stack">
									<div className="row">
										<span>
											{p.avatar ? `${p.avatar} ` : ''}
											{p.name}
										</span>
										{[...scopes].map(([scope, tags]) => {
											const current = tags.find((t) => holds(p.userId, t));
											return (
												<select
													key={scope}
													aria-label={`${scope} for ${p.name}`}
													value={current ?? ''}
													onChange={(e) => {
														const next = e.target.value;
														if (next) dispatch({ type: 'move-to', player: p.userId, tag: next });
														else if (current)
															dispatch({
																type: 'tag',
																on: { player: p.userId },
																tag: current,
																add: false,
															});
													}}
												>
													<option value="">No {scope}</option>
													{tags.map((t) => (
														<option key={t} value={t}>
															{valueOf(t)}
														</option>
													))}
												</select>
											);
										})}
									</div>
									{unscoped.length > 0 && (
										<TagChips
											label={`Tags for ${p.name}`}
											tags={unscoped}
											has={(t) => holds(p.userId, t)}
											toggle={(t, add) => {
												dispatch({ type: 'tag', on: { player: p.userId }, tag: t, add });
											}}
										/>
									)}
								</li>
							))}
						</ul>
					)}
				</ShowMore>
			)}

			{state.tagNames.length > 0 && (
				<ShowMore items={state.tagNames} limit={16} noun="tags">
					{(visible) => (
						<ul className="chips" aria-label="Tags">
							{visible.map((t) => (
								<li key={t} className="chip static">
									{t}{' '}
									<span className="muted small">
										(
										{VISIBILITY_LABELS[
											definitionFor(state.tagDefs, t)?.visibility ?? 'host'
										].toLowerCase()}
										)
									</span>{' '}
									<button
										type="button"
										className="link small"
										aria-label={`Delete tag ${t}`}
										onClick={() => {
											dispatch({ type: 'delete-tag', name: t });
										}}
									>
										×
									</button>
								</li>
							))}
						</ul>
					)}
				</ShowMore>
			)}

			<NewTag existing={state.tagNames} dispatch={dispatch} />
		</Panel>
	);
}

/** One card per tag matching the widget's pattern, showing the fields it lists. */
function TagCards({
	widget,
	state,
	dispatch,
	players,
}: {
	widget: CardsWidget;
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	const tags = state.tagNames.filter((t) => matchesPattern(t, widget.pattern));
	if (tags.length === 0) return null;
	// Toggleable tags: anything outside the cards' own scope.
	const scope = scopeOf(tags[0] ?? '');
	const others = state.tagNames.filter((t) => scope === null || scopeOf(t) !== scope);
	return (
		<section className="stack" aria-label={widget.title}>
			<h3>{widget.title}</h3>
			<ShowMore items={tags} limit={8} noun="cards">
				{(visible) => (
					<ul className="tag-cards">
						{visible.map((tag) => (
							<li key={tag} className="card stack" aria-label={tag}>
								<strong>{valueOf(tag)}</strong>
								{widget.fields.map((field, i) => (
									// Fields are positional in the widget's definition.
									<CardFieldView
										key={i}
										field={field}
										tag={tag}
										others={others}
										state={state}
										dispatch={dispatch}
										players={players}
									/>
								))}
							</li>
						))}
					</ul>
				)}
			</ShowMore>
		</section>
	);
}

function CardFieldView({
	field,
	tag,
	others,
	state,
	dispatch,
	players,
}: {
	field: CardField;
	tag: TagName;
	others: readonly TagName[];
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	switch (field.kind) {
		case 'counter': {
			const raw = state.data[subjectKey({ tag })]?.[field.key];
			const value = typeof raw === 'number' ? raw : 0;
			const change = (by: number) => {
				dispatch({
					type: 'set-data',
					subject: { tag },
					key: field.key,
					value: value + by,
					label: `${by > 0 ? '+' : ''}${by} ${field.label.toLowerCase()} ${valueOf(tag)}`,
				});
			};
			return (
				<div className="row">
					<span className="muted">{field.label}</span>
					<span className="score-controls">
						<button
							type="button"
							className="secondary small"
							aria-label={`Take 1 from ${field.label} of ${tag}`}
							onClick={() => {
								change(-1);
							}}
						>
							−
						</button>
						<span className="score" aria-label={`${field.label} of ${tag}`}>
							{value}
						</span>
						<button
							type="button"
							className="secondary small"
							aria-label={`Add 1 to ${field.label} of ${tag}`}
							onClick={() => {
								change(1);
							}}
						>
							+
						</button>
					</span>
				</div>
			);
		}
		case 'members': {
			const members = players.filter((p) => state.tags.players[p.userId]?.includes(tag));
			return (
				<p className="muted small">
					{members.length > 0 ? members.map((p) => p.name).join(', ') : 'No players yet'}
				</p>
			);
		}
		case 'tags':
			if (others.length === 0) return null;
			return (
				<TagChips
					label={`Tags on ${tag}`}
					tags={others}
					has={(t) => state.tags.tags[tag]?.includes(t) ?? false}
					toggle={(t, add) => {
						dispatch({ type: 'tag', on: { tag }, tag: t, add });
					}}
				/>
			);
		default:
			return assertNever(field);
	}
}

function TagChips({
	label,
	tags,
	has,
	toggle,
}: {
	label: string;
	tags: readonly TagName[];
	has: (tag: TagName) => boolean;
	toggle: (tag: TagName, add: boolean) => void;
}) {
	return (
		<div className="chips" role="group" aria-label={label}>
			{tags.map((t) => {
				const on = has(t);
				return (
					<button
						key={t}
						type="button"
						className="chip"
						aria-pressed={on}
						onClick={() => {
							toggle(t, !on);
						}}
					>
						{t}
					</button>
				);
			})}
		</div>
	);
}

function MakeTeams({ dispatch }: { dispatch: (action: GameAction) => void }) {
	const [text, setText] = useState('red, blue');
	// Repeated names are the same team.
	const names = [
		...new Set(
			text
				.split(',')
				.map((n) => n.trim().toLowerCase())
				.filter(Boolean),
		),
	];
	const invalid = names.find((n) => !TagNameSchema.safeParse(`${TEAM_SCOPE}::${n}`).success);
	const ok = names.length > 0 && !invalid;

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (ok) dispatch({ type: 'make-teams', names });
	}

	return (
		<form className="card stack" onSubmit={submit}>
			<label htmlFor="team-names">Team names, separated by commas</label>
			<input
				id="team-names"
				value={text}
				aria-invalid={!ok}
				aria-describedby="team-names-hint"
				onChange={(e) => {
					setText(e.target.value);
				}}
			/>
			<p id="team-names-hint" className="muted small">
				{invalid
					? `“${invalid}” can only use lowercase letters, digits and hyphens.`
					: 'Everyone can see which team each player is on.'}
			</p>
			<button type="submit" disabled={!ok}>
				Make teams
			</button>
		</form>
	);
}

function NewTag({
	existing,
	dispatch,
}: {
	existing: readonly TagName[];
	dispatch: (action: GameAction) => void;
}) {
	const [name, setName] = useState('');
	const [visibility, setVisibility] = useState<Visibility>('self');
	const trimmed = name.trim().toLowerCase();
	const parsed = TagNameSchema.safeParse(trimmed);
	const taken = existing.includes(trimmed);
	const ok = trimmed !== '' && parsed.success && !taken;

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!ok) return;
		dispatch({ type: 'create-tag', name: trimmed, definition: { visibility } });
		setName('');
	}

	return (
		<form className="card stack" onSubmit={submit}>
			<label htmlFor="new-tag-name">New tag</label>
			<input
				id="new-tag-name"
				value={name}
				maxLength={40}
				placeholder="traitor"
				aria-invalid={trimmed !== '' && !ok}
				aria-describedby="new-tag-hint"
				onChange={(e) => {
					setName(e.target.value);
				}}
			/>
			<label htmlFor="new-tag-visibility">Who can see it</label>
			<select
				id="new-tag-visibility"
				value={visibility}
				onChange={(e) => {
					const next = VISIBILITIES.find((v) => v === e.target.value);
					if (next) setVisibility(next);
				}}
			>
				{VISIBILITIES.map((v) => (
					<option key={v} value={v}>
						{VISIBILITY_LABELS[v]}
					</option>
				))}
			</select>
			<p id="new-tag-hint" className="muted small">
				{taken
					? 'That tag already exists.'
					: trimmed !== '' && !parsed.success
						? 'Lowercase letters, digits and hyphens, optionally scope::value.'
						: 'Give it to players or teams once it exists.'}
			</p>
			<button type="submit" disabled={!ok}>
				Add tag
			</button>
		</form>
	);
}
