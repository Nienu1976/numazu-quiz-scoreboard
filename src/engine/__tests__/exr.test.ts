import { describe, it, expect } from 'vitest';
import { init as initHelper, ok, ng, th, abort, sdStart, seat, replay } from './helpers';
import { initExR1, replayScore, exr1Result } from '../scoreRound';
import { DEFAULT_CONFIG } from '../config';
import type { Event } from '../types';

/** 点数分布 [[点,人数],...] から ExR1 を作る */
const dist = (d: [number, number][]) => {
  const entries: { playerId: string; entryNo: number }[] = [];
  const evs: Event[] = [];
  let n = 0;
  for (const [score, cnt] of d) for (let k = 0; k < cnt; k++) {
    n++; entries.push({ playerId: `p${n}`, entryNo: n });
    evs.push({ type: 'setScore', playerId: `p${n}`, score });
  }
  return replayScore(initExR1(entries), evs);
};

describe('ExR phase1 §8.1 常に上位12人（正解数→1R順位）', () => {
  it('要件の例（10点2, 9点7, 8点6）: 同点は1R順位で並べ、ちょうど12人', () => {
    const r = exr1Result(dist([[10, 2], [9, 7], [8, 6], [7, 33]]));
    expect(r.advancers).toHaveLength(12);
    expect(r.advancers.slice(0, 2)).toEqual(['p1', 'p2']);
    expect(r.advancers[11]).toBe('p12'); // 8点の先頭3人(1R順位順)まで
  });
  it('1R順位の高い人が同点で先に進出する', () => {
    const es = ['a', 'b', 'c'].map((id, i) => ({ playerId: id, entryNo: i + 1, r1Rank: [30, 2, 9][i] }));
    const s = replayScore(initExR1(es), es.map((e) => ({ type: 'setScore', playerId: e.playerId, score: 8 }) as Event));
    expect(exr1Result(s, { ...DEFAULT_CONFIG, exrCapacity: 2 }).advancers).toEqual(['b', 'c']);
  });
  it('対象が12人以下なら全員進出', () => {
    expect(exr1Result(dist([[5, 7]])).advancers).toHaveLength(7);
  });
  it('欠席者・未入力者は対象外', () => {
    const es = [{ playerId: 'a', entryNo: 1 }, { playerId: 'b', entryNo: 2, absent: true }, { playerId: 'c', entryNo: 3 }];
    const s = replayScore(initExR1(es), [{ type: 'setScore', playerId: 'a', score: 3 }, { type: 'setScore', playerId: 'b', score: 9 }]);
    expect(exr1Result(s).advancers).toEqual(['a']);
  });
});

describe('ExR phase2 4○1×', () => {
  const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
  const i = initHelper('ExR2', ids);
  it('4○で復活、1×で失格', () => {
    expect(seat(replay(i, [ok('A'), ok('A'), ok('A'), ok('A')]), 'A').status).toBe('win');
    expect(seat(replay(i, [ng('A')]), 'A').status).toBe('out');
  });
  it('2人勝ち抜けで done', () => {
    const four = (id: string) => [ok(id), ok(id), ok(id), ok(id)];
    const s = replay(i, [...four('C'), ...four('B')]);
    expect(s.phase).toBe('done');
    expect(s.finalRanking!.slice(0, 2)).toEqual(['C', 'B']);
  });
  it('§3.2: 在席数 ≤ 残り枠で全員復活（5人失格で残り1人→…）', () => {
    const s = replay(i, [ng('A'), ng('B'), ng('C'), ng('D')]); // 在席 E,F = 残り枠2
    expect(s.phase).toBe('done');
    expect(s.finalRanking!.slice(0, 2)).toEqual(['E', 'F']);
  });
  it('打ち切り: ○多 → SD → 1R順位（×は基準にならない）', () => {
    let s = replay(i, [ok('B'), ok('C'), ok('D'), abort]);
    expect(s.phase).toBe('needSD');
    expect(s.sdPending).toEqual({ players: ['B', 'C', 'D'], slots: 2 });
    s = replay(i, [ok('B'), ok('C'), ok('D'), abort, sdStart, th, th, th, th]);
    expect(s.phase).toBe('done');
    expect(s.finalRanking!.slice(0, 3)).toEqual(['B', 'C', 'D']);
  });
  it('開始時に2人以下なら全員復活', () => {
    expect(replay(initHelper('ExR2', ['A', 'B']), []).phase).toBe('done');
  });
});
