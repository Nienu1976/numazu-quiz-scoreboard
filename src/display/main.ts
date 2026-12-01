// 表示画面（プロジェクター用）。操作画面から BroadcastChannel で受け取った状態を描画するだけ。
// 本名・ふりがな・連絡先は型にも存在しないため、ここには届かない。
import './style.css';
import { CHANNEL_NAME, type ChannelMessage, type DisplayCue, type DisplayPayload, type PlateKey } from '../shared/protocol';
import { createR2View } from './r2view';
import { CueGate } from './gate';
import { createIntroView } from './intro';
import { createRoundsView } from './rounds';

const app = document.getElementById('app')!;
app.innerHTML = `
<div class="stage" id="stage" aria-label="得点表示ステージ">
  <canvas id="glCanvas"></canvas>
  <div class="hd" id="hd">
    <div class="no">2R</div>
    <div class="tt"><h1>第2ラウンド　連答つき 5○2×</h1><p id="grp">&nbsp;</p></div>
    <div class="qno" id="qno" hidden aria-label="問題番号"><small>Q.</small><b id="qnoN"></b></div>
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
const introView = createIntroView(stage);
const roundsView = createRoundsView(stage);
const RULES: Record<string, { no: string; title: string; rules: [string, string, string?][] }> = {
  '2R': { no: '2R', title: '第2ラウンド　連答つき 5○2×', rules: [['5○', '勝ち抜け'], ['2×', '失格'], ['2○', '連答権中の正解', 'ren']] },
  '3R-A': { no: '3R-A', title: '7up-down', rules: [['○＋1', '正解'], ['×→0', '誤答で0に戻る'], ['7点', '勝ち抜け'], ['2×', '失格']] },
  '3R-B': { no: '3R-B', title: '7by7', rules: [['正×誤', '得点'], ['○ 正解P＋1', '初期 0'], ['× 誤答P−1', '初期 7'], ['3', '誤答Pで失格']] },
  ExR2: { no: 'ExR', title: '敗者復活　脱落式筆記　第2部', rules: [['4○', '勝ち抜け'], ['1×', '失格']] },
  F: { no: 'F', title: '決勝　10○2休', rules: [['10○', '優勝'], ['×', '2問休み']] },
  SD: { no: 'SD', title: 'サドンデス', rules: [['1問', '正解で勝ち抜け'], ['1×', '失格']] },
};
function configHud(kind: string, qn: number) {
  const c = RULES[kind] ?? RULES['2R']!;
  const noEl = hdEl.querySelector<HTMLElement>('.no')!;
  noEl.textContent = c.no;
  noEl.style.fontSize = c.no.length > 2 ? '2.6cqw' : '';
  hdEl.querySelector('h1')!.textContent = c.title;
  const rules = hdEl.querySelector('.rules')!;
  rules.querySelectorAll('.rule:not(.left)').forEach((e) => e.remove());
  const left = rules.querySelector('.left')!;
  c.rules.forEach(([b, sp, k]) => { const d = document.createElement('div'); d.className = `rule ${k ?? ''}`; d.innerHTML = `<b>${b}</b><span>${sp}</span>`; rules.insertBefore(d, left); });
  const q = hdEl.querySelector<HTMLElement>('#qno');
  if (q) { q.hidden = !(qn > 0); const n = q.querySelector('#qnoN'); if (n) n.textContent = String(qn); }
}
const hdEl = $('hd');
const view = createR2View(stage, $<HTMLCanvasElement>('glCanvas'), $('flash'), { label: $('grp'), left: $('left'), config: configHud });

const PLATE_VAR: Record<PlateKey, string> = { red: 'var(--p-r)', blue: 'var(--p-b)', yellow: 'var(--p-y)', green: 'var(--p-g)' };
const PLATE_JA: Record<PlateKey, string> = { red: '赤', blue: '青', yellow: '黄', green: '緑' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function showPlain(html: string) {
  introView.el.classList.remove('on');
  roundsView.el.classList.remove('on');
  plain.innerHTML = html;
  plain.classList.add('on');
  hd.style.display = 'none';
  $('flash').style.visibility = 'hidden';
  view.setActive(false);
}

const gate = new CueGate();

function onState(p: DisplayPayload, cues?: DisplayCue[]) {
  const d = gate.handle(p, cues);
  if (d.mode === 'ignore') return; // 再生済みの演出の重複受信
  const R3D = new Set(['3R-A', '3R-B', 'ExR2', 'F']);
  if (p.stage === 'round' && p.round && R3D.has(p.round.kind) && !/[?&]flat=1/.test(location.search)) {
    // 札が並ぶ画面は3D（2Rと同じ札・正面カメラ）。?flat=1 で2Dのフォールバック表示
    introView.el.classList.remove('on');
    roundsView.el.classList.remove('on');
    plain.classList.remove('on');
    hd.style.display = '';
    view.setActive(true);
    view.applyRound(p.round, d.mode === 'play' ? d.cues : undefined);
    return;
  }
  if ((p.stage === 'round' && p.round) || (p.stage === 'course' && p.course) || (p.stage === 'exr1' && p.exr1)) {
    plain.classList.remove('on');
    hd.style.display = 'none';
    $('flash').style.visibility = 'hidden';
    view.setActive(false);
    introView.el.classList.remove('on');
    roundsView.el.classList.add('on');
    const cues = d.mode === 'play' ? d.cues : undefined;
    if (p.round) roundsView.round(p.round, cues);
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
    const qn = p.r2.questionNo ?? 0;
    $('qno').hidden = !(qn > 0);
    $('qnoN').textContent = String(qn);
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
      `<div class="r1row" style="--c:${PLATE_VAR[r.plate]}"><b>${r.rank}</b><span>${esc(r.displayName)}</span><i>${PLATE_JA[r.plate]}</i></div>`).join('')}</div>`);
  }
  showPlain('<div class="msg">操作画面からの送信待ち…</div>');
}

const ch = new BroadcastChannel(CHANNEL_NAME);
ch.onmessage = (e: MessageEvent<ChannelMessage>) => { if (e.data.type === 'state') onState(e.data.payload, e.data.cues); };
ch.postMessage({ type: 'hello' } satisfies ChannelMessage); // 操作画面に最新状態の再送を要求

const fsBtn = $('fs');
fsBtn.addEventListener('click', () => { void document.documentElement.requestFullscreen?.().catch(() => undefined); });
document.addEventListener('dblclick', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
