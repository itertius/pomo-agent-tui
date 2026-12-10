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

// ---------- responsive ----------
function many(n) {
  return Array.from({ length: n }, (_, i) =>
    session(`s${i}`, `proj-${i}`, `Task ${i}`, [{ kind: 'prompt', text: 'go' }, { kind: 'tool', id: `t${i}`, label: 'Bash', detail: 'ls' }]),
  );
}

test('every size renders exact dimensions (sessions 0/3/12, settings on/off)', async () => {
  const { DEFAULTS } = await import('../src/config.mjs');
  const settings = { index: 8, values: { ...DEFAULTS }, message: 'saved', error: false };
  const sizes = [];
  for (const cols of [20, 30, 45, 60, 83, 84, 100, 140, 220]) for (const rows of [6, 8, 10, 14, 20, 30, 45, 60]) sizes.push([cols, rows]);
  for (const sessions of [[], many(3), many(12)]) {
    for (const st of [null, settings]) {
      for (const [cols, rows] of sizes) {
        const lines = render(view({ sessions, selectedId: sessions.at(-1)?.id ?? null, settings: st }), cols, rows);
        assert.equal(lines.length, rows, `${cols}x${rows}`);
        lines.forEach((l, i) => assert.equal(strWidth(stripAnsi(l)), cols, `${cols}x${rows} line ${i}`));
      }
    }
  }
});

test('selected session stays visible when the list scrolls', () => {
  const sessions = many(12);
  for (const [cols, rows] of [[120, 20], [60, 20], [45, 14]]) {
    const text = render(view({ sessions, selectedId: 's11' }), cols, rows).map(stripAnsi).join('\n');
    assert.match(text, /▸● proj-11/, `${cols}x${rows}`);
    assert.match(text, /more · ↑↓ to scroll/, `${cols}x${rows}`);
  }
});

test('selected setting stays visible in a short settings panel', async () => {
  const { DEFAULTS } = await import('../src/config.mjs');
  const text = render(view({ settings: { index: 8, values: { ...DEFAULTS }, message: '' } }), 60, 14).map(stripAnsi).join('\n');
  assert.match(text, /▸ Notifications/);
});

test('footer drops low-priority keys instead of cutting text', () => {
  for (const cols of [20, 45, 70, 200]) {
    const f = stripAnsi(render(view(), cols, 20).at(-1));
    assert.ok(!f.includes('…'), `${cols}: ${f}`);
    if (cols >= 45) assert.match(f, /space start\/pause · c settings · q quit/);
  }
});

test('panels degrade instead of disappearing', () => {
  const short = render(view(), 100, 14).map(stripAnsi).join('\n');
  assert.match(short, /MUSIC/);
  const tiny = render(view(), 45, 14).map(stripAnsi).join('\n');
  assert.match(tiny, /FOCUS 2\/4\s+18:42/);
  assert.match(tiny, /MUSIC/);
  assert.match(tiny, /AGENTS/);
  const huge = render(view(), 200, 50).map(stripAnsi).join('\n');
  assert.match(huge, /┏━━━┓/, '2x clock on big terminals');
});

test('tiny terminals get a minimal view that never overflows', () => {
  for (const [cols, rows] of [[1, 1], [10, 3], [19, 10], [40, 5]]) {
    const lines = render(view(), cols, rows);
    assert.equal(lines.length, rows);
    lines.forEach((l) => assert.equal(strWidth(stripAnsi(l)), cols, `${cols}x${rows}`));
  }
  assert.match(stripAnsi(render(view(), 19, 4)[0]), /18:42 ▶/);
});
