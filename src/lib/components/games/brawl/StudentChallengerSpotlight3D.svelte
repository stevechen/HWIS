<script lang="ts">
	import type { ClassroomCharacterSpec } from '$convex/shared/esl_classroom_characters';
	import type { CharacterPickerPreviewEngine } from '$lib/esl/classroom-characters/picker-preview-engine';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';

	type SpotlightReaction = {
		kind: 'celebrate' | 'wrong';
		seq: number;
	};

	type SpotlightTimer = {
		remaining: number;
		percent: number;
		isWarning: boolean;
		isTimeUp: boolean;
	};

	let {
		studentName,
		character,
		teamName,
		teamMascotId,
		teamColor,
		isStealAttempt = false,
		reaction = null,
		timer = null
	}: {
		studentName: string;
		character: ClassroomCharacterSpec;
		teamName: string;
		teamMascotId: string;
		teamColor: string;
		isStealAttempt?: boolean;
		reaction?: SpotlightReaction | null;
		timer?: SpotlightTimer | null;
	} = $props();

	let stageEl = $state<HTMLDivElement | null>(null);
	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let previewEngine = $state<CharacterPickerPreviewEngine | null>(null);
	let previewReadyId = $state<string | null>(null);
	let previewLoadState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let webglUnavailable = $state(false);
	let reducedMotion = $state(false);
	let activeReaction = $state<'celebrate' | 'wrong' | null>(null);
	let lastReactionSeq = 0;
	let reactionTimer: ReturnType<typeof setTimeout> | null = null;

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

	$effect(() => {
		return () => {
			if (reactionTimer !== null) {
				clearTimeout(reactionTimer);
				reactionTimer = null;
			}
		};
	});

	$effect(() => {
		const isReduced = reducedMotion;
		const container = stageEl;
		const canvas = canvasEl;
		if (isReduced || !container || !canvas) return;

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
			if (mountedEngine) {
				mountedEngine.dispose();
			}
			previewEngine = null;
			previewReadyId = null;
			previewLoadState = 'idle';
		};
	});

	$effect(() => {
		const engine = previewEngine;
		const targetId = character.id;
		if (!engine) return;
		engine.setCharacter(targetId);
	});

	$effect(() => {
		const current = reaction;
		const engine = previewEngine;
		if (!current || current.seq <= lastReactionSeq) return;
		lastReactionSeq = current.seq;
		activeReaction = current.kind;
		if (reactionTimer !== null) clearTimeout(reactionTimer);
		reactionTimer = setTimeout(
			() => {
				activeReaction = null;
				reactionTimer = null;
			},
			current.kind === 'celebrate' ? 850 : 720
		);
		if (engine) {
			if (current.kind === 'celebrate') engine.triggerCelebrate();
			else engine.triggerWrong();
		}
	});

	const showLive3d = $derived(
		!reducedMotion && !webglUnavailable && previewReadyId === character.id
	);
</script>

<aside
	data-testid="brawl.active-speaker"
	data-character-id={character.id}
	aria-label={`${isStealAttempt ? 'Stealing' : 'Answering'}: ${studentName} (${teamName})`}
	class="flex h-full min-h-0 w-[clamp(190px,20vw,290px)] shrink-0 flex-col items-center justify-between gap-[clamp(8px,1.4dvh,16px)] overflow-hidden rounded-3xl border-4 bg-slate-900/92 p-[clamp(10px,1.4vw,18px)] backdrop-blur-md transition-all {activeReaction ===
	'celebrate'
		? 'border-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.45)] ring-2 ring-amber-300/70'
		: activeReaction === 'wrong'
			? 'border-rose-400 shadow-[0_0_24px_rgba(244,63,94,0.4)] ring-2 ring-rose-400/60'
			: isStealAttempt
				? 'border-amber-400/90 shadow-xl ring-2 ring-amber-400/45'
				: 'border-emerald-400/75 shadow-xl ring-2 ring-emerald-400/35'}"
>
	<!-- Top: Team Brawl Stars Icon & Name -->
	<div class="flex w-full min-w-0 shrink-0 flex-col items-center gap-[clamp(4px,0.7dvh,8px)]">
		{#if isStealAttempt}
			<span
				class="rounded-full border border-slate-950 bg-amber-400 px-3 py-0.5 text-[clamp(11px,1.4dvh,14px)] leading-none font-black tracking-wider text-slate-950 uppercase shadow-xs"
			>
				Steal!
			</span>
		{/if}
		<div class="flex w-full min-w-0 items-center justify-center gap-2">
			<MascotAvatar mascotId={teamMascotId} class="size-[clamp(30px,4.2dvh,46px)] shrink-0" />
			<span
				class="min-w-0 truncate text-[clamp(15px,2dvh,22px)] leading-tight font-black text-white"
			>
				{teamName}
			</span>
		</div>
		<span class="h-1 w-14 rounded-full" style:background-color={teamColor} aria-hidden="true"
		></span>
	</div>

	<!-- Center: Live 3D Character Turntable with instant 2D fallback -->
	<div class="flex min-h-0 w-full flex-1 items-center justify-center">
		<div
			bind:this={stageEl}
			data-testid="brawl.challenger-stage"
			class="relative aspect-square max-h-full w-full max-w-full overflow-hidden rounded-2xl border-2 border-slate-600/80 bg-gradient-to-b from-slate-800 via-slate-900 to-slate-950 shadow-inner"
		>
			{#if !reducedMotion && !webglUnavailable}
				<canvas
					bind:this={canvasEl}
					data-testid="brawl.challenger-canvas"
					class="block size-full cursor-grab touch-none active:cursor-grabbing"
					aria-label={`Live 3D avatar for ${studentName} (${character.name})`}
				></canvas>
			{/if}

			<img
				src={character.thumbnailPath}
				alt={character.name}
				data-testid="brawl.challenger-fallback"
				class={[
					'pointer-events-none absolute inset-0 m-auto size-4/5 object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)] transition-opacity duration-200',
					showLive3d ? 'opacity-0' : 'opacity-100',
					!reducedMotion && !showLive3d && activeReaction === 'celebrate' && 'animate-bounce',
					!reducedMotion && !showLive3d && activeReaction === 'wrong' && 'challenger-shake'
				]}
			/>

			{#if previewLoadState === 'loading' && !reducedMotion && !webglUnavailable}
				<span
					class="pointer-events-none absolute top-2 right-2 rounded-full bg-slate-950/75 px-2 py-0.5 text-[10px] font-bold text-slate-200"
				>
					3D…
				</span>
			{/if}
		</div>
	</div>

	<!-- Bottom: Student Nameplate -->
	<div class="w-full min-w-0 shrink-0 space-y-2 text-center">
		<span class="block truncate text-[clamp(20px,2.9dvh,32px)] leading-tight font-black text-white"
			>{studentName}</span
		>
		{#if timer}
			<div data-testid="brawl.timer" class="flex w-full flex-col items-center gap-1">
				<div class="flex items-center justify-center gap-2">
					{#if timer.isTimeUp}
						<span
							data-testid="brawl.time-up"
							role="status"
							aria-live="assertive"
							class="animate-pulse rounded-lg border border-rose-300 bg-rose-600 px-2 py-0.5 text-[clamp(11px,1.4dvh,14px)] leading-none font-black tracking-wide text-white uppercase shadow"
						>
							Time's Up!
						</span>
					{/if}
					<span
						data-testid="brawl.timer-remaining"
						class="font-mono text-[clamp(18px,2.6dvh,28px)] leading-none font-black tabular-nums {timer.isTimeUp ||
						timer.isWarning
							? 'text-rose-400'
							: 'text-amber-300'}"
					>
						{timer.remaining}s
					</span>
				</div>
				<div
					class="h-[clamp(8px,1.1dvh,12px)] w-full overflow-hidden rounded-full bg-slate-800 {timer.isTimeUp
						? 'ring-2 ring-rose-500/80'
						: ''}"
				>
					<div
						class="h-full transition-all duration-700 {timer.isTimeUp || timer.isWarning
							? 'bg-rose-500'
							: 'bg-emerald-400'}"
						style={`width: ${timer.percent}%`}
					></div>
				</div>
			</div>
		{/if}
	</div>
</aside>

<style>
	@keyframes challenger-shake {
		0%,
		100% {
			transform: translateX(0) rotate(0deg);
		}
		20% {
			transform: translateX(-6px) rotate(-5deg);
		}
		40% {
			transform: translateX(6px) rotate(5deg);
		}
		60% {
			transform: translateX(-4px) rotate(-3deg);
		}
		80% {
			transform: translateX(4px) rotate(3deg);
		}
	}

	.challenger-shake {
		animation: challenger-shake 0.55s ease-in-out;
	}
</style>
