// 準決勝の残り時間（3D・軽量2Dで共通の HUD）。港の船体の板に、札めくりの数字と「1マス＝1分」の魚箱7個。
// 時計塔（3D）は飾りと灯、読むのはこの板。タイムアップは短く見せてから畳み、札を主役にする。
import './sfClock.css';
import { SF_DURATION_MS } from '../engine/timer';
import type { DisplayRound } from '../shared/protocol';
import { SF_FOLD_MS, SF_TIMEUP_HOLD_MS } from './sfShow';

type Timer = NonNullable<DisplayRound['timer']>;

export interface SfClock {
  /** t が無ければ消す。timeUpNow はタイムアップの瞬間（cue）。それ以外のタイムアップ済みは出さない（再読み込み） */
  update(t: Timer | undefined, o?: { key: string; timeUpNow: boolean; done: boolean }): void;
}

export function createSfClock(stage: HTMLElement): SfClock {
  const lite = /[?&]lite=1/.test(location.search) || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = `sfclock${lite ? ' lite' : ''}`;
  el.innerHTML = `<i class="rp l"></i><i class="rp r"></i>
    <div class="sfc-board"><div class="sfc-main"><div class="sfc-label"></div><div class="sfc-time"></div></div>
    <div class="sfc-crates">${'<span><i></i></span>'.repeat(7)}</div></div>
    <div class="sfc-up">タイムアップ</div>`;
  const frame = document.createElement('div');
  frame.className = `sfframe${lite ? ' lite' : ''}`;
  stage.append(el, frame);
  const label = el.querySelector<HTMLElement>('.sfc-label')!;
  const time = el.querySelector<HTMLElement>('.sfc-time')!;
  const fills = Array.from(el.querySelectorAll<HTMLElement>('.sfc-crates i'));

  let tick: number | undefined;
  let fold: number[] = [];
  let upKey: string | null = null; // タイムアップ表示中の組
  let shown = '';
  const stopFold = () => { fold.forEach(clearTimeout); fold = []; upKey = null; el.classList.remove('up', 'folding'); };
  const hide = () => { window.clearInterval(tick); el.classList.remove('on'); frame.classList.remove('on'); shown = ''; };

  function draw(t: Timer) {
    const rem = Math.max(0, t.remainingMs - (t.running ? Date.now() - t.sentAt : 0));
    const sec = Math.ceil(rem / 1000);
    const paused = t.started && !t.running;
    const phase = !t.started ? '' : sec <= 10 ? 'last' : sec <= 60 ? 'warn' : '';
    const text = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    el.classList.toggle('warn', phase === 'warn');
    el.classList.toggle('last', phase === 'last');
    el.classList.toggle('paused', paused);
    frame.classList.toggle('on', phase === 'last' && !paused);
    frame.classList.toggle('dim', sec % 2 === 0); // 1秒ごとに打つ（CSS アニメーションは使わない）
    const word = paused ? '一時<br>停止中' : !t.started ? '制限<br>時間' : phase === 'last' ? '10秒<br>以内' : phase === 'warn' ? '1分<br>以内' : '残り';
    if (label.innerHTML !== word) label.innerHTML = word;
    if (text !== shown) {
      // 変わった桁だけ札をめくる
      const prev = shown;
      shown = text;
      time.innerHTML = [...text].map((c, i) => (c === ':' ? '<span class="sfc-colon">:</span>' : `<span class="sfc-d${prev && prev[i] !== c ? ' flip' : ''}">${c}</span>`)).join('');
    }
    fills.forEach((f, k) => { f.style.width = `${Math.min(1, Math.max(0, (rem - k * 60_000) / (SF_DURATION_MS / 7))) * 100}%`; });
  }

  return {
    update(t, o) {
      if (!t || !o) { stopFold(); hide(); return; }
      if (t.timeUp || o.done) {
        window.clearInterval(tick);
        frame.classList.remove('on');
        if (upKey === o.key) return; // 「タイムアップ」を表示中（最後の1問の判定などの再送）
        stopFold();
        if (!t.timeUp || !o.timeUpNow) { hide(); return; }
        upKey = o.key;
        el.classList.add('on', 'up');
        fold.push(window.setTimeout(() => el.classList.add('folding'), SF_TIMEUP_HOLD_MS));
        fold.push(window.setTimeout(() => { stopFold(); hide(); }, SF_TIMEUP_HOLD_MS + (lite ? 0 : SF_FOLD_MS)));
        return;
      }
      stopFold();
      window.clearInterval(tick);
      el.classList.add('on');
      draw(t);
      tick = window.setInterval(() => draw(t), 100);
    },
  };
}
