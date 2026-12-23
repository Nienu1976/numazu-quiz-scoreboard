// 主催者に見せるためのデモ版を GitHub Pages 用に書き出す（サーバー不要・送信しても登録されない）
// 使い方: node site/build_demo.mjs  → リポジトリ直下の site_demo/ を作り直す
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'public');
const out = path.join(here, '..', 'site_demo');
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'site.config.json'), 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });

const BANNER = '<div style="background:#c8102e;color:#fff;text-align:center;padding:8px 12px;font-weight:700;font-size:14px">デモ版です。入力して送信しても登録されません（人数・名前はダミー）</div>';
for (const f of ['index.html', 'rules.html', 'entry.html', 'entries.html']) {
  let s = fs.readFileSync(path.join(src, f), 'utf8');
  s = s.replace(/(href|src)="\/(assets\/[^"]*|[a-z]+\.html)"/g, '$1="$2"').replace(/href="\/"/g, 'href="index.html"');
  s = s.replace(/<body([^>]*)>/, `<body$1>${BANNER}`);
  if (!/<meta name="robots"/.test(s)) s = s.replace('<head>', '<head><meta name="robots" content="noindex">');
  fs.writeFileSync(path.join(out, f), s);
}
for (const f of fs.readdirSync(path.join(src, 'assets'))) {
  if (f === 'admin.js') continue;
  fs.copyFileSync(path.join(src, 'assets', f), path.join(out, 'assets', f));
}

// api() をダミー応答に差し替える
const names = [['しずおか', '静岡大2年'], ['ぬまづ', '高校3年'], ['駿河', '社会人'], ['みかん', '大学1年'], ['ふじ', '高校2年'], ['清水港', '社会人']];
// 本名（当日名と同じ）でリストに出る人の例と、長いハンドルネームの例（すべて架空の名前）
const real = { 1: ['港野', 'はるか'], 4: ['汐見', '航太郎'], 9: ['勅使河原', '小百合'], 15: ['海老名', '陸'] };
const long = { 6: '深海魚ハンター千本浜の主', 12: '駿河湾アンモナイト研究会長' };
const entries = Array.from({ length: 23 }, (_, i) => ({ no: `E${String(i + 1).padStart(4, '0')}`, displayName: real[i]?.[0] ?? long[i] ?? names[i % 6][0] + (i > 5 ? i : ''), displayName2: real[i]?.[1] ?? '', ki: names[i % 6][1] }));
const pub = { event: cfg.event, entry: { capacity: cfg.entry.capacity, overflow: cfg.entry.overflow, opensAt: cfg.entry.opensAt, closesAt: cfg.entry.closesAt, privacyNotice: cfg.entry.privacyNotice, state: 'open', confirmed: entries.length, waitlist: 0 }, turnstileSiteKey: null };
let common = fs.readFileSync(path.join(src, 'assets', 'common.js'), 'utf8');
common = common.replace(/export async function api\(path, opts\) \{[\s\S]*?\n\}/, `const DEMO_CFG = ${JSON.stringify(pub)};
const DEMO_LIST = ${JSON.stringify({ capacity: cfg.entry.capacity, confirmed: entries.length, waitlist: 0, entries })};
export async function api(path, opts) {
  await new Promise((r) => setTimeout(r, 300));
  if (path === '/api/config') return { ok: true, status: 200, data: DEMO_CFG };
  if (path === '/api/entries' && !opts) return { ok: true, status: 200, data: DEMO_LIST };
  if (path === '/api/entries') { const b = JSON.parse(opts.body); return { ok: true, status: 201, data: { receiptNo: 'E0024', status: 'confirmed', displayName: (b.listSameAsEvent ? (b.useRealName ? b.familyName + '　' + b.givenName : b.displayName) : b.listName) || '（表示名）' } }; }
  if (path === '/api/entries/cancel') return { ok: true, status: 200, data: { ok: true } };
  return { ok: false, status: 404, data: null };
}`);
fs.writeFileSync(path.join(out, 'assets', 'common.js'), common);
console.log('site_demo/ を書き出しました');
