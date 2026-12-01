/**
 * 3. 漁船 v3（本物の造形＋Poly Haven CC0実写PBRテクスチャ）
 * - 断面ロフトによる曲面船体（船首の反り・舷側の丸み・ブルワーク・キール）
 * - 前傾フロントガラスと立体窓枠の操舵室、レーダー、航海灯、マスト＆ワイヤー、タイヤフェンダー、浮き球・救命ブイ
 * - 既存の関数名・引数・userData(flagMount, attachFlag, setPlateText)を完全維持
 */
(function (global) {
  'use strict';

  function drawBoatPlate(canvas, text) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#faf7ef';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c81432';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    const label = text || '沼東丸';
    let fontSize = 52;
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(label).width > w - 36 && fontSize > 18) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 2);
  }

  /**
   * 断面ロフト法で曲面船体メッシュ（外板・甲板・ブルワーク）を生成
   */
  function buildLoftedFishingHull(quality) {
    const lenSegs = quality === 'high' ? 24 : 12;
    const len = 4.6;
    const maxHalfW = 0.86;

    // 各ステーションでの断面プロファイル（左舷上端 -> 左舷水線 -> キール -> 右舷水線 -> 右舷上端）
    const profileCount = 9;
    const positions = [];
    const uvs = [];
    const indices = [];

    const deckPositions = [];
    const deckUvs = [];
    const deckIndices = [];

    for (let i = 0; i <= lenSegs; i++) {
      const t = i / lenSegs; // 0: 船尾(stern), 1: 船首(bow)
      const x = -len * 0.48 + t * len;

      // 幅分布：船尾はやや広く、中央が最大、船首に向かって鋭く絞られる
      let wScale;
      if (t < 0.35) {
        wScale = 0.78 + (t / 0.35) * 0.22;
      } else {
        const bt = (t - 0.35) / 0.65;
        wScale = Math.cos(bt * Math.PI * 0.5);
        wScale = Math.pow(Math.max(0.015, wScale), 0.78);
      }
      const hw = maxHalfW * wScale;

      // 船首の反り（シアーライン）：船首に向かって優雅に反り上がる
      const sheer = 0.76 + Math.pow(Math.max(0, t - 0.35) / 0.65, 1.8) * 0.42;
      const bulwarkTop = sheer + 0.16 + Math.pow(Math.max(0, t - 0.55) / 0.45, 1.5) * 0.10;
      const keelY = 0.02 + Math.pow(Math.max(0, t - 0.75) / 0.25, 2.0) * 0.26;
      const chineY = keelY + 0.22 + (1 - wScale) * 0.08;
      const midY = (chineY + sheer) * 0.5;

      // 左舷(-z)〜キール(0)〜右舷(+z)の9点
      const flare = 1.0 + Math.pow(Math.max(0, t - 0.5) * 2, 1.4) * 0.12;
      const pts = [
        [x, bulwarkTop, -hw * flare],
        [x, sheer, -hw * 0.98],
        [x, midY, -hw * 0.96],
        [x, chineY, -hw * 0.76],
        [x, keelY, 0],
        [x, chineY, hw * 0.76],
        [x, midY, hw * 0.96],
        [x, sheer, hw * 0.98],
        [x, bulwarkTop, hw * flare]
      ];

      for (let j = 0; j < profileCount; j++) {
        positions.push(pts[j][0], pts[j][1], pts[j][2]);
        uvs.push(t * 2.5, j / (profileCount - 1));
      }

      // 甲板（左舷シアー〜中央キャンバー〜右舷シアー）
      const camber = 0.04 * wScale;
      deckPositions.push(x, sheer, -hw * 0.95);
      deckPositions.push(x, sheer + camber, 0);
      deckPositions.push(x, sheer, hw * 0.95);
      deckUvs.push(t * 3.0, 0, t * 3.0, 0.5, t * 3.0, 1);

      if (i < lenSegs) {
        const row0 = i * profileCount;
        const row1 = (i + 1) * profileCount;
        for (let j = 0; j < profileCount - 1; j++) {
          indices.push(row0 + j, row1 + j, row0 + j + 1);
          indices.push(row0 + j + 1, row1 + j, row1 + j + 1);
        }

        const d0 = i * 3;
        const d1 = (i + 1) * 3;
        deckIndices.push(d0, d0 + 1, d1);
        deckIndices.push(d0 + 1, d1 + 1, d1);
        deckIndices.push(d0 + 1, d0 + 2, d1 + 1);
        deckIndices.push(d0 + 2, d1 + 2, d1 + 1);
      }
    }

    // 船尾トランサム板を閉じる
    const sternPts = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const centerIdx = positions.length / 3;
    positions.push(-len * 0.48, 0.48, 0);
    uvs.push(0, 0.5);
    for (let j = 0; j < sternPts.length - 1; j++) {
      indices.push(centerIdx, sternPts[j + 1], sternPts[j]);
    }

    const hullGeo = new THREE.BufferGeometry();
    hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    hullGeo.setIndex(indices);
    hullGeo.computeVertexNormals();

    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
    deckGeo.setIndex(deckIndices);
    deckGeo.computeVertexNormals();

    return { hullGeo: hullGeo, deckGeo: deckGeo };
  }

  /**
   * 2点間を結ぶ細いワイヤー/ロッドを生成
   */
  function makeWire(p0, p1, radius, mat) {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, 6);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }

  /**
   * 漁船モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.scale=1]
   * @param {string} [options.name='沼東丸']
   * @param {THREE.Group|null} [options.flagGroup=null]
   * @param {boolean} [options.defaultMiniFlag=true]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createFishingBoat(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBR;
    const bevelSegs = quality === 'high' ? 2 : 1;

    const group = new THREE.Group();
    group.name = 'FishingBoat';

    const hullWhiteMat = P.createPaintedMaterial(quality, '#e6e1d3', true, 0.56, 2, 1);
    hullWhiteMat.side = THREE.DoubleSide;
    const hullRedMat = P.createPaintedMaterial(quality, '#a82232', true, 0.52, 2, 1);
    const navyMat = P.createPaintedMaterial(quality, '#142947', true, 0.48);
    const woodDeckMat = P.createWoodMaterial(quality, '#9e784e', true, 2, 2);
    const rustMat = P.createRustMaterial(quality);
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xc8d0d8,
      metalness: 0.88,
      roughness: 0.24,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 1.3
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.92, metalness: 0.04 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x18436b,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 0.95,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 1.6
    });

    // 1. 曲面船体＋木甲板
    const lofts = buildLoftedFishingHull(quality);
    const hullMesh = new THREE.Mesh(lofts.hullGeo, hullWhiteMat);
    hullMesh.castShadow = quality === 'high';
    hullMesh.receiveShadow = true;
    group.add(hullMesh);

    const deckMesh = new THREE.Mesh(lofts.deckGeo, woodDeckMat);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    // 喫水線の赤ライン（下部船底カバー）
    const waterlineGeo = new THREE.BoxGeometry(3.85, 0.22, 1.36);
    const waterlineMesh = new THREE.Mesh(waterlineGeo, hullRedMat);
    waterlineMesh.position.set(-0.1, 0.14, 0);
    // 船底を邪魔しないようスケール調整したキール帯
    const keelGeo = P.createRoundedBox(3.7, 0.16, 0.10, 0.03, 1);
    const keelMesh = new THREE.Mesh(keelGeo, hullRedMat);
    keelMesh.position.set(-0.2, 0.04, 0);
    group.add(keelMesh);

    // 舵（ラダー）
    const rudder = new THREE.Mesh(P.createRoundedBox(0.30, 0.36, 0.05, 0.015, 1), rustMat);
    rudder.position.set(-2.22, 0.18, 0);
    group.add(rudder);

    // 魚倉ハッチ（甲板前方の木製蓋＋金属枠）
    const hatchFrame = new THREE.Mesh(P.createRoundedBox(0.95, 0.14, 0.78, 0.03, 1), hullWhiteMat);
    hatchFrame.position.set(0.85, 0.84, 0);
    group.add(hatchFrame);
    const hatchLid = new THREE.Mesh(P.createRoundedBox(0.86, 0.05, 0.70, 0.02, 1), woodDeckMat);
    hatchLid.position.set(0.85, 0.92, 0);
    group.add(hatchLid);

    // 2. タイヤフェンダー（両舷側に3個ずつ＋ロープ）
    const tireGeo = new THREE.TorusGeometry(0.11, 0.044, quality === 'high' ? 10 : 6, quality === 'high' ? 16 : 10);
    [-1.05, -0.10, 0.85].forEach(function (tx) {
      const zOff = tx > 0.5 ? 0.74 : 0.88;
      [-zOff, zOff].forEach(function (tz) {
        const tire = new THREE.Mesh(tireGeo, rubberMat);
        tire.position.set(tx, 0.54, tz);
        tire.castShadow = quality === 'high';
        group.add(tire);
      });
    });

    // 3. 操舵室（前傾フロントガラス＋立体窓枠＋庇＋丸窓＋屋上機器）
    const cabinGroup = new THREE.Group();
    cabinGroup.position.set(-0.55, 0.78, 0);
    group.add(cabinGroup);

    // 前傾した操舵室本体（台形断面押し出し）
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-0.62, 0);
    cabShape.lineTo(0.68, 0);
    cabShape.lineTo(0.54, 0.96);
    cabShape.lineTo(-0.62, 0.96);
    cabShape.closePath();
    const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
      depth: 0.92,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: bevelSegs
    });
    cabGeo.translate(0, 0, -0.46);
    const cabinBody = new THREE.Mesh(cabGeo, hullWhiteMat);
    cabinBody.castShadow = quality === 'high';
    cabinBody.receiveShadow = true;
    cabinGroup.add(cabinBody);

    // 操舵室の深い庇（サンバイザー）
    const roofGeo = P.createRoundedBox(1.52, 0.09, 1.12, 0.03, bevelSegs);
    const roofMesh = new THREE.Mesh(roofGeo, navyMat);
    roofMesh.position.set(-0.02, 1.00, 0);
    cabinGroup.add(roofMesh);

    // 前傾フロントガラス＋窓枠ピラー
    const frontWin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.78), glassMat);
    frontWin.position.set(0.62, 0.68, 0);
    frontWin.rotation.z = 0.145;
    cabinGroup.add(frontWin);

    [-0.26, 0.26].forEach(function (pz) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.045), navyMat);
      pillar.position.set(0.62, 0.68, pz);
      pillar.rotation.z = 0.145;
      cabinGroup.add(pillar);
    });

    // 側面窓＋丸窓（ポートホール）
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.28, 0.99), glassMat);
    sideWin.position.set(0.08, 0.68, 0);
    cabinGroup.add(sideWin);

    const portHoleGeo = new THREE.TorusGeometry(0.09, 0.02, 8, 16);
    [-0.48, 0.48].forEach(function (pz) {
      const ph = new THREE.Mesh(portHoleGeo, stainlessMat);
      ph.position.set(-0.38, 0.66, pz);
      cabinGroup.add(ph);
    });

    // 屋上レーダースキャナー＋航海灯（左赤・右緑）
    const radarPost = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.22, 10), stainlessMat);
    radarPost.position.set(0.05, 1.14, 0);
    cabinGroup.add(radarPost);
    const radarBar = new THREE.Mesh(P.createRoundedBox(0.10, 0.06, 0.56, 0.015, 1), hullWhiteMat);
    radarBar.position.set(0.05, 1.26, 0);
    cabinGroup.add(radarBar);

    const portLight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: 0xd61434 }));
    portLight.position.set(0.35, 1.08, -0.48);
    cabinGroup.add(portLight);
    const stbdLight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: 0x3ee08f }));
    stbdLight.position.set(0.35, 1.08, 0.48);
    cabinGroup.add(stbdLight);

    // 排気煙突（ステンレス＋錆台座）
    const funnel = new THREE.Mesh(P.createChamferedCylinder(0.085, 0.11, 0.72, 14, 0.02), stainlessMat);
    funnel.position.set(-0.78, 0.85, 0.22);
    funnel.rotation.z = 0.08;
    cabinGroup.add(funnel);

    // 4. 浮き球（網入りガラス玉ブイ）と救命ブイ
    const buoyMatOrange = new THREE.MeshPhysicalMaterial({ color: 0xe86b24, roughness: 0.15, clearcoat: 0.8, envMap: P.getHarborEnvMap(quality) });
    const buoyMatGreen = new THREE.MeshPhysicalMaterial({ color: 0x2a8f5c, roughness: 0.15, clearcoat: 0.8, envMap: P.getHarborEnvMap(quality) });
    const buoyGeo = new THREE.SphereGeometry(0.11, 12, 10);
    [
      { p: [-1.45, 0.92, -0.48], m: buoyMatOrange },
      { p: [-1.62, 0.90, -0.32], m: buoyMatGreen },
      { p: [-1.42, 0.92, 0.48], m: buoyMatOrange }
    ].forEach(function (b) {
      const bm = new THREE.Mesh(buoyGeo, b.m);
      bm.position.set(b.p[0], b.p[1], b.p[2]);
      group.add(bm);
    });

    // 救命浮環（操舵室側面）
    const lifeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.042, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xe64522, roughness: 0.55 })
    );
    lifeRing.position.set(-0.35, 0.45, 0.51);
    cabinGroup.add(lifeRing);

    // 5. マスト＋クロスツリー＋張りワイヤー（ステー）
    const mastTop = new THREE.Vector3(-0.08, 3.48, 0);
    const mastBase = new THREE.Vector3(-0.08, 1.78, 0);
    const mast = makeWire(mastBase, mastTop, 0.042, rustMat);
    mast.castShadow = quality === 'high';
    group.add(mast);

    // クロスツリー
    const spreader = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 8), rustMat);
    spreader.rotation.x = Math.PI / 2;
    spreader.position.set(-0.08, 2.75, 0);
    group.add(spreader);

    // 張りワイヤー（船首・両舷）
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x333b44, metalness: 0.8, roughness: 0.4 });
    group.add(makeWire(new THREE.Vector3(-0.08, 3.25, 0), new THREE.Vector3(2.15, 1.25, 0), 0.010, wireMat));
    group.add(makeWire(new THREE.Vector3(-0.08, 3.20, 0), new THREE.Vector3(-0.55, 1.78, -0.52), 0.010, wireMat));
    group.add(makeWire(new THREE.Vector3(-0.08, 3.20, 0), new THREE.Vector3(-0.55, 1.78, 0.52), 0.010, wireMat));

    // 旗マウント用グループ
    const flagMount = new THREE.Group();
    flagMount.position.set(-0.08, 3.30, 0);
    group.add(flagMount);

    function createDefaultMiniFlag() {
      const fg = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(0, 0.24);
      s.lineTo(-0.85, 0.06);
      s.lineTo(-0.85, -0.06);
      s.lineTo(0, -0.24);
      s.closePath();
      const fMesh = new THREE.Mesh(
        new THREE.ShapeGeometry(s),
        new THREE.MeshStandardMaterial({ color: 0xc81432, roughness: 0.85, side: THREE.DoubleSide })
      );
      fMesh.position.set(-0.02, 0, 0);
      fg.add(fMesh);
      return fg;
    }

    function attachFlag(newFlagGroup) {
      while (flagMount.children.length > 0) flagMount.remove(flagMount.children[0]);
      if (newFlagGroup) flagMount.add(newFlagGroup);
    }

    if (opts.flagGroup) attachFlag(opts.flagGroup);
    else if (opts.defaultMiniFlag !== false) attachFlag(createDefaultMiniFlag());

    // 船体両側面の船名プレート（文字は明るく平坦）
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 256;
    plateCanvas.height = 96;
    drawBoatPlate(plateCanvas, opts.name || '沼東丸');
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    plateTex.needsUpdate = true;

    const plateGeo = new THREE.PlaneGeometry(1.30, 0.40);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.12
    });

    const plateFront = new THREE.Mesh(plateGeo, plateMat);
    plateFront.position.set(0.20, 0.56, 0.87);
    group.add(plateFront);

    const plateBack = new THREE.Mesh(plateGeo, plateMat);
    plateBack.position.set(0.20, 0.56, -0.87);
    plateBack.rotation.y = Math.PI;
    group.add(plateBack);

    if (opts.scale) group.scale.setScalar(opts.scale);

    group.userData = {
      flagMount: flagMount,
      attachFlag: attachFlag,
      setPlateText: function (text) {
        drawBoatPlate(plateCanvas, text);
        plateTex.needsUpdate = true;
      }
    };

    return group;
  }

  global.HarborModelsExtraV3 = global.HarborModelsExtraV3 || {};
  global.HarborModelsExtraV3.createFishingBoat = createFishingBoat;
})(typeof window !== 'undefined' ? window : globalThis);
