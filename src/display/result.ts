// セット終了後の「セット結果」画面の中身と出し入れ（DOM なし・テスト可能）。
// 順位は engine の finalRanking（操作画面から席番の並びで届く）をそのまま使い、表示側で並べ替えない。
import type { DisplayPayload, PlateKey } from '../shared/protocol';

export interface ResultRow { rank: number; name: string; name2?: string; plate: PlateKey | null; o: number; x: number; pts: number | null }
export interface ResultModel { key: string; title: string; winners: ResultRow[]; losers: ResultRow[] }

/** 帯が出てから結果画面に切り替えるまで */
export const RESULT_BAND_HOLD_MS = 4_000;
/** 帯が出た知らせが来ない場合でも、この時間で結果画面にする（勝ち抜けが6人続く演出は約14秒） */
export const RESULT_MAX_WAIT_MS = 20_000;

const ROUND_NAME = { '3R-A': '第3ラウンド', '3R-B': '第3ラウンド', '3R-C': '第3ラウンド', ExR2: '敗者復活', SF: '準決勝' } as const;

interface Seat { seatNo: number; displayName: string; displayName2?: string; plate: PlateKey | null; status: 'play' | 'win' | 'out'; o: number; x: number; score?: number; c?: number; w?: number }

function build(key: string, title: string, seats: Seat[], ranking: number[], kind: string): ResultModel {
  const bySeat = new Map(seats.map((s) => [s.seatNo, s]));
  const winners: ResultRow[] = [], losers: ResultRow[] = [];
  ranking.forEach((no, i) => {
    const s = bySeat.get(no);
    if (!s) return;
    // 3R-A の○は現在の点（誤答で0に戻る）、3R-B の○は正解P。ポイント制（7by7・SF）は得点も出す
    const o = kind === '3R-A' ? s.score ?? 0 : kind === '3R-B' ? s.c ?? 0 : s.o;
    const pts = kind === '3R-B' ? (s.c ?? 0) * (s.w ?? 0) : kind === 'SF' ? s.score ?? 0 : null;
    (s.status === 'win' ? winners : losers).push({ rank: i + 1, name: s.displayName, ...(s.displayName2 ? { name2: s.displayName2 } : {}), plate: s.plate, o, x: s.x, pts });
  });
  return { key, title, winners, losers };
}

/** 結果画面を出す状態なら中身、そうでなければ null。決勝（F）は優勝演出があるので出さない */
export function resultModel(p: DisplayPayload): ResultModel | null {
  if (p.stage === 'r2' && p.r2) {
    const r = p.r2;
    if (r.phase !== 'done' || !r.finalRanking || r.resultClosed) return null;
    return build(`2R:${r.groupIndex}`, `第2ラウンド　${r.label}`, r.seats, r.finalRanking, '2R');
  }
  if (p.stage === 'round' && p.round) {
    const r = p.round;
    if (r.kind === 'F' || r.phase !== 'done' || !r.finalRanking || r.resultClosed) return null;
    if (r.kind === 'SF' && !r.sfReveal) return null; // 結果発表を押すまで順位と得点を出さない
    return build(r.unitKey, `${ROUND_NAME[r.kind]}　${r.label}`, r.seats, r.finalRanking, r.kind);
  }
  return null;
}

export class ResultGate {
  private model: ResultModel | null = null;
  private waiting = false;
  private since = 0;
  private bandAt: number | null = null;

  /** 状態を受け取るたびに呼ぶ。ended = いまの操作でセットが終わった（帯の演出が始まる） */
  update(model: ResultModel | null, ended: boolean, now: number): void {
    const same = !!model && model.key === this.model?.key;
    this.model = model;
    if (!model) { this.waiting = false; return; }
    if (same) return; // 待ち中なら待ち続け、表示中なら表示し続ける（確定操作などの再送）
    this.waiting = ended; // 再読み込み・組の切替・「結果画面を出す」はすぐ出す
    this.since = now;
    this.bandAt = null;
  }
  /** 終了の帯が画面に出た */
  bandShown(now: number): void {
    if (this.waiting && this.bandAt === null) this.bandAt = now;
  }
  /** いま出すべき中身 */
  current(now: number): ResultModel | null {
    if (this.waiting) {
      const due = this.bandAt !== null ? this.bandAt + RESULT_BAND_HOLD_MS : this.since + RESULT_MAX_WAIT_MS;
      if (now < due) return null;
      this.waiting = false;
    }
    return this.model;
  }
}
