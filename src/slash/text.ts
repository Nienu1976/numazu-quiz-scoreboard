// スラッシュ位置の計算。位置は「先頭から数えた文字数（コードポイント）」。この直後にスラッシュ「／」を置く。
export const SLASH = '／';

export const charsOf = (text: string): string[] => Array.from(text);
export const lengthOf = (text: string) => charsOf(text).length;
export const clampPos = (text: string, pos: number) => Math.max(0, Math.min(lengthOf(text), Math.floor(pos)));

/** 位置 pos の直後にスラッシュを入れた文字列。pos=0 は先頭、pos=文字数 は末尾（読み切り） */
export function insertSlash(text: string, pos: number): string {
  const c = charsOf(text);
  const p = clampPos(text, pos);
  return c.slice(0, p).join('') + SLASH + c.slice(p).join('');
}
/** 読まれた部分と残りに分ける */
export function splitAt(text: string, pos: number): [string, string] {
  const c = charsOf(text);
  const p = clampPos(text, pos);
  return [c.slice(0, p).join(''), c.slice(p).join('')];
}
