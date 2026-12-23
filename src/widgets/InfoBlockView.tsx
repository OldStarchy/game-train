import { useState } from 'react';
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

type Row = InfoBlock['rows'][number];

/**
 * An info widget's result, already evaluated for this device by the host. A
 * template renders as one line from the first row; otherwise rows render as
 * a list (one column) or a table.
 *
 * Long results arrive a window at a time. Collapsed, the device shows the
 * preview (with the viewer's own row pinned underneath if it's further down)
 * and a "show all" button; expanded, one page at a time. `onPage` asks the
 * host for a page (null: back to the preview); without it the block can't be
 * expanded.
 */
export function InfoBlockView({
	block,
	onPage,
	compact = false,
}: {
	block: InfoBlock;
	onPage?: (page: number | null) => void;
	/**
	 * Keep out of the way of a prompt: a list or table shows as one line (the
	 * viewer's own row, or the first) until tapped.
	 */
	compact?: boolean;
}) {
	const { title, template, columns, rows, offset, total, pageSize, own } = block;
	const first = rows[0];
	const current = pageSize === undefined ? null : Math.floor(offset / pageSize);
	// Set when a page was asked for from the page showing now; the host's
	// answer changes the page, which ends the wait.
	const [askedFrom, setAskedFrom] = useState<{ page: number | null } | null>(null);
	const waiting = askedFrom !== null && askedFrom.page === current;
	const ask = (page: number | null) => {
		setAskedFrom({ page: current });
		onPage?.(page);
	};
	const [open, setOpen] = useState(false);

	if (template !== undefined && first) {
		return (
			<section className="info-card" aria-label={title ?? undefined}>
				{title && <p className="info-title">{title}</p>}
				<p className="info-line">{fillTemplate(template, columns, first)}</p>
			</section>
		);
	}

	if (compact && !open) {
		const line = own ?? (first && { index: offset, cells: first });
		return (
			<section className="info-card compact" aria-label={title ?? undefined}>
				<button
					type="button"
					className="info-summary"
					aria-expanded={false}
					onClick={() => {
						setOpen(true);
					}}
				>
					{title && <span className="info-title">{title}</span>}
					{line && (
						<span className={own ? 'own' : undefined}>
							{block.ranked ? `${String(own?.rank ?? line.index + 1)}. ` : ''}
							{line.cells.map(show).join(' · ')}
						</span>
					)}
				</button>
			</section>
		);
	}

	const lastShown = offset + rows.length;
	// Pinned under the preview when it's further down than what's shown.
	const pinned = current === null && own && own.index >= lastShown ? own : undefined;
	const pages = pageSize === undefined ? 1 : Math.ceil(total / pageSize);

	return (
		<section className="info-card" aria-label={title ?? undefined} aria-busy={waiting}>
			{compact ? (
				<button
					type="button"
					className="info-summary"
					aria-expanded
					onClick={() => {
						setOpen(false);
						if (current !== null) ask(null);
					}}
				>
					{title && <span className="info-title">{title}</span>}
				</button>
			) : (
				title && <p className="info-title">{title}</p>
			)}
			<Rows
				block={block}
				entries={[
					...rows.map((cells, i) => ({
						index: offset + i,
						rank: block.ranks?.[i] ?? offset + i + 1,
						cells,
					})),
					...(pinned
						? [
								{
									index: pinned.index,
									rank: pinned.rank ?? pinned.index + 1,
									cells: pinned.cells,
									gap: pinned.index > lastShown,
								},
							]
						: []),
				]}
			/>
			{onPage && current === null && total > lastShown && (
				<button
					type="button"
					className="secondary small info-more"
					onClick={() => {
						ask(0);
					}}
				>
					Show all {total}
				</button>
			)}
			{onPage && current !== null && (
				<nav className="info-pager" aria-label={`${title ?? 'List'} pages`}>
					{pages > 1 && (
						<>
							<button
								type="button"
								className="secondary small"
								disabled={current === 0}
								onClick={() => {
									ask(current - 1);
								}}
							>
								Previous
							</button>
							<span className="muted small">
								{current + 1} of {pages}
							</span>
							<button
								type="button"
								className="secondary small"
								disabled={current >= pages - 1}
								onClick={() => {
									ask(current + 1);
								}}
							>
								Next
							</button>
						</>
					)}
					<button
						type="button"
						className="link small"
						onClick={() => {
							ask(null);
						}}
					>
						Show less
					</button>
				</nav>
			)}
		</section>
	);
}

interface Entry {
	/** Position in the whole result. */
	index: number;
	/** Place in the ranking; rows that tie share one. */
	rank: number;
	cells: Row;
	/** Rows were skipped before this one. */
	gap?: boolean;
}

function Rows({ block, entries }: { block: InfoBlock; entries: readonly Entry[] }) {
	const { columns, headings, ranked, own } = block;
	const isOwn = (e: Entry) => own?.index === e.index;
	const rank = (e: Entry) => (ranked ? `${String(e.rank)}. ` : '');

	if (columns.length === 1) {
		return (
			<ol className="info-list">
				{entries.map((e) => (
					<li
						key={e.index}
						className={isOwn(e) ? 'own' : undefined}
						data-gap={e.gap ? '' : undefined}
						aria-current={isOwn(e) || undefined}
					>
						{rank(e)}
						{show(e.cells[0])}
					</li>
				))}
			</ol>
		);
	}
	return (
		<table className="info-table">
			<thead>
				<tr>
					{ranked && (
						<th scope="col">
							<span className="visually-hidden">Rank</span>
						</th>
					)}
					{columns.map((c, i) => (
						<th key={c} scope="col">
							{headings?.[i] ?? c}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{entries.map((e) => (
					<tr
						key={e.index}
						className={isOwn(e) ? 'own' : undefined}
						data-gap={e.gap ? '' : undefined}
						aria-current={isOwn(e) || undefined}
					>
						{ranked && <td className="info-rank">{e.rank}</td>}
						{columns.map((c, j) => (
							<td key={c}>{show(e.cells[j])}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}
