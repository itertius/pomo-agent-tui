import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLine,
  createSession,
  applyEvent,
  displayStatus,
  summarizeTool,
  toolsSince,
} from '../src/transcript.mjs';

// Synthetic lines shaped like Claude Code transcript entries. No real data.
const T = (s) => `2026-01-01T10:00:${String(s).padStart(2, '0')}.000Z`;
const L = {
  title: JSON.stringify({ type: 'ai-title', aiTitle: 'Build demo app', sessionId: 's1' }),
  prompt: JSON.stringify({
    type: 'user', cwd: '/home/demo/my-project', sessionId: 's1', timestamp: T(1),
    message: { role: 'user', content: 'add a login page' },
  }),
  noise: JSON.stringify({
    type: 'user', timestamp: T(1),
    message: { role: 'user', content: '<command-name>/clear</command-name>' },
  }),
  tool: JSON.stringify({
    type: 'assistant', timestamp: T(2),
    message: {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm   test' } },
      ],
    },
  }),
  result: JSON.stringify({
    type: 'user', timestamp: T(5),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok' }] },
  }),
  text: JSON.stringify({
    type: 'assistant', timestamp: T(6),
    message: { role: 'assistant', content: [{ type: 'text', text: 'All tests\npass.' }] },
  }),
  done: JSON.stringify({ type: 'system', subtype: 'turn_duration', durationMs: 7000, timestamp: T(7) }),
  side: JSON.stringify({
    type: 'assistant', isSidechain: true, timestamp: T(3),
    message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Read', input: { file_path: '/x/y/app.js' } }] },
  }),
};

function run(lines) {
  const s = createSession('s1', 'f');
  for (const l of lines) for (const e of parseLine(l)) applyEvent(s, e);
  return s;
}

test('parseLine ignores junk', () => {
  assert.deepEqual(parseLine('not json'), []);
  assert.deepEqual(parseLine('{"type":"data-flow-records"}'), []);
});

test('title, project, prompt', () => {
  const s = run([L.title, L.prompt]);
  assert.equal(s.title, 'Build demo app');
  assert.equal(s.project, 'my-project');
  assert.equal(s.status, 'thinking');
  assert.equal(s.feed.at(-1).text, 'add a login page');
});

test('command/system noise is not a prompt', () => {
  const s = run([L.noise]);
  assert.equal(s.feed.length, 0);
});

test('tool use -> tool status, result -> thinking, turn_duration -> waiting', () => {
  let s = run([L.prompt, L.tool]);
  assert.equal(s.status, 'tool');
  assert.deepEqual(
    { label: s.currentTool.label, detail: s.currentTool.detail },
    { label: 'Bash', detail: 'npm test' },
  );
  assert.equal(s.toolCount, 1);

  s = run([L.prompt, L.tool, L.result]);
  assert.equal(s.status, 'thinking');
  assert.equal(s.currentTool, null);

  s = run([L.prompt, L.tool, L.result, L.text, L.done]);
  assert.equal(s.status, 'waiting');
  assert.equal(s.feed.at(-2).text, 'All tests pass.');
  assert.equal(s.feed.at(-1).text, 'turn done (7s)');
});

test('sidechain tools are tagged and counted', () => {
  const s = run([L.prompt, L.side]);
  const last = s.feed.at(-1);
  assert.equal(last.side, true);
  assert.equal(last.text, 'app.js');
  assert.equal(s.toolCount, 1);
});

test('background subagent after turn end keeps session waiting', () => {
  const s = run([L.prompt, L.done]);
  const waitedAt = s.waitingSince;
  const late = JSON.stringify({
    type: 'assistant', isSidechain: true, timestamp: T(9),
    message: { content: [{ type: 'tool_use', id: 'tu9', name: 'Grep', input: { pattern: 'x' } }] },
  });
  for (const e of parseLine(late)) applyEvent(s, e);
  assert.equal(s.status, 'waiting');
  assert.equal(s.waitingSince, waitedAt);
  assert.equal(s.subagentActiveAt, Date.parse(T(9)));
  assert.equal(s.toolCount, 1);
  assert.equal(s.feed.at(-1).side, true);
});

test('summarizeTool variants', () => {
  assert.deepEqual(summarizeTool('Edit', { file_path: '/a/b/c.ts' }), { label: 'Edit', detail: 'c.ts' });
  assert.deepEqual(summarizeTool('Bash', { command: 'ls', description: 'List files' }), {
    label: 'Bash', detail: 'List files',
  });
  assert.deepEqual(summarizeTool('WebFetch', { url: 'https://example.com/x' }), {
    label: 'WebFetch', detail: 'example.com',
  });
  assert.equal(summarizeTool('mcp__srv__do_thing', { q: 'hi' }).label, 'srv:do_thing');
});

test('displayStatus marks stale sessions idle, keeps waiting', () => {
  const s = run([L.prompt, L.tool]);
  const t0 = Date.parse(T(2));
  assert.equal(displayStatus(s, t0 + 1000), 'tool');
  assert.equal(displayStatus(s, t0 + 60 * 60_000), 'idle');
  const w = run([L.prompt, L.done]);
  assert.equal(displayStatus(w, t0 + 60 * 60_000), 'waiting');
});

test('toolsSince counts tool calls after a time', () => {
  const s = run([L.prompt, L.tool, L.side]);
  assert.equal(toolsSince(s, Date.parse(T(0))), 2);
  assert.equal(toolsSince(s, Date.parse(T(3))), 1);
  assert.equal(toolsSince(s, null), 0);
});
