import { useState } from 'react';
import { widgetContent, type GameAction, type GameState } from '../../../engine/game';
import { ELEMENTS, WidgetDefSchema, type WidgetDef } from '../../../engine/widget';
import { CustomWidgetView } from '../../../widgets/CustomWidgetView';
import { Panel } from '../../shared/Panel';
import { idFor } from '../ids';
import type { PanelPlayer } from '../ManualPanel';
import { ScopeContext } from '../rules/ExprEditor';
import { scopeFor } from '../rules/scope';
import { ElementsEditor } from './ElementEditor';

/** Custom widgets: make them, see them as they're built, and say where they show. */
export function WidgetsPanel({
	state,
	dispatch,
	players,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	/** Whose view the preview can take. */
	players: readonly PanelPlayer[];
}) {
	const [open, setOpen] = useState<string | null>(null);
	const { widgets } = state;
	const setWidgets = (next: readonly WidgetDef[]) => {
		dispatch({ type: 'edit-programme', change: { widgets: next } });
	};
	const add = (name: string, children: WidgetDef['children']) => {
		const id = idFor(
			name,
			widgets.map((w) => w.id),
			'widget',
		);
		setWidgets([...widgets, { id, name, children }]);
		setOpen(id);
	};
	return (
		<Panel title="Widgets" hint="Your own screens, boards and buttons" collapsible>
			<p className="muted">
				Build a screen from text, buttons and lists that follow the game's data. Show one on the
				shared screen, use one as your own controls, or have a rule show it on phones.
			</p>
			<ScopeContext.Provider value={{ ...scopeFor(state), me: 'viewer' }}>
				{widgets.map((w) => (
					<section key={w.id} className="card stack" aria-label={w.name}>
						<button
							type="button"
							className="rule-name"
							aria-expanded={open === w.id}
							onClick={() => {
								setOpen(open === w.id ? null : w.id);
							}}
						>
							{w.name}
						</button>
						<Uses state={state} dispatch={dispatch} widget={w} />
						{open === w.id && (
							<WidgetEditor
								widget={w}
								state={state}
								players={players}
								onChange={(next) => {
									setWidgets(widgets.map((x) => (x.id === w.id ? next : x)));
								}}
								onCopy={() => {
									add(`${w.name} copy`.slice(0, 80), w.children);
								}}
								onDelete={() => {
									dispatch({
										type: 'edit-programme',
										change: {
											widgets: widgets.filter((x) => x.id !== w.id),
											admin: state.admin.filter((a) => a.kind !== 'controls' || a.widget !== w.id),
											...(state.screen === w.id && { screen: null }),
										},
									});
								}}
							/>
						)}
					</section>
				))}
			</ScopeContext.Provider>
			<button
				type="button"
				className="secondary"
				onClick={() => {
					add('New widget', [ELEMENTS.text.make(), ELEMENTS.button.make()]);
				}}
			>
				New widget
			</button>
		</Panel>
	);
}

/** Where a widget is used: on shared screens, as the host's controls. */
function Uses({
	state,
	dispatch,
	widget,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	widget: WidgetDef;
}) {
	const isControls = state.admin.some((a) => a.kind === 'controls' && a.widget === widget.id);
	return (
		<div className="widget-uses">
			<label className="check">
				<input
					type="checkbox"
					checked={state.screen === widget.id}
					onChange={(e) => {
						dispatch({
							type: 'edit-programme',
							change: { screen: e.target.checked ? widget.id : null },
						});
					}}
				/>
				On the shared screen
			</label>
			<label className="check">
				<input
					type="checkbox"
					checked={isControls}
					onChange={(e) => {
						const rest = state.admin.filter((a) => a.kind !== 'controls' || a.widget !== widget.id);
						dispatch({
							type: 'edit-programme',
							change: {
								admin: e.target.checked
									? [
											{
												kind: 'controls',
												id: idFor(
													widget.id,
													rest.map((a) => a.id),
													'controls',
												),
												widget: widget.id,
											},
											...rest,
										]
									: rest,
							},
						});
					}}
				/>
				Host's controls
			</label>
		</div>
	);
}

function WidgetEditor({
	widget,
	state,
	players,
	onChange,
	onCopy,
	onDelete,
}: {
	widget: WidgetDef;
	state: GameState;
	players: readonly PanelPlayer[];
	onChange: (widget: WidgetDef) => void;
	onCopy: () => void;
	onDelete: () => void;
}) {
	const [viewer, setViewer] = useState('');
	const as = players.find((p) => p.userId === viewer)?.userId ?? null;
	const problem = WidgetDefSchema.safeParse(widget).error?.issues[0]?.message;
	return (
		<div className="stack">
			<label>
				Name
				<input
					value={widget.name}
					maxLength={80}
					onChange={(e) => {
						onChange({ ...widget, name: e.target.value });
					}}
				/>
			</label>
			{players.length > 0 && (
				<label>
					Preview as
					<select
						value={viewer}
						onChange={(e) => {
							setViewer(e.target.value);
						}}
					>
						<option value="">Host or shared screen</option>
						{players.map((p) => (
							<option key={p.userId} value={p.userId}>
								{p.name}
							</option>
						))}
					</select>
				</label>
			)}
			<div className="widget-preview" aria-label={`Preview of ${widget.name}`} role="group">
				<CustomWidgetView
					nodes={widgetContent(state, widget.id, as).children}
					onControl={() => undefined}
				/>
			</div>
			{problem && <p className="error small">{problem}</p>}
			<ElementsEditor
				elements={widget.children}
				label={widget.name}
				onChange={(children) => {
					onChange({ ...widget, children });
				}}
			/>
			<div className="actions">
				<button type="button" className="link small" onClick={onCopy}>
					Make a copy
				</button>
				<button type="button" className="link small" onClick={onDelete}>
					Delete {widget.name}
				</button>
			</div>
		</div>
	);
}
