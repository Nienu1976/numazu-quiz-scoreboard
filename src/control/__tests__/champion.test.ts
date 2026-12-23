import { describe, expect, it } from 'vitest';
import { CHAMP_STEP_AT, champStepAt } from '../champion';

describe('優勝演出の自動進行', () => {
  it('決着からの経過時間で 優勝発表→準優勝以下→出航 と進む', () => {
    expect(champStepAt(0)).toBe(0);
    expect(champStepAt(CHAMP_STEP_AT[1] - 1)).toBe(0);
    expect(champStepAt(CHAMP_STEP_AT[1])).toBe(1);
    expect(champStepAt(CHAMP_STEP_AT[2])).toBe(2);
    expect(champStepAt(3_600_000)).toBe(2);
  });
});
