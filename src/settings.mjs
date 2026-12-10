// In-app settings: field definitions, value stepping, and saving to the config file.

import fs from 'node:fs';
import path from 'node:path';

/** Step size for minute values: fine below 5, coarse above. */
const minuteStep = (v, dir) => (dir > 0 ? (v < 5 ? 1 : 5) : v <= 5 ? 1 : 5);

export const FIELDS = [
  { key: 'focusMin', label: 'Focus', type: 'num', min: 1, max: 180, unit: 'min', step: minuteStep },
  { key: 'shortMin', label: 'Short break', type: 'num', min: 1, max: 60, unit: 'min', step: () => 1 },
  { key: 'longMin', label: 'Long break', type: 'num', min: 1, max: 120, unit: 'min', step: minuteStep },
  { key: 'longEvery', label: 'Long break every', type: 'num', min: 1, max: 12, unit: 'rounds', step: () => 1 },
  { key: 'autoStart', label: 'Auto-start next', type: 'bool' },
  { key: 'musicSource', label: 'Music source', type: 'enum', options: ['stream', 'local', 'spotify'] },
  { key: 'musicMode', label: 'Auto music', type: 'enum', options: ['focus-only', 'always', 'manual'] },
  { key: 'agentNotify', label: 'Agent alerts', type: 'enum', options: ['break', 'always', 'never'] },
  { key: 'notify', label: 'Notifications', type: 'bool' },
];

/**
 * Next value for a field when stepping in `dir` (+1 / -1).
 * Numbers snap to the step grid, so 0.5 → 1 and 23 → 25.
 */
export function stepValue(field, value, dir) {
  if (field.type === 'bool') return !value;
  if (field.type === 'enum') {
    const i = field.options.indexOf(value);
    const n = field.options.length;
    return field.options[(((i < 0 ? 0 : i) + dir) % n + n) % n];
  }
  const v = Number(value) || field.min;
  const s = field.step(v, dir);
  const next = dir > 0 ? (Math.floor(v / s + 1e-9) + 1) * s : (Math.ceil(v / s - 1e-9) - 1) * s;
  return Math.max(field.min, Math.min(field.max, next));
}

export function formatValue(field, value) {
  if (field.type === 'bool') return value ? 'on' : 'off';
  if (field.type === 'num') {
    const n = Number(value);
    const shown = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '');
    return `${shown} ${field.unit}`;
  }
  return String(value);
}

/**
 * Merge `patch` into the JSON config file (creating it if needed). Keeps keys
 * the user wrote by hand. Refuses to overwrite a file that is not valid JSON.
 */
export function saveConfig(file, patch) {
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`not saving: ${path.basename(file)} is not valid JSON`);
  }
  const next = { ...current, ...patch };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return next;
}
