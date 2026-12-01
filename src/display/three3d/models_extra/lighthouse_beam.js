/**
 * 2. 灯台と光の帯 v2（リアル路線：潮風塗装・ガラス灯室・ボリューム光芒）
 * - 既存の関数名・引数・userData(beamPivot, outerBeam, innerBeam, setBeamAngle, setBeamYaw, setBeamVisible)を維持。
 */
(function (global) {
  'use strict';

  function makeBeamGradientTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    // 3Dの光芒なので放射・線形グラデーションで大気中の光の減衰を表現
    const gX = ctx.createLinearGradient(0, 0, 256, 0);
    gX.addColorStop(0.0, 'rgba(255, 244, 184, 0.95)');
    gX.addColorStop(0.25, 'rgba(255, 240, 165, 0.65)');
    gX.addColorStop(0.75, 'rgba(255, 232, 140, 0.18)');
    gX.addColorStop(1.0, 'rgba(255, 224, 120, 0.0)');
    ctx.fillStyle = gX;
    ctx.fillRect(0, 0, 256, 128);

    // 上下エッジのソフトフェード
    ctx.globalCompositeOperation = 'destination-in';
    const gY = ctx.createLinearGradient(0, 0, 0, 128);
    gY.addColorStop(0.0, 'rgba(255,255,255,0)');
    gY.addColorStop(0.22, 'rgba(255,255,255,1)');
    gY.addColorStop(0.78, 'rgba(255,255,255,1)');
    gY.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = gY;
    ctx.fillRect(0, 0, 256, 128);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 灯台と光の帯モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.height=4.2]
   * @param {number} [options.beamLength=9.0]
   * @param {number} [options.beamColor=0xfff2a6]
   * @param {number} [options.beamOpacity=0.45]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createLighthouseAndBeam(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBR;
    const height = opts.height || 4.2;
    const beamLength = opts.beamLength || 9.0;
    const beamColor = opts.beamColor !== undefined ? opts.beamColor : 0xfff2a6;
    const beamOpacity = opts.beamOpacity !== undefined ? opts.beamOpacity : 0.45;
    const radSeg = quality === 'high' ? 24 : 14;

    const group = new THREE.Group();
    group.name = 'LighthouseAndBeam';

    const concreteMat = P.createConcreteMaterial(quality, false);
    concreteMat.color.setHex(0xd6dadf);
    const whitePaintMat = P.createPaintedMaterial(quality, '#edeae0', true, 0.62);
    const redPaintMat = P.createPaintedMaterial(quality, '#b82538', true, 0.58);
    const rustMat = P.createRustMaterial(quality);

    // 濡れたコンクリート基壇（滑らかな円柱＋面取り）
    const baseH = height * 0.14;
    const baseGeo = P.createChamferedCylinder(0.64, 0.80, baseH, radSeg, 0.04);
    const baseMesh = new THREE.Mesh(baseGeo, concreteMat);
    baseMesh.position.y = baseH / 2;
    baseMesh.castShadow = quality === 'high';
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // 基礎の石積み段差リング
    const plinthGeo = P.createChamferedCylinder(0.56, 0.62, 0.12, radSeg, 0.025);
    const plinth = new THREE.Mesh(plinthGeo, concreteMat);
    plinth.position.y = baseH + 0.05;
    group.add(plinth);

    // 塔身（白と少し褪色した赤の帯を24角で滑らかに）
    const towerH = height * 0.64;
    const segRatios = [0.28, 0.20, 0.22, 0.16, 0.14];
    const segMats = [whitePaintMat, redPaintMat, whitePaintMat, redPaintMat, whitePaintMat];
    const rBottom = 0.50;
    const rTop = 0.30;

    let curY = baseH + 0.08;
    for (let i = 0; i < segRatios.length; i++) {
      const sh = towerH * segRatios[i];
      const t0 = (curY - baseH) / towerH;
      const t1 = (curY + sh - baseH) / towerH;
      const rb = rBottom + (rTop - rBottom) * t0;
      const rt = rBottom + (rTop - rBottom) * t1;
      const segGeo = P.createChamferedCylinder(rt, rb, sh + 0.01, radSeg, 0.012);
      const segMesh = new THREE.Mesh(segGeo, segMats[i]);
      segMesh.position.y = curY + sh / 2;
      segMesh.castShadow = quality === 'high';
      segMesh.receiveShadow = true;
      group.add(segMesh);
      curY += sh;
    }

    // 見張り台バルコニー（張り出し＋錆びた鉄の手すり）
    const deckH = 0.12;
    const deckGeo = P.createChamferedCylinder(0.48, 0.36, deckH, radSeg, 0.025);
    const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
    deckMesh.position.y = curY + deckH / 2;
    group.add(deckMesh);

    const railRingGeo = new THREE.TorusGeometry(0.45, 0.018, 6, radSeg);
    railRingGeo.rotateX(Math.PI / 2);
    const railRing = new THREE.Mesh(railRingGeo, rustMat);
    railRing.position.y = curY + deckH + 0.18;
    group.add(railRing);

    const postGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.20, 6);
    const postCount = quality === 'high' ? 12 : 8;
    for (let p = 0; p < postCount; p++) {
      const a = (p / postCount) * Math.PI * 2;
      const post = new THREE.Mesh(postGeo, rustMat);
      post.position.set(Math.cos(a) * 0.45, curY + deckH + 0.09, Math.sin(a) * 0.45);
      group.add(post);
    }

    curY += deckH;

    // 灯室：内部発光コア＋ガラス円筒＋縦桟
    const lanternH = height * 0.12;
    const lanternY = curY + lanternH / 2;

    const coreMat = new THREE.MeshBasicMaterial({ color: beamColor });
    const coreGeo = new THREE.CylinderGeometry(0.14, 0.14, lanternH * 0.65, 16);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = lanternY;
    group.add(coreMesh);

    const glassGeo = new THREE.CylinderGeometry(0.28, 0.28, lanternH, radSeg);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdff4ff,
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.1,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 1.4
    });
    const lanternMesh = new THREE.Mesh(glassGeo, glassMat);
    lanternMesh.position.y = lanternY;
    group.add(lanternMesh);

    // 滑らかなドーム屋根＋避雷針
    const roofH = height * 0.10;
    const roofPts = [
      new THREE.Vector2(0.38, 0),
      new THREE.Vector2(0.36, 0.06),
      new THREE.Vector2(0.26, roofH * 0.55),
      new THREE.Vector2(0.10, roofH * 0.9),
      new THREE.Vector2(0.0, roofH)
    ];
    const roofGeo = new THREE.LatheGeometry(roofPts, radSeg);
    const roofMesh = new THREE.Mesh(roofGeo, redPaintMat);
    roofMesh.position.y = curY + lanternH - 0.02;
    group.add(roofMesh);

    const rodGeo = new THREE.CylinderGeometry(0.012, 0.02, 0.30, 8);
    const rodMesh = new THREE.Mesh(rodGeo, rustMat);
    rodMesh.position.y = curY + lanternH + roofH + 0.12;
    group.add(rodMesh);

    // 大気中のボリューム光芒（2層クロス＋ソフトグラデーションテクスチャ）
    const beamPivot = new THREE.Group();
    beamPivot.position.set(0, lanternY, 0);
    group.add(beamPivot);

    const beamTex = makeBeamGradientTexture();

    function makeVolumetricBeam(length, nearW, farW, opacity, zOffset) {
      const geo = new THREE.PlaneGeometry(length, 1);
      // 左端を細く、右端を広く台形変形
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = (x + length / 2) / length;
        pos.setX(i, x + length / 2);
        pos.setY(i, y * (nearW + (farW - nearW) * t));
      }
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: beamColor,
        transparent: true,
        opacity: opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = zOffset;
      return mesh;
    }

    const outerBeam = makeVolumetricBeam(beamLength, 0.34, 3.4, beamOpacity * 0.65, 0.02);
    const innerBeam = makeVolumetricBeam(beamLength * 0.92, 0.18, 1.65, beamOpacity, 0.04);
    beamPivot.add(outerBeam);
    beamPivot.add(innerBeam);

    group.userData = {
      beamPivot: beamPivot,
      lanternMat: coreMat,
      outerBeam: outerBeam,
      innerBeam: innerBeam,
      setBeamAngle: function (radZ) { beamPivot.rotation.z = radZ; },
      setBeamYaw: function (radY) { beamPivot.rotation.y = radY; },
      setBeamVisible: function (visible) { beamPivot.visible = !!visible; }
    };

    return group;
  }

  global.HarborModelsExtra = global.HarborModelsExtra || {};
  global.HarborModelsExtra.createLighthouseAndBeam = createLighthouseAndBeam;
})(typeof window !== 'undefined' ? window : globalThis);
