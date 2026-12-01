import { describe, it, expect } from 'vitest';
import { init, ok, ng, th, abort, seat, replay } from './helpers';
import { currentQuestionNo } from '../round';
import { undo, dispatch } from '../events';
import type { Event } from '../types';

const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const sdv = (playerIds: string[], slots?: number): Event => ({ type: 'sdStart', playerIds, slots });

describe('任意対象者のサドンデス開始', () => {
  const i = init('2R', ids, { seatsToWin: 3 });
  it('本戦中に対象者を指定して開始 → 上限 n+1、通し問題番号に加算、終了後は本戦に戻る', () => {
    let s = replay(i, [th, sdv(['B', 'C', 'D'], 1)]);
    expect(s.phase).toBe('sd');
    expect(s.sd!.maxQuestions).toBe(4);
    expect(currentQuestionNo(s)).toBe(102);
    s = replay(i, [th, sdv(['B', 'C', 'D'], 1), th, ok('C')]);
    expect(s.phase).toBe('main'); // 本戦に戻る
    expect(seat(s, 'C').status).toBe('win');
    expect(seat(s, 'B').status).toBe('play');
    expect(currentQuestionNo(s)).toBe(100 + 1 + 2 + 1);
  });
  it('問題が尽きたら1R順位で決着（A10）', () => {
    const s = replay(i, [sdv(['D', 'B'], 1), th, th, th]);
    expect(s.phase).toBe('main');
    expect(seat(s, 'B').status).toBe('win');
  });
  it('2回続けて行っても問題番号が累積する', () => {
    const s = replay(i, [sdv(['A', 'B'], 1), ok('B'), sdv(['C', 'D'], 1), th, ok('D')]);
    expect(currentQuestionNo(s)).toBe(100 + 1 + 2 + 1);
  });
  it('枠が埋まれば本戦も終了', () => {
    const j = init('2R', ids, { seatsToWin: 1 });
    const s = replay(j, [sdv(['A', 'B'], 1), ok('A')]);
    expect(s.phase).toBe('done');
    expect(s.finalRanking![0]).toBe('A');
  });
  it('Undo で SD 開始前・SD 内の操作が戻る', () => {
    const evs = [sdv(['A', 'B'], 1), th];
    expect(replay(i, undo(evs)).sd!.questionCount).toBe(0);
    expect(replay(i, undo(undo(evs))).phase).toBe('main');
  });
  it('不正な指定は無視（1人・在席外・枠が対象者数以上・残り枠超過）', () => {
    expect(replay(i, [sdv(['A'])]).phase).toBe('main');
    expect(replay(i, [sdv(['A', 'ZZ'])]).phase).toBe('main');
    expect(replay(i, [sdv(['A', 'B'], 2)]).phase).toBe('main');
    expect(replay(i, [sdv(['A', 'B', 'C', 'D'], 4)]).phase).toBe('main');
    expect(dispatch(i, [], sdv(['A'])).length).toBe(0);
  });
  it('needSD 中でも対象者を指定し直せる。既存の自動案内とも両立', () => {
    const j = init('2R', ids, { seatsToWin: 1, initialO: { A: 2, B: 2, C: 2 } });
    let s = replay(j, [abort]);
    expect(s.phase).toBe('needSD');
    s = replay(j, [abort, { type: 'sdStart' }]);
    expect(s.sd!.players).toEqual(['A', 'B', 'C']);
    s = replay(j, [abort, sdv(['A', 'B'], 1)]);
    expect(s.sd!.players).toEqual(['A', 'B']);
  });
  it('本戦中の sdStart（対象者なし）は無視', () => {
    expect(replay(i, [{ type: 'sdStart' }]).phase).toBe('main');
  });
});
