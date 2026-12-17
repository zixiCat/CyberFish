import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Stop cancels once, preserves edits and ignores late events from the closed stream', () => {
  const streams = [], pending = {}, state = { text: 'wrong' };
  class SSE extends EventTarget {
    static CLOSED = 2;
    stream() { streams.push(this); }
    close() { this.readyState = SSE.CLOSED; this.dispatchEvent(new Event('readystatechange')); }
  }
  const render = runInNewContext(readFileSync(new URL('../client/learning.js', import.meta.url), 'utf8') + '\nLearning', {
    SSE, React: { useRef: () => pending, useEffect() {} },
    useCapabilities: () => ({ learning: true }), useSetState: () => [state, patch => Object.assign(state, patch)],
    Button: 'button', BookIcon: 'icon', SubmitTextArea: 'textarea', document: { getElementById: () => null },
    h: (type, props, ...children) => ({ type, props, children }),
  });
  const form = () => render({}).children[0];
  const submit = () => form().props.onSubmit({ preventDefault() {} });
  submit();
  state.text = 'correct';
  const stop = form().children.at(-1).children.at(-1);
  assert.equal(stop.children[0], 'Stop');
  assert.equal(stop.props['aria-keyshortcuts'], 'Escape');
  let prevented = false;
  stop.props.onClick({ preventDefault() { prevented = true; } });
  assert(prevented);
  assert.equal(streams[0].readyState, SSE.CLOSED);
  assert.equal(state.text, 'correct');
  assert.equal(state.busy, false);
  submit();
  streams[0].dispatchEvent(new Event('error'));
  streams[0].dispatchEvent(new MessageEvent('entry', { data: '{"entry":{"status":"error"}}' }));
  assert.equal(pending.current, streams[1]);
  assert.equal(state.input, 'correct');
  assert.equal(state.error, '');
  assert.equal(state.busy, true);
});
