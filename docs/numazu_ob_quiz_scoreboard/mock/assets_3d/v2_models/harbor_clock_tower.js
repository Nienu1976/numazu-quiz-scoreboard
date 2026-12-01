/**
 * 10. 港の時計塔 v2（リアル路線：錆びた鉄骨フレーム・正円白文字盤・信号灯ガラスドーム）
 * - 既存の関数名・引数・userData(lightMat, glowMat, setLightColor, setHands)を維持。
 */
(function (global) {
  'use strict';

  function drawClockFace(canvas) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.44;

    ctx.fillStyle = '#1d242e';
    ctx.fillRect(0, 0, w, h);

    // 正円の白い文字盤（楕円禁止のため rx === ry）
    ctx.fillStyle = '#faf7ef';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 8;
    ctx.stroke();

    ctx.fillStyle = '#101010';
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const mx = cx + Math.sin(a) * (r * 0.80);
      const my = cy - Math.cos(a) * (r * 0.80);
      const sz = i % 3 === 0 ? 14 : 7;
      ctx.fillRect(mx - sz / 2, my - sz / 2, sz, sz);
    }
  }

  /**
   * 港の時計塔モデルを生成する
   * @param {Object} [options]
   * @param {number|string} [options.lightColor=0x3ee08f]
   * @param {number} [options.hour=10]
   * @param {number} [options.minute=7]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createHarborClockTower(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBRV2;
    const initialColor = opts.lightColor !== undefined ? opts.lightColor : 0x3ee08f;
    const bevelSegs = quality === 'high' ? 3 : 1;

    const group = new THREE.Group();
    group.name = 'HarborClockTower';

    const concreteMat = P.createConcreteMaterial(quality, true);
    const rustMat = P.createRustMaterial(quality);
    const bodyPaint = P.createPaintedMaterial(quality, '#dfd6bf', true, 0.65);

    // コンクリート基壇
    const baseGeo = P.createRoundedBox(1.48, 0.52, 1.48, 0.05, bevelSegs);
    const baseMesh = new THREE.Mesh(baseGeo, concreteMat);
    baseMesh.position.y = 0.26;
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // 塔身
    const shaftGeo = P.createRoundedBox(1.10, 2.30, 1.10, 0.04, bevelSegs);
    const shaftMesh = new THREE.Mesh(shaftGeo, bodyPaint);
    shaftMesh.position.y = 1.66;
    shaftMesh.castShadow = quality === 'high';
    group.add(shaftMesh);

    // 四隅の錆びた鉄骨柱
    const girderGeo = P.createRoundedBox(0.11, 2.38, 0.11, 0.02, 1);
    [-0.53, 0.53].forEach(function (gx) {
      [-0.53, 0.53].forEach(function (gz) {
        const gMesh = new THREE.Mesh(girderGeo, rustMat);
        gMesh.position.set(gx, 1.66, gz);
        group.add(gMesh);
      });
    });

    // 時計室ハウジング
    const headGeo = P.createRoundedBox(1.34, 1.34, 1.34, 0.05, bevelSegs);
    const headMesh = new THREE.Mesh(headGeo, rustMat);
    headMesh.position.y = 3.45;
    headMesh.castShadow = quality === 'high';
    group.add(headMesh);

    // 正面文字盤（平坦で明るく）
    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = quality === 'high' ? 512 : 256;
    faceCanvas.height = quality === 'high' ? 512 : 256;
    drawClockFace(faceCanvas);
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.needsUpdate = true;

    const faceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.16, 1.16),
      new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.88, envMapIntensity: 0.12 })
    );
    faceMesh.position.set(0, 3.45, 0.675);
    group.add(faceMesh);

    // 時針・分針
    const hourPivot = new THREE.Group();
    hourPivot.position.set(0, 3.45, 0.695);
    const hourHand = new THREE.Mesh(
      P.createRoundedBox(0.07, 0.28, 0.02, 0.005, 1),
      new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.4 })
    );
    hourHand.position.y = 0.12;
    hourPivot.add(hourHand);
    group.add(hourPivot);

    const minPivot = new THREE.Group();
    minPivot.position.set(0, 3.45, 0.71);
    const minHand = new THREE.Mesh(
      P.createRoundedBox(0.05, 0.42, 0.02, 0.005, 1),
      new THREE.MeshStandardMaterial({ color: 0xc81432, roughness: 0.4 })
    );
    minHand.position.y = 0.18;
    minPivot.add(minHand);
    group.add(minPivot);

    // 寄棟屋根（錆鉄）
    const roofGeo = new THREE.ConeGeometry(0.98, 0.56, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roofMesh = new THREE.Mesh(roofGeo, rustMat);
    roofMesh.position.y = 4.38;
    group.add(roofMesh);

    // 信号灯（発光コア＋ガラスドーム＋グロー）
    const lightMat = new THREE.MeshBasicMaterial({ color: initialColor });
    const glowMat = new THREE.MeshBasicMaterial({
      color: initialColor,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.30, 16), lightMat);
    beaconMesh.position.y = 4.82;
    group.add(beaconMesh);

    const glassCover = new THREE.Mesh(
      P.createChamferedCylinder(0.24, 0.25, 0.36, 16, 0.03),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.32,
        roughness: 0.08,
        envMap: P.getHarborEnvMap()
      })
    );
    glassCover.position.y = 4.82;
    group.add(glassCover);

    const beaconGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.48, 16), glowMat);
    beaconGlow.position.y = 4.82;
    group.add(beaconGlow);

    const barGeo = P.createRoundedBox(0.08, 1.16, 0.10, 0.02, 1);
    [-0.71, 0.71].forEach(function (bx) {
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

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createHarborClockTower = createHarborClockTower;
})(typeof window !== 'undefined' ? window : globalThis);
