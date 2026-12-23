import { describe, expect, it } from 'vitest';
import { exportBackup, parseBackup } from '../../control/backup';
import { parseCsv, rowsToPlayers } from '../../control/csv';
import { buildPayload } from '../../control/payload';
import { addPlayers, emptyData, r1Dispatch, updatePlayer } from '../../control/store';
import { NAME_MIN_K, NAME_MIN_SX, nameScale } from '../fitText';
import { nameHtml, nameLines } from '../name';

describe('名前の大きさ', () => {
  it('基準の幅に収まる名前は変えない（短くても大きくしない）', () => {
    expect(nameScale(100, 440)).toEqual({ k: 1, sx: 1 });
    expect(nameScale(440, 440)).toEqual({ k: 1, sx: 1 });
  });
  it('少し長い名前は文字の高さを保って横だけ詰める', () => {
    const s = nameScale(550, 440);
    expect(s.k).toBe(1);
    expect(s.sx).toBeCloseTo(0.8);
  });
  it('長い名前は文字も小さくし、どんな長さでも枠に収まる', () => {
    for (const natural of [700, 1320, 5000]) {
      const s = nameScale(natural, 440);
      expect(s.k).toBeGreaterThanOrEqual(NAME_MIN_K);
      expect(natural * s.k * s.sx).toBeLessThanOrEqual(440 + 1e-6);
    }
    expect(nameScale(700, 440).sx).toBeCloseTo(NAME_MIN_SX);
  });
  it('2行目があるときだけ2行。HTMLはエスケープする', () => {
    expect(nameLines('山田', '')).toEqual(['山田']);
    expect(nameHtml(nameLines('山田', '太郎'), 'nm')).toContain('pname nm two');
    expect(nameHtml(['<b>'], 'nm')).toContain('&lt;b&gt;');
  });
});

describe('表示名2の受け渡し', () => {
  const rows = (csv: string) => rowsToPlayers(parseCsv(csv));
  it('CSVの「表示名2」列を2行目として読む。空・列なし・見出しなしは1行', () => {
    const list = rows('氏名,表示名,表示名2,所属\n山田太郎,山田,太郎,OB\n佐藤花子,はなちゃん,,OB\n');
    expect(list[0]).toMatchObject({ displayName: '山田', displayName2: '太郎' });
    expect(list[1]).not.toHaveProperty('displayName2');
    expect(rows('氏名,表示名,所属\n山田太郎,山田,OB\n')[0]).not.toHaveProperty('displayName2');
    expect(rows('山田太郎,やまだ,OB,やまだたろう,a@example.invalid\n')[0]).toMatchObject({ displayName: 'やまだ', contact: 'a@example.invalid' });
  });
  it('エントリーサイトの書き出し列（リスト表示名は使わない）をそのまま読める', () => {
    const [a] = rows('氏名,表示名,所属,ふりがな,連絡先,表示名2,リスト表示名\n山田太郎,山田,OB,やまだ,a@example.invalid,太郎,やまちゃん\n');
    expect(a).toEqual({ realName: '山田太郎', displayName: '山田', displayName2: '太郎', affiliation: 'OB', kana: 'やまだ', contact: 'a@example.invalid' });
  });
  it('表示画面へは2行目だけが加わり、本名などは送らない。バックアップは往復でき、古いものも読める', () => {
    let d = addPlayers(emptyData(), [
      { displayName: '山田', displayName2: '太郎', affiliation: 'OB', realName: '秘密本名', kana: 'ひみつ', contact: 'x@example.invalid' },
      { displayName: 'はな', affiliation: '', realName: '秘密二', kana: '', contact: '' },
    ]);
    d = r1Dispatch(d, { type: 'setScore', playerId: 'p1', score: 10 });
    d = r1Dispatch(d, { type: 'setScore', playerId: 'p2', score: 5 });
    d = r1Dispatch(d, { type: 'finalize' });
    const p = buildPayload({ ...d, ui: { tab: 'r1', group: 0 } });
    expect(p.r1!.rows[0]).toMatchObject({ displayName: '山田', displayName2: '太郎' });
    expect(p.r1!.rows[1]).not.toHaveProperty('displayName2');
    expect(JSON.stringify(p)).not.toMatch(/秘密|ひみつ|example/);
    expect(parseBackup(exportBackup(d)).data.players[0]!.displayName2).toBe('太郎');
    const old = parseBackup(exportBackup(addPlayers(emptyData(), [{ displayName: 'A', affiliation: '', realName: '', kana: '', contact: '' }]))).data;
    expect(old.players[0]).not.toHaveProperty('displayName2');
    expect(updatePlayer(old, 'p1', { displayName2: 'B' }).players[0]!.displayName2).toBe('B');
  });
});
