<script lang="ts">
	import { Check, Dices, RotateCcw, Shuffle, Undo2, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_CLASSROOM_BEHAVIORS,
		DEFAULT_SHORTCUT_CODES,
		type ClassroomBehaviorPolarity,
		type ClassroomBehaviorPreset
	} from '$convex/shared/esl_classroom';
	import { getClassroomCharacter } from '$convex/shared/esl_classroom_characters';
	import { formatShortcutKeycap, resolveShortcutAction } from '$lib/esl/classroom-shortcuts';
	import BehaviorAwardModal from './BehaviorAwardModal.svelte';

	interface PickerStudent {
		id: Id<'esl_students'>;
		label: string;
		isAbsent: boolean;
		points: number;
		characterId?: string;
	}

	interface BehaviorAwardPayload {
		polarity: ClassroomBehaviorPolarity;
		points: number;
		behaviorId?: string;
		label: string;
		isTemp: boolean;
	}

	interface Props {
		open: boolean;
		sessionKey?: string;
		students: readonly PickerStudent[];
		shortcuts?: Readonly<Record<string, string>>;
		behaviors?: readonly ClassroomBehaviorPreset[];
		canEdit: boolean;
		onAwardBehavior: (
			studentId: Id<'esl_students'>,
			payload: BehaviorAwardPayload
		) => void | Promise<void>;
		onClose: () => void;
	}

	let {
		open,
		sessionKey = '',
		students,
		shortcuts = DEFAULT_SHORTCUT_CODES,
		behaviors = DEFAULT_CLASSROOM_BEHAVIORS,
		canEdit,
		onAwardBehavior,
		onClose
	}: Props = $props();

	type HistoryEntry = {
		seq: number;
		id: Id<'esl_students'>;
		label: string;
	};

	const SPIN_DURATION_MS = 450;
	const SPIN_STEP_MS = 65;
	const FEEDBACK_TIMEOUT_MS = 1800;

	let skipAbsent = $state(true);
	let noRepeat = $state(true);
	let pickedSet = new SvelteSet<Id<'esl_students'>>();
	let pickedId = $state<Id<'esl_students'> | null>(null);
	let previewLabel = $state<string | null>(null);
	let previewCharacterId = $state<string | null>(null);
	let returnedLabel = $state<string | null>(null);
	let spinning = $state(false);
	let cycleRestarted = $state(false);
	let recentHistory = $state<HistoryEntry[]>([]);
	let historySeq = 0;

	let awarding = $state(false);
	let awardFeedback = $state<string | null>(null);
	let awardError = $state<string | null>(null);
	let behaviorModalPolarity = $state<ClassroomBehaviorPolarity | null>(null);

	let spinIntervalId: ReturnType<typeof setInterval> | null = null;
	let spinTimeoutId: ReturnType<typeof setTimeout> | null = null;
	let noticeTimeoutId: ReturnType<typeof setTimeout> | null = null;
	let feedbackTimeoutId: ReturnType<typeof setTimeout> | null = null;

	let wasOpen = false;
	let lastSessionKey = untrack(() => sessionKey);

	const effectiveShortcuts = $derived<Record<string, string>>({
		...DEFAULT_SHORTCUT_CODES,
		...shortcuts
	});
	const pickerKeycap = $derived(
		formatShortcutKeycap(effectiveShortcuts.picker ?? DEFAULT_SHORTCUT_CODES.picker)
	);
	const plusKeycap = $derived(
		formatShortcutKeycap(effectiveShortcuts.plus ?? DEFAULT_SHORTCUT_CODES.plus)
	);
	const minusKeycap = $derived(
		formatShortcutKeycap(effectiveShortcuts.minus ?? DEFAULT_SHORTCUT_CODES.minus)
	);

	const eligibleStudents = $derived(
		skipAbsent ? students.filter((student) => !student.isAbsent) : students
	);

	const unpickedEligible = $derived(
		eligibleStudents.filter((student) => !pickedSet.has(student.id))
	);

	const pickedCountInEligible = $derived(
		eligibleStudents.reduce((count, student) => count + (pickedSet.has(student.id) ? 1 : 0), 0)
	);

	const pickedStudent = $derived(
		pickedId !== null ? (students.find((student) => student.id === pickedId) ?? null) : null
	);

	function clearSpinTimers() {
		if (spinIntervalId !== null) {
			clearInterval(spinIntervalId);
			spinIntervalId = null;
		}
		if (spinTimeoutId !== null) {
			clearTimeout(spinTimeoutId);
			spinTimeoutId = null;
		}
	}

	function clearAllTimers() {
		clearSpinTimers();
		if (noticeTimeoutId !== null) {
			clearTimeout(noticeTimeoutId);
			noticeTimeoutId = null;
		}
		if (feedbackTimeoutId !== null) {
			clearTimeout(feedbackTimeoutId);
			feedbackTimeoutId = null;
		}
	}

	$effect(() => {
		return () => {
			clearAllTimers();
		};
	});

	$effect(() => {
		const nextKey = sessionKey;
		if (nextKey === lastSessionKey) return;
		lastSessionKey = nextKey;
		untrack(() => {
			clearAllTimers();
			pickedSet.clear();
			recentHistory = [];
			pickedId = null;
			previewLabel = null;
			previewCharacterId = null;
			returnedLabel = null;
			spinning = false;
			cycleRestarted = false;
			awardFeedback = null;
			awardError = null;
			behaviorModalPolarity = null;
		});
	});

	$effect(() => {
		const isOpen = open;
		if (isOpen && !wasOpen) {
			wasOpen = true;
			untrack(() => {
				pickRandomStudent();
			});
		} else if (!isOpen && wasOpen) {
			wasOpen = false;
			untrack(() => {
				clearSpinTimers();
				spinning = false;
				previewLabel = null;
				previewCharacterId = null;
				awardFeedback = null;
				awardError = null;
				behaviorModalPolarity = null;
			});
		}
	});

	function showCycleRestartedNotice() {
		cycleRestarted = true;
		if (noticeTimeoutId !== null) clearTimeout(noticeTimeoutId);
		noticeTimeoutId = setTimeout(() => {
			cycleRestarted = false;
			noticeTimeoutId = null;
		}, FEEDBACK_TIMEOUT_MS);
	}

	function showAwardFeedback(message: string) {
		awardFeedback = message;
		if (feedbackTimeoutId !== null) clearTimeout(feedbackTimeoutId);
		feedbackTimeoutId = setTimeout(() => {
			awardFeedback = null;
			feedbackTimeoutId = null;
		}, FEEDBACK_TIMEOUT_MS);
	}

	function finalizePick(chosen: PickerStudent) {
		clearSpinTimers();
		spinning = false;
		previewLabel = null;
		previewCharacterId = null;
		pickedId = chosen.id;
		if (noRepeat) {
			pickedSet.add(chosen.id);
		}
		historySeq += 1;
		recentHistory = [
			{ seq: historySeq, id: chosen.id, label: chosen.label },
			...recentHistory
		].slice(0, 8);
	}

	function pickRandomStudent() {
		if (spinning || eligibleStudents.length === 0) return;

		awardFeedback = null;
		awardError = null;
		returnedLabel = null;

		let pool: readonly PickerStudent[] = eligibleStudents;
		if (noRepeat) {
			if (unpickedEligible.length > 0) {
				pool = unpickedEligible;
			} else {
				pickedSet.clear();
				showCycleRestartedNotice();
				pool = eligibleStudents;
			}
		}

		const chosen = pool[Math.floor(Math.random() * pool.length)];

		if (eligibleStudents.length === 1) {
			finalizePick(chosen);
			return;
		}

		spinning = true;
		let lastIndex = -1;
		const pickPreviewLabel = () => {
			let idx = Math.floor(Math.random() * eligibleStudents.length);
			if (idx === lastIndex && eligibleStudents.length > 1) {
				idx = (idx + 1) % eligibleStudents.length;
			}
			lastIndex = idx;
			previewLabel = eligibleStudents[idx].label;
			previewCharacterId = eligibleStudents[idx].characterId ?? null;
		};

		pickPreviewLabel();
		spinIntervalId = setInterval(pickPreviewLabel, SPIN_STEP_MS);
		spinTimeoutId = setTimeout(() => {
			finalizePick(chosen);
		}, SPIN_DURATION_MS);
	}

	function resetCycle() {
		if (spinning) return;
		pickedSet.clear();
		returnedLabel = null;
		cycleRestarted = false;
		if (noticeTimeoutId !== null) {
			clearTimeout(noticeTimeoutId);
			noticeTimeoutId = null;
		}
	}

	function putBackCurrentPick() {
		if (spinning || !pickedStudent || !noRepeat || !pickedSet.has(pickedStudent.id)) return;
		const label = pickedStudent.label;
		pickedSet.delete(pickedStudent.id);
		if (recentHistory[0]?.id === pickedStudent.id) {
			recentHistory = recentHistory.slice(1);
		}
		pickedId = null;
		returnedLabel = label;
		awardFeedback = null;
		awardError = null;
	}

	function openBehaviorModal(polarity: ClassroomBehaviorPolarity) {
		if (!canEdit || !pickedStudent || spinning || awarding) return;
		behaviorModalPolarity = polarity;
	}

	async function awardBehavior(payload: BehaviorAwardPayload) {
		if (!canEdit || !pickedStudent || spinning || awarding) return;
		awarding = true;
		awardError = null;
		awardFeedback = null;
		try {
			await onAwardBehavior(pickedStudent.id, payload);
			behaviorModalPolarity = null;
			const sign = payload.polarity === 'positive' ? '+' : '−';
			showAwardFeedback(
				payload.polarity === 'positive'
					? `${sign}${payload.points} ${payload.label} awarded`
					: `${sign}${payload.points} ${payload.label} deducted`
			);
		} catch (error) {
			awardError = error instanceof Error ? error.message : 'Could not update points.';
		} finally {
			awarding = false;
		}
	}

	function isInteractiveTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		if (target.isContentEditable) return true;
		const tag = target.tagName;
		return (
			tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A'
		);
	}

	function isTextEditableTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		if (target.isContentEditable) return true;
		const tag = target.tagName;
		if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
		if (tag === 'INPUT') {
			return (target as HTMLInputElement).type !== 'checkbox';
		}
		return false;
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open || !wasOpen) return;
		if (behaviorModalPolarity !== null) return;
		if (event.code === 'Escape') {
			event.preventDefault();
			onClose();
			return;
		}
		if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTextEditableTarget(event.target)) return;

		if (event.code === 'Space') {
			if (!isInteractiveTarget(event.target) && !spinning && eligibleStudents.length > 0) {
				event.preventDefault();
				pickRandomStudent();
			}
			return;
		}

		const action = resolveShortcutAction(effectiveShortcuts, event.code, event.shiftKey);
		if (action === 'picker') {
			if (!spinning && eligibleStudents.length > 0) {
				event.preventDefault();
				pickRandomStudent();
			}
		} else if (action === 'plus') {
			if (canEdit && pickedStudent && !spinning && !awarding) {
				event.preventDefault();
				openBehaviorModal('positive');
			}
		} else if (action === 'minus') {
			if (canEdit && pickedStudent && !spinning && !awarding) {
				event.preventDefault();
				openBehaviorModal('negative');
			}
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex flex-col bg-slate-950/95 text-white backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-label="Random Student Picker"
		data-testid="classroom.picker-overlay"
	>
		<!-- Header -->
		<header
			class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-6 sm:py-4"
		>
			<div class="flex items-center gap-2.5">
				<Dices class="size-6 text-violet-400" aria-hidden="true" />
				<h2 class="text-lg font-bold sm:text-xl">Random Student Picker</h2>
			</div>

			<button
				type="button"
				class="inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
				aria-label="Close random picker"
				onclick={onClose}
			>
				<X class="size-5" aria-hidden="true" />
			</button>
		</header>

		<!-- Controls bar -->
		<div
			class="flex flex-wrap items-center justify-center gap-4 border-b border-slate-800/80 bg-slate-900/50 px-4 py-3 sm:px-6"
		>
			<label
				class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-200 select-none hover:bg-slate-800"
			>
				<input
					type="checkbox"
					bind:checked={skipAbsent}
					class="size-4 accent-violet-500"
					data-testid="classroom.picker.skip-absent"
				/>
				<span>Skip absent students</span>
			</label>

			<label
				class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-200 select-none hover:bg-slate-800"
			>
				<input
					type="checkbox"
					bind:checked={noRepeat}
					class="size-4 accent-violet-500"
					data-testid="classroom.picker.no-repeat"
				/>
				<span>No-repeat cycle</span>
			</label>

			<div class="flex items-center gap-3 rounded-lg bg-slate-900 px-3 py-2 text-sm tabular-nums">
				<span class="text-slate-300">
					Picked <strong class="text-white">{pickedCountInEligible}</strong> / {eligibleStudents.length}
				</span>
				<button
					type="button"
					class="inline-flex touch-manipulation items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 transition-colors select-none hover:bg-slate-700 hover:text-white disabled:pointer-events-none disabled:opacity-40"
					disabled={pickedSet.size === 0 || spinning}
					onclick={resetCycle}
					data-testid="classroom.picker.reset-cycle"
				>
					<RotateCcw class="size-3.5" aria-hidden="true" />
					Reset cycle
				</button>
			</div>
		</div>

		<!-- Stage -->
		<main class="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-4 py-6">
			{#if cycleRestarted}
				<div
					class="rounded-full border border-violet-400/50 bg-violet-500/20 px-4 py-1 text-sm font-semibold text-violet-200"
					role="status"
					aria-live="polite"
				>
					Cycle restarted
				</div>
			{/if}

			<!-- Giant projector-readable result card -->
			<div
				class={[
					'flex min-h-64 w-full max-w-3xl flex-col items-center justify-center gap-4 rounded-3xl border-2 px-6 py-10 text-center transition-colors sm:min-h-72 sm:px-10',
					spinning
						? 'border-violet-400/70 bg-violet-950/40'
						: eligibleStudents.length === 0
							? 'border-slate-800 bg-slate-900/60'
							: pickedStudent
								? 'border-violet-400 bg-slate-900 shadow-2xl shadow-violet-950/50'
								: 'border-slate-700 bg-slate-900/70'
				]}
				data-testid="classroom.picker.result"
			>
				{#if eligibleStudents.length === 0}
					<p class="text-2xl font-bold text-slate-300 sm:text-3xl">No eligible students to pick</p>
					<p class="text-base text-slate-400">
						{#if skipAbsent && students.length > 0}
							All students are currently marked absent. Turn off "Skip absent students" to include
							them.
						{:else}
							There are no students in this class yet.
						{/if}
					</p>
				{:else if spinning}
					{const previewChar = $derived(
						previewCharacterId ? getClassroomCharacter(previewCharacterId) : null
					)}
					{#if previewChar}
						<img
							src={previewChar.thumbnailPath}
							alt=""
							aria-hidden="true"
							class="size-24 object-contain opacity-85 drop-shadow-lg sm:size-28"
						/>
					{/if}
					<p
						class="text-[clamp(2.5rem,9vw,5.5rem)] leading-tight font-extrabold tracking-tight text-violet-200"
					>
						{previewLabel}
					</p>
				{:else if pickedStudent}
					{const pickedChar = $derived(
						pickedStudent.characterId ? getClassroomCharacter(pickedStudent.characterId) : null
					)}
					<div class="flex flex-col items-center gap-3">
						{#if pickedChar}
							<img
								src={pickedChar.thumbnailPath}
								alt={pickedChar.name}
								data-testid="classroom.picker.portrait"
								class="size-28 object-contain drop-shadow-[0_10px_20px_rgba(139,92,246,0.45)] sm:size-36"
							/>
						{/if}
						<p
							class="text-[clamp(2.75rem,10vw,6rem)] leading-tight font-extrabold tracking-tight text-white"
						>
							{pickedStudent.label}
						</p>
						<div class="flex flex-wrap items-center justify-center gap-2">
							<span
								class="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-1 text-lg font-bold text-emerald-300 tabular-nums"
							>
								{pickedStudent.points}
								{pickedStudent.points === 1 ? 'pt' : 'pts'}
							</span>
							{#if pickedStudent.isAbsent}
								<span
									class="rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1 text-sm font-semibold text-rose-200"
								>
									Absent
								</span>
							{/if}
						</div>
					</div>
				{:else if returnedLabel}
					<p class="text-2xl font-bold text-slate-200 sm:text-3xl">
						{returnedLabel} returned to pool
					</p>
					<p class="text-base text-slate-400">
						Press <strong class="text-slate-200">Pick Random Student</strong> or
						<kbd class="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-sm">
							{pickerKeycap}
						</kbd>
						to pick another student
					</p>
				{:else}
					<p class="text-3xl font-bold text-slate-300 sm:text-4xl">Ready to pick</p>
					<p class="text-base text-slate-400">
						Press <strong class="text-slate-200">Pick Random Student</strong> or hit
						<kbd class="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-sm">
							{pickerKeycap}
						</kbd>
						/
						<kbd class="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-sm">
							Space
						</kbd>
					</p>
				{/if}
			</div>

			<!-- Action buttons -->
			<div class="flex flex-wrap items-center justify-center gap-3">
				<button
					type="button"
					class="inline-flex touch-manipulation items-center justify-center gap-2.5 rounded-2xl bg-violet-500 px-7 py-4 text-lg font-bold text-white shadow-lg transition-colors select-none hover:bg-violet-400 disabled:pointer-events-none disabled:opacity-40"
					disabled={spinning || eligibleStudents.length === 0}
					onclick={pickRandomStudent}
					data-testid="classroom.picker.pick"
				>
					<Shuffle class={['size-5', spinning && 'animate-spin']} aria-hidden="true" />
					{pickedStudent ? 'Pick Again' : 'Pick Random Student'}
					<kbd
						class="rounded border border-violet-300/40 bg-violet-600/60 px-1.5 py-0.5 font-mono text-xs font-semibold text-violet-50"
					>
						{pickerKeycap}
					</kbd>
				</button>

				<button
					type="button"
					class="inline-flex touch-manipulation items-center justify-center gap-2 rounded-2xl border border-emerald-500/50 bg-emerald-500/20 px-6 py-4 text-lg font-bold text-emerald-200 transition-colors select-none hover:bg-emerald-500/30 disabled:pointer-events-none disabled:opacity-40"
					disabled={!canEdit || !pickedStudent || spinning || awarding}
					onclick={() => openBehaviorModal('positive')}
					data-testid="classroom.picker.plus"
				>
					Positive
					<kbd
						class="rounded border border-emerald-400/40 bg-emerald-950/60 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-200"
					>
						{plusKeycap}
					</kbd>
				</button>

				<button
					type="button"
					class="inline-flex touch-manipulation items-center justify-center gap-2 rounded-2xl border border-rose-500/50 bg-rose-500/20 px-6 py-4 text-lg font-bold text-rose-200 transition-colors select-none hover:bg-rose-500/30 disabled:pointer-events-none disabled:opacity-40"
					disabled={!canEdit || !pickedStudent || spinning || awarding}
					onclick={() => openBehaviorModal('negative')}
					data-testid="classroom.picker.minus"
				>
					Negative
					<kbd
						class="rounded border border-rose-400/40 bg-rose-950/60 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-200"
					>
						{minusKeycap}
					</kbd>
				</button>

				{#if noRepeat}
					<button
						type="button"
						class="inline-flex touch-manipulation items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900 px-5 py-4 text-base font-semibold text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white disabled:pointer-events-none disabled:opacity-40"
						disabled={!pickedStudent || spinning || !pickedSet.has(pickedStudent.id)}
						onclick={putBackCurrentPick}
						data-testid="classroom.picker.put-back"
					>
						<Undo2 class="size-4" aria-hidden="true" />
						Put back
					</button>
				{/if}
			</div>

			<!-- Feedback / error line -->
			<div class="min-h-6 text-center text-sm" role="status" aria-live="polite">
				{#if awardError}
					<span class="font-medium text-rose-400">{awardError}</span>
				{:else if awardFeedback}
					<span class="inline-flex items-center gap-1.5 font-medium text-emerald-300">
						<Check class="size-4" aria-hidden="true" />
						{awardFeedback}
					</span>
				{/if}
			</div>
		</main>

		<!-- Recent picks -->
		{#if recentHistory.length > 0}
			<footer
				class="flex flex-wrap items-center justify-center gap-2 border-t border-slate-800 bg-slate-900/60 px-4 py-3 sm:px-6"
				aria-label="Recent picks"
			>
				<span class="mr-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
					Recent picks
				</span>
				{#each recentHistory as entry (entry.seq)}
					<span
						class="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-sm font-medium text-slate-200"
					>
						{entry.label}
					</span>
				{/each}
			</footer>
		{/if}
	</div>

	<BehaviorAwardModal
		open={behaviorModalPolarity !== null && pickedStudent !== null}
		polarity={behaviorModalPolarity ?? 'positive'}
		targetLabels={pickedStudent ? [pickedStudent.label] : []}
		{behaviors}
		busy={awarding}
		onSelectPreset={(preset) => {
			void awardBehavior({
				polarity: preset.polarity,
				points: preset.points,
				behaviorId: preset.id,
				label: preset.label,
				isTemp: false
			});
		}}
		onSubmitCustom={(points, label) => {
			if (!behaviorModalPolarity) return;
			void awardBehavior({
				polarity: behaviorModalPolarity,
				points,
				label,
				isTemp: true
			});
		}}
		onClose={() => {
			behaviorModalPolarity = null;
		}}
	/>
{/if}
