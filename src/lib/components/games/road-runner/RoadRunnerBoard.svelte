<script lang="ts">
	import type {
		RoadRunnerAction,
		RoadRunnerConfig,
		RoadRunnerPhase,
		RoadRunnerState
	} from '$convex/shared/games/types';
	import {
		BLACK_ROAD_SVG_PATH,
		ROAD_RUNNER_MAP_HEIGHT,
		ROAD_RUNNER_MAP_WIDTH,
		ROAD_RUNNER_NODES,
		ROAD_RUNNER_START_NODE,
		type RoadRunnerMapNode
	} from '$convex/shared/games/road_runner_map';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		ROAD_RUNNER_ASSETS,
		getRoadRunnerDiceFaceUrl,
		getRoadRunnerItemSpriteUrl
	} from '$lib/games/road-runner-assets';
	import { playRoadRunnerSfx } from '$lib/games/audio';

	let {
		config,
		state: gameState,
		onAction,
		onArrivalComplete
	}: {
		config: RoadRunnerConfig;
		state: RoadRunnerState;
		onAction: (action: RoadRunnerAction) => void;
		onArrivalComplete?: () => void;
	} = $props();

	const NODE_BY_ID = new Map<number, RoadRunnerMapNode>(
		ROAD_RUNNER_NODES.map((node) => [node.id, node])
	);

	const phase = $derived(gameState.phase);
	const movingPhase = $derived(gameState.phase.kind === 'moving' ? gameState.phase : null);
	const movingInstruction = $derived(
		movingPhase
			? `${gameState.teams[gameState.activeTeamIndex]?.name ?? 'Team'} rolled ${movingPhase.diceRoll}! Pick a glowing stop (up to ${movingPhase.diceRoll} steps)`
			: ''
	);
	const activeTeam = $derived(gameState.teams[gameState.activeTeamIndex]);
	const reachableSet = $derived.by(() => {
		const set = new SvelteSet<number>();
		if (gameState.phase.kind === 'moving') {
			for (const nodeId of gameState.phase.reachableNodes) set.add(nodeId);
		}
		return set;
	});

	let animatedNode = $state<number>(ROAD_RUNNER_START_NODE);
	let moving = $state(false);
	let runFrame = $state<0 | 1>(0);
	let facingLeft = $state(false);
	let lastAnimatedPhase: RoadRunnerPhase | null = null;
	let zipInterval: ReturnType<typeof setInterval> | undefined;

	let rolling = $state(false);
	let animatedFace = $state(6);
	let rollInterval: ReturnType<typeof setInterval> | undefined;
	let rollStopTimer: ReturnType<typeof setTimeout> | undefined;

	const tokenSprite = $derived(
		moving
			? runFrame === 0
				? ROAD_RUNNER_ASSETS.characters.roadrunnerRunA
				: ROAD_RUNNER_ASSETS.characters.roadrunnerRunB
			: ROAD_RUNNER_ASSETS.characters.roadrunnerIdle
	);
	const tokenNode = $derived(
		NODE_BY_ID.get(animatedNode) ?? NODE_BY_ID.get(gameState.roadRunnerNode) ?? ROAD_RUNNER_NODES[0]
	);

	function nodeX(nodeId: number): number {
		return NODE_BY_ID.get(nodeId)?.x ?? 0;
	}

	function clearZip() {
		if (zipInterval !== undefined) {
			clearInterval(zipInterval);
			zipInterval = undefined;
		}
	}

	function finishZip() {
		clearZip();
		moving = false;
		facingLeft = false;
		onArrivalComplete?.();
	}

	function startZip(path: readonly number[]) {
		clearZip();
		const startId = path[0] ?? gameState.roadRunnerNode;
		animatedNode = startId;
		moving = true;
		facingLeft = false;
		runFrame = 0;
		playRoadRunnerSfx('quickRun');
		let stepIndex = 0;
		zipInterval = setInterval(() => {
			stepIndex += 1;
			if (stepIndex >= path.length) {
				animatedNode = path[path.length - 1] ?? animatedNode;
				finishZip();
				return;
			}
			const prevId = path[stepIndex - 1] ?? startId;
			const nextId = path[stepIndex] ?? prevId;
			facingLeft = nodeX(nextId) < nodeX(prevId);
			animatedNode = nextId;
			runFrame = runFrame === 0 ? 1 : 0;
		}, 100);
	}

	function clearRollTimers() {
		if (rollInterval !== undefined) {
			clearInterval(rollInterval);
			rollInterval = undefined;
		}
		if (rollStopTimer !== undefined) {
			clearTimeout(rollStopTimer);
			rollStopTimer = undefined;
		}
	}

	function startDiceRoll() {
		if (rolling) return;
		rolling = true;
		playRoadRunnerSfx('dice');
		playRoadRunnerSfx('jump');
		rollInterval = setInterval(() => {
			animatedFace = 1 + Math.floor(Math.random() * 6);
		}, 55);
		rollStopTimer = setTimeout(() => {
			clearRollTimers();
			rolling = false;
			onAction({ kind: 'roll_dice' });
		}, 320);
	}

	$effect(() => {
		const currentPhase = gameState.phase;
		if (currentPhase === lastAnimatedPhase) return;
		lastAnimatedPhase = currentPhase;
		clearZip();
		if (
			(currentPhase.kind === 'taco_time' || currentPhase.kind === 'reveal') &&
			currentPhase.path.length > 1
		) {
			startZip(currentPhase.path);
		} else {
			moving = false;
			facingLeft = false;
			animatedNode = gameState.roadRunnerNode;
		}
	});

	$effect(() => {
		if (gameState.phase.kind !== 'ready_to_roll') {
			clearRollTimers();
			rolling = false;
		}
	});

	$effect(() => {
		return () => {
			clearZip();
			clearRollTimers();
		};
	});
</script>

<div
	data-testid="road-runner.board"
	class="relative mx-auto aspect-video max-h-full w-[min(100cqw,calc(100cqh*16/9))] max-w-full overflow-hidden rounded-2xl border-2 border-amber-500/40 bg-stone-950 shadow-2xl"
>
	<!-- Layer 1: canyon map background -->
	<img
		src={ROAD_RUNNER_ASSETS.backgrounds.map}
		alt="Road Runner canyon map"
		class="size-full object-fill select-none"
		draggable="false"
	/>

	<!-- Layer 2: road, lane markings, start marker, passive stop dots -->
	<svg
		viewBox="0 0 {ROAD_RUNNER_MAP_WIDTH} {ROAD_RUNNER_MAP_HEIGHT}"
		class="pointer-events-none absolute inset-0 z-0 size-full"
		aria-hidden="true"
	>
		<path
			d={BLACK_ROAD_SVG_PATH}
			fill="none"
			stroke="#1e242b"
			stroke-width="26"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
		<path
			d={BLACK_ROAD_SVG_PATH}
			fill="none"
			stroke="#f8fafc"
			stroke-width="3.5"
			stroke-dasharray="14 14"
		/>
		<g transform="translate(44 492)">
			<rect
				width="104"
				height="34"
				rx="17"
				fill="#0f172a"
				fill-opacity="0.88"
				stroke="#facc15"
				stroke-width="2"
			/>
			<text
				x="52"
				y="23"
				text-anchor="middle"
				font-size="18"
				font-weight="900"
				fill="#fde68a"
				font-family="ui-sans-serif, system-ui, sans-serif"
			>
				START
			</text>
		</g>
		{#each ROAD_RUNNER_NODES as node (node.id)}
			{#if !reachableSet.has(node.id)}
				<circle cx={node.x} cy={node.y} r="10" fill="#facc15" stroke="#0f172a" stroke-width="2.5" />
			{/if}
		{/each}
	</svg>

	<!-- Layer 2b: interactive reachable stops while moving -->
	{#if movingPhase}
		{#each movingPhase.reachableNodes as nodeId (nodeId)}
			{const node = $derived(NODE_BY_ID.get(nodeId))}
			{#if node}
				<button
					type="button"
					data-testid={`road-runner.node-${node.id}`}
					aria-label={`Move to stop ${node.id}`}
					onclick={() => onAction({ kind: 'move_to_node', targetNodeId: node.id })}
					class="absolute z-20 flex size-8 -translate-x-1/2 -translate-y-1/2 animate-pulse cursor-pointer items-center justify-center rounded-full border-2 border-amber-950 bg-amber-400 text-[clamp(11px,1.1vw,15px)] font-black text-stone-950 shadow-[0_0_0_4px_rgba(250,204,21,0.35),0_0_18px_rgba(250,204,21,0.85)] transition hover:scale-110 hover:bg-yellow-300"
					style={`left: ${(node.x / ROAD_RUNNER_MAP_WIDTH) * 100}%; top: ${(node.y / ROAD_RUNNER_MAP_HEIGHT) * 100}%; width: clamp(24px, 3.2vw, 38px); height: clamp(24px, 3.2vw, 38px);`}
				>
					{node.id}
				</button>
			{/if}
		{/each}
	{/if}

	<!-- Layer 4: animated Road Runner token (under the cliff mask) -->
	<div
		data-testid="road-runner.token"
		class="pointer-events-none absolute z-[5] -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-100 ease-linear"
		style={`left: ${(tokenNode.x / ROAD_RUNNER_MAP_WIDTH) * 100}%; top: ${(tokenNode.y / ROAD_RUNNER_MAP_HEIGHT) * 100}%;`}
	>
		{#if moving}
			<img
				src={ROAD_RUNNER_ASSETS.fx.smoke}
				alt=""
				aria-hidden="true"
				class="pointer-events-none absolute bottom-0 left-1/2 h-[clamp(28px,4vw,56px)] w-auto -translate-x-1/2 animate-ping object-contain opacity-80"
				draggable="false"
			/>
		{/if}
		<img
			src={tokenSprite}
			alt="Road Runner"
			class="h-[clamp(44px,6.2vw,88px)] w-auto object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,0.35)] transition-transform {moving &&
			facingLeft
				? 'scale-x-[-1]'
				: ''}"
			draggable="false"
		/>
	</div>

	<!-- Layer 5: foreground cliff overhang mask -->
	<img
		src={ROAD_RUNNER_ASSETS.backgrounds.mapTopLayer}
		alt=""
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 z-10 size-full object-fill select-none"
		draggable="false"
	/>

	<!-- Layer 3: active canyon items (above the cliff mask for easy visibility/clicking) -->
	{#each gameState.items as item (item.id)}
		{const node = $derived(NODE_BY_ID.get(item.nodeId))}
		{#if node}
			{const itemX = $derived(((node.itemX ?? node.x) / ROAD_RUNNER_MAP_WIDTH) * 100)}
			{const itemY = $derived(((node.itemY ?? node.y) / ROAD_RUNNER_MAP_HEIGHT) * 100)}
			{const canCollect = $derived(movingPhase !== null && reachableSet.has(item.nodeId))}
			{#if canCollect}
				<button
					type="button"
					data-testid={`road-runner.item-${item.nodeId}`}
					aria-label={`Collect item at stop ${item.nodeId}`}
					onclick={() => onAction({ kind: 'move_to_node', targetNodeId: item.nodeId })}
					class="group absolute z-20 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-2 border-amber-300 bg-amber-400/25 shadow-[0_0_16px_rgba(250,204,21,0.9)] transition hover:-translate-y-1 hover:bg-amber-300/40 hover:shadow-[0_0_24px_rgba(250,204,21,1)]"
					style={`left: ${itemX}%; top: ${itemY}%; width: clamp(36px, 4.6vw, 60px); height: clamp(36px, 4.6vw, 60px);`}
				>
					{#if item.visual === 'taco_bonus'}
						<img
							src={ROAD_RUNNER_ASSETS.fx.glow}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-[-35%] size-[170%] max-w-none animate-pulse object-contain opacity-90"
							draggable="false"
						/>
					{/if}
					<img
						src={getRoadRunnerItemSpriteUrl(item.visual)}
						alt=""
						aria-hidden="true"
						class="relative size-full object-contain drop-shadow-md select-none"
						draggable="false"
					/>
				</button>
			{:else}
				<div
					data-testid={`road-runner.item-${item.nodeId}`}
					class="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
					style={`left: ${itemX}%; top: ${itemY}%; width: clamp(30px, 3.8vw, 50px); height: clamp(30px, 3.8vw, 50px);`}
				>
					{#if item.visual === 'taco_bonus'}
						<img
							src={ROAD_RUNNER_ASSETS.fx.glow}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-[-35%] size-[170%] max-w-none animate-pulse object-contain opacity-90"
							draggable="false"
						/>
					{/if}
					<img
						src={getRoadRunnerItemSpriteUrl(item.visual)}
						alt=""
						aria-hidden="true"
						class="relative size-full object-contain drop-shadow-md select-none"
						draggable="false"
					/>
				</div>
			{/if}
		{/if}
	{/each}

	<!-- Layer 6: bottom-left action dock (empty rock corner, clear of all stops and items) -->
	{#if phase.kind === 'board' || phase.kind === 'ready_to_roll' || phase.kind === 'moving'}
		<div class="[container-type:size] pointer-events-none absolute inset-0 z-30">
			<div
				data-testid="road-runner.action-bar"
				class="pointer-events-auto absolute bottom-[1.8%] left-[1.2%] max-h-[24%] max-w-[36%] overflow-hidden"
			>
				{#if phase.kind === 'board'}
					<div
						class="flex min-w-0 items-center gap-[clamp(6px,0.8cqw,12px)] rounded-2xl border-2 border-amber-500/45 bg-stone-950/92 p-[clamp(6px,0.8cqw,10px)] shadow-2xl backdrop-blur-md"
					>
						<img
							src={ROAD_RUNNER_ASSETS.characters.coyoteQa}
							alt=""
							aria-hidden="true"
							class="h-[clamp(32px,13cqh,96px)] w-auto shrink-0 object-contain drop-shadow select-none"
							draggable="false"
						/>
						<div class="flex min-w-0 flex-col gap-[clamp(3px,0.8cqh,8px)]">
							<span
								class="self-start truncate rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[clamp(9px,1.1cqw,13px)] font-black tracking-wide text-amber-200 uppercase"
							>
								{activeTeam?.name ?? 'Team'}'s Turn
							</span>
							<div class="flex flex-wrap items-center gap-1.5">
								<button
									type="button"
									data-testid="road-runner.ask-question"
									onclick={() => onAction({ kind: 'ask_question' })}
									class="cursor-pointer rounded-xl border-2 border-stone-950 bg-amber-400 px-[clamp(8px,1.3cqw,16px)] py-[clamp(3px,0.9cqh,8px)] text-[clamp(10px,1.35cqw,18px)] font-black text-stone-950 shadow-[0_3px_0_#0f172a] hover:bg-amber-300"
								>
									Next Question
								</button>
								<button
									type="button"
									data-testid="road-runner.free-roll"
									onclick={() => onAction({ kind: 'free_roll' })}
									class="cursor-pointer rounded-xl border border-amber-500/40 bg-stone-800 px-[clamp(6px,0.9cqw,12px)] py-[clamp(3px,0.7cqh,6px)] text-[clamp(9px,1.1cqw,14px)] font-bold text-amber-100 hover:bg-stone-700"
								>
									Free Roll
								</button>
							</div>
						</div>
					</div>
				{:else if phase.kind === 'ready_to_roll'}
					<div
						class="flex min-w-0 items-center gap-[clamp(6px,0.8cqw,12px)] rounded-2xl border-2 border-amber-400/60 bg-stone-950/92 p-[clamp(6px,0.8cqw,10px)] shadow-2xl backdrop-blur-md"
					>
						<button
							type="button"
							aria-label="Roll dice"
							disabled={rolling}
							onclick={startDiceRoll}
							class="relative flex size-[clamp(32px,12cqh,84px)] shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-amber-400/60 bg-amber-400/15 shadow-[0_0_18px_rgba(250,204,21,0.55)] transition hover:scale-105 disabled:cursor-wait"
						>
							<img
								src={getRoadRunnerDiceFaceUrl(config.diceColor, animatedFace)}
								alt=""
								aria-hidden="true"
								class="size-[86%] object-contain select-none {rolling
									? 'animate-spin'
									: 'animate-pulse'}"
								draggable="false"
							/>
						</button>
						<button
							type="button"
							data-testid="road-runner.roll-dice"
							disabled={rolling}
							onclick={startDiceRoll}
							class="cursor-pointer rounded-xl border-2 border-stone-950 bg-amber-400 px-[clamp(8px,1.4cqw,18px)] py-[clamp(4px,1.1cqh,10px)] text-[clamp(11px,1.6cqw,22px)] font-black whitespace-nowrap text-stone-950 shadow-[0_3px_0_#0f172a] hover:bg-amber-300 disabled:cursor-wait disabled:opacity-70"
						>
							{rolling ? 'Rolling…' : 'Roll Dice!'}
						</button>
					</div>
				{:else if movingPhase}
					<div
						class="flex min-w-0 items-center gap-[clamp(6px,0.8cqw,12px)] rounded-2xl border-2 border-amber-400/60 bg-stone-950/92 p-[clamp(5px,0.75cqw,10px)] shadow-2xl backdrop-blur-md"
					>
						<img
							src={getRoadRunnerDiceFaceUrl(config.diceColor, movingPhase.diceRoll)}
							alt={`Rolled ${movingPhase.diceRoll}`}
							class="size-[clamp(24px,10cqh,68px)] shrink-0 object-contain drop-shadow select-none"
							draggable="false"
						/>
						<div
							data-testid="road-runner.move-instruction"
							class="min-w-0 rounded-xl bg-amber-400/15 px-[clamp(6px,0.85cqw,12px)] py-[clamp(3px,0.7cqh,8px)] text-[clamp(9px,1.25cqw,16px)] leading-tight font-bold break-words text-amber-100"
						>
							{movingInstruction}
						</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
