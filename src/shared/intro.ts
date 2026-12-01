// 1R結果のターンオーバー発表の段取り（操作画面と表示画面で共有）。点数は扱わない（非公表）。
import type { IntroRow, PlateKey } from './protocol';

export const PLATE_ORDER: PlateKey[] = ['red', 'blue', 'yellow', 'green'];
export const PLATE_JA: Record<PlateKey, string> = { red: '赤', blue: '青', yellow: '黄', green: '緑' };
/** 2R開始時のアドバンテージ（プレート由来の初期○） */
export const PLATE_ADV: Record<PlateKey, number> = { red: 3, blue: 2, yellow: 1, green: 0 };

export interface IntroStep { t: 'title' | 'cut' | 'show' | 'flip' | 'end'; plate?: PlateKey; label: string }

/** rows の中に実際にいるプレートだけ、赤→青→黄→緑の順に カットイン→札を出す→名前を出す */
export function introSteps(rows: IntroRow[]): IntroStep[] {
  const steps: IntroStep[] = [{ t: 'title', label: 'タイトル' }];
  for (const pl of PLATE_ORDER) {
    if (!rows.some((r) => r.plate === pl)) continue;
    const n = PLATE_JA[pl];
    steps.push({ t: 'cut', plate: pl, label: `${n} カットイン` });
    steps.push({ t: 'show', plate: pl, label: `${n} 札を出す` });
    steps.push({ t: 'flip', plate: pl, label: `${n} 名前を出す` });
  }
  steps.push({ t: 'end', label: '発表終了' });
  return steps;
}

export const sortIntroRows = (rows: IntroRow[]) =>
  [...rows].sort((a, b) => PLATE_ORDER.indexOf(a.plate) - PLATE_ORDER.indexOf(b.plate) || a.rank - b.rank);
