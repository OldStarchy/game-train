import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useState, type ReactNode } from 'react';
import type { GameAction, GameState } from '../../../engine/game';
import {
	describeRule,
	EVENTS,
	EXAMPLES,
	RulesSchema,
	type Expr,
	type Rule,
} from '../../../engine/script';
import { ShowMore } from '../../../widgets/ShowMore';
import { NewItem, useListKeys } from './Collapsible';
import { EVENT_ICONS } from './icons';
import { BlockEditor } from './ActionsEditor';
import { ExprEditor, isKeyOf, ScopeContext } from './ExprEditor';
import { scopeFor } from './scope';
import { idFor } from '../ids';
import { Disclosure, Panel } from '../../shared/Panel';

/**
 * The rules editor. In a running game (`running`), edits are made to a draft
 * and applied together, so a half-built rule never runs; the draft is checked
 * against the rule schema before it's applied. In a programme nothing runs,
 * so edits go straight in, where they can be undone one by one.
 */
export function RulesPanel({
	state,
	dispatch,
	running = true,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	running?: boolean;
}) {
	const applied = state.script.rules;
	// null: no local edits, so show what's applied.
	const [draft, setDraft] = useState<readonly Rule[] | null>(null);
	const [open, setOpen] = useState<string | null>(null);
	const rules = draft ?? applied;
	const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(applied);
	const parsed = RulesSchema.safeParse(rules);
	const problems = parsed.success
		? []
		: parsed.error.issues.slice(0, 5).map((issue) => {
				const index = typeof issue.path[0] === 'number' ? issue.path[0] : -1;
				const where = rules[index]?.name;
				return where ? `${where}: ${issue.message}` : issue.message;
			});

	const edit = (next: readonly Rule[]) => {
		if (running) setDraft(next);
		else dispatch({ type: 'set-rules', rules: next });
	};
	const update = (id: string, change: (rule: Rule) => Rule) => {
		edit(rules.map((r) => (r.id === id ? change(r) : r)));
	};
	const add = (rule: Omit<Rule, 'id'>) => {
		const id = idFor(
			rule.name,
			rules.map((r) => r.id),
			'rule',
		);
		edit([...rules, { ...rule, id }]);
		setOpen(id);
	};

	const scope = scopeFor(state, rules);
	return (
		<Panel
			title="Rules"
			hint={
				applied.length === 0
					? 'Automate the game: when this happens, do that'
					: `${String(applied.filter((r) => r.enabled).length)} on`
			}
			collapsible
			className="rules-panel"
		>
			<ScopeContext.Provider value={scope}>
				<div className="stack">
					{!running && problems.length > 0 && (
						<ul className="problems" aria-label="Problems">
							{problems.map((p) => (
								<li key={p}>{p}</li>
							))}
						</ul>
					)}
					{dirty && (
						<div className="card stack rules-apply" role="status">
							<p>
								<strong>Unsaved changes.</strong> Rules only run once applied; applying stops any
								changed rule that's running.
							</p>
							{problems.length > 0 && (
								<ul className="problems">
									{problems.map((p) => (
										<li key={p}>{p}</li>
									))}
								</ul>
							)}
							<div className="actions">
								<button
									type="button"
									disabled={!parsed.success}
									onClick={() => {
										if (!parsed.success) return;
										dispatch({ type: 'set-rules', rules: parsed.data });
										setDraft(null);
									}}
								>
									Apply changes
								</button>
								<button
									type="button"
									className="secondary"
									onClick={() => {
										setDraft(null);
									}}
								>
									Discard
								</button>
							</div>
						</div>
					)}

					{rules.length > 0 && (
						<ShowMore items={rules} limit={12} noun="rules">
							{(visible) => (
								<ul className="rule-list">
									{visible.map((rule) => {
										const index = rules.indexOf(rule);
										return (
											<li key={rule.id} className="card stack">
												<div className="rule-head">
													<label className="check">
														<input
															type="checkbox"
															checked={rule.enabled}
															aria-label={`${rule.name} on`}
															onChange={(e) => {
																update(rule.id, (r) => ({ ...r, enabled: e.target.checked }));
															}}
														/>
													</label>
													<div className="rule-title">
														<button
															type="button"
															className="rule-name"
															aria-expanded={open === rule.id}
															onClick={() => {
																setOpen(open === rule.id ? null : rule.id);
															}}
														>
															{rule.name}
														</button>
														<span className="rule-when">
															<FontAwesomeIcon icon={EVENT_ICONS[rule.event.on]} />
															<span>{describeRule(rule, scope)}</span>
														</span>
													</div>
												</div>
												{open === rule.id && (
													<RuleEditor
														rule={rule}
														tools={
															<span className="action-tools">
																<button
																	type="button"
																	className="link small"
																	aria-label={`Move ${rule.name} up`}
																	disabled={index === 0}
																	onClick={() => {
																		const next = [...rules];
																		next.splice(index - 1, 0, ...next.splice(index, 1));
																		edit(next);
																	}}
																>
																	↑
																</button>
																<button
																	type="button"
																	className="link small"
																	aria-label={`Delete ${rule.name}`}
																	onClick={() => {
																		edit(rules.filter((r) => r.id !== rule.id));
																	}}
																>
																	Delete
																</button>
															</span>
														}
														onChange={(next) => {
															update(rule.id, () => next);
														}}
													/>
												)}
											</li>
										);
									})}
								</ul>
							)}
						</ShowMore>
					)}

					<div className="actions">
						<button
							type="button"
							className="secondary"
							onClick={() => {
								add({
									name: 'New rule',
									enabled: true,
									event: EVENTS.button.make(),
									conditions: [],
									actions: [],
								});
							}}
						>
							New rule
						</button>
						<select
							aria-label="Add an example"
							value=""
							onChange={(e) => {
								const example = EXAMPLES.find((x) => x.title === e.target.value);
								if (example) add(example.rule);
							}}
						>
							<option value="">Add an example…</option>
							{EXAMPLES.map((x) => (
								<option key={x.title} value={x.title} title={x.description}>
									{x.title}
								</option>
							))}
						</select>
					</div>

					<ImportExport
						rules={rules}
						onImport={(imported) => {
							edit(imported);
						}}
					/>
				</div>
			</ScopeContext.Provider>
		</Panel>
	);
}

function RuleEditor({
	rule,
	tools,
	onChange,
}: {
	rule: Rule;
	/** Buttons to move or delete it. */
	tools: ReactNode;
	onChange: (rule: Rule) => void;
}) {
	const label = rule.name;
	const keys = useListKeys(rule.conditions.length);
	const conditionLabel = (i: number) => `${label} condition ${String(i + 1)}`;
	return (
		<div className="rule-editor stack">
			<div className="rule-meta">
				<label>
					Name
					<input
						value={rule.name}
						maxLength={80}
						onChange={(e) => {
							onChange({ ...rule, name: e.target.value });
						}}
					/>
				</label>
				<label>
					When
					<select
						value={rule.event.on}
						onChange={(e) => {
							const on = e.target.value;
							if (isKeyOf(EVENTS, on)) onChange({ ...rule, event: EVENTS[on].make() });
						}}
					>
						{Object.entries(EVENTS).map(([on, info]) => (
							<option key={on} value={on}>
								{info.label}
							</option>
						))}
					</select>
				</label>
				{rule.event.on === 'button' && (
					<label>
						Button label
						<input
							value={rule.event.label}
							maxLength={40}
							onChange={(e) => {
								onChange({ ...rule, event: { on: 'button', label: e.target.value } });
							}}
						/>
					</label>
				)}
				{rule.event.on === 'control' && (
					<label>
						Its name
						<input
							value={rule.event.name}
							maxLength={40}
							onChange={(e) => {
								onChange({ ...rule, event: { on: 'control', name: e.target.value } });
							}}
						/>
					</label>
				)}
			</div>

			<section className="stack" aria-label={`${label} conditions`}>
				<h4>
					Conditions{' '}
					{rule.conditions.length === 0 && <span className="muted small">(none: always)</span>}
				</h4>
				{rule.conditions.map((c, i) => (
					<div key={keys.keyOf(i)} className="condition">
						<NewItem added={keys.isAdded(i)}>
							<ExprEditor
								value={c}
								slot="bool"
								label={conditionLabel(i)}
								onChange={(next: Expr) => {
									onChange({
										...rule,
										conditions: rule.conditions.map((x, j) => (j === i ? next : x)),
									});
								}}
							/>
						</NewItem>
						<button
							type="button"
							className="link small"
							aria-label={`Remove ${conditionLabel(i)}`}
							onClick={() => {
								keys.remove(i);
								onChange({ ...rule, conditions: rule.conditions.filter((_, j) => j !== i) });
							}}
						>
							✕
						</button>
					</div>
				))}
				<button
					type="button"
					className="link small add-condition"
					onClick={() => {
						keys.append();
						onChange({
							...rule,
							conditions: [
								...rule.conditions,
								{
									op: 'compare',
									fn: '>=',
									a: { op: 'get', of: { op: 'event-player' }, key: 'score' },
									b: { op: 'number', value: 10 },
								},
							],
						});
					}}
				>
					+ condition
				</button>
			</section>

			<section className="stack" aria-label={`${label} actions`}>
				<h4>Actions</h4>
				<BlockEditor
					actions={rule.actions}
					label={`${label} action`}
					onChange={(actions) => {
						onChange({ ...rule, actions });
					}}
				/>
			</section>

			{tools}
			<p className="muted small">
				Id <code>{rule.id}</code> (used by “Run rule”)
			</p>
		</div>
	);
}

/** Rules as JSON: copy them out to share, or paste some in. */
function ImportExport({
	rules,
	onImport,
}: {
	rules: readonly Rule[];
	onImport: (rules: Rule[]) => void;
}) {
	const [text, setText] = useState('');
	const [error, setError] = useState<string | null>(null);
	const exported = JSON.stringify(rules, null, 2);
	return (
		<Disclosure summary="Import or export rules">
			<label htmlFor="rules-json">Rules as JSON</label>
			<textarea
				id="rules-json"
				className="json"
				rows={8}
				value={text}
				placeholder="Paste rules here to import them"
				onChange={(e) => {
					setText(e.target.value);
					setError(null);
				}}
			/>
			{error && (
				<p className="error small" role="alert">
					{error}
				</p>
			)}
			<div className="actions">
				<button
					type="button"
					className="secondary"
					disabled={text.trim() === ''}
					onClick={() => {
						let json: unknown;
						try {
							json = JSON.parse(text);
						} catch {
							setError("That isn't valid JSON.");
							return;
						}
						const result = RulesSchema.safeParse(json);
						if (!result.success) {
							const issue = result.error.issues[0];
							setError(
								`Those rules aren't valid${issue ? `: ${issue.message} (at ${issue.path.join('.')})` : '.'}`,
							);
							return;
						}
						onImport(result.data);
						setText('');
					}}
				>
					Import (replaces the rules)
				</button>
				<button
					type="button"
					className="secondary"
					onClick={() => {
						setText(exported);
					}}
				>
					Show current rules
				</button>
				<a
					className="button secondary"
					download="rules.json"
					href={`data:application/json;charset=utf-8,${encodeURIComponent(exported)}`}
				>
					Download
				</a>
			</div>
		</Disclosure>
	);
}

/** The host's rule buttons ("Next round"), shown where the host runs the game. */
export function RuleButtons({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	const buttons = state.script.rules.filter((r) => r.enabled && r.event.on === 'button');
	if (buttons.length === 0) return null;
	return (
		<div className="rule-buttons" role="group" aria-label="Rule buttons">
			{buttons.map((r) => (
				<button
					key={r.id}
					type="button"
					className="secondary"
					title={r.name}
					onClick={() => {
						dispatch({ type: 'press', rule: r.id });
					}}
				>
					{r.event.on === 'button' ? r.event.label : r.name}
				</button>
			))}
		</div>
	);
}
