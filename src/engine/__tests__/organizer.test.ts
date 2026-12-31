import { describe, it, expect } from 'vitest';
import { ok, ng, th, abort, init, seat, replay, checkUndoRoundTrip } from './helpers';
import { selectorOf, currentQuestionNo, questionBaseAfter } from '../round';
import type { Event } from '../types';

const vd: Event = { type: 'void' };
const rep = (n: number, e: Event) => Array.from({ length: n }, () => e);

describe('3R-C 選択者: 前問正解者が勝抜・失格のときは在席の判定基準最上位（§7.4）', () => {
  const i = init('3R-C', ['D', 'E', 'F', 'G', 'H'], { seatsToWin: 3 });
  it('勝ち抜け: 直近の正解者ではなく○が最も多い在席者', () => {
    const s = replay(i, [...rep(3, ok('E')), ok('G'), ...rep(7, ok('F'))]);
    expect(seat(s, 'F').status).toBe('win');
    expect(selectorOf(s)).toBe('E'); // E 3○ > G 1○（直近の正解者は G）
  });
  it('○が同じなら×が少ない人、それも同じなら1R順位', () => {
    const s = replay(i, [ok('E'), ng('E'), ok('G'), ok('H'), ...rep(7, ok('F'))]);
    expect(selectorOf(s)).toBe('G'); // E 1○1×、G・H 1○0× → 1R上位の G
  });
  it('失格でも同じ', () => {
    const s = replay(i, [ok('G'), ...rep(2, ok('H')), ok('E'), ...rep(3, ng('E'))]);
    expect(seat(s, 'E').status).toBe('out');
    expect(selectorOf(s)).toBe('H');
  });
  it('前問正解者が在席なら従来どおりその人', () => {
    expect(selectorOf(replay(i, [...rep(3, ok('E')), ok('G'), ng('H'), th]))).toBe('G');
  });
  it('まだ誰も正解していなければ1R最上位（従来どおり）', () => {
    expect(selectorOf(replay(i, [ng('D'), th]))).toBe('D');
  });
});

describe('問題の取り消し（欠番 §1.5）', () => {
  const i = init('3R-A', ['A', 'B', 'C', 'D', 'E'], { seatsToWin: 2 });
  it('番号だけ進み、得点・問題数は変わらない', () => {
    const before = replay(i, [ok('A')]);
    const s = replay(i, [ok('A'), vd]);
    expect(currentQuestionNo(before)).toBe(702);
    expect(currentQuestionNo(s)).toBe(703);
    expect(questionBaseAfter(s)).toBe(100);
    expect(s.voided).toEqual([702]);
    expect(s.questionCount).toBe(1);
    expect(s.seats).toEqual(before.seats);
    expect(s.lastAction).toContain('Q.702');
  });
  it('問題数上限に数えない', () => {
    const j = init('3R-A', ['A', 'B', 'C', 'D', 'E'], { seatsToWin: 2, config: { maxQuestions: 2 } });
    expect(replay(j, [th, vd]).phase).toBe('main');
    expect(replay(j, [th, vd, th]).phase).not.toBe('main');
  });
  it('F の休みは減らない', () => {
    const f = init('F', ['A', 'B', 'C', 'D']);
    expect(seat(replay(f, [ng('A'), vd]), 'A').rest).toBe(2);
  });
  it('2R の連答権は変わらない', () => {
    expect(replay(init('2R', ['A', 'B', 'C'], { seatsToWin: 1 }), [ok('A'), vd]).holder).toBe('A');
  });
  it('3R-C: 出題中の封筒は使用済みのまま、次の封筒を選べる', () => {
    const c = init('3R-C', ['A', 'B', 'C', 'D', 'E'], { envelopes: [{ id: 'e1', questionNo: 1, initial: 'あ' }] });
    const s = replay(c, [{ type: 'selectEnvelope', envelopeId: 'e1' }, vd]);
    expect(s.currentEnvelope).toBeNull();
    expect(s.envelopes[0].used).toBe(true);
  });
  it('SD 中の取り消し: 番号は進み、SDの上限問題数は減らない', () => {
    const base: Event[] = [{ type: 'sdStart', playerIds: ['A', 'B'], slots: 1 }];
    const s = replay(i, [...base, vd]);
    expect(currentQuestionNo(s)).toBe(702);
    expect(s.sd!.questionCount).toBe(0);
    expect(currentQuestionNo(replay(i, [...base, vd, ok('A')]))).toBe(703);
  });
  it('SF: タイムアップ後に読まれていた問題を取り消すと入力終了', () => {
    const s = replay(init('SF', ['A', 'B', 'C']), [{ type: 'timeUp' }, vd]);
    expect(s.inputClosed).toBe(true);
    expect(currentQuestionNo(s)).toBe(102);
    expect(replay(init('SF', ['A', 'B', 'C']), [{ type: 'timeUp' }, th, vd]).voided).toEqual([]);
  });
  it('終了後・SD待ちでは無視', () => {
    expect(replay(i, [abort, vd]).voided).toEqual([]);
  });
  it('1手戻すで番号が戻る', () => {
    checkUndoRoundTrip(i, [ok('A'), vd, vd, ng('B'), vd]);
  });
});

describe('A22: サドンデスは勝ち抜け枠を分ける同点だけ（§3.5）', () => {
  const ids = Array.from({ length: 12 }, (_, k) => `p${k + 1}`);
  const i = init('2R', ids); // 枠6
  // 連答を避けるため、1人1回ずつ順番に正解させる
  const inTurn = (counts: number[]) => [0, 1, 2, 3].flatMap((r) => ids.filter((_, k) => (counts[k] ?? 0) > r).map(ok));
  it('5位と6位の同点（6位と7位は差がある）はSDなし', () => {
    const s = replay(i, [...inTurn([4, 4, 4, 4, 2, 2, 1]), abort]);
    expect(s.seats.map((x) => x.o).slice(0, 7)).toEqual([4, 4, 4, 4, 2, 2, 1]);
    expect(s.phase).toBe('done');
    expect(s.finalRanking!.slice(4, 6)).toEqual(['p5', 'p6']);
  });
  it('6位と7位の同点はSD', () => {
    const s = replay(i, [...inTurn([4, 4, 4, 4, 2, 1, 1]), abort]);
    expect(s.phase).toBe('needSD');
    expect(s.sdPending).toEqual({ players: ['p6', 'p7'], slots: 1 });
  });
});
