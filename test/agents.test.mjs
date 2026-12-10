import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWatcher } from '../src/agents.mjs';

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pomo-agents-'));
}

const iso = (ms) => new Date(ms).toISOString();

test('watcher tails main + subagent transcripts and fires turnDone once', () => {
  const root = tmpRoot();
  const proj = path.join(root, '-demo-proj');
  fs.mkdirSync(path.join(proj, 'sess1', 'subagents'), { recursive: true });
  const main = path.join(proj, 'sess1.jsonl');
  const sub = path.join(proj, 'sess1', 'subagents', 'agent-a1.jsonl');
  const now = Date.now();

  fs.writeFileSync(
    main,
    JSON.stringify({ type: 'user', cwd: '/demo/proj', timestamp: iso(now - 5000), message: { content: 'hello' } }) + '\n',
  );
  const done = [];
  const w = createWatcher({ root, activeWindowMin: 30, onTurnDone: (s) => done.push(s.id) });
  w.poll(now);
  let [s] = w.sessions(now);
  assert.equal(s.id, 'sess1');
  assert.equal(s.project, 'proj');
  assert.equal(s.status, 'thinking');

  // subagent tool use, written in two chunks (partial line)
  const subLine = JSON.stringify({
    type: 'assistant', timestamp: iso(now - 1000),
    message: { content: [{ type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: 'foo' } }] },
  });
  fs.writeFileSync(sub, subLine.slice(0, 20));
  w.poll(now);
  assert.equal(w.sessions(now)[0].toolCount, 0);
  fs.appendFileSync(sub, subLine.slice(20) + '\n');
  w.poll(now);
  s = w.sessions(now)[0];
  assert.equal(s.toolCount, 1);
  assert.equal(s.feed.at(-1).side, true);

  fs.appendFileSync(main, JSON.stringify({ type: 'system', subtype: 'turn_duration', durationMs: 4000, timestamp: iso(now) }) + '\n');
  w.poll(now);
  w.poll(now);
  assert.deepEqual(done, ['sess1']);
  assert.equal(w.sessions(now)[0].status, 'waiting');

  fs.rmSync(root, { recursive: true, force: true });
});

test('old transcripts outside window are ignored', () => {
  const root = tmpRoot();
  const proj = path.join(root, '-old');
  fs.mkdirSync(proj);
  const f = path.join(proj, 'old.jsonl');
  fs.writeFileSync(f, JSON.stringify({ type: 'user', timestamp: iso(0), message: { content: 'x' } }) + '\n');
  const past = new Date(Date.now() - 3 * 3600_000);
  fs.utimesSync(f, past, past);
  const w = createWatcher({ root, activeWindowMin: 30 });
  w.poll();
  assert.equal(w.sessions().length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});
