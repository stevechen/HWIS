import { describe, it, expect } from 'vite-plus/test';
import { renderSafeNoteMarkdown } from '$lib/esl/note-markdown';

describe('renderSafeNoteMarkdown', () => {
	it('returns empty string for blank input', () => {
		expect(renderSafeNoteMarkdown('   \n\t ')).toBe('');
	});

	it('renders standard markdown formatting safely', () => {
		const html = renderSafeNoteMarkdown('**Bold** and *italic* with [link](https://example.com)');
		expect(html).toContain('<strong>Bold</strong>');
		expect(html).toContain('<em>italic</em>');
		expect(html).toContain('href="https://example.com"');
		expect(html).toContain('rel="noopener noreferrer"');
	});

	it('escapes raw HTML tags and script payloads', () => {
		const html = renderSafeNoteMarkdown('<script>alert(1)</script><img src=x onerror=alert(2)>');
		expect(html).not.toContain('<script>');
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;script&gt;');
		expect(html).toContain('&lt;img');
	});

	it('strips javascript: and data: link schemes', () => {
		const html = renderSafeNoteMarkdown('[click](javascript:alert(1)) [d](data:text/html,hi)');
		expect(html).not.toContain('javascript:');
		expect(html).not.toContain('data:text/html');
		expect(html).not.toContain('<a ');
		expect(html).toContain('click');
	});
});
