export const DISPLAY_TOKEN_STORAGE_KEY = 'hwis.displayToken';
export const DEFAULT_LOCAL_MEDIA_BASE_URL = 'http://127.0.0.1:8787';

export function readStoredDisplayToken(): string | null {
	if (typeof window === 'undefined') return null;
	try {
		const value = window.localStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY);
		return value && value.trim().length > 0 ? value.trim() : null;
	} catch {
		return null;
	}
}

export function writeStoredDisplayToken(token: string): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, token);
	} catch {
		// Ignore storage quota / private-mode errors
	}
}

export function clearStoredDisplayToken(): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(DISPLAY_TOKEN_STORAGE_KEY);
	} catch {
		// Ignore storage errors
	}
}
