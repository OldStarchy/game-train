import { widgetContent, type GameAction, type GameState } from '../../engine/game';
import { CustomWidgetView } from '../../widgets/CustomWidgetView';
import { GuideText } from '../shared/GuideText';
import { Panel } from '../shared/Panel';
import { SettingsForm } from './programmes/SettingsForm';

/** The controls a programme gives its host, as its own widgets. */
export function ProgrammeControls({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	const lastUndo = state.undo.at(-1);
	return state.admin.flatMap((admin) => {
		if (admin.kind !== 'controls') return [];
		const def = state.widgets.find((w) => w.id === admin.widget);
		return [
			<Panel
				key={admin.id}
				title={def?.name ?? 'Controls'}
				className="host-controls"
				actions={
					<button
						type="button"
						className="secondary small"
						disabled={!lastUndo}
						onClick={() => {
							dispatch({ type: 'undo' });
						}}
					>
						{lastUndo ? `Undo ${lastUndo.label}` : 'Undo'}
					</button>
				}
			>
				<CustomWidgetView
					nodes={widgetContent(state, admin.widget, null).children}
					onControl={(id, value) => {
						dispatch({
							type: 'use-control',
							widget: admin.widget,
							id,
							...(value !== undefined && { value }),
						});
					}}
				/>
			</Panel>,
		];
	});
}

/** How to run the game, and what the host can adjust. */
export function HowToRun({
	state,
	dispatch,
	defaultOpen,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	defaultOpen: boolean;
}) {
	return (
		<>
			{state.guide.host.trim() !== '' && (
				<Panel title="How to run this game" collapsible defaultOpen={defaultOpen}>
					<GuideText text={state.guide.host} />
				</Panel>
			)}
			{state.settings.length > 0 && (
				<Panel title="Settings" collapsible>
					<SettingsForm state={state} dispatch={dispatch} />
				</Panel>
			)}
		</>
	);
}
