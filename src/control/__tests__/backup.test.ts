import { describe, expect, it } from 'vitest';
import { backupFileName, eventsCsv, exportBackup, idsToPrune, parseBackup } from '../backup';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, r2State, normalizeData, lastJudgedQno, voidedQnos, uDispatch, type AppData } from '../store';

const mk = (): AppData => {
  let d = addPlayers(emptyData(), Array.from({ length: 12 }, (_, i) => ({ displayName: `名${i + 1}`, affiliation: `所属${i}`, realName: `本名${i + 1}`, kana: 'かな', contact: 'x@y' })));
  d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
  d = makeGroups(r1Dispatch(d, { type: 'finalize' }), 1);
  return r2Dispatch(d, 0, { type: 'correct', playerId: d.groups![0][11] });
};

describe('バックアップ', () => {
  it('書き出し→読み込みで完全復元（2Rの状態も同じ）', () => {
    const d = mk();
    const back = parseBackup(exportBackup(d)).data;
    expect(back).toEqual(d);
    expect(r2State(back, 0)!.seats[11].o).toBe(3) // 青2○+1;
  });
  it('他のファイル・壊れたファイルは拒否', () => {
    expect(() => parseBackup('xxx')).toThrow();
    expect(() => parseBackup('{"app":"other"}')).toThrow(/バックアップ/);
    expect(() => parseBackup(JSON.stringify({ app: 'numazu-quiz-control', version: 1, data: { v: 1 } }))).toThrow(/壊れて/);
    expect(normalizeData(null)).toBeNull();
  });
  it('ファイル名に日時', () => {
    expect(backupFileName(new Date(2026, 11, 5, 9, 3, 7))).toBe('numazu_backup_20261205_090307.json');
  });
  it('世代管理: 新しい順に残し、古いものを消す', () => {
    const l = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, savedAt: '' }));
    expect(idsToPrune(l, 8).sort()).toEqual([1, 2]);
    expect(idsToPrune(l.slice(0, 3), 8)).toEqual([]);
  });
});

describe('記録CSV', () => {
  it('1行1操作・表示名で出す（本名は出さない）', () => {
    const csv = eventsCsv(mk());
    const lines = csv.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('通番,ラウンド,組,操作,対象（表示名）,点数,問題番号');
    expect(lines[1]).toBe('1,1R,,点数入力,名1,100,');
    expect(lines.some((l) => l.includes('1R,,確定'))).toBe(true);
    expect(lines[lines.length - 1]).toMatch(/2R,第1組,○,名12,,101$/);
    expect(csv).not.toContain('本名');
    expect(lines.length).toBe(1 + 12 + 1 + 1);
  });
  it('取り消した問題は欠番として番号付きで残り、次の問題は次の番号', () => {
    let d = r2Dispatch(mk(), 0, { type: 'void' });
    d = r2Dispatch(d, 0, { type: 'through' });
    const lines = eventsCsv(d).trim().split('\r\n');
    expect(lines[lines.length - 2]).toMatch(/2R,第1組,問題の取り消し（欠番）,,,102$/);
    expect(lines[lines.length - 1]).toMatch(/2R,第1組,スルー,,,103$/);
    expect(lastJudgedQno(d)).toBe(103);
    expect(voidedQnos(d)).toEqual([102]);
  });
  it('3R はコース固定の番号（3R-C は封筒・サドンデスは951から）', () => {
    const base = mk();
    const seats = base.players.map((p) => p.id);
    let d: AppData = { ...base, groups: null, r2Events: [], envelopes: [{ id: 'e1', questionNo: 901, initial: 'あ' }, { id: 'e2', questionNo: 902, initial: 'い' }],
      units: [{ id: 'a', kind: '3R-A', label: 'Aコース', seats, events: [], timer: [] }, { id: 'c', kind: '3R-C', label: 'Cコース', seats, events: [], timer: [] }] };
    d = uDispatch(d, 'a', { type: 'void' });
    d = uDispatch(d, 'a', { type: 'through' });
    d = uDispatch(d, 'a', { type: 'abort' });
    d = { ...d, units: d.units.map((u) => (u.id === 'a' ? { ...u, events: [...u.events.slice(0, 2)] } : u)) };
    const a = eventsCsv(d).trim().split('\r\n').slice(-2);
    expect(a.map((l) => l.split(',').pop())).toEqual(['701', '702']);
    d = { ...d, units: d.units.slice(1) };
    for (const e of [{ type: 'selectEnvelope', envelopeId: 'e2' }, { type: 'through' }, { type: 'selectEnvelope', envelopeId: 'e1' }, { type: 'void' },
      { type: 'sdStart', playerIds: seats.slice(0, 3), slots: 1 }, { type: 'through' }] as const) d = uDispatch(d, 'c', e);
    const c = eventsCsv(d).trim().split('\r\n').slice(-6);
    expect(c.map((l) => l.split(',').pop())).toEqual(['902', '902', '901', '901', '', '951']);
  });
});
