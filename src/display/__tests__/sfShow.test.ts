import { describe, expect, it } from 'vitest';
import type { DisplayRound } from '../../shared/protocol';
import { openTimes, SF_FOLD_MS, SF_TIMEUP_HOLD_MS, SF_FINAL_MS, SF_FLASH_MS, SF_HOLD_MS, SfReveal } from '../sfShow';

const round = (reveal: boolean, scores = [3, 5, 1], unitKey = 'SF-1'): DisplayRound => ({
  kind: 'SF', unitKey, label: 'SF 第1組', unitIndex: 0, unitCount: 2, phase: 'main', seatsToWin: 2, winCount: 0, questionCount: 0, questionNo: 1,
  seats: scores.map((score, i) => ({ seatNo: i + 1, displayName: `p${i}`, plate: null, status: 'play', o: score, x: 0, winOrder: null, isHolder: false, score, c: 0, w: 0, rest: 0, isSelector: false })),
  sdPlayers: [], finalRanking: null,
  ...(reveal ? { sfReveal: { order: [2, 1, 3], winners: [2, 1], tied: [] } } : {}),
});
const cue = { id: 'r', group: 0, kind: 'sfReveal' as const };

describe('SfReveal', () => {
  it('発表前は何も開けない', () => {
    const s = new SfReveal();
    s.update(round(false), undefined, 0);
    expect(s.view(99_999)).toMatchObject({ open: [], final: false, winners: [] });
  });
  it('下位から順に開けて、最後に勝ち抜けを強調する', () => {
    const s = new SfReveal();
    s.update(round(true), [cue], 1000);
    const [a, b, c] = openTimes(3);
    expect(s.view(1000).open).toEqual([]);
    expect(s.view(1000 + a!).open).toEqual([3]);
    expect(s.view(1000 + b!).open).toEqual([3, 1]);
    expect(s.view(1000 + c!)).toMatchObject({ open: [3, 1, 2], final: false, place: { 2: 1, 1: 2, 3: 3 } });
    expect(s.view(1000 + c! + SF_FINAL_MS).final).toBe(true);
    expect(s.busy(1000 + c!)).toBe(true);
    expect(s.busy(1000 + c! + SF_FINAL_MS + SF_HOLD_MS)).toBe(false);
  });
  it('再読み込み（cue なし）は演出せず最終状態', () => {
    const s = new SfReveal();
    s.update(round(true), undefined, 0);
    expect(s.view(0)).toMatchObject({ open: [3, 1, 2], final: true });
    expect(s.busy(0)).toBe(false);
  });
  it('演出中に同じ内容が再送されても続き、得点が直されたら最終状態へ、伏せ直したら伏せる', () => {
    const s = new SfReveal();
    s.update(round(true), [cue], 0);
    s.update(round(true), undefined, 100);
    expect(s.view(100).open).toEqual([]);
    s.update(round(true, [3, 6, 1]), undefined, 200);
    expect(s.view(200).final).toBe(true);
    s.update(round(false, [3, 6, 1]), undefined, 300);
    expect(s.view(300).open).toEqual([]);
  });
  it('タイムアップは表示を畳み終わってから札を並べ直し、再読み込みはすぐ並べる', () => {
    const up = { ...round(false), timer: { started: true, running: false, timeUp: true, inputClosed: false, remainingMs: 0, sentAt: 0 } };
    const s = new SfReveal();
    s.update(up, [{ id: 't', group: 0, kind: 'timeUp' }], 0);
    expect(s.view(100).after).toBe(false);
    expect(s.view(SF_TIMEUP_HOLD_MS + SF_FOLD_MS).after).toBe(true);
    const re = new SfReveal();
    re.update(up, undefined, 0);
    expect(re.view(0).after).toBe(true);
  });
  it('判定の光は短時間で消え、組が変わると持ち越さない', () => {
    const s = new SfReveal();
    s.update(round(false), [{ id: 'a', group: 0, kind: 'correct', seat: 1 }, { id: 'b', group: 0, kind: 'wrong', seat: 2 }], 0);
    expect(s.view(0).flash).toEqual({ 1: 'ok', 2: 'ng' });
    expect(s.view(SF_FLASH_MS).flash).toEqual({});
    s.update(round(false), [{ id: 'c', group: 0, kind: 'correct', seat: 0 }], 5000);
    s.update(round(false, [0, 0, 0], 'SF-2'), undefined, 5100);
    expect(s.view(5100).flash).toEqual({});
  });
});
