export interface EntryInput {
  familyName: string; givenName: string;
  realName: string;          // 名字＋全角スペース＋名前（自動生成）
  useRealName: boolean;      // 当日使用する名前に本名を使う
  displayName: string;       // 当日使用する名前。本名を使う場合は realName と同じ
  listSameAsEvent: boolean;  // リストに表示する名前が当日使用する名前と同じ
  listName: string;          // 同じでない場合のリスト表示名（同じなら空）
  ki: string; kana: string; contact: string;
}

export const LIMITS = { familyName: 12, givenName: 12, displayName: 20, listName: 20, ki: 30, kana: 60, contact: 100 } as const;
const LABEL: Record<keyof typeof LIMITS, string> = {
  familyName: '名字', givenName: '名前', displayName: 'ハンドルネーム', listName: 'リストに表示する名前',
  ki: '所属', kana: 'ふりがな', contact: 'メールアドレス',
};

/** 本名は「名字＋全角スペース＋名前」。名前が空（移行した旧データ）なら名字のみ */
export const joinName = (family: string, given: string) => (given ? `${family}\u3000${given}` : family);

type NameRow = { display_name: string; family_name?: string; given_name?: string; use_real_name?: number; list_same_as_event?: number; list_name?: string };

/** 当日使用する名前の2行。本名を使う人は 名字／名前、ハンドルネームの人は1行目のみ */
export function eventLines(r: NameRow): { displayName: string; displayName2: string } {
  return r.use_real_name && r.family_name
    ? { displayName: r.family_name, displayName2: r.given_name ?? '' }
    : { displayName: r.display_name, displayName2: '' };
}

/** 参加者リストに表示する名前（1つの文字列）。0005 以前の行は当日使用する名前と同じ */
export const listName = (r: NameRow) => (r.list_same_as_event === 0 ? r.list_name ?? '' : r.display_name);

/** 制御文字を除去し、前後の空白を落とす（改行・タブも除去） */
export function clean(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim();
}

/** 重複判定キー: 本名＋ふりがな。NFKC・空白除去・小文字化・カタカナ→ひらがなで表記ゆれを吸収 */
export function dedupeKey(realName: string, kana: string): string {
  const n = (s: string) => s.normalize('NFKC').replace(/[\s\u3000]/g, '').toLowerCase();
  const hira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return `${n(realName)}|${hira(n(kana))}`;
}

const KANA_RE = /^[ぁ-ゖァ-ヺー・゛゜\s　]+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** allowNoGiven: 移行した旧データ（名前が分割できなかった行）を管理ページで修正するときだけ指定する */
export function validateEntry(body: Record<string, unknown>, opts: { allowNoGiven?: boolean } = {}): { ok: true; value: EntryInput } | { ok: false; errors: Record<string, string> } {
  // チェックは true のときだけ有効（指定がなければ「本名を公開しない」側）
  const useRealName = body.useRealName === true;
  const listSameAsEvent = body.listSameAsEvent === true;
  const familyName = clean(body.familyName), givenName = clean(body.givenName);
  const realName = joinName(familyName, givenName);
  const value: EntryInput = {
    familyName, givenName, realName, useRealName,
    displayName: useRealName ? realName : clean(body.displayName),
    listSameAsEvent, listName: listSameAsEvent ? '' : clean(body.listName),
    ki: clean(body.ki), kana: clean(body.kana), contact: clean(body.contact),
  };
  const legacy = !!opts.allowNoGiven && !useRealName && !givenName;
  const errors: Record<string, string> = {};
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    if ((k === 'displayName' && useRealName) || (k === 'listName' && listSameAsEvent)) continue;
    if (legacy && k === 'givenName') continue;
    if (legacy && k === 'familyName' && value.familyName) continue; // 旧データの名字欄は本名全体なので長さを見ない
    if (!value[k]) errors[k] = `${LABEL[k]}を入力してください`;
    else if ([...value[k]].length > LIMITS[k]) errors[k] = `${LABEL[k]}は${LIMITS[k]}文字以内で入力してください`;
  }
  if (!errors.kana && !KANA_RE.test(value.kana)) errors.kana = 'ふりがなはひらがな（またはカタカナ）で入力してください';
  if (!errors.contact && !EMAIL_RE.test(value.contact)) {
    errors.contact = 'メールアドレスの形式で入力してください';
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/** メールアドレスの照合用正規化（キャンセル時の本人確認に使う） */
export const normEmail = (s: string) => s.normalize('NFKC').trim().toLowerCase();
