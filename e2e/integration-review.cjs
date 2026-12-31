// 統合検証（qa-reviewer）: 操作画面＋表示画面を同じブラウザで開き、リハーサルモードで 1R→F を通す。
// 使い方: ビルド済み app/ を配信した状態で
//   (cd app && python3 -m http.server 4173 --bind 127.0.0.1) &
//   NODE_PATH=$(npm root -g) node e2e/integration-review.cjs [http://127.0.0.1:4173] [スクショ保存先]
// 結果: 標準出力に OK/NG、保存先に表示画面のスクショ(jpg)と results.json。NG があると exit code 1。
// 注意: 保存先を省略すると docs/.../review_shots/ のコミット済みスクショを上書きする。普段は一時フォルダを指定すること。
// 2026-12-19: 3Rコース選択（ルーレット→希望者→確定）と 1R同点の決め手に追従。所要 約4分。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'numazu_ob_quiz_scoreboard', 'review_shots');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (ok, id, msg) => { results.push({ ok: !!ok, id, msg }); console.log(ok ? 'OK:' : 'NG:', id, msg); if (!ok) process.exitCode = 1; };
const note = (id, msg) => { results.push({ ok: null, id, msg }); console.log('NOTE:', id, msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 表示画面に出てはいけない情報（ダミー参加者: rehearsal.ts）
const FORBIDDEN = [/リハ太郎/, /りはたろう/, /example\.invalid/];
const AFF = ['沼津東高OB', '静岡大学', '三島北高', '富士宮クイズ会', '沼津市役所', '駿河湾研究会', '東海クイズ研', '港町サークル'];

(async () => {
  const b = await chromium.launch();
  const allMsgs = [];
  const mkCtx = async (rec = true) => {
    const ctx = await b.newContext({ acceptDownloads: true });
    if (rec) await ctx.exposeBinding('__rec', (_src, m) => { allMsgs.push(m); });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('numazu-quiz-mode', 'rehearsal'); } catch {}
      // 送信内容は操作画面側の別リスナーで記録（表示ページ内のリスナー経由だと記録が遅れることがあるため）
      if (location.pathname.endsWith('control.html')) {
        const ch = new BroadcastChannel('numazu-quiz-display');
        ch.onmessage = (e) => { if (e.data && e.data.type === 'state' && window.__rec) window.__rec({ t: Date.now(), payload: e.data.payload, cues: e.data.cues || [] }); };
      }
    });
    return ctx;
  };
  const ctx = await mkCtx();
  const c = await ctx.newPage();
  await c.setViewportSize({ width: 1500, height: 950 });
  const d = await ctx.newPage();
  await d.setViewportSize({ width: 960, height: 540 });
  const errs = [];
  for (const [nm, pg] of [['control', c], ['display', d]]) {
    pg.on('pageerror', (e) => errs.push(`${nm}: ${e.message}`));
    pg.on('console', (m) => { if (m.type() === 'error') errs.push(`${nm} console: ${m.text()}`); });
    pg.on('dialog', (x) => x.accept());
  }
  c.setDefaultTimeout(15000); d.setDefaultTimeout(15000);
  await c.goto(`${BASE}/control.html`);
  await d.goto(`${BASE}/display.html`);

  let shotNo = 0;
  const privHits = [];
  const shot = async (name, wait = 700) => {
    await sleep(wait);
    const f = `${String(++shotNo).padStart(2, '0')}_${name}.jpg`;
    await d.screenshot({ path: path.join(OUT, f), type: 'jpeg', quality: 60 });
    const t = await d.evaluate(() => document.body.innerText);
    const hit = [...FORBIDDEN.filter((re) => re.test(t)).map(String), ...AFF.filter((a) => t.includes(a))];
    if (hit.length) privHits.push(`${f}: ${hit.join(',')}`);
    return f;
  };
  const msgs = async () => allMsgs;
  const settle = async () => { let n = -1; for (let i = 0; i < 20 && n !== allMsgs.length; i++) { n = allMsgs.length; await sleep(150); } };
  const lastPayload = async () => { await settle(); return allMsgs[allMsgs.length - 1]?.payload; };
  const displayText = () => d.evaluate(() => document.body.innerText);
  const click = async (sel, i = 0) => { await c.locator(sel).nth(i).click(); await sleep(120); };
  const has = async (sel) => (await c.locator(sel).count()) > 0;
  const unitButtons = (sel) => c.locator(sel);
  const ans = async (ev, i = 0) => {
    // 3R-C は封筒を選ぶまで判定できない
    if (await has('[data-act=env]:not([disabled])') && !(await has('[data-act=ans]:not([disabled])'))) await click('[data-act=env]:not([disabled])');
    await click(`[data-act=ans][data-ev=${ev}]:not([disabled])`, i);
  };
  const finalizeUnit = async () => { await click('[data-act=finalize]'); };
  // セット結果画面（帯のあと自動で出る）。勝ち抜けは左に大きく、敗退は右に小さく
  const checkResult = async (id, winners, total) => {
    let n = 0;
    for (let i = 0; i < 250 && !(n = await d.locator('.resv.on .rv-row').count()); i++) await sleep(100);
    const w = await d.locator('.resv.on .rv-col.win .rv-row').count();
    check(w === winners && n === total, id, `セット結果画面（勝ち抜け${w}/${winners}人・全${n}/${total}人）`);
    await shot(id, 300);
  };
  const runUnit = async () => {
    await click('[data-act=rh-run]');
    for (let i = 0; i < 8 && !(await has('[data-act=finalize]')); i++) {
      if (await has('[data-act=sd-start]')) await click('[data-act=sd-start]');
      else if (await has('[data-act=rh-run]:not([disabled])')) await click('[data-act=rh-run]');
      else if (await has('[data-act=abort]:not([disabled])')) await click('[data-act=abort]');
    }
  };

  // ---------- 1R ----------
  await click('[data-act=rh-players]');
  await click('[data-tab=r1]');
  // 同点を作る: 受付1〜3番を 99点（ランダム入力は 20〜95点なので、この3人だけの同点ブロックになる）
  const tieIds = await c.$$eval('input.score', (xs) => xs.slice(0, 3).map((x) => x.dataset.id));
  const tieNames = await c.$$eval('input.score', (xs) => xs.slice(0, 3).map((x) => x.closest('tr').children[1].innerText.trim()));
  for (const id of tieIds) {
    const inp = c.locator(`input.score[data-id="${id}"]`);
    await inp.fill('99'); await inp.press('Enter'); await sleep(150);
  }
  await click('[data-act=rh-scores]');
  const rankCell = async (id) => Number(await c.locator(`input.score[data-id="${id}"]`).locator('xpath=ancestor::tr/td[5]').innerText());
  const tieInputsShown = await c.locator('input[data-chg=tie]').count();
  const r0 = await Promise.all(tieIds.map(rankCell));
  const warn0 = await c.locator('.warn-box').first().innerText().catch(() => '');
  check(tieInputsShown >= 12 && r0.join() === '1,2,3' && /1位〜3位/.test(warn0), '1R-TB-0',
    `99点の3人同点: 決め手の入力欄が出る（${tieInputsShown}欄）・未入力では受付番号順で仮決め（${r0.join(',')}）・未解決の警告あり`);
  const setTie = async (id, f, v) => {
    const inp = c.locator(`input[data-chg=tie][data-id="${id}"][data-f=${f}]`);
    await inp.fill(String(v)); await inp.press('Tab'); await sleep(200);
  };
  // 前半: 1番30, 2番35, 3番35 → 1番が3位。2番と3番は第1連答で 3番5 > 2番3 → 3番1位, 2番2位
  await setTie(tieIds[0], 'half', 30); await setTie(tieIds[1], 'half', 35); await setTie(tieIds[2], 'half', 35);
  await setTie(tieIds[1], 'streak1', 3); await setTie(tieIds[2], 'streak1', 5);
  const r1c = await Promise.all(tieIds.map(rankCell));
  const warn1 = await c.locator('.warn-box').first().innerText().catch(() => '');
  check(r1c.join() === '3,2,1' && !/1位〜3位/.test(warn1), '1R-TB-1', `決め手（前半→第1連答）で順位が入れ替わる（受付1〜3番の順位 ${r1c.join(',')}、期待 3,2,1）・この同点の警告が消える`);
  await shot('1R_集計中');
  await click('[data-act=r1-finalize]');
  await click('[data-tab=r2]');
  const f1r = await shot('1R_結果');
  let p = await lastPayload();
  check(p.stage === 'r1' && p.r1.finalized && p.r1.rows.length === 60, '1R-1', `1R 確定後の表示データ（${p.stage}, ${p.r1?.rows.length}行）`);
  check(p.r1.rows.every((r) => !('score' in r)), '1R-2', '1R の表示データに点数が含まれない');
  const rankOf = new Map(p.r1.rows.map((r) => [r.displayName, r.rank]));
  check(tieNames.map((n) => rankOf.get(n)).join() === '3,2,1', '1R-TB-2', `確定後の表示データの順位に決め手が反映（${tieNames.map((n) => `${n}=${rankOf.get(n)}位`).join(', ')}）`);
  {
    const pj = JSON.stringify((await msgs()).map((m) => m.payload));
    const dt = await displayText();
    check(!/tieInputs|"half"|"streak1"|"streak2"|"rps"/.test(pj) && !/前半|連答|じゃんけん/.test(dt), '1R-TB-3', '決め手の値（前半得点・連答・じゃんけん）は表示データにも表示画面にも出ない');
  }

  // ---------- 2R 組分け（mod 5） ----------
  await click('[data-act=make-groups]');
  const r2Groups = [];
  for (let g = 0; g < 5; g++) {
    await click(`[data-act=group][data-g="${g}"]`);
    await sleep(200);
    const q = await lastPayload();
    r2Groups.push(q.r2.seats.map((s) => s.displayName));
  }
  check(r2Groups.every((names, g) => names.length === 12 && names.every((n) => (rankOf.get(n) - 1) % 5 === g)), '2R-1', '2R 組分けは 1R順位 mod 5（各組12人）');
  check(r2Groups.every((names) => names.every((n, i) => i === 0 || rankOf.get(names[i - 1]) < rankOf.get(n))), '2R-2', '2R 席順の既定は組内1R順位順');
  await click('[data-act=group][data-g="0"]');

  // ---------- 1R ターンオーバー発表（第1組） ----------
  await c.selectOption('select[data-i=grp]', '0').catch(() => {});
  await click('[data-i=start]');
  await shot('1R発表_開始');
  let steps = 0;
  while (await has('[data-i=next]:not([disabled])') && steps < 30) {
    await click('[data-i=next]'); steps++;
    if ([1, 2, 3, 6].includes(steps)) await shot(`1R発表_step${steps}`, 1200);
  }
  await shot('1R発表_最終', 1500);
  await click('[data-i=prev]');
  await shot('1R発表_1つ戻る', 300);
  const introMsgs = (await msgs()).filter((m) => m.payload.stage === 'intro');
  check(introMsgs.length > 0, 'INTRO-1', `ターンオーバー発表の表示データを受信（${introMsgs.length}件、${steps}段）`);
  check(!/\d{2,3}点/.test(await displayText()), 'INTRO-2', '発表中の表示画面に点数が出ない');
  await click('[data-i=end]');

  // ---------- 2R 第1組（手動操作 + Undo） ----------
  const seatIds = await c.$$eval('[data-act=ans][data-ev=correct]', (bs) => bs.map((x) => x.dataset.id));
  await shot('2R_1組_開始');
  await click(`[data-act=ans][data-ev=correct][data-id="${seatIds[6]}"]`); // 0○の人 → 1○ 連答権
  await shot('2R_1組_正解_連答権', 900);
  await click(`[data-act=ans][data-ev=correct][data-id="${seatIds[6]}"]`); // 連答 +2
  await shot('2R_1組_連答+2', 900);
  await click(`[data-act=ans][data-ev=wrong][data-id="${seatIds[7]}"]`);
  await shot('2R_1組_誤答', 900);
  const beforeUndo = (await msgs()).length;
  await click('[data-act=undo]');
  await sleep(400);
  const afterUndo = (await msgs()).slice(beforeUndo);
  check(afterUndo.length > 0 && afterUndo.every((m) => m.cues.length === 0), 'UNDO-1', `1手戻すの送信は演出なし（${afterUndo.length}件）`);
  const u = afterUndo[afterUndo.length - 1].payload.r2.seats[7];
  check(u.x === 0, 'UNDO-2', `1手戻す後の表示が戻る（席8 x=${u.x}）`);
  await shot('2R_1組_1手戻す後', 300);
  // 1組を最後まで
  await runUnit();
  await shot('2R_1組_終了', 1500);
  p = await lastPayload();
  check(p.r2.phase === 'done' && p.r2.winCount === 6, '2R-3', `第1組 終了・6人勝ち抜け（${p.r2.phase}, ${p.r2.winCount}）`);
  await checkResult('RES-2R', 6, p.r2.seats.length);
  await finalizeUnit();
  const r2Final = [p.r2];

  // 組切替で旧勝者の演出が出ない（反2）
  const mBefore = (await msgs()).length;
  await click('[data-act=group][data-g="1"]');
  await shot('2R_2組_切替直後', 150);
  await shot('2R_2組_切替1秒後', 1000);
  const sw = (await msgs()).slice(mBefore);
  check(sw.every((m) => m.cues.every((cu) => cu.group === m.payload.r2?.groupIndex)), 'HAN2-1', '組切替後に旧組の cue が送られていない');
  check(sw.every((m) => m.cues.length === 0), 'HAN2-2', `組切替の送信は演出なし（${sw.length}件）`);
  const flash = await d.evaluate(() => { const f = document.getElementById('flash'); return f ? f.innerText.trim() : ''; });
  check(!/抜け|勝ち抜け|終了/.test(flash), 'HAN2-3', `切替後の帯に旧組の勝ち抜け・終了が出ない（"${flash}"）`);

  // 2組: 任意サドンデス（本戦中に対象を選んで開始）
  const sdBoxes = c.locator('input.sdp');
  if (await sdBoxes.count() >= 2) {
    await c.locator('details:has(input.sdp) summary').click();
    await sdBoxes.nth(0).check(); await sdBoxes.nth(1).check();
    await click('[data-act=sd-custom]');
    await shot('2R_2組_任意SD', 900);
    p = await lastPayload();
    check(p.r2.phase === 'sd' && p.r2.sdPlayers.length === 2 && typeof p.r2.sdRemaining === 'number', 'SD-1', `任意SD開始: phase=${p.r2.phase}, 対象${p.r2.sdPlayers.length}人, 残り${p.r2.sdRemaining}問`);
    await click('[data-act=undo]');
    p = await lastPayload();
    check(p.r2.phase === 'main', 'SD-2', `任意SD開始は1手戻すで取り消せる（phase=${p.r2.phase}）`);
  } else note('SD-1', '任意SDの対象チェックボックスが見つからない');

  // 2〜5組（3組の途中でオフライン再読込）
  for (let g = 1; g < 5; g++) {
    await click(`[data-act=group][data-g="${g}"]`);
    if (g === 2) {
      await click('[data-act=rh-step]'); await click('[data-act=rh-step]');
      const sw1 = await c.evaluate(async () => { const r = await navigator.serviceWorker?.ready; return !!r?.active; }).catch(() => false);
      const before = (await lastPayload()).r2;
      await ctx.setOffline(true);
      await c.reload(); await d.reload();
      await sleep(1200);
      const ctrlOk = await has('[data-act=group]');
      const after = await lastPayload();
      check(sw1 && ctrlOk && after && after.stage === 'r2' && after.r2.questionCount === before.questionCount, 'OFF-1',
        `オフラインで両画面を再読込して続行（SW=${sw1}, 操作画面=${ctrlOk}, 表示=${after?.stage}, 問題数 ${before.questionCount}→${after?.r2?.questionCount}）`);
      await shot('2R_3組_オフライン再読込後', 300);
      await click('[data-act=rh-step]');
      p = await lastPayload();
      check(p.r2.questionCount > before.questionCount || p.r2.seats.some((s, i) => s.o !== before.seats[i].o || s.x !== before.seats[i].x), 'OFF-2', 'オフライン再読込後も入力が反映される');
      await ctx.setOffline(false);
    }
    await runUnit();
    p = await lastPayload();
    r2Final.push(p.r2);
    check(p.r2.phase === 'done' && p.r2.groupIndex === g, `2R-${g + 1}組`, `第${g + 1}組 終了（表示中の組=${p.r2.groupIndex + 1}, phase=${p.r2.phase}, 勝ち抜け${p.r2.winCount}, 問題数${p.r2.questionCount}）`);
    await finalizeUnit();
  }

  // ---------- 3R コース選択（ルーレット → 希望者 → 確定。定員超過は 2R抜け順→1R順位、最後のコースは残り全員） ----------
  await click('[data-tab=r3]');
  await shot('3R_コース選択_開始');
  const winners = r2Final.flatMap((g) => g.seats.filter((s) => s.status === 'win').map((s) => ({ n: s.displayName, w: s.winOrder, r: rankOf.get(s.displayName) })));
  const expectedOrder = winners.sort((a, b) => a.w - b.w || a.r - b.r).map((x) => x.n);
  // 操作画面の希望者ボタン（並び = 優先順位）
  const wishList = async () => c.$$eval('[data-act=course-wish]', (bs) => bs.map((x) => ({ id: x.dataset.id, n: x.childNodes[0].textContent.trim(), on: x.classList.contains('on'), cut: x.classList.contains('cut') })));
  const wish = async (name) => { const w = (await wishList()).find((x) => x.n === name); await click(`[data-act=course-wish][data-id="${w.id}"]`); };
  const memOf = (q, id) => q.course.courses.find((k) => k.id === id).members.map((m) => m.displayName);
  const roll = async (tag) => {
    const nBefore = allMsgs.length;
    await click('[data-act=roulette-random]');
    await sleep(250);
    const spinEl = await d.locator('.spin').count();
    await shot(`3R_ルーレット_${tag}`, 900);
    const q = await lastPayload();
    const cue = allMsgs.slice(nBefore).flatMap((m) => m.cues).find((cu) => cu.kind === 'roulette');
    return { q, cur: q.course.current, cue, spinEl };
  };
  const w0 = await wishList();
  check(w0.length === 0 && (await has('[data-act=roulette-random]')) && !(await has('[data-act=make-3r]')), '3R-0', 'コース選択の初期状態: ルーレット待ち（希望者ボタン・3R開始ボタンなし）');
  // 1回目: 12人が希望（定員10を超過）
  const R1 = await roll('1回目');
  check(['A', 'B', 'C'].includes(R1.cur) && R1.cue && R1.cue.courseIndex === ['A', 'B', 'C'].indexOf(R1.cur) && R1.spinEl > 0, '3R-1',
    `ルーレット: ${R1.cur}コースが出る。表示画面にルーレット演出（cue courseIndex=${R1.cue?.courseIndex}, .spin=${R1.spinEl}）`);
  check(((t) => t.includes(`${R1.cur}コース`) && t.includes('希望者を確認中'))(await displayText()), '3R-2', '表示画面に「○コース 希望者を確認中」');
  const w1 = await wishList();
  check(JSON.stringify(w1.map((x) => x.n)) === JSON.stringify(expectedOrder), '3R-3', `希望者ボタンの並び = 2R抜け順→1R順位（${w1.length}人一致: ${JSON.stringify(w1.map((x) => x.n)) === JSON.stringify(expectedOrder)}）`);
  if (JSON.stringify(w1.map((x) => x.n)) !== JSON.stringify(expectedOrder)) fs.writeFileSync(path.join(OUT, 'course_order.json'), JSON.stringify({ observed: w1.map((x) => x.n), expectedOrder }, null, 0));
  const pick1 = [29, 0, 15, 3, 27, 8, 1, 20, 11, 5, 25, 2]; // 優先順位の添字。押す順はばらばら
  for (const k of pick1) await wish(expectedOrder[k]);
  const w1b = await wishList();
  const cut1 = w1b.filter((x) => x.cut).map((x) => x.n);
  check(w1b.filter((x) => x.on).length === 12 && JSON.stringify(cut1) === JSON.stringify([expectedOrder[27], expectedOrder[29]]), '3R-4',
    `希望12人のうち優先順位の下位2人に「定員外」（${cut1.join('・')}）`);
  {
    const q = await lastPayload(); const dt = await displayText();
    const leak = pick1.map((k) => expectedOrder[k]).filter((n) => dt.includes(n));
    check(!JSON.stringify(q.course).includes('wish') && leak.length === 0 && memOf(q, R1.cur).length === 0, '3R-5', `確定前は希望者の名前を表示データ・表示画面に出さない（表示に出た名前 ${leak.length}件）`);
  }
  await shot('3R_希望受付中', 300);
  await click('[data-act=course-confirm]');
  let q = await lastPayload();
  const exp1 = [...pick1].sort((x, y) => x - y).slice(0, 10).map((k) => expectedOrder[k]);
  check(JSON.stringify(memOf(q, R1.cur)) === JSON.stringify(exp1), '3R-6', `定員超過: 優先順位の上位10人が ${R1.cur}コースに入る（一致: ${JSON.stringify(memOf(q, R1.cur)) === JSON.stringify(exp1)}）`);
  check(q.course.courses.every((k) => k.members.every((m) => Object.keys(m).join() === 'displayName')), '3R-7', 'コース確定メンバーの表示データは表示名のみ');
  {
    const dt = await displayText();
    check(exp1.every((n) => dt.includes(n)), '3R-8', `表示画面に ${R1.cur}コースの確定メンバー10人の表示名が出る`);
  }
  await shot('3R_1コース確定', 600);
  check(await c.locator(`[data-act=roulette][data-ci="${['A', 'B', 'C'].indexOf(R1.cur)}"]`).isDisabled(), '3R-9', `確定した ${R1.cur}コースは「${R1.cur}で止める」が押せない`);
  // 2回目: 定員ちょうど。まず9人で確定 → 最後のコースが11人（超過警告）→ 1手戻す → 10人目を足して確定
  const R2 = await roll('2回目');
  check(R2.cur && R2.cur !== R1.cur, '3R-10', `2回目のルーレットは未確定コースだけ（${R1.cur} → ${R2.cur}）`);
  const pick2 = [29, 27, 4, 6, 7, 9, 10, 12, 13];
  for (const k of pick2) await wish(expectedOrder[k]);
  check(/残りのコースに未割当の全員が自動で入ります/.test(await c.locator('main').innerText()), '3R-11', '2つ目のコースでは「確定すると残り全員が最後のコースに入る」案内が出る');
  await click('[data-act=course-confirm]');
  q = await lastPayload();
  const last = ['A', 'B', 'C'].find((x) => x !== R1.cur && x !== R2.cur);
  const ctrlTxt = await c.locator('main').innerText();
  const dtOver = await displayText();
  check(q.course.done && q.course.overflow === last && memOf(q, last).length === 11 && /定員 10 人を超えています/.test(ctrlTxt) && /定員超過/.test(dtOver), '3R-12',
    `9人で確定すると最後の${last}コースに残り11人が自動で入り、超過警告（操作画面・表示画面とも）`);
  await shot('3R_定員超過の警告', 600);
  await click('[data-act=course-undo]');
  q = await lastPayload();
  const w2 = await wishList();
  check(q.course.current === R2.cur && !q.course.done && w2.filter((x) => x.on).length === 9, '3R-13', `1手戻すで ${R2.cur}コースの希望受付（9人選択済み）に戻る`);
  await wish(expectedOrder[14]);
  await click('[data-act=course-confirm]');
  q = await lastPayload();
  const exp2 = [...pick2, 14].sort((x, y) => x - y).map((k) => expectedOrder[k]);
  const used = new Set([...exp1, ...exp2]);
  const exp3 = expectedOrder.filter((n) => !used.has(n));
  check(JSON.stringify(memOf(q, R2.cur)) === JSON.stringify(exp2), '3R-14', `定員内（10人ちょうど）: 希望者全員が ${R2.cur}コースに入る（前回の定員外2人を含む）`);
  check(q.course.done && !q.course.overflow && JSON.stringify(memOf(q, last)) === JSON.stringify(exp3) && q.course.chosenCount === 30, '3R-15',
    `最後の${last}コースは残り${exp3.length}人が自動で入り、超過なし・全30人決定`);
  check(await has('[data-act=make-3r]') && !(await has('[data-act=roulette-random]')), '3R-16', '全員決定で「3Rを開始」ボタンが出て、ルーレットは出ない');
  {
    const dt = await displayText();
    check(expectedOrder.every((n) => dt.includes(n)) && dt.includes('全員のコースが決まりました'), '3R-17', '表示画面に全30人の表示名と「全員のコースが決定」');
  }
  await shot('3R_コース選択_完了', 1500);

  // バックアップJSON → 別コンテキストで復元して続行
  const [dl] = await Promise.all([c.waitForEvent('download'), click('[data-act=bk-export]')]);
  const bkPath = path.join(OUT, '..', '.tmp_backup.json');
  await dl.saveAs(bkPath);
  {
    const ctx2 = await mkCtx(false);
    const c2 = await ctx2.newPage();
    c2.on('dialog', (x) => x.accept());
    const e2 = []; c2.on('pageerror', (e) => e2.push(e.message));
    await c2.goto(`${BASE}/control.html`);
    await c2.setInputFiles('#bkfile', bkPath);
    await sleep(500);
    await c2.click('[data-tab=r3]').catch(() => {});
    const ok3r = await c2.locator('[data-act=make-3r]').count();
    if (ok3r) await c2.click('[data-act=make-3r]');
    await sleep(200);
    const units = await c2.locator('[data-act=unit-sel]').count();
    if (units) { await c2.click('[data-act=rh-step]'); }
    const qOf = async () => Number(await c2.locator('.qno .num').first().innerText());
    const aNow = await qOf();
    await c2.click('[data-act=unit-sel] >> nth=1'); // A が終わる前に B を選ぶ
    const bStart = await qOf();
    const bBanner = await c2.locator('.banner').first().innerText().catch(() => '');
    const bBtns = await c2.locator('.pb:not([disabled])').count();
    for (let i = 0; i < 3; i++) await c2.click('[data-act=rh-step]');
    const bNow = await qOf();
    await c2.click('[data-act=unit-sel] >> nth=0');
    const aAfter = await qOf();
    note('QNO-ORD', `3R: A を1手進めた後（A は Q.${aNow}）、A の終了前に B を選ぶと B は Q.${bStart}、「1手進める」3回後も Q.${bNow}。A に戻ると Q.${aAfter}`);
    check(/前の「Aコース」が終わってから入力できます/.test(bBanner) && bBtns === 0 && bNow === bStart && aAfter === aNow, 'QNO-4',
      `前のコースが終わるまで次のコースは入力できない（通し問題番号の重複防止。帯「${bBanner.slice(0, 30)}…」、押せるボタン ${bBtns}）`);
    check(ok3r === 1 && units === 3 && e2.length === 0, 'BK-1', `バックアップを別コンテキストに読み込み、3R作成・1手進行できる（3R開始ボタン=${ok3r}, ユニット=${units}, エラー=${e2.length}）`);
    await ctx2.close();
    fs.rmSync(bkPath, { force: true });
  }

  // ---------- 3R A/B/C ----------
  await click('[data-act=make-3r]');
  const r3Final = [];
  for (let k = 0; k < 3; k++) {
    await click('[data-act=unit-sel]', k);
    const kind = (await lastPayload()).round.kind;
    await shot(`3R_${kind}_開始`);
    if (kind === '3R-C') {
      check(/封筒が未登録/.test(await c.locator('main').innerText()), '3R-C-0', '封筒CSV未読込のまま3R-Cを作ると警告が出る');
      const csv = 'no,initial\n' + Array.from({ length: 50 }, (_, i) => `${901 + i},語${i + 1}`).join('\n');
      await c.setInputFiles('#envcsv', { name: 'env.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await sleep(300);
      await click('[data-act=env]:not([disabled])');
      await shot('3R-C_封筒選択', 900);
    }
    await ans('correct', 0); await ans('correct', 0);
    await shot(`3R_${kind}_2問後`, 900);
    await ans('wrong', 1);
    await shot(`3R_${kind}_誤答`, 900);
    await runUnit();
    p = await lastPayload();
    r3Final.push(p.round);
    await shot(`3R_${kind}_終了`, 1500);
    check(p.round.phase === 'done' && p.round.winCount === 4, `3R-${kind}`, `${kind} 終了・4人勝ち抜け（${p.round.winCount}）`);
    await checkResult(`RES-${kind}`, 4, p.round.seats.length);
    await finalizeUnit();
  }

  // ---------- ExR ----------
  await click('[data-tab=exr]');
  await click('[data-act=rh-exr1]');
  await shot('ExR1_入力後');
  await click('[data-act=exr1-finalize]');
  p = await lastPayload();
  await shot('ExR1_確定');
  check(p.stage === 'exr1' && p.exr1.advancers.length === 12, 'EXR-1', `ExR p1 は常に上位12人（${p.exr1?.advancers.length}人）`);
  await click('[data-act=make-exr2]');
  await shot('ExR2_開始');
  await runUnit();
  p = await lastPayload();
  const exr2 = p.round;
  await shot('ExR2_終了', 1500);
  check(p.round.phase === 'done' && p.round.winCount === 2, 'EXR-2', `ExR p2 2人復活（${p.round.winCount}）`);
  await checkResult('RES-ExR2', 2, p.round.seats.length);
  await finalizeUnit();

  // ---------- SF（奇偶の組分け・タイマー・タイムアップ・最後の1問） ----------
  await click('[data-tab=sf]');
  await click('[data-act=make-sf]');
  const w3 = r3Final.flatMap((u) => u.seats.filter((s) => s.status === 'win').map((s) => ({ n: s.displayName, w: s.winOrder, r: rankOf.get(s.displayName) })))
    .sort((a, b) => a.w - b.w || a.r - b.r).map((x) => x.n);
  const wE = exr2.seats.filter((s) => s.status === 'win').sort((a, b) => a.winOrder - b.winOrder).map((s) => s.displayName);
  const numbered = [...w3, ...wE];
  const sfGroups = [];
  for (let k = 0; k < 2; k++) { await click('[data-act=unit-sel]', k); sfGroups.push((await lastPayload()).round.seats.map((s) => s.displayName)); }
  const expOdd = numbered.filter((_, i) => i % 2 === 0), expEven = numbered.filter((_, i) => i % 2 === 1);
  check(JSON.stringify([...sfGroups[0]].sort()) === JSON.stringify([...expOdd].sort()) && JSON.stringify([...sfGroups[1]].sort()) === JSON.stringify([...expEven].sort()),
    'SF-1', `SF組分け = 3R抜け順→1R順位→ExR の 1〜14番の奇偶（1組 ${sfGroups[0].length}人, 2組 ${sfGroups[1].length}人）`);
  await click('[data-act=unit-sel]', 0);
  await shot('SF_1組_開始前');
  await click('[data-act=timer][data-t=start]');
  await sleep(1500);
  await ans('correct', 0); await ans('wrong', 1);
  await shot('SF_1組_進行中', 600);
  await c.locator('details.trouble summary').first().click();
  await click('[data-act=timer][data-t=pause]');
  const t1 = await d.evaluate(() => document.body.innerText.match(/\d:\d\d/)?.[0]);
  await sleep(2200);
  const t2 = await d.evaluate(() => document.body.innerText.match(/\d:\d\d/)?.[0]);
  await shot('SF_1組_一時停止', 0);
  check(t1 && t1 === t2, 'SF-2', `一時停止中は表示画面のタイマーが止まる（${t1} → ${t2}）`);
  await click('[data-act=timer][data-t=resume]');
  await sleep(1200);
  const t3 = await d.evaluate(() => document.body.innerText.match(/\d:\d\d/)?.[0]);
  check(t3 !== t2, 'SF-3', `再開で進む（${t2} → ${t3}）`);
  if (!(await c.locator('details.trouble[open]').count())) await c.locator('details.trouble summary').first().click();
  await click('[data-act=timer][data-t=timeup]');
  await shot('SF_1組_タイムアップ', 1200);
  p = await lastPayload();
  check(p.round.timer.timeUp && !p.round.timer.inputClosed, 'SF-4', 'タイムアップ後は最後の1問モード（入力可）');
  await ans('wrong', 2); // 最後の1問を誤答で終える（wrongEndsQuestion=true）
  p = await lastPayload();
  check(p.round.timer.inputClosed && !(await has('.pb:not([disabled])')), 'SF-5', '最後の1問が終わると入力が止まる（誤答で終了）');
  await shot('SF_1組_最後の1問後', 600);
  await click('[data-act=abort]');
  for (let i = 0; i < 8 && !(await has('[data-act=finalize]')); i++) {
    if (await has('[data-act=sd-start]')) { await click('[data-act=sd-start]'); await shot('SF_1組_SD', 900); }
    else if (await has('.pb.o:not([disabled])')) await ans('correct', 0);
  }
  await shot('SF_1組_判定', 1500);
  check(await has('[data-act=finalize]'), 'SF-6', 'SF 第1組 判定確定 → 確定可能');
  p = await lastPayload();
  // 準決勝は「結果発表」を押すまで得点も結果画面も出ない。下位から順の発表と強調が終わると結果画面になる（約30秒）
  check((await d.locator('.resv.on').count()) === 0, 'SF-7', '結果発表の前はセット結果画面を出さない');
  await click('[data-act=sf-reveal]');
  for (let i = 0; i < 450 && !(await d.locator('.resv.on .rv-row').count()); i++) await sleep(100);
  await checkResult('RES-SF', 2, p.round.seats.length);
  await finalizeUnit();
  await click('[data-act=unit-sel]', 1);
  await click('[data-act=timer][data-t=start]');
  await runUnit();
  await finalizeUnit();

  // ---------- F ----------
  await click('[data-tab=f]');
  await click('[data-act=make-f]');
  await shot('F_開始');
  await ans('wrong', 0);
  await shot('F_誤答_休み', 900);
  p = await lastPayload();
  check(p.round.seats[0].rest === 2 && (await c.locator('[data-act=ans]').nth(0).isDisabled()), 'F-1', `×で2問休み・休み中は押せない（rest=${p.round.seats[0].rest}）`);
  await ans('correct', 0); await click('[data-act=through]');
  p = await lastPayload();
  check(p.round.seats[0].rest === 0, 'F-2', `2問で休みが明ける（rest=${p.round.seats[0].rest}）`);
  await runUnit();
  await shot('F_優勝', 2500);
  p = await lastPayload();
  check(p.round.phase === 'done' && p.round.winCount === 1, 'F-3', `優勝者が決まる（勝ち抜け${p.round.winCount}）`);
  await shot('F_優勝演出_自動再生後', 6000);
  const champPanel = await c.locator('#champ-panel:not([hidden])').count();
  const steps2 = [];
  for (const nm of ['準優勝以下', '出航']) { // ボタンを押さなくても時間で進む
    const want = steps2.length + 1;
    for (let i = 0; i < 80 && (await lastPayload()).round.champStep < want; i++) await sleep(250);
    steps2.push((await lastPayload()).round.champStep);
    await shot(`F_優勝演出_${nm}`, 4000);
  }
  check(champPanel === 1 && steps2.join() === '1,2', 'F-4', `優勝演出が自動で 準優勝以下→出航 に進む（champStep ${steps2.join('→')}）`);
  await c.locator('#champ-panel [data-c=replay]').click(); await sleep(500);
  const replayed = (await lastPayload()).round.champStep;
  await c.locator('#champ-panel [data-c=skip]').click(); await sleep(500);
  check(replayed === 0 && (await lastPayload()).round.champStep === 2, 'F-5', '「最初から再生」「最終画面へ」が使える');
  await finalizeUnit();
  await shot('F_確定後', 800);

  // ---------- 全体チェック ----------
  const all = await msgs();
  const json = JSON.stringify(all);
  check(FORBIDDEN.every((re) => !re.test(json)), 'PRIV-1', `表示画面への送信データに本名・ふりがな・連絡先が無い（${all.length}件）`);
  const affInPayload = /"affiliation":"[^"]+"/.test(json);
  const txt = await displayText();
  note('PRIV-2', `送信データに所属(affiliation)が含まれる: ${affInPayload}`);
  // 表示DOMに所属が出たか: 全スクショ時点では見られないので、各段の受信後に記録した表示テキストで確認
  check(!AFF.some((a) => txt.includes(a)) && privHits.length === 0, 'PRIV-3', `全スクショ時点の表示テキストに本名・ふりがな・連絡先・所属が出ない（${shotNo}枚, 該当 ${privHits.join(' / ') || 'なし'}）`);
  // cue の組ずれ（全送信）
  const grpOf = (pl) => pl.stage === 'r2' ? pl.r2.groupIndex : pl.stage === 'intro' ? pl.intro.groupIndex : pl.stage === 'round' ? pl.round.unitIndex : pl.stage === 'course' ? 0 : null;
  const bad = all.filter((m) => m.cues.some((cu) => cu.group !== grpOf(m.payload)));
  check(bad.length === 0, 'CUE-1', `cue の group が表示中の組と一致（不一致 ${bad.length}件）`);
  const ids = all.flatMap((m) => m.cues.map((cu) => cu.id));
  const dup = ids.length - new Set(ids).size;
  note('CUE-2', `cue 総数 ${ids.length}、同一IDの再送 ${dup}件（表示側 CueGate が再生済みとして無視する）`);
  // 通し問題番号: ユニットごとの最初と最後
  const seq = [];
  for (const m of all) {
    const pl = m.payload;
    const r = pl.stage === 'r2' ? pl.r2 : pl.stage === 'round' ? pl.round : null;
    if (!r) continue;
    const k = pl.stage === 'r2' ? `r2:${pl.r2.groupIndex}` : pl.round.unitKey;
    let e = seq.find((x) => x.k === k);
    if (!e) { e = { k, start: null, end: null, qc: 0 }; seq.push(e); }
    if (r.questionCount === 0 && r.phase === 'main' && !(r.sdPlayers || []).length) e.start = r.questionNo;
    e.end = r.questionNo; e.qc = r.questionCount;
  }
  fs.writeFileSync(path.join(OUT, 'qno.json'), JSON.stringify(seq, null, 1));
  note('QNO-1', `ユニット別 通し問題番号（開始→終了後の次番号, 問題数）: ${seq.map((e) => `${e.k} ${e.start}→${e.end}(${e.qc})`).join(', ')}`);
  check(seq[0].start === 101, 'QNO-2', `2R 最初の組は Q.101 から（${seq[0].k}: ${seq[0].start}）`);
  // 3R はコースごとに固定の番号（3R-A=701〜, 3R-B=801〜, 3R-C=封筒）。通し番号は 3R を飛ばして続く
  const running = seq.filter((e) => !e.k.startsWith('3R'));
  const gaps = running.slice(1).filter((e, i) => e.start !== running[i].end);
  check(gaps.length === 0, 'QNO-3', `通し番号のユニットの切れ目で番号が連続（不連続 ${gaps.map((e) => e.k).join(',') || 'なし'}）`);
  const fixed = seq.filter((e) => e.k === '3R-A' || e.k === '3R-B').every((e) => e.start === (e.k === '3R-A' ? 701 : 801));
  check(fixed, 'QNO-5', '3R-A は Q.701、3R-B は Q.801 から');
  check(errs.length === 0, 'ERR-1', `ページエラー・コンソールエラーなし ${errs.slice(0, 5).join(' | ')}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  await b.close();
})().catch((e) => { console.error(e); process.exitCode = 2; });
