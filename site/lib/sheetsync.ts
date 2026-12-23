import type { Env, EntryRow } from './types';
import { receiptNo } from './respond';
import { eventLines, listName } from './validate';

export type WaitUntil = (p: Promise<unknown>) => void;
export interface SyncResult { ok: boolean; at: string; count: number; message: string }

export const syncConfigured = (env: Env) => !!(env.SHEET_SYNC_URL && env.SHEET_SYNC_SECRET);

/** 全件（キャンセル含む）のスナップショットを GAS に POST する。例外は投げず結果を返す */
export async function syncToSheet(env: Env, now = new Date()): Promise<SyncResult | null> {
  if (!syncConfigured(env)) return null;
  const at = now.toISOString();
  let count = 0;
  let res: SyncResult;
  try {
    const { results } = await env.DB.prepare(`SELECT * FROM entries ORDER BY id`).all<EntryRow>();
    count = results.length;
    const payload = {
      secret: env.SHEET_SYNC_SECRET,
      syncedAt: at,
      entries: results.map((r) => ({
        receiptNo: receiptNo(r.id), status: r.status, realName: r.real_name, kana: r.kana,
        ...eventLines(r), familyName: r.family_name ?? '', givenName: r.given_name ?? '', useRealName: !!r.use_real_name,
        listName: listName(r), ki: r.ki, contact: r.contact, createdAt: r.created_at, updatedAt: r.updated_at,
      })),
    };
    const resp = await fetch(env.SHEET_SYNC_URL!, {
      method: 'POST', redirect: 'follow',
      headers: { 'content-type': 'text/plain;charset=utf-8' }, // GAS はプリフライト不要の形式で受ける
      body: JSON.stringify(payload),
    });
    let body: { ok?: boolean; error?: string } | null = null;
    try { body = await resp.json(); } catch { /* HTML 等 */ }
    if (resp.ok && body?.ok) res = { ok: true, at, count, message: '' };
    else res = { ok: false, at, count, message: `送信先がエラーを返しました（HTTP ${resp.status}${body?.error ? ` / ${String(body.error).slice(0, 80)}` : ''}）` };
  } catch (e) {
    res = { ok: false, at, count, message: `送信できませんでした（${String((e as Error)?.message ?? e).slice(0, 80)}）` };
  }
  if (!res.ok) console.error('sheet sync failed:', res.message);
  try {
    await env.DB.prepare(
      `INSERT INTO sync_state (id, ok, at, count, message) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET ok = excluded.ok, at = excluded.at, count = excluded.count, message = excluded.message`,
    ).bind(res.ok ? 1 : 0, res.at, res.count, res.message).run();
  } catch (e) { console.error('sync_state write failed:', e); }
  return res;
}

/** エントリー変更後に呼ぶ。未設定なら何もしない。waitUntil があれば応答後に実行、なければ完了まで待つ。失敗は握りつぶす */
export async function scheduleSync(env: Env, wu?: WaitUntil, now = new Date()): Promise<void> {
  if (!syncConfigured(env)) return;
  const p = syncToSheet(env, now).catch((e) => console.error('sheet sync error:', e));
  if (wu) wu(p); else await p;
}

export async function syncStatus(env: Env) {
  const last = await env.DB.prepare(`SELECT ok, at, count, message FROM sync_state WHERE id = 1`).first<{ ok: number; at: string; count: number; message: string }>();
  return { configured: syncConfigured(env), last: last ? { ok: !!last.ok, at: last.at, count: last.count, message: last.message } : null };
}
