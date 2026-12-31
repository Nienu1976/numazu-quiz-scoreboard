// 表示画面へ送る状態から「いま、スラッシュを取る問題」を決める純関数。
// 対象外: ペーパー（1R・ExR第1部）、3Rのコース選択、1R結果発表、待機、組・ラウンドの終了後、サドンデス待ち。
import type { DisplayPayload, SlashTarget } from './protocol';

const NONE = (label: string): SlashTarget => ({ qno: 0, active: false, label });

export function slashTargetOf(p: DisplayPayload | undefined): SlashTarget {
  if (!p) return NONE('待機中');
  switch (p.stage) {
    case 'r1': return NONE('1R ペーパー（対象外）');
    case 'exr1': return NONE('ExR 第1部 ペーパー（対象外）');
    case 'course': return NONE('3R コース選択');
    case 'intro': return NONE('1R結果発表');
    case 'r2': {
      const r = p.r2;
      if (!r) return NONE('待機中');
      if (r.phase === 'done' || r.phase === 'needSD') return NONE(`${r.label} 終了`);
      const qno = r.questionNo ?? 0;
      return { qno, active: qno > 0, label: `2R ${r.label}${r.phase === 'sd' ? ' SD' : ''}` };
    }
    case 'round': {
      const r = p.round;
      if (!r) return NONE('待機中');
      if (r.phase === 'done' || r.phase === 'needSD') return NONE(`${r.label} 終了`);
      // 3R-C は通し番号ではなく、選ばれた封筒の問題番号（問題ファイルの番号）に追従する
      if (r.kind === '3R-C' && r.phase === 'main' && r.envelopes?.length) {
        const qno = r.envelopes.find((e) => e.current)?.questionNo ?? 0;
        return { qno, active: qno > 0, label: qno > 0 ? r.label : `${r.label} 封筒の選択待ち` };
      }
      const qno = r.questionNo;
      return { qno, active: qno > 0, label: `${r.label}${r.phase === 'sd' ? ' SD' : ''}` };
    }
    default: return NONE('待機中');
  }
}

/** 表示画面の帯が使う「いまの通し番号」（0=スラッシュ対象外）。3R-C で封筒を選んでも進まない */
export function slashSeqOf(p: DisplayPayload | undefined): number {
  if (p?.stage === 'round' && p.round && p.round.phase !== 'done' && p.round.phase !== 'needSD') return p.round.questionNo;
  return slashTargetOf(p).qno;
}

export const sameTarget = (a: SlashTarget | null, b: SlashTarget | null) => !!a && !!b && a.qno === b.qno && a.active === b.active && a.label === b.label;
