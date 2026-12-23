import { describe, expect, it } from 'vitest';
import { SlashStore } from '../store';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('端末内の保存', () => {
  it('問題文・記録・未送信・設定が再読み込みで残る', () => {
    const st = mem();
    const a = new SlashStore(st);
    a.setQuestions([{ qno: 1, text: 'あいう' }, { qno: 2, text: 'えお' }]);
    a.setSettings({ url: 'https://x.test', key: 'abc' });
    a.record(1, 'あいう', 2, new Date('2027-03-20T01:02:03Z'), 'cid-1');
    const b = new SlashStore(st);
    expect(b.questions.get(2)).toBe('えお');
    expect(b.records.get(1)).toMatchObject({ pos: 2, cid: 'cid-1', at: '2027-03-20T01:02:03.000Z' });
    expect(b.outbox).toEqual([{ cid: 'cid-1', qno: 1, text: 'あいう', pos: 2 }]);
    expect(b.settings).toEqual({ url: 'https://x.test', key: 'abc' });
  });
  it('同じ問題のやり直しは上書き。古い未送信は捨てる。送達で outbox から消える', () => {
    const s = new SlashStore(mem());
    s.record(1, 'あいう', 1, new Date(), 'c1');
    s.record(1, 'あいう', 2, new Date(), 'c2');
    expect(s.records.get(1)!.pos).toBe(2);
    expect(s.outbox.map((o) => o.cid)).toEqual(['c2']);
    s.ack('c2');
    expect(s.outbox).toEqual([]);
    expect(s.records.size).toBe(1); // 記録は残る
  });
  it('やり直し（clear）で記録を消す', () => {
    const s = new SlashStore(mem());
    s.record(3, 'あ', 1);
    s.clear(3);
    expect(s.records.size).toBe(0); expect(s.outbox).toEqual([]);
  });
  it('保存が使えなくてもメモリ上で動く（失敗フラグが立つ）', () => {
    const s = new SlashStore({ getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('full'); } });
    s.record(1, 'あい', 1);
    expect(s.records.size).toBe(1);
    expect(s.saveFailed).toBe(true);
  });
  it('CSV書き出し: 見出し・番号順・スラッシュ入り・引用符・BOM', () => {
    const s = new SlashStore(mem());
    s.record(12, '沼津港の、深海魚は？', 5, new Date('2027-03-20T01:00:00Z'), 'a');
    s.record(3, '"引用"と改行\nあり', 2, new Date('2027-03-20T00:00:00Z'), 'b');
    s.record(7, 'あいう', 3, new Date('2027-03-20T00:30:00Z'), 'c');
    const csv = s.exportCsv();
    expect(csv.startsWith('\uFEFF問題番号,問題文,解答,スラッシュ位置(文字数),スラッシュ入り問題文,記録時刻\r\n')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[1]).toBe('3,"""引用""と改行\nあり",,2,"""引／用""と改行\nあり",2027-03-20T00:00:00.000Z');
    expect(lines[2]).toBe('7,あいう,,3,あいう／,2027-03-20T00:30:00.000Z');
    expect(lines[3]).toBe('12,沼津港の、深海魚は？,,5,沼津港の、／深海魚は？,2027-03-20T01:00:00.000Z');
  });
  it('書き出したCSVを問題文CSVとして読み戻しても壊れない（形式の往復）', async () => {
    const { parseCsv } = await import('../../control/csv');
    const s = new SlashStore(mem());
    s.record(1, 'あ,い"う', 1, new Date('2027-03-20T00:00:00Z'), 'a');
    const rows = parseCsv(s.exportCsv());
    expect(rows[1]![1]).toBe('あ,い"う'); expect(rows[1]![4]).toBe('あ／,い"う');
  });
});
