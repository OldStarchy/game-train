import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { listProgrammes, type ProgrammeSummary } from '../../../backend/programmes';
import { useServices } from '../../../app/services';
import type { GameAction, GameState } from '../../../engine/game';
import { programmeFromState, ProgrammeSchema } from '../../../engine/programme';
import { errorMessage } from '../../shared/messages';
import { loadProgramme, saveNewProgramme } from './saving';

/** In a live game: keep its setup as a programme, or set it up from one. */
export function RoomProgrammePanel({
	state,
	dispatch,
	roomName,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	roomName: string;
}) {
	const { client } = useServices();
	const [programmes, setProgrammes] = useState<ProgrammeSummary[]>([]);
	const [name, setName] = useState(roomName);
	const [chosen, setChosen] = useState('');
	const [confirming, setConfirming] = useState(false);
	const [status, setStatus] = useState<
		| { kind: 'idle' | 'busy' | 'loaded' }
		| { kind: 'saved'; id: string }
		| { kind: 'error'; message: string }
	>({ kind: 'idle' });

	useEffect(() => {
		const effect = { cancelled: false };
		listProgrammes(client)
			.then((list) => {
				if (!effect.cancelled) setProgrammes(list);
			})
			.catch(() => {
				// Loading is optional here; saving still works.
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, status.kind]);

	async function save() {
		const parsed = ProgrammeSchema.safeParse(
			programmeFromState(state, { name: name.trim(), description: '' }),
		);
		if (!parsed.success) {
			setStatus({
				kind: 'error',
				message: parsed.error.issues[0]?.message ?? "Can't save this setup.",
			});
			return;
		}
		setStatus({ kind: 'busy' });
		try {
			setStatus({ kind: 'saved', id: await saveNewProgramme(client, parsed.data) });
		} catch (e) {
			setStatus({ kind: 'error', message: errorMessage(e) });
		}
	}

	async function load() {
		setConfirming(false);
		setStatus({ kind: 'busy' });
		try {
			const loaded = await loadProgramme(client, chosen);
			if (!loaded.ok) {
				setStatus({ kind: 'error', message: loaded.error });
				return;
			}
			dispatch({ type: 'load-programme', programme: loaded.programme });
			setStatus({ kind: 'loaded' });
		} catch (e) {
			setStatus({ kind: 'error', message: errorMessage(e) });
		}
	}

	const busy = status.kind === 'busy';
	return (
		<details className="panel room-programme">
			<summary>
				<h2>Programme</h2>
				<span className="muted small"> Save this setup, or load one</span>
			</summary>
			<div className="stack">
				{status.kind === 'error' && (
					<p className="error" role="alert">
						{status.message}
					</p>
				)}
				<div className="stack">
					<label htmlFor="save-programme-name">Save this game's setup as a new programme</label>
					<p className="muted small">
						Tags, teams' tags, rules, game data and layout. Not the players, their scores or
						answers.
					</p>
					<input
						id="save-programme-name"
						value={name}
						maxLength={80}
						onChange={(e) => {
							setName(e.target.value);
						}}
					/>
					<button
						type="button"
						className="secondary"
						disabled={busy || !name.trim()}
						onClick={() => void save()}
					>
						Save as programme
					</button>
					{status.kind === 'saved' && (
						<p role="status">
							Saved.{' '}
							<Link to="/host/programmes/$programmeId" params={{ programmeId: status.id }}>
								Open it
							</Link>
						</p>
					)}
				</div>
				{programmes.length > 0 && (
					<div className="stack">
						<label htmlFor="load-programme">Load a programme into this game</label>
						<select
							id="load-programme"
							value={chosen}
							onChange={(e) => {
								setChosen(e.target.value);
								setConfirming(false);
							}}
						>
							<option value="">Choose a programme…</option>
							{programmes.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</select>
						{confirming ? (
							<div className="confirm stack" role="alert">
								<p>
									This replaces the game's tags, rules, game data and layout. Players, their tags
									and scores stay. It can't be undone.
								</p>
								<div className="actions">
									<button type="button" className="danger" onClick={() => void load()}>
										Load it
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
								className="secondary"
								disabled={busy || !chosen}
								onClick={() => {
									setConfirming(true);
								}}
							>
								Load programme
							</button>
						)}
						{status.kind === 'loaded' && <p role="status">Loaded.</p>}
					</div>
				)}
			</div>
		</details>
	);
}
