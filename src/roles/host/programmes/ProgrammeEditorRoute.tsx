import { Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { updateProgramme } from '../../../backend/programmes';
import { programmeRoute } from '../../../app/router';
import { useServices } from '../../../app/services';
import type { GameAction, GameState } from '../../../engine/game';
import { ProgrammeSchema, type Programme } from '../../../engine/programme';
import { errorMessage } from '../../shared/messages';
import { RequireHost } from '../HostRoute';
import { Assistant } from '../assistant/Assistant';
import { InspectorPanel } from '../InspectorPanel';
import { ProgrammeControls } from '../ProgrammeControls';
import { SharedScreenPreview } from '../SharedScreenPanel';
import { WidgetsPanel } from '../widgets/WidgetsPanel';
import { ContentPanel } from './ContentPanel';
import { PicturesContext } from '../../../widgets/pictures';
import { RecapPanel } from '../RecapPanel';
import { RecordingPanel } from './RecordingPanel';
import { GuidePanel, SettingsPanel } from './GuidePanel';
import { ManualPanel } from '../ManualPanel';
import { RuleButtons, RulesPanel } from '../rules/RulesPanel';
import { TagsPanel } from '../TagsPanel';
import { PretendCounter, PretendPhones, pretendPlayers } from '../pretend';
import { SetupGroup, UndoRedo } from '../UndoRedo';
import { useGameEngine } from '../useGameEngine';
import { useSetupHistory } from '../useSetupHistory';
import { downloadHref, fileName, loadProgramme, startGameFrom, toSave } from './saving';
import { Panel } from '../../shared/Panel';
import { useProgrammeEditor } from './useProgrammeEditor';
import { VersionsPanel } from './VersionsPanel';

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
		{ ok: true; programme: Programme; savedAt: string } | { ok: false; error: string } | undefined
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
	return <ProgrammeEditor id={id} programme={result.programme} savedAt={result.savedAt} />;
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

function ProgrammeEditor({
	id,
	programme: loaded,
	savedAt,
}: {
	id: string;
	programme: Programme;
	savedAt: string;
}) {
	const { client } = useServices();
	const navigate = useNavigate();
	const editor = useProgrammeEditor(id, loaded, savedAt);
	const { programme, state, dispatch, dirty } = editor;
	const [lastSave, setLastSave] = useState(savedAt);
	const [rehearsal, setRehearsal] = useState<number | null>(null);
	const [status, setStatus] = useState<
		{ kind: 'idle' | 'busy' } | { kind: 'error'; message: string }
	>({ kind: 'idle' });

	const parsed = useMemo(() => ProgrammeSchema.safeParse(programme), [programme]);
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
			const at = await updateProgramme(client, id, toSave(parsed.data));
			editor.markSaved(programme, at);
			setLastSave(at);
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
	const canSave = !busy && dirty && parsed.success;
	useShortcuts({
		undo: rehearsal === null ? editor.undo : null,
		redo: rehearsal === null ? editor.redo : null,
		save: canSave ? () => void save() : null,
	});

	return (
		<div className="stack-lg">
			<header className="stack">
				<label htmlFor="programme-title" className="visually-hidden">
					Programme name
				</label>
				<input
					id="programme-title"
					className="title-input"
					value={programme.name}
					maxLength={80}
					onChange={(e) => {
						editor.change({ name: e.target.value });
					}}
				/>
				<label htmlFor="programme-description">Description</label>
				<textarea
					id="programme-description"
					rows={2}
					maxLength={500}
					value={programme.description}
					onChange={(e) => {
						editor.change({ description: e.target.value });
					}}
				/>
				<div className="actions programme-actions">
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
				{status.kind === 'error' && (
					<p className="error" role="alert">
						{status.message}
					</p>
				)}
			</header>

			<div className="edit-bar" role="toolbar" aria-label="Editing">
				{rehearsal === null && <UndoRedo of={editor} />}
				<p className="edit-status small" role="status">
					{problem && dirty ? (
						<span className="error">{problem}</span>
					) : dirty ? (
						'Unsaved changes'
					) : (
						<span className="muted">All changes saved</span>
					)}
				</p>
				<button type="button" className="small" disabled={!canSave} onClick={() => void save()}>
					{dirty ? 'Save' : 'Saved'}
				</button>
			</div>

			{editor.recovered !== 'none' && (
				<div className="card stack" role="status">
					{editor.recovered === 'restored' ? (
						<p>Picked up changes you hadn't saved. Undo to go back to the saved version.</p>
					) : (
						<p>
							This device has unsaved changes to an older version of this programme, which has been
							saved since. Use them instead? You can undo that.
						</p>
					)}
					<div className="actions">
						{editor.recovered !== 'restored' && (
							<button
								type="button"
								onClick={() => {
									editor.settleRecovered(true);
								}}
							>
								Use them
							</button>
						)}
						<button
							type="button"
							className="secondary"
							onClick={() => {
								editor.settleRecovered(false);
							}}
						>
							{editor.recovered === 'restored' ? 'OK' : 'Discard them'}
						</button>
					</div>
				</div>
			)}

			<Assistant
				mode="programme"
				current={programme}
				onAccept={(next) => {
					editor.change(next, 'Claude’s changes');
					// A rehearsal is of the programme as it was: start again with the new one.
					if (rehearsal !== null) setRehearsal(Date.now());
				}}
			/>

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
					<GuidePanel state={state} dispatch={dispatch} />
					<SettingsPanel state={state} dispatch={dispatch} />
					<RecordingPanel state={state} dispatch={dispatch} />
					<ContentPanel state={state} dispatch={dispatch} />
					<WidgetsPanel state={state} dispatch={dispatch} players={[]} />
					<TagsPanel state={state} dispatch={dispatch} players={[]} />
					<RulesPanel state={state} dispatch={dispatch} running={false} />
					<InspectorPanel state={state} dispatch={dispatch} players={[]} />
					<VersionsPanel
						id={id}
						savedAt={lastSave}
						onRestore={(restored, from) => {
							editor.change(restored, `go back to ${from}`);
						}}
					/>
				</>
			) : (
				<Rehearsal
					key={rehearsal}
					base={state}
					onProgrammeChange={dispatch}
					onStop={() => {
						setRehearsal(null);
					}}
				/>
			)}
		</div>
	);
}

/** Whether typing goes to this element, so it handles undo itself. */
function takesTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLTextAreaElement ||
		(target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type))
	);
}

/** Ctrl or ⌘ with S, Z, Shift+Z or Y. Null: not available now. */
function useShortcuts(actions: Record<'undo' | 'redo' | 'save', (() => void) | null>) {
	const latest = useRef(actions);
	useEffect(() => {
		latest.current = actions;
	});
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
			const key = e.key.toLowerCase();
			const action =
				key === 's'
					? 'save'
					: key === 'y' || (key === 'z' && e.shiftKey)
						? 'redo'
						: key === 'z'
							? 'undo'
							: null;
			if (action === null || (action !== 'save' && takesTyping(e.target))) return;
			e.preventDefault();
			latest.current[action]?.();
		};
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
		};
	}, []);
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

	const act = useCallback(
		(action: GameAction) => {
			dispatch(action);
			if (changesProgramme(action)) onProgrammeChange(action);
		},
		[dispatch, onProgrammeChange],
	);
	const setup = useSetupHistory(game.state, act);

	return (
		<PicturesContext value={game.state.pictures}>
			{' '}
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
				<RecapPanel state={game.state} dispatch={act} />
				<TagsPanel state={game.state} dispatch={act} players={players} />
				<SetupGroup history={setup}>
					{game.state.tables.length > 0 && (
						<ContentPanel state={game.state} dispatch={setup.dispatch} defaultOpen={false} />
					)}
					<RulesPanel state={game.state} dispatch={setup.dispatch} />
					<WidgetsPanel state={game.state} dispatch={setup.dispatch} players={players} />
				</SetupGroup>
				<InspectorPanel state={game.state} dispatch={act} players={players} />
			</div>
		</PicturesContext>
	);
}
