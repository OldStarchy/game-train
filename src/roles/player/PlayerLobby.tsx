import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { JoinCode } from '../../protocol/role';
import { leaveRoom } from '../../backend/rooms';
import { useServices } from '../../app/services';
import { useWakeLock } from '../../app/hooks/useWakeLock';
import { InfoBlockView } from '../../widgets/InfoBlockView';
import { PicturesContext } from '../../widgets/pictures';
import { RecapView } from '../../widgets/RecapView';
import { WidgetView } from '../../widgets/WidgetView';
import { Panel } from '../shared/Panel';
import { Roster } from '../shared/Roster';
import { ConnectionBanner } from '../shared/messages';
import { GuideText } from '../shared/GuideText';
import { SharedScreen } from '../shared/SharedScreen';
import { useDeviceSession } from '../shared/useDeviceSession';

interface LobbyProps {
	code: JoinCode;
	roomId: string;
	userId: string;
	onRemoved: (banned: boolean) => void;
}

export function PlayerLobby({ code, roomId, userId, onRemoved }: LobbyProps) {
	const { store, snap } = useDeviceSession(roomId, userId);
	return (
		<PicturesContext value={snap.pictures}>
			<Lobby
				code={code}
				roomId={roomId}
				userId={userId}
				onRemoved={onRemoved}
				store={store}
				snap={snap}
			/>
		</PicturesContext>
	);
}

function Lobby({
	code,
	roomId,
	userId,
	onRemoved,
	store,
	snap,
}: LobbyProps & ReturnType<typeof useDeviceSession>) {
	const { client } = useServices();
	const navigate = useNavigate();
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
	const blocks = view?.screen === 'layout' ? view.blocks : [];
	const infoBlocks = blocks.flatMap((b) => (b.kind === 'info' ? [b] : []));
	const recap = blocks.find((b) => b.kind === 'recap');
	const guide = blocks.find((b) => b.kind === 'guide');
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

	// The host made this device a shared screen.
	if (view?.screen === 'shared' && (!ended || view.recap)) {
		return (
			<main className="tv-page">
				<ConnectionBanner state={snap.link} />
				<SharedScreen view={view} code={code} players={snap.roster} />
			</main>
		);
	}

	// While the host is asking something, it takes over the screen, under the
	// standing info cards.
	if (prompt && !ended) {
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
				<h1>{ended ? 'Game over' : recap ? 'That was the game!' : "You're in!"}</h1>
			</header>
			{!ended && infoCards}
			{recap && (
				<RecapView
					recap={recap}
					onPage={(page) => {
						store.current?.sendPage('recap', page);
					}}
				/>
			)}
			{!recap && (
				<p className="lead">
					{ended
						? 'The host has ended this game.'
						: ((view?.screen === 'lobby' ? view.message : undefined) ??
							'Waiting for the host to start…')}
				</p>
			)}
			{guide && !ended && (
				<Panel title="How to play" collapsible defaultOpen>
					<GuideText text={guide.text} />
				</Panel>
			)}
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
