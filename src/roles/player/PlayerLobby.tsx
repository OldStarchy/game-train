import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { leaveRoom } from '../../backend/rooms';
import { monotonicNow } from '../../lib/clock';
import { DeviceSession, type DeviceSnapshot } from '../../session/deviceSession';
import { SessionStore } from '../../session/sessionStore';
import { useServices } from '../../app/services';
import { useWakeLock } from '../../app/hooks/useWakeLock';
import { InfoBlockView } from '../../widgets/InfoBlockView';
import { WidgetView } from '../../widgets/WidgetView';
import { Roster } from '../shared/Roster';
import { ConnectionBanner } from '../shared/messages';

const IDLE: DeviceSnapshot = {
	link: 'connecting',
	room: undefined,
	roster: [],
	view: undefined,
	kicked: undefined,
	clock: undefined,
	scores: new Map(),
};

export function PlayerLobby({
	roomId,
	userId,
	onRemoved,
}: {
	roomId: string;
	userId: string;
	onRemoved: (banned: boolean) => void;
}) {
	const { client, transport } = useServices();
	const navigate = useNavigate();
	const [store] = useState(
		() =>
			new SessionStore(
				() => new DeviceSession(transport.device(roomId, userId), { now: monotonicNow }),
				IDLE,
			),
	);
	const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
	const wakeLock = useWakeLock(snap.link === 'connected');

	useEffect(() => {
		if (snap.kicked) onRemoved(snap.kicked.banned);
	}, [snap.kicked, onRemoved]);

	async function leave() {
		await store.current?.stop();
		await leaveRoom(client, roomId, userId).catch(() => undefined);
		await navigate({ to: '/' });
	}

	const ended = snap.room?.status === 'ended';
	const view = snap.view;
	const blocks = !ended && view?.screen === 'layout' ? view.blocks : [];
	const infoBlocks = blocks.flatMap((b) => (b.kind === 'info' ? [b] : []));
	const prompt = blocks.find((b) => b.kind === 'prompt');
	const infoCards = infoBlocks.length > 0 && (
		<div className="info-cards">
			{infoBlocks.map((b) => (
				<InfoBlockView
					key={b.id}
					block={b}
					// A prompt gets the screen; standing info stays one line until tapped.
					compact={prompt !== undefined}
					onPage={(page) => {
						store.current?.sendPage(b.id, page);
					}}
				/>
			))}
		</div>
	);

	// While the host is asking something, it takes over the screen, under the
	// standing info cards.
	if (prompt) {
		return (
			<main className="widget-screen">
				<ConnectionBanner state={snap.link} />
				{infoCards || <div />}
				<WidgetView
					view={prompt}
					emit={(input) => {
						store.current?.sendInput(prompt.promptId, input);
					}}
					reportTyping={(status) => {
						store.current?.sendTyping(prompt.promptId, status);
					}}
				/>
			</main>
		);
	}

	return (
		<main className="page">
			<ConnectionBanner state={snap.link} />
			<header>
				<p className="muted">{snap.room?.name ?? 'Game'}</p>
				<h1>{ended ? 'Game over' : "You're in!"}</h1>
			</header>
			{infoCards}
			<p className="lead">
				{ended
					? 'The host has ended this game.'
					: ((view?.screen === 'lobby' ? view.message : undefined) ??
						'Waiting for the host to start…')}
			</p>
			<section className="stack">
				<h2>Players</h2>
				<Roster players={snap.roster} highlight={userId} scores={snap.scores} />
			</section>
			{wakeLock === 'denied' && (
				<p className="muted">Your screen may turn off. Tap the page to keep it awake.</p>
			)}
			<button type="button" className="secondary" onClick={() => void leave()}>
				Leave game
			</button>
		</main>
	);
}
