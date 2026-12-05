import type { InfoBlock } from '../protocol/messages';

type Cell = InfoBlock['rows'][number][number];

function show(value: Cell | undefined): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'boolean') return value ? 'yes' : 'no';
	return String(value);
}

/** Fill `{column}` placeholders from one row. */
export function fillTemplate(
	template: string,
	columns: readonly string[],
	row: readonly Cell[],
): string {
	return template.replace(/\{([a-z0-9_-]+)\}/gi, (match, name: string) => {
		const i = columns.indexOf(name);
		return i === -1 ? match : show(row[i]);
	});
}

/**
 * An info widget's result, already evaluated for this device by the host. A
 * template renders as one line from the first row; otherwise rows render as
 * a list (one column) or a table.
 */
export function InfoBlockView({ block }: { block: InfoBlock }) {
	const { title, template, columns, headings, rows } = block;
	const first = rows[0];
	if (template !== undefined && first) {
		return (
			<section className="info-card" aria-label={title ?? undefined}>
				{title && <p className="info-title">{title}</p>}
				<p className="info-line">{fillTemplate(template, columns, first)}</p>
			</section>
		);
	}
	return (
		<section className="info-card" aria-label={title ?? undefined}>
			{title && <p className="info-title">{title}</p>}
			{columns.length === 1 ? (
				<ul className="info-list">
					{rows.map((row, i) => (
						// Rows have no identity beyond their position in the result.
						<li key={i}>{show(row[0])}</li>
					))}
				</ul>
			) : (
				<table className="info-table">
					<thead>
						<tr>
							{columns.map((c, i) => (
								<th key={c} scope="col">
									{headings?.[i] ?? c}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row, i) => (
							<tr key={i}>
								{columns.map((c, j) => (
									<td key={c}>{show(row[j])}</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			)}
		</section>
	);
}
