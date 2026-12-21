// プロジェクターの上部（ヘッダーの上に重ねて）に出す「スラッシュ付き問題文」の帯。問題番号は出さない。札・3D画面・タイマーは縮めない。
// 出す: そのスラッシュが届いた時（遅れて届いた前の問題の分も出す）にアイリスイン / 消す: 7秒後（または次の問題の入力・対象外の画面）にアイリスアウト。
import type { SlashCue } from '../shared/protocol';
import { charsOf } from '../slash/text';

/** 帯を出しておく時間（この時間でアイリスアウトして消す） */
export const SLASH_MAX_MS = 7_000;
/** アイリスの形。'rect'=四角（既定。2Dで楕円を使わないため）/ 'circle'=円。ここ1か所で切り替える */
export const SLASH_IRIS_SHAPE: 'rect' | 'circle' = 'rect';
/** アイリスの開閉にかける時間 */
export const SLASH_IRIS_MS = 500;
export const irisClip = (shape: 'rect' | 'circle', open: boolean): string =>
  shape === 'circle' ? (open ? 'circle(75% at 50% 50%)' : 'circle(0% at 50% 50%)') : (open ? 'inset(0 0 0 0)' : 'inset(50% 50% 50% 50%)');

/** 表示の出し入れだけを決める（DOM なし）。questionNo は操作画面から届く「いまの問題番号」（0=スラッシュ対象外） */
export class SlashBandState {
  private cue: SlashCue | null = null;
  private shownAt = 0;
  private qno: number | null = null; // null=まだ状態を受け取っていない
  private shownQno: number | null = null; // 表示を始めた時点の「いまの問題番号」

  /** 状態を受け取るたびに呼ぶ。問題番号が変わった（＝次の問題の入力があった）・対象外になったら消す。変化があれば true */
  onQuestion(qno: number): boolean {
    this.qno = qno;
    if (this.cue && this.shownQno === null && qno !== 0) { this.shownQno = qno; return false; } // 状態を受け取る前に出したもの: ここから数える
    if (this.cue && (qno === 0 || (this.shownQno !== null && this.shownQno !== qno))) { this.cue = null; return true; }
    return false;
  }
  /** スラッシュが届いた。遅れて届いた前の問題のものも表示する（2026-12-21 ユーザー決定）。
   *  表示後は、次に問題番号が進んだ時（＝次の問題の入力）か7秒で消える。対象外の画面（qno=0）では出さない。表示したら true */
  onCue(cue: SlashCue, now: number): boolean {
    if (!(cue.qno >= 1)) return false;
    if (this.qno === 0) return false;
    if (this.qno !== null && cue.qno > this.qno) return false;
    if (!cue.text || !Number.isInteger(cue.pos) || cue.pos < 0) return false;
    this.cue = cue; this.shownAt = now; this.shownQno = this.qno;
    return true;
  }
  /** いま出すべきスラッシュ（時間切れなら null） */
  current(now: number): SlashCue | null {
    if (this.cue && now - this.shownAt >= SLASH_MAX_MS) this.cue = null;
    return this.cue;
  }
}

/** 文字数に応じて文字の大きさを決める（stage の幅 cqw 基準）。長い問題文でも最大3行に収める */
export function slashFontCqw(len: number): number {
  if (len <= 24) return 3.6;
  if (len <= 48) return 3.2;
  if (len <= 80) return 2.6;
  if (len <= 110) return 2.2;
  return 1.9;
}

export interface SlashBandView { el: HTMLElement; update(now: number): void; onQuestion(qno: number): void; onCue(cue: SlashCue, now: number): void }

export function createSlashBand(stage: HTMLElement, state = new SlashBandState()): SlashBandView {
  const el = document.createElement('div');
  el.className = 'slashband';
  el.setAttribute('aria-live', 'off');
  el.style.setProperty('--sb-closed', irisClip(SLASH_IRIS_SHAPE, false));
  el.style.setProperty('--sb-open', irisClip(SLASH_IRIS_SHAPE, true));
  el.style.setProperty('--sb-ms', `${SLASH_IRIS_MS}ms`);
  el.innerHTML = '<div class="sb-in"><span class="sb-read"></span><i class="sb-mk" aria-label="スラッシュ"></i><span class="sb-rest"></span></div>';
  stage.appendChild(el);
  if (/[?&]lite=1/.test(location.search)) document.body.classList.add('lite'); // 軽量モード: アニメなし（r2view.ts と同じ判定）
  const rd = el.querySelector<HTMLElement>('.sb-read')!, rest = el.querySelector<HTMLElement>('.sb-rest')!, inner = el.querySelector<HTMLElement>('.sb-in')!;
  let shown: SlashCue | null = null;
  let hideTimer: number | undefined;
  const noAnim = () => document.body.classList.contains('lite') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches);

  const update = (now: number) => {
    const c = state.current(now);
    if (c === shown) return;
    const wasShown = shown !== null;
    shown = c;
    if (hideTimer !== undefined) { window.clearTimeout(hideTimer); hideTimer = undefined; }
    if (!c) {
      el.classList.remove('open'); // アイリスアウト
      if (noAnim()) el.classList.remove('vis');
      else hideTimer = window.setTimeout(() => { el.classList.remove('vis'); hideTimer = undefined; }, SLASH_IRIS_MS + 30);
      return;
    }
    const cs = charsOf(c.text);
    const p = Math.min(c.pos, cs.length);
    rd.textContent = cs.slice(0, p).join('');
    rest.textContent = cs.slice(p).join('');
    inner.style.fontSize = `${slashFontCqw(cs.length)}cqw`;
    el.classList.add('vis');
    if (wasShown) { el.classList.add('open'); return; } // 開いたまま文だけ差し替え
    if (noAnim()) { el.classList.add('open'); return; }
    void el.offsetWidth; // 閉じた状態を確定させてから開く（アイリスイン）
    window.requestAnimationFrame(() => el.classList.add('open'));
  };
  window.setInterval(() => update(Date.now()), 100);
  return {
    el, update,
    onQuestion: (q) => { state.onQuestion(q); update(Date.now()); },
    onCue: (c, now) => { state.onCue(c, now); update(now); },
  };
}
