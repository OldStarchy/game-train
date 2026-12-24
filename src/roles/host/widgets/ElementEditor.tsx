import { useContext } from 'react';
import { describeElement, ELEMENTS, type Element } from '../../../engine/widget';
import type { Expr, SlotType } from '../../../engine/script';
import { COLORS, type Color } from '../../../protocol/colors';
import { TEXT_SIZES } from '../../../protocol/customWidget';
import { assertNever } from '../../../lib/assertNever';
import { Collapsible, NewItem, useListKeys } from '../rules/Collapsible';
import { ELEMENT_ICONS } from '../rules/icons';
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
	const scope = useContext(ScopeContext);
	const keys = useListKeys(elements.length);
	return (
		<div className="block" role="group" aria-label={label}>
			{elements.map((element, i) => {
				const name = `${label} ${String(i + 1)}`;
				const swap = (j: number) => {
					keys.move(i, j);
					const next = [...elements];
					next.splice(j, 0, ...next.splice(i, 1));
					onChange(next);
				};
				return (
					<NewItem key={keys.keyOf(i)} added={keys.isAdded(i)}>
						<Collapsible
							icon={ELEMENT_ICONS[element.el]}
							summary={describeElement(element, scope)}
							label={name}
							className="statement"
						>
							{() => (
								<>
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
												keys.remove(i);
												onChange(elements.filter((_, j) => j !== i));
											}}
										>
											Remove
										</button>
									</span>
								</>
							)}
						</Collapsible>
					</NewItem>
				);
			})}
			<select
				aria-label={`Add to ${label}`}
				className="add-action"
				value=""
				onChange={(e) => {
					const kind = e.target.value;
					if (!isKeyOf(ELEMENTS, kind)) return;
					keys.append();
					onChange([...elements, ELEMENTS[kind].make()]);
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
		case 'picture':
			return expr('picture', 'Drawing', 'picture', element.picture, (picture) => {
				onChange({ ...element, picture });
			});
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
