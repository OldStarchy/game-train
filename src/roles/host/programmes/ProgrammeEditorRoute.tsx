import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { updateProgramme } from '../../../backend/programmes';
import { programmeRoute } from '../../../app/router';
import { useServices } from '../../../app/services';
import type { GameAction, GameState } from '../../../engine/game';
import {
	programmeFromState,
	ProgrammeSchema,
	stateFromProgramme,
	type Programme,
} from '../../../engine/programme';
import { errorMessage } from '../../shared/messages';
import { RequireHost } from '../HostRoute';
import { InspectorPanel } from '../InspectorPanel';
import { ProgrammeControls } from '../ProgrammeControls';
import { SharedScreenPreview } from '../SharedScreenPanel';
import { WidgetsPanel } from '../widgets/WidgetsPanel';
import { ContentPanel } from './ContentPanel';
import { GuidePanel, SettingsPanel } from './GuidePanel';
import { ManualPanel } from '../ManualPanel';
import { RuleButtons, RulesPanel } from '../rules/RulesPanel';
import { TagsPanel } from '../TagsPanel';
import { PretendCounter, PretendPhones, pretendPlayers } from '../pretend';
import { useGameEngine } from '../useGameEngine';
import { downloadHref, fileName, loadProgramme, startGameFrom, toSave } from './saving';
import { Panel } from '../../shared/Panel';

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
	'edit-programme',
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
					<Panel title="Rehearse">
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
					</Panel>
					<GuidePanel state={setup.state} dispatch={setup.dispatch} />
					<SettingsPanel state={setup.state} dispatch={setup.dispatch} />
					<ContentPanel state={setup.state} dispatch={setup.dispatch} />
					<WidgetsPanel state={setup.state} dispatch={setup.dispatch} players={[]} />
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
			<Panel
				title="Rehearsing"
				className="attention"
				actions={
					<button type="button" className="secondary small" onClick={onStop}>
						Stop rehearsing
					</button>
				}
			>
				<p className="muted small">
					Rule, widget and tag changes are kept in the programme. Everything else here is thrown
					away when you stop.
				</p>
				<PretendCounter count={count} min={1} onChange={setCount} />
			</Panel>

			<ProgrammeControls state={game.state} dispatch={act} />
			<Panel title="Shared screen" collapsible defaultOpen={base.screen !== null}>
				<SharedScreenPreview state={game.state} players={players} />
			</Panel>
			<PretendPhones pretend={players} players={players} state={game.state} dispatch={dispatch} />

			<RuleButtons state={game.state} dispatch={act} />
			<ManualPanel state={game.state} dispatch={act} players={players} drafts={new Map()} />
			<TagsPanel state={game.state} dispatch={act} players={players} />
			<RulesPanel state={game.state} dispatch={act} />
			<WidgetsPanel state={game.state} dispatch={act} players={players} />
			<InspectorPanel state={game.state} dispatch={act} players={players} />
		</div>
	);
}
