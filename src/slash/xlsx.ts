// .xlsx（ZIP+XML）の最初のシートを行×列の文字列にする小さなリーダー。外部ライブラリなし（展開はブラウザ標準の DecompressionStream）。
// XML は自前で読む（DOM の無いテスト環境でも同じコードが動くように）。書式は見ない（日付は数値のまま）。

const MAX_FILE = 10 * 1024 * 1024;
const MAX_ENTRY = 30 * 1024 * 1024;

export const isZip = (buf: ArrayBuffer) => { const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4; };
/** 旧形式 .xls・パスワード付き .xlsx（OLE 複合ファイル） */
export const isOleFile = (buf: ArrayBuffer) => { const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; };

const broken = () => new Error('Excel ファイルを読み取れませんでした。.xlsx で保存し直すか、CSV にしてください');

interface Entry { method: number; size: number; offset: number }
function zipEntries(buf: ArrayBuffer): Map<string, Entry> {
  const v = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw broken();
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw broken();
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    out.set(name, { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), offset: v.getUint32(p + 42, true) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

async function readEntry(buf: ArrayBuffer, e: Entry): Promise<string> {
  const v = new DataView(buf);
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const data = new Uint8Array(buf, start, e.size);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) throw broken();
  if (typeof DecompressionStream !== 'function') throw new Error('このブラウザは Excel の読み込みに対応していません。CSV にしてください');
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const dec = new TextDecoder();
  let out = '', total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + dec.decode();
    total += value.length;
    if (total > MAX_ENTRY) { void reader.cancel(); throw new Error('ファイルが大きすぎます'); }
    out += dec.decode(value, { stream: true });
  }
}

interface Node { name: string; attrs: Record<string, string>; kids: (Node | string)[] }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, x: string) =>
  x[0] === '#' ? String.fromCodePoint(x[1] === 'x' ? parseInt(x.slice(2), 16) : Number(x.slice(1))) : ENT[x] ?? m);
const local = (n: string) => n.slice(n.indexOf(':') + 1);

function parseXml(xml: string): Node {
  const root: Node = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const [, cdata, close, tag, attrs, self, text] = m;
    const top = stack[stack.length - 1]!;
    if (cdata !== undefined) top.kids.push(cdata);
    else if (text !== undefined) top.kids.push(decodeEntities(text));
    else if (tag === undefined) continue;
    else if (close) { if (stack.length > 1) stack.pop(); }
    else {
      const node: Node = { name: local(tag), attrs: {}, kids: [] };
      // 属性名は接頭辞を残す（r:id と id を区別する）
      for (const a of (attrs ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]!] = decodeEntities(a[2] ?? a[3] ?? '');
      top.kids.push(node);
      if (!self) stack.push(node);
    }
  }
  return root;
}
const elements = (n: Node) => n.kids.filter((k): k is Node => typeof k !== 'string');
const all = (n: Node, name: string): Node[] => elements(n).flatMap((k) => (k.name === name ? [k] : all(k, name)));
const textOf = (n: Node): string => n.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('');
/** 文字列セルの中身（リッチテキストは連結。ふりがな rPh は読まない） */
const richText = (n: Node): string => elements(n).map((k) => (k.name === 't' ? textOf(k) : k.name === 'r' ? richText(k) : '')).join('');

const colIndex = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function readXlsx(buf: ArrayBuffer): Promise<{ sheet: string; rows: string[][] }> {
  if (buf.byteLength > MAX_FILE) throw new Error('ファイルが大きすぎます');
  const files = zipEntries(buf);
  const xml = async (path: string) => { const e = files.get(path); if (!e) throw broken(); return parseXml(await readEntry(buf, e)); };

  const sheets = all(await xml('xl/workbook.xml'), 'sheet');
  const first = sheets.find((s) => !s.attrs.state || s.attrs.state === 'visible') ?? sheets[0];
  if (!first) throw broken();
  const rid = Object.entries(first.attrs).find(([k]) => /:id$/.test(k))?.[1];
  const target = all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').find((r) => r.attrs.Id === rid)?.attrs.Target;
  if (!target) throw broken();
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const shared = files.has('xl/sharedStrings.xml') ? all(await xml('xl/sharedStrings.xml'), 'si').map(richText) : [];

  const rows: string[][] = [];
  for (const row of all(await xml(path), 'row')) {
    const cells: string[] = [];
    let next = 0;
    for (const c of elements(row).filter((k) => k.name === 'c')) {
      const i = c.attrs.r ? colIndex(c.attrs.r) : next;
      if (i < 0 || i > 16383) throw broken();
      next = i + 1;
      const t = c.attrs.t;
      const v = elements(c).find((k) => k.name === 'v');
      const is = elements(c).find((k) => k.name === 'is');
      const raw = v ? textOf(v) : '';
      cells[i] = t === 's' ? (shared[Number(raw)] ?? '') : t === 'inlineStr' ? (is ? richText(is) : '')
        : t === 'str' || t === 'e' || t === 'b' || raw === '' || !Number.isFinite(Number(raw)) ? raw : String(Number(raw));
    }
    const filled = Array.from(cells, (x) => x ?? '');
    if (filled.some((x) => x.trim() !== '')) rows.push(filled);
  }
  return { sheet: first.attrs.name ?? '', rows };
}
