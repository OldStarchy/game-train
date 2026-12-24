import { useState, type SubmitEvent } from 'react';
import {
	DataKeySchema,
	definitionFor,
	gameViewFor,
	scopeOf,
	subjectKey,
	tagSources,
	type DataValue,
	type GameAction,
	type GameState,
	type Subject,
	type TagName,
	type Visibility,
} from '../../engine/game';
import { assertNever } from '../../lib/assertNever';
import { InfoBlockView } from '../../widgets/InfoBlockView';
import { ShowMore } from '../../widgets/ShowMore';
import { RecapView } from '../../widgets/RecapView';
import { WidgetView } from '../../widgets/WidgetView';
import type { PanelPlayer } from './ManualPanel';
import { Disclosure, Panel } from '../shared/Panel';

type Tab = 'players' | 'tags' | 'data' | 'rules' | 'preview' | 'raw';

const TABS: readonly [Tab, string][] = [
	['players', 'Players'],
	['tags', 'Tags'],
	['data', 'Data'],
	['rules', 'Rules'],
	['preview', 'Player view'],
	['raw', 'Raw state'],
];

const VISIBILITY: Record<Visibility, string> = {
	everyone: 'everyone',
	holders: 'holders',
	self: 'holder only',
	host: 'host only',
};

/**
 * Admin tools: everything the host's engine knows, laid open. Tags (who holds
 * what and why), game data (editable), and exactly what a player's screen
 * shows. Host-only: none of this is sent to players.
 */
export function InspectorPanel({
	state,
	dispatch,
	players,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	const [tab, setTab] = useState<Tab>('players');
	return (
		<Panel
			title="Inspector"
			hint="See and fix what's going on underneath"
			collapsible
			className="inspector"
		>
			<div className="tabs" role="tablist" aria-label="Inspector">
				{TABS.map(([t, label]) => (
					<button
						key={t}
						type="button"
						role="tab"
						aria-selected={tab === t}
						className="tab"
						onClick={() => {
							setTab(t);
						}}
					>
						{label}
					</button>
				))}
			</div>
			<div role="tabpanel">
				<TabBody tab={tab} state={state} dispatch={dispatch} players={players} />
			</div>
		</Panel>
	);
}

function TabBody({
	tab,
	state,
	dispatch,
	players,
}: {
	tab: Tab;
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	switch (tab) {
		case 'players':
			return <PlayersTab state={state} players={players} />;
		case 'tags':
			return <TagsTab state={state} players={players} />;
		case 'data':
			return <DataTab state={state} dispatch={dispatch} players={players} />;
		case 'rules':
			return <RulesTab state={state} players={players} />;
		case 'preview':
			return <PreviewTab state={state} players={players} />;
		case 'raw':
			return <pre className="raw">{JSON.stringify(state, null, 2)}</pre>;
		default:
			return assertNever(tab);
	}
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

function PlayersTab({ state, players }: { state: GameState; players: readonly PanelPlayer[] }) {
	if (players.length === 0) return <p className="muted">No players.</p>;
	return (
		<ShowMore items={players} limit={20} noun="players">
			{(visible) => (
				<table className="inspect-table">
					<thead>
						<tr>
							<th scope="col">Player</th>
							<th scope="col">Tags</th>
							<th scope="col">Data</th>
						</tr>
					</thead>
					<tbody>
						{visible.map((p) => {
							const sources = [...tagSources(state.tags, p.userId)];
							return (
								<tr key={p.userId}>
									<th scope="row">{p.name}</th>
									<td>
										{sources.length === 0 ? (
											<span className="muted">none</span>
										) : (
											<ul className="inspect-tags">
												{sources.map(([tag, via]) => (
													<li key={tag}>
														<code>{tag}</code>
														{via !== null && <span className="muted small"> via {via}</span>}
													</li>
												))}
											</ul>
										)}
									</td>
									<td>
										<DataList state={state} subject={{ player: p.userId }} />
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			)}
		</ShowMore>
	);
}

function DataList({ state, subject }: { state: GameState; subject: Subject }) {
	const entries = Object.entries(state.data[subjectKey(subject)] ?? {});
	if (entries.length === 0) return <span className="muted">none</span>;
	return (
		<dl className="inspect-data">
			{entries.map(([k, v]) => (
				<div key={k}>
					<dt>
						{k}
						{state.privateKeys.includes(k) && <span className="muted small"> (private)</span>}
					</dt>
					<dd>{formatValue(v)}</dd>
				</div>
			))}
		</dl>
	);
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

/** Every tag the game knows: created ones, and any held without being created. */
function allTags(state: GameState): TagName[] {
	const all = new Set<TagName>(state.tagNames);
	for (const list of Object.values(state.tags.players)) for (const t of list) all.add(t);
	for (const [holder, list] of Object.entries(state.tags.tags)) {
		all.add(holder);
		for (const t of list) all.add(t);
	}
	return [...all];
}

function TagsTab({ state, players }: { state: GameState; players: readonly PanelPlayer[] }) {
	const tags = allTags(state);
	if (tags.length === 0) return <p className="muted">No tags yet.</p>;
	const nameOf = (id: string) => players.find((p) => p.userId === id)?.name ?? id.slice(0, 8);
	const list = (items: readonly string[]) =>
		items.length > 0 ? items.join(', ') : <span className="muted">none</span>;
	return (
		<ShowMore items={tags} limit={20} noun="tags">
			{(visible) => (
				<table className="inspect-table">
					<thead>
						<tr>
							<th scope="col">Tag</th>
							<th scope="col">Visible to</th>
							<th scope="col">Put on players</th>
							<th scope="col">Put on tags</th>
							<th scope="col">Carries</th>
							<th scope="col">Everyone holding it</th>
							<th scope="col">Data</th>
						</tr>
					</thead>
					<tbody>
						{visible.map((tag) => {
							const def = definitionFor(state.tagDefs, tag);
							const definedBy = state.tagDefs[tag] ? null : def ? scopePattern(tag) : null;
							const direct = players.filter((p) => state.tags.players[p.userId]?.includes(tag));
							const onTags = Object.entries(state.tags.tags)
								.filter(([, carried]) => carried.includes(tag))
								.map(([holder]) => holder);
							const holders = players.filter((p) => tagSources(state.tags, p.userId).has(tag));
							return (
								<tr key={tag}>
									<th scope="row">
										<code>{tag}</code>
									</th>
									<td>
										{def ? VISIBILITY[def.visibility] : 'host only'}
										{definedBy && <span className="muted small"> (from {definedBy})</span>}
										{!def && <span className="muted small"> (no definition)</span>}
									</td>
									<td>{list(direct.map((p) => p.name))}</td>
									<td>{list(onTags)}</td>
									<td>{list(state.tags.tags[tag] ?? [])}</td>
									<td>{list(holders.map((p) => nameOf(p.userId)))}</td>
									<td>
										<DataList state={state} subject={{ tag }} />
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			)}
		</ShowMore>
	);
}

function scopePattern(tag: TagName): string | null {
	const scope = scopeOf(tag);
	return scope === null ? null : `${scope}::*`;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

/** Typed values from text: numbers, true/false, empty for null, anything else is text. */
export function parseValue(text: string): DataValue {
	const t = text.trim();
	if (t === '') return null;
	if (t === 'true') return true;
	if (t === 'false') return false;
	if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
	return text.slice(0, 200);
}

function formatValue(value: DataValue): string {
	if (value === null) return '—';
	return String(value);
}

function DataTab({
	state,
	dispatch,
	players,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	players: readonly PanelPlayer[];
}) {
	const subjects: { label: string; subject: Subject }[] = [
		{ label: 'Game', subject: 'game' },
		...players.map((p) => ({ label: p.name, subject: { player: p.userId } as const })),
		...allTags(state).map((t) => ({ label: t, subject: { tag: t } as const })),
	];
	const withData = subjects.filter(
		(s) => Object.keys(state.data[subjectKey(s.subject)] ?? {}).length > 0,
	);
	return (
		<div className="stack">
			{withData.length === 0 && <p className="muted">No game data yet.</p>}
			<ShowMore items={withData} limit={10} noun="subjects">
				{(visible) => (
					<>
						{visible.map(({ label, subject }) => (
							<section key={subjectKey(subject)} className="stack" aria-label={`Data for ${label}`}>
								<h3>{label}</h3>
								<table className="inspect-table">
									<tbody>
										{Object.entries(state.data[subjectKey(subject)] ?? {}).map(([key, value]) => (
											<DataRow
												key={key}
												label={label}
												dataKey={key}
												value={value}
												isPrivate={state.privateKeys.includes(key)}
												onSet={(v) => {
													dispatch({
														type: 'set-data',
														subject,
														key,
														value: v,
														label: `set ${label} ${key}`,
													});
												}}
												onDelete={() => {
													dispatch({ type: 'delete-data', subject, key });
												}}
												onPrivate={(p) => {
													dispatch({ type: 'set-private', key, private: p });
												}}
											/>
										))}
									</tbody>
								</table>
							</section>
						))}
					</>
				)}
			</ShowMore>
			<AddData subjects={subjects} dispatch={dispatch} />
		</div>
	);
}

function DataRow({
	label,
	dataKey,
	value,
	isPrivate,
	onSet,
	onDelete,
	onPrivate,
}: {
	label: string;
	dataKey: string;
	value: DataValue;
	isPrivate: boolean;
	onSet: (value: DataValue) => void;
	onDelete: () => void;
	onPrivate: (isPrivate: boolean) => void;
}) {
	const shown = value === null ? '' : String(value);
	const [text, setText] = useState(shown);
	// Follow outside changes (points awarded elsewhere) unless mid-edit.
	const [editing, setEditing] = useState(false);
	const current = editing ? text : shown;
	const commit = () => {
		setEditing(false);
		const next = parseValue(text);
		if (next !== value) onSet(next);
	};
	return (
		<tr>
			<th scope="row">
				<code>{dataKey}</code>
			</th>
			<td>
				<input
					aria-label={`${label} ${dataKey}`}
					value={current}
					maxLength={200}
					onFocus={() => {
						setText(shown);
						setEditing(true);
					}}
					onChange={(e) => {
						setText(e.target.value);
					}}
					onBlur={commit}
					onKeyDown={(e) => {
						if (e.key === 'Enter') e.currentTarget.blur();
						if (e.key === 'Escape') {
							setText(shown);
							setEditing(false);
							e.currentTarget.blur();
						}
					}}
				/>
				<span className="muted small"> {value === null ? 'empty' : typeof value}</span>
			</td>
			<td>
				<label className="check small">
					<input
						type="checkbox"
						checked={isPrivate}
						onChange={(e) => {
							onPrivate(e.target.checked);
						}}
					/>
					Host only
				</label>
			</td>
			<td>
				<button
					type="button"
					className="link small"
					aria-label={`Delete ${label} ${dataKey}`}
					onClick={onDelete}
				>
					Delete
				</button>
			</td>
		</tr>
	);
}

function AddData({
	subjects,
	dispatch,
}: {
	subjects: readonly { label: string; subject: Subject }[];
	dispatch: (action: GameAction) => void;
}) {
	const [subjectIndex, setSubjectIndex] = useState(0);
	const [key, setKey] = useState('');
	const [value, setValue] = useState('');
	const parsedKey = DataKeySchema.safeParse(key.trim());
	const target = subjects[subjectIndex] ?? subjects[0];
	const ok = parsedKey.success && target !== undefined;

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!ok) return;
		dispatch({
			type: 'set-data',
			subject: target.subject,
			key: parsedKey.data,
			value: parseValue(value),
			label: `set ${target.label} ${parsedKey.data}`,
		});
		setKey('');
		setValue('');
	}

	return (
		<form className="card stack" onSubmit={submit}>
			<h3>Add an entry</h3>
			<div className="inspect-add">
				<div className="field">
					<label htmlFor="add-data-subject">For</label>
					<select
						id="add-data-subject"
						value={subjectIndex}
						onChange={(e) => {
							setSubjectIndex(Number(e.target.value));
						}}
					>
						{subjects.map((s, i) => (
							<option key={subjectKey(s.subject)} value={i}>
								{s.label}
							</option>
						))}
					</select>
				</div>
				<div className="field">
					<label htmlFor="add-data-key">Key</label>
					<input
						id="add-data-key"
						value={key}
						maxLength={40}
						placeholder="lives"
						aria-invalid={key !== '' && !parsedKey.success}
						onChange={(e) => {
							setKey(e.target.value);
						}}
					/>
				</div>
				<div className="field">
					<label htmlFor="add-data-value">Value</label>
					<input
						id="add-data-value"
						value={value}
						maxLength={200}
						placeholder="3"
						onChange={(e) => {
							setValue(e.target.value);
						}}
					/>
				</div>
			</div>
			<p className="muted small">
				{key !== '' && !parsedKey.success
					? 'Keys are lowercase letters, digits, - and _.'
					: 'Numbers and true/false are stored as such; anything else is text.'}
			</p>
			<button type="submit" disabled={!ok}>
				Add entry
			</button>
		</form>
	);
}

// ---------------------------------------------------------------------------
// Player view
// ---------------------------------------------------------------------------

/** Exactly what a player's device is being sent, rendered as they'd see it. */
function PreviewTab({ state, players }: { state: GameState; players: readonly PanelPlayer[] }) {
	const [chosen, setChosen] = useState<string | null>(null);
	const player = players.find((p) => p.userId === chosen) ?? players[0];
	if (!player) return <p className="muted">No players.</p>;
	const view = gameViewFor(player.userId, { game: state, players });
	const blocks = view.screen === 'layout' ? view.blocks : [];
	return (
		<div className="stack">
			<div className="field">
				<label htmlFor="preview-player">As</label>
				<select
					id="preview-player"
					value={player.userId}
					onChange={(e) => {
						setChosen(e.target.value);
					}}
				>
					{players.map((p) => (
						<option key={p.userId} value={p.userId}>
							{p.name}
						</option>
					))}
				</select>
			</div>
			{/* A picture of their screen: not interactive. */}
			<div className="phone-preview" inert>
				{blocks.length === 0 && <p className="muted">Nothing showing.</p>}
				{blocks.map((b) =>
					b.kind === 'guide' ? null : b.kind === 'recap' ? (
						<RecapView key="recap" recap={b} onPage={() => undefined} />
					) : b.kind === 'info' ? (
						<InfoBlockView key={b.id} block={b} />
					) : (
						<WidgetView key={`prompt-${String(b.promptId)}`} view={b} emit={() => undefined} />
					),
				)}
			</div>
			<Disclosure summary="What's sent">
				<pre className="raw">{JSON.stringify(view, null, 2)}</pre>
			</Disclosure>
		</div>
	);
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** Rules running now (waiting) and what rules have logged. */
function RulesTab({ state, players }: { state: GameState; players: readonly PanelPlayer[] }) {
	const { threads, log, rules } = state.script;
	const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? id;
	const playerName = (id: string | null) =>
		id === null ? null : (players.find((p) => p.userId === id)?.name ?? 'someone');
	const newest = [...log].reverse();
	return (
		<div className="stack">
			<section className="stack" aria-label="Running rules">
				<h3>Running</h3>
				{threads.length === 0 ? (
					<p className="muted">No rules are waiting.</p>
				) : (
					<ul className="inspect-tags">
						{threads.map((t) => (
							<li key={t.id}>
								<strong>{ruleName(t.rule)}</strong>
								{playerName(t.eventPlayer) && <span> for {playerName(t.eventPlayer)}</span>}
								<span className="muted small">{t.wakeAt === null ? ' running' : ' waiting'}</span>
							</li>
						))}
					</ul>
				)}
			</section>
			<section className="stack" aria-label="Rules log">
				<h3>Log</h3>
				{newest.length === 0 ? (
					<p className="muted">Nothing logged yet.</p>
				) : (
					<ShowMore items={newest} limit={15} noun="entries">
						{(visible) => (
							<ol className="rule-log">
								{visible.map((entry, i) => (
									// The log has no ids; entries only ever get added.
									<li key={`${String(entry.at)}-${String(i)}`} className={entry.level}>
										<strong>{entry.rule}</strong> {entry.message}
									</li>
								))}
							</ol>
						)}
					</ShowMore>
				)}
			</section>
		</div>
	);
}
