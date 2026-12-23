import { useContext } from 'react';
import { ELEMENTS, type Element } from '../../../engine/widget';
import { EXPRS, type Expr, type SlotType } from '../../../engine/script';
import { COLORS, type Color } from '../../../protocol/colors';
import { TEXT_SIZES } from '../../../protocol/customWidget';
import { assertNever } from '../../../lib/assertNever';
import { FieldEditor, isKeyOf, ScopeContext } from '../rules/ExprEditor';

/** A list of elements: each editable, movable and removable, plus "add". */
export function ElementsEditor({
	elements,
	label,
	onChange,
}: {
	elements: readonly Element[];
	label: string;
	onChange: (elements: Element[]) => void;
}) {
	return (
		<div className="block" role="group" aria-label={label}>
			{elements.map((element, i) => {
				const name = `${label} ${String(i + 1)}`;
				const swap = (j: number) => {
					const next = [...elements];
					next.splice(j, 0, ...next.splice(i, 1));
					onChange(next);
				};
				return (
					// Positional: elements have no identity beyond their place.
					<details key={i} className="element">
						<summary>
							<span className="element-kind">{ELEMENTS[element.el].label}</span>{' '}
							<span className="muted small">{summarise(element)}</span>
						</summary>
						<div className="stack">
							<ElementFields
								element={element}
								label={name}
								onChange={(next) => {
									onChange(elements.map((x, j) => (j === i ? next : x)));
								}}
							/>
							<span className="action-tools">
								<button
									type="button"
									className="link small"
									aria-label={`Move ${name} up`}
									disabled={i === 0}
									onClick={() => {
										swap(i - 1);
									}}
								>
									↑
								</button>
								<button
									type="button"
									className="link small"
									aria-label={`Move ${name} down`}
									disabled={i === elements.length - 1}
									onClick={() => {
										swap(i + 1);
									}}
								>
									↓
								</button>
								<button
									type="button"
									className="link small"
									aria-label={`Remove ${name}`}
									onClick={() => {
										onChange(elements.filter((_, j) => j !== i));
									}}
								>
									Remove
								</button>
							</span>
						</div>
					</details>
				);
			})}
			<select
				aria-label={`Add to ${label}`}
				className="add-action"
				value=""
				onChange={(e) => {
					const kind = e.target.value;
					if (isKeyOf(ELEMENTS, kind)) onChange([...elements, ELEMENTS[kind].make()]);
				}}
			>
				<option value="">+ Add element…</option>
				{Object.entries(ELEMENTS).map(([kind, info]) => (
					<option key={kind} value={kind}>
						{info.label}
					</option>
				))}
			</select>
		</div>
	);
}

/** An expression in a few words, for a folded element. */
function brief(expr: Expr): string {
	switch (expr.op) {
		case 'text':
			return `“${expr.value}”`;
		case 'number':
		case 'bool':
			return String(expr.value);
		case 'get':
			return `${brief(expr.of)} ${expr.key}`;
		case 'item':
			return expr.name;
		case 'game':
			return 'game';
		case 'event-player':
			return 'viewer';
		case 'name':
			return `name of ${brief(expr.of)}`;
		case 'join':
			return expr.of.map(brief).join(' + ');
		case 'compare':
			return `${brief(expr.a)} ${expr.fn} ${brief(expr.b)}`;
		case 'nothing':
			return 'nothing';
		case 'rows':
			return `rows of ${expr.table}`;
		case 'and':
		case 'count':
		case 'distinct':
		case 'either':
		case 'event-value':
		case 'filter':
		case 'has-tag':
		case 'is-answer':
		case 'item-at':
		case 'matches':
		case 'math':
		case 'members':
		case 'not':
		case 'or':
		case 'players':
		case 'random-item':
		case 'random-number':
		case 'sort':
		case 'sum':
		case 'tag-in':
		case 'tag':
		case 'tags':
		case 'top':
			return EXPRS[expr.op].label.toLowerCase();
	}
}

function summarise(element: Element): string {
	switch (element.el) {
		case 'text':
			return brief(element.text);
		case 'button':
		case 'field':
			return `${brief(element.label)} (${element.name})`;
		case 'bar':
			return `${brief(element.value)} of ${brief(element.max)}`;
		case 'grid':
		case 'stack':
			return `${String(element.children.length)} inside`;
		case 'each':
			return `${element.as} in ${brief(element.in)}`;
		case 'when':
			return brief(element.cond);
		default:
			return assertNever(element);
	}
}

function ElementFields({
	element,
	label,
	onChange,
}: {
	element: Element;
	label: string;
	onChange: (element: Element) => void;
}) {
	const scope = useContext(ScopeContext);
	const expr = (
		field: string,
		fieldLabel: string,
		slot: SlotType,
		value: Expr | null,
		set: (e: Expr) => void,
	) => (
		<FieldEditor
			field={{ name: field, label: fieldLabel, kind: 'expr', slot }}
			owner={label}
			value={value}
			onChange={(v) => {
				set(v as Expr);
			}}
		/>
	);
	const optional = (
		field: string,
		fieldLabel: string,
		slot: SlotType,
		value: Expr | null,
		set: (e: Expr | null) => void,
	) => (
		<FieldEditor
			field={{ name: field, label: fieldLabel, kind: 'optional-expr', slot }}
			owner={label}
			value={value}
			onChange={(v) => {
				set(v as Expr | null);
			}}
		/>
	);
	const children = (list: readonly Element[], set: (l: Element[]) => void, inside = 'inside') => (
		<ElementsEditor elements={list} label={`${label} ${inside}`} onChange={set} />
	);
	const controlName = (value: string, set: (v: string) => void) => (
		<label>
			Name <span className="muted small">(rules use this: “a custom button or input is used”)</span>
			<input
				value={value}
				maxLength={40}
				onChange={(e) => {
					set(e.target.value);
				}}
			/>
		</label>
	);
	const colour = (value: Color | null, set: (c: Color | null) => void) => (
		<ColourSelect label={`${label}: Colour`} value={value} onChange={set} />
	);

	switch (element.el) {
		case 'text':
			return (
				<>
					{expr('text', 'Text', 'text', element.text, (text) => {
						onChange({ ...element, text });
					})}
					<span className="field">
						<select
							aria-label={`${label}: Size`}
							value={element.size}
							onChange={(e) => {
								const size = TEXT_SIZES.find((s) => s === e.target.value);
								if (size) onChange({ ...element, size });
							}}
						>
							{TEXT_SIZES.map((s) => (
								<option key={s} value={s}>
									{s}
								</option>
							))}
						</select>
						<select
							aria-label={`${label}: Colour`}
							value={element.color ?? ''}
							onChange={(e) => {
								const v = e.target.value;
								const color = v === 'muted' ? v : (COLORS.find((c) => c === v) ?? null);
								onChange({ ...element, color });
							}}
						>
							<option value="">normal colour</option>
							{['muted', ...COLORS].map((c) => (
								<option key={c} value={c}>
									{c}
								</option>
							))}
						</select>
					</span>
				</>
			);
		case 'button':
			return (
				<>
					{expr('label', 'Label', 'text', element.label, (l) => {
						onChange({ ...element, label: l });
					})}
					{controlName(element.name, (name) => {
						onChange({ ...element, name });
					})}
					{optional('value', 'Value', 'text', element.value, (value) => {
						onChange({ ...element, value });
					})}
					{optional('disabled', 'Off when', 'bool', element.disabled, (disabled) => {
						onChange({ ...element, disabled });
					})}
					{colour(element.color, (color) => {
						onChange({ ...element, color });
					})}
				</>
			);
		case 'field':
			return (
				<>
					{expr('label', 'Label', 'text', element.label, (l) => {
						onChange({ ...element, label: l });
					})}
					{controlName(element.name, (name) => {
						onChange({ ...element, name });
					})}
					<select
						aria-label={`${label}: Takes`}
						value={element.type}
						onChange={(e) => {
							onChange({ ...element, type: e.target.value === 'number' ? 'number' : 'text' });
						}}
					>
						<option value="text">takes text</option>
						<option value="number">takes a number</option>
					</select>
					{optional('value', 'Starts as', 'text', element.value, (value) => {
						onChange({ ...element, value });
					})}
				</>
			);
		case 'bar':
			return (
				<>
					{expr('value', 'Filled', 'number', element.value, (value) => {
						onChange({ ...element, value });
					})}
					{expr('max', 'Out of', 'number', element.max, (max) => {
						onChange({ ...element, max });
					})}
				</>
			);
		case 'stack':
			return (
				<>
					<select
						aria-label={`${label}: Direction`}
						value={element.dir}
						onChange={(e) => {
							onChange({ ...element, dir: e.target.value === 'row' ? 'row' : 'column' });
						}}
					>
						<option value="column">one above another</option>
						<option value="row">side by side</option>
					</select>
					{colour(element.color, (color) => {
						onChange({ ...element, color });
					})}
					{children(element.children, (list) => {
						onChange({ ...element, children: list });
					})}
				</>
			);
		case 'grid':
			return (
				<>
					{expr('columns', 'Columns', 'number', element.columns, (columns) => {
						onChange({ ...element, columns });
					})}
					{children(element.children, (list) => {
						onChange({ ...element, children: list });
					})}
				</>
			);
		case 'each':
			return (
				<>
					{expr('in', 'For each in', 'list', element.in, (list) => {
						onChange({ ...element, in: list });
					})}
					<label>
						Call each one
						<input
							value={element.as}
							maxLength={40}
							onChange={(e) => {
								onChange({ ...element, as: e.target.value });
							}}
						/>
					</label>
					<ScopeContext.Provider value={{ ...scope, items: [...scope.items, element.as] }}>
						{children(element.children, (list) => {
							onChange({ ...element, children: list });
						})}
					</ScopeContext.Provider>
				</>
			);
		case 'when':
			return (
				<>
					{expr('cond', 'If', 'bool', element.cond, (cond) => {
						onChange({ ...element, cond });
					})}
					{children(
						element.children,
						(list) => {
							onChange({ ...element, children: list });
						},
						'then',
					)}
					<p className="muted small">Otherwise</p>
					{children(
						element.otherwise,
						(list) => {
							onChange({ ...element, otherwise: list });
						},
						'otherwise',
					)}
				</>
			);
		default:
			return assertNever(element);
	}
}

function ColourSelect({
	label,
	value,
	onChange,
}: {
	label: string;
	value: Color | null;
	onChange: (color: Color | null) => void;
}) {
	return (
		<select
			aria-label={label}
			value={value ?? ''}
			onChange={(e) => {
				onChange(COLORS.find((c) => c === e.target.value) ?? null);
			}}
		>
			<option value="">no colour</option>
			{COLORS.map((c) => (
				<option key={c} value={c}>
					{c}
				</option>
			))}
		</select>
	);
}
