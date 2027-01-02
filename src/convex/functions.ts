import {
	mutation as rawMutation,
	query as rawQuery,
	type MutationCtx,
	type QueryCtx
} from './_generated/server';
import type {
	RegisteredMutation,
	RegisteredQuery,
	ReturnValueForOptionalValidator
} from 'convex/server';
import type { GenericValidator, ObjectType, PropertyValidators } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import {
	requireActiveStaff,
	requireActiveStaffForSensitiveOperation,
	requireAdminForSensitiveOperation,
	requireAdminRole,
	requireEslAdmin,
	requireEslStaff,
	requireInternationalAdmin,
	requireInternationalStaff,
	requireInternationalStaffForSensitiveOperation,
	requireSuperForSensitiveOperation,
	requireSuperRole,
	requireUserProfile,
	requireUserProfileForSensitiveOperation
} from './auth';

type OptionalReturnsValidator = GenericValidator | PropertyValidators | void;

export type AuthenticatedQueryCtx = QueryCtx & { user: Doc<'users'> };
export type AuthenticatedMutationCtx = MutationCtx & { user: Doc<'users'> };

export type CustomQueryBuilder<TExtraCtx extends object> = <
	ArgsValidator extends PropertyValidators,
	ReturnsValidator extends OptionalReturnsValidator = void,
	ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
		ReturnValueForOptionalValidator<ReturnsValidator>
>(definition: {
	args: ArgsValidator;
	returns?: ReturnsValidator;
	handler: (ctx: QueryCtx & TExtraCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
}) => RegisteredQuery<'public', ObjectType<ArgsValidator>, ReturnValue>;

export type CustomMutationBuilder<TExtraCtx extends object> = <
	ArgsValidator extends PropertyValidators,
	ReturnsValidator extends OptionalReturnsValidator = void,
	ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
		ReturnValueForOptionalValidator<ReturnsValidator>
>(definition: {
	args: ArgsValidator;
	returns?: ReturnsValidator;
	handler: (ctx: MutationCtx & TExtraCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
}) => RegisteredMutation<'public', ObjectType<ArgsValidator>, ReturnValue>;

function extendCtx<TCtx extends object, TExtra extends object>(
	ctx: TCtx,
	extra: TExtra
): TCtx & TExtra {
	return Object.assign(Object.create(Object.getPrototypeOf(ctx)) as TCtx, ctx, extra);
}

type RawQueryInvoker = (config: {
	args: PropertyValidators;
	returns?: GenericValidator | PropertyValidators;
	handler: (ctx: QueryCtx, args: never) => unknown;
}) => unknown;

type RawMutationInvoker = (config: {
	args: PropertyValidators;
	returns?: GenericValidator | PropertyValidators;
	handler: (ctx: MutationCtx, args: never) => unknown;
}) => unknown;

const invokeRawQuery = rawQuery as unknown as RawQueryInvoker;
const invokeRawMutation = rawMutation as unknown as RawMutationInvoker;

/**
 * Factory for typed public Convex queries that enforce explicit `args`
 * validation and inject derived context (such as `ctx.user`) before running
 * the handler.
 */
export function createCustomQuery<TExtraCtx extends object>(
	transformCtx: (ctx: QueryCtx) => Promise<TExtraCtx>
): CustomQueryBuilder<TExtraCtx> {
	return <
		ArgsValidator extends PropertyValidators,
		ReturnsValidator extends OptionalReturnsValidator = void,
		ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
			ReturnValueForOptionalValidator<ReturnsValidator>
	>(definition: {
		args: ArgsValidator;
		returns?: ReturnsValidator;
		handler: (ctx: QueryCtx & TExtraCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
	}): RegisteredQuery<'public', ObjectType<ArgsValidator>, ReturnValue> => {
		const handler = async (ctx: QueryCtx, args: ObjectType<ArgsValidator>) => {
			const extra = await transformCtx(ctx);
			return await definition.handler(extendCtx(ctx, extra), args);
		};
		return invokeRawQuery({
			args: definition.args,
			...(definition.returns !== undefined ? { returns: definition.returns } : {}),
			handler
		}) as RegisteredQuery<'public', ObjectType<ArgsValidator>, ReturnValue>;
	};
}

/**
 * Factory for typed public Convex mutations that enforce explicit `args`
 * validation and inject derived context (such as `ctx.user`) before running
 * the handler.
 */
export function createCustomMutation<TExtraCtx extends object>(
	transformCtx: (ctx: MutationCtx) => Promise<TExtraCtx>
): CustomMutationBuilder<TExtraCtx> {
	return <
		ArgsValidator extends PropertyValidators,
		ReturnsValidator extends OptionalReturnsValidator = void,
		ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
			ReturnValueForOptionalValidator<ReturnsValidator>
	>(definition: {
		args: ArgsValidator;
		returns?: ReturnsValidator;
		handler: (ctx: MutationCtx & TExtraCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
	}): RegisteredMutation<'public', ObjectType<ArgsValidator>, ReturnValue> => {
		const handler = async (ctx: MutationCtx, args: ObjectType<ArgsValidator>) => {
			const extra = await transformCtx(ctx);
			return await definition.handler(extendCtx(ctx, extra), args);
		};
		return invokeRawMutation({
			args: definition.args,
			...(definition.returns !== undefined ? { returns: definition.returns } : {}),
			handler
		}) as RegisteredMutation<'public', ObjectType<ArgsValidator>, ReturnValue>;
	};
}

/**
 * Explicitly marks a public, display-token, cron-secret, or custom-gated query.
 * Subject to strict zero-`.collect()` enforcement under `hwis/no-unbounded-collect` (ADR-0021).
 */
export const publicQuery: CustomQueryBuilder<object> = <
	ArgsValidator extends PropertyValidators,
	ReturnsValidator extends OptionalReturnsValidator = void,
	ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
		ReturnValueForOptionalValidator<ReturnsValidator>
>(definition: {
	args: ArgsValidator;
	returns?: ReturnsValidator;
	handler: (ctx: QueryCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
}): RegisteredQuery<'public', ObjectType<ArgsValidator>, ReturnValue> =>
	invokeRawQuery({
		args: definition.args,
		...(definition.returns !== undefined ? { returns: definition.returns } : {}),
		handler: definition.handler
	}) as RegisteredQuery<'public', ObjectType<ArgsValidator>, ReturnValue>;

/**
 * Explicitly marks a public, display-token, or custom-gated mutation.
 * Subject to strict zero-`.collect()` enforcement under `hwis/no-unbounded-collect` (ADR-0021).
 */
export const publicMutation: CustomMutationBuilder<object> = <
	ArgsValidator extends PropertyValidators,
	ReturnsValidator extends OptionalReturnsValidator = void,
	ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> =
		ReturnValueForOptionalValidator<ReturnsValidator>
>(definition: {
	args: ArgsValidator;
	returns?: ReturnsValidator;
	handler: (ctx: MutationCtx, args: ObjectType<ArgsValidator>) => ReturnValue;
}): RegisteredMutation<'public', ObjectType<ArgsValidator>, ReturnValue> =>
	invokeRawMutation({
		args: definition.args,
		...(definition.returns !== undefined ? { returns: definition.returns } : {}),
		handler: definition.handler
	}) as RegisteredMutation<'public', ObjectType<ArgsValidator>, ReturnValue>;

// Standard authenticated wrappers (no test-token auto-bypass).
export const authenticatedQuery = createCustomQuery(async (ctx) => ({
	user: await requireUserProfile(ctx)
}));
export const authenticatedMutation = createCustomMutation(async (ctx) => ({
	user: await requireUserProfile(ctx)
}));

export const staffQuery = createCustomQuery(async (ctx) => ({
	user: await requireActiveStaff(ctx)
}));
export const staffMutation = createCustomMutation(async (ctx) => ({
	user: await requireActiveStaff(ctx)
}));

export const internationalStaffQuery = createCustomQuery(async (ctx) => ({
	user: await requireInternationalStaff(ctx)
}));
export const internationalStaffMutation = createCustomMutation(async (ctx) => ({
	user: await requireInternationalStaff(ctx)
}));

export const internationalAdminQuery = createCustomQuery(async (ctx) => ({
	user: await requireInternationalAdmin(ctx)
}));
export const internationalAdminMutation = createCustomMutation(async (ctx) => ({
	user: await requireInternationalAdmin(ctx)
}));

export const eslStaffQuery = createCustomQuery(async (ctx) => ({
	user: await requireEslStaff(ctx)
}));
export const eslStaffMutation = createCustomMutation(async (ctx) => ({
	user: await requireEslStaff(ctx)
}));

export const eslAdminQuery = createCustomQuery(async (ctx) => ({
	user: await requireEslAdmin(ctx)
}));
export const eslAdminMutation = createCustomMutation(async (ctx) => ({
	user: await requireEslAdmin(ctx)
}));

export const adminQuery = createCustomQuery(async (ctx) => ({
	user: await requireAdminRole(ctx)
}));
export const adminMutation = createCustomMutation(async (ctx) => ({
	user: await requireAdminRole(ctx)
}));

export const superQuery = createCustomQuery(async (ctx) => ({
	user: await requireSuperRole(ctx)
}));
export const superMutation = createCustomMutation(async (ctx) => ({
	user: await requireSuperRole(ctx)
}));

// Sensitive-operation wrappers (preserve resolveEffectiveTestToken behavior for tests/dev).
export const sensitiveUserQuery = createCustomQuery(async (ctx) => ({
	user: await requireUserProfileForSensitiveOperation(ctx)
}));
export const sensitiveUserMutation = createCustomMutation(async (ctx) => ({
	user: await requireUserProfileForSensitiveOperation(ctx)
}));

export const sensitiveStaffQuery = createCustomQuery(async (ctx) => ({
	user: await requireActiveStaffForSensitiveOperation(ctx)
}));
export const sensitiveStaffMutation = createCustomMutation(async (ctx) => ({
	user: await requireActiveStaffForSensitiveOperation(ctx)
}));

export const sensitiveInternationalStaffQuery = createCustomQuery(async (ctx) => ({
	user: await requireInternationalStaffForSensitiveOperation(ctx)
}));
export const sensitiveInternationalStaffMutation = createCustomMutation(async (ctx) => ({
	user: await requireInternationalStaffForSensitiveOperation(ctx)
}));

export const sensitiveAdminQuery = createCustomQuery(async (ctx) => ({
	user: await requireAdminForSensitiveOperation(ctx)
}));
export const sensitiveAdminMutation = createCustomMutation(async (ctx) => ({
	user: await requireAdminForSensitiveOperation(ctx)
}));

export const sensitiveSuperQuery = createCustomQuery(async (ctx) => ({
	user: await requireSuperForSensitiveOperation(ctx)
}));
export const sensitiveSuperMutation = createCustomMutation(async (ctx) => ({
	user: await requireSuperForSensitiveOperation(ctx)
}));
