import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTimer, formatClock } from '../src/timer.mjs';

const cfg = { focusMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoStart: false };
const MIN = 60_000;

test('starts paused in focus with full duration', () => {
  const t = createTimer(cfg, 0);
  const s = t.state();
  assert.equal(s.phase, 'focus');
  assert.equal(s.running, false);
  assert.equal(s.remainingMs, 25 * MIN);
  assert.equal(s.round, 1);
});

test('does not count down while paused', () => {
  const t = createTimer(cfg, 0);
  assert.equal(t.tick(10 * MIN).remainingMs, 25 * MIN);
});

test('counts down by wall-clock delta and pause/resume is accurate', () => {
  const t = createTimer(cfg, 0);
  t.start(0);
  t.tick(1000);
  t.pause(5 * MIN);
  assert.equal(t.state().remainingMs, 20 * MIN);
  t.tick(9 * MIN); // paused gap ignored
  t.start(10 * MIN);
  assert.equal(t.tick(11 * MIN).remainingMs, 19 * MIN);
});

test('focus -> short -> focus ... -> long after 4 focus rounds', () => {
  const t = createTimer(cfg, 0);
  const seen = [];
  t.onPhaseEnd((e) => seen.push(`${e.from}>${e.to}`));
  let now = 0;
  for (let i = 0; i < 8; i++) {
    t.start(now);
    now += 60 * MIN;
    t.tick(now);
  }
  assert.deepEqual(seen, [
    'focus>short', 'short>focus',
    'focus>short', 'short>focus',
    'focus>short', 'short>focus',
    'focus>long', 'long>focus',
  ]);
  assert.equal(t.state().completedFocus, 4);
  assert.equal(t.state().round, 1);
});

test('round increments after each break', () => {
  const t = createTimer(cfg, 0);
  t.skip(0); // focus -> short
  assert.equal(t.state().round, 1);
  t.skip(0); // short -> focus
  assert.equal(t.state().round, 2);
});

test('does not auto start next phase unless autoStart', () => {
  const t = createTimer(cfg, 0);
  t.start(0);
  t.tick(26 * MIN);
  assert.equal(t.state().phase, 'short');
  assert.equal(t.state().running, false);

  const a = createTimer({ ...cfg, autoStart: true }, 0);
  a.start(0);
  a.tick(26 * MIN);
  assert.equal(a.state().running, true);
});

test('reset restores phase duration and pauses', () => {
  const t = createTimer(cfg, 0);
  t.start(0);
  t.tick(3 * MIN);
  t.reset(3 * MIN);
  const s = t.state();
  assert.equal(s.running, false);
  assert.equal(s.remainingMs, 25 * MIN);
});

test('progress goes 0..1', () => {
  const t = createTimer(cfg, 0);
  assert.equal(t.state().progress, 0);
  t.start(0);
  assert.equal(t.tick(12.5 * MIN).progress, 0.5);
});

test('formatClock', () => {
  assert.equal(formatClock(25 * MIN), '25:00');
  assert.equal(formatClock(61_000), '01:01');
  assert.equal(formatClock(500), '00:01');
  assert.equal(formatClock(0), '00:00');
});

test('retime keeps elapsed time when durations change', () => {
  const c = { ...cfg };
  const t = createTimer(c, 0);
  t.start(0);
  t.tick(15 * MIN);
  const old = t.state().totalMs;
  c.focusMin = 20;
  t.retime(old, 15 * MIN);
  assert.equal(t.state().remainingMs, 5 * MIN);
  assert.equal(t.state().totalMs, 20 * MIN);
});

test('retime on a fresh paused phase uses the full new length', () => {
  const c = { ...cfg };
  const t = createTimer(c, 0);
  const old = t.state().totalMs;
  c.focusMin = 50;
  t.retime(old, 0);
  assert.equal(t.state().remainingMs, 50 * MIN);
});

test('retime shorter than elapsed ends the running phase', () => {
  const c = { ...cfg };
  const t = createTimer(c, 0);
  const ends = [];
  t.onPhaseEnd((e) => ends.push(e.to));
  t.start(0);
  t.tick(10 * MIN);
  const old = t.state().totalMs;
  c.focusMin = 5;
  t.retime(old, 10 * MIN);
  assert.deepEqual(ends, ['short']);
});
