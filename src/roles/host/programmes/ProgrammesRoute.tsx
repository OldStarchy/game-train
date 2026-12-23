import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ChangeEvent, type SubmitEvent } from 'react';
import {
	deleteProgramme,
	listProgrammes,
	type ProgrammeSummary,
} from '../../../backend/programmes';
import { useServices } from '../../../app/services';
import { blankProgramme, parseProgramme } from '../../../engine/programme';
import { errorMessage } from '../../shared/messages';
import { RequireHost } from '../HostRoute';
import { saveNewProgramme } from './saving';

/** The host's saved programmes: games prepared in advance. */
export function ProgrammesRoute() {
	return (
		<main className="page">
			<header>
				<p>
					<Link to="/host">← Host</Link>
				</p>
				<h1>Programmes</h1>
				<p className="muted">
					Prepare a game in advance: teams and tags, rules, starting data. Rehearse it with pretend
					players, then start a game from it.
				</p>
			</header>
			<RequireHost>{() => <ProgrammeList />}</RequireHost>
		</main>
	);
}

function ProgrammeList() {
	const { client } = useServices();
	const navigate = useNavigate();
	const [programmes, setProgrammes] = useState<ProgrammeSummary[] | undefined>(undefined);
	const [name, setName] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | undefined>(undefined);
	const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

	useEffect(() => {
		const effect = { cancelled: false };
		listProgrammes(client)
			.then((list) => {
				if (!effect.cancelled) setProgrammes(list);
			})
			.catch((e: unknown) => {
				if (!effect.cancelled) setError(errorMessage(e));
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client]);

	async function open(id: string) {
		await navigate({ to: '/host/programmes/$programmeId', params: { programmeId: id } });
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		setBusy(true);
		setError(undefined);
		try {
			await open(await saveNewProgramme(client, blankProgramme(name.trim())));
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	}

	async function importFile(e: ChangeEvent<HTMLInputElement>) {
		const file = e.target.files?.[0];
		e.target.value = '';
		if (!file) return;
		setError(undefined);
		let json: unknown;
		try {
			json = JSON.parse(await file.text());
		} catch {
			setError("That file isn't a programme.");
			return;
		}
		const parsed = parseProgramme(json);
		if (!parsed.ok) {
			setError(parsed.error);
			return;
		}
		setBusy(true);
		try {
			await open(await saveNewProgramme(client, parsed.programme));
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	}

	async function remove(id: string) {
		setConfirmDelete(null);
		try {
			await deleteProgramme(client, id);
			setProgrammes((list) => list?.filter((p) => p.id !== id));
		} catch (err) {
			setError(errorMessage(err));
		}
	}

	return (
		<div className="stack-lg">
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<form className="stack" onSubmit={(e) => void create(e)}>
				<label htmlFor="programme-name">New programme</label>
				<input
					id="programme-name"
					value={name}
					maxLength={80}
					placeholder="Quiz night"
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>
				<button type="submit" disabled={busy || !name.trim()}>
					Create programme
				</button>
			</form>
			<div className="stack">
				<label htmlFor="programme-file">Or import a programme file</label>
				<input
					id="programme-file"
					type="file"
					accept="application/json,.json"
					disabled={busy}
					onChange={(e) => void importFile(e)}
				/>
			</div>
			<section className="stack">
				<h2>Your programmes</h2>
				{programmes === undefined && !error && <p className="muted">Loading…</p>}
				{programmes?.length === 0 && <p className="muted">None yet.</p>}
				{programmes && programmes.length > 0 && (
					<ul className="list programme-list">
						{programmes.map((p) => (
							<li key={p.id}>
								<Link to="/host/programmes/$programmeId" params={{ programmeId: p.id }}>
									{p.name}
								</Link>
								<span className="muted small"> {new Date(p.updatedAt).toLocaleDateString()}</span>
								{confirmDelete === p.id ? (
									<span className="actions">
										<button
											type="button"
											className="danger small"
											onClick={() => void remove(p.id)}
										>
											Delete {p.name}
										</button>
										<button
											type="button"
											className="secondary small"
											onClick={() => {
												setConfirmDelete(null);
											}}
										>
											Keep
										</button>
									</span>
								) : (
									<button
										type="button"
										className="link small"
										aria-label={`Delete ${p.name}`}
										onClick={() => {
											setConfirmDelete(p.id);
										}}
									>
										Delete
									</button>
								)}
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
