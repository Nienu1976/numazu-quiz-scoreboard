# 依頼書：3D 造形の作り直し（リアル路線）

作成: 2026-12-01 ／ 依頼元: 統括・デザイン担当（harbor-designer）
対象リポジトリ: https://github.com/Nienu1976/numazu-quiz-scoreboard

## 1. 背景
前回の造形（コミット f192781、`docs/numazu_ob_quiz_scoreboard/mock/models_preview.html`）は、ユーザーから「ロゴブロックのようにカクカクでリアル感がない」と評価された。
**原因はこちらの指示**（3D にもフラット塗り・グラデ禁止・軽量優先を求めたこと）。指示を改めます。

- 新しい方針: `docs/numazu_ob_quiz_scoreboard/design_system.md` の「3D 質感方針（リアル路線）」 ← **必読**
- 要点: **3D の立体はリアルな陰影と質感でよい**（PBR・面取り・物理ベースのライト）。フラット・グラデ禁止は 2D（文字・HUD・操作画面）だけ。
- 変わらない制約: 名前が主役で常に読めること、正面カメラ基準、オフライン動作、市場用語を使わない。

## 2. 作り直す対象（11点）
**関数名・引数（options）・返り値の Group と userData のヘルパーは現行のまま維持**してください（`src/display/three3d/models_extra/index.ts` が呼んでいる。差し替えるだけで動くこと）。
新しい options を足すのは可（省略時に今と同じ動きになること）。`toonMap` 引数は残してよい（無視してよい）。

| # | ファイル / 関数 | 維持するヘルパー | 質感のイメージ（参照写真を言葉で） |
|---|---|---|---|
| 1 | tairyo_flag.js / createTairyoFlag | setText, 布の揺れ（setWave 相当） | 漁港に掲げた綿の大漁旗。染めのにじみ、布のしわ、逆光でうっすら透ける。風で裾が大きくはためく |
| 2 | lighthouse_beam.js / createLighthouseAndBeam | setBeamAngle, setBeamVisible, setBeamYaw, beamPivot/outerBeam/innerBeam | 白い灯台。塗装の白に潮風の汚れ、赤帯は少し褪色。灯室のガラス越しに光源、光の帯は大気中の光（ボリューム感、発光） |
| 3 | fishing_boat.js / createFishingBoat | setPlateText, マストの旗取り付け | 小型漁船。白と赤の塗装、舷側の擦れと錆汁、タイヤのフェンダー、木の甲板、操舵室の窓 |
| 4 | quay_and_sea.js / createQuayAndSea | （options のみ） | 濡れたコンクリートの岸壁、海側に藻とフジツボの帯、錆びた係船柱。海は深い藍、細かい波とうねり、灯りの映り込み |
| 5 | title_sign.js / createTitleSign | setTitle | 港の番号標識。白地・赤枠のホーロー板、ボルト留め、縁の欠けと錆。背面は鉄骨。**文字面は平坦で明るく** |
| 6 | harbor_clock_tower.js / createHarborClockTower | 灯の色切替（lightColor） | 港の角型時計塔。錆びた鉄骨と白い文字盤（正円。楕円にしない）、上部に信号灯 |
| 7 | fishbox_rack_envelopes.js / createFishboxRackAndEnvelopes | setLetter, setOpen, setDone | 魚市場の木の魚箱を積んだ棚。封筒は生成りの和紙風。開くフラップ、済の朱の判 |
| 8 | pier_and_bollards.js / createPierAndBollards | setOccupied | 木の桟橋（濡れた板、隙間）と鉄の係船杭（錆、ロープの擦れ跡で光った部分） |
| 9 | rotating_lighthouse.js / createRotatingLighthouse | setCourseLabels, setRotation | #2 と同じ灯台の質感。周りの看板は木の板に白ペンキ |
| 10 | tide_gauge.js / createTideGauge | 段数（currentLevel）の切替 | 岸壁に付いた潮位標。白と赤の目盛り板、下の方は濡れて藻が付く |
| 11 | rope.js / createRope | setEndpoints | 生成りの撚りロープ（3本撚りが見える）、端のほつれ、錆びた金具 |

**札本体・信号灯（models.js）は今回の対象外**ですが、同じ質感方針で作り直す予定です。共通の木材・錆・塗装マテリアルは使い回せるように作ってください。

### 2.1 表示画面担当からの追加要望（options の追加で対応。省略時は現行どおり）
| 対象 | 要望 | 追加する options / ヘルパーの例 |
|---|---|---|
| #7 封筒 | 「選ばれた」状態がわかる軽い強調（少し手前に出る＋縁がわずかに光る程度。名前・頭文字を隠さない） | `setSelected(index, on)` |
| #10 潮位標 | 札の横に置ける**薄型版**（幅を札の約1/4に収める） | `variant: 'slim'` |
| #8 桟橋 | **横並び配置**オプション（正面カメラで手前のコースが奥のコースを隠さない） | `layout: 'side-by-side'` |
| #4 岸壁と海面 | 正面カメラ用の**低い版**（画面下端に収まり、札の名前にかからない高さ） | `variant: 'low'` |
| #9 回転灯台 | **止まる先を外から指定**できる構造（ランダムにしない。演出側が「このコースで止める」と指示する） | `spinTo(courseIndex, durationSec)`（現行の setRotation は残す） |

組み込みの窓口は `src/display/three3d/models_extra/index.ts`（`window.HarborModelsExtra.createXxx` を包んでいる）。**関数名と既存の引数はこれに合わせて維持**してください。

## 3. 技術条件
- Three.js（リポジトリ同梱のバージョン）。`MeshStandardMaterial` / `MeshPhysicalMaterial`（布の透過・海面）を使用
- 角の面取り: 箱形のものは必ずベベル（RoundedBox 相当）。カクカクに見える最大の原因なので最優先
- 形状: プリミティブの組み合わせだけで済ませず、必要なら glTF（.glb）で作ったモデルを同梱してよい
- 素材: **CC0 のテクスチャ・HDRI を同梱**（Poly Haven / ambientCG など）。`docs/numazu_ob_quiz_scoreboard/mock/assets_3d/LICENSES.md` に、素材名・入手元URL・ライセンスを1行ずつ記載
- 容量上限: assets_3d 全体で **60MB 以内**（目安: .glb 1個 5MB 以内、テクスチャは KTX2 または JPG/WebP、2K 上限）
- 画質切替: 各関数に `quality: 'high' | 'low'`（省略時 'high'）を追加。'low' はテクスチャ 1K 以下、法線マップ以外の追加マップ省略、布・ロープは静止
- オフライン: CDN 読み込み禁止。すべてリポジトリ内のファイル
- ライティングは design_system.md のとおり（夕方の終わり、正面上方の作業灯＋左奥の橙の残光＋藍の環境光）。プレビューで使った HDRI も同梱

## 4. 確認方法
- `docs/numazu_ob_quiz_scoreboard/mock/models_preview.html` を更新し、**11点それぞれを「前回（v1）／今回（v2 高画質）／今回（v2 軽量）」で並べて比較**できるようにする（切替ボタンでよい）
- FPS 表示を付ける（高画質・軽量それぞれ）

## 5. やらないこと
- **演出コード（表示画面の動き・文字・配置・タイミング）は触らない**。`src/display/` の演出側、`models_extra/index.ts` は変更しない（関数の互換を保てば変更不要のはず）
- 2D の画面（HUD・操作画面）は触らない

## 6. 完了条件
- main に commit & push（push されていないものは未完了扱い）
- 短いメモ（`docs/numazu_ob_quiz_scoreboard/mock/assets_3d/NOTES_v2.md`）: 使った素材とライセンス、高画質/軽量で切ったもの、想定GPU負荷、互換を崩した点があればその一覧

## 7. 確認事項（造形担当ではなく統括へ）
- title_sign.js の既定の大会名が「宏大杯」になっている。要件定義の大会名は「沼東OB例会 1st」。どちらが正しいか統括で確認する（操作画面のヘッダーも「宏大杯」）
