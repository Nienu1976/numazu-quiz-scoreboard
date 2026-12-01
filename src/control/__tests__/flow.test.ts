import { describe, expect, it } from 'vitest';
import { autoAdvance, dummyPlayers } from '../rehearsal';
import { addPlayers, calcUnits, emptyData, type AppData } from '../store';
import { outcome } from '../flow';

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
      expect(units[i].state.questionBase).toBe(units[i - 1].state.questionBase + units[i - 1].state.questionCount + (units[i - 1].state.sd?.questionCount ?? 0));
    }
    expect(units[0].state.questionBase).toBe(100);
    // 3Rの各コースは10人、SFは7人
    expect(units.filter((u) => u.ref.kind.startsWith('3R')).map((u) => u.ref.seats.length)).toEqual([10, 10, 10]);
    expect(units.filter((u) => u.ref.kind === 'SF').map((u) => u.ref.seats.length)).toEqual([7, 7]);
  });
});
