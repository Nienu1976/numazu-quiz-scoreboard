// スラッシュ担当端末の動作（DOM に依存しない）。記録は必ず端末内に保存し、中継への送信は「できれば」。
import { relayCall, normalizeRelayUrl, type RelayConfig } from '../shared/slashClient';
import { SlashStore, newCid } from './store';
import { lengthOf, clampPos } from './text';

export type ConnKind = 'off' | 'ok' | 'quiet' | 'error';
export interface Conn { kind: ConnKind; message: string }
export interface ScoreState { known: boolean; qno: number; active: boolean; label: string; ageMs: number | null }

/** 得点表示PCからの状態更新がこれより古ければ「見えない」とみなす（操作画面は約10秒ごとに送る） */
export const SCORE_STALE_MS = 30_000;
/** スラッシュが無い問題も投影できるよう、問題文と解答を先に送っておく問題数（いまの問題＋次の問題） */
export const PRELOAD_AHEAD = 1;
/** いまの問題の問題文は、この間隔で送り直す（操作画面の再読み込み後も拾えるように。中継の初回取得は30秒分） */
export const PRELOAD_RESEND_MS = 25_000;

interface Deps { fetch?: typeof fetch; now?: () => Date; timeoutMs?: number }

export class SlashSession {
  score: ScoreState = { known: false, qno: 0, active: false, label: '', ageMs: null };
  conn: Conn = { kind: 'off', message: '' };
  manualQno: number | null = null;
  private lastActiveQno: number | null = null;
  private chain: Promise<void> = Promise.resolve();
  private ticking = false;
  private preSent = new Map<string, number>(); // 先に送った問題文（番号・本文・解答ごとの送信時刻）
  onChange: () => void = () => undefined;

  constructor(public store: SlashStore, private deps: Deps = {}) {}

  get cfg(): RelayConfig { return { url: this.store.settings.url, key: this.store.settings.key }; }
  get configured() { return !!normalizeRelayUrl(this.store.settings.url) && !!this.store.settings.key.trim(); }

  /** いま扱う問題番号。中継で得点表示の問題に追従。手で前後したら、次に得点表示の問題が変わるまでその番号 */
  get currentQno(): number {
    if (this.manualQno !== null) return this.manualQno;
    if (this.score.active) return this.score.qno;
    return this.lastActiveQno ?? [...this.store.questions.keys()].sort((a, b) => a - b)[0] ?? 1;
  }
  get currentText(): string | null { return this.store.questions.get(this.currentQno) ?? null; }
  get following() { return this.manualQno === null && this.score.active && this.conn.kind !== 'error'; }

  goto(qno: number) { this.manualQno = Math.max(1, Math.min(9999, Math.floor(qno))); this.onChange(); }
  next() { this.goto(this.currentQno + 1); }
  prev() { this.goto(this.currentQno - 1); }
  followScore() { this.manualQno = null; this.onChange(); }

  // ---- 記録 ----
  /** 文字をタップ: index 番目の文字の直後にスラッシュ（pos = index+1）。中継へは非同期で送る */
  tap(index: number) { return this.mark(index + 1); }
  /** 読み切り（全文） */
  full() { const t = this.currentText; return t ? this.mark(lengthOf(t)) : false; }
  /** 先頭（1文字も読まれる前に早押し） */
  head() { return this.mark(0); }
  private mark(pos: number): boolean {
    const t = this.currentText;
    if (t === null) return false;
    this.store.record(this.currentQno, t, clampPos(t, pos), this.deps.now?.());
    this.onChange();
    void this.flush();
    return true;
  }
  /** スルー: 記録しない（記録済みなら消す）。次の問題へ */
  skip() { this.store.clear(this.currentQno); this.next(); }
  undo() { this.store.clear(this.currentQno); this.onChange(); }

  // ---- 通信 ----
  /** 数秒ごとに呼ぶ。状態の取得と未送信の再送。例外は投げない */
  tick(): Promise<void> {
    if (this.ticking) return this.chain; // 通信中の重ね掛けはしない
    this.ticking = true;
    return this.enqueue(async () => {
      try {
        if (!this.configured) { this.setConn('off', ''); return; }
        const r = await relayCall<{ known: boolean; qno: number; active: boolean; label: string; ageMs: number | null }>(this.cfg, 'GET', 'state', {}, { fetch: this.deps.fetch, timeoutMs: this.deps.timeoutMs });
        if (r.ok && r.data) {
          const prev = this.score;
          this.score = { known: r.data.known, qno: r.data.qno, active: r.data.active, label: r.data.label, ageMs: r.data.ageMs };
          if (this.score.active) {
            if (prev.qno !== this.score.qno || !prev.active) this.manualQno = null; // 得点表示の問題が進んだら追従に戻す
            this.lastActiveQno = this.score.qno;
          }
          const alive = r.data.known && r.data.ageMs !== null && r.data.ageMs < SCORE_STALE_MS;
          this.setConn(alive ? 'ok' : 'quiet', alive ? 'つながっています' : r.data.known ? '中継はつながっています。得点表示PCからの更新が止まっています' : '中継はつながっています。得点表示PCがまだ接続していません');
        } else {
          this.setConn('error', r.error ?? 'つながりません');
        }
        if (r.ok || this.store.outbox.length) await this.flushInner();
        if (r.ok) await this.preload(); // スラッシュの記録を先に送ってから
      } catch { this.setConn('error', 'つながりません'); }
      finally { this.ticking = false; }
    });
  }

  /** 未送信を送る（タップ直後に呼ぶ）。通信中なら終わるのを待ってから送る */
  flush(): Promise<void> {
    if (!this.configured) return Promise.resolve();
    return this.enqueue(async () => { try { await this.flushInner(); } catch { /* 記録は端末内にある */ } });
  }
  private enqueue(fn: () => Promise<void>): Promise<void> {
    const p = this.chain.then(fn, fn).catch(() => undefined);
    this.chain = p;
    return p;
  }
  private async flushInner() {
    for (const item of [...this.store.outbox]) {
      const r = await relayCall(this.cfg, 'POST', 'events', { body: item }, { fetch: this.deps.fetch, timeoutMs: this.deps.timeoutMs });
      if (r.ok) { this.store.ack(item.cid); this.onChange(); continue; }
      if (r.status === 422 || r.status === 413) { this.store.drop(item.cid); this.onChange(); continue; } // 再送しても通らない内容
      if (r.status !== 429) this.setConn('error', r.error ?? 'つながりません');
      break; // 順番を保つため、失敗したらそこで止める
    }
  }
  /** 得点表示の「いまの問題」の問題文と解答を、スラッシュ無し（pos=-1）で中継へ送る。記録・未送信には残さない */
  private async preload() {
    if (!this.score.active || this.conn.kind !== 'ok') return;
    const now = this.deps.now?.().getTime() ?? Date.now();
    for (let i = 0; i <= PRELOAD_AHEAD; i++) {
      const qno = this.score.qno + i;
      const text = this.store.questions.get(qno);
      if (text === undefined) continue;
      const answer = this.store.answers.get(qno);
      const key = JSON.stringify([qno, text, answer ?? '']);
      const last = this.preSent.get(key);
      if (last !== undefined && !(i === 0 && now - last >= PRELOAD_RESEND_MS)) continue;
      const body = { cid: newCid(), qno, text, pos: -1, ...(answer ? { answer } : {}) };
      const r = await relayCall(this.cfg, 'POST', 'events', { body }, { fetch: this.deps.fetch, timeoutMs: this.deps.timeoutMs });
      if (!r.ok && r.status !== 422 && r.status !== 413) break; // 次の周期でやり直す
      this.preSent.set(key, now);
    }
  }
  private setConn(kind: ConnKind, message: string) {
    // 得点表示PCが見えるようになった時は、問題文を送り直す（操作画面が中継をオンにする前に送った分は届かないため）
    if (kind === 'ok' && this.conn.kind !== 'ok') this.preSent.clear();
    if (this.conn.kind === kind && this.conn.message === message) { this.onChange(); return; }
    this.conn = { kind, message };
    this.onChange();
  }
}
