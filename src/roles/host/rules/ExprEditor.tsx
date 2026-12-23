import { createContext, useContext, useId, useState } from 'react';
import {
	EXPRS,
	defaultFor,
	describeExpr,
	fits,
	NO_NAMES,
	type Expr,
	type Field,
	type Names,
	type SlotType,
	type StringRole,
} from '../../../engine/script';
import { Collapsible, NewItem, useListKeys } from './Collapsible';
import { EXPR_ICONS } from './icons';

/**
 * Editors for rule parts, driven by the catalog (`engine/script/catalog.ts`).
 * They work on plain objects field by field; whatever they produce is checked
 * against the rule schema before it's applied, so a shape mistake here can't
 * reach the engine.
 */

/** What's in scope where a field is edited, for suggestions. */
export interface Scope extends Names {
	/** Names of the `for each` items around this point. */
	items: readonly string[];
	keys: readonly string[];
	tags: readonly string[];
}

export const ScopeContext = createContext<Scope>({
	...NO_NAMES,
	items: [],
	keys: [],
	tags: [],
});

type Obj = Readonly<Record<string, unknown>>;

/** Replace one field of an object, keeping the object's type. */
export function setField<T extends object>(obj: T, name: string, value: unknown): T {
	return { ...obj, [name]: value };
}

/** Whether `key` is one of the record's own keys (for values from a <select>). */
export function isKeyOf<T extends object>(record: T, key: string): key is Extract<keyof T, string> {
	return Object.hasOwn(record, key);
}

function asObj(value: unknown): Obj {
	return typeof value === 'object' && value !== null ? (value as Obj) : {};
}

const GROUP_ORDER = ['Values', 'Event', 'Game', 'Lists', 'Maths', 'Logic', 'Text'];

/** The expressions that fit a slot, grouped for a <select>. */
function choicesFor(slot: SlotType): [string, [Expr['op'], string][]][] {
	const groups = new Map<string, [Expr['op'], string][]>();
	for (const [op, info] of Object.entries(EXPRS) as [Expr['op'], (typeof EXPRS)[Expr['op']]][]) {
		if (!fits(slot, info.returns)) continue;
		groups.set(info.group, [...(groups.get(info.group) ?? []), [op, info.label]]);
	}
	return GROUP_ORDER.flatMap((g) => {
		const list = groups.get(g);
		return list ? [[g, list] as [string, [Expr['op'], string][]]] : [];
	});
}

export function ExprEditor({
	value,
	slot,
	label,
	onChange,
}: {
	value: Expr;
	slot: SlotType;
	label: string;
	onChange: (expr: Expr) => void;
}) {
	const info = EXPRS[value.op];
	const scope = useContext(ScopeContext);
	// What a filter calls each item is only in scope in its condition.
	const inner = value.op === 'filter' ? { ...scope, items: [...scope.items, value.as] } : undefined;
	return (
		<Collapsible icon={EXPR_ICONS[value.op]} summary={describeExpr(value, scope)} label={label}>
			{(replaced) => (
				<>
					<select
						aria-label={label}
						value={value.op}
						onChange={(e) => {
							const op = e.target.value;
							if (!isKeyOf(EXPRS, op)) return;
							replaced();
							onChange(EXPRS[op].make());
						}}
					>
						{choicesFor(slot).map(([group, ops]) => (
							<optgroup key={group} label={group}>
								{ops.map(([op, text]) => (
									<option key={op} value={op}>
										{text}
									</option>
								))}
							</optgroup>
						))}
					</select>
					{info.fields.map((field) => (
						<ScopeContext.Provider
							key={field.name}
							value={inner && field.name === 'where' ? inner : scope}
						>
							<FieldEditor
								field={field}
								owner={label}
								value={asObj(value)[field.name]}
								onChange={(v) => {
									onChange(setField(value, field.name, v));
								}}
							/>
						</ScopeContext.Provider>
					))}
				</>
			)}
		</Collapsible>
	);
}

/** One field of an expression or action. Actions, widgets and targets are handled by their own editors. */
export function FieldEditor({
	field,
	owner,
	value,
	onChange,
}: {
	field: Field;
	/** The label of what this field belongs to, for accessible names. */
	owner: string;
	value: unknown;
	onChange: (value: unknown) => void;
}) {
	const name = `${owner}: ${field.label}`;
	switch (field.kind) {
		case 'expr':
			return (
				<span className="field">
					<span className="field-label">{field.label}</span>
					<ExprEditor
						value={(value as Expr | undefined) ?? defaultFor(field.slot)}
						slot={field.slot}
						label={name}
						onChange={onChange}
					/>
				</span>
			);
		case 'optional-expr':
			return <OptionalExpr field={field} name={name} value={value} onChange={onChange} />;
		case 'exprs':
			return <ExprList field={field} name={name} value={value} onChange={onChange} />;
		case 'string':
			return (
				<span className="field">
					<span className="field-label">{field.label}</span>
					<StringInput
						role={field.role}
						label={name}
						value={typeof value === 'string' ? value : ''}
						onChange={onChange}
					/>
				</span>
			);
		case 'number':
			return (
				<span className="field">
					<input
						type="number"
						aria-label={name}
						className="num"
						value={typeof value === 'number' ? value : 0}
						{...(field.min !== undefined && { min: field.min })}
						{...(field.max !== undefined && { max: field.max })}
						onChange={(e) => {
							const n = Number(e.target.value);
							onChange(Number.isFinite(n) ? n : 0);
						}}
					/>
				</span>
			);
		case 'bool':
			return (
				<select
					aria-label={name}
					value={value === false ? 'false' : 'true'}
					onChange={(e) => {
						onChange(e.target.value === 'true');
					}}
				>
					<option value="true">true</option>
					<option value="false">false</option>
				</select>
			);
		case 'enum': {
			// Enums of booleans are stored as booleans.
			const isBool = field.options.every(([v]) => v === 'true' || v === 'false');
			return (
				<select
					aria-label={name}
					value={String(value)}
					onChange={(e) => {
						onChange(isBool ? e.target.value === 'true' : e.target.value);
					}}
				>
					{field.options.map(([v, text]) => (
						<option key={v} value={v}>
							{text}
						</option>
					))}
				</select>
			);
		}
		case 'actions':
		case 'widget':
		case 'targets':
			// Rendered by ActionEditor, which knows about blocks, widgets and targets.
			return null;
	}
}

function OptionalExpr({
	field,
	name,
	value,
	onChange,
}: {
	field: Extract<Field, { kind: 'optional-expr' }>;
	name: string;
	value: unknown;
	onChange: (value: unknown) => void;
}) {
	const [added, setAdded] = useState(false);
	const expr = (value as Expr | null | undefined) ?? null;
	return (
		<span className="field">
			<span className="field-label">{field.label}</span>
			{expr === null ? (
				<button
					type="button"
					className="link small"
					onClick={() => {
						setAdded(true);
						onChange(defaultFor(field.slot));
					}}
				>
					Add
				</button>
			) : (
				<span className="expr-item">
					<NewItem added={added}>
						<ExprEditor value={expr} slot={field.slot} label={name} onChange={onChange} />
					</NewItem>
					<button
						type="button"
						className="link small"
						aria-label={`Remove ${name}`}
						onClick={() => {
							onChange(null);
						}}
					>
						✕
					</button>
				</span>
			)}
		</span>
	);
}

function ExprList({
	field,
	name,
	value,
	onChange,
}: {
	field: Extract<Field, { kind: 'exprs' }>;
	name: string;
	value: unknown;
	onChange: (value: unknown) => void;
}) {
	const list = Array.isArray(value) ? (value as Expr[]) : [];
	const keys = useListKeys(list.length);
	return (
		<span className="field exprs">
			<span className="field-label">{field.label}</span>
			{list.map((item, i) => (
				<span key={keys.keyOf(i)} className="expr-item">
					<NewItem added={keys.isAdded(i)}>
						<ExprEditor
							value={item}
							slot={field.slot}
							label={`${name} ${String(i + 1)}`}
							onChange={(next) => {
								onChange(list.map((x, j) => (j === i ? next : x)));
							}}
						/>
					</NewItem>
					{list.length > field.min && (
						<button
							type="button"
							className="link small"
							aria-label={`Remove ${name} ${String(i + 1)}`}
							onClick={() => {
								keys.remove(i);
								onChange(list.filter((_, j) => j !== i));
							}}
						>
							✕
						</button>
					)}
				</span>
			))}
			<button
				type="button"
				className="link small"
				onClick={() => {
					keys.append();
					onChange([...list, defaultFor(field.slot)]);
				}}
			>
				+ {field.label.toLowerCase().replace(/s$/, '')}
			</button>
		</span>
	);
}

function StringInput({
	role,
	label,
	value,
	onChange,
}: {
	role: StringRole;
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	const scope = useContext(ScopeContext);
	const listId = useId();
	if (role === 'rule' || role === 'table' || role === 'widget') {
		const choices = role === 'rule' ? scope.rules : role === 'table' ? scope.tables : scope.widgets;
		return (
			<select
				aria-label={label}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
				}}
			>
				<option value="">Choose a {role}…</option>
				{value !== '' && !choices.some((c) => c.id === value) && (
					<option value={value}>{value} (missing)</option>
				)}
				{choices.map((r) => (
					<option key={r.id} value={r.id}>
						{r.name}
					</option>
				))}
			</select>
		);
	}
	const suggestions =
		role === 'item'
			? scope.items
			: role === 'key'
				? scope.keys
				: role === 'pattern' || role === 'selector'
					? scope.tags
					: role === 'scope'
						? [
								...new Set(
									scope.tags.flatMap((t) => (t.includes('::') ? [t.split('::')[0] ?? ''] : [])),
								),
							]
						: [];
	return (
		<>
			<input
				aria-label={label}
				className={role === 'text' ? 'text' : 'short'}
				value={value}
				maxLength={role === 'text' ? 500 : role === 'selector' ? 300 : 40}
				list={suggestions.length > 0 ? listId : undefined}
				onChange={(e) => {
					onChange(e.target.value);
				}}
			/>
			{suggestions.length > 0 && (
				<datalist id={listId}>
					{suggestions.map((s) => (
						<option key={s} value={s} />
					))}
				</datalist>
			)}
		</>
	);
}
