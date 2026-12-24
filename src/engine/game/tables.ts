import { z } from 'zod';
import type { DataValue } from './state';

/**
 * Tables: a programme's content, such as a list of questions. Rows are
 * subjects, like players and tags: rules can keep data on them ("asked"),
 * which hides the cell of the same name while the game runs and never
 * changes the table itself.
 */
export interface Table {
	id: string;
	name: string;
	columns: { key: string; label: string }[];
	rows: { id: string; cells: Record<string, DataValue> }[];
}

export const MAX_TABLE_ROWS = 1000;

const KeySchema = z
	.string()
	.min(1)
	.max(40)
	.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Keys are lowercase letters, digits, - and _');

export const TableSchema: z.ZodType<Table> = z
	.object({
		id: KeySchema,
		name: z.string().min(1).max(80),
		columns: z
			.array(z.object({ key: KeySchema, label: z.string().min(1).max(40) }))
			.min(1)
			.max(20)
			.refine(
				(c) => new Set(c.map((x) => x.key)).size === c.length,
				'Two columns have the same key',
			),
		rows: z
			.array(
				z.object({
					id: KeySchema,
					cells: z.record(
						KeySchema,
						z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
					),
				}),
			)
			.max(MAX_TABLE_ROWS),
	})
	.refine(
		(t) => new Set(t.rows.map((r) => r.id)).size === t.rows.length,
		'Two rows have the same id',
	);

export const TablesSchema = z
	.array(TableSchema)
	.max(20)
	.refine((l) => new Set(l.map((t) => t.id)).size === l.length, 'Two tables have the same id');
