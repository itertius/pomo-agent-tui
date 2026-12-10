# pomo-agent-tui

A terminal pomodoro timer that shows what your **Claude Code** agents are doing while you focus, with **lofi music**.

```
┌─ POMO ───────────────────────┐┌─ AGENTS (2) ──────────────────────────────────────┐
│ FOCUS  round 2/4             ││ ▸● web-app  Add login page                        │
│                              ││    ⚙ Bash npm test  3s                            │
│      ┓ ┏━┓   ╻ ╻ ╺━┓         ││  ✓ api  Fix rate limiter                          │
│      ┃ ┣━┫ ╏ ┗━┫ ┏━┛         ││    waiting for you  2m                            │
│      ┻ ┗━┛     ╹ ┗━╸         │└───────────────────────────────────────────────────┘
│                              │┌─ ACTIVITY ────────────────────────────────────────┐
│ ███████░░░░░░░░░░░░░░░░░░░░░ ││ 14:02 › add a login page                          │
│ ▶ running  space to pause    ││ 14:02 Read   LoginForm.tsx                        │
│                              ││ 14:02 Edit   LoginForm.tsx                        │
│ pomos done   1               ││ 14:03 ↳ Grep useAuth                              │
│ agent tools  37 this focus   ││ 14:03 Bash   npm test                             │
└──────────────────────────────┘│                                                   │
┌─ LOFI ───────────────────────┐│                                                   │
│ ♪ lofi radio                 ││                                                   │
│ ▶ playing  stream  vol 60    ││                                                   │
│ auto: focus-only             ││                                                   │
└──────────────────────────────┘└───────────────────────────────────────────────────┘
 space start/pause · s skip · r reset · m music · n next · o source · +/- vol · a auto · ↑↓ session · q quit
```

## Features

- **Pomodoro**: 25 min focus, 5 min short break, 15 min long break every 4 rounds (all configurable). Bell and desktop notification when a phase ends.
- **Agent watch**: lists every Claude Code session active in the last 30 minutes. Each one shows its live status (running a tool, thinking, or waiting for you), the current tool, and an activity feed. Subagent activity is marked `↳`. It reads the transcripts Claude Code already writes to `~/.claude/projects`, so there are no hooks to set up.
- **Agent notifications**: alerts you when an agent finishes its turn and needs you. By default this only happens during breaks, so it won't pull you out of focus.
- **Lofi music**: streams lofi radio or shuffles a local folder. Music can follow the timer automatically: play during focus only, play whenever the timer runs, or manual only.
- No dependencies. Plain Node.js and ANSI escape codes. Handles wide (CJK) and Thai text.

## Requirements

- Node.js 20+
- `ffplay` for music (`brew install ffmpeg`). On macOS, local files fall back to the built-in `afplay`.
- Claude Code (for the agent panel; the timer works without it)

## Install & run

```sh
git clone https://github.com/itertius/pomo-agent-tui.git
cd pomo-agent-tui
npm start            # or: node bin/pomo.mjs
npm link             # optional: install the `pomo-agent` command globally
```

## Keys

| Key | Action |
| --- | --- |
| `space` | start / pause timer |
| `s` | skip to next phase |
| `r` | reset current phase |
| `m` | music on / off |
| `n` | next track (local) / reconnect (stream) |
| `o` | switch music source: stream ↔ local folder |
| `+` / `-` | volume |
| `a` | cycle auto-music mode: focus-only → always → manual |
| `↑` `↓` / `k` `j` | select agent session |
| `q` / `ctrl-c` | quit |

## Options

```
--focus <min>        focus length (default 25)
--short <min>        short break (default 5)
--long <min>         long break (default 15)
--rounds <n>         focus rounds before a long break (default 4)
--auto-start         start the next phase automatically
--stream <url>       lofi stream URL
--music-dir <path>   local music folder (default ~/Music/lofi)
--local              start with local music instead of the stream
--music-mode <m>     focus-only | always | manual (default focus-only)
--volume <0-100>     music volume (default 60)
--no-music           manual music mode (never auto-play)
--no-notify          disable bell + desktop notifications
--agent-notify <m>   notify when an agent finishes: break | always | never
--window <min>       show sessions active in the last N minutes (default 30)
```

## Config file

Optional. Put it at `~/.config/pomo-agent/config.json`. Command-line flags override it.

```json
{
  "focusMin": 50,
  "shortMin": 10,
  "longMin": 20,
  "longEvery": 3,
  "musicSource": "local",
  "musicDir": "~/Music/lofi",
  "streamUrl": "https://play.streamafrica.net/lofiradio",
  "musicMode": "focus-only",
  "volume": 40,
  "agentNotify": "always"
}
```

## How the agent panel works

Claude Code appends every session to `~/.claude/projects/<project>/<session>.jsonl`, and writes subagent sessions under `<session>/subagents/`. pomo-agent polls these files once a second and reads only the new bytes. On first load it reads just the tail of each file, so large transcripts stay fast. It maps entries to status:

- `tool_use` → **running tool** (shows tool name + file / command / pattern)
- `tool_result` / user prompt → **thinking**
- `turn_duration` → **waiting for you**
- nothing for 10 min → **idle**

Everything stays on your machine. Transcripts are only read, never modified or sent anywhere.

## Troubleshooting

**No desktop notification on macOS.** pomo-agent sends notifications with `osascript`, and macOS shows them as coming from **Script Editor**. If you hear the bell but see no banner:

1. Open **System Settings → Notifications → Script Editor** and turn on **Allow notifications** (choose *Banners* or *Alerts*).
2. Make sure a Focus mode (Do Not Disturb) isn't hiding them.
3. Test it: `osascript -e 'display notification "test" with title "pomo-agent"'`

If Script Editor isn't in the list yet, run the test command once and it will appear.

**No music.** Install ffmpeg (`brew install ffmpeg`). If the stream says `reconnecting`, the station may be down: set another one with `--stream <url>`, or press `o` to use your local folder.

## Development

```sh
npm test
```

## License

MIT
