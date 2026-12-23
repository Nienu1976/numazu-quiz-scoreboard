// 担当端末の保存（localStorage）。問題文・記録・中継へ未送信のスラッシュ・接続設定。
// 記録は必ず端末内に残す（中継が落ちても消えない）。ストレージが使えない時は失敗を返し、メモリ上では動く。
import { insertSlash, lengthOf } from './text';
import type { Question } from './questions';

export interface SlashRecord { qno: number; text: string; pos: number; at: string; cid: string; answer?: string }
export interface OutboxItem { cid: string; qno: number; text: string; pos: number; answer?: string }
export interface Settings { url: string; key: string }

const K = { a: 'numazu-slash-answers-v1', q: 'numazu-slash-questions-v1', r: 'numazu-slash-records-v1', o: 'numazu-slash-outbox-v1', s: 'numazu-slash-settings-v1' };

export class SlashStore {
  questions = new Map<number, string>();
  answers = new Map<number, string>();
  records = new Map<number, SlashRecord>();
  outbox: OutboxItem[] = [];
  settings: Settings = { url: '', key: '' };
  /** 直近の保存に失敗したか（容量不足・保存禁止）。UI で警告する */
  saveFailed = false;

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeLocal()) { this.load(); }

  private read<T>(k: string, fb: T): T {
    try { const s = this.storage?.getItem(k); return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
  }
  private write(k: string, v: unknown) {
    try { this.storage?.setItem(k, JSON.stringify(v)); return true; } catch { this.saveFailed = true; return false; }
  }
  load() {
    this.questions = new Map(this.read<[number, string][]>(K.q, []));
    this.answers = new Map(this.read<[number, string][]>(K.a, []));
    this.records = new Map(this.read<SlashRecord[]>(K.r, []).map((r) => [r.qno, r]));
    this.outbox = this.read<OutboxItem[]>(K.o, []);
    this.settings = { url: '', key: '', ...this.read<Partial<Settings>>(K.s, {}) };
  }

  setQuestions(list: Question[]) {
    this.questions = new Map(list.map((q) => [q.qno, q.text]));
    this.answers = new Map(list.flatMap((q) => (q.answer ? [[q.qno, q.answer] as [number, string]] : [])));
    const a = this.write(K.a, [...this.answers]);
    return this.write(K.q, [...this.questions]) && a;
  }
  setSettings(s: Partial<Settings>) { this.settings = { ...this.settings, ...s }; return this.write(K.s, this.settings); }

  /** スラッシュを記録（同じ問題は上書き＝やり直し）。中継へ送る分を outbox に積む */
  record(qno: number, text: string, pos: number, now = new Date(), cid = newCid()): SlashRecord {
    const ans = this.answers.get(qno);
    const a = ans ? { answer: ans } : {};
    const r: SlashRecord = { qno, text, pos, at: now.toISOString(), cid, ...a };
    this.records.set(qno, r);
    this.outbox = [...this.outbox.filter((o) => o.qno !== qno), { cid, qno, text, pos, ...a }]; // 同じ問題の古い未送信は捨てる
    this.write(K.r, [...this.records.values()]);
    this.write(K.o, this.outbox);
    return r;
  }
  /** やり直し（記録を消す）。送信済みの分は中継側に残るが、次のタップで上書きされる */
  clear(qno: number) {
    this.records.delete(qno);
    this.outbox = this.outbox.filter((o) => o.qno !== qno);
    this.write(K.r, [...this.records.values()]);
    this.write(K.o, this.outbox);
  }
  ack(cid: string) {
    this.outbox = this.outbox.filter((o) => o.cid !== cid);
    this.write(K.o, this.outbox);
  }
  /** 中継が受け付けない内容（検証エラー）は再送しても無駄なので捨てる */
  drop(cid: string) { this.ack(cid); }

  clearRecords() {
    this.records.clear(); this.outbox = [];
    this.write(K.r, []); this.write(K.o, []);
  }

  /** 書き出し用CSV。列: 問題番号, 問題文, 解答, スラッシュ位置(文字数), スラッシュ入り問題文, 記録時刻。先頭にBOM（Excel対策） */
  exportCsv(): string {
    const esc = (v: string | number) => { const s = String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [...this.records.values()].sort((a, b) => a.qno - b.qno);
    const lines = ['問題番号,問題文,解答,スラッシュ位置(文字数),スラッシュ入り問題文,記録時刻']
      .concat(rows.map((r) => [r.qno, r.text, r.answer ?? '', Math.min(r.pos, lengthOf(r.text)), insertSlash(r.text, r.pos), r.at].map(esc).join(',')));
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }
}

function safeLocal(): Storage | null { try { return localStorage; } catch { return null; } }
let n = 0;
const RUN = Math.random().toString(36).slice(2, 8);
export const newCid = () => `s${Date.now().toString(36)}${RUN}${(++n).toString(36)}`;
