// 準決勝の表示: 残り時間の板（通常・残り1分・残り10秒・一時停止・タイムアップで畳む）、得点の伏せ札、正解の瞬間、
// 結果発表（下位から順）、再読み込み。高画質3D・軽量3D(?lite=1)・軽量2D(?flat=1)を撮る。
// 使い方: ビルド済み app/ を配信した状態で
//   NODE_PATH=$(npm root -g) node e2e/sf-flow.cjs [http://127.0.0.1:4173] [スクショ保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = process.argv[3] || path.join(require('os').tmpdir(), 'sf-shots');
fs.mkdirSync(OUT, { recursive: true });
const check = (ok, msg) => { console.log(ok ? 'OK:' : 'NG:', msg); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'numazu-quiz-control-rehearsal-v1';

// 1行・2行・10字の名前を混ぜる
const NAMES = [['勅使河原', '健太郎'], ['クイズ研究会のぬし殿', ''], ['山田', '太郎'], ['ゆ', ''], ['小鳥遊', '陽菜乃'], ['千本浜の早押し名人王', ''], ['林', '一'], ['まぐろ', ''], ['西園寺', '公太郎丸']];
const CSV = '氏名,表示名,表示名2,所属,ふりがな,連絡先\n' + Array.from({ length: 60 }, (_, i) => {
  const n = NAMES[i % NAMES.length];
  return `秘密本名${i},${n[0]},${n[1]},OB,ひみつ${i},secret${i}@example.invalid`;
}).join('\n');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {} });
  const c = await ctx.newPage(); await c.setViewportSize({ width: 1500, height: 950 });
  const errs = [];
  const open = async (name, url) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${name}: ${e.message}`));
    await p.goto(url);
    return p;
  };
  c.on('pageerror', (e) => errs.push(`control: ${e.message}`)); c.on('dialog', (x) => x.accept());
  await c.goto(`${BASE}/control.html`);
  const views = {
    hq: await open('hq', `${BASE}/display.html`),
    lite: await open('lite', `${BASE}/display.html?lite=1`),
    flat: await open('flat', `${BASE}/display.html?flat=1`),
  };
  const shot = async (name, wait = 900, only = Object.keys(views)) => {
    await sleep(wait);
    for (const k of only) await views[k].screenshot({ path: path.join(OUT, `${name}_${k}.png`) });
  };
  const data = () => c.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  /** 残り時間を直接つくる（タイマーの開始時刻をずらして操作画面を読み込み直す） */
  const setRemaining = async (ms) => {
    await c.evaluate(([k, ms]) => {
      const d = JSON.parse(localStorage.getItem(k));
      d.units.find((u) => u.id === 'SF-1').timer = [{ type: 'start', at: Date.now() - (7 * 60000 - ms) }];
      localStorage.setItem(k, JSON.stringify(d));
    }, [KEY, ms]);
    await c.reload(); await sleep(300);
  };
  const clockOn = (p) => p.locator('.sfclock.on').count();
  const openCount = async () => views.flat.locator('.rnd .card:not(.hid)').count();

  await c.locator('#csv').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await sleep(500);
  for (let i = 0; i < 40 && !(await c.locator('[data-tab=sf]:not([disabled])').count()); i++) { await c.click('[data-act=rh-auto]'); await sleep(80); }
  await c.click('[data-tab=sf]');
  await c.click('[data-act=make-sf]');
  await shot('01_before_start', 3000);
  check(await c.locator('[data-act=sf-reveal]').isDisabled(), '開始前は結果発表を押せない');
  await c.click('[data-act=timer][data-t=start]');
  const ans = (ev, i) => c.locator(`[data-act=ans][data-ev=${ev}]`).nth(i).click();
  for (const i of [0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 5, 5]) { await ans('correct', i); await sleep(60); }
  await ans('wrong', 4); await sleep(60);
  await shot('02_timer_normal', 2500);
  await ans('correct', 2); await ans('wrong', 6);
  await sleep(250);
  const judged = await views.flat.evaluate(() => [document.querySelectorAll('.rnd .j-ok').length, document.querySelectorAll('.rnd .j-ng').length]);
  check(judged[0] === 1 && judged[1] === 1, `正解・誤答の札が光る ${judged}`);
  // 撮影（3Dは描画が遅いので、撮る直前にもう一度判定を入れる）
  for (const k of Object.keys(views)) { await ans('correct', 3); await ans('wrong', 5); await shot(`03_judge_moment`, 350, [k]); await sleep(1900); }
  await sleep(2200);
  check((await openCount()) === 0 && (await views.flat.locator('.rnd .num.q').count()) === 7, '得点は伏せ札');
  check((await views.flat.locator('.rnd .chip, .rnd .card.lead, .rnd .card.win').count()) === 0, '順位の手がかりを出さない');
  await c.click('details.trouble summary');
  await c.click('[data-act=timer][data-t=pause]');
  await shot('04_paused', 600, ['hq']);
  await c.click('[data-act=timer][data-t=resume]');
  await sleep(300);
  await setRemaining(58_500);
  await shot('05_timer_1min', 1200);
  await setRemaining(9_500);
  await shot('06_timer_10sec', 1200);
  // 0になると操作画面がタイムアップを記録する
  for (let i = 0; i < 40 && !(await views.hq.locator('.sfclock.up').count()); i++) await sleep(250);
  await shot('07_timeup', 700);
  await sleep(4500);
  check((await clockOn(views.hq)) === 0 && (await clockOn(views.flat)) === 0, 'タイムアップ後は時計を畳む');
  await shot('08_after_timeup', 2500);
  await c.screenshot({ path: path.join(OUT, '09_control_before_reveal.png') });
  await c.click('[data-act=abort]'); // 判定確定してから発表
  await shot('10_done_hidden', 3500);
  check((await openCount()) === 0 && (await views.flat.locator('.resv.on').count()) === 0 && (await views.hq.locator('.resv.on').count()) === 0, '判定確定しても発表前は伏せたまま（結果画面も出ない）');
  const late = await open('reload-before', `${BASE}/display.html?flat=1`);
  await sleep(1200);
  check((await late.locator('.rnd .num.q').count()) === 7 && (await clockOn(late)) === 0, '発表前に読み込み直すと伏せた状態');
  await late.close();

  await c.click('[data-act=sf-reveal]');
  await sleep(9500);
  const mid = await openCount();
  check(mid >= 2 && mid < 7, `下位から順に開く（途中 ${mid}人）`);
  await shot('11_reveal_middle', 0);
  for (let i = 0; i < 100 && !(await views.flat.locator('.rnd .chip.top').count()); i++) await sleep(250);
  await shot('12_reveal_final', 1800);
  check((await openCount()) >= 2 && (await views.flat.locator('.rnd .chip.top').count()) === 2, '最後に勝ち抜け2人を強調');
  await c.screenshot({ path: path.join(OUT, '13_control_after_reveal.png') });
  const again = await open('reload-after', `${BASE}/display.html?flat=1`);
  await sleep(1500);
  check((await again.locator('.resv.on').count()) === 1, '発表後に読み込み直すと最終状態（演出なし）');
  await again.close();
  for (let i = 0; i < 100 && !(await views.hq.locator('.resv.on').count()); i++) await sleep(250);
  await shot('14_result', 500);
  check((await views.hq.locator('.resv.on .rv-col.win .rv-row').count()) === 2, '強調のあとセット結果画面');
  // 結果画面を閉じた盤面（再読み込み相当の静止状態）
  await c.click('[data-act=result-toggle]');
  await shot('15_board_final_static', 1500);

  const t = await views.flat.evaluate(() => document.body.innerText);
  check(!/秘密本名|ひみつ|example/.test(t), '本名などは出ない');
  check(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(2); });
