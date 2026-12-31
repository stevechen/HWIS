<script lang="ts">
	import { ShieldCheck, Trash2, Upload } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { SIGNATURE_ALLOWED_TYPES, processSignatureFile } from '$lib/esl/violation-signature';

	interface Props {
		signatureSrc: string | null;
		disabled?: boolean;
		onChange: (dataUrl: string | null) => void;
	}

	let { signatureSrc, disabled = false, onChange }: Props = $props();

	let fileInput = $state<HTMLInputElement | null>(null);
	let dragActive = $state(false);
	let processing = $state(false);
	let errorMessage = $state<string | null>(null);

	async function handleFile(file: File | undefined) {
		if (!file || disabled || processing) return;
		errorMessage = null;
		processing = true;
		try {
			const result = await processSignatureFile(file);
			if (!result.ok) {
				errorMessage = result.error;
				return;
			}
			onChange(result.dataUrl);
		} finally {
			processing = false;
			if (fileInput) fileInput.value = '';
		}
	}

	function handleInputChange(event: Event) {
		const target = event.currentTarget as HTMLInputElement;
		void handleFile(target.files?.[0]);
	}

	function handleDragOver(event: DragEvent) {
		if (disabled) return;
		event.preventDefault();
		dragActive = true;
	}

	function handleDragLeave() {
		dragActive = false;
	}

	function handleDrop(event: DragEvent) {
		if (disabled) return;
		event.preventDefault();
		dragActive = false;
		void handleFile(event.dataTransfer?.files[0]);
	}
</script>

<section
	class="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
	data-testid="signature-upload.root"
>
	<div class="flex flex-wrap items-start justify-between gap-2">
		<div>
			<h2 class="text-sm font-semibold">Teacher Signature (Browser Only)</h2>
			<p class="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs">
				<ShieldCheck class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
				Saved only in this browser — never sent to the cloud. Automatically applied to all slips.
			</p>
		</div>
	</div>

	{#if errorMessage}
		<div
			role="alert"
			data-testid="signature-upload.error"
			class="border-destructive/40 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-xs"
		>
			{errorMessage}
		</div>
	{/if}

	<div
		role="region"
		aria-label="Signature upload drop zone"
		ondragover={handleDragOver}
		ondragleave={handleDragLeave}
		ondrop={handleDrop}
		class={[
			'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed p-3 transition-colors',
			dragActive
				? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
				: 'border-border bg-muted/30'
		]}
	>
		{#if signatureSrc}
			<div class="flex items-center gap-3">
				<div
					class="flex h-12 w-36 items-center justify-center rounded border border-slate-300 bg-white px-2"
				>
					<img
						src={signatureSrc}
						alt="Cached teacher signature preview"
						class="max-h-10 max-w-full object-contain"
						data-testid="signature-upload.preview"
					/>
				</div>
				<span class="text-muted-foreground text-xs">Ready — applied to every printed slip.</span>
			</div>
			<div class="flex items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={disabled || processing}
					onclick={() => fileInput?.click()}
					data-testid="signature-upload.replace"
				>
					<Upload class="size-3.5" />
					Replace
				</Button>
				<Button
					variant="outline"
					size="sm"
					disabled={disabled || processing}
					onclick={() => {
						errorMessage = null;
						onChange(null);
					}}
					data-testid="signature-upload.remove"
				>
					<Trash2 class="size-3.5" />
					Remove
				</Button>
			</div>
		{:else}
			<div class="text-muted-foreground text-xs">
				Drop a PNG, JPEG, or WebP signature image here (max 2 MB, min height 40px). Auto-resized to
				600×240px PNG.
			</div>
			<Button
				variant="outline"
				size="sm"
				disabled={disabled || processing}
				onclick={() => fileInput?.click()}
				data-testid="signature-upload.browse"
			>
				<Upload class="size-3.5" />
				{processing ? 'Processing…' : 'Upload signature'}
			</Button>
		{/if}
	</div>

	<input
		bind:this={fileInput}
		type="file"
		accept={SIGNATURE_ALLOWED_TYPES.join(',')}
		class="sr-only"
		aria-label="Upload teacher signature image"
		data-testid="signature-upload.input"
		onchange={handleInputChange}
	/>
</section>
