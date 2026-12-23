-- 名前を3種類にする（2026-12-23 ユーザー決定）
--   本名（運営のみ）       : family_name / given_name（real_name は「名字＋全角スペース＋名前」で引き続き保持）
--   当日使用する名前       : display_name（本名を使う人は real_name と同じ値）＋ use_real_name=1 なら会場では名字／名前の2行
--   リストに表示する名前   : list_same_as_event=1 なら当日使用する名前と同じ。0 なら list_name
ALTER TABLE entries ADD COLUMN family_name TEXT NOT NULL DEFAULT '';
ALTER TABLE entries ADD COLUMN given_name TEXT NOT NULL DEFAULT '';
ALTER TABLE entries ADD COLUMN use_real_name INTEGER NOT NULL DEFAULT 0 CHECK (use_real_name IN (0, 1));
-- 既存行は今まで display_name を公開していたので「当日使用する名前と同じ」にする（フォームの初期状態はチェックなし）
ALTER TABLE entries ADD COLUMN list_same_as_event INTEGER NOT NULL DEFAULT 1 CHECK (list_same_as_event IN (0, 1));
ALTER TABLE entries ADD COLUMN list_name TEXT NOT NULL DEFAULT '';

-- 既存行: real_name を最初の空白（全角・半角）で分割。空白が無ければ全体を名字にし、名前は空（管理ページで直せる）
UPDATE entries SET family_name = CASE
    WHEN instr(replace(real_name, '　', ' '), ' ') > 0
    THEN trim(substr(replace(real_name, '　', ' '), 1, instr(replace(real_name, '　', ' '), ' ') - 1))
    ELSE real_name END;
UPDATE entries SET given_name = CASE
    WHEN instr(replace(real_name, '　', ' '), ' ') > 0
    THEN trim(substr(replace(real_name, '　', ' '), instr(replace(real_name, '　', ' '), ' ') + 1))
    ELSE '' END;
