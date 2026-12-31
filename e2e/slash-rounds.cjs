// 全早押しラウンド（2R・3R-A/B/C・ExR2・SF・F・2Rサドンデス）で、×・スルー・○のどれでも問題が投影されることを確認する。
// ×とスルーはスラッシュ無し（問題文と解答だけ）、○は担当端末でスラッシュを付ける。中継はブラウザ内の模擬。
// 使い方: ビルド済み app/ を配信した状態で  NODE_PATH=$(npm root -g) node e2e/slash-rounds.cjs [http://127.0.0.1:4173]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = process.argv[3] || path.join(require('os').tmpdir(), 'slash-shots');
fs.mkdirSync(OUT, { recursive: true });
const check = (ok, msg) => { console.log(ok ? 'OK:' : 'NG:', msg); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RELAY = 'https://relay.example.test';
const KEY = 'ぬまづ-test-2027';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {} });
  // 模擬の中継（部屋キーが合う時だけ受け付ける）
  const room = { qno: 0, active: false, label: '', at: 0, events: [], nextId: 1 };
  let down = false;
  await ctx.route(`${RELAY}/**`, async (route) => {
    const req = route.request();
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    if (down) return route.abort('connectionrefused');
    if (decodeURIComponent(req.headers()['x-slash-key'] || '') !== KEY) return route.fulfill({ status: 401, headers: h, body: '{"error":"bad_key"}' });
    const u = new URL(req.url());
    const body = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : null;
    if (u.pathname.endsWith('/state')) {
      if (body) { Object.assign(room, { qno: body.qno, active: body.active, label: body.label, at: Date.now() }); return route.fulfill({ status: 200, headers: h, body: '{"ok":true}' }); }
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, known: !!room.at, qno: room.qno, active: room.active, label: room.label, ageMs: room.at ? Date.now() - room.at : null }) });
    }
    if (body) { const ev = { id: room.nextId++, cid: body.cid, qno: body.qno, text: body.text, pos: body.pos, answer: body.answer || '' }; room.events.push(ev); return route.fulfill({ status: 201, headers: h, body: JSON.stringify({ ok: true, id: ev.id }) }); }
    const after = u.searchParams.get('after');
    const evs = room.events.filter((e) => after === null || e.id > Number(after));
    return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, lastId: room.nextId - 1, events: evs }) });
  });

  const c = await ctx.newPage(); const d = await ctx.newPage(); const s = await ctx.newPage();
  const errs = [];
  for (const [n, p] of [['control', c], ['display', d], ['slash', s]]) { p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`)); p.on('dialog', (x) => x.accept()); }
  await c.goto(`${BASE}/control.html`); await d.goto(`${BASE}/display.html?lite=1`); await s.goto(`${BASE}/slash.html`);
  fs.writeFileSync(path.join(OUT, 'all.csv'), '番号,問題文,解答\n' + Array.from({ length: 1000 }, (_, i) => `${i + 1},第${i + 1}問のテスト問題文です,答え${i + 1}`).join('\n'));
  await s.setInputFiles('#qfile', path.join(OUT, 'all.csv'));
  await s.fill('#url', RELAY); await s.fill('#key', KEY); await s.locator('#key').dispatchEvent('change');
  await c.click('[data-act=rh-players]');
  await c.click('#slashbtn'); await c.fill('[data-slash-url]', RELAY); await c.fill('[data-slash-key]', KEY); await c.check('[data-slash-on]'); await c.click('[data-slash-save]'); await c.click('[data-slash-close]');

  const auto = async () => { await c.click('[data-act=rh-auto]'); await sleep(150); };
  const qnoOf = async () => Number(await c.locator('.state .qno b').innerText());
  const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };
  const judge = async (label, act) => {
    const env = c.locator('[data-act=env]:not([disabled])');
    let q = null;
    if (label.startsWith('3R-C')) { // 3R-C は通し番号ではなく、選んだ封筒の番号に追従する（末尾の封筒を選んで順番と違うことを確かめる）
      if (await env.count()) await env.last().click();
      q = Number(await c.locator('.envgrid .env.cur small').innerText());
    }
    q ??= await qnoOf();
    await until(() => room.events.some((e) => e.qno === q && e.pos === -1));
    if (act === 'correct') { // ○はスラッシュを付けてから
      await until(async () => (await s.locator('#qno').inputValue()) === String(q));
      await s.locator('.ch[data-i="3"]').click();
      await until(() => room.events.some((e) => e.qno === q && e.pos >= 0));
    }
    await sleep(2400); // 操作画面の受信間隔
    await (act === 'through' ? c.locator('[data-act=through]') : c.locator(`[data-act=ans][data-ev=${act}]:not([disabled])`)).first().click();
    const ok = await until(async () => (await d.locator('.slashband.vis').count()) === 1 && (await d.locator('.sb-body').innerText()).includes(`第${q}問`), 4000);
    const mk = ok && await d.locator('.sb-mk').isVisible();
    check(ok && mk === (act === 'correct') && (await d.locator('.sb-atext').innerText()) === `答え${q}`, `${label} ${act === 'wrong' ? '×' : act === 'through' ? 'スルー' : '○'}: 問${q} が投影される（${act === 'correct' ? 'スラッシュあり' : 'スラッシュ無し'}）`);
  };
  const three = async (label) => { for (const a of ['wrong', 'through', 'correct']) await judge(label, a); };
  const toStage = async (tab) => {
    for (let i = 0; i < 12; i++) {
      if (await c.locator(`[data-tab=${tab}]:not([disabled])`).count()) { await c.click(`[data-tab=${tab}]`); if (await c.locator('[data-act=through]:not([disabled])').count()) return true; }
      await auto();
    }
    check(false, `${tab} に進めない`); return false;
  };

  if (await toStage('r2')) {
    await three('2R');
    await auto(); // 第1組を終了・確定
    await c.click('[data-act=group][data-g="1"]');
    await c.locator('details:has(input.sdp) summary').click();
    await c.locator('input.sdp').nth(0).check(); await c.locator('input.sdp').nth(1).check(); await c.locator('input.sdp').nth(2).check();
    await c.click('[data-act=sd-custom]');
    await judge('2R サドンデス', 'wrong');
    await judge('2R サドンデス', 'through');
  }
  if (await toStage('r3')) {
    for (const [i, name] of [[0, '3R-A'], [1, '3R-B'], [2, '3R-C']]) {
      await c.click('[data-tab=r3]'); await c.locator('.gtabs [data-act=unit-sel]').nth(i).click();
      await three(name);
      await auto();
    }
  }
  for (const [tab, name] of [['exr', 'ExR2'], ['sf', 'SF'], ['f', 'F']]) if (await toStage(tab)) await three(name);
  check(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exitCode = 2; });
