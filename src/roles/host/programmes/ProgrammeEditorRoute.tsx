import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { updateProgramme } from '../../../backend/programmes';
import { programmeRoute } from '../../../app/router';
import { useServices } from '../../../app/services';
import { gameViewFor, type GameAction, type GameState } from '../../../engine/game';
import {
	programmeFromState,
	ProgrammeSchema,
	stateFromProgramme,
	type Programme,
} from '../../../engine/programme';
import { monotonicNow } from '../../../lib/clock';
import { InfoBlockView } from '../../../widgets/InfoBlockView';
import { WidgetView } from '../../../widgets/WidgetView';
import { errorMessage } from '../../shared/messages';
import { RequireHost } from '../HostRoute';
import { InspectorPanel } from '../InspectorPanel';
import { ManualPanel, type PanelPlayer } from '../ManualPanel';
import { RuleButtons, RulesPanel } from '../rules/RulesPanel';
import { TagsPanel } from '../TagsPanel';
import { useGameEngine } from '../useGameEngine';
import { downloadHref, fileName, loadProgramme, startGameFrom, toSave } from './saving';

/** Edit a saved programme, and rehearse it with pretend players. */
export function ProgrammeEditorRoute() {
	const { programmeId } = programmeRoute.useParams();
	return (
		<main className="page wide">
			<p>
				<Link to="/host/programmes">← Programmes</Link>
			</p>
			<RequireHost>{() => <Loader key={programmeId} id={programmeId} />}</RequireHost>
		</main>
	);
}

function Loader({ id }: { id: string }) {
	const { client } = useServices();
	const [result, setResult] = useState<
		{ ok: true; programme: Programme } | { ok: false; error: string } | undefined
	>(undefined);

	useEffect(() => {
		const effect = { cancelled: false };
		loadProgramme(client, id)
			.then((r) => {
				if (!effect.cancelled) setResult(r);
			})
			.catch((e: unknown) => {
				if (!effect.cancelled) setResult({ ok: false, error: errorMessage(e) });
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, id]);

	if (result === undefined) return <p className="muted">Loading…</p>;
	if (!result.ok) {
		return (
			<p className="error" role="alert">
				{result.error}
			</p>
		);
	}
	return <ProgrammeEditor id={id} programme={result.programme} />;
}

/** Programme parts, compared to see whether there's anything unsaved. */
function snapshot(state: GameState, name: string, description: string): string {
	return JSON.stringify(programmeFromState(state, { name: name.trim(), description }));
}

/**
 * Actions on a rehearsal that change the programme itself (rules, which tags
 * exist and who sees them, tags on tags) are made to the programme too.
 * Everything else in a rehearsal is thrown away when it ends.
 */
const PROGRAMME_ACTIONS: ReadonlySet<GameAction['type']> = new Set([
	'set-rules',
	'create-tag',
	'delete-tag',
	'define-tag',
	'make-teams',
	'set-private',
]);

function changesProgramme(action: GameAction): boolean {
	return PROGRAMME_ACTIONS.has(action.type) || (action.type === 'tag' && 'tag' in action.on);
}

function ProgrammeEditor({ id, programme }: { id: string; programme: Programme }) {
	const { client } = useServices();
	const navigate = useNavigate();
	const [name, setName] = useState(programme.name);
	const [description, setDescription] = useState(programme.description);
	const setup = useGameEngine(() => stateFromProgramme(programme));
	const [saved, setSaved] = useState(() =>
		snapshot(stateFromProgramme(programme), programme.name, programme.description),
	);
	const [rehearsal, setRehearsal] = useState<number | null>(null);
	const [status, setStatus] = useState<
		{ kind: 'idle' | 'busy' } | { kind: 'error'; message: string }
	>({ kind: 'idle' });

	const current = snapshot(setup.state, name, description);
	const dirty = current !== saved;
	const parsed = useMemo(
		() =>
			ProgrammeSchema.safeParse(
				programmeFromState(setup.state, { name: name.trim(), description }),
			),
		[setup.state, name, description],
	);
	const problem = parsed.success
		? null
		: (parsed.error.issues[0]?.message ?? "This programme can't be saved yet.");

	// Unsaved work: ask before leaving the page.
	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => {
			e.preventDefault();
		};
		window.addEventListener('beforeunload', warn);
		return () => {
			window.removeEventListener('beforeunload', warn);
		};
	}, [dirty]);

	async function save() {
		if (!parsed.success) return;
		setStatus({ kind: 'busy' });
		try {
			await updateProgramme(client, id, toSave(parsed.data));
			setSaved(current);
			setStatus({ kind: 'idle' });
		} catch (e) {
			setStatus({ kind: 'error', message: errorMessage(e) });
		}
	}

	async function startGame() {
		if (!parsed.success) return;
		setStatus({ kind: 'busy' });
		try {
			const roomId = await startGameFrom(client, parsed.data, {
				name: parsed.data.name.slice(0, 60),
				autoApprove: false,
			});
			await navigate({ to: '/host/room/$roomId', params: { roomId } });
		} catch (e) {
			setStatus({ kind: 'error', message: errorMessage(e) });
		}
	}

	const busy = status.kind === 'busy';

	return (
		<div className="stack-lg">
			<header className="stack">
				<label htmlFor="programme-title" className="visually-hidden">
					Programme name
				</label>
				<input
					id="programme-title"
					className="title-input"
					value={name}
					maxLength={80}
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>
				<label htmlFor="programme-description">Description</label>
				<textarea
					id="programme-description"
					rows={2}
					maxLength={500}
					value={description}
					onChange={(e) => {
						setDescription(e.target.value);
					}}
				/>
				<div className="actions programme-actions">
					<button
						type="button"
						disabled={busy || !dirty || !parsed.success}
						onClick={() => void save()}
					>
						{dirty ? 'Save' : 'Saved'}
					</button>
					<button
						type="button"
						className="secondary"
						disabled={busy || !parsed.success}
						onClick={() => void startGame()}
					>
						Start a game with this
					</button>
					{parsed.success && (
						<a
							className="button secondary"
							download={fileName(parsed.data)}
							href={downloadHref(parsed.data)}
						>
							Download
						</a>
					)}
				</div>
				{problem && <p className="error small">{problem}</p>}
				{status.kind === 'error' && (
					<p className="error" role="alert">
						{status.message}
					</p>
				)}
			</header>

			{rehearsal === null ? (
				<>
					<section className="card stack rehearse-intro">
						<h2>Rehearse</h2>
						<p className="muted">
							Run the game with pretend players to try it out: show them prompts, press their
							buzzers, watch your rules. Changes to rules and tags you make while rehearsing are
							kept; scores, answers and anything else are thrown away when you stop.
						</p>
						<button
							type="button"
							className="secondary"
							onClick={() => {
								setRehearsal(Date.now());
							}}
						>
							Start rehearsing
						</button>
					</section>
					<TagsPanel state={setup.state} dispatch={setup.dispatch} players={[]} />
					<RulesPanel state={setup.state} dispatch={setup.dispatch} />
					<InspectorPanel state={setup.state} dispatch={setup.dispatch} players={[]} />
				</>
			) : (
				<Rehearsal
					key={rehearsal}
					base={setup.state}
					onProgrammeChange={setup.dispatch}
					onStop={() => {
						setRehearsal(null);
					}}
				/>
			)}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Rehearsal
// ---------------------------------------------------------------------------

const PRETEND_NAMES = ['Ava', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivy', 'Jo'];

/** Fixed ids, so a rehearsal can be repeated the same way. */
function pretendId(i: number): string {
	return `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
}

function pretendPlayers(count: number): PanelPlayer[] {
	return Array.from({ length: count }, (_, i) => ({
		userId: pretendId(i),
		name: PRETEND_NAMES[i] ?? `Player ${String(i + 1)}`,
		avatar: null,
	}));
}

function Rehearsal({
	base,
	onProgrammeChange,
	onStop,
}: {
	base: GameState;
	onProgrammeChange: (action: GameAction) => void;
	onStop: () => void;
}) {
	const game = useGameEngine(() => base);
	const [count, setCount] = useState(3);
	const players = useMemo(() => pretendPlayers(count), [count]);
	const { dispatch } = game;

	useEffect(() => {
		dispatch({ type: 'roster', players: players.map(({ userId, name }) => ({ userId, name })) });
	}, [dispatch, players]);

	const act = (action: GameAction) => {
		dispatch(action);
		if (changesProgramme(action)) onProgrammeChange(action);
	};

	return (
		<div className="stack-lg">
			<section className="card stack rehearsal-bar" aria-label="Rehearsal">
				<div className="row">
					<h2>Rehearsing</h2>
					<button type="button" className="secondary" onClick={onStop}>
						Stop rehearsing
					</button>
				</div>
				<p className="muted small">
					Rule and tag changes are kept in the programme. Everything else here is thrown away when
					you stop.
				</p>
				<div className="row">
					<span>Pretend players</span>
					<span className="score-controls">
						<button
							type="button"
							className="secondary small"
							aria-label="One fewer pretend player"
							disabled={count <= 1}
							onClick={() => {
								setCount((n) => n - 1);
							}}
						>
							−
						</button>
						<span className="score" aria-label="Pretend players">
							{count}
						</span>
						<button
							type="button"
							className="secondary small"
							aria-label="One more pretend player"
							disabled={count >= PRETEND_NAMES.length}
							onClick={() => {
								setCount((n) => n + 1);
							}}
						>
							+
						</button>
					</span>
				</div>
			</section>

			<section className="pretend-phones" aria-label="Pretend players' phones">
				{players.map((p) => (
					<PretendPhone
						key={p.userId}
						player={p}
						state={game.state}
						players={players}
						dispatch={dispatch}
					/>
				))}
			</section>

			<RuleButtons state={game.state} dispatch={act} />
			<ManualPanel state={game.state} dispatch={act} players={players} drafts={new Map()} />
			<TagsPanel state={game.state} dispatch={act} players={players} />
			<RulesPanel state={game.state} dispatch={act} />
			<InspectorPanel state={game.state} dispatch={act} players={players} />
		</div>
	);
}

/** What a pretend player's phone shows, and their taps, sent as if from their phone. */
function PretendPhone({
	player,
	state,
	players,
	dispatch,
}: {
	player: PanelPlayer;
	state: GameState;
	players: readonly PanelPlayer[];
	dispatch: (action: GameAction) => void;
}) {
	const [pages, setPages] = useState<ReadonlyMap<string, number>>(() => new Map());
	const view = gameViewFor(player.userId, { game: state, players }, pages);
	const blocks = view.screen === 'layout' ? view.blocks : [];
	const prompt = blocks.find((b) => b.kind === 'prompt');
	return (
		<article className="pretend-phone" aria-label={`${player.name}'s phone`}>
			<p className="pretend-name">{player.name}</p>
			<div className="phone-preview">
				{blocks.length === 0 && <p className="muted">Waiting for the host…</p>}
				{blocks.map((b) =>
					b.kind === 'info' ? (
						<InfoBlockView
							key={b.id}
							block={b}
							compact={prompt !== undefined}
							onPage={(page) => {
								setPages((m) => {
									const next = new Map(m);
									if (page === null) next.delete(b.id);
									else next.set(b.id, page);
									return next;
								});
							}}
						/>
					) : (
						<WidgetView
							key={`prompt-${String(b.promptId)}`}
							view={b}
							emit={(input) => {
								const now = monotonicNow();
								dispatch({
									type: 'manual',
									action: {
										type: 'input',
										from: player.userId,
										promptId: b.promptId,
										input: input.kind === 'buzz' ? { kind: 'buzz', at: now } : input,
										receivedAt: now,
									},
								});
							}}
						/>
					),
				)}
			</div>
		</article>
	);
}
