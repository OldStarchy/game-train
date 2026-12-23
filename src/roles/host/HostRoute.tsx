import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode, type SubmitEvent } from 'react';
import { signOut, type AuthUser } from '../../backend/auth';
import type { RoomRow } from '../../backend/database.types';
import { listProgrammes, type ProgrammeSummary } from '../../backend/programmes';
import { canHost, createRoom, listOpenRooms } from '../../backend/rooms';
import { useAuthUser } from '../../app/hooks/useAuthUser';
import { useServices } from '../../app/services';
import { errorMessage } from '../shared/messages';
import { BUILT_IN } from '../../engine/programme';
import { loadProgramme, startGameFrom } from './programmes/saving';
import { SignInPanel } from './SignInPanel';
import { Panel } from '../shared/Panel';

export function HostRoute() {
	return (
		<main className="page">
			<header>
				<h1>Host a game</h1>
			</header>
			<RequireHost>{(user) => <HostDashboard user={user} />}</RequireHost>
		</main>
	);
}

/** Shows its content to signed-in, allow-listed hosts; otherwise sign-in or the allow-list message. */
export function RequireHost({ children }: { children: (user: AuthUser) => ReactNode }) {
	const auth = useAuthUser();
	if (auth.status === 'loading') return <p className="muted">Loading…</p>;
	if (!auth.user || auth.user.anonymous) return <SignInPanel />;
	return <HostGate user={auth.user}>{children}</HostGate>;
}

function SignOutButton() {
	const { client } = useServices();
	return (
		<button type="button" className="link" onClick={() => void signOut(client)}>
			Sign out
		</button>
	);
}

/** Checks the allow-list before showing its content. */
function HostGate({ user, children }: { user: AuthUser; children: (user: AuthUser) => ReactNode }) {
	const { client } = useServices();
	const [allowed, setAllowed] = useState<boolean | 'error' | undefined>(undefined);

	useEffect(() => {
		const effect = { cancelled: false };
		canHost(client)
			.then((ok) => {
				if (!effect.cancelled) setAllowed(ok);
			})
			.catch(() => {
				if (!effect.cancelled) setAllowed('error');
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, user.id]);

	if (allowed === undefined) return <p className="muted">Checking access…</p>;
	if (allowed === 'error') {
		return (
			<p className="error" role="alert">
				Couldn't check hosting access. Try reloading.
			</p>
		);
	}
	if (!allowed) {
		return (
			<div className="stack">
				<p className="lead">
					You're signed in{user.email ? ` as ${user.email}` : ''}, but not on the hosts list yet.
				</p>
				<p>Send this id to whoever runs this site so they can add you:</p>
				<code className="copyable">{user.id}</code>
				<button
					type="button"
					className="secondary"
					onClick={() => void navigator.clipboard.writeText(user.id)}
				>
					Copy id
				</button>
				<SignOutButton />
			</div>
		);
	}
	return children(user);
}

/** Marks a built-in programme's id in the picker, where saved ones are UUIDs. */
const BUILT_IN_PREFIX = 'built-in:';

function HostDashboard({ user }: { user: AuthUser }) {
	const { client } = useServices();
	const navigate = useNavigate();
	const [rooms, setRooms] = useState<RoomRow[] | undefined>(undefined);
	const [name, setName] = useState('Game night');
	const [autoApprove, setAutoApprove] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | undefined>(undefined);
	const [programmes, setProgrammes] = useState<ProgrammeSummary[]>([]);
	const [programmeId, setProgrammeId] = useState('');
	const chosenReady = BUILT_IN.find((b) => `${BUILT_IN_PREFIX}${b.id}` === programmeId);

	useEffect(() => {
		const effect = { cancelled: false };
		listProgrammes(client)
			.then((list) => {
				if (!effect.cancelled) setProgrammes(list);
			})
			.catch(() => {
				// The dashboard works without them; the programmes page shows the error.
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, user.id]);

	useEffect(() => {
		const effect = { cancelled: false };
		listOpenRooms(client, user.id)
			.then((r) => {
				if (!effect.cancelled) setRooms(r);
			})
			.catch((e: unknown) => {
				if (!effect.cancelled) setError(errorMessage(e));
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, user.id]);

	async function create(e: SubmitEvent) {
		e.preventDefault();
		setBusy(true);
		setError(undefined);
		try {
			const options = { name: name.trim(), autoApprove };
			let roomId: string;
			if (chosenReady) {
				roomId = await startGameFrom(client, chosenReady.programme, options);
			} else if (programmeId) {
				const loaded = await loadProgramme(client, programmeId);
				if (!loaded.ok) {
					setError(loaded.error);
					setBusy(false);
					return;
				}
				roomId = await startGameFrom(client, loaded.programme, options);
			} else {
				roomId = (await createRoom(client, options)).id;
			}
			await navigate({ to: '/host/room/$roomId', params: { roomId } });
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	}

	return (
		<div className="stack-lg">
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<Panel title="Start a game">
				<form className="stack" onSubmit={(e) => void create(e)}>
					<label htmlFor="room-name">Game name</label>
					<input
						id="room-name"
						value={name}
						maxLength={60}
						onChange={(e) => {
							setName(e.target.value);
						}}
					/>
					<label className="check">
						<input
							type="checkbox"
							checked={autoApprove}
							onChange={(e) => {
								setAutoApprove(e.target.checked);
							}}
						/>
						Let players in without approval
					</label>
					<label htmlFor="room-programme">What are you playing?</label>
					<select
						id="room-programme"
						value={programmeId}
						onChange={(e) => {
							setProgrammeId(e.target.value);
						}}
					>
						<option value="">None: set up as you go</option>
						<optgroup label="Ready to play">
							{BUILT_IN.map((b) => (
								<option key={b.id} value={`${BUILT_IN_PREFIX}${b.id}`}>
									{b.programme.name}
								</option>
							))}
						</optgroup>
						{programmes.length > 0 && (
							<optgroup label="Your programmes">
								{programmes.map((p) => (
									<option key={p.id} value={p.id}>
										{p.name}
									</option>
								))}
							</optgroup>
						)}
					</select>
					{chosenReady && <p className="muted small">{chosenReady.programme.description}</p>}
					<button type="submit" disabled={busy || !name.trim()}>
						{busy ? 'Creating…' : 'Create game'}
					</button>
				</form>
			</Panel>
			{rooms && rooms.length > 0 && (
				<Panel title="Your open games">
					<ul className="list">
						{rooms.map((r) => (
							<li key={r.id}>
								<Link to="/host/room/$roomId" params={{ roomId: r.id }}>
									{r.name} <span className="muted">({r.code})</span>
								</Link>
							</li>
						))}
					</ul>
				</Panel>
			)}
			<Panel title="Programmes">
				<p className="muted">
					Prepare games in advance (teams, rules, starting data) and rehearse them without players.
				</p>
				<p>
					<Link to="/host/programmes" className="button secondary">
						Create or rehearse a programme
					</Link>
				</p>
			</Panel>
			<SignOutButton />
		</div>
	);
}
