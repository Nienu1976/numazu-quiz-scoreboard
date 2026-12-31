import './style.css';
import '../display/fonts/biz-udpgothic-700.css';
import '../display/fonts/big-shoulders-900.css';
import '../display/fonts/dela-gothic-one.css';
import { readingQuestionNo, TIE_FIELDS, canAnswer, canFinalize, rank1R, remainingMs, replayTimer } from '../engine';
import { CHANNEL_NAME, type ChannelMessage, type DisplayCue } from '../shared/protocol';
import { slashTargetOf } from '../shared/slashTarget';
import { SlashRelay } from './slashRelay';
import { mountSlashPanel, SLASH_BTN_ID } from './slashPanel';
import { buildCues, buildRoundCues } from '../shared/cues';
import { introPayload, introSync, mountIntro } from './intro';
import { championPatch, champSync, mountChampion } from './champion';
import { decodeCsvBytes, parseCsv, rowsToPlayers } from './csv';
import { importGformCsv } from '../shared/gformImport';
import { getMode, setMode } from './mode';
import { autoAdvance, autoRunKey, autoStepKey, dummyPlayers, randomExr1, randomScores } from './rehearsal';
import { commitExr1Score, loadEnvelopes, pressPanel, selectedKey, stageAct, stageView, TAB_STAGE } from './stages';
import { exr1State, stageReady } from './flow';
import { buildPayload } from './payload';
import {
  backupFileName, csvFileName, download, eventsCsv, exportBackup, listSnapshots, parseBackup, saveSnapshot, type Snapshot,
} from './backup';
import { fullName,
  addPlayers, defaultGroupCount, moveInOrder, playOrder, r2QuestionNo, emptyData, loadData, makeGroups, r1Dispatch, r1Finalized, r1State, r1Undo,
  r1Unfinalize, r2Dispatch, r2State, r2Undo, r2Unfinalize, removePlayer, resetGroups, saveData, swapSeats,
  updatePlayer, calcUnits, lastJudgedQno, voidedQnos, envelopeReads, r2Key, uDispatch, uState, type AppData, type Tab,
} from './store';

let data: AppData = loadData();
const app = document.getElementById('app')!;
const ch = new BroadcastChannel(CHANNEL_NAME);
const PLATE_JA = { red: '赤', blue: '青', yellow: '黄', green: '緑' } as const;
const PLATE_CLS = { red: 'r', blue: 'b', yellow: 'y', green: 'g' } as const;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// スラッシュ中継（既定オフ）。失敗・遅延しても得点操作に影響しない（slashRelay.ts）
const slashRelay = new SlashRelay({ post: (m) => ch.postMessage(m) });
const slashPanel = mountSlashPanel(slashRelay);

function broadcast(cues?: DisplayCue[]) {
  const ip = introPayload(data); // 1R結果発表中は発表の表示データを優先（演出は intro.ts が別に送る）
  const payload = ip ?? championPatch(buildPayload(data));
  ch.postMessage({ type: 'state', payload, ...(!ip && cues?.length ? { cues } : {}) } satisfies ChannelMessage);
  try { slashRelay.setTarget(slashTargetOf(payload)); } catch { /* 中継の不具合は得点操作に影響させない */ }
  // 判定済みの問題のスラッシュを投影する（表示画面が state を受け取った後に送る）
  try { slashRelay.setJudged(lastJudgedQno(data), voidedQnos(data), envelopeReads(data)); } catch { /* 同上 */ }
}
ch.onmessage = (e: MessageEvent<ChannelMessage>) => {
  if (e.data.type === 'hello') { broadcast(); try { slashRelay.resendLast(); } catch { /* 無視 */ } }
};

const rehearsal = getMode() === 'rehearsal';
let gformMsg = '';
let snapOpen = false;
let snaps: Snapshot[] = [];
let backupMsg = '';

/** snap を渡すと、IndexedDB に自動バックアップ（直近数世代）を残す */
function set(next: AppData, cues?: DisplayCue[], snap?: string) {
  data = next;
  saveData(data);
  render();
  introSync();
  champSync();
  broadcast(cues);
  if (snap) {
    saveSnapshot(snap, data).then(() => { backupMsg = ''; if (snapOpen) void refreshSnaps(); })
      .catch(() => { backupMsg = '⚠ 自動バックアップに失敗しました（「バックアップ書き出し」で手動保存してください）'; render(); });
  }
}
// 2Rの「操作1回」だけ、前後のスナップショットから演出イベントを作って一緒に送る（1手戻す・組切替・手動変更では作らない）
function setWithCues(next: AppData) {
  const b = buildPayload(data), a = buildPayload(next);
  const cues = [...buildCues(b.r2, a.r2), ...buildRoundCues(b.round, a.round)];
  // セットが終わった操作では、以前の「結果画面を閉じた」状態を持ち越さない
  set(cues.some((c) => c.kind === 'groupEnd') ? { ...next, ui: { ...next.ui, resultClosed: undefined } } : next, cues);
}

async function refreshSnaps() {
  try { snaps = await listSnapshots(); } catch { snaps = []; }
  render();
}
const fmtTime = (iso: string) => new Date(iso).toLocaleString('ja-JP');
const countEvents = (d: AppData) => d.r1Events.length + d.r2Events.reduce((a, e) => a + e.length, 0);

function dialogSnaps(): string {
  if (!snapOpen) return '';
  const rows = snaps.map((x) => `<tr><td>${esc(fmtTime(x.savedAt))}</td><td>${esc(x.label)}</td><td>${x.data.players.length}人 / 操作${countEvents(x.data)}件</td>
    <td><button class="btn" data-act="snap-restore" data-id="${x.id}">この時点に戻す</button></td></tr>`).join('');
  return `<div class="modal"><div class="panel"><h2>自動バックアップ（直近の確定時点）</h2>
    <p class="note">確定操作のたびに、このPCのブラウザ内（IndexedDB）に保存されています。別PCへ移すときは「バックアップ書き出し」を使ってください。</p>
    <table><thead><tr><th>保存時刻</th><th>きっかけ</th><th>内容</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4">まだありません</td></tr>'}</tbody></table>
    <div class="row" style="margin-top:10px"><button class="btn navy" data-act="snap-now">今すぐ保存</button><button class="btn" data-act="snap-close">閉じる</button></div></div></div>`;
}

// ---------- 投影開始（外部ディスプレイへ全画面） ----------
let displayWin: Window | null = null;
function projMsg(t: string) { const el = document.getElementById('projmsg'); if (el) el.textContent = t; }

async function startProjection() {
  const url = new URL('display.html', location.href).href;
  if (displayWin && !displayWin.closed) { displayWin.focus(); projMsg('表示画面は開いています'); return; }
  type Scr = { left: number; top: number; width: number; height: number; availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary?: boolean };
  const w = window as unknown as { getScreenDetails?: () => Promise<{ screens: Scr[]; currentScreen: Scr }> };
  try {
    if (w.getScreenDetails) {
      const sd = await w.getScreenDetails();
      const ext = sd.screens.find((s) => s !== sd.currentScreen && !s.isPrimary) ?? sd.screens.find((s) => s !== sd.currentScreen);
      if (ext) {
        displayWin = window.open(url, 'numazu-display', `left=${ext.availLeft},top=${ext.availTop},width=${ext.availWidth},height=${ext.availHeight}`);
        if (displayWin) {
          // 外部ディスプレイ上で全画面化を試みる（ブラウザが拒否したら表示画面側の「全画面にする」ボタンで）
          try { await displayWin.document.documentElement.requestFullscreen(); projMsg('外部ディスプレイに全画面で開きました'); }
          catch { projMsg('外部ディスプレイで開きました。表示画面の「全画面にする」ボタン（またはダブルクリック）で全画面にしてください'); }
          return;
        }
      }
    }
  } catch { /* 権限拒否・非対応 → 下のフォールバックへ */ }
  displayWin = window.open(url, 'numazu-display', 'width=1280,height=720');
  projMsg(displayWin
    ? '外部ディスプレイを自動検出できませんでした。開いた表示画面を手動でプロジェクターの画面へ移動し、「全画面にする」ボタン（またはダブルクリック）を押してください'
    : 'ポップアップがブロックされました。許可してもう一度押してください');
}

// ---------- 画面 ----------
function render() {
  const fin = r1Finalized(data);
  const ready = stageReady(data);
  const tabBtn = (t: Tab, label: string, dis = false, cond = '') =>
    `<button data-act="tab" data-tab="${t}" aria-selected="${data.ui.tab === t}" ${dis ? 'disabled' : ''}>${label}${dis && cond ? `<small>${cond}</small>` : ''}</button>`;
  app.innerHTML = `
  ${rehearsal ? '<div class="rehearsal-band">リハーサルモード — ここで入力した内容は本番データとは別に保存され、本番には影響しません</div>' : ''}
  <header class="top">
    <div class="top1"><h1>宏大杯 操作画面</h1>
      <nav class="tabs">${tabBtn('players', '参加者')}${tabBtn('r1', '1R 点数入力')}${tabBtn('r2', '2R 早押し', !fin, '1R確定後')}${tabBtn('r3', '3R', !ready.r3, '2R全組確定後')}${tabBtn('exr', 'ExR', !ready.exr, '3R確定後')}${tabBtn('sf', 'SF', !ready.sf, 'ExR確定後')}${tabBtn('f', 'F', !ready.f, 'SF確定後')}</nav>
      <div class="sp"></div><span class="meta" id="projmsg"></span><button class="btn navy bigbtn" data-act="project" title="外部ディスプレイに表示画面を全画面で開きます">投影開始</button></div>
    <div class="top2">
      <button class="hb" data-act="bk-export" title="参加者と全操作を1つのファイルに保存">バックアップ書き出し</button>
      <label class="hb">バックアップ読み込み<input type="file" id="bkfile" accept=".json,application/json" hidden></label>
      <button class="hb" data-act="snap-open">自動バックアップ</button>
      <button class="hb" data-act="log-csv">記録CSV</button>
      <button class="hb" id="${SLASH_BTN_ID}" data-act="slash-open" data-state="${slashRelay.status.kind}" title="スラッシュ入力の端末と中継でつなぐ設定（使わなければオフのまま）">${slashRelay.label()}</button>
      <span class="sp"></span>
      <span class="meta ${backupMsg ? 'bad' : ''}">${backupMsg ? esc(backupMsg) : '自動保存中（この画面を閉じても復元されます）'}</span>
      <button class="hb faint" data-act="mode-toggle" title="通しリハーサル用の切替">${rehearsal ? 'リハーサル終了' : 'リハーサル用'}</button>
    </div></header>
  ${dialogSnaps()}
  ${rehearsalBar()}
  <main>${data.ui.tab === 'players' ? viewPlayers() : data.ui.tab === 'r1' ? viewR1() : data.ui.tab === 'r2' ? viewR2() : stageView(data, data.ui.tab, rehearsal)}</main>`;
}

function rehearsalBar(): string {
  if (!rehearsal) return '';
  const t = data.ui.tab;
  const gi = data.ui.group;
  const s = t === 'r2' && data.groups ? r2State(data, gi) : null;
  const allBtn = `<button class="btn pri" data-act="rh-auto" title="いまの段階を自動で進めて確定する（1R→F まで繰り返し押せる）">次の段階まで自動進行</button>`;
  const btns = allBtn + (t === 'players'
    ? `<button class="btn" data-act="rh-players" ${r1Finalized(data) ? 'disabled' : ''}>ダミー参加者60人を追加</button>`
    : t === 'r1'
      ? `<button class="btn" data-act="rh-scores" ${r1Finalized(data) ? 'disabled' : ''}>未入力の点数をランダム入力</button>`
      : '');
  return `<div class="rehearsal-tools"><b>リハーサル用ツール</b> ${btns}</div>`;
}

function viewPlayers(): string {
  const fin = r1Finalized(data);
  const rows = data.players.map((p) => `<tr class="${p.absent ? 'dim' : ''}">
    <td class="num">${p.entryNo}</td>
    <td><input type="text" data-chg="pl" data-id="${p.id}" data-f="displayName" value="${esc(p.displayName)}"></td>
    <td><input type="text" data-chg="pl" data-id="${p.id}" data-f="displayName2" value="${esc(p.displayName2 ?? '')}" style="width:7em" aria-label="表示名2"></td>
    <td><input type="text" data-chg="pl" data-id="${p.id}" data-f="affiliation" value="${esc(p.affiliation)}" style="width:7em"></td>
    <td class="priv"><input type="text" data-chg="pl" data-id="${p.id}" data-f="realName" value="${esc(p.realName)}"></td>
    <td class="priv">${esc(p.kana)}</td><td class="priv">${esc(p.contact)}</td>
    <td><label><input type="checkbox" data-chg="absent" data-id="${p.id}" ${p.absent ? 'checked' : ''} ${fin ? 'disabled' : ''}> 欠席</label></td>
    <td><button class="btn" data-act="del" data-id="${p.id}" ${fin ? 'disabled' : ''}>削除</button></td></tr>`).join('');
  return `
  <div class="panel"><h2>参加者の追加</h2>
    <div class="row">
      <label class="btn navy" title="エントリー用Googleフォームの回答CSV（キャンセル行・重複・定員を自動処理）">Googleフォームの回答CSVを読み込む<input type="file" id="gform" accept=".csv,text/csv,.txt" hidden ${fin ? 'disabled' : ''}></label>
      <label class="btn navy">CSVを読み込む<input type="file" id="csv" accept=".csv,text/csv,.txt" hidden ${fin ? 'disabled' : ''}></label>
      <span class="note">列: 氏名, 表示名, 所属, ふりがな, 連絡先（1行目が見出しでも無くても可。見出しに「表示名2」があれば画面の2行目になります。UTF-8/Shift_JIS）。読み込みは追加されます</span>
    </div>
 ${gformMsg ? `<div class="warn-box">${gformMsg}</div>` : ''}
    <form id="addf" class="row" style="margin-top:10px">
      <input type="text" name="displayName" placeholder="表示名（必須。本名なら名字）" required>
      <input type="text" name="displayName2" placeholder="表示名2（本名なら名前）">
      <input type="text" name="affiliation" placeholder="所属" size="10">
      <input type="text" name="realName" placeholder="本名（運営のみ）">
      <input type="text" name="kana" placeholder="ふりがな（運営のみ）">
      <input type="text" name="contact" placeholder="連絡先（運営のみ）">
      <button class="btn navy" ${fin ? 'disabled' : ''}>手動で追加</button>
    </form>
    ${fin ? '<div class="warn-box">1R確定後は参加者の追加・削除・欠席変更はできません。</div>' : ''}
  </div>
  <div class="panel"><h2>参加者一覧（${data.players.length}人 / 欠席${data.players.filter((p) => p.absent).length}人）</h2>
    <p class="note">本名・ふりがな・連絡先は操作画面だけに表示されます。表示画面には送られません。</p>
    <div class="scroll"><table><thead><tr><th>受付</th><th>表示名（1行目）</th><th>表示名2（2行目）</th><th>所属</th><th class="priv">本名（操作画面だけ）</th><th class="priv">ふりがな</th><th class="priv">連絡先</th><th></th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9">まだ参加者がいません。CSVを読み込むか、手動で追加してください。</td></tr>'}</tbody></table></div>
    <div class="row" style="margin-top:10px"><button class="btn danger" data-act="reset-all">全データを消去</button></div>
  </div>`;
}

function viewR1(): string {
  const s = r1State(data);
  const rk = rank1R(s);
  const fin = s.finalized;
  const act = data.players.filter((p) => !p.absent);
  const missing = act.filter((p) => s.scores[p.id] === undefined).length;
  const tiedIds = new Set(rk.tieBlocks.flat());
  const rows = data.players.map((p, i) => {
    const r = rk.ranks[p.id];
    const pl = rk.plates[p.id];
    const tied = tiedIds.has(p.id);
    const tieCell = tied
      ? TIE_FIELDS.map((f) => `<label class="tiein">${f.label}<input type="number" data-chg="tie" data-id="${p.id}" data-f="${f.field}" min="${f.field === 'rps' ? 1 : 0}" max="999" step="1" value="${s.tieInputs[p.id]?.[f.field] ?? ''}" ${fin ? 'disabled' : ''}></label>`).join('')
      : '';
    return `<tr class="${p.absent ? 'dim' : ''}"><td class="num">${p.entryNo}</td><td>${esc(fullName(p))}</td><td>${esc(p.affiliation)}</td>
      <td>${p.absent ? '欠席' : `<input type="number" class="score" data-chg="score" data-id="${p.id}" data-i="${i}" min="0" max="100" step="1" value="${s.scores[p.id] ?? ''}" ${fin ? 'disabled' : ''}>`}</td>
      <td class="num" style="font-size:20px">${r ?? ''}</td>
      <td>${pl ? `<span class="plate ${pl}">${PLATE_JA[pl]}</span>` : ''}</td>
      <td class="tiecell">${tieCell}</td></tr>`;
  }).join('');
  const unres = rk.unresolved.map((u) => `<li>${u.rank}位〜${u.rank + u.playerIds.length - 1}位の同点（${u.playerIds.map((id) => { const p = data.players.find((q) => q.id === id); return esc(p ? fullName(p) : id); }).join('・')}）が未解決: ${u.reason}${u.boundary ? '【プレート境界をまたぎます】' : ''}</li>`).join('');
  return `
  <div class="panel"><h2>1R 100問ペーパー 点数入力</h2>
    <div class="row stickybar">
      <button class="btn undo1" data-act="r1-undo" ${data.r1Events.length && !fin ? '' : 'disabled'}>1手戻す${data.r1Events.length && !fin ? '' : '<small>戻す操作がありません</small>'}</button>
      ${fin
        ? `<span class="banner" style="margin:0">1R 確定済み</span><button class="btn danger" data-act="r1-unfinalize" ${data.groups ? 'disabled title="組分け後は取り消せません"' : ''}>確定を取り消す</button>`
        : `<button class="btn pri" data-act="r1-finalize" ${canFinalize(s) && act.length ? '' : 'disabled'}>1Rを確定する</button><span>${missing ? `未入力 ${missing}人` : '全員入力済み'}</span>`}
    </div>
    ${unres && !fin ? `<div class="warn-box">同点を決め手（前半得点・第1連答・第2連答・じゃんけん）で解消できていません。解消するまでは受付番号の小さい順で仮決めしています。<ul>${unres}</ul>主催者の指示と違う場合は確定前に入力してください。</div>` : ''}
    <p class="note">入力して Enter で次の人へ。総得点が同じ人の行にだけ「前半得点・第1連答・第2連答・じゃんけん（同点内の順位）」の入力欄が出ます（総得点→前半→第1連答→第2連答→じゃんけんの順に判定）。順位・プレートは入力のたびに更新されます。</p>
    <div class="scroll"><table><thead><tr><th>受付</th><th>表示名</th><th>所属</th><th>点数</th><th>順位</th><th>プレート</th><th>同点の決め手</th></tr></thead><tbody>${rows || '<tr><td colspan="7">参加者がいません</td></tr>'}</tbody></table></div>
  </div>`;
}

function viewR2(): string {
  if (!r1Finalized(data)) return '<div class="panel">先に1Rを確定してください。</div>';
  const rk = rank1R(r1State(data));
  const act = data.players.filter((p) => !p.absent).length;
  if (!data.groups) {
    return `<div class="panel"><h2>2R 組分け</h2>
      <p>1R順位を組の数で割った余りで分けます（5組なら 1・6・11…位→1組、2・7・12…位→2組、…、5・10・15…位→5組）。作成後に席の入れ替えとプレイ順の変更ができます。</p>
      <div class="row"><label>組の数 <input type="number" id="gcount" min="1" max="10" value="${data.groupCount || defaultGroupCount(act)}" style="width:4em"></label>
      <button class="btn pri" data-act="make-groups">組分けを作成</button></div></div>`;
  }
  const gi = Math.min(data.ui.group, data.groups.length - 1);
  const nameOf = (id: string) => data.players.find((p) => p.id === id);
  const label = (id: string) => { const p = nameOf(id); return p ? fullName(p) : id; };
  const evs = data.r2Events[gi];
  const gtabs = data.groups.map((_, i) => `<button data-act="group" data-g="${i}" aria-selected="${i === gi}">第${i + 1}組</button>`).join('');
  const seatOpts = data.groups.flatMap((g, gx) => g.map((id, sx) => `<option value="${gx},${sx}">第${gx + 1}組 席${sx + 1} ${esc(label(id))}</option>`)).join('');
  const lockSwap = !!evs.length;
  return `
  <div class="gtabs">${gtabs}</div>
  ${pressPanel(data, r2Key(gi), rehearsal)}
  <details class="panel" style="margin-top:14px"><summary><b>席の入れ替え・組分けのやり直し</b></summary>
    <div class="row" style="margin-top:8px"><select id="swa">${seatOpts}</select> ⇄ <select id="swb">${seatOpts}</select>
    <button class="btn" data-act="swap" ${lockSwap ? 'disabled title="この組は開始済みのため入れ替え不可"' : ''}>入れ替える</button>
    <span class="note">開始済みの組は入れ替えできません</span></div>
    <div class="row" style="margin-top:8px"><span>プレイ順（問題番号はこの順に続きます）:</span>${playOrder(data).map((g, i, o) => `<span class="ord">${i + 1}. 第${g + 1}組 <button class="btn" data-act="ord" data-g="${g}" data-d="-1" ${i === 0 || data.r2Events.some((e) => e.length) ? 'disabled' : ''}>↑</button><button class="btn" data-act="ord" data-g="${g}" data-d="1" ${i === o.length - 1 || data.r2Events.some((e) => e.length) ? 'disabled' : ''}>↓</button></span>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn danger" data-act="regroup" ${data.r2Events.some((e) => e.length) ? 'disabled title="開始済みの組があるためやり直せません"' : ''}>組分けをやり直す</button></div>
  </details>`;
}

// ---------- イベント ----------
app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el || (el as HTMLButtonElement).disabled) return;
  const a = el.dataset.act!;
  const gi = data.ui.group;
  if (a === 'abort') {
    const sf = uState(data, el.dataset.u!)?.kind === 'SF';
    if (!confirm(sf ? '現在の得点で判定を確定します。よろしいですか？' : '問題数上限などでこの組を打ち切ります。よろしいですか？')) return;
  }
  if (a === 'void') {
    const s = uState(data, el.dataset.u!);
    if (!s) return;
    const no = readingQuestionNo(s);
    const msg = s.phase === 'main' && s.currentEnvelope
      ? `封筒の問題 Q.${no} を取り消します（封筒は使用済み。通し番号は進みません）。よろしいですか？`
      : `Q.${no} を取り消して欠番にします（次の問題は Q.${no + 1}）。よろしいですか？`;
    if (!confirm(msg)) return;
  }
  const sr = stageAct(data, a, el);
  if (sr) {
    if (sr.cues) return set(sr.data, sr.cues);
    if (['ans', 'through', 'abort', 'sd-start', 'sd-custom', 'timer', 'env'].includes(a)) return setWithCues(sr.data);
    return set(sr.data, undefined, sr.snap);
  }
  switch (a) {
    case 'project': return void startProjection();
    case 'tab': return set({ ...data, ui: { ...data.ui, tab: el.dataset.tab as Tab } });
    case 'group': return set({ ...data, ui: { ...data.ui, group: Number(el.dataset.g) } });
    case 'del': if (confirm('この参加者を削除しますか？')) set(removePlayer(data, el.dataset.id!)); return;
    case 'reset-all': if (confirm('参加者・点数・早押しの記録をすべて消去します。よろしいですか？')) set(emptyData()); return;
    case 'r1-undo': return set(r1Undo(data));
    case 'r1-finalize': return set(r1Dispatch(data, { type: 'finalize' }), undefined, '1R確定');
    case 'r1-unfinalize': return set(r1Unfinalize(data));
    case 'make-groups': {
      const n = Number((document.getElementById('gcount') as HTMLInputElement).value) || 1;
      return set(makeGroups(data, n), undefined, '2R組分け作成');
    }
    case 'mode-toggle': {
      const to = rehearsal ? 'live' : 'rehearsal';
      if (!confirm(to === 'rehearsal' ? 'リハーサルモードに切り替えます。本番データには触れず、別の保存領域で練習できます。' : '本番モードに戻ります（リハーサルのデータは残ります）。')) return;
      setMode(to); location.reload(); return;
    }
    case 'rh-players': return set(addPlayers(data, dummyPlayers(60)));
    case 'rh-scores': return set(randomScores(data));
    case 'rh-step': return setWithCues(autoStepKey(data, el.dataset.u!));
    case 'rh-run': return set(autoRunKey(data, el.dataset.u!));
    case 'rh-exr1': return set(randomExr1(data));
    case 'rh-auto': return set(autoAdvance(data));
    case 'ord': return set(moveInOrder(data, Number(el.dataset.g), Number(el.dataset.d) as -1 | 1));
    case 'regroup': if (confirm('組分けをやり直します。よろしいですか？')) set(resetGroups(data)); return;
    case 'swap': {
      const p = (id: string) => (document.getElementById(id) as HTMLSelectElement).value.split(',').map(Number) as [number, number];
      return set(swapSeats(data, p('swa'), p('swb')));
    }
    case 'bk-export': return download(backupFileName(), exportBackup(data), 'application/json');
    case 'log-csv': return download(csvFileName(), eventsCsv(data), 'text/csv');
    case 'slash-open': return slashPanel.open();
    case 'snap-open': snapOpen = true; return void refreshSnaps();
    case 'snap-close': snapOpen = false; return render();
    case 'snap-now': return set(data, undefined, '手動保存');
    case 'snap-restore': {
      const x = snaps.find((v) => String(v.id) === el.dataset.id);
      if (!x) return;
      if (!confirm(`${fmtTime(x.savedAt)}（${x.label}）の時点に戻します。現在の内容は置き換わります。よろしいですか？`)) return;
      snapOpen = false;
      return set(x.data, undefined, '履歴から復元');
    }
  }
});

function commitScore(input: HTMLInputElement) {
  const v = input.value.trim();
  if (v === '') return false;
  const score = Number(v);
  const id = input.dataset.id!;
  if (input.dataset.chg === 'exr1score') {
    const cur = exr1State(data)?.scores[id];
    if (cur === score) return false;
    set(commitExr1Score(data, id, score));
    return true;
  }
  if (r1State(data).scores[id] === score) return false;
  set(r1Dispatch(data, { type: 'setScore', playerId: id, score }));
  return true;
}
function focusScore(i: number) {
  const els = [...app.querySelectorAll<HTMLInputElement>('input.score')];
  const nxt = els.find((x) => Number(x.dataset.i) > i) ?? els[els.length - 1];
  nxt?.focus(); nxt?.select();
}

app.addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'gform' && el.files?.[0]) {
    try {
      const r = importGformCsv(decodeCsvBytes(await el.files[0].arrayBuffer()), { capacity: 60 });
      const before = data.players.length;
      const next = addPlayers(data, r.players);
      gformMsg = `<b>${next.players.length - before}人を追加</b>（取消 ${r.cancelledCount}件 / キャンセル待ち ${r.waitlist.length}人）`
        + (r.waitlist.length ? `<br>キャンセル待ち: ${r.waitlist.map((w) => esc(fullName(w))).join('、')}` : '')
        + (r.warnings.length ? `<ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
      set(next);
    } catch (err) { alert(`読み込めませんでした: ${(err as Error).message}`); }
    el.value = '';
    return;
  }
  if (el.id === 'envcsv' && el.files?.[0]) {
    try { set(loadEnvelopes(data, decodeCsvBytes(await el.files[0].arrayBuffer()))); }
    catch (err) { alert(`読み込めませんでした: ${(err as Error).message}`); }
    el.value = '';
    return;
  }
  if (el.id === 'bkfile' && el.files?.[0]) {
    try {
      const { data: nd, savedAt } = parseBackup(await el.files[0].text());
      const when = savedAt ? fmtTime(savedAt) : '日時不明';
      if (confirm(`バックアップ（${when}保存・参加者${nd.players.length}人・操作${countEvents(nd)}件）を読み込みます。\n現在の内容はすべて置き換わります。よろしいですか？`)) {
        set({ ...nd, ui: { ...nd.ui } }, undefined, '読み込み後');
      }
    } catch (err) { alert(`読み込めませんでした: ${(err as Error).message}`); }
    el.value = '';
    return;
  }
  if (el.id === 'csv' && el.files?.[0]) {
    const text = decodeCsvBytes(await el.files[0].arrayBuffer());
    const list = rowsToPlayers(parseCsv(text));
    if (!list.length) return alert('読み込める参加者が見つかりませんでした。');
    set(addPlayers(data, list));
    alert(`${list.length}人を追加しました。`);
    return;
  }
  const k = el.dataset.chg;
  if (k === 'pl') set(updatePlayer(data, el.dataset.id!, { [el.dataset.f!]: el.value } as never));
  else if (k === 'tie') {
    const v = el.value.trim();
    set(r1Dispatch(data, { type: 'setTieInput', playerId: el.dataset.id!, field: el.dataset.f as never, value: v === '' ? null : Number(v) }));
    render();
  }
  else if (k === 'absent') set(updatePlayer(data, el.dataset.id!, { absent: el.checked }));
  else if (k === 'score' || k === 'exr1score') { if (!commitScore(el)) render(); }
});
app.addEventListener('keydown', (e) => {
  const el = e.target as HTMLInputElement;
  if (e.key === 'Enter' && el.classList?.contains('score')) {
    e.preventDefault();
    const i = Number(el.dataset.i);
    commitScore(el);
    focusScore(i);
  }
});
app.addEventListener('submit', (e) => {
  const f = e.target as HTMLFormElement;
  if (f.id !== 'addf') return;
  e.preventDefault();
  const fd = new FormData(f);
  const g = (k: string) => String(fd.get(k) ?? '').trim();
  set(addPlayers(data, [{ displayName: g('displayName'), ...(g('displayName2') ? { displayName2: g('displayName2') } : {}), affiliation: g('affiliation'), realName: g('realName'), kana: g('kana'), contact: g('contact') }]));
});

render();
broadcast();
try { slashRelay.start(); } catch { /* 中継は任意機能 */ }

// SF タイマー: 画面の残り時間だけを毎秒更新（再描画しない）。0になったら timeUp を1回だけ記録して表示画面へ送る
setInterval(() => {
  const els = document.querySelectorAll<HTMLElement>('[data-timer]');
  els.forEach((el) => {
    const key = el.dataset.timer!;
    const c = calcUnits(data).find((u) => u.ref.key === key);
    if (!c) return;
    const t = replayTimer(c.ref.timer);
    const rem = c.state.timeUp ? 0 : remainingMs(t, Date.now());
    el.textContent = `${Math.floor(rem / 60000)}:${String(Math.floor((rem % 60000) / 1000)).padStart(2, '0')}`;
    if (t.started && rem === 0 && !c.state.timeUp && c.state.phase === 'main') setWithCues(uDispatch(data, key, { type: 'timeUp' }));
  });
}, 500);
mountIntro({ getData: () => data, post: (m) => ch.postMessage(m) });
mountChampion({ getData: () => data, post: (m) => ch.postMessage(m) });
