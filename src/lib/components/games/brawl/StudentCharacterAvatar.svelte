<script lang="ts">
	import type { ClassroomCharacterSpec } from '$convex/shared/esl_classroom_characters';

	let {
		character,
		class: className = 'size-6',
		alt = '',
		decorative = true,
		testId
	}: {
		character: ClassroomCharacterSpec;
		class?: string;
		alt?: string;
		decorative?: boolean;
		testId?: string;
	} = $props();

	let imgFailed = $state(false);

	$effect(() => {
		void character.id;
		imgFailed = false;
	});

	const initial = $derived((character.name.trim()[0] ?? '?').toUpperCase());
</script>

<span
	class="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-950/80 shadow-xs {className}"
	style={`background: radial-gradient(circle at 30% 25%, color-mix(in srgb, ${character.accentColor} 55%, white), ${character.accentColor});`}
	aria-hidden={decorative ? 'true' : undefined}
	data-character-id={character.id}
	data-testid={testId}
>
	{#if !imgFailed}
		<img
			src={character.thumbnailPath}
			alt={decorative ? '' : alt || character.name}
			aria-hidden={decorative ? 'true' : undefined}
			class="size-full object-contain p-[5%] drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]"
			onerror={() => (imgFailed = true)}
		/>
	{:else}
		<span
			class="text-[60%] leading-none font-black text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]"
		>
			{initial}
		</span>
	{/if}
</span>
