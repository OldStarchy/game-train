// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialGameState, type GameAction, type GameState } from '../../../engine/game';
import { RulesSchema, type Rule } from '../../../engine/script';
import { RuleButtons, RulesPanel } from './RulesPanel';

afterEach(cleanup);

function setup(state: GameState = initialGameState()) {
	const dispatch = vi.fn<(action: GameAction) => void>();
	render(<RulesPanel state={state} dispatch={dispatch} />);
	const applied = (): Rule[] => {
		const call = dispatch.mock.calls.findLast(([a]) => a.type === 'set-rules');
		if (call?.[0].type !== 'set-rules') throw new Error('No rules applied');
		return RulesSchema.parse(call[0].rules);
	};
	return { dispatch, applied };
}

const choose = (label: string, value: string) => {
	fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
};

const unfold = (name: string) => {
	fireEvent.click(screen.getByRole('button', { name, expanded: false }));
};

describe('the rules editor', () => {
	it('folds rules to pseudo-code, which stays when they are opened', () => {
		setup();
		choose('Add an example', 'Point for the buzz winner');
		expect(screen.getByText('When a player buzzes in first')).toBeDefined();
		expect(screen.queryByLabelText('Point for the buzz winner action 1: Key')).toBeNull();
		unfold('Point for the buzz winner action 1: Add 1 to player.score');
		// The header follows edits made beneath it.
		fireEvent.change(screen.getByLabelText('Point for the buzz winner action 1: Key'), {
			target: { value: 'lives' },
		});
		expect(screen.getByText('Add 1 to player.lives')).toBeDefined();
	});

	it('keeps the same action open when others move around it', () => {
		setup();
		fireEvent.click(screen.getByRole('button', { name: 'New rule' }));
		choose('Add to New rule action', 'log');
		choose('Add to New rule action', 'publish');
		const isOpen = (name: string) =>
			screen.getByRole('button', { name }).getAttribute('aria-expanded');
		fireEvent.click(
			screen.getByRole('button', { name: 'New rule action 2: Publish the next scene' }),
		);
		expect(isOpen('New rule action 1: Log "Got here"')).toBe('true');
		fireEvent.click(screen.getByRole('button', { name: 'Move New rule action 1 down' }));
		expect(isOpen('New rule action 1: Publish the next scene')).toBe('false');
		expect(isOpen('New rule action 2: Log "Got here"')).toBe('true');
		fireEvent.click(screen.getByRole('button', { name: 'Remove New rule action 2' }));
		expect(isOpen('New rule action 1: Publish the next scene')).toBe('false');
	});

	it('adds an example and applies it', () => {
		const { applied } = setup();
		choose('Add an example', 'Point for the buzz winner');
		fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
		expect(applied()).toEqual([
			expect.objectContaining({
				id: 'point-for-the-buzz-winner',
				event: { on: 'buzzed' },
				actions: [
					{
						do: 'add',
						of: { op: 'event-player' },
						key: 'score',
						amount: { op: 'number', value: 1 },
					},
				],
			}),
		]);
	});

	it('builds a rule from dropdowns, slot by slot', () => {
		const { applied } = setup();
		fireEvent.click(screen.getByRole('button', { name: 'New rule' }));
		fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Reset' } });
		// The rule is renamed, so its controls are labelled with the new name.
		choose('Add to Reset action', 'set');
		choose('Reset action 1: Of', 'game');
		// Keys come with suggestions, so this is a combobox-style text input.
		fireEvent.change(screen.getByLabelText('Reset action 1: Key'), { target: { value: 'round' } });
		choose('Reset action 1: To', 'number');
		fireEvent.change(screen.getByRole('spinbutton', { name: 'Reset action 1: To: Number' }), {
			target: { value: '3' },
		});
		fireEvent.click(screen.getByRole('button', { name: '+ condition' }));
		choose('Reset condition 1', 'not');
		fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));

		const [rule] = applied();
		expect(rule?.name).toBe('Reset');
		expect(rule?.conditions).toEqual([{ op: 'not', of: { op: 'bool', value: true } }]);
		expect(rule?.actions).toEqual([
			{ do: 'set', of: { op: 'game' }, key: 'round', value: { op: 'number', value: 3 } },
		]);
	});

	it('offers each slot only the expressions that fit it', () => {
		setup();
		choose('Add an example', 'Point for the buzz winner');
		unfold('Point for the buzz winner action 1: Add 1 to player.score');
		unfold('Point for the buzz winner action 1: Of: player');
		const ofSlot = screen.getByRole('combobox', { name: 'Point for the buzz winner action 1: Of' });
		const options = within(ofSlot)
			.getAllByRole('option')
			.map((o) => o.textContent);
		expect(options).toContain('Event player');
		expect(options).toContain('The game');
		expect(options).not.toContain('Number');
		expect(options).not.toContain('Compare');
	});

	it("won't apply rules that don't validate", () => {
		const { dispatch } = setup();
		fireEvent.click(screen.getByRole('button', { name: 'New rule' }));
		choose('Add to New rule action', 'call');
		expect(screen.getByRole('button', { name: 'Apply changes' })).toHaveProperty('disabled', true);
		expect(screen.getAllByText(/^New rule:/).length).toBeGreaterThan(0);
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('imports rules as JSON, refusing anything invalid', () => {
		const { applied } = setup();
		const box = screen.getByRole('textbox', { name: 'Rules as JSON' });
		fireEvent.change(box, { target: { value: '[{"id":"x"}]' } });
		fireEvent.click(screen.getByRole('button', { name: 'Import (replaces the rules)' }));
		expect(screen.getByRole('alert').textContent).toMatch(/aren't valid/);

		const rule: Rule = {
			id: 'hello',
			name: 'Hello',
			enabled: true,
			event: { on: 'joined' },
			conditions: [],
			actions: [{ do: 'log', message: { op: 'text', value: 'hi' } }],
		};
		fireEvent.change(box, { target: { value: JSON.stringify([rule]) } });
		fireEvent.click(screen.getByRole('button', { name: 'Import (replaces the rules)' }));
		fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
		expect(applied()).toEqual([rule]);
	});
});

describe('rule buttons', () => {
	it('shows a button for each enabled button rule, and presses it', () => {
		const state = initialGameState();
		const button = (id: string, enabled: boolean): Rule => ({
			id,
			name: id,
			enabled,
			event: { on: 'button', label: `Go ${id}` },
			conditions: [],
			actions: [],
		});
		const dispatch = vi.fn<(action: GameAction) => void>();
		render(
			<RuleButtons
				state={{
					...state,
					script: { ...state.script, rules: [button('a', true), button('b', false)] },
				}}
				dispatch={dispatch}
			/>,
		);
		expect(screen.queryByRole('button', { name: 'Go b' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Go a' }));
		expect(dispatch).toHaveBeenCalledWith({ type: 'press', rule: 'a' });
	});
});
