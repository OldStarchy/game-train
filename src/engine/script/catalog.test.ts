import { describe, expect, it } from 'vitest';
import {
	ACTIONS,
	defaultFor,
	EVENTS,
	EXPRS,
	fits,
	TARGETS,
	WIDGETS,
	type SlotType,
} from './catalog';
import { EXAMPLES } from './examples';
import { ActionSchema, ExprSchema, RuleEventSchema, RuleSchema } from './schema';

const SLOTS: SlotType[] = ['number', 'text', 'bool', 'player', 'tag', 'subject', 'list'];

describe('the editor catalog', () => {
	it('makes valid expressions, with every field it describes', () => {
		for (const [op, info] of Object.entries(EXPRS)) {
			const made = info.make();
			expect(made.op).toBe(op);
			expect(ExprSchema.safeParse(made).success, op).toBe(true);
			for (const f of info.fields) expect(made, `${op}.${f.name}`).toHaveProperty(f.name);
		}
	});

	it('makes valid actions, with every field it describes', () => {
		for (const [kind, info] of Object.entries(ACTIONS)) {
			const made = info.make();
			expect(made.do).toBe(kind);
			// `call` starts with no rule chosen; the editor requires one before applying.
			if (kind !== 'call') expect(ActionSchema.safeParse(made).success, kind).toBe(true);
			for (const f of info.fields) expect(made, `${kind}.${f.name}`).toHaveProperty(f.name);
		}
	});

	it('makes valid events, widgets and targets', () => {
		for (const e of Object.values(EVENTS))
			expect(RuleEventSchema.safeParse(e.make()).success).toBe(true);
		for (const w of Object.values(WIDGETS))
			expect(
				ActionSchema.safeParse({
					do: 'show',
					widget: w.make(),
					to: { kind: 'everyone' },
					stage: false,
				}).success,
			).toBe(true);
		for (const target of Object.values(TARGETS))
			expect(
				ActionSchema.safeParse({
					do: 'show',
					widget: { kind: 'buzzer', label: null },
					to: target.make(),
					stage: false,
				}).success,
			).toBe(true);
	});

	it('offers each slot a default that fits it', () => {
		for (const slot of SLOTS) {
			const made = defaultFor(slot);
			expect(fits(slot, EXPRS[made.op].returns), slot).toBe(true);
		}
	});

	it('has examples that are valid rules', () => {
		for (const ex of EXAMPLES) {
			expect(RuleSchema.safeParse({ id: 'x', ...ex.rule }).success, ex.title).toBe(true);
		}
	});
});
