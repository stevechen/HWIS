import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { api } from '$convex/_generated/api';
import type { Id } from '$convex/_generated/dataModel';
import { isPresetBookTag } from '$convex/shared/games/curriculum';
import type { ImportedQuestionInput } from '$convex/shared/games/import_export';
import { MAX_QUESTION_TIME_LIMIT_SEC } from '$convex/shared/games/types';
import { parseWholeNumberInRange } from './number-input';

export type LoadedSetDetail = FunctionReturnType<typeof api.games.sets.getSetWithQuestions>['set'];
export type LoadedQuestionDetail = FunctionReturnType<
	typeof api.games.sets.getSetWithQuestions
>['questions'][number];
export type SaveSetArgs = FunctionArgs<typeof api.games.sets.saveSetWithQuestions>;
export type SaveQuestionPayload = SaveSetArgs['questions'][number];

export type SetDraftMeta = {
	title: string;
	description: string;
	visibility: SaveSetArgs['visibility'];
	units: number[];
	tags: string[];
};

export type DraftQuestion = {
	localId: string;
	questionId?: Id<'game_questions'>;
	kind: SaveQuestionPayload['kind'];
	prompt: string;
	options: string[];
	correctIndices: number[];
	keepOptionOrder: boolean;
	modelAnswer: string;
	imageStorageId?: Id<'_storage'>;
	imageUrl?: string;
	timeLimitInput: string;
};

export function createDraftQuestion(
	kind: DraftQuestion['kind'],
	overrides: Partial<Omit<DraftQuestion, 'kind'>> & { localId: string }
): DraftQuestion {
	return {
		kind,
		localId: overrides.localId,
		questionId: overrides.questionId,
		prompt: overrides.prompt ?? '',
		options: [...(overrides.options ?? ['Option A', 'Option B', 'Option C'])],
		correctIndices: [...(overrides.correctIndices ?? [0])],
		keepOptionOrder: overrides.keepOptionOrder ?? false,
		modelAnswer: overrides.modelAnswer ?? '',
		imageStorageId: overrides.imageStorageId,
		imageUrl: overrides.imageUrl,
		timeLimitInput: overrides.timeLimitInput ?? ''
	};
}

export function questionToDraft(question: LoadedQuestionDetail): DraftQuestion {
	return createDraftQuestion(question.kind, {
		localId: question._id,
		questionId: question._id,
		prompt: question.prompt,
		options: question.options && question.options.length > 0 ? question.options : undefined,
		correctIndices:
			question.correctIndices && question.correctIndices.length > 0
				? question.correctIndices
				: undefined,
		keepOptionOrder: Boolean(question.keepOptionOrder),
		modelAnswer: question.modelAnswer ?? '',
		imageStorageId: question.imageStorageId,
		imageUrl: question.imageUrl,
		timeLimitInput: question.timeLimitSec !== undefined ? String(question.timeLimitSec) : ''
	});
}

export function importedToDraft(question: ImportedQuestionInput, localId: string): DraftQuestion {
	const timeLimitInput = question.timeLimitSec !== undefined ? String(question.timeLimitSec) : '';
	if (question.kind === 'multiple_choice') {
		return createDraftQuestion('multiple_choice', {
			localId,
			prompt: question.prompt,
			options: question.options,
			correctIndices: question.correctIndices,
			keepOptionOrder: Boolean(question.keepOptionOrder),
			modelAnswer: '',
			timeLimitInput
		});
	}
	return createDraftQuestion('open_prompt', {
		localId,
		prompt: question.prompt,
		modelAnswer: question.modelAnswer,
		timeLimitInput
	});
}

export function parseQuestionTimeLimit(
	input: string
): { ok: true; value: number | undefined } | { ok: false; message: string } {
	const cleaned = input.trim();
	if (cleaned === '') return { ok: true, value: undefined };
	const parsed = parseWholeNumberInRange(cleaned, 0, MAX_QUESTION_TIME_LIMIT_SEC);
	if (!parsed.ok) {
		return {
			ok: false,
			message: `Countdown must be a whole number from 0 to ${MAX_QUESTION_TIME_LIMIT_SEC} seconds (0 = Off).`
		};
	}
	return { ok: true, value: parsed.value };
}

export function serializeDraftSnapshot(
	meta: SetDraftMeta,
	questions: readonly DraftQuestion[]
): string {
	return JSON.stringify({
		title: meta.title,
		description: meta.description,
		visibility: meta.visibility,
		units: [...meta.units],
		tags: [...meta.tags],
		questions: questions.map((question) => ({
			questionId: question.questionId ?? null,
			kind: question.kind,
			prompt: question.prompt,
			options: [...question.options],
			correctIndices: [...question.correctIndices],
			keepOptionOrder: question.keepOptionOrder,
			modelAnswer: question.modelAnswer,
			imageStorageId: question.imageStorageId ?? null,
			timeLimitInput: question.timeLimitInput.trim()
		}))
	});
}

export function validateDraftQuestion(draft: DraftQuestion): string | null {
	if (draft.prompt.trim().length === 0) return 'Question prompt is required.';
	const timeCheck = parseQuestionTimeLimit(draft.timeLimitInput);
	if (!timeCheck.ok) return timeCheck.message;
	if (draft.kind === 'multiple_choice') {
		if (draft.options.length < 2 || draft.options.length > 4) {
			return 'Multiple choice questions need 2–4 options.';
		}
		for (let i = 0; i < draft.options.length; i += 1) {
			if (draft.options[i].trim().length === 0) return `Option ${i + 1} cannot be empty.`;
		}
		const validCorrect = draft.correctIndices.filter(
			(idx) => Number.isInteger(idx) && idx >= 0 && idx < draft.options.length
		);
		if (validCorrect.length === 0) return 'Select at least one correct answer.';
	} else if (draft.modelAnswer.trim().length === 0) {
		return 'Model answer is required for open prompt questions.';
	}
	return null;
}

export function validateDraftSet(
	meta: SetDraftMeta,
	questions: readonly DraftQuestion[]
): { formError: string; questionErrors: Record<string, string> } {
	const questionErrors: Record<string, string> = {};
	let formError = '';
	if (meta.title.trim().length === 0) {
		formError = 'Question set title is required.';
	} else if (meta.tags.filter((tag) => isPresetBookTag(tag)).length > 1) {
		formError = 'A question set can have at most one book tag.';
	}

	for (const draft of questions) {
		const error = validateDraftQuestion(draft);
		if (error) questionErrors[draft.localId] = error;
	}

	if (!formError && Object.keys(questionErrors).length > 0) {
		const firstIndex = questions.findIndex((draft) => questionErrors[draft.localId]);
		const firstMessage =
			firstIndex >= 0 ? questionErrors[questions[firstIndex]?.localId ?? ''] : undefined;
		formError = `Please fix the highlighted question errors${
			firstMessage ? ` (Question ${firstIndex + 1}: ${firstMessage})` : ''
		}.`;
	}

	return { formError, questionErrors };
}

export function buildSaveQuestionPayload(draft: DraftQuestion): SaveQuestionPayload {
	const timeCheck = parseQuestionTimeLimit(draft.timeLimitInput);
	const timeLimitSec = timeCheck.ok ? timeCheck.value : undefined;
	const base = {
		...(draft.questionId !== undefined ? { questionId: draft.questionId } : {}),
		kind: draft.kind,
		prompt: draft.prompt.trim(),
		...(draft.imageStorageId !== undefined ? { imageStorageId: draft.imageStorageId } : {}),
		...(timeLimitSec !== undefined ? { timeLimitSec } : {})
	};
	if (draft.kind === 'multiple_choice') {
		return {
			...base,
			options: draft.options.map((option) => option.trim()),
			correctIndices: [...new Set(draft.correctIndices)].sort((a, b) => a - b),
			keepOptionOrder: draft.keepOptionOrder
		};
	}
	return {
		...base,
		modelAnswer: draft.modelAnswer.trim()
	};
}

export function downloadSetJson(title: string, payload: unknown): void {
	const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	const slug = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	link.href = url;
	link.download = `${slug || 'question-set'}.json`;
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
