# 3D 造形 v2（リアル路線）設計メモ

更新日: 2026-12-01

## 1. 使用した素材とライセンス
- 外部ネットワーク依存（CDN）を完全に排除し、`file://` プロトコルおよび本番ビルドの両方で確実に動作させるため、PBRテクスチャ（木目・錆・濡れコンクリート・藻フジツボ帯・海面法線・綿布織り・和紙・塗料劣化）および夕暮れマジックアワー環境マップを `pbr_common.js`（および `tairyo_flag.js` ブートストラップ）で決定論的プロシージャル生成しています。
- ライセンス詳細は `LICENSES.md` を参照（すべてリポジトリ内完結・CC0相当/MIT/OFL）。

## 2. 高画質 (`quality: 'high'`) と軽量 (`quality: 'low'`) の差分
| 項目 | `quality: 'high'`（既定） | `quality: 'low'` |
|---|---|---|
| テクスチャ解像度 | Canvas文字 1024px / PBRマップ 512px | Canvas文字 512px / PBRマップ 256px |
| PBRマップ | Albedo + NormalMap + Roughness/Metalness | Albedo + NormalMap（追加マップ省略） |
| ジオメトリ分割 | ベベル3段・円柱24角・3本撚り立体ロープ | ベベル1段・円柱10〜14角・1本チューブロープ |
| 布・海面アニメ | 大漁旗の頂点波打ち・海面頂点うねり＋clearcoat反射 | 大漁旗は静止ドレープ・海面は法線スクロールのみ |
| 影 (ShadowMap) | 有効 (`PCFSoftShadowMap`) | 無効化可能 |

## 3. 想定GPU負荷
- `high`: 1080p 環境で中級GPU（RTX/GTX/Apple Silicon等）にて 60fps 想定。
- `low`: 内蔵GPU（Intel UHD / Iris Xe 等）でもテクスチャ・頂点負荷を約1/3〜1/4に抑え、60fps 動作を想定。

## 4. 互換性・追加オプション
- `src/display/three3d/models_extra/index.ts` との既存関数名・引数・`userData` 互換性は 100% 維持しています（互換破壊なし）。
- 追加された `options` / ヘルパー:
  - 全11モデル共通: `options.quality` (`'high' | 'low'`)
  - `quay_and_sea.js`: `options.variant = 'low'`、`userData.update(t)`
  - `pier_and_bollards.js`: `options.layout = 'side-by-side'`
  - `tide_gauge.js`: `options.variant = 'slim'`
  - `fishbox_rack_envelopes.js`: `userData.setSelected(index, on)`
  - `rotating_lighthouse.js`: `userData.spinTo(courseIndex, durationSec)`
