import { DEFAULT_CONFIG } from './config';
import type { EngineConfig, Event } from './types';

/**
 * 3R コース選択（rules_spec §7.1）:
 * ルーレットで出たコースについて希望者を募り、定員内なら全員、超過なら優先順位（2R抜け順→1R順位）の上位から定員まで入る。
 * 残りコースで繰り返し、最後の1コースは残った全員が自動で入る。
 * ルーレットの乱数はエンジン外で決め、結果を courseRoll として記録する（再生・Undoで変わらない）。
 */
export interface CourseInit {
  /** r2WinOrder: 2Rでの勝ち抜け順（1抜け=1）。優先順位 = (r2WinOrder, 1R順位) */
  players: { playerId: string; r1Rank: number; r2WinOrder?: number }[];
  courses: string[]; // ['A','B','C']
  config?: Partial<EngineConfig>;
}
export interface CourseState {
  init: CourseInit;
  capacity: number;
  order: string[]; // 優先順位順
  chosen: Record<string, string>; // playerId → course
  closed: string[]; // 確定済み（もう出ない）コース
  current: string | null; // ルーレットで出て、希望受付中のコース
  wishers: string[]; // 希望者（優先順位順）
  overflow: string | null; // 最後のコースの自動割当で定員超過になったコース
}

export function createCourses(init: CourseInit): CourseState {
  const capacity = init.config?.courseCapacity ?? DEFAULT_CONFIG.courseCapacity;
  const order = [...init.players]
    .sort((a, b) => (a.r2WinOrder ?? 0) - (b.r2WinOrder ?? 0) || a.r1Rank - b.r1Rank)
    .map((p) => p.playerId);
  return { init, capacity, order, chosen: {}, closed: [], current: null, wishers: [], overflow: null };
}

/** まだ確定していないコース（ルーレット対象） */
export const openCourses = (s: CourseState): string[] => s.init.courses.filter((c) => !s.closed.includes(c));
/** 未割当の参加者（優先順位順） */
export const unassigned = (s: CourseState): string[] => s.order.filter((id) => !(id in s.chosen));
export const courseDone = (s: CourseState): boolean => s.order.length > 0 && unassigned(s).length === 0;

export function courseRemaining(s: CourseState, course: string): number {
  return s.capacity - Object.values(s.chosen).filter((c) => c === course).length;
}

export function applyCourse(s: CourseState, ev: Event): CourseState {
  switch (ev.type) {
    case 'courseRoll':
      if (s.current || courseDone(s) || openCourses(s).length < 2 || !openCourses(s).includes(ev.course)) return s;
      return { ...s, current: ev.course, wishers: [] };
    case 'courseWish': {
      if (!s.current || !unassigned(s).includes(ev.playerId)) return s;
      const set = new Set(s.wishers);
      if (!set.delete(ev.playerId)) set.add(ev.playerId);
      return { ...s, wishers: s.order.filter((id) => set.has(id)) };
    }
    case 'courseConfirm': {
      if (!s.current) return s;
      const chosen = { ...s.chosen };
      s.wishers.slice(0, s.capacity).forEach((id) => { chosen[id] = s.current!; });
      const closed = [...s.closed, s.current];
      let overflow: string | null = null;
      const rest = s.init.courses.filter((c) => !closed.includes(c));
      if (rest.length === 1) {
        // 最後の1コース: 残った全員が自動で入る（定員超過は警告のみ）
        const left = s.order.filter((id) => !(id in chosen));
        left.forEach((id) => { chosen[id] = rest[0]; });
        closed.push(rest[0]);
        if (Object.values(chosen).filter((c) => c === rest[0]).length > s.capacity) overflow = rest[0];
      }
      return { ...s, chosen, closed, current: null, wishers: [], overflow };
    }
    default:
      return s;
  }
}

export function replayCourses(init: CourseInit, events: Event[]): CourseState {
  return events.reduce(applyCourse, createCourses(init));
}

export const courseMembers = (s: CourseState, course: string): string[] =>
  s.order.filter((id) => s.chosen[id] === course);
