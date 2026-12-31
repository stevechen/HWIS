<script lang="ts">
	import {
		AlertCircle,
		Calendar,
		Check,
		ChevronDown,
		ChevronUp,
		ExternalLink,
		Lock,
		Minus,
		Plus,
		Save,
		Undo2
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Doc, Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_CLASSROOM_BEHAVIORS,
		formatEslMonthDay,
		type ClassroomBehaviorPolarity
	} from '$convex/shared/esl_classroom';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import BehaviorAwardModal from './BehaviorAwardModal.svelte';

	type AttendanceValue = 'present' | 'absent' | 'late' | 'excused_late';
	type SessionEntry = Doc<'esl_classroom_sessions'>['entries'][number];
	type BehaviorEvent = NonNullable<Doc<'esl_classroom_sessions'>['behaviorEvents']>[number];
	type RedemptionEvent = NonNullable<Doc<'esl_classroom_sessions'>['redemptionEvents']>[number];
	type HistoryEventRow =
		| { kind: 'behavior'; event: BehaviorEvent }
		| { kind: 'redemption'; event: RedemptionEvent };

	interface Props {
		classId: Id<'esl_classes'>;
		semesterId: Id<'esl_semesters'> | null;
		todayDate: string;
		isDuringClass?: boolean;
		scheduledLastClassDate?: string | null;
		filteredStudents: readonly SeatingStudent[];
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		canEdit: boolean;
		isAssignedTeacher: boolean;
		searchActive?: boolean;
		onVisitDate?: (date: string) => void;
	}

	let {
		classId,
		semesterId,
		todayDate,
		isDuringClass = false,
		scheduledLastClassDate = null,
		filteredStudents,
		labelByStudentId,
		canEdit,
		isAssignedTeacher,
		searchActive = false,
		onVisitDate
	}: Props = $props();

	const client = useConvexClient();

	const sessionDatesQuery = useEslQuery(api.esl.classroom.listSessionDates, () =>
		semesterId ? { classId, semesterId } : 'skip'
	);
	const settingsQuery = useEslQuery(api.esl.classroom.getSettings, () => ({ classId }));

	const classBehaviors = $derived(settingsQuery.data?.behaviors ?? DEFAULT_CLASSROOM_BEHAVIORS);
	const resolvedLastClassDate = $derived(
		scheduledLastClassDate ?? (sessionDatesQuery.data ?? []).find((d) => d <= todayDate) ?? null
	);

	let selectedDateOverride = $state<string | null>(null);
	const defaultSelectedDate = $derived(
		!isDuringClass && resolvedLastClassDate ? resolvedLastClassDate : todayDate
	);
	const selectedDate = $derived(selectedDateOverride ?? defaultSelectedDate);

	const sessionQuery = useEslQuery(api.esl.classroom.getSession, () => ({
		classId,
		date: selectedDate
	}));

	const notesQuery = useEslQuery(api.esl.notes.listByClass, () =>
		isAssignedTeacher ? { classId } : 'skip'
	);

	const sessionDates = $derived.by(() => {
		const dates = new SvelteSet<string>([todayDate]);
		if (resolvedLastClassDate) dates.add(resolvedLastClassDate);
		for (const date of sessionDatesQuery.data ?? []) {
			dates.add(date);
		}
		return [...dates].sort((a, b) => b.localeCompare(a));
	});

	const studentById = $derived(new Map(filteredStudents.map((student) => [student._id, student])));

	const entryByStudentId = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, SessionEntry>();
		for (const entry of sessionQuery.data?.entries ?? []) {
			map.set(entry.studentId, entry);
		}
		return map;
	});

	const eventsByStudentId = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, HistoryEventRow[]>();
		for (const ev of sessionQuery.data?.behaviorEvents ?? []) {
			const list = map.get(ev.studentId) ?? [];
			list.push({ kind: 'behavior', event: ev });
			map.set(ev.studentId, list);
		}
		for (const ev of sessionQuery.data?.redemptionEvents ?? []) {
			const list = map.get(ev.studentId) ?? [];
			list.push({ kind: 'redemption', event: ev });
			map.set(ev.studentId, list);
		}
		for (const list of map.values()) {
			list.sort(
				(a, b) => b.event.at - a.event.at || b.event.eventId.localeCompare(a.event.eventId)
			);
		}
		return map;
	});

	const savedNotesByDate = $derived.by(() => {
		const map = new SvelteMap<string, string>();
		for (const note of notesQuery.data ?? []) {
			map.set(note.date, note.text);
		}
		return map;
	});

	const draftNotesByDate = new SvelteMap<string, string>();
	const savedNoteText = $derived(savedNotesByDate.get(selectedDate) ?? '');
	const noteText = $derived(draftNotesByDate.get(selectedDate) ?? savedNoteText);
	const noteDirty = $derived(draftNotesByDate.has(selectedDate) && noteText !== savedNoteText);

	const expandedStudents = new SvelteSet<Id<'esl_students'>>();
	let modalTarget = $state<{
		student: SeatingStudent;
		polarity: ClassroomBehaviorPolarity;
	} | null>(null);
	let awarding = $state(false);
	let reversingEventId = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let savingNote = $state(false);
	let noteSavedAt = $state<number | null>(null);
	let pendingStudentKey = $state<string | null>(null);

	const timeFormatter = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Taipei',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});

	function formatEventTime(at: number): string {
		const raw = timeFormatter.format(new Date(at));
		return raw.startsWith('24:') ? `00:${raw.slice(3)}` : raw;
	}

	function newOpId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
	}

	function formatDateLabel(date: string): string {
		const formatted = formatEslMonthDay(date);
		if (date === resolvedLastClassDate && date === todayDate) {
			return `Last class · Today (${formatted})`;
		}
		if (date === resolvedLastClassDate) {
			return `Last class (${formatted})`;
		}
		return date === todayDate ? `Today (${formatted})` : formatted;
	}

	function toErrorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
	}

	function toggleExpanded(studentId: Id<'esl_students'>) {
		if (expandedStudents.has(studentId)) expandedStudents.delete(studentId);
		else expandedStudents.add(studentId);
	}

	async function awardBehaviorForStudent(payload: {
		polarity: ClassroomBehaviorPolarity;
		points: number;
		behaviorId?: string;
		label: string;
		isTemp: boolean;
	}) {
		if (!canEdit || !semesterId || !modalTarget || awarding) return;
		errorMessage = null;
		awarding = true;
		const studentId = modalTarget.student._id;
		try {
			await client.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: selectedDate,
				opId: newOpId(),
				studentIds: [studentId],
				polarity: payload.polarity,
				points: payload.points,
				...(payload.behaviorId ? { behaviorId: payload.behaviorId } : {}),
				label: payload.label,
				isTemp: payload.isTemp
			});
			modalTarget = null;
			expandedStudents.add(studentId);
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			awarding = false;
		}
	}

	async function reverseEvent(row: HistoryEventRow) {
		if (!canEdit || reversingEventId !== null) return;
		errorMessage = null;
		reversingEventId = row.event.eventId;
		try {
			if (row.kind === 'redemption') {
				await client.mutation(api.esl.classroom.reverseRedemptionEvent, {
					classId,
					date: selectedDate,
					eventId: row.event.eventId
				});
			} else {
				await client.mutation(api.esl.classroom.reverseBehaviorEvent, {
					classId,
					date: selectedDate,
					eventId: row.event.eventId
				});
			}
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			reversingEventId = null;
		}
	}

	async function updateEntry(
		studentId: Id<'esl_students'>,
		patch: {
			att?: AttendanceValue;
			plus?: number;
			minus?: number;
			noBook?: boolean;
			noHw?: boolean;
		},
		key: string
	) {
		if (!canEdit || !semesterId) return;
		errorMessage = null;
		pendingStudentKey = key;
		try {
			await client.mutation(api.esl.classroom.updateHistoryEntry, {
				classId,
				semesterId,
				date: selectedDate,
				studentId,
				...patch
			});
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			if (pendingStudentKey === key) pendingStudentKey = null;
		}
	}

	function handleAttendanceChange(studentId: Id<'esl_students'>, value: string) {
		if (value !== 'present' && value !== 'late' && value !== 'excused_late' && value !== 'absent') {
			return;
		}
		void updateEntry(studentId, { att: value }, `${studentId}:att`);
	}

	async function saveNote() {
		if (!isAssignedTeacher || savingNote) return;
		errorMessage = null;
		savingNote = true;
		const date = selectedDate;
		const text = noteText;
		try {
			await client.mutation(api.esl.notes.upsert, {
				classId,
				date,
				text
			});
			draftNotesByDate.delete(date);
			noteSavedAt = Date.now();
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			savingNote = false;
		}
	}
</script>

<div class="flex flex-col gap-4" data-testid="private-history.root">
	{#if errorMessage}
		<div
			role="alert"
			data-testid="private-history.error"
			class="border-destructive/40 bg-destructive/10 text-destructive flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
		>
			<div class="flex items-start gap-2">
				<AlertCircle class="mt-0.5 size-4 shrink-0" />
				<span>{errorMessage}</span>
			</div>
			<button
				type="button"
				class="text-xs font-medium underline underline-offset-2"
				onclick={() => {
					errorMessage = null;
				}}
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if !semesterId}
		<div
			class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm"
		>
			No semester resolved for this class date, so history cannot be loaded.
		</div>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Session dates">
				<Calendar class="text-muted-foreground mr-1 size-4 shrink-0" />
				{#each sessionDates as date (date)}
					<button
						type="button"
						aria-pressed={selectedDate === date}
						data-testid={`private-history.date-${date}`}
						class={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
							selectedDate === date
								? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-emerald-950'
								: 'border-border bg-background text-foreground hover:bg-muted'
						}`}
						onclick={() => {
							selectedDateOverride = date;
							noteSavedAt = null;
						}}
					>
						{formatDateLabel(date)}
					</button>
				{/each}
			</div>

			<Button
				variant="outline"
				size="sm"
				data-testid="private-history.view-board"
				disabled={!onVisitDate}
				onclick={() => {
					onVisitDate?.(selectedDate);
				}}
			>
				<ExternalLink class="size-3.5" />
				View Class Board
			</Button>
		</div>

		<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<div class="border-border bg-card overflow-x-auto rounded-lg border">
				{#if sessionQuery.isLoading}
					<p class="text-muted-foreground p-6 text-sm">Loading session…</p>
				{:else if filteredStudents.length === 0}
					<p class="text-muted-foreground p-6 text-sm">
						{searchActive ? 'No students match your search.' : 'No active students in this class.'}
					</p>
				{:else}
					<table class="w-full min-w-[600px] border-collapse text-sm">
						<thead>
							<tr
								class="border-border bg-muted/50 text-muted-foreground border-b text-left text-xs"
							>
								<th class="px-3 py-2.5 font-medium">Student</th>
								<th class="px-3 py-2.5 font-medium">Attendance</th>
								<th class="px-3 py-2.5 text-center font-medium">+ Points</th>
								<th class="px-3 py-2.5 text-center font-medium">− Points</th>
								<th class="px-3 py-2.5 text-center font-medium">M (Book)</th>
								<th class="px-3 py-2.5 text-center font-medium">W (HW)</th>
							</tr>
						</thead>
						<tbody class="divide-border divide-y">
							{#each filteredStudents as student (student._id)}
								{const entry = $derived(entryByStudentId.get(student._id))}
								{const att = $derived(entry?.att ?? '')}
								{const plus = $derived(entry?.plus ?? 0)}
								{const minus = $derived(entry?.minus ?? 0)}
								{const noBook = $derived(entry?.noBook ?? false)}
								{const noHw = $derived(entry?.noHw ?? false)}
								{const studentEvents = $derived(eventsByStudentId.get(student._id) ?? [])}
								{const expanded = $derived(expandedStudents.has(student._id))}
								<tr
									data-testid={`private-history.row.${student._id}`}
									class="hover:bg-muted/30 transition-colors"
								>
									<td class="px-3 py-2">
										<div class="flex items-center gap-1.5">
											<span class="font-medium"
												>{studentDisplayName(student, labelByStudentId)}</span
											>
											{#if studentEvents.length > 0}
												<button
													type="button"
													aria-expanded={expanded}
													aria-label={`${expanded ? 'Hide' : 'Show'} behavior events for ${studentDisplayName(student, labelByStudentId)}`}
													data-testid={`private-history.expand.${student._id}`}
													class="border-border bg-muted/60 hover:bg-muted inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
													onclick={() => toggleExpanded(student._id)}
												>
													{studentEvents.length}
													{#if expanded}
														<ChevronUp class="size-3" aria-hidden="true" />
													{:else}
														<ChevronDown class="size-3" aria-hidden="true" />
													{/if}
												</button>
											{/if}
										</div>
										<div class="text-muted-foreground text-xs">
											{#if student.englishName}{student.englishName} ·
											{/if}{student.chineseName} ·
											{student.schoolStudentId}
										</div>
									</td>
									<td class="px-3 py-2">
										<div class="flex flex-wrap items-center gap-1.5">
											<select
												aria-label={`Attendance for ${studentDisplayName(student, labelByStudentId)}`}
												value={att}
												disabled={!canEdit || pendingStudentKey === `${student._id}:att`}
												class="border-input bg-background focus-visible:ring-ring h-8 rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
												onchange={(event) => {
													handleAttendanceChange(student._id, event.currentTarget.value);
												}}
											>
												<option value="" disabled>Unmarked</option>
												<option value="present">Present</option>
												<option value="late">Late</option>
												<option value="excused_late">Excused Late</option>
												<option value="absent">Absent</option>
											</select>
											{#if (att === 'late' || att === 'excused_late') && entry?.lateAt}
												<span
													data-testid={`private-history.late-time.${student._id}`}
													class={[
														'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums',
														att === 'excused_late'
															? 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-100'
															: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100'
													]}
												>
													{formatEventTime(entry.lateAt)}
												</span>
											{/if}
										</div>
									</td>
									<td class="px-3 py-2">
										<div class="flex items-center justify-center gap-1.5">
											<span
												class="w-7 text-center font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
											>
												+{plus}
											</span>
											<button
												type="button"
												aria-label={`Add positive behavior for ${studentDisplayName(student, labelByStudentId)}`}
												data-testid={`private-history.add-pos.${student._id}`}
												disabled={!canEdit}
												class="inline-flex size-7 items-center justify-center rounded border border-emerald-500/40 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
												onclick={() => {
													modalTarget = { student, polarity: 'positive' };
												}}
											>
												<Plus class="size-3" />
											</button>
										</div>
									</td>
									<td class="px-3 py-2">
										<div class="flex items-center justify-center gap-1.5">
											<span
												class="w-7 text-center font-mono text-xs font-semibold text-rose-700 tabular-nums dark:text-rose-300"
											>
												−{minus}
											</span>
											<button
												type="button"
												aria-label={`Add negative behavior for ${studentDisplayName(student, labelByStudentId)}`}
												data-testid={`private-history.add-neg.${student._id}`}
												disabled={!canEdit}
												class="inline-flex size-7 items-center justify-center rounded border border-rose-500/40 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:text-rose-300 dark:hover:bg-rose-950"
												onclick={() => {
													modalTarget = { student, polarity: 'negative' };
												}}
											>
												<Minus class="size-3" />
											</button>
										</div>
									</td>
									<td class="px-3 py-2 text-center">
										<input
											type="checkbox"
											aria-label={`No book for ${studentDisplayName(student, labelByStudentId)}`}
											checked={noBook}
											disabled={!canEdit || pendingStudentKey === `${student._id}:noBook`}
											class="size-4 cursor-pointer rounded border accent-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
											onchange={(event) => {
												void updateEntry(
													student._id,
													{ noBook: event.currentTarget.checked },
													`${student._id}:noBook`
												);
											}}
										/>
									</td>
									<td class="px-3 py-2 text-center">
										<input
											type="checkbox"
											aria-label={`No homework for ${studentDisplayName(student, labelByStudentId)}`}
											checked={noHw}
											disabled={!canEdit || pendingStudentKey === `${student._id}:noHw`}
											class="size-4 cursor-pointer rounded border accent-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
											onchange={(event) => {
												void updateEntry(
													student._id,
													{ noHw: event.currentTarget.checked },
													`${student._id}:noHw`
												);
											}}
										/>
									</td>
								</tr>
								{#if expanded && studentEvents.length > 0}
									<tr class="bg-muted/25">
										<td colspan="6" class="px-4 py-2.5">
											<ul
												class="flex flex-col gap-1.5"
												data-testid={`private-history.events.${student._id}`}
											>
												{#each studentEvents as row (`${row.kind}:${row.event.eventId}`)}
													{const ev = $derived(row.event)}
													{const reversed = $derived(ev.reversedAt !== undefined)}
													{const isRedemption = $derived(row.kind === 'redemption')}
													{const isPositive = $derived(
														row.kind === 'behavior' && row.event.polarity === 'positive'
													)}
													<li
														data-testid={`private-history.event.${ev.eventId}`}
														class={[
															'flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs',
															reversed
																? 'border-border/60 bg-muted/50 opacity-65'
																: 'border-border bg-background'
														]}
													>
														<div class="flex min-w-0 items-center gap-2">
															<span class="text-muted-foreground font-mono tabular-nums">
																{formatEventTime(ev.at)}
															</span>
															<span
																class={[
																	'rounded-full px-1.5 py-0.5 font-bold tabular-nums',
																	reversed
																		? 'bg-muted text-muted-foreground line-through'
																		: isRedemption
																			? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100'
																			: isPositive
																				? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100'
																				: 'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-100'
																]}
															>
																{isPositive ? '+' : '−'}{ev.points}
															</span>
															<span class={['font-medium', reversed && 'line-through']}>
																{ev.label}{#if row.kind === 'redemption' && row.event.swapWithStudentId}
																	{const partner = $derived(
																		studentById.get(row.event.swapWithStudentId)
																	)}
																	(with {labelByStudentId.get(row.event.swapWithStudentId) ??
																		(partner
																			? studentDisplayName(partner, labelByStudentId)
																			: (row.event.swapWithSchoolStudentId ?? ''))}){/if}
															</span>
															{#if isRedemption}
																<span
																	class="rounded border border-amber-500/40 bg-amber-50 px-1 text-[10px] font-semibold text-amber-800 uppercase dark:bg-amber-950/60 dark:text-amber-200"
																>
																	Redeem
																</span>
															{/if}
															{#if ev.isTemp}
																<span
																	class="border-border bg-muted text-muted-foreground rounded border px-1 text-[10px] font-semibold uppercase"
																>
																	Temp
																</span>
															{/if}
														</div>
														{#if reversed}
															<span
																class="text-muted-foreground border-border rounded-full border px-2 py-0.5 text-[10px] font-semibold"
															>
																Reversed
															</span>
														{:else if canEdit}
															<button
																type="button"
																disabled={reversingEventId !== null}
																data-testid={`private-history.reverse.${ev.eventId}`}
																class="border-border hover:bg-muted inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-semibold disabled:opacity-50"
																onclick={() => {
																	void reverseEvent(row);
																}}
															>
																<Undo2 class="size-3" aria-hidden="true" />
																Reverse
															</button>
														{/if}
													</li>
												{/each}
											</ul>
										</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				{/if}
			</div>

			<aside class="border-border bg-card flex h-fit flex-col gap-3 rounded-lg border p-4">
				<div class="flex items-center justify-between gap-2">
					<h3 class="text-sm font-semibold">Lesson note</h3>
					<span class="text-muted-foreground text-xs">{formatEslMonthDay(selectedDate)}</span>
				</div>

				{#if isAssignedTeacher}
					<p class="text-muted-foreground text-xs">
						Synced directly with your Calendar notes for this date.
					</p>
					<textarea
						aria-label={`Lesson note for ${formatEslMonthDay(selectedDate)}`}
						data-testid="private-history.note-input"
						rows="8"
						value={noteText}
						disabled={notesQuery.isLoading || savingNote}
						placeholder="Write private notes for this lesson…"
						class="border-input bg-background placeholder:text-muted-foreground focus-visible:ring-ring w-full resize-y rounded-md border p-2.5 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
						oninput={(event) => {
							draftNotesByDate.set(selectedDate, event.currentTarget.value);
							noteSavedAt = null;
						}}></textarea>
					<div class="flex items-center justify-between gap-2">
						<span class="text-muted-foreground text-xs">
							{#if noteDirty}
								Unsaved changes
							{:else if noteSavedAt !== null}
								<span class="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
									<Check class="size-3.5" />
									Saved
								</span>
							{/if}
						</span>
						<Button
							size="sm"
							data-testid="private-history.save-note"
							disabled={savingNote || !noteDirty}
							onclick={saveNote}
						>
							<Save class="size-3.5" />
							{savingNote ? 'Saving…' : 'Save note'}
						</Button>
					</div>
				{:else}
					<div
						data-testid="private-history.notes-restricted"
						class="border-border bg-muted/40 text-muted-foreground flex items-start gap-2 rounded-md border border-dashed p-3 text-xs"
					>
						<Lock class="mt-0.5 size-4 shrink-0" />
						<span>Private lesson notes are only visible and editable by the assigned teacher.</span>
					</div>
				{/if}
			</aside>
		</div>
	{/if}
</div>

<BehaviorAwardModal
	open={modalTarget !== null}
	polarity={modalTarget?.polarity ?? 'positive'}
	targetLabels={modalTarget ? [studentDisplayName(modalTarget.student, labelByStudentId)] : []}
	behaviors={classBehaviors}
	busy={awarding}
	onSelectPreset={(preset) => {
		void awardBehaviorForStudent({
			polarity: preset.polarity,
			points: preset.points,
			behaviorId: preset.id,
			label: preset.label,
			isTemp: false
		});
	}}
	onSubmitCustom={(points, label) => {
		if (!modalTarget) return;
		void awardBehaviorForStudent({
			polarity: modalTarget.polarity,
			points,
			label,
			isTemp: true
		});
	}}
	onClose={() => {
		modalTarget = null;
	}}
/>
