import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeDb, makeEnv, post, person } from './d1shim';
import * as cfg from '../lib/config';
import { postEntry, listPublic, adminList, adminPatch, adminCsv } from '../lib/handlers';
import { rowsToPlayers, parseCsv } from '../../src/control/csv';

const C = cfg.siteConfig.entry;
const orig = { ...C };
beforeEach(() => Object.assign(C, orig, { capacity: 10, overflow: 'waitlist', opensAt: null, closesAt: null }));
type Env = ReturnType<typeof makeEnv>;
const send = async (env: Env, p: Record<string, unknown>) => {
  const r = await postEntry(post(p), env);
  return { status: r.status, body: await r.json() as any };
};
const pub = async (env: Env) => (await (await listPublic(env)).json() as any).entries;
const admin = async (env: Env) => (await (await adminList(env)).json() as any).entries;
const csv = async (env: Env) => (await (await adminCsv(env, new URL('https://x.test/'))).text()).replace(/^\uFEFF/, '');
const patch = (env: Env, id: string, b: unknown) => adminPatch(env, id, new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(b) }));
const who = (o: Record<string, unknown>) => person({ familyName: '港野', givenName: 'はるか', displayName: 'しおかぜ', ...o });

describe('名前は3種類（本名・当日使用する名前・リスト表示名）', () => {
  it('当日=本名・リスト=同じ: リストは2行、CSVは名字／名前', async () => {
    const env = makeEnv();
    expect((await send(env, who({ useRealName: true, displayName: '', listSameAsEvent: true }))).body.displayName).toBe('港野　はるか');
    expect((await pub(env))[0]).toMatchObject({ displayName: '港野', displayName2: 'はるか' });
    expect((await csv(env)).split('\r\n')[1]).toMatch(/^港野　はるか,港野,.*,はるか,港野　はるか$/);
  });
  it('当日=本名・リスト=別名: 公開APIに本名は出ない。CSVの表示名は当日名のまま', async () => {
    const env = makeEnv();
    const r = await send(env, who({ useRealName: true, listSameAsEvent: false, listName: 'なぎ' }));
    expect(r.body.displayName).toBe('なぎ');
    expect((await pub(env))[0]).toMatchObject({ displayName: 'なぎ', displayName2: '' });
    expect(await (await listPublic(env)).text()).not.toMatch(/港野|はるか|しおかぜ/);
    expect((await csv(env)).split('\r\n')[1]).toMatch(/^港野　はるか,港野,.*,はるか,なぎ$/);
  });
  it('当日=ハンドル・リスト=同じ/別', async () => {
    const env = makeEnv();
    await send(env, who({ familyName: '一', listSameAsEvent: true }));
    await send(env, who({ familyName: '二', listSameAsEvent: false, listName: 'べつめい' }));
    expect((await pub(env)).map((e: any) => [e.displayName, e.displayName2])).toEqual([['しおかぜ', ''], ['べつめい', '']]);
    expect((await csv(env)).split('\r\n')[2]).toMatch(/,しおかぜ,.*,,べつめい$/);
    expect(rowsToPlayers(parseCsv(await csv(env)))[0]).toMatchObject({ realName: '一　はるか', displayName: 'しおかぜ' });
  });
  it('チェックの指定がなければ本名は使わない・公開しない側になり、入力が必須', async () => {
    const env = makeEnv();
    const r = await send(env, who({ useRealName: undefined, listSameAsEvent: undefined, displayName: '' }));
    expect(Object.keys(r.body.fields).sort()).toEqual(['displayName', 'listName']);
  });
  it('名字・名前は12文字、ハンドル・リスト表示名は20文字まで', async () => {
    const env = makeEnv();
    const ng = await send(env, who({ familyName: 'あ'.repeat(13), givenName: 'い'.repeat(13), displayName: 'う'.repeat(21), listSameAsEvent: false, listName: 'え'.repeat(21) }));
    expect(Object.keys(ng.body.fields).sort()).toEqual(['displayName', 'familyName', 'givenName', 'listName']);
    const ok = await send(env, who({ familyName: 'あ'.repeat(12), givenName: 'い'.repeat(12), displayName: 'う'.repeat(20), listSameAsEvent: false, listName: 'え'.repeat(20) }));
    expect(ok.status).toBe(201);
  });
  it('管理ページで切り替えられる', async () => {
    const env = makeEnv();
    const a = await send(env, who({ listSameAsEvent: true }));
    await patch(env, a.body.receiptNo, { useRealName: true });
    expect((await pub(env))[0]).toMatchObject({ displayName: '港野', displayName2: 'はるか' });
    await patch(env, a.body.receiptNo, { listSameAsEvent: false, listName: 'なぎ' });
    expect((await pub(env))[0]).toMatchObject({ displayName: 'なぎ', displayName2: '' });
    expect((await admin(env))[0]).toMatchObject({ useRealName: true, displayName1: '港野', displayName2: 'はるか', listName: 'なぎ' });
  });
});

describe('0005 の移行と未適用時', () => {
  const oldRow = (env: Env, real: string, display: string) => env.DB.prepare(
    `INSERT INTO entries (real_name, display_name, ki, kana, contact, dedupe_key, status, created_at, updated_at)
     VALUES (?, ?, '社会人', 'かな', 'a@example.com', ?, 'confirmed', 'x', 'x')`,
  ).bind(real, display, real).run();
  const migrate = (env: Env) => (env.DB as any).exec(readFileSync(new URL('../migrations/0005_names.sql', import.meta.url), 'utf8'));

  it('既存行は空白で分割し、公開名は今までどおり。分割できない行も状態変更できる', async () => {
    const env = { DB: makeDb('0004') };
    await oldRow(env, '山田　太郎', 'ヤマ');
    await oldRow(env, '鈴木 花子', 'ハナ');
    await oldRow(env, '佐藤次郎', 'ジロ');
    await migrate(env);
    expect((await admin(env)).map((e: any) => [e.familyName, e.givenName, e.useRealName, e.listName])).toEqual([['山田', '太郎', false, 'ヤマ'], ['鈴木', '花子', false, 'ハナ'], ['佐藤次郎', '', false, 'ジロ']]);
    expect((await patch(env, 'E0003', { status: 'cancelled' })).status).toBe(200);
    expect((await admin(env))[2]).toMatchObject({ realName: '佐藤次郎', displayName: 'ジロ', status: 'cancelled' });
    expect((await patch(env, 'E0003', { familyName: '佐藤', givenName: '' })).status).toBe(422);
    expect((await patch(env, 'E0003', { familyName: '佐藤', givenName: '次郎' })).status).toBe(200);
  });
  it('未適用でも一覧・管理・CSVは読める。書き込みは 503 で保存しない', async () => {
    const env = { DB: makeDb('0004') };
    await oldRow(env, '山田　太郎', 'ヤマ');
    expect((await pub(env))[0]).toMatchObject({ displayName: 'ヤマ', displayName2: '' });
    expect(await admin(env)).toHaveLength(1);
    expect(await csv(env)).toContain('ヤマ');
    expect((await send(env, person())).status).toBe(503);
    expect((await patch(env, 'E0001', { status: 'waitlist' })).status).toBe(503);
    expect(await admin(env)).toHaveLength(1);
  });
});
