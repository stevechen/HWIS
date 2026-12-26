import { describe, expect, it } from 'vite-plus/test';
import type { ScheduleDayRow } from '../../../src/convex/shared/esl_schedule_join';
import {
	buildCopyColumnPayload,
	classWindowForPeriod,
	cloneDefaultClassroomBehaviors,
	cloneDefaultClassroomRewards,
	compareStudentIdNumeric,
	computeBellCurveSuggestions,
	computeRankings,
	computeUnconsumedMissDates,
	DEFAULT_CLASSROOM_BEHAVIORS,
	DEFAULT_CLASSROOM_REWARDS,
	DEFAULT_CLASSROOM_SETTINGS,
	DEFAULT_SHORTCUT_CODES,
	ensureSystemBehaviors,
	evaluateClassTimeStatus,
	formatEslMonthDay,
	GRADE_COLUMNS_BY_SCHEME,
	isChangeCharacterRewardId,
	isDefaultClassroomEntry,
	isSystemBehaviorId,
	normalizeTeacherShortcuts,
	offenseForBehaviorId,
	resolveDoubleTapBehavior,
	resolveLastClassDate,
	resolveNextClassDate,
	resolveSemesterForDate,
	schemeForClassType,
	suggestBehaviorShortcutCode,
	SYSTEM_CHANGE_CHARACTER_REWARD_ID,
	SYSTEM_NO_BOOK_BEHAVIOR_ID,
	SYSTEM_NO_HW_BEHAVIOR_ID,
	validateClassroomBehaviors,
	validateClassroomRewards
} from '../../../src/convex/shared/esl_classroom';

function makeDayRow(
	overrides: Partial<ScheduleDayRow> &
		Pick<ScheduleDayRow, 'classId' | 'date' | 'period' | 'status'>
): ScheduleDayRow {
	return {
		weekday: 'Tuesday',
		type: 'CLIL',
		cohortGrade: 7,
		cause: null,
		badges: [],
		dues: [],
		count: null,
		...overrides
	};
}

describe('ESL classroom pure helpers', () => {
	it('sorts numeric identifiers and formats month/day labels', () => {
		expect(compareStudentIdNumeric('999999', '1000000')).toBeLessThan(0);
		expect(formatEslMonthDay('2026-12-22')).toBe('Dec. 22');
		expect(formatEslMonthDay('2026-05-03')).toBe('May 3');
	});
	it('resolves the nearest semester start, including dates before all semesters', () => {
		const semesters = [
			{ startDate: '2026-02-01', id: 2 },
			{ startDate: '2025-09-01', id: 1 }
		];
		expect(resolveSemesterForDate(semesters, '2026-03-01')).toEqual(semesters[0]);
		expect(resolveSemesterForDate(semesters, '2025-01-01')).toEqual(semesters[1]);
		expect(resolveSemesterForDate([], '2025-01-01')).toBeNull();
	});
	it('computes period windows and class time status', () => {
		const window = classWindowForPeriod(1);
		expect(window).toMatchObject({
			windowStartMin: expect.any(Number),
			windowEndMin: expect.any(Number)
		});
		expect(classWindowForPeriod(-1)).toBeNull();
		const rows: ScheduleDayRow[] = [
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 1, status: 'teaching' }),
			makeDayRow({ classId: 'c', date: '2026-12-23', period: 2, status: 'oral_exam' }),
			makeDayRow({
				classId: 'c',
				date: '2026-12-22',
				period: 3,
				status: 'partial',
				outOfWindow: true
			}),
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 4, status: 'off' }),
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 5, status: 'no_class' }),
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 6, status: 'exam' })
		];
		const first = classWindowForPeriod(1)!;
		// P1 runs 08:10–09:00: prep window starts at 08:00 (480) and grace ends at 09:05 (545).
		expect(first).toEqual({
			startMin: 490,
			endMin: 540,
			windowStartMin: 480,
			windowEndMin: 545
		});
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: 479
			}).status
		).toBe('off_class');
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: 480
			})
		).toMatchObject({ status: 'in_class', activePeriod: 1 });
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: 544
			})
		).toMatchObject({ status: 'in_class', activePeriod: 1 });
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: 545
			}).status
		).toBe('period_ended');
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: first.windowStartMin
			}).status
		).toBe('in_class');
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'c',
				todayDate: '2026-12-22',
				minutesNow: first.windowEndMin
			}).status
		).toBe('period_ended');
		expect(
			evaluateClassTimeStatus({
				rows,
				classId: 'other',
				todayDate: '2026-12-22',
				minutesNow: first.windowStartMin
			}).status
		).toBe('off_class');
	});
	it('maps class types and grade schemes', () => {
		expect(schemeForClassType('CLIL')).toBe('clil');
		expect(schemeForClassType('H10A')).toBe('g10');
		expect(schemeForClassType('H10B')).toBe('g10');
		expect(schemeForClassType('Comm')).toBe('comm');
		expect(schemeForClassType('G9')).toBe('comm');
		expect(GRADE_COLUMNS_BY_SCHEME.clil).toHaveLength(7);
		expect(GRADE_COLUMNS_BY_SCHEME.comm).toHaveLength(4);
		expect(GRADE_COLUMNS_BY_SCHEME.g10).toHaveLength(2);
	});
	it('deduplicates and removes consumed miss dates', () => {
		expect(
			computeUnconsumedMissDates(
				['2026-02-03', '2026-02-01', '2026-02-03'],
				new Set(['2026-02-03'])
			)
		).toEqual(['2026-02-01']);
	});
	it('caps positive and negative rankings at 5 with alphabetical tiebreak and supports custom limit', () => {
		const rows = [
			{ studentId: 's1', name: 'Zoe', netPoints: 5 },
			{ studentId: 's2', name: 'Amy', netPoints: 8 },
			{ studentId: 's3', name: 'Ben', netPoints: 7 },
			{ studentId: 's4', name: 'Cara', netPoints: 7 },
			{ studentId: 's5', name: 'Dan', netPoints: 5 },
			{ studentId: 's6', name: 'Eli', netPoints: 5 },
			{ studentId: 's7', name: 'Zero', netPoints: 0 },
			{ studentId: 'n1', name: 'Zack', netPoints: -3 },
			{ studentId: 'n2', name: 'Mia', netPoints: -5 },
			{ studentId: 'n3', name: 'Liam', netPoints: -4 },
			{ studentId: 'n4', name: 'Noah', netPoints: -4 },
			{ studentId: 'n5', name: 'Aria', netPoints: -3 },
			{ studentId: 'n6', name: 'Eva', netPoints: -3 }
		];
		expect(computeRankings(rows, 'positive').map((x) => `${x.name}:${x.netPoints}`)).toEqual([
			'Amy:8',
			'Ben:7',
			'Cara:7',
			'Dan:5',
			'Eli:5'
		]);
		expect(computeRankings(rows, 'negative').map((x) => `${x.name}:${x.netPoints}`)).toEqual([
			'Mia:-5',
			'Liam:-4',
			'Noah:-4',
			'Aria:-3',
			'Eva:-3'
		]);
		expect(computeRankings(rows, 'positive', 3).map((x) => `${x.name}:${x.netPoints}`)).toEqual([
			'Amy:8',
			'Ben:7',
			'Cara:7'
		]);
		expect(computeRankings(rows, 'positive', 0)).toEqual([]);
	});
	it('handles bell curve small/flat samples, clamping and zero activity exclusion', () => {
		const entries = [
			{ studentId: 'a', rawScore: 50, hasActivity: true },
			{ studentId: 'b', rawScore: 50, hasActivity: true },
			{ studentId: 'c', rawScore: 100, hasActivity: false }
		];
		expect(
			computeBellCurveSuggestions(entries.slice(0, 1), { mean: 80, sd: 5, min: 60, max: 90 })
		).toEqual({ a: 80 });
		expect(
			computeBellCurveSuggestions(entries.slice(0, 2), { mean: 80, sd: 5, min: 60, max: 90 })
		).toEqual({ a: 80, b: 80 });
		expect(
			computeBellCurveSuggestions(entries, {
				mean: 80,
				sd: 5,
				min: 60,
				max: 90,
				excludeZeroActivity: true
			})
		).toEqual({ a: 80, b: 80, c: 80 });
		expect(
			computeBellCurveSuggestions(
				[
					{ studentId: 'a', rawScore: 0, hasActivity: true },
					{ studentId: 'b', rawScore: 100, hasActivity: true }
				],
				{ mean: 80, sd: 50, min: 65, max: 90 }
			)
		).toEqual({ a: 65, b: 90 });
	});
	it('builds copy payload with blank lines and exact counts', () => {
		expect(
			buildCopyColumnPayload(
				[
					{ _id: 'a', schoolStudentId: '1' },
					{ _id: 'b', schoolStudentId: '2' }
				],
				{ a: { quiz: 7 } },
				'quiz'
			)
		).toEqual({ text: '7\n', totalCount: 2, blankCount: 1, firstId: '1', lastId: '2' });
		expect(buildCopyColumnPayload([], {}, 'quiz')).toEqual({
			text: '',
			totalCount: 0,
			blankCount: 0,
			firstId: null,
			lastId: null
		});
	});
	it('recognizes sparse default entries while preserving attendance timestamps and redemptions', () => {
		expect(isDefaultClassroomEntry({})).toBe(true);
		expect(isDefaultClassroomEntry({ att: 'present' })).toBe(false);
		expect(isDefaultClassroomEntry({ lateAt: 1000 })).toBe(false);
		expect(isDefaultClassroomEntry({ redeemed: 15 })).toBe(false);
		expect(DEFAULT_CLASSROOM_SETTINGS.bellCurveWeightM).toBe(0);
		expect(DEFAULT_CLASSROOM_SETTINGS.bellCurveWeightW).toBe(0);
	});
	it('normalizes legacy shortcuts, migrates picker KeyR to KeyP, and drops removed keys', () => {
		const normalized = normalizeTeacherShortcuts({
			plus: 'KeyQ',
			minus: 'KeyE',
			absent: 'KeyA',
			late: 'KeyL',
			present: 'KeyP',
			noBook: 'KeyM',
			noHw: 'KeyW',
			picker: 'KeyR',
			help: 'Slash'
		});
		expect(normalized.redeem).toBe('KeyR');
		expect(normalized.rollCall).toBe('KeyC');
		expect(normalized.selectAll).toBe('KeyA');
		expect(normalized.picker).toBe('KeyP');
		expect('absent' in normalized).toBe(false);
		expect('noBook' in normalized).toBe(false);
		expect(new Set(Object.values(normalized)).size).toBe(
			Object.keys(DEFAULT_SHORTCUT_CODES).length
		);
	});
	it('provides built-in No Book / No HW negative behaviors that cannot be deleted', () => {
		const defaults = cloneDefaultClassroomBehaviors();
		expect(validateClassroomBehaviors(DEFAULT_CLASSROOM_BEHAVIORS)).toBeNull();
		expect(isSystemBehaviorId(SYSTEM_NO_BOOK_BEHAVIOR_ID)).toBe(true);
		expect(isSystemBehaviorId(SYSTEM_NO_HW_BEHAVIOR_ID)).toBe(true);
		expect(offenseForBehaviorId(SYSTEM_NO_BOOK_BEHAVIOR_ID)).toBe('noBook');
		expect(offenseForBehaviorId(SYSTEM_NO_HW_BEHAVIOR_ID)).toBe('noHw');
		expect(offenseForBehaviorId('neg-chatting')).toBeNull();
		expect(defaults.find((b) => b.id === SYSTEM_NO_BOOK_BEHAVIOR_ID)).toMatchObject({
			polarity: 'negative',
			points: 1,
			shortcutCode: 'KeyM'
		});
		expect(defaults.find((b) => b.id === SYSTEM_NO_HW_BEHAVIOR_ID)).toMatchObject({
			polarity: 'negative',
			points: 1,
			shortcutCode: 'KeyW'
		});
		expect(defaults.some((b) => /phone|device/i.test(b.label))).toBe(false);
		expect(defaults.find((b) => b.id === 'pos-effort')?.shortcutCode).toBe('KeyO');
		expect(defaults.find((b) => b.id === 'neg-off-task')?.shortcutCode).toBe('KeyO');

		// Legacy custom list gets system presets appended with collision-free shortcuts
		const legacy = ensureSystemBehaviors([
			{
				id: 'neg-custom',
				polarity: 'negative',
				label: 'Custom',
				points: 1,
				shortcutCode: 'KeyM'
			}
		]);
		expect(legacy.some((b) => b.id === SYSTEM_NO_BOOK_BEHAVIOR_ID)).toBe(true);
		expect(legacy.some((b) => b.id === SYSTEM_NO_HW_BEHAVIOR_ID)).toBe(true);
		expect(validateClassroomBehaviors(legacy)).toBeNull();

		// Removing a system behavior is rejected
		expect(
			validateClassroomBehaviors(defaults.filter((b) => b.id !== SYSTEM_NO_BOOK_BEHAVIOR_ID))
		).toMatch(/No Book/i);
	});
	it('provides default rewards and validates reward configurations', () => {
		expect(validateClassroomRewards(DEFAULT_CLASSROOM_REWARDS)).toBeNull();
		expect(cloneDefaultClassroomRewards().map((r) => [r.label, r.points])).toEqual([
			['Play a song', 15],
			['Eat snack', 30],
			['Change seats', 45],
			['Change character', 15]
		]);
		expect(isChangeCharacterRewardId(SYSTEM_CHANGE_CHARACTER_REWARD_ID)).toBe(true);
		expect(isChangeCharacterRewardId('rew-song')).toBe(false);
		expect(
			validateClassroomRewards([{ id: 'r1', label: '   ', points: 10, shortcutCode: 'KeyA' }])
		).toMatch(/empty/i);
		expect(
			validateClassroomRewards([{ id: 'r1', label: 'Too big', points: 501, shortcutCode: 'KeyA' }])
		).toMatch(/1 to 500/i);
		expect(
			validateClassroomRewards([{ id: 'r1', label: 'Bad key', points: 10, shortcutCode: 'Space' }])
		).toMatch(/reserved/i);
		expect(
			validateClassroomRewards([
				{ id: 'r1', label: 'One', points: 10, shortcutCode: 'KeyS' },
				{ id: 'r2', label: 'Two', points: 20, shortcutCode: 'KeyS' }
			])
		).toMatch(/duplicated/i);
	});
	it('resolves next active class date strictly after a date', () => {
		const rows: ScheduleDayRow[] = [
			makeDayRow({ classId: 'c', date: '2026-12-21', period: 2, status: 'teaching' }),
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 2, status: 'no_class' }),
			makeDayRow({
				classId: 'c',
				date: '2026-12-23',
				period: 2,
				status: 'partial',
				outOfWindow: true
			}),
			makeDayRow({ classId: 'c', date: '2026-12-24', period: 2, status: 'oral_exam' })
		];
		expect(resolveNextClassDate({ rows, classId: 'c', afterDate: '2026-12-21' })).toBe(
			'2026-12-24'
		);
		expect(resolveNextClassDate({ rows, classId: 'c', afterDate: '2026-12-24' })).toBeNull();
	});
	it('suggests collision-free shortcut codes and validates behavior sets independently per polarity', () => {
		expect(suggestBehaviorShortcutCode('Active participation', new Set())).toBe('KeyA');
		expect(suggestBehaviorShortcutCode('Active', new Set(['KeyA']))).toBe('KeyC');
		expect(suggestBehaviorShortcutCode('Speaking', new Set(['KeyS']))).toBe('KeyP');
		expect(
			suggestBehaviorShortcutCode(
				'!',
				new Set(Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`))
			)
		).toBe('Digit1');

		const base = cloneDefaultClassroomBehaviors();
		expect(
			validateClassroomBehaviors([
				...base,
				{
					id: 'pos-dup',
					polarity: 'positive',
					label: 'Another A',
					points: 1,
					shortcutCode: 'KeyA'
				}
			])
		).toMatch(/duplicated/i);
		expect(
			validateClassroomBehaviors([
				...ensureSystemBehaviors([]),
				{
					id: 'pos-reserved',
					polarity: 'positive',
					label: 'Space jump',
					points: 1,
					shortcutCode: 'Space'
				}
			])
		).toMatch(/reserved/i);
		expect(
			validateClassroomBehaviors([
				...ensureSystemBehaviors([]),
				{
					id: 'pos-pts',
					polarity: 'positive',
					label: 'Too big',
					points: 11,
					shortcutCode: 'KeyZ'
				}
			])
		).toMatch(/1 to 10/i);
		expect(
			validateClassroomBehaviors([
				...ensureSystemBehaviors([]),
				{ id: 'pos-empty', polarity: 'positive', label: '   ', points: 1, shortcutCode: 'KeyZ' }
			])
		).toMatch(/empty/i);
		expect(
			validateClassroomBehaviors([
				...ensureSystemBehaviors([]),
				...Array.from({ length: 13 }, (_, i) => ({
					id: `pos-${i}`,
					polarity: 'positive' as const,
					label: `P${i}`,
					points: 1,
					shortcutCode: `Key${String.fromCharCode(65 + i)}`
				}))
			])
		).toMatch(/at most 12/i);
	});
	it('resolves last class date from schedule, skipping holidays and falling back to recorded or today', () => {
		const rows: ScheduleDayRow[] = [
			makeDayRow({ classId: 'c', date: '2026-12-21', period: 2, status: 'teaching' }),
			makeDayRow({ classId: 'c', date: '2026-12-22', period: 1, status: 'off' }),
			makeDayRow({ classId: 'c', date: '2026-12-23', period: 2, status: 'teaching' })
		];
		// Before Wed 12/23 P2 prep window (09:00 = 540): resolves to Mon 12/21
		expect(
			resolveLastClassDate({
				rows,
				classId: 'c',
				todayDate: '2026-12-23',
				minutesNow: 539
			})
		).toEqual({ date: '2026-12-21', source: 'schedule', isToday: false });
		// During/after Wed 12/23 P2 prep window (09:00 = 540): resolves to today
		expect(
			resolveLastClassDate({
				rows,
				classId: 'c',
				todayDate: '2026-12-23',
				minutesNow: 650
			})
		).toEqual({ date: '2026-12-23', source: 'schedule', isToday: true });
		// Off-day (Thu 12/24): resolves to Wed 12/23
		expect(
			resolveLastClassDate({
				rows,
				classId: 'c',
				todayDate: '2026-12-24',
				minutesNow: 700
			})
		).toEqual({ date: '2026-12-23', source: 'schedule', isToday: false });
		// No schedule rows: falls back to recorded date, then today
		expect(
			resolveLastClassDate({
				rows: [],
				classId: 'c',
				todayDate: '2026-12-24',
				minutesNow: 700,
				recordedDates: ['2026-12-20', '2026-12-22', '2026-12-25']
			})
		).toEqual({ date: '2026-12-22', source: 'recorded', isToday: false });
		expect(
			resolveLastClassDate({
				rows: [],
				classId: 'c',
				todayDate: '2026-12-24',
				minutesNow: 700,
				recordedDates: []
			})
		).toEqual({ date: '2026-12-24', source: 'today', isToday: true });
	});

	it('resolves double-tap behavior defaulting to pos-active with safe fallbacks', () => {
		const defaults = cloneDefaultClassroomBehaviors();
		expect(resolveDoubleTapBehavior(defaults)?.id).toBe('pos-active');
		expect(resolveDoubleTapBehavior(defaults, null)?.id).toBe('pos-active');
		expect(resolveDoubleTapBehavior(defaults, 'pos-great')?.id).toBe('pos-great');
		expect(resolveDoubleTapBehavior(defaults, 'neg-chatting')?.id).toBe('neg-chatting');
		expect(resolveDoubleTapBehavior(defaults, 'missing-id')?.id).toBe('pos-active');
		const withoutDefault = defaults.filter((preset) => preset.id !== 'pos-active');
		expect(resolveDoubleTapBehavior(withoutDefault, 'missing-id')?.id).toBe(withoutDefault[0].id);
		expect(resolveDoubleTapBehavior([])).toBeNull();
	});
});
