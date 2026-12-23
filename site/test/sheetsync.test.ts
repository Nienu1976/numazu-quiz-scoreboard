import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeEnv, post, person } from './d1shim';
import * as cfg from '../lib/config';
import { postEntry, cancelEntry, adminPatch, adminCancel, adminDeleteAll } from '../lib/handlers';
import { syncToSheet, syncStatus } from '../lib/sheetsync';

const C = cfg.siteConfig.entry;
const orig = { ...C };
const SYNC = { SHEET_SYNC_URL: 'https://script.example.test/exec', SHEET_SYNC_SECRET: 'sek' };
const okResp = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  Object.assign(C, orig, { capacity: 2, overflow: 'waitlist', opensAt: null, closesAt: null, autoPromote: true });
  fetchMock = vi.fn(async () => okResp());
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const add = async (env: ReturnType<typeof makeEnv>, p = person()) => (await (await postEntry(post(p), env)).json()) as any;
const lastBody = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);
const patchReq = (b: unknown) => new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(b) });

describe('スプレッドシート連携', () => {
  it('未設定なら送らず、今まで通り動く（片方だけ設定でも送らない）', async () => {
    for (const env of [makeEnv(), makeEnv({ SHEET_SYNC_URL: 'https://s.test/exec' }), makeEnv({ SHEET_SYNC_SECRET: 'x' })]) {
      expect((await add(env)).ok).toBe(true);
      expect(await syncToSheet(env)).toBeNull();
      expect((await syncStatus(env)).configured).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('エントリー作成で全件スナップショットを送る（中身・キャンセル含む・秘密はURL以外ボディのみ）', async () => {
    const env = makeEnv(SYNC);
    const a = await add(env, person({ familyName: '甲', givenName: '乙', kana: 'こう', displayName: 'コウ', ki: '第50期', contact: 'a@example.com' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(SYNC.SHEET_SYNC_URL);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    let b = lastBody();
    expect(b.secret).toBe('sek');
    expect(new Date(b.syncedAt).toString()).not.toBe('Invalid Date');
    expect(b.entries).toHaveLength(1);
    expect(b.entries[0]).toMatchObject({ receiptNo: a.receiptNo, status: 'confirmed', realName: '甲　乙', kana: 'こう', familyName: '甲', givenName: '乙', useRealName: false, displayName: 'コウ', displayName2: '', listName: 'コウ', ki: '第50期', contact: 'a@example.com' });
    expect(b.entries[0].createdAt).toBeTruthy(); expect(b.entries[0].updatedAt).toBeTruthy();
    await add(env); await add(env); // 3人目は waitlist
    b = lastBody();
    expect(b.entries.map((e: any) => e.status)).toEqual(['confirmed', 'confirmed', 'waitlist']);
  });

  it('本人キャンセル・繰り上げ・管理の修正/取消/全件削除でも送る（キャンセルも含めた全件）', async () => {
    const env = makeEnv(SYNC);
    const a = await add(env, person({ contact: 'a@example.com' })); await add(env); await add(env);
    fetchMock.mockClear();
    const r = await cancelEntry(post({ receiptNo: a.receiptNo, email: 'a@example.com' }), env);
    expect(r.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastBody().entries.map((e: any) => e.status)).toEqual(['cancelled', 'confirmed', 'confirmed']); // 3人目が繰り上がり
    fetchMock.mockClear();
    expect((await adminPatch(env, 'E0002', patchReq({ displayName: '新名' }), undefined)).status).toBe(200);
    expect(lastBody().entries[1].displayName).toBe('新名');
    fetchMock.mockClear();
    expect((await adminCancel(env, 'E0002')).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastBody().entries).toHaveLength(3);
    fetchMock.mockClear();
    expect((await adminDeleteAll(env, new Request('https://x.test', { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE_ALL' }) }))).status).toBe(200);
    expect(lastBody().entries).toEqual([]);
  });

  it('入力エラー・404・確認なし削除・honeypot では送らない', async () => {
    const env = makeEnv(SYNC);
    await postEntry(post(person({ familyName: '' })), env);
    await postEntry(post(person({ website: 'x' })), env);
    await adminCancel(env, 'E9999');
    await adminDeleteAll(env, new Request('https://x.test', { method: 'DELETE', body: '{}' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waitUntil が渡されたら応答を待たずに登録する', async () => {
    const env = makeEnv(SYNC);
    const ps: Promise<unknown>[] = [];
    const res = await postEntry(post(person()), env, new Date(), (p) => ps.push(p));
    expect(res.status).toBe(201);
    expect(ps).toHaveLength(1);
    await Promise.all(ps);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('送信先が失敗・例外・403 でもエントリーは成功し、失敗が記録される', async () => {
    const env = makeEnv(SYNC);
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    const a = await postEntry(post(person()), env);
    expect(a.status).toBe(201);
    let st = await syncStatus(env);
    expect(st.last).toMatchObject({ ok: false, count: 1 });
    expect(st.last!.message).toContain('network down');
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, status: 403, error: 'forbidden' })));
    expect((await postEntry(post(person()), env)).status).toBe(201);
    st = await syncStatus(env);
    expect(st.last!.ok).toBe(false); expect(st.last!.message).toContain('forbidden');
    expect(JSON.stringify(st)).not.toContain('sek');
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 500 }));
    expect((await postEntry(post(person()), env)).status).toBe(201);
    expect((await syncStatus(env)).last!.ok).toBe(false);
  });

  it('成功すると最終同期が成功で記録される / 手動送信（syncToSheet）', async () => {
    const env = makeEnv(SYNC);
    expect((await syncStatus(env)).last).toBeNull();
    await add(env); await add(env);
    const r = await syncToSheet(env, new Date('2027-01-02T03:04:05Z'));
    expect(r).toEqual({ ok: true, at: '2027-01-02T03:04:05.000Z', count: 2, message: '' });
    expect(await syncStatus(env)).toEqual({ configured: true, last: { ok: true, at: '2027-01-02T03:04:05.000Z', count: 2, message: '' } });
    expect(lastBody().syncedAt).toBe('2027-01-02T03:04:05.000Z');
  });
});
