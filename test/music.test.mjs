import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPlayer, shuffle } from '../src/music.mjs';

function fakeSpawn() {
  const calls = [];
  const spawn = (cmd, args) => {
    const c = new EventEmitter();
    c.exitCode = null;
    c.killed = false;
    c.kill = () => {
      c.killed = true;
      c.exitCode = 0;
      c.emit('exit', 0);
    };
    c.finish = (code = 0) => {
      c.exitCode = code;
      c.emit('exit', code);
    };
    calls.push({ cmd, args, child: c });
    return c;
  };
  return { spawn, calls };
}

const cfg = { musicSource: 'stream', streamUrl: 'https://example.com/lofi', musicDir: '/music', volume: 50 };

test('stream play/stop spawns and kills ffplay', () => {
  const { spawn, calls } = fakeSpawn();
  const p = createPlayer(cfg, { spawn, which: (b) => `/bin/${b}`, listAudio: () => [] });
  p.play();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, '/bin/ffplay');
  assert.ok(calls[0].args.includes('https://example.com/lofi'));
  assert.ok(calls[0].args.includes('-nodisp'));
  assert.equal(p.state().playing, true);
  p.stop();
  assert.equal(calls[0].child.killed, true);
  assert.equal(p.state().playing, false);
  assert.equal(calls.length, 1, 'no respawn after stop');
});

test('local plays shuffled files and advances when a track ends', () => {
  const { spawn, calls } = fakeSpawn();
  const p = createPlayer(
    { ...cfg, musicSource: 'local' },
    { spawn, which: (b) => `/bin/${b}`, listAudio: () => ['/music/a.mp3', '/music/b.mp3'] },
  );
  p.play();
  assert.equal(calls.length, 1);
  const first = calls[0].args.at(-1);
  calls[0].child.finish(0);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[1].args.at(-1), first);
  p.stop();
});

test('next skips track; switchSource restarts with other source', () => {
  const { spawn, calls } = fakeSpawn();
  const p = createPlayer(
    { ...cfg, musicSource: 'local' },
    { spawn, which: (b) => `/bin/${b}`, listAudio: () => ['/music/a.mp3', '/music/b.mp3', '/music/c.mp3'] },
  );
  p.play();
  p.next();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].child.killed, true);
  p.switchSource('stream');
  assert.equal(p.state().source, 'stream');
  assert.ok(calls.at(-1).args.includes('https://example.com/lofi'));
  p.stop();
});

test('missing player reports message instead of crashing', () => {
  const { spawn, calls } = fakeSpawn();
  const p = createPlayer(cfg, { spawn, which: () => null, listAudio: () => [] });
  p.play();
  assert.equal(calls.length, 0);
  assert.equal(p.state().playing, false);
  assert.match(p.state().message, /ffplay not found/);
});

test('empty local folder reports message', () => {
  const { spawn } = fakeSpawn();
  const p = createPlayer({ ...cfg, musicSource: 'local' }, { spawn, which: (b) => `/bin/${b}`, listAudio: () => [] });
  p.play();
  assert.match(p.state().message, /no audio/);
});

test('afplay fallback for local files when no ffplay', () => {
  const { spawn, calls } = fakeSpawn();
  const p = createPlayer(
    { ...cfg, musicSource: 'local' },
    { spawn, which: (b) => (b === 'afplay' ? '/usr/bin/afplay' : null), listAudio: () => ['/m/x.mp3'] },
  );
  p.play();
  assert.equal(calls[0].cmd, '/usr/bin/afplay');
  assert.deepEqual(calls[0].args, ['-v', '0.5', '/m/x.mp3']);
  p.stop();
});

test('shuffle keeps elements', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
});
