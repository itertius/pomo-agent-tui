// Split a raw stdin chunk into individual keys.
// A chunk can hold several keys (fast typing, paste). Escape sequences such as
// arrows (\x1b[A, \x1bOA) stay whole; a lone Esc is its own key and must not
// swallow the key after it.
const KEY_RE = /\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Za-z]|[\s\S]/gu;

export function splitKeys(data) {
  return String(data).match(KEY_RE) || [];
}
