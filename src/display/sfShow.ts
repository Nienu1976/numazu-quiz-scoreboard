// 準決勝（SF）の見せ方の進行。DOM・3D に依存しない（テスト可能）。
// ・タイムレース中は得点を伏せ、正解・誤答した札だけを短く光らせる
// ・「結果発表」（sfReveal の cue）で、下位から1人ずつ得点を開ける
// ・cue の無い状態（再読み込み・再接続）は演出せず、発表済みなら最終状態、発表前なら伏せた状態
import type { DisplayCue, DisplayRound } from '../shared/protocol';

export const SF_FLASH_MS = 1800;
/** タイムアップの表示時間と畳む時間。畳み終わってから札を大きく並べ直す（sfClock.ts と共通） */
export const SF_TIMEUP_HOLD_MS = 3200;
export const SF_FOLD_MS = 500;
export const SF_LEAD_MS = 1500;
export const SF_GAP_MS = 2500;
/** 勝ち抜けを争う最後の2人の前は、少し長く待つ */
export const SF_TOP_GAP_MS = 3400;
export const SF_FINAL_MS = 1600;
/** 強調した盤面を見せてから、セット結果画面に切り替えてよくなるまで */
export const SF_HOLD_MS = 9000;

export interface SfShow {
  /** 残り時間の板が無くなり、札を主役の並び（大きく2段）にする */
  after: boolean;
  /** 得点を開けた席番 */
  open: number[];
  /** 発表が終わり、勝ち抜けを強調する */
  final: boolean;
  /** 席番 → 順位（1始まり） */
  place: Record<number, number>;
  winners: number[];
  tied: number[];
  /** 席の添字 → 直前の判定 */
  flash: Record<number, 'ok' | 'ng'>;
}

/** 下位から i 番目（0始まり）を開ける時刻（開始からの経過ms） */
export function openTimes(n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(i === 0 ? SF_LEAD_MS : out[i - 1]! + (i >= n - 2 ? SF_TOP_GAP_MS : SF_GAP_MS));
  return out;
}

export class SfReveal {
  private key = '';
  private sig = '';
  private plan: DisplayRound['sfReveal'];
  private startedAt: number | null = null; // null = 演出していない（静止）
  private upAt = 0; // タイムアップ表示を畳み終える時刻
  private over = false;
  private flashes = new Map<number, { kind: 'ok' | 'ng'; until: number }>();

  /** 状態を受け取るたびに呼ぶ。cues は「いま再生する演出」（即時反映のときは undefined） */
  update(r: DisplayRound, cues: DisplayCue[] | undefined, now: number): void {
    const sig = JSON.stringify([r.sfReveal ?? null, r.seats.map((s) => s.score)]);
    if (r.unitKey !== this.key) { this.key = r.unitKey; this.startedAt = null; this.upAt = 0; this.flashes.clear(); }
    else if (sig !== this.sig) this.startedAt = null; // 得点の修正・1手戻す・伏せ直し
    this.sig = sig;
    this.plan = r.sfReveal;
    this.over = !!r.timer?.timeUp || r.phase === 'done';
    if (cues?.some((c) => c.kind === 'timeUp')) this.upAt = now + SF_TIMEUP_HOLD_MS + SF_FOLD_MS;
    if (!cues) { if (this.startedAt === null) this.flashes.clear(); return; }
    cues.forEach((c) => {
      if (c.seat !== undefined && (c.kind === 'correct' || c.kind === 'wrong')) this.flashes.set(c.seat, { kind: c.kind === 'correct' ? 'ok' : 'ng', until: now + SF_FLASH_MS });
      if (c.kind === 'sfReveal' && this.plan) { this.startedAt = now; this.flashes.clear(); }
    });
  }

  view(now: number): SfShow {
    for (const [seat, f] of this.flashes) if (now >= f.until) this.flashes.delete(seat);
    const flash: SfShow['flash'] = {};
    this.flashes.forEach((f, seat) => { flash[seat] = f.kind; });
    const p = this.plan;
    const after = this.over && now >= this.upAt;
    if (!p) return { after, open: [], final: false, place: {}, winners: [], tied: [], flash };
    const bottomUp = [...p.order].reverse();
    const times = openTimes(bottomUp.length);
    const t = this.startedAt === null ? Infinity : now - this.startedAt;
    const open = bottomUp.filter((_, i) => t >= times[i]!);
    const place: Record<number, number> = {};
    p.order.forEach((no, i) => { place[no] = i + 1; });
    return { after, open, final: t >= (times[times.length - 1] ?? 0) + SF_FINAL_MS, place, winners: p.winners, tied: p.tied, flash };
  }

  /** 発表の演出中（強調を見せている間も含む）。この間はセット結果画面に切り替えない */
  busy(now: number): boolean {
    if (this.startedAt === null || !this.plan) return false;
    const times = openTimes(this.plan.order.length);
    return now - this.startedAt < (times[times.length - 1] ?? 0) + SF_FINAL_MS + SF_HOLD_MS;
  }
}
