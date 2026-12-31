# タスクリスト（進捗管理）

最終更新: 2026-11-27

> **進捗の一元化ルール**: すべての成果物はこのリポジトリの main に入れる。外部ツール（Antigravity等）の成果も同様。リポジトリに無いものは「未完了」とみなす。
凡例: `[ ]` 未着手 / `[~]` 進行中 / `[x]` 完了 / `[!]` ブロック中（理由を併記）
担当は roles.md の役割名。タスク完了時は担当者がこのファイルを更新する。

## 進捗サマリ

| フェーズ | 担当グループ | 進捗 |
|---|---|---|
| 0. 要件定義 | 統括 | 🟡 進行中（未決事項あり） |
| 1. 設計 | A. 設計 | 🟡 進行中（2Rモック完成・3D化中） |
| 2. 実装 | B. 実装 | ⚪ 未着手 |
| 3. 検証 | C. 品質・運用 | ⚪ 未着手 |
| 4. 運用準備・リハ | C. 品質・運用 | ⚪ 未着手 |

## 0. 要件定義（統括）
- [x] 企画書の読み込み・ルール整理
- [x] 運用環境・入力方式・デザイン軸の決定
- [x] requirements.md 作成
- [x] GitHub リポジトリ作成（Nienu1976/numazu-quiz-scoreboard, Public）・初回push
- [ ] 未決事項の解消（requirements.md §4）
- [ ] 技術スタック決定
- [~] 主催者への確認依頼（organizer_questions.pdf 作成済み・回答待ち）

## 1. 設計
- [x] ルール仕様書（ラウンド別の状態・操作・判定・勝抜/失格条件） — rules-architect（rules_spec.md）
- [x] サドンデス・判定基準の共通仕様 — rules-architect（rules_spec.md §3-4）
- [x] ExR phase1 ボーダー同点除外の仕様＋例 — rules-architect（rules_spec.md §8.1）
- [x] 2R表示モック v2（S2札・回転灯・自席勝ち抜け） — harbor-designer
- [x] 2R表示の3D化 試作（mock/2r_mock_3d.html, e75b3aa） — 外部: Antigravity
- [x] 2R 3D 修正1回目（明るさ・上段ランプ・レイアウト拡大・リーチ演出, 6db34f0） — 外部: Antigravity
- [x] 2R 3D 修正2回目（失格フォント統一・沈む演出の明確化・下段ランプ・飛び残り自動勝ち抜け） — display-dev（ユーザー確認済み 2026-11-27）
- [x] 港の造形11点（大漁旗・灯台・漁船・岸壁・看板・桟橋・回転灯台・潮位標・魚箱棚と封筒・時計塔・ロープ, f192781） — 外部: Antigravity
- [~] 造形の組み込みと3R以降の固有演出 — display-dev
- [ ] デザインシステム（色・書体・札コンポーネント） — harbor-designer
- [ ] 表示画面ワイヤー（ラウンド別） — harbor-designer
- [ ] 操作画面ワイヤー（名前/○/×の3行レイアウト） — harbor-designer
- [ ] データモデル・画面間通信設計 — rules-architect

## 2. 実装
- [~] プロジェクト雛形（Vite+TS済み・control.html/display.html）・GitHub Pages デプロイは未 — control-dev
- [x] ルールエンジン: 1R 採点・順位・プレート — rules-engine-dev
- [x] ルールエンジン: 2R 連答つき5○2× — rules-engine-dev
- [x] ルールエンジン: 3R-A 7up-down — rules-engine-dev
- [x] ルールエンジン: 3R-B 7by7 — rules-engine-dev
- [x] ルールエンジン: 3R-C Initial7 — rules-engine-dev
- [x] ルールエンジン: ExR phase1 / phase2 — rules-engine-dev
- [x] ルールエンジン: SF タイムレース — rules-engine-dev
- [x] ルールエンジン: F 10○2休 — rules-engine-dev
- [x] ルールエンジン: サドンデス・Undo — rules-engine-dev
- [x] 操作画面: 参加者管理・CSV読込 — control-dev
- [x] 操作画面: ペーパー得点入力（1Rのみ。ExR1は未） — control-dev
- [x] 操作画面: 早押し入力（3行レイアウト）2R〜F全ラウンド — control-dev
- [x] 操作画面: 組分け（2R mod5・席入替）・3Rコース選択・SF組分け — control-dev
- [x] 表示画面: 自動投影（Window Management API）— 操作画面「投影開始」。外部ディスプレイ検出→全画面。不可時は通常ウィンドウ＋手動移動案内（実機の複数ディスプレイは未確認） — display-dev
- [~] 表示画面: ラウンド別表示・演出 — 2R 3Dを display.html に移植済み（src/display/）。演出は操作画面が作るID付きイベント（protocol.ts DisplayCue / shared/cues.ts）を再生し、表示側は状態から推測しない（gate.tsで二重再生・組切替・undo・初回は即時反映）。1Rは確定後の順位・プレート色の簡易表示。1R結果の組別ターンオーバー発表（src/display/intro.ts、操作は src/control/intro.ts のパネル）と問題番号 Q. 表示を追加。3R以降（コース選択・3R-A/B/C・ExR・SF・F・サドンデス）は src/display/rounds.ts にmock準拠の2D表示を実装済み（ID付きcueでCSS演出）。3R-A/3R-B/ExR2/F/サドンデスは2Rと共通の3D札（r2view.ts applyRound。?flat=1で2Dフォールバック）。SFも3D札＋簡易時計塔＋2D大タイマー（HUD）、Fの休みは札が奥へ後退、3R-Aは×で浅く沈む。Antigravityの造形11点（models_extra/*.js）に差し替え済み。3R-A潮位標・3R-B「正×誤＝得点」ポップ・3R-C魚箱棚と封筒・SF timeUp（時計塔の灯・全札0.3秒停止・上位2枚帯赤）・コース選択の桟橋（2D HUD併用）。優勝演出（F決着①〜⑤自動＋操作画面パネルの「次へ」で⑥準優勝以下・⑦出航）を src/display/champion.ts に実装、3D簡易部品は three3d/models_extra/（差し替え口）— display-dev
- [x] PWA化（オフライン起動）— manifest＋Service Worker（ビルド時に全アセットを事前キャッシュ、更新検知バナー）。localhostでオフライン再読込を確認。GitHub Pages実機は未確認 — display-dev
- [x] エントリーサイト（LP・エントリー・公開リスト・管理）Cloudflare Pages + D1 — entry-dev（site/、Vitest 24件、手順書 cloudflare_setup.md。デプロイはユーザー作業。未決: 会場/参加費/受付期間/規約/問い合わせ/個人情報文面）
- [x] エントリー・キャンセル締切（2027-03-19 21:00 JST）の設定と、締切・終了時刻・参加費のサイト掲載（2026-12-31 主催者回答） — entry-dev
- [x] エントリーサイト: ルールを別ページ rules.html に分離し、トップは概要・エントリー・参加者リストのみに（2026-12-23 ユーザー指示）。ルールページは rules_spec.md の確定事項のみ掲載し、【暫定】【要確認】は省略（確定したら追記する） — entry-dev
- [x] Googleフォーム案（設問・変換 src/shared/gformImport.ts・比較表 entry_options.md） — entry-dev（操作画面への組込は control-dev）
- [x] スラッシュ（問題文の読まれたところまでを別端末で記録→得点表示の下帯に投影。担当端末 slash.html、中継 site/functions/api/slash＋D1、操作画面の中継設定、表示画面の帯。使い方 slash_guide.md、中継設定 cloudflare_setup.md §5.6）— 実装グループ（2026-12-20。実機・会場回線での確認は未）
- [x] スラッシュ表示の修正（正解・誤答・スルーで投影、「Q」と解答を表示、解答列は見出し名で判定、Excel(.xlsx)読み込み。2026-12-23 ユーザー指示） — 実装グループ（D1 の 0004 本番適用は統括。実機・会場回線での確認は未）
- [x] スラッシュ帯の文字サイズ自動調整と、セット終了後の「セット結果」画面（2026-12-23 ユーザー指示） — 表示画面担当（実機・プロジェクターでの可読性確認は未）
- [x] ×・スルーでも投影されない件の確認と、スラッシュ無しの問題の投影（2026-12-23 ユーザー報告） — 表示画面担当（中継の再デプロイは統括。実機・会場回線は未確認）
- [x] エントリーフォームの名前を3種類に（本名・当日使用する名前・リスト表示名、CSVに「表示名2」「リスト表示名」。2026-12-23 ユーザー指示） — entry-dev（site/migrations/0005_names.sql の本番適用は統括。GAS を使う場合は貼り直し）
- [-] GAS — 廃止（Cloudflare D1 に変更。2026-11-28）

## 3. 検証
- [x] ルール仕様とエンジンの突き合わせレビュー — qa-reviewer（review_engine.md。重大2・中5・軽微3）
- [x] E2E（Playwright）通しシナリオ 1R→F — qa-reviewer（e2e/integration-review.cjs、review_integration.md。重大0・中4・軽微4）
- [x] 統合検証の再実行（新3Rコース選択・1R同点の決め手に追従）— qa-reviewer（2026-12-19。66項目すべてOK、アプリのバグなし、軽微1件 L-6）
- [ ] Windows＋デュアルモニター実機確認チェックリスト — qa-reviewer
- [ ] 初見ユーザーによる操作テスト — qa-reviewer

## 4. 運用準備
- [~] 当日操作マニュアル（初見向け） — ops-writer（ops_checklist.md 初版: 準備・1R/2R手順・トラブル対応。3R以降は実装後に追記。未実機検証）
- [ ] GAS 設定手順書 — ops-writer
- [x] 規約テンプレート（プライバシーポリシー・参加規約・PDF） — ops-writer（templates/。［　］は主催者記入。法的助言ではない）
- [x] トラブル対応表（投影されない・PC再起動時の復旧等） — ops-writer（ops_checklist.md §3）
- [ ] 本番機でのリハーサル — 統括

## 補足: 操作画面（control-dev, 2026-11-27）
- 構成: `control.html` → `src/control/`（store=状態とイベント保存、payload=表示画面への送信データ、csv、main=UI）。`display.html` は受信確認だけの空の受け口。
- 保存: localStorage `numazu-quiz-control-v1` に参加者＋イベント列。状態は毎回 `replay` で再計算。
- 送信: BroadcastChannel `numazu-quiz-display`（`src/shared/protocol.ts`）。本名・ふりがな・連絡先は型に無く送れない（テストあり）。1R順位は確定後のみ送る。
- 判断: 1R確定後は参加者追加・削除・欠席変更を不可／確定取消は組分け前のみ／開始済みの組は席入替不可／無効操作（勝抜者への○など）はイベントに記録しない。
- 未対応: 1R同点の手動並べ替えUI（エンジンは対応済み）、3R以降・ExR・SF・F、SDの対象者選択（エンジン規約どおり自動）、CSV書き出し。
- バックアップ（control-dev, 12/01）: `src/control/backup.ts`。JSON書き出し/読み込み・確定ごとのIndexedDB自動バックアップ（8世代）・記録CSV。ヘッダーに常設。
- 3R〜F（control-dev, 12/01）: `src/control/{flow,stages}.ts`。段階ごとにユニットを作成し通し問題番号を連結。通しE2E: `e2e/rehearsal-flow.cjs`。任意の人を選ぶSDは未対応。

## 名前の2行表示（表示画面実装担当, 2026-12-23）
- [x] 表示名2（CSV・操作画面・表示画面の全箇所）、名前サイズの統一、2Rリーチ表示の移動。E2E: `e2e/name-flow.cjs`

## 準決勝の表示の作り直し（表示画面実装担当, 2026-12-23）
- [x] 7分タイマーの作り直し・タイムアップ後に畳む・タイムレース中は得点を伏せて「結果発表」で下位から開ける。E2E: `e2e/sf-flow.cjs`（実機・プロジェクターでの確認は未。当日手順書 ops_checklist §2-5 への「結果発表」の追記は ops-writer）

## ルール回答の反映（ルールエンジン実装担当）
- [x] 3R-C 選択者（前問正解者が勝抜・失格のときは在席の判定基準最上位）、問題の取り消し=欠番（操作画面のボタン・記録CSVの問題番号列）、サドンデス範囲の確認テスト（実機未確認。当日手順書への「問題を取り消す」の追記は ops-writer）
- [x] 3R-C のスラッシュ・問題文・解答を、選ばれた封筒の問題番号に追従させる（実機・会場回線は未確認）
- [x] 3R-C の封筒の問題は通し番号を使わない（操作画面・記録CSV・スラッシュは封筒の番号。実機は未確認）
- [x] 3R の問題番号をコースごとに固定（701〜/801〜/901〜950/951〜）。通し番号は使わない（実機は未確認）
