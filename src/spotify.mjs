// Control the Spotify desktop app (macOS) through AppleScript.
// No login or API key: it drives the app you already have open.

import { execFile } from 'node:child_process';
import { appleQuote } from './notify.mjs';

/** Accept spotify:… URIs or open.spotify.com URLs; return a spotify: URI or ''. */
export function normalizeSpotifyUri(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  if (/^spotify:[a-z]+:[A-Za-z0-9]+$/.test(s) || /^spotify:user:/.test(s)) return s;
  const m = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track|artist|show|episode)\/([A-Za-z0-9]+)/.exec(s);
  return m ? `spotify:${m[1]}:${m[2]}` : '';
}

function defaultRun(script) {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], { timeout: 4000 }, (err, stdout) =>
      err ? reject(err) : resolve(String(stdout).trim()),
    );
  });
}

// Only talk to Spotify if it is already running, so polling never launches it.
const IF_RUNNING = (body) => `if application "Spotify" is running then
tell application "Spotify"
${body}
end tell
else
return "not-running"
end if`;

const SEP = '␟'; // unlikely to appear in track names

export function parseStatus(out) {
  if (!out || out === 'not-running') return { running: false, state: 'stopped', track: '', artist: '', volume: null };
  const [state, volume, track, artist] = out.split(SEP);
  return {
    running: true,
    state: state || 'stopped', // playing | paused | stopped
    volume: Number.isFinite(Number(volume)) ? Number(volume) : null,
    track: track || '',
    artist: artist || '',
  };
}

/**
 * createSpotify({ run? }) — run(script) -> Promise<stdout> (injectable for tests)
 */
export function createSpotify({ run = defaultRun } = {}) {
  const tell = (body) => run(`tell application "Spotify"\n${body}\nend tell`);
  return {
    /** Start playback. With a URI, play that playlist/album/track; otherwise resume. */
    async play(uri) {
      const u = normalizeSpotifyUri(uri);
      if (u) {
        try {
          await tell(`play track ${appleQuote(u)}`);
          return;
        } catch {
          // bad / unavailable URI: fall back to resume
        }
      }
      await tell('play');
    },
    pause: () => run(IF_RUNNING('pause')),
    next: () => tell('next track'),
    setVolume: (v) => tell(`set sound volume to ${Math.max(0, Math.min(100, Math.round(v)))}`),
    async status() {
      const out = await run(
        IF_RUNNING(
          `set st to player state as string
set v to sound volume as string
try
  set n to name of current track
  set a to artist of current track
on error
  set n to ""
  set a to ""
end try
return st & "${SEP}" & v & "${SEP}" & n & "${SEP}" & a`,
        ),
      );
      return parseStatus(out);
    },
  };
}
