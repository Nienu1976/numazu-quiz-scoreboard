// Googleフォームの回答CSV（エントリー行とキャンセル行が混在）→ 操作画面の参加者CSV用データへ変換する純関数。
// 仕様・フォーム設問: docs/numazu_ob_quiz_scoreboard/entry_google_form_guide.md
//  - 回答を時刻順に処理: エントリー行は追加、キャンセル行は同じメールアドレスの有効なエントリーを取消す
//  - 重複（本名＋ふりがな が同じ有効なエントリー）は先着のみ有効
//  - 有効なエントリーを先着順に並べ、定員までを参加者、超過分をキャンセル待ちとして分ける（参加者CSVには出さない）
import { parseCsv, type ParsedPlayer } from '../control/csv';

export interface GformImportOptions { capacity: number }
export interface WaitlistEntry extends ParsedPlayer { timestamp: string }
export interface GformImportResult {
  players: ParsedPlayer[];      // 定員内（先着順）。操作画面へ読み込む対象
  waitlist: WaitlistEntry[];    // 定員超過分（キャンセル待ち。繰上げは運営が手動で連絡）
  cancelledCount: number;       // キャンセルで取消された件数
  warnings: string[];           // 運営が確認すべき事項
}

type Col = 'timestamp' | 'type' | 'email' | 'realName' | 'kana' | 'displayName' | 'affiliation';
const ALIASES: Record<Col, string[]> = {
  timestamp: ['タイムスタンプ', 'timestamp'],
  type: ['お申し込みの種類', '申込の種類', '申し込みの種類', '種類', '申込種別', 'type'],
  email: ['メールアドレス', 'メール', 'email', 'emailaddress', 'mail'],
  realName: ['氏名', '氏名（本名）', '本名', 'name', 'realname'],
  kana: ['ふりがな', 'フリガナ', 'よみ', 'kana'],
  displayName: ['表示名', 'ハンドルネーム', 'ハンドル', 'displayname', 'handle'],
  affiliation: ['所属', '所属機関・学年', '所属機関', 'affiliation'],
};
const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/[\s_　]/g, '');
const normEmail = (s: string) => s.normalize('NFKC').trim().toLowerCase();
// 見出しは「氏名（本名）」「所属（所属機関・学年）」のように補足付きでも先頭一致で認識する
function findCol(header: string[], col: Col): number {
  const al = ALIASES[col].map(norm);
  let i = header.findIndex((h) => al.includes(norm(h)));
  if (i < 0) i = header.findIndex((h) => al.some((a) => a.length >= 2 && norm(h).startsWith(a)));
  return i;
}

/** 「2027/02/01 12:34:56」「2027-02-01 12:34:56」「2027/2/1 午後1:02:03」などを ms に。不明なら NaN */
export function parseTimestamp(s: string): number {
  const t = s.normalize('NFKC').trim();
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T]+(午前|午後)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (!m) return NaN;
  let h = m[5] ? Number(m[5]) : 0;
  if (m[4] === '午後' && h < 12) h += 12;
  if (m[4] === '午前' && h === 12) h = 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, m[6] ? Number(m[6]) : 0, m[7] ? Number(m[7]) : 0);
}

const dedupeKey = (realName: string, kana: string) => {
  const n = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase();
  return `${n(realName)}|${n(kana).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))}`;
};

interface Active extends ParsedPlayer { timestamp: string; ts: number; row: number; email: string }

export function importGformCsv(csvText: string, opts: GformImportOptions): GformImportResult {
  const warnings: string[] = [];
  const rows = parseCsv(csvText);
  if (rows.length === 0) return { players: [], waitlist: [], cancelledCount: 0, warnings: ['CSVが空です'] };
  const header = rows[0];
  const idx = Object.fromEntries((Object.keys(ALIASES) as Col[]).map((c) => [c, findCol(header, c)])) as Record<Col, number>;
  const missing = (['email', 'realName', 'kana', 'displayName'] as Col[]).filter((c) => idx[c] < 0);
  if (missing.length) throw new Error(`Googleフォームの回答CSVとして読めません（見出しが見つかりません: ${missing.map((c) => ALIASES[c][0]).join('、')}）`);
  const cell = (r: string[], c: Col) => (idx[c] >= 0 ? (r[idx[c]] ?? '').trim() : '');

  // 時刻順（同時刻・不明時は行順）で処理
  const body = rows.slice(1).map((r, i) => ({ r, i, ts: parseTimestamp(cell(r, 'timestamp')) }));
  if (body.some((b) => Number.isNaN(b.ts)) && idx.timestamp >= 0) warnings.push('タイムスタンプを読めない行があります。その行は行順で処理しました');
  const hasTs = idx.timestamp >= 0 && body.every((b) => !Number.isNaN(b.ts));
  if (hasTs) body.sort((a, b) => a.ts - b.ts || a.i - b.i);

  let active: Active[] = [];
  let cancelledCount = 0;
  for (const { r, i, ts } of body) {
    const rowNo = i + 2; // シート上の行番号（見出しが1行目）
    const email = normEmail(cell(r, 'email'));
    const type = cell(r, 'type');
    if (type.includes('キャンセル')) {
      const hit = active.filter((a) => a.email === email && email !== '');
      if (hit.length === 0) { warnings.push(`行${rowNo}: キャンセルに一致するエントリーがありません（メール: ${cell(r, 'email') || '空'}）。メールの表記違いかもしれません`); continue; }
      if (hit.length > 1) warnings.push(`行${rowNo}: 同じメールのエントリーが${hit.length}件あり、すべて取消しました。別人でないか確認してください`);
      active = active.filter((a) => !hit.includes(a));
      cancelledCount += hit.length;
      continue;
    }
    const realName = cell(r, 'realName');
    const kana = cell(r, 'kana');
    const displayName = cell(r, 'displayName') || realName;
    if (!realName || !email) { warnings.push(`行${rowNo}: 氏名またはメールアドレスが空のためスキップしました`); continue; }
    const key = dedupeKey(realName, kana);
    if (active.some((a) => dedupeKey(a.realName, a.kana) === key)) { warnings.push(`行${rowNo}: 氏名・ふりがなが同じエントリーが既にあるため無視しました（${realName}）`); continue; }
    active.push({ realName, kana, displayName, affiliation: cell(r, 'affiliation'), contact: cell(r, 'email'), timestamp: cell(r, 'timestamp'), ts: ts, row: rowNo, email });
  }

  const cap = Math.max(0, Math.floor(opts.capacity));
  const strip = ({ realName, kana, displayName, affiliation, contact }: Active): ParsedPlayer => ({ realName, kana, displayName, affiliation, contact });
  const players = active.slice(0, cap).map(strip);
  const waitlist = active.slice(cap).map((a) => ({ ...strip(a), timestamp: a.timestamp }));
  if (waitlist.length) warnings.push(`定員${cap}名を超えた${waitlist.length}名はキャンセル待ちです（参加者CSVには含めていません）`);
  return { players, waitlist, cancelledCount, warnings };
}

const cell2 = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** 操作画面の参加者CSV（氏名,表示名,所属,ふりがな,連絡先）に整形 */
export function playersToCsv(players: ParsedPlayer[]): string {
  const lines = ['氏名,表示名,所属,ふりがな,連絡先'];
  for (const p of players) lines.push([p.realName, p.displayName, p.affiliation, p.kana, p.contact].map(cell2).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
