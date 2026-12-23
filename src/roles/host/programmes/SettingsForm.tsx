import type { DataValue, GameAction, GameState, Setting } from '../../../engine/game';
import { assertNever } from '../../../lib/assertNever';

/** A programme's settings as a form. Changes apply straight away. */
export function SettingsForm({
	state,
	dispatch,
}: {
	state: GameState;
	dispatch: (action: GameAction) => void;
}) {
	return (
		<div className="stack settings-form">
			{state.settings.map((s) => (
				<SettingField
					key={s.key}
					setting={s}
					value={state.data.game?.[s.key] ?? null}
					onChange={(value) => {
						dispatch({
							type: 'set-data',
							subject: 'game',
							key: s.key,
							value,
							label: s.label.toLowerCase(),
						});
					}}
				/>
			))}
		</div>
	);
}

function SettingField({
	setting,
	value,
	onChange,
}: {
	setting: Setting;
	value: DataValue;
	onChange: (value: DataValue) => void;
}) {
	const id = `setting-${setting.key}`;
	const hint = setting.hint && <span className="muted small">{setting.hint}</span>;
	const { type } = setting;
	switch (type.kind) {
		case 'bool':
			return (
				<div className="stack">
					<label className="check">
						<input
							type="checkbox"
							checked={value === true}
							onChange={(e) => {
								onChange(e.target.checked);
							}}
						/>
						{setting.label}
					</label>
					{hint}
				</div>
			);
		case 'number':
			return (
				<div className="stack">
					<label htmlFor={id}>{setting.label}</label>
					<input
						id={id}
						type="number"
						value={typeof value === 'number' ? value : ''}
						onChange={(e) => {
							const n = e.target.valueAsNumber;
							onChange(Number.isFinite(n) ? n : null);
						}}
					/>
					{hint}
				</div>
			);
		case 'text':
			return (
				<div className="stack">
					<label htmlFor={id}>{setting.label}</label>
					<input
						id={id}
						value={typeof value === 'string' ? value : ''}
						maxLength={200}
						onChange={(e) => {
							onChange(e.target.value);
						}}
					/>
					{hint}
				</div>
			);
		case 'choice':
			return (
				<div className="stack">
					<label htmlFor={id}>{setting.label}</label>
					<select
						id={id}
						value={typeof value === 'string' ? value : ''}
						onChange={(e) => {
							onChange(e.target.value);
						}}
					>
						{!type.options.some((o) => o === value) && <option value="">Choose…</option>}
						{type.options.map((o) => (
							<option key={o} value={o}>
								{o}
							</option>
						))}
					</select>
					{hint}
				</div>
			);
		default:
			return assertNever(type);
	}
}
