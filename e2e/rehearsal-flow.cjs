// 通しE2E（リハーサルモードで 1R→F）。使い方: npm run dev を起動した状態で
//   NODE_PATH=$(npm root -g) node e2e/rehearsal-flow.cjs [http://localhost:5173]
// Playwright（グローバル）が必要。失敗すると exit code 1。
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:5173';
const assert = (c, m) => { if (!c) { console.error('NG:', m); process.exitCode = 1; } else console.log('OK:', m); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {} });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(`${BASE}/control.html`);
  await p.click('[data-act=rh-players]');

  // 1R〜ExR を自動進行（SF の組分け作成の手前まで）
  for (let i = 0; i < 40 && !(await p.locator('[data-tab=sf]:not([disabled])').count()); i++) {
    await p.click('[data-act=rh-auto]'); await p.waitForTimeout(60);
  }
  assert(await p.locator('[data-tab=sf]:not([disabled])').count() === 1, 'ExR まで自動進行して SF タブが開く');

  // SF: 組分け → タイマー → タイムアップ → 最後の1問 → 判定確定
  await p.click('[data-tab=sf]');
  await p.click('[data-act=make-sf]');
  assert(await p.locator('.gtabs button').count() === 2, 'SF は2組');
  await p.click('[data-act=timer][data-t=start]');
  await p.waitForTimeout(1200);
  const t1 = await p.locator('[data-timer]').first().innerText();
  assert(t1 !== '7:00', `タイマーが進む (${t1})`);
  await p.click('details.trouble summary');
  await p.click('[data-act=timer][data-t=pause]');
  const tp = await p.locator('[data-timer]').first().innerText();
  await p.waitForTimeout(1200);
  assert((await p.locator('[data-timer]').first().innerText()) === tp, '一時停止中は進まない');
  await p.click('[data-act=timer][data-t=resume]');
  await p.locator('.pb.o:not([disabled])').first().click();
  await p.click('details.trouble summary');
  await p.click('[data-act=timer][data-t=timeup]');
  assert((await p.locator('.banner').first().innerText()).includes('タイムアップ'), 'タイムアップの帯');
  await p.locator('.pb.o:not([disabled])').first().click(); // 最後の1問
  assert(await p.locator('.pb:not([disabled])').count() === 0, '最後の1問のあとは入力できない');
  await p.click('[data-act=abort]'); // 判定確定
  for (let i = 0; i < 6; i++) { // SDがあれば自動進行して確定
    if (await p.locator('[data-act=finalize]').count()) break;
    if (await p.locator('[data-act=sd-start]').count()) await p.click('[data-act=sd-start]');
    else if (await p.locator('.pb:not([disabled])').count()) await p.locator('.pb.o:not([disabled])').first().click();
  }
  assert(await p.locator('[data-act=finalize]').count() === 1, 'SF 第1組が終了して確定できる');
  await p.click('[data-act=finalize]');

  // 残りは自動進行で F まで
  for (let i = 0; i < 20 && !(await p.locator('[data-tab=f]:not([disabled])').count()); i++) { await p.click('[data-act=rh-auto]'); await p.waitForTimeout(60); }
  for (let i = 0; i < 6; i++) { await p.click('[data-act=rh-auto]'); await p.waitForTimeout(60); }
  await p.click('[data-tab=f]');
  assert((await p.locator('main').innerText()).includes('決勝 終了（確定済み）'), 'F が確定して優勝者が決まる');
  assert(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  await b.close();
})();
