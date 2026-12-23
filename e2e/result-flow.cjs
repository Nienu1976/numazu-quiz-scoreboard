// 帯の文字の収まり（短文〜長文・解答あり/なし）と、セット終了後の「セット結果」画面の切り替え・閉じる・再読み込みを確認する。
// 使い方: ビルド済み app/ を配信した状態で
//   (cd app && python3 -m http.server 4173 --bind 127.0.0.1) &
//   NODE_PATH=$(npm root -g) node e2e/result-flow.cjs [http://127.0.0.1:4173] [スクショ保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = process.argv[3] || path.join(require('os').tmpdir(), 'result-shots');
fs.mkdirSync(OUT, { recursive: true });
const check = (ok, msg) => { console.log(ok ? 'OK:' : 'NG:', msg); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BASE_Q = '沼津港で水揚げされる深海魚のうち、地元では干物や唐揚げとして親しまれ、体の表面がぬめりに覆われていることと大きな口が特徴で、底引き網漁が行われる秋から春にかけて店頭に並ぶことが多いほか、港の食堂では丼の具としても人気を集めている魚は何という名前で呼ばれているでしょう？また、その別名もあわせてお答えください。';
const textOf = (n) => { let t = ''; while (t.length < n) t += BASE_Q; return [...t].slice(0, n).join(''); };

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

  // ---- 帯の文字の大きさ ----
  let id = 0;
  for (const [len, answer] of [[20, 'ゲンゲ'], [20, ''], [60, 'ゲンゲ'], [80, ''], [100, 'タナカゲンゲ（地元の呼び名はバケダラ）'], [120, 'タナカゲンゲ'], [120, ''], [200, 'タナカゲンゲ（地元の呼び名はバケダラ、また地域によってはキツネダラとも呼ばれる深海の魚）']]) {
    const text = textOf(len);
    await c.evaluate((cue) => { const ch = new BroadcastChannel('numazu-quiz-display'); ch.postMessage({ type: 'slash', cue }); ch.close(); }, { id: `fit-${++id}`, qno: 1, text, pos: Math.floor(len / 2), ...(answer ? { answer } : {}) });
    await sleep(900);
    const g = await d.evaluate(() => {
      const st = document.getElementById('stage').getBoundingClientRect(), el = document.querySelector('.slashband'), r = el.getBoundingClientRect();
      const q = el.querySelector('.sb-body'), a = el.querySelector('.sb-atext'), qa = el.querySelector('.sb-qa');
      const lines = (x) => Math.round(x.offsetHeight / parseFloat(getComputedStyle(x).lineHeight));
      const inside = [q, a].filter((x) => x.offsetParent).every((x) => { const z = x.getBoundingClientRect(); return z.bottom <= r.bottom + 1 && z.right <= r.right + 1 && x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 2; });
      return { h: r.height / st.width * 100, px: parseFloat(getComputedStyle(qa).fontSize), w: st.width, q: lines(q), a: a.offsetParent ? lines(a) : 0, inside, text: q.textContent };
    });
    const cqw = g.px / g.w * 100;
    check(g.inside && g.text === text && g.h <= 16.1, `${len}字 解答${answer ? 'あり' : 'なし'}: 欠けずに枠内 (問題 ${g.q}行 ${cqw.toFixed(2)}cqw=${g.px.toFixed(0)}px / 解答 ${g.a}行 / 帯の高さ ${g.h.toFixed(1)}cqw)`);
    if (len <= 120) check(g.q <= 3 && cqw >= 1.89, `${len}字は3行以内・1.9cqw以上`);
    if (len === 120 || len === 20) await d.screenshot({ path: path.join(OUT, `slash_${len}${answer ? '_ans' : ''}.png`) });
  }
  await sleep(7600);

  // ---- セット結果 ----
  await c.click('[data-act=rh-players]');
  for (let i = 0; i < 6 && !(await c.locator('[data-tab=r2]:not([disabled])').count()); i++) { await c.click('[data-act=rh-auto]'); await sleep(80); }
  await c.click('[data-tab=r2]');
  if (await c.locator('[data-act=make-groups]').count()) await c.click('[data-act=make-groups]');
  await sleep(500);
  const on = () => d.locator('.resv.on').count();
  check((await on()) === 0, 'セット開始前は結果画面なし');
  const step = c.locator('[data-act=rh-step]:not([disabled])');
  for (let i = 0; i < 200 && (await step.count()); i++) { await step.click(); await sleep(60); }
  const tEnd = Date.now();
  check((await on()) === 0, '終了直後は結果画面にせず、帯の演出を先に出す');
  let tOn = 0;
  while (Date.now() - tEnd < 25000) { if (await on()) { tOn = Date.now() - tEnd; break; } await sleep(100); }
  check(tOn >= 3500, `帯のあと自動で結果画面に切り替わる (${tOn}ms)`);
  await sleep(500);
  const read = () => d.evaluate(() => {
    const col = (s) => [...document.querySelectorAll(`.resv .rv-col.${s} .rv-row`)].map((r) => ({ rank: Number(r.querySelector('.rv-rank').textContent), name: r.querySelector('.rv-name').textContent, o: r.querySelector('.rv-o b').textContent, x: r.querySelector('.rv-x b').textContent, font: parseFloat(getComputedStyle(r.querySelector('.rv-name')).fontSize), left: r.getBoundingClientRect().left, fit: r.querySelector('.rv-name').scrollWidth <= r.querySelector('.rv-name').clientWidth + 1 && r.getBoundingClientRect().bottom <= innerHeight + 1 }));
    return { win: col('win'), lose: col('lose'), text: document.querySelector('.resv').innerText };
  });
  const r = await read();
  check(r.win.length === 6 && r.lose.length === 6, `勝ち抜け6人・敗退6人 (${r.win.length}/${r.lose.length})`);
  check(r.win.map((x) => x.rank).join() === '1,2,3,4,5,6' && r.lose.map((x) => x.rank).join() === '7,8,9,10,11,12', '順位順');
  const ctrlOrder = (await c.locator('.banner .result span').allInnerTexts()).map((t) => t.replace(/^\d+\.\s*/, ''));
  check([...r.win, ...r.lose].map((x) => x.name).join() === ctrlOrder.join(), '操作画面の順位（engine）と同じ並び');
  check(r.win[0].left < r.lose[0].left && r.win[0].font > r.lose[0].font * 1.3, `勝ち抜けが左で大きい (${r.win[0].font.toFixed(0)}px / ${r.lose[0].font.toFixed(0)}px)`);
  check([...r.win, ...r.lose].every((x) => x.fit && x.o !== '' && x.x !== ''), '全員の名前が収まり、○×の数が出る');
  check(!/リハ太郎|りはたろう|example/.test(r.text), '本名などは出ない');
  await d.screenshot({ path: path.join(OUT, 'result_2R.png') });

  await c.locator('[data-act=finalize]').click();
  await sleep(700);
  check((await on()) === 1, '組を確定しても出し続ける');
  await d.reload(); await sleep(1500);
  check((await on()) === 1, '表示画面の再読み込み後もすぐ結果画面');
  await c.reload(); await sleep(1200);
  check((await on()) === 1, '操作画面の再読み込み後も結果画面のまま');
  await c.locator('[data-act=result-toggle]').click(); await sleep(600);
  check((await on()) === 0, '操作画面から閉じて盤面に戻せる');
  await d.reload(); await sleep(1500);
  check((await on()) === 0, '閉じた状態は再読み込みしても保たれる');
  await c.locator('[data-act=result-toggle]').click(); await sleep(600);
  check((await on()) === 1, 'もう一度出せる');
  await c.locator('[data-act=result-next]').click(); await sleep(900);
  check((await on()) === 0 && (await d.locator('.hd').first().innerText()).includes('第2組'), '「次へ」で次の組の盤面になる');

  // 第2組: 終了 → 1手戻すと盤面に戻り、もう一度終わらせると帯のあとで結果画面
  for (let i = 0; i < 200 && (await step.count()); i++) { await step.click(); await sleep(40); }
  await c.locator('[data-act=undo]').first().click(); await sleep(600);
  check((await on()) === 0, '1手戻すと結果画面は消える');
  for (let i = 0; i < 20 && (await step.count()); i++) { await step.click(); await sleep(60); }
  await sleep(300);
  check((await on()) === 0, 'やり直しの終了でも先に帯');
  for (let i = 0; i < 250 && !(await on()); i++) await sleep(100);
  check((await on()) === 1, '帯のあと結果画面');
  check(errs.length === 0, `ページエラーなし ${errs.join('|')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exitCode = 2; });
