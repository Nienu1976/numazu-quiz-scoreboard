// 受信メッセージを「即時反映」「演出再生」「無視」に振り分ける。DOM/3D非依存（テスト可能）。
// 演出は ID 付きで明示された cues のみ再生し、状態の差分からは推測しない。
import type { DisplayCue, DisplayPayload } from '../shared/protocol';

export type Decision =
  | { mode: 'instant' }                  // 状態だけで即座に反映（演出なし）
  | { mode: 'play'; cues: DisplayCue[] } // 状態を反映したうえで cues を再生
  | { mode: 'ignore' };                  // 再生済みの演出だけを持つ重複メッセージ

export class CueGate {
  private seen = new Set<string>();
  private lastGroup: number | null = null;

  handle(payload: DisplayPayload, cues: DisplayCue[] | undefined): Decision {
    const group = payload.stage === 'r2' && payload.r2 ? payload.r2.groupIndex : null;
    const prevGroup = this.lastGroup;
    this.lastGroup = group;
    const list = cues ?? [];
    if (list.length && list.every((c) => this.seen.has(c.id))) { this.lastGroup = prevGroup; return { mode: 'ignore' }; }
    // 組が変わった・2R以外・初回は、演出があっても再生しない（旧組の勝者が新組に見える不具合の防止）
    const fresh = list.filter((c) => !this.seen.has(c.id) && c.group === group);
    list.forEach((c) => this.seen.add(c.id));
    if (this.seen.size > 5000) this.seen = new Set([...this.seen].slice(-1000));
    if (!fresh.length || group === null || prevGroup !== group) return { mode: 'instant' };
    return { mode: 'play', cues: fresh };
  }
}
