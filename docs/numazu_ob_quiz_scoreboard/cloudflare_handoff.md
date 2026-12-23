# 引き継ぎ：Cloudflare 自動設定（新しいセッション向け）

作成: 2026-12-21（統括）。会話履歴を持たないセッションがこれだけ読んで作業できるように書く。

## 前提
- ユーザーが Cloudflare の APIトークン を、クラウド環境「numazu-quiz-scoreboard」の **Network secrets**（ホスト `api.cloudflare.com`、`Authorization: Bearer`）に登録済み。値はセッションからは見えない。プロキシが自動で付ける
- wrangler は `CLOUDFLARE_API_TOKEN` が無いと起動しないので、**ダミー値**を入れて使う（本物はプロキシが差し替える）。Node の fetch がプロキシを通るよう `NODE_USE_ENV_PROXY=1`
- 鍵の権限（ユーザーに依頼したもの）: Account の Cloudflare Pages/D1/Turnstile/Access: Apps and Policies = Edit、Account Settings = Read、User の User Details/Memberships = Read。足りなければ失敗した操作だけユーザーに画面操作を頼む
- 環境の許可ホスト: api.cloudflare.com, nienu1976.github.io, fonts.googleapis.com, fonts.gstatic.com, numazu-quiz-scoreboard.pages.dev（＋パッケージレジストリ）。足りなければ update_environment で提案

## やること（順番）
手順の詳細・各値の意味は `cloudflare_setup.md`。サイトのコードは `site/`。
1. `cd site && npm ci`、`npx wrangler whoami` で鍵が効くか確認
2. D1 `numazu-entry` を作成 → 出た `database_id` を `site/wrangler.toml` に書いてコミット（秘密ではない）
3. マイグレーション適用: `npm run db:migrate:remote`（0001〜0003）
4. Pages プロジェクト `numazu-quiz` を作成し `wrangler pages deploy public`（Functions 込み）。URL は https://numazu-quiz-scoreboard.pages.dev を想定
5. Turnstile のサイトを作り、`TURNSTILE_SITE_KEY`（公開値）と `TURNSTILE_SECRET`（秘密）を Pages の環境変数/secret に設定。**秘密の値はリポジトリ・チャットに出さない**（API の応答から直接 `wrangler pages secret put` に流す）
6. 管理ページ `/admin/*` と `/api/admin/*` を Cloudflare Access で保護（許可するメールはユーザーに聞く。チャットで受け取るのはメールアドレスのみで、リポジトリには書かない）
7. スラッシュ中継: ユーザーに合言葉を決めてもらい、担当端末ページの「合言葉の登録用コード表示」で出た SHA-256 を `SLASH_KEY_HASHES` に設定（合言葉そのものは受け取らない）
8. スプレッドシート連携（`SHEET_SYNC_URL`/`SHEET_SYNC_SECRET`）は運営が GAS を用意してから。今回は未設定でよい
9. `cloudflare_setup.md` §6 のチェックリストで動作確認（エントリー→参加者リスト→キャンセル→管理ページ）。テストで入れたデータは管理ページで削除
10. 結果を `cloudflare_setup.md` の末尾「設定記録」に書く（日付・URL・設定済み項目。秘密の値は書かない）。README にサイトURLを追記

## 決まっていること（関連）
- エントリー方式は主催者がまだ選んでいない（専用サイト or Googleフォーム）。デモ: https://nienu1976.github.io/numazu-quiz-scoreboard/site_demo/index.html
- 受付開始 2027-02-01、定員60、キャンセル待ちあり。受付締切日は主催者に確認中（`site.config.json` の closesAt）
- 個人情報（本名・ふりがな・メール）は運営のみ。公開は表示名と所属だけ
