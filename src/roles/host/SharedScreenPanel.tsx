import { screenViewFor, type GameState } from '../../engine/game';
import type { JoinCode } from '../../protocol/role';
import { Panel } from '../shared/Panel';
import { SharedScreen } from '../shared/SharedScreen';
import type { PanelPlayer } from './ManualPanel';

/** A small picture of what shared screens are showing. */
export function SharedScreenPreview({
	state,
	players,
	code = null,
}: {
	state: GameState;
	players: readonly PanelPlayer[];
	code?: JoinCode | null;
}) {
	const view = screenViewFor({ game: state, players });
	return (
		<div className="tv-preview" role="img" aria-label="What the shared screen shows">
			<SharedScreen view={view.screen === 'shared' ? view : null} code={code} players={players} />
		</div>
	);
}

/** The TVs in a live game: how to add one, which are on, and what they show. */
export function SharedScreenPanel({
	state,
	players,
	code,
	screens,
	onMakePlayer,
	onRemove,
}: {
	state: GameState;
	players: readonly PanelPlayer[];
	code: JoinCode;
	screens: readonly { userId: string; name: string }[];
	onMakePlayer: (userId: string) => void;
	onRemove: (userId: string) => void;
}) {
	const site = `${window.location.host}${import.meta.env.BASE_URL}`;
	return (
		<Panel
			title="Shared screen"
			hint={screens.length > 0 ? 'On' : 'Show the game on a TV'}
			collapsible
			defaultOpen={state.screen !== null && screens.length === 0}
		>
			<p className="muted">
				On the TV or laptop, go to <strong>{site}</strong>, enter {code} and choose “Use as a shared
				screen”. Double-click it for full screen.
			</p>
			<p>
				<a className="button secondary" href={`#/screen/${code}`} target="_blank" rel="noopener">
					Open one in a new window
				</a>
			</p>
			{screens.length > 0 && (
				<ul className="members" aria-label="Shared screens">
					{screens.map((s) => (
						<li key={s.userId}>
							<span className="name">{s.name}</span>
							{s.name !== UNNAMED_SCREEN && (
								<button
									type="button"
									className="secondary small"
									onClick={() => {
										onMakePlayer(s.userId);
									}}
								>
									Make a player
								</button>
							)}
							<button
								type="button"
								className="secondary small"
								onClick={() => {
									onRemove(s.userId);
								}}
							>
								Remove
							</button>
						</li>
					))}
				</ul>
			)}
			<SharedScreenPreview state={state} players={players} code={code} />
		</Panel>
	);
}

/** What a screen that joined without a name is called. */
export const UNNAMED_SCREEN = 'Shared screen';
