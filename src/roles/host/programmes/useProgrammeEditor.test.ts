// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blankProgramme, type Programme } from '../../../engine/programme';
import { loadDraft } from './draft';
import { useProgrammeEditor } from './useProgrammeEditor';

const MONDAY = '2026-12-21T00:00:00+00:00';
const TUESDAY = '2026-12-22T00:00:00+00:00';
const saved = blankProgramme('Quiz');

beforeEach(() => {
	localStorage.clear();
});
afterEach(cleanup);

/** Opens the editor; `close` is the tab going away. */
function open(at = MONDAY, programme: Programme = saved) {
	const { result, unmount } = renderHook(() => useProgrammeEditor('p1', programme, at));
	return { editor: () => result.current, close: unmount };
}

describe('unsaved changes', () => {
	it('are there when the programme is opened again, and can be undone', () => {
		const first = open();
		act(() => {
			first.editor().change({ name: 'Better quiz' });
		});
		expect(first.editor().dirty).toBe(true);
		first.close();

		const second = open();
		expect(second.editor().recovered).toBe('restored');
		expect(second.editor().programme.name).toBe('Better quiz');
		act(() => {
			second.editor().undo();
		});
		expect(second.editor().programme.name).toBe('Quiz');
		expect(second.editor().dirty).toBe(false);
		second.close();
		expect(loadDraft('p1')).toBeNull();
	});

	it('are forgotten once saved', () => {
		const first = open();
		act(() => {
			first.editor().change({ name: 'Better quiz' });
		});
		act(() => {
			first.editor().markSaved(first.editor().programme, TUESDAY);
		});
		expect(first.editor().dirty).toBe(false);
		first.close();
		expect(open(TUESDAY).editor().recovered).toBe('none');
	});

	it("don't replace a version saved since without asking", () => {
		const first = open();
		act(() => {
			first.editor().change({ name: 'From my phone' });
		});
		first.close();

		const newer = { ...saved, name: 'From my laptop' };
		const second = open(TUESDAY, newer);
		expect(second.editor().programme.name).toBe('From my laptop');
		// Closing without answering keeps them.
		second.close();

		const third = open(TUESDAY, newer);
		act(() => {
			third.editor().settleRecovered(true);
		});
		expect(third.editor().programme.name).toBe('From my phone');
		act(() => {
			third.editor().undo();
		});
		expect(third.editor().programme.name).toBe('From my laptop');
	});
});
