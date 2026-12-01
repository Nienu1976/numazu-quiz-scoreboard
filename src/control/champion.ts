// F（決勝）の優勝演出の操作パネル。独立した部品。決着後（優勝者が決まった組）にだけ画面右下に出る。
// ①〜⑤は決着の瞬間に自動再生される。ここでは ⑥準優勝以下 → ⑦出航 を「次へ」で進める（司会のコメントに合わせる）。
import { newCueId } from '../shared/cues';
import type { ChannelMessage, DisplayPayload } from '../shared/protocol';
import { buildPayload } from './payload';
import type { AppData } from './store';

const KEY = 'numazu-champ-v1';
interface St { unit: string; step: number }
let st: St = load();
let getData: () => AppData = () => { throw new Error('mountChampion 未実行'); };
let post: (m: ChannelMessage) => void = () => undefined;
let panel: HTMLElement | null = null;

function load(): St {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? ''); if (j && typeof j.step === 'number') return { unit: String(j.unit ?? ''), step: j.step | 0 }; } catch { /* 初回 */ }
  return { unit: '', step: 0 };
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 保存不可でも動作は続ける */ } };

const isChampState = (p: DisplayPayload) =>
  p.stage === 'round' && p.round?.kind === 'F' && p.round.phase === 'done' && p.round.seats.some((s) => s.status === 'win');

/** 優勝演出の段を表示データへ載せる（優勝が決まっていないときは何もしない・段は0に戻す） */
export function championPatch(p: DisplayPayload): DisplayPayload {
  if (!isChampState(p) || !p.round) { if (st.step !== 0) { st = { unit: '', step: 0 }; save(); } return p; }
  if (st.unit !== p.round.unitKey) { st = { unit: p.round.unitKey, step: 0 }; save(); }
  return { ...p, round: { ...p.round, champStep: st.step } };
}

export function champSync() { render(); }

function render() {
  if (!panel) return;
  const p = buildPayload(getData());
  if (!isChampState(p)) { panel.hidden = true; return; }
  championPatch(p);
  panel.hidden = false;
  const labels = ['優勝発表（自動再生済み）', '準優勝以下', '出航（締め）'];
  panel.innerHTML = `<b>優勝演出</b>
    <div class="cp-row"><button data-c="next" ${st.step >= 2 ? 'disabled' : ''}>次へ：${labels[st.step + 1] ?? '（最後）'}</button><button data-c="prev" ${st.step <= 0 ? 'disabled' : ''}>1つ戻る</button></div>
    <div class="cp-steps">${labels.map((l, k) => `<span class="${k < st.step ? 'd' : k === st.step ? 'c' : ''}">${l}</span>`).join('')}</div>`;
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
    const p = buildPayload(getData());
    if (!isChampState(p) || !p.round) return;
    if (b.dataset.c === 'next' && st.step < 2) {
      st = { unit: p.round.unitKey, step: st.step + 1 }; save(); render();
      const q = championPatch(buildPayload(getData()));
      post({ type: 'state', payload: q, cues: [{ id: newCueId(), group: p.round.unitIndex, kind: 'champNext', step: st.step }] });
    } else if (b.dataset.c === 'prev' && st.step > 0) {
      st = { unit: p.round.unitKey, step: st.step - 1 }; save(); render();
      post({ type: 'state', payload: championPatch(buildPayload(getData())) }); // 戻りは演出なし
    }
  });
  render();
}
