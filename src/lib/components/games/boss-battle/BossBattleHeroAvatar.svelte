<script lang="ts">
	import type { BossBattleHeroId } from '$convex/shared/games/types';
	import { BOSS_BATTLE_HERO_META } from '$convex/shared/games/boss_battle';
	import { BOSS_BATTLE_HERO_ASSETS } from '$lib/games/boss-battle-assets';

	let {
		heroId,
		teamColor,
		class: className = 'size-10'
	}: {
		heroId: BossBattleHeroId;
		teamColor?: string;
		class?: string;
	} = $props();

	const meta = $derived(BOSS_BATTLE_HERO_META[heroId]);
	const ringColor = $derived(teamColor || meta.color);
</script>

<span
	class="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 shadow-md {className}"
	style={`border-color: ${ringColor}; background: radial-gradient(circle at 30% 25%, color-mix(in srgb, ${ringColor} 45%, #1c1917), #0c0a09);`}
	title={`${meta.name} — ${meta.title}`}
>
	<img
		src={BOSS_BATTLE_HERO_ASSETS[heroId].master}
		alt={meta.name}
		class="size-[86%] object-contain [image-rendering:pixelated]"
		draggable="false"
	/>
</span>
