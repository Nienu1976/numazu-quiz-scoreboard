import { describe, expect, it, vi } from 'vitest';
import { SlashRelay, RESEND_WINDOW_MS, HEARTBEAT_MS } from '../slashRelay';
import { slashTargetOf } from '../../shared/slashTarget';
import { buildPayload } from '../payload';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, r2Undo, lastJudgedQno, type AppData } from '../store';
import type { ChannelMessage } from '../../shared/protocol';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
/** 通し番号 101〜n を順に判定した状態 */
const upTo = (n: number) => Array.from({ length: Math.max(0, n - 100) }, (_, i) => 101 + i);
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

function mk(handler: (url: string, init: RequestInit) => Response | Promise<Response> = () => res(200, { ok: true, lastId: 0, events: [] }), on = true) {
  const posted: ChannelMessage[] = [];
  const calls: { url: string; init: RequestInit }[] = [];
  let now = 1_000_000;
  const f = vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return handler(url, init); });
  const storage = mem();
  if (on) storage.setItem('numazu-quiz-slash-relay-v1', JSON.stringify({ on: true, url: 'https://relay.test', key: '合言葉' }));
  const r = new SlashRelay({ post: (m) => posted.push(m), fetch: f as unknown as typeof fetch, now: () => now, storage, timeoutMs: 50 }); // start() しない＝タイマーなし。テストから手動で動かす
  return { r, posted, calls, f, tick: (ms: number) => { now += ms; } };
}
const ev = (id: number, o: Record<string, unknown> = {}) => ({ id, cid: `cid-${id}`, qno: 105, text: 'あいうえお', pos: 2, ...o });

describe('スラッシュ中継: 既定はオフ', () => {
  it('オフの間は一切通信しない（設定が揃っていても）', async () => {
    const { r, f } = mk(undefined, false);
    r.setPrefs({ on: false, url: 'https://relay.test', key: 'k' });
    r.setTarget({ qno: 3, active: true, label: '2R' });
    await r.pollOnce(); await r.pushIfNeeded(true);
    expect(f).not.toHaveBeenCalled();
    expect(r.status.kind).toBe('off');
  });
  it('オンでも設定が足りなければ「未設定」で通信しない', async () => {
    const { r, f } = mk(undefined, false);
    r.setPrefs({ on: true, url: '', key: '' });
    r.setTarget({ qno: 3, active: true, label: '2R' }); await r.pollOnce();
    expect(f).not.toHaveBeenCalled(); expect(r.status.kind).toBe('unset');
  });
  it('設定は保存され、次回起動で復元（既定の既存データには影響しない）', () => {
    const st = mem();
    const a = new SlashRelay({ post: () => undefined, storage: st });
    a.setPrefs({ on: true, url: 'https://x.test', key: 'k' }); a.stop();
    const b = new SlashRelay({ post: () => undefined, storage: st });
    expect(b.prefs).toEqual({ on: true, url: 'https://x.test', key: 'k' }); b.stop();
  });
});

describe('スラッシュ中継: 得点表示 → 中継', () => {
  it('いまの問題番号を送る。同じ内容は重ねて送らず、変わったら送る。心拍で送り直す', async () => {
    const { r, calls, tick } = mk();
    const states = () => calls.filter((c) => c.url.endsWith('/api/slash/state'));
    r.setTarget({ qno: 105, active: true, label: '2R 第1組' }); await flush();
    expect(states()).toHaveLength(1);
    expect(JSON.parse(states()[0]!.init.body as string)).toEqual({ qno: 105, active: true, label: '2R 第1組' });
    expect((states()[0]!.init.headers as Record<string, string>)['x-slash-key']).toBe(encodeURIComponent('合言葉'));
    r.setTarget({ qno: 105, active: true, label: '2R 第1組' }); await flush();
    expect(states()).toHaveLength(1);
    r.setTarget({ qno: 106, active: true, label: '2R 第1組' }); await flush();
    expect(states()).toHaveLength(2);
    tick(HEARTBEAT_MS + 1); await r.pushIfNeeded(false);
    expect(states()).toHaveLength(3);
    expect(r.status.kind).toBe('ok');
  });
  it('送信中に問題が進んだら、終わり次第すぐ最新を送る', async () => {
    let release: (v: Response) => void = () => undefined;
    let n = 0;
    const { r, calls } = mk(() => (++n === 1 ? new Promise<Response>((ok) => { release = ok; }) : res(200, { ok: true })));
    r.setTarget({ qno: 1, active: true, label: 'a' });
    r.setTarget({ qno: 2, active: true, label: 'a' });
    release(res(200, { ok: true })); await flush();
    expect(calls.map((c) => JSON.parse(c.init.body as string).qno)).toEqual([1, 2]);
  });
  it('ペーパー・対象外は active:false で送る', async () => {
    const { r, calls } = mk();
    r.setTarget(slashTargetOf({ v: 1, at: 0, stage: 'r1' })); await flush();
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ qno: 0, active: false });
  });
});

describe('スラッシュ中継: 中継 → 表示画面への転送', () => {
  it('届いたスラッシュを ID 付きで BroadcastChannel に流す。カーソルを進めて二重転送しない', async () => {
    let batch: unknown[] = [ev(1), ev(2, { qno: 106, pos: 0 })];
    const { r, posted, calls } = mk(() => res(200, { ok: true, lastId: 2, events: batch }));
    r.setJudged(upTo(106));
    await r.pollOnce();
    expect(posted.map((m) => m.type === 'slash' && m.cue)).toEqual([
      { id: 'cid-1', qno: 105, text: 'あいうえお', pos: 2 }, { id: 'cid-2', qno: 106, text: 'あいうえお', pos: 0 }]);
    expect(calls[0]!.url).not.toContain('after=');
    batch = [];
    await r.pollOnce();
    expect(calls[1]!.url).toContain('after=2');
    expect(posted).toHaveLength(2);
    expect(r.status.lastSlash).toMatchObject({ qno: 106, pos: 0 });
  });
  it('想定外の中身（型が違う）は転送しない', async () => {
    const { r, posted } = mk(() => res(200, { ok: true, lastId: 3, events: [{ id: 3, cid: 5, qno: 'x', text: 1, pos: 'a' }, ev(4, { text: undefined })] }));
    r.setJudged(upTo(106));
    await r.pollOnce();
    expect(posted).toEqual([]);
  });
  it('表示画面が再読み込みされた時（hello）、直近30秒以内なら再送し、古ければ送らない', async () => {
    const { r, posted, tick } = mk(() => res(200, { ok: true, lastId: 1, events: [ev(1)] }));
    r.setJudged(upTo(106));
    await r.pollOnce();
    posted.length = 0;
    tick(5000); r.resendLast();
    expect(posted).toHaveLength(1);
    posted.length = 0;
    tick(RESEND_WINDOW_MS); r.resendLast();
    expect(posted).toHaveLength(0);
  });
});

describe('スラッシュ中継: 判定ボタンで投影', () => {
  const ids = (p: ChannelMessage[]) => p.map((m) => m.type === 'slash' && m.cue.id);
  it('判定前は出さず、判定されたら解答付きで1回だけ出す。1手戻す→再判定でも出し直さない', async () => {
    const { r, posted } = mk(() => res(200, { ok: true, lastId: 1, events: [ev(1, { answer: 'こたえ' })] }));
    r.setJudged(upTo(104));
    await r.pollOnce();
    expect(posted).toEqual([]);
    expect(r.status.lastSlash).toMatchObject({ held: true });
    r.setJudged(upTo(105));
    expect(posted).toEqual([{ type: 'slash', cue: { id: 'cid-1', qno: 105, text: 'あいうえお', pos: 2, answer: 'こたえ' } }]);
    r.setJudged(upTo(104)); r.resendLast(); r.setJudged(upTo(105)); await r.pollOnce();
    expect(posted).toHaveLength(1);
  });
  it('次の問題のスラッシュが来ても判定前のものは出さない。判定後に届いた分はすぐ出す', async () => {
    let batch = [ev(2, { qno: 106 })];
    const { r, posted } = mk(() => res(200, { ok: true, lastId: 9, events: batch }));
    r.setJudged(upTo(105));
    await r.pollOnce();
    expect(posted).toEqual([]);
    batch = [ev(3, { qno: 105 })];
    await r.pollOnce();
    expect(ids(posted)).toEqual(['cid-3']);
    r.setJudged(upTo(106));
    expect(ids(posted)).toEqual(['cid-3', 'cid-2']);
  });
  it('欠番にした問題のスラッシュは出さない。1手戻して判定されたら出す', async () => {
    const { r, posted } = mk(() => res(200, { ok: true, lastId: 1, events: [ev(1)] }));
    r.setJudged(upTo(104));
    await r.pollOnce();
    r.setJudged([...upTo(104), 0]); // 105問目を取り消した
    expect(posted).toEqual([]);
    await r.pollOnce();
    expect(posted).toEqual([]);
    r.setJudged(upTo(104));
    r.setJudged(upTo(105));
    expect(ids(posted)).toEqual(['cid-1']);
  });
  it('ペーパーの番号（100以下）は出さない', async () => {
    const { r, posted } = mk(() => res(200, { ok: true, lastId: 1, events: [ev(1, { qno: 5 })] }));
    r.setJudged(upTo(120)); await r.pollOnce();
    expect(posted).toEqual([]);
  });
  it('lastJudgedQno: 正解・誤答・スルーで進み、1手戻すで戻る', () => {
    let d = addPlayers(emptyData(), Array.from({ length: 24 }, (_, i) => ({ displayName: `名${i}`, affiliation: '', realName: '', kana: '', contact: '' })));
    d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
    d = makeGroups(r1Dispatch(d, { type: 'finalize' }), 2);
    expect(lastJudgedQno(d)).toBe(100);
    const [a, b] = d.groups![0]!;
    d = r2Dispatch(d, 0, { type: 'correct', playerId: a! }); expect(lastJudgedQno(d)).toBe(101);
    d = r2Dispatch(d, 0, { type: 'wrong', playerId: b! }); expect(lastJudgedQno(d)).toBe(102);
    d = r2Dispatch(d, 0, { type: 'through' }); expect(lastJudgedQno(d)).toBe(103);
    expect(lastJudgedQno(r2Undo(d, 0))).toBe(102);
  });
});

describe('スラッシュ中継: 失敗しても得点操作を止めない', () => {
  it('通信が落ちていても例外を投げず、状態が「つながりません」になるだけ。復旧で戻る', async () => {
    let up = false;
    const { r } = mk(() => { if (!up) throw new TypeError('network down'); return res(200, { ok: true, lastId: 0, events: [] }); });
    expect(() => r.setTarget({ qno: 1, active: true, label: 'x' })).not.toThrow();
    await flush(); await r.pollOnce();
    expect(r.status.kind).toBe('error');
    up = true; await r.pushIfNeeded(true); await r.pollOnce();
    expect(r.status.kind).toBe('ok');
  });
  it('setTarget は待たずに即座に戻る（応答が永久に来なくても）', async () => {
    const { r } = mk(() => new Promise<Response>(() => undefined)); // 永久に応答しない
    const t0 = performance.now();
    r.setTarget({ qno: 1, active: true, label: 'x' });
    r.setTarget({ qno: 2, active: true, label: 'x' });
    expect(performance.now() - t0).toBeLessThan(20);
  });
  it('応答なしはタイムアウトでエラー表示になり、固まらない', async () => {
    const { r } = mk((_u, init) => new Promise<Response>((_, rej) => (init.signal as AbortSignal).addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })))));
    await r.pollOnce();
    expect(r.status.kind).toBe('error'); expect(r.status.message).toContain('時間切れ');
    await r.pollOnce(); // 次の周期も動く
  });
  it('合言葉違い(401)・未設定(503)・上限(429)はそれぞれ分かる文言', async () => {
    for (const [st, word] of [[401, '合言葉'], [503, '未設定'], [429, '速すぎ']] as const) {
      const { r } = mk(() => res(st, { error: 'x' }));
      await r.pollOnce();
      expect(r.status.kind).toBe('error'); expect(r.status.message).toContain(word);
    }
  });
  it('転送先（post）や表示更新（onStatus）が例外を出しても握りつぶす', async () => {
    const f = vi.fn(async () => res(200, { ok: true, lastId: 1, events: [ev(1)] }));
    const r = new SlashRelay({ post: () => { throw new Error('closed channel'); }, fetch: f as unknown as typeof fetch, storage: mem() });
    r.onStatus = () => { throw new Error('ui'); };
    r.prefs = { on: true, url: 'https://relay.test', key: 'k' };
    await expect(r.pollOnce()).resolves.toBeUndefined();
    expect(() => r.resendLast()).not.toThrow();
  });
  it('中継のJSONが壊れていても例外にならない', async () => {
    const { r } = mk(() => new Response('<html>oops', { status: 200 }));
    await expect(r.pollOnce()).resolves.toBeUndefined();
    expect(r.status.kind).toBe('error');
  });
});

describe('いまの問題の決め方（slashTargetOf）', () => {
  const mkData = (): AppData => {
    let d = addPlayers(emptyData(), Array.from({ length: 24 }, (_, i) => ({ displayName: `名${i}`, affiliation: '', realName: '', kana: '', contact: '' })));
    d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
    d = r1Dispatch(d, { type: 'finalize' });
    d = makeGroups(d, 2);
    return { ...d, ui: { ...d.ui, tab: 'r2', group: 0 } };
  };
  it('1R（ペーパー）は対象外', () => {
    const d = { ...mkData(), ui: { ...mkData().ui, tab: 'r1' as const } };
    expect(slashTargetOf(buildPayload(d))).toMatchObject({ active: false, qno: 0 });
  });
  it('2R 出題中は通し問題番号（ペーパー100問の次の101番から）', () => {
    const t = slashTargetOf(buildPayload(mkData()));
    expect(t.active).toBe(true); expect(t.qno).toBe(101); expect(t.label).toContain('2R');
  });
  it('2R で1問進めると次の番号になる（○×スルー等の入力で次の問題へ）', () => {
    let d = mkData();
    const p = buildPayload(d).r2!;
    d = r2Dispatch(d, 0, { type: 'through' } as never);
    const t2 = slashTargetOf(buildPayload(d));
    expect(p.questionNo).toBe(101); expect(t2.qno).toBe(102);
  });
  it('待機・コース選択・1R結果発表・ExR第1部は対象外', () => {
    expect(slashTargetOf({ v: 1, at: 0, stage: 'idle' }).active).toBe(false);
    expect(slashTargetOf({ v: 1, at: 0, stage: 'exr1', exr1: { finalized: false, advancers: [] } }).label).toContain('ペーパー');
    expect(slashTargetOf({ v: 1, at: 0, stage: 'intro' }).active).toBe(false);
    expect(slashTargetOf(undefined).active).toBe(false);
  });
});
