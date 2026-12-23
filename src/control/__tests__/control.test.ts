import { describe, expect, it } from 'vitest';
import { parseCsv, rowsToPlayers } from '../csv';
import { buildPayload } from '../payload';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, r2State, r2Undo, loadData, saveData, STORAGE_KEY, type AppData } from '../store';

const mk = (n: number): AppData => {
  let d = emptyData();
  d = addPlayers(d, Array.from({ length: n }, (_, i) => ({ displayName: `名${i + 1}`, affiliation: `所属${i}`, realName: `本名${i + 1}`, kana: 'かな', contact: 'x@y' })));
  d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
  return r1Dispatch(d, { type: 'finalize' });
};

describe('csv', () => {
  it('ヘッダ付き・引用符・BOM', () => {
    const r = rowsToPlayers(parseCsv('﻿氏名,表示名,所属,ふりがな,連絡先\r\n"沼津, 太郎",タロ,Aクラブ,ぬまづ,a@b\r\n'));
    expect(r).toEqual([{ realName: '沼津, 太郎', displayName: 'タロ', affiliation: 'Aクラブ', kana: 'ぬまづ', contact: 'a@b' }]);
  });
  it('旧列名「卒業期」「卒業期・所属」も所属として読む', () => {
    expect(rowsToPlayers(parseCsv('氏名,表示名,卒業期\n山田,ヤマ,50期'))[0].affiliation).toBe('50期');
    expect(rowsToPlayers(parseCsv('氏名,表示名,卒業期・所属\n山田,ヤマ,沼津市'))[0].affiliation).toBe('沼津市');
  });
  it('ヘッダ無しは 氏名,表示名,所属,ふりがな,連絡先 の順', () => {
    expect(rowsToPlayers(parseCsv('山田,ヤマ,Bクラブ'))[0]).toMatchObject({ realName: '山田', displayName: 'ヤマ', affiliation: 'Bクラブ' });
  });
});

describe('store / 2R', () => {
  it('mod5で組分け・席順は1R順位順・保存復元', () => {
    let d = makeGroups(mk(60), 5);
    expect(d.groups!.map((g) => g.length)).toEqual([12, 12, 12, 12, 12]);
    expect(d.groups![0][0]).toBe('p1');
    expect(d.groups![4][0]).toBe('p5');
    expect(d.groups![0][1]).toBe('p6'); // 6位は1組（mod 5）
    const g0 = d.groups![0];
    d = r2Dispatch(d, 0, { type: 'correct', playerId: g0[11] });
    expect(r2State(d, 0)!.seats[11].o).toBe(1);
    const st = new Map<string, string>();
    saveData(d, { setItem: (k, v) => void st.set(k, v) });
    const back = loadData({ getItem: (k) => st.get(k) ?? null });
    expect(r2State(back, 0)!.seats[11].o).toBe(1);
    expect(st.has(STORAGE_KEY)).toBe(true);
    expect(r2State(r2Undo(back, 0), 0)!.seats[11].o).toBe(0);
  });
  it('無効操作は記録されない（勝抜者への○）', () => {
    let d = makeGroups(mk(12), 1);
    const id = d.groups![0][0]; // 赤 3○
    d = r2Dispatch(d, 0, { type: 'correct', playerId: id });
    d = r2Dispatch(d, 0, { type: 'correct', playerId: id }); // 連答 +2 → 5 勝抜
    const n = d.r2Events[0].length;
    d = r2Dispatch(d, 0, { type: 'correct', playerId: id });
    expect(d.r2Events[0].length).toBe(n);
  });
  it('表示画面への送信に本名・ふりがな・連絡先が含まれない', () => {
    const d = makeGroups(mk(12), 1);
    d.ui = { tab: 'r2', group: 0 };
    const j = JSON.stringify(buildPayload(d));
    expect(j).not.toMatch(/本名|かな|x@y/);
    expect(j).toContain('名1');
    d.ui = { tab: 'r1', group: 0 };
    expect(JSON.stringify(buildPayload(d))).not.toMatch(/本名|かな|x@y/);
  });
});

describe('通し問題番号', () => {
  it('第1組は101番から。○/スルーで進み、打ち切りでは進まない。次の組は直前の続き', async () => {
    const { r2QuestionNo, moveInOrder, r2Dispatch: dsp, makeGroups: mg } = await import('../store');
    let d = mg(mk(24), 2);
    expect(r2QuestionNo(d, 0)).toBe(101);
    expect(r2QuestionNo(d, 1)).toBe(101); // 第1組が未開始なら第2組も続きは101番
    const g0 = d.groups![0];
    d = dsp(d, 0, { type: 'correct', playerId: g0[11] });
    d = dsp(d, 0, { type: 'through' });
    expect(r2QuestionNo(d, 0)).toBe(103);
    expect(r2QuestionNo(d, 1)).toBe(103); // 第1組が2問消費 → 第2組は103番から
    d = dsp(d, 0, { type: 'abort' });
    expect(r2QuestionNo(d, 0)).toBe(103); // 打ち切りは進めない
    // 開始後はプレイ順を変えられない
    expect(moveInOrder(d, 1, -1)).toBe(d);
    const f = mg(mk(24), 2);
    const swapped = moveInOrder(f, 1, -1);
    expect(swapped.r2Order).toEqual([1, 0]);
    expect(buildPayload({ ...d, ui: { tab: 'r2', group: 0 } }).r2!.questionNo).toBe(103);
  });
});

describe('1R 同点の決め手の記録', () => {
  it('イベントとして記録・undo でき、表示ペイロードには出ない（D3）', async () => {
    const { r1Undo, r1State } = await import('../store');
    let d = addPlayers(emptyData(), [{ displayName: 'A' }, { displayName: 'B' }] as never);
    const [a, b] = d.players.map((p) => p.id);
    d = r1Dispatch(d, { type: 'setScore', playerId: a, score: 50 });
    d = r1Dispatch(d, { type: 'setScore', playerId: b, score: 50 });
    d = r1Dispatch(d, { type: 'setTieInput', playerId: b, field: 'half', value: 31 });
    d = r1Dispatch(d, { type: 'setTieInput', playerId: a, field: 'rps', value: 1 });
    expect(r1State(d).tieInputs[b]).toEqual({ half: 31 });
    expect(d.r1Events.filter((e) => e.type === 'setTieInput')).toHaveLength(2);
    d = r1Dispatch(d, { type: 'finalize' });
    // 1R 表示（tab=r1）のペイロードを調べる。送信時刻 at は固定値を渡す
    // （以前は Date.now() の桁に偶然「31」が含まれると失敗していた。2026-12-19〜20 に観測）
    const p = buildPayload({ ...d, ui: { ...d.ui, tab: 'r1' } }, 0);
    expect(p.stage).toBe('r1');
    const json = JSON.stringify(p);
    expect(json).not.toContain('tieInput');
    expect(json).not.toContain('"half"');
    expect(json).not.toMatch(/(^|[^0-9])31([^0-9]|$)/);
    const u = r1Undo({ ...d, r1Events: d.r1Events.slice(0, -1) });
    expect(u.r1Events.filter((e) => e.type === 'setTieInput')).toHaveLength(1);
  });
});
