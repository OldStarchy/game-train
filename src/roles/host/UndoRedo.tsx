import { faRotateLeft, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ReactNode } from 'react';

/** Undo and redo for some kind of editing, each named after what it would change. */
export interface UndoRedoState {
	undoLabel: string | null;
	redoLabel: string | null;
	undo: () => void;
	redo: () => void;
}

export function UndoRedo({ of }: { of: UndoRedoState }) {
	const button = (verb: string, label: string | null, act: () => void, icon: ReactNode) => (
		<button
			type="button"
			className="secondary small"
			disabled={label === null}
			onClick={act}
			aria-label={label ? `${verb} ${label}` : verb}
			title={label ? `${verb} ${label}` : undefined}
		>
			{icon}
		</button>
	);
	return (
		<>
			{button('Undo', of.undoLabel, of.undo, <FontAwesomeIcon icon={faRotateLeft} />)}
			{button('Redo', of.redoLabel, of.redo, <FontAwesomeIcon icon={faRotateRight} />)}
		</>
	);
}

/** The setup panels of a running game, under their own undo and redo. */
export function SetupGroup({ history, children }: { history: UndoRedoState; children: ReactNode }) {
	return (
		<section className="stack-lg" aria-label="Setup">
			<div className="edit-bar" role="toolbar" aria-label="Setup changes">
				<UndoRedo of={history} />
				<p className="edit-status small">
					<strong>Setup</strong>{' '}
					<span className="muted">
						{history.undoLabel
							? `Last change: ${history.undoLabel}`
							: 'Undo here never touches scores or answers'}
					</span>
				</p>
			</div>
			{children}
		</section>
	);
}
