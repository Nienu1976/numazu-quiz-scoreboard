// ラウンド間の受け渡し（rules_spec §11）。確定済みの結果から、次のラウンドのユニットを作る純関数群。
import {
  courseMembers, courseDone as engineCourseDone, dispatchCourse, openCourses, exr1Result, initExR1, rank1R, replayCourses, replayScore, sfGroups, undo,
  type CourseInit, type CourseState, type Event, type RoundState, type ScoreRoundState,
} from '../engine';
import { r1State, calcUnits, type AppData, type EnvelopeDef, type Stage, type Unit } from './store';

export const COURSES = ['A', 'B', 'C'] as const;
export const COURSE_KIND = { A: '3R-A', B: '3R-B', C: '3R-C' } as const;
export const COURSE_NAME: Record<string, string> = { A: 'Aコース 7up-down', B: 'Bコース 7by7', C: 'Cコース Initial7' };

const finalizedStates = (d: AppData, stage: Stage) => calcUnits(d).filter((u) => u.ref.stage === stage).map((u) => u.state);
const allFinalized = (sts: RoundState[]) => sts.length > 0 && sts.every((s) => s.finalized);

/** そのユニットの勝ち抜け者（抜け順）と、それ以外（敗者） */
export function outcome(s: RoundState): { winners: { playerId: string; winOrder: number }[]; losers: string[] } {
  const winners = s.seats.filter((x) => x.status === 'win').sort((a, b) => a.winOrder! - b.winOrder!).map((x) => ({ playerId: x.playerId, winOrder: x.winOrder! }));
  return { winners, losers: s.seats.filter((x) => x.status !== 'win').map((x) => x.playerId) };
}

// ---- 利用可能な段階 ----
export const stageReady = (d: AppData): Record<Stage, boolean> => {
  const has = (k: string) => d.units.some((u) => u.kind.startsWith(k));
  return {
    r2: !!d.groups,
    r3: allFinalized(finalizedStates(d, 'r2')),
    exr: allFinalized(finalizedStates(d, 'r3')) && d.units.filter((u) => u.kind.startsWith('3R')).length === 3,
    sf: d.units.some((u) => u.kind === 'ExR2' && u.events.some((e) => e.type === 'finalize')),
    f: allFinalized(finalizedStates(d, 'sf')) && d.units.filter((u) => u.kind === 'SF').length === 2 && has('SF'),
  };
};

// ---- 3R コース選択 ----
export function courseInit(d: AppData): CourseInit | null {
  const r2 = calcUnits(d).filter((u) => u.ref.stage === 'r2');
  if (!allFinalized(r2.map((u) => u.state))) return null;
  const rk = rank1R(r1State(d));
  const players = r2.flatMap((u) => outcome(u.state).winners.map((w) => ({ playerId: w.playerId, r1Rank: rk.ranks[w.playerId] ?? 999, r2WinOrder: w.winOrder })));
  return { players, courses: [...COURSES] };
}
export function courseState(d: AppData): CourseState | null {
  const i = courseInit(d);
  return i ? replayCourses(i, d.courseEvents) : null;
}
export function courseDispatch(d: AppData, ev: Event): AppData {
  const i = courseInit(d);
  if (!i || d.units.some((u) => u.kind.startsWith('3R'))) return d;
  const next = dispatchCourse(i, d.courseEvents, ev);
  return next === d.courseEvents ? d : { ...d, courseEvents: next };
}
export const courseUndo = (d: AppData): AppData => (d.units.some((u) => u.kind.startsWith('3R')) ? d : { ...d, courseEvents: undo(d.courseEvents) });
export function courseDone(d: AppData): boolean {
  const s = courseState(d);
  return !!s && engineCourseDone(s);
}
/**
 * ルーレットを回す: 未確定コースからランダムに1つ決めて courseRoll として記録する。
 * forced（A/Bで止める手動指定）も未確定コースのみ有効。乱数はここ（エンジン外）で1回だけ引く。
 * 戻り値の cueIndex は表示側ルーレットの止まるコース番号（COURSES の添字）。受け付けない場合は null。
 */
export function courseRoll(d: AppData, rng: () => number = Math.random, forced?: string): { data: AppData; cueIndex: number } | null {
  const s = courseState(d);
  if (!s || s.current) return null;
  const open = openCourses(s);
  if (open.length < 2) return null;
  const course = forced ?? open[Math.min(open.length - 1, Math.floor(rng() * open.length))];
  const data = courseDispatch(d, { type: 'courseRoll', course });
  return data === d ? null : { data, cueIndex: (COURSES as readonly string[]).indexOf(course) };
}

/** コース選択の結果から A/B/C の3ユニットを作る（席順 = 1R順位順） */
export function create3R(d: AppData): AppData {
  const s = courseState(d);
  if (!s || !courseDone(d) || d.units.some((u) => u.kind.startsWith('3R'))) return d;
  const rk = rank1R(r1State(d));
  const units: Unit[] = COURSES.map((c) => ({
    id: `3R-${c}`, kind: COURSE_KIND[c], label: `${c}コース`, timer: [], events: [],
    seats: courseMembers(s, c).sort((a, b) => (rk.ranks[a] ?? 999) - (rk.ranks[b] ?? 999)),
  }));
  return { ...d, units: [...d.units, ...units] };
}

// ---- ExR ----
export function exr1Init(d: AppData) {
  if (!stageReady(d).exr) return null;
  const rk = rank1R(r1State(d));
  const losers = calcUnits(d).filter((u) => u.ref.stage === 'r2' || u.ref.stage === 'r3').flatMap((u) => outcome(u.state).losers);
  return initExR1(losers.map((id) => ({ playerId: id, entryNo: rk.ranks[id] ?? 999, r1Rank: rk.ranks[id] ?? 999 })));
}
export function exr1State(d: AppData): ScoreRoundState | null {
  const i = exr1Init(d);
  return i ? replayScore(i, d.exr1Events) : null;
}
export function exr1Advancers(d: AppData): string[] {
  const s = exr1State(d);
  return s ? exr1Result(s).advancers : [];
}
export function createExr2(d: AppData): AppData {
  const s = exr1State(d);
  if (!s?.finalized || d.units.some((u) => u.kind === 'ExR2')) return d;
  const rk = rank1R(r1State(d));
  const seats = exr1Advancers(d).sort((a, b) => (rk.ranks[a] ?? 999) - (rk.ranks[b] ?? 999));
  return { ...d, units: [...d.units, { id: 'ExR2', kind: 'ExR2', label: 'ExR phase2', seats, events: [], timer: [] }] };
}

// ---- SF ----
export function createSF(d: AppData): AppData {
  if (!stageReady(d).sf || d.units.some((u) => u.kind === 'SF')) return d;
  const rk = rank1R(r1State(d));
  const cand = (id: string, winOrder: number) => ({ playerId: id, winOrder, r1Rank: rk.ranks[id] ?? 999 });
  const calc = calcUnits(d);
  const r3 = calc.filter((u) => u.ref.stage === 'r3').flatMap((u) => outcome(u.state).winners.map((w) => cand(w.playerId, w.winOrder)));
  const exr = calc.filter((u) => u.ref.stage === 'exr').flatMap((u) => outcome(u.state).winners.map((w) => cand(w.playerId, w.winOrder)));
  const { groups } = sfGroups(r3, exr);
  const units: Unit[] = groups.map((seats, i) => ({ id: `SF-${i + 1}`, kind: 'SF', label: `SF 第${i + 1}組`, seats, events: [], timer: [] }));
  return { ...d, units: [...d.units, ...units] };
}

// ---- F ----
export function createF(d: AppData): AppData {
  if (!stageReady(d).f || d.units.some((u) => u.kind === 'F')) return d;
  const rk = rank1R(r1State(d));
  const seats = calcUnits(d).filter((u) => u.ref.stage === 'sf').flatMap((u) => outcome(u.state).winners.map((w) => w.playerId))
    .sort((a, b) => (rk.ranks[a] ?? 999) - (rk.ranks[b] ?? 999));
  return { ...d, units: [...d.units, { id: 'F', kind: 'F', label: '決勝', seats, events: [], timer: [] }] };
}

/** 段階のやり直し: その段階以降のユニットがすべて未開始のときだけ、ユニットを作る前の状態に戻す */
export function uncreate(d: AppData, stage: 'r3' | 'exr' | 'sf' | 'f'): AppData {
  const order: Stage[] = ['r3', 'exr', 'sf', 'f'];
  const later = order.slice(order.indexOf(stage));
  const target = d.units.filter((u) => later.includes(calcStage(u)));
  if (target.some((u) => u.events.length)) return d;
  return { ...d, units: d.units.filter((u) => !later.includes(calcStage(u))), ...(stage === 'exr' ? {} : {}) };
}
const calcStage = (u: Unit): Stage => (u.kind.startsWith('3R') ? 'r3' : u.kind === 'ExR2' ? 'exr' : u.kind === 'SF' ? 'sf' : 'f');

// ---- 封筒（3R-C） ----
export function parseEnvelopesCsv(rows: string[][]): EnvelopeDef[] {
  const body = rows.length && Number.isNaN(Number(rows[0][0])) ? rows.slice(1) : rows;
  return body.filter((r) => r[0]?.trim() && r[1]?.trim()).map((r, i) => ({ id: `e${i + 1}`, questionNo: Number(r[0]) || i + 1, initial: r[1].trim() }));
}
