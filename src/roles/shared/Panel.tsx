import { useId, type ReactNode } from 'react';

/**
 * A top-level section of a screen: a titled box. With `collapsible`, the
 * whole title bar opens and closes it.
 */
export function Panel({
	title,
	hint,
	actions,
	collapsible = false,
	defaultOpen = false,
	className = '',
	children,
}: {
	title: ReactNode;
	/** A few words beside the title: what it's for, or its current state. */
	hint?: ReactNode;
	/** Controls at the end of the title bar. Fixed panels only: a collapsible bar is itself a control. */
	actions?: ReactNode;
	collapsible?: boolean;
	defaultOpen?: boolean;
	className?: string;
	children: ReactNode;
}) {
	const headingId = useId();
	const heading = (
		<span className="panel-title">
			<h2 id={headingId}>{title}</h2>
			{hint && <span className="panel-hint">{hint}</span>}
		</span>
	);
	if (collapsible) {
		return (
			<details className={`panel ${className}`} open={defaultOpen}>
				<summary className="panel-bar">{heading}</summary>
				<div className="panel-body">{children}</div>
			</details>
		);
	}
	return (
		<section className={`panel ${className}`} aria-labelledby={headingId}>
			<div className="panel-bar">
				{heading}
				{actions}
			</div>
			<div className="panel-body">{children}</div>
		</section>
	);
}

/** Less-used content inside a panel, folded away behind a line of text. */
export function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
	return (
		<details className="disclosure">
			<summary>{summary}</summary>
			<div className="stack">{children}</div>
		</details>
	);
}
