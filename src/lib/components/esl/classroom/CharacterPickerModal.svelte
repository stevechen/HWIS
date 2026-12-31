<script lang="ts">
	import { ArrowLeftRight, Check, Dices, Lock, Sparkles, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import {
		CLASSROOM_CHARACTERS,
		STANDARD_CLASSROOM_CHARACTERS,
		effectiveCharacterRedeemCost,
		getClassroomCharacter,
		type ClassroomCharacterSpec
	} from '$convex/shared/esl_classroom_characters';
	import type { CharacterPickerPreviewEngine } from '$lib/esl/classroom-characters/picker-preview-engine';

	type CategoryFilter = 'all' | 'animal' | 'monster' | 'hero';

	interface Props {
		open: boolean;
		mode: 'teacher' | 'redeem';
		studentName: string;
		currentCharacterId: string;
		ownerNameByCharacterId: ReadonlyMap<string, string>;
		studentBalance?: number;
		redeemCost?: number;
		redeemLabel?: string;
		busy?: boolean;
		onConfirm: (
			characterId: string,
			effectiveCost: number,
			isUnlock: boolean
		) => void | Promise<void>;
		onClose: () => void;
	}

	let {
		open,
		mode,
		studentName,
		currentCharacterId,
		ownerNameByCharacterId,
		studentBalance = 0,
		redeemCost = 15,
		redeemLabel = 'Change character',
		busy = false,
		onConfirm,
		onClose
	}: Props = $props();

	let categoryFilter = $state<CategoryFilter>('all');
	let pickedId = $state<string | null>(null);
	let hoveredId = $state<string | null>(null);
	let previewStageEl = $state<HTMLDivElement | null>(null);
	let previewCanvasEl = $state<HTMLCanvasElement | null>(null);
	let previewEngine = $state<CharacterPickerPreviewEngine | null>(null);
	let previewLoadState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let previewReadyId = $state<string | null>(null);
	let webglUnavailable = $state(false);
	let reducedMotion = $state(false);
	let hoverDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let committedPreviewId = $state<string | null>(null);

	function clearHoverTimer() {
		if (hoverDebounceTimer !== null) {
			clearTimeout(hoverDebounceTimer);
			hoverDebounceTimer = null;
		}
	}

	function scheduleCommittedPreview(targetId: string, immediate: boolean) {
		clearHoverTimer();
		if (immediate) {
			committedPreviewId = targetId;
			return;
		}
		hoverDebounceTimer = setTimeout(() => {
			hoverDebounceTimer = null;
			committedPreviewId = targetId;
		}, 120);
	}

	function handleCardHoverStart(characterId: string) {
		hoveredId = characterId;
		scheduleCommittedPreview(characterId, false);
	}

	function handleCardHoverEnd(characterId: string) {
		if (hoveredId !== characterId) return;
		hoveredId = null;
		scheduleCommittedPreview(pickedId ?? currentCharacterId, false);
	}

	let wasOpen = false;
	$effect(() => {
		const isOpen = open;
		if (isOpen && !wasOpen) {
			untrack(() => {
				categoryFilter = 'all';
				pickedId = null;
				hoveredId = null;
				previewReadyId = null;
				previewLoadState = 'idle';
				committedPreviewId = currentCharacterId;
				clearHoverTimer();
			});
		} else if (!isOpen && wasOpen) {
			untrack(() => {
				clearHoverTimer();
				hoveredId = null;
				previewReadyId = null;
				previewLoadState = 'idle';
			});
		}
		wasOpen = isOpen;
	});

	$effect(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
		const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
		reducedMotion = mq.matches;
		const onChange = (ev: MediaQueryListEvent) => {
			reducedMotion = ev.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	// Lazily initialize a dedicated single-stage WebGL preview engine while dialog is open.
	$effect(() => {
		const isOpen = open;
		const isReduced = reducedMotion;
		const container = previewStageEl;
		const canvas = previewCanvasEl;
		if (!isOpen || isReduced || !container || !canvas) return;

		let cancelled = false;
		let mountedEngine: CharacterPickerPreviewEngine | null = null;
		webglUnavailable = false;

		const init = async () => {
			try {
				const [THREE, gltfMod, skelMod, engineMod] = await Promise.all([
					import('three'),
					import('three/examples/jsm/loaders/GLTFLoader.js'),
					import('three/examples/jsm/utils/SkeletonUtils.js'),
					import('$lib/esl/classroom-characters/picker-preview-engine')
				]);
				if (cancelled) return;
				mountedEngine = new engineMod.CharacterPickerPreviewEngine({
					THREE,
					GLTFLoaderClass: gltfMod.GLTFLoader,
					SkeletonUtils: skelMod,
					canvas,
					container,
					onLoadStateChange: (state, characterId) => {
						if (cancelled) return;
						previewLoadState = state;
						if (state === 'ready') {
							previewReadyId = characterId;
						} else if (state === 'error' && previewReadyId === characterId) {
							previewReadyId = null;
						}
					},
					onContextLost: () => {
						if (!cancelled) {
							webglUnavailable = true;
							previewReadyId = null;
						}
					},
					onContextRestored: () => {
						if (!cancelled) {
							webglUnavailable = false;
						}
					}
				});
				previewEngine = mountedEngine;
			} catch {
				if (!cancelled) {
					webglUnavailable = true;
					previewReadyId = null;
					previewLoadState = 'error';
				}
			}
		};

		void init();

		return () => {
			cancelled = true;
			clearHoverTimer();
			if (mountedEngine) {
				mountedEngine.dispose();
			}
			previewEngine = null;
			previewReadyId = null;
			previewLoadState = 'idle';
		};
	});

	const filteredCharacters = $derived(
		categoryFilter === 'all'
			? CLASSROOM_CHARACTERS
			: CLASSROOM_CHARACTERS.filter((c) => c.category === categoryFilter)
	);

	const pickedSpec = $derived(
		pickedId ? (CLASSROOM_CHARACTERS.find((c) => c.id === pickedId) ?? null) : null
	);

	const activePreviewId = $derived(hoveredId ?? pickedId ?? currentCharacterId);
	const previewSpec = $derived(getClassroomCharacter(activePreviewId));
	const previewOwner = $derived(ownerNameByCharacterId.get(previewSpec.id));
	const previewIsCurrent = $derived(previewSpec.id === currentCharacterId);
	const previewIsPicked = $derived(previewSpec.id === pickedId);
	const previewIsUnlockable = $derived(previewSpec.tier === 'unlockable');
	const previewCost = $derived(effectiveCharacterRedeemCost(previewSpec, redeemCost));
	const previewShortage = $derived(previewCost - studentBalance);
	const showLive3d = $derived(
		!reducedMotion && !webglUnavailable && previewReadyId === previewSpec.id
	);

	$effect(() => {
		if (!open || !previewEngine) return;
		const target = committedPreviewId ?? currentCharacterId;
		previewEngine.setCharacter(target);
	});

	const pickedCost = $derived(
		pickedSpec ? effectiveCharacterRedeemCost(pickedSpec, redeemCost) : redeemCost
	);
	const pickedIsUnlock = $derived(pickedSpec?.tier === 'unlockable');
	const pickedOwner = $derived(pickedSpec ? ownerNameByCharacterId.get(pickedSpec.id) : undefined);

	function canSelect(character: ClassroomCharacterSpec): boolean {
		if (character.id === currentCharacterId) return false;
		if (mode === 'teacher') return true;
		if (ownerNameByCharacterId.has(character.id)) return false;
		return studentBalance >= effectiveCharacterRedeemCost(character, redeemCost);
	}

	function pickRandomUnused() {
		const unused = STANDARD_CLASSROOM_CHARACTERS.filter(
			(c) => c.id !== currentCharacterId && !ownerNameByCharacterId.has(c.id)
		);
		const pool =
			unused.length > 0
				? unused
				: STANDARD_CLASSROOM_CHARACTERS.filter((c) => c.id !== currentCharacterId);
		if (pool.length === 0) return;
		pickedId = pool[Math.floor(Math.random() * pool.length)].id;
		scheduleCommittedPreview(pickedId, true);
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open) return;
		if (event.code === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
	}

	const FILTER_TABS: readonly { id: CategoryFilter; label: string }[] = [
		{ id: 'all', label: `All (${CLASSROOM_CHARACTERS.length})` },
		{
			id: 'animal',
			label: `Animals (${CLASSROOM_CHARACTERS.filter((c) => c.category === 'animal').length})`
		},
		{
			id: 'monster',
			label: `Monsters (${CLASSROOM_CHARACTERS.filter((c) => c.category === 'monster').length})`
		},
		{
			id: 'hero',
			label: `Special (${CLASSROOM_CHARACTERS.filter((c) => c.category === 'hero').length})`
		}
	];
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div class="fixed inset-0 z-70 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
		<button
			type="button"
			class="absolute inset-0 cursor-default"
			aria-label="Close character picker"
			tabindex="-1"
			onclick={onClose}
		></button>
		<div
			class="bg-background border-border animate-behavior-modal-in relative flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border-2 shadow-2xl"
			role="dialog"
			aria-modal="true"
			aria-labelledby="character-picker-title"
			data-testid="classroom.character-picker"
		>
			<header
				class="border-border flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
			>
				<div class="flex flex-col gap-0.5">
					<h2 id="character-picker-title" class="flex items-center gap-2 text-lg font-extrabold">
						{#if mode === 'redeem'}
							<Sparkles class="size-5 text-amber-500" aria-hidden="true" />
							Choose New Character · {studentName}
						{:else}
							Change Character · {studentName}
						{/if}
					</h2>
					<p class="text-muted-foreground text-xs sm:text-sm">
						{#if mode === 'redeem'}
							Available balance: <strong class="text-foreground tabular-nums"
								>{studentBalance} pts</strong
							>
							· Standard change: <strong>{redeemCost} pts</strong> · Canceling costs 0 pts.
						{:else}
							Pick any unused character, or click a taken character to swap with that student.
						{/if}
					</p>
				</div>

				<div class="flex items-center gap-2">
					{#if mode === 'teacher'}
						<button
							type="button"
							class="border-border hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
							data-testid="classroom.character-picker.random"
							onclick={pickRandomUnused}
						>
							<Dices class="size-3.5" aria-hidden="true" />
							Random unused
						</button>
					{/if}
					<button
						type="button"
						class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 items-center justify-center rounded-lg"
						aria-label="Close"
						onclick={onClose}
					>
						<X class="size-4" aria-hidden="true" />
					</button>
				</div>
			</header>

			<div class="border-border flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-2.5">
				<div
					class="bg-muted inline-flex flex-wrap rounded-lg p-1"
					role="tablist"
					aria-label="Character category"
				>
					{#each FILTER_TABS as tab (tab.id)}
						<button
							type="button"
							role="tab"
							aria-selected={categoryFilter === tab.id}
							data-testid={`classroom.character-picker.tab.${tab.id}`}
							class={[
								'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
								categoryFilter === tab.id
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'
							]}
							onclick={() => (categoryFilter = tab.id)}
						>
							{tab.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="flex min-h-0 flex-1 flex-col md:flex-row">
				<div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
					<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
						{#each filteredCharacters as character (character.id)}
							{const isCurrent = $derived(character.id === currentCharacterId)}
							{const owner = $derived(ownerNameByCharacterId.get(character.id))}
							{const isUnlockable = $derived(character.tier === 'unlockable')}
							{const cost = $derived(effectiveCharacterRedeemCost(character, redeemCost))}
							{const shortage = $derived(cost - studentBalance)}
							{const selectable = $derived(canSelect(character))}
							{const isPicked = $derived(pickedId === character.id)}
							<span
								class="flex"
								role="presentation"
								onpointerenter={() => handleCardHoverStart(character.id)}
								onpointerleave={() => handleCardHoverEnd(character.id)}
							>
								<button
									type="button"
									disabled={busy || !selectable}
									data-testid={`classroom.character-option.${character.id}`}
									class={[
										'relative flex w-full flex-col items-center gap-1.5 rounded-xl border-2 p-2.5 text-center transition-all select-none',
										isPicked
											? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-400/70 dark:bg-emerald-950/50'
											: isUnlockable && selectable
												? 'border-amber-400/80 bg-amber-50/60 hover:-translate-y-0.5 hover:border-amber-500 hover:shadow-md dark:bg-amber-950/25'
												: selectable
													? 'border-border bg-card hover:-translate-y-0.5 hover:border-emerald-500/60 hover:shadow-sm'
													: 'border-border bg-muted/40 cursor-not-allowed opacity-60'
									]}
									onclick={() => {
										if (selectable) {
											pickedId = character.id;
											scheduleCommittedPreview(character.id, true);
										}
									}}
								>
									{#if isUnlockable}
										<span
											class="inline-flex items-center gap-0.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs"
										>
											{#if mode === 'redeem'}
												<Lock class="size-2.5" aria-hidden="true" />
												Unlock · {cost}
											{:else}
												<Sparkles class="size-2.5" aria-hidden="true" />
												Special
											{/if}
										</span>
									{:else if isPicked}
										<span
											class="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
										>
											<Check class="size-2.5" aria-hidden="true" />
											Selected
										</span>
									{/if}

									<img
										src={character.thumbnailPath}
										alt={character.name}
										loading="lazy"
										class="size-16 object-contain drop-shadow-xs sm:size-20"
									/>

									<span class="text-xs leading-tight font-bold sm:text-sm">{character.name}</span>

									{#if isCurrent}
										<span class="text-muted-foreground text-[10px] font-semibold">Current</span>
									{:else if owner && mode === 'redeem'}
										<span class="text-muted-foreground max-w-full truncate text-[10px] font-medium">
											Owned by {owner}
										</span>
									{:else if owner && mode === 'teacher'}
										<span
											class="inline-flex max-w-full items-center gap-0.5 truncate rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900 dark:bg-sky-950 dark:text-sky-200"
										>
											<ArrowLeftRight class="size-2.5 shrink-0" aria-hidden="true" />
											Swap w/ {owner}
										</span>
									{:else if mode === 'redeem' && shortage > 0}
										<span class="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
											Need {shortage} more
										</span>
									{:else if mode === 'redeem'}
										<span
											class="text-[10px] font-semibold text-amber-700 tabular-nums dark:text-amber-300"
										>
											−{cost} pts
										</span>
									{/if}
								</button>
							</span>
						{/each}
					</div>
				</div>

				<aside
					class="border-border bg-muted/25 flex shrink-0 flex-row items-center gap-3 border-t p-3 md:w-72 md:flex-col md:items-stretch md:gap-2.5 md:border-t-0 md:border-l md:p-4 lg:w-80"
					data-testid="classroom.character-picker.preview-stage"
				>
					<div
						bind:this={previewStageEl}
						class="relative size-20 shrink-0 overflow-hidden rounded-xl border border-slate-600/60 bg-gradient-to-b from-slate-700 via-slate-800 to-slate-900 shadow-inner md:aspect-square md:h-auto md:w-full"
					>
						{#if !reducedMotion && !webglUnavailable}
							<canvas
								bind:this={previewCanvasEl}
								data-testid="classroom.character-picker.preview-canvas"
								class="block size-full cursor-grab touch-none active:cursor-grabbing"
								aria-label={`Live 3D preview of ${previewSpec.name}`}
							></canvas>
						{/if}

						<img
							src={previewSpec.thumbnailPath}
							alt={previewSpec.name}
							class={[
								'pointer-events-none absolute inset-0 m-auto size-4/5 object-contain drop-shadow-md transition-opacity duration-200',
								showLive3d ? 'opacity-0' : 'opacity-100'
							]}
						/>

						<span
							class={[
								'pointer-events-none absolute top-2 left-2 hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-xs md:inline-flex',
								previewIsUnlockable ? 'bg-amber-500 text-white' : 'bg-slate-900/75 text-slate-100'
							]}
						>
							{#if previewIsUnlockable}
								<Sparkles class="size-2.5" aria-hidden="true" />
								{mode === 'redeem' ? `Special · ${previewCost} pts` : 'Special'}
							{:else if previewSpec.category === 'monster'}
								Monster
							{:else}
								Animal
							{/if}
						</span>

						{#if previewLoadState === 'loading' && !reducedMotion && !webglUnavailable}
							<span
								class="pointer-events-none absolute top-2 right-2 hidden rounded-full bg-slate-900/75 px-2 py-0.5 text-[10px] font-medium text-slate-200 md:inline-flex"
							>
								Loading 3D…
							</span>
						{/if}

						{#if showLive3d}
							<button
								type="button"
								data-testid="classroom.character-picker.celebrate"
								class="absolute right-2 bottom-2 hidden items-center gap-1 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs transition-colors hover:bg-emerald-600 md:inline-flex"
								onclick={() => previewEngine?.triggerCelebrate()}
							>
								<Sparkles class="size-3" aria-hidden="true" />
								Celebrate
							</button>
						{/if}
					</div>

					<div class="flex min-w-0 flex-1 flex-col gap-1 text-left md:flex-none md:text-center">
						<div class="flex flex-wrap items-center gap-1.5 md:justify-center">
							<h3
								class="text-base leading-tight font-extrabold"
								data-testid="classroom.character-picker.preview-name"
							>
								{previewSpec.name}
							</h3>
							{#if previewIsCurrent}
								<span
									class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[10px] font-semibold"
								>
									Current
								</span>
							{:else if previewIsPicked}
								<span
									class="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white"
								>
									Selected
								</span>
							{:else if previewOwner && mode === 'redeem'}
								<span
									class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[10px] font-semibold"
								>
									Owned by {previewOwner}
								</span>
							{:else if previewOwner && mode === 'teacher'}
								<span
									class="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-900 dark:bg-sky-950 dark:text-sky-200"
								>
									Swap w/ {previewOwner}
								</span>
							{:else if mode === 'redeem' && previewShortage > 0}
								<span
									class="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300"
								>
									Need {previewShortage} more
								</span>
							{:else if mode === 'redeem'}
								<span
									class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 tabular-nums dark:bg-amber-950 dark:text-amber-300"
								>
									−{previewCost} pts
								</span>
							{:else}
								<span
									class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
								>
									Available
								</span>
							{/if}
						</div>
						<p class="text-muted-foreground text-[11px]">
							{#if reducedMotion}
								Static preview (reduced motion)
							{:else if webglUnavailable}
								Static preview (3D unavailable)
							{:else}
								Hover or click to preview · Drag to spin
							{/if}
						</p>
					</div>
				</aside>
			</div>

			<footer
				class="border-border flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3"
			>
				<div class="text-xs sm:text-sm">
					{#if pickedSpec}
						{#if mode === 'teacher' && pickedOwner}
							Swap <strong>{studentName}</strong> with <strong>{pickedOwner}</strong>
							({pickedSpec.name})
						{:else if mode === 'redeem' && pickedIsUnlock}
							Unlock <strong>{pickedSpec.name}</strong> for
							<strong class="tabular-nums">−{pickedCost} pts</strong>
						{:else if mode === 'redeem'}
							Switch to <strong>{pickedSpec.name}</strong> · {redeemLabel} (<strong
								class="tabular-nums">−{pickedCost} pts</strong
							>)
						{:else}
							Assign <strong>{pickedSpec.name}</strong> to <strong>{studentName}</strong>
						{/if}
					{:else}
						<span class="text-muted-foreground">Select a character above to continue.</span>
					{/if}
				</div>

				<div class="flex items-center gap-2">
					<button
						type="button"
						class="border-border hover:bg-muted h-9 rounded-lg border px-4 text-sm font-medium"
						data-testid="classroom.character-picker.cancel"
						onclick={onClose}
					>
						Cancel
					</button>
					<button
						type="button"
						disabled={!pickedSpec || busy}
						data-testid="classroom.character-picker.confirm"
						class={[
							'h-9 rounded-lg px-4 text-sm font-bold text-white transition-colors disabled:opacity-45',
							mode === 'redeem'
								? 'bg-amber-600 hover:bg-amber-700'
								: 'bg-emerald-600 hover:bg-emerald-700'
						]}
						onclick={() => {
							if (pickedSpec) {
								void onConfirm(pickedSpec.id, pickedCost, pickedIsUnlock);
							}
						}}
					>
						{#if mode === 'redeem' && pickedSpec}
							{pickedIsUnlock
								? `Unlock ${pickedSpec.name} (−${pickedCost})`
								: `Confirm (−${pickedCost} pts)`}
						{:else if pickedOwner}
							Swap Characters
						{:else}
							Assign Character
						{/if}
					</button>
				</div>
			</footer>
		</div>
	</div>
{/if}
