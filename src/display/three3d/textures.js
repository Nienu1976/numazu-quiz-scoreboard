import { drawName, nameLines } from '../name';
/** 所属などの自由記述を札幅に収める（収まらなければ縮小、最小でも収まらなければ省略記号） */
function drawFit(ctx, text, x, y, maxW, size, minSize) {
  let f = size;
  ctx.font = `700 ${f}px "BIZ UDPGothic", sans-serif`;
  while (ctx.measureText(text).width > maxW && f > minSize) { f -= 2; ctx.font = `700 ${f}px "BIZ UDPGothic", sans-serif`; }
  let t = text;
  while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -1);
  ctx.fillText(t === text ? t : t.slice(0, -1) + '…', x, y);
}
/**
 * 2R 3Dスコアボード用 プロシージャルテクスチャ生成モジュール
 * - 沼津港モチーフ（生成り・黒板・船体の赤・錆・駿河湾の藍）
 * - グラデーション禁止制約に従い、すべてフラット塗り＋離散トーンで描画
 */
(function (global) {
  'use strict';

  const nameFont = (s) => `400 ${s}px "Dela Gothic One", "Hiragino Kaku Gothic ProN", sans-serif`;

  const PALETTE = {
    ai: '#0e2240',
    sea: '#0a1a33',
    kinari: '#f5efe0',
    kinari2: '#e5dbc2',
    shiro: '#fcfaf5',
    aka: '#d61434',
    sabi: '#8c3f1e',
    koku: '#1f2b26',
    chalk: '#f4f6ee',
    sig: '#3ee08f',
    reach: '#ffbe0b',
    ink: '#101010',
    plate: {
      r: { bg: '#d61434', fg: '#fcfaf5' },
      b: { bg: '#2260cc', fg: '#fcfaf5' },
      y: { bg: '#f5b800', fg: '#101010' },
      g: { bg: '#209954', fg: '#fcfaf5' }
    }
  };

  /**
   * 3段階トゥーンランプテクスチャ（グラデーションのないくっきりした陰影用）
   * 最小輝度を高めに保ち、プロジェクターでも札の面が暗くならないようにする
   */
  function createToonGradientMap() {
    const data = new Uint8Array([
      205, 205, 205, 255,
      235, 235, 235, 255,
      255, 255, 255, 255
    ]);
    const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  function configureTexture(tex, anisotropy) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy || 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 札の前面テクスチャを描画・更新する
   * 下部黒板は別メッシュ（tagPivot）でめくれるため、ここは上部の帯・名前・期＋下地を描画
   */
  function drawCardFront(canvas, player, index, hasStreak, isWin, isReach) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const plate = PALETTE.plate[player.c] || PALETTE.plate.g;
    const pad = String(index + 1).padStart(2, '0');

    // 背景（通常: 明るい生成り、勝ち抜け: 白、準決勝の正解・誤答の瞬間: 赤・青で塗る）
    const flashBg = player.flash === 'ok' ? PALETTE.aka : player.flash === 'ng' ? PALETTE.plate.b.bg : null;
    ctx.fillStyle = flashBg || (isWin ? PALETTE.shiro : PALETTE.kinari);
    ctx.fillRect(0, 0, w, h);

    // わずかな木目ストライプ（フラットな離散色）
    if (!isWin && !flashBg) {
      ctx.fillStyle = '#ece3cc';
      for (let y = 110; y < h; y += 28) {
        ctx.fillRect(0, y, w, 4);
      }
    }

    // 上部金属プレート帯
    const bandH = 112;
    // 決勝(F)の優勝者は帯が赤に変わる
    const champ = (isWin && player.kind === 'F') || !!player.topRed;
    ctx.fillStyle = champ ? PALETTE.aka : plate.bg;
    ctx.fillRect(0, 0, w, bandH);

    // 席番号（港の番号標識風ステンシル）
    ctx.fillStyle = champ ? PALETTE.shiro : plate.fg;
    ctx.font = '900 84px "Big Shoulders Stencil Display", Impact, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(pad, 24, bandH / 2 + 4);

    // 連答権チップ（保持中のみ）
    if (hasStreak) {
      const chipW = 148;
      const chipH = 54;
      const cx = w - chipW - 22;
      const cy = (bandH - chipH) / 2;
      ctx.fillStyle = PALETTE.sig;
      ctx.fillRect(cx, cy, chipW, chipH);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(cx, cy, chipW, chipH);

      ctx.fillStyle = '#062814';
      ctx.font = '400 32px "Dela Gothic One", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('連答権', cx + chipW / 2, cy + chipH / 2 + 2);
    }

    // 外枠線（黒・直角）
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(5, 5, w - 10, h - 10);
    // 帯の境界線
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, bandH, w, 6);

    // プレイヤー名（最も大きく、常に正面から読める）
    ctx.fillStyle = flashBg ? PALETTE.shiro : PALETTE.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // 全角4文字（110px×4）までは基準のまま。2行名は名字／名前
    drawName(ctx, nameLines(player.n, player.n2), {
      x: 26, maxW: w - 52, font: nameFont,
      one: { size: 110, y: 262 }, two: { size: 92, y: [212, 310] }
    });
    // 所属は表示しない（主催者回答）。名前を主役にする

    // 3R-C: 次の選択者は黄色い札（連答権の緑とは別）
    if (player.selector) {
      const sw = 200, sh = 54, sx = w - sw - 24, sy = 322;
      ctx.fillStyle = '#f0b400';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.fillStyle = '#141414';
      ctx.font = '400 34px "Dela Gothic One", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('選択者', sx + sw / 2, sy + sh / 2 + 2);
    }

    // サドンデス対象者の印（左下・名前の下）
    if (player.sd) {
      const sw = 236, sh = 54, sx = 24, sy = 322;
      ctx.fillStyle = PALETTE.aka;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.fillStyle = PALETTE.shiro;
      ctx.font = '400 34px "Dela Gothic One", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('サドンデス', sx + sw / 2, sy + sh / 2 + 2);
    }

    // 状態枠アクセント
    if (flashBg) {
      ctx.lineWidth = 20;
      ctx.strokeStyle = PALETTE.shiro;
      ctx.strokeRect(20, 20, w - 40, h - 40);
    } else if (isWin) {
      ctx.lineWidth = 14;
      ctx.strokeStyle = PALETTE.aka;
      ctx.strokeRect(12, 12, w - 24, h - 24);
    } else if (isReach) {
      ctx.lineWidth = 16;
      ctx.strokeStyle = PALETTE.reach;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      if (hasStreak) {
        ctx.lineWidth = 8;
        ctx.strokeStyle = PALETTE.sig;
        ctx.strokeRect(24, 24, w - 48, h - 48);
      }
    } else if (hasStreak) {
      ctx.lineWidth = 12;
      ctx.strokeStyle = PALETTE.sig;
      ctx.strokeRect(11, 11, w - 22, h - 22);
    }
  }

  /**
   * 札の裏面テクスチャ（失格時の錆色面）
   */
  function drawCardBack(canvas, player) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = PALETTE.sabi;
    ctx.fillRect(0, 0, w, h);

    // 錆の離散テクスチャ（フラット矩形）
    ctx.fillStyle = '#753216';
    for (let i = 0; i < 18; i++) {
      const rx = (i * 97) % (w - 60);
      const ry = (i * 131) % (h - 40);
      ctx.fillRect(rx, ry, 44 + (i % 3) * 18, 14);
    }

    ctx.lineWidth = 10;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(5, 5, w - 10, h - 10);

    // 名前（裏面にも出す）
    ctx.fillStyle = PALETTE.kinari;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawName(ctx, nameLines(player.n, player.n2), {
      x: w / 2, maxW: w - 60, font: nameFont,
      one: { size: 88, y: 160 }, two: { size: 72, y: [122, 206] }
    });

    // 大きな「失格」枠
    const boxW = 300;
    const boxH = 148;
    const bx = (w - boxW) / 2;
    const by = 276;
    ctx.lineWidth = 12;
    ctx.strokeStyle = PALETTE.kinari;
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.fillStyle = PALETTE.kinari;
    ctx.font = '400 100px "Dela Gothic One", sans-serif';
    ctx.fillText('失格', w / 2, by + boxH / 2 + 4);
  }


  /** 3R-A / 3R-B / ExR2 / F 用の黒板面（受信した値をそのまま描く） */
  function drawRoundTag(ctx, w, h, p) {
    if (p.kind === 'F' && (p.st === 'win' || p.champRank)) {
      // 優勝演出: 優勝（赤）/ 準優勝 / 3位 / 4位
      const label = p.st === 'win' ? '優勝' : p.champRank === 2 ? '準優勝' : p.champRank + '位';
      ctx.fillStyle = p.st === 'win' ? PALETTE.aka : PALETTE.koku;
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = PALETTE.shiro;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `400 ${label.length > 2 ? 110 : 150}px "Dela Gothic One", sans-serif`;
      ctx.fillText(label, w / 2, h / 2 + 6);
      return;
    }
    ctx.fillStyle = PALETTE.koku;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const big = (text, size, unit) => {
      ctx.fillStyle = PALETTE.chalk;
      ctx.font = `900 ${size}px "Big Shoulders Stencil Display", Impact, sans-serif`;
      ctx.fillText(text, 28, h - 26);
      const nw = ctx.measureText(text).width;
      ctx.fillStyle = '#b9c2b2';
      ctx.font = '400 52px "Dela Gothic One", sans-serif';
      ctx.fillText(unit, 28 + nw + 10, h - 38);
    };
    const xboxes = (n, on, size) => {
      const gap = n >= 3 ? 14 : 18;
      const bx = w - size - 26;
      for (let k = 0; k < n; k++) {
        const by = 28 + k * (size + gap);
        if (k < on) {
          ctx.fillStyle = PALETTE.sabi;
          ctx.fillRect(bx, by, size, size);
          ctx.fillStyle = PALETTE.kinari;
          ctx.font = `700 ${size * 0.8}px "BIZ UDPGothic", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('×', bx + size / 2, by + size / 2 + 2);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        } else {
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#8a7e6e';
          ctx.strokeRect(bx, by, size, size);
        }
      }
    };
    if (p.kind === '3R-A') { big(String(p.score), 206, '点'); xboxes(2, p.x, 76); }
    else if (p.kind === 'SF') { big(String(p.score), 206, '点'); }
    else if (p.kind === '3R-C') { big(String(p.o), 206, '○'); xboxes(3, p.x, 52); }
    else if (p.kind === 'ExR2') { big(String(p.o), 206, '○'); xboxes(1, p.x, 96); }
    else if (p.kind === '3R-B') {
      big(String(p.c * p.w), 170, '点');
      ctx.fillStyle = '#b9c2b2';
      ctx.font = '400 40px "Dela Gothic One", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('正', w - 120, 90);
      ctx.fillText('誤', w - 120, 180);
      ctx.fillStyle = PALETTE.chalk;
      ctx.font = '900 84px "Big Shoulders Stencil Display", Impact, sans-serif';
      ctx.fillText(String(p.c), w - 28, 94);
      ctx.fillText(String(p.w), w - 28, 184);
      ctx.textAlign = 'left';
    } else if (p.kind === 'F') {
      big(String(p.o), 150, '○');
      if (p.rest > 0) {
        ctx.fillStyle = PALETTE.shiro;
        ctx.fillRect(w - 232, 30, 204, 196);
        ctx.fillStyle = PALETTE.aka;
        ctx.font = '400 44px "Dela Gothic One", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('休み', w - 130, 98);
        ctx.fillStyle = '#101010';
        ctx.font = '900 120px "Big Shoulders Stencil Display", Impact, sans-serif';
        ctx.fillText(String(p.rest), w - 150, 204);
        ctx.font = '400 40px "Dela Gothic One", sans-serif';
        ctx.fillText('問', w - 76, 200);
        ctx.textAlign = 'left';
      } else {
        for (let k = 0; k < 10; k++) {
          const px = w - 232 + (k % 5) * 42, py = 40 + Math.floor(k / 5) * 90;
          if (k < p.o) { ctx.fillStyle = PALETTE.chalk; ctx.fillRect(px, py, 34, 76); }
          else { ctx.lineWidth = 5; ctx.strokeStyle = '#8a7e6e'; ctx.strokeRect(px, py, 34, 76); }
        }
      }
    }
  }

  /**
   * 準決勝の黒板: 伏せ札 / 開けた得点 / 勝ち抜け / 同点 / 正解・誤答の瞬間
   */
  function drawSfTag(ctx, w, h, p) {
    const fill = (bg) => { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); ctx.lineWidth = 8; ctx.strokeStyle = '#000000'; ctx.strokeRect(4, 4, w - 8, h - 8); };
    const text = (t, x, y, font, color, align) => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y); };
    const stencil = (s) => `900 ${s}px "Big Shoulders Stencil Display", Impact, sans-serif`;
    const dela = (s) => `400 ${s}px "Dela Gothic One", sans-serif`;
    if (p.flash) {
      fill(PALETTE.shiro);
      const ok = p.flash === 'ok';
      text(ok ? '○正解' : '×誤答', w / 2, h / 2 + 8, dela(136), ok ? PALETTE.aka : PALETTE.plate.b.bg);
      return;
    }
    const mode = p.sf.mode;
    if (mode === 'hidden') {
      // 伏せ札: 藍の板に生成りの内枠と「?」
      fill('#16325a');
      ctx.lineWidth = 10;
      ctx.strokeStyle = PALETTE.kinari;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.fillStyle = PALETTE.kinari;
      ctx.fillRect(48, h / 2 - 8, 108, 16);
      ctx.fillRect(w - 156, h / 2 - 8, 108, 16);
      text('?', w / 2, h / 2 + 14, stencil(210), PALETTE.kinari);
      return;
    }
    const pass = mode === 'pass', tie = mode === 'tie';
    fill(pass ? PALETTE.aka : tie ? PALETTE.reach : PALETTE.koku);
    const ink = tie ? PALETTE.ink : PALETTE.chalk;
    const num = String(p.score).replace('-', '−');
    ctx.font = stencil(206);
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(num, 28, h - 30);
    const nw = ctx.measureText(num).width;
    ctx.font = dela(52);
    ctx.fillText('点', 28 + nw + 10, h - 42);
    if (pass) { text('勝ち', w - 92, 84, dela(62), PALETTE.shiro); text('抜け', w - 92, 168, dela(62), PALETTE.shiro); }
    else if (tie) text('同点', w - 92, h / 2 + 4, dela(62), ink);
    else { text(String(p.sf.place), w - 118, h / 2 + 8, stencil(120), ink); text('位', w - 58, h / 2 + 30, dela(48), ink); }
  }

  /**
   * 下部黒板 / 勝ち抜け赤板テクスチャ
   */
  function drawScoreTag(canvas, player, loseLimit) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const isWin = player.st === 'win';
    if (player.sf) { drawSfTag(ctx, w, h, player); return; }
    if (player.kind && (!isWin || player.kind === 'F')) { drawRoundTag(ctx, w, h, player); return; }

    if (isWin) {
      ctx.fillStyle = PALETTE.aka;
      ctx.fillRect(0, 0, w, h);

      ctx.lineWidth = 8;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(4, 4, w - 8, h - 8);

      // 「1抜け」
      ctx.fillStyle = PALETTE.shiro;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '900 190px "Big Shoulders Stencil Display", Impact, sans-serif';
      const rankStr = String(player.rank || 1);
      ctx.fillText(rankStr, 28, h - 32);
      const numW = ctx.measureText(rankStr).width;

      ctx.font = '400 84px "Dela Gothic One", sans-serif';
      ctx.fillText('抜け', 28 + numW + 12, h - 42);

      // 右側に縦書き風「勝ち抜け」
      ctx.font = '400 44px "Dela Gothic One", sans-serif';
      ctx.textAlign = 'center';
      const chars = ['勝', 'ち', '抜', 'け'];
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, w - 48, 56 + idx * 50);
      });
    } else {
      // 黒板地
      ctx.fillStyle = PALETTE.koku;
      ctx.fillRect(0, 0, w, h);

      // チョークの擦れ（離散ドット・線）
      ctx.fillStyle = 'rgba(238, 240, 230, 0.06)';
      for (let i = 0; i < 14; i++) {
        ctx.fillRect((i * 73) % w, (i * 41) % h, 50, 3);
      }

      ctx.lineWidth = 8;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(4, 4, w - 8, h - 8);

      // ○の数字。リーチ中は数字の場所に「リーチ」を出す（×の箱は右に残す）
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      if (player.reach) {
        const early = player.o < 4; // 連答権を持った3○のリーチは、○の数も小さく残す
        ctx.fillStyle = PALETTE.reach;
        ctx.font = '400 112px "Dela Gothic One", sans-serif';
        ctx.fillText('リーチ', 30, early ? h - 40 : h / 2 + 40);
        if (early) {
          ctx.fillStyle = PALETTE.chalk;
          ctx.font = '400 56px "Dela Gothic One", sans-serif';
          ctx.fillText(player.o + '○', 34, 76);
        }
      } else {
        ctx.fillStyle = PALETTE.chalk;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = '900 206px "Big Shoulders Stencil Display", Impact, sans-serif';
        const numStr = String(player.o);
        ctx.fillText(numStr, 28, h - 26);
        const nw = ctx.measureText(numStr).width;

        ctx.fillStyle = '#b9c2b2';
        ctx.font = '400 56px "Dela Gothic One", sans-serif';
        ctx.fillText('○', 28 + nw + 10, h - 38);
      }

      // 右側の×枠（2つ縦並び）
      const boxSize = 76;
      const bx = w - boxSize - 26;
      for (let k = 0; k < loseLimit; k++) {
        const by = 28 + k * (boxSize + 18);
        const on = k < player.x;
        if (on) {
          ctx.fillStyle = PALETTE.sabi;
          ctx.fillRect(bx, by, boxSize, boxSize);
          ctx.lineWidth = 6;
          ctx.strokeStyle = PALETTE.sabi;
          ctx.strokeRect(bx, by, boxSize, boxSize);
          ctx.fillStyle = PALETTE.kinari;
          ctx.font = '700 62px "BIZ UDPGothic", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('×', bx + boxSize / 2, by + boxSize / 2 + 2);
        } else {
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#8a7e6e';
          ctx.strokeRect(bx, by, boxSize, boxSize);
        }
      }
    }
  }

  /**
   * 飛び出しポップアップ（「+1」 / 「連答 +2」 / 「リーチ!!」）用テクスチャ
   */
  function drawPopup(canvas, text, mode) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const isRen = mode === true || mode === 'ren';
    const isReach = mode === 'reach';

    ctx.fillStyle = isReach ? PALETTE.reach : isRen ? PALETTE.sig : PALETTE.ink;
    ctx.fillRect(6, 6, w - 12, h - 12);

    ctx.lineWidth = 12;
    ctx.strokeStyle = (isReach || isRen) ? '#000000' : PALETTE.shiro;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    ctx.fillStyle = (isReach || isRen) ? '#101010' : PALETTE.shiro;
    ctx.font = `400 ${isReach ? 82 : isRen ? 72 : 66}px "Dela Gothic One", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 3);
  }

  global.HarborTextures = {
    PALETTE,
    createToonGradientMap,
    makeCanvas,
    configureTexture,
    drawCardFront,
    drawCardBack,
    drawScoreTag,
    drawPopup
  };
})(window);
