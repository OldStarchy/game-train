import { useEffect, useMemo, useState } from 'react';
import { gameViewFor, type GameAction, type GameState } from '../../engine/game';
import { monotonicNow } from '../../lib/clock';
import { InfoBlockView } from '../../widgets/InfoBlockView';
import { RecapView } from '../../widgets/RecapView';
import { WidgetView } from '../../widgets/WidgetView';
import type { PanelPlayer } from './ManualPanel';

/**
 * Pretend players: run on the host's device to try a game without anyone
 * else. Their phones are drawn on the host's screen and their taps go to the
 * engine as if from their own phones.
 */

const PRETEND_NAMES = ['Ava', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivy', 'Jo'];

/** Fixed ids, so a rehearsal can be repeated the same way. */
function pretendId(i: number): string {
	return `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
}

export function pretendPlayers(count: number): PanelPlayer[] {
	return Array.from({ length: count }, (_, i) => ({
		userId: pretendId(i),
		name: PRETEND_NAMES[i] ?? `Player ${String(i + 1)}`,
		avatar: '🤖',
	}));
}

const countKey = (roomId: string) => `game-train:pretend:${roomId}`;

function loadCount(roomId: string): number {
	try {
		const n = Number(localStorage.getItem(countKey(roomId)));
		return Number.isInteger(n) ? Math.max(0, Math.min(PRETEND_NAMES.length, n)) : 0;
	} catch {
		return 0;
	}
}

/** The pretend players in a room, remembered on this device so a reload keeps them. */
export function useRoomPretendPlayers(roomId: string) {
	const [count, setCount] = useState(() => loadCount(roomId));
	useEffect(() => {
		try {
			localStorage.setItem(countKey(roomId), String(count));
		} catch {
			// Storage unavailable: they last until the page is reloaded.
		}
	}, [roomId, count]);
	const pretend = useMemo(() => pretendPlayers(count), [count]);
	return { pretend, setCount };
}

/** Add and remove pretend players. */
export function PretendCounter({
	count,
	min = 0,
	onChange,
}: {
	count: number;
	min?: number;
	onChange: (count: number) => void;
}) {
	return (
		<div className="row">
			<span>Pretend players</span>
			<span className="score-controls">
				<button
					type="button"
					className="secondary small"
					aria-label="One fewer pretend player"
					disabled={count <= min}
					onClick={() => {
						onChange(count - 1);
					}}
				>
					−
				</button>
				<span className="score" aria-label="Number of pretend players">
					{count}
				</span>
				<button
					type="button"
					className="secondary small"
					aria-label="One more pretend player"
					disabled={count >= PRETEND_NAMES.length}
					onClick={() => {
						onChange(count + 1);
					}}
				>
					+
				</button>
			</span>
		</div>
	);
}

/** Pretend players' phones, side by side. `players` is everyone in the game. */
export function PretendPhones({
	pretend,
	players,
	state,
	dispatch,
}: {
	pretend: readonly PanelPlayer[];
	players: readonly PanelPlayer[];
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	return (
		<section className="pretend-phones" aria-label="Pretend players' phones">
			{pretend.map((p) => (
				<PretendPhone
					key={p.userId}
					player={p}
					state={state}
					players={players}
					dispatch={dispatch}
				/>
			))}
		</section>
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
					b.kind === 'guide' ? null : b.kind === 'recap' ? (
						<RecapView
							key="recap"
							recap={b}
							onPage={(page) => {
								setPages((m) => new Map(m).set('recap', page));
							}}
						/>
					) : b.kind === 'info' ? (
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
