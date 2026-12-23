// スラッシュ中継 API。得点表示PC（操作画面）と、スラッシュ担当の端末を、数秒間隔のポーリングで橋渡しする。
// - 部屋キー（合言葉）は X-Slash-Key ヘッダ（encodeURIComponent 済み）で受け取り、SHA-256 を環境変数 SLASH_KEY_HASHES と定数時間で比較する（キー自体は保存・ログ出力しない）
// - 個人情報は扱わない（問題番号・問題文・解答・位置のみ）
// - アプリは github.io 由来なので CORS に対応（許可オリジンは SLASH_ALLOWED_ORIGINS、既定は GitHub Pages と localhost）
import type { Env } from './types';
import { json, err } from './respond';

export const LIMITS = {
  body: 4096,            // リクエスト本文の上限（バイト相当の文字数）
  textChars: 500,        // 問題文の最大文字数
  answerChars: 200,      // 解答の最大文字数（任意）
  labelChars: 40,
  qnoMax: 9999,
  stateMinIntervalMs: 200,   // 状態更新の最短間隔（それより速いものは 429）
  eventWindowMs: 10_000,     // スラッシュ送信の頻度制限の窓
  eventWindowMax: 20,        // 窓あたりの最大件数
  roomMaxEvents: 5000,       // 1部屋の保持上限
  keepMs: 48 * 3600_000,     // 古いスラッシュの保持期間
  firstPollMaxAgeMs: 30_000, // 初回ポーリングで遡る期間（再起動直後に「いまの問題」を拾う）
  pollMaxRows: 20,
  keyMin: 4, keyMax: 100,
};

const DEFAULT_ORIGINS = 'https://nienu1976.github.io,localhost';
const LOCAL_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function originAllowed(origin: string, requestUrl: string, env: Env): boolean {
  try { if (new URL(origin).host === new URL(requestUrl).host) return true; } catch { return false; }
  const list = (env.SLASH_ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(',').map((x) => x.trim()).filter(Boolean);
  if (list.includes('*')) return true;
  return list.some((o) => (o === 'localhost' ? LOCAL_RE.test(origin) : o.replace(/\/$/, '') === origin));
}

function cors(origin: string | null, ok: boolean): Record<string, string> {
  if (!origin || !ok) return { vary: 'Origin' };
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-slash-key',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

async function roomOf(request: Request, env: Env): Promise<string | 'not_configured' | null> {
  const hashes = (env.SLASH_KEY_HASHES ?? '').split(/[\s,]+/).map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!hashes.length) return 'not_configured';
  // ヘッダは ASCII しか送れないため、端末は合言葉を encodeURIComponent して送る（日本語の合言葉も可）
  const raw = (request.headers.get('x-slash-key') ?? '').trim();
  let key = raw;
  try { key = decodeURIComponent(raw); } catch { /* 不正なら生のまま比較（＝不一致になる） */ }
  key = key.trim();
  if (key.length < LIMITS.keyMin || key.length > LIMITS.keyMax) return null;
  const h = await sha256Hex(key);
  let ok = false;
  for (const x of hashes) if (safeEqual(h, x)) ok = true; // 全件比較（途中で抜けない）
  return ok ? h : null;
}

const cpLen = (s: string) => Array.from(s).length;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

type Kind = 'state' | 'events';

/** /api/slash/state と /api/slash/events の共通入口。CORS・キー検査・本文上限を先に処理する */
export async function slashRequest(request: Request, env: Env, kind: Kind, now = Date.now()): Promise<Response> {
  const origin = request.headers.get('origin');
  const okOrigin = origin ? originAllowed(origin, request.url, env) : true;
  const h = cors(origin, okOrigin);
  const wrap = (r: Response) => { for (const [k, v] of Object.entries(h)) r.headers.set(k, v); return r; };

  if (origin && !okOrigin) return wrap(err(403, 'bad_origin', '許可されていないオリジンです'));
  if (request.method === 'OPTIONS') return wrap(new Response(null, { status: 204 }));
  if (request.method !== 'GET' && request.method !== 'POST') return wrap(err(405, 'method', '使えない操作です'));

  const room = await roomOf(request, env);
  if (room === 'not_configured') return wrap(err(503, 'not_configured', 'スラッシュ中継は未設定です'));
  if (room === null) return wrap(err(401, 'bad_key', '合言葉が違います'));

  try {
    if (kind === 'state') return wrap(request.method === 'POST' ? await postState(request, env, room, now) : await getState(env, room, now));
    return wrap(request.method === 'POST' ? await postEvent(request, env, room, now) : await getEvents(request, env, room, now));
  } catch (e) {
    console.error('slash error', (e as Error)?.message);
    return wrap(err(500, 'server', '中継でエラーが発生しました'));
  }
}

async function readJson(request: Request): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.length > LIMITS.body) return err(413, 'too_large', '送信内容が大きすぎます');
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw 0;
    return b as Record<string, unknown>;
  } catch { return err(400, 'bad_json', '送信内容を読み取れませんでした'); }
}

// ---------- 状態（得点表示 → 中継、担当端末が読む）----------
async function postState(request: Request, env: Env, room: string, now: number): Promise<Response> {
  const b = await readJson(request);
  if (b instanceof Response) return b;
  const qno = b.qno;
  if (!isInt(qno) || qno < 0 || qno > LIMITS.qnoMax) return err(422, 'invalid', '問題番号が正しくありません');
  const active = b.active === true && qno > 0;
  const label = typeof b.label === 'string' ? Array.from(b.label).slice(0, LIMITS.labelChars).join('') : '';
  const prev = await env.DB.prepare(`SELECT updated_at FROM slash_room WHERE room = ?`).bind(room).first<{ updated_at: number }>();
  if (prev && now - prev.updated_at < LIMITS.stateMinIntervalMs) return err(429, 'too_fast', '送信が速すぎます');
  await env.DB.prepare(
    `INSERT INTO slash_room (room, qno, active, label, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(room) DO UPDATE SET qno = excluded.qno, active = excluded.active, label = excluded.label, updated_at = excluded.updated_at`,
  ).bind(room, qno, active ? 1 : 0, label, now).run();
  return json({ ok: true });
}

async function getState(env: Env, room: string, now: number): Promise<Response> {
  const r = await env.DB.prepare(`SELECT qno, active, label, updated_at FROM slash_room WHERE room = ?`).bind(room).first<{ qno: number; active: number; label: string; updated_at: number }>();
  // 時計のずれを避けるため「何ms前の更新か」で返す（得点表示PCが生きているかの目安）
  if (!r) return json({ ok: true, known: false, qno: 0, active: false, label: '', ageMs: null });
  return json({ ok: true, known: true, qno: r.qno, active: r.active === 1, label: r.label, ageMs: Math.max(0, now - r.updated_at) });
}

// ---------- スラッシュ（担当端末 → 中継、操作画面が読む）----------
async function postEvent(request: Request, env: Env, room: string, now: number): Promise<Response> {
  const b = await readJson(request);
  if (b instanceof Response) return b;
  const { cid, qno, text, pos } = b;
  if (typeof cid !== 'string' || !/^[A-Za-z0-9_-]{4,64}$/.test(cid)) return err(422, 'invalid', 'IDが正しくありません');
  if (!isInt(qno) || qno < 1 || qno > LIMITS.qnoMax) return err(422, 'invalid', '問題番号が正しくありません');
  if (typeof text !== 'string' || !text.trim() || cpLen(text) > LIMITS.textChars) return err(422, 'invalid', '問題文が正しくありません');
  if (!isInt(pos) || pos < -1 || pos > cpLen(text)) // -1 = スラッシュ無し（問題文と解答だけ）
    return err(422, 'invalid', 'スラッシュ位置が正しくありません');

  const answer = b.answer ?? '';
  if (typeof answer !== 'string' || cpLen(answer) > LIMITS.answerChars) return err(422, 'invalid', '解答が正しくありません');

  // 再送（同じ cid）は成功として扱う
  const dup = await env.DB.prepare(`SELECT id FROM slash_event WHERE room = ? AND cid = ?`).bind(room, cid).first<{ id: number }>();
  if (dup) return json({ ok: true, id: dup.id, duplicate: true });

  const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM slash_event WHERE room = ? AND created_at > ?`).bind(room, now - LIMITS.eventWindowMs).first<{ n: number }>();
  if ((recent?.n ?? 0) >= LIMITS.eventWindowMax) return err(429, 'too_fast', '送信が速すぎます');
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM slash_event WHERE room = ?`).bind(room).first<{ n: number }>();
  if ((total?.n ?? 0) >= LIMITS.roomMaxEvents) return err(429, 'room_full', '保存できる件数の上限です');

  await env.DB.prepare(`DELETE FROM slash_event WHERE room = ? AND created_at < ?`).bind(room, now - LIMITS.keepMs).run();
  let r;
  try {
    r = await env.DB.prepare(`INSERT INTO slash_event (room, cid, qno, text, pos, created_at, answer) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(room, cid, qno, text, pos, now, answer).run();
  } catch (e) {
    if (!noAnswerColumn(e)) throw e;
    r = await env.DB.prepare(`INSERT INTO slash_event (room, cid, qno, text, pos, created_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(room, cid, qno, text, pos, now).run();
  }
  return json({ ok: true, id: r.meta.last_row_id }, 201);
}

/** after=<id> でそれより新しいもの。after が無ければ直近30秒分（操作画面の再起動直後用） */
async function getEvents(request: Request, env: Env, room: string, now: number): Promise<Response> {
  const u = new URL(request.url);
  const a = u.searchParams.get('after');
  const after = a !== null && /^\d{1,12}$/.test(a) ? Number(a) : null;
  const select = (cols: string) => (after !== null
    ? env.DB.prepare(`SELECT ${cols} FROM slash_event WHERE room = ? AND id > ? ORDER BY id LIMIT ?`).bind(room, after, LIMITS.pollMaxRows)
    : env.DB.prepare(`SELECT ${cols} FROM slash_event WHERE room = ? AND created_at >= ? ORDER BY id LIMIT ?`).bind(room, now - LIMITS.firstPollMaxAgeMs, LIMITS.pollMaxRows)
  ).all<Row>();
  const cols = 'id, cid, qno, text, pos, created_at';
  const { results } = await select(`${cols}, answer`).catch((e) => { if (!noAnswerColumn(e)) throw e; return select(cols); });
  const last = await env.DB.prepare(`SELECT MAX(id) AS m FROM slash_event WHERE room = ?`).bind(room).first<{ m: number | null }>();
  return json({
    ok: true,
    lastId: last?.m ?? 0,
    events: results.map((r) => ({ id: r.id, cid: r.cid, qno: r.qno, text: r.text, pos: r.pos, answer: r.answer ?? '', ageMs: Math.max(0, now - r.created_at) })),
  });
}
interface Row { id: number; cid: string; qno: number; text: string; pos: number; created_at: number; answer?: string }

/** マイグレーション 0004 の適用前（answer 列が無い）でも、解答なしで中継を続ける */
const noAnswerColumn = (e: unknown) => /no (such )?column.*answer|no column named answer/i.test(String((e as Error)?.message));
