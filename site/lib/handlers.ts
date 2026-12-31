import type { Env, EntryRow, Status } from './types';
import { siteConfig, entryState, publicConfig } from './config';
import { validateEntry, dedupeKey, clean, normEmail, eventLines, listName } from './validate';
import { verifyTurnstile } from './turnstile';
import { toCsv } from './csv';
import { scheduleSync, type WaitUntil } from './sheetsync';
import { json, err, receiptNo, parseReceipt } from './respond';

const MAX_BODY = 8 * 1024;
/** 0005 未適用の DB（デプロイ後、本番への適用までの間）。読み出しは旧列で動かし、書き込みは断る */
const isOldSchema = (e: unknown) => /no such column|has no column named/i.test(String((e as Error)?.message ?? e));
const preparing = () => err(503, 'preparing', 'システム更新中です。しばらくしてからもう一度お試しください');
const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

async function counts(env: Env): Promise<{ confirmed: number; waitlist: number }> {
  const { results } = await env.DB.prepare(`SELECT status, COUNT(*) AS n FROM entries WHERE status != 'cancelled' GROUP BY status`).all<{ status: Status; n: number }>();
  const c = { confirmed: 0, waitlist: 0 };
  for (const r of results) if (r.status === 'confirmed' || r.status === 'waitlist') c[r.status] = r.n;
  return c;
}

// ---------- 公開 API ----------

export async function getConfig(env: Env, now = new Date()): Promise<Response> {
  const c = await counts(env);
  return json(publicConfig(siteConfig, env, entryState(siteConfig, now, c.confirmed), c.confirmed, c.waitlist));
}

type PublicRow = { id: number; display_name: string; ki: string; family_name?: string; given_name?: string; use_real_name?: number };

/**
 * 公開リスト。「リストに表示する名前」と所属だけを返す。ふりがな・連絡先は読み出さず、
 * 名字・名前は「当日本名を使う」かつ「リストも当日名と同じ」人の分だけ読む
 */
export async function listPublic(env: Env): Promise<Response> {
  const q = (cols: string) => env.DB.prepare(`SELECT ${cols} FROM entries WHERE status = 'confirmed' ORDER BY id`).all<PublicRow>();
  let results: PublicRow[];
  try {
    ({ results } = await q(`id, ki,
      CASE WHEN list_same_as_event = 1 THEN display_name ELSE list_name END AS display_name,
      CASE WHEN list_same_as_event = 1 THEN use_real_name ELSE 0 END AS use_real_name,
      CASE WHEN list_same_as_event = 1 AND use_real_name = 1 THEN family_name ELSE '' END AS family_name,
      CASE WHEN list_same_as_event = 1 AND use_real_name = 1 THEN given_name ELSE '' END AS given_name`));
  } catch (e) {
    if (!isOldSchema(e)) throw e;
    ({ results } = await q('id, display_name, ki'));
  }
  const c = await counts(env);
  return json({
    capacity: siteConfig.entry.capacity,
    confirmed: c.confirmed,
    waitlist: c.waitlist,
    entries: results.map((r) => ({ no: receiptNo(r.id), ...eventLines(r), ki: r.ki })),
  });
}

export async function postEntry(request: Request, env: Env, now = new Date(), wu?: WaitUntil): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return err(403, 'bad_origin', '不正なリクエストです');
  const text = await request.text();
  if (text.length > MAX_BODY) return err(413, 'too_large', '送信内容が大きすぎます');
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); if (!body || typeof body !== 'object' || Array.isArray(body)) throw 0; }
  catch { return err(400, 'bad_json', '送信内容を読み取れませんでした'); }

  // honeypot: 人間には見えない欄。埋まっていたらボットとみなし、成功を装って何も保存しない
  if (clean(body.website) !== '') return json({ ok: true, receiptNo: 'E0000', status: 'confirmed', displayName: clean(body.listName) || clean(body.displayName) }, 201);

  const c = await counts(env);
  const state = entryState(siteConfig, now, c.confirmed);
  if (state !== 'open') return err(403, state, { not_yet: 'まだ受付を開始していません', closed: '受付は終了しました', full: '定員に達したため受付を締め切りました' }[state]);

  const v = validateEntry(body);
  if (!v.ok) return err(422, 'invalid', '入力内容を確認してください', { fields: v.errors });
  if (body.consent !== true) return err(422, 'invalid', '個人情報の取り扱いへの同意が必要です', { fields: { consent: '同意にチェックしてください' } });
  if (!(await verifyTurnstile(env, body.turnstileToken, request.headers.get('CF-Connecting-IP')))) return err(403, 'turnstile', 'ボット確認に失敗しました。もう一度お試しください');

  const x = v.value;
  const { realName, displayName, ki, kana, contact } = x;
  const iso = now.toISOString();
  const cap = siteConfig.entry.capacity;
  try {
    // 定員判定と挿入を1文で行い、同時送信でも定員を超えて confirmed にならない
    const res = await env.DB.prepare(
      `INSERT INTO entries (real_name, display_name, ki, kana, contact, dedupe_key, family_name, given_name, use_real_name, list_same_as_event, list_name, status, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              CASE WHEN (SELECT COUNT(*) FROM entries WHERE status = 'confirmed') < ? THEN 'confirmed' ELSE 'waitlist' END, ?, ?
       WHERE (? = 'waitlist' OR (SELECT COUNT(*) FROM entries WHERE status = 'confirmed') < ?)`,
    ).bind(realName, displayName, ki, kana, contact, dedupeKey(realName, kana), x.familyName, x.givenName, x.useRealName ? 1 : 0, x.listSameAsEvent ? 1 : 0, x.listName, cap, iso, iso, siteConfig.entry.overflow, cap).run();
    if (!res.meta.changes) return err(403, 'full', '定員に達したため受付を締め切りました');
    const id = res.meta.last_row_id as number;
    const row = await env.DB.prepare(`SELECT status FROM entries WHERE id = ?`).bind(id).first<{ status: Status }>();
    await scheduleSync(env, wu, now);
    return json({ ok: true, receiptNo: receiptNo(id), status: row?.status ?? 'confirmed', displayName: x.listSameAsEvent ? displayName : x.listName }, 201);
  } catch (e) {
    if (isOldSchema(e)) return preparing();
    if (isUnique(e)) return err(409, 'duplicate', '同じ氏名・ふりがなの方がすでにエントリー済みです。心当たりがない場合は運営へご連絡ください');
    throw e;
  }
}

/** 本人キャンセル: 受付番号＋メールアドレスが一致したときだけ取消す。不一致の理由は区別して返さない */
export async function cancelEntry(request: Request, env: Env, now = new Date(), wu?: WaitUntil): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return err(403, 'bad_origin', '不正なリクエストです');
  const text = await request.text();
  if (text.length > MAX_BODY) return err(413, 'too_large', '送信内容が大きすぎます');
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); if (!body || typeof body !== 'object' || Array.isArray(body)) throw 0; }
  catch { return err(400, 'bad_json', '送信内容を読み取れませんでした'); }
  if (clean(body.website) !== '') return json({ ok: true });
  // 締切（entry.closesAt）はエントリーとキャンセルで共通。開始前・定員到達ではキャンセルを止めない
  if (entryState(siteConfig, now, 0) === 'closed') return err(403, 'closed', 'キャンセルの受付は終了しました');
  if (!(await verifyTurnstile(env, body.turnstileToken, request.headers.get('CF-Connecting-IP')))) return err(403, 'turnstile', 'ボット確認に失敗しました。もう一度お試しください');
  const id = parseReceipt(clean(body.receiptNo));
  const email = normEmail(clean(body.email));
  const notFound = () => err(404, 'not_found', '受付番号またはメールアドレスが一致しません');
  if (id === null || !email) return notFound();
  const cur = await env.DB.prepare(`SELECT contact, status FROM entries WHERE id = ?`).bind(id).first<{ contact: string; status: Status }>();
  if (!cur || cur.status === 'cancelled' || normEmail(cur.contact) !== email) return notFound();
  await env.DB.prepare(`UPDATE entries SET status = 'cancelled', updated_at = ? WHERE id = ?`).bind(now.toISOString(), id).run();
  if (cur.status === 'confirmed') await promoteWaitlist(env, now);
  await scheduleSync(env, wu, now);
  return json({ ok: true, receiptNo: receiptNo(id) });
}

// ---------- 管理 API（呼び出し側で requireAccess 済み） ----------

// 管理系は SELECT * にして、0005 未適用でも読めるようにする（dedupe_key は adminView で落とす）
function adminView(r: EntryRow) {
  const ev = eventLines(r);
  return {
    id: r.id, receiptNo: receiptNo(r.id), realName: r.real_name,
    familyName: r.family_name ?? r.real_name, givenName: r.given_name ?? '', useRealName: !!r.use_real_name,
    displayName: r.display_name, displayName1: ev.displayName, displayName2: ev.displayName2,
    listSameAsEvent: r.list_same_as_event !== 0, listName: listName(r), ki: r.ki,
    kana: r.kana, contact: r.contact, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

export async function adminList(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(`SELECT * FROM entries ORDER BY id`).all<EntryRow>();
  const c = await counts(env);
  return json({ capacity: siteConfig.entry.capacity, ...c, entries: results.map(adminView) });
}

async function promoteWaitlist(env: Env, now: Date) {
  if (!siteConfig.entry.autoPromote) return;
  await env.DB.prepare(
    `UPDATE entries SET status = 'confirmed', updated_at = ?
     WHERE id = (SELECT id FROM entries WHERE status = 'waitlist' ORDER BY id LIMIT 1)
       AND (SELECT COUNT(*) FROM entries WHERE status = 'confirmed') < ?`,
  ).bind(now.toISOString(), siteConfig.entry.capacity).run();
}

export async function adminPatch(env: Env, idStr: string, request: Request, now = new Date(), wu?: WaitUntil): Promise<Response> {
  const id = parseReceipt(idStr);
  if (id === null) return err(400, 'bad_id', 'IDが不正です');
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return err(400, 'bad_json', '送信内容を読み取れませんでした'); }
  const cur = await env.DB.prepare(`SELECT * FROM entries WHERE id = ?`).bind(id).first<EntryRow>();
  if (!cur) return err(404, 'not_found', '該当するエントリーがありません');

  const view = adminView(cur);
  const merged: Record<string, unknown> = Object.fromEntries(
    (['familyName', 'givenName', 'useRealName', 'displayName', 'listSameAsEvent', 'listName', 'ki', 'kana', 'contact'] as const)
      .map((k) => [k, k in body ? body[k] : view[k]]));
  // 名前が分割できなかった旧データは、氏名を書き換えない限り名前なしのまま保存できる（状態の変更などを妨げない）
  const v = validateEntry(merged, { allowNoGiven: view.givenName === '' && clean(merged.familyName) === view.familyName });
  if (!v.ok) return err(422, 'invalid', '入力内容を確認してください', { fields: v.errors });
  const status = (body.status ?? cur.status) as Status;
  if (!['confirmed', 'waitlist', 'cancelled'].includes(status)) return err(422, 'invalid', '状態が不正です');

  const x = v.value;
  try {
    await env.DB.prepare(
      `UPDATE entries SET real_name=?, display_name=?, ki=?, kana=?, contact=?, dedupe_key=?, family_name=?, given_name=?, use_real_name=?, list_same_as_event=?, list_name=?, status=?, updated_at=? WHERE id=?`,
    ).bind(x.realName, x.displayName, x.ki, x.kana, x.contact, dedupeKey(x.realName, x.kana),
      x.familyName, x.givenName, x.useRealName ? 1 : 0, x.listSameAsEvent ? 1 : 0, x.listName, status, now.toISOString(), id).run();
  } catch (e) {
    if (isOldSchema(e)) return preparing();
    if (isUnique(e)) return err(409, 'duplicate', '同じ氏名・ふりがなの有効なエントリーがすでにあります');
    throw e;
  }
  if (cur.status === 'confirmed' && status !== 'confirmed') await promoteWaitlist(env, now);
  const row = await env.DB.prepare(`SELECT * FROM entries WHERE id = ?`).bind(id).first<EntryRow>();
  await scheduleSync(env, wu, now);
  return json({ ok: true, entry: adminView(row!) });
}

/** 取消（物理削除はしない。状態を cancelled にする） */
export async function adminCancel(env: Env, idStr: string, now = new Date(), wu?: WaitUntil): Promise<Response> {
  const id = parseReceipt(idStr);
  if (id === null) return err(400, 'bad_id', 'IDが不正です');
  const cur = await env.DB.prepare(`SELECT status FROM entries WHERE id = ?`).bind(id).first<{ status: Status }>();
  if (!cur) return err(404, 'not_found', '該当するエントリーがありません');
  await env.DB.prepare(`UPDATE entries SET status = 'cancelled', updated_at = ? WHERE id = ?`).bind(now.toISOString(), id).run();
  if (cur.status === 'confirmed') await promoteWaitlist(env, now);
  await scheduleSync(env, wu, now);
  return json({ ok: true });
}

/** 操作画面の読込形式のCSV。既定は確定のみ。?include=waitlist でキャンセル待ちも末尾に付ける */
export async function adminCsv(env: Env, url: URL): Promise<Response> {
  const statuses = url.searchParams.get('include') === 'waitlist' ? `('confirmed','waitlist')` : `('confirmed')`;
  const { results } = await env.DB.prepare(
    `SELECT * FROM entries WHERE status IN ${statuses} ORDER BY CASE status WHEN 'confirmed' THEN 0 ELSE 1 END, id`,
  ).all<EntryRow>();
  return new Response(toCsv(results), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="entries_${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}

/** 大会後の個人情報削除。全件を物理削除する（呼び出し側の画面で確認済みであること） */
export async function adminDeleteAll(env: Env, request: Request, wu?: WaitUntil): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { /* 空 */ }
  if (body.confirm !== 'DELETE_ALL') return err(400, 'confirm_required', '全件削除には確認が必要です');
  const res = await env.DB.prepare(`DELETE FROM entries`).run();
  await scheduleSync(env, wu);
  return json({ ok: true, deleted: res.meta.changes });
}
