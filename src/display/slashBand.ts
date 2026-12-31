// プロジェクターの上部（ヘッダーの上に重ねて）に出す「スラッシュ付き問題文」の帯。問題番号は出さない。札・3D画面・タイマーは縮めない。
// 出す: 操作画面から届いた時にアイリスイン。操作画面は、その問題が判定（正解・誤答・スルー）されるまで送らない（slashRelay.ts）。
// 消す: 7秒後（または次の問題の判定・画面の切り替え）にアイリスアウト。
import type { SlashCue } from '../shared/protocol';
import { charsOf } from '../slash/text';
import { fitLines, lineCount, type FitPass } from './fitText';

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

  /** 状態を受け取るたびに呼ぶ。問題番号が先へ進んだ（＝次の問題の判定があった）・画面が切り替わったら消す。
   *  番号が戻る（1手戻す）だけでは消さない（再判定で出し直さないため）。消したら true */
  onQuestion(qno: number): boolean {
    this.qno = qno;
    if (!this.cue) return false;
    if (this.shownQno === null) { this.shownQno = qno; return false; } // 状態を受け取る前に出したもの: ここから数える
    const gone = this.shownQno === 0 ? qno !== 0 : qno === 0 || qno > this.shownQno;
    if (gone) this.cue = null;
    return gone;
  }
  /** 判定済みの問題のスラッシュが届いた。組の終了直後（qno=0）でも出す。いまの問題以降（未判定）は出さない。表示したら true */
  onCue(cue: SlashCue, now: number): boolean {
    if (!(cue.qno >= 1)) return false;
    if (this.qno !== null && this.qno > 0 && (cue.seq ?? cue.qno) >= this.qno) return false;
    if (!cue.text || !Number.isInteger(cue.pos) || cue.pos < -1) return false;
    if (cue.pos < 0 && this.cue && this.cue.qno === cue.qno && this.cue.pos >= 0) return false; // スラッシュ入りを問題文だけで上書きしない
    this.cue = cue; this.shownAt = now; this.shownQno = this.qno;
    return true;
  }
  /** いま出すべきスラッシュ（時間切れなら null） */
  current(now: number): SlashCue | null {
    if (this.cue && now - this.shownAt >= SLASH_MAX_MS) this.cue = null;
    return this.cue;
  }
}

/** 解答の文字の大きさ（cqw）。長い解答は小さくして2行まで */
export const answerFontCqw = (len: number): number => (len <= 30 ? 2.6 : len <= 60 ? 2.1 : 1.6);

/** 問題文の文字の最大の大きさ（stage の幅 cqw 基準）。ここから実寸を測って縮める（fitText） */
export const SLASH_FONT_MAX = 3.6;

/** 問題文: まず2行（2.4cqwまで）、無理なら3行（1.9cqwまで）、それ以上の長文だけ4行以上。切らない・省略しない */
export const QUESTION_PASSES: FitPass[] = [{ lines: 2, min: 2.4 }, { lines: 3, min: 1.9 }, { lines: 5, min: 1.2 }];
/** 解答: まず1行、無理なら2行 */
export const ANSWER_PASSES: FitPass[] = [{ lines: 1, min: 2.0 }, { lines: 2, min: 1.8 }, { lines: 3, min: 1.2 }];
/** 帯の高さの上限（stage の幅に対する割合。画面の高さの約28%） */
export const SLASH_MAX_H = 0.16;

export interface SlashBandView { el: HTMLElement; update(now: number): void; onQuestion(qno: number): void; onCue(cue: SlashCue, now: number): void }

export function createSlashBand(stage: HTMLElement, state = new SlashBandState()): SlashBandView {
  const el = document.createElement('div');
  el.className = 'slashband';
  el.setAttribute('aria-live', 'off');
  el.style.setProperty('--sb-closed', irisClip(SLASH_IRIS_SHAPE, false));
  el.style.setProperty('--sb-open', irisClip(SLASH_IRIS_SHAPE, true));
  el.style.setProperty('--sb-ms', `${SLASH_IRIS_MS}ms`);
  el.innerHTML = '<div class="sb-in"><div class="sb-qa"><b class="sb-q">Q</b><div class="sb-body"><span class="sb-read"></span><i class="sb-mk" aria-label="スラッシュ"></i><span class="sb-rest"></span></div></div>'
    + '<div class="sb-ans"><b>解答</b><span class="sb-atext"></span></div></div>';
  stage.appendChild(el);
  if (/[?&]lite=1/.test(location.search)) document.body.classList.add('lite'); // 軽量モード: アニメなし（r2view.ts と同じ判定）
  const rd = el.querySelector<HTMLElement>('.sb-read')!, rest = el.querySelector<HTMLElement>('.sb-rest')!, qa = el.querySelector<HTMLElement>('.sb-qa')!, ans = el.querySelector<HTMLElement>('.sb-ans')!, atext = el.querySelector<HTMLElement>('.sb-atext')!;
  let shown: SlashCue | null = null;
  const body = el.querySelector<HTMLElement>('.sb-body')!;
  /** 帯を表示状態にしてから呼ぶ（実寸を測るため） */
  const fit = () => {
    if (!shown) return;
    const fits = (box: HTMLElement, lines: number) => lineCount(box) <= lines && box.scrollWidth <= box.clientWidth + 1;
    // 解答を先に決める（帯全体の高さに含まれるため）
    if (ans.style.display !== 'none') fitLines(answerFontCqw(charsOf(shown.answer ?? '').length), ANSWER_PASSES, (size, lines) => { ans.style.fontSize = `${size}cqw`; return fits(atext, lines); });
    fitLines(SLASH_FONT_MAX, QUESTION_PASSES, (size, lines) => {
      qa.style.fontSize = `${size}cqw`;
      return fits(body, lines) && el.offsetHeight <= stage.clientWidth * SLASH_MAX_H + 1;
    });
  };
  void document.fonts?.ready.then(fit);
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
    const p = c.pos < 0 ? cs.length : Math.min(c.pos, cs.length); // スラッシュ無しは全文を濃く出し、印を隠す
    el.querySelector<HTMLElement>('.sb-mk')!.style.display = c.pos < 0 ? 'none' : '';
    rd.textContent = cs.slice(0, p).join('');
    rest.textContent = cs.slice(p).join('');
    const a = c.answer ?? '';
    atext.textContent = a;
    ans.style.display = a ? '' : 'none';
    el.classList.add('vis');
    fit();
    void document.fonts?.ready.then(fit); // この文の文字が読み込まれたら測り直す
    if (wasShown) { el.classList.add('open'); return; } // 開いたまま文だけ差し替え
    if (noAnim()) { el.classList.add('open'); return; }
    void el.offsetWidth; // 閉じた状態を確定させてから開く（アイリスイン）
    window.requestAnimationFrame(() => el.classList.add('open'));
  };
  window.addEventListener('resize', fit);
  window.setInterval(() => update(Date.now()), 100);
  return {
    el, update,
    onQuestion: (q) => { state.onQuestion(q); update(Date.now()); },
    onCue: (c, now) => { state.onCue(c, now); update(now); },
  };
}
