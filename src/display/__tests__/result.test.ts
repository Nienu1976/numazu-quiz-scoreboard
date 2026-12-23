import { describe, expect, it } from 'vitest';
import { buildPayload } from '../../control/payload';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, r2State, r2Undo, type AppData } from '../../control/store';
import { buildCues } from '../../shared/cues';
import { RESULT_BAND_HOLD_MS, RESULT_MAX_WAIT_MS, ResultGate, resultModel } from '../result';
import { resultHtml } from '../resultView';
import { fitLines } from '../fitText';
import { QUESTION_PASSES, SLASH_FONT_MAX } from '../slashBand';

/** 12人の組で、誤答を1つ入れてから6人を勝ち抜けさせる */
const done = (): AppData => {
  let d = addPlayers(emptyData(), Array.from({ length: 24 }, (_, i) => ({ displayName: `名${i}`, affiliation: '所属', realName: `本名${i}`, kana: 'かな', contact: 'x@example.invalid' })));
  d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
  d = makeGroups(r1Dispatch(d, { type: 'finalize' }), 2);
  d = { ...d, ui: { ...d.ui, tab: 'r2', group: 0 } };
  const ids = d.groups![0]!;
  d = r2Dispatch(d, 0, { type: 'wrong', playerId: ids[0]! });
  for (const id of [...ids].reverse()) {
    while (r2State(d, 0)!.phase === 'main' && r2State(d, 0)!.seats.find((x) => x.playerId === id)!.status === 'play') d = r2Dispatch(d, 0, { type: 'correct', playerId: id });
  }
  return d;
};

describe('セット結果の中身', () => {
  it('終了前は出さない', () => {
    let d = done();
    d = r2Undo(d, 0);
    expect(resultModel(buildPayload(d))).toBeNull();
  });
  it('engine の順位どおりに、勝ち抜け6人と敗退6人に分ける（○×つき）', () => {
    const d = done();
    const s = r2State(d, 0)!;
    const m = resultModel(buildPayload(d))!;
    const name = (id: string) => d.players.find((p) => p.id === id)!.displayName;
    expect([...m.winners, ...m.losers].map((r) => r.name)).toEqual(s.finalRanking!.map(name));
    expect(m.winners.length).toBe(6);
    expect(m.losers.length).toBe(6);
    expect(m.losers.map((r) => r.rank)).toEqual([7, 8, 9, 10, 11, 12]);
    for (const r of [...m.winners, ...m.losers]) {
      const seat = s.seats.find((x) => name(x.playerId) === r.name)!;
      expect([r.o, r.x]).toEqual([seat.o, seat.x]);
    }
  });
  it('表示名と○×だけ（本名・ふりがな・連絡先・所属は出ない）', () => {
    const html = resultHtml(resultModel(buildPayload(done()))!);
    expect(html).not.toMatch(/本名|かな|example|所属/);
    expect(html).toContain('<i>×</i>');
  });
  it('操作画面で閉じると出さない', () => {
    const d = done();
    expect(resultModel(buildPayload({ ...d, ui: { ...d.ui, resultClosed: '2R:0' } }))).toBeNull();
    expect(resultModel(buildPayload({ ...d, ui: { ...d.ui, resultClosed: '2R:1' } }))).not.toBeNull();
  });
  it('終了の操作には groupEnd の cue が付く', () => {
    const d = done();
    expect(buildCues(buildPayload(r2Undo(d, 0)).r2, buildPayload(d).r2).some((c) => c.kind === 'groupEnd')).toBe(true);
  });
});

describe('結果画面への切り替え', () => {
  const m = resultModel(buildPayload(done()))!;
  it('終了の操作では、帯が出てから少し置いて切り替える。途中の再送では早まらない', () => {
    const g = new ResultGate();
    g.update(m, true, 0);
    expect(g.current(1000)).toBeNull();
    g.update(m, false, 2000); // 確定などの再送
    expect(g.current(2000)).toBeNull();
    g.bandShown(3000);
    g.bandShown(5000); // 再描画で帯が出直しても数え直さない
    expect(g.current(3000 + RESULT_BAND_HOLD_MS - 1)).toBeNull();
    expect(g.current(3000 + RESULT_BAND_HOLD_MS)).toBe(m);
    expect(g.current(10 ** 7)).toBe(m); // 次の操作まで出し続ける
  });
  it('帯の知らせが無くても上限時間で切り替える', () => {
    const g = new ResultGate();
    g.update(m, true, 0);
    expect(g.current(RESULT_MAX_WAIT_MS)).toBe(m);
  });
  it('再読み込み・組の切替では帯を待たずに出す。閉じる・戻すで消える', () => {
    const g = new ResultGate();
    g.update(m, false, 0);
    expect(g.current(0)).toBe(m);
    g.update(null, false, 1);
    expect(g.current(1)).toBeNull();
  });
});

describe('帯の文字を枠に収める', () => {
  /** 1行に cap/size 文字入る枠 */
  const box = (len: number) => (size: number, lines: number) => Math.ceil(len / Math.floor(91 / size)) <= lines;
  it('短文は初期値のまま、長文は行数を増やしつつ縮める', () => {
    expect(fitLines(SLASH_FONT_MAX, QUESTION_PASSES, box(20))).toBe(SLASH_FONT_MAX);
    const mid = fitLines(SLASH_FONT_MAX, QUESTION_PASSES, box(60));
    expect(mid).toBeGreaterThanOrEqual(2.4);
    expect(box(60)(mid, 2)).toBe(true);
    const long = fitLines(SLASH_FONT_MAX, QUESTION_PASSES, box(120));
    expect(long).toBeGreaterThanOrEqual(1.9);
    expect(box(120)(long, 3)).toBe(true);
  });
  it('極端な長文でも下限で止まる', () => {
    expect(fitLines(SLASH_FONT_MAX, QUESTION_PASSES, () => false)).toBe(1.2);
  });
});
