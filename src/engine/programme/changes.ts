import type { Programme } from './schema';

/** What changed between two versions of a programme. */
export interface Change {
	/** In a few words: "rule Wrong answer", "3 rows in Questions". */
	label: string;
	/** Where, if it was a single value: the same place twice in a row is still one edit. */
	path: string | null;
}

type Json = unknown;
const isObject = (v: Json): v is Readonly<Record<string, Json>> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** The one value that differs, as a path; null if none or several do. */
function onlyDifference(a: Json, b: Json): { path: string } | 'none' | 'several' {
	if (Object.is(a, b)) return 'none';
	let keys: string[];
	if (Array.isArray(a) && Array.isArray(b)) {
		if (a.length !== b.length) return 'several';
		keys = [...a.keys()].map(String);
	} else if (isObject(a) && isObject(b)) {
		keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
	} else {
		// Values, or something replaced by a different kind of thing.
		const simple = (v: Json) => typeof v !== 'object' || v === null;
		return simple(a) && simple(b) ? { path: '' } : 'several';
	}
	let found: string | null = null;
	for (const key of keys) {
		const inA = (a as Record<string, Json>)[key];
		const inB = (b as Record<string, Json>)[key];
		const inner = onlyDifference(inA, inB);
		if (inner === 'none') continue;
		if (inner === 'several' || found !== null) return 'several';
		found = `/${key}${inner.path}`;
	}
	return found === null ? 'none' : { path: found };
}

const same = (a: Json, b: Json) => onlyDifference(a, b) === 'none';

/** What happened to a list of things with ids and names. */
function describeList<T>(
	before: readonly T[],
	after: readonly T[],
	id: (item: T) => string,
	describe: (item: T) => string,
	noun: string,
): string {
	const old = new Map(before.map((x) => [id(x), x]));
	const now = new Set(after.map(id));
	const added = after.filter((x) => !old.has(id(x)));
	const removed = before.filter((x) => !now.has(id(x)));
	const changed = after.filter((x) => {
		const was = old.get(id(x));
		return was !== undefined && !same(was, x);
	});
	const [touched] = [...added, ...removed, ...changed];
	if (touched === undefined) return `order of ${noun}`;
	if (added.length + removed.length + changed.length > 1) return noun;
	const verb = added.length > 0 ? 'add ' : removed.length > 0 ? 'delete ' : '';
	return `${verb}${describe(touched)}`;
}

const PARTS: { [K in keyof Programme]: (before: Programme[K], after: Programme[K]) => string } = {
	schemaVersion: () => 'version',
	name: () => 'name',
	description: () => 'description',
	tags: () => 'tags',
	data: () => 'starting data',
	privateKeys: () => 'private data',
	layout: () => 'layout',
	admin: () => 'host controls',
	rules: (a, b) =>
		describeList(
			a,
			b,
			(r) => r.id,
			(r) => `rule ${r.name}`,
			'rules',
		),
	tables: (a, b) => {
		const [table] = b.filter((t) => {
			const was = a.find((x) => x.id === t.id);
			return was && was.rows.length !== t.rows.length;
		});
		const was = a.find((x) => x.id === table?.id);
		if (table && was) {
			const n = table.rows.length - was.rows.length;
			const count = Math.abs(n);
			return `${n > 0 ? 'add' : 'delete'} ${String(count)} ${count === 1 ? 'row' : 'rows'} in ${table.name}`;
		}
		return describeList(
			a,
			b,
			(t) => t.id,
			(t) => t.name,
			'tables',
		);
	},
	widgets: (a, b) =>
		describeList(
			a,
			b,
			(w) => w.id,
			(w) => `widget ${w.name}`,
			'widgets',
		),
	screen: () => 'shared screen',
	settings: (a, b) =>
		describeList(
			a,
			b,
			(s) => s.key,
			(s) => `setting ${s.label}`,
			'settings',
		),
	guide: () => 'guide',
	recording: () => 'what the recap records',
};

function describePart<K extends keyof Programme>(
	key: K,
	before: Partial<Pick<Programme, K>>,
	after: Partial<Pick<Programme, K>>,
): string {
	const a = before[key];
	const b = after[key];
	return a === undefined || b === undefined ? key : PARTS[key](a, b);
}

/** What changed between two versions of a programme, or of the same parts of one; null if nothing did. */
export function describeChange(
	before: Partial<Programme>,
	after: Partial<Programme>,
): Change | null {
	const parts = (Object.keys(PARTS) as (keyof Programme)[]).filter(
		(key) => !same(before[key], after[key]),
	);
	const [part] = parts;
	if (part === undefined) return null;
	const difference = onlyDifference(before, after);
	return {
		label: parts.length > 1 ? 'several changes' : describePart(part, before, after),
		path: typeof difference === 'object' ? difference.path : null,
	};
}
