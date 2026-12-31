// バックアップ（JSON書き出し/読み込み）、記録CSV、IndexedDB の自動バックアップ世代管理。
import { getMode, idbNameOf } from './mode';
import { apply, createRound, currentQuestionNo } from '../engine';
import { calcUnits, fullName, normalizeData, type AppData } from './store';

export const BACKUP_APP = 'numazu-quiz-control';
export const KEEP_GENERATIONS = 8;

export interface BackupFile { app: typeof BACKUP_APP; version: 1; savedAt: string; data: AppData }

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) =>
  `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;

export const backupFileName = (d = new Date()) => `numazu_backup_${stamp(d)}.json`;
export const csvFileName = (d = new Date()) => `numazu_log_${stamp(d)}.csv`;

export function exportBackup(data: AppData, now = new Date()): string {
  const f: BackupFile = { app: BACKUP_APP, version: 1, savedAt: now.toISOString(), data };
  return JSON.stringify(f, null, 1);
}

/** バックアップJSONを検証して AppData を返す。不正なら理由つきでエラー */
export function parseBackup(text: string): { data: AppData; savedAt: string } {
  let f: Partial<BackupFile>;
  try { f = JSON.parse(text); } catch { throw new Error('JSONとして読めません'); }
  if (!f || f.app !== BACKUP_APP) throw new Error('このアプリのバックアップファイルではありません');
  const data = normalizeData(f.data);
  if (!data) throw new Error('バックアップの中身が壊れています');
  return { data, savedAt: String(f.savedAt ?? '') };
}

// ---- 記録CSV（1行1操作） ----
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const OP: Record<string, string> = {
  correct: '○', wrong: '×', through: 'スルー', void: '問題の取り消し（欠番）', setScore: '点数入力', finalize: '確定', abort: '打ち切り', sdStart: 'サドンデス開始',
  selectEnvelope: '封筒選択', courseRoll: 'ルーレット', courseWish: 'コース希望', courseConfirm: 'コース確定', setTieOrder: '同点並べ替え', setTieInput: '同点の決め手入力',
};

/** 出題中の問題に対する操作（問題番号を付ける） */
const QUESTION_EVENTS = new Set(['correct', 'wrong', 'through', 'void', 'selectEnvelope']);
const TIE_LABEL: Record<string, string> = { half: '前半得点', streak1: '第1連答', streak2: '第2連答', rps: 'じゃんけん' };
export function eventsCsv(d: AppData): string {
  const name = (id?: string) => { const p = d.players.find((q) => q.id === id); return p ? fullName(p) : id ?? ''; };
  const rows: unknown[][] = [['通番', 'ラウンド', '組', '操作', '対象（表示名）', '点数', '問題番号']];
  let n = 0;
  const add = (round: string, group: string, e: AppData['r1Events'][number], qno: number | '' = '') => {
    const x = e as { type: string; playerId?: string; score?: number; field?: string; value?: number | null };
    rows.push([++n, round, group, OP[x.type] ?? x.type, name(x.playerId), x.type === 'setScore' ? x.score : x.type === 'setTieInput' ? `${TIE_LABEL[x.field ?? ''] ?? ''}=${x.value ?? '消去'}` : '', qno]);
  };
  d.r1Events.forEach((e) => add('1R', '', e));
  // 早押しはプレイ順。問題番号は、その操作の時点で出題中だった通し番号
  for (const u of calcUnits(d)) {
    let s = createRound(u.init);
    for (const e of u.ref.events) {
      const next = apply(s, e);
      // 封筒選択の行は、選んだ封筒の番号（選択後の状態）で出す
      add(u.ref.stage === 'r2' ? '2R' : u.ref.kind, u.ref.label, e, QUESTION_EVENTS.has(e.type) ? currentQuestionNo(e.type === 'selectEnvelope' ? next : s) || '' : '');
      s = next;
    }
  }
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---- 世代管理（純粋関数。IndexedDB 側から使う） ----
export interface Snapshot { id?: number; savedAt: string; label: string; data: AppData }
/** 新しい順に keep 件だけ残すとき、消すべき id */
export function idsToPrune(list: Pick<Snapshot, 'id' | 'savedAt'>[], keep = KEEP_GENERATIONS): number[] {
  return [...list].sort((a, b) => (b.id ?? 0) - (a.id ?? 0)).slice(keep).map((s) => s.id!).filter((x) => x !== undefined);
}

// ---- IndexedDB ----
const STORE = 'snap';
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(idbNameOf(getMode()), 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function saveSnapshot(label: string, data: AppData): Promise<void> {
  const db = await open();
  try {
    const t = db.transaction(STORE, 'readwrite');
    const st = t.objectStore(STORE);
    st.add({ savedAt: new Date().toISOString(), label, data: structuredClone(data) } satisfies Snapshot);
    await done(t);
    const all = await listSnapshots();
    const old = idsToPrune(all);
    if (old.length) { const t2 = db.transaction(STORE, 'readwrite'); old.forEach((id) => t2.objectStore(STORE).delete(id)); await done(t2); }
  } finally { db.close(); }
}
export async function listSnapshots(): Promise<Snapshot[]> {
  const db = await open();
  try {
    const all = await req(db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Snapshot[]>);
    return all.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  } finally { db.close(); }
}

export function download(name: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
