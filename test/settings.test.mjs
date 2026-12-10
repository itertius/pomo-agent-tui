import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIELDS, stepValue, formatValue, saveConfig } from '../src/settings.mjs';

const F = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

test('minute steps: 1 below 5, 5 above, snapping to grid', () => {
  assert.equal(stepValue(F.focusMin, 25, 1), 30);
  assert.equal(stepValue(F.focusMin, 25, -1), 20);
  assert.equal(stepValue(F.focusMin, 23, 1), 25);
  assert.equal(stepValue(F.focusMin, 23, -1), 20);
  assert.equal(stepValue(F.focusMin, 5, -1), 4);
  assert.equal(stepValue(F.focusMin, 4, 1), 5);
  assert.equal(stepValue(F.focusMin, 0.5, 1), 1);
  assert.equal(stepValue(F.focusMin, 1, -1), 1); // clamped at min
  assert.equal(stepValue(F.focusMin, 180, 1), 180); // clamped at max
  assert.equal(stepValue(F.shortMin, 5, 1), 6);
});

test('enum cycles both ways, bool toggles', () => {
  assert.equal(stepValue(F.musicSource, 'stream', 1), 'local');
  assert.equal(stepValue(F.musicSource, 'stream', -1), 'spotify');
  assert.equal(stepValue(F.musicSource, 'spotify', 1), 'stream');
  assert.equal(stepValue(F.notify, true, 1), false);
});

test('formatValue', () => {
  assert.equal(formatValue(F.focusMin, 25), '25 min');
  assert.equal(formatValue(F.focusMin, 0.5), '0.5 min');
  assert.equal(formatValue(F.longEvery, 4), '4 rounds');
  assert.equal(formatValue(F.autoStart, false), 'off');
});

test('saveConfig merges into existing file and creates dirs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomo-save-'));
  const file = path.join(dir, 'nested', 'config.json');
  saveConfig(file, { focusMin: 50 });
  saveConfig(file, { shortMin: 10 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { focusMin: 50, shortMin: 10 });
  fs.writeFileSync(file, '{broken');
  assert.throws(() => saveConfig(file, { focusMin: 1 }), /not valid JSON/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  fs.rmSync(dir, { recursive: true, force: true });
});
