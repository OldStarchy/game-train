import { getRouteApi, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { RoomRow } from '../../backend/database.types';
import {
	getRoom,
	setMemberRole,
	setMemberStatus,
	updateRoom,
	type MemberWithProfile,
} from '../../backend/rooms';
import { monotonicNow } from '../../lib/clock';
import { JoinCodeSchema } from '../../protocol/role';
import { HostSession, type HostSnapshot } from '../../session/hostSession';
import { SessionStore } from '../../session/sessionStore';
import { QrCode } from '../../app/components/QrCode';
import { useAuthUser } from '../../app/hooks/useAuthUser';
import { joinUrl } from '../../app/joinUrl';
import { useServices } from '../../app/services';
import { ConnectionBanner, errorMessage } from '../shared/messages';
import { ManualPanel } from './ManualPanel';
import { ShowMore } from '../../widgets/ShowMore';
import { InspectorPanel } from './InspectorPanel';
import { ContentPanel } from './programmes/ContentPanel';
import { WidgetsPanel } from './widgets/WidgetsPanel';
import { PicturesContext } from '../../widgets/pictures';
import { RecapPanel } from './RecapPanel';
import { RoomProgrammePanel } from './programmes/RoomProgrammePanel';
import { PretendCounter, PretendPhones, useRoomPretendPlayers } from './pretend';
import { programmeFromState, setupOf } from '../../engine/programme';
import { Assistant } from './assistant/Assistant';
import { HowToRun, ProgrammeControls } from './ProgrammeControls';
import { RuleButtons, RulesPanel } from './rules/RulesPanel';
import { SharedScreenPanel, UNNAMED_SCREEN } from './SharedScreenPanel';
import { TagsPanel } from './TagsPanel';
import { SetupGroup } from './UndoRedo';
import { useGame } from './useGame';
import { useSetupHistory } from './useSetupHistory';
import { scoreOf } from '../../engine/game';
import { useRoomMembers } from './useRoomMembers';
import { Panel } from '../shared/Panel';

const route = getRouteApi('/host/room/$roomId');

const IDLE: HostSnapshot = { link: 'connecting', roster: [] };
const LOBBY_VIEW = { screen: 'lobby', message: 'Waiting for the host to start…' } as const;

export function HostRoomRoute() {
	const { roomId } = route.useParams();
	const { client } = useServices();
	const auth = useAuthUser();
	const [room, setRoom] = useState<RoomRow | null | undefined>(undefined);
	const [error, setError] = useState<string | undefined>(undefined);

	useEffect(() => {
		const effect = { cancelled: false };
		getRoom(client, roomId)
			.then((r) => {
				if (!effect.cancelled) setRoom(r);
			})
			.catch((e: unknown) => {
				if (!effect.cancelled) setError(errorMessage(e));
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, roomId]);

	if (error) {
		return (
			<main className="page">
				<p className="error" role="alert">
					{error}
				</p>
			</main>
		);
	}
	if (auth.status === 'loading' || room === undefined) {
		return (
			<main className="page">
				<p className="muted">Loading…</p>
			</main>
		);
	}
	if (room === null || !auth.user || auth.user.id !== room.host_id) {
		return (
			<main className="page">
				<h1>Game not found</h1>
				<p className="lead">It may have ended, or you're signed in as someone else.</p>
				<Link to="/host">Back to hosting</Link>
			</main>
		);
	}
	return (
		<RoomControl
			room={room}
			onRoomChange={(patch) => {
				setRoom({ ...room, ...patch });
			}}
		/>
	);
}

function RoomControl({
	room,
	onRoomChange,
}: {
	room: RoomRow;
	onRoomChange: (patch: Partial<RoomRow>) => void;
}) {
	const { client, transport } = useServices();
	const { members, refresh } = useRoomMembers(room.id);
	const [store] = useState(
		() =>
			new SessionStore(
				() =>
					new HostSession(transport.host(room.id), {
						now: monotonicNow,
						initialView: LOBBY_VIEW,
					}),
				IDLE,
			),
	);
	const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirmEnd, setConfirmEnd] = useState(false);
	// The join card is open until people have joined; then it folds away to make
	// room for the game, unless the host opens it again.
	const [joinOpen, setJoinOpen] = useState<boolean | undefined>(undefined);
	// A ban can't be undone from here, so it takes a second tap.
	const [confirmBan, setConfirmBan] = useState<string | undefined>(undefined);

	const approved = useMemo(() => members?.filter((m) => m.status === 'approved') ?? [], [members]);
	const pending = useMemo(() => members?.filter((m) => m.status === 'pending') ?? [], [members]);
	const players = useMemo(
		() =>
			approved
				.filter((m) => m.role === 'player')
				.map((m) => ({
					userId: m.userId,
					name: m.profile?.name ?? 'Player',
					avatar: m.profile?.avatar ?? null,
				})),
		[approved],
	);
	const screens = useMemo(
		() =>
			approved
				.filter((m) => m.role === 'screen')
				.map((m) => ({ userId: m.userId, name: m.profile?.name ?? UNNAMED_SCREEN })),
		[approved],
	);
	const screenIds = useMemo(() => screens.map((s) => s.userId), [screens]);
	// Keep the session's members in step with the database. Declared before the
	// game hook so new members' channels exist before their first view is sent.
	useEffect(() => {
		store.current?.setMembers([
			...players.map((p) => ({ ...p, role: 'player' as const })),
			...screens.map((s) => ({ ...s, avatar: null, role: 'screen' as const })),
		]);
	}, [store, players, screens]);

	const { pretend, setCount: setPretendCount } = useRoomPretendPlayers(room.id);
	const everyone = useMemo(() => [...players, ...pretend], [players, pretend]);
	const game = useGame(room.id, store, players, pretend, screenIds);
	const setup = useSetupHistory(game.state, game.dispatch);
	const programme = useMemo(
		() => programmeFromState(game.state, { name: room.name, description: '' }),
		[game.state, room.name],
	);

	useEffect(() => {
		store.current?.setRoom({ name: room.name, status: room.status });
	}, [store, room.name, room.status]);

	async function act(action: () => Promise<void>) {
		setActionError(undefined);
		try {
			await action();
		} catch (e) {
			setActionError(errorMessage(e));
		}
		refresh();
	}

	const setStatus = (m: MemberWithProfile, status: 'approved' | 'kicked' | 'banned') =>
		act(async () => {
			if (status !== 'approved') store.current?.notifyKicked(m.userId, status === 'banned');
			await setMemberStatus(client, room.id, m.userId, status);
		});

	const setRole = (userId: string, role: 'player' | 'screen') =>
		act(() => setMemberRole(client, room.id, userId, role));

	const code = JoinCodeSchema.parse(room.code);
	const url = joinUrl(code, window.location.origin, import.meta.env.BASE_URL);
	const ended = room.status === 'ended';

	return (
		<PicturesContext value={game.state.pictures}>
			<main className="page wide">
				<ConnectionBanner state={snap.link} />
				<header className="row">
					<div>
						<p className="muted">Hosting</p>
						<h1>{room.name}</h1>
					</div>
					<Link to="/host" className="nowrap">
						All games
					</Link>
				</header>

				{actionError && (
					<p className="error" role="alert">
						{actionError}
					</p>
				)}

				{!ended && !(joinOpen ?? players.length === 0) && (
					<section className="join-bar">
						<p>
							<span className="muted">Join code </span>
							<strong className="code-inline">{room.code}</strong>
						</p>
						<button
							type="button"
							className="secondary small"
							onClick={() => {
								setJoinOpen(true);
							}}
						>
							Show QR
						</button>
					</section>
				)}

				{!ended && (joinOpen ?? players.length === 0) && (
					<section className="join-card">
						<QrCode value={url} />
						<div className="stack">
							<p className="muted">Scan to join, or enter the code</p>
							<p className="code">{room.code}</p>
							<button
								type="button"
								className="secondary"
								onClick={() => void navigator.clipboard.writeText(url)}
							>
								Copy join link
							</button>
							<label className="check">
								<input
									type="checkbox"
									checked={room.auto_approve}
									onChange={(e) => {
										const autoApprove = e.target.checked;
										void act(async () => {
											await updateRoom(client, room.id, { autoApprove });
											onRoomChange({ auto_approve: autoApprove });
										});
									}}
								/>
								Let players in without approval
							</label>
							{players.length > 0 && (
								<button
									type="button"
									className="link"
									onClick={() => {
										setJoinOpen(false);
									}}
								>
									Hide
								</button>
							)}
						</div>
					</section>
				)}

				{pending.length > 0 && (
					<Panel title={`Waiting to join (${String(pending.length)})`} className="attention">
						<ul className="members">
							{pending.map((m) => (
								<li key={m.userId}>
									<MemberName member={m} />
									<button type="button" onClick={() => void setStatus(m, 'approved')}>
										Let in
									</button>
									<button
										type="button"
										className="secondary"
										onClick={() => void setStatus(m, 'kicked')}
									>
										Decline
									</button>
								</li>
							))}
						</ul>
					</Panel>
				)}

				{!ended && (players.length === 0 || pretend.length > 0) && (
					<Panel title="Try it on your own">
						<p className="muted small">
							Add pretend players, then tap their phones here to buzz and answer for them. Remove
							them before you play for real.
						</p>
						<PretendCounter count={pretend.length} onChange={setPretendCount} />
						{pretend.length > 0 && (
							<PretendPhones
								pretend={pretend}
								players={everyone}
								state={game.state}
								dispatch={game.dispatch}
							/>
						)}
					</Panel>
				)}

				{!ended && players.length === 0 && (
					<HowToRun state={game.state} dispatch={game.dispatch} defaultOpen />
				)}

				{!ended && (
					<Assistant
						mode="game"
						current={programme}
						game={game.state}
						onAccept={(next, fix) => {
							setup.dispatch({ type: 'edit-programme', change: setupOf(next) });
							if (fix) game.dispatch({ type: 'fix', label: fix.label, actions: fix.actions });
						}}
					/>
				)}

				{!ended && <ProgrammeControls state={game.state} dispatch={game.dispatch} />}

				{/* Once people are in, the controls lead. */}
				{!ended && players.length > 0 && (
					<HowToRun state={game.state} dispatch={game.dispatch} defaultOpen={false} />
				)}

				{!ended && (
					<SharedScreenPanel
						state={game.state}
						players={everyone}
						code={code}
						screens={screens}
						onMakePlayer={(userId) => void setRole(userId, 'player')}
						onRemove={(userId) => {
							const member = approved.find((m) => m.userId === userId);
							if (member) void setStatus(member, 'kicked');
						}}
					/>
				)}

				{ended && <RecapPanel state={game.state} dispatch={game.dispatch} defaultOpen />}

				{!ended && <RuleButtons state={game.state} dispatch={game.dispatch} />}

				{!ended && (
					<ManualPanel
						state={game.state}
						dispatch={game.dispatch}
						players={everyone}
						drafts={game.drafts}
					/>
				)}

				<Panel title={`Players (${String(players.length)})`}>
					{players.length === 0 && <p className="muted">No one has joined yet.</p>}
					{!ended && players.length > 0 && pretend.length === 0 && (
						<button
							type="button"
							className="link small"
							onClick={() => {
								setPretendCount(1);
							}}
						>
							Add a pretend player
						</button>
					)}
					{snap.roster.length > 0 && (
						<ShowMore items={snap.roster} limit={12} noun="players" pinned={(p) => !p.connected}>
							{(visible) => (
								<ul className="members">
									{visible.map((p) => {
										const m = approved.find((a) => a.userId === p.userId);
										if (!m) return null;
										return (
											<li key={p.userId}>
												<span
													className={`dot ${p.connected ? 'online' : 'offline'}`}
													title={p.connected ? 'Connected' : 'Not connected'}
												/>
												<MemberName member={m} />
												<span className="score-controls">
													<button
														type="button"
														className="secondary small"
														aria-label={`Take a point from ${m.profile?.name ?? 'player'}`}
														onClick={() => {
															game.dispatch({
																type: 'award',
																subjects: [{ player: m.userId }],
																points: -1,
																label: `-1 ${m.profile?.name ?? 'player'}`,
															});
														}}
													>
														−
													</button>
													<span className="score">{scoreOf(game.state, { player: m.userId })}</span>
													<button
														type="button"
														className="secondary small"
														aria-label={`Give a point to ${m.profile?.name ?? 'player'}`}
														onClick={() => {
															game.dispatch({
																type: 'award',
																subjects: [{ player: m.userId }],
																points: 1,
																label: `+1 ${m.profile?.name ?? 'player'}`,
															});
														}}
													>
														+
													</button>
												</span>
												<button
													type="button"
													className="secondary small"
													onClick={() => void setStatus(m, 'kicked')}
												>
													Kick
												</button>
												<button
													type="button"
													className="secondary small"
													aria-label={`Use ${m.profile?.name ?? 'player'}'s device as a shared screen`}
													onClick={() => void setRole(m.userId, 'screen')}
												>
													Make a TV
												</button>
												<button
													type="button"
													className="danger small"
													onClick={() => {
														if (confirmBan !== m.userId) {
															setConfirmBan(m.userId);
															return;
														}
														setConfirmBan(undefined);
														void setStatus(m, 'banned');
													}}
												>
													{confirmBan === m.userId ? 'Confirm ban' : 'Ban'}
												</button>
											</li>
										);
									})}
								</ul>
							)}
						</ShowMore>
					)}
				</Panel>

				{!ended && <RecapPanel state={game.state} dispatch={game.dispatch} />}

				{!ended && <TagsPanel state={game.state} dispatch={game.dispatch} players={everyone} />}

				{!ended && (
					<SetupGroup history={setup}>
						{game.state.tables.length > 0 && (
							<ContentPanel state={game.state} dispatch={setup.dispatch} defaultOpen={false} />
						)}
						<RulesPanel state={game.state} dispatch={setup.dispatch} />
						<WidgetsPanel state={game.state} dispatch={setup.dispatch} players={everyone} />
					</SetupGroup>
				)}

				{!ended && (
					<RoomProgrammePanel state={game.state} dispatch={setup.dispatch} roomName={room.name} />
				)}

				{!ended && (
					<InspectorPanel state={game.state} dispatch={game.dispatch} players={everyone} />
				)}

				{!ended && (
					<button
						type="button"
						className={confirmEnd ? 'danger' : 'secondary'}
						onClick={() => {
							if (!confirmEnd) {
								setConfirmEnd(true);
								return;
							}
							void act(async () => {
								await updateRoom(client, room.id, { status: 'ended' });
								onRoomChange({ status: 'ended' });
							});
						}}
					>
						{confirmEnd ? 'Tap again to end the game' : 'End game'}
					</button>
				)}
				{ended && (
					<p className="lead">This game has ended. You can still show everyone the recap.</p>
				)}
			</main>
		</PicturesContext>
	);
}

function MemberName({ member }: { member: MemberWithProfile }) {
	return (
		<span className="name">
			<span className="avatar-badge" aria-hidden>
				{member.profile?.avatar ?? (member.profile?.name ?? '?').slice(0, 1).toUpperCase()}
			</span>
			{member.role === 'screen'
				? `${member.profile?.name ?? 'A TV'} (shared screen)`
				: (member.profile?.name ?? 'Unnamed player')}
		</span>
	);
}
