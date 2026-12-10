// Desktop notification + terminal bell. Fire-and-forget, never throws.

import { execFile } from 'node:child_process';

/** Quote a string for an AppleScript string literal. */
export function appleQuote(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ') + '"';
}

export function notificationScript(title, body, sound) {
  let script = `display notification ${appleQuote(body)} with title ${appleQuote(title)}`;
  if (sound) script += ` sound name ${appleQuote(sound)}`;
  return script;
}

export function createNotifier({ enabled = true, sound = 'Glass', write = (s) => process.stdout.write(s) } = {}) {
  // `enabled` may be a function so the setting can change while running
  const isOn = typeof enabled === 'function' ? enabled : () => enabled;
  return function notify(title, body = '') {
    if (!isOn()) return;
    try {
      write('\x07');
    } catch {}
    if (process.platform === 'darwin') {
      // execFile: no shell, args passed directly, so titles can't inject commands.
      execFile('osascript', ['-e', notificationScript(title, body, sound)], () => {});
    } else if (process.platform === 'linux') {
      execFile('notify-send', [title, body], () => {});
    }
  };
}
