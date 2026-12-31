// スラッシュ中継（操作画面側）。得点表示PCの「いまの問題番号」を中継へ送り、担当端末のスラッシュを受け取って表示画面へ転送する。
// 最優先の約束: 中継の失敗・遅延・例外は得点操作に一切影響しない。
//  - すべての通信は短いタイムアウト付きで非同期。呼び出し側（操作画面）は結果を待たない
//  - 例外は握りつぶし、状態表示（status）にだけ反映する
//  - 既定はオフ。オンにしない限り通信しない
import type { ChannelMessage, SlashCue, SlashTarget } from '../shared/protocol';
import { relayCall, normalizeRelayUrl, type RelayConfig } from '../shared/slashClient';
import { sameTarget } from '../shared/slashTarget';
import { QUESTION_BASE_PAPER } from '../engine';

export interface RelayPrefs { on: boolean; url: string; key: string }
export type RelayKind = 'off' | 'unset' | 'connecting' | 'ok' | 'error';
export interface RelayStatus { kind: RelayKind; message: string; lastOkAt: number | null; lastSlash: { qno: number; text: string; pos: number; at: number; held: boolean } | null }

const PREF_KEY = 'numazu-quiz-slash-relay-v1';
export const POLL_MS = 2000;
export const HEARTBEAT_MS = 10_000;
/** 表示画面が再読み込みされた時に、直近のスラッシュを再送してよい期間 */
export const RESEND_WINDOW_MS = 30_000;

interface Deps {
  post: (m: ChannelMessage) => void;
  fetch?: typeof fetch;
  now?: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  timeoutMs?: number;
}

export class SlashRelay {
  prefs: RelayPrefs = { on: false, url: '', key: '' };
  status: RelayStatus = { kind: 'off', message: '', lastOkAt: null, lastSlash: null };
  onStatus: () => void = () => undefined;

  private target: SlashTarget | null = null;
  private sentTarget: SlashTarget | null = null;
  private sentAt = 0;
  private lastId: number | null = null;
  private lastCue: { cue: SlashCue; at: number } | null = null;
  private latest = 0; // 直近に判定した問題の、読んだ順の位置
  private judged = new Map<number, number>(); // 判定済みの問題番号（問題ファイルの番号）→ 読んだ順の位置。欠番は含まない
  private held = new Map<number, SlashCue>(); // 判定待ちのスラッシュ（問題番号ごとに最新の1件）
  private released = new Set<string>(); // 投影へ送った ID（1手戻す→再判定や再取得で二重に出さない）
  private releasedQno = new Map<number, number>(); // 投影した問題番号 → 読んだ順の位置（問題文だけの分を出し直さない）
  private pushing = false;
  private polling = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private storage: Deps['storage'];

  constructor(private deps: Deps) {
    this.storage = deps.storage === undefined ? safeLocal() : deps.storage;
    try { const s = this.storage?.getItem(PREF_KEY); if (s) this.prefs = { ...this.prefs, ...JSON.parse(s) }; } catch { /* 既定のまま */ }
    this.refreshKind();
  }
  private now() { return this.deps.now ? this.deps.now() : Date.now(); }
  private get cfg(): RelayConfig { return { url: this.prefs.url, key: this.prefs.key }; }
  get configured() { return !!normalizeRelayUrl(this.prefs.url) && !!this.prefs.key.trim(); }

  setPrefs(p: Partial<RelayPrefs>) {
    this.prefs = { ...this.prefs, ...p };
    try { this.storage?.setItem(PREF_KEY, JSON.stringify(this.prefs)); } catch { /* 保存できなくても動く */ }
    this.lastId = null; this.sentTarget = null; // 設定が変わったら最初から
    const live = this.prefs.on && this.configured;
    if (live && (this.status.kind === 'error' || this.status.kind === 'ok')) this.setStatus({ kind: 'connecting', message: '接続中…' });
    this.refreshKind();
    if (!this.prefs.on) this.held.clear();
    if (live) { this.start(); this.safe(() => void this.pushIfNeeded(true)); } else this.stop();
  }

  private refreshKind() {
    if (!this.prefs.on) this.setStatus({ kind: 'off', message: '' });
    else if (!this.configured) this.setStatus({ kind: 'unset', message: this.prefs.url ? '合言葉を入力してください' : '中継URLと合言葉を入力してください' });
    else if (this.status.kind === 'off' || this.status.kind === 'unset') this.setStatus({ kind: 'connecting', message: '接続中…' });
  }
  private setStatus(s: Partial<RelayStatus>) {
    this.status = { ...this.status, ...s };
    try { this.onStatus(); } catch { /* 表示更新の失敗も握りつぶす */ }
  }
  private safe(fn: () => void) { try { fn(); } catch { /* 得点操作を止めない */ } }

  // ---- 得点表示 → 中継 ----
  /** 表示画面へ状態を送るたびに呼ぶ（同期処理は軽い比較だけ。通信は非同期で、待たない） */
  setTarget(t: SlashTarget) {
    this.target = t;
    if (!this.prefs.on || !this.configured) return;
    this.safe(() => void this.pushIfNeeded(false));
  }

  async pushIfNeeded(force: boolean): Promise<void> {
    if (!this.prefs.on || !this.configured || !this.target || this.pushing) return;
    const stale = this.now() - this.sentAt >= HEARTBEAT_MS;
    if (!force && sameTarget(this.target, this.sentTarget) && !stale) return;
    this.pushing = true;
    const t = this.target;
    try {
      const r = await relayCall(this.cfg, 'POST', 'state', { body: t }, { fetch: this.deps.fetch, timeoutMs: this.deps.timeoutMs });
      if (r.ok) { this.sentTarget = t; this.sentAt = this.now(); this.markOk(); }
      else this.markError(r.error, r.status);
    } catch (e) { this.markError(undefined, 0, e); }
    finally {
      this.pushing = false;
      // 送信中に問題が進んでいたら、すぐ最新を送り直す（429 の時は次の周期に任せる）
      if (this.target && !sameTarget(this.target, this.sentTarget) && this.status.kind === 'ok') this.safe(() => void this.pushIfNeeded(false));
    }
  }

  // ---- 判定 → 投影 ----
  /** 操作画面の状態が変わるたびに呼ぶ。通し番号は qno まで判定（正解・誤答・スルー）済み。保留中の該当分を投影する */
  setJudged(qno: number, voided: number[] = [], envelopes: { at: number; qno: number }[] = []) {
    // 読んだ順に並べる。封筒の問題（3R-C）は通し番号を使わないので、間に挟まる
    this.judged = new Map();
    let seq = QUESTION_BASE_PAPER;
    let e = 0;
    for (let n = QUESTION_BASE_PAPER + 1; n <= qno + 1; n++) {
      for (; e < envelopes.length && envelopes[e]!.at <= n; e++) {
        seq++;
        if (envelopes[e]!.qno > 0) this.judged.set(envelopes[e]!.qno, seq);
      }
      if (n > qno) break;
      seq++;
      if (!voided.includes(n)) this.judged.set(n, seq);
    }
    this.latest = seq;
    for (const [n, seq] of this.releasedQno) if (seq > this.latest + 1) this.releasedQno.delete(n); // データの消去・復元で番号が大きく戻った場合
    const seqOf = (c: SlashCue) => this.judged.get(c.qno)!;
    const ready = [...this.held.values()].filter((c) => this.isJudged(c.qno)).sort((a, b) => seqOf(a) - seqOf(b));
    ready.forEach((c) => this.held.delete(c.qno));
    const cue = ready.pop(); // まとめて判定済みになった場合（復元など）は最後の1問だけ
    if (!cue) return;
    ready.forEach((c) => this.released.add(c.id));
    this.release(cue);
    const l = this.status.lastSlash;
    if (l && l.qno === cue.qno) this.setStatus({ lastSlash: { ...l, held: false } });
  }
  private isJudged(qno: number) { return this.judged.has(qno); }
  private release(cue: SlashCue) {
    const seq = this.judged.get(cue.qno) ?? cue.qno;
    const out: SlashCue = seq === cue.qno ? cue : { ...cue, seq };
    this.released.add(cue.id);
    this.releasedQno.set(cue.qno, seq);
    this.lastCue = { cue: out, at: this.now() };
    this.safe(() => this.deps.post({ type: 'slash', cue: out }));
  }

  // ---- 中継 → 操作画面 → 表示画面 ----
  async pollOnce(): Promise<void> {
    if (!this.prefs.on || !this.configured || this.polling) return;
    this.polling = true;
    try {
      const q = this.lastId === null ? '' : `?after=${this.lastId}`;
      const r = await relayCall<{ lastId: number; events: { id: number; cid: string; qno: number; text: string; pos: number; answer?: unknown }[] }>(this.cfg, 'GET', 'events', { query: q }, { fetch: this.deps.fetch, timeoutMs: this.deps.timeoutMs });
      if (!r.ok || !r.data) { this.markError(r.error, r.status); return; }
      this.markOk();
      const evs = Array.isArray(r.data.events) ? r.data.events : [];
      // スラッシュ（pos>=0）を先に扱う: 同じ回に届いた「問題文だけ」より優先する
      for (const e of [...evs].sort((a, b) => Number((a?.pos ?? 0) < 0) - Number((b?.pos ?? 0) < 0))) {
        if (typeof e?.cid !== 'string' || typeof e.text !== 'string' || !Number.isInteger(e.qno) || !Number.isInteger(e.pos) || e.pos < -1) continue; // 想定外の中身は転送しない
        const cue: SlashCue = { id: e.cid, qno: e.qno, text: e.text, pos: e.pos, ...(typeof e.answer === 'string' && e.answer ? { answer: e.answer } : {}) };
        if (this.released.has(cue.id)) continue;
        const judged = this.isJudged(cue.qno);
        if (cue.pos < 0) { // 問題文だけ（スラッシュ無し）。スラッシュがあればそちらを出す
          if (this.releasedQno.has(cue.qno)) continue;
          if (judged) { if (this.judged.get(cue.qno) === this.latest) this.release(cue); } // 判定に間に合わなかった直近の1問だけ後から出す
          else if (!((this.held.get(cue.qno)?.pos ?? -1) >= 0)) this.held.set(cue.qno, cue);
          continue;
        }
        this.setStatus({ lastSlash: { qno: e.qno, text: e.text, pos: e.pos, at: this.now(), held: !judged } });
        if (judged) { this.held.delete(cue.qno); this.release(cue); } // 判定後に届いた分は、届いた時点で投影
        else this.held.set(cue.qno, cue);
      }
      this.lastId = Math.max(this.lastId ?? 0, Number.isInteger(r.data.lastId) ? r.data.lastId : 0, ...evs.map((e) => (Number.isInteger(e?.id) ? e.id : 0)));
    } catch (e) { this.markError(undefined, 0, e); }
    finally { this.polling = false; }
  }

  /** 表示画面が（再）読み込みされて hello が来た時: 直近に投影したスラッシュが新しければ再送する（表示側は同じIDを二重に出さない） */
  resendLast() {
    const l = this.lastCue;
    if (!this.prefs.on || !l || !this.isJudged(l.cue.qno) || this.now() - l.at > RESEND_WINDOW_MS) return;
    this.safe(() => this.deps.post({ type: 'slash', cue: l.cue }));
  }

  // ---- 状態 ----
  private markOk() { if (this.status.kind !== 'ok') this.setStatus({ kind: 'ok', message: '', lastOkAt: this.now() }); else this.status.lastOkAt = this.now(); }
  private markError(msg?: string, status = 0, _e?: unknown) {
    const message = msg ?? 'つながりません';
    if (this.status.kind !== 'error' || this.status.message !== message) this.setStatus({ kind: 'error', message });
    void status;
  }

  start() {
    this.stop();
    if (!this.prefs.on || !this.configured) return;
    this.timers = [
      setInterval(() => this.safe(() => void this.pollOnce()), POLL_MS),
      setInterval(() => this.safe(() => void this.pushIfNeeded(false)), 3000), // 心拍（10秒ごとに送り直す）
    ];
    this.safe(() => void this.pollOnce());
  }
  stop() { this.timers.forEach(clearInterval); this.timers = []; }

  /** 操作画面ヘッダのボタンに出す短い文言 */
  label(): string {
    const k = this.status.kind;
    return k === 'off' ? 'スラッシュ中継: オフ' : k === 'unset' ? 'スラッシュ中継: 未設定' : k === 'ok' ? 'スラッシュ中継: 接続中' : k === 'connecting' ? 'スラッシュ中継: 接続中…' : 'スラッシュ中継: 切断';
  }
}

function safeLocal(): Storage | null { try { return localStorage; } catch { return null; } }
