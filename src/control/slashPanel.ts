// スラッシュ中継の設定ダイアログ。#app の外に自前の DOM を持つ（操作画面の再描画で入力が消えないように）。
// どんな失敗でも操作画面本体を止めない。
import type { SlashRelay } from './slashRelay';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const SLASH_BTN_ID = 'slashbtn';

export function mountSlashPanel(relay: SlashRelay): { open(): void } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let isOpen = false;

  const statusText = () => {
    const s = relay.status;
    const t = { off: 'オフ（得点表示に影響しません）', unset: '未設定', connecting: '接続中…', ok: 'つながっています', error: 'つながりません' }[s.kind];
    return `${t}${s.message && s.kind !== 'ok' ? `　${s.message}` : ''}`;
  };
  function paintStatus() {
    const btn = document.getElementById(SLASH_BTN_ID);
    if (btn) { btn.textContent = relay.label(); btn.dataset.state = relay.status.kind; }
    const st = host.querySelector<HTMLElement>('[data-slash-status]');
    if (st) {
      st.textContent = statusText();
      st.className = `slash-st ${relay.status.kind}`;
    }
    const ls = host.querySelector<HTMLElement>('[data-slash-last]');
    if (ls) {
      const l = relay.status.lastSlash;
      ls.textContent = l ? `最後に届いたスラッシュ: 問題${l.qno}${l.held ? '（判定待ち）' : ''} ${Array.from(l.text).slice(0, l.pos).join('')}／${Array.from(l.text).slice(l.pos).join('')}` : 'まだスラッシュは届いていません';
    }
  }
  relay.onStatus = paintStatus;

  function paint() {
    if (!isOpen) { host.innerHTML = ''; return; }
    host.innerHTML = `<div class="modal" data-slash-modal><div class="panel"><h2>スラッシュ中継</h2>
      <p class="note">別の端末（スマホ等）の担当者が入力したスラッシュを、表示画面の上の帯に出します（その問題の<b>正解・誤答・スルー</b>を押した時に出ます。担当者がスラッシュを付けていない問題は、問題文と解答だけが出ます）。<b>つながらなくても得点操作・表示は止まりません</b>（スラッシュの投影だけが止まります）。使わない時はオフのままにしてください。</p>
      <div class="row"><label><input type="checkbox" data-slash-on ${relay.prefs.on ? 'checked' : ''}> スラッシュ中継を使う</label></div>
      <div class="row" style="margin-top:8px"><label>中継URL <input type="url" data-slash-url size="42" placeholder="https://xxxx.pages.dev" value="${esc(relay.prefs.url)}" autocomplete="off"></label></div>
      <div class="row" style="margin-top:8px"><label>合言葉 <input type="password" data-slash-key size="24" value="${esc(relay.prefs.key)}" autocomplete="off"></label>
        <button class="btn" type="button" data-slash-show>表示／隠す</button></div>
      <div class="state" style="margin-top:10px"><b data-slash-status class="slash-st"></b></div>
      <div class="note" data-slash-last></div>
      <div class="row" style="margin-top:10px"><button class="btn navy" type="button" data-slash-save>保存して接続</button><button class="btn" type="button" data-slash-close>閉じる</button></div>
    </div></div>`;
    paintStatus();
  }

  host.addEventListener('click', (e) => {
    try {
      const t = e.target as HTMLElement;
      if (t.closest('[data-slash-close]') || t.matches('[data-slash-modal]')) { isOpen = false; paint(); return; }
      if (t.closest('[data-slash-show]')) { const k = host.querySelector<HTMLInputElement>('[data-slash-key]'); if (k) k.type = k.type === 'password' ? 'text' : 'password'; return; }
      if (t.closest('[data-slash-save]')) {
        const g = (s: string) => host.querySelector<HTMLInputElement>(s);
        relay.setPrefs({ on: !!g('[data-slash-on]')?.checked, url: g('[data-slash-url]')?.value.trim() ?? '', key: g('[data-slash-key]')?.value.trim() ?? '' });
        paintStatus();
      }
    } catch { /* 設定画面の不具合は操作画面に波及させない */ }
  });
  paintStatus();
  return { open() { isOpen = true; try { paint(); } catch { isOpen = false; } } };
}
