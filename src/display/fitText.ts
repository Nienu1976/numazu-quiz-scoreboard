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

// ---- 名前の大きさ ----
// どの表示箇所でも「全角4文字までは基準サイズのまま」。超える行だけ、まず横幅を詰め（長体）、それでも入らなければ文字を小さくする。
/** 文字の高さを保ったまま横に詰める下限 */
export const NAME_MIN_SX = 0.72;
/** 文字を小さくする下限（これでも入らない分はさらに横に詰める。省略しない） */
export const NAME_MIN_K = 0.5;

/** natural = 基準サイズでの行の幅（2行名は長い方）。k = 文字サイズの倍率、sx = 横の倍率 */
export function nameScale(natural: number, avail: number): { k: number; sx: number } {
  if (natural <= 0 || natural <= avail) return { k: 1, sx: 1 };
  const r = avail / natural;
  const k = r >= NAME_MIN_SX ? 1 : Math.max(NAME_MIN_K, r / NAME_MIN_SX);
  return { k, sx: Math.min(1, r / k) };
}
