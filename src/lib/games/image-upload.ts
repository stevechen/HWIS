import type { Id } from '$convex/_generated/dataModel';
import { api } from '$convex/_generated/api';

const MAX_DIMENSION = 1200;
const TARGET_MAX_BYTES = 350 * 1024;

function loadImage(file: Blob): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(url);
			resolve(img);
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error('Could not decode the selected image.'));
		};
		img.src = url;
	});
}

function canvasToBlob(
	canvas: HTMLCanvasElement,
	type: string,
	quality: number
): Promise<Blob | null> {
	return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Resizes an image to fit within 1200px on its longest side and encodes it as
 * WebP (falling back to JPEG) under ~350 KB when canvas encoding is available.
 */
export async function compressQuestionImage(file: File): Promise<Blob> {
	if (!file.type.startsWith('image/')) {
		throw new Error('Please choose an image file (PNG, JPEG, WebP, or GIF).');
	}
	// Preserve animated GIFs under a sensible cap.
	if (file.type === 'image/gif' && file.size <= TARGET_MAX_BYTES * 2) {
		return file;
	}
	if (typeof document === 'undefined') {
		return file;
	}

	let img: HTMLImageElement;
	try {
		img = await loadImage(file);
	} catch {
		return file;
	}

	const scale = Math.min(
		1,
		MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
	);
	const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
	const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) return file;
	ctx.drawImage(img, 0, 0, width, height);

	for (const quality of [0.82, 0.68, 0.55]) {
		const webp = await canvasToBlob(canvas, 'image/webp', quality);
		if (webp && (webp.size <= TARGET_MAX_BYTES || quality === 0.55)) {
			return webp;
		}
	}
	const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.78);
	return jpeg ?? file;
}

/**
 * Compresses and uploads a question image directly to Convex `_storage`.
 */
export async function uploadQuestionImage(
	client: {
		mutation: (
			ref: typeof api.games.media.generateUploadUrl,
			args: Record<string, never>
		) => Promise<string>;
	},
	file: File
): Promise<Id<'_storage'>> {
	const compressed = await compressQuestionImage(file);
	const uploadUrl = await client.mutation(api.games.media.generateUploadUrl, {});
	const response = await fetch(uploadUrl, {
		method: 'POST',
		headers: { 'Content-Type': compressed.type || file.type || 'image/webp' },
		body: compressed
	});
	if (!response.ok) {
		throw new Error('Image upload failed. Please try again.');
	}
	const payload = (await response.json()) as { storageId?: Id<'_storage'> };
	if (!payload.storageId) {
		throw new Error('Upload succeeded without returning a storage ID.');
	}
	return payload.storageId;
}
