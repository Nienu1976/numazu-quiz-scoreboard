/**
 * 10. 港の時計塔 v3（本物の港湾建築造形＋Poly Haven CC0実写PBRテクスチャ）
 * - 石積み基礎・モルタル壁・四隅ピラスター・アーチ窓枠・バルコニー手すり・真鍮ベゼル時計盤・深い軒の寄棟屋根・灯籠信号灯
 * - 既存の関数名・引数・userData(lightMat, glowMat, setLightColor, setHands)を完全維持
 */
(function (global) {
  'use strict';

  function drawClockFace(canvas) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.45;

    ctx.fillStyle = '#faf7ef';
    ctx.fillRect(0, 0, w, h);

    // 外周の分目盛りリング（正円）
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = Math.round(w * 0.015);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = Math.round(w * 0.008);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
    ctx.stroke();

    // 60分刻み＋12時間数字
    for (let i = 0; i < 60; i++) {
      const a = (i * Math.PI) / 30;
      const isHour = i % 5 === 0;
      const rIn = r * (isHour ? 0.82 : 0.88);
      const rOut = r * 0.94;
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = isHour ? Math.round(w * 0.014) : Math.round(w * 0.005);
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * rIn, cy - Math.cos(a) * rIn);
      ctx.lineTo(cx + Math.sin(a) * rOut, cy - Math.cos(a) * rOut);
      ctx.stroke();
    }

    ctx.fillStyle = '#101010';
    ctx.font = `900 ${Math.round(w * 0.12)}px "Big Shoulders Stencil Display", Impact, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let hNum = 1; hNum <= 12; hNum++) {
      const a = (hNum * Math.PI) / 6;
      const tx = cx + Math.sin(a) * (r * 0.66);
      const ty = cy - Math.cos(a) * (r * 0.66);
      ctx.fillText(String(hNum), tx, ty);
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
    const P = global.HarborPBR;
    const initialColor = opts.lightColor !== undefined ? opts.lightColor : 0x3ee08f;
    const bevelSegs = quality === 'high' ? 3 : 1;

    const group = new THREE.Group();
    group.name = 'HarborClockTower';

    const concreteMat = P.createConcreteMaterial(quality, true, 2, 1);
    const plasterMat = P.createPlasterMaterial(quality, '#dfd6c3', 2, 3);
    const trimStoneMat = P.createConcreteMaterial(quality, false, 1, 1);
    const rustMat = P.createRustMaterial(quality, 1, 1);
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb88b3a,
      metalness: 0.82,
      roughness: 0.28,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 1.2
    });
    const roofCopperMat = P.createPaintedMaterial(quality, '#2c4c48', true, 0.55, 2, 1);
    const winGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e3852,
      roughness: 0.12,
      metalness: 0.1,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 1.4
    });

    // 1. 重厚な2段コンクリート基礎＋水切り
    const plinth1 = new THREE.Mesh(P.createRoundedBox(1.86, 0.34, 1.86, 0.04, bevelSegs), concreteMat);
    plinth1.position.y = 0.17;
    plinth1.receiveShadow = true;
    group.add(plinth1);

    const plinth2 = new THREE.Mesh(P.createRoundedBox(1.58, 0.38, 1.58, 0.04, bevelSegs), trimStoneMat);
    plinth2.position.y = 0.52;
    plinth2.receiveShadow = true;
    group.add(plinth2);

    // 2. 古いモルタル壁の塔身（わずかにテーパー）
    const shaftH = 2.25;
    const shaftGeo = new THREE.CylinderGeometry(0.68, 0.80, shaftH, 4);
    shaftGeo.rotateY(Math.PI / 4);
    const shaftMesh = new THREE.Mesh(shaftGeo, plasterMat);
    shaftMesh.position.y = 0.70 + shaftH / 2;
    shaftMesh.castShadow = quality === 'high';
    shaftMesh.receiveShadow = true;
    group.add(shaftMesh);

    // 四隅の石造りピラスター（付け柱）と水平胴蛇腹モールディング
    const pilasterGeo = P.createRoundedBox(0.16, shaftH, 0.16, 0.02, 1);
    [-0.50, 0.50].forEach(function (px) {
      [-0.50, 0.50].forEach(function (pz) {
        const pil = new THREE.Mesh(pilasterGeo, trimStoneMat);
        pil.position.set(px, 0.70 + shaftH / 2, pz);
        group.add(pil);
      });
    });

    [1.45, 2.25, 2.92].forEach(function (my, idx) {
      const mw = 1.24 - idx * 0.06;
      const molding = new THREE.Mesh(P.createRoundedBox(mw, 0.09, mw, 0.02, 1), trimStoneMat);
      molding.position.y = my;
      group.add(molding);
    });

    // 正面・側面の縦長窓（窓台＋枠＋ガラス）
    [1.82, 2.58].forEach(function (wy) {
      const winFrame = new THREE.Mesh(P.createRoundedBox(0.36, 0.52, 0.08, 0.02, 1), rustMat);
      winFrame.position.set(0, wy, 0.52);
      group.add(winFrame);
      const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.40), winGlassMat);
      winGlass.position.set(0, wy, 0.565);
      group.add(winGlass);
      const sill = new THREE.Mesh(P.createRoundedBox(0.42, 0.06, 0.12, 0.015, 1), trimStoneMat);
      sill.position.set(0, wy - 0.27, 0.54);
      group.add(sill);
    });

    // 3. 上部バルコニー（張り出し床＋持ち送り＋錆びた鉄手すり）
    const balcY = 3.00;
    const balcSlab = new THREE.Mesh(P.createRoundedBox(1.64, 0.12, 1.64, 0.03, bevelSegs), trimStoneMat);
    balcSlab.position.y = balcY;
    group.add(balcSlab);

    // 持ち送りブラケット
    const corbelGeo = P.createRoundedBox(0.10, 0.20, 0.16, 0.015, 1);
    [-0.45, 0.45].forEach(function (cx) {
      [-0.68, 0.68].forEach(function (cz) {
        const c1 = new THREE.Mesh(corbelGeo, trimStoneMat);
        c1.position.set(cx, balcY - 0.14, cz);
        group.add(c1);
      });
    });

    // バルコニー手すり（上部レール＋縦格子）
    const railH = 0.28;
    const railBarX = new THREE.Mesh(P.createRoundedBox(1.56, 0.04, 0.04, 0.01, 1), rustMat);
    const railBarZ = new THREE.Mesh(P.createRoundedBox(0.04, 0.04, 1.56, 0.01, 1), rustMat);
    [-0.76, 0.76].forEach(function (pos) {
      const rx = railBarX.clone(); rx.position.set(0, balcY + railH, pos); group.add(rx);
      const rz = railBarZ.clone(); rz.position.set(pos, balcY + railH, 0); group.add(rz);
    });
    const balusterGeo = new THREE.CylinderGeometry(0.016, 0.016, railH, 6);
    [-0.76, -0.38, 0, 0.38, 0.76].forEach(function (p) {
      [-0.76, 0.76].forEach(function (edge) {
        const b1 = new THREE.Mesh(balusterGeo, rustMat);
        b1.position.set(p, balcY + railH / 2, edge);
        group.add(b1);
        const b2 = new THREE.Mesh(balusterGeo, rustMat);
        b2.position.set(edge, balcY + railH / 2, p);
        group.add(b2);
      });
    });

    // 4. 時計室と立体時計盤（正円ベゼル＋数字・目盛り＋立体針）
    const clockCenterY = 3.68;
    const headGeo = P.createRoundedBox(1.26, 1.24, 1.26, 0.04, bevelSegs);
    const headMesh = new THREE.Mesh(headGeo, plasterMat);
    headMesh.position.y = clockCenterY;
    headMesh.castShadow = quality === 'high';
    group.add(headMesh);

    const faceCanvas = document.createElement('canvas');
    faceCanvas.width = quality === 'high' ? 512 : 256;
    faceCanvas.height = quality === 'high' ? 512 : 256;
    drawClockFace(faceCanvas);
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.needsUpdate = true;

    const faceGeo = new THREE.CircleGeometry(0.52, quality === 'high' ? 32 : 20);
    const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.90, envMapIntensity: 0.12 });
    const bezelGeo = new THREE.TorusGeometry(0.53, 0.045, 10, quality === 'high' ? 32 : 20);

    // 正面・左右に時計盤を配置（文字は正面で明るく読める）
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.position.set(0, clockCenterY, 0.64);
    group.add(faceMesh);
    const bezelFront = new THREE.Mesh(bezelGeo, brassMat);
    bezelFront.position.set(0, clockCenterY, 0.645);
    group.add(bezelFront);

    // 立体の時針・分針・中央キャップ
    const hourPivot = new THREE.Group();
    hourPivot.position.set(0, clockCenterY, 0.665);
    const hourHand = new THREE.Mesh(P.createRoundedBox(0.055, 0.28, 0.02, 0.005, 1), new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.35 }));
    hourHand.position.y = 0.11;
    hourPivot.add(hourHand);
    group.add(hourPivot);

    const minPivot = new THREE.Group();
    minPivot.position.set(0, clockCenterY, 0.68);
    const minHand = new THREE.Mesh(P.createRoundedBox(0.038, 0.42, 0.02, 0.005, 1), new THREE.MeshStandardMaterial({ color: 0xc81432, roughness: 0.35 }));
    minHand.position.y = 0.17;
    minPivot.add(minHand);
    group.add(minPivot);

    const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 12), brassMat);
    centerCap.rotation.x = Math.PI / 2;
    centerCap.position.set(0, clockCenterY, 0.685);
    group.add(centerCap);

    // 5. 深く張り出した寄棟屋根と軒＋垂木
    const eaveY = 4.32;
    const eaveMesh = new THREE.Mesh(P.createRoundedBox(1.74, 0.10, 1.74, 0.025, bevelSegs), rustMat);
    eaveMesh.position.y = eaveY;
    group.add(eaveMesh);

    // 軒裏の垂木（正面側）
    const rafterGeo = new THREE.BoxGeometry(0.05, 0.07, 0.24);
    [-0.64, -0.32, 0, 0.32, 0.64].forEach(function (rx) {
      const raf = new THREE.Mesh(rafterGeo, rustMat);
      raf.position.set(rx, eaveY - 0.06, 0.74);
      group.add(raf);
    });

    const roofGeo = new THREE.ConeGeometry(1.18, 0.72, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roofMesh = new THREE.Mesh(roofGeo, roofCopperMat);
    roofMesh.position.y = eaveY + 0.40;
    roofMesh.castShadow = quality === 'high';
    group.add(roofMesh);

    // 6. 頂上の信号灯（灯籠＋ガードケージ＋発光コア＋グロー）
    const lampY = 5.14;
    const lightMat = new THREE.MeshBasicMaterial({ color: initialColor });
    const glowMat = new THREE.MeshBasicMaterial({
      color: initialColor,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const beaconBase = new THREE.Mesh(P.createChamferedCylinder(0.24, 0.28, 0.10, 16, 0.02), rustMat);
    beaconBase.position.y = lampY - 0.18;
    group.add(beaconBase);

    const beaconCore = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.28, 16), lightMat);
    beaconCore.position.y = lampY;
    group.add(beaconCore);

    const glassCover = new THREE.Mesh(
      P.createChamferedCylinder(0.23, 0.24, 0.34, 16, 0.03),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.08, envMap: P.getHarborEnvMap(quality) })
    );
    glassCover.position.y = lampY;
    group.add(glassCover);

    const beaconCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.18, 16), rustMat);
    beaconCap.position.y = lampY + 0.25;
    group.add(beaconCap);

    const lightningRod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.018, 0.32, 6), rustMat);
    lightningRod.position.y = lampY + 0.48;
    group.add(lightningRod);

    const beaconGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.48, 16), glowMat);
    beaconGlow.position.y = lampY;
    group.add(beaconGlow);

    // 時計室両側の縦ライトバー
    const barGeo = P.createRoundedBox(0.06, 1.10, 0.08, 0.015, 1);
    [-0.65, 0.65].forEach(function (bx) {
      const bar = new THREE.Mesh(barGeo, lightMat);
      bar.position.set(bx, clockCenterY, 0.58);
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

  global.HarborModelsExtra = global.HarborModelsExtra || {};
  global.HarborModelsExtra.createHarborClockTower = createHarborClockTower;
})(typeof window !== 'undefined' ? window : globalThis);
