import { z } from 'zod';
import {
	gameViewFor,
	reduceGame,
	screenViewFor,
	widgetContent,
	type GameAction,
	type GameState,
} from '../engine/game';
import { stateFromProgramme, type Programme } from '../engine/programme';
import { describeEvent } from '../engine/script';
import { assertNever } from '../lib/assertNever';
import type { WidgetNode } from '../protocol/customWidget';
import type { InfoBlock, View } from '../protocol/messages';
import type { WidgetContent, WidgetInput, WidgetState } from '../protocol/widgetSchemas';

/**
 * Plays a programme with pretend players by pressing what's on their screens,
 * and says in words what everyone sees. It's how the assistant tries its work.
 */

const NAMES = ['Ava', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana'];
const MAX_STEPS = 60;

export const StepSchema = z.discriminatedUnion('do', [
	/** Press a button in the host's controls, or a rule's button, by its label. */
	z.object({ do: z.literal('host'), press: z.string(), nth: z.number().int().min(1).optional() }),
	/** Use what a player's phone shows. Give one of the options. */
	z.object({
		do: z.literal('player'),
		name: z.string(),
		buzz: z.literal(true).optional(),
		press: z.string().optional(),
		type: z.union([z.string(), z.number()]).optional(),
		draw: z.literal(true).optional(),
	}),
	z.object({ do: z.literal('wait'), seconds: z.number().min(0).max(3600) }),
	z.object({ do: z.literal('look') }),
]);
export type Step = z.infer<typeof StepSchema>;
export const RehearsalSchema = z.object({
	players: z.number().int().min(1).max(NAMES.length),
	steps: z.array(StepSchema).max(MAX_STEPS),
});

function linesOf(nodes: readonly WidgetNode[], indent: string): string[] {
	return nodes.flatMap((n): string[] => {
		switch (n.el) {
			case 'text':
				return n.text === '' ? [] : [`${indent}${n.text}`];
			case 'button':
				return [`${indent}[${n.label}]${n.disabled ? ' (off)' : ''}`];
			case 'field':
				return [`${indent}${n.label}: <${n.type}>`];
			case 'bar':
				return [`${indent}(bar ${String(Math.round(n.fraction * 100))}%)`];
			case 'picture':
				return [`${indent}(drawing)`];
			case 'stack':
			case 'grid':
				return linesOf(n.children, `${indent}  `);
			default:
				return assertNever(n);
		}
	});
}

function describeContent(content: WidgetContent, state?: WidgetState): string[] {
	const status =
		state === undefined || state.kind === 'none'
			? ''
			: state.kind === 'buzzer'
				? ` (${state.status})`
				: state.locked
					? ' (locked)'
					: '';
	switch (content.kind) {
		case 'custom':
			return linesOf(content.children, '  ');
		case 'text':
			return [`  ${content.title ? `${content.title}: ` : ''}${content.body}`];
		case 'buzzer':
			return [`  Buzzer${content.label ? ` “${content.label}”` : ''}${status}`];
		case 'text-input':
			return [`  Text answer “${content.prompt}”${status}`];
		case 'number-input':
			return [`  Number answer “${content.prompt}” ${content.unit ?? ''}${status}`];
		case 'choice':
			return [
				`  Choice “${content.prompt}”: ${content.options.map((o) => `[${o}]`).join(' ')}${status}`,
			];
		case 'drawing':
			return [`  Drawing pad “${content.prompt}”${status}`];
		case 'picture':
			return [`  (drawing) ${content.caption ?? ''}`];
		case 'flash':
			return [`  ${content.color} screen ${content.label ?? ''}`];
		default:
			return assertNever(content);
	}
}

const infoLine = (b: InfoBlock) =>
	`  Info “${b.title ?? b.id}”: ${b.rows.map((r) => r.map((c) => String(c ?? '')).join(' ')).join(' / ')}`;

function describeView(view: View): string[] {
	switch (view.screen) {
		case 'lobby':
			return ['  (lobby)'];
		case 'shared':
			return [
				...(view.recap ? ['  (recap)', ...view.recap.entries.map((e) => `  ${e.text}`)] : []),
				...(view.content ? describeContent(view.content) : []),
				...(view.buzzed ? [`  ${view.buzzed} buzzed first`] : []),
				...view.info.map(infoLine),
			];
		case 'layout':
			return view.blocks.flatMap((b) =>
				b.kind === 'prompt'
					? describeContent(b.widget, b.state)
					: b.kind === 'info'
						? [infoLine(b)]
						: b.kind === 'recap'
							? ['  (recap)']
							: [],
			);
	}
}

function buttonsIn(
	nodes: readonly WidgetNode[],
): Extract<WidgetNode, { el: 'button' | 'field' }>[] {
	return nodes.flatMap((n) =>
		n.el === 'button' || n.el === 'field' ? [n] : 'children' in n ? buttonsIn(n.children) : [],
	);
}

class Rehearsal {
	private state: GameState;
	private now = 1000;
	private wakeAt: number | null = null;
	private seed = 7;
	private seenErrors = 0;
	private readonly people: { userId: string; name: string }[];

	constructor(programme: Programme, players: number) {
		this.state = stateFromProgramme(programme);
		this.people = NAMES.slice(0, players).map((name, i) => ({
			name,
			userId: `00000000-0000-4000-8000-00000000000${String(i + 1)}`,
		}));
		this.do({ type: 'roster', players: this.people });
	}

	private do(action: GameAction): boolean {
		const before = this.state;
		const random = () => {
			this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
			return this.seed / 2147483648;
		};
		const result = reduceGame(before, action, { now: this.now, random });
		this.state = result.state;
		if (result.wakeAt !== undefined)
			this.wakeAt = this.wakeAt === null ? result.wakeAt : Math.min(this.wakeAt, result.wakeAt);
		return this.state !== before;
	}

	private pass(ms: number) {
		const until = this.now + ms;
		for (let i = 0; i < 1000 && this.wakeAt !== null && this.wakeAt <= until; i++) {
			this.now = Math.max(this.now, this.wakeAt);
			this.wakeAt = null;
			this.do({ type: 'tick' });
		}
		this.now = until;
	}

	step(step: Step): string | null {
		switch (step.do) {
			case 'wait':
				this.pass(step.seconds * 1000);
				return null;
			case 'look':
				return this.look();
			case 'host': {
				const labels: string[] = [];
				const matches: GameAction[] = [];
				for (const admin of this.state.admin) {
					if (admin.kind !== 'controls') continue;
					const { widget } = admin;
					for (const n of buttonsIn(widgetContent(this.state, widget, null).children)) {
						if (n.el !== 'button') continue;
						labels.push(n.label);
						if (n.label === step.press && !n.disabled)
							matches.push({ type: 'use-control', widget, id: n.id });
					}
				}
				for (const r of this.state.script.rules) {
					if (r.event.on !== 'button') continue;
					labels.push(r.event.label);
					if (r.event.label === step.press) matches.push({ type: 'press', rule: r.id });
				}
				const action = matches[(step.nth ?? 1) - 1];
				if (!action)
					throw new Error(
						`The host has no button “${step.press}” to press. There's: ${labels.join(', ') || 'none'}`,
					);
				this.do(action);
				this.pass(100);
				return null;
			}
			case 'player': {
				const player = this.people.find((p) => p.name === step.name);
				if (!player)
					throw new Error(
						`Players are ${this.people.map((p) => p.name).join(', ')}, not ${step.name}`,
					);
				const view = gameViewFor(player.userId, { game: this.state, players: this.people });
				const prompt =
					view.screen === 'layout' ? view.blocks.find((b) => b.kind === 'prompt') : undefined;
				if (!prompt) throw new Error(`${step.name}'s phone isn't asking for anything`);
				const input = inputFor(step, prompt.widget, this.now);
				const from = player.userId;
				const taken = this.do({
					type: 'manual',
					action: { type: 'input', from, promptId: prompt.promptId, input, receivedAt: this.now },
				});
				if (!taken) return `${step.name}'s input was ignored (locked, or not allowed now)`;
				// Long enough for a buzz to be judged.
				this.pass(1000);
				return null;
			}
			default:
				return assertNever(step);
		}
	}

	/** Script errors since last asked. */
	errors(): string[] {
		const all = this.state.script.log.filter((l) => l.level === 'error');
		const fresh = all.slice(this.seenErrors);
		this.seenErrors = all.length;
		return fresh.map((l) => `Error in rule ${l.rule}: ${l.message}`);
	}

	look(): string {
		const ctx = { game: this.state, players: this.people };
		const host = this.state.admin.flatMap((a) =>
			a.kind === 'controls'
				? linesOf(widgetContent(this.state, a.widget, null).children, '  ')
				: [],
		);
		const rules = this.state.script.rules.flatMap((r) =>
			r.event.on === 'button' ? [`  ${describeEvent(r.event)}`] : [],
		);
		const named = JSON.stringify(this.state.data).replace(
			/player:([0-9a-f-]{36})/g,
			(_, id: string) => `player:${this.people.find((p) => p.userId === id)?.name ?? id}`,
		);
		return [
			'Host controls:',
			...host,
			...rules,
			'Shared screen:',
			...describeView(screenViewFor(ctx)),
			...this.people.flatMap((p) => [
				`${p.name}'s phone:`,
				...describeView(gameViewFor(p.userId, ctx)),
			]),
			`Data: ${named}`,
		].join('\n');
	}
}

function inputFor(
	step: Extract<Step, { do: 'player' }>,
	widget: WidgetContent,
	now: number,
): WidgetInput {
	const shows = describeContent(widget).join('\n');
	if (step.buzz) {
		if (widget.kind !== 'buzzer')
			throw new Error(`No buzzer to press. ${step.name} sees:\n${shows}`);
		return { kind: 'buzz', at: now };
	}
	if (step.draw) {
		if (widget.kind !== 'drawing')
			throw new Error(`Nothing to draw on. ${step.name} sees:\n${shows}`);
		return { kind: 'drawing', drawing: { strokes: [{ tool: 'pen', ink: 0, points: 'AAABBB' }] } };
	}
	if (step.press !== undefined) {
		if (widget.kind === 'choice') {
			const index = widget.options.indexOf(step.press);
			if (index >= 0) return { kind: 'choice', index };
		}
		if (widget.kind === 'custom') {
			const button = buttonsIn(widget.children).find(
				(b) => b.el === 'button' && b.label === step.press && !b.disabled,
			);
			if (button) return { kind: 'control', id: button.id };
		}
		throw new Error(`Nothing called “${step.press}” to press. ${step.name} sees:\n${shows}`);
	}
	if (step.type !== undefined) {
		if (widget.kind === 'text-input') return { kind: 'text', value: String(step.type) };
		if (widget.kind === 'number-input') return { kind: 'number', value: Number(step.type) };
		if (widget.kind === 'custom') {
			const field = buttonsIn(widget.children).find((b) => b.el === 'field');
			if (field) return { kind: 'control', id: field.id, value: String(step.type) };
		}
		throw new Error(`Nowhere to type. ${step.name} sees:\n${shows}`);
	}
	throw new Error('Say what the player does: buzz, press, type or draw');
}

/** Play the steps and report what was seen; stops at a step that can't be done. */
export function rehearse(programme: Programme, players: number, steps: readonly Step[]): string {
	const rehearsal = new Rehearsal(programme, players);
	const report: string[] = [...rehearsal.errors()];
	for (const [i, step] of steps.entries()) {
		const at = `Step ${String(i + 1)} (${JSON.stringify(step)})`;
		try {
			const said = rehearsal.step(step);
			if (said !== null) report.push(`${at}:\n${said}`);
			report.push(...rehearsal.errors().map((e) => `${at}: ${e}`));
		} catch (e) {
			report.push(`${at} couldn't be done: ${e instanceof Error ? e.message : String(e)}`);
			break;
		}
	}
	report.push(`At the end:\n${rehearsal.look()}`);
	return report.join('\n');
}
