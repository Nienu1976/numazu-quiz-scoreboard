import { api, el } from './common.js';
const $ = (id) => document.getElementById(id);
const ST = { confirmed: '確定', waitlist: 'キャンセル待ち', cancelled: '取消' };
let all = [], editing = null;
const FIELDS = ['familyName', 'givenName', 'kana', 'displayName', 'listName', 'ki', 'contact', 'status'];
const CHECKS = ['useRealName', 'listSameAsEvent'];
const syncNames = () => { $('e-handle-box').hidden = $('e-useRealName').checked; $('e-list-box').hidden = $('e-listSameAsEvent').checked; };
for (const k of CHECKS) $(`e-${k}`).addEventListener('change', syncNames);

async function load() {
  const r = await api('/api/admin/entries');
  const box = $('a-err');
  if (!r.ok) { box.hidden = false; box.textContent = r.status === 401 || r.status === 403 ? '認証できません。Cloudflare Access のログインを確認してください。' : '読み込みに失敗しました。'; return; }
  box.hidden = true;
  all = r.data.entries;
  $('a-n').textContent = r.data.confirmed; $('a-cap').textContent = r.data.capacity;
  const w = $('a-wait'); w.hidden = r.data.waitlist === 0; w.textContent = `キャンセル待ち ${r.data.waitlist}名`;
  render();
}
function render() {
  const flt = $('flt').value, q = $('q').value.trim().toLowerCase();
  const body = $('rows'); body.replaceChildren();
  for (const e of all) {
    if (flt && e.status !== flt) continue;
    if (q && ![e.realName, e.kana, e.displayName, e.listName, e.ki, e.contact, e.receiptNo].some((v) => v.toLowerCase().includes(q))) continue;
    const t = new Date(e.createdAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const act = el('td', { class: 'act' }, el('button', { class: 'sm', type: 'button', onclick: () => openEdit(e) }, '修正'));
    if (e.status !== 'cancelled') act.append(' ', el('button', { class: 'sm warn', type: 'button', onclick: () => cancel(e) }, '取消'));
    else act.append(' ', el('button', { class: 'sm', type: 'button', onclick: () => patch(e.id, { status: 'waitlist' }) }, '待ちに戻す'));
    body.append(el('tr', { class: e.status === 'cancelled' ? 'cancelled' : '' },
      el('td', { class: 'num' }, e.receiptNo), el('td', {}, ST[e.status]), el('td', {}, e.realName), el('td', {}, e.kana),
      el('td', {}, ...(e.useRealName ? [e.displayName1, el('br'), e.displayName2, el('br'), el('small', {}, '本名')] : [e.displayName])),
      el('td', {}, e.listName), el('td', {}, e.ki), el('td', {}, e.contact), el('td', {}, t), act));
  }
}
async function patch(id, data) {
  const r = await api(`/api/admin/entries/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) { alert(r.data?.message ?? '更新に失敗しました'); return false; }
  await load(); return true;
}
async function cancel(e) {
  if (!confirm(`${e.receiptNo}（${e.displayName}）を取消します。よろしいですか？\n（データは残り、「待ちに戻す」「修正」で復元できます）`)) return;
  const r = await api(`/api/admin/entries/${e.id}`, { method: 'DELETE' });
  if (!r.ok) alert(r.data?.message ?? '取消に失敗しました'); else load();
}
function openEdit(e) {
  editing = e;
  $('dt').textContent = `${e.receiptNo} を修正`;
  for (const k of FIELDS) $(`e-${k}`).value = e[k];
  // 隠れる欄は空にしておき、チェックを外したら改めて入力してもらう
  if (e.useRealName) $('e-displayName').value = '';
  if (e.listSameAsEvent) $('e-listName').value = '';
  for (const k of CHECKS) $(`e-${k}`).checked = e[k];
  syncNames();
  $('d-err').hidden = true; $('dlg').showModal();
}
$('d-cancel').addEventListener('click', () => $('dlg').close());
$('df').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const data = {};
  for (const k of FIELDS) data[k] = $(`e-${k}`).value;
  for (const k of CHECKS) data[k] = $(`e-${k}`).checked;
  const r = await api(`/api/admin/entries/${editing.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) { const b = $('d-err'); b.hidden = false; b.textContent = [r.data?.message, ...Object.values(r.data?.fields ?? {})].filter(Boolean).join(' / '); return; }
  $('dlg').close(); load();
});
$('flt').addEventListener('change', render);
$('q').addEventListener('input', render);
load();

$('del-all').addEventListener('click', async () => {
  if (!confirm(`全${all.length}件のエントリーを完全に削除します。\nCSVの書き出しは済んでいますか？\n元に戻せません。続けますか？`)) return;
  const word = prompt('確認のため「削除」と入力してください');
  if (word !== '削除') { alert('入力が一致しなかったため、削除しませんでした。'); return; }
  const r = await api('/api/admin/entries', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE_ALL' }) });
  if (!r.ok) { alert(r.data?.message ?? '削除に失敗しました'); return; }
  alert(`${r.data.deleted}件を削除しました。`); load();
});

// ---- スプレッドシート連携 ----
const syncMsg = (j) => {
  if (!j.configured) return '未設定（Cloudflare に SHEET_SYNC_URL / SHEET_SYNC_SECRET を設定すると有効になります）';
  if (!j.last) return '設定済み。まだ送信していません';
  const t = new Date(j.last.at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  return j.last.ok ? `最終同期 ${t}（成功・${j.last.count}件）` : `最終同期 ${t}（失敗: ${j.last.message}）`;
};
function showSync(j) {
  const s = $('sync-st'); s.textContent = syncMsg(j); s.className = 'hint' + (j.configured && j.last && !j.last.ok ? ' bad' : '');
  $('sync-now').disabled = !j.configured;
}
async function loadSync() { const r = await api('/api/admin/sync'); if (r.ok) showSync(r.data); }
$('sync-now').addEventListener('click', async () => {
  const b = $('sync-now'); b.disabled = true; $('sync-st').textContent = '送信中…';
  const r = await api('/api/admin/sync', { method: 'POST' });
  if (r.data && r.data.configured !== undefined) showSync(r.data); else $('sync-st').textContent = r.data?.message ?? '送信に失敗しました';
  b.disabled = !(r.data && r.data.configured);
});
loadSync();
