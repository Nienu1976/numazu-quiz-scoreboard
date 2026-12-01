import { describe, it, expect } from 'vitest';
import { init, ok, ng, th, seat, replay } from './helpers';
import { currentQuestionNo, questionBaseAfter, QUESTION_BASE_PAPER, createRound } from '../round';
import { undo } from '../events';
import { replayCourses, unassigned } from '../courses';
import { init1R, replayScore, rank1R } from '../scoreRound';
import { DEFAULT_CONFIG } from '../config';
import type { Event } from '../types';

const rep = (n: number, e: Event) => Array.from({ length: n }, () => e);

describe('問題数上限（ラウンド別）', () => {
  it('既定: 2R40 / 3R50 / ExR2 30 / F60', () => {
    const c = DEFAULT_CONFIG.maxQuestionsByKind;
    expect([c['2R'], c['3R-A'], c['3R-B'], c['3R-C'], c.ExR2, c.F]).toEqual([40, 50, 50, 50, 30, 60]);
  });
  it('2R: 40問目の終了で判定→needSD', () => {
    const j = init('2R', ['A', 'B', 'C', 'D', 'E', 'F', 'G'], { seatsToWin: 2, initialO: { A: 1, B: 1, C: 1 } });
    expect(replay(j, rep(39, th)).phase).toBe('main');
    const s = replay(j, rep(40, th));
    expect(s.phase).toBe('needSD');
    expect(s.sdPending!.players).toEqual(['A', 'B', 'C']);
  });
  it('F: 60問で打ち切り、fReadToEnd=true なら打ち切らない', () => {
    const ids = ['A', 'B', 'C', 'D'];
    expect(replay(init('F', ids), rep(60, th)).phase).toBe('needSD');
    expect(replay(init('F', ids, { config: { fReadToEnd: true } }), rep(60, th)).phase).toBe('main');
  });
  it('maxQuestions で一括上書きできる', () => {
    expect(replay(init('F', ['A', 'B', 'C'], { config: { maxQuestions: 3 } }), rep(3, th)).phase).toBe('needSD');
  });
});

describe('通し問題番号（F3）', () => {
  const ids = ['A', 'B', 'C', 'D', 'E'];
  it('2R 1組目は101から。○/×/スルーで+1、無視された入力では進まない', () => {
    const j = init('2R', ids, { seatsToWin: 2 });
    expect(currentQuestionNo(createRound(j))).toBe(QUESTION_BASE_PAPER + 1);
    expect(currentQuestionNo(replay(j, [ok('A'), ng('B'), th]))).toBe(104);
    expect(currentQuestionNo(replay(j, [ok('ZZ')]))).toBe(101);
  });
  it('wrongEndsQuestion=false: ×では進まない', () => {
    const j = init('2R', ids, { seatsToWin: 2, config: { wrongEndsQuestion: false } });
    expect(currentQuestionNo(replay(j, [ng('A')]))).toBe(101);
  });
  it('ユニットをまたぐ: 次のユニットの起点 = 前のユニットの終了番号。SDの問題も数える', () => {
    const j1 = init('2R', ids, { seatsToWin: 1, initialO: { A: 1, B: 1 } });
    const s1 = replay(j1, [th, th, { type: 'abort' }, { type: 'sdStart' }, ok('A')]);
    expect(s1.phase).toBe('done');
    expect(questionBaseAfter(s1)).toBe(100 + 2 + 1);
    const s2 = createRound(init('2R', ids, { questionBase: questionBaseAfter(s1) }));
    expect(currentQuestionNo(s2)).toBe(104);
  });
  it('Undo で戻る', () => {
    const j = init('2R', ids, { seatsToWin: 2 });
    const evs = [th, th, th];
    expect(currentQuestionNo(replay(j, undo(evs)))).toBe(103);
  });
});

describe('3R コース選択順（A3）', () => {
  it('(2R抜け順, 1R順位) の順に選ぶ', () => {
    const players = [
      { playerId: 'a', r1Rank: 12, r2WinOrder: 1 }, { playerId: 'b', r1Rank: 4, r2WinOrder: 1 },
      { playerId: 'c', r1Rank: 2, r2WinOrder: 2 }, { playerId: 'd', r1Rank: 40, r2WinOrder: 1 },
    ];
    const s = replayCourses({ players, courses: ['A'] }, []);
    expect(s.order).toEqual(['b', 'a', 'd', 'c']);
    expect(unassigned(s)[0]).toBe('b');
  });
});

describe('1R tieKeys（A14）', () => {
  const es = [{ playerId: 'a', entryNo: 1, tieKeys: [10, 0] }, { playerId: 'b', entryNo: 2, tieKeys: [10, 2] },
    { playerId: 'c', entryNo: 3 }, { playerId: 'd', entryNo: 4, tieKeys: [20] }];
  const sc = (v: number[]) => es.map((e, i) => ({ type: 'setScore', playerId: e.playerId, score: v[i] }) as Event);
  it('総得点 → tieKeys 辞書式 → 受付番号。tieKeys 未入力はスキップ', () => {
    expect(rank1R(replayScore(init1R(es), sc([50, 50, 50, 50]))).order).toEqual(['d', 'b', 'a', 'c']);
  });
  it('総得点が優先', () => {
    expect(rank1R(replayScore(init1R(es), sc([60, 50, 50, 10]))).order[0]).toBe('a');
  });
});

describe('SF 最後の1問モード', () => {
  it('seat 検証用', () => {
    const s = replay(init('SF', ['A', 'B', 'C']), [{ type: 'timeUp' }, th, ok('A')]);
    expect(seat(s, 'A').score).toBe(0);
    expect(s.inputClosed).toBe(true);
  });
});
