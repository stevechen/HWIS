<script lang="ts">
	import {
		ArrowDown,
		ArrowUp,
		Check,
		Copy,
		Dices,
		Download,
		Gift,
		Keyboard,
		Loader,
		Lock,
		Plus,
		RotateCcw,
		Settings,
		Sparkles,
		ThumbsDown,
		ThumbsUp,
		Trash2,
		X,
		Zap
	} from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_DOUBLE_TAP_BEHAVIOR_ID,
		DEFAULT_SHORTCUT_CODES,
		MAX_BEHAVIOR_LABEL_LENGTH,
		MAX_BEHAVIORS_PER_POLARITY,
		MAX_PRESET_BEHAVIOR_POINTS,
		MAX_REWARD_LABEL_LENGTH,
		MAX_REWARD_POINTS,
		MAX_REWARDS_PER_CLASS,
		MIN_PRESET_BEHAVIOR_POINTS,
		MIN_REWARD_POINTS,
		cloneDefaultClassroomBehaviors,
		cloneDefaultClassroomRewards,
		isBehaviorModalReservedCode,
		isSystemBehaviorId,
		resolveDoubleTapBehavior,
		suggestBehaviorShortcutCode,
		validateClassroomBehaviors,
		validateClassroomRewards,
		type ClassroomBehaviorPolarity,
		type ClassroomBehaviorPreset,
		type ClassroomRewardPreset,
		type ClassroomShortcutAction
	} from '$convex/shared/esl_classroom';
	import { CLASSROOM_CHARACTER_CREDITS } from '$convex/shared/esl_classroom_characters';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { formatShortcutKeycap, validateShortcutBinding } from '$lib/esl/classroom-shortcuts';

	export type ClassSetupTab = 'positive' | 'negative' | 'rewards' | 'shortcuts' | 'characters';

	interface Props {
		classId: Id<'esl_classes'>;
		className: string;
		behaviors: readonly ClassroomBehaviorPreset[];
		hasCustomBehaviors: boolean;
		doubleTapBehaviorId?: string | null;
		rewards: readonly ClassroomRewardPreset[];
		hasCustomRewards: boolean;
		shortcuts: Readonly<Record<string, string>>;
		initialTab?: ClassSetupTab;
		onClose: () => void;
		onSaved?: () => void;
	}

	let {
		classId,
		className,
		behaviors,
		hasCustomBehaviors,
		doubleTapBehaviorId = null,
		rewards,
		hasCustomRewards,
		shortcuts,
		initialTab = 'positive',
		onClose,
		onSaved
	}: Props = $props();

	const SHORTCUT_GROUPS: readonly {
		title: string;
		rows: readonly { action: ClassroomShortcutAction; label: string }[];
	}[] = [
		{
			title: 'Student Actions',
			rows: [
				{ action: 'plus', label: 'Positive behaviors menu' },
				{ action: 'minus', label: 'Negative behaviors menu' },
				{ action: 'redeem', label: 'Redeem points menu' },
				{ action: 'rollCall', label: 'Roll call mode' },
				{ action: 'selectAll', label: 'Select all (non-absent)' },
				{ action: 'undo', label: 'Undo last action' },
				{ action: 'clear', label: 'Clear selection' }
			]
		},
		{
			title: 'Tools & Panels',
			rows: [
				{ action: 'timer', label: 'Timer' },
				{ action: 'groups', label: 'Groups' },
				{ action: 'picker', label: 'Random picker' },
				{ action: 'games', label: 'Games' },
				{ action: 'notes', label: 'Lesson notes' },
				{ action: 'rail', label: 'Toggle side rail' },
				{ action: 'help', label: 'Keyboard shortcuts' }
			]
		}
	];

	const MODIFIER_CODES = new Set([
		'ShiftLeft',
		'ShiftRight',
		'ControlLeft',
		'ControlRight',
		'AltLeft',
		'AltRight',
		'MetaLeft',
		'MetaRight',
		'CapsLock',
		'Fn'
	]);

	const client = useConvexClient();
	const classSetsQuery = useEslQuery(api.esl.classroom.listClassBehaviorSets, () => ({ classId }));

	let activeTab = $state<ClassSetupTab>(untrack(() => initialTab));

	// Behaviors state
	let behaviorDraft = $state<ClassroomBehaviorPreset[]>(
		untrack(() => behaviors.map((preset) => ({ ...preset })))
	);
	let doubleTapDraft = $state<string | null>(untrack(() => doubleTapBehaviorId ?? null));
	let pendingBehaviorReset = $state(false);
	let capturingBehaviorId = $state<string | null>(null);
	const autoBehaviorShortcutIds = new SvelteSet<string>();

	// Rewards state
	let rewardDraft = $state<ClassroomRewardPreset[]>(
		untrack(() => rewards.map((preset) => ({ ...preset })))
	);
	let pendingRewardReset = $state(false);
	let capturingRewardId = $state<string | null>(null);
	const autoRewardShortcutIds = new SvelteSet<string>();

	// Shortcuts state
	let shortcutDraft = $state<Record<string, string>>(
		untrack(() => ({ ...DEFAULT_SHORTCUT_CODES, ...shortcuts }))
	);
	let capturingShortcutAction = $state<ClassroomShortcutAction | null>(null);

	// Shared transport & save state
	let importSourceClassId = $state<string>('');
	const copyTargetIds = new SvelteSet<Id<'esl_classes'>>();
	let saving = $state(false);
	let copying = $state(false);
	let rerollingCharacters = $state(false);
	let confirmRerollCharacters = $state(false);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);

	const resolvedDoubleTap = $derived(resolveDoubleTapBehavior(behaviorDraft, doubleTapDraft));
	const effectiveDoubleTapId = $derived(resolvedDoubleTap?.id ?? null);
	const baselineDoubleTapId = $derived(
		resolveDoubleTapBehavior(behaviors, doubleTapBehaviorId)?.id ?? null
	);
	const isDoubleTapDirty = $derived(effectiveDoubleTapId !== baselineDoubleTapId);

	const isBehaviorListDirty = $derived.by(() => {
		if (pendingBehaviorReset) return hasCustomBehaviors;
		if (behaviorDraft.length !== behaviors.length) return true;
		return behaviorDraft.some((item, index) => {
			const base = behaviors[index];
			return (
				!base ||
				item.id !== base.id ||
				item.polarity !== base.polarity ||
				item.label !== base.label ||
				item.points !== base.points ||
				item.shortcutCode !== base.shortcutCode
			);
		});
	});
	const isBehaviorDirty = $derived(isBehaviorListDirty || isDoubleTapDirty);

	const isRewardDirty = $derived.by(() => {
		if (pendingRewardReset) return hasCustomRewards;
		if (rewardDraft.length !== rewards.length) return true;
		return rewardDraft.some((item, index) => {
			const base = rewards[index];
			return (
				!base ||
				item.id !== base.id ||
				item.label !== base.label ||
				item.points !== base.points ||
				item.shortcutCode !== base.shortcutCode
			);
		});
	});

	const shortcutBaseline = $derived<Record<string, string>>({
		...DEFAULT_SHORTCUT_CODES,
		...shortcuts
	});
	const isShortcutDirty = $derived(
		Object.keys(DEFAULT_SHORTCUT_CODES).some(
			(action) => action !== 'help' && shortcutDraft[action] !== shortcutBaseline[action]
		)
	);
	const isShortcutDefault = $derived(
		Object.entries(DEFAULT_SHORTCUT_CODES).every(
			([action, code]) => action === 'help' || shortcutDraft[action] === code
		)
	);

	const activeTabDirty = $derived(
		activeTab === 'positive' || activeTab === 'negative'
			? isBehaviorDirty
			: activeTab === 'rewards'
				? isRewardDirty
				: activeTab === 'shortcuts'
					? isShortcutDirty
					: false
	);

	const activePolarity = $derived<ClassroomBehaviorPolarity>(
		activeTab === 'negative' ? 'negative' : 'positive'
	);
	const positiveCount = $derived(
		behaviorDraft.filter((item) => item.polarity === 'positive').length
	);
	const negativeCount = $derived(
		behaviorDraft.filter((item) => item.polarity === 'negative').length
	);
	const visibleBehaviors = $derived(
		behaviorDraft.filter((item) => item.polarity === activePolarity)
	);

	const otherClasses = $derived(
		(classSetsQuery.data?.classes ?? []).filter((entry) => entry.classId !== classId)
	);
	const otherEditableClasses = $derived(otherClasses.filter((entry) => entry.canEditTarget));

	function switchTab(tab: ClassSetupTab) {
		activeTab = tab;
		capturingBehaviorId = null;
		capturingRewardId = null;
		capturingShortcutAction = null;
		confirmRerollCharacters = false;
		errorMessage = null;
		statusMessage = null;
	}

	async function handleRerollAllCharacters() {
		if (rerollingCharacters) return;
		if (!confirmRerollCharacters) {
			confirmRerollCharacters = true;
			errorMessage = null;
			statusMessage = null;
			return;
		}
		rerollingCharacters = true;
		errorMessage = null;
		statusMessage = null;
		try {
			await client.mutation(api.esl.classroom.rerollClassCharacters, { classId });
			confirmRerollCharacters = false;
			statusMessage = 'Re-rolled characters for every active student in this class.';
			onSaved?.();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not re-roll characters.';
		} finally {
			rerollingCharacters = false;
		}
	}

	function makeId(prefix: string): string {
		const suffix =
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID().slice(0, 8)
				: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
		return `${prefix}-${suffix}`;
	}

	// ── Behaviors handlers ───────────────────────────────────────────────────
	function usedBehaviorCodes(polarity: ClassroomBehaviorPolarity, exceptId?: string): Set<string> {
		return new Set(
			behaviorDraft
				.filter((item) => item.polarity === polarity && item.id !== exceptId)
				.map((item) => item.shortcutCode)
		);
	}

	function addBehavior() {
		const count = activePolarity === 'positive' ? positiveCount : negativeCount;
		if (count >= MAX_BEHAVIORS_PER_POLARITY) return;
		const id = makeId(activePolarity === 'positive' ? 'pos' : 'neg');
		const shortcutCode = suggestBehaviorShortcutCode('Behavior', usedBehaviorCodes(activePolarity));
		behaviorDraft = [
			...behaviorDraft,
			{
				id,
				polarity: activePolarity,
				label: '',
				points: activePolarity === 'positive' ? 2 : 1,
				shortcutCode
			}
		];
		autoBehaviorShortcutIds.add(id);
		pendingBehaviorReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	function updateBehaviorLabel(id: string, value: string) {
		pendingBehaviorReset = false;
		errorMessage = null;
		statusMessage = null;
		behaviorDraft = behaviorDraft.map((item) => {
			if (item.id !== id) return item;
			if (!autoBehaviorShortcutIds.has(id)) return { ...item, label: value };
			const nextShortcut = value.trim()
				? suggestBehaviorShortcutCode(value, usedBehaviorCodes(item.polarity, id))
				: item.shortcutCode;
			return { ...item, label: value, shortcutCode: nextShortcut };
		});
	}

	function updateBehaviorPoints(id: string, raw: string) {
		const parsed = Number.parseInt(raw, 10);
		if (!Number.isFinite(parsed)) return;
		const clamped = Math.min(
			MAX_PRESET_BEHAVIOR_POINTS,
			Math.max(MIN_PRESET_BEHAVIOR_POINTS, parsed)
		);
		pendingBehaviorReset = false;
		errorMessage = null;
		statusMessage = null;
		behaviorDraft = behaviorDraft.map((item) =>
			item.id === id ? { ...item, points: clamped } : item
		);
	}

	function moveBehavior(id: string, direction: -1 | 1) {
		const indexes = behaviorDraft
			.map((item, idx) => ({ item, idx }))
			.filter(({ item }) => item.polarity === activePolarity);
		const pos = indexes.findIndex(({ item }) => item.id === id);
		const swapPos = pos + direction;
		if (pos === -1 || swapPos < 0 || swapPos >= indexes.length) return;
		const next = [...behaviorDraft];
		const a = indexes[pos].idx;
		const b = indexes[swapPos].idx;
		[next[a], next[b]] = [next[b], next[a]];
		behaviorDraft = next;
		pendingBehaviorReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	function deleteBehavior(id: string) {
		if (isSystemBehaviorId(id)) return;
		behaviorDraft = behaviorDraft.filter((item) => item.id !== id);
		if (doubleTapDraft === id) doubleTapDraft = null;
		autoBehaviorShortcutIds.delete(id);
		if (capturingBehaviorId === id) capturingBehaviorId = null;
		pendingBehaviorReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	// ── Rewards handlers ─────────────────────────────────────────────────────
	function usedRewardCodes(exceptId?: string): Set<string> {
		return new Set(
			rewardDraft.filter((item) => item.id !== exceptId).map((item) => item.shortcutCode)
		);
	}

	function addReward() {
		if (rewardDraft.length >= MAX_REWARDS_PER_CLASS) return;
		const id = makeId('rew');
		const shortcutCode = suggestBehaviorShortcutCode('Reward', usedRewardCodes());
		rewardDraft = [...rewardDraft, { id, label: '', points: 15, shortcutCode }];
		autoRewardShortcutIds.add(id);
		pendingRewardReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	function updateRewardLabel(id: string, value: string) {
		pendingRewardReset = false;
		errorMessage = null;
		statusMessage = null;
		rewardDraft = rewardDraft.map((item) => {
			if (item.id !== id) return item;
			if (!autoRewardShortcutIds.has(id)) return { ...item, label: value };
			const nextShortcut = value.trim()
				? suggestBehaviorShortcutCode(value, usedRewardCodes(id))
				: item.shortcutCode;
			return { ...item, label: value, shortcutCode: nextShortcut };
		});
	}

	function updateRewardPoints(id: string, raw: string) {
		const parsed = Number.parseInt(raw, 10);
		if (!Number.isFinite(parsed)) return;
		const clamped = Math.min(MAX_REWARD_POINTS, Math.max(MIN_REWARD_POINTS, parsed));
		pendingRewardReset = false;
		errorMessage = null;
		statusMessage = null;
		rewardDraft = rewardDraft.map((item) => (item.id === id ? { ...item, points: clamped } : item));
	}

	function moveReward(id: string, direction: -1 | 1) {
		const pos = rewardDraft.findIndex((item) => item.id === id);
		const swapPos = pos + direction;
		if (pos === -1 || swapPos < 0 || swapPos >= rewardDraft.length) return;
		const next = [...rewardDraft];
		[next[pos], next[swapPos]] = [next[swapPos], next[pos]];
		rewardDraft = next;
		pendingRewardReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	function deleteReward(id: string) {
		rewardDraft = rewardDraft.filter((item) => item.id !== id);
		autoRewardShortcutIds.delete(id);
		if (capturingRewardId === id) capturingRewardId = null;
		pendingRewardReset = false;
		errorMessage = null;
		statusMessage = null;
	}

	// ── Key capture handler ──────────────────────────────────────────────────
	function handleWindowKeydown(event: KeyboardEvent) {
		if (capturingBehaviorId) {
			event.preventDefault();
			event.stopPropagation();
			if (event.code === 'Escape') {
				capturingBehaviorId = null;
				return;
			}
			if (!event.code || MODIFIER_CODES.has(event.code)) return;
			const target = behaviorDraft.find((item) => item.id === capturingBehaviorId);
			if (!target) {
				capturingBehaviorId = null;
				return;
			}
			if (isBehaviorModalReservedCode(event.code)) {
				errorMessage = `${formatShortcutKeycap(event.code)} is reserved inside behavior menus.`;
				return;
			}
			if (usedBehaviorCodes(target.polarity, target.id).has(event.code)) {
				errorMessage = `${formatShortcutKeycap(event.code)} is already assigned to another ${target.polarity} behavior.`;
				return;
			}
			behaviorDraft = behaviorDraft.map((item) =>
				item.id === target.id ? { ...item, shortcutCode: event.code } : item
			);
			autoBehaviorShortcutIds.delete(target.id);
			capturingBehaviorId = null;
			pendingBehaviorReset = false;
			errorMessage = null;
			statusMessage = null;
			return;
		}
		if (capturingRewardId) {
			event.preventDefault();
			event.stopPropagation();
			if (event.code === 'Escape') {
				capturingRewardId = null;
				return;
			}
			if (!event.code || MODIFIER_CODES.has(event.code)) return;
			if (isBehaviorModalReservedCode(event.code)) {
				errorMessage = `${formatShortcutKeycap(event.code)} is reserved inside reward menus.`;
				return;
			}
			if (usedRewardCodes(capturingRewardId).has(event.code)) {
				errorMessage = `${formatShortcutKeycap(event.code)} is already assigned to another reward.`;
				return;
			}
			rewardDraft = rewardDraft.map((item) =>
				item.id === capturingRewardId ? { ...item, shortcutCode: event.code } : item
			);
			autoRewardShortcutIds.delete(capturingRewardId);
			capturingRewardId = null;
			pendingRewardReset = false;
			errorMessage = null;
			statusMessage = null;
			return;
		}
		if (capturingShortcutAction) {
			event.preventDefault();
			event.stopPropagation();
			if (event.code === 'Escape') {
				capturingShortcutAction = null;
				return;
			}
			if (!event.code || MODIFIER_CODES.has(event.code)) return;
			const problem = validateShortcutBinding(shortcutDraft, capturingShortcutAction, event.code);
			if (problem) {
				errorMessage = problem;
				return;
			}
			shortcutDraft = { ...shortcutDraft, [capturingShortcutAction]: event.code };
			capturingShortcutAction = null;
			errorMessage = null;
			statusMessage = null;
			return;
		}
		if (event.code === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
	}

	// ── Reset / Import / Copy / Save ─────────────────────────────────────────
	function handleReset() {
		errorMessage = null;
		if (activeTab === 'positive' || activeTab === 'negative') {
			behaviorDraft = cloneDefaultClassroomBehaviors();
			doubleTapDraft = null;
			autoBehaviorShortcutIds.clear();
			capturingBehaviorId = null;
			pendingBehaviorReset = true;
			statusMessage = 'Default behaviors loaded — click Save to apply.';
		} else if (activeTab === 'rewards') {
			rewardDraft = cloneDefaultClassroomRewards();
			autoRewardShortcutIds.clear();
			capturingRewardId = null;
			pendingRewardReset = true;
			statusMessage = 'Default rewards loaded — click Save to apply.';
		} else {
			shortcutDraft = { ...DEFAULT_SHORTCUT_CODES };
			capturingShortcutAction = null;
			statusMessage = 'Default shortcuts loaded — click Save to apply.';
		}
	}

	function loadFromSelectedClass() {
		const source = otherClasses.find((entry) => entry.classId === importSourceClassId);
		if (!source) return;
		if (activeTab === 'rewards') {
			rewardDraft = source.rewards.map((preset) => ({ ...preset }));
			autoRewardShortcutIds.clear();
			pendingRewardReset = false;
			statusMessage = `Loaded rewards from ${source.name}. Click Save to apply.`;
		} else {
			behaviorDraft = source.behaviors.map((preset) => ({ ...preset }));
			doubleTapDraft = source.doubleTapBehaviorId ?? null;
			autoBehaviorShortcutIds.clear();
			pendingBehaviorReset = false;
			statusMessage = `Loaded behavior set from ${source.name}. Click Save to apply.`;
		}
		errorMessage = null;
	}

	function toggleCopyTarget(targetId: Id<'esl_classes'>) {
		if (copyTargetIds.has(targetId)) copyTargetIds.delete(targetId);
		else copyTargetIds.add(targetId);
	}

	async function persistBehaviors(): Promise<boolean> {
		if (pendingBehaviorReset) {
			await client.mutation(api.esl.classroom.saveClassBehaviors, {
				classId,
				behaviors: null,
				doubleTapBehaviorId:
					doubleTapDraft && doubleTapDraft !== DEFAULT_DOUBLE_TAP_BEHAVIOR_ID
						? doubleTapDraft
						: null
			});
			pendingBehaviorReset = false;
			return true;
		}
		if (!isBehaviorListDirty) {
			if (isDoubleTapDirty) {
				await client.mutation(api.esl.classroom.saveDoubleTapBehavior, {
					classId,
					behaviorId: effectiveDoubleTapId
				});
			}
			return true;
		}
		const normalized: ClassroomBehaviorPreset[] = behaviorDraft.map((item) => ({
			...item,
			id: item.id.trim(),
			label: item.label.trim(),
			shortcutCode: item.shortcutCode.trim()
		}));
		const validationError = validateClassroomBehaviors(normalized);
		if (validationError) {
			errorMessage = validationError;
			return false;
		}
		await client.mutation(api.esl.classroom.saveClassBehaviors, {
			classId,
			behaviors: normalized,
			doubleTapBehaviorId: effectiveDoubleTapId
		});
		behaviorDraft = normalized;
		autoBehaviorShortcutIds.clear();
		return true;
	}

	async function persistRewards(): Promise<boolean> {
		if (pendingRewardReset) {
			await client.mutation(api.esl.classroom.saveClassRewards, { classId, rewards: null });
			pendingRewardReset = false;
			return true;
		}
		const normalized: ClassroomRewardPreset[] = rewardDraft.map((item) => ({
			...item,
			id: item.id.trim(),
			label: item.label.trim(),
			shortcutCode: item.shortcutCode.trim()
		}));
		const validationError = validateClassroomRewards(normalized);
		if (validationError) {
			errorMessage = validationError;
			return false;
		}
		await client.mutation(api.esl.classroom.saveClassRewards, { classId, rewards: normalized });
		rewardDraft = normalized;
		autoRewardShortcutIds.clear();
		return true;
	}

	async function handleSave() {
		if (saving || copying) return;
		saving = true;
		errorMessage = null;
		statusMessage = null;
		try {
			if (activeTab === 'positive' || activeTab === 'negative') {
				const ok = await persistBehaviors();
				if (!ok) return;
			} else if (activeTab === 'rewards') {
				const ok = await persistRewards();
				if (!ok) return;
			} else {
				await client.mutation(api.esl.classroom.saveTeacherPreferences, {
					shortcuts: { ...shortcutDraft, help: DEFAULT_SHORTCUT_CODES.help }
				});
			}
			onSaved?.();
			onClose();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save changes.';
		} finally {
			saving = false;
		}
	}

	async function handleCopyToSelectedClasses() {
		if (copying || saving || copyTargetIds.size === 0) return;
		copying = true;
		errorMessage = null;
		statusMessage = null;
		try {
			if (activeTab === 'rewards') {
				if (isRewardDirty) {
					const ok = await persistRewards();
					if (!ok) return;
				}
				const result = await client.mutation(api.esl.classroom.copyClassRewards, {
					sourceClassId: classId,
					targetClassIds: [...copyTargetIds]
				});
				statusMessage = `Copied rewards to ${result.copiedCount} ${result.copiedCount === 1 ? 'class' : 'classes'}.`;
			} else {
				if (isBehaviorDirty) {
					const ok = await persistBehaviors();
					if (!ok) return;
				}
				const result = await client.mutation(api.esl.classroom.copyClassBehaviors, {
					sourceClassId: classId,
					targetClassIds: [...copyTargetIds]
				});
				statusMessage = `Copied behavior set to ${result.copiedCount} ${result.copiedCount === 1 ? 'class' : 'classes'}.`;
			}
			copyTargetIds.clear();
			onSaved?.();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not copy settings.';
		} finally {
			copying = false;
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="fixed inset-0 z-70 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
	<button
		type="button"
		class="absolute inset-0 cursor-default"
		aria-label="Close class setup"
		tabindex="-1"
		onclick={onClose}
	></button>
	<div
		class="border-border bg-background animate-behavior-modal-in relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
		role="dialog"
		aria-modal="true"
		aria-labelledby="class-setup-title"
		data-testid="classroom.setup-dialog"
	>
		<header class="border-border flex items-start justify-between gap-3 border-b px-5 py-4">
			<div class="flex flex-col gap-1">
				<h2 id="class-setup-title" class="flex items-center gap-2 text-lg font-bold">
					<Settings class="size-5" aria-hidden="true" />
					Class Setup · {className}
				</h2>
				<p class="text-muted-foreground text-sm">
					Manage positive &amp; negative behaviors, redeemable rewards, and Zhuyin-safe shortcuts.
				</p>
			</div>
			<button
				type="button"
				class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 shrink-0 items-center justify-center rounded-lg"
				aria-label="Close"
				onclick={onClose}
			>
				<X class="size-4" aria-hidden="true" />
			</button>
		</header>

		<div class="flex flex-col gap-4 overflow-y-auto px-5 py-4">
			<!-- 4-Tab Bar -->
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div
					role="tablist"
					aria-label="Class setup sections"
					class="bg-muted inline-flex flex-wrap gap-1 rounded-lg p-1"
				>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'positive'}
						data-testid="classroom.setup.tab-positive"
						class={[
							'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
							activeTab === 'positive'
								? 'bg-background text-emerald-700 shadow-xs dark:text-emerald-300'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => switchTab('positive')}
					>
						<ThumbsUp class="size-3.5" aria-hidden="true" />
						Positive ({positiveCount})
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'negative'}
						data-testid="classroom.setup.tab-negative"
						class={[
							'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
							activeTab === 'negative'
								? 'bg-background text-rose-700 shadow-xs dark:text-rose-300'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => switchTab('negative')}
					>
						<ThumbsDown class="size-3.5" aria-hidden="true" />
						Negative ({negativeCount})
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'rewards'}
						data-testid="classroom.setup.tab-rewards"
						class={[
							'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
							activeTab === 'rewards'
								? 'bg-background text-amber-800 shadow-xs dark:text-amber-300'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => switchTab('rewards')}
					>
						<Gift class="size-3.5" aria-hidden="true" />
						Rewards ({rewardDraft.length})
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'shortcuts'}
						data-testid="classroom.setup.tab-shortcuts"
						class={[
							'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
							activeTab === 'shortcuts'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => switchTab('shortcuts')}
					>
						<Keyboard class="size-3.5" aria-hidden="true" />
						Shortcuts
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'characters'}
						data-testid="classroom.setup.tab-characters"
						class={[
							'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors',
							activeTab === 'characters'
								? 'bg-background text-emerald-800 shadow-xs dark:text-emerald-300'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => switchTab('characters')}
					>
						<Sparkles class="size-3.5" aria-hidden="true" />
						Characters
					</button>
				</div>

				{#if activeTab === 'positive' || activeTab === 'negative'}
					<button
						type="button"
						disabled={visibleBehaviors.length >= MAX_BEHAVIORS_PER_POLARITY}
						data-testid="classroom.setup.add-behavior"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40"
						onclick={addBehavior}
					>
						<Plus class="size-4" aria-hidden="true" />
						Add behavior
					</button>
				{:else if activeTab === 'rewards'}
					<button
						type="button"
						disabled={rewardDraft.length >= MAX_REWARDS_PER_CLASS}
						data-testid="classroom.setup.add-reward"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40"
						onclick={addReward}
					>
						<Plus class="size-4" aria-hidden="true" />
						Add reward
					</button>
				{/if}
			</div>

			{#if activeTab === 'positive' || activeTab === 'negative'}
				<div
					class="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
				>
					<span class="flex items-center gap-1.5 font-semibold">
						<Zap class="size-3.5 text-amber-500" aria-hidden="true" />
						Double-tap seat quick award
					</span>
					<select
						aria-label="Double-tap seat behavior"
						data-testid="classroom.setup.double-tap-select"
						class="border-input bg-background h-8 rounded-md border px-2 text-xs font-medium"
						value={effectiveDoubleTapId ?? ''}
						onchange={(event) => {
							doubleTapDraft = event.currentTarget.value || null;
							errorMessage = null;
							statusMessage = null;
						}}
					>
						<optgroup label="Positive">
							{#each behaviorDraft.filter((b) => b.polarity === 'positive') as opt (opt.id)}
								<option value={opt.id}>{opt.label || 'Untitled'} (+{opt.points})</option>
							{/each}
						</optgroup>
						<optgroup label="Negative">
							{#each behaviorDraft.filter((b) => b.polarity === 'negative') as opt (opt.id)}
								<option value={opt.id}>{opt.label || 'Untitled'} (−{opt.points})</option>
							{/each}
						</optgroup>
					</select>
				</div>
				<div class="flex flex-col gap-2">
					{#each visibleBehaviors as row, idx (row.id)}
						{const isSystem = $derived(isSystemBehaviorId(row.id))}
						<div
							class="border-border bg-card flex flex-wrap items-center gap-2 rounded-xl border p-2.5"
							data-testid={`classroom.behavior-manager.row.${row.id}`}
						>
							<div class="flex flex-col gap-0.5">
								<button
									type="button"
									class="hover:bg-muted inline-flex size-6 items-center justify-center rounded disabled:opacity-30"
									aria-label={`Move ${row.label || 'behavior'} up`}
									disabled={idx === 0}
									onclick={() => moveBehavior(row.id, -1)}
								>
									<ArrowUp class="size-3.5" aria-hidden="true" />
								</button>
								<button
									type="button"
									class="hover:bg-muted inline-flex size-6 items-center justify-center rounded disabled:opacity-30"
									aria-label={`Move ${row.label || 'behavior'} down`}
									disabled={idx === visibleBehaviors.length - 1}
									onclick={() => moveBehavior(row.id, 1)}
								>
									<ArrowDown class="size-3.5" aria-hidden="true" />
								</button>
							</div>

							<div class="flex min-w-44 flex-1 items-center gap-2">
								<input
									type="text"
									maxlength={MAX_BEHAVIOR_LABEL_LENGTH}
									placeholder="Behavior name…"
									aria-label="Behavior label"
									data-testid={`classroom.behavior-manager.label.${row.id}`}
									value={row.label}
									oninput={(event) => updateBehaviorLabel(row.id, event.currentTarget.value)}
									class="border-input bg-background h-9 min-w-0 flex-1 rounded-md border px-2.5 text-sm font-medium"
								/>
								{#if isSystem}
									<span
										class="border-border bg-muted text-muted-foreground inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
										title="Built-in offense linked to the 3-offense demerit tracker"
									>
										<Lock class="size-2.5" aria-hidden="true" />
										3-offense tracker
									</span>
								{/if}
							</div>

							<label class="flex items-center gap-1 text-xs font-semibold">
								<span class="text-muted-foreground">
									{row.polarity === 'positive' ? '+' : '−'}
								</span>
								<input
									type="number"
									min={MIN_PRESET_BEHAVIOR_POINTS}
									max={MAX_PRESET_BEHAVIOR_POINTS}
									step="1"
									aria-label={`Points for ${row.label || 'behavior'}`}
									data-testid={`classroom.behavior-manager.points.${row.id}`}
									value={row.points}
									oninput={(event) => updateBehaviorPoints(row.id, event.currentTarget.value)}
									class="border-input bg-background h-9 w-16 rounded-md border px-2 text-center text-sm font-bold tabular-nums"
								/>
							</label>

							<button
								type="button"
								aria-label={`Set ${row.label || 'behavior'} as double-tap quick award`}
								aria-pressed={effectiveDoubleTapId === row.id}
								title={effectiveDoubleTapId === row.id
									? 'Active double-tap quick award'
									: 'Use for double-tap quick award'}
								data-testid={`classroom.behavior-manager.double-tap.${row.id}`}
								class={[
									'inline-flex h-9 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors',
									effectiveDoubleTapId === row.id
										? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
										: 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-amber-400'
								]}
								onclick={() => {
									doubleTapDraft = row.id;
									errorMessage = null;
									statusMessage = null;
								}}
							>
								<Zap class="size-3.5" aria-hidden="true" />
								2×
							</button>

							<button
								type="button"
								aria-label={`Shortcut key for ${row.label || 'behavior'}, currently ${formatShortcutKeycap(row.shortcutCode)}`}
								aria-pressed={capturingBehaviorId === row.id}
								data-testid={`classroom.behavior-manager.key.${row.id}`}
								class={[
									'h-9 min-w-16 rounded-md border px-2.5 font-mono text-xs font-bold transition-colors',
									capturingBehaviorId === row.id
										? 'border-primary bg-primary/10 text-primary animate-pulse'
										: 'border-border bg-background hover:border-primary'
								]}
								onclick={() => {
									capturingBehaviorId = capturingBehaviorId === row.id ? null : row.id;
									errorMessage = null;
								}}
							>
								{capturingBehaviorId === row.id
									? 'Press key…'
									: formatShortcutKeycap(row.shortcutCode)}
							</button>

							{#if isSystem}
								<span class="inline-flex size-9 items-center justify-center" aria-hidden="true"
								></span>
							{:else}
								<button
									type="button"
									class="text-muted-foreground hover:bg-destructive/10 hover:text-destructive inline-flex size-9 items-center justify-center rounded-md"
									aria-label={`Delete ${row.label || 'behavior'}`}
									data-testid={`classroom.behavior-manager.delete.${row.id}`}
									onclick={() => deleteBehavior(row.id)}
								>
									<Trash2 class="size-4" aria-hidden="true" />
								</button>
							{/if}
						</div>
					{:else}
						<p
							class="border-border text-muted-foreground rounded-xl border border-dashed py-6 text-center text-sm"
						>
							No {activePolarity} behaviors yet. Click Add behavior above.
						</p>
					{/each}
				</div>
			{:else if activeTab === 'rewards'}
				<div class="flex flex-col gap-2">
					{#each rewardDraft as row, idx (row.id)}
						<div
							class="border-border bg-card flex flex-wrap items-center gap-2 rounded-xl border p-2.5"
							data-testid={`classroom.setup.reward-row.${row.id}`}
						>
							<div class="flex flex-col gap-0.5">
								<button
									type="button"
									class="hover:bg-muted inline-flex size-6 items-center justify-center rounded disabled:opacity-30"
									aria-label={`Move ${row.label || 'reward'} up`}
									disabled={idx === 0}
									onclick={() => moveReward(row.id, -1)}
								>
									<ArrowUp class="size-3.5" aria-hidden="true" />
								</button>
								<button
									type="button"
									class="hover:bg-muted inline-flex size-6 items-center justify-center rounded disabled:opacity-30"
									aria-label={`Move ${row.label || 'reward'} down`}
									disabled={idx === rewardDraft.length - 1}
									onclick={() => moveReward(row.id, 1)}
								>
									<ArrowDown class="size-3.5" aria-hidden="true" />
								</button>
							</div>

							<input
								type="text"
								maxlength={MAX_REWARD_LABEL_LENGTH}
								placeholder="Reward name…"
								aria-label="Reward label"
								data-testid={`classroom.setup.reward-label.${row.id}`}
								value={row.label}
								oninput={(event) => updateRewardLabel(row.id, event.currentTarget.value)}
								class="border-input bg-background h-9 min-w-44 flex-1 rounded-md border px-2.5 text-sm font-medium"
							/>

							<label class="flex items-center gap-1 text-xs font-semibold">
								<span class="text-muted-foreground">−</span>
								<input
									type="number"
									min={MIN_REWARD_POINTS}
									max={MAX_REWARD_POINTS}
									step="1"
									aria-label={`Point cost for ${row.label || 'reward'}`}
									data-testid={`classroom.setup.reward-points.${row.id}`}
									value={row.points}
									oninput={(event) => updateRewardPoints(row.id, event.currentTarget.value)}
									class="border-input bg-background h-9 w-20 rounded-md border px-2 text-center text-sm font-bold tabular-nums"
								/>
							</label>

							<button
								type="button"
								aria-label={`Shortcut key for ${row.label || 'reward'}, currently ${formatShortcutKeycap(row.shortcutCode)}`}
								aria-pressed={capturingRewardId === row.id}
								data-testid={`classroom.setup.reward-key.${row.id}`}
								class={[
									'h-9 min-w-16 rounded-md border px-2.5 font-mono text-xs font-bold transition-colors',
									capturingRewardId === row.id
										? 'border-primary bg-primary/10 text-primary animate-pulse'
										: 'border-border bg-background hover:border-primary'
								]}
								onclick={() => {
									capturingRewardId = capturingRewardId === row.id ? null : row.id;
									errorMessage = null;
								}}
							>
								{capturingRewardId === row.id
									? 'Press key…'
									: formatShortcutKeycap(row.shortcutCode)}
							</button>

							<button
								type="button"
								class="text-muted-foreground hover:bg-destructive/10 hover:text-destructive inline-flex size-9 items-center justify-center rounded-md"
								aria-label={`Delete ${row.label || 'reward'}`}
								data-testid={`classroom.setup.reward-delete.${row.id}`}
								onclick={() => deleteReward(row.id)}
							>
								<Trash2 class="size-4" aria-hidden="true" />
							</button>
						</div>
					{:else}
						<p
							class="border-border text-muted-foreground rounded-xl border border-dashed py-6 text-center text-sm"
						>
							No rewards yet. Click Add reward above.
						</p>
					{/each}
				</div>
			{:else if activeTab === 'characters'}
				<section class="border-border bg-card flex flex-col gap-3 rounded-xl border p-4">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div class="space-y-1">
							<h3 class="text-sm font-bold">Re-roll All Student Characters</h3>
							<p class="text-muted-foreground text-xs">
								Randomly assigns a fresh unique standard character (animals &amp; monsters) to every
								active student in this class. Unlocked special models will be replaced too.
							</p>
						</div>
						<div class="flex items-center gap-2">
							{#if confirmRerollCharacters}
								<button
									type="button"
									class="border-border hover:bg-muted h-9 rounded-lg border px-3 text-xs font-medium"
									onclick={() => (confirmRerollCharacters = false)}
								>
									Cancel
								</button>
							{/if}
							<button
								type="button"
								disabled={rerollingCharacters}
								data-testid="classroom.setup.reroll-characters"
								class={[
									'inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold text-white disabled:opacity-50',
									confirmRerollCharacters
										? 'bg-rose-600 hover:bg-rose-700'
										: 'bg-emerald-600 hover:bg-emerald-700'
								]}
								onclick={() => {
									void handleRerollAllCharacters();
								}}
							>
								{#if rerollingCharacters}
									<Loader class="size-3.5 animate-spin" aria-hidden="true" />
								{:else}
									<Dices class="size-3.5" aria-hidden="true" />
								{/if}
								{confirmRerollCharacters ? 'Confirm Re-roll All' : 'Re-roll All Characters'}
							</button>
						</div>
					</div>
				</section>

				<section class="border-border bg-muted/35 flex flex-col gap-2 rounded-xl border p-4">
					<h3 class="text-sm font-bold">3D Character Credits</h3>
					<ul class="space-y-2 text-xs">
						{#each CLASSROOM_CHARACTER_CREDITS as credit (credit.title)}
							<li class="text-muted-foreground leading-relaxed">
								<span class="text-foreground font-semibold">{credit.title}:</span>
								{credit.attribution}
								<a
									href={credit.url}
									target="_blank"
									rel="noreferrer"
									class="text-emerald-700 underline hover:text-emerald-800 dark:text-emerald-300"
								>
									{credit.license}
								</a>
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<p class="text-muted-foreground text-sm">
					Shortcuts follow physical key positions so they keep working with Zhuyin (注音) active.
					<kbd class="font-mono">Esc</kbd>, <kbd class="font-mono">/</kbd>,
					<kbd class="font-mono">Tab</kbd>, and <kbd class="font-mono">Enter</kbd> are reserved.
				</p>
				<div class="grid gap-6 sm:grid-cols-2">
					{#each SHORTCUT_GROUPS as group (group.title)}
						<section class="flex flex-col gap-2" aria-label={group.title}>
							<h3 class="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
								{group.title}
							</h3>
							<ul class="flex flex-col gap-1">
								{#each group.rows as row (row.action)}
									<li
										class="hover:bg-muted/60 flex items-center justify-between gap-3 rounded-md px-2 py-1.5"
									>
										<span class="text-sm">{row.label}</span>
										{#if row.action === 'help'}
											<kbd
												class="border-border bg-muted text-muted-foreground min-w-16 rounded-md border px-2 py-1 text-center font-mono text-xs"
												data-testid="classroom.shortcut-key.help"
											>
												Shift+?
											</kbd>
										{:else}
											<button
												type="button"
												class={[
													'min-w-16 rounded-md border px-2 py-1 text-center font-mono text-xs transition-colors',
													capturingShortcutAction === row.action
														? 'border-primary bg-primary/10 text-primary animate-pulse'
														: 'border-border bg-background hover:border-primary'
												]}
												aria-label={`Rebind ${row.label}, currently ${formatShortcutKeycap(shortcutDraft[row.action] ?? '')}`}
												aria-pressed={capturingShortcutAction === row.action}
												data-testid={`classroom.shortcut-key.${row.action}`}
												onclick={() => {
													capturingShortcutAction =
														capturingShortcutAction === row.action ? null : row.action;
													errorMessage = null;
												}}
											>
												{capturingShortcutAction === row.action
													? 'Press key…'
													: formatShortcutKeycap(shortcutDraft[row.action] ?? '')}
											</button>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				</div>
			{/if}

			{#if activeTab !== 'shortcuts' && activeTab !== 'characters'}
				<section
					class="border-border bg-muted/35 flex flex-col gap-3 rounded-xl border p-4"
					data-testid="classroom.behavior-transport"
				>
					<h3 class="text-sm font-bold">
						Copy {activeTab === 'rewards' ? 'rewards' : 'behaviors'} between classes
					</h3>
					{#if classSetsQuery.isLoading}
						<p class="text-muted-foreground text-xs">Loading your classes…</p>
					{:else if otherClasses.length === 0}
						<p class="text-muted-foreground text-xs">
							No other classes available to import from or copy to.
						</p>
					{:else}
						<div class="flex flex-wrap items-center gap-2">
							<select
								aria-label="Import from class"
								data-testid="classroom.behavior-transport.import-select"
								bind:value={importSourceClassId}
								class="border-input bg-background h-9 min-w-52 flex-1 rounded-md border px-2.5 text-sm"
							>
								<option value="">Import from another class…</option>
								{#each otherClasses as other (other.classId)}
									<option value={other.classId}>
										{other.name} (
										{activeTab === 'rewards'
											? `${other.hasCustomRewards ? 'Custom' : 'Default'} · ${other.rewards.length}`
											: `${other.hasCustomBehaviors ? 'Custom' : 'Default'} · ${other.behaviors.length}`}
										)
									</option>
								{/each}
							</select>
							<button
								type="button"
								disabled={!importSourceClassId || saving || copying}
								data-testid="classroom.behavior-transport.load"
								class="border-border bg-background hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold disabled:opacity-40"
								onclick={loadFromSelectedClass}
							>
								<Download class="size-3.5" aria-hidden="true" />
								Load set
							</button>
						</div>

						{#if otherEditableClasses.length > 0}
							<div class="flex flex-col gap-2">
								<div class="flex flex-wrap gap-2">
									{#each otherEditableClasses as target (target.classId)}
										{const checked = $derived(copyTargetIds.has(target.classId))}
										<button
											type="button"
											role="checkbox"
											aria-checked={checked}
											data-testid={`classroom.behavior-transport.target.${target.classId}`}
											class={[
												'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
												checked
													? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100'
													: 'border-border bg-background hover:bg-muted'
											]}
											onclick={() => toggleCopyTarget(target.classId)}
										>
											{#if checked}
												<Check class="size-3.5 text-emerald-600" aria-hidden="true" />
											{/if}
											{target.name}
										</button>
									{/each}
								</div>
								<div>
									<button
										type="button"
										disabled={copyTargetIds.size === 0 || copying || saving}
										data-testid="classroom.behavior-transport.copy"
										class="border-border bg-background hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold disabled:opacity-40"
										onclick={handleCopyToSelectedClasses}
									>
										{#if copying}
											<Loader class="size-3.5 animate-spin" aria-hidden="true" />
										{:else}
											<Copy class="size-3.5" aria-hidden="true" />
										{/if}
										Copy to {copyTargetIds.size}
										{copyTargetIds.size === 1 ? 'class' : 'classes'}
									</button>
								</div>
							</div>
						{/if}
					{/if}
				</section>
			{/if}
		</div>

		<footer
			class="border-border flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3"
		>
			<p class="min-h-5 flex-1 text-sm" role="status" aria-live="polite">
				{#if errorMessage}
					<span class="text-destructive" data-testid="classroom.setup.error">{errorMessage}</span>
				{:else if statusMessage}
					<span class="text-emerald-700 dark:text-emerald-300" data-testid="classroom.setup.status">
						{statusMessage}
					</span>
				{:else if capturingBehaviorId || capturingRewardId || capturingShortcutAction}
					<span class="text-muted-foreground">Press a key to bind, or Esc to cancel.</span>
				{/if}
			</p>
			<div class="flex items-center gap-2">
				{#if activeTab !== 'characters'}
					<button
						type="button"
						disabled={(activeTab === 'shortcuts' && isShortcutDefault) || saving || copying}
						data-testid="classroom.setup.reset"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium disabled:opacity-50"
						onclick={handleReset}
					>
						<RotateCcw class="size-4" aria-hidden="true" />
						Reset defaults
					</button>
				{/if}
				<button
					type="button"
					disabled={saving || copying}
					class="border-border hover:bg-muted h-9 rounded-lg border px-3 text-sm font-medium disabled:opacity-50"
					onclick={onClose}
				>
					{activeTab === 'characters' ? 'Done' : 'Cancel'}
				</button>
				{#if activeTab !== 'characters'}
					<button
						type="button"
						disabled={!activeTabDirty || saving || copying}
						data-testid="classroom.setup.save"
						class="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold disabled:opacity-50"
						onclick={handleSave}
					>
						{#if saving}
							<Loader class="size-4 animate-spin" aria-hidden="true" />
						{/if}
						Save
					</button>
				{/if}
			</div>
		</footer>
	</div>
</div>
