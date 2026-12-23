-- スラッシュに解答を追加（任意。無ければ空文字）
ALTER TABLE slash_event ADD COLUMN answer TEXT NOT NULL DEFAULT '';
