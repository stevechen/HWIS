<script lang="ts">
	import type { BossBattleMoveId, TeamState } from '$convex/shared/games/types';
	import {
		BOSS_CRIT_CHANCE,
		BOSS_FULL_SHIELD_BONUS_POINTS,
		computeComboMultiplier,
		previewMoveDamage
	} from '$convex/shared/games/boss_battle';
	import { Shield, Sparkles, Sword } from '@lucide/svelte';

	let {
		team,
		combo,
		bossEnraged,
		partyShield,
		partyShieldMax,
		onChooseMove
	}: {
		team: TeamState | undefined;
		combo: number;
		bossEnraged: boolean;
		partyShield: number;
		partyShieldMax: number;
		onChooseMove: (moveId: BossBattleMoveId) => void;
	} = $props();

	const nextCombo = $derived(combo + 1);
	const comboMult = $derived(computeComboMultiplier(nextCombo));
	const strikePreview = $derived(previewMoveDamage('strike', nextCombo, bossEnraged));
	const critPreview = $derived(previewMoveDamage('crit', nextCombo, bossEnraged));
	const shieldPreview = $derived(previewMoveDamage('shield', nextCombo, bossEnraged));
	const canRestoreShield = $derived(partyShieldMax > 0 && partyShield < partyShieldMax);
</script>

<div
	data-testid="boss-battle.move-picker"
	role="dialog"
	aria-modal="true"
	aria-label="Choose RPG attack move"
	class="absolute inset-0 z-30 flex flex-col items-center justify-center bg-stone-950/70 p-[clamp(10px,2vw,28px)] backdrop-blur-xs"
>
	<div class="flex w-full max-w-4xl flex-col items-center gap-[clamp(10px,1.8dvh,20px)]">
		<div class="text-center">
			<div
				class="inline-flex items-center gap-2 rounded-full border border-amber-400/60 bg-amber-500/20 px-4 py-1 text-[clamp(12px,1.7dvh,17px)] font-black tracking-wide text-amber-200 uppercase"
			>
				<span>{team?.name ?? 'Team'}'s Move</span>
				{#if nextCombo > 1}
					<span class="rounded bg-amber-400 px-1.5 py-0.5 text-stone-950">
						{nextCombo}× Combo ({comboMult}×)
					</span>
				{/if}
			</div>
			<h2
				class="mt-1.5 text-[clamp(24px,4dvh,46px)] leading-tight font-black text-white drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]"
			>
				Choose Your Strike!
			</h2>
		</div>

		<div class="grid w-full grid-cols-1 gap-[clamp(8px,1.4vw,18px)] sm:grid-cols-3">
			<button
				type="button"
				data-testid="boss-battle.move-strike"
				onclick={() => onChooseMove('strike')}
				class="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-3 border-emerald-400/80 bg-gradient-to-b from-emerald-950/95 to-stone-950/95 p-[clamp(14px,2.2dvh,26px)] text-center shadow-xl transition hover:-translate-y-1 hover:border-emerald-300 hover:shadow-emerald-500/25"
			>
				<span
					class="flex size-[clamp(44px,7dvh,64px)] items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-2 ring-emerald-400/40"
				>
					<Sword class="size-[55%]" />
				</span>
				<span class="text-[clamp(18px,2.6dvh,26px)] font-black text-emerald-200">
					Power Strike
				</span>
				<span class="font-mono text-[clamp(20px,3dvh,32px)] font-black text-white">
					{strikePreview.expected} DMG
				</span>
				<span class="text-[clamp(12px,1.55dvh,15px)] font-semibold text-emerald-100/85">
					100% reliable hit · Safe damage
				</span>
			</button>

			<button
				type="button"
				data-testid="boss-battle.move-crit"
				onclick={() => onChooseMove('crit')}
				class="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-3 border-amber-400/85 bg-gradient-to-b from-amber-950/95 to-stone-950/95 p-[clamp(14px,2.2dvh,26px)] text-center shadow-xl transition hover:-translate-y-1 hover:border-yellow-200 hover:shadow-amber-500/30"
			>
				<span
					class="flex size-[clamp(44px,7dvh,64px)] items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300 ring-2 ring-amber-400/45"
				>
					<Sparkles class="size-[55%]" />
				</span>
				<span class="text-[clamp(18px,2.6dvh,26px)] font-black text-amber-200"> Risky Crit </span>
				<span class="font-mono text-[clamp(20px,3dvh,32px)] font-black text-white">
					{critPreview.min}–{critPreview.max} DMG
				</span>
				<span class="text-[clamp(12px,1.55dvh,15px)] font-semibold text-amber-100/85">
					{Math.round(BOSS_CRIT_CHANCE * 100)}% huge crit · Else glancing blow
				</span>
			</button>

			<button
				type="button"
				data-testid="boss-battle.move-shield"
				onclick={() => onChooseMove('shield')}
				class="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-3 border-sky-400/80 bg-gradient-to-b from-sky-950/95 to-stone-950/95 p-[clamp(14px,2.2dvh,26px)] text-center shadow-xl transition hover:-translate-y-1 hover:border-cyan-200 hover:shadow-sky-500/25"
			>
				<span
					class="flex size-[clamp(44px,7dvh,64px)] items-center justify-center rounded-2xl bg-sky-500/20 text-sky-300 ring-2 ring-sky-400/40"
				>
					<Shield class="size-[55%]" />
				</span>
				<span class="text-[clamp(18px,2.6dvh,26px)] font-black text-sky-200"> Aegis Ward </span>
				<span class="font-mono text-[clamp(20px,3dvh,32px)] font-black text-white">
					{shieldPreview.expected} DMG
				</span>
				<span class="text-[clamp(12px,1.55dvh,15px)] font-semibold text-sky-100/85">
					{#if canRestoreShield}
						+1 Shield & blocks next hit on your team
					{:else}
						Blocks next hit on your team (+{BOSS_FULL_SHIELD_BONUS_POINTS} bonus)
					{/if}
				</span>
			</button>
		</div>
	</div>
</div>
