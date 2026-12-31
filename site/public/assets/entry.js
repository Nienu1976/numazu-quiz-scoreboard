import { api, fillConfig, STATE_LABEL, fmtPeriod } from './common.js';
const $ = (id) => document.getElementById(id);
const form = $('f');
// チェックに応じて入力欄を隠す。戻る操作でチェックが復元される場合があるので表示時にも反映する
const syncNames = () => {
  const real = $('useRealName').checked, same = $('listSameAsEvent').checked;
  $('handle-box').hidden = real;
  $('list-box').hidden = same;
  $('list-warn').hidden = !(real && same);
};
$('useRealName').addEventListener('change', syncNames);
$('listSameAsEvent').addEventListener('change', syncNames);
window.addEventListener('pageshow', syncNames);
syncNames();
function renderCancelTs() {
  if (!tsKey || csWidget !== null || !window.turnstile || $('cancel-pane').hidden) return;
  $('c-ts-row').hidden = false;
  csWidget = window.turnstile.render('#c-ts', { sitekey: tsKey, callback: (t) => { csToken = t; }, 'expired-callback': () => { csToken = ''; } });
}
function showTab(name) {
  const cancel = name === 'cancel';
  $('tab-entry').setAttribute('aria-selected', String(!cancel));
  $('tab-cancel').setAttribute('aria-selected', String(cancel));
  $('cancel-pane').hidden = !cancel;
  $('entry-pane').hidden = cancel || closedForEntry;
  $('done').hidden = cancel || !submitted;
  if (cancel) renderCancelTs();
  history.replaceState(null, '', cancel ? '#cancel' : location.pathname);
}
$('tab-entry').addEventListener('click', () => showTab('entry'));
$('tab-cancel').addEventListener('click', () => showTab('cancel'));
let tsWidget = null, tsToken = '', csWidget = null, csToken = '', tsKey = null, submitted = false, closedForEntry = false;

const cfg = await api('/api/config');
if (cfg.ok) {
  fillConfig(cfg.data);
  $('privacy').textContent = cfg.data.entry.privacyNotice;
  const e = cfg.data.entry;
  if (e.state !== 'open') {
    const b = $('state-box');
    b.hidden = false; b.classList.add('bad');
    const p = fmtPeriod(e);
    b.textContent = `${STATE_LABEL[e.state]}${p && e.state === 'not_yet' ? `（受付期間：${p}）` : ''}`;
    closedForEntry = true;
    $('entry-pane').hidden = true;
    if (e.state === 'closed') {
      $('cf').hidden = true; document.querySelector('#cancel-pane .lead').hidden = true;
    }
  } else if (e.confirmed >= e.capacity) {
    const b = $('state-box'); b.hidden = false;
    b.textContent = `定員（${e.capacity}名）に達しています。今から申し込む場合はキャンセル待ちとなります。`;
  }
  tsKey = cfg.data.turnstileSiteKey;
  if (tsKey) {
    $('ts-row').hidden = false;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => { tsWidget = window.turnstile.render('#ts', { sitekey: tsKey, callback: (t) => { tsToken = t; }, 'expired-callback': () => { tsToken = ''; } }); renderCancelTs(); };
    document.head.append(s);
  }
}

function setErrors(fields = {}) {
  document.querySelectorAll('.err').forEach((n) => { n.textContent = fields[n.dataset.for] ?? ''; });
  const first = Object.keys(fields)[0];
  if (first) (document.getElementById(first) ?? document.querySelector(`[data-for="${first}"]`))?.scrollIntoView({ block: 'center' });
}
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fe = $('form-err'); fe.hidden = true; setErrors();
  const btn = $('submit'); btn.disabled = true; btn.textContent = '送信中…';
  const body = { website: $('website').value, consent: $('consent').checked, useRealName: $('useRealName').checked, listSameAsEvent: $('listSameAsEvent').checked, turnstileToken: tsToken };
  for (const k of ['familyName', 'givenName', 'kana', 'displayName', 'listName', 'ki', 'contact']) body[k] = $(k).value;
  const r = await api('/api/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  btn.disabled = false; btn.textContent = 'この内容でエントリーする';
  if (tsWidget !== null) { window.turnstile.reset(tsWidget); tsToken = ''; }
  if (r.ok) {
    submitted = true; $('entry-pane').hidden = true; $('state-box').hidden = true; $('done').hidden = false;
    $('d-no').textContent = r.data.receiptNo;
    const wait = r.data.status === 'waitlist';
    $('d-st').textContent = wait ? 'キャンセル待ちで受付' : '受付完了';
    $('d-st').classList.toggle('wait', wait);
    $('d-msg').textContent = wait ? `${r.data.displayName} さん、定員に達していたためキャンセル待ちとして受け付けました。空きが出た場合は運営からご連絡します。` : `${r.data.displayName} さん、エントリーを受け付けました。`;
    window.scrollTo({ top: 0 });
    return;
  }
  if (r.data?.fields) setErrors(r.data.fields);
  fe.hidden = false; fe.textContent = r.data?.message ?? '送信できませんでした。通信状況を確認して、もう一度お試しください。';
  fe.scrollIntoView({ block: 'center' });
});

$('cf').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fe = $('cancel-err'); fe.hidden = true;
  const btn = $('c-submit'); btn.disabled = true; btn.textContent = '送信中…';
  const r = await api('/api/entries/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ receiptNo: $('c-no').value, email: $('c-mail').value, website: $('c-website').value, turnstileToken: csToken }) });
  btn.disabled = false; btn.textContent = 'このエントリーをキャンセルする';
  if (csWidget !== null) { window.turnstile.reset(csWidget); csToken = ''; }
  if (r.ok) { $('cf').hidden = true; $('cancel-done').hidden = false; document.querySelector('#cancel-pane .lead').hidden = true; return; }
  fe.hidden = false; fe.textContent = r.data?.message ?? '送信できませんでした。通信状況を確認して、もう一度お試しください。';
}) ;
if (location.hash === '#cancel') showTab('cancel');
