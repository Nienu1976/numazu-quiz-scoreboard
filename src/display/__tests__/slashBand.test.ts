import { describe, expect, it } from 'vitest';
import slashBandSrc from '../slashBand.ts?raw';
import mainSrc from '../main.ts?raw';
import roundsSrc from '../rounds.ts?raw';
import { SlashBandState, SLASH_MAX_MS, SLASH_IRIS_SHAPE, irisClip, slashFontCqw } from '../slashBand';
import { SlashGate } from '../gate';
import { slashTargetOf } from '../../shared/slashTarget';
import { buildPayload } from '../../control/payload';
import { addPlayers, emptyData, makeGroups, r1Dispatch, r2Dispatch, type AppData } from '../../control/store';
import type { SlashCue } from '../../shared/protocol';

const cue = (id: string, qno = 105, pos = 2, text = 'あいうえお'): SlashCue => ({ id, qno, text, pos });

describe('スラッシュ帯の出し入れ', () => {
  it('届いた時に出て、次の問題に進むと消える', () => {
    const s = new SlashBandState();
    s.onQuestion(105);
    expect(s.current(0)).toBeNull();
    expect(s.onCue(cue('a'), 1000)).toBe(true);
    expect(s.current(2000)?.pos).toBe(2);
    expect(s.onQuestion(105)).toBe(false); // 同じ問題の状態更新（×など）では消えない
    expect(s.current(3000)).not.toBeNull();
    expect(s.onQuestion(106)).toBe(true);  // ○/スルーで次の問題へ
    expect(s.current(3000)).toBeNull();
  });
  it('7秒で自動的に消える（アイリスアウト）', () => {
    expect(SLASH_MAX_MS).toBe(7000);
    const s = new SlashBandState();
    s.onQuestion(105); s.onCue(cue('a'), 0);
    expect(s.current(SLASH_MAX_MS - 1)).not.toBeNull();
    expect(s.current(SLASH_MAX_MS)).toBeNull();
  });
  it('遅れて届いた前の問題のスラッシュも出し、次に問題番号が進んだら消える／対象外（番号0）の間は出さない', () => {
    const s = new SlashBandState();
    s.onQuestion(106);
    expect(s.onCue(cue('a', 105), 0)).toBe(true);
    expect(s.current(1)?.qno).toBe(105);
    s.onQuestion(106);
    expect(s.current(2)?.qno).toBe(105);
    s.onQuestion(107);
    expect(s.current(3)).toBeNull();
    expect(s.onCue(cue('f', 108), 0)).toBe(false);
    s.onQuestion(0);
    expect(s.onCue(cue('b', 106), 0)).toBe(false);
    expect(s.current(0)).toBeNull();
  });
  it('対象外の画面（ペーパー・結果発表）に切り替わったら消える', () => {
    const s = new SlashBandState();
    s.onQuestion(105); s.onCue(cue('a'), 0);
    s.onQuestion(0);
    expect(s.current(1)).toBeNull();
  });
  it('同じ問題でやり直し（新しいスラッシュ）が届いたら置き換わり、時間もそこから数え直す', () => {
    const s = new SlashBandState();
    s.onQuestion(105); s.onCue(cue('a', 105, 1), 0); s.onCue(cue('b', 105, 4), 5_000);
    expect(s.current(11_000)?.pos).toBe(4);
    expect(s.current(12_000)).toBeNull();
  });
  it('表示画面を開いた直後（状態を受け取る前）に届いたものは受け付け、その後に問題番号が進んだら消す', () => {
    const s = new SlashBandState();
    expect(s.onCue(cue('a', 105), 0)).toBe(true);
    s.onQuestion(106);
    expect(s.current(1)?.qno).toBe(105);
    s.onQuestion(107);
    expect(s.current(2)).toBeNull();
  });
  it('壊れた内容は出さない', () => {
    const s = new SlashBandState();
    s.onQuestion(105);
    expect(s.onCue({ id: 'x', qno: 105, text: '', pos: 0 }, 0)).toBe(false);
    expect(s.onCue({ id: 'x', qno: 105, text: 'あ', pos: -1 }, 0)).toBe(false);
  });
});

describe('SlashGate（二重再生しない）', () => {
  it('同じ ID は1回だけ', () => {
    const g = new SlashGate();
    expect(g.accept('a')).toBe(true); expect(g.accept('a')).toBe(false); expect(g.accept('b')).toBe(true);
  });
});

describe('文字の大きさ', () => {
  it('長いほど小さく、下限あり', () => {
    expect(slashFontCqw(20)).toBeGreaterThan(slashFontCqw(100));
    expect(slashFontCqw(500)).toBeGreaterThanOrEqual(1.9);
  });
});

describe('実際の操作との結合（問題番号は操作で進む）', () => {
  const mk = (): AppData => {
    let d = addPlayers(emptyData(), Array.from({ length: 24 }, (_, i) => ({ displayName: `名${i}`, affiliation: '', realName: '', kana: '', contact: '' })));
    d.players.forEach((p, i) => { d = r1Dispatch(d, { type: 'setScore', playerId: p.id, score: 100 - i }); });
    d = makeGroups(r1Dispatch(d, { type: 'finalize' }), 2);
    return { ...d, ui: { ...d.ui, tab: 'r2', group: 0 } };
  };
  it('スルー（次の問題の入力）でスラッシュが消える。同じ問題の状態再送では消えない', () => {
    let d = mk();
    const band = new SlashBandState();
    band.onQuestion(slashTargetOf(buildPayload(d)).qno);
    expect(band.onCue(cue('a', 101), 0)).toBe(true);
    band.onQuestion(slashTargetOf(buildPayload(d)).qno); // 状態の再送（同じ問題）では消えない
    expect(band.current(1)).not.toBeNull();
    d = r2Dispatch(d, 0, { type: 'through' });
    band.onQuestion(slashTargetOf(buildPayload(d)).qno);
    expect(band.current(1)).toBeNull();
  });
  it('1R（ペーパー）の画面にはスラッシュを出さない', () => {
    const d = { ...mk(), ui: { ...mk().ui, tab: 'r1' as const } };
    const band = new SlashBandState();
    band.onQuestion(slashTargetOf(buildPayload(d)).qno);
    expect(band.onCue(cue('a', 101), 0)).toBe(false);
  });
});

describe('表示画面の構造（帯は上部に重ねるだけ・問題番号は出さない）', () => {
  const srcs: Record<string, string> = { 'slashBand.ts': slashBandSrc, 'main.ts': mainSrc, 'rounds.ts': roundsSrc };
  const read = (f: string) => srcs[f]!;
  it('札・3D画面・SFタイマーを縮小・移動する処理が無い', () => {
    for (const f of ['slashBand.ts', 'main.ts']) { expect(read(f)).not.toMatch(/--sbs|sb-on/); }
  });
  it('ヘッダーに問題番号（Q.）を出さない', () => {
    expect(read('rounds.ts')).not.toMatch(/class="qn"/);
    expect(read('main.ts')).not.toMatch(/id="qno"|qnoN/);
  });
  it('アイリスの形は定数1か所で切り替わる（既定は四角）', () => {
    expect(SLASH_IRIS_SHAPE).toBe('rect');
    expect(irisClip('rect', false)).toMatch(/^inset\(/);
    expect(irisClip('circle', true)).toMatch(/^circle\(/);
  });
});
