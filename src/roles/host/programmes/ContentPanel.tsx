import { useState } from 'react';
import { MAX_TABLE_ROWS, type GameAction, type GameState, type Table } from '../../../engine/game';
import { ShowMore } from '../../../widgets/ShowMore';
import { Disclosure, Panel } from '../../shared/Panel';
import { idFor } from '../ids';
import { cellText, parseCell, parsePasted } from './cells';

/** A programme's content: its tables of questions, clues and so on. */
export function ContentPanel({
	state,
	dispatch,
	defaultOpen = state.tables.some((t) => t.rows.length > 0),
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	defaultOpen?: boolean;
}) {
	const { tables } = state;
	const setTables = (next: readonly Table[]) => {
		dispatch({ type: 'edit-programme', change: { tables: next } });
	};
	const rows = tables.reduce((sum, t) => sum + t.rows.length, 0);
	return (
		<Panel
			title="Content"
			hint={rows > 0 ? tables.map((t) => t.name).join(', ') : 'Questions, clues, word lists'}
			collapsible
			defaultOpen={defaultOpen}
		>
			{tables.map((table) => (
				<TableEditor
					key={table.id}
					table={table}
					onChange={(next) => {
						setTables(tables.map((t) => (t.id === table.id ? next : t)));
					}}
					onDelete={() => {
						setTables(tables.filter((t) => t.id !== table.id));
					}}
				/>
			))}
			<button
				type="button"
				className="secondary"
				onClick={() => {
					const id = idFor(
						'table',
						tables.map((t) => t.id),
						'table',
					);
					setTables([
						...tables,
						{ id, name: 'New table', columns: [{ key: 'text', label: 'Text' }], rows: [] },
					]);
				}}
			>
				Add a table
			</button>
		</Panel>
	);
}

function TableEditor({
	table,
	onChange,
	onDelete,
}: {
	table: Table;
	onChange: (table: Table) => void;
	onDelete: () => void;
}) {
	const [open, setOpen] = useState<string | null>(null);
	const [pasted, setPasted] = useState('');
	const newRows = parsePasted(pasted, table);
	const full = table.rows.length >= MAX_TABLE_ROWS;

	function addRow() {
		const id = idFor(
			'r1',
			table.rows.map((r) => r.id),
			'r1',
		);
		onChange({ ...table, rows: [...table.rows, { id, cells: {} }] });
		setOpen(id);
	}

	return (
		<section className="stack" aria-label={table.name}>
			<h3>
				{table.name} <span className="muted small">({table.rows.length})</span>
			</h3>
			<ShowMore items={table.rows} limit={12} noun="rows" pinned={(r) => r.id === open}>
				{(visible) => (
					<ul className="table-rows">
						{visible.map((r) => {
							const number = table.rows.indexOf(r) + 1;
							const summary = table.columns
								.map((c) => cellText(r.cells[c.key]))
								.filter(Boolean)
								.join(' · ');
							return (
								<li key={r.id}>
									<button
										type="button"
										className="table-row"
										aria-expanded={open === r.id}
										onClick={() => {
											setOpen(open === r.id ? null : r.id);
										}}
									>
										<span className="muted">{number}</span> {summary || 'Empty row'}
									</button>
									{open === r.id && (
										<div className="stack table-cells">
											{table.columns.map((c) => (
												<label key={c.key}>
													{c.label}
													<textarea
														rows={1}
														value={cellText(r.cells[c.key])}
														maxLength={500}
														onChange={(e) => {
															const cells = { ...r.cells, [c.key]: parseCell(e.target.value) };
															onChange({
																...table,
																rows: table.rows.map((x) => (x.id === r.id ? { ...x, cells } : x)),
															});
														}}
													/>
												</label>
											))}
											<button
												type="button"
												className="link small"
												onClick={() => {
													onChange({ ...table, rows: table.rows.filter((x) => x.id !== r.id) });
												}}
											>
												Delete row {number}
											</button>
										</div>
									)}
								</li>
							);
						})}
					</ul>
				)}
			</ShowMore>
			<div className="actions">
				<button type="button" className="secondary" disabled={full} onClick={addRow}>
					Add a row
				</button>
				{table.rows.length > 0 && (
					<button
						type="button"
						className="link small"
						onClick={() => {
							onChange({ ...table, rows: [] });
						}}
					>
						Remove all rows
					</button>
				)}
			</div>
			<Disclosure summary="Paste rows from a spreadsheet">
				<label htmlFor={`paste-${table.id}`}>
					Columns in order: {table.columns.map((c) => c.label).join(', ')}
				</label>
				<textarea
					id={`paste-${table.id}`}
					rows={4}
					value={pasted}
					onChange={(e) => {
						setPasted(e.target.value);
					}}
				/>
				<button
					type="button"
					className="secondary"
					disabled={newRows.length === 0 || table.rows.length + newRows.length > MAX_TABLE_ROWS}
					onClick={() => {
						onChange({ ...table, rows: [...table.rows, ...newRows] });
						setPasted('');
					}}
				>
					Add {newRows.length} {newRows.length === 1 ? 'row' : 'rows'}
				</button>
			</Disclosure>
			<Disclosure summary="Table name and columns">
				<label>
					Table name
					<input
						value={table.name}
						maxLength={80}
						onChange={(e) => {
							onChange({ ...table, name: e.target.value });
						}}
					/>
				</label>
				<p className="muted small">
					Rules and widgets call this table <code>{table.id}</code>.
				</p>
				{table.columns.map((c) => (
					<div key={c.key} className="row">
						<label>
							Column <code>{c.key}</code>
							<input
								value={c.label}
								maxLength={40}
								onChange={(e) => {
									const label = e.target.value;
									onChange({
										...table,
										columns: table.columns.map((x) => (x.key === c.key ? { ...x, label } : x)),
									});
								}}
							/>
						</label>
						<button
							type="button"
							className="link small"
							aria-label={`Delete column ${c.label}`}
							disabled={table.columns.length === 1}
							onClick={() => {
								onChange({ ...table, columns: table.columns.filter((x) => x.key !== c.key) });
							}}
						>
							Delete
						</button>
					</div>
				))}
				<AddColumn
					taken={table.columns.map((c) => c.key)}
					onAdd={(label, key) => {
						onChange({ ...table, columns: [...table.columns, { key, label }] });
					}}
				/>
				<button type="button" className="link small" onClick={onDelete}>
					Delete this table
				</button>
			</Disclosure>
		</section>
	);
}

function AddColumn({
	taken,
	onAdd,
}: {
	taken: readonly string[];
	onAdd: (label: string, key: string) => void;
}) {
	const [label, setLabel] = useState('');
	return (
		<div className="row">
			<label>
				New column
				<input
					value={label}
					maxLength={40}
					onChange={(e) => {
						setLabel(e.target.value);
					}}
				/>
			</label>
			<button
				type="button"
				className="secondary small"
				disabled={!label.trim() || taken.length >= 20}
				onClick={() => {
					onAdd(label.trim(), idFor(label, taken, 'column'));
					setLabel('');
				}}
			>
				Add column
			</button>
		</div>
	);
}
