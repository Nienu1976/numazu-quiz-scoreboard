// 問題文ファイル（CSV/TSV/Excel）の読み込み。CSVは UTF-8（BOM可）・Shift_JIS、ヘッダ有無どちらも可。
// 列は見出し行の名前で判断する（列順は自由）。見出しで分からない時だけ 1列目=問題番号・2列目=問題文。
// 解答列は見出し（解答・答え・正解・正答）がある時だけ使い、位置では推測しない。
import { decodeCsvBytes, parseCsv } from '../control/csv';
import { isZip, isOleFile, readXlsx } from './xlsx';

export interface Question { qno: number; text: string; answer?: string }
export interface ParsedQuestions { questions: Question[]; warnings: string[]; header: boolean; answerColumn: string | null; sheet?: string }
export const ANSWER_MAX = 200;
export const XLS_MESSAGE = '旧形式の Excel（.xls）やパスワード付きのファイルは読めません。.xlsx で保存し直すか、CSV にしてください';

// 並び順が優先順位（「問題文」と「問題」の両方があれば「問題文」）
const NO_ALIASES = ['問題番号', '番号', '問題no', '問題no.', 'no', 'no.', '#', 'qno', 'q', '問', 'number', 'id'];
const TEXT_ALIASES = ['問題文', '問題', '本文', '文章', 'question', 'text', '問題内容'];
const ANSWER_ALIASES = ['解答', '答え', '正解', '正答'];
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_]/g, '');
const zen2han = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 「12」「１２」「Q12」「Q.12」「第12問」「12.」「12問」などを数にする。読めなければ null */
export function parseQno(raw: string): number | null {
  const s = zen2han(raw.trim()).replace(/^[QqＱ]\.?\s*/, '').replace(/^第\s*/, '').replace(/\s*(問|番|\.|．|:|：|\))$/, '');
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}

const find = (h: string[], aliases: string[]) => {
  for (const a of aliases) { const i = h.indexOf(a); if (i >= 0) return i; }
  return -1;
};
/** 解答の列。完全一致を優先し、無ければ「解答（読み）」のような括弧書き付きだけを認める（「解答者」「正解数」「正答率」は拾わない） */
function findAnswer(h: string[]): number {
  const exact = find(h, ANSWER_ALIASES);
  return exact >= 0 ? exact : h.findIndex((x) => /^(解答|答え|正解|正答)[(\[【〔].*[)\]】〕]$/.test(x));
}

/** 表（行×列）から問題を読む。join: CSV の引用符なしカンマで増えた列を、最後の列につなげる（Excel では false） */
function parseRows(rows: string[][], delim: string, join: boolean): ParsedQuestions {
  const warnings: string[] = [];
  if (!rows.length) return { questions: [], warnings: ['データがありません'], header: false, answerColumn: null };

  // ヘッダ判定: 先頭10行のうち、見出し語（問題番号・問題文・解答 など）がある最初の行を見出し行とする。
  // 1行目に表題（「第1回 問題」など）がある表にも対応。見出し行より上の行は読まない
  const isHead = (r: string[]) => { const x = r.map(norm); return (find(x, NO_ALIASES) >= 0 || find(x, TEXT_ALIASES) >= 0 || findAnswer(x) >= 0) && parseQno(r[0] ?? '') === null; };
  const hi = rows.slice(0, 10).findIndex(isHead);
  const header = hi >= 0;
  const h = (header ? rows[hi]! : rows[0]!).map(norm);
  let hn = find(h, NO_ALIASES);
  let ht = find(h, TEXT_ALIASES);
  const ha = findAnswer(h);
  const body = header ? rows.slice(hi + 1) : rows;
  if (header) {
    // 見出しで分からない列は位置で補う（解答の列は使わない）
    if (ht < 0) ht = [1, 0, 2].find((i) => i !== hn && i !== ha && i < h.length) ?? 0;
    if (hn < 0 && ht !== 0 && ha !== 0 && body.some((r) => parseQno(r[0] ?? '') !== null)) hn = 0;
  }
  const ansCol = header ? ha : -1;
  const oneCol = !header && rows.every((r) => r.length === 1); // 問題文だけの1列 → 上から 1,2,3…
  const noCol = header ? hn : oneCol ? -1 : 0;
  const textCol = header ? ht : oneCol ? 0 : 1;
  const lastCol = header ? h.length - 1 : 1;
  const cell = (r: string[], col: number) => (join && col >= lastCol ? r.slice(col).join(delim) : (r[col] ?? '')).replace(/[\r\n]+/g, '').trim();
  if (!header && !oneCol && rows.some((r) => r.slice(2).some((c) => c.trim()))) {
    warnings.push(join ? '見出し行が無いため、3列目以降は問題文の続きとして読みました。解答を使うには見出し行（番号・問題文・解答）を付けてください' : '見出し行が無いため、3列目以降は読みません。解答を使うには見出し行（番号・問題文・解答）を付けてください');
  }

  const out = new Map<number, Question>();
  let seq = 0;
  body.forEach((r, i) => {
    const line = i + 1 + (header ? hi + 1 : 0);
    const qno = noCol < 0 ? ++seq : parseQno(r[noCol] ?? '');
    const t = cell(r, textCol).replace(/^[QＱ]\d{0,5}[.．]?[\s　]+/, ''); // 先頭の「Q 」は投影側で付けるので除く
    let answer = ansCol < 0 ? '' : cell(r, ansCol);
    if (qno === null) { warnings.push(`${line}行目: 問題番号が読めないため飛ばしました`); return; }
    if (!t) { warnings.push(`${line}行目（問題${qno}）: 問題文が空のため飛ばしました`); return; }
    if (out.has(qno)) warnings.push(`問題${qno}が重複しています。後の行を使います`);
    if (Array.from(answer).length > ANSWER_MAX) { answer = Array.from(answer).slice(0, ANSWER_MAX).join(''); warnings.push(`問題${qno}: 解答が長いため${ANSWER_MAX}文字で切りました`); }
    out.set(qno, answer ? { qno, text: t, answer } : { qno, text: t });
  });
  const questions = [...out.values()].sort((a, b) => a.qno - b.qno);
  if (!questions.length) warnings.push('読み込める問題がありませんでした');
  return { questions, warnings, header, answerColumn: ansCol >= 0 ? rows[0]![ansCol]!.trim() : null };
}

export function parseQuestionsText(input: string): ParsedQuestions {
  const text = input.replace(/^\uFEFF/, '');
  // 区切り: 1行目にタブがあり、カンマが無ければ TSV（表計算ソフトからのコピー）
  const first = text.split(/\r\n|\r|\n/).find((l) => l.trim() !== '') ?? '';
  const delim = first.includes('\t') && !first.includes(',') ? '\t' : ',';
  return parseRows(parseCsv(text, delim), delim, true);
}

export const parseQuestionsBytes = (buf: ArrayBuffer): ParsedQuestions => parseQuestionsText(decodeCsvBytes(buf));

/** ファイルの中身で CSV と .xlsx を見分けて読む。.xls は読めない（例外） */
export async function parseQuestionsFile(name: string, buf: ArrayBuffer): Promise<ParsedQuestions> {
  if (isOleFile(buf) || /\.xls$/i.test(name)) throw new Error(XLS_MESSAGE);
  if (!isZip(buf)) return parseQuestionsBytes(buf);
  const { sheet, rows } = await readXlsx(buf);
  return { ...parseRows(rows, ',', false), sheet };
}

/** 読み込み結果の説明（担当者向け） */
export const describeColumns = (r: ParsedQuestions) =>
  `${r.sheet !== undefined ? `シート「${r.sheet}」を読み込みました。` : ''}解答列: ${r.answerColumn !== null ? `「${r.answerColumn}」列を使用` : '見つからず（解答なしで表示します。解答を出すには見出しを「解答」「答え」「正解」「正答」にしてください）'}`;
