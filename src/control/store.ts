// 操作画面の状態。保存するのは「参加者＋全イベント列」だけ。表示用の状態は毎回エンジンで再計算する。
import {
  apply, createRound, init1R, replay, replayScore, rank1R, canFinalize, modGroups, currentQuestionNo, questionBaseAfter, QUESTION_BASE_PAPER,
  PLATE_INITIAL_O, undo, unfinalize, dispatch, dispatchScore,
  type Event, type PressKind, type RoundInit, type RoundState, type ScoreRoundState, type TimerEvent,
} from '../engine';
import type { ParsedPlayer } from './csv';
import { getMode, storageKeyOf } from './mode';

export interface Player {
  id: string; entryNo: number; displayName: string; affiliation: string;
  /** 表示名の2行目（本名を使う人の「名前」）。古いデータには無い */
  displayName2?: string;
  realName: string; kana: string; contact: string; absent: boolean;
}
export type Tab = 'players' | 'r1' | 'r2' | 'r3' | 'exr' | 'sf' | 'f';
export interface EnvelopeDef { id: string; questionNo: number; initial: string }
/** 3R以降の対戦ユニット（コース・ExR2・SF各組・F） */
export interface Unit { id: string; kind: PressKind; label: string; seats: string[]; events: Event[]; seatsToWin?: number; timer: TimerEvent[] }

export interface AppData {
  v: 1;
  nextNo: number;
  players: Player[];
  r1Events: Event[];
  groupCount: number;
  /** 2R 組分け。groups[組][席] = playerId（席順） */
  groups: string[][] | null;
  r2Events: Event[][];
  /** 2R の組のプレイ順（groups の添字）。通し問題番号はこの順に積み上げる */
  r2Order: number[];
  /** 3R コース選択（chooseCourse イベント列） */
  courseEvents: Event[];
  /** 3R〜F の対戦ユニット（作成順＝プレイ順）。2R は groups/r2Events 側 */
  units: Unit[];
  /** ExR phase1（正解数入力） */
  exr1Events: Event[];
  /** 3R-C の封筒（問題番号＋冒頭1単語） */
  envelopes: EnvelopeDef[];
  /**
   * resultClosed: 表示画面の「セット結果」を閉じたユニットの key。
   * sfRevealed: 「結果発表」を押した準決勝の組の key（見せ方の状態なのでイベント列には入れない。1手戻すの対象外）
   */
  ui: { tab: Tab; group: number; unit?: Record<string, string>; resultClosed?: string; sfRevealed?: string[] };
}

export const STORAGE_KEY = 'numazu-quiz-control-v1';

export const emptyData = (): AppData => ({
  v: 1, nextNo: 1, players: [], r1Events: [], groupCount: 5, groups: null, r2Events: [], r2Order: [], courseEvents: [], units: [], exr1Events: [], envelopes: [], ui: { tab: 'players', group: 0 },
});

/** 保存データ（localStorage・バックアップJSON・IndexedDB共通）を検証して AppData に整える。不正なら null */
export function normalizeData(raw: unknown): AppData | null {
  const d = raw as AppData | null;
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.players) || !Array.isArray(d.r1Events)) return null;
  const players = d.players.map((p) => {
    const o = p as Player & { ki?: string }; // 旧データ（卒業期 ki）→ 所属 affiliation
    const { ki, ...rest } = o;
    const out = { ...rest, affiliation: o.affiliation ?? ki ?? '' };
    if (typeof out.displayName2 !== 'string') delete out.displayName2;
    return out;
  });
  return { ...emptyData(), ...d, players };
}

export function loadData(storage: Pick<Storage, 'getItem'> = localStorage, key = storageKeyOf(getMode())): AppData {
  try {
    const raw = storage.getItem(key);
    return (raw && normalizeData(JSON.parse(raw))) || emptyData();
  } catch { return emptyData(); }
}
export function saveData(d: AppData, storage: Pick<Storage, 'setItem'> = localStorage, key = storageKeyOf(getMode())) {
  try { storage.setItem(key, JSON.stringify(d)); } catch { /* 容量/無効時は黙って続行（画面は動く） */ }
}

// ---- 参加者 ----
/** 表示画面へ送る名前（2行目は有る人だけ） */
export const namesOf = (p: Player | undefined) => ({ displayName: p?.displayName ?? '', ...(p?.displayName2 ? { displayName2: p.displayName2 } : {}) });
/** 操作画面・記録CSV用の1行表記 */
export const fullName = (p: { displayName: string; displayName2?: string }) => (p.displayName2 ? `${p.displayName} ${p.displayName2}` : p.displayName);
export const r1Finalized = (d: AppData) => d.r1Events.some((e) => e.type === 'finalize');

export function addPlayers(d: AppData, list: ParsedPlayer[]): AppData {
  if (r1Finalized(d)) return d; // 1R確定後は追加しない（順位が決まっているため）
  let no = d.nextNo;
  const added: Player[] = list.map((p) => ({ ...p, id: `p${no}`, entryNo: no++, absent: false }));
  return { ...d, nextNo: no, players: [...d.players, ...added] };
}
export function updatePlayer(d: AppData, id: string, patch: Partial<Pick<Player, 'displayName' | 'displayName2' | 'affiliation' | 'realName' | 'kana' | 'contact' | 'absent'>>): AppData {
  if (patch.absent !== undefined && r1Finalized(d)) return d;
  return { ...d, players: d.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}
export function removePlayer(d: AppData, id: string): AppData {
  if (r1Finalized(d)) return d;
  return { ...d, players: d.players.filter((p) => p.id !== id), r1Events: d.r1Events.filter((e) => !('playerId' in e) || e.playerId !== id) };
}

// ---- 1R ----
export function r1State(d: AppData): ScoreRoundState {
  const init = init1R(d.players.map((p) => ({ playerId: p.id, entryNo: p.entryNo, absent: p.absent })));
  return replayScore(init, d.r1Events);
}
export function r1Dispatch(d: AppData, ev: Event): AppData {
  const init = init1R(d.players.map((p) => ({ playerId: p.id, entryNo: p.entryNo, absent: p.absent })));
  const r1Events = dispatchScore(init, d.r1Events, ev); // 状態が変わるときだけ記録 (R-01)
  return r1Events === d.r1Events ? d : { ...d, r1Events };
}
export const r1Undo = (d: AppData): AppData => ({ ...d, r1Events: undo(d.r1Events) });
/** 確定取消は組分け前だけ（次ラウンドとの不整合防止 §1.2） */
export const r1Unfinalize = (d: AppData): AppData => (d.groups ? d : { ...d, r1Events: unfinalize(d.r1Events) });

// ---- 2R ----
export const defaultGroupCount = (n: number) => Math.max(1, Math.ceil(n / 12));

export function makeGroups(d: AppData, groupCount: number): AppData {
  const s = r1State(d);
  if (!s.finalized) return d;
  const order = rank1R(s).order;
  const groups = modGroups(order, Math.max(1, Math.min(groupCount, order.length || 1)));
  return { ...d, groupCount, groups, r2Events: groups.map(() => []), r2Order: groups.map((_, i) => i) };
}
export const resetGroups = (d: AppData): AppData => ({ ...d, groups: null, r2Events: [], r2Order: [] });

/** 席の入れ替え（どちらの組も未開始のときだけ） */
export function swapSeats(d: AppData, a: [number, number], b: [number, number]): AppData {
  if (!d.groups) return d;
  if (d.r2Events[a[0]]?.length || d.r2Events[b[0]]?.length) return d;
  const groups = d.groups.map((g) => [...g]);
  const t = groups[a[0]][a[1]];
  groups[a[0]][a[1]] = groups[b[0]][b[1]];
  groups[b[0]][b[1]] = t;
  return { ...d, groups };
}

/** 組のプレイ順（r2Order。欠けていれば添字順で補う） */
export function playOrder(d: AppData): number[] {
  const n = d.groups?.length ?? 0;
  const o = (d.r2Order ?? []).filter((g) => g >= 0 && g < n);
  for (let i = 0; i < n; i++) if (!o.includes(i)) o.push(i);
  return o;
}
/** プレイ順の入れ替え（1つでも開始済みなら不可） */
export function moveInOrder(d: AppData, gi: number, dir: -1 | 1): AppData {
  if (d.r2Events.some((e) => e.length)) return d;
  const o = playOrder(d);
  const i = o.indexOf(gi);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return d;
  [o[i], o[j]] = [o[j], o[i]];
  return { ...d, r2Order: o };
}

// ---- 早押しユニット共通（2R各組・3R各コース・ExR2・SF各組・F を同じ形で扱う） ----
export type Stage = 'r2' | 'r3' | 'exr' | 'sf' | 'f';
export interface PressRef {
  key: string; kind: PressKind; label: string; stage: Stage;
  seats: string[]; events: Event[]; seatsToWin?: number; timer: TimerEvent[];
}
const stageOfKind = (k: PressKind): Stage => (k === '2R' ? 'r2' : k.startsWith('3R') ? 'r3' : k === 'ExR2' ? 'exr' : k === 'SF' ? 'sf' : 'f');
export const stageOfTab = (t: Tab): Stage | null => (t === 'players' || t === 'r1' ? null : (t as Stage));

/** プレイ順（2R→3R→ExR→SF→F）に並べた全ユニット。通し問題番号はこの順に連結する */
export function pressRefs(d: AppData): PressRef[] {
  const r2: PressRef[] = d.groups
    ? playOrder(d).map((gi) => ({ key: `2R:${gi}`, kind: '2R' as const, label: `第${gi + 1}組`, stage: 'r2' as const, seats: d.groups![gi], events: d.r2Events[gi] ?? [], timer: [] }))
    : [];
  const rest: PressRef[] = (d.units ?? []).map((u) => ({ key: u.id, kind: u.kind, label: u.label, stage: stageOfKind(u.kind), seats: u.seats, events: u.events, seatsToWin: u.seatsToWin, timer: u.timer ?? [] }));
  return [...r2, ...rest];
}

function initOf(d: AppData, ref: PressRef, questionBase: number, envelopeBase: number): RoundInit {
  const rk = rank1R(r1State(d));
  return {
    kind: ref.kind,
    questionBase,
    envelopeBase,
    seatsToWin: ref.seatsToWin,
    envelopes: ref.kind === '3R-C' ? d.envelopes : undefined,
    entries: ref.seats.map((id) => {
      const plate = rk.plates[id];
      return { playerId: id, r1Rank: rk.ranks[id] ?? 999, initialO: ref.kind === '2R' && plate ? PLATE_INITIAL_O[plate] : 0 };
    }),
  };
}

export interface UnitCalc { ref: PressRef; init: RoundInit; state: RoundState }
/** 全ユニットを順に再計算（通し問題番号の連結つき） */
let calcMemo: { deps: unknown[]; out: UnitCalc[] } | null = null;
export function calcUnits(d: AppData): UnitCalc[] {
  // 更新は常に不変更新なので、元データの参照が同じなら前回の再計算結果を使い回せる
  const deps = [d.players, d.r1Events, d.groups, d.r2Events, d.r2Order, d.units, d.envelopes];
  if (calcMemo && calcMemo.deps.every((x, i) => x === deps[i])) return calcMemo.out;
  let base = QUESTION_BASE_PAPER;
  let envBase = 0;
  const out = pressRefs(d).map((ref) => {
    const init = initOf(d, ref, base, envBase);
    const state = replay(init, ref.events);
    base = questionBaseAfter(state);
    envBase += state.envelopeReads.length;
    return { ref, init, state };
  });
  calcMemo = { deps, out };
  return out;
}
/** 判定（正解・誤答・スルー・欠番）が済んだ最後の通し問題番号。早押しがまだ無ければ 100（ペーパー分）。スラッシュの投影に使う */
export const lastJudgedQno = (d: AppData): number => Math.max(QUESTION_BASE_PAPER, ...calcUnits(d).map((u) => questionBaseAfter(u.state)));
/** 取り消して欠番にした通し問題番号（全ユニット） */
export const voidedQnos = (d: AppData): number[] => calcUnits(d).flatMap((u) => u.state.voided);
/** 通し番号を使わずに読んだ封筒の問題（読んだ順） */
export const envelopeReads = (d: AppData) => calcUnits(d).flatMap((u) => u.state.envelopeReads);
export const unitCalc = (d: AppData, key: string): UnitCalc | undefined => calcUnits(d).find((u) => u.ref.key === key);
export const uState = (d: AppData, key: string): RoundState | null => unitCalc(d, key)?.state ?? null;
export const uQuestionNo = (d: AppData, key: string): number | null => {
  const s = uState(d, key);
  return s ? currentQuestionNo(s) : null;
};

function withEvents(d: AppData, key: string, events: Event[], timer?: TimerEvent[]): AppData {
  const m = /^2R:(\d+)$/.exec(key);
  if (m) return { ...d, r2Events: d.r2Events.map((e, i) => (i === Number(m[1]) ? events : e)) };
  return { ...d, units: d.units.map((u) => (u.id === key ? { ...u, events, timer: timer ?? u.timer } : u)) };
}
/** プレイ順で前のユニットがまだ確定していなければ、そのユニット（入力不可の理由）。問題番号の重複を防ぐ */
export function blockerOf(d: AppData, key: string): PressRef | null {
  const refs = calcUnits(d);
  const i = refs.findIndex((u) => u.ref.key === key);
  if (i <= 0) return null;
  return refs.slice(0, i).find((u) => !u.state.finalized)?.ref ?? null;
}

/** 3R・SF のプレイ順入れ替え（同じ段階の中。その段階のどれも未開始のときだけ） */
export function moveUnit(d: AppData, key: string, dir: -1 | 1): AppData {
  const u = d.units.find((x) => x.id === key);
  if (!u) return d;
  const st = stageOfKind(u.kind);
  const same = d.units.filter((x) => stageOfKind(x.kind) === st);
  if (same.some((x) => x.events.length)) return d;
  const j = same.findIndex((x) => x.id === key) + dir;
  if (j < 0 || j >= same.length) return d;
  const order = same.map((x) => x.id);
  [order[j - dir], order[j]] = [order[j], order[j - dir]];
  const sorted = order.map((id) => same.find((x) => x.id === id)!);
  let n = 0;
  return { ...d, units: d.units.map((x) => (stageOfKind(x.kind) === st ? sorted[n++] : x)) };
}

/** イベント追加。エンジンが状態を変えない（無効）入力は記録しない（Undoが空振りしないように）。前のユニットが未確定なら受け付けない */
export function uDispatch(d: AppData, key: string, ev: Event): AppData {
  const c = unitCalc(d, key);
  if (!c || blockerOf(d, key)) return d;
  const next = dispatch(c.init, c.ref.events, ev);
  return next === c.ref.events ? d : withEvents(d, key, next);
}
export function uUndo(d: AppData, key: string): AppData {
  const c = unitCalc(d, key);
  return c ? withEvents(d, key, undo(c.ref.events)) : d;
}
/** 確定取消できるのは、受け取り先（後続の段階）にまだ何も作られていないときだけ（rules_spec §1.2/§11） */
export function canUnfinalizeUnit(d: AppData, key: string): boolean {
  const order: Stage[] = ['r2', 'r3', 'exr', 'sf', 'f'];
  const me = pressRefs(d).find((r) => r.key === key);
  if (!me) return false;
  const idx = order.indexOf(me.stage);
  if (pressRefs(d).some((r) => order.indexOf(r.stage) > idx)) return false;
  const refs = pressRefs(d);
  if (refs.slice(refs.findIndex((r) => r.key === key) + 1).some((r) => r.events.length)) return false; // プレイ順で後のユニットが始まっていたら番号がずれる
  if (idx === 0 && d.courseEvents.length) return false;
  if (idx <= 1 && d.exr1Events.length) return false;
  return true;
}
export function uUnfinalize(d: AppData, key: string): AppData {
  const c = unitCalc(d, key);
  return c && canUnfinalizeUnit(d, key) ? withEvents(d, key, unfinalize(c.ref.events)) : d;
}
/** SF タイマー操作（Undo対象外。イベント列とは別保存） */
export function uTimer(d: AppData, key: string, te: TimerEvent): AppData {
  const c = unitCalc(d, key);
  return c && !blockerOf(d, key) ? withEvents(d, key, c.ref.events, [...c.ref.timer, te]) : d;
}

// ---- 2R 互換API（添字で呼ぶ） ----
export const r2Key = (gi: number) => `2R:${gi}`;
export const r2State = (d: AppData, gi: number) => uState(d, r2Key(gi));
export const r2QuestionNo = (d: AppData, gi: number) => uQuestionNo(d, r2Key(gi));
export const r2Dispatch = (d: AppData, gi: number, ev: Event) => uDispatch(d, r2Key(gi), ev);
export const r2Undo = (d: AppData, gi: number) => uUndo(d, r2Key(gi));
export const r2Unfinalize = (d: AppData, gi: number) => uUnfinalize(d, r2Key(gi));
export { createRound };

/** 3R以降のユニットの席入れ替え（両方とも未開始のときだけ） */
export function swapUnitSeats(d: AppData, a: [string, number], b: [string, number]): AppData {
  const ua = d.units.find((u) => u.id === a[0]);
  const ub = d.units.find((u) => u.id === b[0]);
  if (!ua || !ub || ua.events.length || ub.events.length) return d;
  const sa = [...ua.seats], sb = ua === ub ? sa : [...ub.seats];
  const t = sa[a[1]];
  sa[a[1]] = sb[b[1]];
  sb[b[1]] = t;
  return { ...d, units: d.units.map((u) => (u === ua ? { ...u, seats: sa } : u === ub ? { ...u, seats: sb } : u)) };
}
