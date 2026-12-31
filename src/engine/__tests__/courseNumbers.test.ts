// 3R はコースごとに固定の問題番号（rules_spec §1.5 / §7）
import { describe, it, expect } from 'vitest';
import { ok, ng, th, init, replay, seat, checkUndoRoundTrip } from './helpers';
import { currentQuestionNo, questionBaseAfter, readSeq, canAnswer } from '../round';
import type { Event } from '../types';

const vd: Event = { type: 'void' };
const env = (n: number): Event => ({ type: 'selectEnvelope', envelopeId: `e${n}` });
const sd: Event = { type: 'sdStart', playerIds: ['A', 'B'], slots: 1 };
const ids = ['A', 'B', 'C', 'D', 'E'];
const envelopes = [1, 2, 3].map((n) => ({ id: `e${n}`, questionNo: 900 + n, initial: `語${n}` }));

describe.each([['3R-A', 701], ['3R-B', 801]] as const)('%s の問題番号', (kind, first) => {
  const i = init(kind, ids, { questionBase: 300 });
  it('固定の番号から順に進み、通し番号は使わない。欠番は1つ飛ぶ。サドンデスも同じ続き', () => {
    expect(currentQuestionNo(replay(i, []))).toBe(first);
    const s = replay(i, [ok('A'), vd, ng('B')]);
    expect(currentQuestionNo(s)).toBe(first + 3);
    expect(s.voided).toEqual([first + 1]);
    expect(questionBaseAfter(s)).toBe(300);
    expect(currentQuestionNo(replay(i, [th, sd]))).toBe(first + 1);
    expect(currentQuestionNo(replay(i, [th, sd, th]))).toBe(first + 2);
    expect(readSeq(s)).toBe(readSeq(replay(i, [])) + 3);
  });
});

describe('3R-C の問題番号', () => {
  const i = init('3R-C', ids, { envelopes, questionBase: 300 });
  it('封筒の番号を使い、通し番号は使わない', () => {
    expect(currentQuestionNo(replay(i, []))).toBe(0);
    expect(currentQuestionNo(replay(i, [env(2)]))).toBe(902);
    const s = replay(i, [env(2), ok('A'), env(1), ng('B'), env(3), th]);
    expect(questionBaseAfter(s)).toBe(300);
    expect(s.questionCount).toBe(3);
    expect(s.reads).toEqual([902, 901, 903]);
  });
  it('封筒が残っているのに選ばないと ○×スルー・取り消しを受け付けない', () => {
    const s = replay(i, []);
    expect(canAnswer(s, 'A')).toBe(false);
    for (const e of [ok('A'), ng('A'), th, vd]) expect(replay(i, [e])).toEqual(s);
  });
  it('封筒が未登録・使い切ったときは手入力で進められる（番号なし）', () => {
    const none = replay(init('3R-C', ids), [ok('A')]);
    expect(seat(none, 'A').o).toBe(1);
    expect(currentQuestionNo(none)).toBe(0);
    expect(replay(init('3R-C', ids), [vd]).reads).toEqual([]);
    const used = replay(i, [env(1), th, env(2), th, env(3), th, ok('A')]);
    expect(seat(used, 'A').o).toBe(1);
  });
  it('封筒の問題の取り消し: 封筒は使用済み', () => {
    const s = replay(i, [env(1), vd]);
    expect(s.envelopes[0].used).toBe(true);
    expect(s.currentEnvelope).toBeNull();
    expect(s.questionCount).toBe(0);
    expect(s.voided).toEqual([]);
    expect(s.lastAction).toContain('901');
  });
  it('サドンデスは 951 から。取り消しは1つ飛ぶ', () => {
    expect(currentQuestionNo(replay(i, [env(1), sd]))).toBe(951);
    expect(currentQuestionNo(replay(i, [env(1), sd, th]))).toBe(952);
    const v = replay(i, [sd, vd]);
    expect(currentQuestionNo(v)).toBe(952);
    expect(v.voided).toEqual([951]);
    expect(questionBaseAfter(v)).toBe(300);
  });
  it('問題数上限は読んだ問題数で数える', () => {
    const j = init('3R-C', ids, { envelopes, config: { maxQuestions: 2 } });
    expect(replay(j, [env(1), th, env(2), th]).phase).not.toBe('main');
  });
  it('1手戻すで元に戻る', () => {
    checkUndoRoundTrip(i, [env(1), ok('A'), env(2), vd, env(3), th]);
  });
});
