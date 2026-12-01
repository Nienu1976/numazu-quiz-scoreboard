import { describe, expect, it } from 'vitest';
import { buildCues } from '../cues';
import type { DisplayPayload } from '../protocol';

type R2 = NonNullable<DisplayPayload['r2']>;
const seat = (n: number, o = 0, x = 0, status: 'play' | 'win' | 'out' = 'play', winOrder: number | null = null, isHolder = false) =>
  ({ seatNo: n, displayName: `p${n}`, affiliation: '', plate: 'green' as const, status, o, x, winOrder, isHolder });
const r2 = (seats: R2['seats'], phase: R2['phase'] = 'main', g = 0): R2 => ({
  groupIndex: g, groupCount: 2, label: '', phase, seatsToWin: 6, winCount: 0, questionCount: 0, seats, sdPlayers: [], finalRanking: null,
});
let n = 0;
const id = () => `t${++n}`;
const kinds = (c: ReturnType<typeof buildCues>) => c.map((x) => `${x.kind}${x.seat ?? ''}`);

describe('buildCues', () => {
  it('+1 / 連答+2＋リーチ / ×失格', () => {
    expect(kinds(buildCues(r2([seat(1, 0), seat(2)]), r2([seat(1, 1, 0, 'play', null, true), seat(2)]), id))).toEqual(['correct0']);
    expect(kinds(buildCues(r2([seat(1, 2, 0, 'play', null, true)]), r2([seat(1, 4)]), id))).toEqual(['rentou20', 'reach0']);
    expect(kinds(buildCues(r2([seat(1, 0, 1)]), r2([seat(1, 0, 2, 'out')]), id))).toEqual(['wrong0', 'lose0']);
  });
  it('勝ち抜け＋自動勝ち抜け＋組終了。ID は全て異なる', () => {
    const a = r2([seat(1, 4), seat(2, 3), seat(3, 0, 2, 'out')]);
    const b = r2([seat(1, 5, 0, 'win', 1), seat(2, 3, 0, 'win', 2), seat(3, 0, 2, 'out')], 'done');
    const c = buildCues(a, b, id);
    expect(kinds(c)).toEqual(['correct0', 'win0', 'autoWin1', 'groupEnd']);
    expect(new Set(c.map((x) => x.id)).size).toBe(c.length);
  });
  it('1手戻し・組違い・席数違い・差分なしでは演出なし', () => {
    expect(buildCues(r2([seat(1, 2, 1)]), r2([seat(1, 2, 0)]), id)).toEqual([]);
    expect(buildCues(r2([seat(1)]), r2([seat(1, 1)], 'main', 1), id)).toEqual([]);
    expect(buildCues(r2([seat(1)]), r2([seat(1), seat(2)]), id)).toEqual([]);
    expect(buildCues(r2([seat(1)]), r2([seat(1)]), id)).toEqual([]);
    expect(buildCues(undefined, r2([seat(1)]), id)).toEqual([]);
  });
  it('打ち切りで組終了のみ', () => {
    expect(kinds(buildCues(r2([seat(1)]), r2([seat(1)], 'done'), id))).toEqual(['groupEnd']);
  });
});
