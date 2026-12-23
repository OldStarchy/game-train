import { describe, expect, it } from 'vitest';
import { cellText, parseCell, parsePasted } from './cells';

describe('cells', () => {
	it('stores numbers as numbers only when nothing is lost', () => {
		expect(['', '12', '-1.5', '007', '1.50', 'x'].map(parseCell)).toEqual([
			null,
			12,
			-1.5,
			'007',
			'1.50',
			'x',
		]);
		expect(cellText(parseCell('1912'))).toBe('1912');
	});

	it('reads rows copied from a spreadsheet, with ids of their own', () => {
		const table = {
			id: 'q',
			name: 'Q',
			columns: [
				{ key: 'question', label: 'Question' },
				{ key: 'answer', label: 'Answer' },
			],
			rows: [{ id: 'r1', cells: {} }],
		};
		const rows = parsePasted(
			'Two plus two\t4\r\n\r\nCapital of Fiji\tSuva\textra\nNo answer',
			table,
		);
		expect(rows.map((r) => r.cells)).toEqual([
			{ question: 'Two plus two', answer: 4 },
			{ question: 'Capital of Fiji', answer: 'Suva' },
			{ question: 'No answer', answer: null },
		]);
		expect(new Set(['r1', ...rows.map((r) => r.id)]).size).toBe(4);
	});
});
