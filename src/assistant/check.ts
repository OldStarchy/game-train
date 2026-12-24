import { ProgrammeSchema, type Programme } from '../engine/programme/schema';

/** Every object within a value, however deep. */
function* objectsIn(value: unknown): Generator<Record<string, unknown>> {
	if (Array.isArray(value)) for (const v of value) yield* objectsIn(v);
	else if (typeof value === 'object' && value !== null) {
		yield value as Record<string, unknown>;
		for (const v of Object.values(value)) yield* objectsIn(v);
	}
}

/** Problems that stop a programme being saved. */
export function errorsIn(p: Programme): string[] {
	const parsed = ProgrammeSchema.safeParse(p);
	return parsed.success
		? []
		: parsed.error.issues.slice(0, 10).map((i) => `${i.path.map(String).join('.')}: ${i.message}`);
}

/** Things that are allowed but almost certainly mistakes: names that lead nowhere. */
export function warningsIn(p: Programme): string[] {
	const out = new Set<string>();
	const has = (list: readonly { id: string }[], id: unknown) => list.some((x) => x.id === id);
	const pressed = new Set<unknown>();
	const handled = new Set<unknown>();

	const look = (where: string, value: unknown) => {
		for (const o of objectsIn(value)) {
			if (o.op === 'rows' && !has(p.tables, o.table))
				out.add(`${where} reads table "${String(o.table)}", which doesn't exist`);
			if (o.kind === 'custom' && !has(p.widgets, o.widget))
				out.add(`${where} shows widget "${String(o.widget)}", which doesn't exist`);
			if (o.do === 'call' && !has(p.rules, o.rule))
				out.add(`${where} runs rule "${String(o.rule)}", which doesn't exist`);
			if (o.el === 'button' || o.el === 'field') pressed.add(o.name);
		}
	};
	for (const r of p.rules) {
		look(`Rule ${r.id}`, r);
		if (r.event.on === 'control') handled.add(r.event.name);
	}
	for (const w of p.widgets) look(`Widget ${w.id}`, w);
	for (const name of pressed)
		if (!handled.has(name)) out.add(`Nothing happens when "${String(name)}" is pressed: no rule`);
	for (const name of handled)
		if (!pressed.has(name)) out.add(`No widget has a button or field named "${String(name)}"`);
	if (p.screen !== null && !has(p.widgets, p.screen))
		out.add(`The shared screen's widget "${p.screen}" doesn't exist`);
	for (const a of p.admin)
		if (a.kind === 'controls' && !has(p.widgets, a.widget))
			out.add(`Host panel ${a.id} shows widget "${a.widget}", which doesn't exist`);
	return [...out];
}
