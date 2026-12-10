// Lofi player: internet stream or shuffled local folder, via ffplay (or afplay for files).

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn as nodeSpawn } from 'node:child_process';

const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus']);

export function expandHome(p) {
  if (!p) return p;
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

export function which(bin, envPath = process.env.PATH || '') {
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, bin);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {}
  }
  return null;
}

export function listAudio(dir) {
  try {
    return fs
      .readdirSync(expandHome(dir), { withFileTypes: true })
      .filter((e) => e.isFile() && AUDIO_EXT.has(path.extname(e.name).toLowerCase()))
      .map((e) => path.join(expandHome(dir), e.name));
  } catch {
    return [];
  }
}

export function shuffle(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * createPlayer(cfg, deps?)
 * cfg: { musicSource: 'stream'|'local', streamUrl, musicDir, volume }
 * deps: { spawn, which, listAudio } for tests.
 */
export function createPlayer(cfg, deps = {}) {
  const spawn = deps.spawn || nodeSpawn;
  const find = deps.which || which;
  const list = deps.listAudio || listAudio;
  const ffplay = find('ffplay');
  const afplay = find('afplay');

  const st = {
    source: cfg.musicSource === 'local' ? 'local' : 'stream',
    volume: Math.max(0, Math.min(100, cfg.volume ?? 60)),
    want: false, // user wants music playing
    child: null,
    track: '',
    message: '',
    queue: [],
    retry: 0,
    retryTimer: null,
  };

  function clearRetry() {
    if (st.retryTimer) clearTimeout(st.retryTimer);
    st.retryTimer = null;
  }

  function killChild() {
    const c = st.child;
    st.child = null;
    if (c && c.exitCode === null) {
      try {
        c.kill('SIGTERM');
      } catch {}
    }
  }

  function launch(cmd, args, onExit) {
    let child;
    try {
      child = spawn(cmd, args, { stdio: 'ignore' });
    } catch (err) {
      st.message = `cannot start ${path.basename(cmd)}`;
      return;
    }
    st.child = child;
    child.on('error', () => {
      if (st.child === child) st.message = `cannot start ${path.basename(cmd)}`;
    });
    child.on('exit', (code) => {
      if (st.child !== child) return; // killed on purpose / replaced
      st.child = null;
      onExit(code);
    });
  }

  function playStream() {
    if (!ffplay) {
      st.message = 'ffplay not found (brew install ffmpeg)';
      st.want = false;
      return;
    }
    st.track = 'lofi radio';
    st.message = '';
    launch(ffplay, ['-nodisp', '-loglevel', 'quiet', '-volume', String(st.volume), cfg.streamUrl], () => {
      if (!st.want) return;
      // stream dropped: reconnect with backoff
      st.retry = Math.min(st.retry + 1, 5);
      const delay = 1000 * 2 ** st.retry;
      st.message = `reconnecting in ${Math.round(delay / 1000)}s`;
      clearRetry();
      st.retryTimer = setTimeout(() => {
        st.retryTimer = null;
        if (st.want && !st.child) playStream();
      }, delay);
      st.retryTimer.unref?.();
    });
  }

  function playLocal() {
    if (!ffplay && !afplay) {
      st.message = 'no player (install ffmpeg)';
      st.want = false;
      return;
    }
    if (st.queue.length === 0) st.queue = shuffle(list(cfg.musicDir));
    const file = st.queue.shift();
    if (!file) {
      st.message = `no audio in ${cfg.musicDir}`;
      st.want = false;
      return;
    }
    st.track = path.basename(file, path.extname(file));
    st.message = '';
    const [cmd, args] = ffplay
      ? [ffplay, ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', String(st.volume), file]]
      : [afplay, ['-v', String(st.volume / 100), file]];
    const startedAt = Date.now();
    launch(cmd, args, (code) => {
      if (!st.want) return;
      if (code !== 0 && Date.now() - startedAt < 1500) {
        st.message = `cannot play ${st.track}`;
      }
      playLocal();
    });
  }

  function startPlayback() {
    clearRetry();
    killChild();
    if (st.source === 'local') playLocal();
    else playStream();
  }

  const player = {
    play() {
      if (st.want && st.child) return;
      st.want = true;
      st.retry = 0;
      startPlayback();
    },
    stop() {
      st.want = false;
      clearRetry();
      killChild();
      st.message = '';
    },
    toggle() {
      if (st.want) player.stop();
      else player.play();
    },
    next() {
      if (!st.want) return player.play();
      startPlayback();
    },
    switchSource() {
      st.source = st.source === 'stream' ? 'local' : 'stream';
      st.queue = [];
      st.track = '';
      if (st.want) startPlayback();
    },
    setVolume(v) {
      st.volume = Math.max(0, Math.min(100, Math.round(v)));
      if (st.want && st.source === 'stream') startPlayback(); // local applies on next track
    },
    state() {
      return {
        source: st.source,
        playing: st.want,
        track: st.track,
        volume: st.volume,
        message: st.message,
        available: Boolean(ffplay || afplay),
      };
    },
    dispose() {
      player.stop();
    },
  };
  return player;
}
