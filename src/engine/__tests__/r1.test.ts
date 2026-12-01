import { describe, it, expect } from 'vitest';
import { init1R, replayScore, rank1R, canFinalize, applyScore } from '../scoreRound';
import { undo } from '../events';
import type { Event } from '../types';

const mk = (n: number, absent: number[] = []) =>
  Array.from({ length: n }, (_, i) => ({ playerId: `p${i + 1}`, entryNo: i + 1, absent: absent.includes(i + 1) }));
const set = (id: string, score: number): Event => ({ type: 'setScore', playerId: id, score });

describe('1R', () => {
  it('点数降順で順位とプレート', () => {
    const s = replayScore(init1R(mk(4)), [set('p1', 50), set('p2', 90), set('p3', 70), set('p4', 10)]);
    const r = rank1R(s);
    expect(r.order).toEqual(['p2', 'p3', 'p1', 'p4']);
    expect(r.ranks.p2).toBe(1);
    expect(r.plates.p2).toBe('red');
  });
  it('同点は受付番号の小さい順（全順序）', () => {
    const s = replayScore(init1R(mk(3)), [set('p1', 50), set('p2', 50), set('p3', 50)]);
    expect(rank1R(s).order).toEqual(['p1', 'p2', 'p3']);
  });
  it('手動並べ替えで同点ブロックの順序を変更できる', () => {
    const s = replayScore(init1R(mk(3)), [set('p1', 50), set('p2', 50), set('p3', 50),
      { type: 'setTieOrder', playerIds: ['p3', 'p1', 'p2'] }]);
    expect(rank1R(s).order).toEqual(['p3', 'p1', 'p2']);
  });
  it('プレート境界(5/6位)の同点を警告', () => {
    const evs = Array.from({ length: 8 }, (_, i) => set(`p${i + 1}`, i < 4 ? 100 - i : 80));
    const r = rank1R(replayScore(init1R(mk(8)), evs));
    expect(r.boundaryTies).toEqual([5]);
    const r2 = rank1R(replayScore(init1R(mk(8)), Array.from({ length: 8 }, (_, i) => set(`p${i + 1}`, 100 - i))));
    expect(r2.boundaryTies).toEqual([]);
  });
  it('52人なら31-52位が緑', () => {
    const evs = Array.from({ length: 52 }, (_, i) => set(`p${i + 1}`, 100 - i));
    const r = rank1R(replayScore(init1R(mk(52)), evs));
    expect(r.plates.p52).toBe('green');
    expect(r.plates.p31).toBe('green');
    expect(r.plates.p30).toBe('yellow');
  });
  it('範囲外・非整数・不明な人の点数は無視。再入力は上書き', () => {
    const s = replayScore(init1R(mk(2)), [set('p1', 101), set('p1', -1), set('p1', 1.5), set('zz', 3), set('p1', 5), set('p1', 7)]);
    expect(s.scores).toEqual({ p1: 7 });
  });
  it('欠席者は順位対象外、確定は全員入力後のみ', () => {
    const init = init1R(mk(3, [3]));
    let s = replayScore(init, [set('p1', 10), { type: 'finalize' }]);
    expect(s.finalized).toBe(false);
    s = replayScore(init, [set('p1', 10), set('p2', 20), set('p3', 99)]);
    expect(canFinalize(s)).toBe(true);
    expect(rank1R(s).ranks.p3).toBeNull();
    expect(rank1R(s).order).toEqual(['p2', 'p1']);
    s = replayScore(init, [set('p1', 10), set('p2', 20), { type: 'finalize' }, set('p1', 0)]);
    expect(s.finalized).toBe(true);
    expect(s.scores.p1).toBe(10);
  });
});

describe('1R 同点の決め手（総得点→前半→第1連答→第2連答→じゃんけん）', () => {
  const tie = (id: string, field: 'half' | 'streak1' | 'streak2' | 'rps', value: number | null): Event => ({ type: 'setTieInput', playerId: id, field, value });
  const base = (n: number, score = 50) => Array.from({ length: n }, (_, i) => set(`p${i + 1}`, score));
  const run = (n: number, evs: Event[]) => rank1R(replayScore(init1R(mk(n)), [...base(n), ...evs]));
  it('前半得点が優先', () => {
    expect(run(3, [tie('p1', 'half', 20), tie('p2', 'half', 30), tie('p3', 'half', 10)]).order).toEqual(['p2', 'p1', 'p3']);
  });
  it('前半が同じなら第1連答、次に第2連答', () => {
    const r = run(4, [tie('p1', 'half', 20), tie('p2', 'half', 20), tie('p3', 'half', 20), tie('p4', 'half', 20),
      tie('p1', 'streak1', 3), tie('p2', 'streak1', 5), tie('p3', 'streak1', 5), tie('p4', 'streak1', 1),
      tie('p2', 'streak2', 1), tie('p3', 'streak2', 4)]);
    expect(r.order).toEqual(['p3', 'p2', 'p1', 'p4']);
    expect(r.unresolved).toEqual([]);
  });
  it('総得点が違えば追加入力は無視される', () => {
    const r = run(2, [tie('p1', 'half', 1), tie('p2', 'half', 99), set('p1', 60)]);
    expect(r.order).toEqual(['p1', 'p2']);
    const r2 = run(2, [tie('p1', 'half', 1), tie('p2', 'half', 99), set('p1', 60), set('p1', 50)]);
    expect(r2.order).toEqual(['p2', 'p1']); // 同点に戻ると入力が再び効く
  });
  it('じゃんけん順位（小さいほど上位）まで', () => {
    const r = run(3, [tie('p1', 'rps', 3), tie('p2', 'rps', 1), tie('p3', 'rps', 2)]);
    expect(r.order).toEqual(['p2', 'p3', 'p1']);
    expect(r.unresolved).toEqual([]);
  });
  it('解消しないと受付番号順＋未解決を報告（順位・境界・理由）', () => {
    const evs = Array.from({ length: 8 }, (_, i) => set(`p${i + 1}`, i < 4 ? 100 - i : 80));
    const r = rank1R(replayScore(init1R(mk(8)), [...evs, tie('p5', 'rps', 1)]));
    expect(r.order.slice(4)).toEqual(['p5', 'p6', 'p7', 'p8']);
    expect(r.unresolved).toHaveLength(1);
    expect(r.unresolved[0]).toMatchObject({ rank: 6, playerIds: ['p6', 'p7', 'p8'], boundary: false, reason: 'じゃんけん順位が未入力' });
    const r2 = rank1R(replayScore(init1R(mk(8)), evs));
    expect(r2.unresolved[0]).toMatchObject({ rank: 5, boundary: true });
    const r3 = rank1R(replayScore(init1R(mk(2)), [set('p1', 5), set('p2', 5), tie('p1', 'rps', 1), tie('p2', 'rps', 1)]));
    expect(r3.unresolved[0].reason).toBe('じゃんけん順位が同じ');
  });
  it('消去(null)・範囲外は扱いが正しい。変化なしは状態不変', () => {
    const s = replayScore(init1R(mk(2)), [...base(2), tie('p1', 'half', 5)]);
    expect(applyScore(s, tie('p1', 'half', 5))).toBe(s);
    expect(applyScore(s, tie('p1', 'half', -1))).toBe(s);
    expect(applyScore(s, tie('p1', 'rps', 0))).toBe(s);
    expect(replayScore(init1R(mk(2)), [...base(2), tie('p1', 'half', 5), tie('p1', 'half', null)]).tieInputs.p1).toEqual({});
  });
  it('undo で1項目ずつ戻る', () => {
    const evs = [...base(2), tie('p1', 'half', 5), tie('p2', 'half', 9)];
    expect(rank1R(replayScore(init1R(mk(2)), undo(evs))).order).toEqual(['p1', 'p2']);
    expect(rank1R(replayScore(init1R(mk(2)), evs)).order).toEqual(['p2', 'p1']);
  });
});
