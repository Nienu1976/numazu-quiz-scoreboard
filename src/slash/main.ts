// スラッシュ入力（担当端末）。スマホ縦画面でも使える。得点操作とは別の端末で、問題文を読む声に合わせて文字をタップする。
// 記録は端末内（localStorage）に必ず残す。中継（Cloudflare）につながっていれば得点表示のプロジェクターにも出る。
import './style.css';
import { SlashSession } from './session';
import { SlashStore } from './store';
import { parseQuestionsFile, describeColumns } from './questions';
import { charsOf, insertSlash } from './text';
import { sha256Hex } from '../shared/slashClient';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const app = document.getElementById('app')!;
const store = new SlashStore();
const session = new SlashSession(store);
let csvMsg = '';

app.innerHTML = `
<div class="conn off" id="conn"><span class="dot"></span><div><b id="connT"></b><small id="connS"></small></div></div>
<div class="qhead">
  <button class="nav" type="button" data-act="prev" aria-label="前の問題">‹</button>
  <div class="qn"><small>問題番号（タップして入力）</small><input id="qno" type="text" inputmode="numeric" pattern="[0-9]*" aria-label="問題番号"></div>
  <button class="nav" type="button" data-act="next" aria-label="次の問題">›</button>
</div>
<div class="follow" id="follow"></div>
<div class="text" id="text"></div>
<div class="ans" id="ans"></div>
<div class="rec" id="rec"></div>
<div class="acts">
  <button type="button" data-act="undo" id="bUndo">やり直し（記録を消す）</button>
  <button type="button" data-act="head" id="bHead">読まれる前（先頭）</button>
  <button type="button" class="full" data-act="full" id="bFull">読み切り（全文）</button>
  <button type="button" class="skip" data-act="skip" id="bSkip">スルー（記録しない）</button>
  <button type="button" class="next" data-act="next" id="bNext">次の問題へ ›</button>
</div>
<div id="warn"></div>
<details id="settings">
  <summary>設定・問題文・書き出し</summary>
  <div class="set">
    <div class="row">
      <label class="btn">問題文ファイル（CSV/Excel）を読み込む<input type="file" id="qfile" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
      <button class="btn" type="button" data-act="export">記録をCSVで書き出す</button>
    </div>
    <div class="note" id="qinfo"></div>
    <label>中継URL（空欄なら中継を使わず、この端末だけで記録）<input type="url" id="url" placeholder="https://（運営から聞いたURL）" autocomplete="off" inputmode="url"></label>
    <label>合言葉（得点表示の操作画面と同じもの）<input type="password" id="key" autocomplete="off"></label>
    <div class="row"><button class="btn" type="button" data-act="showkey">合言葉を表示／隠す</button><button class="btn" type="button" data-act="retry">いま接続を試す</button></div>
    <div class="row"><button class="btn" type="button" data-act="hash">合言葉の登録用コードを表示（運営向け）</button></div>
    <div class="note" id="hashout" style="word-break:break-all"></div>
    <div class="note">記録はこの端末のブラウザ内に保存されています。ブラウザの「サイトデータ」を消すと消えるので、大会後は必ず「記録をCSVで書き出す」を行ってください。</div>
    <div class="row"><button class="btn danger" type="button" data-act="clearall">記録をすべて消す</button></div>
  </div>
</details>`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function renderConn() {
  const c = session.conn;
  const el = $('conn');
  const unsent = store.outbox.length;
  const t = { off: '中継なし（この端末だけで記録中）', ok: 'つながっています', quiet: 'つながっています（得点表示PCが見えません）', error: 'つながりません（記録はこの端末に保存中）' }[c.kind];
  el.className = `conn ${c.kind}`;
  $('connT').textContent = t;
  const sc = session.score;
  const parts: string[] = [];
  if (c.kind === 'ok' || c.kind === 'quiet') parts.push(sc.active ? `得点表示: 問題 ${sc.qno}（${sc.label}）` : `得点表示: ${sc.label || '待機中'}（スラッシュ対象外）`);
  if (c.kind === 'quiet' && c.message) parts.push(c.message);
  if (c.kind === 'error' && c.message) parts.push(c.message);
  if (c.kind === 'off' && store.settings.url) parts.push('合言葉を入力すると接続します');
  if (unsent) parts.push(`未送信 ${unsent}件（つながり次第、自動で送ります）`);
  $('connS').textContent = parts.join(' ／ ');
}

let lastKey = '';
function renderQuestion() {
  const qno = session.currentQno;
  const text = session.currentText;
  const rec = store.records.get(qno);
  const qi = $<HTMLInputElement>('qno');
  if (document.activeElement !== qi) qi.value = String(qno);
  $('follow').innerHTML = session.following
    ? '<span>● 得点表示の問題に自動で合わせています</span>'
    : session.score.active && session.conn.kind !== 'error'
      ? `<span>手動で選択中（得点表示は ${session.score.qno} 問目）</span><button type="button" data-act="follow">得点表示の問題に合わせる</button>`
      : '<span>手動で問題番号を選んでいます</span>';
  // 文字ボタンは内容が変わった時だけ作り直す
  const key = `${qno}|${text}|${rec?.pos ?? -1}`;
  if (key !== lastKey) {
    lastKey = key;
    if (text === null) {
      $('text').innerHTML = `<div class="empty">問題 ${qno} の問題文が入っていません。<br>下の「設定・問題文・書き出し」から問題文ファイル（CSV/Excel）を読み込んでください。${store.questions.size ? `<br>（読み込み済み: ${store.questions.size}問）` : ''}</div>`;
    } else {
      const cs = charsOf(text);
      const p = rec ? Math.min(rec.pos, cs.length) : -1;
      const sl = '<span class="sl" aria-label="スラッシュ">／</span>';
      $('text').innerHTML = (p === 0 ? sl : '') + cs.map((c, i) => `<button type="button" class="ch ${i < p ? 'r' : ''}" data-i="${i}">${esc(c)}</button>${i + 1 === p ? sl : ''}`).join('');
    }
  }
  const ans = text === null ? undefined : store.answers.get(qno);
  $('ans').innerHTML = ans ? `<span class="al">A.</span>${esc(ans)}` : text === null ? '' : '<span class="none">解答なし（問題文ファイルに解答の列がありません）</span>';
  $('rec').innerHTML = rec ? `<b>記録済み</b>　${esc(insertSlash(rec.text, rec.pos))}` : text === null ? '' : '読まれたところまでの最後の文字をタップ。もう一度タップすると、やり直せます';
  const has = text !== null;
  ($('bFull') as HTMLButtonElement).disabled = !has;
  ($('bHead') as HTMLButtonElement).disabled = !has;
  ($('bSkip') as HTMLButtonElement).disabled = !has && !rec;
  ($('bUndo') as HTMLButtonElement).disabled = !rec;
  $('bNext').style.display = session.following ? 'none' : '';
  $('qinfo').textContent = store.questions.size ? `問題文 ${store.questions.size}問を読み込み済み／記録 ${store.records.size}件${csvMsg ? `\n${csvMsg}` : ''}` : `問題文は未読み込みです${csvMsg ? `\n${csvMsg}` : ''}`;
  $('qinfo').style.whiteSpace = 'pre-wrap';
  $('warn').innerHTML = store.saveFailed ? '<div class="warn bad">この端末に保存できませんでした（容量不足やプライベートモードの可能性）。こまめに「記録をCSVで書き出す」を押してください。</div>' : '';
}
const render = () => { renderConn(); renderQuestion(); };
session.onChange = render;

app.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const ch = t.closest<HTMLElement>('.ch');
  if (ch) { session.tap(Number(ch.dataset.i)); return; }
  const a = t.closest<HTMLElement>('[data-act]')?.dataset.act;
  if (!a) return;
  switch (a) {
    case 'prev': return session.prev();
    case 'next': return session.next();
    case 'follow': return session.followScore();
    case 'full': return void session.full();
    case 'head': return void session.head();
    case 'skip': return session.skip();
    case 'undo': return session.undo();
    case 'retry': return void session.tick();
    case 'hash': {
      const k = $<HTMLInputElement>('key').value.trim();
      $('hashout').textContent = '';
      if (!k) { $('hashout').textContent = '先に合言葉を入力してください'; return; }
      void sha256Hex(k).then((h) => { $('hashout').textContent = `Cloudflare の SLASH_KEY_HASHES に登録する値: ${h}`; }).catch(() => { $('hashout').textContent = 'この環境では計算できません（https のページで開いてください）'; });
      return;
    }
    case 'showkey': { const k = $<HTMLInputElement>('key'); k.type = k.type === 'password' ? 'text' : 'password'; return; }
    case 'export': {
      if (!store.records.size) { alert('まだ記録がありません'); return; }
      const blob = new Blob([store.exportCsv()], { type: 'text/csv;charset=utf-8' });
      const a2 = document.createElement('a');
      const d = new Date();
      const p2 = (n: number) => String(n).padStart(2, '0');
      a2.href = URL.createObjectURL(blob);
      a2.download = `slash_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.csv`;
      document.body.appendChild(a2); a2.click(); a2.remove();
      setTimeout(() => URL.revokeObjectURL(a2.href), 10_000);
      return;
    }
    case 'clearall':
      if (confirm(`この端末の記録 ${store.records.size}件をすべて消します。書き出し済みですか？`) && confirm('本当に消しますか？（元に戻せません）')) { store.clearRecords(); lastKey = ''; render(); }
      return;
  }
});
$('qno').addEventListener('change', (e) => {
  const n = Number((e.target as HTMLInputElement).value.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
  if (Number.isFinite(n) && n >= 1) session.goto(n); else render();
});
$('qno').addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
$('qfile').addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement;
  const f = el.files?.[0];
  if (!f) return;
  try {
    const r = await parseQuestionsFile(f.name, await f.arrayBuffer());
    if (!r.questions.length) csvMsg = `読み込めませんでした: ${r.warnings.join(' / ')}`;
    else {
      if (store.questions.size && !confirm(`いまの問題文 ${store.questions.size}問を、新しい ${r.questions.length}問に入れ替えます（記録は消えません）。よろしいですか？`)) { el.value = ''; return; }
      store.setQuestions(r.questions);
      csvMsg = `${r.questions.length}問を読み込みました。\n${describeColumns(r)}${r.warnings.length ? `（注意 ${r.warnings.length}件: ${r.warnings.slice(0, 3).join(' / ')}${r.warnings.length > 3 ? ' …' : ''}）` : ''}`;
      lastKey = '';
    }
  } catch (err) { csvMsg = `読み込めませんでした: ${(err as Error).message}`; }
  el.value = '';
  render();
});
const url = $<HTMLInputElement>('url'), key = $<HTMLInputElement>('key');
url.value = store.settings.url; key.value = store.settings.key;
const saveCfg = () => { store.setSettings({ url: url.value.trim(), key: key.value.trim() }); void session.tick(); render(); };
url.addEventListener('change', saveCfg); key.addEventListener('change', saveCfg);
if (!store.settings.url && !store.questions.size) $<HTMLDetailsElement>('settings').open = true;

render();
void session.tick();
setInterval(() => { void session.tick(); }, 2500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { void session.tick(); void wake(); } });
// 画面が消えないようにする（対応ブラウザのみ）
async function wake() { try { await (navigator as unknown as { wakeLock?: { request(t: string): Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* 非対応・拒否は無視 */ } }
void wake();
