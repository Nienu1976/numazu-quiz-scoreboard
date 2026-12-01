// 1R結果のターンオーバー発表（2Rの組ごと）。点数は出さない（非公表）。見た目は mock/r1_turnover_mock.html に準拠。
// 状態（step）は描画の正。演出は cue（introNext）を受けたときだけ「1段進める」アニメーションを再生する。
import { gsap as G } from 'gsap';
import { introSteps, PLATE_ADV, PLATE_JA, PLATE_ORDER } from '../shared/intro';
import type { DisplayCue, DisplayPayload, IntroRow, PlateKey } from '../shared/protocol';

type Intro = NonNullable<DisplayPayload['intro']>;
const CLS: Record<PlateKey, string> = { red: 'r', blue: 'b', yellow: 'y', green: 'g' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface IntroView { apply(i: Intro, cue?: DisplayCue): void; el: HTMLElement }

export function createIntroView(stage: HTMLElement): IntroView {
  const el = document.createElement('div');
  el.className = 'intro';
  el.innerHTML = `
    <div class="ihd"><div class="ino">1R</div><div class="itt"><h1>第1ラウンド　100問ペーパー</h1><p id="igrp">結果発表</p></div><div class="inow" id="inow" hidden></div></div>
    <div class="ititle" id="ititle"><b>結果発表</b><span id="isub"></span>
      <div class="istrip"><i style="background:var(--p-r)"></i><i style="background:var(--p-b)"></i><i style="background:var(--p-y)"></i><i style="background:var(--p-g)"></i></div></div>
    <div class="ibody" id="ibody"></div>
    <div class="icut" id="icut"><div class="c1"></div><div class="c2"></div></div>
    <div class="iflash" id="iflash"></div>`;
  stage.appendChild(el);
  const q = <T extends HTMLElement>(id: string) => el.querySelector<T>('#' + id)!;
  const body = q('ibody'), cut = q('icut'), flash = q('iflash'), title = q('ititle'), now = q('inow');
  let cur: Intro | null = null;
  let timers: number[] = [];
  const fast = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const rowsOf = (i: Intro, pl: PlateKey) => i.rows.filter((r) => r.plate === pl);
  const card = (r: IntroRow) => `<div class="card ${CLS[r.plate]}"><div class="in3">
    <div class="face down"><b>${r.rank}<small>位</small></b></div>
    <div class="face up"><div class="band"><span class="rk">${r.rank}<small>位</small></span><em>${PLATE_JA[r.plate]}</em></div>
      <div class="nm" style="font-size:${Math.min(3, 12.2 / Math.max(1, [...r.displayName].length)).toFixed(2)}em">${esc(r.displayName)}</div><div class="tag"><span>アドバンテージ</span><b>${PLATE_ADV[r.plate]}<small>○</small></b></div></div></div></div>`;

  function drawBatch(i: Intro, pl: PlateKey, flipped: boolean) {
    const rs = rowsOf(i, pl);
    const cols = Math.min(6, Math.max(1, rs.length));
    const colW = Math.min(17, (96 - 1.4 * (cols - 1)) / cols);
    const rowsN = Math.ceil(rs.length / cols);
    body.style.gridTemplateColumns = `repeat(${cols}, ${colW}cqw)`;
    body.style.gridAutoRows = `${Math.min(30, 40 / rowsN)}cqw`;
    body.style.setProperty('--fs', `${colW * 0.075}cqw`);
    body.innerHTML = rs.map(card).join('');
    if (flipped) body.querySelectorAll('.card').forEach((c) => c.classList.add('flipped'));
    const lo = Math.min(...rs.map((r) => r.rank)), hi = Math.max(...rs.map((r) => r.rank));
    now.hidden = false;
    now.innerHTML = lo === hi ? `<b>${lo}</b>位` : `<b>${lo}</b>位〜<b>${hi}</b>位`;
  }
  function drawCut(i: Intro, pl: PlateKey) {
    const rs = rowsOf(i, pl);
    const lo = Math.min(...rs.map((r) => r.rank)), hi = Math.max(...rs.map((r) => r.rank));
    cut.className = `icut ${CLS[pl]}`;
    cut.querySelector('.c1')!.textContent = `${PLATE_JA[pl]}プレート`;
    cut.querySelector('.c2')!.innerHTML = `<span>${lo === hi ? `${lo}位` : `${lo}位〜${hi}位`}</span><span class="box">2R アドバンテージ <b>${PLATE_ADV[pl]}○</b></span>`;
  }

  /** 静的に描く（初回・再接続・1つ戻る・組切替） */
  function paint(i: Intro, k: number) {
    timers.forEach(clearTimeout); timers = [];
    G.killTweensOf([cut, flash, body, title]);
    G.killTweensOf(body.querySelectorAll('.card, .in3'));
    G.set([cut, flash, body, title], { clearProps: 'all' });
    const steps = introSteps(i.rows);
    const s = steps[Math.min(k, steps.length - 1)]!;
    q('igrp').textContent = `${i.label}　選手発表`;
    q('isub').textContent = `${i.label}の参加者を発表します`;
    title.hidden = s.t !== 'title';
    cut.style.visibility = 'hidden';
    body.innerHTML = ''; now.hidden = true;
    if (s.t === 'cut') { drawCut(i, s.plate!); cut.style.visibility = 'visible'; }
    if (s.t === 'show' || s.t === 'flip') drawBatch(i, s.plate!, s.t === 'flip');
    if (s.t === 'end') { const last = [...PLATE_ORDER].reverse().find((p) => rowsOf(i, p).length); if (last) drawBatch(i, last, true); }
  }

  const sweep = () => G.fromTo(flash, { left: '-30cqw' }, { left: '130%', duration: 0.45, ease: 'power2.inOut' });
  /** 演出つきで 1 段進める（prevStep → i.step） */
  function advance(i: Intro) {
    const steps = introSteps(i.rows);
    const s = steps[Math.min(i.step, steps.length - 1)]!;
    const prevS = steps[Math.max(i.step - 1, 0)]!;
    paintHeader(i);
    G.killTweensOf([cut, flash, body]);
    G.killTweensOf(body.querySelectorAll('.card, .in3'));
    if (s.t === 'cut') {
      sweep();
      timers.push(window.setTimeout(() => {
        title.hidden = true; body.innerHTML = ''; now.hidden = true; drawCut(i, s.plate!); cut.style.visibility = 'visible';
        G.fromTo(cut, { xPercent: -100 }, { xPercent: 0, duration: 0.45, ease: 'power3.out' });
        G.fromTo(cut.children, { x: -60, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, stagger: 0.12, delay: 0.2, ease: 'power2.out' });
      }, 200));
    } else if (s.t === 'show') {
      const enter = () => {
        title.hidden = true; cut.style.visibility = 'hidden'; G.set(cut, { clearProps: 'all' });
        drawBatch(i, s.plate!, false);
        const cs = body.querySelectorAll('.card');
        G.fromTo(cs, { rotateY: 90, scale: 0.55, opacity: 0 }, { rotateY: 0, scale: 1, opacity: 1, duration: 0.7, ease: 'back.out(1.7)', stagger: cs.length > 5 ? 0.07 : 0.1 });
      };
      if (prevS.t === 'cut') G.to(cut, { xPercent: 100, duration: 0.35, ease: 'power3.in', onComplete: enter });
      else { sweep(); timers.push(window.setTimeout(enter, 200)); }
    } else if (s.t === 'flip') {
      const ins = body.querySelectorAll('.in3');
      G.to(ins, { rotateY: 180, duration: 0.8, ease: 'back.out(1.6)', stagger: ins.length > 5 ? 0.08 : 0,
        onComplete: () => { body.querySelectorAll('.card').forEach((c) => c.classList.add('flipped')); G.set(ins, { clearProps: 'transform' }); } });
    } else paint(i, i.step);
  }
  function paintHeader(i: Intro) { q('igrp').textContent = `${i.label}　選手発表`; q('isub').textContent = `${i.label}の参加者を発表します`; }

  return {
    el,
    apply(i, cue) {
      const prev = cur;
      cur = i;
      const forward = !!cue && cue.kind === 'introNext' && cue.step === i.step && !fast() && prev && prev.groupIndex === i.groupIndex && i.step > 0;
      if (forward) advance(i); else paint(i, i.step);
    },
  };
}
