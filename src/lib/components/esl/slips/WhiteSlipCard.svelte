<script lang="ts">
	import {
		WHITE_SLIP_STATUSES,
		formatWhiteSlipClassLine,
		formatWhiteSlipStudentLine,
		isValidMonthDay
	} from '$convex/shared/esl_white_slips';
	import type { PrintableWhiteSlip } from './types';

	interface Props {
		slip: PrintableWhiteSlip;
		slotIndex: number;
		signatureSrc: string | null;
	}

	let { slip, slotIndex, signatureSrc }: Props = $props();

	const statusText = $derived(WHITE_SLIP_STATUSES[slip.statusCode]);
	const studentLine = $derived(
		formatWhiteSlipStudentLine(slip.chineseName, slip.englishName, slip.schoolStudentId)
	);
	const classLine = $derived(formatWhiteSlipClassLine(slip.className, slip.homeroom));
	const assignmentEnDisplay = $derived(slip.assignmentEn.trim() || slip.assignmentZh.trim());
	const assignmentZhDisplay = $derived(slip.assignmentZh.trim() || slip.assignmentEn.trim());
</script>

<article
	class={['white-slip-slot', slotIndex > 0 && 'has-cut-line']}
	data-testid={`white-slip-card.${slip.slipId}`}
	aria-label={`White slip for ${slip.chineseName}`}
>
	<div class="slip-inner">
		<h2 class="slip-title">ESL Communication Slip / ESL 課程溝通事項</h2>

		<div class="slip-row info-row border-all">
			<div class="info-cell">
				<h3 class="field-label">Student 學生:</h3>
				<p class="field-value student-info" title={studentLine}>{studentLine}</p>
			</div>
			<div class="info-cell">
				<h3 class="field-label">Class 班級:</h3>
				<p class="field-value class-info" title={classLine}>{classLine}</p>
			</div>
		</div>

		<div class="slip-row body-row border-x border-b">
			<div class="assignment-info">
				<p class="assignment-line">
					The assignment <strong>{assignmentEnDisplay} {statusText.en}</strong>
					and will affect the ESL scores.
				</p>
				<p class="assignment-line">
					貴子弟ESL課程的 <strong>{assignmentZhDisplay} {statusText.zh}</strong
					>，將影響ESL平時成績，請家長知悉。
				</p>
			</div>
		</div>

		<div class="slip-row dates-row border-x">
			<p class="warning-cell border-r">
				若於補繳日仍未繳交，此功課成績為零<br />
				<span class="gc-note">*功課內容請查 Google Classroom</span>
			</p>

			<div class="date-cell">
				<h3 class="date-label">Assigned 指派日</h3>
				<p class="date-value assigned">
					{isValidMonthDay(slip.assignedDate) ? slip.assignedDate : ''}
				</p>
			</div>

			<div class="date-cell border-x">
				<h3 class="date-label">Due 繳交日</h3>
				<p class="date-value due">
					{isValidMonthDay(slip.dueDate) ? slip.dueDate : ''}
				</p>
			</div>

			<div class="date-cell">
				<h3 class="date-label">Make up 補繳日</h3>
				<p class="date-value late">
					{isValidMonthDay(slip.lateDate) ? slip.lateDate : ''}
				</p>
			</div>
		</div>

		<div class="slip-row sig-row border-all">
			<div class="sig-cell border-r">
				<h3 class="sig-label">{`Teacher's signature\nESL 老師簽名`}</h3>
				{#if signatureSrc}
					<img
						class="sig-img"
						src={signatureSrc}
						alt="Teacher's Signature"
						data-testid="white-slip.signature-img"
					/>
				{/if}
			</div>
			<div class="sig-cell">
				<h3 class="sig-label">家長簽名 🖊️</h3>
			</div>
		</div>
	</div>
</article>

<style>
	.white-slip-slot {
		position: relative;
		display: block;
		width: 182mm;
		height: calc(257mm / 3);
		box-sizing: border-box;
		padding: 4mm;
		background: #fff;
		color: #000;
		overflow: hidden;
		font-family:
			'Microsoft JhengHei', 'PingFang TC', 'Noto Sans TC', 'Arial Unicode MS', Helvetica, Verdana,
			Tahoma, sans-serif;
	}

	.has-cut-line {
		border-top: 1px dotted #555;
	}

	.slip-inner {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		font-size: 12px;
	}

	.slip-title {
		height: 12%;
		margin: 0;
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 13px;
		font-weight: 600;
		line-height: 1.2;
		color: #000;
	}

	.slip-row {
		box-sizing: border-box;
		display: flex;
		flex-direction: row;
		height: 22%;
		min-height: 0;
	}

	.border-all {
		border: 1px solid #6b7280;
	}

	.border-x {
		border-left: 1px solid #6b7280;
		border-right: 1px solid #6b7280;
	}

	.border-b {
		border-bottom: 1px solid #6b7280;
	}

	.border-r {
		border-right: 1px solid #6b7280;
	}

	.info-row {
		align-items: center;
		font-size: 14px;
	}

	.info-cell {
		width: 50%;
		padding: 0 3mm;
		min-width: 0;
		box-sizing: border-box;
	}

	.field-label {
		margin: 0;
		padding-right: 4px;
		font-size: 11px;
		font-weight: 500;
		line-height: 1.4;
		color: #4b5563;
	}

	.field-value {
		margin: 0;
		font-size: 13px;
		line-height: 1.4;
		color: #000;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.body-row {
		align-items: center;
	}

	.assignment-info {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.6mm;
		width: 100%;
		padding: 0 3mm;
		font-size: 12px;
		line-height: 1.4;
		color: #000;
		box-sizing: border-box;
	}

	.assignment-line {
		margin: 0;
	}

	.assignment-info strong {
		font-weight: 700;
	}

	.warning-cell {
		width: 43%;
		margin: 0;
		padding-left: 3mm;
		padding-right: 2mm;
		display: flex;
		flex-direction: column;
		justify-content: center;
		font-size: 13px;
		font-weight: 600;
		line-height: 1.45;
		color: #000;
		box-sizing: border-box;
	}

	.gc-note {
		font-size: 11px;
		font-weight: 400;
		font-style: italic;
	}

	.date-cell {
		width: 19%;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		text-align: center;
		padding: 0 1mm;
		box-sizing: border-box;
	}

	.date-label {
		margin: 0;
		font-size: 10.5px;
		font-weight: 500;
		line-height: 1.3;
		color: #111;
	}

	.date-value {
		margin: 1mm 0 0;
		min-height: 5.5mm;
		font-size: 17px;
		line-height: 1.2;
		color: #000;
		font-variant-numeric: tabular-nums;
	}

	.date-value.late {
		font-weight: 700;
	}

	.sig-cell {
		position: relative;
		width: 50%;
		padding: 2mm 3mm;
		box-sizing: border-box;
	}

	.sig-label {
		margin: 0;
		font-size: 11.5px;
		font-weight: 500;
		line-height: 1.35;
		color: #111;
		white-space: pre-line;
	}

	.sig-img {
		position: absolute;
		top: 2mm;
		left: 32mm;
		max-height: 13.5mm;
		max-width: 48mm;
		object-fit: contain;
	}

	@media print {
		.white-slip-slot {
			display: block;
			width: 182mm;
			height: 85.5mm;
			break-inside: avoid;
			page-break-inside: avoid;
			print-color-adjust: exact;
			-webkit-print-color-adjust: exact;
		}
	}
</style>
