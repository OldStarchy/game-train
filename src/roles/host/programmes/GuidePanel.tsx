import { MAX_GUIDE, type GameAction, type GameState, type Setting } from '../../../engine/game';
import { Disclosure, Panel } from '../../shared/Panel';
import { idFor } from '../ids';
import { SettingsForm } from './SettingsForm';

const TYPES: Record<Setting['type']['kind'], { label: string; make: () => Setting['type'] }> = {
	number: { label: 'Number', make: () => ({ kind: 'number' }) },
	bool: { label: 'On or off', make: () => ({ kind: 'bool' }) },
	text: { label: 'Text', make: () => ({ kind: 'text' }) },
	choice: { label: 'Choice', make: () => ({ kind: 'choice', options: ['One', 'Two'] }) },
};

/** The programme's guides, for whoever hosts it and for the players. */
export function GuidePanel({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	const { guide } = state;
	return (
		<Panel title="Guides" hint="How to run it, how to play" collapsible>
			<div className="stack">
				<label htmlFor="guide-host">For the host</label>
				<textarea
					id="guide-host"
					rows={6}
					maxLength={MAX_GUIDE}
					value={guide.host}
					onChange={(e) => {
						dispatch({
							type: 'edit-programme',
							change: { guide: { ...guide, host: e.target.value } },
						});
					}}
				/>
				<label htmlFor="guide-players">For players</label>
				<textarea
					id="guide-players"
					rows={6}
					maxLength={MAX_GUIDE}
					value={guide.players}
					onChange={(e) => {
						dispatch({
							type: 'edit-programme',
							change: { guide: { ...guide, players: e.target.value } },
						});
					}}
				/>
				<p className="muted small">Players see theirs on their phones while they wait.</p>
			</div>
		</Panel>
	);
}

/** The programme's settings: their starting values, and which there are. */
export function SettingsPanel({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	const { settings } = state;
	const setSettings = (next: readonly Setting[]) => {
		dispatch({ type: 'edit-programme', change: { settings: next } });
	};
	const update = (key: string, patch: Partial<Setting>) => {
		setSettings(settings.map((s) => (s.key === key ? { ...s, ...patch } : s)));
	};
	return (
		<Panel title="Settings" hint="What a host can adjust" collapsible>
			{settings.length === 0 ? (
				<p className="muted">
					None yet. Settings are game data with a label, so a host can change them without opening
					the rules.
				</p>
			) : (
				<SettingsForm state={state} dispatch={dispatch} />
			)}
			<Disclosure summary="Add or change settings">
				{settings.map((s) => (
					<div key={s.key} className="card stack">
						<p className="muted small">
							Rules read this as the game's <code>{s.key}</code>.
						</p>
						<label>
							Label
							<input
								value={s.label}
								maxLength={80}
								onChange={(e) => {
									update(s.key, { label: e.target.value });
								}}
							/>
						</label>
						<label>
							Hint
							<input
								value={s.hint}
								maxLength={200}
								onChange={(e) => {
									update(s.key, { hint: e.target.value });
								}}
							/>
						</label>
						<label>
							Kind
							<select
								value={s.type.kind}
								onChange={(e) => {
									const kind = e.target.value;
									if (kind === 'number' || kind === 'bool' || kind === 'text' || kind === 'choice')
										update(s.key, { type: TYPES[kind].make() });
								}}
							>
								{Object.entries(TYPES).map(([kind, info]) => (
									<option key={kind} value={kind}>
										{info.label}
									</option>
								))}
							</select>
						</label>
						{s.type.kind === 'choice' && (
							<label>
								Options, one per line
								<textarea
									rows={3}
									value={s.type.options.join('\n')}
									onChange={(e) => {
										update(s.key, {
											type: { kind: 'choice', options: e.target.value.split('\n').slice(0, 20) },
										});
									}}
								/>
							</label>
						)}
						<button
							type="button"
							className="link small"
							onClick={() => {
								setSettings(settings.filter((x) => x.key !== s.key));
							}}
						>
							Delete {s.label}
						</button>
					</div>
				))}
				<button
					type="button"
					className="secondary"
					onClick={() => {
						const key = idFor(
							'setting',
							settings.map((s) => s.key),
							'setting',
						);
						setSettings([
							...settings,
							{ key, label: 'New setting', hint: '', type: { kind: 'number' } },
						]);
					}}
				>
					Add a setting
				</button>
			</Disclosure>
		</Panel>
	);
}
