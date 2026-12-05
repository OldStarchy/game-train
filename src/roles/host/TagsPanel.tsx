import { useState, type SubmitEvent } from 'react';
import {
	definitionFor,
	scopeOf,
	scoreOf,
	TagNameSchema,
	valueOf,
	type GameAction,
	type GameState,
	type TagName,
	type Visibility,
} from '../../engine/game';
import type { PanelPlayer } from './ManualPanel';

const TEAM_SCOPE = 'team';

const VISIBILITY_LABELS: Record<Visibility, string> = {
	everyone: 'Everyone sees who has it',
	holders: 'Holders see each other',
	self: 'Holders see only themselves',
	host: 'Only the host',
};

const VISIBILITIES = Object.keys(VISIBILITY_LABELS) as readonly Visibility[];

/** Teams and tags: who is on which team, team scores, and secret roles. */
export function TagsPanel({
	state,
	dispatch,
	players,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	const teams = state.tagNames.filter((t) => scopeOf(t) === TEAM_SCOPE);
	const others = state.tagNames.filter((t) => scopeOf(t) !== TEAM_SCOPE);
	const holds = (userId: string, tag: TagName) =>
		state.tags.players[userId]?.includes(tag) ?? false;
	const teamOf = (userId: string) => teams.find((t) => holds(userId, t));

	return (
		<section className="stack-lg panel" aria-labelledby="tags-heading">
			<h2 id="tags-heading">Teams and tags</h2>

			{teams.length === 0 ? (
				<MakeTeams dispatch={dispatch} />
			) : (
				<ul className="teams">
					{teams.map((team) => {
						const name = valueOf(team);
						const members = players.filter((p) => holds(p.userId, team));
						const award = (points: number) => {
							dispatch({
								type: 'award',
								subject: { tag: team },
								points,
								label: `${points > 0 ? '+' : ''}${points} team ${name}`,
							});
						};
						return (
							<li key={team} className="card stack">
								<div className="row">
									<strong>Team {name}</strong>
									<span className="score-controls">
										<button
											type="button"
											className="secondary small"
											aria-label={`Take a point from team ${name}`}
											onClick={() => {
												award(-1);
											}}
										>
											−
										</button>
										<span className="score" aria-label={`Team ${name} score`}>
											{scoreOf(state, { tag: team })}
										</span>
										<button
											type="button"
											className="secondary small"
											aria-label={`Give a point to team ${name}`}
											onClick={() => {
												award(1);
											}}
										>
											+
										</button>
									</span>
								</div>
								<p className="muted small">
									{members.length > 0 ? members.map((p) => p.name).join(', ') : 'No players yet'}
								</p>
								{others.length > 0 && (
									<TagChips
										label={`Tags on team ${name}`}
										tags={others}
										has={(t) => state.tags.tags[team]?.includes(t) ?? false}
										toggle={(t, add) => {
											dispatch({ type: 'tag', on: { tag: team }, tag: t, add });
										}}
									/>
								)}
							</li>
						);
					})}
				</ul>
			)}

			{players.length > 0 && (teams.length > 0 || others.length > 0) && (
				<ul className="stack tag-players">
					{players.map((p) => {
						const team = teamOf(p.userId);
						return (
							<li key={p.userId} className="stack">
								<div className="row">
									<span>
										{p.avatar ? `${p.avatar} ` : ''}
										{p.name}
									</span>
									{teams.length > 0 && (
										<select
											aria-label={`Team for ${p.name}`}
											value={team ?? ''}
											onChange={(e) => {
												const next = e.target.value;
												if (next) dispatch({ type: 'move-to', player: p.userId, tag: next });
												else if (team)
													dispatch({
														type: 'tag',
														on: { player: p.userId },
														tag: team,
														add: false,
													});
											}}
										>
											<option value="">No team</option>
											{teams.map((t) => (
												<option key={t} value={t}>
													{valueOf(t)}
												</option>
											))}
										</select>
									)}
								</div>
								{others.length > 0 && (
									<TagChips
										label={`Tags for ${p.name}`}
										tags={others}
										has={(t) => holds(p.userId, t)}
										toggle={(t, add) => {
											dispatch({ type: 'tag', on: { player: p.userId }, tag: t, add });
										}}
									/>
								)}
							</li>
						);
					})}
				</ul>
			)}

			{others.length > 0 && (
				<ul className="chips" aria-label="Tags">
					{others.map((t) => (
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

			<NewTag existing={state.tagNames} dispatch={dispatch} />
		</section>
	);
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
	const names = text
		.split(',')
		.map((n) => n.trim().toLowerCase())
		.filter(Boolean);
	const invalid = names.find((n) => !TagNameSchema.safeParse(`${TEAM_SCOPE}::${n}`).success);
	const unique = new Set(names).size === names.length;
	const ok = names.length >= 2 && names.length <= 8 && !invalid && unique;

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
				maxLength={200}
				aria-invalid={!ok}
				aria-describedby="team-names-hint"
				onChange={(e) => {
					setText(e.target.value);
				}}
			/>
			<p id="team-names-hint" className="muted small">
				{invalid
					? `“${invalid}” can only use lowercase letters, digits and hyphens.`
					: !unique
						? 'Each team needs a different name.'
						: 'Between 2 and 8 teams. Everyone can see which team each player is on.'}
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
