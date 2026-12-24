import { useEffect, useMemo, useRef, useState } from 'react';
import {
	gameViewFor,
	screenViewFor,
	picturesIn,
	initialGameState,
	migrateSavedGame,
	playerMatches,
	SAVED_GAME_VERSION,
	scoreOf,
	type GameState,
} from '../../engine/game';
import { promptFor } from '../../engine/segments/manual';
import type { Drawing } from '../../protocol/drawing';
import type { View } from '../../protocol/messages';
import { monotonicNow } from '../../lib/clock';
import type { HostSession, HostSnapshot, ReceivedTyping } from '../../session/hostSession';
import type { SessionStore } from '../../session/sessionStore';
import { useGameEngine } from './useGameEngine';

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

/** The drawings a device needs to draw a view. */
function picturesFor(state: GameState, view: View): ReadonlyMap<string, Drawing> {
	return new Map(
		picturesIn(view).flatMap((id) => {
			const drawing = state.pictures[id];
			return drawing ? [[id, drawing] as const] : [];
		}),
	);
}

const NO_ONE: readonly GamePlayer[] = [];
const NO_SCREENS: readonly string[] = [];

/** Set up a new room's game before its page opens (from a programme). */
export function seedRoomGame(roomId: string, state: GameState): void {
	save(roomId, state);
}

/**
 * Runs the game on the host: dispatches host actions and player inputs to the
 * engine, judges buzzers on time, and sends every member their own view (as
 * they're allowed to see it) and everyone the scores.
 */
export function useGame(
	roomId: string,
	store: SessionStore<HostSnapshot, HostSession>,
	/** People in the room, with a device to send views to. */
	members: readonly GamePlayer[],
	/** Pretend players: in the game, but only on this device. */
	pretend: readonly GamePlayer[] = NO_ONE,
	/** Shared screens, by user id: sent the screen view, but not in the game. */
	screens: readonly string[] = NO_SCREENS,
) {
	const { state, dispatch } = useGameEngine(() => load(roomId) ?? initialGameState());

	const players = useMemo(() => [...members, ...pretend], [members, pretend]);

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
		for (const { userId: id } of members) {
			const view = gameViewFor(id, ctx, pages.get(id));
			const key = JSON.stringify(view);
			if (sent.current.get(id) === key) continue;
			sent.current.set(id, key);
			session.setView(id, view, picturesFor(state, view));
		}
		if (screens.length > 0) {
			const view = screenViewFor(ctx);
			const key = JSON.stringify(view);
			for (const id of screens) {
				if (sent.current.get(id) === key) continue;
				sent.current.set(id, key);
				session.setView(id, view, picturesFor(state, view));
			}
		}
		for (const id of sent.current.keys()) {
			if (!members.some((p) => p.userId === id) && !screens.includes(id)) sent.current.delete(id);
		}
	}, [store, state, players, members, screens, pages]);

	// Broadcast scores when they change.
	const sentScores = useRef('');
	useEffect(() => {
		const session = store.current;
		if (!session) return;
		const scores = members.map(({ userId }) => ({
			userId,
			score: scoreOf(state, { player: userId }),
		}));
		const key = JSON.stringify(scores);
		if (key === sentScores.current) return;
		sentScores.current = key;
		session.setScores(scores);
	}, [store, state, members]);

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
