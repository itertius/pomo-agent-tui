#!/usr/bin/env node
// pomo-agent: pomodoro timer + live Claude Code agent activity + lofi music.

import { loadConfig, HELP, MUSIC_MODES, CONFIG_PATH } from '../src/config.mjs';
import { FIELDS, stepValue, formatValue, saveConfig } from '../src/settings.mjs';
import { createTimer } from '../src/timer.mjs';
import { createWatcher, DEFAULT_ROOT } from '../src/agents.mjs';
import { toolsSince } from '../src/transcript.mjs';
import { createPlayer, expandHome } from '../src/music.mjs';
import { createNotifier } from '../src/notify.mjs';
import { render } from '../src/ui.mjs';
import { splitKeys } from '../src/keys.mjs';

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
const notify = createNotifier({ enabled: () => cfg.notify });
const timer = createTimer(cfg);
const player = createPlayer(cfg);
let settings = null; // { index, message, error } while the settings panel is open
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
  if (cfg.musicMode === 'manual') {
    lastDesired = null;
    return;
  }
  const t = timer.state();
  const desired = cfg.musicMode === 'always' ? t.running : t.running && t.phase === 'focus';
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
    musicMode: cfg.musicMode,
    sessions,
    selectedId,
    toolsThisPomo: t.phase === 'focus' ? countTools() : lastFocusTools,
    windowMin: cfg.activeWindowMin,
    settings: settings && { ...settings, values: cfg },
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
  o: () => {
    player.switchSource();
    cfg.musicSource = player.state().source;
  },
  '+': () => player.nudgeVolume(10),
  '=': () => player.nudgeVolume(10),
  '-': () => player.nudgeVolume(-10),
  a: () => {
    cfg.musicMode = MUSIC_MODES[(MUSIC_MODES.indexOf(cfg.musicMode) + 1) % MUSIC_MODES.length];
    lastDesired = null;
    syncMusic();
  },
  '\x1b[A': () => moveSelection(-1),
  k: () => moveSelection(-1),
  '\x1bOA': () => moveSelection(-1),
  '\x1b[B': () => moveSelection(1),
  '\x1bOB': () => moveSelection(1),
  j: () => moveSelection(1),
  c: () => {
    settings = { index: 0, message: '', error: false };
  },
  q: () => quit(0),
  '\x03': () => quit(0), // ctrl-c
};

// ---------- settings panel ----------
const DURATION_KEYS = new Set(['focusMin', 'shortMin', 'longMin']);

function applySetting(field, value) {
  const oldTotal = timer.state().totalMs;
  cfg[field.key] = value;
  if (DURATION_KEYS.has(field.key)) timer.retime(oldTotal);
  if (field.key === 'musicSource') player.switchSource(value);
  if (field.key === 'musicMode') {
    lastDesired = null;
    syncMusic();
  }
  try {
    saveConfig(CONFIG_PATH, { [field.key]: value });
    settings.message = `saved: ${field.label} ${formatValue(field, value)}`;
    settings.error = false;
  } catch (err) {
    settings.message = err.message;
    settings.error = true;
  }
}

function changeSetting(dir) {
  const field = FIELDS[settings.index];
  applySetting(field, stepValue(field, cfg[field.key], dir));
}

function moveSetting(dir) {
  settings.index = (settings.index + dir + FIELDS.length) % FIELDS.length;
}

const SETTINGS_KEYS = {
  '\x1b[A': () => moveSetting(-1),
  '\x1bOA': () => moveSetting(-1),
  k: () => moveSetting(-1),
  '\x1b[B': () => moveSetting(1),
  '\x1bOB': () => moveSetting(1),
  j: () => moveSetting(1),
  '\x1b[C': () => changeSetting(1),
  '\x1bOC': () => changeSetting(1),
  l: () => changeSetting(1),
  '+': () => changeSetting(1),
  '=': () => changeSetting(1),
  '\r': () => changeSetting(1),
  '\x1b[D': () => changeSetting(-1),
  '\x1bOD': () => changeSetting(-1),
  h: () => changeSetting(-1),
  '-': () => changeSetting(-1),
  '\x1b': () => (settings = null),
  c: () => (settings = null),
  ' ': KEYS[' '],
  q: KEYS.q,
  '\x03': KEYS['\x03'],
};

process.stdin.on('data', (data) => {
  for (const k of splitKeys(data)) (settings ? SETTINGS_KEYS : KEYS)[k]?.();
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
