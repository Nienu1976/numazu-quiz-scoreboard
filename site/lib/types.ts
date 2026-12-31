export interface Env {
  DB: D1Database;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ACCESS_BYPASS_LOCAL?: string;
  SHEET_SYNC_URL?: string;     // GAS ウェブアプリのURL（secret として設定）
  SHEET_SYNC_SECRET?: string;  // GAS のスクリプトプロパティ SYNC_SECRET と同じ値（secret）
  SLASH_KEY_HASHES?: string;     // スラッシュ中継の部屋キー（合言葉）の SHA-256(16進)。カンマ区切りで複数可。未設定なら中継は無効
  SLASH_ALLOWED_ORIGINS?: string; // 許可オリジン（カンマ区切り。'localhost' で localhost/127.0.0.1 を許可）。既定: https://nienu1976.github.io,localhost
}
export type Status = 'confirmed' | 'waitlist' | 'cancelled';
export interface EntryRow {
  id: number; real_name: string; display_name: string; ki: string; kana: string; contact: string;
  status: Status; created_at: string; updated_at: string;
  // 0005 で追加。未適用の本番DBでは undefined
  family_name?: string; given_name?: string; use_real_name?: number; list_same_as_event?: number; list_name?: string;
}
export interface SiteConfig {
  event: { name: string; subtitle: string; dateISO: string; dateLabel: string;
    organizer: string | null; genre: string | null; eligibility: string | null; venue: string | null; schedule: string | null; fee: string | null; terms: string | null; inquiry: string | null; inquiryUrl?: string | null };
  entry: { capacity: number; overflow: 'waitlist' | 'close'; autoPromote: boolean;
    opensAt: string | null; closesAt: string | null; privacyNotice: string };
}
