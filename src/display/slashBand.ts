// プロジェクターの下部に出す「スラッシュ付き問題文」の帯。問題番号は出さない。
// 出す: そのスラッシュが届いた時（遅れて届いた前の問題の分も出す） / 消す: 次の問題の入力（○×スルー等で問題番号が進む）・対象外の画面・30秒経過。
import type { SlashCue } from '../shared/protocol';
import { charsOf } from '../slash/text';

/** 最長でもこの時間で自動的に消す */
export const SLASH_MAX_MS = 30_000;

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
   *  表示後は、次に問題番号が進んだ時（＝次の問題の入力）か30秒で消える。対象外の画面（qno=0）では出さない。表示したら true */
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
  if (len <= 34) return 2.8;
  if (len <= 60) return 2.4;
  if (len <= 90) return 2.0;
  return 1.7;
}

export interface SlashBandView { el: HTMLElement; update(now: number): void; onQuestion(qno: number): void; onCue(cue: SlashCue, now: number): void }

export function createSlashBand(stage: HTMLElement, state = new SlashBandState()): SlashBandView {
  const el = document.createElement('div');
  el.className = 'slashband';
  el.setAttribute('aria-live', 'off');
  el.innerHTML = '<div class="sb-in"><span class="sb-read"></span><i class="sb-mk" aria-label="スラッシュ"></i><span class="sb-rest"></span></div>';
  stage.appendChild(el);
  if (/[?&]lite=1/.test(location.search)) document.body.classList.add('lite'); // 軽量モード: 縮小のアニメーションなし（r2view.ts と同じ判定）
  const rd = el.querySelector<HTMLElement>('.sb-read')!, rest = el.querySelector<HTMLElement>('.sb-rest')!, inner = el.querySelector<HTMLElement>('.sb-in')!;
  let shown: SlashCue | null = null;

  const update = (now: number) => {
    const c = state.current(now);
    if (c === shown) return;
    shown = c;
    if (!c) { el.classList.remove('on'); stage.classList.remove('sb-on'); return; }
    const cs = charsOf(c.text);
    const p = Math.min(c.pos, cs.length);
    rd.textContent = cs.slice(0, p).join('');
    rest.textContent = cs.slice(p).join('');
    inner.style.fontSize = `${slashFontCqw(cs.length)}cqw`;
    el.classList.add('on');
    // 帯の高さぶんだけ、札・3D画面を縮めて上に寄せる（下段の札の点数・名前を帯が隠さないように）
    const w = stage.clientWidth;
    if (w > 0) {
      const hCqw = (el.offsetHeight / w) * 100;
      stage.style.setProperty('--sbs', String(Math.max(0.7, 1 - (hCqw + 0.4) / (w ? (stage.clientHeight / w) * 100 : 56.25))));
    }
    stage.classList.add('sb-on');
  };
  window.setInterval(() => update(Date.now()), 500);
  return {
    el, update,
    onQuestion: (q) => { state.onQuestion(q); update(Date.now()); },
    onCue: (c, now) => { state.onCue(c, now); update(now); },
  };
}
