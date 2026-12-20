// 受信メッセージを「即時反映」「演出再生」「無視」に振り分ける。DOM/3D非依存（テスト可能）。
// 演出は ID 付きで明示された cues のみ再生し、状態の差分からは推測しない。
import type { DisplayCue, DisplayPayload } from '../shared/protocol';

export type Decision =
  | { mode: 'instant' }                  // 状態だけで即座に反映（演出なし）
  | { mode: 'play'; cues: DisplayCue[] } // 状態を反映したうえで cues を再生
  | { mode: 'ignore' };                  // 再生済みの演出だけを持つ重複メッセージ

export class CueGate {
  private seen = new Set<string>();
  private lastKey: string | null = null;

  handle(payload: DisplayPayload, cues: DisplayCue[] | undefined): Decision {
    // 演出を再生してよいのは 2R（組）と 1R結果発表（組）のみ。種類や組が変わった直後は必ず即時反映
    const group = payload.stage === 'r2' && payload.r2 ? payload.r2.groupIndex : payload.stage === 'intro' && payload.intro ? payload.intro.groupIndex
      : payload.stage === 'round' && payload.round ? payload.round.unitIndex : payload.stage === 'course' ? 0 : null;
    const key = group === null ? null : `${payload.stage}:${payload.stage === 'round' ? payload.round!.unitKey : ''}:${group}`;
    const prevKey = this.lastKey;
    this.lastKey = key;
    const list = cues ?? [];
    if (list.length && list.every((c) => this.seen.has(c.id))) { this.lastKey = prevKey; return { mode: 'ignore' }; }
    // 組が変わった・2R以外・初回は、演出があっても再生しない（旧組の勝者が新組に見える不具合の防止）
    const fresh = list.filter((c) => !this.seen.has(c.id) && c.group === group);
    list.forEach((c) => this.seen.add(c.id));
    if (this.seen.size > 5000) this.seen = new Set([...this.seen].slice(-1000));
    if (!fresh.length || key === null || prevKey !== key) return { mode: 'instant' };
    return { mode: 'play', cues: fresh };
  }
}

/** スラッシュの二重受信対策。同じ ID は二度出さない（操作画面の再送・複数経路）。再読み込みで空になるので、直近の1件は再表示される */
export class SlashGate {
  private seen = new Set<string>();
  accept(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-500));
    return true;
  }
}
