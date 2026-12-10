// Watch Claude Code transcripts and keep live per-session state.
// Layout on disk:
//   <root>/<project-slug>/<sessionId>.jsonl                      main session
//   <root>/<project-slug>/<sessionId>/subagents/agent-*.jsonl     subagents (folded into parent)

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseLine, createSession, applyEvent, displayStatus } from './transcript.mjs';

const INITIAL_TAIL_BYTES = 256 * 1024;
const MAX_READ_BYTES = 4 * 1024 * 1024;

export const DEFAULT_ROOT = path.join(os.homedir(), '.claude', 'projects');

function safeReaddir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function safeStat(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

/** Yield { file, sessionId, isSub, mtimeMs, size } for every transcript under root. */
export function listTranscripts(root) {
  const out = [];
  for (const proj of safeReaddir(root)) {
    if (!proj.isDirectory()) continue;
    const projDir = path.join(root, proj.name);
    for (const ent of safeReaddir(projDir)) {
      if (ent.isFile() && ent.name.endsWith('.jsonl')) {
        const file = path.join(projDir, ent.name);
        const st = safeStat(file);
        if (st) out.push({ file, sessionId: ent.name.slice(0, -6), isSub: false, mtimeMs: st.mtimeMs, size: st.size });
      } else if (ent.isDirectory()) {
        const subDir = path.join(projDir, ent.name, 'subagents');
        for (const sub of safeReaddir(subDir)) {
          if (!sub.isFile() || !sub.name.endsWith('.jsonl')) continue;
          const file = path.join(subDir, sub.name);
          const st = safeStat(file);
          if (st) out.push({ file, sessionId: ent.name, isSub: true, mtimeMs: st.mtimeMs, size: st.size });
        }
      }
    }
  }
  return out;
}

function readRange(file, start, end) {
  const len = Math.min(end - start, MAX_READ_BYTES);
  if (len <= 0) return '';
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, end - len);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * createWatcher({ root, activeWindowMin, onTurnDone })
 *  .poll(now)        scan + read new lines (call ~1/s)
 *  .sessions(now)    visible sessions, busiest first
 */
export function createWatcher({ root = DEFAULT_ROOT, activeWindowMin = 30, onTurnDone } = {}) {
  const files = new Map(); // file -> { offset, partial }
  const sessions = new Map(); // sessionId -> session state

  function getSession(sessionId, file) {
    let s = sessions.get(sessionId);
    if (!s) {
      s = createSession(sessionId, file);
      sessions.set(sessionId, s);
    }
    return s;
  }

  function ingest(t, text, silent) {
    const s = getSession(t.sessionId, t.isSub ? null : t.file);
    if (!t.isSub) s.file = t.file;
    for (const line of text.split('\n')) {
      if (!line) continue;
      for (const e of parseLine(line)) {
        if (t.isSub) {
          if (e.kind === 'meta' || e.kind === 'title' || e.kind === 'turnDone') continue;
          e.sidechain = true;
        }
        const before = s.status;
        applyEvent(s, e);
        if (!silent && e.kind === 'turnDone' && before !== 'waiting' && s.status === 'waiting') {
          onTurnDone?.(s);
        }
      }
    }
  }

  function readFile(t) {
    let st = files.get(t.file);
    let silent = false;
    if (!st) {
      // First sight: only read the tail so huge transcripts load fast.
      const start = Math.max(0, t.size - INITIAL_TAIL_BYTES);
      st = { offset: start, partial: '', skipFirst: start > 0 };
      files.set(t.file, st);
      silent = true;
    }
    if (t.size < st.offset) {
      // truncated / rewritten
      st.offset = 0;
      st.partial = '';
    }
    if (t.size === st.offset) return;
    const end = Math.min(t.size, st.offset + MAX_READ_BYTES);
    let chunk = st.partial + readRange(t.file, st.offset, end);
    st.offset = end;
    if (st.skipFirst) {
      const nl = chunk.indexOf('\n');
      chunk = nl >= 0 ? chunk.slice(nl + 1) : '';
      st.skipFirst = false;
    }
    const lastNl = chunk.lastIndexOf('\n');
    st.partial = lastNl >= 0 ? chunk.slice(lastNl + 1) : chunk;
    const complete = lastNl >= 0 ? chunk.slice(0, lastNl) : '';
    if (complete) ingest(t, complete, silent);
  }

  return {
    poll(now = Date.now()) {
      const windowMs = activeWindowMin * 60_000;
      for (const t of listTranscripts(root)) {
        if (now - t.mtimeMs > windowMs && !files.has(t.file)) continue;
        try {
          readFile(t);
        } catch {
          // file vanished or unreadable; ignore
        }
      }
    },
    sessions(now = Date.now()) {
      const windowMs = activeWindowMin * 60_000;
      const rank = { tool: 0, thinking: 0, waiting: 1, idle: 2 };
      return [...sessions.values()]
        .filter((s) => s.lastActivityAt && now - s.lastActivityAt <= windowMs)
        .map((s) => ({ s, st: displayStatus(s, now) }))
        .sort((a, b) => rank[a.st] - rank[b.st] || b.s.lastActivityAt - a.s.lastActivityAt)
        .map(({ s }) => s);
    },
  };
}
