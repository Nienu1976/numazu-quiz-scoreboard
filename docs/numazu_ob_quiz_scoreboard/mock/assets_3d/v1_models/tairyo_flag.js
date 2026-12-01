/**
 * 1. 大漁旗（はためく布。中央に名前を差し替えられる面）
 * - 配色はベタ塗りのみ（藍地・赤白の斜め帯・生成りの文字枠）。グラデーション・楕円不使用。
 * - 頂点アニメーション対応の軽量メッシュ（16x10分割）。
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

  function drawFlagCanvas(canvas, name, subtitle) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // 藍の地（ベタ塗り）
    ctx.fillStyle = '#0e2240';
    ctx.fillRect(0, 0, w, h);

    // 放射状の赤白斜め帯（直線・多角形のみ、楕円不使用）
    const cx = 0;
    const cy = h * 0.5;
    const rays = [
      { a0: -0.58, a1: -0.40, color: '#d61434' },
      { a0: -0.40, a1: -0.26, color: '#fcfaf5' },
      { a0: -0.26, a1: -0.10, color: '#d61434' },
      { a0: 0.10, a1: 0.26, color: '#d61434' },
      { a0: 0.26, a1: 0.40, color: '#fcfaf5' },
      { a0: 0.40, a1: 0.58, color: '#d61434' }
    ];
    const len = w * 1.5;
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(r.a0) * len, cy + Math.sin(r.a0) * len);
      ctx.lineTo(cx + Math.cos(r.a1) * len, cy + Math.sin(r.a1) * len);
      ctx.closePath();
      ctx.fill();
    }

    // 上下の波ギザギザ文様（三角歯）
    const teeth = 16;
    const step = w / teeth;
    ctx.fillStyle = '#fcfaf5';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 0; i <= teeth; i++) {
      ctx.lineTo(i * step, i % 2 === 0 ? 22 : 6);
    }
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= teeth; i++) {
      ctx.lineTo(i * step, h - (i % 2 === 0 ? 22 : 6));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // 外周の黒縁取り
    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    // 左端の竿側補強布（赤）
    ctx.fillStyle = '#d61434';
    ctx.fillRect(0, 0, 26, h);
    ctx.fillStyle = '#101010';
    ctx.fillRect(26, 0, 5, h);

    // 右端のフリンジ帯（黄・黒）
    ctx.fillStyle = '#ffbe0b';
    ctx.fillRect(w - 18, 0, 18, h);

    // 中央の生成り文字枠（名前差し替えエリア）
    const boxX = Math.round(w * 0.19);
    const boxY = Math.round(h * 0.18);
    const boxW = Math.round(w * 0.66);
    const boxH = Math.round(h * 0.64);

    // 枠の影（オフセット矩形）
    ctx.fillStyle = '#101010';
    ctx.fillRect(boxX + 8, boxY + 8, boxW, boxH);

    // 生成りの地
    ctx.fillStyle = '#f5efe0';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    // 二重赤枠
    ctx.strokeStyle = '#d61434';
    ctx.lineWidth = 10;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 4;
    ctx.strokeRect(boxX + 12, boxY + 12, boxW - 24, boxH - 24);

    // 四隅の角飾り（矩形）
    ctx.fillStyle = '#d61434';
    const corner = 14;
    ctx.fillRect(boxX + 12, boxY + 12, corner, corner);
    ctx.fillRect(boxX + boxW - 12 - corner, boxY + 12, corner, corner);
    ctx.fillRect(boxX + 12, boxY + boxH - 12 - corner, corner, corner);
    ctx.fillRect(boxX + boxW - 12 - corner, boxY + boxH - 12 - corner, corner, corner);

    // メイン名前文字（染め抜き風）
    const mainText = name || '優勝者名';
    let fontSize = 68;
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    const maxTextW = boxW - 56;
    while (ctx.measureText(mainText).width > maxTextW && fontSize > 24) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textY = subtitle ? boxY + boxH * 0.43 : boxY + boxH * 0.5;
    ctx.fillText(mainText, boxX + boxW * 0.5, textY);

    // サブテキスト（期や肩書）
    if (subtitle) {
      let subSize = 30;
      ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      while (ctx.measureText(subtitle).width > maxTextW && subSize > 14) {
        subSize -= 2;
        ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      }
      ctx.fillStyle = '#d61434';
      ctx.fillText(subtitle, boxX + boxW * 0.5, boxY + boxH * 0.74);
    }
  }

  /**
   * 大漁旗モデルを生成する
   * @param {Object} [options]
   * @param {string} [options.name='優勝者名'] 中央に表示する名前
   * @param {string} [options.subtitle='第50期'] サブテキスト
   * @param {number} [options.width=3.6] 旗の幅
   * @param {number} [options.height=2.4] 旗の高さ
   * @param {number} [options.wavePhase=0.4] 初期の波打ち位相
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createTairyoFlag(options) {
    const opts = options || {};
    const width = opts.width || 3.6;
    const height = opts.height || 2.4;
    const wavePhase = opts.wavePhase !== undefined ? opts.wavePhase : 0.4;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'TairyoFlag';

    // 竿（左端 x = -width/2 付近に立てる）
    const poleX = -width / 2 - 0.06;
    const poleHeight = height + 1.1;
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.07, poleHeight, 8);
    const poleMat = new THREE.MeshToonMaterial({ color: 0x8c3f1e, gradientMap: toonMap });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(poleX, -0.35, 0);
    pole.castShadow = true;
    pole.add(new THREE.LineSegments(new THREE.EdgesGeometry(poleGeo), new THREE.LineBasicMaterial({ color: 0x101010 })));
    group.add(pole);

    // 竿先の金玉（正球・低ポリ）
    const finialGeo = new THREE.SphereGeometry(0.11, 8, 6);
    const finialMat = new THREE.MeshToonMaterial({ color: 0xffbe0b, gradientMap: toonMap });
    const finial = new THREE.Mesh(finialGeo, finialMat);
    finial.position.set(poleX, -0.35 + poleHeight / 2 + 0.08, 0);
    group.add(finial);

    // 旗吊り横棒
    const barGeo = new THREE.CylinderGeometry(0.03, 0.03, width + 0.14, 6);
    barGeo.rotateZ(Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, poleMat);
    bar.position.set(0, height / 2 + 0.05, 0);
    group.add(bar);

    // 布メッシュ（16x10の軽量分割）
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 340;
    drawFlagCanvas(canvas, opts.name || '優勝者名', opts.subtitle !== undefined ? opts.subtitle : '第50期');

    const flagTex = new THREE.CanvasTexture(canvas);
    flagTex.colorSpace = THREE.SRGBColorSpace;
    flagTex.anisotropy = 4;
    flagTex.needsUpdate = true;

    const clothGeo = new THREE.PlaneGeometry(width, height, 16, 10);
    const posAttr = clothGeo.attributes.position;
    const basePositions = new Float32Array(posAttr.array.length);
    basePositions.set(posAttr.array);

    const clothMat = new THREE.MeshToonMaterial({
      map: flagTex,
      gradientMap: toonMap,
      side: THREE.DoubleSide
    });
    const flagMesh = new THREE.Mesh(clothGeo, clothMat);
    flagMesh.castShadow = true;
    group.add(flagMesh);

    function setWave(phase) {
      const arr = posAttr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = basePositions[i];
        const by = basePositions[i + 1];
        // 竿側（左端）は固定し、右側ほど大きくはためく
        const t = Math.max(0, (bx + width / 2) / width);
        const zWave = Math.sin(t * 5.2 - phase) * 0.22 * t + Math.cos(by * 1.8 + phase * 0.7) * 0.04 * t;
        const yWave = Math.sin(t * 3.5 - phase * 0.8) * 0.06 * t;
        arr[i] = bx;
        arr[i + 1] = by + yWave;
        arr[i + 2] = zWave;
      }
      posAttr.needsUpdate = true;
      clothGeo.computeVertexNormals();
    }

    setWave(wavePhase);

    group.userData = {
      flagMesh: flagMesh,
      canvas: canvas,
      texture: flagTex,
      basePositions: basePositions,
      setWave: setWave,
      setText: function (newName, newSubtitle) {
        drawFlagCanvas(canvas, newName, newSubtitle);
        flagTex.needsUpdate = true;
      }
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createTairyoFlag = createTairyoFlag;
})(typeof window !== 'undefined' ? window : globalThis);
