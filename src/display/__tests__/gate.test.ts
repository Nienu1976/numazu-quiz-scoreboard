import { describe, expect, it } from 'vitest';
import type { DisplayCue, DisplayPayload } from '../../shared/protocol';
import { CueGate } from '../gate';

const pl = (group: number): DisplayPayload => ({
  v: 1, at: 0, stage: 'r2',
  r2: { groupIndex: group, groupCount: 3, label: `第${group + 1}組`, phase: 'main', seatsToWin: 6, winCount: 0, questionCount: 0, seats: [], sdPlayers: [], finalRanking: null },
});
const cue = (id: string, group = 0, kind: DisplayCue['kind'] = 'correct', seat = 0): DisplayCue => ({ id, group, kind, seat });

describe('CueGate', () => {
  it('初回は演出があっても即時反映（再接続・再読込）', () => {
    expect(new CueGate().handle(pl(0), [cue('a')]).mode).toBe('instant');
  });
  it('同じ組で新しい演出は1回だけ再生。同一イベントの二重受信は無視', () => {
    const g = new CueGate();
    g.handle(pl(0), undefined);
    const d1 = g.handle(pl(0), [cue('a'), cue('b', 0, 'reach')]);
    expect(d1.mode).toBe('play');
    expect(g.handle(pl(0), [cue('a'), cue('b', 0, 'reach')]).mode).toBe('ignore');
  });
  it('一部だけ新しい演出なら新しい分だけ再生', () => {
    const g = new CueGate();
    g.handle(pl(0), undefined);
    g.handle(pl(0), [cue('a')]);
    const d = g.handle(pl(0), [cue('a'), cue('c')]);
    expect(d).toEqual({ mode: 'play', cues: [cue('c')] });
  });
  it('組切替では演出が出ない（演出が付いていても旧組のものは再生しない）', () => {
    const g = new CueGate();
    g.handle(pl(0), undefined);
    expect(g.handle(pl(1), undefined).mode).toBe('instant');
    expect(g.handle(pl(0), [cue('x', 0, 'win')]).mode).toBe('instant'); // 切替直後
    g.handle(pl(0), undefined);
    expect(g.handle(pl(0), [cue('y', 1, 'win')]).mode).toBe('instant'); // 別の組の演出は捨てる
  });
  it('1手戻す（演出なしの状態）は即時反映', () => {
    const g = new CueGate();
    g.handle(pl(0), undefined);
    g.handle(pl(0), [cue('a')]);
    expect(g.handle(pl(0), undefined).mode).toBe('instant');
  });
});

describe('CueGate（1R結果発表）', () => {
  const intro = (group: number, step: number): DisplayPayload => ({
    v: 1, at: 0, stage: 'intro',
    intro: { groupIndex: group, groupCount: 3, label: `第${group + 1}組`, step, rows: [] },
  });
  const next = (id: string, group: number, step: number): DisplayCue => ({ id, group, kind: 'introNext', step });
  it('発表の「次へ」だけ演出再生。二重受信は無視、戻る・組切替・開始直後は演出なし', () => {
    const g = new CueGate();
    expect(g.handle(intro(0, 0), undefined).mode).toBe('instant'); // 発表開始
    expect(g.handle(intro(0, 1), [next('n1', 0, 1)]).mode).toBe('play');
    expect(g.handle(intro(0, 1), [next('n1', 0, 1)]).mode).toBe('ignore');
    expect(g.handle(intro(0, 0), undefined).mode).toBe('instant'); // 1つ戻る
    expect(g.handle(intro(1, 0), undefined).mode).toBe('instant'); // 別の組
    expect(g.handle(intro(0, 1), [next('n2', 0, 1)]).mode).toBe('instant'); // 組が変わった直後は再生しない
  });
  it('2Rから発表へ切り替えた直後は演出なし', () => {
    const g = new CueGate();
    g.handle(pl(0), undefined);
    expect(g.handle(intro(0, 1), [next('n3', 0, 1)]).mode).toBe('instant');
  });
});

describe('CueGate（3R以降）', () => {
  const rd = (unitKey: string, unitIndex: number): DisplayPayload => ({
    v: 1, at: 0, stage: 'round',
    round: { kind: '3R-A', unitKey, label: '', unitIndex, unitCount: 3, phase: 'main', seatsToWin: 4, winCount: 0, questionCount: 0, questionNo: 1, seats: [], sdPlayers: [], finalRanking: null },
  });
  it('同じユニットの演出だけ再生。ユニット切替・undoは即時、二重受信は無視', () => {
    const g = new CueGate();
    g.handle(rd('u1', 0), undefined);
    expect(g.handle(rd('u1', 0), [cue('r1', 0, 'wrong')]).mode).toBe('play');
    expect(g.handle(rd('u1', 0), [cue('r1', 0, 'wrong')]).mode).toBe('ignore');
    expect(g.handle(rd('u1', 0), undefined).mode).toBe('instant');
    expect(g.handle(rd('u2', 1), [cue('r2', 1, 'correct')]).mode).toBe('instant');
  });
  it('コース選択のルーレット演出は1回だけ', () => {
    const g = new CueGate();
    const co: DisplayPayload = { v: 1, at: 0, stage: 'course', course: { capacity: 10, chosenCount: 0, total: 30, current: null, done: false, overflow: null, courses: [] } };
    g.handle(co, undefined);
    expect(g.handle(co, [cue('ro1', 0, 'roulette', undefined as unknown as number)]).mode).toBe('play');
    expect(g.handle(co, [cue('ro1', 0, 'roulette', undefined as unknown as number)]).mode).toBe('ignore');
  });
});
