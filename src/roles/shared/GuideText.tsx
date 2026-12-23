/** A guide's plain text, a paragraph per blank-line-separated block. */
export function GuideText({ text }: { text: string }) {
	return (
		<div className="guide">
			{text
				.split(/\n\s*\n/)
				.filter((p) => p.trim() !== '')
				.map((p, i) => (
					// Paragraphs are positional; they have no other identity.
					<p key={i}>{p}</p>
				))}
		</div>
	);
}
