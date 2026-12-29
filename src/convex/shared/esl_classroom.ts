import type { EslClassType } from './esl_cohorts';
import type { SeatPlacement } from './esl_seating';
import { ESL_PERIODS } from './esl_timetable';
import type { ScheduleDayRow } from './esl_schedule_join';

export function compareStudentIdNumeric(a: string, b: string) {
	return a.length - b.length || a.localeCompare(b);
}
export function formatEslMonthDay(isoDate: string) {
	const month = Number(isoDate.slice(5, 7));
	const names = [
		'Jan.',
		'Feb.',
		'Mar.',
		'Apr.',
		'May',
		'Jun.',
		'Jul.',
		'Aug.',
		'Sep.',
		'Oct.',
		'Nov.',
		'Dec.'
	];
	return `${names[month - 1] ?? ''} ${Number(isoDate.slice(8, 10))}`.trim();
}
export function resolveSemesterForDate<T extends { startDate: string }>(
	semesters: readonly T[],
	isoDate: string
): T | null {
	const sorted = [...semesters].sort((a, b) => a.startDate.localeCompare(b.startDate));
	const eligible = sorted.filter((s) => s.startDate <= isoDate);
	return eligible[eligible.length - 1] ?? sorted[0] ?? null;
}
export function classWindowForPeriod(period: number) {
	const slot = ESL_PERIODS.find((p) => p.period === period);
	if (!slot) return null;
	const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
	const startMin = toMin(slot.start),
		endMin = toMin(slot.end);
	return { startMin, endMin, windowStartMin: startMin - 10, windowEndMin: endMin + 5 };
}
export function evaluateClassTimeStatus(args: {
	rows: readonly ScheduleDayRow[];
	classId: string;
	todayDate: string;
	minutesNow: number;
}) {
	const todayValid = args.rows
		.filter(
			(r) =>
				r.classId === args.classId &&
				r.date === args.todayDate &&
				(r.status === 'teaching' ||
					r.status === 'oral_exam' ||
					(r.status === 'partial' && !r.outOfWindow))
		)
		.sort((a, b) => a.period - b.period);
	const withWindow = todayValid
		.map((row) => ({ row, window: classWindowForPeriod(row.period) }))
		.filter(
			(
				x
			): x is {
				row: ScheduleDayRow;
				window: NonNullable<ReturnType<typeof classWindowForPeriod>>;
			} => x.window !== null
		);
	const active = withWindow.find(
		({ window }) =>
			args.minutesNow >= window.windowStartMin && args.minutesNow < window.windowEndMin
	);
	const laterToday = withWindow.find(({ window }) => window.windowStartMin > args.minutesNow);
	const futureRow = args.rows
		.filter(
			(r) =>
				r.classId === args.classId &&
				r.date > args.todayDate &&
				(r.status === 'teaching' ||
					r.status === 'oral_exam' ||
					(r.status === 'partial' && !r.outOfWindow))
		)
		.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period)[0];

	if (active) {
		return {
			status: 'in_class' as const,
			activePeriod: active.row.period,
			nextPeriod: laterToday?.row.period ?? futureRow?.period ?? null,
			nextDate: laterToday ? args.todayDate : (futureRow?.date ?? null)
		};
	}
	if (
		args.minutesNow < 17 * 60 &&
		withWindow.some(({ window }) => window.windowEndMin <= args.minutesNow)
	) {
		return {
			status: 'period_ended' as const,
			activePeriod: null,
			nextPeriod: laterToday?.row.period ?? futureRow?.period ?? null,
			nextDate: laterToday ? args.todayDate : (futureRow?.date ?? null)
		};
	}
	return {
		status: 'off_class' as const,
		activePeriod: null,
		nextPeriod: laterToday?.row.period ?? futureRow?.period ?? null,
		nextDate: laterToday ? args.todayDate : (futureRow?.date ?? null)
	};
}
export type GradeScheme = 'clil' | 'comm' | 'g10';

export type DiscreteScoreTone = 'complete' | 'partial' | 'missing';

export interface DiscreteScoreOption {
	readonly value: number;
	readonly label: string;
	readonly description: string;
	readonly shortcutKey: string;
	readonly tone: DiscreteScoreTone;
}

export interface GradeColumnDefinition {
	readonly key: string;
	readonly label: string;
	readonly shortLabel: string;
	readonly isAttitude?: true;
	readonly discreteOptions?: readonly DiscreteScoreOption[];
	readonly bulkFillBlankValue?: number;
}

export const PASSPORT_DISCRETE_OPTIONS = [
	{
		value: 100,
		label: '100',
		description: 'On time, complete',
		shortcutKey: '1',
		tone: 'complete'
	},
	{
		value: 50,
		label: '50',
		description: 'Partially done by deadline',
		shortcutKey: '5',
		tone: 'partial'
	},
	{
		value: 0,
		label: '0',
		description: "Didn't do any by deadline",
		shortcutKey: '0',
		tone: 'missing'
	}
] as const satisfies readonly DiscreteScoreOption[];

export function schemeForClassType(type: EslClassType): GradeScheme {
	return type === 'CLIL' ? 'clil' : type === 'H10A' || type === 'H10B' ? 'g10' : 'comm';
}
export const GRADE_COLUMNS_BY_SCHEME = {
	clil: [
		{ key: 'wb1', label: 'Workbook 1', shortLabel: 'WB1' },
		{ key: 'wb2', label: 'Workbook 2', shortLabel: 'WB2' },
		{ key: 'quiz1', label: 'Quiz 1', shortLabel: 'Q1' },
		{ key: 'quiz2', label: 'Quiz 2', shortLabel: 'Q2' },
		{ key: 'attitude', label: 'Attitude', shortLabel: 'Att.', isAttitude: true },
		{ key: 'speaking', label: 'Speaking', shortLabel: 'Speak' },
		{ key: 'exam', label: 'Exam', shortLabel: 'Exam' }
	],
	comm: [
		{
			key: 'passport',
			label: 'Passport',
			shortLabel: 'Pass',
			discreteOptions: PASSPORT_DISCRETE_OPTIONS,
			bulkFillBlankValue: 100
		},
		{ key: 'recording', label: 'Recording', shortLabel: 'Rec.' },
		{ key: 'attitude', label: 'Attitude', shortLabel: 'Att.', isAttitude: true },
		{ key: 'oral_exam', label: 'Oral Exam', shortLabel: 'Oral' }
	],
	g10: [
		{ key: 'attitude', label: 'Attitude', shortLabel: 'Att.', isAttitude: true },
		{ key: 'oral_exam', label: 'Oral Exam', shortLabel: 'Oral' }
	]
} as const satisfies Record<GradeScheme, readonly GradeColumnDefinition[]>;

export function getGradeColumn(
	scheme: GradeScheme,
	colKey: string
): GradeColumnDefinition | undefined {
	return GRADE_COLUMNS_BY_SCHEME[scheme].find((col) => col.key === colKey);
}

export function isAllowedScoreForColumn(col: GradeColumnDefinition, value: number): boolean {
	if (!Number.isFinite(value) || value < 0 || value > 100) {
		return false;
	}
	if (col.discreteOptions) {
		return col.discreteOptions.some((option) => option.value === value);
	}
	return true;
}

export function formatAllowedValuesError(col: GradeColumnDefinition): string {
	if (col.discreteOptions) {
		const values = col.discreteOptions.map((option) => option.value).join(', ');
		return `${col.label} score must be one of ${values}.`;
	}
	return 'Grade score must be between 0 and 100.';
}
export function computeUnconsumedMissDates(
	missDates: readonly string[],
	consumedDates: ReadonlySet<string>
) {
	return [...new Set(missDates)].filter((d) => !consumedDates.has(d)).sort();
}
export function computeRankings<T extends { studentId: string; name: string; netPoints: number }>(
	entries: readonly T[],
	direction: 'positive' | 'negative',
	limit = 5
): T[] {
	if (limit <= 0) return [];
	return entries
		.filter((e) => (direction === 'positive' ? e.netPoints > 0 : e.netPoints < 0))
		.sort((a, b) => {
			const diff = direction === 'positive' ? b.netPoints - a.netPoints : a.netPoints - b.netPoints;
			if (diff !== 0) return diff;
			return a.name.localeCompare(b.name) || a.studentId.localeCompare(b.studentId);
		})
		.slice(0, limit);
}
export function computeBellCurveSuggestions(
	entries: readonly { studentId: string; rawScore: number; hasActivity: boolean }[],
	config: { mean: number; sd: number; min: number; max: number; excludeZeroActivity?: boolean }
) {
	const eligible = entries.filter((e) => !config.excludeZeroActivity || e.hasActivity);
	const mean = eligible.length
		? eligible.reduce((s, e) => s + e.rawScore, 0) / eligible.length
		: config.mean;
	const variance =
		eligible.length > 1
			? eligible.reduce((s, e) => s + (e.rawScore - mean) ** 2, 0) / eligible.length
			: 0;
	const sd = Math.sqrt(variance);
	return Object.fromEntries(
		entries.map((e) => [
			e.studentId,
			Math.round(
				Math.max(
					config.min,
					Math.min(
						config.max,
						eligible.length < 2 || sd === 0
							? config.mean
							: config.mean + ((e.rawScore - mean) / sd) * config.sd
					)
				)
			)
		])
	);
}
export function buildCopyColumnPayload(
	activeStudentsSortedById: readonly { _id: string; schoolStudentId: string }[],
	scoresByStudentId: Readonly<Record<string, Readonly<Record<string, number | undefined>>>>,
	colKey: string
) {
	const values = activeStudentsSortedById.map((s) => scoresByStudentId[s._id]?.[colKey]);
	return {
		text: values.map((v) => (v === undefined ? '' : String(v))).join('\n'),
		totalCount: values.length,
		blankCount: values.filter((v) => v === undefined).length,
		firstId: activeStudentsSortedById[0]?.schoolStudentId ?? null,
		lastId: activeStudentsSortedById[activeStudentsSortedById.length - 1]?.schoolStudentId ?? null
	};
}
export type ClassroomAttendance = 'present' | 'absent' | 'late' | 'excused_late';
export type ClassroomViewMode = '3d' | 'grid';
export const DEFAULT_CLASSROOM_VIEW_MODE: ClassroomViewMode = '3d';

export const SYSTEM_CHANGE_CHARACTER_REWARD_ID = 'rew-character';
export const SYSTEM_CHANGE_SEATS_REWARD_ID = 'rew-seats';

export function isChangeCharacterRewardId(id?: string): boolean {
	return id === SYSTEM_CHANGE_CHARACTER_REWARD_ID;
}

export function isChangeSeatsRewardId(id?: string): boolean {
	return id === SYSTEM_CHANGE_SEATS_REWARD_ID;
}

export interface SeatSwapRedemptionLike<StudentId extends string = string> {
	eventId: string;
	studentId: StudentId;
	swapWithStudentId?: StudentId;
	at: number;
	reversedAt?: number;
}

export type ChangeSeatsBlockReason = 'select_one' | 'not_seated' | 'absent' | 'no_eligible_targets';

export function computeProtectedSeatStudentIds<StudentId extends string>(
	redemptionEvents?: readonly SeatSwapRedemptionLike<StudentId>[]
): Set<StudentId> {
	const protectedIds = new Set<StudentId>();
	if (!redemptionEvents) return protectedIds;
	for (const ev of redemptionEvents) {
		if (ev.reversedAt !== undefined || !ev.swapWithStudentId) continue;
		protectedIds.add(ev.studentId);
	}
	return protectedIds;
}

export function applySeatChangeRedemptions<StudentId extends string>(
	baseSeats: readonly SeatPlacement<StudentId>[],
	redemptionEvents?: readonly SeatSwapRedemptionLike<StudentId>[]
): SeatPlacement<StudentId>[] {
	const nextSeats = baseSeats.map((seat) => ({ ...seat }));
	if (!redemptionEvents || redemptionEvents.length === 0 || nextSeats.length < 2) {
		return nextSeats;
	}
	const activeSwaps = redemptionEvents
		.filter(
			(ev): ev is SeatSwapRedemptionLike<StudentId> & { swapWithStudentId: StudentId } =>
				ev.reversedAt === undefined && ev.swapWithStudentId !== undefined
		)
		.sort((a, b) => a.at - b.at || a.eventId.localeCompare(b.eventId));

	if (activeSwaps.length === 0) return nextSeats;

	const indexByStudentId = new Map<StudentId, number>();
	nextSeats.forEach((seat, index) => {
		indexByStudentId.set(seat.studentId, index);
	});

	for (const ev of activeSwaps) {
		if (ev.studentId === ev.swapWithStudentId) continue;
		const idxA = indexByStudentId.get(ev.studentId);
		const idxB = indexByStudentId.get(ev.swapWithStudentId);
		if (idxA === undefined || idxB === undefined) continue;

		const seatA = nextSeats[idxA];
		const seatB = nextSeats[idxB];
		nextSeats[idxA] = { seatId: seatB.seatId, studentId: seatA.studentId, x: seatB.x, y: seatB.y };
		nextSeats[idxB] = { seatId: seatA.seatId, studentId: seatB.studentId, x: seatA.x, y: seatA.y };
	}

	return nextSeats;
}

export function getChangeSeatsBlockReason<StudentId extends string>(args: {
	targetIds: readonly StudentId[];
	seatedStudentIds: ReadonlySet<StudentId>;
	absentStudentIds: ReadonlySet<StudentId>;
	protectedStudentIds: ReadonlySet<StudentId>;
}): ChangeSeatsBlockReason | null {
	if (args.targetIds.length !== 1) return 'select_one';
	const redeemerId = args.targetIds[0];
	if (!args.seatedStudentIds.has(redeemerId)) return 'not_seated';
	if (args.absentStudentIds.has(redeemerId)) return 'absent';
	for (const candidateId of args.seatedStudentIds) {
		if (candidateId !== redeemerId && !args.protectedStudentIds.has(candidateId)) {
			return null;
		}
	}
	return 'no_eligible_targets';
}

export const DEFAULT_SHORTCUT_CODES = {
	plus: 'KeyQ',
	minus: 'KeyE',
	redeem: 'KeyR',
	rollCall: 'KeyC',
	selectAll: 'KeyA',
	picker: 'KeyP',
	undo: 'KeyZ',
	clear: 'KeyX',
	timer: 'KeyT',
	groups: 'KeyG',
	games: 'KeyV',
	notes: 'KeyN',
	rail: 'KeyH',
	help: 'Slash'
} as const;

export type ClassroomShortcutAction = keyof typeof DEFAULT_SHORTCUT_CODES;

const LEGACY_REMOVED_SHORTCUT_ACTIONS = new Set(['present', 'absent', 'late', 'noBook', 'noHw']);

const FALLBACK_SHORTCUT_CANDIDATES: readonly string[] = [
	...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
	...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`),
	'Digit0'
];

export function normalizeTeacherShortcuts(
	saved?: Readonly<Record<string, string>>
): Record<ClassroomShortcutAction, string> {
	const result: Record<ClassroomShortcutAction, string> = { ...DEFAULT_SHORTCUT_CODES };
	const source = saved ?? {};

	// Start with saved values for still-valid actions (excluding help, which is fixed to Slash).
	const assigned = new Map<ClassroomShortcutAction, string>();
	for (const action of Object.keys(DEFAULT_SHORTCUT_CODES) as ClassroomShortcutAction[]) {
		if (action === 'help') {
			assigned.set(action, DEFAULT_SHORTCUT_CODES.help);
			continue;
		}
		if (LEGACY_REMOVED_SHORTCUT_ACTIONS.has(action)) continue;
		const savedCode = source[action];
		if (
			typeof savedCode === 'string' &&
			savedCode.trim().length > 0 &&
			!(RESERVED_SHORTCUT_CODES as readonly string[]).includes(savedCode)
		) {
			assigned.set(action, savedCode);
		}
	}

	// Migrate legacy default picker: KeyR -> KeyP when redeem wants KeyR.
	if (
		assigned.get('picker') === 'KeyR' &&
		(!assigned.has('redeem') || assigned.get('redeem') === 'KeyR')
	) {
		assigned.set('picker', DEFAULT_SHORTCUT_CODES.picker);
		if (!assigned.has('redeem')) {
			assigned.set('redeem', DEFAULT_SHORTCUT_CODES.redeem);
		}
	}

	// Resolve collisions deterministically: prefer saved/explicit non-default entries first,
	// then default bindings in action order, then any free candidate key.
	const usedCodes = new Set<string>();
	const finalMap: Partial<Record<ClassroomShortcutAction, string>> = {
		help: DEFAULT_SHORTCUT_CODES.help
	};

	const actions = (Object.keys(DEFAULT_SHORTCUT_CODES) as ClassroomShortcutAction[]).filter(
		(a) => a !== 'help'
	);

	// Pass 1: honor explicitly assigned actions (prioritizing redeem/rollCall/selectAll if colliding with legacy defaults).
	const prioritized = [
		...actions.filter((a) => assigned.has(a) && (source[a] !== undefined || a === 'redeem')),
		...actions.filter((a) => !assigned.has(a))
	];
	const seenPass1 = new Set<ClassroomShortcutAction>();
	for (const action of prioritized) {
		if (seenPass1.has(action)) continue;
		seenPass1.add(action);
		const desired = assigned.get(action) ?? DEFAULT_SHORTCUT_CODES[action];
		if (!usedCodes.has(desired)) {
			finalMap[action] = desired;
			usedCodes.add(desired);
		}
	}

	// Pass 2: assign remaining actions their default if free, otherwise the first free candidate.
	for (const action of actions) {
		if (finalMap[action] !== undefined) continue;
		const def = DEFAULT_SHORTCUT_CODES[action];
		if (!usedCodes.has(def)) {
			finalMap[action] = def;
			usedCodes.add(def);
			continue;
		}
		const fallback = FALLBACK_SHORTCUT_CANDIDATES.find((code) => !usedCodes.has(code)) ?? def;
		finalMap[action] = fallback;
		usedCodes.add(fallback);
	}

	for (const action of actions) {
		result[action] = finalMap[action] ?? DEFAULT_SHORTCUT_CODES[action];
	}
	result.help = DEFAULT_SHORTCUT_CODES.help;
	return result;
}

export const RESERVED_SHORTCUT_CODES = ['Escape', 'Slash', 'Tab', 'Enter'] as const;
export const DEFAULT_CLASSROOM_SETTINGS = {
	thresholdM: 3,
	thresholdW: 3,
	demeritPointCap: 3,
	showDisruptorsOnProjector: true,
	showMissBadgesOnProjector: true,
	bellCurveMean: 85,
	bellCurveSd: 5,
	bellCurveMin: 65,
	bellCurveMax: 100,
	bellCurveWeightM: 0,
	bellCurveWeightW: 0,
	bellCurveWeightLate: 1
} as const;
export function isDefaultClassroomEntry(entry: {
	att?: string;
	lateAt?: number;
	plus?: number;
	minus?: number;
	game?: number;
	redeemed?: number;
	noBook?: boolean;
	noHw?: boolean;
}) {
	return (
		entry.att === undefined &&
		entry.lateAt === undefined &&
		!entry.plus &&
		!entry.minus &&
		!entry.game &&
		!entry.redeemed &&
		!entry.noBook &&
		!entry.noHw
	);
}

export type ClassroomBehaviorPolarity = 'positive' | 'negative';

export interface ClassroomBehaviorPreset {
	id: string;
	polarity: ClassroomBehaviorPolarity;
	label: string;
	points: number;
	shortcutCode: string;
}

export const MAX_BEHAVIORS_PER_POLARITY = 12;
export const MAX_BEHAVIOR_LABEL_LENGTH = 40;
export const MIN_PRESET_BEHAVIOR_POINTS = 1;
export const MAX_PRESET_BEHAVIOR_POINTS = 10;
export const MIN_CUSTOM_BEHAVIOR_POINTS = 1;
export const MAX_CUSTOM_BEHAVIOR_POINTS = 20;

export const BEHAVIOR_MODAL_RESERVED_CODES = ['Escape', 'Enter', 'Tab', 'Space', 'Slash'] as const;

export const SYSTEM_NO_BOOK_BEHAVIOR_ID = 'neg-no-book';
export const SYSTEM_NO_HW_BEHAVIOR_ID = 'neg-no-hw';
export const SYSTEM_BEHAVIOR_IDS = [SYSTEM_NO_BOOK_BEHAVIOR_ID, SYSTEM_NO_HW_BEHAVIOR_ID] as const;

export function isSystemBehaviorId(id: string): boolean {
	return (SYSTEM_BEHAVIOR_IDS as readonly string[]).includes(id);
}

export function offenseForBehaviorId(id?: string): 'noBook' | 'noHw' | null {
	if (id === SYSTEM_NO_BOOK_BEHAVIOR_ID) return 'noBook';
	if (id === SYSTEM_NO_HW_BEHAVIOR_ID) return 'noHw';
	return null;
}

export interface ClassroomRewardPreset {
	id: string;
	label: string;
	points: number;
	shortcutCode: string;
}

export const MAX_REWARDS_PER_CLASS = 12;
export const MAX_REWARD_LABEL_LENGTH = 40;
export const MIN_REWARD_POINTS = 1;
export const MAX_REWARD_POINTS = 500;

export const DEFAULT_CLASSROOM_REWARDS: readonly ClassroomRewardPreset[] = [
	{
		id: 'rew-song',
		label: 'Play a song',
		points: 15,
		shortcutCode: 'KeyS'
	},
	{
		id: 'rew-snack',
		label: 'Eat snack',
		points: 30,
		shortcutCode: 'KeyE'
	},
	{
		id: SYSTEM_CHANGE_SEATS_REWARD_ID,
		label: 'Change seats',
		points: 45,
		shortcutCode: 'KeyC'
	},
	{
		id: SYSTEM_CHANGE_CHARACTER_REWARD_ID,
		label: 'Change character',
		points: 15,
		shortcutCode: 'KeyA'
	}
] as const;

export function cloneDefaultClassroomRewards(): ClassroomRewardPreset[] {
	return DEFAULT_CLASSROOM_REWARDS.map((preset) => ({ ...preset }));
}

export function defaultCustomRewardLabel(): string {
	return 'Custom reward';
}

export function validateClassroomRewards(rewards: readonly ClassroomRewardPreset[]): string | null {
	if (rewards.length > MAX_REWARDS_PER_CLASS) {
		return `You can have at most ${MAX_REWARDS_PER_CLASS} rewards per class.`;
	}
	const seenIds = new Set<string>();
	const usedCodes = new Set<string>();

	for (const reward of rewards) {
		const id = reward.id.trim();
		if (!id) return 'Each reward must have a non-empty ID.';
		if (seenIds.has(id)) return `Duplicate reward ID "${id}".`;
		seenIds.add(id);

		const label = reward.label.trim();
		if (label.length === 0) return 'Reward labels cannot be empty.';
		if (label.length > MAX_REWARD_LABEL_LENGTH) {
			return `Reward labels must be at most ${MAX_REWARD_LABEL_LENGTH} characters.`;
		}

		if (
			!Number.isInteger(reward.points) ||
			reward.points < MIN_REWARD_POINTS ||
			reward.points > MAX_REWARD_POINTS
		) {
			return `Reward points must be integers from ${MIN_REWARD_POINTS} to ${MAX_REWARD_POINTS}.`;
		}

		const shortcutCode = reward.shortcutCode.trim();
		if (!shortcutCode) return `Reward "${label}" needs a shortcut key.`;
		if (isBehaviorModalReservedCode(shortcutCode)) {
			return `Shortcut "${shortcutCode}" is reserved inside reward menus.`;
		}
		if (usedCodes.has(shortcutCode)) {
			return `Shortcut "${shortcutCode}" is duplicated within rewards.`;
		}
		usedCodes.add(shortcutCode);
	}

	return null;
}

export const DEFAULT_CLASSROOM_BEHAVIORS: readonly ClassroomBehaviorPreset[] = [
	{
		id: 'pos-active',
		polarity: 'positive',
		label: 'Active participation',
		points: 2,
		shortcutCode: 'KeyA'
	},
	{
		id: 'pos-english',
		polarity: 'positive',
		label: 'English speaking',
		points: 2,
		shortcutCode: 'KeyE'
	},
	{
		id: 'pos-great',
		polarity: 'positive',
		label: 'Great answer',
		points: 3,
		shortcutCode: 'KeyG'
	},
	{
		id: 'pos-helping',
		polarity: 'positive',
		label: 'Helping others',
		points: 2,
		shortcutCode: 'KeyH'
	},
	{
		id: 'pos-teamwork',
		polarity: 'positive',
		label: 'Teamwork',
		points: 2,
		shortcutCode: 'KeyT'
	},
	{
		id: 'pos-effort',
		polarity: 'positive',
		label: 'Outstanding effort',
		points: 3,
		shortcutCode: 'KeyO'
	},
	{
		id: SYSTEM_NO_BOOK_BEHAVIOR_ID,
		polarity: 'negative',
		label: 'No Book (M)',
		points: 1,
		shortcutCode: 'KeyM'
	},
	{
		id: SYSTEM_NO_HW_BEHAVIOR_ID,
		polarity: 'negative',
		label: 'No HW (W)',
		points: 1,
		shortcutCode: 'KeyW'
	},
	{
		id: 'neg-chatting',
		polarity: 'negative',
		label: 'Chatting / Talking',
		points: 1,
		shortcutCode: 'KeyC'
	},
	{
		id: 'neg-disrupting',
		polarity: 'negative',
		label: 'Disrupting class',
		points: 2,
		shortcutCode: 'KeyD'
	},
	{
		id: 'neg-no-english',
		polarity: 'negative',
		label: 'No English / L1',
		points: 1,
		shortcutCode: 'KeyN'
	},
	{
		id: 'neg-off-task',
		polarity: 'negative',
		label: 'Off task',
		points: 1,
		shortcutCode: 'KeyO'
	},
	{
		id: 'neg-sleeping',
		polarity: 'negative',
		label: 'Sleeping / Head down',
		points: 1,
		shortcutCode: 'KeyS'
	}
] as const;

export const DEFAULT_DOUBLE_TAP_BEHAVIOR_ID = 'pos-active';

export function resolveDoubleTapBehavior(
	behaviors: readonly ClassroomBehaviorPreset[],
	doubleTapBehaviorId?: string | null
): ClassroomBehaviorPreset | null {
	if (doubleTapBehaviorId) {
		const exact = behaviors.find((preset) => preset.id === doubleTapBehaviorId);
		if (exact) return exact;
	}
	const defaultPreset = behaviors.find((preset) => preset.id === DEFAULT_DOUBLE_TAP_BEHAVIOR_ID);
	if (defaultPreset) return defaultPreset;
	return behaviors.find((preset) => preset.polarity === 'positive') ?? behaviors[0] ?? null;
}

export function ensureSystemBehaviors(
	behaviors: readonly ClassroomBehaviorPreset[]
): ClassroomBehaviorPreset[] {
	const result = behaviors.map((preset) => ({ ...preset }));
	const usedNegativeCodes = new Set(
		result.filter((item) => item.polarity === 'negative').map((item) => item.shortcutCode)
	);
	const systemDefaults: readonly ClassroomBehaviorPreset[] = [
		{
			id: SYSTEM_NO_BOOK_BEHAVIOR_ID,
			polarity: 'negative',
			label: 'No Book (M)',
			points: 1,
			shortcutCode: 'KeyM'
		},
		{
			id: SYSTEM_NO_HW_BEHAVIOR_ID,
			polarity: 'negative',
			label: 'No HW (W)',
			points: 1,
			shortcutCode: 'KeyW'
		}
	];
	for (const def of systemDefaults) {
		if (result.some((item) => item.id === def.id)) continue;
		const shortcutCode = usedNegativeCodes.has(def.shortcutCode)
			? suggestBehaviorShortcutCode(def.label, usedNegativeCodes)
			: def.shortcutCode;
		usedNegativeCodes.add(shortcutCode);
		result.push({ ...def, shortcutCode });
	}
	return result;
}

export function cloneDefaultClassroomBehaviors(): ClassroomBehaviorPreset[] {
	return DEFAULT_CLASSROOM_BEHAVIORS.map((preset) => ({ ...preset }));
}

export function defaultCustomBehaviorLabel(polarity: ClassroomBehaviorPolarity): string {
	return polarity === 'positive' ? 'Custom bonus' : 'Custom deduction';
}

export function isBehaviorModalReservedCode(code: string): boolean {
	return (BEHAVIOR_MODAL_RESERVED_CODES as readonly string[]).includes(code);
}

export function suggestBehaviorShortcutCode(label: string, usedCodes: ReadonlySet<string>): string {
	const candidates: string[] = [];
	for (const char of label.toUpperCase()) {
		if (char >= 'A' && char <= 'Z') {
			candidates.push(`Key${char}`);
		}
	}
	for (let code = 65; code <= 90; code++) {
		candidates.push(`Key${String.fromCharCode(code)}`);
	}
	for (let digit = 1; digit <= 9; digit++) {
		candidates.push(`Digit${digit}`);
	}
	for (const candidate of candidates) {
		if (!isBehaviorModalReservedCode(candidate) && !usedCodes.has(candidate)) {
			return candidate;
		}
	}
	return 'Digit0';
}

export function validateClassroomBehaviors(
	behaviors: readonly ClassroomBehaviorPreset[]
): string | null {
	const seenIds = new Set<string>();
	const counts: Record<ClassroomBehaviorPolarity, number> = { positive: 0, negative: 0 };
	const usedCodesByPolarity: Record<ClassroomBehaviorPolarity, Set<string>> = {
		positive: new Set(),
		negative: new Set()
	};

	for (const preset of behaviors) {
		const id = preset.id.trim();
		if (!id) return 'Each behavior must have a non-empty ID.';
		if (seenIds.has(id)) return `Duplicate behavior ID "${id}".`;
		seenIds.add(id);

		if (preset.polarity !== 'positive' && preset.polarity !== 'negative') {
			return 'Behavior polarity must be positive or negative.';
		}
		counts[preset.polarity] += 1;
		if (counts[preset.polarity] > MAX_BEHAVIORS_PER_POLARITY) {
			return `You can have at most ${MAX_BEHAVIORS_PER_POLARITY} ${preset.polarity} behaviors per class.`;
		}

		const label = preset.label.trim();
		if (label.length === 0) {
			return 'Behavior labels cannot be empty.';
		}
		if (label.length > MAX_BEHAVIOR_LABEL_LENGTH) {
			return `Behavior labels must be at most ${MAX_BEHAVIOR_LABEL_LENGTH} characters.`;
		}

		if (
			!Number.isInteger(preset.points) ||
			preset.points < MIN_PRESET_BEHAVIOR_POINTS ||
			preset.points > MAX_PRESET_BEHAVIOR_POINTS
		) {
			return `Behavior points must be integers from ${MIN_PRESET_BEHAVIOR_POINTS} to ${MAX_PRESET_BEHAVIOR_POINTS}.`;
		}

		const shortcutCode = preset.shortcutCode.trim();
		if (!shortcutCode) {
			return `Behavior "${label}" needs a shortcut key.`;
		}
		if (isBehaviorModalReservedCode(shortcutCode)) {
			return `Shortcut "${shortcutCode}" is reserved inside behavior menus.`;
		}
		const polarityCodes = usedCodesByPolarity[preset.polarity];
		if (polarityCodes.has(shortcutCode)) {
			return `Shortcut "${shortcutCode}" is duplicated within ${preset.polarity} behaviors.`;
		}
		polarityCodes.add(shortcutCode);
	}

	for (const systemId of SYSTEM_BEHAVIOR_IDS) {
		const found = behaviors.find((preset) => preset.id.trim() === systemId);
		if (!found || found.polarity !== 'negative') {
			return `Built-in "${systemId === SYSTEM_NO_BOOK_BEHAVIOR_ID ? 'No Book (M)' : 'No HW (W)'}" behavior must remain in negative behaviors.`;
		}
	}

	return null;
}

export function resolveNextClassDate(args: {
	rows: readonly ScheduleDayRow[];
	classId: string;
	afterDate: string;
}): string | null {
	const future = args.rows
		.filter((row) => {
			if (row.classId !== args.classId) return false;
			if (row.date <= args.afterDate) return false;
			return (
				row.status === 'teaching' ||
				row.status === 'oral_exam' ||
				(row.status === 'partial' && !row.outOfWindow)
			);
		})
		.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
	return future[0]?.date ?? null;
}

export function resolveLastClassDate(args: {
	rows: readonly ScheduleDayRow[];
	classId: string;
	todayDate: string;
	minutesNow: number;
	recordedDates?: readonly string[];
}): { date: string; source: 'schedule' | 'recorded' | 'today'; isToday: boolean } {
	const candidates = args.rows
		.filter((row) => {
			if (row.classId !== args.classId) return false;
			const isActive =
				row.status === 'teaching' ||
				row.status === 'oral_exam' ||
				(row.status === 'partial' && !row.outOfWindow);
			if (!isActive) return false;
			if (row.date < args.todayDate) return true;
			if (row.date === args.todayDate) {
				const window = classWindowForPeriod(row.period);
				return window !== null && args.minutesNow >= window.windowStartMin;
			}
			return false;
		})
		.sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);

	if (candidates.length > 0) {
		const date = candidates[0].date;
		return { date, source: 'schedule', isToday: date === args.todayDate };
	}

	const recorded = [...(args.recordedDates ?? [])]
		.filter((date) => date <= args.todayDate)
		.sort((a, b) => b.localeCompare(a));
	if (recorded.length > 0) {
		const date = recorded[0];
		return { date, source: 'recorded', isToday: date === args.todayDate };
	}

	return { date: args.todayDate, source: 'today', isToday: true };
}
