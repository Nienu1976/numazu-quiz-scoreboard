/**
 * 5. 大会名の看板（「宏大杯」）
 * - 番号標識風の白地・赤枠・黒外枠の立体プレート＋背面鉄骨フレーム。
 */
(function (global) {
  'use strict';

  function getToonMap(customMap) {
    if (customMap) return customMap;
    const data = new Uint8Array([205, 205, 205, 255, 235, 235, 235, 255, 255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  function drawSignCanvas(canvas, title, subtitle, badge) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // 白地（生成り寄りの白）
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, w, h);

    // 外枠（赤）＋内細線（黒）
    ctx.strokeStyle = '#d61434';
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, w - 18, h - 18);

    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 4;
    ctx.strokeRect(22, 22, w - 44, h - 44);

    // 左端の番号標識風バッジ（指定があれば）
    let textCenterX = w * 0.5;
    let maxTextW = w - 80;
    if (badge) {
      const bw = 112;
      const bx = 28;
      const by = 28;
      const bh = h - 56;
      ctx.fillStyle = '#d61434';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#fcfaf5';
      ctx.font = '900 66px "Big Shoulders Stencil Display", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, bx + bw / 2, h / 2 + 4);

      textCenterX = bx + bw + (w - 28 - (bx + bw)) / 2;
      maxTextW = w - 28 - (bx + bw) - 24;
    }

    // メインタイトル（「宏大杯」等）
    const main = title || '宏大杯';
    let fontSize = subtitle ? 74 : 92;
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(main).width > maxTextW && fontSize > 28) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(main, textCenterX, subtitle ? h * 0.42 : h * 0.52);

    // サブタイトル（任意）
    if (subtitle) {
      let subSize = 26;
      ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      while (ctx.measureText(subtitle).width > maxTextW && subSize > 14) {
        subSize -= 2;
        ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      }
      ctx.fillStyle = '#d61434';
      ctx.fillText(subtitle, textCenterX, h * 0.76);
    }
  }

  /**
   * 大会名看板モデルを生成する
   * @param {Object} [options]
   * @param {string} [options.title='宏大杯'] 大会名
   * @param {string} [options.subtitle=''] サブタイトル
   * @param {string} [options.badge=''] 左端の番号標識バッジ（例: '01'）
   * @param {number} [options.width=4.4] 看板の幅
   * @param {number} [options.height=1.6] 看板の高さ
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createTitleSign(options) {
    const opts = options || {};
    const width = opts.width || 4.4;
    const height = opts.height || 1.6;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'TitleSign';

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    drawSignCanvas(canvas, opts.title || '宏大杯', opts.subtitle || '', opts.badge || '');

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    const frontMat = new THREE.MeshBasicMaterial({ map: tex });
    const sideMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });
    const boardGeo = new THREE.BoxGeometry(width, height, 0.14);
    const boardMesh = new THREE.Mesh(boardGeo, [
      sideMat, sideMat, sideMat, sideMat,
      frontMat, sideMat
    ]);
    boardMesh.castShadow = true;
    boardMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(boardGeo), new THREE.LineBasicMaterial({ color: 0x101010 })));
    group.add(boardMesh);

    // 上部吊り下げ金具（2箇所）
    const hangerGeo = new THREE.BoxGeometry(0.14, 0.36, 0.08);
    [-width * 0.34, width * 0.34].forEach(function (hx) {
      const hanger = new THREE.Mesh(hangerGeo, sideMat);
      hanger.position.set(hx, height / 2 + 0.16, -0.02);
      group.add(hanger);
    });

    group.userData = {
      boardMesh: boardMesh,
      canvas: canvas,
      texture: tex,
      setTitle: function (newTitle, newSubtitle, newBadge) {
        drawSignCanvas(canvas, newTitle, newSubtitle, newBadge);
        tex.needsUpdate = true;
      }
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createTitleSign = createTitleSign;
})(typeof window !== 'undefined' ? window : globalThis);
