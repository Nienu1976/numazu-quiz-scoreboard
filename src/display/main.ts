// 表示画面（プロジェクター用）。操作画面から BroadcastChannel で受け取った状態を描画するだけ。
// 本名・ふりがな・連絡先は型にも存在しないため、ここには届かない。
import './style.css';
import { CHANNEL_NAME, type ChannelMessage, type DisplayCue, type DisplayPayload, type DisplayRound, type PlateKey } from '../shared/protocol';
import { slashTargetOf } from '../shared/slashTarget';
import { createSlashBand } from './slashBand';
import { createResultView } from './resultView';
import { resultModel } from './result';
import { createR2View } from './r2view';
import { CueGate, SlashGate } from './gate';
import { createIntroView } from './intro';
import { createSfClock } from './sfClock';
import { SfReveal, type SfShow } from './sfShow';
import { createRoundsView } from './rounds';
import { nameHtml, nameLines, watchNames } from './name';

const app = document.getElementById('app')!;
app.innerHTML = `
<div class="stage" id="stage" aria-label="得点表示ステージ">
  <canvas id="glCanvas"></canvas>
  <div class="hd" id="hd">
    <div class="no">2R</div>
    <div class="tt"><h1>第2ラウンド　連答つき 5○2×</h1><p id="grp">&nbsp;</p></div>
    <div class="rules">
      <div class="rule"><b>5○</b><span>勝ち抜け</span></div>
      <div class="rule"><b>2×</b><span>失格</span></div>
      <div class="rule ren"><b>2○</b><span>連答権中の正解</span></div>
      <div class="rule left"><b id="left">6</b><span>勝ち抜け枠 残り</span></div>
    </div>
  </div>
  <div class="flash" id="flash" role="status" aria-live="polite"></div>
  <div class="plain on" id="plain"><div class="msg">操作画面からの送信待ち…</div></div>
</div>
<button class="fsbtn" id="fs" type="button">全画面にする</button>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage'), plain = $('plain'), hd = $('hd');
watchNames(stage);
const introView = createIntroView(stage);
const roundsView = createRoundsView(stage);
const RULES: Record<string, { no: string; title: string; rules: [string, string, string?][] }> = {
  '2R': { no: '2R', title: '第2ラウンド　連答つき 5○2×', rules: [['5○', '勝ち抜け'], ['2×', '失格'], ['2○', '連答権中の正解', 'ren']] },
  '3R-A': { no: '3R-A', title: '7up-down', rules: [['○＋1', '正解'], ['×→0', '誤答で0に戻る'], ['7点', '勝ち抜け'], ['2×', '失格']] },
  '3R-B': { no: '3R-B', title: '7by7', rules: [['正×誤', '得点'], ['○ 正解P＋1', '初期 0'], ['× 誤答P−1', '初期 7'], ['3', '誤答Pで失格']] },
  ExR2: { no: 'ExR', title: '敗者復活　脱落式筆記　第2部', rules: [['4○', '勝ち抜け'], ['1×', '失格']] },
  '3R-C': { no: '3R-C', title: 'Initial7', rules: [['7○', '勝ち抜け'], ['3×', '失格'], ['前問正解者', '次の封筒を選ぶ', 'dk']] },
  SF: { no: 'SF', title: '準決勝　7分間タイムレース', rules: [['○＋1', '正解'], ['×−1', '誤答'], ['2人', '終了時の上位が勝ち抜け']] },
  F: { no: 'F', title: '決勝　10○2休', rules: [['10○', '優勝'], ['×', '2問休み']] },
  SD: { no: 'SD', title: 'サドンデス', rules: [['1問', '正解で勝ち抜け'], ['1×', '失格']] },
};
function configHud(kind: string, _qn: number) {
  const c = RULES[kind] ?? RULES['2R']!;
  const noEl = hdEl.querySelector<HTMLElement>('.no')!;
  noEl.textContent = c.no;
  noEl.style.fontSize = c.no.length > 2 ? '2.6cqw' : '';
  hdEl.querySelector('h1')!.textContent = c.title;
  const rules = hdEl.querySelector('.rules')!;
  rules.querySelectorAll('.rule:not(.left)').forEach((e) => e.remove());
  const left = rules.querySelector('.left')!;
  c.rules.forEach(([b, sp, k]) => { const d = document.createElement('div'); d.className = `rule ${k ?? ''}`; d.innerHTML = `<b>${b}</b><span>${sp}</span>`; rules.insertBefore(d, left); });
}
const hdEl = $('hd');
const resultView = createResultView(stage);
const view = createR2View(stage, $<HTMLCanvasElement>('glCanvas'), $('flash'), { label: $('grp'), left: $('left'), config: configHud, onEndBand: () => resultView.bandShown() });

const PLATE_VAR: Record<PlateKey, string> = { red: 'var(--p-r)', blue: 'var(--p-b)', yellow: 'var(--p-y)', green: 'var(--p-g)' };
const PLATE_JA: Record<PlateKey, string> = { red: '赤', blue: '青', yellow: '黄', green: '緑' };

function showPlain(html: string) {
  leaveSf();
  introView.el.classList.remove('on');
  roundsView.el.classList.remove('on');
  plain.innerHTML = html;
  plain.classList.add('on');
  hd.style.display = 'none';
  $('flash').style.visibility = 'hidden';
  view.setActive(false);
}

// 準決勝: 残り時間の板と、得点の伏せ札・結果発表の進行
const sfClock = createSfClock(stage);
const sfReveal = new SfReveal();
let sfNow: { p: DisplayPayload; show: SfShow } | null = null;
function leaveSf() { sfNow = null; sfClock.update(undefined); }
/** 時間の経過で変わるもの（光の消灯・発表の1人ずつ）を盤面へ反映する */
window.setInterval(() => {
  if (!sfNow) return;
  const { p, show: before } = sfNow;
  const r = p.round!;
  const now = Date.now();
  const show = sfReveal.view(now);
  if (JSON.stringify(show) !== JSON.stringify(before)) {
    sfNow = { p, show };
    const at = (no: number) => r.seats.findIndex((s) => s.seatNo === no);
    const cues: DisplayCue[] = show.open.filter((no) => !before.open.includes(no)).map((no) => ({ id: `sf-open-${no}`, group: r.unitIndex, kind: 'sfOpen', seat: at(no) }));
    if (show.after && !before.after) cues.push({ id: 'sf-after', group: r.unitIndex, kind: 'sfAfter' });
    if (show.final && !before.final) cues.push({ id: 'sf-final', group: r.unitIndex, kind: 'sfFinal' });
    drawRound(r, cues.length ? cues : undefined, show);
  }
  try { resultView.update(sfReveal.busy(now) ? null : resultModel(p), false); } catch { /* 結果画面の不具合で本体の表示を止めない */ }
}, 100);

const flat2d = /[?&]flat=1/.test(location.search);
/** 札が並ぶ画面は3D（2Rと同じ札・正面カメラ）。?flat=1 で2Dのフォールバック表示 */
function drawRound(r: DisplayRound, cues: DisplayCue[] | undefined, show?: SfShow) {
  if (!flat2d) return view.applyRound(r, cues, show);
  roundsView.round(r, cues, show);
  if (r.phase === 'done') resultView.bandShown(); // 2D表示の「終了」帯は即時に出る
}

const gate = new CueGate();
const slashGate = new SlashGate();
const slashBand = createSlashBand(stage);

function onState(p: DisplayPayload, cues?: DisplayCue[]) {
  try { slashBand.onQuestion(slashTargetOf(p).qno); } catch { /* スラッシュ帯の不具合で本体の表示を止めない */ }
  const d = gate.handle(p, cues);
  if (d.mode === 'ignore') return; // 再生済みの演出の重複受信
  const sf = p.stage === 'round' && p.round?.kind === 'SF' ? p.round : null;
  if (sf) {
    sfReveal.update(sf, d.mode === 'play' ? d.cues : undefined, Date.now());
    sfNow = { p, show: sfReveal.view(Date.now()) };
  } else sfNow = null;
  // セット結果画面: 終了の操作（groupEnd）なら帯のあとで、それ以外（再読み込み・組の切替など）はすぐに出す
  try { resultView.update(sf && sfReveal.busy(Date.now()) ? null : resultModel(p), d.mode === 'play' && d.cues.some((c) => c.kind === 'groupEnd')); } catch { /* 結果画面の不具合で本体の表示を止めない */ }
  const R3D = new Set(['3R-A', '3R-B', 'ExR2', 'F', 'SF', '3R-C']);
  if (p.stage === 'round' && p.round && R3D.has(p.round.kind) && !flat2d) {
    introView.el.classList.remove('on');
    roundsView.el.classList.remove('on');
    plain.classList.remove('on');
    hd.style.display = '';
    view.setActive(true);
    drawRound(p.round, d.mode === 'play' ? d.cues : undefined, sfNow?.show);
    updateClock(p.round, d.mode === 'play' ? d.cues : []);
    return;
  }
  if (!sf) leaveSf();
  if ((p.stage === 'round' && p.round) || (p.stage === 'course' && p.course) || (p.stage === 'exr1' && p.exr1)) {
    plain.classList.remove('on');
    hd.style.display = 'none';
    $('flash').style.visibility = 'hidden';
    if (!p.course) view.setActive(false);
    introView.el.classList.remove('on');
    roundsView.el.classList.add('on');
    const cues = d.mode === 'play' ? d.cues : undefined;
    // コース選択は 3D の桟橋（下段）＋2D HUD。それ以外の 2D 画面は3Dキャンバスを使わない
    if (p.course) { view.setActive(true); view.applyCourse(p.course, cues); }
    roundsView.el.classList.toggle('c3d', !!p.course);
    if (p.round) { drawRound(p.round, cues, sfNow?.show); updateClock(p.round, cues ?? []); }
    else if (p.course) roundsView.course(p.course, cues);
    else if (p.exr1) roundsView.exr1(p.exr1);
    return;
  }
  if (p.stage === 'intro' && p.intro) {
    roundsView.el.classList.remove('on');
    plain.classList.remove('on');
    hd.style.display = 'none';
    $('flash').style.visibility = 'hidden';
    view.setActive(false);
    introView.el.classList.add('on');
    introView.apply(p.intro, d.mode === 'play' ? d.cues[0] : undefined);
    return;
  }
  if (p.stage === 'r2' && p.r2) {
    introView.el.classList.remove('on');
    roundsView.el.classList.remove('on');
    plain.classList.remove('on');
    hd.style.display = '';
    view.setActive(true);
    view.apply(p.r2, d.mode === 'play' ? d.cues : undefined);
    return;
  }
  if (p.stage === 'r1' && p.r1) {
    if (!p.r1.finalized) return showPlain('<div class="msg">第1ラウンド　集計中</div>');
    // 1R は確定後の順位・プレート色のみ。点数は送られてこないので表示しない。
    const rows = p.r1.rows;
    // 全員が1画面（16:9）に収まるよう、列数と行の高さを人数から決める（名前の可読性優先・点数は出さない）
    const AVAIL = 51; // cqw（上3・下2の余白を引いた高さ）
    const cols = Math.max(1, Math.ceil(rows.length / 16));
    const per = Math.ceil(rows.length / cols);
    const rh = Math.min(3.6, (AVAIL - (per - 1) * 0.4) / per);
    return showPlain(`<div class="r1grid" style="grid-template-rows:repeat(${per},${rh}cqw);grid-template-columns:repeat(${cols},minmax(0,1fr));--rh:${rh}cqw">${rows.map((r) =>
      `<div class="r1row" style="--c:${PLATE_VAR[r.plate]}"><b>${r.rank}</b>${nameHtml(nameLines(r.displayName, r.displayName2), '')}<i>${PLATE_JA[r.plate]}</i></div>`).join('')}</div>`);
  }
  showPlain('<div class="msg">操作画面からの送信待ち…</div>');
}

function updateClock(r: DisplayRound, cues: DisplayCue[]) {
  if (r.kind !== 'SF') return leaveSf();
  sfClock.update(r.timer, { key: r.unitKey, timeUpNow: cues.some((c) => c.kind === 'timeUp'), done: r.phase === 'done' });
}

const ch = new BroadcastChannel(CHANNEL_NAME);
ch.onmessage = (e: MessageEvent<ChannelMessage>) => {
  if (e.data.type === 'state') onState(e.data.payload, e.data.cues);
  else if (e.data.type === 'slash') {
    try { if (slashGate.accept(e.data.cue.id)) slashBand.onCue(e.data.cue, Date.now()); } catch { /* 無視 */ }
  }
};
ch.postMessage({ type: 'hello' } satisfies ChannelMessage); // 操作画面に最新状態の再送を要求

const fsBtn = $('fs');
fsBtn.addEventListener('click', () => { void document.documentElement.requestFullscreen?.().catch(() => undefined); });
document.addEventListener('dblclick', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
