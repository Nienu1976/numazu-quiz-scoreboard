// 問題文CSVの読み込み（列: 問題番号, 問題文）。表計算ソフトの CSV/TSV、UTF-8（BOM可）・Shift_JIS、ヘッダ有無どちらも可。
import { decodeCsvBytes, parseCsv } from '../control/csv';

export interface Question { qno: number; text: string }
export interface ParsedQuestions { questions: Question[]; warnings: string[]; header: boolean }

const NO_ALIASES = ['問題番号', '番号', '問題no', '問題no.', 'no', 'no.', '#', 'qno', 'q', '問', 'number', 'id'];
const TEXT_ALIASES = ['問題文', '問題', '本文', '文章', 'question', 'text', '問題内容'];
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_　]/g, '');
const zen2han = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 「12」「１２」「Q12」「Q.12」「第12問」「12.」「12問」などを数にする。読めなければ null */
export function parseQno(raw: string): number | null {
  const s = zen2han(raw.trim()).replace(/^[QqＱ]\.?\s*/, '').replace(/^第\s*/, '').replace(/\s*(問|番|\.|．|:|：|\))$/, '');
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}

export function parseQuestionsText(input: string): ParsedQuestions {
  const text = input.replace(/^﻿/, '');
  // 区切り: 1行目にタブがあり、カンマが無ければ TSV（表計算ソフトからのコピー）
  const first = text.split(/\r\n|\r|\n/).find((l) => l.trim() !== '') ?? '';
  const delim = first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows = parseCsv(text, delim);
  const warnings: string[] = [];
  if (!rows.length) return { questions: [], warnings: ['データがありません'], header: false };

  // ヘッダ判定: 1行目のどれかが見出し語（問題番号・問題文 など）なら見出し行
  const h = rows[0]!.map(norm);
  const hn = h.findIndex((x) => NO_ALIASES.includes(x));
  let ht = h.findIndex((x) => TEXT_ALIASES.includes(x));
  const header = (hn >= 0 || ht >= 0) && parseQno(rows[0]![0] ?? '') === null;
  const body = header ? rows.slice(1) : rows;
  if (header && ht < 0) ht = hn === 0 ? 1 : 0; // 問題文の見出しが無ければ、番号以外の列
  const oneCol = !header && rows.every((r) => r.length === 1); // 問題文だけの1列 → 上から 1,2,3…
  const noCol = header ? hn : oneCol ? -1 : 0;
  const textCol = header ? ht : oneCol ? 0 : 1;
  // 問題文の列が最後の列なら、問題文中のカンマで列が増えた分もつなげる
  const lastText = oneCol || textCol >= (header ? h.length - 1 : 1);

  const out = new Map<number, string>();
  let seq = 0;
  body.forEach((r, i) => {
    const line = i + 1 + (header ? 1 : 0);
    const qno = noCol < 0 ? ++seq : parseQno(r[noCol] ?? '');
    const t = (lastText ? r.slice(textCol).join(delim) : (r[textCol] ?? '')).replace(/[\r\n]+/g, '').trim();
    if (qno === null) { warnings.push(`${line}行目: 問題番号が読めないため飛ばしました`); return; }
    if (!t) { warnings.push(`${line}行目（問題${qno}）: 問題文が空のため飛ばしました`); return; }
    if (out.has(qno)) warnings.push(`問題${qno}が重複しています。後の行を使います`);
    out.set(qno, t);
  });
  const questions = [...out].map(([qno, t]) => ({ qno, text: t })).sort((a, b) => a.qno - b.qno);
  if (!questions.length) warnings.push('読み込める問題がありませんでした');
  return { questions, warnings, header };
}

export const parseQuestionsBytes = (buf: ArrayBuffer): ParsedQuestions => parseQuestionsText(decodeCsvBytes(buf));
