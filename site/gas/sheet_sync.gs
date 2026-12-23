/**
 * 沼東OB例会 / 宏大杯 エントリー → スプレッドシート反映用 Google Apps Script
 *
 * 使い方は docs/numazu_ob_quiz_scoreboard/cloudflare_setup.md の「スプレッドシート連携」を参照。
 * - 受け取るもの: 専用サイトから届く JSON {secret, entries:[...], syncedAt}
 * - スクリプトプロパティ SYNC_SECRET と secret が一致したときだけ、シート「エントリー」を全件書き直す
 * - このコードに秘密の値は書かない（SYNC_SECRET はスクリプトプロパティに入れる）
 */
var SHEET_NAME = 'エントリー';
var HEADER = ['受付番号', '状態', '本名', 'ふりがな', '表示名', '所属', 'メール', '受付日時', '更新日時', '名字', '名前', '当日本名使用', '表示名2', 'リスト表示名'];
var STATUS_LABEL = { confirmed: '参加確定', waitlist: 'キャンセル待ち', cancelled: 'キャンセル' };

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 先頭が = + - @ のセルを数式として解釈させない
function safe_(v) {
  var s = (v === null || v === undefined) ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function jst_(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
}

function doPost(e) {
  var data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut_({ ok: false, status: 400, error: 'bad_json' });
  }
  var expected = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
  if (!expected || !data || data.secret !== expected) {
    return jsonOut_({ ok: false, status: 403, error: 'forbidden' });
  }
  if (!Array.isArray(data.entries)) {
    return jsonOut_({ ok: false, status: 400, error: 'entries_required' });
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    return jsonOut_({ ok: false, status: 503, error: 'busy' });
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    var rows = data.entries.map(function (x) {
      return [
        safe_(x.receiptNo), STATUS_LABEL[x.status] || safe_(x.status), safe_(x.realName), safe_(x.kana),
        safe_(x.displayName), safe_(x.ki), safe_(x.contact), jst_(x.createdAt), jst_(x.updatedAt),
        safe_(x.familyName), safe_(x.givenName), x.useRealName ? 'はい' : '', safe_(x.displayName2), safe_(x.listName)
      ];
    });
    sh.clearContents();
    // 全列をテキスト扱いにして、ふりがなや番号が勝手に変換されないようにする
    sh.getRange(1, 1, Math.max(rows.length + 1, 2), HEADER.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight('bold').setBackground('#e8eef5');
    if (rows.length) sh.getRange(2, 1, rows.length, HEADER.length).setValues(rows);
    sh.setFrozenRows(1);
    // 最終同期時刻（P列。表の右に離して表示）
    sh.getRange('P1').setValue('最終同期');
    sh.getRange('Q1').setValue(jst_(data.syncedAt || new Date().toISOString()));
    sh.getRange('P2').setValue('件数');
    sh.getRange('Q2').setValue(rows.length);
    SpreadsheetApp.flush();
    return jsonOut_({ ok: true, status: 200, count: rows.length });
  } catch (err) {
    return jsonOut_({ ok: false, status: 500, error: 'write_failed' });
  } finally {
    lock.releaseLock();
  }
}

// ブラウザで URL を開いたときの確認用（データは返さない）
function doGet() {
  return jsonOut_({ ok: true, message: 'sheet sync endpoint' });
}
