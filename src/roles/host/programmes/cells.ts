import type { DataValue, Table } from '../../../engine/game';
import { idFor } from '../ids';

/** What's typed in a cell: numbers are stored as numbers, empty cells as nothing. */
export function parseCell(text: string): DataValue {
	if (text === '') return null;
	const n = Number(text);
	// Only when nothing is lost: "007" and "1.50" stay as typed.
	return String(n) === text ? n : text;
}

export function cellText(value: DataValue | undefined): string {
	return value === null || value === undefined ? '' : String(value);
}

/** Rows copied from a spreadsheet (tab-separated, a line per row), matched to columns in order. */
export function parsePasted(text: string, table: Table): Table['rows'] {
	const taken = table.rows.map((r) => r.id);
	return text.split(/\r?\n/).flatMap((line) => {
		if (line.trim() === '') return [];
		const cells = line.split('\t').map((c) => c.trim().slice(0, 500));
		const id = idFor('r1', taken, 'r1');
		taken.push(id);
		return [
			{
				id,
				cells: Object.fromEntries(table.columns.map((c, i) => [c.key, parseCell(cells[i] ?? '')])),
			},
		];
	});
}
