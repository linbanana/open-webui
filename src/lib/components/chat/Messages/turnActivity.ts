import { getOutputText, type OutputItem } from './structuredOutput';

export type TurnActivitySplit = {
	activity: OutputItem[];
	answer: OutputItem[];
	stepCount: number;
};

type SplitTurnActivityOptions = {
	/** Prevent collapsing message-level attachments and embeds rendered outside `output`. */
	hasExternalContent?: boolean;
};

const ACTIVITY_TYPES = new Set([
	'reasoning',
	'function_call',
	'function_call_output',
	'open_webui:code_interpreter',
	'web_search_call',
	'file_search_call',
	'computer_call'
]);

const MEDIA_PART_TYPES = new Set([
	'image',
	'image_url',
	'input_image',
	'output_image',
	'file',
	'input_file',
	'output_file',
	'display_file',
	'audio',
	'video'
]);

const PENDING_STATUSES = new Set(['pending', 'queued', 'requires_approval']);

const hasValue = (value: unknown) => {
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'string') return value.trim().length > 0;
	if (value && typeof value === 'object') return Object.keys(value).length > 0;
	return false;
};

const hasMediaParts = (item: OutputItem) => {
	for (const key of ['content', 'output', 'summary']) {
		const parts = item[key];
		if (!Array.isArray(parts)) continue;

		for (const part of parts) {
			if (!part || typeof part !== 'object') continue;
			const typedPart = part as Record<string, unknown>;
			const type = typeof typedPart.type === 'string' ? typedPart.type.toLowerCase() : '';

			if (
				MEDIA_PART_TYPES.has(type) ||
				hasValue(typedPart.file_id) ||
				hasValue(typedPart.file_url) ||
				hasValue(typedPart.image_url)
			) {
				return true;
			}
		}
	}

	return false;
};

const isDisplayFile = (item: OutputItem) =>
	[item.name, item.tool_id, item.tool_type]
		.filter((value): value is string => typeof value === 'string')
		.some((value) => /display[_ -]?file/i.test(value));

const isVisualization = (item: OutputItem) =>
	item.type === 'image_generation_call' ||
	item.type === 'visualization' ||
	[item.name, item.tool_id]
		.filter((value): value is string => typeof value === 'string')
		.some((value) => /render[_ -]?visualization/i.test(value));

const isPendingInteraction = (item: OutputItem) =>
	PENDING_STATUSES.has(item.status ?? '') ||
	(item.type === 'function_call' &&
		item.name === 'ask_user' &&
		['pending', 'in_progress'].includes(item.status ?? ''));

const hasUnsafeContent = (item: OutputItem) =>
	hasValue(item.files) ||
	hasValue(item.embeds) ||
	hasMediaParts(item) ||
	isDisplayFile(item) ||
	isVisualization(item) ||
	isPendingInteraction(item);

/**
 * Split a completed structured response only when a separate trailing text item
 * can serve as the answer. While streaming, keep all content in the open
 * activity section. Unsafe or unknown output types retain the original layout.
 */
export function splitTurnActivity(
	output: OutputItem[] = [],
	done: boolean,
	options: SplitTurnActivityOptions = {}
): TurnActivitySplit | null {
	if (!Array.isArray(output) || output.length === 0 || options.hasExternalContent) return null;

	for (const item of output) {
		if (!item || typeof item !== 'object' || !item.type) return null;
		if (hasUnsafeContent(item)) return null;
		if (item.type !== 'message' && !ACTIVITY_TYPES.has(item.type)) return null;
	}

	let lastActivityIndex = -1;
	output.forEach((item, index) => {
		if (item.type !== 'message') lastActivityIndex = index;
	});
	if (lastActivityIndex < 0) return null;

	if (!done) {
		return {
			activity: output,
			answer: [],
			stepCount: output.filter((item) => item.type !== 'message' && item.type !== 'function_call_output').length
		};
	}

	const answer = output.slice(lastActivityIndex + 1);
	if (!answer.length || !getOutputText(answer).trim()) return null;

	const activity = output.slice(0, lastActivityIndex + 1);
	return {
		activity,
		answer,
		stepCount: activity.filter((item) => item.type !== 'message' && item.type !== 'function_call_output').length
	};
}
