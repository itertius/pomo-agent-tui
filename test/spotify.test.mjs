import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpotifyUri, parseStatus, createSpotify } from '../src/spotify.mjs';
import { createPlayer } from '../src/music.mjs';
import { loadConfig } from '../src/config.mjs';
import os from 'node:os';
import path from 'node:path';

test('normalizeSpotifyUri accepts URIs and open.spotify.com links', () => {
  assert.equal(normalizeSpotifyUri('spotify:playlist:abc123'), 'spotify:playlist:abc123');
  assert.equal(
    normalizeSpotifyUri('https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn?si=xyz'),
    'spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
  );
  assert.equal(normalizeSpotifyUri('https://open.spotify.com/intl-th/album/AbC9'), 'spotify:album:AbC9');
  assert.equal(normalizeSpotifyUri('https://example.com/playlist/x'), '');
  assert.equal(normalizeSpotifyUri('" & do shell script "x'), '');
  assert.equal(normalizeSpotifyUri(''), '');
});

test('parseStatus', () => {
  assert.deepEqual(parseStatus('not-running'), { running: false, state: 'stopped', track: '', artist: '', volume: null });
  assert.deepEqual(parseStatus('playing␟40␟Song␟Artist'), {
    running: true, state: 'playing', volume: 40, track: 'Song', artist: 'Artist',
  });
});

test('createSpotify sends expected AppleScript; bad URI falls back to resume', async () => {
  const scripts = [];
  const sp = createSpotify({
    run: async (s) => {
      scripts.push(s);
      if (s.includes('play track')) throw new Error('bad uri');
      return '';
    },
  });
  await sp.play('https://open.spotify.com/playlist/P1');
  assert.match(scripts[0], /play track "spotify:playlist:P1"/);
  assert.match(scripts[1], /^tell application "Spotify"\nplay\nend tell$/);
  await sp.setVolume(150);
  assert.match(scripts.at(-1), /set sound volume to 100/);
  await sp.pause();
  assert.match(scripts.at(-1), /if application "Spotify" is running/);
});

function fakeSpotify() {
  const calls = [];
  const status = { running: true, state: 'paused', track: 'Chill', artist: 'Beats', volume: 30 };
  return {
    calls,
    status,
    play: async (uri) => { calls.push(['play', uri]); status.state = 'playing'; },
    pause: async () => { calls.push(['pause']); status.state = 'paused'; },
    next: async () => { calls.push(['next']); },
    setVolume: async (v) => { calls.push(['vol', v]); status.volume = v; },
    status: async () => ({ ...status }),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 10));
const base = { musicSource: 'spotify', streamUrl: 'u', musicDir: '/m', volume: 60, spotifyUri: 'spotify:playlist:P1' };

test('player in spotify mode: URI once, then resume; stop pauses; next; volume nudges Spotify level', async () => {
  const sp = fakeSpotify();
  const p = createPlayer(base, { spotify: sp, which: () => null, spotifyPollMs: 5 });
  await tick();
  assert.equal(p.state().track, 'Chill — Beats');
  assert.equal(p.state().volume, 30);
  p.play();
  await tick();
  assert.deepEqual(sp.calls[0], ['play', 'spotify:playlist:P1']);
  assert.equal(p.state().playing, true);
  p.stop();
  p.play();
  await tick();
  assert.deepEqual(sp.calls.slice(1, 3), [['pause'], ['play', '']]);
  p.next();
  p.nudgeVolume(10);
  await tick();
  assert.ok(sp.calls.some((c) => c[0] === 'next'));
  assert.ok(sp.calls.some((c) => c[0] === 'vol' && c[1] === 40));
  p.dispose();
});

test('stop does not pause Spotify the user was playing on their own', async () => {
  const sp = fakeSpotify();
  const p = createPlayer(base, { spotify: sp, which: () => null, spotifyPollMs: 5 });
  p.stop();
  await tick();
  assert.equal(sp.calls.filter((c) => c[0] === 'pause').length, 0);
  p.dispose();
});

test('switching away from spotify while playing pauses it', async () => {
  const sp = fakeSpotify();
  const p = createPlayer(base, { spotify: sp, which: () => null, spawn: () => { throw new Error('no'); }, spotifyPollMs: 5 });
  p.play();
  p.switchSource('local');
  await tick();
  assert.ok(sp.calls.some((c) => c[0] === 'pause'));
  p.dispose();
});

test('--spotify flag with optional uri; config rejects bad uri', () => {
  const missing = path.join(os.tmpdir(), 'pomo-agent-no-such-config.json');
  assert.equal(loadConfig(['--spotify'], missing).cfg.musicSource, 'spotify');
  const { cfg } = loadConfig(['--spotify', 'https://open.spotify.com/album/A1', '--no-notify'], missing);
  assert.equal(cfg.spotifyUri, 'https://open.spotify.com/album/A1');
  assert.equal(cfg.notify, false);
  assert.throws(() => loadConfig(['--spotify', 'nope'], missing), /spotifyUri/);
});
