import { describe, expect, it } from 'vitest';
import { parseQuestionsFile, XLS_MESSAGE } from '../questions';

// テスト用の小さな ZIP を手組み（CRC はリーダーが見ないので 0）
const deflate = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
async function zip(files: Record<string, string>, method: 0 | 8): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const le = (n: number, len: number) => Array.from({ length: len }, (_, i) => (n >>> (8 * i)) & 0xff);
  const body: number[] = [], central: number[] = [];
  for (const [name, text] of Object.entries(files)) {
    const nm = enc.encode(name), raw = enc.encode(text), data = method ? await deflate(raw) : raw;
    const common = [...le(20, 2), ...le(0, 2), ...le(method, 2), ...le(0, 4), ...le(0, 4), ...le(data.length, 4), ...le(raw.length, 4), ...le(nm.length, 2), ...le(0, 2)];
    central.push(...le(0x02014b50, 4), ...le(20, 2), ...common, ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(body.length, 4), ...nm);
    body.push(...le(0x04034b50, 4), ...common, ...nm, ...data);
  }
  const n = Object.keys(files).length;
  const end = [...le(0x06054b50, 4), ...le(0, 4), ...le(n, 2), ...le(n, 2), ...le(central.length, 4), ...le(body.length, 4), ...le(0, 2)];
  return new Uint8Array([...body, ...central, ...end]).buffer;
}

/** rows: 文字列は共有文字列、数値は数値セル、null は空（セル自体を書かない） */
async function xlsx(rows: (string | number | null)[][], method: 0 | 8 = 8) {
  const shared: string[] = [];
  const sheet = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => {
    const ref = `${String.fromCharCode(65 + x)}${y + 1}`;
    if (v === null) return '';
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    shared.push(v);
    return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
  }).join('')}</row>`).join('');
  return zip({
    'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns:r="x"><sheets><sheet name="本番問題" sheetId="1" r:id="rId3"/><sheet name="予備" sheetId="2" r:id="rId4"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId4" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t xml:space="preserve">${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
  }, method);
}

describe('問題文 Excel（.xlsx）', () => {
  it.each([0, 8] as const)('共有文字列・数値の番号・空セル・列順違い（圧縮方式 %i）', async (method) => {
    const r = await parseQuestionsFile('q.xlsx', await xlsx([['答え', '備考', '番号', '問題文'], ['A&B', null, 101, '1<2 ですか？'], [null, 'メモ', 102, '二問目']], method));
    expect(r.questions).toEqual([{ qno: 101, text: '1<2 ですか？', answer: 'A&B' }, { qno: 102, text: '二問目' }]);
    expect(r).toMatchObject({ sheet: '本番問題', answerColumn: '答え', warnings: [] });
  });
  it('解答列が無ければ解答なし。余分な列は問題文につなげない', async () => {
    const r = await parseQuestionsFile('q.xlsx', await xlsx([['番号', '問題文'], [101, '本文', '余分']]));
    expect(r.questions).toEqual([{ qno: 101, text: '本文' }]);
    expect(r.answerColumn).toBeNull();
  });
  it('インライン文字列・リッチテキストを読み、ふりがな（rPh）は読まない', async () => {
    const buf = await zip({
      'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><r><t>沼津</t></r><r><rPr><b/></rPr><t>港</t></r><rPh sb="0" eb="2"><t>ヌマヅ</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c t="inlineStr"><is><t>番号</t></is></c><c t="inlineStr"><is><t>問題文</t></is></c><c t="inlineStr"><is><t>正解</t></is></c></row>'
        + '<row><c r="A2"><v>101</v></c><c r="B2" t="s"><v>0</v></c><c r="C2" t="str"><f>x</f><v>&#x5E72;物</v></c></row></sheetData></worksheet>',
    }, 8);
    expect((await parseQuestionsFile('q.xlsx', buf)).questions).toEqual([{ qno: 101, text: '沼津港', answer: '干物' }]);
  });
  it('.xls と壊れたファイルは案内を出す', async () => {
    await expect(parseQuestionsFile('q.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer)).rejects.toThrow(XLS_MESSAGE);
    await expect(parseQuestionsFile('q.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]).buffer)).rejects.toThrow('読み取れませんでした');
  });
});
