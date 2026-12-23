// 名前の表示（2D の DOM と 3D のキャンバスで共通）。2行名は 1行目=名字、2行目=名前。ハンドルネームは1行。
import { nameScale } from './fitText';

export const nameLines = (line1: string, line2?: string): string[] => (line2 ? [line1, line2] : [line1]);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** 名前の枠。大きさは枠（cls 側の CSS）が決め、収まらない分だけ fitName が詰める */
export function nameHtml(lines: string[], cls: string): string {
  return `<div class="pname ${cls}${lines.length > 1 ? ' two' : ''}">${lines.map((l) => `<span class="nl">${esc(l)}</span>`).join('')}</div>`;
}

/** DOM の名前を実寸で測って収める。data-fith が付く枠は、行の高さが枠を超える場合も文字を小さくする */
export function fitName(el: HTMLElement): void {
  const rows = Array.from(el.querySelectorAll<HTMLElement>(':scope > .nl'));
  rows.forEach((r) => { r.style.fontSize = ''; r.style.transform = ''; });
  const cs = getComputedStyle(el);
  const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (!rows.length || !(avail > 0)) return; // 非表示中
  const widest = () => Math.max(...rows.map((r) => r.offsetWidth));
  const base = parseFloat(getComputedStyle(rows[0]!).fontSize);
  let { k } = nameScale(widest(), avail);
  if (el.dataset.fith !== undefined && el.parentElement) {
    const h = rows.reduce((a, r) => a + r.offsetHeight, 0);
    if (h > el.parentElement.clientHeight) k = Math.min(k, el.parentElement.clientHeight / h);
  }
  if (k < 1) rows.forEach((r) => { r.style.fontSize = `${base * k}px`; });
  const w = widest();
  if (w > avail) rows.forEach((r) => { r.style.transform = `scaleX(${Math.floor((avail / w) * 1000) / 1000})`; });
}

export const fitNames = (root: ParentNode): void => root.querySelectorAll<HTMLElement>('.pname').forEach(fitName);

/** 画面に名前が追加されたとき・フォント読込後・画面サイズ変更時に収め直す */
export function watchNames(root: HTMLElement): void {
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
    if (!(n instanceof HTMLElement)) return;
    if (n.classList.contains('pname')) fitName(n); else fitNames(n);
  }))).observe(root, { childList: true, subtree: true });
  new ResizeObserver(() => fitNames(root)).observe(root);
  document.fonts?.addEventListener('loadingdone', () => fitNames(root));
  void document.fonts?.ready.then(() => fitNames(root));
}

export interface CanvasName {
  x: number;
  maxW: number;
  font: (size: number) => string;
  /** 1行名の文字サイズと基線 */
  one: { size: number; y: number };
  /** 2行名の文字サイズと各行の基線 */
  two: { size: number; y: [number, number] };
}

/** キャンバス（3Dの札・大漁旗）に名前を描く。lines は改行区切りの文字列でもよい */
export function drawName(ctx: CanvasRenderingContext2D, lines: string | string[], o: CanvasName): void {
  const rows = typeof lines === 'string' ? lines.split('\n') : lines;
  const two = rows.length > 1;
  const base = two ? o.two.size : o.one.size;
  const widest = () => Math.max(...rows.map((r) => ctx.measureText(r).width));
  ctx.font = o.font(base);
  const { k } = nameScale(widest(), o.maxW);
  ctx.font = o.font(Math.floor(base * k));
  const sx = Math.min(1, o.maxW / (widest() || 1));
  rows.forEach((r, i) => {
    ctx.save();
    ctx.translate(o.x, two ? o.two.y[i]! : o.one.y);
    ctx.scale(sx, 1);
    ctx.fillText(r, 0, 0);
    ctx.restore();
  });
}
