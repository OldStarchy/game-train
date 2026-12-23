import { useEffect, useMemo, useRef, useState } from 'react';
import {
	gameViewFor,
	initialGameState,
	migrateSavedGame,
	playerMatches,
	reduceGame,
	SAVED_GAME_VERSION,
	scoreOf,
	type GameAction,
	type GameState,
} from '../../engine/game';
import { promptFor } from '../../engine/segments/manual';
import { monotonicNow } from '../../lib/clock';
import type { HostSession, HostSnapshot, ReceivedTyping } from '../../session/hostSession';
import type { SessionStore } from '../../session/sessionStore';

/** A device that says it's typing but then goes quiet this long is shown as not typing. */
const TYPING_TIMEOUT_MS = 8000;

export interface DraftStatus {
	/** Typing right now. */
	active: boolean;
	/** Has text that would be lost if the prompt were replaced. */
	unsent: boolean;
}
/** A room member, as the game sees them. */
export interface GamePlayer {
	userId: string;
	name: string;
}

// Same key as before game state existed, so older saves are found and converted.
const storageKey = (roomId: string) => `game-train:manual:${roomId}`;

/**
 * The game state lives on the host device. It's saved locally so reloading
 * the host page doesn't lose it; persisting it to Supabase (for handing
 * hosting to another device) is a later milestone.
 */
function load(roomId: string): GameState | null {
	try {
		const raw = localStorage.getItem(storageKey(roomId));
		if (!raw) return null;
		return migrateSavedGame(JSON.parse(raw) as { v?: unknown; state?: unknown });
	} catch {
		return null;
	}
}

function save(roomId: string, state: GameState): void {
	try {
		localStorage.setItem(storageKey(roomId), JSON.stringify({ v: SAVED_GAME_VERSION, state }));
	} catch {
		// Storage full or unavailable: the game continues, it just won't survive a reload.
	}
}

/**
 * Runs the game on the host: dispatches host actions and player inputs to the
 * engine, judges buzzers on time, and sends every member their own view (as
 * they're allowed to see it) and everyone the scores.
 */
export function useGame(
	roomId: string,
	store: SessionStore<HostSnapshot, HostSession>,
	players: readonly GamePlayer[],
) {
	const [state, setState] = useState<GameState>(() => load(roomId) ?? initialGameState());
	const stateRef = useRef(state);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	// A stable dispatcher; ticks for buzzer judging re-enter it from a timer.
	const [dispatch] = useState(() => {
		const run = (action: GameAction) => {
			const result = reduceGame(stateRef.current, action, {
				now: monotonicNow(),
				random: Math.random,
			});
			stateRef.current = result.state;
			setState(result.state);
			if (result.wakeAt !== undefined) {
				clearTimeout(timer.current);
				timer.current = setTimeout(
					() => {
						run({ type: 'tick' });
					},
					Math.max(0, result.wakeAt - monotonicNow()) + 5,
				);
			}
		};
		return run;
	});

	useEffect(
		() => () => {
			clearTimeout(timer.current);
		},
		[],
	);

	// Tell the engine who's in the room; rules react to players joining and leaving.
	useEffect(() => {
		dispatch({ type: 'roster', players: players.map(({ userId, name }) => ({ userId, name })) });
	}, [dispatch, players]);

	// Player inputs.
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		return session.onInput((i) => {
			dispatch({ type: 'manual', action: { type: 'input', ...i } });
		});
	}, [store, dispatch]);

	// Persist.
	useEffect(() => {
		save(roomId, state);
	}, [roomId, state]);

	// The page of each info block each member is looking at. View state, not
	// game state: it isn't saved or undoable.
	const [pages, setPages] = useState<ReadonlyMap<string, ReadonlyMap<string, number>>>(
		() => new Map(),
	);
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		return session.onPage(({ from, block, page }) => {
			setPages((all) => {
				const mine = new Map(all.get(from));
				if (page === null) mine.delete(block);
				else mine.set(block, page);
				return new Map(all).set(from, mine);
			});
		});
	}, [store]);

	// Send each member their view, only when it changed.
	const sent = useRef(new Map<string, string>());
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		const ctx = { game: state, players };
		for (const { userId: id } of players) {
			const view = gameViewFor(id, ctx, pages.get(id));
			const key = JSON.stringify(view);
			if (sent.current.get(id) === key) continue;
			sent.current.set(id, key);
			session.setView(id, view);
		}
		for (const id of sent.current.keys()) {
			if (!players.some((p) => p.userId === id)) sent.current.delete(id);
		}
	}, [store, state, players, pages]);

	// Broadcast scores when they change.
	const sentScores = useRef('');
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		const scores = players.map(({ userId }) => ({
			userId,
			score: scoreOf(state, { player: userId }),
		}));
		const key = JSON.stringify(scores);
		if (key === sentScores.current) return;
		sentScores.current = key;
		session.setScores(scores);
	}, [store, state, players]);

	// Draft status of text answers, for the typing indicator. Presence, not game
	// state: it isn't saved or undoable.
	const [typing, setTyping] = useState<ReadonlyMap<string, ReceivedTyping>>(() => new Map());
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		return session.onTyping((t) => {
			setTyping((m) => new Map(m).set(t.from, t));
		});
	}, [store]);

	// Re-evaluate periodically so stale "typing" flags expire.
	const [now, setNow] = useState(0);
	useEffect(() => {
		const tick = () => {
			setNow(monotonicNow());
		};
		tick();
		const interval = setInterval(tick, 2000);
		return () => {
			clearInterval(interval);
		};
	}, []);

	const drafts = useMemo(() => {
		const out = new Map<string, DraftStatus>();
		for (const [id, t] of typing) {
			// Only drafts for the prompt the player is shown now count.
			const shown = promptFor(state.manual, id, (uid, selector) =>
				playerMatches(state, uid, selector),
			);
			if (t.promptId !== shown?.id) continue;
			out.set(id, {
				active: t.active && now - t.receivedAt < TYPING_TIMEOUT_MS,
				unsent: t.unsent,
			});
		}
		return out;
	}, [typing, state, now]);

	return { state, dispatch, drafts };
}
