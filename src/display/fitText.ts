// 文字を枠に収めるための大きさ決め。描画後の実寸で「収まるか」を判定して段階的に縮める。
export interface FitPass { lines: number; min: number }

const STEP = 0.1;
/** passes を順に試し、最初に収まった大きさを返す。どれにも収まらなければ最後の下限。fits は大きさを適用して判定する */
export function fitLines(start: number, passes: FitPass[], fits: (size: number, lines: number) => boolean): number {
  let top = start;
  let last = start;
  for (const p of passes) {
    for (let i = 0; ; i++) {
      const size = Math.round((top - i * STEP) * 100) / 100;
      if (size < p.min - 1e-9) break;
      last = size;
      if (fits(size, p.lines)) return size;
    }
    top = Math.min(start, p.min);
  }
  fits(last, passes[passes.length - 1]!.lines); // 下限を適用した状態にする
  return last;
}

/** 要素がいま何行で組まれているか */
export function lineCount(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35;
  return Math.round(el.offsetHeight / lh);
}

/** 1行の枠（名前など）。はみ出す間だけ px 単位で縮める。下限でも入らなければ折り返して全部見せる（省略しない） */
export function fitOneLine(el: HTMLElement, minRatio = 0.55): void {
  el.style.fontSize = '';
  el.classList.remove('wrap');
  const base = parseFloat(getComputedStyle(el).fontSize);
  let size = base;
  while (el.scrollWidth > el.clientWidth + 1 && size > base * minRatio) {
    size -= 1;
    el.style.fontSize = `${size}px`;
  }
  if (el.scrollWidth > el.clientWidth + 1) el.classList.add('wrap');
}
