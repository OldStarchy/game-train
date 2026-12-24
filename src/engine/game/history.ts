import { z } from 'zod';
import type { UserId } from '../../protocol/topics';
import type { RecapEntry } from '../../protocol/messages';
import { assertNever } from '../../lib/assertNever';
import { isTargeted, type Prompt, type Response } from '../segments/manual';
import { playerMatches } from './reducer';
import type { GameState } from './state';
import { definitionFor, scopeOf, valueOf } from './tags';

/**
 * What happened, as a log that reads as the story of the game: the recap. The
 * engine writes the obvious entries itself by comparing the game before and
 * after each action; rules add their own ("Round 2", "Ava was the imposter").
 * Text is written when it happens, so it still makes sense when names, tags or
 * the programme change later.
 */
export interface HistoryEntry extends RecapEntry {
	/** Left out of the recap by the host. */
	omitted?: boolean;
	/** Set on entries that are updated as they change (a player's answer to a prompt). */
	key?: string;
}

export interface History {
	next: number;
	entries: readonly HistoryEntry[];
	/** Whether players are being shown the recap, and the page shared screens are on. */
	showing: { page: number } | null;
}

/** What the engine can write down by itself; a programme chooses which. */
export const RECORDED = ['asked', 'answers', 'told', 'buzzes', 'scores', 'tags'] as const;
export type Recorded = (typeof RECORDED)[number];
export const RecordingSchema = z.array(z.enum(RECORDED)).max(RECORDED.length);

const MAX_ENTRIES = 1000;
export const RECAP_PAGE = 20;
export const SCREEN_RECAP_PAGE = 8;

export const EMPTY_HISTORY: History = { next: 1, entries: [], showing: null };

export function addEntry(history: History, entry: Omit<HistoryEntry, 'id'>): History {
	return {
		...history,
		next: history.next + 1,
		entries: [
			...history.entries,
			{ ...entry, text: entry.text.slice(0, 600), id: history.next },
		].slice(-MAX_ENTRIES),
	};
}

/**
 * Take back what was written since a host action that's being undone. What
 * players did stays, as it does in the game.
 */
export function rewind(history: History, mark: number): History {
	return {
		...history,
		entries: history.entries.filter((e) => e.id < mark || e.kind === 'answer' || e.kind === 'buzz'),
	};
}

export function recapEntries(history: History): HistoryEntry[] {
	return history.entries.filter((e) => !e.omitted);
}

/** One page of the recap, as devices are sent it. */
export function recapPage(history: History, page: number, size: number) {
	const all = recapEntries(history);
	const last = Math.max(0, Math.ceil(all.length / size) - 1);
	const at = Math.max(0, Math.min(last, page));
	return {
		entries: all
			.slice(at * size, (at + 1) * size)
			.map(({ id, kind, text, secret, picture }): RecapEntry => ({
				id,
				kind,
				text,
				secret,
				...(picture !== undefined && { picture }),
			})),
		page: at,
		pages: last + 1,
	};
}

// ---------------------------------------------------------------------------
// Writing it
// ---------------------------------------------------------------------------

const names = (state: GameState, ids: readonly UserId[]) =>
	ids.map((id) => state.roster.find((p) => p.userId === id)?.name ?? 'Someone').join(', ');

function audience(state: GameState, prompt: Prompt): { text: string; secret: boolean } | null {
	if (prompt.targets === 'all') return { text: 'everyone', secret: false };
	if (prompt.targets === 'screens') return { text: 'the room', secret: false };
	const ids = state.roster
		.map((p) => p.userId)
		.filter((id) => isTargeted(prompt, id, (u, s) => playerMatches(state, u, s)));
	return ids.length === 0 ? null : { text: names(state, ids), secret: true };
}

/** What's worth writing about a prompt being shown. */
function shown(state: GameState, prompt: Prompt): Omit<HistoryEntry, 'id'> | null {
	const to = audience(state, prompt);
	if (!to) return null;
	const { widget } = prompt;
	const base = { secret: to.secret };
	switch (widget.kind) {
		case 'text-input':
		case 'number-input':
		case 'choice':
			return { ...base, kind: 'asked', text: `Asked ${to.text}: ${widget.prompt}` };
		case 'drawing':
			return { ...base, kind: 'asked', text: `Asked ${to.text} to draw: ${widget.prompt}` };
		case 'text':
			return {
				...base,
				kind: 'told',
				text: `Told ${to.text}: ${widget.title ? `${widget.title} ` : ''}${widget.body}`,
			};
		case 'picture':
			return {
				...base,
				kind: 'told',
				text: `Showed ${to.text}${widget.caption ? `: ${widget.caption}` : ' a drawing'}`,
				picture: widget.picture,
			};
		// Buzzers show up as who won them, and custom widgets as what rules make of them.
		case 'buzzer':
		case 'flash':
		case 'custom':
			return null;
		default:
			return assertNever(widget);
	}
}

function answer(prompt: Prompt, r: Response): string {
	switch (r.kind) {
		case 'text':
			return `answered “${r.value}”`;
		case 'number': {
			const unit = prompt.widget.kind === 'number-input' ? prompt.widget.unit : undefined;
			return `answered ${String(r.value)}${unit ? ` ${unit}` : ''}`;
		}
		case 'choice':
			return `picked “${prompt.widget.kind === 'choice' ? (prompt.widget.options[r.index] ?? '') : ''}”`;
		case 'picture':
			return `drew “${prompt.widget.kind === 'drawing' ? prompt.widget.prompt : ''}”`;
		default:
			return assertNever(r);
	}
}

/** Subjects that share a line, by what the line says. */
function grouped<T>(items: readonly { who: T; what: string }[]): [string, T[]][] {
	const groups = new Map<string, T[]>();
	for (const { who, what } of items) groups.set(what, [...(groups.get(what) ?? []), who]);
	return [...groups];
}

function scoreLines(before: GameState, after: GameState): string[] {
	if (before.data === after.data) return [];
	const changes = Object.entries(after.data).flatMap(([subject, entries]) => {
		const now = entries.score;
		const was = before.data[subject]?.score ?? 0;
		if (typeof now !== 'number' || typeof was !== 'number' || now === was) return [];
		const who = subject.startsWith('player:')
			? names(after, [subject.slice('player:'.length)])
			: subject.startsWith('tag:')
				? valueOf(subject.slice('tag:'.length))
				: null;
		if (who === null) return [];
		const by = now - was;
		return [
			{ who, what: now === 0 ? 'back to 0' : `${by > 0 ? '+' : '−'}${String(Math.abs(by))}` },
		];
	});
	return grouped(changes).map(([what, who]) => `${who.join(', ')} ${what}`);
}

function tagLines(before: GameState, after: GameState): { text: string; secret: boolean }[] {
	if (before.tags === after.tags) return [];
	const changes = after.roster.flatMap(({ userId }) => {
		const was = before.tags.players[userId] ?? [];
		const now = after.tags.players[userId] ?? [];
		const gained = now.filter((t) => !was.includes(t));
		const lost = was.filter(
			// Moving within a scope is said once, as where they went.
			(t) =>
				!now.includes(t) && !gained.some((g) => scopeOf(g) !== null && scopeOf(g) === scopeOf(t)),
		);
		return [
			...gained.map((t) => ({ who: userId, what: `+${t}` })),
			...lost.map((t) => ({ who: userId, what: `-${t}` })),
		];
	});
	return grouped(changes).map(([what, who]) => {
		const tag = what.slice(1);
		const scope = scopeOf(tag);
		const people = names(after, who);
		const each = who.length === 1 ? 'is' : 'are';
		return {
			text: what.startsWith('-')
				? `${people} ${each} no longer ${scope ? `${scope} ` : ''}${valueOf(tag)}`
				: scope === null
					? `${people} ${each} ${tag}`
					: `${people} ${each} in ${scope} ${valueOf(tag)}`,
			secret: definitionFor(after.tagDefs, tag)?.visibility !== 'everyone',
		};
	});
}

/** Write down what an action (and the rules it set off) did. */
export function record(before: GameState, after: GameState): GameState {
	const on = (kind: Recorded) => after.recording.includes(kind);
	const lines: Omit<HistoryEntry, 'id'>[] = [];

	if (before.manual.prompts !== after.manual.prompts) {
		const old = new Map(before.manual.prompts.map((p) => [p.id, p]));
		// The same words to different people in one go are one line.
		const told: { who: Prompt; what: string }[] = [];
		for (const prompt of after.manual.prompts) {
			if (old.has(prompt.id)) continue;
			const { widget, targets } = prompt;
			if (widget.kind === 'text' && Array.isArray(targets))
				told.push({ who: prompt, what: `${widget.title ?? ''}\n${widget.body}` });
			else {
				const line = shown(after, prompt);
				if (line && on(line.kind === 'asked' ? 'asked' : 'told')) lines.push(line);
			}
		}
		for (const [, prompts] of grouped(told)) {
			const [first] = prompts;
			if (!first || !on('told')) continue;
			const targets = prompts.flatMap((p) =>
				Array.isArray(p.targets) ? (p.targets as UserId[]) : [],
			);
			const line = shown(after, { ...first, targets });
			if (line) lines.push(line);
		}
	}

	let history = lines.reduce(addEntry, after.history);
	for (const prompt of after.manual.prompts) {
		const was = before.manual.prompts.find((p) => p.id === prompt.id);
		if (was === prompt) continue;
		const winner = prompt.buzz.winner;
		if (on('buzzes') && winner !== null && winner !== was?.buzz.winner) {
			history = addEntry(history, {
				kind: 'buzz',
				text: `${names(after, [winner])} buzzed first`,
				secret: false,
			});
		}
		if (!on('answers')) continue;
		for (const [userId, response] of Object.entries(prompt.responses)) {
			if (was?.responses[userId] === response) continue;
			const key = `${String(prompt.id)}/${userId}`;
			const entry = {
				kind: 'answer' as const,
				text: `${names(after, [userId])} ${answer(prompt, response)}`,
				secret: false,
				key,
				...(response.kind === 'picture' && { picture: response.picture }),
			};
			// Changing an answer rewrites it: the last one is what counted.
			history = history.entries.some((e) => e.key === key)
				? {
						...history,
						entries: history.entries.map((e) => (e.key === key ? { ...entry, id: e.id } : e)),
					}
				: addEntry(history, entry);
		}
	}
	if (on('tags'))
		for (const line of tagLines(before, after))
			history = addEntry(history, { kind: 'tag', ...line });
	if (on('scores'))
		for (const text of scoreLines(before, after))
			history = addEntry(history, { kind: 'score', text, secret: false });

	return history === after.history ? after : { ...after, history };
}
