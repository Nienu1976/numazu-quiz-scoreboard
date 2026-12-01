// 1R結果のターンオーバー発表の操作パネル。独立した部品（ほかの操作画面の状態・保存データには触れない）。
// 発表中だけ表示画面へ「発表」状態を送り、「発表を終了」で通常の2R表示に戻す。点数は送らない（順位・プレート色・表示名のみ）。
import { rank1R } from '../engine';
import { introSteps, sortIntroRows } from '../shared/intro';
import { newCueId } from '../shared/cues';
import type { ChannelMessage, DisplayPayload, IntroRow } from '../shared/protocol';
import { buildPayload } from './payload';
import { r1Finalized, r1State, type AppData } from './store';

const KEY = 'numazu-intro-v1';
interface St { active: boolean; group: number; step: number }
let st: St = load();
let getData: () => AppData = () => { throw new Error('mountIntro 未実行'); };
let post: (m: ChannelMessage) => void = () => undefined;
let panel: HTMLElement | null = null;
let userOpen: boolean | null = null; // 利用者が開閉を明示したとき（null=自動）

function load(): St {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? ''); if (j && typeof j.step === 'number') return { active: !!j.active, group: j.group | 0, step: j.step | 0 }; } catch { /* 初回 */ }
  return { active: false, group: 0, step: 0 };
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 保存不可でも動作は続ける */ } };

function rowsOf(d: AppData, g: number): IntroRow[] {
  const rk = rank1R(r1State(d));
  const byId = new Map(d.players.map((p) => [p.id, p]));
  return sortIntroRows((d.groups?.[g] ?? []).map((id) => ({
    rank: rk.ranks[id]!, displayName: byId.get(id)?.displayName ?? '', plate: rk.plates[id]!,
  })).filter((r) => r.rank));
}

/** 発表中のときだけ「発表」の表示データを返す。発表中でなければ undefined（通常の表示データを使う） */
export function introPayload(d: AppData, now = Date.now()): DisplayPayload | undefined {
  if (!st.active || !d.groups || !r1Finalized(d) || st.group >= d.groups.length) return undefined;
  const rows = rowsOf(d, st.group);
  const max = introSteps(rows).length - 1;
  return { v: 1, at: now, stage: 'intro', intro: { groupIndex: st.group, groupCount: d.groups.length, label: `第${st.group + 1}組`, step: Math.min(st.step, max), rows } };
}

function send(withCue: boolean) {
  const payload = introPayload(getData()) ?? buildPayload(getData()); // 発表を終えたら通常の表示データに戻す
  post({ type: 'state', payload, ...(withCue && payload.intro ? { cues: [{ id: newCueId(), group: st.group, kind: 'introNext' as const, step: payload.intro.step }] } : {}) });
}

function render() {
  if (!panel) return;
  const d = getData();
  const ok = !!d.groups && r1Finalized(d);
  panel.hidden = !ok;
  if (!ok) return;
  // 発表が必要な段階（発表中、または2Rタブで未開始）だけ開く。それ以外は小さなタブに折りたたむ（席の下端に重ならないように）
  const needed = st.active || (d.ui.tab === 'r2' && !d.r2Events.some((e) => e.length));
  const open = userOpen ?? needed;
  if (!open) {
    panel.innerHTML = '<button data-i="expand" class="ip-tab">1R発表 ▲</button>';
    panel.classList.add('mini');
    return;
  }
  panel.classList.remove('mini');
  const rows = rowsOf(d, st.group);
  const steps = introSteps(rows);
  const gOpts = d.groups!.map((_, i) => `<option value="${i}" ${i === st.group ? 'selected' : ''}>第${i + 1}組</option>`).join('');
  panel.innerHTML = st.active ? `
    <b>1R結果発表 第${st.group + 1}組 <button data-i="fold" class="ip-tab">▼</button></b>
    <div class="ip-row"><button data-i="next" ${st.step >= steps.length - 1 ? 'disabled' : ''}>次へ：${steps[st.step + 1]?.label ?? '（最後）'}</button>
    <button data-i="prev" ${st.step <= 0 ? 'disabled' : ''}>1つ戻る</button><button data-i="end">発表を終了</button></div>
    <div class="ip-steps">${steps.map((s, k) => `<span class="${k < st.step ? 'd' : k === st.step ? 'c' : ''}">${s.label}</span>`).join('')}</div>`
  : `<b>1R結果発表（ターンオーバー） <button data-i="fold" class="ip-tab">▼</button></b>
    <div class="ip-row"><select data-i="grp">${gOpts}</select><button data-i="start">発表開始</button></div>`;
}

export function introSync() { render(); }

export function mountIntro(opts: { getData: () => AppData; post: (m: ChannelMessage) => void }) {
  getData = opts.getData; post = opts.post;
  const css = document.createElement('style');
  css.textContent = `#intro-panel{position:fixed;right:10px;bottom:10px;z-index:50;width:min(420px,92vw);background:#0e2240;color:#f6f3ec;border:3px solid #c8102e;padding:10px 12px;font:14px/1.4 "BIZ UDPGothic",sans-serif;display:flex;flex-direction:column;gap:8px}
#intro-panel[hidden]{display:none}#intro-panel.mini{width:auto;padding:2px;border-width:2px}#intro-panel .ip-tab{padding:2px 8px;font-size:12px}#intro-panel .ip-row{display:flex;gap:6px;flex-wrap:wrap}
#intro-panel button,#intro-panel select{font:700 14px "BIZ UDPGothic",sans-serif;padding:7px 10px;border:2px solid #000;background:#f0b400;color:#141414;cursor:pointer}
#intro-panel button:disabled{opacity:.4;cursor:not-allowed}#intro-panel .ip-steps{display:flex;flex-wrap:wrap;gap:3px;max-height:96px;overflow:auto}
#intro-panel .ip-steps span{font-size:12px;padding:3px 5px;border:1px solid #6d7a93;color:#9aa6bd}#intro-panel .ip-steps .d{background:#d8ccad;color:#141414}#intro-panel .ip-steps .c{background:#f6f3ec;color:#141414;border-color:#fff}`;
  document.head.appendChild(css);
  panel = document.createElement('div');
  panel.id = 'intro-panel';
  panel.setAttribute('aria-label', '1R結果発表の操作');
  panel.hidden = true;
  document.body.appendChild(panel);
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    const d = getData();
    const max = introSteps(rowsOf(d, st.group)).length - 1;
    switch (b.dataset.i) {
      case 'expand': userOpen = true; render(); return;
      case 'fold': userOpen = false; render(); return;
      case 'start': {
        const sel = panel!.querySelector<HTMLSelectElement>('select[data-i=grp]');
        st = { active: true, group: Number(sel?.value ?? 0), step: 0 };
        save(); render(); send(false); return;
      }
      case 'next': if (st.step < max) { st.step++; save(); render(); send(true); } return; // 演出つき
      case 'prev': if (st.step > 0) { st.step--; save(); render(); send(false); } return;    // 戻りは演出なし
      case 'end': st = { ...st, active: false, step: 0 }; save(); render(); send(false); return;
    }
  });
  render();
}
