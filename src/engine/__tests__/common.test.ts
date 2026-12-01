import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '../config';
import { sdStart, sdApply } from '../sd';
import { plateOf, modGroups, sfGroups } from '../ranking';
import type { Event } from '../types';

const R1 = { A: 12, B: 5, C: 30 };
const run = (players: string[], slots: number, evs: Event[], cfg = DEFAULT_CONFIG) =>
  evs.reduce((s, e) => sdApply(s, e, R1, cfg), sdStart(players, slots, cfg));

describe('サドンデス §4.6', () => {
  it('上限は 対象者数+1', () => {
    expect(sdStart(['A', 'B', 'C'], 2, DEFAULT_CONFIG).maxQuestions).toBe(4);
  });
  it('例1: スルー → C× → 残り在席2=残り枠2 で A,B 獲得 (1R順)', () => {
    const s = run(['A', 'B', 'C'], 2, [{ type: 'through' }, { type: 'wrong', playerId: 'C' }]);
    expect(s.finished).toBe(true);
    expect(s.order).toEqual(['B', 'A', 'C']);
  });
  it('例2: A○ → 3問スルー → 上限で1R上位B が獲得', () => {
    const s = run(['A', 'B', 'C'], 2, [
      { type: 'correct', playerId: 'A' },
      { type: 'through' }, { type: 'through' }, { type: 'through' },
    ]);
    expect(s.finished).toBe(true);
    expect(s.winners).toEqual(['A', 'B']);
    expect(s.order).toEqual(['A', 'B', 'C']);
  });
  it('○で枠が埋まれば終了', () => {
    const s = run(['A', 'B', 'C'], 1, [{ type: 'correct', playerId: 'C' }]);
    expect(s.finished).toBe(true);
    expect(s.order[0]).toBe('C');
  });
  it('終了後・対象外・獲得/失格済みの入力は無視', () => {
    const s0 = sdStart(['A', 'B', 'C'], 1, DEFAULT_CONFIG);
    expect(sdApply(s0, { type: 'correct', playerId: 'Z' }, R1, DEFAULT_CONFIG)).toBe(s0);
    const s1 = sdApply(s0, { type: 'wrong', playerId: 'A' }, R1, DEFAULT_CONFIG);
    expect(sdApply(s1, { type: 'correct', playerId: 'A' }, R1, DEFAULT_CONFIG)).toBe(s1);
  });
  it('wrongEndsQuestion=false なら×で問題数が進まない', () => {
    const cfg = { ...DEFAULT_CONFIG, wrongEndsQuestion: false };
    const s = run(['A', 'B', 'C', 'D'], 1, [{ type: 'wrong', playerId: 'A' }], cfg);
    expect(s.questionCount).toBe(0);
  });
});

describe('プレート・蛇腹', () => {
  it('プレート境界', () => {
    expect([1, 5, 6, 15, 16, 30, 31, 60].map(plateOf)).toEqual(
      ['red', 'red', 'blue', 'blue', 'yellow', 'yellow', 'green', 'green']);
  });
  it('2R組分け: 組 = (1R順位-1) mod 5 + 1（A2）', () => {
    const g = modGroups(Array.from({ length: 60 }, (_, i) => i + 1), 5);
    expect(g[0].slice(0, 4)).toEqual([1, 6, 11, 16]);
    expect(g[4].slice(0, 3)).toEqual([5, 10, 15]);
    expect(g.every((x) => x.length === 12)).toBe(true);
    const cnt = (gi: number, plate: string) => g[gi].filter((r) => plateOf(r) === plate).length;
    for (let gi = 0; gi < 5; gi++) expect([cnt(gi, 'red'), cnt(gi, 'blue'), cnt(gi, 'yellow'), cnt(gi, 'green')]).toEqual([1, 2, 3, 6]);
  });
  it('SF組分け: 3R抜け順→1R順位で1〜12番、ExR2人が13・14番、奇数=1組/偶数=2組（A4）', () => {
    const r3 = Array.from({ length: 12 }, (_, i) => ({ playerId: `c${i}`, winOrder: (i % 4) + 1, r1Rank: 100 - i }));
    const exr = [{ playerId: 'x2', winOrder: 2, r1Rank: 1 }, { playerId: 'x1', winOrder: 1, r1Rank: 50 }];
    const r = sfGroups(r3, exr);
    expect(r.numbered).toHaveLength(14);
    expect(r.numbered.slice(0, 3)).toEqual(['c8', 'c4', 'c0']); // 1抜け3人を1R順位順(100-i が小さい順=i大きい順)
    expect(r.numbered.slice(12)).toEqual(['x1', 'x2']);
    expect(r.groups[0]).toHaveLength(7);
    expect(r.groups[0][0]).toBe(r.numbered[0]);
    expect(r.groups[1][0]).toBe(r.numbered[1]);
    expect(r.groups[0][6]).toBe('x1'); // 13番 → 1組
    expect(r.groups[1][6]).toBe('x2'); // 14番 → 2組
  });
});
