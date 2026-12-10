// Pure renderer: render(view, cols, rows) -> array of strings (one per terminal row).
// Lines are built from segments [text, style] so truncation never cuts ANSI codes.

import { formatClock } from './timer.mjs';
import { displayStatus } from './transcript.mjs';
import { FIELDS, formatValue } from './settings.mjs';

// ---------- styles ----------
const ESC = '\x1b[';
const STYLE = {
  reset: '0',
  dim: '2',
  bold: '1',
  red: '31',
  green: '32',
  yellow: '33',
  blue: '34',
  magenta: '35',
  cyan: '36',
  gray: '90',
  white: '97',
};

export function paint(text, style) {
  if (!style || !text) return text;
  const codes = style
    .split(' ')
    .map((s) => STYLE[s])
    .filter(Boolean)
    .join(';');
  return codes ? `${ESC}${codes}m${text}${ESC}0m` : text;
}

export function stripAnsi(s) {
  return s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

// ---------- width ----------
function charWidth(cp) {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  // combining marks (general + Thai/Lao vowel and tone marks) and zero-width chars
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e) ||
    cp === 0x0eb1 || (cp >= 0x0eb4 && cp <= 0x0ebc) || (cp >= 0x0ec8 && cp <= 0x0ecd) ||
    (cp >= 0x200b && cp <= 0x200f) || cp === 0xfe0f || cp === 0xfe0e
  ) return 0;
  // wide: CJK, Hangul, fullwidth, emoji
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

export function strWidth(s) {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0));
  return w;
}

/** Truncate plain text to `max` columns, adding … when cut. */
export function truncate(s, max) {
  if (max <= 0) return '';
  if (strWidth(s) <= max) return s;
  let out = '';
  let w = 0;
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0));
    if (w + cw > max - 1) break;
    out += ch;
    w += cw;
  }
  return out + '…';
}

/** Render a list of [text, style] segments into exactly `width` columns. */
export function renderSegs(segs, width) {
  let out = '';
  let used = 0;
  for (const [text, style] of segs) {
    if (used >= width) break;
    const room = width - used;
    const t = strWidth(text) > room ? truncate(text, room) : text;
    out += paint(t, style);
    used += strWidth(t);
  }
  return out + ' '.repeat(Math.max(0, width - used));
}

// ---------- boxes ----------
/** box(title, contentLines(segs[]), w, h, borderStyle) -> string[] (h lines of width w) */
export function box(title, lines, w, h, style = 'gray') {
  if (h < 2 || w < 4) return Array.from({ length: Math.max(0, h) }, () => ' '.repeat(Math.max(0, w)));
  const inner = w - 2;
  const t = title ? ` ${truncate(title, inner - 3)} ` : '';
  const top = paint('┌─', style) + paint(t, 'bold') + paint('─'.repeat(Math.max(0, inner - 1 - strWidth(t))) + '┐', style);
  const out = [top];
  for (let i = 0; i < h - 2; i++) {
    const segs = lines[i] || [];
    out.push(paint('│', style) + ' ' + renderSegs(segs, inner - 2) + ' ' + paint('│', style));
  }
  out.push(paint('└' + '─'.repeat(inner) + '┘', style));
  return out;
}

// ---------- big clock ----------
const DIGITS = {
  0: ['┏━┓', '┃ ┃', '┗━┛'],
  1: ['  ┓', '  ┃', '  ┻'],
  2: ['╺━┓', '┏━┛', '┗━╸'],
  3: ['╺━┓', ' ━┫', '╺━┛'],
  4: ['╻ ╻', '┗━┫', '  ╹'],
  5: ['┏━╸', '┗━┓', '╺━┛'],
  6: ['┏━╸', '┣━┓', '┗━┛'],
  7: ['╺━┓', '  ┃', '  ╹'],
  8: ['┏━┓', '┣━┫', '┗━┛'],
  9: ['┏━┓', '┗━┫', '╺━┛'],
  ':': [' ', '╏', ' '],
};

export function bigClock(text) {
  const rows = ['', '', ''];
  [...text].forEach((ch, i) => {
    const g = DIGITS[ch] || [' ', ' ', ' '];
    for (let r = 0; r < 3; r++) rows[r] += (i ? ' ' : '') + g[r];
  });
  return rows;
}

function center(text, width) {
  const pad = Math.max(0, Math.floor((width - strWidth(text)) / 2));
  return ' '.repeat(pad) + text;
}

// ---------- helpers ----------
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

function hhmm(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function bar(progress, width, style) {
  const w = Math.max(1, width);
  const full = Math.round(progress * w);
  return [
    ['█'.repeat(full), style],
    ['░'.repeat(w - full), 'gray'],
  ];
}

const PHASE_STYLE = { focus: 'red', short: 'green', long: 'cyan' };

const STATUS_VIEW = {
  tool: { icon: '●', style: 'green' },
  thinking: { icon: '●', style: 'green' },
  waiting: { icon: '✓', style: 'yellow' },
  idle: { icon: '○', style: 'gray' },
};

// ---------- panels ----------
function pomoLines(v, inner) {
  const t = v.timer;
  const ps = PHASE_STYLE[t.phase];
  const lines = [];
  lines.push([
    [t.label, `bold ${ps}`],
    [`  round ${t.round}/${t.longEvery}`, 'gray'],
  ]);
  lines.push([]);
  const clock = formatClock(t.remainingMs);
  if (inner >= 19) {
    for (const row of bigClock(clock)) lines.push([[center(row, inner), t.running ? `bold ${ps}` : ps]]);
  } else {
    lines.push([[center(clock, inner), `bold ${ps}`]]);
  }
  lines.push([]);
  lines.push(bar(t.progress, inner, ps));
  lines.push(
    t.running
      ? [['▶ running', 'green'], ['  space to pause', 'gray']]
      : [['⏸ paused', 'yellow'], ['  space to start', 'gray']],
  );
  lines.push([]);
  lines.push([['pomos done   ', 'gray'], [String(t.completedFocus), 'bold white']]);
  lines.push([['agent tools  ', 'gray'], [String(v.toolsThisPomo), 'bold cyan'], [' this focus', 'gray']]);
  return lines;
}

function lofiLines(v) {
  const m = v.music;
  const lines = [];
  const name = m.track || { stream: 'lofi radio', local: 'local folder', spotify: 'Spotify' }[m.source];
  lines.push([[m.source === 'spotify' ? '● ' : '♪ ', m.source === 'spotify' ? 'green' : 'magenta'], [name, m.playing ? 'bold white' : 'gray']]);
  lines.push([
    m.playing ? ['▶ playing', 'green'] : ['■ stopped', 'gray'],
    [`  ${m.source}  vol ${m.volume}`, 'gray'],
  ]);
  lines.push([['auto: ', 'gray'], [v.musicMode, 'cyan']]);
  if (m.message) lines.push([[m.message, 'yellow']]);
  return lines;
}

function sessionLines(v, inner) {
  const lines = [];
  if (v.sessions.length === 0) {
    lines.push([[`no Claude Code activity in the last ${v.windowMin}m`, 'gray']]);
    lines.push([['start an agent and it shows up here', 'gray']]);
    return lines;
  }
  for (const s of v.sessions) {
    const st = displayStatus(s, v.now);
    const sv = STATUS_VIEW[st];
    const sel = s.id === v.selectedId;
    const name = truncate(s.project || s.id.slice(0, 8), 18);
    lines.push([
      [sel ? '▸' : ' ', 'bold white'],
      [sv.icon + ' ', sv.style],
      [name, sel ? 'bold white' : 'white'],
      [s.title ? `  ${s.title}` : '', 'gray'],
    ]);
    let detail;
    const since = ago(v.now - s.lastActivityAt);
    if (st === 'tool' && s.currentTool) {
      const run = ago(v.now - s.currentTool.startedAt);
      detail = [
        ['   ⚙ ', 'green'],
        [s.currentTool.label, 'bold green'],
        [s.currentTool.detail ? ` ${s.currentTool.detail}` : '', 'white'],
        [`  ${run}`, 'gray'],
      ];
    } else if (st === 'thinking') {
      detail = [['   … thinking', 'green'], [`  ${since}`, 'gray']];
    } else if (st === 'waiting') {
      detail = [['   waiting for you', 'yellow'], [`  ${ago(v.now - (s.waitingSince || s.lastActivityAt))}`, 'gray']];
      if (s.subagentActiveAt && v.now - s.subagentActiveAt < 30_000) detail.push(['  ↳ subagent busy', 'magenta']);
    } else {
      detail = [[`   idle ${since}`, 'gray']];
    }
    lines.push(detail);
  }
  return lines;
}

const FEED_STYLE = {
  prompt: ['› ', 'bold white', 'white'],
  text: ['« ', 'gray', 'gray'],
  done: ['✓ ', 'yellow', 'yellow'],
  error: ['✗ ', 'red', 'red'],
  interrupt: ['⏹ ', 'yellow', 'yellow'],
};

function feedLines(v, height) {
  const s = v.sessions.find((x) => x.id === v.selectedId);
  if (!s) return [[['select a session with ↑ ↓', 'gray']]];
  const entries = s.feed.slice(-height);
  if (entries.length === 0) return [[['no activity yet', 'gray']]];
  return entries.map((e) => {
    const time = [hhmm(e.ts) + ' ', 'gray'];
    const side = e.side ? ['↳ ', 'magenta'] : ['', null];
    if (e.kind === 'tool') {
      return [time, side, [(e.label + ' ').padEnd(7), 'cyan'], [e.text, 'white']];
    }
    const [icon, iconStyle, textStyle] = FEED_STYLE[e.kind] || ['  ', null, null];
    return [time, side, [icon, iconStyle], [e.text, textStyle]];
  });
}

function footer(v, cols) {
  const keys = [
    ['space', 'start/pause'],
    ['s', 'skip'],
    ['r', 'reset'],
    ['m', 'music'],
    ['n', 'next'],
    ['o', 'source'],
    ['+/-', 'vol'],
    ['a', 'auto'],
    ['c', 'settings'],
    ['↑↓', 'session'],
    ['q', 'quit'],
  ];
  if (v.settings) {
    keys.splice(0, keys.length, ['↑↓', 'select'], ['←→', 'change'], ['space', 'start/pause'], ['esc/c', 'close'], ['q', 'quit']);
  }
  const segs = [[' ', null]];
  keys.forEach(([k, d], i) => {
    if (i) segs.push([' · ', 'gray']);
    segs.push([k, 'bold white'], [' ' + d, 'gray']);
  });
  return renderSegs(segs, cols);
}

// ---------- settings ----------
function settingsLines(v) {
  const st = v.settings;
  const labelW = Math.max(...FIELDS.map((f) => strWidth(f.label))) + 2;
  const lines = [];
  FIELDS.forEach((f, i) => {
    const sel = i === st.index;
    const val = formatValue(f, st.values[f.key]);
    lines.push([
      [sel ? '▸ ' : '  ', 'bold white'],
      [f.label.padEnd(labelW), sel ? 'bold white' : 'white'],
      [sel ? '◂ ' : '  ', 'cyan'],
      [val, sel ? 'bold cyan' : 'cyan'],
      [sel ? ' ▸' : '', 'cyan'],
    ]);
  });
  lines.push([]);
  lines.push([['↑↓ select · ←→ change · esc close', 'gray']]);
  lines.push([['changes apply now and are saved', 'gray']]);
  if (st.message) lines.push([[st.message, st.error ? 'red' : 'green']]);
  return lines;
}

// ---------- layout ----------
/**
 * view: { now, timer, music, musicMode, sessions, selectedId, toolsThisPomo, windowMin,
 *         settings?: { index, values, message, error } }
 */
export function render(v, cols, rows) {
  cols = Math.max(20, cols);
  rows = Math.max(8, rows);
  const bodyH = rows - 1;
  const out = [];
  const ps = PHASE_STYLE[v.timer.phase];
  const agentsTitle = `AGENTS (${v.sessions.length})`;

  if (cols >= 90) {
    const leftW = 32;
    const rightW = cols - leftW;
    const lofiH = Math.min(6, Math.max(0, bodyH - 13));
    const pomoH = bodyH - lofiH;
    const left = [
      ...box('POMO', pomoLines(v, leftW - 4), leftW, pomoH, ps),
      ...box('MUSIC', lofiLines(v), leftW, lofiH, 'magenta'),
    ];
    let right;
    if (v.settings) {
      right = box('SETTINGS', settingsLines(v), rightW, bodyH, 'cyan');
    } else {
      const sl = sessionLines(v, rightW - 4);
      const agentsH = Math.min(sl.length + 2, Math.max(4, Math.floor(bodyH * 0.45)));
      const feedH = bodyH - agentsH;
      right = [
        ...box(agentsTitle, sl, rightW, agentsH, 'blue'),
        ...box('ACTIVITY', feedLines(v, feedH - 2), rightW, feedH, 'gray'),
      ];
    }
    for (let i = 0; i < bodyH; i++) out.push((left[i] ?? ' '.repeat(leftW)) + (right[i] ?? ' '.repeat(rightW)));
  } else {
    // narrow: stack vertically
    const pl = pomoLines(v, cols - 4);
    const pomoH = Math.min(pl.length + 2, bodyH);
    const ll = v.settings ? [] : lofiLines(v); // make room for settings on small screens
    const lofiH = v.settings ? 0 : Math.min(ll.length + 2, Math.max(0, bodyH - pomoH));
    const rest = bodyH - pomoH - lofiH;
    out.push(...box('POMO', pl, cols, pomoH, ps), ...box('MUSIC', ll, cols, lofiH, 'magenta'));
    if (v.settings) {
      out.push(...box('SETTINGS', settingsLines(v), cols, rest, 'cyan'));
    } else {
      const sl = sessionLines(v, cols - 4);
      const agentsH = Math.min(sl.length + 2, Math.max(0, Math.floor(rest * 0.5)));
      const feedH = rest - agentsH;
      out.push(
        ...box(agentsTitle, sl, cols, agentsH, 'blue'),
        ...box('ACTIVITY', feedLines(v, feedH - 2), cols, feedH, 'gray'),
      );
    }
  }
  while (out.length < bodyH) out.push(' '.repeat(cols));
  out.length = bodyH;
  out.push(footer(v, cols));
  return out;
}
