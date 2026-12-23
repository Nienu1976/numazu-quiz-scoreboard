// 共通: 設定の取得と「調整中」差し込み。HTMLは textContent で入れる（ユーザー入力を innerHTML に入れない）
const DEMO_CFG = {"event":{"name":"宏大杯","subtitle":"","dateISO":"2027-03-20","dateLabel":"2027年3月20日（土）","organizer":"NHQC6期","genre":"幅広い短文","eligibility":"次のいずれかを満たす方：①静岡県の教育機関に在籍している、または在籍していた大学4年生以下の方　②静岡県にゆかりがあるクイズ歴5年以内の社会人の方","venue":"静岡市内","schedule":null,"fee":null,"terms":null,"inquiry":null},"entry":{"capacity":60,"overflow":"waitlist","opensAt":"2027-02-01T00:00:00+09:00","closesAt":null,"privacyNotice":"（個人情報の取り扱い文面は調整中です。本名・ふりがな・メールアドレスは運営が確認し、大会の運営以外には使用しません。公開されるのは、会場の画面の当日使用する名前と、参加者リストの「リストに表示する名前」と所属です。これらに本名を選んだ場合は本名が公開されます。）","state":"open","confirmed":23,"waitlist":0},"turnstileSiteKey":null};
const DEMO_LIST = {"capacity":60,"confirmed":23,"waitlist":0,"entries":[{"no":"E0001","displayName":"しずおか","displayName2":"","ki":"静岡大2年"},{"no":"E0002","displayName":"港野","displayName2":"はるか","ki":"高校3年"},{"no":"E0003","displayName":"駿河","displayName2":"","ki":"社会人"},{"no":"E0004","displayName":"みかん","displayName2":"","ki":"大学1年"},{"no":"E0005","displayName":"汐見","displayName2":"航太郎","ki":"高校2年"},{"no":"E0006","displayName":"清水港","displayName2":"","ki":"社会人"},{"no":"E0007","displayName":"深海魚ハンター千本浜の主","displayName2":"","ki":"静岡大2年"},{"no":"E0008","displayName":"ぬまづ7","displayName2":"","ki":"高校3年"},{"no":"E0009","displayName":"駿河8","displayName2":"","ki":"社会人"},{"no":"E0010","displayName":"勅使河原","displayName2":"小百合","ki":"大学1年"},{"no":"E0011","displayName":"ふじ10","displayName2":"","ki":"高校2年"},{"no":"E0012","displayName":"清水港11","displayName2":"","ki":"社会人"},{"no":"E0013","displayName":"駿河湾アンモナイト研究会長","displayName2":"","ki":"静岡大2年"},{"no":"E0014","displayName":"ぬまづ13","displayName2":"","ki":"高校3年"},{"no":"E0015","displayName":"駿河14","displayName2":"","ki":"社会人"},{"no":"E0016","displayName":"海老名","displayName2":"陸","ki":"大学1年"},{"no":"E0017","displayName":"ふじ16","displayName2":"","ki":"高校2年"},{"no":"E0018","displayName":"清水港17","displayName2":"","ki":"社会人"},{"no":"E0019","displayName":"しずおか18","displayName2":"","ki":"静岡大2年"},{"no":"E0020","displayName":"ぬまづ19","displayName2":"","ki":"高校3年"},{"no":"E0021","displayName":"駿河20","displayName2":"","ki":"社会人"},{"no":"E0022","displayName":"みかん21","displayName2":"","ki":"大学1年"},{"no":"E0023","displayName":"ふじ22","displayName2":"","ki":"高校2年"}]};
export async function api(path, opts) {
  await new Promise((r) => setTimeout(r, 300));
  if (path === '/api/config') return { ok: true, status: 200, data: DEMO_CFG };
  if (path === '/api/entries' && !opts) return { ok: true, status: 200, data: DEMO_LIST };
  if (path === '/api/entries') { const b = JSON.parse(opts.body); return { ok: true, status: 201, data: { receiptNo: 'E0024', status: 'confirmed', displayName: (b.listSameAsEvent ? (b.useRealName ? b.familyName + '　' + b.givenName : b.displayName) : b.listName) || '（表示名）' } }; }
  if (path === '/api/entries/cancel') return { ok: true, status: 200, data: { ok: true } };
  return { ok: false, status: 404, data: null };
}
export const TBD = '調整中';
export function get(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
export function fillConfig(cfg, root = document) {
  root.querySelectorAll('[data-cfg]').forEach((el) => {
    const v = get(cfg, el.dataset.cfg);
    el.textContent = v ? String(v) : TBD;
    el.classList.toggle('tbd', !v);
  });
  const e = cfg.event;
  document.querySelectorAll('[data-event-title]').forEach((el) => { el.textContent = `${e.name} ${e.subtitle}`.trim(); });
}
export function fmtPeriod(entry) {
  const f = (iso) => new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!entry.opensAt && !entry.closesAt) return null;
  return `${entry.opensAt ? f(entry.opensAt) : ''} 〜 ${entry.closesAt ? f(entry.closesAt) : ''}`;
}
export const STATE_LABEL = { open: '受付中', not_yet: '受付開始前', closed: '受付終了', full: '定員に達しました（受付終了）' };
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); }
  for (const c of kids) n.append(c);
  return n;
}
