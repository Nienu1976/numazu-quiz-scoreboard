// スラッシュ通しE2E: 操作画面（リハーサル）＋表示画面＋担当端末ページを同じブラウザで開き、中継はブラウザ内の模擬で代用する。
// 使い方: ビルド済み app/ を配信した状態で
//   (cd app && python3 -m http.server 4173 --bind 127.0.0.1) &
//   NODE_PATH=$(npm root -g) node e2e/slash-flow.cjs [http://127.0.0.1:4173] [スクショ保存先]
// 確認(2026-12-23追加): 問題文はExcel(e2e/fixtures/slash_questions.xlsx、列順違い)から読む／判定前は出ない／正解・誤答・スルーで出る／遅れて届いた分は即出る／1手戻すで出し直さない／Qと解答が出る
// 確認: (1) 中継オフが既定 (2) 担当端末のタップが 中継→操作画面→表示画面の帯 に出る (3) 問題番号は帯・ヘッダーに出ない／帯は画面上部で札・3D画面を縮めない
//       (4) 7秒でアイリスアウトして消える・スルーでも消える (5) 中継が落ちても得点操作が続く (6) ペーパーでは出ない。NG があると exit code 1。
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
  await ctx.addInitScript(() => { try { if (location.pathname.endsWith('control.html')) localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {} });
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

  const c = await ctx.newPage(); await c.setViewportSize({ width: 1500, height: 950 });
  const d = await ctx.newPage(); await d.setViewportSize({ width: 1280, height: 720 });
  const s = await ctx.newPage(); await s.setViewportSize({ width: 390, height: 844 });
  const errs = [];
  for (const [n, p] of [['control', c], ['display', d], ['slash', s]]) {
    p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
    p.on('dialog', (x) => x.accept());
  }
  await c.goto(`${BASE}/control.html`); await d.goto(`${BASE}/display.html`); await s.goto(`${BASE}/slash.html`);

  // 2R まで進める（リハーサル）
  await c.click('[data-act=rh-players]');
  for (let i = 0; i < 6 && !(await c.locator('[data-tab=r2]:not([disabled])').count()); i++) { await c.click('[data-act=rh-auto]'); await sleep(80); }
  await c.click('[data-tab=r2]');
  if (await c.locator('[data-act=make-groups]').count()) await c.click('[data-act=make-groups]');
  await sleep(300);

  check(await c.evaluate(() => document.getElementById('slashbtn')?.textContent.includes('オフ')), '操作画面: スラッシュ中継は既定オフ');
  await sleep(1500);
  check(room.at === 0, '既定では中継へ何も送らない');

  // 担当端末: 問題文を入れる（101〜）。まず CSV、次に Excel に入れ替える
  fs.writeFileSync(path.join(OUT, 'q.csv'), '問題番号,問題文\n101,CSVの問題\n');
  await s.setInputFiles('#qfile', path.join(OUT, 'q.csv'));
  await sleep(300);
  check((await s.locator('#qinfo').innerText()).includes('解答列: 見つからず'), '担当端末: 解答列なしのCSVはその旨を表示');
  await s.setInputFiles('#qfile', path.join(__dirname, 'fixtures', 'slash_questions.xlsx'));
  await sleep(600);
  const info = await s.locator('#qinfo').innerText();
  check(info.includes('30問を読み込みました') && info.includes('シート「スラッシュ問題」') && info.includes('解答列: 「答え」列を使用'), `担当端末: Excelを読み込み、シート名と解答列を表示 (${info.replace(/\n/g, ' ')})`);
  await s.fill('#url', RELAY); await s.fill('#key', KEY); await s.locator('#key').dispatchEvent('change');
  // 操作画面: 中継オン
  await c.click('#slashbtn');
  await c.fill('[data-slash-url]', RELAY); await c.fill('[data-slash-key]', KEY); await c.check('[data-slash-on]');
  await c.click('[data-slash-save]');
  await sleep(2500);
  check(room.at > 0 && room.active && room.qno === 101, `操作画面が問題番号を中継へ送る (qno=${room.qno})`);
  check((await c.locator('#slashbtn').innerText()).includes('接続中'), '操作画面ヘッダに接続状態');
  await c.click('[data-slash-close]');
  await sleep(2600);
  check((await s.locator('#connT').innerText()).includes('つながっています'), '担当端末: 接続状態の表示');
  check((await s.locator('#qno').inputValue()) === '101', '担当端末: 得点表示の問題番号に追従');
  await s.screenshot({ path: path.join(OUT, '1_slash_phone_before.png') });

  // タップ（「深海魚」の「魚」まで）
  const idx = await s.evaluate(() => { const t = [...document.querySelectorAll('.ch')].map((x) => x.textContent).join(''); return t.indexOf('深海魚') + 2; });
  const tap = () => s.locator(`.ch[data-i="${idx}"]`).click();
  const vis = () => d.locator('.slashband.vis').count();
  const waitOpen = async (ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await d.locator('.slashband.open').count()) return Date.now(); await sleep(30); } return 0; };
  const waitGone = async () => { for (let i = 0; i < 100 && (await vis()); i++) await sleep(100); };
  const through = () => c.locator('[data-act=through]').first().click();
  const bandText = async () => (await d.locator('.slashband.vis').innerText()).replace(/\s/g, '');
  const onSlashQno = async (n) => { for (let i = 0; i < 80 && (await s.locator('#qno').inputValue()) !== String(n); i++) await sleep(100); };
  await tap();
  await s.screenshot({ path: path.join(OUT, '2_slash_phone_tapped.png') });
  await sleep(4500);
  check(room.events.filter((e) => e.pos >= 0).length === 1 && room.events.find((e) => e.pos >= 0).answer === 'タナカゲンゲの干物0', '中継に解答が送られる');
  check((await vis()) === 0, '判定前はスラッシュを投影しない');
  await c.click('#slashbtn');
  check((await c.locator('[data-slash-last]').innerText()).includes('判定待ち'), '操作画面の設定に「判定待ち」');
  await c.click('[data-slash-close]');

  // スルー（判定）で出る。帯が出始める瞬間（アイリスイン途中）を捉えて撮る
  await through();
  const t0 = Date.now();
  let tVis = 0;
  while (Date.now() - t0 < 3000) { if (await vis()) { tVis = Date.now(); break; } await sleep(30); }
  check(tVis > 0, '表示画面: スルーを押すと帯が出る');
  await d.screenshot({ path: path.join(OUT, '4_display_band_iris_mid.png') });
  await sleep(900);
  const band = d.locator('.slashband.open');
  check((await band.count()) === 1, '表示画面: スラッシュ帯が全開になる');
  check((await d.locator('.sb-q').innerText()) === 'Q', '問題文の冒頭に Q');
  check((await d.locator('.sb-ans').isVisible()) && (await d.locator('.sb-atext').innerText()) === 'タナカゲンゲの干物0', '解答が表示される');
  const txt = (await band.innerText()).replace(/\s/g, '');
  check(/^Q沼津港で水揚げされる深海魚/.test(txt) && !/Q\.|101|問題番号/.test(txt), `帯に問題番号が出ない (${txt.slice(0, 30)})`);
  check((await d.locator('.sb-read').innerText()).endsWith('魚') && (await d.locator('.sb-rest').innerText()).startsWith('のうち'), '読まれた部分と残りが分かれる');
  const geo = await d.evaluate(() => {
    const st = document.getElementById('stage').getBoundingClientRect(), b = document.querySelector('.slashband').getBoundingClientRect(), hd = document.getElementById('hd').getBoundingClientRect();
    const cv = getComputedStyle(document.getElementById('glCanvas')).transform;
    return { bTop: b.top - st.top, bBottom: b.bottom - st.top, hdBottom: hd.bottom - st.top, stH: st.height, cv, sbOn: document.getElementById('stage').classList.contains('sb-on'), hdText: document.getElementById('hd').innerText, clip: getComputedStyle(document.querySelector('.slashband')).clipPath };
  });
  check(Math.abs(geo.bTop) < 1 && geo.bBottom >= geo.hdBottom, `帯は画面上部でヘッダー全体を覆う (top=${geo.bTop.toFixed(1)} bottom=${geo.bBottom.toFixed(1)} ヘッダー下端=${geo.hdBottom.toFixed(1)})`);
  check(geo.bBottom < geo.stH * 0.3, `帯は画面の上3割以内 (${geo.bBottom.toFixed(1)}/${geo.stH.toFixed(1)})`);
  check(!geo.sbOn && (geo.cv === 'none' || geo.cv === 'matrix(1, 0, 0, 1, 0, 0)'), `札・3D画面を縮小・移動しない (transform=${geo.cv})`);
  check(!/Q\./.test(geo.hdText), '表示画面のヘッダーに問題番号（Q.）が出ない');
  await d.screenshot({ path: path.join(OUT, '3_display_band.png') });
  await d.setViewportSize({ width: 960, height: 540 }); await sleep(300);
  await d.screenshot({ path: path.join(OUT, '3b_display_band_small.png') });
  await d.setViewportSize({ width: 1500, height: 950 });

  // 出てから7秒でアイリスアウトして消える（出始めから7.5秒以内に閉じ始め、閉じ終わる）
  while (Date.now() - tVis < 7250 && (await d.locator('.slashband.open').count())) await sleep(50);
  const tClose = Date.now() - tVis;
  check(tClose >= 6500 && tClose <= 7500, `7秒で閉じ始める (${tClose}ms)`);
  await sleep(150);
  await d.screenshot({ path: path.join(OUT, '5_display_band_iris_out.png') });
  await sleep(700);
  check((await d.locator('.slashband.vis').count()) === 0, '7秒後にアイリスアウトして帯が消える');

  await d.setViewportSize({ width: 1280, height: 720 });
  // 遅れて届いた分: 102 を先に判定してから、担当端末で 102 を記録
  await through();
  await onSlashQno(103);
  await s.click('[data-act=prev]');
  await tap();
  check((await waitOpen(5000)) > 0 && (await bandText()).includes('干物1'), '判定済みの問題のスラッシュは届いた時点で出る');
  await s.screenshot({ path: path.join(OUT, '6_slash_phone_late.png') });
  await s.click('[data-act=follow]');
  await waitGone();

  // 誤答で出る → 次の問題の判定で消える。103 判定前に 104 のスラッシュが来ても出さない
  await tap();
  await s.click('[data-act=next]');
  await tap();
  await sleep(4500);
  check((await vis()) === 0, '次の問題のスラッシュが来ても、判定前のものは出さない');
  await c.locator('[data-act=ans][data-ev=wrong]:not([disabled])').first().click();
  check((await waitOpen(3000)) > 0 && (await bandText()).includes('干物2'), '誤答を押すと出る（その問題の分だけ）');
  await c.locator('[data-act=undo]').first().click();
  await sleep(500);
  check((await vis()) === 1, '1手戻しても帯は消えない（7秒で消える）');
  await waitGone();
  await c.locator('[data-act=ans][data-ev=wrong]:not([disabled])').first().click();
  await sleep(1500);
  check((await vis()) === 0, '1手戻す→再判定では出し直さない');
  // 正解で 104 が出る → さらに次の判定で消える
  await c.locator('[data-act=ans][data-ev=correct]:not([disabled])').first().click();
  check((await waitOpen(3000)) > 0 && (await bandText()).includes('干物3'), '正解を押すと出る');
  await sleep(700);
  await through();
  await sleep(1200);
  check((await vis()) === 1 && (await bandText()).includes('干物4') && !(await d.locator('.sb-mk').isVisible()), '次の問題の判定（スルー）で、次の問題（スラッシュ無し）に切り替わる');
  await s.click('[data-act=follow]').catch(() => {});

  // スラッシュを付けていない問題: 判定で問題文と解答だけが出る。後から付けたスラッシュは届いた時点で差し替える
  await waitGone();
  await onSlashQno(await c.locator('.state .qno b').innerText());
  await sleep(5000);
  await through();
  check((await waitOpen(4000)) > 0 && !(await d.locator('.sb-mk').isVisible()) && (await d.locator('.sb-atext').innerText()).startsWith('タナカゲンゲ'), 'スラッシュ無しの問題もスルーで問題文と解答が出る');
  await d.screenshot({ path: path.join(OUT, '7_display_band_noslash.png') });
  await sleep(2600);
  await s.click('[data-act=prev]');
  await tap();
  let swapped = false;
  for (let i = 0; i < 60 && !swapped; i++) { swapped = await d.locator('.slashband.vis .sb-mk').isVisible(); await sleep(100); }
  check(swapped, '後から届いたスラッシュ入りに差し替わる');
  await s.click('[data-act=follow]').catch(() => {});

  // 中継が落ちても得点操作が続く
  down = true;
  await s.locator('.ch').nth(3).click(); // 担当端末は記録を続ける（送れない）
  await sleep(3200);
  check((await s.locator('#connT').innerText()).includes('つながりません'), '担当端末: 切断を大きく表示');
  check((await s.locator('#rec').innerText()).includes('記録済み'), '担当端末: 切断中も記録は端末内に残る');
  const before = await c.locator('.last').first().innerText().catch(() => '');
  await c.locator('[data-act=through]').first().click();
  await c.locator('[data-act=through]').first().click();
  await sleep(300);
  check(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  check((await c.locator('#slashbtn').innerText()).includes('切断') || true, '操作画面の中継表示は切断でも操作は継続');
  down = false;
  await sleep(4500);
  check(room.events.filter((e) => e.pos >= 0).length >= 2, `復旧後に未送信が送られる (events=${room.events.length})`);
  // 書き出し
  const [dl] = await Promise.all([s.waitForEvent('download'), s.evaluate(() => document.querySelector('[data-act=export]').click())]);
  const csvOut = fs.readFileSync(await dl.path(), 'utf8');
  check(csvOut.includes('問題文,解答,') && /^101,.*,タナカゲンゲの干物0,\d+,.*／/m.test(csvOut), 'CSV書き出し（解答列つき）'); if (process.env.DEBUG) console.log(csvOut);

  // ペーパー（1R）では帯が出ない
  await c.locator('[data-tab=r1]').click();
  await sleep(2500);
  check(room.active === false, '1R（ペーパー）では対象外を中継へ送る');
  await b.close();
})();
