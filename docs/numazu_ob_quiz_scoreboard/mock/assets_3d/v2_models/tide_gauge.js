/**
 * 8. 潮位標（7段） v2（リアル路線：白と赤の目盛り板・下部の濡れと藻・variant: 'slim' 対応）
 * - 既存の関数名・引数・userData(rungs, markerGroup, setLevel)を維持。
 * - 追加要望: variant: 'slim' で札の横に置ける薄型版（幅を約1/4に収める）。
 */
(function (global) {
  'use strict';

  function makeGaugeBoardTexture(levels, quality) {
    const w = 128;
    const h = quality === 'high' ? 1024 : 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#f5f0e2';
    ctx.fillRect(0, 0, w, h);

    // 赤と白の交互目盛り帯
    const segs = levels * 2;
    const segH = h / segs;
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#c81432' : '#f5f0e2';
      ctx.fillRect(0, i * segH, 34, segH);
    }

    // 下部の濡れ・藻汚れ
    const wetY = h * 0.68;
    ctx.fillStyle = 'rgba(38, 62, 34, 0.35)';
    ctx.fillRect(0, wetY, w, h - wetY);
    ctx.fillStyle = 'rgba(18, 28, 22, 0.28)';
    ctx.fillRect(0, h * 0.80, w, h * 0.20);

    // 目盛り線
    ctx.fillStyle = '#141414';
    for (let lv = 1; lv <= levels; lv++) {
      const y = h - (lv / (levels + 0.5)) * h;
      ctx.fillRect(0, y - 2, w, 4);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  function makeNumberPlateTex(numStr) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#faf7ef';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, 60, 60);
    ctx.fillStyle = '#101010';
    ctx.font = '900 44px "Big Shoulders Stencil Display", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numStr, 32, 34);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 潮位標（7段）モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.levels=7]
   * @param {number} [options.currentLevel=3]
   * @param {number} [options.width]
   * @param {number} [options.height=3.2]
   * @param {'default'|'slim'} [options.variant='default']
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createTideGauge(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const isSlim = opts.variant === 'slim';
    const P = global.HarborPBRV2;
    const levels = opts.levels || 7;
    const width = opts.width || (isSlim ? 0.42 : 0.90);
    const height = opts.height || 3.2;
    const bevelSegs = quality === 'high' ? 2 : 1;

    const group = new THREE.Group();
    group.name = 'TideGauge';

    const rustMat = P.createRustMaterial(quality);
    const concreteMat = P.createConcreteMaterial(quality, true);

    // 背面の白赤目盛り板（下部は濡れて藻が付く）
    const boardTex = makeGaugeBoardTexture(levels, quality);
    const boardGeo = P.createRoundedBox(width * (isSlim ? 0.72 : 0.45), height, 0.06, 0.015, bevelSegs);
    const boardMat = new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.65,
      metalness: 0.08,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 0.45
    });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.position.set(isSlim ? 0 : -width * 0.22, height / 2, -0.05);
    group.add(boardMesh);

    // 左右の錆びた鉄骨縦柱（ベベル付き）
    const railW = isSlim ? 0.05 : 0.085;
    const railGeo = P.createRoundedBox(railW, height, 0.10, 0.015, 1);
    [-width / 2, width / 2].forEach(function (rx) {
      const rail = new THREE.Mesh(railGeo, rustMat);
      rail.position.set(rx, height / 2, 0);
      rail.castShadow = quality === 'high';
      group.add(rail);
    });

    // ベース台座（濡れたコンクリート）
    const footGeo = P.createRoundedBox(width + (isSlim ? 0.14 : 0.30), 0.14, 0.24, 0.03, bevelSegs);
    const foot = new THREE.Mesh(footGeo, concreteMat);
    foot.position.set(0, 0.07, 0);
    foot.receiveShadow = true;
    group.add(foot);

    // 7段の横桟と番号札
    const rungs = [];
    const rungGeo = P.createRoundedBox(width - railW, 0.18, 0.07, 0.015, 1);
    const numSz = isSlim ? 0.17 : 0.24;
    const numGeo = new THREE.PlaneGeometry(numSz, numSz);

    const stepH = (height - 0.45) / levels;
    const startY = 0.35;

    for (let i = 0; i < levels; i++) {
      const ry = startY + i * stepH;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x26354d,
        roughness: 0.55,
        metalness: 0.2
      });
      const rung = new THREE.Mesh(rungGeo, mat);
      rung.position.set(0, ry, 0.01);
      group.add(rung);

      const numMat = new THREE.MeshStandardMaterial({
        map: makeNumberPlateTex(String(i + 1)),
        roughness: 0.88,
        envMapIntensity: 0.12
      });
      const numMesh = new THREE.Mesh(numGeo, numMat);
      numMesh.position.set(width / 2 + (isSlim ? 0.12 : 0.18), ry, 0.02);
      group.add(numMesh);

      rungs.push({ level: i + 1, mesh: rung, mat: mat, y: ry });
    }

    // 現在の潮位を示す可動フロート
    const markerGroup = new THREE.Group();
    const markerGeo = P.createRoundedBox(width + 0.12, 0.11, 0.14, 0.02, 1);
    const markerMat = new THREE.MeshStandardMaterial({
      color: 0xd61434,
      emissive: 0x45040f,
      roughness: 0.4
    });
    markerGroup.add(new THREE.Mesh(markerGeo, markerMat));
    group.add(markerGroup);

    function setLevel(lv) {
      const clamped = Math.max(0, Math.min(levels, Math.round(lv)));
      for (let i = 0; i < rungs.length; i++) {
        const active = (i + 1) <= clamped;
        if (active) {
          rungs[i].mat.color.set(i + 1 === levels ? 0xd61434 : 0x3ee08f);
          rungs[i].mat.emissive.set(i + 1 === levels ? 0x3a040d : 0x0c3822);
        } else {
          rungs[i].mat.color.set(0x26354d);
          rungs[i].mat.emissive.set(0x000000);
        }
      }
      markerGroup.position.y = clamped === 0 ? 0.16 : rungs[clamped - 1].y;
    }

    setLevel(opts.currentLevel !== undefined ? opts.currentLevel : 3);

    group.userData = {
      rungs: rungs,
      markerGroup: markerGroup,
      setLevel: setLevel
    };

    return group;
  }

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createTideGauge = createTideGauge;
})(typeof window !== 'undefined' ? window : globalThis);
