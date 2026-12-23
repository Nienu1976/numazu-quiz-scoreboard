// F（決勝）の優勝演出の進行。独立した部品。優勝が決まると、決着→準優勝以下→出航まで時間で自動的に進む。
// 操作は左下の「最初から再生」「最終画面へ」だけ。段は開始時刻からの経過で決めるので、
// 操作画面・表示画面を再読み込みしても演出は二重再生しない（再読み込み後は静止画面で反映）。
import { newCueId } from '../shared/cues';
import type { ChannelMessage, DisplayPayload } from '../shared/protocol';
import { buildPayload } from './payload';
import type { AppData } from './store';

const KEY = 'numazu-champ-v1';
/** 決着からの経過時間(ms)で段を進める。段0: 決着〜優勝発表、段1: 準優勝以下、段2: 出航（締め） */
export const CHAMP_STEP_AT = [0, 14_000, 23_000] as const;
export const champStepAt = (elapsed: number) => (elapsed >= CHAMP_STEP_AT[2] ? 2 : elapsed >= CHAMP_STEP_AT[1] ? 1 : 0);
interface St { unit: string; step: number; startedAt: number }
let st: St = load();
let getData: () => AppData = () => { throw new Error('mountChampion 未実行'); };
let post: (m: ChannelMessage) => void = () => undefined;
let panel: HTMLElement | null = null;

function load(): St {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? ''); if (j && typeof j.step === 'number' && typeof j.startedAt === 'number') return { unit: String(j.unit ?? ''), step: j.step | 0, startedAt: j.startedAt }; } catch { /* 初回 */ }
  return { unit: '', step: 0, startedAt: 0 };
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 保存不可でも動作は続ける */ } };

const isChampState = (p: DisplayPayload) =>
  p.stage === 'round' && p.round?.kind === 'F' && p.round.phase === 'done' && p.round.seats.some((s) => s.status === 'win');

/** 優勝演出の段を表示データへ載せる（決勝で優勝が取り消されたときは段を0に戻す。他のタブを見ている間は保つ） */
export function championPatch(p: DisplayPayload): DisplayPayload {
  if (!isChampState(p) || !p.round) { if (st.unit && p.round?.kind === 'F') { st = { unit: '', step: 0, startedAt: 0 }; save(); } return p; }
  if (st.unit !== p.round.unitKey) { st = { unit: p.round.unitKey, step: 0, startedAt: Date.now() }; save(); }
  return { ...p, round: { ...p.round, champStep: st.step } };
}

export function champSync() { render(); }

function render() {
  if (!panel) return;
  const p = buildPayload(getData());
  if (!isChampState(p)) { panel.hidden = true; return; }
  championPatch(p);
  panel.hidden = false;
  const labels = ['優勝発表', '準優勝以下', '出航（締め）'];
  const html = `<b>優勝演出（自動で進みます）</b>
    <div class="cp-steps">${labels.map((l, k) => `<span class="${k < st.step ? 'd' : k === st.step ? 'c' : ''}">${l}</span>`).join('')}</div>
    <div class="cp-row"><button data-c="replay">最初から再生</button><button data-c="skip" ${st.step >= 2 ? 'disabled' : ''}>最終画面へ</button></div>`;
  if (panel.innerHTML !== html) panel.innerHTML = html;
}

/** 段を進めて表示画面へ送る。cueStep があれば演出つき、無ければ静止画面で反映 */
function send(step: number, startedAt: number, cueStep?: number) {
  const p = buildPayload(getData());
  if (!isChampState(p) || !p.round) return;
  st = { unit: p.round.unitKey, step, startedAt }; save(); render();
  post({ type: 'state', payload: championPatch(buildPayload(getData())), ...(cueStep !== undefined ? { cues: [{ id: newCueId(), group: p.round.unitIndex, kind: 'champNext' as const, step: cueStep }] } : {}) });
}

function tick() {
  if (!st.unit) return;
  const elapsed = Date.now() - st.startedAt;
  const target = champStepAt(elapsed);
  if (target <= st.step) return;
  // 時刻どおりなら演出つき。大きく遅れたとき（再読み込み・別タブから戻った等）は静止画面で追いつく
  const onTime = target === st.step + 1 && elapsed - CHAMP_STEP_AT[target]! < 3_000;
  send(target, st.startedAt, onTime ? target : undefined);
}

export function mountChampion(opts: { getData: () => AppData; post: (m: ChannelMessage) => void }) {
  getData = opts.getData; post = opts.post;
  const css = document.createElement('style');
  css.textContent = `#champ-panel{position:fixed;left:10px;bottom:10px;z-index:50;width:min(380px,92vw);background:#0e2240;color:#f6f3ec;border:3px solid #f0b400;padding:10px 12px;font:14px/1.4 "BIZ UDPGothic",sans-serif;display:flex;flex-direction:column;gap:8px}
#champ-panel[hidden]{display:none}#champ-panel .cp-row{display:flex;gap:6px;flex-wrap:wrap}
#champ-panel button{font:700 14px "BIZ UDPGothic",sans-serif;padding:7px 10px;border:2px solid #000;background:#3ee08f;color:#141414;cursor:pointer}
#champ-panel button:disabled{opacity:.4;cursor:not-allowed}#champ-panel .cp-steps{display:flex;flex-wrap:wrap;gap:3px}
#champ-panel .cp-steps span{font-size:12px;padding:3px 5px;border:1px solid #6d7a93;color:#9aa6bd}#champ-panel .cp-steps .d{background:#d8ccad;color:#141414}#champ-panel .cp-steps .c{background:#f6f3ec;color:#141414;border-color:#fff}`;
  document.head.appendChild(css);
  panel = document.createElement('div');
  panel.id = 'champ-panel';
  panel.hidden = true;
  document.body.appendChild(panel);
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    if (b.dataset.c === 'replay') send(0, Date.now(), 0);
    else if (b.dataset.c === 'skip') send(2, Date.now() - CHAMP_STEP_AT[2]);
  });
  window.setInterval(tick, 250);
  render();
}
