// 表示画面へ送るデータの組み立て。ここで displayName / 席・得点だけを取り出す（本名・ふりがな・連絡先は触らない）。
import { apply, currentQuestionNo, readSeq, rank1R, remainingMs, replayTimer, selectorOf, type RoundState } from '../engine';
import type { DisplayCourse, DisplayPayload, DisplayRoundSeat, DisplaySeat } from '../shared/protocol';
import { COURSES, COURSE_NAME, courseDone, courseState, exr1Advancers, exr1State } from './flow';
import { selectedKey, TAB_STAGE } from './stages';
import { calcUnits, namesOf, r1Finalized, r1State, r2Key, r2QuestionNo, r2State, type AppData } from './store';

/** SF の結果発表の中身。順位は engine の順位そのもの（判定確定前なら「いま判定確定したら」の結果） */
export function sfRevealPlan(s: RoundState): { order: number[]; winners: number[]; tied: number[] } {
  const r = s.phase === 'main' ? apply(s, { type: 'abort' }) : s;
  const no = (id: string) => r.seats.find((x) => x.playerId === id)!.seatNo;
  const winners = r.seats.filter((x) => x.status === 'win').map((x) => x.seatNo);
  if (r.finalRanking) return { order: r.finalRanking.map(no), winners, tied: [] };
  // サドンデス待ち・実施中: engine の finish と同じ並び（勝ち抜け順 → 得点 → 1R順位）
  const order = [...r.seats]
    .sort((a, b) => Number(b.status === 'win') - Number(a.status === 'win') || (a.winOrder ?? 99) - (b.winOrder ?? 99) || b.score - a.score || a.r1Rank - b.r1Rank)
    .map((x) => x.seatNo);
  return { order, winners, tied: (r.sd?.players ?? r.sdPending?.players ?? []).map(no) };
}
/** 発表できるのはタイムアップ後（終了後も可） */
export const sfCanReveal = (s: RoundState) => s.kind === 'SF' && (s.timeUp || s.phase === 'done');

export function buildPayload(d: AppData, now = Date.now()): DisplayPayload {
  const byId = new Map(d.players.map((p) => [p.id, p]));
  const rk = rank1R(r1State(d));
  if (d.ui.tab === 'r2' && d.groups) {
    const gi = Math.min(d.ui.group, d.groups.length - 1);
    const s = r2State(d, gi);
    if (s) {
      const seatNoOf = (id: string) => s.seats.find((x) => x.playerId === id)?.seatNo ?? 0;
      const seats: DisplaySeat[] = s.seats.map((x) => ({
        seatNo: x.seatNo,
        ...namesOf(byId.get(x.playerId)),
        plate: rk.plates[x.playerId] ?? null,
        status: x.status, o: x.o, x: x.x, winOrder: x.winOrder,
        isHolder: s.holder === x.playerId,
      }));
      return {
        v: 1, at: now, stage: 'r2',
        r2: {
          groupIndex: gi, groupCount: d.groups.length, label: `第${gi + 1}組`,
          phase: s.phase, seatsToWin: s.seatsToWin,
          winCount: s.seats.filter((x) => x.status === 'win').length,
          questionCount: s.questionCount, questionNo: r2QuestionNo(d, gi) ?? 0, readSeq: readSeq(s), seats,
          sdPlayers: (s.sd?.players ?? s.sdPending?.players ?? []).map(seatNoOf),
          finalRanking: s.finalRanking ? s.finalRanking.map(seatNoOf) : null,
          ...(s.sd && !s.sd.finished ? { sdRemaining: s.sd.maxQuestions - s.sd.questionCount } : {}),
          ...(d.ui.resultClosed === r2Key(gi) ? { resultClosed: true } : {}),
        },
      };
    }
  }
  const stage = TAB_STAGE[d.ui.tab];
  if (stage && stage !== 'r2') {
    const units = calcUnits(d).filter((u) => u.ref.stage === stage);
    const key = selectedKey(d, stage);
    const c = units.find((u) => u.ref.key === key);
    if (c) {
      const s = c.state;
      const seatNoOf = (id: string) => s.seats.find((x) => x.playerId === id)?.seatNo ?? 0;
      const selector = s.kind === '3R-C' && s.phase === 'main' ? selectorOf(s) : null;
      const seats: DisplayRoundSeat[] = s.seats.map((x) => ({
        seatNo: x.seatNo, ...namesOf(byId.get(x.playerId)),
        plate: rk.plates[x.playerId] ?? null, status: x.status, o: x.o, x: x.x, winOrder: x.winOrder, isHolder: false,
        score: x.score, c: x.c, w: x.w, rest: x.rest, isSelector: selector === x.playerId,
      }));
      const t = replayTimer(c.ref.timer);
      return {
        v: 1, at: now, stage: 'round',
        round: {
          kind: s.kind as Exclude<typeof s.kind, '2R'>, unitKey: c.ref.key, label: c.ref.label,
          unitIndex: units.indexOf(c), unitCount: units.length, phase: s.phase, seatsToWin: s.seatsToWin,
          winCount: s.seats.filter((x) => x.status === 'win').length, questionCount: s.questionCount,
          questionNo: currentQuestionNo(s), readSeq: readSeq(s),
          seats, sdPlayers: (s.sd?.players ?? s.sdPending?.players ?? []).map(seatNoOf),
          finalRanking: s.finalRanking ? s.finalRanking.map(seatNoOf) : null,
          ...(s.sd && !s.sd.finished ? { sdRemaining: s.sd.maxQuestions - s.sd.questionCount } : {}),
          ...(d.ui.resultClosed === c.ref.key ? { resultClosed: true } : {}),
          ...(s.kind === '3R-C' ? { envelopes: s.envelopes.map((e) => ({ id: e.id, questionNo: e.questionNo, initial: e.initial, used: e.used, current: e.id === s.currentEnvelope })) } : {}),
          ...(sfCanReveal(s) && d.ui.sfRevealed?.includes(c.ref.key) ? { sfReveal: sfRevealPlan(s) } : {}),
          ...(s.kind === 'SF' ? { timer: { started: t.started, running: t.running && !s.timeUp, timeUp: s.timeUp, inputClosed: s.inputClosed, remainingMs: s.timeUp ? 0 : remainingMs(t, now), sentAt: now } } : {}),
        },
      };
    }
    if (stage === 'r3') {
      const cs = courseState(d);
      if (cs) {
        const who = (id: string) => namesOf(byId.get(id));
        const course: DisplayCourse = {
          capacity: cs.capacity, chosenCount: Object.keys(cs.chosen).length, total: cs.order.length,
          current: cs.current as DisplayCourse['current'], done: courseDone(d), overflow: cs.overflow as DisplayCourse['overflow'],
          courses: COURSES.map((id) => {
            const members = cs.order.filter((p) => cs.chosen[p] === id);
            return { id, name: COURSE_NAME[id], remaining: cs.capacity - members.length, members: members.map(who) };
          }),
        };
        return { v: 1, at: now, stage: 'course', course };
      }
    }
    if (stage === 'exr') {
      const es = exr1State(d);
      if (es) {
        return { v: 1, at: now, stage: 'exr1', exr1: { finalized: es.finalized, advancers: es.finalized ? exr1Advancers(d).map((id) => namesOf(byId.get(id))) : [] } };
      }
    }
  }
  if (d.ui.tab === 'r1' || d.ui.tab === 'r2') {
    const fin = r1Finalized(d);
    return {
      v: 1, at: now, stage: 'r1',
      r1: {
        finalized: fin,
        rows: fin
          ? rk.order.map((id) => ({
              rank: rk.ranks[id]!, ...namesOf(byId.get(id)), plate: rk.plates[id]!,
            }))
          : [],
      },
    };
  }
  return { v: 1, at: now, stage: 'idle' };
}
