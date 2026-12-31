export function formatReadableMeetingsSummary(summary: string | null | undefined): string {
	if (!summary) return '';
	const trimmed = summary.trim();
	if (!trimmed) return '';
	const parts = trimmed.split(/\s+/);
	let matched = false;
	const formatted = parts.map((part) => {
		const m = /^([A-Za-z]+)\/(\d+)$/.exec(part);
		if (!m) return part;
		matched = true;
		return `${m[1]} P${m[2]}`;
	});
	return matched ? formatted.join(' · ') : trimmed;
}
