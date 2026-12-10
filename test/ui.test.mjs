import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, strWidth, stripAnsi, truncate, bigClock, renderSegs, ago } from '../src/ui.mjs';
import { createSession, applyEvent } from '../src/transcript.mjs';

const NOW = Date.parse('2026-01-01T10:00:30Z');

function session(id, project, title, events) {
  const s = createSession(id, null);
  applyEvent(s, { kind: 'meta', cwd: `/demo/${project}`, ts: NOW });
  applyEvent(s, { kind: 'title', title, ts: NOW });
  for (const e of events) applyEvent(s, { ts: NOW - 5000, sidechain: false, ...e });
  return s;
}

function view(overrides = {}) {
  const busy = session('a', 'web-app', 'Add login page with a very long descriptive title that must be cut', [
    { kind: 'prompt', text: 'add login' },
    { kind: 'tool', id: 't1', label: 'Bash', detail: 'npm test -- --watch=false' },
  ]);
  const done = session('b', 'ไทย-项目', 'ทดสอบ 中文标题', [{ kind: 'prompt', text: 'hi' }, { kind: 'turnDone' }]);
  return {
    now: NOW,
    timer: {
      phase: 'focus', label: 'FOCUS', round: 2, longEvery: 4, completedFocus: 1, running: true,
      remainingMs: 18 * 60_000 + 42_000, totalMs: 25 * 60_000, progress: 0.25,
    },
    music: { source: 'stream', playing: true, track: 'lofi radio', volume: 60, message: '' },
    musicMode: 'focus-only',
    sessions: [busy, done],
    selectedId: 'a',
    toolsThisPomo: 7,
    windowMin: 30,
    ...overrides,
  };
}

for (const [cols, rows] of [[60, 30], [100, 30], [140, 40], [90, 20], [40, 12]]) {
  test(`render fits exactly ${cols}x${rows}`, () => {
    const lines = render(view(), cols, rows);
    assert.equal(lines.length, rows);
    lines.forEach((l, i) => assert.equal(strWidth(stripAnsi(l)), cols, `line ${i}: ${stripAnsi(l)}`));
  });
}

test('render shows timer, agent tool and lofi', () => {
  const text = render(view(), 120, 30).map(stripAnsi).join('\n');
  assert.match(text, /FOCUS/);
  assert.match(text, /round 2\/4/);
  assert.match(text, /web-app/);
  assert.match(text, /Bash npm test/);
  assert.match(text, /waiting for you/);
  assert.match(text, /lofi radio/);
  assert.match(text, /agent tools\s+7/);
});

test('empty sessions message', () => {
  const text = render(view({ sessions: [], selectedId: null }), 120, 30).map(stripAnsi).join('\n');
  assert.match(text, /no Claude Code activity in the last 30m/);
});

test('width helpers', () => {
  assert.equal(strWidth('abc'), 3);
  assert.equal(strWidth('中文'), 4);
  assert.equal(strWidth('ที่'), 1); // base + 2 combining marks
  assert.equal(truncate('hello world', 6), 'hello…');
  assert.equal(strWidth(truncate('中文中文中文', 5)), 5);
  assert.equal(strWidth(stripAnsi(renderSegs([['ab', 'red'], ['cdef', 'blue']], 4))), 4);
});

test('bigClock is 3 rows of equal width', () => {
  const rows = bigClock('18:42');
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map(strWidth)).size, 1);
});

test('ago formatting', () => {
  assert.equal(ago(5000), '5s');
  assert.equal(ago(5 * 60_000), '5m');
  assert.equal(ago(125 * 60_000), '2h05');
});

test('settings panel replaces agents and fits every size', async () => {
  const { DEFAULTS } = await import('../src/config.mjs');
  const settings = { index: 1, values: { ...DEFAULTS }, message: 'saved: Short break 5 min', error: false };
  for (const [cols, rows] of [[60, 30], [100, 30], [140, 40], [40, 12]]) {
    const lines = render(view({ settings }), cols, rows);
    assert.equal(lines.length, rows);
    lines.forEach((l, i) => assert.equal(strWidth(stripAnsi(l)), cols, `${cols}x${rows} line ${i}`));
  }
  const text = render(view({ settings }), 120, 30).map(stripAnsi).join('\n');
  assert.match(text, /SETTINGS/);
  assert.match(text, /▸ Short break\s+◂ 5 min ▸/);
  assert.match(text, /Focus\s+25 min/);
  assert.match(text, /Music source\s+stream/);
  assert.match(text, /saved: Short break 5 min/);
  assert.doesNotMatch(text, /AGENTS/);
});
