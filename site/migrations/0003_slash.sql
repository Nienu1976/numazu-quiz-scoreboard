-- スラッシュ中継（問題文の「読まれたところまで」を、担当端末 → 得点表示PC へ橋渡しする）。個人情報は入れない
-- room は部屋キー（合言葉）の SHA-256。合言葉そのものは保存しない
CREATE TABLE slash_room (
  room       TEXT PRIMARY KEY,
  qno        INTEGER NOT NULL DEFAULT 0,   -- 得点表示が送った「いまの問題番号」
  active     INTEGER NOT NULL DEFAULT 0,   -- 1=スラッシュ対象（ペーパー・ExR第1部などは0）
  label      TEXT NOT NULL DEFAULT '',     -- 表示用のラウンド名（例: 2R 第1組）
  updated_at INTEGER NOT NULL              -- ミリ秒（サーバー時刻）
);
CREATE TABLE slash_event (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  room       TEXT NOT NULL,
  cid        TEXT NOT NULL,                -- 端末が付ける一意ID（再送しても二重にならない）
  qno        INTEGER NOT NULL,
  text       TEXT NOT NULL,                -- 問題文（大会関係者のみが使う前提）
  pos        INTEGER NOT NULL,             -- スラッシュの直前までの文字数（コードポイント）
  created_at INTEGER NOT NULL,
  UNIQUE (room, cid)
);
CREATE INDEX slash_event_room_id ON slash_event (room, id);
