<script lang="ts">
	import {
		formatSlipDate,
		formatSlipMissedDates,
		formatViolationReasonLabel,
		toChineseCount
	} from '$convex/shared/esl_violations';
	import type { PrintableViolationSlip } from './types';

	interface Props {
		slip: PrintableViolationSlip;
		slotIndex: number;
		signatureSrc: string | null;
	}

	let { slip, slotIndex, signatureSrc }: Props = $props();

	const studentLabel = $derived(
		slip.englishName?.trim()
			? `${slip.chineseName} / ${slip.englishName.trim()} (${slip.schoolStudentId})`
			: `${slip.chineseName} (${slip.schoolStudentId})`
	);

	const classLabel = $derived(
		slip.homeroom ? `${slip.homeroom} · ${slip.className}` : slip.className
	);

	const displayDate = $derived.by(() => {
		if (slip.incidentDate) {
			return formatSlipDate(slip.incidentDate, slip.period);
		}
		if (slip.source === 'ledger' && slip.consumedDates.length > 0) {
			return formatSlipDate(slip.consumedDates[slip.consumedDates.length - 1]);
		}
		if (slip.source === 'ledger') {
			const d = new Date(slip.issuedAt);
			const y = d.getFullYear();
			const m = String(d.getMonth() + 1).padStart(2, '0');
			const day = String(d.getDate()).padStart(2, '0');
			return `${y}/${m}/${day}`;
		}
		return '';
	});

	const missedDatesText = $derived(
		slip.source === 'ledger' && slip.consumedDates.length > 0
			? formatSlipMissedDates(slip.consumedDates)
			: ''
	);

	const reasonSummary = $derived(slip.reasons.map(formatViolationReasonLabel).join('； '));

	const pointCap = $derived(Math.max(1, Math.min(10, Math.floor(slip.pointCap || 3))));
	const countBoxes = $derived(Array.from({ length: pointCap }, (_, idx) => idx + 1));
	const warningThresholdZh = $derived(toChineseCount(pointCap));
	const warningStartZh = $derived(toChineseCount(pointCap + 1));
</script>

<article
	class={['violation-slip-slot', slotIndex > 0 && 'has-cut-line']}
	data-testid={`violation-slip-card.${slip.key}`}
	aria-label={`Violation slip for ${slip.chineseName}`}
>
	{#if slotIndex > 0}
		<span class="cut-scissors" aria-hidden="true">✂</span>
	{/if}

	<div class="slip-frame">
		<header class="slip-header">
			弘文中學 ESL 學生違規紀錄單 · Hong Wen High School ESL Violation Slip
		</header>

		<div class="slip-info-row">
			<div class="info-cell border-r-thin">
				<span class="cell-label">學生 Student</span>
				<span class="cell-value" title={studentLabel}>{studentLabel}</span>
			</div>
			<div class="info-cell border-r-thin">
				<span class="cell-label">班級 Class</span>
				<span class="cell-value" title={classLabel}>{classLabel}</span>
			</div>
			<div class="info-cell">
				<span class="cell-label">日期 Date</span>
				<span class="cell-value tabular-nums">{displayDate}</span>
			</div>
		</div>

		<div class="slip-body">
			<p class="body-lead">上述學生在 ESL 課有以下情形，請家長知悉並協助督導：</p>
			<p
				class={[
					'body-reasons',
					slip.reasons.length > 2 ? 'body-reasons-compact' : 'body-reasons-normal'
				]}
			>
				{reasonSummary}
			</p>
			{#if missedDatesText || slip.note}
				<p class="body-meta">
					{#if missedDatesText}
						<span><strong>Dates 日期：</strong>{missedDatesText}</span>
					{/if}
					{#if missedDatesText && slip.note}
						<span class="meta-sep">｜</span>
					{/if}
					{#if slip.note}
						<span><strong>Note 備註：</strong>{slip.note}</span>
					{/if}
				</p>
			{/if}
		</div>

		<div class="slip-bottom-row">
			<div class="sig-cell border-r-thin">
				<span class="cell-label">ESL 老師簽名</span>
				<div class="sig-image-area">
					{#if signatureSrc}
						<img
							src={signatureSrc}
							alt="ESL Teacher signature"
							class="sig-img"
							data-testid="violation-slip.signature-img"
						/>
					{/if}
				</div>
				{#if slip.teacherName}
					<span class="sig-teacher-name">{slip.teacherName}</span>
				{/if}
			</div>

			<div class="sig-cell border-r-thin">
				<span class="cell-label">導師簽名</span>
			</div>

			<div class="sig-cell border-r-thin">
				<span class="cell-label">家長簽名</span>
			</div>

			<div class="count-cell">
				<div class="count-rule">
					<span class="underline">
						登記次數達{warningThresholdZh}次者，第{warningStartZh}次起記警告。
					</span>
				</div>
				<div class="count-header">登記次數 Times recorded</div>
				<div
					class="count-boxes"
					style={`grid-template-columns: repeat(${pointCap}, minmax(0, 1fr));`}
				>
					{#each countBoxes as n (n)}
						<div class={['count-box', n < pointCap && 'border-r-thin']}>
							<span class="count-num">{n}</span>
							{#if slip.timesRecorded >= n}
								<span class="count-check" aria-label={`Count ${n} checked`}>✓</span>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
</article>

<style>
	.violation-slip-slot {
		position: relative;
		display: block;
		width: 182mm;
		height: 64.25mm;
		box-sizing: border-box;
		padding: 3mm 5mm;
		background: #fff;
		color: #000;
		overflow: hidden;
		font-family:
			'Microsoft JhengHei', 'PingFang TC', 'Noto Sans TC', 'Arial Unicode MS', Helvetica, Arial,
			sans-serif;
	}

	.has-cut-line {
		border-top: 1px dashed #666;
	}

	.cut-scissors {
		position: absolute;
		top: -1.7mm;
		left: 1.5mm;
		font-size: 8.5px;
		line-height: 1;
		color: #444;
		background: #fff;
		padding: 0 1px;
		pointer-events: none;
	}

	.slip-frame {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		border: 1px solid #111;
		background: #fff;
	}

	.slip-header {
		height: 6.5mm;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-bottom: 1px solid #111;
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.02em;
		line-height: 1;
		white-space: nowrap;
	}

	.slip-info-row {
		height: 10.5mm;
		flex-shrink: 0;
		display: grid;
		grid-template-columns: 44% 33% 23%;
		border-bottom: 1px solid #333;
	}

	.info-cell {
		min-width: 0;
		padding: 0.8mm 2mm;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.3mm;
	}

	.cell-label {
		font-size: 7.5px;
		line-height: 1.1;
		color: #333;
		white-space: nowrap;
	}

	.cell-value {
		font-size: 10px;
		font-weight: 600;
		line-height: 1.2;
		color: #000;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.slip-body {
		flex: 1;
		min-height: 0;
		border-bottom: 1px solid #333;
		padding: 1.2mm 2.2mm;
		display: flex;
		flex-direction: column;
		justify-content: flex-start;
		gap: 0.6mm;
		overflow: hidden;
	}

	.body-lead {
		margin: 0;
		font-size: 8px;
		line-height: 1.15;
		color: #222;
	}

	.body-reasons {
		margin: 0;
		font-weight: 700;
		color: #000;
		overflow: hidden;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.body-reasons-normal {
		font-size: 10px;
		line-height: 1.25;
	}

	.body-reasons-compact {
		font-size: 8.8px;
		line-height: 1.2;
	}

	.body-meta {
		margin: 0;
		font-size: 8px;
		line-height: 1.2;
		color: #111;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.meta-sep {
		color: #555;
		margin: 0 2px;
	}

	.slip-bottom-row {
		height: 22mm;
		flex-shrink: 0;
		display: grid;
		grid-template-columns: 26% 21% 21% 32%;
	}

	.sig-cell {
		min-width: 0;
		padding: 0.8mm 1.8mm;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
	}

	.sig-image-area {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}

	.sig-img {
		max-height: 11.5mm;
		max-width: 100%;
		object-fit: contain;
	}

	.sig-teacher-name {
		font-size: 7px;
		line-height: 1.1;
		color: #333;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.count-cell {
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.count-rule {
		padding: 0.7mm 1.5mm;
		border-bottom: 1px solid #333;
		font-size: 7px;
		font-weight: 600;
		line-height: 1.15;
		text-align: center;
		color: #000;
	}

	.count-header {
		padding: 0.4mm 1.5mm;
		border-bottom: 1px solid #333;
		font-size: 7px;
		line-height: 1.1;
		text-align: center;
		color: #333;
	}

	.count-boxes {
		flex: 1;
		min-height: 0;
		display: grid;
	}

	.count-box {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.count-num {
		position: absolute;
		top: 0.5mm;
		left: 1.2mm;
		font-size: 7px;
		line-height: 1;
		color: #333;
	}

	.count-check {
		font-size: 16px;
		font-weight: 700;
		line-height: 1;
		color: #000;
	}

	.border-r-thin {
		border-right: 1px solid #333;
	}

	@media print {
		.violation-slip-slot {
			display: block;
			width: 182mm;
			height: 64mm;
			break-inside: avoid;
			page-break-inside: avoid;
			print-color-adjust: exact;
			-webkit-print-color-adjust: exact;
		}
	}
</style>
