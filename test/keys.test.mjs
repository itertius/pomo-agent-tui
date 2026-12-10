import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitKeys } from '../src/keys.mjs';

test('plain keys split one by one', () => {
  assert.deepEqual(splitKeys('ss q'), ['s', 's', ' ', 'q']);
});

test('arrow sequences stay whole (CSI and SS3)', () => {
  assert.deepEqual(splitKeys('\x1b[A\x1b[Bj'), ['\x1b[A', '\x1b[B', 'j']);
  assert.deepEqual(splitKeys('\x1bOA'), ['\x1bOA']);
});

test('lone Esc does not swallow the next key', () => {
  assert.deepEqual(splitKeys('\x1bs'), ['\x1b', 's']);
  assert.deepEqual(splitKeys('\x1b'), ['\x1b']);
});

test('ctrl-c and multi-byte chars', () => {
  assert.deepEqual(splitKeys('\x03'), ['\x03']);
  assert.deepEqual(splitKeys('中q'), ['中', 'q']);
});
