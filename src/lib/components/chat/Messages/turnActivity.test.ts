import { describe, expect, it } from 'vitest';
import type { OutputItem } from './structuredOutput';
import { splitTurnActivity } from './turnActivity';

const message = (text: string): OutputItem => ({
	type: 'message',
	content: [{ type: 'output_text', text }]
});

const call = (name = 'search', id = 'call-1'): OutputItem => ({
	type: 'function_call',
	name,
	call_id: id,
	status: 'completed'
});

describe('splitTurnActivity', () => {
	it('groups interleaved progress and tool calls while leaving the final text outside', () => {
		const progress = message('Checking the data');
		const firstCall = call('search', 'call-1');
		const firstResult: OutputItem = { type: 'function_call_output', call_id: 'call-1' };
		const secondProgress = message('Updating the result');
		const secondCall = call('update', 'call-2');
		const secondResult: OutputItem = { type: 'function_call_output', call_id: 'call-2' };
		const answer = message('The work is complete.');

		const split = splitTurnActivity(
			[progress, firstCall, firstResult, secondProgress, secondCall, secondResult, answer],
			true
		);

		expect(split).toEqual({
			activity: [progress, firstCall, firstResult, secondProgress, secondCall, secondResult],
			answer: [answer],
			stepCount: 2
		});
	});

	it('keeps streamed output in an expanded activity section until completion', () => {
		const progress = message('Searching');
		const tool = call();

		expect(splitTurnActivity([progress, tool], false)).toEqual({
			activity: [progress, tool],
			answer: [],
			stepCount: 1
		});
	});

	it('does not split when there is no independent trailing answer', () => {
		expect(splitTurnActivity([message('Checking'), call()], true)).toBeNull();
		expect(splitTurnActivity([message('Checking'), call(), message('')], true)).toBeNull();
	});

	it('keeps pending approval tools in the original layout', () => {
		const pendingCall = { ...call('update'), status: 'requires_approval' };
		expect(splitTurnActivity([message('Update'), pendingCall, message('Ready')], true)).toBeNull();
	});

	it('keeps pending non-function tools in the original layout', () => {
		const pendingComputerCall: OutputItem = {
			type: 'computer_call',
			status: 'requires_approval'
		};
		expect(splitTurnActivity([message('Action needed'), pendingComputerCall, message('Ready')], true)).toBeNull();
	});

	it('keeps a pending ask-user interaction in the original layout', () => {
		const askUser = { ...call('ask_user'), status: 'pending' };
		expect(splitTurnActivity([message('Need confirmation'), askUser, message('Please respond')], true)).toBeNull();
	});

	it.each([
		['generated images', { type: 'image_generation_call', result: 'data:image/png;base64,abc' }],
		['display-file tools', { ...call('display_file'), tool_id: 'builtin:display_file' }],
		['visualization tools', { ...call('render_visualization'), tool_id: 'builtin:render_visualization' }],
		['file output parts', { type: 'function_call_output', output: [{ type: 'output_file', file_id: 'file-1' }] }]
	] as Array<[string, OutputItem]>)('does not collapse %s', (_label, item) => {
		expect(splitTurnActivity([message('Working'), item, message('Answer')], true)).toBeNull();
	});

	it('does not collapse responses with message-level attachments or embeds', () => {
		const output = [message('Working'), call(), message('Answer')];
		expect(splitTurnActivity(output, true, { hasExternalContent: true })).toBeNull();
	});
});
