import { describeAction, describeRule, type Names } from '../engine/script';
import { RuleSchema } from '../engine/script/schema';
import { SettingSchema } from '../engine/game/settings';
import { TableSchema } from '../engine/game/tables';
import { AdminWidgetSchema, InfoWidgetSchema, type Programme } from '../engine/programme/schema';
import { WidgetDefSchema } from '../engine/widget';

/** The parts of a programme that are lists of things with ids. */
export const LISTS = {
	rules: { schema: RuleSchema, noun: 'rule' },
	widgets: { schema: WidgetDefSchema, noun: 'widget' },
	tables: { schema: TableSchema, noun: 'table' },
	settings: { schema: SettingSchema, noun: 'setting' },
	layout: { schema: InfoWidgetSchema, noun: 'info widget' },
	admin: { schema: AdminWidgetSchema, noun: 'host panel' },
} as const;
export type ListPart = keyof typeof LISTS;
export const LIST_PARTS = Object.keys(LISTS) as ListPart[];

export type Item = Programme[ListPart][number];

export function idOf(item: Item): string {
	return 'id' in item ? item.id : item.key;
}

export function nameOfItem(item: Item): string {
	if ('name' in item) return item.name;
	if ('label' in item) return item.label;
	return ('title' in item ? item.title : undefined) ?? idOf(item);
}

/** A programme with one list replaced. The items must be of the right kind for it. */
export function withList(p: Programme, part: ListPart, items: readonly Item[]): Programme {
	return { ...p, [part]: items };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Order after `mine` changed it from `base`, keeping others' additions where they were. */
function mergeList(base: readonly Item[], mine: readonly Item[], current: readonly Item[]): Item[] {
	const was = new Map(base.map((x) => [idOf(x), x]));
	const wanted = new Map(mine.map((x) => [idOf(x), x]));
	const now = new Map(current.map((x) => [idOf(x), x]));
	const out: Item[] = [];
	for (const [id, item] of wanted) {
		const theirs = now.get(id);
		if (!same(was.get(id), item)) out.push(item);
		// Untouched here, so theirs stands, including having been deleted.
		else if (theirs) out.push(theirs);
	}
	for (const item of current) {
		const id = idOf(item);
		if (!was.has(id) && !wanted.has(id)) out.push(item);
	}
	return out;
}

/**
 * Bring changes made to a copy into the programme as it is now, which the
 * host may have gone on editing: only what the copy changed is replaced.
 */
export function mergeChanges(base: Programme, mine: Programme, current: Programme): Programme {
	let out = current;
	for (const key of Object.keys(mine) as (keyof Programme)[]) {
		if (same(base[key], mine[key])) continue;
		out = (LIST_PARTS as string[]).includes(key)
			? withList(
					out,
					key as ListPart,
					mergeList(base[key as ListPart], mine[key as ListPart], current[key as ListPart]),
				)
			: { ...out, [key]: mine[key] };
	}
	return out;
}

export interface ChangeLine {
	text: string;
	/** What it does now, for changes worth reading before accepting. */
	detail: string[];
}

const FIELD_NAMES: Partial<Record<keyof Programme, string>> = {
	name: 'the name',
	description: 'the description',
	tags: 'tags',
	data: 'starting data',
	privateKeys: 'which data is private',
	screen: 'what the shared screen shows',
	guide: 'the guides',
	recording: 'what the recap records',
};

/** Every change between two versions, a line each, for the host to look over. */
export function listChanges(before: Programme, after: Programme): ChangeLine[] {
	const names: Names = { me: 'player', ...pick(after) };
	const lines: ChangeLine[] = [];
	for (const [key, words] of Object.entries(FIELD_NAMES)) {
		const field = key as keyof Programme;
		if (!same(before[field], after[field])) lines.push({ text: `Change ${words}`, detail: [] });
	}
	for (const part of LIST_PARTS) {
		const { noun } = LISTS[part];
		const old = new Map(before[part].map((x) => [idOf(x), x]));
		const now = new Set(after[part].map((x) => idOf(x)));
		const start = lines.length;
		for (const item of after[part]) {
			const was = old.get(idOf(item));
			if (was && same(was, item)) continue;
			const verb = was ? 'Change' : 'Add';
			const rows = 'rows' in item ? ` (${String(item.rows.length)} rows)` : '';
			lines.push({
				text: `${verb} ${noun} “${nameOfItem(item)}”${rows}`,
				detail:
					'actions' in item
						? [describeRule(item, names), ...item.actions.map((a) => describeAction(a, names))]
						: [],
			});
		}
		for (const [id, item] of old)
			if (!now.has(id)) lines.push({ text: `Delete ${noun} “${nameOfItem(item)}”`, detail: [] });
		if (lines.length === start && !same(before[part], after[part]))
			lines.push({ text: `Reorder ${noun}s`, detail: [] });
	}
	return lines;
}

function pick({ rules, tables, widgets }: Programme) {
	return { rules, tables, widgets };
}

/** The programme in brief: enough to know what there is to read. */
export function outline(p: Programme): string {
	const names: Names = { me: 'player', ...pick(p) };
	const list = (title: string, items: readonly string[]) =>
		items.length === 0 ? `${title}: none` : `${title}:\n${items.map((x) => `- ${x}`).join('\n')}`;
	return [
		`Name: ${p.name}`,
		`Description: ${p.description || '(none)'}`,
		`Tags: ${JSON.stringify(p.tags)}`,
		`Starting data: ${JSON.stringify(p.data)}; private keys: ${p.privateKeys.join(', ') || 'none'}`,
		`Shared screen shows: ${p.screen ?? '(what everyone is shown)'}`,
		`Recap records: ${p.recording.join(', ') || 'nothing by itself'}`,
		`Guides: host ${String(p.guide.host.length)} characters, players ${String(p.guide.players.length)}`,
		list(
			'Rules',
			p.rules.map((r) =>
				`${r.id} “${r.name}”${r.enabled ? '' : ' (off)'}: ${describeRule(r, names)} → ${r.actions.map((a) => describeAction(a, names)).join('; ')}`.slice(
					0,
					500,
				),
			),
		),
		list(
			'Widgets',
			p.widgets.map((w) => `${w.id} “${w.name}”`),
		),
		list(
			'Tables',
			p.tables.map(
				(t) =>
					`${t.id} “${t.name}”: ${String(t.rows.length)} rows of ${t.columns.map((c) => c.key).join(', ')}`,
			),
		),
		list(
			'Settings',
			p.settings.map((s) => `${s.key} “${s.label}” (${s.type.kind})`),
		),
		list(
			'Layout',
			p.layout.map((w) => `${w.id} “${w.title ?? ''}”`),
		),
		list(
			'Host panels',
			p.admin.map((a) => (a.kind === 'controls' ? `${a.id}: widget ${a.widget}` : a.id)),
		),
	].join('\n');
}
