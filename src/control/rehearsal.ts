// リハーサル用: ダミー参加者・ランダム点数・早押しの自動進行。乱数は注入でき、テストでは固定できる。
import { COURSE_QUESTION_NUMBERS, canAnswer, dispatchScore, unassigned as unassignedOf } from '../engine';
import type { ParsedPlayer } from './csv';
import {
  calcUnits, makeGroups, r1Dispatch, r1Finalized, r1State, r2Key, uDispatch, uState, uTimer, type AppData,
} from './store';
import { courseDispatch, courseDone, courseRoll, courseState, create3R, createExr2, createF, createSF, exr1Init, exr1State, stageReady } from './flow';

export type Rng = () => number;
const AFF = ['沼津東高OB', '静岡大学', '三島北高', '富士宮クイズ会', '沼津市役所', '駿河湾研究会', '東海クイズ研', '港町サークル'];
const pick = <T>(a: T[], r: Rng) => a[Math.floor(r() * a.length)];

export function dummyPlayers(n = 60, rng: Rng = Math.random): ParsedPlayer[] {
  return Array.from({ length: n }, (_, i) => {
    const no = String(i + 1).padStart(2, '0');
    return { realName: `リハ太郎${no}`, kana: `りはたろう${no}`, displayName: `リハ${no}`, affiliation: pick(AFF, rng), contact: `rehearsal${no}@example.invalid` };
  });
}

/** 未入力の参加者（欠席以外）に 20〜95 点をランダムで入れる */
export function randomScores(d: AppData, rng: Rng = Math.random): AppData {
  let out = d;
  const s = r1State(d);
  for (const p of d.players) {
    if (p.absent || s.scores[p.id] !== undefined) continue;
    out = r1Dispatch(out, { type: 'setScore', playerId: p.id, score: 20 + Math.floor(rng() * 76) });
  }
  return out;
}

/** ユニットを1手だけ進める（○65%・×30%・スルー5%）。進められなければ同じ d を返す */
export function autoStepKey(d: AppData, key: string, rng: Rng = Math.random): AppData {
  const s = uState(d, key);
  if (!s || s.phase === 'done' || s.finalized) return d;
  if (s.phase === 'needSD') return uDispatch(d, key, { type: 'sdStart' });
  if (s.kind === '3R-C' && s.phase === 'main' && !s.currentEnvelope) {
    const e = s.envelopes.find((x) => !x.used);
    if (e) return uDispatch(d, key, { type: 'selectEnvelope', envelopeId: e.id });
  }
  const ids = s.phase === 'sd'
    ? s.sd!.players.filter((id) => !s.sd!.winners.includes(id) && !s.sd!.losers.includes(id))
    : s.seats.filter((x) => canAnswer(s, x.playerId)).map((x) => x.playerId);
  if (!ids.length || (s.phase === 'main' && s.inputClosed)) return d;
  const r = rng();
  if (r < 0.05) return uDispatch(d, key, { type: 'through' });
  return uDispatch(d, key, { type: r < 0.7 ? 'correct' : 'wrong', playerId: pick(ids, rng) });
}
export const autoStep = (d: AppData, gi: number, rng: Rng = Math.random) => autoStepKey(d, r2Key(gi), rng);

/** ユニットが終了（done）するまで進める。暴走防止に上限あり。SFは時間切れ→判定確定まで */
export function autoRunKey(d: AppData, key: string, rng: Rng = Math.random, max = 3000): AppData {
  let cur = d;
  const isSF = uState(d, key)?.kind === 'SF';
  for (let i = 0; i < max; i++) {
    const st = uState(cur, key);
    if (isSF && st && st.phase === 'main') {
      if (!st.timeUp && st.questionCount >= 30) cur = uDispatch(cur, key, { type: 'timeUp' });
      else if (st.inputClosed) return uDispatch(cur, key, { type: 'abort' });
    }
    const next = autoStepKey(cur, key, rng);
    if (next === cur) break;
    cur = next;
  }
  return cur;
}
export const autoRun = (d: AppData, gi: number, rng: Rng = Math.random, max = 3000) => autoRunKey(d, r2Key(gi), rng, max);

export function randomExr1(d: AppData, rng: Rng = Math.random): AppData {
  const init = exr1Init(d);
  if (!init) return d;
  let ev = d.exr1Events;
  const s = exr1State(d)!;
  for (const e of init.entries) if (s.scores[e.playerId] === undefined) ev = dispatchScore(init, ev, { type: 'setScore', playerId: e.playerId, score: Math.floor(rng() * 11) });
  return { ...d, exr1Events: ev };
}

/** 次に進めるべきことを1段階だけ自動で行い、確定まで進める（通しリハーサル用）。何もできなければ同じ d */
export function autoAdvance(d: AppData, rng: Rng = Math.random): AppData {
  if (!d.players.length) return d; // 参加者は別ボタンで追加
  if (!r1Finalized(d)) return r1Dispatch(randomScores(d, rng), { type: 'finalize' });
  if (!d.groups) return makeGroups(d, Math.max(1, Math.ceil(d.players.filter((p) => !p.absent).length / 12)));
  const unfinished = calcUnits(d).find((u) => !u.state.finalized);
  if (unfinished) {
    let cur = autoRunKey(d, unfinished.ref.key, rng);
    return uDispatch(cur, unfinished.ref.key, { type: 'finalize' });
  }
  const ready = stageReady(d);
  if (ready.r3 && !d.units.some((u) => u.kind.startsWith('3R'))) {
    let cur = d;
    for (let i = 0; i < 10 && !courseDone(cur); i++) {
      const r = courseRoll(cur, rng);
      if (r) cur = r.data;
      const cs = courseState(cur)!;
      if (cs.current) {
        // 希望者は未割当者からランダム（約6割）。定員超過の優先順位処理もここで通る
        unassignedOf(cs).forEach((id) => { if (rng() < 0.6) cur = courseDispatch(cur, { type: 'courseWish', playerId: id }); });
        cur = courseDispatch(cur, { type: 'courseConfirm' });
      }
    }
    return create3R({ ...cur, envelopes: cur.envelopes.length ? cur.envelopes : Array.from({ length: 30 }, (_, i) => ({ id: `e${i + 1}`, questionNo: COURSE_QUESTION_NUMBERS['3R-C'].envelopeFirst + i, initial: `リハ${i + 1}` })) });
  }
  if (ready.exr && !d.units.some((u) => u.kind === 'ExR2')) {
    const e = exr1State(d);
    if (!e?.finalized) return dispatchScoreFinal(randomExr1(d, rng));
    return createExr2(d);
  }
  if (ready.sf && !d.units.some((u) => u.kind === 'SF')) return createSF(d);
  if (ready.f && !d.units.some((u) => u.kind === 'F')) return createF(d);
  return d;
}
function dispatchScoreFinal(d: AppData): AppData {
  const init = exr1Init(d);
  return init ? { ...d, exr1Events: dispatchScore(init, d.exr1Events, { type: 'finalize' }) } : d;
}
