import { describe, it, expect } from 'vitest';
import { replayCourses, courseRemaining, courseMembers, courseDone, openCourses, unassigned } from '../courses';
import { dispatchCourse, undo } from '../events';
import type { Event } from '../types';

// 6人（優先順位 p1〜p6）、定員2、コースA/B/C
const players = Array.from({ length: 6 }, (_, i) => ({ playerId: `p${i + 1}`, r1Rank: (i + 1) * 2 }));
const mk = (cap = 2) => ({ players: [...players].reverse(), courses: ['A', 'B', 'C'], config: { courseCapacity: cap } });
const roll = (course: string): Event => ({ type: 'courseRoll', course });
const wish = (...ids: string[]): Event[] => ids.map((playerId) => ({ type: 'courseWish', playerId }));
const confirm: Event = { type: 'courseConfirm' };

describe('3R コース選択（ルーレット→希望→確定）§7.1', () => {
  it('優先順位は 2R抜け順 → 1R順位', () => {
    const s = replayCourses({ players: [{ playerId: 'a', r1Rank: 12, r2WinOrder: 1 }, { playerId: 'b', r1Rank: 4, r2WinOrder: 2 }, { playerId: 'c', r1Rank: 30, r2WinOrder: 1 }], courses: ['A', 'B'] }, []);
    expect(s.order).toEqual(['a', 'c', 'b']);
  });
  it('希望者 ≦ 定員: 全員がそのコースに入る。希望は優先順位順に保持される', () => {
    const s = replayCourses(mk(), [roll('B'), ...wish('p2', 'p1'), confirm]);
    expect(courseMembers(s, 'B')).toEqual(['p1', 'p2']);
    expect(s.closed).toEqual(['B']);
    expect(s.current).toBeNull();
    expect(openCourses(s)).toEqual(['A', 'C']);
    expect(unassigned(s)).toEqual(['p3', 'p4', 'p5', 'p6']);
  });
  it('希望トグル: 2回押すと取り消し。コースが出る前・割当済みの人は無視', () => {
    expect(replayCourses(mk(), wish('p1')).wishers).toEqual([]);
    const s = replayCourses(mk(), [roll('A'), ...wish('p1', 'p2', 'p1')]);
    expect(s.wishers).toEqual(['p2']);
    const s2 = replayCourses(mk(), [roll('A'), ...wish('p1'), confirm, roll('B'), ...wish('p1')]);
    expect(s2.wishers).toEqual([]);
  });
  it('希望者 > 定員: 優先順位の上位から定員まで入り、残りは未確定のまま次へ', () => {
    const s = replayCourses(mk(), [roll('A'), ...wish('p5', 'p3', 'p4', 'p1'), confirm]);
    expect(courseMembers(s, 'A')).toEqual(['p1', 'p3']);
    expect(s.chosen.p4).toBeUndefined();
    expect(s.chosen.p5).toBeUndefined();
    expect(courseRemaining(s, 'A')).toBe(0);
    expect(unassigned(s)).toEqual(['p2', 'p4', 'p5', 'p6']);
  });
  it('最後の1コースは残った全員が自動で入る（定員内）', () => {
    const s = replayCourses(mk(3), [roll('A'), ...wish('p1', 'p2'), confirm, roll('C'), ...wish('p3'), confirm]);
    expect(courseMembers(s, 'B')).toEqual(['p4', 'p5', 'p6']);
    expect(s.closed.sort()).toEqual(['A', 'B', 'C']);
    expect(courseDone(s)).toBe(true);
    expect(s.overflow).toBeNull();
  });
  it('最後の1コースが定員超過なら overflow 警告（自動割当は止めない）', () => {
    const s = replayCourses(mk(), [roll('A'), ...wish('p1'), confirm, roll('B'), ...wish('p2'), confirm]);
    expect(courseMembers(s, 'C')).toEqual(['p3', 'p4', 'p5', 'p6']);
    expect(s.overflow).toBe('C');
    expect(courseDone(s)).toBe(true);
  });
  it('確定済み・存在しないコースはルーレット不可。受付中の再ルーレットも不可。最後の1コースはルーレット不要', () => {
    const s = replayCourses(mk(), [roll('A'), ...wish('p1'), confirm]);
    expect(replayCourses(mk(), [roll('A'), ...wish('p1'), confirm, roll('A')]).current).toBeNull();
    expect(replayCourses(mk(), [roll('Z')]).current).toBeNull();
    expect(replayCourses(mk(), [roll('A'), roll('B')]).current).toBe('A');
    expect(s.current).toBeNull();
    const s2 = replayCourses(mk(), [roll('A'), confirm, roll('B'), confirm]);
    expect(courseDone(s2)).toBe(true);
    expect(replayCourses(mk(), [roll('A'), confirm, roll('B'), confirm, roll('C')]).current).toBeNull();
  });
  it('ルーレット結果はイベントに固定され、再生しても変わらない', () => {
    const log = [roll('C'), ...wish('p1', 'p2')];
    const a = replayCourses(mk(), log);
    const b = replayCourses(mk(), log);
    expect(a.current).toBe('C');
    expect(b).toEqual(a);
  });
  it('Undo: 確定取り消し・希望取り消し・ルーレット結果取り消し', () => {
    const init = mk();
    let l: Event[] = [];
    for (const e of [roll('A'), ...wish('p1', 'p2'), confirm]) l = dispatchCourse(init, l, e);
    expect(courseDone(replayCourses(init, l))).toBe(false);
    expect(courseMembers(replayCourses(init, l), 'A')).toEqual(['p1', 'p2']);
    l = undo(l); // 確定を取り消し
    let s = replayCourses(init, l);
    expect(s.current).toBe('A');
    expect(s.wishers).toEqual(['p1', 'p2']);
    expect(s.chosen).toEqual({});
    l = undo(undo(undo(l))); // 希望2件 + ルーレット結果を取り消し
    expect(l).toEqual([]);
    s = replayCourses(init, l);
    expect(s.current).toBeNull();
    expect(s.closed).toEqual([]);
  });
  it('無効な操作はログに積まれない（Undo が空振りしない）', () => {
    const init = mk();
    expect(dispatchCourse(init, [], confirm)).toEqual([]);
    expect(dispatchCourse(init, [], wish('p1')[0])).toEqual([]);
    expect(dispatchCourse(init, [], roll('Z'))).toEqual([]);
  });
  it('既定定員は10', () => {
    expect(replayCourses({ players, courses: ['A'] }, []).capacity).toBe(10);
  });
});
