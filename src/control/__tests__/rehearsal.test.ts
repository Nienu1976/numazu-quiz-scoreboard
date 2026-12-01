import { describe, expect, it } from 'vitest';
import { autoRun, dummyPlayers, randomScores } from '../rehearsal';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, r2State } from '../store';
import { idbNameOf, storageKeyOf } from '../mode';
import { importGformCsv } from '../../shared/gformImport';

const seeded = (seed = 1) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe('リハーサル', () => {
  it('ダミー60人→ランダム点数→確定→組分け→組が終わるまで自動進行', () => {
    const rng = seeded(7);
    let d = addPlayers(emptyData(), dummyPlayers(60, rng));
    expect(d.players).toHaveLength(60);
    d = randomScores(d, rng);
    d = r1Dispatch(d, { type: 'finalize' });
    d = makeGroups(d, 5);
    for (let g = 0; g < 5; g++) {
      d = autoRun(d, g, rng);
      expect(r2State(d, g)!.phase).toBe('done');
      d = r2Dispatch(d, g, { type: 'finalize' }); // 前の組を確定しないと次の組は入力できない
    }
  });
  it('本番とリハーサルで保存領域が別', () => {
    expect(storageKeyOf('live')).not.toBe(storageKeyOf('rehearsal'));
    expect(idbNameOf('live')).not.toBe(idbNameOf('rehearsal'));
  });
});

describe('Googleフォーム取込', () => {
  it('取り込み結果が参加者に追加される', () => {
    const csv = 'タイムスタンプ,お申し込みの種類,メールアドレス,氏名,ふりがな,表示名,所属\n2027/02/01 10:00:00,エントリー,a@x.jp,山田,やまだ,ヤマ,沼津\n';
    const r = importGformCsv(csv, { capacity: 60 });
    const d = addPlayers(emptyData(), r.players);
    expect(d.players.map((p) => p.displayName)).toEqual(['ヤマ']);
  });
});
