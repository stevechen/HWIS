export const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;
export const SIGNATURE_MIN_HEIGHT_PX = 40;
export const SIGNATURE_MAX_WIDTH_PX = 600;
export const SIGNATURE_MAX_HEIGHT_PX = 240;
export const SIGNATURE_ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const IMAGE_LOAD_TIMEOUT_MS = 5000;

export function signatureStorageKey(userId: string): string {
	return `esl:violation-signature:v1:${userId}`;
}

export function validateSignatureFileMeta(file: {
	type: string;
	size: number;
}): { ok: true } | { ok: false; error: string } {
	if (!(SIGNATURE_ALLOWED_TYPES as readonly string[]).includes(file.type)) {
		return {
			ok: false,
			error: `Only PNG, JPEG, and WebP signature images are supported (received ${file.type || 'unknown'}).`
		};
	}
	if (file.size <= 0) {
		return { ok: false, error: 'The selected image file is empty.' };
	}
	if (file.size > SIGNATURE_MAX_BYTES) {
		const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
		return {
			ok: false,
			error: `Signature image is ${sizeMb} MB — maximum allowed size is 2 MB.`
		};
	}
	return { ok: true };
}

export function computeSignatureResizeDimensions(
	width: number,
	height: number
): { width: number; height: number } {
	if (width <= 0 || height <= 0) {
		return { width: 1, height: 1 };
	}
	const scale = Math.min(1, SIGNATURE_MAX_WIDTH_PX / width, SIGNATURE_MAX_HEIGHT_PX / height);
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

export function loadCachedSignature(userId: string): string | null {
	if (typeof window === 'undefined' || !userId) return null;
	try {
		const raw = window.localStorage.getItem(signatureStorageKey(userId));
		if (!raw || !raw.startsWith('data:image/')) return null;
		return raw;
	} catch {
		return null;
	}
}

export function saveCachedSignature(
	userId: string,
	dataUrl: string
): { ok: true } | { ok: false; error: string } {
	if (typeof window === 'undefined' || !userId) {
		return { ok: false, error: 'Browser storage is unavailable.' };
	}
	try {
		window.localStorage.setItem(signatureStorageKey(userId), dataUrl);
		return { ok: true };
	} catch {
		return {
			ok: false,
			error: 'Could not save signature to browser storage (storage may be full or blocked).'
		};
	}
}

export function clearCachedSignature(userId: string): void {
	if (typeof window === 'undefined' || !userId) return;
	try {
		window.localStorage.removeItem(signatureStorageKey(userId));
	} catch {
		// Ignore storage access errors.
	}
}

export async function processSignatureFile(
	file: File
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
	const meta = validateSignatureFileMeta(file);
	if (!meta.ok) return meta;
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return { ok: false, error: 'Signature processing requires a browser environment.' };
	}

	const objectUrl = URL.createObjectURL(file);
	try {
		const image = await new Promise<HTMLImageElement>((resolve, reject) => {
			const img = new Image();
			let settled = false;
			const timer = window.setTimeout(() => {
				if (settled) return;
				settled = true;
				reject(new Error('Image loading timed out. Please try a smaller PNG/JPEG/WebP file.'));
			}, IMAGE_LOAD_TIMEOUT_MS);

			img.onload = () => {
				if (settled) return;
				settled = true;
				window.clearTimeout(timer);
				resolve(img);
			};
			img.onerror = () => {
				if (settled) return;
				settled = true;
				window.clearTimeout(timer);
				reject(new Error('Could not read the image file. It may be corrupted.'));
			};
			img.src = objectUrl;
		});

		const naturalWidth = image.naturalWidth || image.width;
		const naturalHeight = image.naturalHeight || image.height;
		if (naturalHeight < SIGNATURE_MIN_HEIGHT_PX) {
			return {
				ok: false,
				error: `Signature image height (${naturalHeight}px) must be at least ${SIGNATURE_MIN_HEIGHT_PX}px.`
			};
		}

		const target = computeSignatureResizeDimensions(naturalWidth, naturalHeight);
		const canvas = document.createElement('canvas');
		canvas.width = target.width;
		canvas.height = target.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			return { ok: false, error: 'Could not prepare image canvas for resizing.' };
		}
		ctx.clearRect(0, 0, target.width, target.height);
		ctx.drawImage(image, 0, 0, target.width, target.height);
		const dataUrl = canvas.toDataURL('image/png');
		return { ok: true, dataUrl };
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : 'Failed to process signature image.'
		};
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}
