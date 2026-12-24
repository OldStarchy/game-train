import { useContext, type ReactNode } from 'react';
import {
	ACTIONS,
	COLOR_OPTIONS,
	describeAction,
	TARGETS,
	WIDGETS,
	type Action,
	type Expr,
	type ScriptTargets,
	type ScriptWidget,
} from '../../../engine/script';
import { assertNever } from '../../../lib/assertNever';
import { Collapsible, NewItem, useListKeys } from './Collapsible';
import { ACTION_ICONS } from './icons';
import { ExprEditor, FieldEditor, isKeyOf, ScopeContext, setField } from './ExprEditor';

const GROUP_ORDER = ['Data and tags', 'Screens', 'Recap', 'Flow'];

function actionChoices(): [string, [Action['do'], string][]][] {
	const groups = new Map<string, [Action['do'], string][]>();
	for (const [kind, info] of Object.entries(ACTIONS) as [
		Action['do'],
		(typeof ACTIONS)[Action['do']],
	][]) {
		groups.set(info.group, [...(groups.get(info.group) ?? []), [kind, info.label]]);
	}
	return GROUP_ORDER.map((g) => [g, groups.get(g) ?? []]);
}

function ActionOptions() {
	return (
		<>
			{actionChoices().map(([group, kinds]) => (
				<optgroup key={group} label={group}>
					{kinds.map(([kind, text]) => (
						<option key={kind} value={kind}>
							{text}
						</option>
					))}
				</optgroup>
			))}
		</>
	);
}

/** A list of actions: each editable, reorderable and removable, plus "add action". */
export function BlockEditor({
	actions,
	label,
	onChange,
}: {
	actions: readonly Action[];
	label: string;
	onChange: (actions: Action[]) => void;
}) {
	const keys = useListKeys(actions.length);
	const move = (i: number, by: number) => {
		keys.move(i, i + by);
		const next = [...actions];
		const [a] = next.splice(i, 1);
		if (a) next.splice(i + by, 0, a);
		onChange(next);
	};
	return (
		<div className="block" role="group" aria-label={label}>
			{actions.length > 0 && (
				<ol className="actions">
					{actions.map((action, i) => (
						<li key={keys.keyOf(i)}>
							<NewItem added={keys.isAdded(i)}>
								<ActionEditor
									action={action}
									label={`${label} ${String(i + 1)}`}
									tools={
										<span className="action-tools">
											<button
												type="button"
												className="link small"
												aria-label={`Move ${label} ${String(i + 1)} up`}
												disabled={i === 0}
												onClick={() => {
													move(i, -1);
												}}
											>
												↑
											</button>
											<button
												type="button"
												className="link small"
												aria-label={`Move ${label} ${String(i + 1)} down`}
												disabled={i === actions.length - 1}
												onClick={() => {
													move(i, 1);
												}}
											>
												↓
											</button>
											<button
												type="button"
												className="link small"
												aria-label={`Remove ${label} ${String(i + 1)}`}
												onClick={() => {
													keys.remove(i);
													onChange(actions.filter((_, j) => j !== i));
												}}
											>
												✕
											</button>
										</span>
									}
									onChange={(next) => {
										onChange(actions.map((a, j) => (j === i ? next : a)));
									}}
								/>
							</NewItem>
						</li>
					))}
				</ol>
			)}
			<select
				aria-label={`Add to ${label}`}
				className="add-action"
				value=""
				onChange={(e) => {
					const kind = e.target.value;
					if (!isKeyOf(ACTIONS, kind)) return;
					keys.append();
					onChange([...actions, ACTIONS[kind].make()]);
				}}
			>
				<option value="">+ Add action…</option>
				<ActionOptions />
			</select>
		</div>
	);
}

function ActionEditor({
	action,
	label,
	tools,
	onChange,
}: {
	action: Action;
	label: string;
	/** Buttons to move or remove it. */
	tools: ReactNode;
	onChange: (action: Action) => void;
}) {
	const scope = useContext(ScopeContext);
	const info = ACTIONS[action.do];
	const fields = action as unknown as Readonly<Record<string, unknown>>;
	// A `for each` puts its item in scope for the actions inside it.
	const inner = action.do === 'for-each' ? { ...scope, items: [...scope.items, action.as] } : scope;
	return (
		<Collapsible
			icon={ACTION_ICONS[action.do]}
			summary={describeAction(action, scope)}
			label={label}
			className="statement"
		>
			{(replaced) => (
				<>
					<select
						aria-label={label}
						className="action-kind"
						value={action.do}
						onChange={(e) => {
							const kind = e.target.value;
							if (!isKeyOf(ACTIONS, kind)) return;
							replaced();
							onChange(ACTIONS[kind].make());
						}}
					>
						<ActionOptions />
					</select>
					{info.fields.map((field) => {
						const value = fields[field.name];
						const set = (v: unknown) => {
							onChange(setField(action, field.name, v));
						};
						switch (field.kind) {
							case 'actions':
								return (
									<div key={field.name} className="branch">
										<span className="field-label">{field.label}</span>
										<ScopeContext.Provider value={inner}>
											<BlockEditor
												actions={(value as Action[] | undefined) ?? []}
												label={`${label} ${field.label}`}
												onChange={set}
											/>
										</ScopeContext.Provider>
									</div>
								);
							case 'widget':
								return (
									<WidgetEditor
										key={field.name}
										widget={value as ScriptWidget}
										label={label}
										onChange={set}
									/>
								);
							case 'targets':
								return (
									<TargetsEditor
										key={field.name}
										targets={value as ScriptTargets}
										label={label}
										onChange={set}
									/>
								);
							case 'expr':
							case 'exprs':
							case 'optional-expr':
							case 'string':
							case 'number':
							case 'bool':
							case 'enum':
								return (
									<FieldEditor
										key={field.name}
										field={field}
										owner={label}
										value={value}
										onChange={set}
									/>
								);
							default:
								return assertNever(field);
						}
					})}
					{tools}
				</>
			)}
		</Collapsible>
	);
}

function WidgetEditor({
	widget,
	label,
	onChange,
}: {
	widget: ScriptWidget;
	label: string;
	onChange: (widget: ScriptWidget) => void;
}) {
	const owner = `${label} ${WIDGETS[widget.kind].label}`;
	const text = (name: string, fieldLabel: string, value: Expr) => (
		<FieldEditor
			field={{ name, label: fieldLabel, kind: 'expr', slot: 'text' }}
			owner={owner}
			value={value}
			onChange={(v) => {
				onChange(setField(widget, name, v));
			}}
		/>
	);
	const optionalText = (name: string, fieldLabel: string, value: Expr | null) => (
		<FieldEditor
			field={{ name, label: fieldLabel, kind: 'optional-expr', slot: 'text' }}
			owner={owner}
			value={value}
			onChange={(v) => {
				onChange(setField(widget, name, v));
			}}
		/>
	);
	return (
		<span className="widget-fields">
			<select
				aria-label={`${label}: What`}
				value={widget.kind}
				onChange={(e) => {
					const kind = e.target.value;
					if (isKeyOf(WIDGETS, kind)) onChange(WIDGETS[kind].make());
				}}
			>
				{Object.entries(WIDGETS).map(([kind, w]) => (
					<option key={kind} value={kind}>
						{w.label}
					</option>
				))}
			</select>
			{widget.kind === 'text' && (
				<>
					{optionalText('title', 'Title', widget.title)}
					{text('body', 'Message', widget.body)}
				</>
			)}
			{widget.kind === 'buzzer' && optionalText('label', 'Label', widget.label)}
			{widget.kind === 'text-input' && (
				<>
					{text('prompt', 'Question', widget.prompt)}
					<FieldEditor
						field={{ name: 'maxLength', label: 'Max length', kind: 'number', min: 1, max: 280 }}
						owner={owner}
						value={widget.maxLength}
						onChange={(v) => {
							onChange({ ...widget, maxLength: Math.max(1, Math.min(280, Number(v))) });
						}}
					/>
				</>
			)}
			{widget.kind === 'choice' && (
				<>
					{text('prompt', 'Question', widget.prompt)}
					<FieldEditor
						field={{ name: 'options', label: 'Options', kind: 'exprs', slot: 'text', min: 2 }}
						owner={owner}
						value={widget.options}
						onChange={(v) => {
							onChange({ ...widget, options: (v as Expr[]).slice(0, 8) });
						}}
					/>
				</>
			)}
			{widget.kind === 'number-input' && (
				<>
					{text('prompt', 'Question', widget.prompt)}
					{optionalText('unit', 'Unit', widget.unit)}
				</>
			)}
			{widget.kind === 'drawing' && text('prompt', 'What to draw', widget.prompt)}
			{widget.kind === 'picture' && (
				<>
					<FieldEditor
						field={{ name: 'picture', label: 'Drawing', kind: 'expr', slot: 'picture' }}
						owner={owner}
						value={widget.picture}
						onChange={(v) => {
							onChange({ ...widget, picture: v as Expr });
						}}
					/>
					{optionalText('caption', 'Caption', widget.caption)}
				</>
			)}
			{widget.kind === 'custom' && (
				<FieldEditor
					field={{ name: 'widget', label: 'Widget', kind: 'string', role: 'widget' }}
					owner={owner}
					value={widget.widget}
					onChange={(v) => {
						onChange({ ...widget, widget: String(v) });
					}}
				/>
			)}
			{widget.kind === 'flash' && (
				<select
					aria-label={`${owner}: Colour`}
					value={widget.color}
					onChange={(e) => {
						const color = COLOR_OPTIONS.find((c) => c === e.target.value);
						if (color) onChange({ ...widget, color });
					}}
				>
					{COLOR_OPTIONS.map((c) => (
						<option key={c} value={c}>
							{c}
						</option>
					))}
				</select>
			)}
		</span>
	);
}

function TargetsEditor({
	targets,
	label,
	onChange,
}: {
	targets: ScriptTargets;
	label: string;
	onChange: (targets: ScriptTargets) => void;
}) {
	return (
		<span className="field">
			<span className="field-label">to</span>
			<select
				aria-label={`${label}: To`}
				value={targets.kind}
				onChange={(e) => {
					const kind = e.target.value;
					if (isKeyOf(TARGETS, kind)) onChange(TARGETS[kind].make());
				}}
			>
				{Object.entries(TARGETS).map(([kind, t]) => (
					<option key={kind} value={kind}>
						{t.label}
					</option>
				))}
			</select>
			{targets.kind === 'players' && (
				<ExprEditor
					value={targets.of}
					slot="list"
					label={`${label}: Players`}
					onChange={(of) => {
						onChange({ kind: 'players', of });
					}}
				/>
			)}
			{targets.kind === 'selector' && (
				<FieldEditor
					field={{ name: 'selector', label: 'Selector', kind: 'string', role: 'selector' }}
					owner={label}
					value={targets.selector}
					onChange={(v) => {
						onChange({ kind: 'selector', selector: String(v) });
					}}
				/>
			)}
		</span>
	);
}
