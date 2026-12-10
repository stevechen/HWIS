import { SvelteSet } from 'svelte/reactivity';
import { matchesMultiSearch } from '$convex/shared/evaluation_utils';
import {
	classSortPriority,
	countClassesByGrade,
	getDisplayName
} from '$convex/shared/class_roster';
import type { Id } from '$convex/_generated/dataModel';

export type PickerStudent = {
	_id: Id<'students'>;
	englishName: string;
	chineseName: string;
	studentId: string;
	classInfo?: {
		grade: number | null;
		class: string | null;
		homeroomTeacherName: string | null;
	} | null;
};

interface PickerClassOption {
	key: string;
	label: string;
}

function extractClass(
	student: PickerStudent
): { key: string; grade: number; class: string } | null {
	const info = student.classInfo;
	if (!info || info.grade === null || !info.class) return null;
	return { key: `${info.grade}:${info.class}`, grade: info.grade, class: info.class };
}

function deriveClassOptions(students: readonly PickerStudent[]): PickerClassOption[] {
	const seen: Record<string, { grade: number; class: string }> = {};
	for (const s of students) {
		const cls = extractClass(s);
		if (cls && !(cls.key in seen)) {
			seen[cls.key] = cls;
		}
	}

	const unique = Object.entries(seen);
	const gradeCounts = countClassesByGrade(unique.map(([, c]) => c));

	return unique
		.sort(
			([, a], [, b]) =>
				a.grade - b.grade ||
				classSortPriority(a.class) - classSortPriority(b.class) ||
				a.class.localeCompare(b.class)
		)
		.map(([key, c]) => ({
			key,
			label: getDisplayName(c.grade, c.class, gradeCounts.get(c.grade) ?? 1)
		}));
}

export function gradeLabel(student: PickerStudent): string {
	const info = student.classInfo;
	if (!info) return '';
	return `Grade ${info.grade ?? '?'}${info.class ? `-${info.class}` : ''}${
		info.homeroomTeacherName ? ` (${info.homeroomTeacherName})` : ''
	}`;
}

/**
 * Session-scoped selection state for the StudentPicker. Encapsulated per
 * component instance — not a module singleton, so multiple pickers never share
 * state.
 */
export class StudentPickerState {
	students = $state<PickerStudent[]>([]);
	searchQuery = $state('');
	selectedClassKey = $state<string | null>(null);
	selectedStudentIds = new SvelteSet<Id<'students'>>();

	classOptions = $derived<PickerClassOption[]>(deriveClassOptions(this.students));

	showClassFilters = $derived(this.classOptions.length >= 2);

	selectedClassOption = $derived(
		this.selectedClassKey
			? (this.classOptions.find((c) => c.key === this.selectedClassKey) ?? null)
			: null
	);

	matched = $derived(
		this.students.filter((s) => {
			if (this.selectedClassOption && extractClass(s)?.key !== this.selectedClassOption.key) {
				return false;
			}
			if (!this.searchQuery.trim()) return true;
			return (
				matchesMultiSearch(this.searchQuery, s.englishName) ||
				matchesMultiSearch(this.searchQuery, s.chineseName) ||
				matchesMultiSearch(this.searchQuery, s.studentId)
			);
		})
	);

	selectedStudents = $derived(this.students.filter((s) => this.selectedStudentIds.has(s._id)));

	hasActiveSearch = $derived(this.searchQuery.trim().length > 0);

	hasActiveClassFilter = $derived(this.selectedClassOption !== null);

	unselectedMatched = $derived(this.matched.filter((s) => !this.selectedStudentIds.has(s._id)));

	/**
	 * Only offer "Add all" when an active search or class filter narrows to
	 * multiple students with at least one unselected match — never on an
	 * unfiltered roster (where a stray or double click would select the whole
	 * school) or a 1-row match.
	 */
	canAddAllMatched = $derived(
		(this.hasActiveSearch || this.hasActiveClassFilter) &&
			this.matched.length > 1 &&
			this.unselectedMatched.length > 0
	);

	addAllLabel = $derived(
		this.selectedClassOption && !this.hasActiveSearch
			? `Add all ${this.matched.length} in ${this.selectedClassOption.label}`
			: `Add all ${this.matched.length} results`
	);

	constructor(initialSelected: Id<'students'>[] = []) {
		for (const id of initialSelected) this.selectedStudentIds.add(id);
	}

	setStudents(list: PickerStudent[]) {
		if (list === this.students) return;
		this.students.length = 0;
		this.students.push(...list);
		if (
			this.selectedClassKey !== null &&
			(!this.showClassFilters || this.selectedClassOption === null)
		) {
			this.selectedClassKey = null;
		}
	}

	selectClass(key: string | null) {
		if (key === null || this.selectedClassKey === key) {
			this.selectedClassKey = null;
		} else {
			this.selectedClassKey = key;
		}
	}

	/** Smart clear: wipe the search iff nothing unselected remains for the current query. */
	maybeClearSearch() {
		if (!this.searchQuery.trim()) return;
		const unselectedMatches = this.matched.some((s) => !this.selectedStudentIds.has(s._id));
		if (!unselectedMatches) {
			this.searchQuery = '';
		}
	}

	toggle(id: Id<'students'>) {
		if (this.selectedStudentIds.has(id)) {
			this.selectedStudentIds.delete(id);
		} else {
			this.selectedStudentIds.add(id);
		}
		this.maybeClearSearch();
	}

	addAll(ids: Id<'students'>[]) {
		for (const id of ids) this.selectedStudentIds.add(id);
		this.maybeClearSearch();
	}

	remove(id: Id<'students'>) {
		this.selectedStudentIds.delete(id);
	}

	clearAll() {
		this.selectedStudentIds.clear();
	}
}
