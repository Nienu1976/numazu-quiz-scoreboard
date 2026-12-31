// 全早押しラウンドで、正解・誤答・スルーのどれでもその問題が投影されること（操作画面 → 中継受信 → 表示の帯）
import { describe, expect, it, vi } from 'vitest';
import { SlashRelay } from '../slashRelay';
import { buildPayload } from '../payload';
import { addPlayers, calcUnits, emptyData, judgedReads, lastJudgedQno, r1Dispatch, uDispatch, uUndo, type AppData, type Tab } from '../store';
import { slashSeqOf, slashTargetOf } from '../../shared/slashTarget';
import { SlashBandState } from '../../display/slashBand';
import { canAnswer } from '../../engine';
import type { PressKind, Event } from '../../engine/types';
import type { SlashCue } from '../../shared/protocol';

const KINDS: [PressKind, Tab][] = [['2R', 'r2'], ['3R-A', 'r3'], ['3R-B', 'r3'], ['3R-C', 'r3'], ['ExR2', 'exr'], ['SF', 'sf'], ['F', 'f']];

function mkData(kind: PressKind, tab: Tab): AppData {
  let d = addPlayers(emptyData(), Array.from({ length: 12 }, (_, i) => ({ displayName: `名${i}`, affiliation: '', realName: '', kana: '', contact: '' })));
  d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
  d = r1Dispatch(d, { type: 'finalize' });
  const seats = d.players.map((p) => p.id);
  d = { ...d, ui: { ...d.ui, tab, group: 0 } };
  return kind === '2R' ? { ...d, groups: [seats], r2Events: [[]], r2Order: [0] }
    : { ...d, envelopes: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, questionNo: 901 + i, initial: `語${i}` })), units: [{ id: 'u', kind, label: 'x', seats, events: [], timer: [] }] };
}

async function run(kind: PressKind, tab: Tab, withSlash: boolean, sd: boolean) {
  const posted: SlashCue[] = [];
  let batch: unknown[] = [];
  let id = 0;
  const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, lastId: id, events: batch }), { status: 200 }));
  const relay = new SlashRelay({ post: (m) => { if (m.type === 'slash') posted.push(m.cue); }, fetch: fetch as unknown as typeof globalThis.fetch, storage: null });
  relay.prefs = { on: true, url: 'https://relay.test', key: 'key-1234' };
  let d = mkData(kind, tab);
  const key = () => calcUnits(d)[0]!.ref.key;
  const state = () => calcUnits(d)[0]!.state;
  const band = new SlashBandState();
  const sync = () => { band.onQuestion(slashSeqOf(buildPayload(d))); relay.setJudged(judgedReads(d)); };
  if (sd) d = uDispatch(d, key(), { type: 'sdStart', playerIds: state().seats.slice(0, 6).map((x) => x.playerId), slots: 2 });
  sync();
  const shown: string[] = [];
  for (const act of ['wrong', 'through', 'correct'] as const) {
    if (kind === '3R-C' && state().phase === 'main' && !state().currentEnvelope) d = uDispatch(d, key(), { type: 'selectEnvelope', envelopeId: state().envelopes.find((e) => !e.used)!.id });
    const qno = slashTargetOf(buildPayload(d)).qno;
    // 担当端末の送信: 問題文だけ（pos=-1）と、記録した場合はスラッシュ
    batch = [{ id: ++id, cid: `plain-${qno}-${id}`, qno, text: `問題${qno}`, pos: -1 }, ...(withSlash ? [{ id: ++id, cid: `slash-${qno}-${id}`, qno, text: `問題${qno}`, pos: 1 }] : [])];
    await relay.pollOnce();
    batch = [];
    const before = posted.length;
    const s = state();
    const who = s.phase === 'sd' ? s.sd!.players.find((p) => !s.sd!.winners.includes(p) && !s.sd!.losers.includes(p))! : s.seats.find((x) => canAnswer(s, x.playerId))!.playerId;
    d = uDispatch(d, key(), (act === 'through' ? { type: 'through' } : { type: act, playerId: who }) as Event);
    sync();
    const cue = posted[before];
    expect(posted.length, `${kind} ${act} qno=${qno}`).toBe(before + 1);
    expect([cue!.qno, cue!.pos]).toEqual([qno, withSlash ? 1 : -1]);
    expect(band.onCue(cue!, id * 10_000), `${kind} ${act} 帯に出る`).toBe(true);
    shown.push(act);
  }
  return { d, shown, posted, relay, key: key() };
}

describe('全早押しラウンドで、正解・誤答・スルーのどれでも投影する', () => {
  for (const [kind, tab] of KINDS) {
    it(`${kind}: スラッシュあり`, async () => { expect((await run(kind, tab, true, false)).shown).toHaveLength(3); });
    it(`${kind}: スラッシュ無し（問題文と解答だけ）`, async () => { expect((await run(kind, tab, false, false)).shown).toHaveLength(3); });
  }
  it('サドンデス中（スラッシュあり・無し）', async () => {
    await run('2R', 'r2', true, true);
    await run('3R-A', 'r3', false, true);
  });
  it('スラッシュ無しを出した後に届いたスラッシュは差し替え、1手戻す→再判定では出し直さない', async () => {
    const r = await run('2R', 'r2', false, false);
    let d = r.d;
    const last = r.posted.at(-1)!;
    const n = r.posted.length;
    d = uUndo(d, r.key);
    r.relay.setJudged(judgedReads(d));
    d = uDispatch(d, r.key, { type: 'through' });
    r.relay.setJudged(judgedReads(d));
    expect(r.posted).toHaveLength(n);
    const band = new SlashBandState();
    expect(band.onCue({ ...last, id: 'late', pos: 2 }, 0)).toBe(true);
    expect(band.onCue({ ...last, id: 'again' }, 1)).toBe(false); // 問題文だけでは上書きしない
    expect(band.current(2)!.pos).toBe(2);
  });
});

describe('3R-C: スラッシュは選ばれた封筒の問題番号に追従する', () => {
  function setup() {
    const posted: SlashCue[] = [];
    let batch: unknown[] = [];
    let id = 0;
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, lastId: id, events: batch }), { status: 200 }));
    const relay = new SlashRelay({ post: (m) => { if (m.type === 'slash') posted.push(m.cue); }, fetch: fetch as unknown as typeof globalThis.fetch, storage: null });
    relay.prefs = { on: true, url: 'https://relay.test', key: 'key-1234' };
    const x = { d: mkData('3R-C', 'r3'), posted, relay } as { d: AppData; posted: SlashCue[]; relay: SlashRelay };
    const band = new SlashBandState();
    const target = () => slashTargetOf(buildPayload(x.d));
    const sync = () => { band.onQuestion(slashSeqOf(buildPayload(x.d))); relay.setJudged(judgedReads(x.d)); };
    const ev = (e: Event) => { x.d = uDispatch(x.d, 'u', e); sync(); };
    const undo = () => { x.d = uUndo(x.d, 'u'); sync(); };
    const send = async (qno: number, pos = 1) => { batch = [{ id: ++id, cid: `c${id}`, qno, text: `問題${qno}`, pos }]; await relay.pollOnce(); batch = []; };
    const env = (no: number): Event => ({ type: 'selectEnvelope', envelopeId: `e${no - 1}` });
    const who = () => calcUnits(x.d)[0]!.state.seats.find((p) => canAnswer(calcUnits(x.d)[0]!.state, p.playerId))!.playerId;
    sync();
    return { x, band, target, ev, undo, send, env, who };
  }

  it('封筒を選ぶまでは対象外。選んだら封筒の番号、判定するまで投影しない', async () => {
    const t = setup();
    expect(t.target()).toMatchObject({ qno: 0, active: false });
    expect(t.target().label).toContain('封筒');
    t.ev(t.env(17));
    expect(t.target()).toMatchObject({ qno: 917, active: true });
    await t.send(917);
    expect(t.x.posted).toEqual([]);
    t.ev({ type: 'correct', playerId: t.who() });
    expect(t.x.posted.map((c) => [c.qno, c.seq])).toEqual([[917, 101]]);
    expect(t.band.onCue(t.x.posted[0]!, 1000)).toBe(true);
    t.ev(t.env(3)); // 次の封筒を選んでも帯は消えない（通し番号は進んでいない）
    expect(t.band.current(1001)?.qno).toBe(917);
    t.ev({ type: 'through' });
    expect(t.band.current(1002)).toBeNull();
  });
  it('封筒の問題は通し番号を使わない。選ばずに判定はできない', async () => {
    const t = setup();
    await t.send(101, -1);
    const before = t.x.d;
    t.ev({ type: 'through' });
    expect(t.x.d).toBe(before);
    t.ev(t.env(5)); t.ev({ type: 'through' });
    expect(t.x.posted).toEqual([]);
    expect(lastJudgedQno(t.x.d)).toBe(100);
  });
  it('取り消した封筒の問題は投影しない（封筒は使用済みのまま）。次の封筒の問題は投影する', async () => {
    const t = setup();
    t.ev(t.env(9)); await t.send(909);
    t.ev({ type: 'void' });
    expect(t.x.posted).toEqual([]);
    expect(t.target().qno).toBe(0);
    t.ev(t.env(2)); await t.send(902);
    t.ev({ type: 'through' });
    expect(t.x.posted.map((c) => [c.qno, c.seq])).toEqual([[902, 102]]);
    expect(t.band.onCue(t.x.posted[0]!, 1)).toBe(true);
  });
  it('サドンデス中は 951 から。封筒未登録のときは対象外', async () => {
    const t = setup();
    t.ev(t.env(4)); t.ev({ type: 'through' });
    t.ev({ type: 'sdStart', playerIds: calcUnits(t.x.d)[0]!.state.seats.slice(0, 3).map((p) => p.playerId), slots: 1 });
    expect(t.target()).toMatchObject({ qno: 951, active: true });
    await t.send(951);
    t.ev({ type: 'through' });
    expect(t.x.posted.map((c) => [c.qno, c.seq])).toEqual([[951, 102]]);
    const n = { ...mkData('3R-C', 'r3'), envelopes: [] };
    expect(slashTargetOf(buildPayload(n))).toMatchObject({ qno: 0, active: false });
  });
  it('3R-A・3R-B は固定の番号', () => {
    expect(slashTargetOf(buildPayload(mkData('3R-A', 'r3'))).qno).toBe(701);
    expect(slashTargetOf(buildPayload(mkData('3R-B', 'r3'))).qno).toBe(801);
  });
});
