// 本番／リハーサルの切替。リハーサルは保存領域（localStorage・IndexedDB）を完全に別にして本番データと混ぜない。
export type Mode = 'live' | 'rehearsal';
const MODE_KEY = 'numazu-quiz-mode';

export function getMode(): Mode {
  try { return localStorage.getItem(MODE_KEY) === 'rehearsal' ? 'rehearsal' : 'live'; } catch { return 'live'; }
}
export function setMode(m: Mode) {
  try { m === 'rehearsal' ? localStorage.setItem(MODE_KEY, m) : localStorage.removeItem(MODE_KEY); } catch { /* 無効時は本番のまま */ }
}
export const storageKeyOf = (m: Mode) => (m === 'rehearsal' ? 'numazu-quiz-control-rehearsal-v1' : 'numazu-quiz-control-v1');
export const idbNameOf = (m: Mode) => (m === 'rehearsal' ? 'numazu-quiz-backup-rehearsal' : 'numazu-quiz-backup');
