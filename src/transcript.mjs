// Parse Claude Code session transcripts (~/.claude/projects/<slug>/<session>.jsonl)
// into small events, and fold them into a per-session state. Pure functions.

import path from 'node:path';

const FEED_MAX = 50;
const TOOL_TIMES_MAX = 5000;

export function oneLine(s, max = 200) {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

function base(p) {
  return p ? path.basename(String(p)) : '';
}

/** Human summary for a tool_use block. */
export function summarizeTool(name, input = {}) {
  const i = input || {};
  let detail;
  switch (name) {
    case 'Bash':
      detail = i.description || i.command;
      break;
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      detail = base(i.file_path || i.notebook_path);
      break;
    case 'Grep':
    case 'Glob':
      detail = i.pattern;
      break;
    case 'Agent':
    case 'Task':
      detail = i.description || i.subagent_type;
      break;
    case 'WebFetch':
      try {
        detail = new URL(i.url).host;
      } catch {
        detail = i.url;
      }
      break;
    case 'WebSearch':
      detail = i.query;
      break;
    case 'Skill':
      detail = i.skill;
      break;
    case 'TodoWrite':
      detail = 'update todos';
      break;
    default:
      detail = Object.values(i).find((v) => typeof v === 'string');
  }
  let label = name;
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name || '');
  if (mcp) label = `${mcp[1].replace(/^claude_ai_/, '')}:${mcp[2]}`;
  return { label, detail: oneLine(detail ?? '', 160) };
}

function isNoisePrompt(text) {
  const t = text.trim();
  return (
    !t ||
    t.startsWith('<') || // <command-name>, <local-command-stdout>, <system-reminder>...
    t.startsWith('Caveat:')
  );
}

/**
 * parseLine(line) -> event[]
 * Event: { kind, ts, sidechain, ...data }
 * kinds: meta, title, prompt, interrupt, tool, toolResult, text, thinking, turnDone
 */
export function parseLine(line) {
  let d;
  try {
    d = typeof line === 'string' ? JSON.parse(line) : line;
  } catch {
    return [];
  }
  if (!d || typeof d !== 'object') return [];

  const ts = Date.parse(d.timestamp) || null;
  const sidechain = Boolean(d.isSidechain);
  const out = [];
  const push = (e) => out.push({ ts, sidechain, ...e });

  if (d.cwd || d.sessionId) push({ kind: 'meta', cwd: d.cwd, sessionId: d.sessionId });

  if (d.type === 'ai-title' && d.aiTitle) {
    push({ kind: 'title', title: oneLine(d.aiTitle, 80) });
    return out;
  }
  if (d.type === 'summary' && d.summary) {
    push({ kind: 'title', title: oneLine(d.summary, 80), weak: true });
    return out;
  }
  if (d.type === 'system' && d.subtype === 'turn_duration') {
    push({ kind: 'turnDone', durationMs: d.durationMs ?? null });
    return out;
  }

  const content = d.message?.content;

  if (d.type === 'user' && !d.isMeta) {
    if (typeof content === 'string') {
      if (content.startsWith('[Request interrupted')) push({ kind: 'interrupt' });
      else if (!isNoisePrompt(content)) push({ kind: 'prompt', text: oneLine(content) });
    } else if (Array.isArray(content)) {
      for (const c of content) {
        if (c?.type === 'tool_result') {
          push({ kind: 'toolResult', id: c.tool_use_id, isError: Boolean(c.is_error) });
        } else if (c?.type === 'text' && typeof c.text === 'string') {
          if (c.text.startsWith('[Request interrupted')) push({ kind: 'interrupt' });
          else if (!isNoisePrompt(c.text)) push({ kind: 'prompt', text: oneLine(c.text) });
        }
      }
    }
    return out;
  }

  if (d.type === 'assistant' && Array.isArray(content)) {
    for (const c of content) {
      if (c?.type === 'tool_use') {
        push({ kind: 'tool', id: c.id, name: c.name, ...summarizeTool(c.name, c.input) });
      } else if (c?.type === 'text' && c.text?.trim()) {
        push({ kind: 'text', text: oneLine(c.text) });
      } else if (c?.type === 'thinking') {
        push({ kind: 'thinking' });
      }
    }
  }
  return out;
}

export function createSession(id, file) {
  return {
    id,
    file,
    cwd: null,
    project: '',
    title: '',
    status: 'idle', // thinking | tool | waiting | idle
    currentTool: null, // { label, detail, startedAt }
    pending: new Map(), // tool_use id -> summary
    lastActivityAt: 0,
    toolCount: 0,
    toolTimes: [],
    subagentActiveAt: 0, // last background subagent activity while waiting
    waitingSince: 0, // when the main agent last handed control back to the user
    feed: [],
  };
}

function feedPush(s, entry) {
  s.feed.push(entry);
  if (s.feed.length > FEED_MAX) s.feed.splice(0, s.feed.length - FEED_MAX);
}

/** Fold one event into the session (mutates + returns it). */
export function applyEvent(s, e) {
  const ts = e.ts ?? Date.now();
  switch (e.kind) {
    case 'meta':
      if (e.cwd && !s.cwd) {
        s.cwd = e.cwd;
        s.project = base(e.cwd);
      }
      return s;
    case 'title':
      if (!e.weak || !s.title) s.title = e.title;
      return s;
  }

  s.lastActivityAt = Math.max(s.lastActivityAt, ts);

  // A background subagent can keep working after the main agent ended its turn.
  // The main agent is still waiting for the user, so keep that status and only
  // record the subagent activity.
  if (e.sidechain && s.status === 'waiting') {
    s.subagentActiveAt = ts;
    if (e.kind === 'tool') {
      s.toolCount += 1;
      s.toolTimes.push(ts);
      feedPush(s, { ts, kind: 'tool', side: true, label: e.label, text: e.detail });
    } else if (e.kind === 'text') {
      feedPush(s, { ts, kind: 'text', side: true, text: e.text });
    }
    return s;
  }

  switch (e.kind) {
    case 'prompt':
      if (!e.sidechain) {
        s.status = 'thinking';
        s.pending.clear();
        s.currentTool = null;
      }
      feedPush(s, { ts, kind: 'prompt', side: e.sidechain, text: e.text });
      break;
    case 'interrupt':
      s.status = 'waiting';
      s.waitingSince = ts;
      s.pending.clear();
      s.currentTool = null;
      feedPush(s, { ts, kind: 'interrupt', side: e.sidechain, text: 'interrupted' });
      break;
    case 'tool': {
      const t = { label: e.label, detail: e.detail, startedAt: ts };
      if (e.id) s.pending.set(e.id, t);
      s.status = 'tool';
      s.currentTool = t;
      s.toolCount += 1;
      s.toolTimes.push(ts);
      if (s.toolTimes.length > TOOL_TIMES_MAX) s.toolTimes.splice(0, s.toolTimes.length - TOOL_TIMES_MAX);
      feedPush(s, { ts, kind: 'tool', side: e.sidechain, label: e.label, text: e.detail });
      break;
    }
    case 'toolResult':
      s.pending.delete(e.id);
      if (s.pending.size === 0) {
        s.status = 'thinking';
        s.currentTool = null;
      } else {
        s.currentTool = [...s.pending.values()].at(-1);
      }
      if (e.isError) feedPush(s, { ts, kind: 'error', side: e.sidechain, text: 'tool error' });
      break;
    case 'text':
      if (s.status !== 'tool') s.status = 'thinking';
      feedPush(s, { ts, kind: 'text', side: e.sidechain, text: e.text });
      break;
    case 'thinking':
      if (s.status !== 'tool') s.status = 'thinking';
      break;
    case 'turnDone':
      if (!e.sidechain) {
        s.status = 'waiting';
        s.waitingSince = ts;
        s.pending.clear();
        s.currentTool = null;
        const secs = e.durationMs ? ` (${Math.round(e.durationMs / 1000)}s)` : '';
        feedPush(s, { ts, kind: 'done', side: false, text: `turn done${secs}` });
      }
      break;
  }
  return s;
}

/** Status for display, accounting for staleness (crashed / closed sessions). */
export function displayStatus(s, now = Date.now(), staleMs = 10 * 60_000) {
  if (s.status === 'waiting') return 'waiting';
  if (!s.lastActivityAt || now - s.lastActivityAt > staleMs) return 'idle';
  return s.status;
}

/** Number of tool calls at or after `since` (ms). */
export function toolsSince(s, since) {
  if (!since) return 0;
  let n = 0;
  for (let i = s.toolTimes.length - 1; i >= 0 && s.toolTimes[i] >= since; i--) n++;
  return n;
}
