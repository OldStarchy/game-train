/** A short id from a name, unique among `taken`. */
export function idFor(name: string, taken: readonly string[], fallback: string): string {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 32) || fallback;
	let id = base;
	for (let i = 2; taken.includes(id); i++) id = `${base}-${String(i)}`;
	return id;
}
