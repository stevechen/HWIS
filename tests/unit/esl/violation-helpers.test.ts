import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
	BUILT_IN_VIOLATION_PRESETS,
	MAX_CUSTOM_VIOLATION_PRESETS,
	buildNoBookReason,
	buildNoHwReason,
	chunkSlipsIntoPages,
	computeViolationSequenceNumbers,
	detectScheduledPeriodForDate,
	encodeScheduledSlotKey,
	extractScheduledClassSlots,
	formatScheduledSlotLabel,
	formatSlipDate,
	formatSlipMissedDates,
	formatViolationReasonLabel,
	parseScheduledSlotKey,
	partitionScheduledClassSlots,
	pickDefaultScheduledSlot,
	resolveViolationReasons,
	toChineseCount,
	validateCustomViolationPresets,
	validateViolationReasons
} from '$convex/shared/esl_violations';
import {
	SIGNATURE_MAX_BYTES,
	clearCachedSignature,
	computeSignatureResizeDimensions,
	loadCachedSignature,
	saveCachedSignature,
	signatureStorageKey,
	validateSignatureFileMeta
} from '$lib/esl/violation-signature';

function makeMemoryStorage() {
	const store = new Map<string, string>();
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => {
			store.set(key, value);
		},
		removeItem: (key: string) => {
			store.delete(key);
		},
		clear: () => {
			store.clear();
		}
	};
}

describe('esl_violations shared helpers', () => {
	it('builds dynamic bilingual M/W reasons using Chinese numerals', () => {
		expect(toChineseCount(3)).toBe('三');
		expect(toChineseCount(12)).toBe('12');
		expect(buildNoBookReason(3)).toEqual({
			code: 'M',
			en: 'Missing materials x 3',
			zh: '三次未帶上課用品'
		});
		expect(buildNoHwReason(3)).toEqual({
			code: 'W',
			en: "Didn't do homework x 3",
			zh: '三次未寫作業'
		});
		expect(buildNoBookReason(2)).toEqual({
			code: 'M',
			en: 'Missing materials x 2',
			zh: '二次未帶上課用品'
		});
		expect(BUILT_IN_VIOLATION_PRESETS.every((p) => p.code === undefined)).toBe(true);
		expect(BUILT_IN_VIOLATION_PRESETS.map((p) => p.en)).toEqual([
			'Sleep in class',
			'Absentminded',
			'Class Disturbance',
			'Littering',
			'Late for class',
			'Vandalism'
		]);
	});

	it('falls back cleanly for legacy violation records without stored reasons', () => {
		expect(
			resolveViolationReasons({
				trigger: 'noBook',
				consumedDates: ['2026-12-01', '2026-12-08', '2026-12-15']
			})
		).toEqual([{ code: 'M', en: 'Missing materials x 3', zh: '三次未帶上課用品' }]);

		expect(
			resolveViolationReasons({
				trigger: 'noHw',
				consumedDates: ['2026-12-01', '2026-12-08']
			})
		).toEqual([{ code: 'W', en: "Didn't do homework x 2", zh: '二次未寫作業' }]);

		expect(
			resolveViolationReasons({
				trigger: 'manual',
				consumedDates: [],
				reasons: [{ en: ' Sleep in class ', zh: ' 上課睡覺 ' }]
			})
		).toEqual([{ en: 'Sleep in class', zh: '上課睡覺' }]);
	});

	it('formats labels, dates, missed dates, and detects UTC-safe timetable periods', () => {
		expect(formatViolationReasonLabel({ code: 'L1', en: 'Sleep in class', zh: '上課睡覺' })).toBe(
			'上課睡覺 — Sleep in class'
		);
		expect(
			formatViolationReasonLabel({ code: 'M', en: 'Missing materials x 3', zh: '三次未帶上課用品' })
		).toBe('三次未帶上課用品 — Missing materials x 3');
		expect(formatSlipDate('2026-12-29', 4)).toBe('2026/12/29 P4');
		expect(formatSlipDate('2026-12-29', null)).toBe('2026/12/29');
		expect(formatSlipMissedDates(['2026-12-15', '2026-09-05', '2026-12-29'])).toBe(
			'12/15, 9/5, 12/29'
		);

		const meetings = [
			{ day: 'Tuesday' as const, period: 6 },
			{ day: 'Tuesday' as const, period: 3 },
			{ day: 'Friday' as const, period: 2 }
		];
		// 2026-12-29 is Tuesday
		expect(detectScheduledPeriodForDate(meetings, '2026-12-29')).toBe(3);
		// 2026-12-27 is Sunday
		expect(detectScheduledPeriodForDate(meetings, '2026-12-27')).toBeNull();
		// Invalid calendar date
		expect(detectScheduledPeriodForDate(meetings, '2026-02-30')).toBeNull();
	});

	it('computes chronological sequence numbers ignoring revoked and official rows', () => {
		const seq = computeViolationSequenceNumbers([
			{ _id: 'd1', studentId: 's1', kind: 'point', issuedAt: 100 },
			{ _id: 'd2', studentId: 's1', kind: 'point', issuedAt: 200, revokedAt: 250 },
			{ _id: 'd3', studentId: 's1', kind: 'point', issuedAt: 300 },
			{ _id: 'd4', studentId: 's1', kind: 'official', issuedAt: 400 },
			{ _id: 'd5', studentId: 's2', kind: 'point', issuedAt: 150 }
		]);
		expect(seq.get('d1')).toBe(1);
		expect(seq.get('d2')).toBeUndefined();
		expect(seq.get('d3')).toBe(2);
		expect(seq.get('d4')).toBeUndefined();
		expect(seq.get('d5')).toBe(1);
	});

	it('chunks slips into pages of 4 and validates reasons and custom presets', () => {
		expect(chunkSlipsIntoPages([1, 2, 3, 4, 5])).toEqual([[1, 2, 3, 4], [5]]);
		expect(chunkSlipsIntoPages([])).toEqual([]);

		expect(validateViolationReasons([])).toMatch(/at least one/i);
		expect(validateViolationReasons([{ en: ' ', zh: ' ' }])).toMatch(/English or Chinese/i);
		expect(validateViolationReasons([{ en: 'Using phone' }])).toBeNull();

		expect(validateCustomViolationPresets([{ id: 'c1', en: 'Phone', zh: '滑手機' }])).toBeNull();
		expect(
			validateCustomViolationPresets([
				{ id: 'c1', en: 'A' },
				{ id: 'c1', en: 'B' }
			])
		).toMatch(/Duplicate/i);
		expect(
			validateCustomViolationPresets(
				Array.from({ length: MAX_CUSTOM_VIOLATION_PRESETS + 1 }, (_, idx) => ({
					id: `p-${idx}`,
					en: `Reason ${idx}`
				}))
			)
		).toMatch(/at most/i);
	});

	it('extracts, encodes, partitions, picks defaults, and formats valid scheduled class slots', () => {
		const slots = extractScheduledClassSlots([
			{ date: '2026-12-29', period: 4, weekday: 'Tuesday', status: 'teaching' },
			{ date: '2026-12-29', period: 4, weekday: 'Tuesday', status: 'teaching' },
			{ date: '2026-12-24', period: 2, weekday: 'Thursday', status: 'oral_exam' },
			{
				date: '2026-12-22',
				period: 3,
				weekday: 'Tuesday',
				status: 'partial',
				outOfWindow: false
			},
			{
				date: '2026-12-22',
				period: 1,
				weekday: 'Tuesday',
				status: 'partial',
				outOfWindow: true
			},
			{ date: '2026-12-25', period: 5, weekday: 'Friday', status: 'off' },
			{ date: '2026-12-28', period: 2, weekday: 'Monday', status: 'no_class' },
			{ date: '2026-12-30', period: 6, weekday: 'Wednesday', status: 'exam' },
			{ date: '2026-12-31', period: 7, weekday: 'Thursday', status: 'g9_mock' },
			{ date: '2027-01-05', period: 4, weekday: 'Tuesday', status: 'teaching' }
		]);

		expect(slots).toEqual([
			{ date: '2026-12-22', period: 3, weekday: 'Tuesday' },
			{ date: '2026-12-24', period: 2, weekday: 'Thursday' },
			{ date: '2026-12-29', period: 4, weekday: 'Tuesday' },
			{ date: '2027-01-05', period: 4, weekday: 'Tuesday' }
		]);

		expect(encodeScheduledSlotKey(slots[2])).toBe('2026-12-29|4');
		expect(parseScheduledSlotKey('2026-12-29|4')).toEqual({ date: '2026-12-29', period: 4 });
		expect(parseScheduledSlotKey('bad-key')).toBeNull();
		expect(parseScheduledSlotKey('2026-12-29|9')).toBeNull();

		expect(pickDefaultScheduledSlot(slots, '2026-12-29')).toEqual(slots[2]);
		expect(pickDefaultScheduledSlot(slots, '2026-12-30')).toEqual(slots[2]);
		expect(pickDefaultScheduledSlot(slots, '2026-12-20')).toEqual(slots[0]);
		expect(pickDefaultScheduledSlot([], '2026-12-29')).toBeNull();

		const partitioned = partitionScheduledClassSlots(slots, '2026-12-29');
		expect(partitioned.pastAndToday).toEqual([slots[2], slots[1], slots[0]]);
		expect(partitioned.upcoming).toEqual([slots[3]]);

		expect(formatScheduledSlotLabel(slots[2], '2026-12-29')).toBe('2026/12/29 (Tue) · P4 (Today)');
		expect(formatScheduledSlotLabel(slots[1], '2026-12-29')).toBe('2026/12/24 (Thu) · P2');
	});
});

describe('violation-signature helpers', () => {
	const memoryStorage = makeMemoryStorage();

	beforeEach(() => {
		memoryStorage.clear();
		Object.defineProperty(globalThis, 'window', {
			value: { localStorage: memoryStorage },
			configurable: true,
			writable: true
		});
	});

	it('validates allowed image types and max byte limit', () => {
		expect(validateSignatureFileMeta({ type: 'image/png', size: 1024 })).toEqual({ ok: true });
		expect(validateSignatureFileMeta({ type: 'image/jpeg', size: 1024 })).toEqual({ ok: true });
		expect(validateSignatureFileMeta({ type: 'image/webp', size: 1024 })).toEqual({ ok: true });
		expect(validateSignatureFileMeta({ type: 'image/gif', size: 1024 }).ok).toBe(false);
		expect(validateSignatureFileMeta({ type: 'image/png', size: 0 }).ok).toBe(false);
		expect(validateSignatureFileMeta({ type: 'image/png', size: SIGNATURE_MAX_BYTES + 1 }).ok).toBe(
			false
		);
	});

	it('resizes proportionally within 600x240 without upscaling', () => {
		expect(computeSignatureResizeDimensions(1200, 300)).toEqual({ width: 600, height: 150 });
		expect(computeSignatureResizeDimensions(500, 480)).toEqual({ width: 250, height: 240 });
		expect(computeSignatureResizeDimensions(320, 120)).toEqual({ width: 320, height: 120 });
	});

	it('persists, isolates, and clears cached signatures per user ID', () => {
		expect(signatureStorageKey('u1')).not.toBe(signatureStorageKey('u2'));
		expect(saveCachedSignature('u1', 'data:image/png;base64,AAA')).toEqual({ ok: true });
		expect(loadCachedSignature('u1')).toBe('data:image/png;base64,AAA');
		expect(loadCachedSignature('u2')).toBeNull();

		clearCachedSignature('u1');
		expect(loadCachedSignature('u1')).toBeNull();
	});
});
