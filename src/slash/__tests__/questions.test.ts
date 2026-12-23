import { describe, expect, it } from 'vitest';
import { describeColumns, parseQno, parseQuestionsBytes, parseQuestionsText } from '../questions';

const q = (t: string) => parseQuestionsText(t);

describe('問題文CSV', () => {
  it('ヘッダ付き（問題番号,問題文）', () => {
    const r = q('問題番号,問題文\n1,日本で一番高い山は？\n2,"沼津港で有名な、深海魚の名前は？"\n');
    expect(r.header).toBe(true);
    expect(r.questions).toEqual([{ qno: 1, text: '日本で一番高い山は？' }, { qno: 2, text: '沼津港で有名な、深海魚の名前は？' }]);
    expect(r.warnings).toEqual([]);
  });
  it('ヘッダ無し（番号,問題文）・BOM付き', () => {
    const r = q('\uFEFF101,あ\n102,い\n');
    expect(r.header).toBe(false);
    expect(r.questions.map((x) => x.qno)).toEqual([101, 102]);
  });
  it('列の入れ替え・別名の見出し（問題文,番号）', () => {
    const r = q('問題,No\nこれは問題,7\n');
    expect(r.questions).toEqual([{ qno: 7, text: 'これは問題' }]);
  });
  it('問題文だけの1列は上から1,2,3…（見出しあり／なし）', () => {
    expect(q('問題文\nあ\nい').questions.map((x) => [x.qno, x.text])).toEqual([[1, 'あ'], [2, 'い']]);
    expect(q('あ\nい\nう').questions.map((x) => x.qno)).toEqual([1, 2, 3]);
  });
  it('問題文に引用符なしのカンマがあっても、最後の列はつなげる', () => {
    expect(q('5,甲、乙,丙の問題\n').questions[0]).toEqual({ qno: 5, text: '甲、乙,丙の問題' });
    expect(q('番号,問題文\n5,a,b\n').questions[0]!.text).toBe('a,b');
  });
  it('解答列は見出し名（解答・答え・正解・正答）で判断し、列順は自由', () => {
    for (const name of ['解答', '答え', '正解', '正答', ' 解 答 ']) {
      const r = q(`${name},問題文,No\nこたえ,もんだい,101\n,つぎ,102\n`);
      expect(r.questions).toEqual([{ qno: 101, text: 'もんだい', answer: 'こたえ' }, { qno: 102, text: 'つぎ' }]);
      expect(r.answerColumn).toBe(name.trim());
    }
    expect(q('番号,解答（読み）,問題文,解答\n1,よみ,もん,こた\n').questions[0]).toEqual({ qno: 1, text: 'もん', answer: 'こた' });
    expect(q('番号,問題文,解答（読み）\n1,もん,よみ\n').questions[0]!.answer).toBe('よみ');
    expect(q('番号\t解答\t問題文\n3\tこたえ\tもんだい\n').questions).toEqual([{ qno: 3, text: 'もんだい', answer: 'こたえ' }]);
  });
  it('見出しが違う列は解答にしない（位置で推測しない）', () => {
    for (const name of ['備考', '解答者', '正解数', '正答率']) {
      const r = q(`番号,問題文,${name}\n1,もん,x\n`);
      expect(r.answerColumn).toBeNull();
      expect(r.questions).toEqual([{ qno: 1, text: 'もん' }]);
    }
    expect(describeColumns(q('番号,問題文\n1,a\n'))).toContain('解答列: 見つからず');
    expect(describeColumns(q('番号,問題文,答え\n1,a,b\n'))).toContain('解答列: 「答え」列を使用');
  });
  it('見出しなしの3列は解答にせず、従来どおり読んで注意を出す', () => {
    const r = q('101,あ,い\n');
    expect(r.questions).toEqual([{ qno: 101, text: 'あ,い' }]);
    expect(r.warnings[0]).toContain('見出し行');
  });
  it('問題文の列は「問題文」を「問題」より優先。番号の見出しが無くても数字の1列目は番号', () => {
    expect(q('問題,番号,問題文\n第一,5,本文\n').questions).toEqual([{ qno: 5, text: '本文' }]);
    expect(q('管理,問題文\n7,本文\n').questions).toEqual([{ qno: 7, text: '本文' }]);
  });
  it('問題文の先頭の「Q 」「Q.」は除く（投影側で付けるので二重にしない）', () => {
    expect(q('1,Q. あ\n2,Q　い\n3,QRコードとは？').questions.map((x) => x.text)).toEqual(['あ', 'い', 'QRコードとは？']);
  });
  it('タブ区切り（表計算ソフトからのコピー）', () => {
    expect(q('番号\t問題文\n3\tテスト、です\n').questions).toEqual([{ qno: 3, text: 'テスト、です' }]);
  });
  it('番号の書き方: 全角・Q・第◯問・末尾の点', () => {
    expect(['１２', 'Q12', 'Q.12', '第12問', '12.', '12問', ' 12 '].map(parseQno)).toEqual([12, 12, 12, 12, 12, 12, 12]);
    expect(parseQno('あ')).toBeNull(); expect(parseQno('0')).toBeNull(); expect(parseQno('')).toBeNull();
  });
  it('問題文中の改行（引用符内）は取り除く。空行・空の問題文は警告つきで飛ばす', () => {
    const r = q('1,"あい\nうえ"\n2,\nx,かきく\n\n3,おわり');
    expect(r.questions).toEqual([{ qno: 1, text: 'あいうえ' }, { qno: 3, text: 'おわり' }]);
    expect(r.warnings).toHaveLength(2);
  });
  it('重複は後勝ち＋警告。番号順に並べる', () => {
    const r = q('2,b\n1,a\n2,c');
    expect(r.questions).toEqual([{ qno: 1, text: 'a' }, { qno: 2, text: 'c' }]);
    expect(r.warnings.some((w) => w.includes('重複'))).toBe(true);
  });
  it('空データ', () => {
    expect(q('').questions).toEqual([]);
    expect(q('問題番号,問題文\n').warnings.length).toBeGreaterThan(0);
  });
  it('Shift_JIS のバイト列でも読める', () => {
    // 「1,あ」を Shift_JIS で: 0x31 0x2C 0x82 0xA0
    const sjis = new Uint8Array([0x31, 0x2c, 0x82, 0xa0, 0x0a]).buffer;
    expect(parseQuestionsBytes(sjis).questions).toEqual([{ qno: 1, text: 'あ' }]);
    const utf8 = new TextEncoder().encode('\uFEFF問題番号,問題文\n1,い').buffer;
    expect(parseQuestionsBytes(utf8).questions).toEqual([{ qno: 1, text: 'い' }]);
  });
  it('1行目に表題があっても、下の行の見出しを見つけて解答列を使う', () => {
    const r = q('宏大杯 問題,,\n番号,問題文,正答\n1,もん,こた\n2,もん2,こた2\n');
    expect(r.questions).toEqual([{ qno: 1, text: 'もん', answer: 'こた' }, { qno: 2, text: 'もん2', answer: 'こた2' }]);
    expect(r.warnings).toEqual([]);
  });
});
