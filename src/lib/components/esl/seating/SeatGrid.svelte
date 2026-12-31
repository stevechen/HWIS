<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { AlertTriangle, Volume2, X } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_SEATING_COLS,
		DEFAULT_SEATING_ROWS,
		gridDisplayAxes,
		type GridCoordinate,
		type SeatPlacement,
		type SeatingLayout
	} from '$convex/shared/esl_seating';
	import { studentDisplayName, studentPhotoUrl, type SeatingStudent } from './types';

	interface Props {
		mode: 'classroom' | 'teacher' | 'student' | 'print';
		layout: SeatingLayout;
		seats: readonly SeatPlacement<Id<'esl_students'>>[];
		studentsById: ReadonlyMap<Id<'esl_students'>, SeatingStudent>;
		/** Disambiguated first-name-only map shared across Classroom, Edit, Student, and A4 Print views. */
		labelByStudentId?: ReadonlyMap<Id<'esl_students'>, string>;
		/** Set of student IDs currently violating a separation rule (highlighted in Edit/'teacher' mode only). */
		conflictedStudentIds?: ReadonlySet<Id<'esl_students'>>;
		/** Set of student IDs marked as noisy (highlighted in rose in Edit/'teacher' mode only). */
		noisyStudentIds?: ReadonlySet<Id<'esl_students'>>;
		editable?: boolean;
		selectedStudentId?: Id<'esl_students'> | null;
		onSelectStudent?: (studentId: Id<'esl_students'> | null) => void;
		onMoveOrSwap?: (studentId: Id<'esl_students'>, target: GridCoordinate) => void;
		onRemoveSeat?: (studentId: Id<'esl_students'>) => void;
		onToggleNoisy?: (studentId: Id<'esl_students'>) => void;
		/** Hook for future ClassDojo seat-card tap actions in clean Classroom mode. */
		onSeatClick?: (student: SeatingStudent) => void;
		/** Optional ClassDojo overlay slot inside each occupied seat card. */
		cardExtra?: Snippet<[SeatingStudent]>;
		/** Print mode: stretch vertically when Notes panel is hidden. */
		printFillHeight?: boolean;
		/** Print mode: scale labels up when Date Grid is hidden. */
		printFullWidth?: boolean;
	}

	let {
		mode,
		layout,
		seats,
		studentsById,
		labelByStudentId,
		conflictedStudentIds = new Set(),
		noisyStudentIds = new Set(),
		editable = false,
		selectedStudentId = null,
		onSelectStudent,
		onMoveOrSwap,
		onRemoveSeat,
		onToggleNoisy,
		onSeatClick,
		cardExtra,
		printFillHeight = false,
		printFullWidth = false
	}: Props = $props();

	let draggingStudentId = $state<Id<'esl_students'> | null>(null);
	let dropHoverKey = $state<string | null>(null);
	const failedPhotoIds = new SvelteSet<string>();

	const cols = $derived(layout.kind === 'grid' ? layout.cols : DEFAULT_SEATING_COLS);
	const rows = $derived(layout.kind === 'grid' ? layout.rows : DEFAULT_SEATING_ROWS);
	const orientation = $derived(mode === 'student' ? 'student' : 'teacher');
	const axes = $derived(gridDisplayAxes(orientation, cols, rows));

	const seatByCoord = $derived(
		new Map(
			seats
				.filter((seat) => {
					const student = studentsById.get(seat.studentId);
					if (!student) return false;
					// Only Edit ('teacher') mode shows disabled/former students for historical reference.
					if (mode !== 'teacher' && student.status === 'disabled') return false;
					return true;
				})
				.map((seat): [string, SeatPlacement<Id<'esl_students'>>] => [`${seat.x},${seat.y}`, seat])
		)
	);

	function coordKey(x: number, y: number): string {
		return `${x},${y}`;
	}

	function handleDragStart(event: DragEvent, studentId: Id<'esl_students'>) {
		if (!editable || mode !== 'teacher') return;
		draggingStudentId = studentId;
		event.dataTransfer?.setData('text/plain', studentId);
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
		}
	}

	function handleDragEnd() {
		draggingStudentId = null;
		dropHoverKey = null;
	}

	function handleDragOver(event: DragEvent, x: number, y: number) {
		if (!editable || mode !== 'teacher') return;
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'move';
		}
		dropHoverKey = coordKey(x, y);
	}

	function handleDragLeave(x: number, y: number) {
		if (dropHoverKey === coordKey(x, y)) {
			dropHoverKey = null;
		}
	}

	function handleDrop(event: DragEvent, x: number, y: number) {
		if (!editable || mode !== 'teacher') return;
		event.preventDefault();
		const dropped =
			draggingStudentId ?? (event.dataTransfer?.getData('text/plain') as Id<'esl_students'> | '');
		draggingStudentId = null;
		dropHoverKey = null;
		if (!dropped) return;
		onMoveOrSwap?.(dropped, { x, y });
		onSelectStudent?.(null);
	}

	function handleSeatClick(x: number, y: number, occupant: SeatingStudent | null) {
		if (!editable || mode !== 'teacher') return;
		if (selectedStudentId) {
			if (occupant && occupant._id === selectedStudentId) {
				onSelectStudent?.(null);
				return;
			}
			onMoveOrSwap?.(selectedStudentId, { x, y });
			onSelectStudent?.(null);
			return;
		}
		if (occupant) {
			onSelectStudent?.(occupant._id);
		}
	}
</script>

<div
	data-testid={`seat-grid.${mode}`}
	data-blackboard={axes.blackboardPosition}
	class={mode === 'student'
		? 'flex h-full min-h-0 flex-col gap-3'
		: mode === 'print'
			? printFillHeight
				? 'flex h-full min-h-0 flex-1 flex-col gap-1.5'
				: 'flex flex-col gap-1.5'
			: 'flex flex-col gap-3'}
>
	{#if axes.blackboardPosition === 'top'}
		<div
			data-testid="seat-grid.blackboard"
			class="flex items-center justify-center rounded-lg border-2 border-emerald-900 bg-emerald-950 py-3 text-base font-bold tracking-[0.22em] text-emerald-50 uppercase shadow-sm"
		>
			Blackboard
		</div>
	{/if}

	<div
		class={mode === 'student'
			? 'grid min-h-0 flex-1 gap-3'
			: mode === 'print'
				? printFillHeight
					? 'grid min-h-0 flex-1 gap-2'
					: 'grid gap-1.5'
				: mode === 'classroom'
					? 'grid gap-3'
					: 'grid gap-2'}
		style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr));${
			mode === 'student' || (mode === 'print' && printFillHeight)
				? ` grid-template-rows: repeat(${rows}, minmax(0, 1fr));`
				: ''
		}`}
	>
		{#each axes.rowIndices as y (y)}
			{#each axes.colIndices as x (`${x},${y}`)}
				{const seat = $derived(seatByCoord.get(coordKey(x, y)) ?? null)}
				{const student = $derived(seat ? (studentsById.get(seat.studentId) ?? null) : null)}
				{const label = $derived(student ? studentDisplayName(student, labelByStudentId) : '')}
				{const isConflicted = $derived(
					mode === 'teacher' && student !== null && conflictedStudentIds.has(student._id)
				)}
				{const isNoisy = $derived(
					mode === 'teacher' &&
						student !== null &&
						student.status !== 'disabled' &&
						noisyStudentIds.has(student._id)
				)}
				{const isDisabled = $derived(student?.status === 'disabled')}
				{const isSelected = $derived(
					mode === 'teacher' && student !== null && selectedStudentId === student._id
				)}
				{const isDropHover = $derived(mode === 'teacher' && dropHoverKey === coordKey(x, y))}
				{const photoUrl = $derived(
					mode === 'teacher' &&
						student?.photoDriveFileId &&
						!failedPhotoIds.has(student.photoDriveFileId)
						? studentPhotoUrl(student.photoDriveFileId)
						: null
				)}

				{#if mode === 'student'}
					<div
						data-testid={`seat-cell.${y}.${x}`}
						data-student-id={student?._id ?? ''}
						class={student
							? 'bg-card border-foreground/25 flex items-center justify-center rounded-xl border-2 px-2 py-2 text-center shadow-sm'
							: 'border-border/50 bg-muted/20 flex items-center justify-center rounded-xl border border-dashed'}
					>
						{#if student}
							<span class="text-foreground text-xl leading-tight font-bold sm:text-2xl lg:text-3xl">
								{label}
							</span>
						{/if}
					</div>
				{:else if mode === 'print'}
					<div
						data-testid={`print-seat.${y}.${x}`}
						class={student
							? printFillHeight && printFullWidth
								? 'flex h-full min-h-16 items-start justify-start rounded-md border-2 border-slate-700 bg-white p-2.5 text-left text-base leading-tight font-bold break-words text-slate-900'
								: printFillHeight
									? 'flex h-full min-h-16 items-start justify-start rounded border border-slate-700 bg-white p-1.5 text-left text-xs leading-tight font-semibold break-words text-slate-900'
									: printFullWidth
										? 'flex h-20 items-start justify-start rounded border-2 border-slate-700 bg-white p-2 text-left text-sm leading-tight font-semibold break-words text-slate-900'
										: 'flex h-16 items-start justify-start rounded border border-slate-700 bg-white p-1 text-left text-[10px] leading-tight font-semibold break-words text-slate-900'
							: printFillHeight
								? 'h-full min-h-16 rounded border border-dashed border-slate-300 bg-slate-50/70'
								: printFullWidth
									? 'h-20 rounded border border-dashed border-slate-300 bg-slate-50/70'
									: 'h-16 rounded border border-dashed border-slate-300 bg-slate-50/70'}
					>
						{#if student}
							<span>{label}</span>
						{/if}
					</div>
				{:else if mode === 'classroom'}
					<!-- Clean ClassDojo functional seat card: locked against drag/swap, no conflict/disabled chrome -->
					{#if student && onSeatClick}
						<button
							type="button"
							data-testid={`seat-cell.${y}.${x}`}
							data-student-id={student._id}
							class="bg-card border-border flex min-h-24 flex-col items-center justify-center rounded-xl border px-3 py-3 text-center shadow-xs transition-all hover:border-emerald-500/70 hover:shadow-sm"
							onclick={() => onSeatClick(student)}
						>
							<span class="max-w-full truncate text-base leading-tight font-semibold sm:text-lg">
								{label}
							</span>
							{#if cardExtra}
								{@render cardExtra(student)}
							{/if}
						</button>
					{:else}
						<div
							data-testid={`seat-cell.${y}.${x}`}
							data-student-id={student?._id ?? ''}
							class={student
								? 'bg-card border-border flex min-h-24 flex-col items-center justify-center rounded-xl border px-3 py-3 text-center shadow-xs select-none'
								: 'border-border/50 bg-muted/15 flex min-h-24 items-center justify-center rounded-xl border border-dashed'}
						>
							{#if student}
								<span class="max-w-full truncate text-base leading-tight font-semibold sm:text-lg">
									{label}
								</span>
								{#if cardExtra}
									{@render cardExtra(student)}
								{/if}
							{/if}
						</div>
					{/if}
				{:else if editable}
					<!-- Edit Seating View (interactive drag-and-drop & tap-to-swap) -->
					<div
						role="button"
						tabindex={0}
						draggable={student !== null}
						data-testid={`seat-cell.${y}.${x}`}
						data-student-id={student?._id ?? ''}
						data-noisy={isNoisy ? 'true' : 'false'}
						aria-label={student
							? `Row ${y + 1}, Seat ${x + 1}: ${label}${isNoisy ? ' (noisy)' : ''}`
							: `Row ${y + 1}, Seat ${x + 1}: Empty`}
						class={`group relative flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border p-1.5 text-center transition-all select-none ${
							student
								? isDisabled
									? 'border-border bg-muted/50 text-muted-foreground border-dashed opacity-75'
									: isSelected
										? isNoisy
											? 'border-emerald-600 bg-rose-100/90 text-rose-950 ring-2 ring-emerald-500 dark:bg-rose-950/50 dark:text-rose-100'
											: 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500 dark:bg-emerald-950/50'
										: isConflicted
											? isNoisy
												? 'border-amber-500 bg-rose-100/90 text-rose-950 ring-2 ring-amber-400/80 dark:bg-rose-950/50 dark:text-rose-100'
												: 'border-amber-500 bg-amber-50/80 ring-2 ring-amber-400/70 dark:bg-amber-950/30'
											: isNoisy
												? 'border-rose-400 bg-rose-100/90 text-rose-950 shadow-xs hover:border-rose-500 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100'
												: 'bg-card border-border shadow-xs hover:border-emerald-500/70'
								: isDropHover
									? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-400 dark:bg-emerald-950/30'
									: selectedStudentId
										? 'border-dashed border-emerald-400/70 bg-emerald-50/30 hover:bg-emerald-50/70 dark:bg-emerald-950/20'
										: 'border-border/70 bg-muted/20 border-dashed'
						} ${isDropHover && student ? 'ring-2 ring-emerald-500' : ''}`}
						ondragstart={(e) => student && handleDragStart(e, student._id)}
						ondragend={handleDragEnd}
						ondragover={(e) => handleDragOver(e, x, y)}
						ondragleave={() => handleDragLeave(x, y)}
						ondrop={(e) => handleDrop(e, x, y)}
						onclick={() => handleSeatClick(x, y, student)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								handleSeatClick(x, y, student);
							}
						}}
					>
						{#if student}
							{#if isConflicted}
								<span
									title="Separation rule conflict"
									class={`absolute top-1 left-1 z-10 rounded p-0.5 text-amber-600 dark:text-amber-400 ${
										photoUrl ? 'bg-background/85 shadow-xs' : ''
									}`}
								>
									<AlertTriangle class="size-3.5" />
								</span>
							{/if}

							{#if isDisabled}
								<button
									type="button"
									aria-label={`Remove ${label}`}
									title="Remove student who left class"
									class={`text-muted-foreground hover:text-destructive absolute top-1 right-1 z-10 rounded p-0.5 ${
										photoUrl ? 'bg-background/85 shadow-xs' : ''
									}`}
									onclick={(e) => {
										e.stopPropagation();
										onRemoveSeat?.(student._id);
									}}
								>
									<X class="size-3.5" />
								</button>
							{:else if onToggleNoisy}
								<button
									type="button"
									aria-label={isNoisy ? `Unmark ${label} as noisy` : `Mark ${label} as noisy`}
									aria-pressed={isNoisy}
									title={isNoisy ? 'Marked noisy (click to clear)' : 'Mark as noisy'}
									data-testid={`seat-noisy-toggle.${student._id}`}
									class={`absolute top-1 right-1 z-10 rounded p-0.5 transition-opacity ${
										isNoisy
											? photoUrl
												? 'bg-rose-100/95 text-rose-700 opacity-100 shadow-xs hover:bg-rose-200 dark:bg-rose-950/90 dark:text-rose-300'
												: 'text-rose-600 opacity-100 hover:bg-rose-200/70 dark:text-rose-300 dark:hover:bg-rose-900/60'
											: photoUrl
												? 'bg-background/85 text-muted-foreground opacity-0 shadow-xs group-hover:opacity-100 hover:text-rose-600 focus:opacity-100'
												: 'text-muted-foreground/60 opacity-0 group-hover:opacity-100 hover:text-rose-600 focus:opacity-100'
									}`}
									onclick={(e) => {
										e.stopPropagation();
										onToggleNoisy(student._id);
									}}
								>
									<Volume2 class="size-3.5" />
								</button>
							{/if}

							{#if photoUrl}
								<img
									src={photoUrl}
									alt=""
									loading="lazy"
									decoding="async"
									draggable="false"
									data-testid={`seat-photo.${student._id}`}
									class={`mb-1.5 aspect-square w-full shrink-0 rounded-md object-cover object-top ring-1 ${
										isNoisy ? 'ring-rose-300 dark:ring-rose-700' : 'ring-border/70'
									} ${isDisabled ? 'opacity-70 grayscale' : ''}`}
									onerror={() => {
										if (student.photoDriveFileId) {
											failedPhotoIds.add(student.photoDriveFileId);
										}
									}}
								/>
							{/if}

							<span class="max-w-full truncate text-sm leading-tight font-semibold">
								{label}
							</span>
							{#if isDisabled}
								<span
									class="mt-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
								>
									Left class
								</span>
							{/if}
							{#if cardExtra && !isDisabled}
								{@render cardExtra(student)}
							{/if}
						{:else}
							<span class="text-muted-foreground/40 text-[10px]">
								{selectedStudentId ? 'Place here' : ''}
							</span>
						{/if}
					</div>
				{:else}
					<!-- Read-only Teacher View -->
					<div
						data-testid={`seat-cell.${y}.${x}`}
						data-student-id={student?._id ?? ''}
						aria-label={student
							? `Row ${y + 1}, Seat ${x + 1}: ${label}`
							: `Row ${y + 1}, Seat ${x + 1}: Empty`}
						class={`relative flex min-h-24 flex-col items-center justify-center rounded-lg border p-1.5 text-center select-none ${
							student
								? isDisabled
									? 'border-border bg-muted/50 text-muted-foreground border-dashed opacity-75'
									: isConflicted
										? 'border-amber-500 bg-amber-50/80 ring-2 ring-amber-400/70 dark:bg-amber-950/30'
										: 'bg-card border-border shadow-xs'
								: 'border-border/70 bg-muted/20 border-dashed'
						}`}
					>
						{#if student}
							{#if isConflicted}
								<span
									title="Separation rule conflict"
									class={`absolute top-1 left-1 z-10 rounded p-0.5 text-amber-600 dark:text-amber-400 ${
										photoUrl ? 'bg-background/85 shadow-xs' : ''
									}`}
								>
									<AlertTriangle class="size-3.5" />
								</span>
							{/if}

							{#if photoUrl}
								<img
									src={photoUrl}
									alt=""
									loading="lazy"
									decoding="async"
									draggable="false"
									data-testid={`seat-photo.${student._id}`}
									class={`ring-border/70 mb-1.5 aspect-square w-full shrink-0 rounded-md object-cover object-top ring-1 ${
										isDisabled ? 'opacity-70 grayscale' : ''
									}`}
									onerror={() => {
										if (student.photoDriveFileId) {
											failedPhotoIds.add(student.photoDriveFileId);
										}
									}}
								/>
							{/if}

							<span class="max-w-full truncate text-sm leading-tight font-semibold">
								{label}
							</span>
							{#if isDisabled}
								<span
									class="mt-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
								>
									Left class
								</span>
							{/if}
							{#if cardExtra && !isDisabled}
								{@render cardExtra(student)}
							{/if}
						{/if}
					</div>
				{/if}
			{/each}
		{/each}
	</div>

	{#if axes.blackboardPosition === 'bottom'}
		<div
			data-testid="seat-grid.blackboard"
			class={mode === 'print'
				? 'flex h-7 items-center justify-center rounded border-2 border-slate-800 bg-slate-100 text-[11px] font-bold tracking-[0.18em] text-slate-800 uppercase'
				: 'flex items-center justify-center rounded-lg border-2 border-emerald-900/80 bg-emerald-900 py-2 text-xs font-bold tracking-[0.2em] text-emerald-50 uppercase shadow-xs'}
		>
			Blackboard
		</div>
	{/if}
</div>
