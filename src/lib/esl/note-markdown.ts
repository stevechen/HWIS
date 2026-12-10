import { Marked, type RendererObject, type Tokens } from 'marked';

function escapeHtml(raw: string): string {
	return raw
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function isSafeHref(href: string | null | undefined): href is string {
	if (!href) return false;
	const normalized = href.trim().toLowerCase();
	return (
		normalized.startsWith('https://') ||
		normalized.startsWith('http://') ||
		normalized.startsWith('mailto:')
	);
}

const safeRenderer: RendererObject = {
	html({ text }: Tokens.HTML | Tokens.Tag) {
		return escapeHtml(text);
	},
	link({ href, title, tokens }: Tokens.Link) {
		const label = this.parser.parseInline(tokens);
		if (!isSafeHref(href)) {
			return label;
		}
		const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
		return `<a href="${escapeHtml(href.trim())}"${titleAttr} target="_blank" rel="noopener noreferrer">${label}</a>`;
	},
	image({ text }: Tokens.Image) {
		return escapeHtml(text ?? '');
	}
};

const safeMarked = new Marked({
	async: false,
	renderer: safeRenderer
});

/**
 * Render lesson-note Markdown into sanitized HTML safe for `{@html ...}`.
 *
 * Raw HTML tags are escaped as literal text, images are degraded to escaped alt
 * text, and links are restricted to `http:`, `https:`, and `mailto:` schemes so
 * untrusted note content cannot inject scripts or event handlers.
 */
export function renderSafeNoteMarkdown(text: string): string {
	if (!text.trim()) return '';
	return safeMarked.parse(text) as string;
}
