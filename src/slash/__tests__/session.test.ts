import { describe, expect, it, vi } from 'vitest';
import { SlashSession, SCORE_STALE_MS } from '../session';
import { SlashStore } from '../store';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function mk(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const store = new SlashStore(mem());
  store.setQuestions([{ qno: 1, text: 'あいうえお' }, { qno: 2, text: 'かきくけこ' }, { qno: 105, text: 'さしすせそ' }]);
  store.setSettings({ url: 'https://relay.test', key: '合言葉です' });
  const calls: { url: string; init: RequestInit }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return handler(url, init); });
  const s = new SlashSession(store, { fetch: f as unknown as typeof fetch, now: () => new Date('2027-03-20T00:00:00Z') });
  return { s, store, calls, f };
}
const state = (o: Record<string, unknown> = {}) => res(200, { ok: true, known: true, qno: 105, active: true, label: '2R 第1組', ageMs: 2000, ...o });

describe('担当端末（中継なし）', () => {
  it('未設定でも記録できて、通信しない', async () => {
    const { s, store, f } = mk(() => state());
    store.setSettings({ url: '', key: '' });
    s.goto(2);
    expect(s.tap(1)).toBe(true); // 「か」「き」まで
    await s.tick();
    expect(f).not.toHaveBeenCalled();
    expect(store.records.get(2)).toMatchObject({ pos: 2, text: 'かきくけこ' });
    expect(s.conn.kind).toBe('off');
  });
  it('問題文が無い番号は記録できない', () => {
    const { s } = mk(() => state());
    s.goto(999);
    expect(s.tap(0)).toBe(false); expect(s.full()).toBe(false);
  });
  it('読み切りは文字数、先頭は0、スルーは記録せず次の番号へ', () => {
    const { s, store } = mk(() => state());
    s.goto(1); s.full();
    expect(store.records.get(1)!.pos).toBe(5);
    s.goto(1); s.head();
    expect(store.records.get(1)!.pos).toBe(0);
    s.skip();
    expect(store.records.has(1)).toBe(false);
    expect(s.currentQno).toBe(2);
  });
  it('やり直しで記録が消え、タップし直すと上書き', () => {
    const { s, store } = mk(() => state());
    s.goto(1); s.tap(2); s.undo();
    expect(store.records.size).toBe(0);
    s.tap(3); s.tap(1);
    expect(store.records.get(1)!.pos).toBe(2);
    expect(store.outbox).toHaveLength(1);
  });
});

describe('担当端末（中継あり）', () => {
  it('得点表示の問題番号に追従し、手で前後できる。得点表示が進めば追従に戻る', async () => {
    let q = 105;
    const { s } = mk((url) => (url.includes('/state') ? state({ qno: q }) : res(201, { ok: true })));
    await s.tick();
    expect(s.currentQno).toBe(105); expect(s.currentText).toBe('さしすせそ'); expect(s.following).toBe(true);
    s.prev();
    expect(s.currentQno).toBe(104); expect(s.following).toBe(false);
    await s.tick(); // 同じ問題のままなら手動のまま
    expect(s.currentQno).toBe(104);
    q = 106; await s.tick();
    expect(s.currentQno).toBe(106);
    s.goto(3); s.followScore();
    expect(s.currentQno).toBe(106);
  });
  it('対象外（ペーパー等）の間は最後の問題のまま、接続状態は ok', async () => {
    let active = true;
    const { s } = mk((url) => (url.includes('/state') ? state({ active, qno: active ? 2 : 0 }) : res(201, {})));
    await s.tick();
    active = false; await s.tick();
    expect(s.currentQno).toBe(2); expect(s.score.active).toBe(false); expect(s.conn.kind).toBe('ok');
  });
  it('タップすると合言葉（URLエンコード）つきで送信され、成功で未送信が消える', async () => {
    const { s, store, calls } = mk((url) => (url.includes('/state') ? state() : res(201, { ok: true })));
    await s.tick();
    s.tap(1);
    await vi.waitFor(() => expect(store.outbox).toHaveLength(0));
    const post = calls.find((c) => c.url.endsWith('/api/slash/events') && c.init.method === 'POST' && JSON.parse(c.init.body as string).pos >= 0)!; // 問題文の先送り（pos=-1）は除く
    expect(JSON.parse(post.init.body as string)).toMatchObject({ qno: 105, text: 'さしすせそ', pos: 2 });
    expect((post.init.headers as Record<string, string>)['x-slash-key']).toBe(encodeURIComponent('合言葉です'));
    expect(store.records.get(105)!.pos).toBe(2); // 記録は残る
  });
  it('中継が落ちていても記録は残り、未送信が溜まる。復旧したら送られる', async () => {
    let up = false;
    const { s, store } = mk((url) => { if (!up) throw new TypeError('network'); return url.includes('/state') ? state() : res(201, { ok: true }); });
    await s.tick();
    expect(s.conn.kind).toBe('error');
    s.goto(1); s.tap(0); s.goto(2); s.tap(1);
    await s.flush();
    expect(store.records.size).toBe(2); expect(store.outbox).toHaveLength(2);
    up = true;
    await s.tick();
    expect(store.outbox).toHaveLength(0); expect(s.conn.kind).toBe('ok');
  });
  it('合言葉違い(401)は error・未送信は保持。内容エラー(422)は捨てて詰まらない', async () => {
    let status = 401;
    const { s, store } = mk((url) => (url.includes('/state') ? res(401, { error: 'bad_key' }) : res(status, {})));
    await s.tick();
    expect(s.conn.kind).toBe('error'); expect(s.conn.message).toContain('合言葉');
    s.goto(1); s.tap(0);
    await s.flush();
    expect(store.outbox).toHaveLength(1);
    status = 422;
    await s.flush();
    expect(store.outbox).toHaveLength(0);
  });
  it('得点表示PCの更新が止まっていたら quiet（黄）', async () => {
    const { s } = mk(() => state({ ageMs: SCORE_STALE_MS + 1 }));
    await s.tick();
    expect(s.conn.kind).toBe('quiet');
  });
  it('time out（応答なし）でも固まらず次の tick が動く', async () => {
    let hang = true;
    const { s } = mk((url, init) => hang
      ? new Promise<Response>((_, rej) => (init.signal as AbortSignal).addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))))
      : state());
    (s as unknown as { deps: { timeoutMs: number } }).deps.timeoutMs = 20;
    await s.tick();
    expect(s.conn.kind).toBe('error');
    hang = false; await s.tick();
    expect(s.conn.kind).toBe('ok');
  });
});

describe('担当端末: 問題文の先送り（スラッシュ無しでも投影できるように）', () => {
  const posts = (calls: { url: string; init: RequestInit }[]) => calls.filter((c) => c.url.includes('/events') && c.init.method === 'POST').map((c) => JSON.parse(c.init.body as string));
  it('いまの問題と次の問題を pos=-1 で1回だけ送り、記録・書き出しには残さない', async () => {
    const { s, store, calls } = mk((url) => (url.includes('/state') ? state({ qno: 1 }) : res(201, { ok: true })));
    await s.tick(); await s.tick();
    expect(posts(calls).map((b) => [b.qno, b.pos, b.text])).toEqual([[1, -1, 'あいうえお'], [2, -1, 'かきくけこ']]);
    expect(store.records.size).toBe(0);
    expect(store.outbox).toHaveLength(0);
  });
  it('得点表示PCが見えない・対象外の時は送らない', async () => {
    for (const o of [{ qno: 1, ageMs: SCORE_STALE_MS + 1 }, { qno: 0, active: false }]) {
      const { s, calls } = mk((url) => (url.includes('/state') ? state(o) : res(201, { ok: true })));
      await s.tick();
      expect(posts(calls)).toEqual([]);
    }
  });
});
