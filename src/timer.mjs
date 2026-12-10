// Pomodoro state machine. Pure: time is always passed in, so it is easy to test.

export const PHASES = {
  focus: { label: 'FOCUS', key: 'focusMin' },
  short: { label: 'SHORT BREAK', key: 'shortMin' },
  long: { label: 'LONG BREAK', key: 'longMin' },
};

const MIN = 60_000;

export function phaseDurationMs(cfg, phase) {
  return Math.max(1000, Math.round(cfg[PHASES[phase].key] * MIN));
}

/**
 * createTimer(cfg) -> timer
 * cfg: { focusMin, shortMin, longMin, longEvery, autoStart }
 * Listeners registered with onPhaseEnd(fn) get ({ from, to, completedFocus }).
 */
export function createTimer(cfg, now = Date.now()) {
  const listeners = [];
  const s = {
    phase: 'focus',
    round: 1, // 1-based focus round within the current set
    completedFocus: 0,
    running: false,
    remainingMs: phaseDurationMs(cfg, 'focus'),
    lastTick: now,
    phaseStartedAt: null, // when the current focus/break first started running
  };

  function nextPhase() {
    if (s.phase === 'focus') {
      s.completedFocus += 1;
      return s.completedFocus % cfg.longEvery === 0 ? 'long' : 'short';
    }
    return 'focus';
  }

  function advance(t) {
    const from = s.phase;
    const to = nextPhase();
    if (from !== 'focus') s.round = (s.completedFocus % cfg.longEvery) + 1;
    s.phase = to;
    s.remainingMs = phaseDurationMs(cfg, to);
    s.running = Boolean(cfg.autoStart);
    s.lastTick = t;
    s.phaseStartedAt = s.running ? t : null;
    for (const fn of listeners) fn({ from, to, completedFocus: s.completedFocus });
  }

  const timer = {
    onPhaseEnd(fn) {
      listeners.push(fn);
    },
    tick(t = Date.now()) {
      if (s.running) {
        s.remainingMs -= t - s.lastTick;
        if (s.remainingMs <= 0) advance(t);
      }
      s.lastTick = t;
      return timer.state();
    },
    start(t = Date.now()) {
      if (s.running) return;
      s.running = true;
      s.lastTick = t;
      if (s.phaseStartedAt === null) s.phaseStartedAt = t;
    },
    pause(t = Date.now()) {
      if (!s.running) return;
      timer.tick(t);
      s.running = false;
    },
    toggle(t = Date.now()) {
      if (s.running) timer.pause(t);
      else timer.start(t);
    },
    reset(t = Date.now()) {
      s.remainingMs = phaseDurationMs(cfg, s.phase);
      s.running = false;
      s.lastTick = t;
      s.phaseStartedAt = null;
    },
    skip(t = Date.now()) {
      advance(t);
    },
    /**
     * Call after changing cfg durations. `oldTotalMs` is the current phase length
     * before the change. Time already spent in the phase is kept, so shortening
     * focus from 25 to 20 min after 15 min leaves 5 min.
     */
    retime(oldTotalMs, t = Date.now()) {
      timer.tick(t);
      const elapsed = Math.max(0, oldTotalMs - s.remainingMs);
      s.remainingMs = phaseDurationMs(cfg, s.phase) - elapsed;
      timer.tick(t); // ends the phase now if it is already over
    },
    state() {
      const total = phaseDurationMs(cfg, s.phase);
      return {
        phase: s.phase,
        label: PHASES[s.phase].label,
        round: s.round,
        longEvery: cfg.longEvery,
        completedFocus: s.completedFocus,
        running: s.running,
        remainingMs: Math.max(0, s.remainingMs),
        totalMs: total,
        progress: Math.min(1, Math.max(0, 1 - s.remainingMs / total)),
        phaseStartedAt: s.phaseStartedAt,
      };
    },
  };
  return timer;
}

export function formatClock(ms) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
