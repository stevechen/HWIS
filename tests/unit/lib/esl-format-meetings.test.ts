import { describe, it, expect } from 'vite-plus/test';
import { formatReadableMeetingsSummary } from '$lib/esl/format-meetings';

describe('formatReadableMeetingsSummary', () => {
	it('converts compact day/period strings into readable meeting chips', () => {
		expect(formatReadableMeetingsSummary('Mon/6 Wed/2 Fri/4')).toBe('Mon P6 · Wed P2 · Fri P4');
	});

	it('handles empty and nullish inputs gracefully', () => {
		expect(formatReadableMeetingsSummary('')).toBe('');
		expect(formatReadableMeetingsSummary('   ')).toBe('');
		expect(formatReadableMeetingsSummary(null)).toBe('');
		expect(formatReadableMeetingsSummary(undefined)).toBe('');
	});

	it('returns unmatched strings unchanged', () => {
		expect(formatReadableMeetingsSummary('Custom Schedule')).toBe('Custom Schedule');
	});
});
