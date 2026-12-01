import { describe, it, expect } from 'vitest';
import { importGformCsv, parseTimestamp, playersToCsv } from '../gformImport';
import { parseCsv, rowsToPlayers } from '../../control/csv';

const H = 'タイムスタンプ,メールアドレス,お申し込みの種類,氏名,ふりがな,表示名,所属,個人情報の取り扱いに同意します';
const csv = (...lines: string[]) => [H, ...lines].join('\n');
const E = (ts: string, mail: string, name: string, kana: string, disp = name, aff = '○○高2年') => `${ts},${mail},エントリー,${name},${kana},${disp},${aff},同意します`;
const C = (ts: string, mail: string) => `${ts},${mail},キャンセル,,,,,`;

describe('importGformCsv', () => {
  it('エントリー行を先着順に参加者へ。所属・メールも引き継ぐ', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', '山田太郎', 'やまだたろう', 'ヤマ', '東高2年'), E('2027/02/01 10:05:00', 'b@x.jp', '鈴木花子', 'すずきはなこ')), { capacity: 60 });
    expect(r.players).toEqual([
      { realName: '山田太郎', kana: 'やまだたろう', displayName: 'ヤマ', affiliation: '東高2年', contact: 'a@x.jp' },
      { realName: '鈴木花子', kana: 'すずきはなこ', displayName: '鈴木花子', affiliation: '○○高2年', contact: 'b@x.jp' },
    ]);
    expect(r.waitlist).toEqual([]); expect(r.warnings).toEqual([]);
  });
  it('同じメールのキャンセル行で除外（メールの大文字小文字・全角は同一視）', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', 'A', 'えー'), E('2027/02/01 10:01:00', 'b@x.jp', 'B', 'びー'), C('2027/02/02 09:00:00', 'Ａ@X.jp')), { capacity: 60 });
    expect(r.players.map((p) => p.realName)).toEqual(['B']);
    expect(r.cancelledCount).toBe(1);
  });
  it('キャンセル後の再エントリーは有効。キャンセルより前のエントリーだけが取消される', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', 'A', 'えー'), C('2027/02/01 11:00:00', 'a@x.jp'), E('2027/02/01 12:00:00', 'a@x.jp', 'A', 'えー')), { capacity: 60 });
    expect(r.players.map((p) => p.realName)).toEqual(['A']);
  });
  it('行の順序が時刻順でなくても、タイムスタンプ順に処理する', () => {
    const r = importGformCsv(csv(C('2027/02/02 09:00:00', 'a@x.jp'), E('2027/02/01 10:00:00', 'a@x.jp', 'A', 'えー'), E('2027/02/01 10:01:00', 'b@x.jp', 'B', 'びー')), { capacity: 60 });
    expect(r.players.map((p) => p.realName)).toEqual(['B']);
  });
  it('定員超過分はキャンセル待ちとして players に含めない。先着の取消で次の人が繰り上がる', () => {
    const lines = ['A', 'B', 'C', 'D'].map((n, i) => E(`2027/02/01 10:0${i}:00`, `${n.toLowerCase()}@x.jp`, n, `${n}かな`));
    const r = importGformCsv(csv(...lines), { capacity: 2 });
    expect(r.players.map((p) => p.realName)).toEqual(['A', 'B']);
    expect(r.waitlist.map((p) => p.realName)).toEqual(['C', 'D']);
    expect(r.warnings.join()).toContain('キャンセル待ち');
    const r2 = importGformCsv(csv(...lines, C('2027/02/03 10:00:00', 'a@x.jp')), { capacity: 2 });
    expect(r2.players.map((p) => p.realName)).toEqual(['B', 'C']);
    expect(r2.waitlist.map((p) => p.realName)).toEqual(['D']);
  });
  it('本名＋ふりがなが同じ重複は先着のみ（カタカナ・空白ゆれも同一視）', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', '山田 太郎', 'やまだ たろう'), E('2027/02/01 10:01:00', 'z@x.jp', '山田太郎', 'ヤマダタロウ')), { capacity: 60 });
    expect(r.players).toHaveLength(1);
    expect(r.warnings[0]).toContain('既にある');
  });
  it('一致しないキャンセルは警告（無視）', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', 'A', 'えー'), C('2027/02/02 09:00:00', 'nobody@x.jp')), { capacity: 60 });
    expect(r.players).toHaveLength(1);
    expect(r.warnings[0]).toContain('一致するエントリーがありません');
  });
  it('見出しに補足が付いていても読める（氏名（本名）／所属（所属機関・学年）／午後表記の時刻）', () => {
    const t = 'タイムスタンプ,メールアドレス,お申し込みの種類,氏名（本名）,ふりがな（ひらがな）,表示名（ハンドルネーム）,所属（所属機関・学年）\n2027/02/01 午後1:02:03,a@x.jp,エントリー,A,えー,エー,社会人';
    const r = importGformCsv(t, { capacity: 60 });
    expect(r.players[0]).toMatchObject({ realName: 'A', displayName: 'エー', affiliation: '社会人' });
    expect(parseTimestamp('2027/02/01 午後1:02:03')).toBe(Date.UTC(2027, 1, 1, 13, 2, 3));
  });
  it('必須見出しが無ければ分かりやすいエラー', () => {
    expect(() => importGformCsv('a,b\n1,2', { capacity: 60 })).toThrow(/見出しが見つかりません/);
  });
  it('出力CSVは操作画面の読込（rowsToPlayers）でそのまま読み戻せる', () => {
    const r = importGformCsv(csv(E('2027/02/01 10:00:00', 'a@x.jp', '山田,太郎', 'やまだ', '"番長"', '東高2年')), { capacity: 60 });
    const back = rowsToPlayers(parseCsv(playersToCsv(r.players)));
    expect(back).toEqual(r.players);
  });
});
