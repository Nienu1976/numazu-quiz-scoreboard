// 名前の2行表示と大きさ: 2行名（名字2〜4字・名前1〜4字）とハンドル（1〜12字）を混ぜた参加者で、表示画面の各画面を確認して撮る。
// 全角4文字が縮まずに入ること、名前が枠からはみ出さないことを実寸で調べる。
// 使い方: ビルド済み app/ を配信した状態で
//   NODE_PATH=$(npm root -g) node e2e/name-flow.cjs [http://127.0.0.1:4173] [スクショ保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = process.argv[3] || path.join(require('os').tmpdir(), 'name-shots');
fs.mkdirSync(OUT, { recursive: true });
const check = (ok, msg) => { console.log(ok ? 'OK:' : 'NG:', msg); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAIRS = [['山田', '太郎'], ['長谷川', '翔'], ['勅使河原', '健太郎'], ['佐藤', '美咲'], ['小鳥遊', '陽菜乃'], ['東海林', '小次郎'], ['西園寺', '公太郎丸'], ['林', '一'], ['渡邉', '龍之介']];
const HANDLES = ['ゆ', 'たこ', 'まぐろ', 'ぬまづ丸', '深海の王者', '干物大好き人', 'クイズ研のぬし', '駿河湾の守り神様', '千本浜の早押し名人', 'ヌマヅ港の番人二代目', 'さば節とかつお節の会長'];
const CSV = '氏名,表示名,表示名2,所属,ふりがな,連絡先\n' + Array.from({ length: 60 }, (_, i) => {
  const n = i % 2 === 0 ? PAIRS[(i / 2) % PAIRS.length] : [HANDLES[((i - 1) / 2) % HANDLES.length], ''];
  return `秘密本名${i},${n[0]},${n[1]},OB,ひみつ${i},secret${i}@example.invalid`;
}).join('\n');

const capacity = {};
async function inspect(d, where) {
  await d.evaluate(() => document.fonts.ready);
  await sleep(300);
  const r = await d.evaluate(() => [...document.querySelectorAll('.pname')].filter((el) => el.offsetParent && el.clientWidth > 0).map((el) => {
    const nl = [...el.querySelectorAll('.nl')];
    const cs = getComputedStyle(el);
    // 中身に合わせて伸びる枠（勝ち抜け帯・優勝の帯）は最大幅が使える幅
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const mw = /px$/.test(cs.maxWidth) ? parseFloat(cs.maxWidth) : 0;
    const avail = (mw || el.clientWidth) - pad;
    const styles = nl.map((s) => s.getAttribute('style') || '');
    // 傾き・回転のある札は実寸がずれるので、レイアウト幅×横の倍率で判定する
    const over = nl.some((s) => s.offsetWidth * Number((/scaleX\(([\d.]+)\)/.exec(s.style.transform) || [0, 1])[1]) > avail + 1);
    const s = nl[0], text = s.textContent;
    s.removeAttribute('style'); s.textContent = '漢'.repeat(20);
    const cap = avail / (s.offsetWidth / 20);
    s.textContent = text; s.setAttribute('style', styles[0]);
    // 4文字以下の行だけの名前は、長体も縮小も掛からない
    const short = nl.every((x) => [...x.textContent].length <= 4);
    return { two: nl.length > 1, cap, short, scaled: styles.some((x) => x), over, text: nl.map((x) => x.textContent).join('/') };
  }));
  for (const x of r) {
    const k = `${where} ${x.two ? '2行' : '1行'}`;
    capacity[k] = Math.min(capacity[k] ?? 99, x.cap);
  }
  const bad = r.filter((x) => x.over || (x.short && x.scaled) || x.cap < 4);
  check(r.length > 0 && !bad.length, `${where}: 名前${r.length}件が枠内・4文字までは無加工 ${bad.length ? JSON.stringify(bad.slice(0, 3)) : ''}`);
  const t = await d.evaluate(() => document.body.innerText);
  check(!/秘密本名|ひみつ|example/.test(t), `${where}: 本名などは出ない`);
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {} });
  const c = await ctx.newPage(); await c.setViewportSize({ width: 1500, height: 950 });
  const d = await ctx.newPage();
  const errs = [];
  for (const [n, p] of [['control', c], ['display', d]]) { p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`)); p.on('dialog', (x) => x.accept()); }
  await c.goto(`${BASE}/control.html`); await d.goto(`${BASE}/display.html`);
  await sleep(800);
  const shot = async (name, wait = 900, page = d) => { await sleep(wait); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };
  const auto = async () => { await c.click('[data-act=rh-auto]'); await sleep(80); };
  const tabOpen = (t) => c.locator(`[data-tab=${t}]:not([disabled])`).count();

  await c.locator('#csv').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await sleep(500);
  check((await c.locator('[data-f=displayName2]').count()) === 60, '操作画面に表示名2の入力欄がある');
  const second = () => c.locator('[data-f=displayName2]').nth(1);
  await second().fill('修正'); await second().press('Tab'); await sleep(200);
  check((await second().inputValue()) === '修正', '2行目を修正できる');
  await second().fill(''); await second().press('Tab'); await sleep(200);

  // 1R → 順位一覧・ターンオーバー発表
  await c.click('[data-tab=r1]');
  for (let i = 0; i < 8 && !(await tabOpen('r2')); i++) await auto();
  await c.click('[data-tab=r2]');
  await shot('01_r1_list'); await inspect(d, '1R順位一覧');
  if (await c.locator('[data-act=make-groups]').count()) await c.click('[data-act=make-groups]');
  await sleep(400);
  const intro = (k) => c.locator(`#intro-panel [data-i=${k}]`);
  if (await intro('expand').count()) await intro('expand').click();
  await intro('start').click();
  for (let i = 0; i < 9; i++) { await intro('next').click(); await sleep(1500); if ((await d.locator('.intro .flipped .pname').count()) >= 4) break; }
  await shot('02_intro', 1500); await inspect(d, '1R発表の札');
  await intro('end').click();

  // 2R 盤面（途中のリーチ）→ 勝ち抜け → セット結果
  await shot('03_r2_board', 2500);
  const step = c.locator('[data-act=rh-step]:not([disabled])');
  let winShot = false;
  for (let i = 0; i < 200 && (await step.count()); i++) {
    await step.click(); await sleep(winShot ? 50 : 750);
    if (i === 24) await shot('03b_r2_mid', 3500);
    if (!winShot && (await d.locator('.flash').isVisible()) && (await d.locator('.flash .pname').count())) {
      winShot = true; await d.screenshot({ path: path.join(OUT, '04_r2_win.png') }); await inspect(d, '勝ち抜け帯');
    }
  }
  check(winShot, '勝ち抜け帯を確認した');
  for (let i = 0; i < 250 && !(await d.locator('.resv.on').count()); i++) await sleep(100);
  await shot('05_r2_result'); await inspect(d, 'セット結果');
  await c.locator('[data-act=result-toggle]').click();
  await shot('06_r2_board_end', 2000);
  await c.locator('[data-act=result-toggle]').click();

  // 2R残り → 3R コース選択
  for (let i = 0; i < 30 && !(await tabOpen('r3')); i++) await auto();
  await c.click('[data-tab=r3]');
  for (let k = 0; k < 2; k++) {
    await c.click('[data-act=roulette-random]'); await sleep(400);
    const wishes = c.locator('[data-act=course-wish]');
    for (let i = 0; i < 8 && i < (await wishes.count()); i++) { await wishes.nth(i).click(); await sleep(60); }
    await c.click('[data-act=course-confirm]'); await sleep(300);
  }
  await shot('07_course', 4600); await inspect(d, 'コース選択');
  for (let i = 0; i < 8 && !(await d.locator('.hd').first().innerText()).includes('7up'); i++) { await auto(); await sleep(300); }
  // 3R以降の2D盤面（?flat=1。3Dの札と同じ中身）
  const flat = await ctx.newPage(); await flat.goto(`${BASE}/display.html?flat=1&lite=1`);
  const flatCheck = async (name, label) => {
    await flat.reload(); await sleep(1200);
    if (!(await flat.locator('.rnd .nm.pname').count())) return false;
    await flat.screenshot({ path: path.join(OUT, `${name}.png`) }); await inspect(flat, label); return true;
  };
  check(await flatCheck('08_3r_flat', '2D盤面(3R)'), '3Rの2D盤面を確認した');
  await shot('09_3r_3d', 2000);
  for (let i = 0; i < 60 && !(await tabOpen('exr')); i++) await auto();
  if (await tabOpen('exr')) {
    await c.click('[data-tab=exr]');
    for (let i = 0; i < 4 && !(await d.locator('.adv .pname').count()); i++) await auto();
    if (await d.locator('.adv .pname').count()) { await shot('10_exr1'); await inspect(d, '敗者復活の進出者'); }
  }
  let sf = false;
  for (let i = 0; i < 80 && !(await tabOpen('f')); i++) {
    if (!sf && (await tabOpen('sf'))) {
      await c.click('[data-tab=sf]');
      if (await c.locator('[data-act=make-sf]:not([disabled])').count()) await c.click('[data-act=make-sf]');
      await shot('11_sf', 1500);
      sf = await flatCheck('11b_sf_flat', '2D盤面(準決勝)');
    }
    await auto();
  }
  // 決勝
  await c.click('[data-tab=f]'); await sleep(300);
  if (await c.locator('[data-act=make-f]:not([disabled])').count()) await c.click('[data-act=make-f]');
  const fstep = c.locator('[data-act=rh-step]:not([disabled])').first();
  for (let i = 0; i < 6 && (await fstep.count()); i++) { await fstep.click(); await sleep(80); }
  await shot('12_final', 2500);
  check(await flatCheck('13_final_flat', '2D盤面(決勝)'), '決勝の2D盤面を確認した');
  for (let i = 0; i < 300 && (await fstep.count()); i++) { await fstep.click(); await sleep(50); }
  await shot('14_champion', 9000);
  for (let i = 1; i <= 2; i++) {
    const next = c.getByRole('button', { name: /^次へ/ }).first();
    if (await next.count()) { await next.click(); await shot(`15_champion_${i}`, 5000); }
  }
  if (await d.locator('.champ-name').isVisible()) await inspect(d, '優勝の帯');
  else check(false, '優勝の帯を確認した');

  console.log('--- 縮めずに出せる全角文字数（各画面のいちばん狭い枠） ---');
  for (const [k, v] of Object.entries(capacity)) console.log(`${k}: ${v.toFixed(1)}字`);
  check(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exitCode = 2; });
