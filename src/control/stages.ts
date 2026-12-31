// 2R以降の各ラウンド画面（HTML文字列）と、その操作ハンドラ。main.ts の共通部分とは独立させてある。
import {
  canAnswer, canFinalize, currentQuestionNo, needsEnvelope, dispatchScore, exr1Result, openCourses, rank1R, remainingMs, replayTimer, selectorOf, undo, unassigned,
  type RoundState,
} from '../engine';
import type { DisplayCue } from '../shared/protocol';
import { newCueId } from '../shared/cues';
import {
  COURSES, COURSE_NAME, courseDispatch, courseDone, courseRoll, courseState, courseUndo, create3R, createExr2, createF, createSF,
  exr1Advancers, exr1Init, exr1State, stageReady, uncreate,
} from './flow';
import { sfCanReveal } from './payload';
import { fullName,
  blockerOf, calcUnits, canUnfinalizeUnit, moveUnit, r1State, swapUnitSeats, uDispatch, uTimer, uUndo, uUnfinalize,
  type AppData, type Stage, type Tab,
} from './store';
import { parseCsv } from './csv';
import { parseEnvelopesCsv } from './flow';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const PLATE_CLS = { red: 'r', blue: 'b', yellow: 'y', green: 'g' } as const;
const RULE_TEXT: Record<string, string> = {
  '2R': '連答つき5○2×（○5で勝ち抜け・×2で失格・連答権中の正解は2○）',
  '3R-A': '7up-down（○+1・×で0に戻る・7点で勝ち抜け・2×失格）',
  '3R-B': '7by7（○で正解P+1・×で誤答P−1・得点=正解P×誤答P・誤答P3で失格）',
  '3R-C': 'Initial7（封筒を選んで出題・7○で勝ち抜け・3×失格）',
  ExR2: '4○1×（4○で復活・1×で失格）',
  SF: '7分間タイムレース（○+1・×−1・7分で上位2人）',
  F: '10○2休（○+1・×で2問休み・10○で優勝）',
};
const STAGE_NAME: Record<Stage, string> = { r2: '2R', r3: '3R', exr: 'ExR', sf: 'SF', f: 'F' };
export const TAB_STAGE: Partial<Record<Tab, Stage>> = { r2: 'r2', r3: 'r3', exr: 'exr', sf: 'sf', f: 'f' };

const nameOf = (d: AppData, id: string) => d.players.find((p) => p.id === id);
const label = (d: AppData, id: string) => { const p = nameOf(d, id); return p ? fullName(p) : id; };
const fmtMs = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

export const selectedKey = (d: AppData, stage: Stage): string | undefined => {
  const us = calcUnits(d).filter((u) => u.ref.stage === stage);
  const want = d.ui.unit?.[stage];
  return (us.find((u) => u.ref.key === want) ?? us[0])?.ref.key;
};

export function unitTabs(d: AppData, stage: Stage): string {
  const us = calcUnits(d).filter((u) => u.ref.stage === stage);
  if (us.length < 2) return '';
  const sel = selectedKey(d, stage);
  return `<div class="gtabs">${us.map((u) => `<button data-act="unit-sel" data-stage="${stage}" data-u="${u.ref.key}" aria-selected="${u.ref.key === sel}">${esc(u.ref.label)}${u.state.finalized ? ' ✓' : ''}</button>`).join('')}</div>`;
}

/** いま読む問題の番号。3R-C は封筒の番号を出し、未選択なら選ぶよう促す */
function qnoText(s: RoundState): string {
  if (needsEnvelope(s)) return '<span class="qno">封筒を選択</span><span class="note">封筒を選ぶと判定できます</span>';
  const no = currentQuestionNo(s);
  return `<span class="qno">Q.<b class="num">${no || '—'}</b></span>`;
}

/** ○/×を押すと何が起きるか（運営が判定を先読みできるよう、ボタン内に小さく出す） */
function hintO(s: RoundState, x: RoundState['seats'][number]): string {
  if (s.phase === 'sd') return '勝ち';
  switch (s.kind) {
    case '2R': return s.holder === x.playerId ? '連答 +2' : x.o + 1 >= 5 ? '勝ち抜け' : '+1';
    case '3R-A': return x.score + 1 >= 7 ? '勝ち抜け' : '+1';
    case '3R-B': return `正${x.c + 1} 得点${(x.c + 1) * x.w}`;
    case 'ExR2': return x.o + 1 >= 4 ? '復活' : '+1';
    case 'SF': return '+1点';
    case 'F': return x.o + 1 >= 10 ? '優勝' : '+1';
    default: return x.o + 1 >= 7 ? '勝ち抜け' : '+1';
  }
}
function hintX(s: RoundState, x: RoundState['seats'][number]): string {
  if (s.phase === 'sd') return '脱落';
  switch (s.kind) {
    case '2R': return x.x + 1 >= 2 ? '失格' : '×+1';
    case '3R-A': return x.x + 1 >= 2 ? '失格' : '0に戻る';
    case '3R-B': return x.w - 1 <= 3 ? '失格' : `誤${x.w - 1}`;
    case 'ExR2': return '失格';
    case 'SF': return '−1点';
    case 'F': return '2問休み';
    default: return x.x + 1 >= 3 ? '失格' : '×+1';
  }
}

function statText(s: RoundState, x: RoundState['seats'][number]): string {
  switch (s.kind) {
    case '3R-A': return `${x.score}点 ${x.x}×`;
    case '3R-B': return `正${x.c}×誤${x.w}=${x.c * x.w}`;
    case 'SF': return `${x.score}点`;
    default: return `${x.o}○ ${x.x}×`;
  }
}

/** 名前/○/×の3行（席順固定・1クリック確定・1手戻す）。2R〜F共通 */
/** セット終了後の表示画面の操作（結果画面を閉じる／出す、次の組へ）。決勝は優勝演出があるので出さない */
function resultRow(d: AppData, key: string): string {
  const units = calcUnits(d);
  const me = units.find((u) => u.ref.key === key);
  if (!me || me.state.kind === 'F') return '';
  const same = units.filter((u) => u.ref.stage === me.ref.stage);
  const next = same[same.findIndex((u) => u.ref.key === key) + 1];
  const closed = d.ui.resultClosed === key;
  const hidden = me.state.kind === 'SF' && !d.ui.sfRevealed?.includes(key); // 発表前は表示画面に結果を出さない
  return `<div class="row" data-result-row><span>表示画面: <b>${hidden ? '盤面（得点は伏せ札。「結果発表」で開きます）' : closed ? '盤面' : 'セット結果'}</b></span>
    ${hidden ? '' : `<button class="btn navy" data-act="result-toggle" data-u="${esc(key)}">${closed ? '結果画面を出す' : '結果画面を閉じて盤面に戻す'}</button>`}
    ${next ? `<button class="btn" data-act="result-next" data-u="${esc(next.ref.key)}" data-stage="${next.ref.stage}">次へ（${esc(next.ref.label)}）</button>` : ''}</div>`;
}

export function pressPanel(d: AppData, key: string, rehearsal = false): string {
  const c = calcUnits(d).find((u) => u.ref.key === key);
  if (!c) return '';
  const s = c.state;
  const rk = rank1R(r1State(d));
  const fixLast = (t: string) => t.replace(/\bp\d+\b/g, (m) => label(d, m)).replace('SD: correct', 'SD ○').replace('SD: wrong', 'SD ×').replace('SD: through', 'SD スルー');
  const sdAlive = (id: string) => !!s.sd && !s.sd.finished && s.sd.players.includes(id) && !s.sd.winners.includes(id) && !s.sd.losers.includes(id);
  const blocker = blockerOf(d, key);
  const can = (id: string) => !blocker && (s.phase === 'main' ? !s.inputClosed && canAnswer(s, id) : s.phase === 'sd' ? sdAlive(id) : false);
  const sdSet = new Set(s.sd?.players ?? s.sdPending?.players ?? []);
  const selector = s.kind === '3R-C' && s.phase === 'main' ? selectorOf(s) : null;
  const fin = s.finalized;
  const evs = c.ref.events;
  const wins = s.seats.filter((x) => x.status === 'win').length;
  const k = esc(key);

  const who = s.seats.map((x) => {
    const pl = rk.plates[x.playerId];
    const tags = [
      x.status === 'win' ? `<span class="tag win">${x.winOrder}抜け</span>` : '',
      x.status === 'out' ? '<span class="tag out">失格</span>' : '',
      s.holder === x.playerId ? '<span class="tag ren">連答権</span>' : '',
      selector === x.playerId ? '<span class="tag sel">選択者</span>' : '',
      x.status === 'play' && x.rest > 0 ? `<span class="tag rest">休み あと${x.rest}問</span>` : '',
      sdSet.has(x.playerId) && s.phase !== 'main' ? '<span class="tag sd">SD</span>' : '',
    ].join('');
    return `<div class="who ${pl ? PLATE_CLS[pl] : ''} ${x.status}">
      <div class="t"><span class="sn num">${x.seatNo}</span><span class="sc num">${statText(s, x)}</span></div>
      <div class="n" title="${esc(label(d, x.playerId))}">${esc(label(d, x.playerId))}</div>
      <div class="affiliation">${esc(nameOf(d, x.playerId)?.affiliation)}</div>${tags}</div>`;
  }).join('');
  const mark = (x: RoundState['seats'][number]) => (x.status === 'win' ? '勝抜' : x.status === 'out' ? '失格' : x.rest > 0 ? `休み あと${x.rest}問` : '—');
  const btns = (cls: string, m: string, ev: 'correct' | 'wrong') => s.seats.map((x) =>
    `<button class="pb ${cls}" data-act="ans" data-u="${k}" data-ev="${ev}" data-id="${x.playerId}" ${can(x.playerId) ? '' : 'disabled'}>${can(x.playerId) ? `${m}<small>${ev === 'correct' ? hintO(s, x) : hintX(s, x)}</small>` : mark(x)}</button>`).join('');

  let banner = '';
  if (blocker && !s.finalized) banner = `<div class="banner">前の「${esc(blocker.label)}」が終わってから入力できます（問題番号が重ならないよう、プレイ順で進めます）</div>`;
  else if (s.phase === 'needSD') banner = `<div class="banner">同点のためサドンデス（${s.sdPending!.players.map((id) => esc(label(d, id))).join('・')}で残り${s.sdPending!.slots}枠）　<button class="btn" data-act="sd-start" data-u="${k}">サドンデスを始める</button></div>`;
  else if (s.phase === 'sd') banner = `<div class="banner">サドンデス中（1○1×・残り${s.sd!.maxQuestions - s.sd!.questionCount}問）— 対象者: ${s.sd!.players.map((id) => esc(label(d, id))).join('・')}</div>`;
  else if (s.phase === 'done') banner = `<div class="banner">${esc(c.ref.label)} 終了${fin ? '（確定済み）' : ''}　<span class="result">${(s.finalRanking ?? []).map((id, i) => `<span style="color:var(--ink)">${i + 1}. ${esc(label(d, id))}</span>`).join('')}</span></div>${resultRow(d, key)}`;
  else if (s.kind === 'SF' && s.timeUp) banner = `<div class="banner">タイムアップ — ${s.inputClosed ? '入力を締め切りました。「判定確定」を押してください' : '読まれている問題が終わるまで入力できます。終わったら「判定確定」'}</div>`;

  const doneBtn = s.kind === 'SF' && s.phase === 'main' && s.timeUp
    ? `<button class="btn pri" data-act="abort" data-u="${k}" ${blocker ? 'disabled' : ''}>判定確定</button>`
    : `<button class="btn danger" data-act="abort" data-u="${k}" ${!blocker && s.phase === 'main' && s.kind !== 'SF' ? '' : 'disabled'}>打ち切り</button>`;
  const env = s.kind === '3R-C' ? envelopePanel(d, key, s) : '';
  const timer = s.kind === 'SF' ? timerPanel(d, key, s) : '';
  const selInfo = selector ? `<span>次の選択者 <b>${esc(label(d, selector))}</b></span>` : '';
  return `
  <div class="state" data-unitkey="${k}"><b>${esc(c.ref.label)}</b><span>勝ち抜け <b class="num">${wins}/${s.seatsToWin}</b></span>
    ${qnoText(s)}<span>${s.questionCount}問終了</span>${selInfo}
    <span class="note">${esc(RULE_TEXT[s.kind])}</span></div>
  ${timer}${banner}${env}
  <div class="press">
    <div class="strip"><div class="cols" style="grid-template-columns:repeat(${s.seats.length},minmax(0,1fr))">${who}${btns('o', '○', 'correct')}${btns('x', '×', 'wrong')}</div></div>
    <div class="side">
      <button class="btn undo" data-act="undo" data-u="${k}" ${evs.length && !fin ? '' : 'disabled'}>1手戻す<small>${fin ? '確定済み（取り消すと戻せます）' : evs.length ? `直前：${esc(fixLast(s.lastAction)) || '—'}` : '戻す操作がありません'}</small></button>
      <button class="btn thru" data-act="through" data-u="${k}" ${!blocker && !needsEnvelope(s) && ((s.phase === 'main' && !s.inputClosed) || s.phase === 'sd') ? '' : 'disabled'}>スルー</button>
      <button class="btn" data-act="void" data-u="${k}" ${!blocker && (s.kind !== '3R-C' || s.phase !== 'main' || s.currentEnvelope) && ((s.phase === 'main' && !s.inputClosed) || s.phase === 'sd') ? '' : 'disabled'} title="読み間違いなどで、この問題を無かったことにします。番号は欠番になります">問題を取り消す（欠番）</button>
      ${doneBtn}
      ${s.kind === 'SF' ? revealButtons(d, key, s) : ''}
      ${s.phase === 'done' && !fin ? `<button class="btn pri" data-act="finalize" data-u="${k}">この${s.kind === 'F' ? '決勝' : '組'}を確定</button>` : ''}
      ${fin ? `<button class="btn danger" data-act="unfinalize" data-u="${k}" ${canUnfinalizeUnit(d, key) ? '' : 'disabled title="次のラウンドが作られているため取り消せません"'}>確定を取り消す</button>` : ''}
    </div>
  </div>
  ${s.phase === 'main' && !fin && !blocker ? customSd(d, key, s) : ''}
  ${rehearsal ? `<div class="rehearsal-tools"><b>リハーサル</b> <button class="btn" data-act="rh-step" data-u="${k}" ${s.phase === 'done' ? 'disabled' : ''}>ランダムに1手</button> <button class="btn" data-act="rh-run" data-u="${k}" ${s.phase === 'done' ? 'disabled' : ''}>終了まで自動進行</button></div>` : ''}`;
}

/** SF: 表示画面の得点は「結果発表」を押すまで伏せる */
function revealButtons(d: AppData, key: string, s: RoundState): string {
  const k = esc(key);
  if (d.ui.sfRevealed?.includes(key)) {
    return `<button class="btn" data-act="sf-reveal" data-u="${k}" disabled>発表済み</button>
      <button class="btn danger" data-act="sf-hide" data-u="${k}">得点を伏せ直す</button>`;
  }
  const ok = sfCanReveal(s);
  return `<button class="btn pri" data-act="sf-reveal" data-u="${k}" ${ok ? '' : 'disabled'}>結果発表${ok ? '' : '<small>タイムアップ後に押せます</small>'}</button>`;
}

/** 任意の対象者でサドンデスを始める（本戦中から。在席2人以上、残り枠以内） */
function customSd(d: AppData, key: string, s: RoundState): string {
  const play = s.seats.filter((x) => x.status === 'play');
  const left = s.seatsToWin - s.seats.filter((x) => x.status === 'win').length;
  if (play.length < 2 || left < 1) return '';
  return `<details class="panel" style="margin-top:10px"><summary><b>サドンデスを始める（対象者を選ぶ）</b></summary>
    <p class="note">対象の人にチェックを入れ、取り合う枠数を決めて始めます（1○1×。勝った人が勝ち抜け）。始める前に、必ず対象者を声に出して確認してください。</p>
    <div class="row">${play.map((x) => `<label class="ord"><input type="checkbox" class="sdp" value="${x.playerId}"> ${x.seatNo}. ${esc(label(d, x.playerId))}</label>`).join('')}</div>
    <div class="row" style="margin-top:8px"><label>取り合う枠 <input type="number" id="sdslots" min="1" max="${left}" value="1" style="width:4em"></label>
      <button class="btn" data-act="sd-custom" data-u="${esc(key)}">選んだ人でサドンデス開始</button></div></details>`;
}

function envelopePanel(d: AppData, key: string, s: RoundState): string {
  if (!d.envelopes.length) {
    return `<div class="warn-box">封筒が未登録です。CSV（問題番号901〜950,冒頭1単語）を読み込むか、下の「封筒を追加」で登録してください。封筒なしでも○×は入力できます（問題番号とスラッシュは出ません）。
      <label class="btn navy">封筒CSVを読み込む<input type="file" id="envcsv" accept=".csv,text/csv,.txt" hidden></label></div>`;
  }
  const cur = s.currentEnvelope;
  const cells = s.envelopes.map((e) => `<button class="env ${e.used ? 'used' : ''} ${e.id === cur ? 'cur' : ''}" data-act="env" data-u="${esc(key)}" data-e="${e.id}" ${e.used || cur || blockerOf(d, key) ? 'disabled' : ''}><small>${e.questionNo}</small>${esc(e.initial)}${e.used ? '<i>済</i>' : ''}</button>`).join('');
  return `<div class="panel envs"><div class="row"><b>封筒</b>${cur ? '<span class="note">出題中の問題が終わると次の封筒を選べます</span>' : '<span class="note">クリックで出題（選択者が選んだ封筒を押す）</span>'}
    <label class="btn navy">封筒CSVを読み込む<input type="file" id="envcsv" accept=".csv,text/csv,.txt" hidden></label></div><div class="envgrid">${cells}</div></div>`;
}

function timerPanel(d: AppData, key: string, s: RoundState): string {
  const c = calcUnits(d).find((u) => u.ref.key === key)!;
  const t = replayTimer(c.ref.timer);
  const rem = s.timeUp ? 0 : remainingMs(t, Date.now());
  const k = esc(key);
  const lock = blockerOf(d, key) ? ' disabled' : '';
  return `<div class="timerbar"><span class="tm num" data-timer="${k}">${fmtMs(rem)}</span>
    <span class="note">${!t.started ? '未開始' : t.running ? '計測中' : s.timeUp ? 'タイムアップ' : '一時停止中'}</span>
    <button class="btn pri" data-act="timer" data-u="${k}" data-t="start" ${t.started ? 'disabled' : ''}${lock}>7分スタート</button>
    <details class="trouble" ${t.started && !t.running && !s.timeUp ? 'open' : ''}><summary>トラブル時</summary>
      <button class="btn" data-act="timer" data-u="${k}" data-t="pause" ${t.running ? '' : 'disabled'}>一時停止</button>
      <button class="btn" data-act="timer" data-u="${k}" data-t="resume" ${t.started && !t.running && !s.timeUp ? '' : 'disabled'}>再開</button>
      <button class="btn" data-act="timer" data-u="${k}" data-t="timeup" ${t.started && !s.timeUp ? '' : 'disabled'}>タイムアップにする</button></details></div>`;
}

/** 3R・SF のプレイ順（開始前のみ入れ替え可。問題番号はこの順に連結） */
function orderRow(d: AppData, stage: Stage): string {
  const us = calcUnits(d).filter((u) => u.ref.stage === stage);
  if (us.length < 2) return '';
  const started = us.some((u) => u.ref.events.length);
  return `<div class="row" style="margin-top:10px"><span>${stage === 'r3' ? 'プレイ順（3Rの問題番号はコースごとに固定です）' : 'プレイ順（問題番号はこの順に続きます）'}:</span>${us.map((u, i) => `<span class="ord">${i + 1}. ${esc(u.ref.label)} <button class="btn" data-act="ord-unit" data-u="${esc(u.ref.key)}" data-d="-1" ${i === 0 || started ? 'disabled' : ''}>↑</button><button class="btn" data-act="ord-unit" data-u="${esc(u.ref.key)}" data-d="1" ${i === us.length - 1 || started ? 'disabled' : ''}>↓</button></span>`).join('')}</div>`;
}

// ---------- 各段階 ----------
function gate(d: AppData, stage: Stage): string | null {
  if (stageReady(d)[stage]) return null;
  const need: Record<Stage, string> = { r2: '1Rの確定', r3: '2Rの全組の確定', exr: '3Rの全コースの確定', sf: 'ExR phase2 の確定', f: 'SFの両組の確定' };
  return `<div class="panel">先に${need[stage]}が必要です。</div>`;
}

function courseView(d: AppData): string {
  const s = courseState(d)!;
  const done = courseDone(d);
  const open = openCourses(s);
  const left = unassigned(s);
  const cols = COURSES.map((c) => {
    const mem = s.order.filter((id) => s.chosen[id] === c);
    const rem = s.capacity - mem.length;
    const cls = s.current === c ? 'now' : s.closed.includes(c) ? 'closed' : '';
    return `<div class="panel course-col ${cls}"><h2>${COURSE_NAME[c]}${s.current === c ? ' <span class="tag">いま希望受付中</span>' : s.closed.includes(c) ? ' <span class="tag">確定</span>' : ''}</h2><p><b class="num" style="font-size:24px">${mem.length}/${s.capacity}</b> ${rem >= 0 ? `残り${rem}枠` : `<b class="over">定員超過 ${-rem}人</b>`}</p>
      <ol>${mem.map((id) => `<li>${esc(label(d, id))}</li>`).join('')}</ol></div>`;
  }).join('');
  const stopBtns = COURSES.map((c, i) => `<button class="btn" data-act="roulette" data-ci="${i}" ${!s.current && open.includes(c) && open.length > 1 ? '' : 'disabled'}>${c}で止める</button>`).join('');
  let body: string;
  if (done) body = '<div class="banner">全員のコースが決まりました</div>';
  else if (!s.current) {
    body = `<div class="state"><span>未確定コース: ${open.map((c) => c + 'コース').join('・')}（未割当 ${left.length}人）</span></div>
      <div class="row"><button class="btn navy bigbtn" data-act="roulette-random">ルーレットを回す</button>
      <span class="note">実物ルーレットを使う場合（手動指定・未確定コースのみ）:</span> ${stopBtns}</div>`;
  } else {
    const w = new Set(s.wishers);
    const over = s.wishers.length > s.capacity;
    const wish = left.map((id) => {
      const rank = s.wishers.indexOf(id);
      const cut = rank >= s.capacity; // 優先順位が定員の外 = 今回は入れない
      return `<button class="btn wish ${w.has(id) ? 'on' : ''} ${cut ? 'cut' : ''}" data-act="course-wish" data-id="${esc(id)}" aria-pressed="${w.has(id)}">${esc(label(d, id))}<small>${w.has(id) ? (cut ? '定員外（次へ）' : '希望') : ''}</small></button>`;
    }).join('');
    const last = open.length - 1 === 1;
    body = `<div class="state"><span>ルーレットの結果</span><b style="font-size:26px">${COURSE_NAME[s.current]}</b>
      <span class="note">希望 ${s.wishers.length}人 / 定員 ${s.capacity}${over ? `（超過。優先順位の上位 ${s.capacity} 人が入り、残り ${s.wishers.length - s.capacity} 人は次へ）` : ''}${last ? '　※このコースを確定すると、残りのコースに未割当の全員が自動で入ります' : ''}</span></div>
      <p class="note">このコースを希望する人を押してください（もう一度押すと取り消し）。並びは優先順位（2R抜け順→1R順位）です。</p>
      <div class="wishgrid">${wish}</div>
      <div class="row" style="margin-top:8px"><button class="btn pri bigbtn" data-act="course-confirm">${esc(COURSE_NAME[s.current])} を確定</button></div>`;
  }
  const warn = s.overflow ? `<div class="banner" style="background:var(--aka)">警告: ${COURSE_NAME[s.overflow]} は定員 ${s.capacity} 人を超えています（最後のコースは残り全員が入ります）。</div>` : '';
  return `<div class="panel"><h2>3R コース選択</h2>
    <p class="note">優先順位: 2R抜け順 → 1R順位（${s.order.length}人）。ルーレットで出たコースの希望者を選んで確定。定員超過なら優先順位の上位から入ります。</p>
    ${warn}${body}
    <div class="row" style="margin-top:10px"><button class="btn undo1" data-act="course-undo" ${d.courseEvents.length ? '' : 'disabled'}>1手戻す</button>
      ${done ? '<button class="btn pri" data-act="make-3r">3Rを開始（A/B/Cを作成）</button>' : ''}</div></div>
    <div class="cols3">${cols}</div>`;
}

function exrView(d: AppData, rehearsal: boolean): string {
  const exr2 = calcUnits(d).find((u) => u.ref.kind === 'ExR2');
  if (exr2) {
    const sc = exr1State(d)!;
    const adv = exr1Advancers(d);
    return `<details class="panel"><summary><b>phase1 の結果（進出 ${adv.length}人）</b></summary><p>${adv.map((id) => `${esc(label(d, id))}(${sc.scores[id]})`).join('、')}</p></details>`
      + pressPanel(d, 'ExR2', rehearsal)
      + `<div class="row" style="margin-top:10px"><button class="btn danger" data-act="uncreate" data-stage="exr" ${exr2.ref.events.length ? 'disabled' : ''}>phase2 をやり直す</button></div>`;
  }
  const s = exr1State(d)!;
  const init = exr1Init(d)!;
  const res = exr1Result(s);
  const adv = new Set(res.advancers);
  const rows = init.entries.map((e, i) => `<tr><td>${e.r1Rank}</td><td>${esc(label(d, e.playerId))}</td>
    <td><input type="number" class="score" data-chg="exr1score" data-id="${e.playerId}" data-i="${i}" min="0" max="10" step="1" value="${s.scores[e.playerId] ?? ''}" ${s.finalized ? 'disabled' : ''}></td>
    <td>${s.scores[e.playerId] === undefined ? '' : adv.has(e.playerId) ? '<span class="tag win">進出</span>' : ''}</td></tr>`).join('');
  const missing = init.entries.filter((e) => s.scores[e.playerId] === undefined).length;
  return `<div class="panel"><h2>ExR phase1 筆記10問（正解数入力）</h2>
    <p class="note">正解数 → 1R順位 で並べ、常に上位${res.advancers.length || 12}人が phase2 へ進みます。</p>
    <div class="row"><button class="btn undo1" data-act="exr1-undo" ${d.exr1Events.length && !s.finalized ? '' : 'disabled'}>1手戻す</button>
      ${s.finalized ? `<span class="banner" style="margin:0">phase1 確定済み</span><button class="btn pri" data-act="make-exr2">phase2 を開始（${adv.size}人）</button>`
        : `<button class="btn pri" data-act="exr1-finalize" ${canFinalize(s) ? '' : 'disabled'}>phase1 を確定</button><span>${missing ? `未入力 ${missing}人` : '全員入力済み'}</span>`}
      ${rehearsal ? '<button class="btn" data-act="rh-exr1" ' + (s.finalized ? 'disabled' : '') + '>リハーサル: ランダム入力</button>' : ''}</div>
    <div class="scroll"><table><thead><tr><th>1R順位</th><th>表示名</th><th>正解数</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

export function stageView(d: AppData, tab: Tab, rehearsal: boolean): string {
  const stage = TAB_STAGE[tab];
  if (!stage || stage === 'r2') return '';
  const g = gate(d, stage);
  if (g) return g;
  const redo = (st: 'r3' | 'exr' | 'sf' | 'f', started: boolean, t: string) => `<div class="row" style="margin-top:10px"><button class="btn danger" data-act="uncreate" data-stage="${st}" ${started ? 'disabled title="開始済みのためやり直せません"' : ''}>${t}</button></div>`;
  if (stage === 'r3') {
    const us = calcUnits(d).filter((u) => u.ref.stage === 'r3');
    if (!us.length) return courseView(d);
    const key = selectedKey(d, 'r3')!;
    return unitTabs(d, 'r3') + pressPanel(d, key, rehearsal) + orderRow(d, 'r3') + redo('r3', us.some((u) => u.ref.events.length), 'コース選択に戻る（3R未開始のみ）');
  }
  if (stage === 'exr') return exrView(d, rehearsal);
  const us = calcUnits(d).filter((u) => u.ref.stage === stage);
  if (!us.length) {
    return `<div class="panel"><h2>${stage === 'sf' ? 'SF 組分け' : '決勝'}</h2>
      <p>${stage === 'sf' ? '3R抜け順→1R順位で1〜12番、ExR復活2人を13・14番とし、奇数番→1組、偶数番→2組に分けます。作成後に席の入れ替えができます。' : 'SFの上位2人ずつ（計4人）で決勝を行います。'}</p>
      <button class="btn pri" data-act="${stage === 'sf' ? 'make-sf' : 'make-f'}">${stage === 'sf' ? 'SF組分けを作成' : '決勝を作成'}</button></div>`;
  }
  const key = selectedKey(d, stage)!;
  let extra = '';
  if (stage === 'sf') {
    const locked = us.some((u) => u.ref.events.length);
    const opts = us.flatMap((u) => u.ref.seats.map((id, i) => `<option value="${u.ref.key},${i}">${esc(u.ref.label)} 席${i + 1} ${esc(label(d, id))}</option>`)).join('');
    extra = `<details class="panel" style="margin-top:14px"><summary><b>席の入れ替え</b></summary><div class="row" style="margin-top:8px"><select id="swa">${opts}</select> ⇄ <select id="swb">${opts}</select>
      <button class="btn" data-act="swap-unit" ${locked ? 'disabled title="開始済みのため入れ替え不可"' : ''}>入れ替える</button></div></details>`;
  }
  return unitTabs(d, stage) + pressPanel(d, key, rehearsal) + (stage === 'sf' ? orderRow(d, 'sf') : '') + extra + redo(stage, us.some((u) => u.ref.events.length), 'やり直す（未開始のみ）');
}

// ---------- 操作 ----------
export interface StageResult { data: AppData; snap?: string; cues?: DisplayCue[] }

/** stage 系の操作。該当しなければ undefined。生成された data を main.ts 側が set() する */
export function stageAct(d: AppData, act: string, el: HTMLElement): StageResult | undefined {
  const u = el.dataset.u;
  const ev = (e: Parameters<typeof uDispatch>[2]) => ({ data: uDispatch(d, u!, e) });
  switch (act) {
    case 'ord-unit': return { data: moveUnit(d, u!, Number(el.dataset.d) as -1 | 1) };
    case 'unit-sel': return { data: { ...d, ui: { ...d.ui, unit: { ...(d.ui.unit ?? {}), [el.dataset.stage!]: u! } } } };
    case 'result-toggle': return { data: { ...d, ui: { ...d.ui, resultClosed: d.ui.resultClosed === u ? undefined : u } } };
    case 'sf-reveal': {
      const c = calcUnits(d).find((x) => x.ref.key === u);
      if (!c || !sfCanReveal(c.state)) return undefined;
      if (c.state.phase === 'main' && !c.state.inputClosed && !confirm('読まれている問題の判定はすみましたか？ 表示画面で得点の発表を始めます。')) return undefined;
      const sfRevealed = [...(d.ui.sfRevealed ?? []).filter((k) => k !== u), u!];
      const group = calcUnits(d).filter((x) => x.ref.stage === c.ref.stage).indexOf(c);
      return { data: { ...d, ui: { ...d.ui, sfRevealed, resultClosed: undefined } }, cues: [{ id: newCueId(), group, kind: 'sfReveal' }] };
    }
    case 'sf-hide': return { data: { ...d, ui: { ...d.ui, sfRevealed: (d.ui.sfRevealed ?? []).filter((k) => k !== u) } } };
    case 'result-next': {
      const m = /^2R:(\d+)$/.exec(u!);
      return { data: { ...d, ui: m ? { ...d.ui, group: Number(m[1]) } : { ...d.ui, unit: { ...(d.ui.unit ?? {}), [el.dataset.stage!]: u! } } } };
    }
    case 'ans': return ev({ type: el.dataset.ev as 'correct' | 'wrong', playerId: el.dataset.id! });
    case 'through': return ev({ type: 'through' });
    case 'void': return ev({ type: 'void' });
    case 'abort': return ev({ type: 'abort' });
    case 'sd-start': return ev({ type: 'sdStart' });
    case 'sd-custom': {
      const ids = [...document.querySelectorAll<HTMLInputElement>('input.sdp:checked')].map((x) => x.value);
      const slots = Number((document.getElementById('sdslots') as HTMLInputElement | null)?.value) || 1;
      if (ids.length < 2) return undefined;
      if (!confirm(`サドンデスを始めます。対象 ${ids.length}人・取り合う枠 ${slots}。よろしいですか？`)) return undefined;
      return ev({ type: 'sdStart', playerIds: ids, slots });
    }
    case 'env': return ev({ type: 'selectEnvelope', envelopeId: el.dataset.e! });
    case 'undo': return { data: uUndo(d, u!) };
    case 'finalize': return { data: uDispatch(d, u!, { type: 'finalize' }), snap: `${calcUnits(d).find((x) => x.ref.key === u)?.ref.label ?? ''} 確定` };
    case 'unfinalize': return { data: uUnfinalize(d, u!) };
    case 'timer': {
      const t = el.dataset.t!;
      const now = Date.now();
      if (t === 'timeup') return { data: uDispatch(d, u!, { type: 'timeUp' }) };
      return { data: uTimer(d, u!, { type: t as 'start' | 'pause' | 'resume', at: now }) };
    }
    case 'roulette-random':
    case 'roulette': {
      const r = courseRoll(d, Math.random, act === 'roulette' ? COURSES[Number(el.dataset.ci ?? 0)] : undefined);
      return r ? { data: r.data, cues: [{ id: newCueId(), group: 0, kind: 'roulette', courseIndex: r.cueIndex }] } : undefined;
    }
    case 'course-wish': return { data: courseDispatch(d, { type: 'courseWish', playerId: el.dataset.id! }) };
    case 'course-confirm': {
      const s = courseState(d);
      return s?.current ? { data: courseDispatch(d, { type: 'courseConfirm' }), snap: `${s.current}コース確定` } : undefined;
    }
    case 'course-undo': return { data: courseUndo(d) };
    case 'make-3r': return { data: create3R(d), snap: '3R開始（コース確定）' };
    case 'exr1-undo': return { data: { ...d, exr1Events: undo(d.exr1Events) } };
    case 'exr1-finalize': {
      const i = exr1Init(d);
      return i ? { data: { ...d, exr1Events: dispatchScore(i, d.exr1Events, { type: 'finalize' }) }, snap: 'ExR phase1 確定' } : undefined;
    }
    case 'make-exr2': return { data: createExr2(d), snap: 'ExR phase2 開始' };
    case 'make-sf': return { data: createSF(d), snap: 'SF組分け作成' };
    case 'make-f': return { data: createF(d), snap: '決勝作成' };
    case 'uncreate': return { data: uncreate(d, el.dataset.stage as 'r3' | 'exr' | 'sf' | 'f') };
    case 'swap-unit': {
      const p = (id: string) => { const [k, i] = (document.getElementById(id) as HTMLSelectElement).value.split(','); return [k, Number(i)] as [string, number]; };
      return { data: swapUnitSeats(d, p('swa'), p('swb')) };
    }
  }
  return undefined;
}

export function commitExr1Score(d: AppData, id: string, score: number): AppData {
  const i = exr1Init(d);
  return i ? { ...d, exr1Events: dispatchScore(i, d.exr1Events, { type: 'setScore', playerId: id, score }) } : d;
}
export function loadEnvelopes(d: AppData, text: string): AppData {
  const used = calcUnits(d).some((u) => u.state.envelopes.some((e) => e.used));
  if (used) throw new Error('封筒をすでに使っているため、読み込み直せません');
  return { ...d, envelopes: parseEnvelopesCsv(parseCsv(text)) };
}
