import type { Plate } from './types';

/** 1R順位 → プレート (§5.3) */
export function plateOf(rank: number): Plate {
  if (rank <= 5) return 'red';
  if (rank <= 15) return 'blue';
  if (rank <= 30) return 'yellow';
  return 'green';
}
export const PLATE_INITIAL_O: Record<Plate, number> = { red: 3, blue: 2, yellow: 1, green: 0 };

/** 2R組分け【確定 A2】: 組 = ((1R順位 − 1) mod n) + 1。順位順の配列を n 組へ（組内は順位順） */
export function modGroups<T>(orderedByRank: T[], groups: number): T[][] {
  const res: T[][] = Array.from({ length: groups }, () => []);
  orderedByRank.forEach((item, i) => res[i % groups].push(item));
  return res;
}

/**
 * SF組分け【確定 A4】: 3R抜け順→1R順位で 1〜12番、ExR復活2人を 13・14番（ExR抜け順→1R順位）。
 * 奇数番=1組、偶数番=2組。groups は [1組, 2組]（各組は番号順）。
 */
export interface SfCandidate { playerId: string; winOrder: number; r1Rank: number }
export function sfGroups(r3: SfCandidate[], exr: SfCandidate[]) {
  const by = (a: SfCandidate, b: SfCandidate) => a.winOrder - b.winOrder || a.r1Rank - b.r1Rank;
  const numbered = [...[...r3].sort(by), ...[...exr].sort(by)].map((c) => c.playerId); // 配列index+1 が番号
  const groups: string[][] = [[], []];
  numbered.forEach((id, i) => groups[i % 2].push(id)); // 番号 odd(=index even) → 1組
  return { numbered, groups };
}

export function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (b[i] ?? 0) - (a[i] ?? 0); // 降順
    if (d !== 0) return d;
  }
  return 0;
}
