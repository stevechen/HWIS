<script lang="ts">
	import { getMascot } from '$lib/games/mascots';
	import { getMascotImageUrl } from '$lib/games/brawl-assets';

	let {
		mascotId,
		class: className = 'size-10'
	}: {
		mascotId: string;
		class?: string;
	} = $props();

	const mascot = $derived(getMascot(mascotId));
	const imageUrl = $derived(getMascotImageUrl(mascotId));
	let imgFailed = $state(false);

	$effect(() => {
		void mascotId;
		imgFailed = false;
	});
</script>

<span
	class="relative inline-flex items-center justify-center overflow-hidden rounded-full border-2 border-slate-950 shadow-sm {className}"
	style={`background: radial-gradient(circle at 30% 25%, ${mascot.accent}, ${mascot.color});`}
	aria-hidden="true"
	data-mascot={mascot.id}
>
	{#if !imgFailed}
		<img
			src={imageUrl}
			alt=""
			aria-hidden="true"
			class="size-full object-contain p-0.5 drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]"
			onerror={() => (imgFailed = true)}
		/>
	{:else}
		<svg viewBox="0 0 64 64" class="size-full" aria-hidden="true">
			<circle cx="32" cy="32" r="30" fill={mascot.color} stroke="#0f172a" stroke-width="4" />
			{#if mascot.shape === 'flame'}
				<path
					d="M32 13c7 9 14 15 14 24a14 14 0 1 1-28 0c0-6 4-11 7-14 0 4 2 6 4 6 0-6 1-11 3-16Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'star'}
				<path
					d="m32 12 5.6 12.1L51 25.8l-9.8 9.2 2.6 13L32 41.7 20.2 48l2.6-13L13 25.8l13.4-1.7Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'bolt'}
				<path
					d="M37 11 17 35h13l-3 18 20-25H34Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'crown'}
				<path
					d="M14 44 17 22l10 9 5-14 5 14 10-9 3 22Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'shield'}
				<path
					d="M32 13 48 20v12c0 10-7 16-16 20-9-4-16-10-16-20V20Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'gem'}
				<path
					d="M22 17h20l9 13-19 20-19-20Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'leaf'}
				<path
					d="M47 16C28 16 16 27 17 47c20 1 31-11 30-31Zm-27 28L38 26"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'heart'}
				<path
					d="M32 49S15 38 15 26a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 12-17 23-17 23Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
			{:else if mascot.shape === 'wave'}
				<path
					d="M14 35c5-10 13-10 18 0s13 10 18 0m-36-9c5-8 13-8 18 0s13 8 18 0"
					fill="none"
					stroke={mascot.accent}
					stroke-width="5"
					stroke-linecap="round"
				/>
			{:else if mascot.shape === 'rocket'}
				<path
					d="M32 13c7 5 10 13 10 23l-10 11-10-11c0-10 3-18 10-23Z"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
					stroke-linejoin="round"
				/>
				<circle cx="32" cy="29" r="4.5" fill="#0f172a" />
			{:else if mascot.shape === 'paw'}
				<circle cx="22" cy="24" r="4.5" fill={mascot.accent} stroke="#0f172a" stroke-width="2" />
				<circle cx="32" cy="19" r="4.5" fill={mascot.accent} stroke="#0f172a" stroke-width="2" />
				<circle cx="42" cy="24" r="4.5" fill={mascot.accent} stroke="#0f172a" stroke-width="2" />
				<ellipse
					cx="32"
					cy="39"
					rx="11"
					ry="9"
					fill={mascot.accent}
					stroke="#0f172a"
					stroke-width="2.5"
				/>
			{:else if mascot.shape === 'comet'}
				<path
					d="m16 45 14-14m-4 17 12-12"
					stroke={mascot.accent}
					stroke-width="4"
					stroke-linecap="round"
				/>
				<circle cx="38" cy="25" r="9" fill={mascot.accent} stroke="#0f172a" stroke-width="2.5" />
			{:else}
				<circle cx="32" cy="32" r="10" fill={mascot.accent} stroke="#0f172a" stroke-width="2.5" />
				<path
					d="M32 13v5m0 28v5M13 32h5m28 0h5M19 19l3.5 3.5M41.5 41.5 45 45m0-26-3.5 3.5M22.5 41.5 19 45"
					stroke={mascot.accent}
					stroke-width="3.5"
					stroke-linecap="round"
				/>
			{/if}
		</svg>
	{/if}
</span>
