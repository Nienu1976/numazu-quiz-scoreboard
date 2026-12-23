import { eventLines, listName } from './validate';
import type { EntryRow } from './types';

// 操作画面（src/control/csv.ts）の読込形式。UTF-8(BOM付き)・CRLF。
// 表示名・表示名2 = 当日使用する名前の1行目・2行目（ハンドルネームは2行目が空）。
// リスト表示名 = 参加者リストに出している名前。既存5列の順は変えず、追加分は末尾に置く
export const CSV_HEADER = ['氏名', '表示名', '所属', 'ふりがな', '連絡先', '表示名2', 'リスト表示名'];

/** 表計算ソフトで開いたときの数式実行を防ぐ（先頭が = @ タブ、または記号+数字以外の +/-） */
export function neutralizeFormula(v: string): string {
  if (/^[=@\t\r]/.test(v) || /^[+\-][^0-9\s]/.test(v)) return `'${v}`;
  return v;
}
export function csvCell(v: string): string {
  const s = neutralizeFormula(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(rows: Pick<EntryRow, 'real_name' | 'display_name' | 'ki' | 'kana' | 'contact' | 'family_name' | 'given_name' | 'use_real_name' | 'list_same_as_event' | 'list_name'>[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const r of rows) {
    const d = eventLines(r);
    lines.push([r.real_name, d.displayName, r.ki, r.kana, r.contact, d.displayName2, listName(r)].map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}
