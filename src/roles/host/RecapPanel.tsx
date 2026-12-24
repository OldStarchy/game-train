import { faEye, faEyeSlash } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useState } from 'react';
import {
	recapEntries,
	SCREEN_RECAP_PAGE,
	type GameAction,
	type GameState,
} from '../../engine/game';
import { Pager, RecapEntries } from '../../widgets/RecapView';
import { Panel } from '../shared/Panel';

const PAGE = 20;

/** The game's history as it's written, and showing it to everyone at the end. */
export function RecapPanel({
	state,
	dispatch,
	defaultOpen = false,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
	defaultOpen?: boolean;
}) {
	const { history } = state;
	const { showing } = history;
	const [page, setPage] = useState<number | null>(null);
	const [confirmClear, setConfirmClear] = useState(false);
	const pages = Math.max(1, Math.ceil(history.entries.length / PAGE));
	// Follows the latest page until another is chosen.
	const at = Math.min(page ?? pages - 1, pages - 1);
	const screenPages = Math.max(1, Math.ceil(recapEntries(history).length / SCREEN_RECAP_PAGE));

	return (
		<Panel
			title="Recap"
			hint={showing ? 'Everyone can see it' : 'What’s happened, to show at the end'}
			collapsible
			defaultOpen={defaultOpen}
			className="recap-panel"
		>
			<p className="muted">
				Only you see this until you show it. Then everyone sees all of it, secrets included. Leave
				out anything you’d rather not share.
			</p>
			<button
				type="button"
				className={showing ? 'secondary' : ''}
				disabled={!showing && history.entries.length === 0}
				onClick={() => {
					dispatch({ type: 'recap', show: !showing });
				}}
			>
				{showing ? 'Put the recap away' : 'Show everyone the recap'}
			</button>
			{showing && screenPages > 1 && (
				<div className="stack">
					<p className="small">On the shared screen</p>
					<Pager
						page={Math.min(showing.page, screenPages - 1)}
						pages={screenPages}
						onPage={(p) => {
							dispatch({ type: 'recap', show: true, page: p });
						}}
					/>
				</div>
			)}
			{history.entries.length === 0 ? (
				<p className="muted">Nothing yet.</p>
			) : (
				<>
					<RecapEntries
						entries={history.entries.slice(at * PAGE, (at + 1) * PAGE)}
						tools={(e) => (
							<button
								type="button"
								className="link small"
								aria-pressed={e.omitted === true}
								aria-label={`${e.omitted ? 'Put back' : 'Leave out'}: ${e.text}`}
								title={e.omitted ? 'Left out' : 'In the recap'}
								onClick={() => {
									dispatch({ type: 'omit', entry: e.id, omit: !e.omitted });
								}}
							>
								<FontAwesomeIcon icon={e.omitted ? faEyeSlash : faEye} />
							</button>
						)}
					/>
					{pages > 1 && <Pager page={at} pages={pages} onPage={setPage} />}
					<button
						type="button"
						className="link small"
						onClick={() => {
							if (confirmClear) dispatch({ type: 'clear-history' });
							setConfirmClear(!confirmClear);
						}}
					>
						{confirmClear ? 'Tap again to forget it all' : 'Start the recap again'}
					</button>
				</>
			)}
		</Panel>
	);
}
