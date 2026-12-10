// Config: defaults <- ~/.config/pomo-agent/config.json <- CLI flags.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeSpotifyUri } from './spotify.mjs';

export const CONFIG_PATH = path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
  'pomo-agent',
  'config.json',
);

export const DEFAULTS = Object.freeze({
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  longEvery: 4,
  autoStart: false,
  activeWindowMin: 30,
  musicSource: 'stream', // stream | local | spotify
  streamUrl: 'https://play.streamafrica.net/lofiradio',
  musicDir: '~/Music/lofi',
  spotifyUri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', // Spotify "lofi beats"; '' = resume what Spotify had
  musicMode: 'focus-only', // focus-only | always | manual
  volume: 60,
  notify: true,
  agentNotify: 'break', // break | always | never
  projectsDir: '', // default: ~/.claude/projects
});

const MUSIC_MODES = ['focus-only', 'always', 'manual'];
const AGENT_NOTIFY = ['break', 'always', 'never'];

export const HELP = `pomo-agent — pomodoro timer that shows what your Claude Code agents are doing

Usage: pomo-agent [options]

  --focus <min>        focus length (default 25)
  --short <min>        short break (default 5)
  --long <min>         long break (default 15)
  --rounds <n>         focus rounds before a long break (default 4)
  --auto-start         start the next phase automatically
  --stream <url>       lofi stream URL
  --music-dir <path>   local music folder (default ~/Music/lofi)
  --local              start with local music instead of the stream
  --spotify [uri]      use the Spotify desktop app (macOS); optional playlist/album
                       URI or open.spotify.com link (default: lofi beats)
  --music-mode <m>     focus-only | always | manual (default focus-only)
  --volume <0-100>     music volume (default 60)
  --no-music           manual music mode (never auto-play)
  --no-notify          disable bell + desktop notifications
  --agent-notify <m>   notify when an agent finishes: break | always | never
  --window <min>       show sessions active in the last N minutes (default 30)
  -h, --help           show this help

Config file: ${CONFIG_PATH.replace(os.homedir(), '~')}
`;

function num(v, name) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid number for ${name}: ${v}`);
  return n;
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    switch (a) {
      case '-h':
      case '--help':
        out.help = true;
        break;
      case '--focus':
        out.focusMin = num(val(), a);
        break;
      case '--short':
        out.shortMin = num(val(), a);
        break;
      case '--long':
        out.longMin = num(val(), a);
        break;
      case '--rounds':
        out.longEvery = Math.max(1, Math.round(num(val(), a)));
        break;
      case '--auto-start':
        out.autoStart = true;
        break;
      case '--stream':
        out.streamUrl = val();
        break;
      case '--music-dir':
        out.musicDir = val();
        break;
      case '--local':
        out.musicSource = 'local';
        break;
      case '--spotify':
        out.musicSource = 'spotify';
        if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) out.spotifyUri = argv[++i];
        break;
      case '--music-mode':
        out.musicMode = val();
        break;
      case '--volume':
        out.volume = num(val(), a);
        break;
      case '--no-music':
        out.musicMode = 'manual';
        break;
      case '--no-notify':
        out.notify = false;
        break;
      case '--agent-notify':
        out.agentNotify = val();
        break;
      case '--window':
        out.activeWindowMin = num(val(), a);
        break;
      default:
        throw new Error(`unknown option: ${a}`);
    }
  }
  return out;
}

export function readConfigFile(file = CONFIG_PATH) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new Error(`bad config file ${file}: ${err.message}`);
  }
}

export function validate(cfg) {
  if (!MUSIC_MODES.includes(cfg.musicMode)) throw new Error(`musicMode must be one of ${MUSIC_MODES.join(', ')}`);
  if (!AGENT_NOTIFY.includes(cfg.agentNotify)) throw new Error(`agentNotify must be one of ${AGENT_NOTIFY.join(', ')}`);
  if (!['stream', 'local', 'spotify'].includes(cfg.musicSource)) {
    throw new Error('musicSource must be stream, local or spotify');
  }
  if (cfg.spotifyUri && !normalizeSpotifyUri(cfg.spotifyUri)) {
    throw new Error(`spotifyUri must be a spotify: URI or open.spotify.com link: ${cfg.spotifyUri}`);
  }
  for (const k of ['focusMin', 'shortMin', 'longMin']) {
    if (!(cfg[k] > 0)) throw new Error(`${k} must be > 0`);
  }
  return cfg;
}

export function loadConfig(argv = process.argv.slice(2), file = CONFIG_PATH) {
  const flags = parseArgs(argv);
  const { help, ...rest } = flags;
  const cfg = validate({ ...DEFAULTS, ...readConfigFile(file), ...rest });
  return { cfg, help: Boolean(help) };
}

export { MUSIC_MODES };
