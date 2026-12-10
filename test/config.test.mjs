import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, parseArgs, DEFAULTS } from '../src/config.mjs';

const missing = path.join(os.tmpdir(), 'pomo-agent-no-such-config.json');

test('defaults when no file and no flags', () => {
  const { cfg, help } = loadConfig([], missing);
  assert.equal(help, false);
  assert.deepEqual(cfg, { ...DEFAULTS });
});

test('flags override file, file overrides defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomo-cfg-'));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ focusMin: 50, volume: 30 }));
  const { cfg } = loadConfig(['--focus', '45', '--local', '--no-notify'], file);
  assert.equal(cfg.focusMin, 45);
  assert.equal(cfg.volume, 30);
  assert.equal(cfg.musicSource, 'local');
  assert.equal(cfg.notify, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('bad input throws helpful errors', () => {
  assert.throws(() => parseArgs(['--focus']), /missing value/);
  assert.throws(() => parseArgs(['--focus', 'abc']), /invalid number/);
  assert.throws(() => parseArgs(['--wat']), /unknown option/);
  assert.throws(() => loadConfig(['--music-mode', 'loud'], missing), /musicMode/);
  assert.throws(() => loadConfig(['--focus', '0'], missing), /focusMin/);
});

test('--no-music means manual mode, --help flag', () => {
  assert.equal(loadConfig(['--no-music'], missing).cfg.musicMode, 'manual');
  assert.equal(loadConfig(['-h'], missing).help, true);
});
