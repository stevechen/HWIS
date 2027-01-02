import { v } from 'convex/values';
import { publicMutation } from '../functions';
import type { Id } from '../_generated/dataModel';
import { weekStartOf, TAIWAN_OFFSET_MS } from '../shared/evaluation_week';
import { recomputeWeekSnapshot } from '../weekly_report_snapshots';

// Weekly Reports Test Data Generator
// Creates realistic 5 weeks of evaluation data for testing

export const createWeeklyReportTestData = publicMutation({
	args: { tag: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const isProd = process.env.CONVEX_DEPLOYMENT?.startsWith('prod:') ?? false;
		if (isProd) throw new Error('Not available in production');

		const tag = args.tag || 'weekly-reports-test';
		const semesterId = '2024-H2';

		// Helper function to generate unique identifiers
		function generateWeeklyTestIdentifier(suffix: string): string {
			const timestamp = Date.now().toString(36);
			const random = Math.random().toString(36).substring(2, 8);
			return `weekly-test-${timestamp}-${random}-${suffix}`;
		}

		// Week definitions (5 consecutive recent weeks, relative to now)
		const msPerDay = 24 * 60 * 60 * 1000;
		// The list only shows completed weeks (ADR-0022), so seed five weeks
		// ending with the last completed one: Monday 00:00 Taipei of the current
		// week minus one week.
		const currentWeekStart = weekStartOf(Date.now());
		const lastCompletedWeekStart = currentWeekStart - 7 * msPerDay;

		const intensityPattern = ['light', 'moderate', 'heavy', 'moderate', 'light'] as const;
		const evaluationCounts = [12, 18, 25, 20, 15];
		const studentCounts = [3, 4, 5, 4, 3];

		const weeks = Array.from({ length: 5 }, (_, index) => {
			const weekStart = lastCompletedWeekStart - index * 7 * msPerDay;
			const friday = weekStart + 4 * msPerDay;
			const start = new Date(weekStart + TAIWAN_OFFSET_MS).toISOString().slice(0, 10);
			const end = new Date(friday + TAIWAN_OFFSET_MS).toISOString().slice(0, 10);

			return {
				weekNumber: index + 1,
				weekStart,
				start,
				end,
				friday,
				intensity: intensityPattern[index],
				evaluationCount: evaluationCounts[index],
				studentCount: studentCounts[index]
			};
		});

		// Create 3 teachers with different evaluation patterns
		const teachers = [
			{
				authId: generateWeeklyTestIdentifier('teacher-academic'),
				name: 'Test Teacher Academic',
				focus: ['Academic', 'Creativity'],
				typicalPoints: [2, 3] // Higher points for academic work
			},
			{
				authId: generateWeeklyTestIdentifier('teacher-activity'),
				name: 'Test Teacher Activity',
				focus: ['Activity', 'Service'],
				typicalPoints: [1, 2] // Moderate points for activities
			},
			{
				authId: generateWeeklyTestIdentifier('teacher-service'),
				name: 'Test Teacher Service',
				focus: ['Service', 'Other Issues'],
				typicalPoints: [1, 2, -1] // Mix of positive and corrective points
			}
		];

		// Create teacher records
		const teacherIds: string[] = [];
		for (const teacher of teachers) {
			const teacherId = await ctx.db.insert('users', {
				authId: teacher.authId,
				role: 'teacher',
				status: 'active',
				e2eTag: tag
			});
			teacherIds.push(teacherId);
		}

		// Create students with realistic distribution
		const students = [
			{
				grade: 9,
				englishName: 'Alice Chen',
				chineseName: '陳愛麗',
				studentId: generateWeeklyTestIdentifier('STU-9A')
			},
			{
				grade: 9,
				englishName: 'Bob Wang',
				chineseName: '王小明',
				studentId: generateWeeklyTestIdentifier('STU-9B')
			},
			{
				grade: 10,
				englishName: 'Charlie Liu',
				chineseName: '劉小華',
				studentId: generateWeeklyTestIdentifier('STU-10A')
			},
			{
				grade: 10,
				englishName: 'Diana Zhang',
				chineseName: '張小美',
				studentId: generateWeeklyTestIdentifier('STU-10B')
			},
			{
				grade: 11,
				englishName: 'Edward Lin',
				chineseName: '林小傑',
				studentId: generateWeeklyTestIdentifier('STU-11A')
			}
		];

		// Create classes for test students
		const classIds: Record<number, Id<'classes'>> = {};
		for (const grade of [9, 10, 11]) {
			const classId = await ctx.db.insert('classes', {
				grade,
				class: '1'
			});
			classIds[grade] = classId;
		}

		// Create student records
		const studentIds: string[] = [];
		for (const student of students) {
			const studentId = await ctx.db.insert('students', {
				englishName: student.englishName,
				chineseName: student.chineseName,
				studentId: student.studentId,
				classId: classIds[student.grade],
				status: 'Enrolled',
				e2eTag: tag
			});
			studentIds.push(studentId);
		}

		// Use existing categories (avoid creation conflicts)
		const categoryMap = new Map();
		const existingCategories = await ctx.db.query('point_categories').collect();

		for (const existing of existingCategories) {
			categoryMap.set(existing.name, existing._id);
		}

		const categories = [
			{ name: 'Creativity' },
			{ name: 'Activity' },
			{ name: 'Service' },
			{ name: 'Academic' },
			{ name: "Parents' Day" },
			{ name: 'Other Issues' }
		];

		const categoryIds: string[] = [];
		for (const category of categories) {
			const categoryId =
				categoryMap.get(category.name) ||
				(await ctx.db.insert('point_categories', {
					name: category.name,
					e2eTag: tag
				}));
			categoryIds.push(categoryId);
		}

		// Generate evaluations for each week
		const createdEvaluations: {
			id: string;
			week: number;
			friday: number;
			studentId: string;
			teacherId: string;
			categoryId: string;
			categoryName: string;
			value: number;
			timestamp: number;
		}[] = [];

		for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
			const week = weeks[weekIndex];

			// Determine which students are active this week
			const activeStudents = studentIds.slice(0, week.studentCount);

			// Generate evaluations with teacher-specific patterns
			let evaluationIndex = 0;

			while (evaluationIndex < week.evaluationCount) {
				// Select student (rotate through active students)
				const studentIndex = evaluationIndex % activeStudents.length;
				const studentId = activeStudents[studentIndex] as Id<'students'>;

				// Select teacher (rotate to distribute evaluations)
				const teacherIndex = Math.floor(evaluationIndex / 3) % teachers.length;
				const teacher = teachers[teacherIndex];
				const teacherId = teacherIds[teacherIndex] as Id<'users'>;

				// Select category based on teacher focus
				const categoryIndex = teacherIndex % teacher.focus.length;
				const categoryName = teacher.focus[categoryIndex];

				// Get category ID
				const categoryId =
					categoryMap.get(categoryName) ||
					categoryIds[categories.findIndex((c) => c.name === categoryName)];
				if (!categoryId) continue; // Skip if category not found

				const category = categories.find((c) => c.name === categoryName);
				if (!category) continue; // Skip if category not found

				// Generate point value (realistic distribution)
				let pointValue: number;
				const rand = Math.random();
				if (rand < 0.7) {
					// 70% positive (1-2 points)
					pointValue =
						teacher.typicalPoints[Math.floor(Math.random() * teacher.typicalPoints.length)];
				} else if (rand < 0.9) {
					// 20% high positive (3 points)
					pointValue = 3;
				} else {
					// 10% negative (-1 to -2 points)
					pointValue = Math.random() < 0.5 ? -1 : -2;
				}

				// Spread the evaluation across the working week (Monday 06:00 through
				// Friday) in absolute Taipei-week terms, never host-local parsing.
				const timestamp = week.weekStart + 6 * 60 * 60 * 1000 + Math.random() * (4 * msPerDay);

				// Create evaluation
				const evaluationId = await ctx.db.insert('evaluations', {
					studentId,
					teacherId,
					value: pointValue,
					categoryId: categoryId as Id<'point_categories'>,
					details: `${teacher.name} evaluation for ${category.name}`,
					timestamp,
					semesterId,
					e2eTag: tag
				});

				createdEvaluations.push({
					id: evaluationId,
					week: week.weekNumber,
					friday: week.friday,
					studentId,
					teacherId,
					categoryId: categoryId,
					categoryName,
					value: pointValue,
					timestamp
				});

				evaluationIndex++;
			}
		}

		// Direct inserts bypass the evaluation write seam, so materialize the
		// weekly counts for the seeded weeks explicitly.
		for (const week of weeks) {
			await recomputeWeekSnapshot(ctx, week.weekStart);
		}

		return {
			success: true,
			tag,
			weeks: weeks.length,
			teachers: teacherIds.length,
			students: studentIds.length,
			evaluations: createdEvaluations.length,
			summary: weeks.map((w) => ({
				weekNumber: w.weekNumber,
				fridayDate: w.friday,
				start: w.start,
				end: w.end,
				intensity: w.intensity,
				evaluations: w.evaluationCount,
				students: w.studentCount
			}))
		};
	}
});
