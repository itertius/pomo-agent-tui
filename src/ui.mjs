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

// 2x clock (5 rows, double width), derived from the 3-row font so the strokes stay joined.
const DOWN = new Set([...'┏┓┃┣┫╻┳╋']);
const RIGHT = new Set([...'┏┗┣━╺┳╋']);
function scaleGlyph(g) {
  const widen = (row) =>
    [...row].map((c, i, all) => c + (i < all.length - 1 && RIGHT.has(c) ? '━' : ' ')).join('');
  const fill = (row) => [...row].map((c) => (DOWN.has(c) ? '┃' : ' ') + ' ').join('');
  return [widen(g[0]), fill(g[0]), widen(g[1]), fill(g[1]), widen(g[2])];
}
const BIG2 = Object.fromEntries(Object.entries(DIGITS).filter(([k]) => k !== ':').map(([k, g]) => [k, scaleGlyph(g)]));
BIG2[':'] = ['   ', ' ╻ ', '   ', ' ╹ ', '   '];

export function bigClock2(text) {
  const rows = ['', '', '', '', ''];
  for (const ch of text) {
    const g = BIG2[ch] || BIG2[':'];
    for (let r = 0; r < 5; r++) rows[r] += g[r];
  }
  return rows.map((r) => r.replace(/\s+$/, ''));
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

/** Keep `focus` visible inside a window of `height` items. Returns [start, end). */
function windowAround(count, height, focus) {
  if (count <= height) return [0, count];
  const start = Math.max(0, Math.min(count - height, focus - Math.floor(height / 2)));
  return [start, start + height];
}

const PHASE_STYLE = { focus: 'red', short: 'green', long: 'cyan' };

const STATUS_VIEW = {
  tool: { icon: '●', style: 'green' },
  thinking: { icon: '●', style: 'green' },
  waiting: { icon: '✓', style: 'yellow' },
  idle: { icon: '○', style: 'gray' },
};

// ---------- panels ----------
// Each panel takes the space it may use (inner width / max lines) and returns
// the richest variant that fits.

/** POMO: 13 lines (2x clock) → 11 (big clock) → 6 → 3 → 1. */
export function pomoLines(v, inner, maxH) {
  const t = v.timer;
  const ps = PHASE_STYLE[t.phase];
  const clock = formatClock(t.remainingMs);
  const clockStyle = t.running ? `bold ${ps}` : ps;
  const header = [[t.label, `bold ${ps}`], [`  round ${t.round}/${t.longEvery}`, 'gray']];
  const status = t.running
    ? [['▶ running', 'green'], ['  space to pause', 'gray']]
    : [['⏸ paused', 'yellow'], ['  space to start', 'gray']];
  const stats = [
    [['pomos done   ', 'gray'], [String(t.completedFocus), 'bold white']],
    [['agent tools  ', 'gray'], [String(v.toolsThisPomo), 'bold cyan'], [' this focus', 'gray']],
  ];
  const statsLine = [
    [`${t.completedFocus} pomo${t.completedFocus === 1 ? '' : 's'}`, 'white'],
    [' · ', 'gray'],
    [`${v.toolsThisPomo} tools`, 'cyan'],
  ];
  // pad every row by the same amount so the glyph strokes stay lined up
  const clockRows = (rows) => {
    const w = Math.max(...rows.map(strWidth));
    const pad = ' '.repeat(Math.max(0, Math.floor((inner - w) / 2)));
    return rows.map((r) => [[pad + r, clockStyle]]);
  };

  if (maxH >= 13 && inner >= 30) {
    return [header, [], ...clockRows(bigClock2(clock)), [], bar(t.progress, inner, ps), status, [], ...stats];
  }
  if (maxH >= 11 && inner >= 19) {
    return [header, [], ...clockRows(bigClock(clock)), [], bar(t.progress, inner, ps), status, [], ...stats];
  }
  if (maxH >= 6 && inner >= 19) {
    return [
      header,
      ...clockRows(bigClock(clock)),
      bar(t.progress, inner, ps),
      [t.running ? ['▶ ', 'green'] : ['⏸ ', 'yellow'], ...statsLine],
    ];
  }
  const line = [
    [t.label, `bold ${ps}`],
    [` ${t.round}/${t.longEvery}  `, 'gray'],
    [clock, `bold ${ps}`],
    t.running ? [' ▶', 'green'] : [' ⏸', 'yellow'],
    v.music?.playing ? [' ♪', 'magenta'] : ['', null],
  ];
  if (maxH >= 3) return [line, bar(t.progress, inner, ps), statsLine];
  if (maxH === 2) return [line, bar(t.progress, inner, ps)];
  return [line];
}

/** MUSIC: 3 lines (+message) → 2 → 1. */
export function musicLines(v, maxH) {
  const m = v.music;
  const name = m.track || { stream: 'lofi radio', local: 'local folder', spotify: 'Spotify' }[m.source];
  const icon = m.source === 'spotify' ? ['● ', 'green'] : ['♪ ', 'magenta'];
  const title = [icon, [name, m.playing ? 'bold white' : 'gray']];
  const state = m.playing ? ['▶ playing', 'green'] : ['■ stopped', 'gray'];
  const msg = m.message ? [[m.message, 'yellow']] : null;
  if (maxH <= 0) return [];
  if (maxH === 1) return [[icon, state, ['  ', null], [name, m.playing ? 'white' : 'gray']]];
  if (maxH === 2) return [title, msg || [state, [`  ${m.source} · vol ${m.volume} · auto ${v.musicMode}`, 'gray']]];
  const lines = [title, [state, [`  ${m.source}  vol ${m.volume}`, 'gray']], [['auto: ', 'gray'], [v.musicMode, 'cyan']]];
  if (msg) lines.push(maxH >= 4 ? msg : (lines[2] = msg));
  return lines.slice(0, Math.min(maxH, lines.length));
}

function sessionDetail(v, s, st) {
  const since = ago(v.now - s.lastActivityAt);
  if (st === 'tool' && s.currentTool) {
    return [
      ['   ⚙ ', 'green'],
      [s.currentTool.label, 'bold green'],
      [s.currentTool.detail ? ` ${s.currentTool.detail}` : '', 'white'],
      [`  ${ago(v.now - s.currentTool.startedAt)}`, 'gray'],
    ];
  }
  if (st === 'thinking') return [['   … thinking', 'green'], [`  ${since}`, 'gray']];
  if (st === 'waiting') {
    const d = [['   waiting for you', 'yellow'], [`  ${ago(v.now - (s.waitingSince || s.lastActivityAt))}`, 'gray']];
    if (s.subagentActiveAt && v.now - s.subagentActiveAt < 30_000) d.push(['  ↳ subagent busy', 'magenta']);
    return d;
  }
  return [[`   idle ${since}`, 'gray']];
}

/** AGENTS: 2 lines per session, never cut in half; scrolls to keep the selection visible. */
export function sessionLines(v, maxH) {
  if (v.sessions.length === 0) {
    return [
      [[`no Claude Code activity in the last ${v.windowMin}m`, 'gray']],
      [['start an agent and it shows up here', 'gray']],
    ].slice(0, Math.max(1, maxH));
  }
  const n = v.sessions.length;
  const selIdx = Math.max(0, v.sessions.findIndex((s) => s.id === v.selectedId));
  const head = (s, st) => {
    const sv = STATUS_VIEW[st];
    const sel = s.id === v.selectedId;
    return [
      [sel ? '▸' : ' ', 'bold white'],
      [sv.icon + ' ', sv.style],
      [truncate(s.project || s.id.slice(0, 8), 18), sel ? 'bold white' : 'white'],
      [s.title ? `  ${s.title}` : '', 'gray'],
    ];
  };
  // Very short: one line per session (status icon + name + short state).
  const oneLine = maxH < 4 && n * 2 > maxH;
  const per = oneLine ? 1 : 2;
  const fitAll = n * per <= maxH;
  const slots = fitAll ? n : Math.max(1, Math.floor((maxH - 1) / per));
  const [start, end] = windowAround(n, slots, selIdx);
  const lines = [];
  for (const s of v.sessions.slice(start, end)) {
    const st = displayStatus(s, v.now);
    if (oneLine) {
      const tail = st === 'tool' && s.currentTool ? `  ⚙ ${s.currentTool.label}` : st === 'waiting' ? '  waiting' : '';
      lines.push([...head(s, st).slice(0, 3), [tail, STATUS_VIEW[st].style]]);
    } else {
      lines.push(head(s, st), sessionDetail(v, s, st));
    }
  }
  if (!fitAll && lines.length < maxH) {
    const above = start;
    const below = n - end;
    lines.push([[`  ${above ? `↑${above} ` : ''}${below ? `↓${below} ` : ''}more · ↑↓ to scroll`, 'gray']]);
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

/** ACTIVITY: newest at the bottom; drops the time column when narrow. */
export function feedLines(v, height, inner) {
  const s = v.sessions.find((x) => x.id === v.selectedId);
  if (!s) return [[['select a session with ↑ ↓', 'gray']]];
  const entries = s.feed.slice(-Math.max(0, height));
  if (entries.length === 0) return [[['no activity yet', 'gray']]];
  const showTime = inner >= 46;
  return entries.map((e) => {
    const time = showTime ? [hhmm(e.ts) + ' ', 'gray'] : ['', null];
    const side = e.side ? ['↳ ', 'magenta'] : ['', null];
    if (e.kind === 'tool') return [time, side, [(e.label + ' ').padEnd(7), 'cyan'], [e.text, 'white']];
    const [icon, iconStyle, textStyle] = FEED_STYLE[e.kind] || ['  ', null, null];
    return [time, side, [icon, iconStyle], [e.text, textStyle]];
  });
}

/** SETTINGS: scrolls around the selected field when short. */
export function settingsLines(v, maxH) {
  const st = v.settings;
  const labelW = Math.max(...FIELDS.map((f) => strWidth(f.label))) + 2;
  const fields = FIELDS.map((f, i) => {
    const sel = i === st.index;
    return [
      [sel ? '▸ ' : '  ', 'bold white'],
      [f.label.padEnd(labelW), sel ? 'bold white' : 'white'],
      [sel ? '◂ ' : '  ', 'cyan'],
      [formatValue(f, st.values[f.key]), sel ? 'bold cyan' : 'cyan'],
      [sel ? ' ▸' : '', 'cyan'],
    ];
  });
  const msg = st.message ? [[st.message, st.error ? 'red' : 'green']] : null;
  const room = Math.max(1, maxH - (msg ? 1 : 0));
  const [a, b] = windowAround(fields.length, room, st.index);
  const lines = fields.slice(a, b);
  const extras = [[], [['↑↓ select · ←→ change · esc close', 'gray']], [['changes apply now and are saved', 'gray']]];
  for (const e of extras) if (lines.length < room) lines.push(e);
  if (msg) lines.push(msg);
  return lines;
}

// Footer keys in priority order: the most useful survive on narrow screens.
const FOOTER_KEYS = [
  ['space', 'start/pause'],
  ['c', 'settings'],
  ['q', 'quit'],
  ['m', 'music'],
  ['s', 'skip'],
  ['↑↓', 'session'],
  ['r', 'reset'],
  ['n', 'next'],
  ['o', 'source'],
  ['+/-', 'vol'],
  ['a', 'auto'],
];
const SETTINGS_FOOTER = [['←→', 'change'], ['↑↓', 'select'], ['esc', 'close'], ['space', 'start/pause'], ['q', 'quit']];

export function footer(v, cols) {
  const keys = v.settings ? SETTINGS_FOOTER : FOOTER_KEYS;
  const segs = [[' ', null]];
  let used = 1;
  for (const [k, d] of keys) {
    const piece = (segs.length > 1 ? 3 : 0) + strWidth(k) + 1 + strWidth(d);
    if (used + piece > cols) break;
    if (segs.length > 1) segs.push([' · ', 'gray']);
    segs.push([k, 'bold white'], [' ' + d, 'gray']);
    used += piece;
  }
  return renderSegs(segs, cols);
}

// ---------- layout ----------
function centerV(lines, h) {
  const pad = Math.max(0, Math.floor((h - lines.length) / 2));
  return [...Array.from({ length: pad }, () => []), ...lines];
}

function twoColumn(v, cols, bodyH, out) {
  const leftW = Math.max(32, Math.min(56, Math.round(cols * 0.3)));
  const rightW = cols - leftW;
  const ps = PHASE_STYLE[v.timer.phase];

  const ml = musicLines(v, bodyH >= 22 ? 4 : bodyH >= 14 ? 2 : 1);
  const musicH = ml.length + 2;
  const pomoH = bodyH - musicH;
  const pl = pomoLines(v, leftW - 4, pomoH - 2);
  const left = [...box('POMO', centerV(pl, pomoH - 2), leftW, pomoH, ps), ...box('MUSIC', ml, leftW, musicH, 'magenta')];

  let right;
  if (v.settings) {
    right = box('SETTINGS', settingsLines(v, bodyH - 2), rightW, bodyH, 'cyan');
  } else {
    const maxAgents = Math.max(2, Math.floor(bodyH * 0.45) - 2);
    const sl = sessionLines(v, maxAgents);
    let agentsH = sl.length + 2;
    let feedH = bodyH - agentsH;
    if (feedH < 3) {
      agentsH = bodyH;
      feedH = 0;
    }
    right = [
      ...box(`AGENTS (${v.sessions.length})`, sl, rightW, agentsH, 'blue'),
      ...box('ACTIVITY', feedLines(v, feedH - 2, rightW - 4), rightW, feedH, 'gray'),
    ];
  }
  for (let i = 0; i < bodyH; i++) out.push((left[i] ?? ' '.repeat(leftW)) + (right[i] ?? ' '.repeat(rightW)));
}

function stacked(v, cols, bodyH, out) {
  const inner = cols - 4;
  const ps = PHASE_STYLE[v.timer.phase];
  const pomoMax = bodyH >= 40 ? 13 : bodyH >= 30 ? 11 : bodyH >= 22 ? 6 : bodyH >= 14 ? 3 : bodyH >= 9 ? 2 : 1;
  const pl = pomoLines(v, inner, pomoMax);
  const pomoH = Math.min(bodyH, pl.length + 2);
  out.push(...box('POMO', pl, cols, pomoH, ps));

  const musicMax = v.settings ? 0 : bodyH >= 30 ? 4 : bodyH >= 18 ? 2 : bodyH >= 9 ? 1 : 0;
  const ml = musicLines(v, musicMax);
  const musicH = ml.length ? Math.min(ml.length + 2, bodyH - pomoH) : 0;
  out.push(...box('MUSIC', ml, cols, musicH, 'magenta'));

  const rest = bodyH - pomoH - musicH;
  if (rest < 3) return;
  if (v.settings) {
    out.push(...box('SETTINGS', settingsLines(v, rest - 2), cols, rest, 'cyan'));
    return;
  }
  const maxAgents = rest >= 12 ? Math.max(2, Math.floor(rest * 0.5) - 2) : rest - 2;
  const sl = sessionLines(v, maxAgents);
  let agentsH = Math.min(rest, sl.length + 2);
  let feedH = rest - agentsH;
  if (feedH < 3) {
    agentsH = rest;
    feedH = 0;
  }
  out.push(
    ...box(`AGENTS (${v.sessions.length})`, sl, cols, agentsH, 'blue'),
    ...box('ACTIVITY', feedLines(v, feedH - 2, inner), cols, feedH, 'gray'),
  );
}

/**
 * render(view, cols, rows) -> string[] (exactly `rows` lines, each exactly `cols` wide)
 * view: { now, timer, music, musicMode, sessions, selectedId, toolsThisPomo, windowMin,
 *         settings?: { index, values, message, error } }
 * Wide terminals get two columns; narrow ones stack panels. Every panel shrinks
 * to a denser variant instead of disappearing.
 */
export function render(v, cols, rows) {
  cols = Math.max(1, cols);
  rows = Math.max(1, rows);
  if (cols < 20 || rows < 6) {
    // too small for any layout: one status line + hint, never wider than the terminal
    const t = v.timer;
    const msg = [[`${formatClock(t.remainingMs)} ${t.running ? '▶' : '⏸'}`, `bold ${PHASE_STYLE[t.phase]}`]];
    const lines = [renderSegs(msg, cols)];
    if (rows > 1) lines.push(renderSegs([['enlarge terminal', 'gray']], cols));
    while (lines.length < rows) lines.push(' '.repeat(cols));
    return lines.slice(0, rows);
  }
  const bodyH = rows - 1;
  const out = [];
  if (cols >= 84 && bodyH >= 8) twoColumn(v, cols, bodyH, out);
  else stacked(v, cols, bodyH, out);
  while (out.length < bodyH) out.push(' '.repeat(cols));
  out.length = bodyH;
  out.push(footer(v, cols));
  return out;
}
