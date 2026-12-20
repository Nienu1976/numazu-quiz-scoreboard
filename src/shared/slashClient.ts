// スラッシュ中継の HTTP クライアント（操作画面・スラッシュ担当端末の共通）。
// 例外は決して外へ投げない（失敗は { ok:false } で返す）。短いタイムアウト付き。
export interface RelayConfig { url: string; key: string }
export interface RelayResult<T = unknown> { ok: boolean; status: number; data: T | null; error?: string }

export const RELAY_TIMEOUT_MS = 4000;

/** 入力された中継URLを正規化（末尾の / や /api/slash 付きも許す）。不正なら null。localhost 以外は https のみ */
export function normalizeRelayUrl(input: string): string | null {
  const t = (input ?? '').trim();
  if (!t) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    const path = u.pathname.replace(/\/+$/, '').replace(/\/api\/slash(\/.*)?$/, '').replace(/\/+$/, '');
    return `${u.origin}${path}`;
  } catch { return null; }
}

export async function relayCall<T = unknown>(
  cfg: RelayConfig, method: 'GET' | 'POST', path: 'state' | 'events', opts: { query?: string; body?: unknown } = {},
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<RelayResult<T>> {
  const base = normalizeRelayUrl(cfg.url);
  if (!base) return { ok: false, status: 0, data: null, error: '中継URLが正しくありません' };
  if (!cfg.key.trim()) return { ok: false, status: 0, data: null, error: '合言葉が未入力です' };
  const f = deps.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!f) return { ok: false, status: 0, data: null, error: 'このブラウザは通信に対応していません' };
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), deps.timeoutMs ?? RELAY_TIMEOUT_MS) : undefined;
  try {
    const res = await f(`${base}/api/slash/${path}${opts.query ?? ''}`, {
      method,
      headers: { 'x-slash-key': encodeURIComponent(cfg.key.trim()), ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(opts.body ?? {}) } : {}),
      cache: 'no-store',
      ...(ctl ? { signal: ctl.signal } : {}),
    });
    let data: T | null = null;
    try { data = (await res.json()) as T; } catch { /* 本文なし */ }
    if (!res.ok) return { ok: false, status: res.status, data, error: errorText(res.status) };
    return { ok: true, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: (e as Error)?.name === 'AbortError' ? '応答がありません（時間切れ）' : 'つながりません' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function errorText(status: number): string {
  if (status === 401) return '合言葉が違います';
  if (status === 403) return 'このページからは使えません（許可オリジン）';
  if (status === 429) return '送信が速すぎます（少し待つと復帰します）';
  if (status === 503) return '中継が未設定です';
  return `中継エラー（${status}）`;
}

/** 合言葉の SHA-256（16進）。Cloudflare の SLASH_KEY_HASHES に登録する値。サーバー側（site/lib/slash.ts）と同じ計算 */
export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
