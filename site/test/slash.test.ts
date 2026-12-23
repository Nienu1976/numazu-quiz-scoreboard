import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeEnv } from './d1shim';
import { slashRequest, sha256Hex, LIMITS } from '../lib/slash';
import type { Env } from '../lib/types';

const KEY = 'ぬまづ-quiz-2027';
const GH = 'https://nienu1976.github.io';
let env: Env;
let t = 1_000_000;
beforeEach(async () => {
  env = makeEnv({ SLASH_KEY_HASHES: `${'0'.repeat(64)}, ${await sha256Hex(KEY)}` });
  t = 1_000_000;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const URL_ = (p: string) => `https://relay.example.test/api/slash/${p}`;
function req(kind: 'state' | 'events', method: string, o: { key?: string | null; body?: unknown; origin?: string; query?: string; raw?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (o.key !== null) headers['x-slash-key'] = encodeURIComponent(o.key ?? KEY);
  if (o.origin) headers.origin = o.origin;
  return new Request(URL_(kind) + (o.query ?? ''), { method, headers, ...(method === 'POST' ? { body: o.raw ?? JSON.stringify(o.body ?? {}) } : {}) });
}
const go = (kind: 'state' | 'events', method: string, o = {}) => slashRequest(req(kind, method, o), env, kind, t);
const ev = (o: Record<string, unknown> = {}) => ({ cid: 'c-0001', qno: 12, text: 'これは問題文です', pos: 3, ...o });

describe('スラッシュ中継: 認証', () => {
  it('合言葉が違う・無い・短いと拒否（401）', async () => {
    expect((await go('state', 'GET', { key: 'ちがう合言葉' })).status).toBe(401);
    expect((await go('state', 'GET', { key: null })).status).toBe(401);
    expect((await go('events', 'POST', { key: 'a', body: ev() })).status).toBe(401);
    expect((await go('state', 'GET')).status).toBe(200);
  });
  it('サーバー未設定なら 503（誰も使えない）', async () => {
    env = makeEnv();
    expect((await go('state', 'GET')).status).toBe(503);
  });
  it('キーはそのまま保存されない（部屋はハッシュ）', async () => {
    await go('state', 'POST', { body: { qno: 5, active: true, label: '2R' } });
    const row = (await env.DB.prepare('SELECT room FROM slash_room').first<{ room: string }>())!;
    expect(row.room).toBe(await sha256Hex(KEY));
    expect(JSON.stringify(row)).not.toContain(KEY);
  });
  it('別の合言葉（許可リスト内の別キー）は別の部屋', async () => {
    const k2 = 'べつの部屋の合言葉';
    env = makeEnv({ SLASH_KEY_HASHES: `${await sha256Hex(KEY)},${await sha256Hex(k2)}` });
    await go('state', 'POST', { body: { qno: 5, active: true } });
    const r = (await (await go('state', 'GET', { key: k2 })).json()) as any;
    expect(r.known).toBe(false);
  });
});

describe('スラッシュ中継: CORS', () => {
  it('既定: GitHub Pages と localhost を許可、他は 403', async () => {
    for (const o of [GH, 'http://localhost:5173', 'http://127.0.0.1:4173']) {
      const r = await go('state', 'GET', { origin: o });
      expect(r.status).toBe(200);
      expect(r.headers.get('access-control-allow-origin')).toBe(o);
    }
    const bad = await go('state', 'GET', { origin: 'https://evil.example.com' });
    expect(bad.status).toBe(403);
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });
  it('プリフライト（OPTIONS）はキー無しで 204、許可ヘッダ付き', async () => {
    const r = await go('events', 'OPTIONS', { key: null, origin: GH });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-headers')).toContain('x-slash-key');
    expect(r.headers.get('access-control-allow-methods')).toContain('POST');
    expect((await go('events', 'OPTIONS', { key: null, origin: 'https://evil.example.com' })).status).toBe(403);
  });
  it('SLASH_ALLOWED_ORIGINS で差し替えられる（localhost も明示しない限り不可）', async () => {
    env = makeEnv({ SLASH_KEY_HASHES: await sha256Hex(KEY), SLASH_ALLOWED_ORIGINS: 'https://example.org' });
    expect((await go('state', 'GET', { origin: 'https://example.org' })).status).toBe(200);
    expect((await go('state', 'GET', { origin: GH })).status).toBe(403);
    expect((await go('state', 'GET', { origin: 'http://localhost:3000' })).status).toBe(403);
  });
  it('エラー応答にも CORS ヘッダが付く（ブラウザがエラー内容を読める）', async () => {
    const r = await go('state', 'GET', { origin: GH, key: 'ちがうキーです' });
    expect(r.status).toBe(401);
    expect(r.headers.get('access-control-allow-origin')).toBe(GH);
  });
});

describe('スラッシュ中継: 状態', () => {
  it('送った問題番号を担当端末が読める。ageMs は経過時間', async () => {
    expect(((await (await go('state', 'GET')).json()) as any).known).toBe(false);
    expect((await go('state', 'POST', { body: { qno: 105, active: true, label: '2R 第1組' } })).status).toBe(200);
    t += 3000;
    const r = (await (await go('state', 'GET')).json()) as any;
    expect(r).toMatchObject({ known: true, qno: 105, active: true, label: '2R 第1組', ageMs: 3000 });
  });
  it('対象外（active:false / 番号0）', async () => {
    await go('state', 'POST', { body: { qno: 0, active: true } });
    expect(((await (await go('state', 'GET')).json()) as any).active).toBe(false);
  });
  it('不正値と過大な本文は拒否', async () => {
    expect((await go('state', 'POST', { body: { qno: -1 } })).status).toBe(422);
    expect((await go('state', 'POST', { body: { qno: 'x' } })).status).toBe(422);
    expect((await go('state', 'POST', { raw: '{oops' })).status).toBe(400);
    expect((await go('state', 'POST', { raw: JSON.stringify({ qno: 1, label: 'あ'.repeat(5000) }) })).status).toBe(413);
  });
  it('速すぎる連続更新は 429', async () => {
    await go('state', 'POST', { body: { qno: 1, active: true } });
    t += 50;
    expect((await go('state', 'POST', { body: { qno: 2, active: true } })).status).toBe(429);
    t += LIMITS.stateMinIntervalMs;
    expect((await go('state', 'POST', { body: { qno: 2, active: true } })).status).toBe(200);
  });
});

describe('スラッシュ中継: スラッシュ送受信', () => {
  it('送ったスラッシュを after で順に取れる。lastId を進めれば空', async () => {
    expect((await go('events', 'POST', { body: ev() })).status).toBe(201);
    t += 1000;
    await go('events', 'POST', { body: ev({ cid: 'c-0002', qno: 13, pos: 0 }) });
    let r = (await (await go('events', 'GET', { query: '?after=0' })).json()) as any;
    expect(r.events.map((e: any) => [e.qno, e.pos])).toEqual([[12, 3], [13, 0]]);
    expect(r.events[0]).toMatchObject({ text: 'これは問題文です', cid: 'c-0001' });
    r = (await (await go('events', 'GET', { query: `?after=${r.lastId}` })).json()) as any;
    expect(r.events).toEqual([]);
  });
  it('解答は任意。送れば返り、無ければ空。長すぎ・型違いは拒否', async () => {
    await go('events', 'POST', { body: ev({ answer: 'こたえ' }) });
    await go('events', 'POST', { body: ev({ cid: 'c-0002' }) });
    const r = (await (await go('events', 'GET', { query: '?after=0' })).json()) as any;
    expect(r.events.map((e: any) => e.answer)).toEqual(['こたえ', '']);
    for (const answer of [5, 'あ'.repeat(LIMITS.answerChars + 1)]) expect((await go('events', 'POST', { body: ev({ cid: 'c-0003', answer }) })).status).toBe(422);
  });
  it('マイグレーション 0004 の適用前でも解答なしで中継できる', async () => {
    await env.DB.prepare('ALTER TABLE slash_event DROP COLUMN answer').run();
    expect((await go('events', 'POST', { body: ev({ answer: 'こたえ' }) })).status).toBe(201);
    const r = (await (await go('events', 'GET', { query: '?after=0' })).json()) as any;
    expect(r.events).toMatchObject([{ qno: 12, answer: '' }]);
  });
  it('after 無し（初回）は直近30秒だけ', async () => {
    await go('events', 'POST', { body: ev() });
    t += 10_000;
    expect(((await (await go('events', 'GET')).json()) as any).events).toHaveLength(1);
    t += 25_000;
    expect(((await (await go('events', 'GET')).json()) as any).events).toHaveLength(0);
  });
  it('同じ cid の再送は二重に保存されない', async () => {
    await go('events', 'POST', { body: ev() });
    const r = await go('events', 'POST', { body: ev() });
    expect(((await r.json()) as any).duplicate).toBe(true);
    expect(((await (await go('events', 'GET', { query: '?after=0' })).json()) as any).events).toHaveLength(1);
  });
  it('部屋が違えば見えない', async () => {
    await go('events', 'POST', { body: ev() });
    const k2 = 'べつの部屋の合言葉';
    env.SLASH_KEY_HASHES += `,${await sha256Hex(k2)}`;
    expect(((await (await go('events', 'GET', { key: k2, query: '?after=0' })).json()) as any).events).toEqual([]);
  });
  it('pos=-1（スラッシュ無し: 問題文と解答だけ）を受け付ける', async () => {
    expect((await go('events', 'POST', { body: ev({ cid: 'c-plain', pos: -1, answer: 'こたえ' }) })).status).toBe(201);
  });
  it('入力検証: 位置が文字数超え・問題番号0・空文・長すぎ・ID不正', async () => {
    for (const bad of [ev({ pos: 99 }), ev({ pos: -2 }), ev({ qno: 0 }), ev({ text: '  ' }), ev({ text: 'あ'.repeat(LIMITS.textChars + 1), pos: 1 }), ev({ cid: 'a b' }), ev({ pos: 1.5 })]) {
      expect((await go('events', 'POST', { body: bad })).status, JSON.stringify(bad).slice(0, 60)).toBe(422);
    }
    expect((await go('events', 'POST', { body: ev({ text: 'あ'.repeat(LIMITS.textChars), pos: LIMITS.textChars }) })).status).toBe(201);
  });
  it('絵文字などの文字数はコードポイントで数える', async () => {
    expect((await go('events', 'POST', { body: ev({ text: '😀😀', pos: 2 }) })).status).toBe(201);
    expect((await go('events', 'POST', { body: ev({ cid: 'c-0009', text: '😀😀', pos: 3 }) })).status).toBe(422);
  });
  it('頻度上限: 10秒に20件まで。窓が過ぎれば再開', async () => {
    for (let i = 0; i < LIMITS.eventWindowMax; i++) expect((await go('events', 'POST', { body: ev({ cid: `c-${1000 + i}` }) })).status).toBe(201);
    expect((await go('events', 'POST', { body: ev({ cid: 'c-9999' }) })).status).toBe(429);
    t += LIMITS.eventWindowMs + 1;
    expect((await go('events', 'POST', { body: ev({ cid: 'c-9999' }) })).status).toBe(201);
  });
  it('本文が大きすぎると 413', async () => {
    expect((await go('events', 'POST', { raw: JSON.stringify(ev({ text: 'あ'.repeat(LIMITS.body) })) })).status).toBe(413);
  });
  it('古いスラッシュは新規保存時に消える', async () => {
    await go('events', 'POST', { body: ev() });
    t += LIMITS.keepMs + 1000;
    await go('events', 'POST', { body: ev({ cid: 'c-0002' }) });
    expect(((await (await go('events', 'GET', { query: '?after=0' })).json()) as any).events.map((e: any) => e.cid)).toEqual(['c-0002']);
  });
});
