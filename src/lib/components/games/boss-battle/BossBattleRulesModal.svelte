<script lang="ts">
	import { Flame, Shield, Sparkles, Sword, X } from '@lucide/svelte';

	let { onClose }: { onClose: () => void } = $props();

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/75 p-4 backdrop-blur-xs"
>
	<div
		role="dialog"
		aria-modal="true"
		aria-label="Boss Battle Rules"
		data-testid="boss-battle.rules-modal"
		class="w-full max-w-xl rounded-2xl border-2 border-amber-500/50 bg-stone-900 p-6 text-white shadow-2xl"
	>
		<div class="flex items-center justify-between gap-3">
			<h2 class="text-xl font-black text-amber-300">How to Play: Boss Battle</h2>
			<button
				type="button"
				aria-label="Close rules"
				onclick={onClose}
				class="flex size-9 cursor-pointer items-center justify-center rounded-lg bg-stone-800 text-stone-200 hover:bg-stone-700"
			>
				<X class="size-5" />
			</button>
		</div>

		<div class="mt-4 space-y-3 text-sm text-stone-200">
			<p>
				Each team leads its own pixel Hero Champion in a <strong>3-Stage Boss Gauntlet</strong>:
				<strong>Cinderjaw</strong> → <strong>Glacius</strong> → <strong>Malakor</strong>. Work
				together to defeat every stage while competing for the highest damage score on the Victory
				Podium!
			</p>
			<div class="grid gap-2 sm:grid-cols-3">
				<div class="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3">
					<div class="flex items-center gap-1.5 font-black text-emerald-300">
						<Sword class="size-4" />
						<span>Power Strike</span>
					</div>
					<p class="mt-1 text-xs text-stone-300">
						Guaranteed 100 base damage on every right answer.
					</p>
				</div>
				<div class="rounded-xl border border-amber-500/40 bg-amber-950/40 p-3">
					<div class="flex items-center gap-1.5 font-black text-amber-300">
						<Sparkles class="size-4" />
						<span>Risky Crit</span>
					</div>
					<p class="mt-1 text-xs text-stone-300">
						65% chance for 180 damage; else 45 glancing blow.
					</p>
				</div>
				<div class="rounded-xl border border-sky-500/40 bg-sky-950/40 p-3">
					<div class="flex items-center gap-1.5 font-black text-sky-300">
						<Shield class="size-4" />
						<span>Aegis Ward</span>
					</div>
					<p class="mt-1 text-xs text-stone-300">
						60 damage, restores 1 party shield, and blocks the next boss attack against your team.
					</p>
				</div>
			</div>
			<ul class="space-y-1.5 text-xs text-stone-300">
				<li>
					<strong class="text-amber-200">Combo Streak:</strong> Consecutive right answers boost damage
					by +15% per streak (up to 1.75×).
				</li>
				<li class="flex items-start gap-1.5">
					<Flame class="mt-0.5 size-3.5 shrink-0 text-orange-400" />
					<span>
						<strong class="text-orange-300">50% Enrage:</strong> Below half HP in any stage, the boss
						deals double damage and breaks 2 shields — but hero attacks deal 1.25× fury damage too!
					</span>
				</li>
				<li>
					<strong class="text-rose-300">Wrong Answer:</strong> Another team may steal, or the boss strikes
					your active Hero directly with a Charge, Meteor Rain, or Energy Beam (unless that team's Aegis
					Ward blocks it).
				</li>
				<li>
					<strong class="text-cyan-300">Stage Clear Bonus:</strong> Defeating a boss restores +1 Party
					Shield before the next boss enters the arena.
				</li>
			</ul>
		</div>

		<div class="mt-5 flex justify-end">
			<button
				type="button"
				onclick={onClose}
				class="cursor-pointer rounded-xl bg-amber-400 px-5 py-2 text-sm font-black text-stone-950 hover:bg-amber-300"
			>
				Got it!
			</button>
		</div>
	</div>
</div>
