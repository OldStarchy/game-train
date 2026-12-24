import { useState, type SubmitEvent } from 'react';
import { assertNever } from '../lib/assertNever';
import { Picture } from './Picture';
import { MAX_FIELD_LENGTH, type WidgetNode } from '../protocol/customWidget';

/** A control was used: its id, and what was typed if it's a field. */
export type OnControl = (id: string, value?: string) => void;

/**
 * Draws a custom widget as the host resolved it. Without `onControl` (a shared
 * screen, say) its controls are shown but do nothing.
 */
export function CustomWidgetView({
	nodes,
	onControl,
}: {
	nodes: readonly WidgetNode[];
	onControl?: OnControl | undefined;
}) {
	return (
		<div className="cw">
			<Nodes nodes={nodes} onControl={onControl} />
		</div>
	);
}

function Nodes({
	nodes,
	onControl,
}: {
	nodes: readonly WidgetNode[];
	onControl: OnControl | undefined;
}) {
	// Controls have stable ids; everything else is known by its place.
	return nodes.map((node, i) => (
		<Node key={'id' in node ? node.id : i} node={node} onControl={onControl} />
	));
}

const tint = (color: string | undefined) => (color ? ` tint-${color}` : '');

function Node({ node, onControl }: { node: WidgetNode; onControl: OnControl | undefined }) {
	switch (node.el) {
		case 'stack':
			return (
				<div className={`cw-${node.dir}${node.color ? ' cw-box' : ''}${tint(node.color)}`}>
					<Nodes nodes={node.children} onControl={onControl} />
				</div>
			);
		case 'grid':
			return (
				<div
					className={node.columns > 3 ? 'cw-grid dense' : 'cw-grid'}
					style={{ gridTemplateColumns: `repeat(${String(node.columns)}, minmax(0, 1fr))` }}
				>
					<Nodes nodes={node.children} onControl={onControl} />
				</div>
			);
		case 'text':
			return (
				<p className={`cw-text cw-${node.size}${node.color ? ` ink-${node.color}` : ''}`}>
					{node.text}
				</p>
			);
		case 'button':
			return (
				<button
					type="button"
					className={`cw-button${tint(node.color)}`}
					disabled={node.disabled || !onControl}
					onClick={() => onControl?.(node.id)}
				>
					{node.label}
				</button>
			);
		case 'field':
			return <Field node={node} onControl={onControl} />;
		case 'picture':
			return <Picture id={node.picture} />;
		case 'bar':
			return (
				<div className="cw-bar" role="presentation">
					<span style={{ width: `${String(Math.round(node.fraction * 100))}%` }} />
				</div>
			);
		default:
			return assertNever(node);
	}
}

function Field({
	node,
	onControl,
}: {
	node: Extract<WidgetNode, { el: 'field' }>;
	onControl: OnControl | undefined;
}) {
	// null: not edited here, so follow what the game says.
	const [draft, setDraft] = useState<string | null>(null);
	const value = draft ?? node.value;
	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (value.trim() === '') return;
		onControl?.(node.id, value);
		setDraft(null);
	}
	return (
		<form className="cw-field" onSubmit={submit}>
			<label>
				{node.label}
				<input
					value={value}
					maxLength={MAX_FIELD_LENGTH}
					inputMode={node.type === 'number' ? 'decimal' : 'text'}
					onChange={(e) => {
						setDraft(e.target.value);
					}}
				/>
			</label>
			<button type="submit" disabled={!onControl || value.trim() === ''}>
				Send
			</button>
		</form>
	);
}
