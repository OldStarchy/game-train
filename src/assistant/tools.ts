import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { reduceGame, type GameState, type HostFix } from '../engine/game';
import { BUILT_IN, setupOf, type Programme } from '../engine/programme';
import { ProgrammeSchema } from '../engine/programme/schema';
import { errorsIn, warningsIn } from './check';
import { idOf, LIST_PARTS, LISTS, nameOfItem, withList, type Item, type ListPart } from './draft';
import { describeFix, describeGame, FixesSchema, toHostFixes } from './live';
import type { Mode } from './reference';
import { rehearse, RehearsalSchema } from './rehearse';

const MAX_RESULT = 40_000;

const PartSchema = z.enum(LIST_PARTS as [ListPart, ...ListPart[]]);
const ReadSchema = z.object({
	part: PartSchema.or(z.enum(['guide'])),
	ids: z.array(z.string()).optional(),
});
const PutSchema = z.object({ part: PartSchema, items: z.array(z.unknown()).min(1).max(50) });
const RemoveSchema = z.object({ part: PartSchema, ids: z.array(z.string()).min(1) });
const ReorderSchema = z.object({ part: PartSchema, ids: z.array(z.string()) });
const AddRowsSchema = z.object({
	table: z.string(),
	rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
});
const FIELDS = ProgrammeSchema.pick({
	name: true,
	description: true,
	tags: true,
	data: true,
	privateKeys: true,
	screen: true,
	guide: true,
	recording: true,
}).partial();
/** What can be set on the setup of a live game; the rest is the game's own by then. */
const LIVE_FIELDS = FIELDS.pick({ screen: true, guide: true, recording: true });

function schemaFor(schema: z.ZodType): Anthropic.Tool.InputSchema {
	const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
	delete json.$schema;
	return { ...json, type: 'object' };
}

export function toolsFor(mode: Mode): Anthropic.Tool[] {
	const tool = (name: string, description: string, schema: z.ZodType): Anthropic.Tool => ({
		name,
		description,
		input_schema: schemaFor(schema),
	});
	return [
		tool(
			'read',
			'Read items of one part of the draft in full, all of them or by id. Tables include their rows.',
			ReadSchema,
		),
		tool(
			'read_example',
			'Read a ready-made programme in full, to follow its patterns.',
			z.object({ id: z.string() }),
		),
		tool(
			'put',
			'Add items to a part of the draft, or replace the ones with the same id (key, for settings). Each must be complete and in the format of that part.',
			PutSchema,
		),
		tool('remove', 'Remove items from a part of the draft by id.', RemoveSchema),
		tool(
			'reorder',
			'Put the items of a part in this order. Rules run in order when an event sets off several.',
			ReorderSchema,
		),
		tool(
			'add_rows',
			'Add rows to a table, giving each row’s cells in column order. Row ids are made for you.',
			AddRowsSchema,
		),
		tool(
			'set_fields',
			'Set the parts of the draft that aren’t lists. Each field given replaces the old one entirely.',
			mode === 'game' ? LIVE_FIELDS : FIELDS,
		),
		tool(
			'rehearse',
			'Play the draft from the start with pretend players (Ava, Ben, Cleo, Dev, Eli, Fay, Gus, Hana). Press the host’s buttons and use players’ phones; "look" reports what everyone sees at that point, and the end is always reported, along with any rule errors.',
			RehearsalSchema,
		),
		...(mode === 'game'
			? [
					tool(
						'read_game',
						'Read the live game as it is now: players, tags, data, what’s showing, answers and the rules log.',
						z.object({}),
					),
					tool(
						'fix_game',
						'Propose changes to the live game itself, applied together as one undoable step after any setup changes. Calling it again replaces the earlier proposal; an empty list withdraws it.',
						FixesSchema,
					),
				]
			: []),
	];
}

/** Which item is being written, from input that may be only partly there. */
function latestItem(input: unknown): string {
	const items = z.object({ items: z.array(z.unknown()) }).safeParse(input).data?.items ?? [];
	const names = items.flatMap((item) => {
		const name = z.object({ name: z.string().min(1) }).safeParse(item).data?.name;
		return name === undefined ? [] : [name];
	});
	const last = names.at(-1);
	return last === undefined ? '' : ` (${String(names.length)}): ${last}`;
}

/** What the host sees while a tool runs. */
export function activityFor(name: string, input: unknown): string {
	const part = z.object({ part: z.string() }).safeParse(input).data?.part;
	const words = part === 'admin' ? 'host panels' : (part ?? 'things');
	switch (name) {
		case 'read':
			return `Reading ${words}`;
		case 'read_example':
			return 'Looking at a ready-made game';
		case 'put':
			return `Writing ${words}${latestItem(input)}`;
		case 'remove':
			return `Removing ${words}`;
		case 'reorder':
			return `Reordering ${words}`;
		case 'add_rows':
			return 'Adding rows';
		case 'set_fields':
			return 'Changing the basics';
		case 'rehearse':
			return 'Trying it out with pretend players';
		case 'read_game':
			return 'Looking at the game';
		case 'fix_game':
			return 'Working out a fix';
		default:
			return 'Working';
	}
}

export interface GameFix {
	label: string;
	actions: HostFix[];
	lines: string[];
}

/** What the assistant is working on: its draft, and in a live game, a fix to propose. */
export class Workspace {
	fix: GameFix | null = null;

	constructor(
		readonly mode: Mode,
		public draft: Programme,
		/** The live game now, and whether to keep its secrets from the assistant. */
		private readonly game: () => { state: GameState; hideSecrets: boolean } | null,
	) {}

	/** Carry out a tool call. Throws with a message for the assistant if it can't be done. */
	run(name: string, input: unknown): string {
		const result = this.dispatch(name, input);
		return result.length > MAX_RESULT
			? `${result.slice(0, MAX_RESULT)}\n(cut short: ask for less at a time)`
			: result;
	}

	private dispatch(name: string, input: unknown): string {
		switch (name) {
			case 'read': {
				const { part, ids } = ReadSchema.parse(input);
				if (part === 'guide') return JSON.stringify(this.draft.guide);
				const items = this.draft[part] as readonly Item[];
				if (!ids) return JSON.stringify(items);
				return JSON.stringify(ids.map((id) => this.find(part, id)));
			}
			case 'read_example': {
				const { id } = z.object({ id: z.string() }).parse(input);
				const found = BUILT_IN.find((b) => b.id === id);
				if (!found) throw new Error(`Ready-made ones: ${BUILT_IN.map((b) => b.id).join(', ')}`);
				// Two rows of each table show what they're for.
				const tables = found.programme.tables.map((t) => ({ ...t, rows: t.rows.slice(0, 2) }));
				return JSON.stringify({ ...found.programme, tables });
			}
			case 'put': {
				const { part, items } = PutSchema.parse(input);
				const { schema } = LISTS[part];
				const parsed = items.map((raw, i) => {
					const result = (schema as z.ZodType<Item>).safeParse(raw);
					if (!result.success)
						throw new Error(
							`Item ${String(i + 1)} isn't valid, so nothing was changed:\n${explain(result.error)}`,
						);
					return result.data;
				});
				const list = [...(this.draft[part] as readonly Item[])];
				for (const item of parsed) {
					const at = list.findIndex((x) => idOf(x) === idOf(item));
					if (at < 0) list.push(item);
					else list[at] = item;
				}
				return this.accept(withList(this.draft, part, list));
			}
			case 'remove': {
				const { part, ids } = RemoveSchema.parse(input);
				for (const id of ids) this.find(part, id);
				const kept = (this.draft[part] as readonly Item[]).filter((x) => !ids.includes(idOf(x)));
				return this.accept(withList(this.draft, part, kept));
			}
			case 'reorder': {
				const { part, ids } = ReorderSchema.parse(input);
				const items = this.draft[part] as readonly Item[];
				if (new Set(ids).size !== ids.length || ids.length !== items.length)
					throw new Error(`Give every id once: ${items.map(idOf).join(', ')}`);
				return this.accept(
					withList(
						this.draft,
						part,
						ids.map((id) => this.find(part, id)),
					),
				);
			}
			case 'add_rows': {
				const { table, rows } = AddRowsSchema.parse(input);
				const found = this.draft.tables.find((t) => t.id === table);
				if (!found) throw new Error(`There's no table "${table}"`);
				const taken = new Set(found.rows.map((r) => r.id));
				let next = found.rows.length + 1;
				const added = rows.map((cells) => {
					while (taken.has(`r${String(next)}`)) next++;
					const id = `r${String(next)}`;
					taken.add(id);
					return {
						id,
						cells: Object.fromEntries(found.columns.map((c, i) => [c.key, cells[i] ?? null])),
					};
				});
				const tables = this.draft.tables.map((t) =>
					t.id === table ? { ...t, rows: [...t.rows, ...added] } : t,
				);
				return this.accept({ ...this.draft, tables });
			}
			case 'set_fields': {
				const result = (this.mode === 'game' ? LIVE_FIELDS : FIELDS).strict().safeParse(input);
				if (!result.success) throw new Error(explain(result.error));
				return this.accept({ ...this.draft, ...result.data } as Programme);
			}
			case 'rehearse': {
				const { players, steps } = RehearsalSchema.parse(input);
				return rehearse(this.draft, players, steps);
			}
			case 'read_game': {
				const game = this.live();
				return describeGame(game.state, game.hideSecrets);
			}
			case 'fix_game': {
				const { label, fixes } = FixesSchema.parse(input);
				if (fixes.length === 0) {
					this.fix = null;
					return 'Withdrawn.';
				}
				const { state, hideSecrets } = this.live();
				// As it will be once the draft's setup is in place.
				const ready = reduceGame(
					state,
					{ type: 'edit-programme', change: setupOf(this.draft) },
					{ now: 0, random: () => 0 },
				).state;
				const actions = toHostFixes(ready, fixes);
				this.fix = { label, actions, lines: fixes.map(describeFix) };
				const after = reduceGame(
					ready,
					{ type: 'fix', label, actions },
					{ now: 0, random: () => 0 },
				).state;
				return `Ready to propose. The game would then be:\n${describeGame(after, hideSecrets)}`;
			}
			default:
				throw new Error(`There's no tool called ${name}`);
		}
	}

	private live() {
		const game = this.game();
		if (!game) throw new Error("There's no live game here");
		return game;
	}

	private find(part: ListPart, id: string): Item {
		const items = this.draft[part] as readonly Item[];
		const item = items.find((x) => idOf(x) === id);
		if (!item)
			throw new Error(
				`${part} has no "${id}". There's: ${items.map((x) => `${idOf(x)} (${nameOfItem(x)})`).join(', ') || 'nothing'}`,
			);
		return item;
	}

	private accept(next: Programme): string {
		const errors = errorsIn(next);
		if (errors.length > 0)
			throw new Error(
				`That would make the programme invalid, so nothing was changed:\n${errors.join('\n')}`,
			);
		this.draft = next;
		const warnings = warningsIn(next);
		return warnings.length === 0
			? 'Done.'
			: `Done. Still to sort out:\n${warnings.map((w) => `- ${w}`).join('\n')}`;
	}
}

function explain(error: z.ZodError): string {
	return z.prettifyError(error).slice(0, 4000);
}
