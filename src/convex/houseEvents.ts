import { query, mutation } from './_generated/server';
import { v } from 'convex/values';
import { requireAdminForSensitiveOperation } from './auth';
import { requestBoardRefresh } from './board_rollups';

const HOUSE_POINTS_SCHEMA = v.object({
	Heracles: v.optional(v.number()),
	Wukong: v.optional(v.number()),
	Ixbalam: v.optional(v.number()),
	Setna: v.optional(v.number())
});

export const list = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);

		const events = await ctx.db
			.query('house_events')
			.withIndex('by_startDate', (q) => q)
			.take(50);

		return events.sort((a, b) => a.startDate - b.startDate);
	}
});

export const getById = query({
	args: {
		id: v.id('house_events')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const event = await ctx.db.get(args.id);
		return event ?? null;
	}
});

export const create = mutation({
	args: {
		title: v.string(),
		startDate: v.number(),
		endDate: v.number(),
		housePoints: v.optional(HOUSE_POINTS_SCHEMA),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		if (args.endDate < args.startDate) {
			throw new Error('End date must be on or after the start date');
		}

		const id = await ctx.db.insert('house_events', {
			title: args.title,
			startDate: args.startDate,
			endDate: args.endDate,
			housePoints: args.housePoints ?? undefined,
			e2eTag: args.e2eTag
		});
		await requestBoardRefresh(ctx);

		return id;
	}
});

export const update = mutation({
	args: {
		id: v.id('house_events'),
		title: v.optional(v.string()),
		startDate: v.optional(v.number()),
		endDate: v.optional(v.number()),
		housePoints: v.optional(HOUSE_POINTS_SCHEMA)
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const event = await ctx.db.get(args.id);
		if (!event) throw new Error('Event not found');

		const newStartDate = args.startDate ?? event.startDate;
		const newEndDate = args.endDate ?? event.endDate;

		if (newEndDate < newStartDate) {
			throw new Error('End date must be on or after the start date');
		}

		await ctx.db.patch(args.id, {
			...(args.title !== undefined && { title: args.title }),
			...(args.startDate !== undefined && { startDate: args.startDate }),
			...(args.endDate !== undefined && { endDate: args.endDate }),
			...(args.housePoints !== undefined && { housePoints: args.housePoints })
		});
		await requestBoardRefresh(ctx);
	}
});

export const remove = mutation({
	args: {
		id: v.id('house_events')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const event = await ctx.db.get(args.id);
		if (!event) throw new Error('Event not found');

		const hasPoints =
			event.housePoints != null &&
			Object.values(event.housePoints).some((v) => v !== undefined && v !== 0);

		if (hasPoints) {
			console.warn(
				`[houseEvents] Deleting event "${event.title}" (${event._id}) that has house points data.`
			);
		}

		await ctx.db.delete(args.id);
		await requestBoardRefresh(ctx);
	}
});
