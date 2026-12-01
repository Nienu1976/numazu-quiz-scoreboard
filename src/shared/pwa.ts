/// <reference types="vite/client" />
// PWA: Service Worker の登録と更新検知。本番ビルド（app/）でのみ有効。
// 更新があれば画面右上に「新しいバージョンがあります」を出す。押すと切り替えて再読み込み（進行中の操作は壊さないよう自動では切り替えない）。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const showUpdate = (reg: ServiceWorkerRegistration) => {
    if (document.getElementById('pwa-update')) return;
    const b = document.createElement('button');
    b.id = 'pwa-update';
    b.type = 'button';
    b.textContent = '新しいバージョンがあります（押して更新）';
    b.style.cssText = 'position:fixed;top:8px;right:8px;z-index:9999;padding:8px 12px;font:700 14px sans-serif;background:#f0b400;color:#141414;border:2px solid #000;cursor:pointer';
    b.onclick = () => reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
    document.body.appendChild(b);
  };
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg); });
    });
    setInterval(() => { void reg.update().catch(() => undefined); }, 60 * 60 * 1000);
  }).catch(() => undefined);
  // 初回インストール（それまで SW が無い）では再読み込みしない。更新時（旧 SW が制御中）だけ切り替え後に再読み込み
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || !hadController) return; reloaded = true; location.reload(); });
}
