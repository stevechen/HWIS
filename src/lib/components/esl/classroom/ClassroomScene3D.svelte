<script lang="ts">
	import { Shield } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import type { ClassroomAttendance } from '$convex/shared/esl_classroom';
	import type { SeatPlacement } from '$convex/shared/esl_seating';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import type {
		ClassroomEffectKind,
		ClassroomSceneEngine,
		SeatScreenRect
	} from '$lib/esl/classroom-characters/scene3d-engine';

	type StudentId = Id<'esl_students'>;

	type SeatEffectState = {
		id: number;
		kind: ClassroomEffectKind;
		text: string;
		sparkle: boolean;
	};

	type GroupBadgeInfo = {
		idx: number;
		team: { id: string; name: string; color: string };
	};

	interface Props {
		cols: number;
		rows: number;
		axes: { rowIndices: number[]; colIndices: number[]; blackboardPosition: 'top' | 'bottom' };
		visibleSeats: readonly SeatPlacement<StudentId>[];
		activeStudents: readonly SeatingStudent[];
		activeStudentById: ReadonlyMap<StudentId, SeatingStudent>;
		labelByStudentId: ReadonlyMap<StudentId, string>;
		characterByStudentId: ReadonlyMap<StudentId, string>;
		selected: ReadonlySet<StudentId>;
		topPerformerIds: ReadonlySet<string>;
		absentLastClassIds?: ReadonlySet<StudentId>;
		protectedStudentIds?: ReadonlySet<StudentId>;
		seatSwapSourceId?: StudentId | null;
		seatEffects: ReadonlyMap<StudentId, SeatEffectState>;
		missCountsByStudent: ReadonlyMap<StudentId, { m: number; w: number }>;
		groupTeamByStudentId: ReadonlyMap<StudentId, GroupBadgeInfo>;
		effectiveSeatMode: 'regular' | 'group';
		rollCallMode: boolean;
		canEdit: boolean;
		thresholdM: number;
		thresholdW: number;
		hasSeatedStudents: boolean;
		getAttendance: (studentId: StudentId) => {
			att: ClassroomAttendance | undefined;
			lateAt?: number;
		};
		getSpendableBalance: (studentId: StudentId) => number;
		formatTimeHHMM: (at?: number) => string;
		onSeatClick: (event: MouseEvent, studentId: StudentId) => void;
		onSeatPointerDown: (event: PointerEvent, studentId: StudentId) => void;
		onGridPointerMove: (event: PointerEvent) => void;
		onClearSelection?: () => void;
		onOpenCharacterPicker?: (studentId: StudentId) => void;
		onWebglUnavailable?: () => void;
		lastEffectSignal?: {
			studentIds: readonly StudentId[];
			kind: ClassroomEffectKind;
			big?: boolean;
			seq: number;
		} | null;
		paused?: boolean;
	}

	let {
		cols,
		rows,
		axes,
		visibleSeats,
		activeStudents,
		activeStudentById,
		labelByStudentId,
		characterByStudentId,
		selected,
		topPerformerIds,
		absentLastClassIds = new Set<StudentId>(),
		protectedStudentIds = new Set<StudentId>(),
		seatSwapSourceId = null,
		seatEffects,
		missCountsByStudent,
		groupTeamByStudentId,
		effectiveSeatMode,
		rollCallMode,
		canEdit,
		thresholdM,
		thresholdW,
		hasSeatedStudents,
		getAttendance,
		getSpendableBalance,
		formatTimeHHMM,
		onSeatClick,
		onSeatPointerDown,
		onGridPointerMove,
		onClearSelection,
		onOpenCharacterPicker,
		onWebglUnavailable,
		lastEffectSignal = null,
		paused = false
	}: Props = $props();

	const SPARKLE_OFFSETS = [
		{ tx: '-26px', ty: '-22px', color: 'bg-amber-400' },
		{ tx: '28px', ty: '-20px', color: 'bg-emerald-400' },
		{ tx: '-34px', ty: '4px', color: 'bg-yellow-300' },
		{ tx: '34px', ty: '6px', color: 'bg-amber-300' },
		{ tx: '-16px', ty: '-34px', color: 'bg-emerald-300' },
		{ tx: '18px', ty: '-32px', color: 'bg-amber-400' }
	] as const;

	let stageEl = $state<HTMLDivElement | null>(null);
	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let engine = $state<ClassroomSceneEngine | null>(null);
	let sceneReady = $state(false);
	let contextLost = $state(false);
	let screenRects = $state<SeatScreenRect[]>([]);
	let lastHandledEffectSeq = 0;

	const seatByCoord = $derived(
		new Map(
			visibleSeats.map((seat): [string, SeatPlacement<StudentId>] => [`${seat.x},${seat.y}`, seat])
		)
	);

	const rectByCoord = $derived(
		new Map(screenRects.map((rect): [string, SeatScreenRect] => [`${rect.x},${rect.y}`, rect]))
	);

	const effectiveGridSeats = $derived.by(() => {
		if (hasSeatedStudents) {
			return visibleSeats.map((seat) => ({
				studentId: seat.studentId,
				x: seat.x,
				y: seat.y
			}));
		}
		// Auto-arrange unseated rosters cleanly on the 3D floor so empty classrooms stay alive.
		return activeStudents.slice(0, cols * rows).map((student, index) => ({
			studentId: student._id,
			x: index % cols,
			y: Math.floor(index / cols)
		}));
	});

	const fallbackRectFor = (x: number, y: number): SeatScreenRect => {
		const visualRow = axes.rowIndices.indexOf(y);
		const visualCol = axes.colIndices.indexOf(x);
		const safeRow = visualRow >= 0 ? visualRow : 0;
		const safeCol = visualCol >= 0 ? visualCol : 0;
		const widthPct = 99 / Math.max(1, cols);
		const heightPct = 82 / Math.max(1, rows);
		return {
			x,
			y,
			leftPct: 0.5 + safeCol * widthPct,
			topPct: 10 + safeRow * heightPct,
			widthPct,
			heightPct,
			deskTopPct: 45,
			deskBottomPct: 90
		};
	};

	// Lazily import Three.js + GLTFLoader + SkeletonUtils + engine solely on the client.
	$effect(() => {
		const container = stageEl;
		const canvas = canvasEl;
		if (!container || !canvas) return;

		let cancelled = false;
		let mountedEngine: ClassroomSceneEngine | null = null;

		const init = async () => {
			try {
				const [THREE, gltfMod, skelMod, engineMod] = await Promise.all([
					import('three'),
					import('three/examples/jsm/loaders/GLTFLoader.js'),
					import('three/examples/jsm/utils/SkeletonUtils.js'),
					import('$lib/esl/classroom-characters/scene3d-engine')
				]);
				if (cancelled) return;
				mountedEngine = new engineMod.ClassroomSceneEngine({
					THREE,
					GLTFLoaderClass: gltfMod.GLTFLoader,
					SkeletonUtils: skelMod,
					canvas,
					container,
					cols: untrack(() => cols),
					rows: untrack(() => rows),
					onRectsChange: (rects) => {
						if (!cancelled) screenRects = rects;
					},
					onContextLost: () => {
						if (!cancelled) contextLost = true;
					},
					onContextRestored: () => {
						if (!cancelled) contextLost = false;
					}
				});
				engine = mountedEngine;
				sceneReady = true;
			} catch {
				if (!cancelled) {
					sceneReady = false;
					onWebglUnavailable?.();
				}
			}
		};

		void init();

		return () => {
			cancelled = true;
			sceneReady = false;
			if (mountedEngine) {
				mountedEngine.dispose();
			}
			engine = null;
		};
	});

	$effect(() => {
		if (!engine) return;
		engine.setGridSize(cols, rows);
	});

	$effect(() => {
		engine?.setPaused(paused);
	});

	$effect(() => {
		if (!engine) return;
		const payload = effectiveGridSeats
			.map((seat) => {
				const student = activeStudentById.get(seat.studentId);
				if (!student) return null;
				const groupInfo =
					effectiveSeatMode === 'group' ? groupTeamByStudentId.get(student._id) : undefined;
				return {
					studentId: student._id,
					x: seat.x,
					y: seat.y,
					characterId: characterByStudentId.get(student._id) ?? 'cat',
					attendance: getAttendance(student._id).att,
					balance: getSpendableBalance(student._id),
					selected: selected.has(student._id),
					topRank: topPerformerIds.has(student._id),
					teamColor: groupInfo?.team.color
				};
			})
			.filter((item): item is NonNullable<typeof item> => item !== null);
		engine.syncState(payload);
	});

	$effect(() => {
		if (!engine || !lastEffectSignal) return;
		if (lastEffectSignal.seq === lastHandledEffectSeq) return;
		lastHandledEffectSeq = lastEffectSignal.seq;
		for (const studentId of lastEffectSignal.studentIds) {
			engine.triggerEffect(studentId, lastEffectSignal.kind, {
				big: Boolean(lastEffectSignal.big),
				batchSize: lastEffectSignal.studentIds.length
			});
		}
	});
	function handleStagePointerDown(event: PointerEvent) {
		if (event.button !== 0) return;
		const target = event.target;
		if (target instanceof Element && target.closest('[data-paint-student-id]')) return;
		onClearSelection?.();
	}
</script>

<div
	class="relative flex min-h-0 flex-1 touch-none flex-col overflow-hidden rounded-xl border border-amber-950/30 bg-[#553d2c] shadow-sm"
	data-testid="seat-grid.classroom"
	data-blackboard="bottom"
	data-seat-mode={effectiveSeatMode}
	data-scene-ready={sceneReady ? 'true' : 'false'}
	onpointerdown={handleStagePointerDown}
	onpointermove={onGridPointerMove}
	role="group"
	aria-label="Seating chart, teacher view"
>
	<div
		bind:this={stageEl}
		class="classroom-stage relative min-h-0 w-full flex-1 overflow-hidden bg-[#553d2c]"
	>
		<canvas
			bind:this={canvasEl}
			class="classroom-canvas pointer-events-none absolute inset-0 block size-full"
			aria-hidden="true"
			data-testid="classroom.scene-canvas"
		></canvas>

		{#if contextLost}
			<div
				class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-amber-50/85 text-sm font-semibold text-amber-950 backdrop-blur-xs"
			>
				Restoring 3D classroom view…
			</div>
		{/if}

		<!-- Synced semantic HTML overlay: strictly one <button> per occupied seat-cell.{y}.{x} -->
		{#if hasSeatedStudents}
			<div class="classroom-overlay pointer-events-none absolute inset-0 z-10 overflow-hidden">
				{#each axes.rowIndices as y (y)}
					{#each axes.colIndices as x (`${x},${y}`)}
						{const seat = $derived(seatByCoord.get(`${x},${y}`))}
						{const student = $derived(seat ? activeStudentById.get(seat.studentId) : undefined)}
						{const rect = $derived(rectByCoord.get(`${x},${y}`) ?? fallbackRectFor(x, y))}
						<div
							data-testid={`seat-cell.${y}.${x}`}
							data-student-id={student?._id ?? ''}
							style={`left:${rect.leftPct.toFixed(2)}%;top:${rect.topPct.toFixed(2)}%;width:${rect.widthPct.toFixed(2)}%;height:${rect.heightPct.toFixed(2)}%;`}
							class="classroom-seat-cell absolute p-[1px]"
						>
							{#if student}
								{const attState = $derived(getAttendance(student._id))}
								{const lateTime = $derived(formatTimeHHMM(attState.lateAt))}
								{const balance = $derived(getSpendableBalance(student._id))}
								{const misses = $derived(missCountsByStudent.get(student._id))}
								{const isSelected = $derived(selected.has(student._id))}
								{const isProtected = $derived(
									effectiveSeatMode === 'regular' && protectedStudentIds.has(student._id)
								)}
								{const isSwapMode = $derived(seatSwapSourceId !== null)}
								{const isSwapSource = $derived(seatSwapSourceId === student._id)}
								{const isSwapLocked = $derived(isSwapMode && !isSwapSource && isProtected)}
								{const isSwapEligible = $derived(isSwapMode && !isSwapSource && !isProtected)}
								{const name = $derived(studentDisplayName(student, labelByStudentId))}
								{const effect = $derived(seatEffects.get(student._id))}
								{const groupInfo = $derived(
									effectiveSeatMode === 'group' ? groupTeamByStudentId.get(student._id) : undefined
								)}
								{const isReturning = $derived(
									absentLastClassIds.has(student._id) &&
										(attState.att === 'present' ||
											attState.att === 'late' ||
											attState.att === 'excused_late')
								)}
								<div class="relative size-full overflow-visible">
									<button
										type="button"
										draggable="false"
										disabled={isSwapSource || isSwapLocked}
										style:border-color={groupInfo && !isSelected && !effect && !isSwapMode
											? groupInfo.team.color
											: undefined}
										class={[
											'classroom-seat-btn focus-visible:ring-ring pointer-events-auto relative block size-full touch-manipulation rounded-lg border-2 bg-transparent text-left transition select-none focus:outline-none focus-visible:ring-2',
											isSwapSource
												? 'border-amber-400 bg-amber-400/20 ring-2 ring-amber-400'
												: isSwapLocked
													? 'cursor-not-allowed border-slate-500/50 bg-slate-900/25 opacity-40'
													: isSwapEligible
														? 'cursor-pointer border-amber-300/80 bg-amber-400/10 hover:border-amber-300 hover:bg-amber-400/25'
														: isSelected
															? 'border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/80'
															: 'border-transparent hover:border-emerald-400/60 hover:bg-white/5',
											attState.att === 'absent' && !isSwapEligible && !isSwapLocked && 'opacity-55',
											effect?.kind === 'positive' &&
												'animate-seat-positive-hit z-10 border-emerald-500',
											effect?.kind === 'negative' &&
												'animate-seat-negative-hit z-10 border-rose-500',
											effect?.kind === 'redeem' && 'animate-seat-reverse-hit z-10 border-amber-500',
											effect?.kind === 'reverse' && 'animate-seat-reverse-hit border-slate-400'
										]}
										aria-pressed={isSwapMode ? undefined : isSelected}
										aria-label={`${name}${attState.att ? `, ${attState.att === 'excused_late' ? 'excused late' : attState.att}` : ''}${lateTime ? ` at ${lateTime}` : ''}${balance !== 0 ? `, ${balance} points` : ''}${isProtected ? ', protected' : ''}`}
										data-paint-student-id={student._id}
										data-attendance={attState.att ?? 'unmarked'}
										data-seat-effect={effect?.kind ?? ''}
										data-seat-protected={isProtected ? 'true' : 'false'}
										data-seat-swap-state={isSwapMode
											? isSwapSource
												? 'source'
												: isSwapLocked
													? 'protected'
													: 'eligible'
											: ''}
										onclick={(event) => onSeatClick(event, student._id)}
										onpointerdown={(event) => onSeatPointerDown(event, student._id)}
										oncontextmenu={(event) => {
											if (canEdit && !rollCallMode && !isSwapMode && onOpenCharacterPicker) {
												event.preventDefault();
												onOpenCharacterPicker(student._id);
											}
										}}
									>
										<!-- Top-left of dark gray desk top: attendance, team & miss markers -->
										<span
											style={`top:${(rect.deskTopPct + 2).toFixed(1)}%;`}
											class="pointer-events-none absolute left-1.5 flex max-w-[55%] flex-wrap items-center gap-0.5"
										>
											{#if attState.att === 'late'}
												<span
													class="rounded bg-amber-100 px-1 py-[1px] text-[9px] leading-none font-semibold text-amber-800 shadow-xs"
													title={lateTime ? `Late at ${lateTime}` : 'Late'}
													data-testid={`seat-late.${student._id}`}
												>
													Late
												</span>
												{#if rollCallMode && lateTime}
													<span
														class="font-mono text-[9px] leading-none font-semibold text-amber-200 tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]"
													>
														{lateTime}
													</span>
												{/if}
											{:else if attState.att === 'excused_late'}
												<span
													class="rounded bg-sky-100 px-1 py-[1px] text-[9px] leading-none font-semibold text-sky-800 shadow-xs"
													title={lateTime ? `Excused late at ${lateTime}` : 'Excused late'}
													data-testid={`seat-late.${student._id}`}
												>
													Late
												</span>
												{#if rollCallMode && lateTime}
													<span
														class="font-mono text-[9px] leading-none font-semibold text-sky-200 tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]"
													>
														{lateTime}
													</span>
												{/if}
											{:else if attState.att === 'absent'}
												<span
													class="text-[9px] leading-none font-bold tracking-wide text-slate-300/85 uppercase [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]"
												>
													Abs
												</span>
											{:else}
												<span
													class={[
														'size-1.5 rounded-full',
														attState.att === 'present'
															? 'bg-emerald-400 shadow-[0_0_4px_rgba(52,211,153,0.8)]'
															: 'bg-slate-400/60'
													]}
													aria-hidden="true"
												></span>
											{/if}

											{#if isSwapSource}
												<span
													class="rounded bg-amber-500 px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
												>
													Moving
												</span>
											{:else if isSwapLocked}
												<span
													class="inline-flex items-center gap-0.5 rounded bg-slate-700/90 px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
													title="Protected from seat changes this period"
													data-testid={`seat-protected.${student._id}`}
												>
													<Shield class="size-2.5" aria-hidden="true" />
													Protected
												</span>
											{:else if isProtected}
												<span
													class="inline-flex items-center gap-0.5 rounded bg-amber-500/90 px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
													title="Protected from seat changes this period"
													data-testid={`seat-protected.${student._id}`}
												>
													<Shield class="size-2.5" aria-hidden="true" />
												</span>
											{/if}

											{#if isReturning}
												<span
													class="rounded bg-sky-500/90 px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
													title="Absent last class — back today"
													data-testid={`seat-returning.${student._id}`}
												>
													Back
												</span>
											{/if}

											{#if groupInfo}
												<span
													class="rounded px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
													style:background-color={groupInfo.team.color}
												>
													T{groupInfo.idx + 1}
												</span>
											{/if}

											{#if misses}
												{#if misses.m > 0}
													<span
														class={[
															'rounded px-1 py-[1px] text-[9px] leading-none font-bold shadow-xs',
															misses.m >= thresholdM
																? 'animate-pulse bg-red-600 text-white'
																: 'bg-orange-100 text-orange-800'
														]}
														title="Unconsumed no-book marks">M{misses.m}</span
													>
												{/if}
												{#if misses.w > 0}
													<span
														class={[
															'rounded px-1 py-[1px] text-[9px] leading-none font-bold shadow-xs',
															misses.w >= thresholdW
																? 'animate-pulse bg-red-600 text-white'
																: 'bg-violet-100 text-violet-800'
														]}
														title="Unconsumed no-homework marks">W{misses.w}</span
													>
												{/if}
											{/if}
										</span>

										<!-- Point score: rendered as standing 3D floating badge once WebGL is ready; kept sr-only for tests/a11y -->
										{#if balance !== 0}
											{#if sceneReady}
												<span class="sr-only" data-testid={`seat-balance.${student._id}`}>
													{balance}
												</span>
											{:else}
												<span
													style={`top:${(rect.deskTopPct + 1.5).toFixed(1)}%;`}
													class="pointer-events-none absolute right-2"
												>
													<span
														data-testid={`seat-balance.${student._id}`}
														class={[
															'block text-xl leading-none font-black tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_12px_rgba(250,204,21,0.55)]',
															balance > 0 ? 'text-yellow-300' : 'text-rose-400',
															effect && 'animate-badge-bump'
														]}
													>
														{balance}
													</span>
												</span>
											{/if}
										{/if}

										<!-- Front strip of dark gray desk top: centered white student name -->
										<span
											style={`bottom:${Math.max(1, 100 - rect.deskBottomPct + 0.5).toFixed(1)}%;`}
											class="pointer-events-none absolute inset-x-1 flex items-center justify-center"
										>
											<span
												class={[
													'classroom-seat-name max-w-full truncate text-center font-extrabold tracking-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_0_6px_rgba(0,0,0,0.55)]',
													attState.att === 'absent' && 'text-slate-300/80 line-through'
												]}
											>
												{name}
											</span>
										</span>
									</button>

									{#if effect}
										{#key effect.id}
											<div
												class="pointer-events-none absolute top-1/2 left-1/2 z-30"
												aria-hidden="true"
												data-testid={`seat-pop.${student._id}`}
											>
												{#if effect.sparkle}
													{#each SPARKLE_OFFSETS as offset, idx (idx)}
														<span
															class={[
																'animate-sparkle-burst absolute top-0 left-0 size-2 rounded-full shadow-xs',
																offset.color
															]}
															style={`--tx: ${offset.tx}; --ty: ${offset.ty};`}
														></span>
													{/each}
												{/if}
												<span
													class={[
														'animate-score-float inline-flex items-center rounded-full px-2 py-0.5 text-sm font-black whitespace-nowrap shadow-lg',
														effect.kind === 'positive'
															? 'bg-emerald-600 text-white ring-2 ring-amber-300'
															: effect.kind === 'negative'
																? 'bg-rose-600 text-white'
																: effect.kind === 'redeem'
																	? 'bg-amber-600 text-white'
																	: 'bg-slate-700 text-white'
													]}
												>
													{effect.text}
												</span>
											</div>
										{/key}
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				{/each}
			</div>
		{:else if activeStudents.length === 0}
			<div class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
				<p class="rounded-lg bg-white/85 px-4 py-2 text-sm font-medium text-slate-600 shadow-sm">
					No active students in this class.
				</p>
			</div>
		{:else}
			<div class="classroom-overlay pointer-events-none absolute inset-0 z-10 overflow-hidden">
				{#each effectiveGridSeats as slot (slot.studentId)}
					{const student = $derived(activeStudentById.get(slot.studentId))}
					{#if student}
						{const rect = $derived(
							rectByCoord.get(`${slot.x},${slot.y}`) ?? fallbackRectFor(slot.x, slot.y)
						)}
						{const isSelected = $derived(selected.has(student._id))}
						{const attState = $derived(getAttendance(student._id))}
						{const name = $derived(studentDisplayName(student, labelByStudentId))}
						{const balance = $derived(getSpendableBalance(student._id))}
						{const isReturning = $derived(
							absentLastClassIds.has(student._id) &&
								(attState.att === 'present' ||
									attState.att === 'late' ||
									attState.att === 'excused_late')
						)}
						<div
							data-student-id={student._id}
							style={`left:${rect.leftPct.toFixed(2)}%;top:${rect.topPct.toFixed(2)}%;width:${rect.widthPct.toFixed(2)}%;height:${rect.heightPct.toFixed(2)}%;`}
							class="classroom-seat-cell absolute p-[1px]"
						>
							<button
								type="button"
								draggable="false"
								class={[
									'classroom-seat-btn focus-visible:ring-ring pointer-events-auto relative block size-full touch-manipulation rounded-lg border-2 bg-transparent text-left transition select-none focus:outline-none focus-visible:ring-2',
									isSelected
										? 'border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/80'
										: 'border-transparent hover:border-emerald-400/60'
								]}
								aria-pressed={isSelected}
								data-paint-student-id={student._id}
								data-attendance={attState.att ?? 'unmarked'}
								onclick={(event) => onSeatClick(event, student._id)}
								onpointerdown={(event) => onSeatPointerDown(event, student._id)}
								oncontextmenu={(event) => {
									if (canEdit && !rollCallMode && onOpenCharacterPicker) {
										event.preventDefault();
										onOpenCharacterPicker(student._id);
									}
								}}
							>
								{#if isReturning}
									<span
										style={`top:${(rect.deskTopPct + 2).toFixed(1)}%;`}
										class="pointer-events-none absolute left-1.5"
									>
										<span
											class="rounded bg-sky-500/90 px-1 py-[1px] text-[9px] leading-none font-bold text-white shadow-xs"
											title="Absent last class — back today"
											data-testid={`seat-returning.${student._id}`}
										>
											Back
										</span>
									</span>
								{/if}
								{#if balance !== 0}
									{#if sceneReady}
										<span class="sr-only" data-testid={`seat-balance.${student._id}`}>
											{balance}
										</span>
									{:else}
										<span
											style={`top:${(rect.deskTopPct + 1.5).toFixed(1)}%;`}
											class="pointer-events-none absolute right-2"
										>
											<span
												data-testid={`seat-balance.${student._id}`}
												class={[
													'block text-xl leading-none font-black tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_12px_rgba(250,204,21,0.55)]',
													balance > 0 ? 'text-yellow-300' : 'text-rose-400'
												]}
											>
												{balance}
											</span>
										</span>
									{/if}
								{/if}
								<span
									style={`bottom:${Math.max(1, 100 - rect.deskBottomPct + 0.5).toFixed(1)}%;`}
									class="pointer-events-none absolute inset-x-1 flex items-center justify-center"
								>
									<span
										class="classroom-seat-name max-w-full truncate text-center font-extrabold tracking-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_0_6px_rgba(0,0,0,0.55)]"
									>
										{name}
									</span>
								</span>
							</button>
						</div>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.classroom-stage {
		position: relative;
		width: 100%;
		min-height: 240px;
		overflow: hidden;
	}
	.classroom-canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	.classroom-overlay {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}
	.classroom-seat-cell {
		position: absolute;
		box-sizing: border-box;
		container-type: inline-size;
	}
	.classroom-seat-name {
		font-size: clamp(15px, 11.5cqi, 23px);
		line-height: 1.08;
	}
	.classroom-seat-btn {
		position: relative;
		width: 100%;
		height: 100%;
		pointer-events: auto;
	}
</style>
