import { useState, type ReactNode } from 'react';

/**
 * A long list that shows its first `limit` items, and the rest behind a
 * "Show all" button. Items for which `pinned` is true are always shown (the
 * viewer's own entry, say), after the others.
 */
export function ShowMore<T>({
	items,
	limit,
	pinned,
	noun,
	children,
}: {
	items: readonly T[];
	limit: number;
	pinned?: (item: T) => boolean;
	/** What the items are, for the button: "Show all 23 teams". */
	noun: string;
	children: (visible: readonly T[]) => ReactNode;
}) {
	const [all, setAll] = useState(false);
	const folds = items.length > limit;
	let visible = items;
	if (folds && !all) {
		const head = items.slice(0, limit);
		const extra = pinned ? items.slice(limit).filter(pinned) : [];
		visible = [...head, ...extra];
	}
	return (
		<>
			{children(visible)}
			{folds && (
				<button
					type="button"
					className="link small show-more"
					aria-expanded={all}
					onClick={() => {
						setAll((v) => !v);
					}}
				>
					{all ? `Show fewer ${noun}` : `Show all ${String(items.length)} ${noun}`}
				</button>
			)}
		</>
	);
}
