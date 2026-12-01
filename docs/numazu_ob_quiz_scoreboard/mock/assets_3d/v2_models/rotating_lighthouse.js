/**
 * 7. 回転灯台（ルーレット用） v2（リアル路線：灯台PBR＋白ペンキ木板看板＋指定先停止 spinTo）
 * - 既存の関数名・引数・userData(rotorGroup, setRotation, setCourseLabels)を維持。
 * - 追加要望: spinTo(courseIndex, durationSec) で止まる先を外から指定可能。
 */
(function (global) {
  'use strict';

  function drawCourseBoard(canvas, label, colorHex) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // 木の板に白ペンキを塗った下地（木目の透けをわずかに表現）
    ctx.fillStyle = '#f5f0e4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(140, 110, 75, 0.08)';
    for (let y = 0; y < h; y += 10) {
      ctx.fillRect(0, y, w, 3);
    }

    // コース色の帯
    ctx.fillStyle = colorHex || '#c81432';
    ctx.fillRect(0, 0, w, 40);

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    let fontSize = 46;
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(label).width > w - 28 && fontSize > 20) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h * 0.62);
  }

  function makeSpotBeamTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, 'rgba(255, 244, 184, 0.85)');
    g.addColorStop(0.6, 'rgba(255, 238, 160, 0.25)');
    g.addColorStop(1.0, 'rgba(255, 232, 140, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 回転灯台（ルーレット用）モデルを生成する
   * @param {Object} [options]
   * @param {Array<{label:string, color?:string}>} [options.courses]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createRotatingLighthouse(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBRV2;
    const courses = opts.courses || [
      { label: '7up-down', color: '#d61434' },
      { label: '7by7', color: '#2260cc' },
      { label: 'Initial7', color: '#209954' }
    ];
    const radSeg = quality === 'high' ? 24 : 12;
    const bevelSegs = quality === 'high' ? 2 : 1;

    const group = new THREE.Group();
    group.name = 'RotatingLighthouse';

    const concreteMat = P.createConcreteMaterial(quality, true);
    const whitePaint = P.createPaintedMaterial(quality, '#edeae0', true, 0.60);
    const redPaint = P.createPaintedMaterial(quality, '#b82538', true, 0.56);
    const rustMat = P.createRustMaterial(quality);
    const woodMat = P.createWoodMaterial(quality, '#d8cfb8', false);

    // 土台（面取り円柱）
    const baseGeo = P.createChamferedCylinder(0.95, 1.15, 0.44, radSeg, 0.04);
    const baseMesh = new THREE.Mesh(baseGeo, concreteMat);
    baseMesh.position.y = 0.22;
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // 塔身（白＋赤帯）
    const bodyGeo = P.createChamferedCylinder(0.42, 0.56, 2.42, radSeg, 0.02);
    const bodyMesh = new THREE.Mesh(bodyGeo, whitePaint);
    bodyMesh.position.y = 1.63;
    bodyMesh.castShadow = quality === 'high';
    group.add(bodyMesh);

    const bandGeo = P.createChamferedCylinder(0.475, 0.515, 0.48, radSeg, 0.015);
    const bandMesh = new THREE.Mesh(bandGeo, redPaint);
    bandMesh.position.y = 1.63;
    group.add(bandMesh);

    // 回転リング＋3コース看板
    const rotorGroup = new THREE.Group();
    rotorGroup.position.y = 1.68;
    group.add(rotorGroup);

    const ringGeo = P.createChamferedCylinder(0.68, 0.68, 0.16, radSeg, 0.02);
    const ringMesh = new THREE.Mesh(ringGeo, rustMat);
    rotorGroup.add(ringMesh);

    const armGeo = P.createRoundedBox(0.12, 0.12, 0.72, 0.02, 1);
    const boardBackGeo = P.createRoundedBox(1.44, 0.76, 0.08, 0.025, bevelSegs);
    const boards = [];

    for (let i = 0; i < courses.length; i++) {
      const angle = (i * Math.PI * 2) / courses.length;
      const holder = new THREE.Group();
      holder.rotation.y = angle;

      const arm = new THREE.Mesh(armGeo, rustMat);
      arm.position.set(0, 0, 0.92);
      holder.add(arm);

      const canvas = document.createElement('canvas');
      canvas.width = quality === 'high' ? 512 : 256;
      canvas.height = quality === 'high' ? 256 : 128;
      drawCourseBoard(canvas, courses[i].label, courses[i].color);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;

      const boardBack = new THREE.Mesh(boardBackGeo, woodMat);
      boardBack.position.set(0, 0, 1.30);
      boardBack.castShadow = quality === 'high';

      // 文字面は平坦で明るく
      const faceMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.38, 0.70),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, envMapIntensity: 0.12 })
      );
      faceMesh.position.z = 0.043;
      boardBack.add(faceMesh);

      holder.add(boardBack);
      rotorGroup.add(holder);
      boards.push({ canvas: canvas, texture: tex, board: boardBack });
    }

    // 上部灯室（ガラス＋内部発光）
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffd24c });
    const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.34, 16), coreMat);
    coreMesh.position.y = 3.04;
    group.add(coreMesh);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdff4ff,
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 1.4
    });
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.44, radSeg), glassMat);
    lantern.position.y = 3.04;
    group.add(lantern);

    const roofGeo = new THREE.ConeGeometry(0.46, 0.42, radSeg);
    const roof = new THREE.Mesh(roofGeo, redPaint);
    roof.position.y = 3.47;
    group.add(roof);

    // 正面方向の指標矢印（真鍮）
    const pointerGeo = new THREE.ConeGeometry(0.16, 0.32, 12);
    pointerGeo.rotateX(Math.PI);
    const pointer = new THREE.Mesh(pointerGeo, new THREE.MeshStandardMaterial({
      color: 0xffbe0b, metalness: 0.75, roughness: 0.25, envMap: P.getHarborEnvMap()
    }));
    pointer.position.set(0, 2.52, 1.30);
    group.add(pointer);

    // 正面へのソフト光芒
    const beamShape = new THREE.Shape();
    beamShape.moveTo(-0.20, 0);
    beamShape.lineTo(-0.90, -1.68);
    beamShape.lineTo(0.90, -1.68);
    beamShape.lineTo(0.20, 0);
    beamShape.closePath();
    const beamGeo = new THREE.ShapeGeometry(beamShape);
    const beamMat = new THREE.MeshBasicMaterial({
      map: makeSpotBeamTexture(),
      color: 0xfff2a6,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(0, 2.95, 1.36);
    group.add(beamMesh);

    // 止まる先を指定するルーレット回転アニメ（ランダムにしない）
    let spinAnimId = null;
    function spinTo(courseIndex, durationSec) {
      if (spinAnimId) cancelAnimationFrame(spinAnimId);
      const count = courses.length || 3;
      const targetIndex = ((courseIndex % count) + count) % count;
      // i 番目の看板が正面(+Z)に来る角度は -angle
      const targetBase = -(targetIndex * Math.PI * 2) / count;
      const startRot = rotorGroup.rotation.y;
      // 最低2回転は回して目的角度にピタリと止める
      const twoPi = Math.PI * 2;
      let delta = ((targetBase - startRot) % twoPi);
      if (delta > 0) delta -= twoPi;
      const endRot = startRot + delta - twoPi * 2;
      const dur = Math.max(0.1, durationSec || 2.5) * 1000;
      const t0 = performance.now();

      function step(now) {
        const p = Math.min(1, (now - t0) / dur);
        // cubic ease-out
        const ease = 1 - Math.pow(1 - p, 3);
        rotorGroup.rotation.y = startRot + (endRot - startRot) * ease;
        if (p < 1) {
          spinAnimId = requestAnimationFrame(step);
        } else {
          spinAnimId = null;
        }
      }
      spinAnimId = requestAnimationFrame(step);
    }

    group.userData = {
      rotorGroup: rotorGroup,
      beamMesh: beamMesh,
      setRotation: function (radY) {
        if (spinAnimId) { cancelAnimationFrame(spinAnimId); spinAnimId = null; }
        rotorGroup.rotation.y = radY;
      },
      spinTo: spinTo,
      setCourseLabels: function (nextCourses) {
        for (let i = 0; i < boards.length && i < nextCourses.length; i++) {
          drawCourseBoard(boards[i].canvas, nextCourses[i].label, nextCourses[i].color);
          boards[i].texture.needsUpdate = true;
        }
      }
    };

    return group;
  }

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createRotatingLighthouse = createRotatingLighthouse;
})(typeof window !== 'undefined' ? window : globalThis);
