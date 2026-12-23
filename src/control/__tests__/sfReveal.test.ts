import { describe, expect, it } from 'vitest';
import { createRound, replay, type Event, type RoundInit } from '../../engine';
import { sfCanReveal, sfRevealPlan } from '../payload';

const init: RoundInit = { kind: 'SF', questionBase: 100, entries: [1, 2, 3, 4].map((r) => ({ playerId: `p${r}`, r1Rank: r, initialO: 0 })) };
const run = (ev: Event[]) => replay(init, ev);
const ok = (id: string): Event => ({ type: 'correct', playerId: id });

describe('SF 結果発表の中身', () => {
  it('タイムアップ前は発表できない', () => {
    expect(sfCanReveal(createRound(init))).toBe(false);
    expect(sfCanReveal(run([{ type: 'timeUp' }]))).toBe(true);
  });
  it('判定確定の前でも後でも、engine の順位と同じ', () => {
    const before = run([ok('p3'), ok('p3'), ok('p2'), { type: 'timeUp' }]);
    const after = run([ok('p3'), ok('p3'), ok('p2'), { type: 'timeUp' }, { type: 'abort' }]);
    const plan = sfRevealPlan(before);
    expect(plan).toEqual(sfRevealPlan(after));
    expect(plan.order).toEqual([3, 2, 1, 4]);
    expect([...plan.winners].sort()).toEqual([2, 3]);
    expect(plan.tied).toEqual([]);
  });
  it('勝ち抜けの境目が同点なら、勝ち抜けは確定した人だけ', () => {
    const plan = sfRevealPlan(run([ok('p4'), ok('p4'), ok('p2'), ok('p3'), { type: 'timeUp' }]));
    expect(plan).toEqual({ order: [4, 2, 3, 1], winners: [4], tied: [2, 3] });
  });
});
