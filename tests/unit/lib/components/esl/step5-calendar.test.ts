import { describe, expect, it } from 'vite-plus/test';
import {
	STEP5_TOGGLEABLE_LAYERS,
	blockBandsForSemester,
	blockSegmentsForWeek,
	dayMonthBoundary,
	eventCategory,
	formatCalendarDayLabel,
	layoutWeekBars,
	monthSegmentsForWeek
} from '$lib/components/esl/wizard/step5-calendar';
import { buildPreviewWeeks } from '$lib/components/esl/wizard/wizard-dates';
import type { PreviewRow } from '$lib/components/esl/wizard/wizard-save';

function makeRow(
	overrides: Partial<PreviewRow> & Pick<PreviewRow, 'key' | 'title' | 'date'>
): PreviewRow {
	return {
		type: 'reminder',
		target: 'all',
		source: 'step4',
		editable: true,
		...overrides
	};
}

describe('step5-calendar helpers', () => {
	it('omits exams and off days from toggleable layers', () => {
		const ids = STEP5_TOGGLEABLE_LAYERS.map((layer) => layer.id);
		expect(ids).toEqual(['quiz', 'due', 'school', 'mock', 'custom']);
	});

	it('classifies preview rows into categories', () => {
		expect(
			eventCategory(
				makeRow({ key: 'step3:exams:Exam 1', type: 'exam', title: 'Exam 1', date: '2026-10-05' })
			)
		).toBe('exam');
		expect(
			eventCategory(
				makeRow({ key: 'step2:offDays:0', type: 'no_school', title: 'Holiday', date: '2026-10-09' })
			)
		).toBe('off');
		expect(
			eventCategory(
				makeRow({
					key: 'step4:ranges:q1',
					type: 'reminder',
					reminderKind: 'quiz',
					title: 'Quiz 1',
					date: '2026-09-14'
				})
			)
		).toBe('quiz');
		expect(
			eventCategory(
				makeRow({
					key: 'step4:ranges:pd1',
					type: 'reminder',
					reminderKind: 'passport',
					title: 'Passport Due 1',
					date: '2026-09-14'
				})
			)
		).toBe('due');
		expect(
			eventCategory(
				makeRow({
					key: 'step4:pairs:mock1',
					type: 'g9_mock',
					title: 'G9 Mock 1',
					date: '2026-10-12'
				})
			)
		).toBe('mock');
		expect(
			eventCategory(
				makeRow({
					key: 'custom:custom-1',
					customId: 'custom-1',
					type: 'no_class',
					title: 'Event',
					date: '2026-10-15'
				})
			)
		).toBe('custom');
	});

	it('packs spanning bars into non-overlapping lanes with exams first and continuation flags', () => {
		const weeks = buildPreviewWeeks('2026-10-05', '2026-10-16', [], []);
		const week1 = weeks[0]!;
		const events: PreviewRow[] = [
			makeRow({
				key: 'step4:ranges:q2',
				type: 'reminder',
				reminderKind: 'quiz',
				title: 'Quiz 2',
				date: '2026-10-02',
				endDate: '2026-10-06'
			}),
			makeRow({
				key: 'step3:exams:Exam 1',
				type: 'exam',
				title: 'Exam 1',
				date: '2026-10-07',
				endDate: '2026-10-08'
			}),
			makeRow({
				key: 'custom:banner-1',
				customId: 'banner-1',
				type: 'reminder',
				reminderKind: 'task',
				title: 'Book Fair',
				date: '2026-10-05',
				endDate: '2026-10-13'
			})
		];

		const layout = layoutWeekBars(week1, events);
		expect(layout.laneCount).toBe(2);

		const examBar = layout.bars.find((b) => b.event.key === 'step3:exams:Exam 1');
		const quizBar = layout.bars.find((b) => b.event.key === 'step4:ranges:q2');
		const bannerBar = layout.bars.find((b) => b.event.key === 'custom:banner-1');

		expect(examBar).toMatchObject({
			colStart: 3,
			colSpan: 2,
			lane: 0,
			continuesLeft: false,
			continuesRight: false
		});
		// Quiz 2 (Mon–Tue) and Exam 1 (Wed–Thu) do not overlap, so they share lane 0.
		expect(quizBar).toMatchObject({
			colStart: 1,
			colSpan: 2,
			lane: 0,
			continuesLeft: true,
			continuesRight: false
		});
		expect(bannerBar).toMatchObject({
			colStart: 1,
			colSpan: 5,
			lane: 1,
			continuesLeft: false,
			continuesRight: true
		});
	});

	it('splits block-bordering weeks into proportional duo-colored segments', () => {
		const exams = [
			{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] }, // Mon–Tue
			{ label: 'Exam 2' as const, dates: ['2026-11-03', '2026-11-04'] }, // Tue–Wed
			{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] } // Mon–Wed
		];
		const bands = blockBandsForSemester('2026-08-31', '2027-01-22', exams);
		const weeks = buildPreviewWeeks('2026-08-31', '2027-01-22', [], exams);

		// Week 1 (Aug 31–Sep 4): entirely Block 1 (5 days)
		const week1Segs = blockSegmentsForWeek(weeks[0]!, bands);
		expect(week1Segs.map((s) => ({ key: s.band.key, days: s.days }))).toEqual([
			{ key: 'block-1', days: 5 }
		]);

		// Exam 1 week (Oct 5–9): Mon–Tue = Block 1 (2d), Wed–Fri = Block 2 (3d)
		const exam1Week = weeks.find((w) => w.monday === '2026-10-05')!;
		expect(
			blockSegmentsForWeek(exam1Week, bands).map((s) => ({ key: s.band.key, days: s.days }))
		).toEqual([
			{ key: 'block-1', days: 2 },
			{ key: 'block-2', days: 3 }
		]);

		// Exam 2 week (Nov 2–6): Mon–Wed = Block 2 (3d), Thu–Fri = Block 3 (2d)
		const exam2Week = weeks.find((w) => w.monday === '2026-11-02')!;
		expect(
			blockSegmentsForWeek(exam2Week, bands).map((s) => ({ key: s.band.key, days: s.days }))
		).toEqual([
			{ key: 'block-2', days: 3 },
			{ key: 'block-3', days: 2 }
		]);

		// Final week (Jan 18–22): Mon–Wed = Block 3 (3d), Thu–Fri = After Final (2d)
		const finalWeek = weeks.find((w) => w.monday === '2027-01-18')!;
		expect(
			blockSegmentsForWeek(finalWeek, bands).map((s) => ({ key: s.band.key, days: s.days }))
		).toEqual([
			{ key: 'block-3', days: 3 },
			{ key: 'after-final', days: 2 }
		]);
	});

	it('marks stair-step month divider edges across mid-week month transitions', () => {
		// Sep 2026 ends Wed Sep 30; Oct 2026 starts Thu Oct 1.
		// Week 0: Sep 21–25 | Week 1: Sep 28–30, Oct 1–2 | Week 2: Oct 5–9
		const weeks = buildPreviewWeeks('2026-09-21', '2026-10-09', [], []);

		// Week 0: Thu Sep 24 & Fri Sep 25 sit directly above Oct 1 & Oct 2 -> bottom edge only
		expect(dayMonthBoundary(weeks, 0, 2)).toEqual({ right: false, bottom: false });
		expect(dayMonthBoundary(weeks, 0, 3)).toEqual({ right: false, bottom: true });
		expect(dayMonthBoundary(weeks, 0, 4)).toEqual({ right: false, bottom: true });

		// Week 1 (straddle week):
		// Mon–Tue (Sep 28–29): bottom edge only
		// Wed (Sep 30): BOTH right edge (before Thu Oct 1) AND bottom edge (above Wed Oct 7)
		// Thu–Fri (Oct 1–2): neither edge (Oct 8–9 below are same month)
		expect(dayMonthBoundary(weeks, 1, 0)).toEqual({ right: false, bottom: true });
		expect(dayMonthBoundary(weeks, 1, 1)).toEqual({ right: false, bottom: true });
		expect(dayMonthBoundary(weeks, 1, 2)).toEqual({ right: true, bottom: true });
		expect(dayMonthBoundary(weeks, 1, 3)).toEqual({ right: false, bottom: false });
		expect(dayMonthBoundary(weeks, 1, 4)).toEqual({ right: false, bottom: false });

		// Last row: no bottom boundary
		expect(dayMonthBoundary(weeks, 2, 0)).toEqual({ right: false, bottom: false });
	});

	it('formats the 1st of each month as "Month 1" and other days as bare numbers', () => {
		expect(formatCalendarDayLabel('2026-09-01')).toBe('Sep 1');
		expect(formatCalendarDayLabel('2026-10-01')).toBe('Oct 1');
		expect(formatCalendarDayLabel('2027-03-01')).toBe('Mar 1');
		expect(formatCalendarDayLabel('2027-06-01')).toBe('Jun 1');
		expect(formatCalendarDayLabel('2027-07-01')).toBe('Jul 1');
		expect(formatCalendarDayLabel('2026-09-02')).toBe('2');
		expect(formatCalendarDayLabel('2026-09-30')).toBe('30');
	});

	it('splits straddle weeks into proportional month segments for the month column', () => {
		const weeks = buildPreviewWeeks('2026-09-21', '2026-10-09', [], []);
		// Week 0 (Sep 21–25): 5d SEP
		expect(monthSegmentsForWeek(weeks[0]!).map((s) => ({ label: s.label, days: s.days }))).toEqual([
			{ label: 'SEP', days: 5 }
		]);
		// Week 1 (Sep 28–30, Oct 1–2): 3d SEP + 2d OCT
		expect(monthSegmentsForWeek(weeks[1]!).map((s) => ({ label: s.label, days: s.days }))).toEqual([
			{ label: 'SEP', days: 3 },
			{ label: 'OCT', days: 2 }
		]);
		// Week 2 (Oct 5–9): 5d OCT
		expect(monthSegmentsForWeek(weeks[2]!).map((s) => ({ label: s.label, days: s.days }))).toEqual([
			{ label: 'OCT', days: 5 }
		]);
	});
});
