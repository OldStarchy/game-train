import {
	faBell,
	faBookOpen,
	faCircleQuestion,
	faComment,
	faEnvelope,
	faMask,
	faPen,
	faTag,
	faTrophy,
	type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ReactNode } from 'react';
import type { Recap, RecapEntry } from '../protocol/messages';
import { Picture } from './Picture';

const ICONS: Record<RecapEntry['kind'], IconDefinition> = {
	heading: faBookOpen,
	note: faPen,
	asked: faCircleQuestion,
	answer: faComment,
	told: faEnvelope,
	buzz: faBell,
	score: faTrophy,
	tag: faTag,
};

/** Lines of what happened. `tools` adds the host's controls to each. */
export function RecapEntries<T extends RecapEntry>({
	entries,
	tools,
}: {
	entries: readonly T[];
	tools?: (entry: T) => ReactNode;
}) {
	return (
		<ol className="recap">
			{entries.map((e) => (
				<li key={e.id} className={`recap-${e.kind}${e.secret ? ' secret' : ''}`}>
					<FontAwesomeIcon icon={e.secret ? faMask : ICONS[e.kind]} className="recap-icon" />
					<div className="recap-body">
						<p>
							{e.text}
							{e.secret && <span className="recap-secret"> secret</span>}
						</p>
						{e.picture !== undefined && <Picture id={e.picture} label={e.text} />}
					</div>
					{tools?.(e)}
				</li>
			))}
		</ol>
	);
}

/** The recap on a player's phone, a page at a time. */
export function RecapView({ recap, onPage }: { recap: Recap; onPage: (page: number) => void }) {
	return (
		<section className="stack" aria-label="What happened">
			<h2>What happened</h2>
			{recap.entries.length === 0 && <p className="muted">Nothing was written down.</p>}
			<RecapEntries entries={recap.entries} />
			{recap.pages > 1 && <Pager page={recap.page} pages={recap.pages} onPage={onPage} />}
		</section>
	);
}

export function Pager({
	page,
	pages,
	onPage,
}: {
	page: number;
	pages: number;
	onPage: (page: number) => void;
}) {
	return (
		<div className="row pager">
			<button
				type="button"
				className="secondary"
				disabled={page === 0}
				onClick={() => {
					onPage(page - 1);
				}}
			>
				Back
			</button>
			<span className="muted">
				{page + 1} of {pages}
			</span>
			<button
				type="button"
				className="secondary"
				disabled={page >= pages - 1}
				onClick={() => {
					onPage(page + 1);
				}}
			>
				Next
			</button>
		</div>
	);
}
