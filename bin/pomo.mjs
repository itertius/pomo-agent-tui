#!/usr/bin/env node
// pomo-agent: pomodoro timer + live Claude Code agent activity + lofi music.

import { loadConfig, HELP, MUSIC_MODES } from '../src/config.mjs';
import { createTimer } from '../src/timer.mjs';
import { createWatcher, DEFAULT_ROOT } from '../src/agents.mjs';
import { toolsSince } from '../src/transcript.mjs';
import { createPlayer, expandHome } from '../src/music.mjs';
import { createNotifier } from '../src/notify.mjs';
import { render } from '../src/ui.mjs';

let cfg;
try {
  const loaded = loadConfig();
  if (loaded.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  cfg = loaded.cfg;
} catch (err) {
  process.stderr.write(`pomo-agent: ${err.message}\n\n${HELP}`);
  process.exit(2);
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  process.stderr.write('pomo-agent: needs an interactive terminal (TTY)\n');
  process.exit(1);
}

const out = process.stdout;
const notify = createNotifier({ enabled: cfg.notify });
const timer = createTimer(cfg);
const player = createPlayer(cfg);
let musicMode = cfg.musicMode;
let selectedId = null;
let lastFocusTools = 0; // shown during breaks: tools used in the previous focus
let focusStartedAt = null;

const watcher = createWatcher({
  root: cfg.projectsDir ? expandHome(cfg.projectsDir) : DEFAULT_ROOT,
  activeWindowMin: cfg.activeWindowMin,
  onTurnDone(s) {
    const phase = timer.state().phase;
    if (cfg.agentNotify === 'never') return;
    if (cfg.agentNotify === 'break' && phase === 'focus') return;
    notify('Agent waiting for you', `${s.project}${s.title ? ' — ' + s.title : ''}`);
  },
});

timer.onPhaseEnd(({ from, to }) => {
  if (from === 'focus') {
    lastFocusTools = countTools();
    focusStartedAt = null;
    notify('Focus done 🍅', to === 'long' ? 'Long break — stretch, walk, hydrate.' : 'Short break — look away from the screen.');
  } else {
    notify('Break over', 'Ready for the next focus? Press space.');
  }
  syncMusic();
  draw();
});

// ---------- music automation ----------
let lastDesired = null;
function syncMusic() {
  if (musicMode === 'manual') {
    lastDesired = null;
    return;
  }
  const t = timer.state();
  const desired = musicMode === 'always' ? t.running : t.running && t.phase === 'focus';
  if (desired === lastDesired) return; // only act on transitions so manual 'm' sticks
  lastDesired = desired;
  if (desired) player.play();
  else player.stop();
}

// ---------- helpers ----------
function countTools() {
  if (!focusStartedAt) return 0;
  let n = 0;
  for (const s of watcher.sessions()) n += toolsSince(s, focusStartedAt);
  return n;
}

function view() {
  const now = Date.now();
  const t = timer.tick(now);
  if (t.phase === 'focus' && t.running && !focusStartedAt) focusStartedAt = now;
  const sessions = watcher.sessions(now);
  if (!sessions.some((s) => s.id === selectedId)) selectedId = sessions[0]?.id ?? null;
  return {
    now,
    timer: t,
    music: player.state(),
    musicMode,
    sessions,
    selectedId,
    toolsThisPomo: t.phase === 'focus' ? countTools() : lastFocusTools,
    windowMin: cfg.activeWindowMin,
  };
}

let lastFrame = '';
function draw() {
  const cols = out.columns || 80;
  const rows = out.rows || 24;
  const frame = render(view(), cols, rows)
    .map((line) => line + '\x1b[K')
    .join('\r\n');
  if (frame === lastFrame) return;
  lastFrame = frame;
  out.write('\x1b[H' + frame + '\x1b[J');
}

// ---------- terminal setup / teardown ----------
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try {
    player.dispose();
  } catch {}
  try {
    process.stdin.setRawMode(false);
  } catch {}
  out.write('\x1b[0m\x1b[?25h\x1b[?1049l');
}

function quit(code = 0) {
  cleanup();
  process.exit(code);
}

process.on('exit', cleanup);
process.on('SIGINT', () => quit(0));
process.on('SIGTERM', () => quit(0));
process.on('SIGHUP', () => quit(0));
process.on('uncaughtException', (err) => {
  cleanup();
  process.stderr.write(`pomo-agent crashed: ${err.stack || err}\n`);
  process.exit(1);
});

out.write('\x1b[?1049h\x1b[?25l\x1b[2J');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding('utf8');

function moveSelection(delta) {
  const list = watcher.sessions();
  if (list.length === 0) return;
  const i = Math.max(0, list.findIndex((s) => s.id === selectedId));
  selectedId = list[(i + delta + list.length) % list.length].id;
}

const KEYS = {
  ' ': () => {
    timer.toggle();
    syncMusic();
  },
  s: () => {
    timer.skip();
  },
  r: () => {
    timer.reset();
    if (timer.state().phase === 'focus') focusStartedAt = null;
    syncMusic();
  },
  m: () => player.toggle(),
  n: () => player.next(),
  o: () => player.switchSource(),
  '+': () => player.setVolume(player.state().volume + 10),
  '=': () => player.setVolume(player.state().volume + 10),
  '-': () => player.setVolume(player.state().volume - 10),
  a: () => {
    musicMode = MUSIC_MODES[(MUSIC_MODES.indexOf(musicMode) + 1) % MUSIC_MODES.length];
    lastDesired = null;
    syncMusic();
  },
  '\x1b[A': () => moveSelection(-1),
  k: () => moveSelection(-1),
  '\x1b[B': () => moveSelection(1),
  j: () => moveSelection(1),
  q: () => quit(0),
  '\x03': () => quit(0), // ctrl-c
};

process.stdin.on('data', (data) => {
  // a chunk may hold several keys (fast typing / paste); split escape sequences out
  const keys = data.match(/\x1b\[[A-D]|\x1b.|[\s\S]/g) || [];
  for (const k of keys) KEYS[k]?.();
  draw();
});

out.on('resize', () => {
  lastFrame = '';
  out.write('\x1b[2J');
  draw();
});

watcher.poll();
syncMusic();
draw();
setInterval(() => watcher.poll(), 1000);
setInterval(draw, 250);
