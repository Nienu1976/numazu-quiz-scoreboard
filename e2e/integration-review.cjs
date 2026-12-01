// 統合検証（qa-reviewer）: 操作画面＋表示画面を同じブラウザで開き、リハーサルモードで 1R→F を通す。
// 使い方: ビルド済み app/ を配信した状態で
//   (cd app && python3 -m http.server 4173 --bind 127.0.0.1) &
//   NODE_PATH=$(npm root -g) node e2e/integration-review.cjs [http://127.0.0.1:4173] [スクショ保存先]
// 結果: 標準出力に OK/NG、保存先に表示画面のスクショ(jpg)と results.json。NG があると exit code 1。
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
  c.setDefaultTimeout(8000); d.setDefaultTimeout(8000);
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
  const ans = (ev, i = 0) => click(`[data-act=ans][data-ev=${ev}]:not([disabled])`, i);
  const finalizeUnit = async () => { await click('[data-act=finalize]'); };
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
  await click('[data-act=rh-scores]');
  await shot('1R_集計中');
  await click('[data-act=r1-finalize]');
  await click('[data-tab=r2]');
  const f1r = await shot('1R_結果');
  let p = await lastPayload();
  check(p.stage === 'r1' && p.r1.finalized && p.r1.rows.length === 60, '1R-1', `1R 確定後の表示データ（${p.stage}, ${p.r1?.rows.length}行）`);
  check(p.r1.rows.every((r) => !('score' in r)), '1R-2', '1R の表示データに点数が含まれない');
  const rankOf = new Map(p.r1.rows.map((r) => [r.displayName, r.rank]));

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

  // ---------- 3R コース選択（抜け順 → 1R順位） ----------
  await click('[data-tab=r3]');
  await shot('3R_コース選択_開始');
  const winners = r2Final.flatMap((g) => g.seats.filter((s) => s.status === 'win').map((s) => ({ n: s.displayName, w: s.winOrder, r: rankOf.get(s.displayName) })));
  const expectedOrder = winners.sort((a, b) => a.w - b.w || a.r - b.r).map((x) => x.n);
  const observed = [];
  await click('[data-act=roulette]');
  await shot('3R_ルーレット', 1500);
  for (let i = 0; i < 30 && (await has('[data-act=course-pick]:not([disabled])')); i++) {
    const q = await lastPayload();
    if (q.stage === 'course' && q.course.nextChooser) observed.push(q.course.nextChooser.displayName);
    const open = await c.locator('[data-act=course-pick]:not([disabled])').count();
    await click('[data-act=course-pick]:not([disabled])', i % open);
    if (i === 4) await shot('3R_コース選択_途中', 400);
  }
  if (JSON.stringify(observed) !== JSON.stringify(expectedOrder)) fs.writeFileSync(path.join(OUT, 'course_order.json'), JSON.stringify({ observed, expectedOrder, winners: r2Final.map((g) => g.seats.map((x) => [x.displayName, x.status, x.winOrder])) }, null, 0));
  check(JSON.stringify(observed) === JSON.stringify(expectedOrder), '3R-1', `コース選択順 = 2R抜け順→1R順位（${observed.length}人一致: ${JSON.stringify(observed) === JSON.stringify(expectedOrder)}）`);
  await shot('3R_コース選択_完了');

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
    await c2.click('[data-act=unit-sel] >> nth=1'); // B コースを先に始める
    const bStart = await qOf();
    for (let i = 0; i < 3; i++) await c2.click('[data-act=rh-step]');
    const bNow = await qOf();
    await c2.click('[data-act=unit-sel] >> nth=0');
    const aNow = await qOf();
    await c2.click('[data-act=unit-sel] >> nth=1');
    const bAfter = await qOf();
    note('QNO-ORD', `3R を作成順と違う順に進めた場合: A は1手進行済み（Q.${aNow} を表示）、B を先に3手進めると B は Q.${bStart} から始まり現在 Q.${bNow}。A に戻ると A は Q.${aNow}、B は再表示で Q.${bAfter}`);
    check(!(aNow <= bNow && aNow >= bStart), 'QNO-4', `別コースを先に進めても通し問題番号が重複しない（A=Q.${aNow}, B=Q.${bStart}〜${bNow}）`);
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
      const csv = 'no,initial\n' + Array.from({ length: 40 }, (_, i) => `${i + 1},語${i + 1}`).join('\n');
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
  const gaps = seq.slice(1).filter((e, i) => e.start !== seq[i].end);
  check(gaps.length === 0, 'QNO-3', `ユニットの切れ目で番号が連続（不連続 ${gaps.map((e) => e.k).join(',') || 'なし'}）`);
  check(errs.length === 0, 'ERR-1', `ページエラー・コンソールエラーなし ${errs.slice(0, 5).join(' | ')}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  await b.close();
})().catch((e) => { console.error(e); process.exitCode = 2; });
