-- スプレッドシート連携の最終同期結果（1行のみ）。個人情報は入れない
CREATE TABLE sync_state (
  id      INTEGER PRIMARY KEY CHECK (id = 1),
  ok      INTEGER NOT NULL,       -- 1=成功 0=失敗
  at      TEXT NOT NULL,          -- ISO8601 UTC
  count   INTEGER NOT NULL,       -- 送った件数
  message TEXT NOT NULL           -- 失敗理由など（秘密は含めない）
);
