import type { Env } from '../../../lib/types';
import { json, err } from '../../../lib/respond';
import { syncConfigured, syncStatus, syncToSheet } from '../../../lib/sheetsync';
// 最終同期の結果
export const onRequestGet: PagesFunction<Env> = async ({ env }) => json(await syncStatus(env));
// 「今すぐ送る」: 完了まで待って結果を返す
export const onRequestPost: PagesFunction<Env> = async ({ env }) => {
  if (!syncConfigured(env)) return err(400, 'not_configured', 'スプレッドシート連携は未設定です');
  const r = await syncToSheet(env);
  return json({ ok: !!r?.ok, ...(await syncStatus(env)) });
};
