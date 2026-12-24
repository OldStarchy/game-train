import { z } from 'zod';
import {
	definitionFor,
	subjectKey,
	type DataValue,
	type GameState,
	type HostFix,
	type Subject,
} from '../engine/game';
import { TagNameSchema } from '../engine/game/tags';
import { assertNever } from '../lib/assertNever';
import { WidgetSpecSchema } from '../protocol/widgetSchemas';

/** A live game, as the assistant reads it, and the fixes it can propose to it. */

const Scalar = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);
const Audience = z.union([z.literal('everyone'), z.literal('screens'), z.array(z.string())]);

export const FixSchema = z.discriminatedUnion('do', [
	/** `of`: "game", "player:NAME", "tag:TAG" or "row:TABLE:ROW". A value may be "player:NAME". */
	z.object({ do: z.literal('set'), of: z.string(), key: z.string().min(1).max(40), value: Scalar }),
	z.object({ do: z.literal('delete'), of: z.string(), key: z.string().min(1).max(40) }),
	z.object({ do: z.literal('tag'), of: z.string(), tag: TagNameSchema, add: z.boolean() }),
	z.object({ do: z.literal('move'), player: z.string(), tag: TagNameSchema }),
	z.object({ do: z.literal('show'), to: Audience, widget: WidgetSpecSchema }),
	z.object({ do: z.literal('clear-screens') }),
	z.object({ do: z.literal('lock-answers') }),
	z.object({ do: z.literal('rearm-buzzers') }),
]);
export type Fix = z.infer<typeof FixSchema>;
export const FixesSchema = z.object({
	label: z.string().min(1).max(60),
	fixes: z.array(FixSchema).max(100),
});

/** Players by a name the assistant can use: their own, numbered if it's shared. */
export function handles(state: GameState): Map<string, string> {
	const out = new Map<string, string>();
	for (const { name, userId } of state.roster) {
		let handle = name;
		for (let i = 2; out.has(handle); i++) handle = `${name}#${String(i)}`;
		out.set(handle, userId);
	}
	return out;
}

const HIDDEN = '(hidden)';

/**
 * The game as it stands. When the host is playing too, anything they
 * shouldn't know is left out here, rather than trusting the assistant not to
 * mention it: secret tags, everyone's data but scores and settings, messages
 * to particular players, and answers still coming in.
 */
export function describeGame(state: GameState, hideSecrets: boolean): string {
	const nameById = new Map([...handles(state)].map(([name, id]) => [id, name]));
	const named = (text: string) =>
		text.replace(/player:([0-9a-f-]{36})/g, (all, id: string) => {
			const name = nameById.get(id);
			return name === undefined ? all : `player:${name}`;
		});
	const secret = (tag: string) => definitionFor(state.tagDefs, tag)?.visibility !== 'everyone';
	const settings = new Set(state.settings.map((s) => s.key));

	const data = Object.entries(state.data).map(([subject, entries]) => {
		const shown = Object.fromEntries(
			Object.entries(entries).map(([key, value]) => [
				key,
				hideSecrets && key !== 'score' && !(subject === 'game' && settings.has(key))
					? HIDDEN
					: value,
			]),
		);
		return `- ${named(subject)}: ${named(JSON.stringify(shown))}`;
	});
	const players = state.roster.map(({ userId }) => {
		const tags = state.tags.players[userId] ?? [];
		const known = hideSecrets ? tags.filter((t) => !secret(t)) : tags;
		const hidden = known.length < tags.length ? ` ${HIDDEN}` : '';
		return `- ${nameById.get(userId) ?? userId}: ${known.join(', ') || 'no tags'}${hidden}`;
	});
	const prompts = state.manual.prompts.map((p) => {
		const to = Array.isArray(p.targets)
			? (p.targets as string[]).map((id) => nameById.get(id) ?? 'someone who left').join(', ')
			: typeof p.targets === 'string'
				? p.targets
				: JSON.stringify(p.targets);
		const personal = typeof p.targets !== 'string';
		if (hideSecrets && personal) return `- something to particular players ${HIDDEN}`;
		const answers = Object.entries(p.responses).map(
			([id, r]) => `${nameById.get(id) ?? 'someone'}: ${JSON.stringify(r)}`,
		);
		const winner =
			p.buzz.winner === null ? '' : `; ${nameById.get(p.buzz.winner) ?? '?'} buzzed first`;
		return `- to ${to}: ${JSON.stringify(p.widget)}${p.locked ? ' (locked)' : ''}${winner}; answers: ${
			hideSecrets && !p.locked
				? `${String(answers.length)} ${HIDDEN}`
				: answers.join(', ') || 'none'
		}`;
	});
	const log = state.script.log
		.filter((l) => !hideSecrets || l.level === 'error')
		.slice(-30)
		.map((l) => `- ${l.level} in ${l.rule}: ${named(l.message)}`);
	const history = state.history.entries
		.slice(-40)
		.map((e) => `- ${hideSecrets && (e.secret || e.kind === 'answer') ? HIDDEN : e.text}`);

	return [
		'Players and their tags:',
		...players,
		'Data:',
		...data,
		'Being shown now (later ones cover earlier ones):',
		...(prompts.length > 0 ? prompts : ['- nothing']),
		'Latest from the rules log:',
		...(log.length > 0 ? log : ['- nothing']),
		'Latest in the history:',
		...(history.length > 0 ? history : ['- nothing']),
	].join('\n');
}

/** Fixes as host actions. Throws, saying why, if one refers to something that isn't there. */
export function toHostFixes(state: GameState, fixes: readonly Fix[]): HostFix[] {
	const ids = handles(state);
	const player = (name: string) => {
		const id = ids.get(name);
		if (id === undefined)
			throw new Error(`There's no player "${name}". Players: ${[...ids.keys()].join(', ')}`);
		return id;
	};
	const subject = (of: string): Subject => {
		const [kind, ...rest] = of.split(':');
		if (of === 'game') return 'game';
		if (kind === 'player') return { player: player(rest.join(':')) };
		if (kind === 'tag') return { tag: rest.join(':') };
		if (kind === 'row') {
			const [table = '', id = ''] = rest;
			const exists = state.tables.find((t) => t.id === table)?.rows.some((r) => r.id === id);
			if (!exists) throw new Error(`There's no row "${of}"`);
			return { row: { table, id } };
		}
		throw new Error(`"${of}" isn't game, player:NAME, tag:TAG or row:TABLE:ROW`);
	};
	const value = (v: DataValue): DataValue =>
		typeof v === 'string' && v.startsWith('player:')
			? subjectKey({ player: player(v.slice('player:'.length)) })
			: v;
	const manual = (action: Extract<HostFix, { type: 'manual' }>['action']): HostFix => ({
		type: 'manual',
		action,
	});

	return fixes.flatMap((f): HostFix[] => {
		switch (f.do) {
			case 'set':
				return [{ type: 'set-data', subject: subject(f.of), key: f.key, value: value(f.value) }];
			case 'delete':
				return [{ type: 'delete-data', subject: subject(f.of), key: f.key }];
			case 'tag': {
				const on = subject(f.of);
				if (on === 'game' || 'row' in on) throw new Error('Only players and tags can have tags');
				return [{ type: 'tag', on, tag: f.tag, add: f.add }];
			}
			case 'move':
				return [{ type: 'move-to', player: player(f.player), tag: f.tag }];
			case 'show': {
				const { widget } = f;
				if (widget.kind === 'custom' && !state.widgets.some((w) => w.id === widget.widget))
					throw new Error(`There's no widget "${widget.widget}" in the game`);
				const targets =
					f.to === 'everyone' ? 'all' : f.to === 'screens' ? 'screens' : f.to.map(player);
				return [manual({ type: 'push', widget, targets })];
			}
			case 'clear-screens':
				return [manual({ type: 'clear' })];
			case 'lock-answers':
				return state.manual.prompts.map((p) => manual({ type: 'lock', promptId: p.id }));
			case 'rearm-buzzers':
				return state.manual.prompts.flatMap((p) =>
					p.widget.kind === 'buzzer' ? [manual({ type: 'rearm', promptId: p.id })] : [],
				);
			default:
				return assertNever(f);
		}
	});
}

/** A fix in words, for the host to look over. */
export function describeFix(f: Fix): string {
	switch (f.do) {
		case 'set':
			return `Set ${f.of} ${f.key} to ${f.value === null ? 'nothing' : String(f.value)}`;
		case 'delete':
			return `Delete ${f.of} ${f.key}`;
		case 'tag':
			return `${f.add ? 'Give' : 'Take'} ${f.tag} ${f.add ? 'to' : 'from'} ${f.of}`;
		case 'move':
			return `Move ${f.player} to ${f.tag}`;
		case 'show':
			return `Show ${f.widget.kind} to ${Array.isArray(f.to) ? f.to.join(', ') : f.to}`;
		case 'clear-screens':
			return 'Clear screens';
		case 'lock-answers':
			return 'Lock answers';
		case 'rearm-buzzers':
			return 'Re-open buzzers';
		default:
			return assertNever(f);
	}
}
