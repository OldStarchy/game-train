import { getRouteApi } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { ServicesProvider, screenServices, useServices } from '../../app/services';
import { useWakeLock } from '../../app/hooks/useWakeLock';
import { ensureSignedIn } from '../../backend/auth';
import { requestJoin } from '../../backend/rooms';
import { assertNever } from '../../lib/assertNever';
import type { JoinCode } from '../../protocol/role';
import { ConnectionBanner, errorMessage } from '../shared/messages';
import { PicturesContext } from '../../widgets/pictures';
import { SharedScreen } from '../shared/SharedScreen';
import { useDeviceSession } from '../shared/useDeviceSession';
import { useMembershipWatch } from '../shared/useMembershipWatch';

const route = getRouteApi('/screen/$code');

/**
 * A shared screen: a TV or laptop the whole room can see. It joins like a
 * player, without a name, and only ever shows things.
 */
export function ScreenRoute() {
	const { code } = route.useParams();
	return (
		// Its own identity, so it can run in the same browser as the host or a player.
		<ServicesProvider services={screenServices(useServices())}>
			<Screen code={code} />
		</ServicesProvider>
	);
}

type Phase =
	| { kind: 'joining' }
	| { kind: 'pending' | 'in' | 'removed'; roomId: string; userId: string }
	| { kind: 'error'; message: string };

function Screen({ code }: { code: JoinCode }) {
	const { client } = useServices();
	const [phase, setPhase] = useState<Phase>({ kind: 'joining' });
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		const effect = { cancelled: false };
		(async () => {
			const user = await ensureSignedIn(client);
			const { roomId, status } = await requestJoin(client, code, 'screen');
			if (effect.cancelled) return;
			setPhase({ kind: status === 'approved' ? 'in' : 'pending', roomId, userId: user.id });
		})().catch((e: unknown) => {
			if (!effect.cancelled) setPhase({ kind: 'error', message: errorMessage(e) });
		});
		return () => {
			effect.cancelled = true;
		};
	}, [client, code, attempt]);

	const member = phase.kind === 'pending' || phase.kind === 'in' ? phase : null;
	useMembershipWatch(member, (row) => {
		setPhase((p) => {
			if (p.kind !== 'pending' && p.kind !== 'in') return p;
			if (row?.status === 'approved') return p.kind === 'in' ? p : { ...p, kind: 'in' };
			return row?.status === 'pending' ? p : { ...p, kind: 'removed' };
		});
	});
	const removed = useCallback(() => {
		setPhase((p) => (p.kind === 'in' ? { ...p, kind: 'removed' } : p));
	}, []);

	const retry = (
		<button
			type="button"
			onClick={() => {
				setPhase({ kind: 'joining' });
				setAttempt((n) => n + 1);
			}}
		>
			Try again
		</button>
	);

	switch (phase.kind) {
		case 'joining':
			return (
				<main className="page">
					<p className="muted">Connecting to game {code}…</p>
				</main>
			);
		case 'pending':
			return (
				<main className="page">
					<h1>Shared screen</h1>
					<p className="lead">Waiting for the host of game {code} to let this screen in.</p>
				</main>
			);
		case 'in':
			return <Live roomId={phase.roomId} userId={phase.userId} code={code} onRemoved={removed} />;
		case 'removed':
			return (
				<main className="page">
					<h1>This screen was removed</h1>
					{retry}
				</main>
			);
		case 'error':
			return (
				<main className="page">
					<h1>Couldn't connect</h1>
					<p className="error" role="alert">
						{phase.message}
					</p>
					{retry}
				</main>
			);
		default:
			return assertNever(phase);
	}
}

function Live({
	roomId,
	userId,
	code,
	onRemoved,
}: {
	roomId: string;
	userId: string;
	code: JoinCode;
	onRemoved: () => void;
}) {
	const { snap } = useDeviceSession(roomId, userId);
	useWakeLock(snap.link === 'connected');
	useEffect(() => {
		if (snap.kicked) onRemoved();
	}, [snap.kicked, onRemoved]);

	const ended = snap.room?.status === 'ended';
	return (
		<main
			className="tv-page"
			// A TV has no use for browser chrome; browsers only allow this from a click.
			onDoubleClick={() => {
				void document.documentElement.requestFullscreen().catch(() => undefined);
			}}
		>
			<ConnectionBanner state={snap.link} />
			{ended && !(snap.view?.screen === 'shared' && snap.view.recap) ? (
				<p className="tv-ended">That's the end of the game. Thanks for playing!</p>
			) : (
				<PicturesContext value={snap.pictures}>
					<SharedScreen
						view={snap.view?.screen === 'shared' ? snap.view : null}
						code={code}
						players={snap.roster}
					/>
				</PicturesContext>
			)}
		</main>
	);
}
