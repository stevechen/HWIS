<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { ChevronDown, MapPin, NotebookPen, Timer, Users, Plus } from '@lucide/svelte';
	import type { ScheduleDayRow } from '$convex/shared/esl';
	import { buttonLabel, currentRowNow, isOffTime, nextRemainingRow } from './calendar-now';
	import { marked } from 'marked';
	import {
		calendarClassLabel,
		formatDay,
		slash,
		sortClassOptions,
		type CalendarCardStatus,
		type CalendarWeekFragment
	} from './calendar-weeks';
	import {
		computeCalendarLayout,
		type CalendarLayoutResult
	} from '$lib/components/esl/calendar-layout/adapter';
	import LessonNoteDialog from '$lib/components/esl/LessonNoteDialog.svelte';

	/**
	 * The teacher's per-class semester calendar (ticket #196): week-keyed
	 * semester rows, roomy date cards with note preview, sticky toolbar with
	 * the class title as the class menu. Presentational only — rows arrive from the
	 * `teacherDays` join via `buildCalendarFragments`, notes arrive as a
	 * `date → text` map that degrades to empty while the query loads, and
	 * saves leave through `onSaveNote`. No runtime Convex imports, so tests drive
	 * it entirely through props. Off and no-class day cards carry no note
	 * preview — there is nothing to annotate on a day without class.
	 */

	export interface CalendarClassOption {
		id: string;
		name: string;
		short: string;
		type: string;
		room: string | null;
		headcount: number;
	}

	let {
		classes = [],
		selectedClassId = '',
		semesterLabel = '',
		today = '',
		allRows = [],
		fragments = [],
		nextDate = null,
		notes = {},
		onSelectClass = () => {},
		onSaveNote = () => {}
	}: {
		classes?: CalendarClassOption[];
		selectedClassId?: string;
		semesterLabel?: string;
		today?: string;
		allRows?: ScheduleDayRow[];
		fragments?: CalendarWeekFragment[];
		nextDate?: string | null;
		notes?: Record<string, string>;
		onSelectClass?: (classId: string) => void;
		onSaveNote?: (date: string, text: string) => void;
	} = $props();

	const layout = $derived(
		computeCalendarLayout({
			classes,
			selectedClassId,
			fragments,
			today,
			nextDate
		})
	);

	const selected = $derived(layout.selected);

	// The dropdown reads alphabetically, independent of the order rows arrive.
	const menuClasses = $derived(sortClassOptions(classes));

	const allWeekdays = $derived(layout.allWeekdays);

	let menuOpen = $state(false);

	// Dialog state
	let dialogOpen = $state(false);
	let dialogDate = $state('');
	let dialogWeekday = $state('');
	let dialogInitialContent = $state('');

	// "Current Class" no-class dialog
	let noClassDialogOpen = $state(false);
	let noClassNextDate = $state<string | null>(null);
	let noClassNextClassId = $state<string | null>(null);

	function chip(status: CalendarCardStatus): string {
		switch (status) {
			case 'off':
				return 'bg-stone-700 text-white dark:bg-stone-500';
			case 'no_class':
			case 'partial':
				return 'bg-amber-200 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200';
			case 'exam':
				return 'bg-red-600 text-white';
			case 'g9_mock':
				return 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200';
			case 'oral':
				return 'bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-200';
			default:
				return '';
		}
	}

	function sameMonth(
		left: CalendarWeekFragment['cards'][number] | undefined,
		right: CalendarWeekFragment['cards'][number]
	): boolean {
		return left?.date.slice(0, 7) === right.date.slice(0, 7);
	}

	function cardFor(fragment: CalendarWeekFragment | undefined, weekday: string) {
		return fragment?.cards.find((card) => card.weekdayLabel === weekday);
	}

	function monthDividerClass(
		fragmentIndex: number,
		fragment: CalendarWeekFragment,
		day: string,
		card: CalendarWeekFragment['cards'][number]
	): string {
		const dayIndex = allWeekdays.indexOf(day);
		const left = dayIndex > 0 ? cardFor(fragment, allWeekdays[dayIndex - 1]) : undefined;
		const above = cardFor(fragments[fragmentIndex - 1], day);
		const isNewMonthLeft = left !== undefined && !sameMonth(left, card);
		const isNewMonthAbove = above !== undefined && !sameMonth(above, card);

		return [
			isNewMonthLeft && dayIndex > 0 ? 'month-boundary-left' : '',
			isNewMonthAbove ? 'month-boundary-top' : ''
		]
			.filter(Boolean)
			.join(' ');
	}

	function showMonth(date: string): boolean {
		const cards = fragments.flatMap((fragment) => fragment.cards);
		const index = cards.findIndex((card) => card.date === date);
		return index === 0 || cards[index - 1]?.date.slice(0, 7) !== date.slice(0, 7);
	}

	function countdownLabel(countdown: string): string {
		return countdown.replace(/^Class (.+?) to .+$/, '$1');
	}

	function label(status: CalendarCardStatus, cause?: string | null): string {
		switch (status) {
			case 'off':
				return '🎉 Off';
			case 'no_class':
			case 'partial':
				return 'No-class';
			case 'exam':
				return cause ?? 'Exam';
			case 'g9_mock':
				return 'Mock';
			case 'oral':
				return 'Oral Exam';
			default:
				return '';
		}
	}

	function cellTone(status: CalendarCardStatus, past: boolean): string {
		const base =
			status === 'exam' || status === 'g9_mock'
				? 'bg-red-50 dark:bg-red-950/30'
				: status === 'teaching' || status === 'partial' || status === 'oral'
					? 'bg-card'
					: 'bg-muted';
		return past ? `${base} opacity-80 saturate-50` : base;
	}

	function currentWeek(): number {
		return layout.currentWeek;
	}

	async function scrollToWeek(week: number) {
		await tick();
		document.getElementById(`week-${week}`)?.scrollIntoView({ block: 'center' });
	}

	// A 30-second clock keeps the toolbar label honest across bells and
	// recesses. It never re-runs the one-shot load navigation.
	let now = $state(new Date());
	const classButtonText = $derived(buttonLabel(allRows, now));

	$effect(() => {
		const id = setInterval(() => {
			now = new Date();
		}, 30_000);
		return () => clearInterval(id);
	});

	async function scrollToCard(date: string): Promise<void> {
		await tick();
		const card = document.querySelector<HTMLElement>(`[data-date="${date}"]`);
		card?.closest('section')?.scrollIntoView({ block: 'center' });
		if (card) {
			card.classList.add('ring-2', 'ring-emerald-500');
			setTimeout(() => card.classList.remove('ring-2', 'ring-emerald-500'), 2000);
		}
	}

	async function jumpToRow(row: ScheduleDayRow): Promise<void> {
		if (row.classId !== selectedClassId) {
			onSelectClass(row.classId);
			await tick();
		}
		await scrollToCard(row.date);
	}

	function setCurrentClass(): void {
		const at = new Date();
		const current = currentRowNow(allRows, at);
		if (current) {
			void jumpToRow(current);
			return;
		}

		const next = nextRemainingRow(allRows, at);
		if (next) {
			void jumpToRow(next);
			return;
		}

		noClassNextDate = null;
		noClassNextClassId = null;
		noClassDialogOpen = true;
	}

	function runInitialNavigation(): void {
		const at = new Date();
		if (isOffTime(at)) {
			// After 5pm is planning time: leave the calendar on the current
			// week, with no class jump and no dialog.
			void scrollToWeek(currentWeek());
			return;
		}

		const current = currentRowNow(allRows, at);
		if (current) {
			void jumpToRow(current);
			return;
		}

		// Not in a class period: ask before moving anywhere, and leave the
		// calendar on the current week while the dialog is open.
		void scrollToWeek(currentWeek());
		const next = nextRemainingRow(allRows, at);
		noClassNextDate = next?.date ?? null;
		noClassNextClassId = next?.classId ?? null;
		noClassDialogOpen = true;
	}

	function handleNoClassJump(): void {
		if (noClassNextDate && noClassNextClassId) {
			const row = allRows.find(
				(candidate) =>
					candidate.classId === noClassNextClassId && candidate.date === noClassNextDate
			);
			if (row) void jumpToRow(row);
		}
		noClassDialogOpen = false;
	}

	function onKey(event: KeyboardEvent) {
		if (event.key === 'Escape') menuOpen = false;
	}

	function openNoteDialog(date: string, weekday: string) {
		dialogDate = date;
		dialogWeekday = weekday;
		dialogInitialContent = notes[date] ?? '';
		dialogOpen = true;
	}

	function handleSaveNote(content: string) {
		onSaveNote?.(dialogDate, content);
		dialogOpen = false;
	}

	function handleCloseDialog() {
		dialogOpen = false;
	}

	function formatWeekday(dateStr: string): string {
		const [year, month, day] = dateStr.split('-').map(Number);
		const d = new Date(year, month - 1, day);
		return d.toLocaleDateString('en-US', { weekday: 'long' });
	}

	// Render note preview as clamped Markdown
	function renderNotePreview(text: string): string {
		if (!text.trim()) return '';
		const html = marked.parse(text, { async: false });
		return html as string;
	}

	function getClampedPreview(text: string): string {
		if (!text.trim()) return '';
		// Strip markdown syntax for preview
		const plain = text
			.replace(/^#{1,3}\s+/gm, '') // headings
			.replace(/\*\*(.+?)\*\*/g, '$1') // bold
			.replace(/\*(.+?)\*/g, '$1') // italic
			.replace(/`(.+?)`/g, '$1') // code
			.replace(/^[\s]*[-*]\s+/gm, '• ') // bullet lists
			.replace(/^[\s]*\d+\.\s+/gm, '') // numbered lists
			.replace(/^>\s+/gm, '') // blockquotes
			.trim();
		return plain.length > 200 ? plain.slice(0, 200) + '…' : plain;
	}

	onMount(() => {
		scrollToWeek(currentWeek());
	});

	// One-shot load navigation: wait until the class rows are ready, then run
	// once. A plain flag (not $state) keeps this from re-arming on the clock
	// tick or on the class switch it performs.
	let autoNavAttempted = false;
	$effect(() => {
		if (autoNavAttempted || allRows.length === 0) return;
		autoNavAttempted = true;
		runInitialNavigation();
	});

	function closeMenuOnOutside(event: MouseEvent) {
		const target = event.target as HTMLElement | null;
		if (!target || !menuOpen) return;
		const button = document.querySelector('.anchor-menu');
		const menu = document.querySelector('.class-menu');
		if (button && menu && !button.contains(target) && !menu.contains(target)) {
			menuOpen = false;
		}
	}

	onMount(() => {
		document.addEventListener('click', closeMenuOnOutside);
		return () => document.removeEventListener('click', closeMenuOnOutside);
	});
</script>

<svelte:window onkeydown={onKey} />

<div data-testid="teacher-calendar.root">
	{#if selected}
		<div
			class="bg-card/95 sticky top-13.5 z-50 -mx-4 border-b border-emerald-900/10 px-4 py-1 shadow-sm backdrop-blur sm:-mx-8 sm:px-8"
		>
			<div class="flex min-w-0 items-center gap-x-3">
				<h1
					class="flex min-w-0 items-center gap-x-2 text-lg font-bold text-emerald-900 dark:text-emerald-100"
				>
					<button
						class="anchor-menu hover:bg-muted flex min-w-0 cursor-pointer items-center gap-x-2 rounded-[10px] px-1.5 py-0.5 text-left focus-visible:ring-2 focus-visible:ring-emerald-600"
						style="anchor-name: --class-menu;"
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						onclick={() => (menuOpen = !menuOpen)}
					>
						<span class="truncate">{calendarClassLabel(selected.short, selected.type)}</span>
						<ChevronDown
							class="size-4 shrink-0 text-emerald-800 dark:text-emerald-200"
							aria-hidden="true"
						/>
					</button>
					<span class="inline-flex shrink-0 items-center gap-1 text-sm font-normal">
						<Users class="size-4 shrink-0" aria-hidden="true" />
						{selected.headcount}
					</span>
					<span class="inline-flex shrink-0 items-center gap-1 text-sm font-normal">
						<MapPin class="size-4 shrink-0" aria-hidden="true" />
						{selected.room ?? 'No room'}
					</span>
				</h1>
				<div class="relative flex shrink-0 items-center gap-2">
					<button
						class="shrink-0 rounded-full border border-emerald-700 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-100 dark:hover:bg-emerald-900/40"
						onclick={() => scrollToWeek(currentWeek())}>● Today</button
					>
					<button
						class="rounded-full border border-emerald-700 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-100 dark:hover:bg-emerald-900/40"
						onclick={() => setCurrentClass()}
					>
						{classButtonText}
					</button>
				</div>
			</div>
			{#if allWeekdays.length > 0}
				<div class="border-border bg-muted border-b">
					<div
						class="calendar-grid bg-muted grid grid-cols-[10rem_repeat(var(--day-count),minmax(0,1fr))] gap-0 p-0"
						style="--day-count: {allWeekdays.length}"
					>
						<div
							class="flex w-40 shrink-0 items-center justify-center bg-emerald-800 py-3 text-xs font-bold text-white"
						>
							Week
						</div>
						{#each allWeekdays as day}
							{@const weekdayCard = fragments
								.flatMap((fragment) => fragment.cards)
								.find((card) => card.weekdayLabel === day)}
							<div
								class="flex items-center justify-center gap-1 bg-emerald-800 px-3 py-2 text-sm font-semibold tracking-wider text-white uppercase"
							>
								{day}
								<span class="hidden font-normal text-emerald-200 lg:inline"
									>{weekdayCard ? ` P${weekdayCard.period}` : ''}</span
								>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<!--
		Outside the sticky toolbar on purpose: `backdrop-filter` makes an
		ancestor the containing block for `position: fixed`, which would pin
		the menu to the toolbar instead of the viewport and defeat the
		overflow-safe fallbacks below.
	-->
	{#if menuOpen && selected}
		<div
			role="menu"
			aria-label="Classes"
			class="class-menu bg-card w-56 overflow-y-auto rounded-xl [box-shadow:0_10px_15px_-3px_#0000001a,0_4px_6px_-4px_#0000001a] [border:1px_solid_var(--border)]"
			style="position-anchor: --class-menu;"
		>
			{#each menuClasses as option (option.id)}
				<button
					role="menuitemradio"
					aria-checked={option.id === selected.id}
					class="hover:bg-muted flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm {option.id ===
					selected.id
						? 'font-bold text-emerald-900 dark:text-emerald-100'
						: ''}"
					onclick={() => {
						onSelectClass(option.id);
						menuOpen = false;
					}}
				>
					<span class="w-5 shrink-0">{option.id === selected.id ? '✓' : ''}</span>
					{calendarClassLabel(option.short, option.type)}
				</button>
			{/each}
		</div>
	{/if}

	<div class="border-border bg-card overflow-hidden border-x border-b">
		{#each fragments as fragment, index (`w${fragment.weekIndex}`)}
			{@const cardsByWeekday = Object.groupBy(fragment.cards, (card) => card.weekdayLabel)}
			<section
				id="week-{fragment.weekIndex}"
				data-testid="teacher-calendar.week-{fragment.weekIndex}"
			>
				<div
					class="calendar-grid bg-muted grid grid-cols-[10rem_repeat(var(--day-count),minmax(0,1fr))] grid-rows-[1fr] gap-0 p-0"
					style="--day-count: {allWeekdays.length}"
				>
					<!-- Week number column with stacked announcement chips -->
					<div
						class="border-border flex w-40 shrink-0 flex-col items-start justify-start gap-1 border-r bg-emerald-800 p-2 text-emerald-100"
					>
						<p class="w-full text-center text-sm font-light text-white">
							{fragment.weekIndex}
						</p>
						{#each fragment.banners as banner (`${banner.title}|${banner.windowStart}|${banner.windowEnd}`)}
							<span
								class="wrap-break-words mx-1 w-[calc(100%-0.5rem)] rounded bg-indigo-200 px-2 py-1 text-center text-[10px] leading-tight font-semibold text-indigo-900 dark:bg-indigo-800 dark:text-indigo-100"
								title="{banner.title} · {slash(banner.windowStart)}–{slash(banner.windowEnd)}"
							>
								{banner.title}
								<br />
								{slash(banner.windowStart)}–{slash(banner.windowEnd)}
							</span>
						{/each}
					</div>
					<!-- Day cells container spanning day columns -->
					<div
						class="calendar-days-grid grid grid-cols-[repeat(var(--day-count),minmax(0,1fr))] gap-px"
						style="--day-count: {allWeekdays.length}; grid-column: 2 / -1; background-color: rgb(231 229 228);"
					>
						{#each allWeekdays as day}
							<!-- Flex column so each card stretches to the week-row height:
							the tone fill and past hatch then cover the whole cell even
							when the card content (e.g. no note box on an off day) is
							shorter than its neighbours. -->
							<div class="bg-card flex min-h-30 min-w-0 flex-col">
								{#each cardsByWeekday[day] ?? [] as card, cardIndex (`${card.date}-p${card.period}`)}
									{@const newMonth =
										cardIndex > 0 &&
										(cardsByWeekday[day] ?? [])[cardIndex - 1].date.slice(0, 7) !==
											card.date.slice(0, 7)}
									<article
										data-testid="teacher-calendar.card-{card.date}"
										data-date={card.date}
										class="calendar-cell relative flex-1 p-1 {cellTone(
											card.status,
											card.past
										)} {monthDividerClass(index, fragment, day, card)}"
									>
										{#if card.past}
											<div
												class="past-hatch"
												data-testid="teacher-calendar.past-{card.date}"
												aria-hidden="true"
											></div>
										{/if}
										<header class="relative flex min-h-5 flex-wrap items-center gap-1.5 pr-1">
											<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
												{#if card.countdown}
													<span
														class="inline-flex shrink-0 items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800 dark:bg-sky-950/30 dark:text-sky-200"
													>
														<Timer class="size-3.5" aria-label="Classes until exam" />
														{countdownLabel(card.countdown)}
													</span>
												{/if}
												{#if card.status !== 'teaching'}
													<span class="rounded px-1.5 py-0.5 text-xs font-bold {chip(card.status)}">
														{label(card.status, card.cause)}
													</span>
												{/if}
											</div>
											{#if card.cause && card.status !== 'off' && card.status !== 'exam' && card.status !== 'oral'}
												<span
													class="text-muted-foreground mx-2 min-w-0 shrink truncate text-center text-xs font-semibold"
													title={card.cause}
												>
													{card.cause}
												</span>
											{/if}
											{#if card.isToday}
												<span
													class="shrink-0 rounded-full bg-gradient-to-r from-amber-400 via-rose-500 to-fuchsia-600 px-2 py-0.5 text-sm font-bold text-white"
												>
													{formatDay(card.date, true)}
												</span>
											{:else if nextDate !== null && card.date === nextDate}
												<span class="rounded bg-sky-600 px-1.5 py-0.5 text-xs font-bold text-white"
													>Next →</span
												>
											{/if}
											{#if showMonth(card.date) && !card.isToday}
												<span
													class="shrink-0 rounded-full bg-stone-500 px-1.5 py-0.5 text-sm font-semibold text-white"
												>
													{formatDay(card.date, true)}
												</span>
											{:else if !card.isToday}
												<span class="text-foreground shrink-0 text-sm font-semibold">
													{formatDay(card.date, false)}
												</span>
											{/if}
										</header>
										{#each card.badges as badge (badge)}
											{#if card.status !== 'oral'}
												<p class="mt-1 text-xs text-indigo-700 dark:text-indigo-300">{badge}</p>
											{/if}
										{/each}
										{#each card.dues as due (`${due.title}|${due.windowStart}`)}
											<p class="mt-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
												{due.title} · {slash(due.windowStart)}–{slash(due.windowEnd)}
											</p>
										{/each}
										{#if card.status !== 'off' && card.status !== 'no_class'}
											<div class="mt-2 grow">
												{#if notes[card.date]?.trim()}
													<button
														type="button"
														class="hover:bg-muted w-full min-w-0 overflow-hidden rounded p-2 text-left transition-colors"
														onclick={() => openNoteDialog(card.date, formatWeekday(card.date))}
														aria-label="Edit note for {card.date}"
													>
														<div
															class="wrap-break-words prose line-clamp-3 max-h-100 max-w-none overflow-hidden text-xs leading-tight prose-stone prose-p:my-0 prose-ol:my-1 prose-ul:my-1"
														>
															{@html renderNotePreview(notes[card.date])}
														</div>
													</button>
												{:else}
													<button
														type="button"
														class="bg-card text-muted-foreground hover:border-border hover:bg-muted flex items-center rounded px-2 py-2 transition-colors"
														onclick={() => openNoteDialog(card.date, formatWeekday(card.date))}
														aria-label="Add lesson note for {card.date}"
													>
														<NotebookPen class="size-4" aria-hidden="true" />
													</button>
												{/if}
											</div>
										{/if}
									</article>
								{/each}
							</div>
						{/each}
					</div>
				</div>
			</section>
		{/each}
	</div>

	<!-- Lesson Note Dialog -->
	<LessonNoteDialog
		open={dialogOpen}
		className={selected?.name ?? ''}
		date={dialogDate}
		weekday={dialogWeekday}
		initialContent={dialogInitialContent}
		onSave={handleSaveNote}
		onClose={handleCloseDialog}
	/>

	<!-- Current Class: no-class dialog -->
	{#if noClassDialogOpen}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
			role="presentation"
			onclick={(event) => {
				if (event.target === event.currentTarget) noClassDialogOpen = false;
			}}
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="no-class-dialog-title"
				class="bg-card border-border w-full max-w-sm rounded-xl border p-4 shadow-xl"
			>
				<h2 id="no-class-dialog-title" class="text-lg font-bold">There is no class now</h2>
				{#if noClassNextDate}
					<p class="text-muted-foreground mt-2 text-sm">Go to the next class?</p>
					<div class="mt-4 flex justify-end gap-2">
						<button
							class="rounded border px-3 py-1 text-sm"
							onclick={() => (noClassDialogOpen = false)}>Stay</button
						>
						<button
							class="rounded bg-emerald-700 px-3 py-1 text-sm font-semibold text-white"
							onclick={handleNoClassJump}>Go to next class</button
						>
					</div>
				{:else}
					<div class="mt-4 flex justify-end">
						<button
							class="rounded bg-emerald-700 px-3 py-1 text-sm font-semibold text-white"
							onclick={() => (noClassDialogOpen = false)}>Close</button
						>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	/*
	 * The class menu: pinned under the class title and kept inside the viewport.
	 *
	 * `fixed` so `position-try-fallbacks` measure against the viewport, and
	 * `anchor()` on the insets (not `position-area`) so the box stays sized by
	 * its content. The fallbacks align the menu's right edge to the trigger,
	 * flip it above, or do both — whichever fits — so it never hangs off an
	 * edge. Browsers without anchor positioning hang it below the toolbar's
	 * right edge instead.
	 *
	 * Border and shadow are arbitrary properties, never `border`/`shadow-*`:
	 * WebKit drops utilities built on `--tw-*` while a `@position-try` rule is
	 * active (ADR-0031).
	 */
	.class-menu {
		position: fixed;
		top: 3.75rem;
		right: 1rem;
		z-index: 60;
		max-width: calc(100vw - 1rem);
		/* Leaves the toolbar's height plus a bottom margin, so a tall menu
		   scrolls inside the viewport instead of running past its bottom edge. */
		max-height: calc(100dvh - 5rem);
	}

	@supports (anchor-name: --a) {
		.class-menu {
			top: anchor(bottom);
			right: auto;
			left: anchor(left);
			margin-top: 0.375rem;
			position-try-fallbacks: --class-menu-right, --class-menu-above, --class-menu-above-right;
		}
	}

	@position-try --class-menu-right {
		left: auto;
		right: anchor(right);
	}

	@position-try --class-menu-above {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 0.375rem;
	}

	@position-try --class-menu-above-right {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 0.375rem;
		left: auto;
		right: anchor(right);
	}

	.calendar-grid {
		gap: 1px;
		background-color: rgb(231 229 228);
		border-left: 1px solid rgb(231 229 228);
		border-top: 1px solid rgb(231 229 228);
	}

	.calendar-days-grid {
		border-right: 1px solid rgb(231 229 228);
		border-bottom: 1px solid rgb(231 229 228);
	}

	.calendar-cell.month-boundary-left {
		border-left: 0;
		position: relative;
	}
	.calendar-cell.month-boundary-left::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: -1px;
		width: 3px;
		background: rgb(16 185 129);
		z-index: 2;
	}

	.calendar-cell.month-boundary-top {
		border-top: 0;
		position: relative;
	}
	.calendar-cell.month-boundary-top::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: -1px;
		height: 3px;
		background: rgb(16 185 129);
		z-index: 2;
	}

	.past-hatch {
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: repeating-linear-gradient(-45deg, transparent 0 9px, rgb(0 0 0 / 0.07) 9px 11px);
	}
	/* Black hatching disappears on the dark card and muted tones, so past
	   cards switch to a light hatch instead. */
	:global(.dark) .past-hatch {
		background: repeating-linear-gradient(
			-45deg,
			transparent 0 9px,
			rgb(255 255 255 / 0.1) 9px 11px
		);
	}
	article:target {
		outline: 3px solid rgb(5 150 105);
		outline-offset: -3px;
	}
	/* Month boundary inside a week row. Mobile stacks cards, so the divider
		is horizontal; sm+ lays cards side by side, so it turns vertical.
		Inset shadows divide without shifting layout either way. */
	.month-divide {
		box-shadow: inset 0 3px 0 rgb(5 150 105);
	}
	@media (min-width: 640px) {
		.month-divide {
			box-shadow: inset 3px 0 0 rgb(5 150 105);
		}
	}
</style>
