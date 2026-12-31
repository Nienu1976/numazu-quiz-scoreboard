// 3R-C: 封筒の問題は通し番号を使わない（rules_spec §1.5 / §7.4）
import { describe, it, expect } from 'vitest';
import { ok, ng, th, init, replay, checkUndoRoundTrip } from './helpers';
import { currentQuestionNo, questionBaseAfter, readingQuestionNo, readSeq } from '../round';
import type { Event } from '../types';

const vd: Event = { type: 'void' };
const env = (n: number): Event => ({ type: 'selectEnvelope', envelopeId: `e${n}` });
const envelopes = [1, 2, 3].map((n) => ({ id: `e${n}`, questionNo: 900 + n, initial: `語${n}` }));
const i = init('3R-C', ['A', 'B', 'C', 'D', 'E'], { envelopes, questionBase: 300 });

describe('3R-C の問題番号', () => {
  it('封筒の問題は通し番号を進めない。読んだ順（readSeq）は進む', () => {
    const s0 = replay(i, []);
    const s1 = replay(i, [env(2)]);
    expect([currentQuestionNo(s1), readingQuestionNo(s1)]).toEqual([301, 902]);
    const s2 = replay(i, [env(2), ok('A'), env(1), ng('B'), env(3), th]);
    expect(currentQuestionNo(s2)).toBe(301);
    expect(questionBaseAfter(s2)).toBe(300);
    expect(s2.questionCount).toBe(3);
    expect(readSeq(s2)).toBe(readSeq(s0) + 3);
    expect(s2.envelopeReads.map((r) => r.qno)).toEqual([902, 901, 903]);
  });
  it('封筒を選ばずに判定した問題は通し番号を使う', () => {
    const s = replay(i, [ok('A'), env(1), th]);
    expect(currentQuestionNo(s)).toBe(302);
    expect(s.questionCount).toBe(2);
  });
  it('封筒の問題の取り消し: 封筒は使用済み、通し番号は変わらない', () => {
    const s = replay(i, [env(1), vd]);
    expect(currentQuestionNo(s)).toBe(301);
    expect(s.voided).toEqual([]);
    expect(s.envelopes[0].used).toBe(true);
    expect(s.currentEnvelope).toBeNull();
    expect(s.questionCount).toBe(0);
    expect(s.lastAction).toContain('901');
  });
  it('サドンデスは通し番号の問題を読み、番号が進む（封筒を選びかけていても）', () => {
    const sd: Event = { type: 'sdStart', playerIds: ['A', 'B'], slots: 1 };
    const s = replay(i, [env(1), sd]);
    expect(readingQuestionNo(s)).toBe(301);
    expect(currentQuestionNo(replay(i, [env(1), sd, th]))).toBe(302);
    const v = replay(i, [env(1), sd, vd]);
    expect(v.voided).toEqual([301]);
  });
  it('問題数上限は読んだ問題数で数える', () => {
    const j = init('3R-C', ['A', 'B', 'C', 'D', 'E'], { envelopes, config: { maxQuestions: 2 } });
    expect(replay(j, [env(1), th, env(2), th]).phase).not.toBe('main');
  });
  it('1手戻すで元に戻る', () => {
    checkUndoRoundTrip(i, [env(1), ok('A'), env(2), vd, ng('B'), env(3), th]);
  });
});
