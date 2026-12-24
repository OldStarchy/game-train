import {
	faPaperPlane,
	faStop,
	faWandMagicSparkles,
	faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useEffect, useRef, useState, type RefObject, type SubmitEvent } from 'react';
import { MODELS, type Mode } from '../../../assistant';
import { Disclosure } from '../../shared/Panel';
import { looksLikeKey } from './key';
import { useAssistant, type AssistantOptions } from './useAssistant';

const IDEAS: Record<Mode, readonly string[]> = {
	programme: [
		'Write 10 new questions about animals',
		'Make a game like Pictionary, with teams',
		'Check this for mistakes and fix them',
	],
	game: [
		'The last points went to the wrong player. Fix it',
		'Nothing happens when I press the button. Why?',
		'Add five harder questions',
	],
};

/** Claude, beside the programme or game: ask for a change, look it over, accept it. */
export function Assistant(options: AssistantOptions) {
	const a = useAssistant(options);
	const [open, setOpen] = useState(false);
	return (
		<>
			{!open && (
				<button
					type="button"
					className="ask-claude"
					onClick={() => {
						setOpen(true);
					}}
				>
					<FontAwesomeIcon icon={faWandMagicSparkles} />{' '}
					{a.busy ? 'Claude is working…' : a.proposal ? 'Changes to look at' : 'Ask Claude'}
				</button>
			)}
			{open && (
				<Sheet
					assistant={a}
					mode={options.mode}
					onClose={() => {
						setOpen(false);
					}}
				/>
			)}
		</>
	);
}

function Sheet({
	assistant: a,
	mode,
	onClose,
}: {
	assistant: ReturnType<typeof useAssistant>;
	mode: Mode;
	onClose: () => void;
}) {
	const end = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const [text, setText] = useState('');
	// Follow the conversation as it grows.
	useEffect(() => {
		end.current?.scrollIntoView({ block: 'end' });
	}, [a.lines, a.writing, a.activity, a.proposal]);

	return (
		<section className="assistant" role="dialog" aria-label="Claude">
			<header className="assistant-head">
				<h2>
					<FontAwesomeIcon icon={faWandMagicSparkles} /> Claude
				</h2>
				<button type="button" className="secondary small" aria-label="Close" onClick={onClose}>
					<FontAwesomeIcon icon={faXmark} />
				</button>
			</header>
			{a.hasKey ? (
				<>
					<div className="assistant-talk">
						{a.lines.length === 0 && (
							<div className="stack">
								<p className="muted">
									{mode === 'game'
										? 'Say what’s wrong or what you’d like. Nothing changes until you accept it, and you can undo it after.'
										: 'Describe a game, or a change to this one. Claude tries it with pretend players, then shows you what it would change.'}
								</p>
								{IDEAS[mode].map((idea) => (
									<button
										key={idea}
										type="button"
										className="secondary idea"
										onClick={() => {
											setText(idea);
											input.current?.focus();
										}}
									>
										{idea}
									</button>
								))}
							</div>
						)}
						{a.lines.map((line, i) => (
							// The conversation only grows; a line's place is its identity.
							<p
								key={i}
								className={`said said-${line.from}`}
								role={line.from === 'error' ? 'alert' : undefined}
							>
								{line.text}
							</p>
						))}
						{a.writing && <p className="said said-claude">{a.writing}</p>}
						{a.busy && (
							<p className="muted small working">
								<span role="status">{a.activity}…</span> <Elapsed />
							</p>
						)}
						{a.canCarryOn && (
							<button type="button" className="secondary" onClick={a.carryOn}>
								Carry on
							</button>
						)}
						{a.proposal && !a.busy && <ProposalCard assistant={a} proposal={a.proposal} />}
						<div ref={end} />
					</div>
					<Composer assistant={a} input={input} text={text} onText={setText} />
					<Options assistant={a} mode={mode} />
				</>
			) : (
				<KeyForm onKey={a.setKey} lastError={a.lines.findLast((l) => l.from === 'error')?.text} />
			)}
		</section>
	);
}

/** How long since this appeared, so it's clear that something's still happening. */
function Elapsed() {
	const [seconds, setSeconds] = useState(0);
	useEffect(() => {
		const start = Date.now();
		const timer = setInterval(() => {
			setSeconds(Math.floor((Date.now() - start) / 1000));
		}, 1000);
		return () => {
			clearInterval(timer);
		};
	}, []);
	return (
		<span className="elapsed" aria-hidden="true">
			{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
		</span>
	);
}

function ProposalCard({
	assistant: a,
	proposal,
}: {
	assistant: ReturnType<typeof useAssistant>;
	proposal: NonNullable<ReturnType<typeof useAssistant>['proposal']>;
}) {
	const { changes, fix } = proposal;
	return (
		<section className="card stack proposal" aria-label="Proposed changes">
			<h3>{changes.length > 0 ? 'Changes to make' : 'Fix to make'}</h3>
			{changes.length > 0 && (
				<ul>
					{changes.map((c) => (
						<li key={c.text}>
							{c.detail.length > 0 ? (
								<details>
									<summary>{c.text}</summary>
									{c.detail.map((d, i) => (
										// Pseudo-code lines, in order.
										<p key={i} className="small muted">
											{d}
										</p>
									))}
								</details>
							) : (
								c.text
							)}
						</li>
					))}
				</ul>
			)}
			{fix && (
				<>
					{changes.length > 0 && <p>And in the game now:</p>}
					<ul>
						{fix.lines.map((l, i) => (
							// In the order they'll be done.
							<li key={i}>{l}</li>
						))}
					</ul>
				</>
			)}
			<div className="actions">
				<button type="button" onClick={a.accept}>
					Accept
				</button>
				<button type="button" className="secondary" onClick={a.discard}>
					Discard
				</button>
			</div>
			<p className="muted small">Or ask for something different first.</p>
		</section>
	);
}

function Composer({
	assistant: a,
	input,
	text,
	onText,
}: {
	assistant: ReturnType<typeof useAssistant>;
	input: RefObject<HTMLTextAreaElement | null>;
	text: string;
	onText: (text: string) => void;
}) {
	function submit(e?: SubmitEvent) {
		e?.preventDefault();
		const request = text.trim();
		if (request === '' || a.busy) return;
		onText('');
		void a.ask(request);
	}
	return (
		<form className="assistant-ask" onSubmit={submit}>
			<textarea
				ref={input}
				aria-label="Ask Claude"
				rows={2}
				maxLength={4000}
				placeholder={a.proposal ? 'Ask for something different…' : 'What would you like?'}
				value={text}
				onChange={(e) => {
					onText(e.target.value);
				}}
				onKeyDown={(e) => {
					// On a phone, Enter is how you start a new line.
					if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
				}}
			/>
			{a.busy ? (
				<button type="button" className="secondary" aria-label="Stop" onClick={a.stop}>
					<FontAwesomeIcon icon={faStop} />
				</button>
			) : (
				<button type="submit" aria-label="Send" disabled={text.trim() === ''}>
					<FontAwesomeIcon icon={faPaperPlane} />
				</button>
			)}
		</form>
	);
}

function Options({
	assistant: a,
	mode,
}: {
	assistant: ReturnType<typeof useAssistant>;
	mode: Mode;
}) {
	return (
		<div className="assistant-options">
			{mode === 'game' && (
				<label className="check small">
					<input
						type="checkbox"
						checked={a.hideSecrets}
						disabled={a.busy}
						onChange={(e) => {
							a.setHideSecrets(e.target.checked);
						}}
					/>
					I’m playing too: keep secrets from Claude
				</label>
			)}
			<Disclosure summary={`Options · about US$${a.spent.toFixed(2)} so far`}>
				<label>
					Model
					<select
						value={a.model}
						disabled={a.busy}
						onChange={(e) => {
							a.setModel(e.target.value);
						}}
					>
						{Object.entries(MODELS).map(([id, m]) => (
							<option key={id} value={id}>
								{m.label}
							</option>
						))}
					</select>
				</label>
				<div className="actions">
					<button
						type="button"
						className="link small"
						disabled={a.busy || a.lines.length === 0}
						onClick={a.startAgain}
					>
						New conversation
					</button>
					<button
						type="button"
						className="link small"
						disabled={a.busy}
						onClick={() => {
							a.setKey(null);
						}}
					>
						Forget my key
					</button>
				</div>
			</Disclosure>
		</div>
	);
}

function KeyForm({
	onKey,
	lastError,
}: {
	onKey: (key: string) => void;
	lastError: string | undefined;
}) {
	const [key, setKey] = useState('');
	const ok = looksLikeKey(key);
	return (
		<form
			className="assistant-talk stack"
			onSubmit={(e) => {
				e.preventDefault();
				if (ok) onKey(key.trim());
			}}
		>
			{lastError && (
				<p className="error" role="alert">
					{lastError}
				</p>
			)}
			<p>
				Claude can build and fix games with you. It needs a Claude API key, which you pay for as you
				use it.
			</p>
			<ol className="stack">
				<li>
					<a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">
						Create a key
					</a>{' '}
					just for this app.
				</li>
				<li>Set a spending limit there too, so it can’t cost more than you expect.</li>
				<li>Paste the key here.</li>
			</ol>
			<label>
				Claude API key
				<input
					type="password"
					autoComplete="off"
					spellCheck={false}
					value={key}
					placeholder="sk-ant-…"
					onChange={(e) => {
						setKey(e.target.value);
					}}
				/>
			</label>
			<button type="submit" disabled={!ok}>
				Use this key
			</button>
			<p className="muted small">
				The key stays in this browser and is only ever sent to Anthropic. What you ask, along with
				the programme and, in a live game, players’ names and answers, is sent to Claude. Don’t add
				a key on a device other people use.
			</p>
		</form>
	);
}
