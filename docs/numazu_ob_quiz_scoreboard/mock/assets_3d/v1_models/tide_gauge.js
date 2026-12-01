/**
 * 8. 潮位標（7段）
 * - 3R-A (7up-down) 用の7段はしご型目盛り。
 * - 現在の段数（0〜7）に応じて可動マーカー位置と段の点灯色を切り替え可能。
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

  function makeNumberPlateTex(numStr) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#101010';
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
   * @param {number} [options.levels=7] 段数
   * @param {number} [options.currentLevel=3] 初期の潮位レベル（0〜levels）
   * @param {number} [options.width=0.9] 幅
   * @param {number} [options.height=3.2] 高さ
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createTideGauge(options) {
    const opts = options || {};
    const levels = opts.levels || 7;
    const width = opts.width || 0.9;
    const height = opts.height || 3.2;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'TideGauge';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const railMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });
    const baseMat = new THREE.MeshToonMaterial({ color: 0x0e2240, gradientMap: toonMap });

    // 左右の縦柱（はしごフレーム）
    const railGeo = new THREE.BoxGeometry(0.09, height, 0.12);
    const railEdgeGeo = new THREE.EdgesGeometry(railGeo);
    [-width / 2, width / 2].forEach(function (rx) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(rx, height / 2, 0);
      rail.castShadow = true;
      rail.add(new THREE.LineSegments(railEdgeGeo, edgeMat));
      group.add(rail);
    });

    // ベース台座
    const footGeo = new THREE.BoxGeometry(width + 0.3, 0.14, 0.28);
    const foot = new THREE.Mesh(footGeo, baseMat);
    foot.position.set(0, 0.07, 0);
    foot.add(new THREE.LineSegments(new THREE.EdgesGeometry(footGeo), edgeMat));
    group.add(foot);

    // 7段の横桟と番号札
    const rungs = [];
    const rungGeo = new THREE.BoxGeometry(width - 0.10, 0.20, 0.08);
    const rungEdgeGeo = new THREE.EdgesGeometry(rungGeo);
    const numGeo = new THREE.PlaneGeometry(0.24, 0.24);

    const stepH = (height - 0.45) / levels;
    const startY = 0.35;

    for (let i = 0; i < levels; i++) {
      const ry = startY + i * stepH;
      const mat = new THREE.MeshToonMaterial({ color: 0x26354d, gradientMap: toonMap });
      const rung = new THREE.Mesh(rungGeo, mat);
      rung.position.set(0, ry, 0);
      rung.add(new THREE.LineSegments(rungEdgeGeo, edgeMat));
      group.add(rung);

      // 右側の番号プレート（1〜7）
      const numMat = new THREE.MeshBasicMaterial({ map: makeNumberPlateTex(String(i + 1)) });
      const numMesh = new THREE.Mesh(numGeo, numMat);
      numMesh.position.set(width / 2 + 0.19, ry, 0.02);
      group.add(numMesh);

      rungs.push({ level: i + 1, mesh: rung, mat: mat, y: ry });
    }

    // 現在の潮位を示す可動フロート（赤い矢印スライダー）
    const markerGroup = new THREE.Group();
    const markerGeo = new THREE.BoxGeometry(width + 0.16, 0.12, 0.16);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xd61434 });
    const markerBox = new THREE.Mesh(markerGeo, markerMat);
    markerBox.add(new THREE.LineSegments(new THREE.EdgesGeometry(markerGeo), edgeMat));
    markerGroup.add(markerBox);
    group.add(markerGroup);

    function setLevel(lv) {
      const clamped = Math.max(0, Math.min(levels, Math.round(lv)));
      for (let i = 0; i < rungs.length; i++) {
        const active = (i + 1) <= clamped;
        if (active) {
          rungs[i].mat.color.set(i + 1 === levels ? 0xd61434 : 0x3ee08f);
        } else {
          rungs[i].mat.color.set(0x26354d);
        }
      }
      if (clamped === 0) {
        markerGroup.position.y = 0.16;
      } else {
        markerGroup.position.y = rungs[clamped - 1].y;
      }
    }

    setLevel(opts.currentLevel !== undefined ? opts.currentLevel : 3);

    group.userData = {
      rungs: rungs,
      markerGroup: markerGroup,
      setLevel: setLevel
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createTideGauge = createTideGauge;
})(typeof window !== 'undefined' ? window : globalThis);
