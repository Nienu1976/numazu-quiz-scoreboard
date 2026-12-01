/**
 * 10. 港の時計塔（灯の色を切り替えられる）
 * - SF（7分タイムレース）の背景装飾用。
 * - 角型時計塔＋正円文字盤（楕円禁止）＋色切替可能な信号灯ドーム＆サイドライト。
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

  function drawClockFace(canvas) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.44;

    ctx.fillStyle = '#18202c';
    ctx.fillRect(0, 0, w, h);

    // 正円の文字盤（楕円禁止のため rx === ry）
    ctx.fillStyle = '#fcfaf5';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 8;
    ctx.stroke();

    // 12個の目盛り
    ctx.fillStyle = '#101010';
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const mx = cx + Math.sin(a) * (r * 0.80);
      const my = cy - Math.cos(a) * (r * 0.80);
      const sz = i % 3 === 0 ? 12 : 7;
      ctx.fillRect(mx - sz / 2, my - sz / 2, sz, sz);
    }
  }

  /**
   * 港の時計塔モデルを生成する
   * @param {Object} [options]
   * @param {number|string} [options.lightColor=0x3ee08f] 信号灯の初期色
   * @param {number} [options.hour=10] 初期の時針（12時間）
   * @param {number} [options.minute=7] 初期の分針
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createHarborClockTower(options) {
    const opts = options || {};
    const initialColor = opts.lightColor !== undefined ? opts.lightColor : 0x3ee08f;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'HarborClockTower';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const bodyMat = new THREE.MeshToonMaterial({ color: 0xe5dbc2, gradientMap: toonMap });
    const trimMat = new THREE.MeshToonMaterial({ color: 0x8c3f1e, gradientMap: toonMap });
    const darkMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });

    // 基壇
    const baseGeo = new THREE.BoxGeometry(1.45, 0.50, 1.45);
    const baseMesh = new THREE.Mesh(baseGeo, darkMat);
    baseMesh.position.y = 0.25;
    baseMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), edgeMat));
    group.add(baseMesh);

    // 角型塔身
    const shaftGeo = new THREE.BoxGeometry(1.10, 2.30, 1.10);
    const shaftMesh = new THREE.Mesh(shaftGeo, bodyMat);
    shaftMesh.position.y = 1.65;
    shaftMesh.castShadow = true;
    shaftMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(shaftGeo), edgeMat));
    group.add(shaftMesh);

    // 塔身の錆色ライン帯
    const bandGeo = new THREE.BoxGeometry(1.16, 0.18, 1.16);
    const bandMesh = new THREE.Mesh(bandGeo, trimMat);
    bandMesh.position.y = 2.65;
    group.add(bandMesh);

    // 時計室（角型ハウジング）
    const headGeo = new THREE.BoxGeometry(1.32, 1.32, 1.32);
    const headMesh = new THREE.Mesh(headGeo, darkMat);
    headMesh.position.y = 3.45;
    headMesh.castShadow = true;
    headMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(headGeo), edgeMat));
    group.add(headMesh);

    // 正面文字盤
    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = 256;
    faceCanvas.height = 256;
    drawClockFace(faceCanvas);
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.needsUpdate = true;

    const faceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.16, 1.16),
      new THREE.MeshBasicMaterial({ map: faceTex })
    );
    faceMesh.position.set(0, 3.45, 0.67);
    group.add(faceMesh);

    // 時針・分針（ピボット回転）
    const hourPivot = new THREE.Group();
    hourPivot.position.set(0, 3.45, 0.69);
    const hourGeo = new THREE.BoxGeometry(0.07, 0.28, 0.02);
    const hourHand = new THREE.Mesh(hourGeo, new THREE.MeshBasicMaterial({ color: 0x101010 }));
    hourHand.position.y = 0.12;
    hourPivot.add(hourHand);
    group.add(hourPivot);

    const minPivot = new THREE.Group();
    minPivot.position.set(0, 3.45, 0.70);
    const minGeo = new THREE.BoxGeometry(0.05, 0.42, 0.02);
    const minHand = new THREE.Mesh(minGeo, new THREE.MeshBasicMaterial({ color: 0xd61434 }));
    minHand.position.y = 0.18;
    minPivot.add(minHand);
    group.add(minPivot);

    // 屋根
    const roofGeo = new THREE.ConeGeometry(0.96, 0.55, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roofMesh = new THREE.Mesh(roofGeo, trimMat);
    roofMesh.position.y = 4.38;
    roofMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo), edgeMat));
    group.add(roofMesh);

    // 切替可能な信号灯（頂上灯＋左右ライトバー＋グロー枠）
    const lightMat = new THREE.MeshBasicMaterial({ color: initialColor });
    const glowMat = new THREE.MeshBasicMaterial({
      color: initialColor,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const beaconGeo = new THREE.CylinderGeometry(0.20, 0.22, 0.34, 8);
    const beaconMesh = new THREE.Mesh(beaconGeo, lightMat);
    beaconMesh.position.y = 4.82;
    beaconMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(beaconGeo), edgeMat));
    group.add(beaconMesh);

    const beaconGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.44, 8), glowMat);
    beaconGlow.position.y = 4.82;
    group.add(beaconGlow);

    // 塔両側の縦ライトバー
    const barGeo = new THREE.BoxGeometry(0.08, 1.16, 0.10);
    [-0.70, 0.70].forEach(function (bx) {
      const bar = new THREE.Mesh(barGeo, lightMat);
      bar.position.set(bx, 3.45, 0.62);
      group.add(bar);
    });

    function setHands(hour, minute) {
      const mRad = -(minute / 60) * Math.PI * 2;
      const hRad = -(((hour % 12) + minute / 60) / 12) * Math.PI * 2;
      minPivot.rotation.z = mRad;
      hourPivot.rotation.z = hRad;
    }

    function setLightColor(color) {
      lightMat.color.set(color);
      glowMat.color.set(color);
    }

    setHands(opts.hour !== undefined ? opts.hour : 10, opts.minute !== undefined ? opts.minute : 7);

    group.userData = {
      lightMat: lightMat,
      glowMat: glowMat,
      setLightColor: setLightColor,
      setHands: setHands
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createHarborClockTower = createHarborClockTower;
})(typeof window !== 'undefined' ? window : globalThis);
