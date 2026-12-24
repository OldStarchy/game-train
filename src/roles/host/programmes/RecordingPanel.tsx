import { RECORDED, type GameAction, type GameState, type Recorded } from '../../../engine/game';
import { Panel } from '../../shared/Panel';

const LABELS: Record<Recorded, string> = {
	asked: 'Questions people are asked',
	answers: 'Their answers and drawings',
	told: 'Messages they’re shown',
	buzzes: 'Who buzzed first',
	scores: 'Points',
	tags: 'Teams and roles, secret ones too',
};

/** What a programme's recap includes without its rules saying so. */
export function RecordingPanel({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	return (
		<Panel title="Recap" hint="What’s written down for the end" collapsible>
			<p className="muted">
				These are written in the game’s history as they happen. For anything else, use the rule
				action “Write in the history”.
			</p>
			<div className="stack">
				{RECORDED.map((kind) => (
					<label key={kind} className="check">
						<input
							type="checkbox"
							checked={state.recording.includes(kind)}
							onChange={(e) => {
								const on = e.target.checked;
								dispatch({
									type: 'edit-programme',
									change: {
										recording: RECORDED.filter((k) =>
											k === kind ? on : state.recording.includes(k),
										),
									},
								});
							}}
						/>
						{LABELS[kind]}
					</label>
				))}
			</div>
		</Panel>
	);
}
