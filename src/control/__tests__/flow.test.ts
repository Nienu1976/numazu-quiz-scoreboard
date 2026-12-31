import { describe, expect, it } from 'vitest';
import { autoAdvance, dummyPlayers } from '../rehearsal';
import { addPlayers, calcUnits, emptyData, type AppData } from '../store';
import { outcome } from '../flow';
import type { RoundState } from '../../engine';

/** 通し番号を使った数（3R-C の封筒の問題は使わない） */
const numbersUsed = (s: RoundState) => s.questionCount + (s.sd?.questionCount ?? 0) - s.envelopeReads.filter((r) => r.qno > 0).length;

const seeded = (seed = 1) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe('通し進行（1R→F）', () => {
  it('ダミー60人で autoAdvance を繰り返すと F の優勝者が決まり、通し問題番号が連続する', () => {
    const rng = seeded(11);
    let d: AppData = addPlayers(emptyData(), dummyPlayers(60, rng));
    for (let i = 0; i < 120; i++) {
      const next = autoAdvance(d, rng);
      if (next === d) break;
      d = next;
    }
    const units = calcUnits(d);
    const kinds = units.map((u) => u.ref.kind);
    expect(kinds.filter((k) => k === '2R')).toHaveLength(5);
    expect(kinds.filter((k) => k.startsWith('3R'))).toHaveLength(3);
    expect(kinds).toContain('ExR2');
    expect(kinds.filter((k) => k === 'SF')).toHaveLength(2);
    expect(kinds.at(-1)).toBe('F');
    expect(units.every((u) => u.state.finalized)).toBe(true);
    const f = units.at(-1)!.state;
    expect(f.seats).toHaveLength(4);
    expect(outcome(f).winners).toHaveLength(1);
    // 問題番号は前のユニットの終了時点から続く
    for (let i = 1; i < units.length; i++) {
      expect(units[i].state.questionBase).toBe(units[i - 1].state.questionBase + numbersUsed(units[i - 1].state));
    }
    expect(units[0].state.questionBase).toBe(100);
    // 3Rの各コースは10人、SFは7人
    expect(units.filter((u) => u.ref.kind.startsWith('3R')).map((u) => u.ref.seats.length)).toEqual([10, 10, 10]);
    expect(units.filter((u) => u.ref.kind === 'SF').map((u) => u.ref.seats.length)).toEqual([7, 7]);
  });
});

import { r2Dispatch, makeGroups, r1Dispatch, r2State } from '../store';
import { randomScores } from '../rehearsal';
describe('任意対象者のサドンデス', () => {
  it('本戦中に対象者を選んで始め、1○で勝者が勝ち抜ける', () => {
    const rng = seeded(3);
    let d = addPlayers(emptyData(), dummyPlayers(24, rng));
    d = makeGroups(r1Dispatch(randomScores(d, rng), { type: 'finalize' }), 2);
    const ids = d.groups![0].slice(8, 11);
    d = r2Dispatch(d, 0, { type: 'sdStart', playerIds: ids, slots: 1 });
    expect(r2State(d, 0)!.phase).toBe('sd');
    d = r2Dispatch(d, 0, { type: 'correct', playerId: ids[1] });
    const s = r2State(d, 0)!;
    expect(s.seats.find((x) => x.playerId === ids[1])!.status).toBe('win');
    expect(s.phase).toBe('main');
  });
});

import { blockerOf, moveUnit, uDispatch, uState } from '../store';
import { buildPayload } from '../payload';
import { autoRunKey } from '../rehearsal';
import { courseDispatch, courseRoll, courseState, create3R } from '../flow';

describe('プレイ順・入力ロック・問題番号', () => {
  const to3R = () => {
    const rng = seeded(5);
    let d: AppData = addPlayers(emptyData(), dummyPlayers(60, rng));
    for (let i = 0; i < 60 && !d.units.some((u) => u.kind.startsWith('3R')); i++) {
      const n = autoAdvance(d, rng);
      if (n === d) break;
      d = n;
    }
    return { d, rng };
  };
  it('前のユニットが確定するまで次は入力できない', () => {
    const { d } = to3R();
    const [a, b] = d.units;
    expect(blockerOf(d, a.id)).toBeNull();
    expect(blockerOf(d, b.id)?.key).toBe(a.id);
    const tryIt = uDispatch(d, b.id, { type: 'through' });
    expect(tryIt).toBe(d);
  });
  it('3Rのプレイ順を入れ替えると問題番号は新しい順で連結され、重複しない', () => {
    const { d: d0, rng } = to3R();
    let d = moveUnit(d0, '3R-C', -1);
    d = moveUnit(d, '3R-C', -1);
    expect(d.units.map((u) => u.id).slice(0, 3)).toEqual(['3R-C', '3R-A', '3R-B']);
    const ranges: [number, number][] = [];
    for (const id of ['3R-C', '3R-A', '3R-B']) {
      d = autoRunKey(d, id, rng);
      d = uDispatch(d, id, { type: 'finalize' });
      const s = uState(d, id)!;
      ranges.push([s.questionBase, s.questionBase + numbersUsed(s)]);
    }
    for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBe(ranges[i - 1][1]);
    // 開始後は入れ替え不可
    expect(moveUnit(d, '3R-A', 1)).toBe(d);
  });
  it('表示画面へ送る状態に所属・本名が含まれない／SFのタイムアップ後はタイマーが止まる', () => {
    const rng = seeded(9);
    let d: AppData = addPlayers(emptyData(), dummyPlayers(60, rng));
    for (let i = 0; i < 80; i++) { const n = autoAdvance(d, rng); if (n === d) break; d = n; if (d.units.some((u) => u.kind === 'SF')) break; }
    d = { ...d, ui: { ...d.ui, tab: 'sf' } };
    d = uDispatch(d, 'SF-1', { type: 'timeUp' });
    const j = buildPayload(d);
    expect(j.round!.timer).toMatchObject({ running: false, timeUp: true, remainingMs: 0 });
    expect(JSON.stringify(j)).not.toMatch(/affiliation|リハ太郎|rehearsal\d+@/);
    d = { ...d, ui: { ...d.ui, tab: 'r1' } };
    expect(JSON.stringify(buildPayload(d))).not.toMatch(/affiliation/);
  });
});

describe('3R コース選択（操作画面）', () => {
  const toCourse = () => {
    const rng = seeded(5);
    let d: AppData = addPlayers(emptyData(), dummyPlayers(60, rng));
    for (let i = 0; i < 80 && !(d.units.some((u) => u.kind.startsWith('3R')) || courseState(d)); i++) {
      const n = autoAdvance(d, rng);
      if (n === d) break;
      d = n;
    }
    return d;
  };
  it('ルーレット: 未確定コースからランダム・結果はイベントに固定、手動指定は未確定のみ、undoで戻る', () => {
    const d = toCourse();
    const r = courseRoll(d, () => 0.5)!;
    expect(r.cueIndex).toBe(1);
    expect(courseState(r.data)!.current).toBe('B');
    expect(courseRoll(r.data)).toBeNull(); // 受付中は再ルーレット不可
    expect(courseState(r.data)!.current).toBe('B'); // 再描画しても変わらない
    const p = buildPayload({ ...r.data, ui: { ...r.data.ui, tab: 'r3' } });
    expect(p.course!.current).toBe('B');
    expect(JSON.stringify(p)).not.toMatch(/affiliation|リハ太郎|rehearsal\d+@/);
    const forced = courseRoll(d, Math.random, 'C')!;
    expect(forced.cueIndex).toBe(2);
    expect(courseState(forced.data)!.current).toBe('C');
  });
  it('確定したコースの手動指定は無効', () => {
    let d = toCourse();
    d = courseRoll(d, () => 0, 'A')!.data;
    d = courseDispatch(d, { type: 'courseConfirm' });
    expect(courseRoll(d, Math.random, 'A')).toBeNull();
    expect(courseRoll(d, Math.random, 'B')).not.toBeNull();
  });
});
