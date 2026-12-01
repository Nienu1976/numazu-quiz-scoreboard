/**
 * 5. 大会名の看板（「宏大杯」） v2（リアル路線：ホーロー板・ボルト留め・縁の欠けと錆・背面鉄骨）
 * - 文字面は平坦で明るく、強い反射や影を落とさない設計。
 * - 既存の関数名・引数・userData(setTitle)を維持。
 */
(function (global) {
  'use strict';

  function drawSignCanvas(canvas, title, subtitle, badge) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // 明るい白地（文字面の可読性を最優先）
    ctx.fillStyle = '#faf7ef';
    ctx.fillRect(0, 0, w, h);

    // ホーローの赤枠
    ctx.strokeStyle = '#c81432';
    ctx.lineWidth = Math.round(w * 0.034);
    ctx.strokeRect(12, 12, w - 24, h - 24);

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 28, w - 56, h - 56);

    // 縁のわずかな欠け・錆表現（文字領域には一切かからない外周のみ）
    ctx.fillStyle = '#753319';
    ctx.fillRect(0, 0, 14, 10);
    ctx.fillRect(w - 18, 0, 18, 8);
    ctx.fillRect(0, h - 12, 16, 12);
    ctx.fillRect(w - 14, h - 14, 14, 14);
    ctx.fillRect(w * 0.35, 0, 12, 6);
    ctx.fillRect(w * 0.72, h - 6, 14, 6);

    // 番号標識バッジ
    let textCenterX = w * 0.5;
    let maxTextW = w - 96;
    if (badge) {
      const bw = Math.round(w * 0.21);
      const bx = 34;
      const by = 34;
      const bh = h - 68;
      ctx.fillStyle = '#c81432';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#faf7ef';
      ctx.font = `900 ${Math.round(h * 0.36)}px "Big Shoulders Stencil Display", Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, bx + bw / 2, h / 2 + 4);

      textCenterX = bx + bw + (w - 34 - (bx + bw)) / 2;
      maxTextW = w - 34 - (bx + bw) - 24;
    }

    // メインタイトル（「宏大杯」）
    const main = title || '宏大杯';
    let fontSize = subtitle ? Math.round(h * 0.38) : Math.round(h * 0.48);
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(main).width > maxTextW && fontSize > 28) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(main, textCenterX, subtitle ? h * 0.42 : h * 0.52);

    if (subtitle) {
      let subSize = Math.round(h * 0.14);
      ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      while (ctx.measureText(subtitle).width > maxTextW && subSize > 14) {
        subSize -= 2;
        ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      }
      ctx.fillStyle = '#c81432';
      ctx.fillText(subtitle, textCenterX, h * 0.76);
    }
  }

  /**
   * 大会名看板モデルを生成する
   * @param {Object} [options]
   * @param {string} [options.title='宏大杯']
   * @param {string} [options.subtitle='']
   * @param {string} [options.badge='']
   * @param {number} [options.width=4.4]
   * @param {number} [options.height=1.6]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createTitleSign(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBRV2;
    const width = opts.width || 4.4;
    const height = opts.height || 1.6;
    const bevelSegs = quality === 'high' ? 3 : 1;

    const group = new THREE.Group();
    group.name = 'TitleSign';

    const canvas = document.createElement('canvas');
    canvas.width = quality === 'high' ? 1024 : 512;
    canvas.height = quality === 'high' ? 384 : 192;
    drawSignCanvas(canvas, opts.title || '宏大杯', opts.subtitle || '', opts.badge || '');

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = quality === 'high' ? 8 : 2;
    tex.needsUpdate = true;

    const rustMat = P.createRustMaterial(quality);

    // 看板本体（ベベル付きホーロー板背面＋枠）
    const backingGeo = P.createRoundedBox(width, height, 0.12, 0.04, bevelSegs);
    const backingMesh = new THREE.Mesh(backingGeo, rustMat);
    backingMesh.castShadow = quality === 'high';
    backingMesh.receiveShadow = true;
    group.add(backingMesh);

    // 前面の文字プレート（平坦で明るく、反射を抑えて文字が常に読める）
    const faceGeo = new THREE.PlaneGeometry(width - 0.08, height - 0.08);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.12
    });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.position.z = 0.064;
    group.add(faceMesh);

    // 四隅の錆びたボルト頭（六角ボルト）
    const boltGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.04, 6);
    boltGeo.rotateX(Math.PI / 2);
    const bx = width / 2 - 0.16;
    const by = height / 2 - 0.16;
    [[-bx, by], [bx, by], [-bx, -by], [bx, -by]].forEach(function (pos) {
      const bolt = new THREE.Mesh(boltGeo, rustMat);
      bolt.position.set(pos[0], pos[1], 0.075);
      group.add(bolt);
    });

    // 背面の鉄骨アングルフレーム（上下横桟＋吊り金具）
    const barGeo = P.createRoundedBox(width * 0.92, 0.10, 0.08, 0.02, 1);
    [-height * 0.30, height * 0.30].forEach(function (ry) {
      const bar = new THREE.Mesh(barGeo, rustMat);
      bar.position.set(0, ry, -0.09);
      group.add(bar);
    });
    const hangerGeo = P.createRoundedBox(0.14, 0.38, 0.08, 0.02, 1);
    [-width * 0.34, width * 0.34].forEach(function (hx) {
      const hanger = new THREE.Mesh(hangerGeo, rustMat);
      hanger.position.set(hx, height / 2 + 0.16, -0.06);
      group.add(hanger);
    });

    group.userData = {
      boardMesh: backingMesh,
      canvas: canvas,
      texture: tex,
      setTitle: function (newTitle, newSubtitle, newBadge) {
        drawSignCanvas(canvas, newTitle, newSubtitle, newBadge);
        tex.needsUpdate = true;
      }
    };

    return group;
  }

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createTitleSign = createTitleSign;
})(typeof window !== 'undefined' ? window : globalThis);
