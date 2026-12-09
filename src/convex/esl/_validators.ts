import { v } from 'convex/values';

/** Shared Mon–Fri weekday validator for ESL class meetings and availability blocks. */
export const eslDayValidator = v.union(
	v.literal('Monday'),
	v.literal('Tuesday'),
	v.literal('Wednesday'),
	v.literal('Thursday'),
	v.literal('Friday')
);

/** Shared `(day, period)` meeting validator for ESL schedules. */
export const eslMeetingValidator = v.object({
	day: eslDayValidator,
	period: v.number()
});

/** Shared target-audience validator for ESL semester events and wizard saves. */
export const eslEventTargetValidator = v.union(
	v.literal('all'),
	v.literal('Junior'),
	v.literal('CLIL'),
	v.literal('Comm'),
	v.literal('G7'),
	v.literal('G8'),
	v.literal('G9'),
	v.literal('H1')
);
