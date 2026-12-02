<script lang="ts">
	import { Tv } from '@lucide/svelte';

	type Props = {
		displayName?: string;
		message?: string;
	};

	let { displayName, message = 'Waiting for active slideshow items from HWIS Admin.' }: Props =
		$props();
</script>

<div
	class="relative flex h-screen w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#050716] via-[#0c1230] to-[#050716] px-8 text-center text-white"
	data-testid="slideshow.standby"
>
	<div
		class="mb-8 flex size-24 items-center justify-center rounded-3xl border border-indigo-300/20 bg-indigo-500/10 text-indigo-200 shadow-[0_0_48px_rgba(99,102,241,0.25)]"
	>
		<Tv class="size-12" aria-hidden="true" />
	</div>

	<p class="text-sm font-semibold tracking-[0.25em] text-indigo-300/80 uppercase">
		Hong Wen International School
	</p>
	<h1 class="mt-3 text-[clamp(2.25rem,4vw,4.5rem)] font-bold tracking-tight text-white">
		HWIS Lobby Display
	</h1>
	<p class="mt-4 max-w-xl text-[clamp(1rem,1.4vw,1.5rem)] text-indigo-100/75">
		{message}
	</p>

	{#if displayName}
		<div
			class="mt-10 inline-flex items-center gap-2.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-5 py-2 text-sm font-medium text-emerald-200"
		>
			<span class="size-2 rounded-full bg-emerald-400" aria-hidden="true"></span>
			Connected as {displayName}
		</div>
	{/if}
</div>
