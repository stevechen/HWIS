<script lang="ts">
	import {
		WHITE_SLIPS_PER_B5_PAGE,
		chunkWhiteSlipsIntoPages
	} from '$convex/shared/esl_white_slips';
	import WhiteSlipCard from './WhiteSlipCard.svelte';
	import type { PrintableWhiteSlip } from './types';

	interface Props {
		slips: readonly PrintableWhiteSlip[];
		signatureSrc: string | null;
	}

	let { slips, signatureSrc }: Props = $props();

	const pages = $derived(chunkWhiteSlipsIntoPages(slips, WHITE_SLIPS_PER_B5_PAGE));
</script>

<div class="white-slip-preview-stack" data-testid="white-slips.preview">
	{#if pages.length === 0}
		<div
			class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm print:hidden"
			data-testid="white-slips.preview-empty"
		>
			Select one or more white slips from the queue to preview your JIS B5 sheet (3 slips per page).
		</div>
	{:else}
		{#each pages as pageSlips, pageIndex (pageIndex)}
			<div class="white-slip-sheet-wrapper">
				<div class="text-muted-foreground mb-1.5 text-xs print:hidden">
					Sheet {pageIndex + 1} / {pages.length} · {pageSlips.length}
					{pageSlips.length === 1 ? 'slip' : 'slips'} (JIS B5 · 182mm × 257mm · 3/sheet)
				</div>
				<section
					class={['white-b5-sheet', pageIndex < pages.length - 1 && 'white-b5-page-break']}
					data-testid={`white-slips.sheet.${pageIndex}`}
					aria-label={`JIS B5 white slip sheet ${pageIndex + 1} of ${pages.length}`}
				>
					{#each pageSlips as slip, slotIndex (slip.slipId)}
						<WhiteSlipCard {slip} {slotIndex} {signatureSrc} />
					{/each}
				</section>
			</div>
		{/each}
	{/if}
</div>

<style>
	.white-slip-preview-stack {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		align-items: center;
	}

	.white-slip-sheet-wrapper {
		width: fit-content;
	}

	.white-b5-sheet {
		width: 182mm;
		min-height: 257mm;
		box-sizing: border-box;
		background: #fff;
		color: #000;
		border: 1px solid #cbd5e1;
		box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	@media print {
		@page {
			size: 182mm 257mm;
			margin: 0;
			padding: 0;
		}

		:global(html),
		:global(body) {
			width: 182mm !important;
			max-width: 182mm !important;
			min-width: 0 !important;
			height: auto !important;
			min-height: 0 !important;
			margin: 0 !important;
			padding: 0 !important;
			background: #fff !important;
			overflow: visible !important;
			-webkit-text-size-adjust: 100%;
		}

		.white-slip-preview-stack {
			display: block !important;
			width: 182mm !important;
			height: auto !important;
			gap: 0;
			margin: 0 !important;
			padding: 0 !important;
		}

		.white-slip-sheet-wrapper {
			display: block !important;
			width: 182mm !important;
			height: auto !important;
			margin: 0 !important;
			padding: 0 !important;
		}

		.white-b5-sheet {
			display: block !important;
			width: 182mm !important;
			min-height: 0 !important;
			height: auto !important;
			border: none !important;
			box-shadow: none !important;
			margin: 0 !important;
			padding: 0 !important;
			overflow: visible !important;
		}

		.white-b5-page-break {
			break-after: page;
			page-break-after: always;
		}
	}
</style>
