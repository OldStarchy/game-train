import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { createContext, useContext, useState, type ReactNode } from 'react';

/**
 * Whether what's being mounted was just added, so should start open: its
 * defaults are there to be filled in. Everything else starts folded, reading
 * as pseudo-code.
 */
const JustAdded = createContext(false);

/**
 * One block of a rule or widget. Its header (icon and pseudo-code) always
 * shows, in full; opening it shows the fields underneath.
 */
export function Collapsible({
	icon,
	summary,
	label,
	className = '',
	children,
}: {
	icon: IconDefinition;
	summary: string;
	/** What this block is, for its accessible name. */
	label: string;
	className?: string;
	/** The fields. `replaced`: call when the block becomes another kind, whose parts are new. */
	children: (replaced: () => void) => ReactNode;
}) {
	const added = useContext(JustAdded);
	const [open, setOpen] = useState(added);
	const [fresh, setFresh] = useState(added);
	return (
		<span className={`node ${className}`}>
			<button
				type="button"
				className="node-head"
				aria-expanded={open}
				aria-label={`${label}: ${summary}`}
				onClick={() => {
					setOpen(!open);
					setFresh(false);
				}}
			>
				<FontAwesomeIcon icon={icon} className="node-icon" />
				<span className="node-summary">{summary}</span>
				<FontAwesomeIcon icon={faChevronDown} className="node-chevron" />
			</button>
			{open && (
				<span className="node-body">
					<JustAdded value={fresh}>
						{children(() => {
							setFresh(true);
						})}
					</JustAdded>
				</span>
			)}
		</span>
	);
}

/** Marks an item of a list as just added, along with everything in it. */
export function NewItem({ added, children }: { added: boolean; children: ReactNode }) {
	const inherited = useContext(JustAdded);
	return <JustAdded value={inherited || added}>{children}</JustAdded>;
}

/**
 * Keys for a list whose items have no identity of their own, so what's open
 * follows an item when others are added, moved or removed. Report each change
 * as it's made; if the list changes some other way, keys go by position.
 */
export function useListKeys(length: number) {
	const [state, setState] = useState(() => ({
		keys: Array.from({ length }, (_, i) => i),
		next: length,
		added: null as number | null,
	}));
	let current = state;
	if (state.keys.length !== length) {
		const missing = Math.max(0, length - state.keys.length);
		current = {
			keys: [
				...state.keys.slice(0, length),
				...Array.from({ length: missing }, (_, i) => state.next + i),
			],
			next: state.next + missing,
			added: null,
		};
		setState(current);
	}
	return {
		keyOf: (i: number) => current.keys[i] ?? i,
		isAdded: (i: number) => current.added !== null && current.keys[i] === current.added,
		append: () => {
			setState((s) => ({ keys: [...s.keys, s.next], next: s.next + 1, added: s.next }));
		},
		remove: (i: number) => {
			setState((s) => ({ ...s, keys: s.keys.filter((_, j) => j !== i) }));
		},
		move: (from: number, to: number) => {
			setState((s) => {
				const keys = [...s.keys];
				keys.splice(to, 0, ...keys.splice(from, 1));
				return { ...s, keys };
			});
		},
	};
}
