import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appleQuote, notificationScript, createNotifier } from '../src/notify.mjs';

test('appleQuote escapes quotes, backslashes and newlines', () => {
  assert.equal(appleQuote('a "b" \\c\nd'), '"a \\"b\\" \\\\c d"');
});

test('notificationScript builds display notification', () => {
  assert.equal(
    notificationScript('Pomo', 'Break "now"', 'Glass'),
    'display notification "Break \\"now\\"" with title "Pomo" sound name "Glass"',
  );
});

test('disabled notifier does nothing', () => {
  let wrote = '';
  const n = createNotifier({ enabled: false, write: (s) => (wrote += s) });
  n('x', 'y');
  assert.equal(wrote, '');
});
