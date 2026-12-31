<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import {
		ESL_DAYS,
		ESL_DAY_LABELS,
		ESL_PERIODS,
		assertValidMeetings,
		describeMeetingShapeError,
		eslMeetingsPerWeek,
		type EslDay,
		type EslScheduleProblemDetail,
		type EslMeetingInput,
		type EslScheduleNeighbour,
		type EslUnavailableSlot
	} from '$convex/shared/esl_timetable';
	import {
		buildImpactEntries,
		buildRoomOptions,
		buildScheduleChips,
		cellBlockReasons,
		computeDivergentSlots,
		divergentSlotOwner,
		evaluateDraftProblems,
		findRoomBusy,
		isAvailabilityBlocked,
		seedScheduleDraft,
		solveDraftSchedule,
		toggleDraftSlot,
		type ScheduleChip,
		type ScheduleChipState
	} from '$lib/esl/schedule-draft';
	import AnchoredPanel from '$lib/components/esl/AnchoredPanel.svelte';

	/** The class being edited, as the year's schedule query returned it. */
	type ScheduleClass = {
		classId: Id<'esl_classes'>;
		name: string;
		type: 'CLIL' | 'Comm' | 'G9' | 'H10A' | 'H10B';
		/** Identifies the cohort's sibling class, which every cohort rule compares against. */
		cohortId: string;
		/** Absent when the class has no teacher, which is not itself a conflict. */
		teacherId?: string;
		/** Absent when the class has no room yet. */
		room?: string;
		meetings: EslMeetingInput[];
		/**
		 * Every rule the department runs against this class's *saved* week.
		 *
		 * The same list the summary badge and the card marker read, so all three agree
		 * by construction. They used to come from two overlapping rule passes, which is
		 * how a chip could stay green while the marker said the class was conflicted.
		 *
		 * Optional only so a payload written before the gate existed still renders; the
		 * read has returned it throughout.
		 */
		problems?: EslScheduleProblemDetail[];
	};

	const CHIP_BASE_CLASS =
		'inline-flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-[0.6875rem] leading-none';

	const CHIP_STATE_CLASSES: Record<ScheduleChipState, string> = {
		valid:
			'border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200',
		conflict: 'bg-red-100 dark:bg-red-900/40 text-red-900 dark:text-red-100',
		empty: 'border border-current border-dashed text-muted-foreground justify-center'
	};

	let {
		classRecord,
		year,
		neighbours,
		partner = null,
		availabilityByTeacher = {},
		busy = false,
		onsave
	}: {
		classRecord: ScheduleClass;
		/** The year the slot belongs to, which is not necessarily the list's filter. */
		year: string;
		/** Every other class in the year, so a suggestion can avoid what is taken. */
		neighbours: (EslScheduleNeighbour & { cohortId: string })[];
		/**
		 * The grade 10 section this class is timetabled with, if any.
		 *
		 * `H101A` and `H101B` split one Chinese class and always meet at the same
		 * slots (ADR-0023 rule 7), so the picker edits and saves both. Carries the
		 * partner's saved meetings, room and teacher so the draft opens on the
		 * pair's union and the gate judges both sections — rooms and teachers stay
		 * independent, but slots do not. Optional so a single-class card reads as
		 * `null` without the caller saying so.
		 */
		partner?: {
			classId: Id<'esl_classes'>;
			name: string;
			cohortId: string;
			meetings?: EslMeetingInput[];
			room?: string;
			teacherId?: string;
		} | null;
		/**
		 * Blocked slots by teacher id, for the year on screen.
		 *
		 * The page reads one year of `availability.listByYear` and hands the picker
		 * the lookup, so the gate judges the same blocks the availability dialog
		 * displays. Absent (or missing an id) means free everywhere — the
		 * default-free rule, not a loading hole.
		 */
		availabilityByTeacher?: Record<string, EslUnavailableSlot[]>;
		/** True while a write for this class is in flight, so its inputs can lock. */
		busy?: boolean;
		onsave: (
			classIds: Id<'esl_classes'>[],
			year: string,
			meetings: EslMeetingInput[],
			room: string | undefined,
			resumeEditor: () => Promise<void>
		) => void;
	} = $props();

	let expanded = $state(false);
	/**
	 * Whether this open is room-only: opened from the card's room readout rather
	 * than the schedule strip. The slot grid stays hidden — the readout's job is
	 * "set the room", and dropping the week grid in front of that task is the
	 * forced detour this entry point exists to avoid. The draft is still seeded
	 * with the saved week, so Save writes exactly what a full-picker room change
	 * writes: the week, unchanged, sends nothing.
	 */
	let roomsOnly = $state(false);
	let draft = $state<EslMeetingInput[]>([]);
	/**
	 * The room as drafted, `''` for no room.
	 *
	 * Seeded from the saved room on open and saved with the week: one Save writes
	 * both or neither, so a schedule can never land in a room the gate refused.
	 * Compared against the saved room on save — unchanged drafts send nothing, so
	 * a slots-only edit does not rewrite the room.
	 */
	let draftRoom = $state('');
	let error = $state('');
	let triggerEl = $state<HTMLButtonElement | null>(null);

	/**
	 * Room suggestions for the cohort, read only while the picker is open.
	 *
	 * Year rooms and derived homerooms arrive with the query. Scoped to
	 * the open picker rather than per card, so a page of a hundred cards holds
	 * no hundred subscriptions.
	 */
	const suggestionsQuery = useEslQuery(
		api.esl.classes.listRoomSuggestions,
		() => (expanded ? { cohortId: classRecord.cohortId as Id<'esl_cohorts'> } : 'skip'),
		'admin'
	);
	const homerooms = $derived(suggestionsQuery.data?.homerooms ?? []);
	const configuredDepartmentRooms = $derived(suggestionsQuery.data?.department ?? []);
	const customRooms = $derived(suggestionsQuery.data?.custom ?? []);

	/**
	 * Seed the editor from what is saved.
	 *
	 * Called when the editor opens rather than from an `$effect`: an effect that
	 * reads the class and writes the draft re-runs on every Convex push of the
	 * year's schedule — including one caused by a *different* class — which would
	 * replace the admin's in-progress choices. Seeding on open gives the same
	 * "the editor starts from what is saved" behaviour with no such coupling, and
	 * a save always comes from an explicit click.
	 *
	 * A pair opens on the *union* of both sections' saved weeks: the two can only
	 * differ from data written before the atomic pair path (or outside it), and
	 * the way back to one identical set has to start from seeing both.
	 */
	function open(roomOnly = false) {
		draft = seedScheduleDraft(classRecord.meetings, partner?.meetings);
		draftRoom = classRecord.room ?? '';
		error = '';
		roomsOnly = roomOnly;
		expanded = true;
	}

	/** Open the picker to the room grid alone — the room readout's click target. */
	export function openRooms() {
		open(true);
	}

	const AFTERNOON_FIRST_PERIOD = 5;
	const anchorName = $derived(`--esl-schedule-${classRecord.classId}`);
	const required = $derived(eslMeetingsPerWeek(classRecord.type));
	const chips = $derived<ScheduleChip[]>(
		buildScheduleChips(classRecord.meetings, required, classRecord.problems)
	);
	const draftContext = $derived({
		classRecord,
		partner,
		neighbours,
		availabilityByTeacher
	});
	const draftProblems = $derived(
		evaluateDraftProblems(draftContext, draft, draftRoom === '' ? undefined : draftRoom)
	);

	function availabilityBlocked(day: EslDay, period: number): boolean {
		return isAvailabilityBlocked(draftContext, day, period);
	}

	function cellReasons(day: EslDay, period: number): string[] {
		return cellBlockReasons(draftContext, draft, draftRoom, day, period);
	}

	function cellBlocked(day: EslDay, period: number): boolean {
		return cellReasons(day, period).length > 0;
	}

	function solve(): EslMeetingInput[] {
		return solveDraftSchedule(draftContext, draft, draftRoom);
	}

	function toggle(meeting: EslMeetingInput) {
		error = '';
		draft = toggleDraftSlot(draft, meeting);
	}

	function pickRoom(value: string) {
		error = '';
		draftRoom = draftRoom === value ? '' : value;
	}

	const roomOptions = $derived(buildRoomOptions(configuredDepartmentRooms, customRooms, homerooms));

	function roomBusy(room: string): { holder: string; slot?: string } | null {
		return findRoomBusy(draftContext, draft, room);
	}

	const divergentSlots = $derived(computeDivergentSlots(classRecord.meetings, partner));

	function divergentOwner(day: EslDay, period: number): string | null {
		return divergentSlotOwner(classRecord, partner, divergentSlots, day, period);
	}

	const impactEntries = $derived(
		buildImpactEntries({
			classRecord,
			partner,
			draft,
			draftProblems,
			divergentSlots
		})
	);

	function save() {
		error = '';
		const shape = assertValidMeetings(classRecord.type, draft);
		if (shape !== null) {
			error = describeMeetingShapeError(classRecord.type, shape);
			return;
		}
		// Both sections of a grade 10 pair, in one call. The slots are identical by
		// rule (ADR-0023 rule 7), so writing one meeting list to both ids is the whole
		// rule — there is no second schedule to reconcile afterwards.
		const classIds =
			partner === null ? [classRecord.classId] : [classRecord.classId, partner.classId];
		// The room rides along only when it changed: absent means "leave it", so a
		// slots-only edit does not rewrite the room — and an unchanged room never
		// re-triggers the room rule.
		const savedRoom = classRecord.room ?? '';
		const room = draftRoom === savedRoom ? undefined : draftRoom;
		onsave(classIds, year, draft, room, resumeDraft);
		expanded = false;
		// Focus was on the Save button, which is about to leave the DOM. Move it
		// before that happens — letting it fall to `<body>` strands keyboard users
		// at the top of the document, and Save is the path that ends an edit
		// deliberately, so it needs this as much as Escape does.
		triggerEl?.focus();
	}

	/** Reopen the current draft after the mirror confirmation is cancelled. */
	export async function resumeDraft() {
		expanded = true;
		await tick();
		triggerEl?.focus();
	}

	/**
	 * Move focus across the slot grid with the arrow keys; space toggles natively.
	 *
	 * The cells are labels wrapping sr-only checkboxes, so Tab reaches every one —
	 * arrows are the fast path across the 5×8 grid rather than the only path in.
	 */
	function onSlotKeyDown(event: KeyboardEvent, day: EslDay, period: number) {
		const dayIndex = ESL_DAYS.indexOf(day);
		let nextDay = dayIndex;
		let nextPeriod = period;
		if (event.key === 'ArrowRight') nextDay = Math.min(dayIndex + 1, ESL_DAYS.length - 1);
		else if (event.key === 'ArrowLeft') nextDay = Math.max(dayIndex - 1, 0);
		else if (event.key === 'ArrowDown') nextPeriod = Math.min(period + 1, ESL_PERIODS.length);
		else if (event.key === 'ArrowUp') nextPeriod = Math.max(period - 1, 1);
		else return;
		event.preventDefault();
		document
			.getElementById(`slot-${classRecord.classId}-${ESL_DAYS[nextDay]}-${nextPeriod}`)
			?.focus();
	}

	/**
	 * Move focus across the room buttons; space and Enter press natively.
	 *
	 * The options read as one flat list — configured rooms, then homerooms —
	 * so every arrow steps to the neighbour in that order.
	 */
	function onRoomKeyDown(event: KeyboardEvent, index: number, total: number) {
		let next = index;
		if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
			next = Math.min(index + 1, total - 1);
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(index - 1, 0);
		else return;
		event.preventDefault();
		document.getElementById(`room-${classRecord.classId}-${next}`)?.focus();
	}

	/** The Save button's label: a pair save names both sections it writes. */
	const saveLabel = $derived(
		partner === null ? 'Save schedule' : `Save ${classRecord.name} + ${partner.name}`
	);

	/** The schedule control is also the anchor and dismissal target for its card's confirmation. */
	export function getTrigger() {
		return triggerEl;
	}
</script>

<!--
	The schedule line: chips on the left, the calendar icon on the right, and the
	whole strip one button.

	One button rather than an icon beside a separate click target, because the
	strip's job is "open this class's schedule picker" and an admin hunting for the
	button should not have to work out which of two small things is it. It also
	means one tab stop and one `aria-expanded` for the pair.

	`title` on each chip carries the reason a chip is red — which class it clashes
	with, on what dimension. Hover is unavailable to keyboard and touch users, so
	this is a real compromise; the alternative is a tooltip primitive, which does
	not exist in this project yet and is a larger job than this layout change.
-->
<div class="flex flex-col gap-2" data-testid="esl-admin-classes.schedule.{classRecord.classId}">
	<!--
		Relative, so the picker panel has something to pin against where anchor
		positioning is unavailable. The panel is out of flow either way, so
		opening it never moves the card.
	-->
	<div class="relative">
		<Button
			bind:ref={triggerEl}
			variant="ghost"
			size="sm"
			class="h-auto w-full justify-start gap-1 px-0 py-1 text-left font-normal hover:bg-transparent"
			style="anchor-name: {anchorName};"
			aria-expanded={expanded}
			aria-label="Schedule for {classRecord.name}"
			disabled={busy}
			onclick={() => (expanded ? (expanded = false) : open())}
			data-testid="esl-admin-classes.schedule.toggle"
		>
			<span class="flex min-w-0 flex-1 flex-nowrap items-center gap-0.5">
				{#each chips as chip (chip.key)}
					<span
						class={[CHIP_BASE_CLASS, CHIP_STATE_CLASSES[chip.state]]}
						title={chip.title}
						data-testid="esl-admin-classes.schedule.chip"
						data-chip-state={chip.state}
					>
						{#if chip.state === 'valid'}<span aria-hidden="true">✓</span>{/if}
						{#if chip.state === 'conflict'}<span aria-hidden="true">!</span>{/if}
						{chip.label}
					</span>
				{/each}
			</span>
		</Button>

		{#if expanded}
			<AnchoredPanel
				bind:open={expanded}
				{anchorName}
				trigger={triggerEl}
				label="Schedule for {classRecord.name}"
				testId="esl-admin-classes.schedule.editor"
				class="space-y-2"
			>
				<!--
				Room-only opens hide the week: the readout's click target is "set the
				room", and the slot grid — useful from the strip — is this view's
				detour. Everything below still works off the *seeded* draft, so the
				busy marks run against the saved week, and Save is the same Save.
			-->
				{#if !roomsOnly}
					<p class="text-muted-foreground text-xs">Meets {required} times/week.</p>

					<!--
					The pair notice, stated before the grid rather than after it. A grade 10
					`A`/`B` pair is timetabled together, so saving here writes both sections —
					and a cross-class write that is not announced reads as the admin having
					edited more than the card they opened. Naming the other section makes the
					side effect the visible part of the action.
				-->
					{#if partner !== null}
						<p
							class="bg-muted/60 rounded px-2 py-1.5 text-xs"
							data-testid="esl-admin-classes.schedule.pair"
						>
							Also schedules <strong>{partner.name}</strong> — the pair shares every slot.
						</p>
					{/if}

					<div role="group" aria-label="Meeting slots">
						<div class="grid grid-cols-[1.25rem_repeat(5,minmax(0,1fr))]">
							<span></span>
							{#each ESL_DAYS as day (day)}
								<span class="text-muted-foreground text-center text-xs">
									{ESL_DAY_LABELS[day]}
								</span>
							{/each}
						</div>
						{#each ESL_PERIODS as slot (slot.period)}
							<div
								class={[
									'grid grid-cols-[1.25rem_repeat(5,minmax(0,1fr))]',
									{ 'mt-3': slot.period === AFTERNOON_FIRST_PERIOD }
								]}
							>
								<span class="text-muted-foreground flex items-center text-xs">P{slot.period}</span>
								{#each ESL_DAYS as day (day)}
									{const selected = $derived(
										draft.some((m) => m.day === day && m.period === slot.period)
									)}
									{const blocked = $derived(cellBlocked(day, slot.period))}
									{const reasons = $derived(cellReasons(day, slot.period))}
									{const naBlocked = $derived(availabilityBlocked(day, slot.period))}
									<!-- The draft's own pick wins over NA (story 25): a blocked pick already reads as a red conflict, so NA would double-report it. -->
									{const showNa = $derived(naBlocked && !selected)}
									{const divergent = $derived(divergentOwner(day, slot.period) !== null)}
									{const conflict = $derived(
										selected && draftProblems.some((p) => p.day === day && p.period === slot.period)
									)}
									<label
										for="slot-{classRecord.classId}-{day}-{slot.period}"
										// Blocked cells stay *visible*, never hidden: a cell that
										// vanishes reads as a broken picker and sends the admin
										// hunting for the slot they expected.
										class={[
											// Square and collapsed: shared 1px dividers with no gaps
											// (the P4–P5 lunch break keeps its own spacing), so the
											// grid reads as one table rather than loose tiles.
											'border-input text-muted-foreground -mt-px -ml-px flex h-6 items-center justify-center border text-xs focus-within:ring-2 focus-within:ring-emerald-600',
											// A pick that breaks a rule turns red at staging: red is
											// a verdict about this cell, and gray stays the color
											// of merely unavailable. Lifted above its neighbours
											// so all four sides of its border show.
											conflict
												? 'relative z-10 border-red-400 bg-red-100 font-medium text-red-800 dark:bg-red-900/40 dark:text-red-200'
												: selected
													? 'slot-checked relative z-10'
													: // A blocked cell is not interactive, but it is still readable.
														blocked
														? 'border-border bg-muted text-muted-foreground opacity-50'
														: 'cursor-pointer',
											// A divergent pair slot is outlined amber: it is not blocked, but
											// saving will move the other section onto it.
											divergent && !conflict ? 'border-dashed border-amber-500' : ''
										]}
										title={[
											...reasons,
											divergent
												? `Only on ${divergentOwner(day, slot.period)}; saving aligns the pair.`
												: null
										]
											.filter((reason) => reason !== null)
											.join(' ') || undefined}
										data-testid="esl-admin-classes.schedule.cell"
										data-blocked={blocked}
										data-conflict={conflict}
										data-divergent={divergent}
									>
										<input
											type="checkbox"
											id="slot-{classRecord.classId}-{day}-{slot.period}"
											class="sr-only"
											data-testid="esl-admin-classes.schedule.slot"
											checked={selected}
											onchange={() => toggle({ day, period: slot.period })}
											onkeydown={(event) => onSlotKeyDown(event, day, slot.period)}
										/>
										{#if showNa}
											<span class="max-w-full truncate text-[0.625rem] leading-none">NA</span>
										{/if}
									</label>
								{/each}
							</div>
						{/each}
					</div>
				{/if}

				<!--
				The room grid: one scheduling gesture, not a separate form.

				Configured year rooms first, then the cohort's derived homerooms. Busy marks are judged
				against the *live draft*: each candidate room runs the gate with the
				slots as currently picked, and a held room names its holder and slot
				on the button rather than only in a tooltip. Choosing the picked
				room again clears it, so there is no separate clear control.
			-->
				<fieldset class="space-y-1">
					<legend class="text-muted-foreground text-xs font-medium">Room</legend>
					<div class="grid grid-cols-3" role="group" aria-label="Room choices">
						{#each roomOptions as option, index (option.value)}
							{const busyMark = $derived(roomBusy(option.value))}
							{const selectedRoom = $derived(draftRoom === option.value)}
							<button
								type="button"
								id="room-{classRecord.classId}-{index}"
								class={[
									// Lifted on select and on hover so all four sides of the
									// border show above the shared dividers.
									'-mt-px -ml-px flex min-h-7 flex-col items-center justify-center border px-1 py-0.5 text-xs leading-tight hover:relative hover:z-10 focus-visible:ring-2 focus-visible:ring-emerald-600',
									selectedRoom
										? 'relative z-10 border-emerald-600 bg-emerald-100 font-medium text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100'
										: busyMark !== null
											? // Gray: the room is taken, and red is reserved for conflicts.
												'border-border bg-muted text-muted-foreground'
											: 'border-input text-muted-foreground hover:border-emerald-400'
								]}
								title={busyMark !== null
									? busyMark.slot === undefined
										? `${option.value} is taken by ${busyMark.holder} in the paired section.`
										: `${option.value} is taken by ${busyMark.holder} at ${busyMark.slot}.`
									: selectedRoom
										? `${option.value} selected — choose again to clear.`
										: option.kind === 'homeroom'
											? `${option.value} is this cohort's homeroom.`
											: undefined}
								aria-pressed={selectedRoom}
								data-testid="esl-admin-classes.schedule.room"
								data-room={option.value}
								data-busy={busyMark !== null}
								disabled={busy}
								onclick={() => pickRoom(option.value)}
								onkeydown={(event) => onRoomKeyDown(event, index, roomOptions.length)}
							>
								<span>{option.value}</span>
								{#if busyMark !== null}
									<span class="text-[0.625rem] font-normal opacity-80">
										{busyMark.holder}{busyMark.slot === undefined
											? ' · paired section'
											: ` · ${busyMark.slot}`}
									</span>
								{/if}
							</button>
						{/each}
						{#if draftRoom && !roomOptions.some((option) => option.value === draftRoom)}
							<button
								type="button"
								class="col-span-3 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
								data-testid="esl-admin-classes.schedule.room.unavailable"
								disabled={busy}
								onclick={() => pickRoom('')}
							>
								{draftRoom} is no longer available. Choose here to clear this assignment.
							</button>
						{/if}
					</div>
				</fieldset>

				<!--
				The impact line: what the draft would disturb, always on screen.

				The blocked-reason tooltips and the reasons panel stay as the detail;
				this is the summary that does not require hovering. Clean drafts say
				so, because an empty line would read as "not computed yet".
			-->
				<div
					class={[
						'rounded px-2 py-1.5 text-xs',
						impactEntries.length > 0
							? 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100'
							: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
					]}
					data-testid="esl-admin-classes.schedule.impact"
					role="status"
				>
					{#if impactEntries.length === 0}
						No conflicts — saves as drafted.
					{:else}
						<ul class="list-disc pl-4">
							{#each impactEntries as entry, index (index)}
								<li>{entry}</li>
							{/each}
						</ul>
					{/if}
				</div>

				<div class="flex flex-wrap items-center gap-3">
					{#if !roomsOnly}
						<Button
							variant="outline"
							size="sm"
							onclick={() => {
								// Offered whenever something is blocked, not only for an unscheduled
								// class: the commonest way to get stuck is a half-built week that
								// cannot be saved, and one click should clear it.
								draft = solve();
								error = '';
							}}
							data-testid="esl-admin-classes.schedule.suggest"
						>
							Find free slots
						</Button>
					{/if}
					<Button
						size="sm"
						onclick={save}
						disabled={draft.length !== required || draftProblems.length > 0}
						data-testid="esl-admin-classes.schedule.save"
					>
						{saveLabel}
					</Button>
				</div>

				{#if error}
					<p
						class="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
						data-testid="esl-admin-classes.schedule.error"
					>
						{error}
					</p>
				{/if}
			</AnchoredPanel>
		{/if}
	</div>
</div>
