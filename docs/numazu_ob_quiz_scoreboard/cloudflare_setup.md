# Cloudflare セットアップ手順（大会公開サイト）

対象: `site/`（大会案内・エントリー・参加者リスト・管理）。作業はすべて**ご自身のブラウザ**で行います。コマンド操作は不要です（GitHub 連携でデプロイされます）。
所要時間の目安: 30〜45分。ポータルサイトと同じ Cloudflare アカウントを使います。

用語: **Pages**=サイトの置き場、**D1**=名簿を入れるデータベース、**Access**=管理ページの鍵（ログイン制限）、**Turnstile**=ボット対策。

---

## 0. 事前に知っておくこと
- 本名・ふりがな・連絡先は D1 に保存され、**管理ページ（Access でログインした運営）だけ**が見られます。公開API・公開ページは「リストに表示する名前」と所属のみ返します（本人がそこに本名を選んだ場合を除き本名は出ません。テストで保証）。
- 会場・参加費・受付期間などは `site/site.config.json` の1か所で変更します。GitHub 上で編集して保存（コミット）すると自動で反映されます。`null` は「調整中」と表示されます。
- 受付期間は日本時間で `"2027-02-01T00:00:00+09:00"` の形式で書きます。`null` なら無期限（＝いつでも受付）です。**公開前に必ず期間を決めて入れてください**。

## 1. Cloudflare アカウント
1. https://dash.cloudflare.com にログイン（ポータルサイトで使っているアカウント）。

## 2. D1 データベースを作る
1. 左メニュー **Storage & Databases → D1 SQL Database → Create**。
2. 名前は **`numazu-entry`**。作成する。
3. 作成後の画面に出る **Database ID**（英数字とハイフンの長い文字列）をコピー。
4. GitHub の `site/wrangler.toml` を開き、`database_id = "0000…"` をコピーした ID に書き換えて保存（コミット）。※ID は秘密情報ではありません。
5. D1 の **Console** タブを開き、リポジトリの `site/migrations/0001_init.sql` の中身を**全部貼り付けて実行**（Execute）。`entries` テーブルができれば成功。

## 3. Pages プロジェクトを作って GitHub と連携
1. **Workers & Pages → Create → Pages → Connect to Git**。GitHub を連携し、リポジトリ `numazu-quiz-scoreboard` を選択。
2. ビルド設定:
   - Project name: 例 `numazu-quiz`（URL が `https://numazu-quiz-scoreboard.pages.dev` になります）
   - Production branch: `main`
   - **Root directory（詳細設定）: `site`**
   - Build command: 空欄
   - Build output directory: `public`
3. **Save and Deploy**。数分で公開されます。
4. 開いて確認: `/`（案内）、`/entry.html`、`/entries.html`。
5. 独自ドメインにする場合は Pages プロジェクトの **Custom domains** から追加（任意）。

> `wrangler.toml` がある Pages では、D1 のバインド（変数名 `DB`）はこのファイルの内容が使われます。ダッシュボード側で追加設定は不要です。

## 4. 管理ページを Access で守る（重要）
**これをやるまで `/admin` と `/api/admin/*` を公開しないでください**（アプリ側でも Access 経由でないと拒否しますが、二重の保護です）。

1. 左メニュー **Zero Trust**（初回は組織名を決め、無料プランを選択）。
2. **Access → Applications → Add an application → Self-hosted**。
3. Application name: `沼東クイズ管理`。**Application domain を2つ**追加:
   - `numazu-quiz-scoreboard.pages.dev` / Path `admin`
   - `numazu-quiz-scoreboard.pages.dev` / Path `api/admin`
   （独自ドメインを使うならそのドメインでも同様に）
4. Policy: Action=**Allow**、Include=**Emails**、運営メンバーのメールアドレスを列挙。
5. 保存後、アプリケーションの **Overview** にある **Application Audience (AUD) Tag** をコピー。Zero Trust の **Settings → Custom Pages**付近または URL に出る **Team domain**（`xxxx.cloudflareaccess.com`）も控える。
6. Pages プロジェクト **Settings → Variables and Secrets** に追加（Production）:
   - `CF_ACCESS_TEAM_DOMAIN` = `xxxx.cloudflareaccess.com`
   - `CF_ACCESS_AUD` = コピーした AUD Tag
   これでアプリ側が Access の署名付きトークンを検証します（未設定でもヘッダ必須チェックは動きますが、設定を推奨）。
7. 確認: シークレットウィンドウで `/admin/` を開く → メール認証の画面が出れば OK。ログイン後に一覧が出る。

## 5. Turnstile（ボット対策）
1. 左メニュー **Turnstile → Add widget**。Widget name: `numazu-entry`、Hostname に公開ドメイン（`numazu-quiz-scoreboard.pages.dev` 等）、Mode: Managed。
2. 表示される **Site Key** と **Secret Key** をコピー。
3. Pages の **Variables and Secrets** に追加（Production）:
   - `TURNSTILE_SITE_KEY` = Site Key
   - `TURNSTILE_SECRET` = Secret Key（**Secret（暗号化）**として追加）
4. 再デプロイ（Deployments → 最新の ⋯ → Retry deployment）。エントリー画面にチェックが出れば完了。未設定のままだと Turnstile は無効（honeypot のみ）で動きます。

## 5.5 スプレッドシート連携（集まったエントリーを Google スプレッドシートで見る）
エントリー・キャンセル・繰り上げ・管理ページでの修正/取消/全件削除のたびに、**全件（キャンセル含む）**が自動でスプレッドシートの「エントリー」シートに書き直されます。連携しなくても今まで通り動きます（任意）。サービスアカウント等は使わず、Google Apps Script（GAS）だけで完結します。

### 手順
0. （最初に1回）同期結果の記録用テーブルを追加: `cd site && npm run db:migrate:remote`（`0002_sync_state.sql` が適用される）。
1. **スプレッドシートを作る**: Google ドライブで新規スプレッドシートを作成（名前は「宏大杯エントリー」など）。
2. メニュー **拡張機能 → Apps Script** を開く。
3. 最初からある `コード.gs` の中身をすべて消し、リポジトリの `site/gas/sheet_sync.gs` の内容を丸ごと貼り付けて保存（💾）。
4. **合言葉（シークレット）を決める**: 長いランダムな文字列を作る（例: パスワード生成ツールで32文字以上）。これはどこにも公開しないこと。
5. Apps Script の左メニュー **プロジェクトの設定（歯車）→ スクリプト プロパティ → プロパティを追加**
   - プロパティ: `SYNC_SECRET` ／ 値: 手順4の文字列 → 保存。
6. 右上 **デプロイ → 新しいデプロイ** → 種類の歯車で **ウェブアプリ** を選ぶ。
   - 次のユーザーとして実行: **自分**
   - アクセスできるユーザー: **全員**（URL を知っていて合言葉が合う人だけが書き込めます。合言葉が違うと何も起きません）
   - **デプロイ** → 初回は「アクセスを承認」（「このアプリは確認されていません」と出たら 詳細 → 安全でないページに移動 で進む）。
7. 表示された **ウェブアプリの URL**（`https://script.google.com/macros/s/…/exec`）をコピー。
8. **Cloudflare に設定**: Workers & Pages → プロジェクト → Settings → Variables and Secrets に、**Secret（暗号化）**として2つ追加。
   - `SHEET_SYNC_URL` = 手順7の URL
   - `SHEET_SYNC_SECRET` = 手順4の文字列
   - 追加後、再デプロイ（Deployments → 最新の ⋯ → Retry deployment）。
   - コマンドで行う場合: `npx wrangler pages secret put SHEET_SYNC_URL --project-name numazu-quiz`（SHEET_SYNC_SECRET も同様）。
9. **確認**: `/admin/` を開き、「スプレッドシートへ今すぐ送る」を押す → 「最終同期 …（成功・N件）」と出て、スプレッドシートに「エントリー」シートが作られ全件が入る。

### 注意
- **URL とシークレットはリポジトリ・`wrangler.toml`・チャットに書かない**（Cloudflare の Secret にだけ置く）。`SHEET_SYNC_URL` / `SHEET_SYNC_SECRET` のどちらかが未設定なら同期しない。
- シートには本名・ふりがな・メールが入ります。**スプレッドシートの共有は運営メンバーだけ**にし、「リンクを知っている全員」にはしないこと。
- シートは**毎回全件書き直し**です。シート上で手で編集しても次の同期で消えます。修正は管理ページで行い、メモ等は別シートに書いてください（「エントリー」シートは触らない）。
- 同期に失敗してもエントリー自体は受け付けられます。管理ページの「最終同期」に失敗理由が出ます。直したら「今すぐ送る」で再送。
- GAS のコードを書き換えたら **デプロイ → デプロイを管理 → 編集 → 新バージョン** で更新（URL は変わりません）。
- 大会後の個人情報削除では、**スプレッドシートも削除**（またはシート内容を消去）すること。全件削除を実行すると空の状態が同期されシートも空になりますが、シートの版の履歴（ファイル → 版の履歴）には残るため、不要ならファイルごと削除してください。

### 名前の列（0005_names.sql、2026-12-23）
- **適用**: `cd site && npm run db:migrate:remote`（または D1 Console に `site/migrations/0005_names.sql` を貼り付けて実行。**1回だけ**）。未適用の間は、公開リスト・管理一覧・CSVは旧データのまま読め、エントリーの受付と管理ページの修正は「システム更新中」(503) になります。
- 列: `family_name` `given_name`（本名）、`use_real_name`（当日使用する名前に本名を使う）、`display_name`（当日使用する名前。本名なら「名字　名前」）、`list_same_as_event` / `list_name`（リストに表示する名前）。`real_name` は「名字　名前」で保持。
- 既存行は `real_name` を最初の空白で分割し、空白が無ければ全体を名字にします（名前は空。管理ページで直せます）。公開リストの名前は今までどおりです。
- CSV の列: `氏名,表示名,所属,ふりがな,連絡先,表示名2,リスト表示名`。`表示名`/`表示名2` は当日使用する名前の1行目/2行目（ハンドルネームは2行目が空）。
- **スプレッドシート連携を使っている場合**: `site/gas/sheet_sync.gs` を貼り直し、**デプロイ → デプロイを管理 → 編集 → 新バージョン** で更新してください（末尾に 名字・名前・当日本名使用・表示名2・リスト表示名 の列が増え、最終同期の欄は P〜Q 列に移ります）。

## 5.6 スラッシュ中継（問題文の「読まれたところまで」を別端末から得点表示へ）
エントリーとは別機能ですが、同じ Pages / D1 を使います。使い方は `slash_guide.md`。**使わないなら何も設定しなくて構いません**（合言葉が未設定の間、中継APIは 503 を返して誰も使えません）。

1. **マイグレーションの適用**: D1 の **Console** タブで、`site/migrations/0003_slash.sql` の中身を全部貼り付けて実行（表 `slash_room` と `slash_event` ができます）。続けて `site/migrations/0004_slash_answer.sql` を実行します（解答の列を追加。未適用の間は解答なしで中継します）。
   - CLI を使う場合: `cd site && npm run db:migrate:remote`（未適用分がまとめて適用されます）
2. **合言葉を決める**: 12文字以上で推測されにくいもの（例: 当日用のランダムな単語3つ）。これは担当端末と操作画面に入力する値です。
3. **合言葉の登録用コード（SHA-256）を作る**: 担当端末ページ（`slash.html`）の設定で合言葉を入力し「合言葉の登録用コードを表示（運営向け）」を押すと、64文字の16進コードが出ます。
   - Mac/Linux のターミナル: `printf %s '合言葉' | shasum -a 256` / Windows PowerShell: `(Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes('合言葉'))) -Algorithm SHA256).Hash.ToLower()`
4. Pages プロジェクト **Settings → Variables and Secrets** に追加（Production。種類は **Secret（暗号化）**）:
   - `SLASH_KEY_HASHES` = 3 のコード（複数の部屋を許す場合はカンマ区切り）
   - （任意）`SLASH_ALLOWED_ORIGINS` = 許可するアプリのオリジン。カンマ区切り。**既定は `https://nienu1976.github.io,localhost`**（`localhost` は開発用の localhost/127.0.0.1 の意味）。アプリを別のドメインに置く場合だけ設定します（設定すると既定は置き換わります）。
5. **再デプロイ**（Deployments → 最新の「Retry deployment」）で反映。
6. 確認: 担当端末ページに中継URL（例 `https://numazu-quiz-scoreboard.pages.dev`）と合言葉を入れて、接続状態が緑（または黄）になる。合言葉を間違えると「合言葉が違います」と出る。
- 合言葉は秘密です。リポジトリやチャットに貼らない。大会後は `SLASH_KEY_HASHES` を削除すれば中継は止まります。
- 保存されるのは問題番号・スラッシュを記録した問題文・位置・時刻のみ（個人情報なし）。大会後に D1 Console で `DELETE FROM slash_event; DELETE FROM slash_room;` で消せます。
- `/api/slash/*` は Access の保護対象ではありません（スマホから合言葉だけで使うため）。`/api/admin` のみ Access で守られています。

## 6. 受付開始前の動作確認チェックリスト
- [ ] テスト用に1件エントリー → 受付番号が出る → `/entries.html` にリスト用の名前と所属だけ出る（本名を選んだ場合は2行）
- [ ] `/admin/` で本名・ふりがな・連絡先が見える。修正・取消ができる
- [ ] 同じ氏名＋ふりがなで再送信すると「エントリー済み」と出る
- [ ] 「キャンセル」タブで 受付番号＋メール を入れると取消され、キャンセル待ちが繰り上がる
- [ ] CSV書き出し → 操作画面の「参加者CSV読込」で読み込める
- [ ] テスト用エントリーを管理ページで取消（運営向けに、取消はデータを残します。完全に消したい場合は D1 Console で `DELETE FROM entries WHERE id=…`）
- [ ] （連携する場合）管理ページ「今すぐ送る」で成功し、スプレッドシートに全件入る。シートの共有は運営だけ
- [ ] 受付期間・会場などを `site.config.json` に入れた

## 7. ローカルで試す（開発者向け）
```
cd site && npm install
cp .dev.vars.example .dev.vars        # ローカルのみ Access 検査を省略
npm run db:migrate:local
npm run dev                            # http://localhost:8788
npm test
```

## 8. 運用メモ
- 荒らし対策の追加: Cloudflare の **Security → WAF → Rate limiting rules** で `/api/entries`（POST）を「1分あたり10回/IP」などに制限できます（任意）。
- キャンセル待ち: 確定者を管理ページで取消すと、先頭のキャンセル待ちが自動で確定に繰り上がります（`autoPromote`）。繰り上がった方への連絡は運営が手動で行います。
- 定員超過を受け付けず締め切りたい場合は `site.config.json` の `"overflow": "close"`。
- 大会後の個人情報削除: 管理ページ下部の「全件削除」（CSV書き出し後に実行。確認ダイアログ＋「削除」入力あり）。
- 受付開始は `site.config.json` の `opensAt`（現在 2027-02-01 00:00 JST）。それ以前はフォームが「受付開始前」表示になります。
- バックアップ: 開催前に管理ページから CSV を書き出して保管。

## 9. 設定記録
### 2026-12-23（統括セッション）
- サイトURL: https://numazu-quiz-scoreboard.pages.dev （Pages プロジェクト名 `numazu-quiz-scoreboard`。GitHub 連携で `main` へ push すると自動デプロイ。ルート `site`、出力 `public`、ビルドコマンドなし）
- D1 `numazu-entry`（APAC）作成、マイグレーション 0001〜0003 適用済み。バインディング `DB` は `site/wrangler.toml` から自動適用
- Turnstile ウィジェット `numazu-quiz-entry`（ドメイン numazu-quiz-scoreboard.pages.dev）。公開キーは `wrangler.toml` の `[vars]`、`TURNSTILE_SECRET` は Pages の secret（値は記録しない）
  - 注意: `wrangler.toml` があるプロジェクトでは、ダッシュボード/API で入れた平文の環境変数は無視される。平文は `[vars]`、秘密は secret に入れる
- Cloudflare Access: チーム `koudaihai.cloudflareaccess.com`、アプリ `numazu-quiz-admin`（`/admin` と `/api/admin` を保護、セッション24時間）、ポリシー「運営のみ」でメールアドレス5件を許可（アドレスはここに書かない。Zero Trust → Access → Applications で確認・追加）。`CF_ACCESS_TEAM_DOMAIN`/`CF_ACCESS_AUD` は `wrangler.toml` の `[vars]`
  - ログイン方法はワンタイムPINのみ（ダッシュボードで設定: 統合→IDプロバイダーで追加、アプリの「ログイン方法」で Cloudflare を外しワンタイムPINのみ・インスタント認証）。APIトークンにはIdPの読み書き権限がない
- スラッシュ中継: `SLASH_KEY_HASHES` を Pages の secret に設定（2026-12-23。値・合言葉は記録しない）。`SLASH_ALLOWED_ORIGINS` は既定（GitHub Pages と localhost）
- 未設定: シート連携
- 失敗した試み: クラウドセッションから `wrangler pages deploy` は不可。ネットワーク secret がアップロード用の一時JWTを上書きし `check-missing` が 8000013 で失敗するため。GitHub 連携に切り替えた
