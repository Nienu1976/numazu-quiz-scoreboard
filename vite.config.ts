import { defineConfig, type Plugin } from 'vite';
import { resolve, relative, join } from 'node:path';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

// 出力した全ファイルを事前キャッシュする Service Worker を生成（オフライン起動・更新検知用）。
// キャッシュ名は全ファイルの内容ハッシュ。中身が変わると新しい SW として検知される。
function pwaPlugin(): Plugin {
  let outDir = '';
  return {
    name: 'numazu-pwa-sw',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const files: string[] = [];
      const walk = (d: string) => readdirSync(d).forEach((f) => {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p); else files.push(relative(outDir, p).split('\\').join('/'));
      });
      walk(outDir);
      const list = files.filter((f) => f !== 'sw.js').sort();
      const h = createHash('sha1');
      list.forEach((f) => { h.update(f); h.update(readFileSync(join(outDir, f))); });
      const ver = h.digest('hex').slice(0, 10);
      const sw = `// 自動生成（vite.config.ts の pwaPlugin）。手で編集しない。
const CACHE = 'kodai-${ver}';
const FILES = ${JSON.stringify(list.map((f) => './' + f))};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('kodai-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(r, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(r)));
});
`;
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

// 操作画面（control.html）・表示画面（display.html）・スラッシュ入力（slash.html、担当端末用）の3エントリ。GitHub Pages 配下でも動くよう相対パス。
export default defineConfig({
  base: './',
  plugins: [pwaPlugin()],
  build: {
    assetsInlineLimit: 0, // フォントを必ず同梱ファイルとして出力（オフライン動作）
    rollupOptions: {
      input: {
        control: resolve(__dirname, 'control.html'),
        display: resolve(__dirname, 'display.html'),
        slash: resolve(__dirname, 'slash.html'),
      },
    },
  },
});
