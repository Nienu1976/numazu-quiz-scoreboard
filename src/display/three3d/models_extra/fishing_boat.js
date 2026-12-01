/**
 * 3. 漁船 v4（白×赤の明快な船体塗装・大型船名札・ロゴなし・本物の曲面造形）
 * - 喫水線より上は白（潮風汚れ・小剥げ・錆だれ付き）、下（船底）は赤の塗装
 * - 操舵室は白基調＋赤アクセント帯
 * - 船首側舷側に大きく読みやすい船名札（ロゴなし・白地に黒）
 * - 既存の関数名・引数・userData(flagMount, attachFlag, setPlateText)を完全維持
 */
(function (global) {
  'use strict';

  function drawBoatPlate(canvas, text) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    // ロゴなし・明るい白地に黒文字で遠目でもくっきり読める船名札
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, w, h);

    // 外縁の細い黒枠のみ（ロゴや装飾を載せない）
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);

    const label = text || '宏大杯';
    let fontSize = Math.round(h * 0.62);
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(label).width > w - 40 && fontSize > 24) {
      fontSize -= 2;
      ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    }
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 2);
  }

  /**
   * Poly Haven実写の質感(normal/roughness)を活かしつつ、白と赤が遠目でもはっきり分かる
   * 潮風汚れ・小さな剥げ・錆だれ付き塗装マップを生成する
   */
  function makeBoatPaintMaterial(P, quality, baseHex, isRed) {
    const size = quality === 'high' ? 512 : 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    // ベース塗装色（白 or 赤）
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    // 決定論的な潮風汚れ・小さな塗装剥げ・縦の錆だれ
    let seed = isRed ? 771 : 331;
    const rnd = function () {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // わずかな色ムラ（潮風のくすみ）
    for (let i = 0; i < 36; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const w = 12 + rnd() * (size * 0.25);
      const h = 4 + rnd() * 14;
      ctx.fillStyle = isRed ? 'rgba(90, 12, 18, 0.12)' : 'rgba(155, 148, 134, 0.14)';
      ctx.fillRect(x, y, w, h);
    }

    // 縦の錆だれ（控えめにリアルさを出す）
    for (let s = 0; s < 18; s++) {
      const sx = rnd() * size;
      const sy = rnd() * (size * 0.5);
      const sw = 2 + rnd() * 4;
      const sh = 18 + rnd() * (size * 0.30);
      ctx.fillStyle = isRed ? 'rgba(72, 24, 14, 0.28)' : 'rgba(130, 62, 28, 0.26)';
      ctx.fillRect(sx, sy, sw, sh);
    }

    // 小さな塗装剥げ（下地鉄色）
    for (let k = 0; k < 24; k++) {
      const kx = rnd() * size;
      const ky = rnd() * size;
      ctx.fillStyle = 'rgba(65, 52, 46, 0.30)';
      ctx.fillRect(kx, ky, 3 + rnd() * 6, 2 + rnd() * 4);
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = quality === 'high' ? 8 : 2;
    map.needsUpdate = true;

    const photo = P.getPhotoSet('painted', quality, 2, 1);
    return new THREE.MeshStandardMaterial({
      map: map,
      normalMap: photo.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: photo.roughnessMap,
      roughness: 0.48,
      metalness: 0.08,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 0.55,
      side: THREE.DoubleSide
    });
  }

  /**
   * 断面ロフト法で曲面船体メッシュを「上部（白）」と「下部（船底・赤）」に分けて生成
   */
  function buildLoftedFishingHull(quality) {
    const lenSegs = quality === 'high' ? 24 : 12;
    const len = 4.6;
    const maxHalfW = 0.86;

    // 上部（白）: 左舷ブルワーク上端 -> シアー -> 水線 -> 右舷水線 -> シアー -> ブルワーク上端
    // 下部（赤）: 左舷水線 -> チャイン -> キール -> 右舷チャイン -> 右舷水線
    const upperPos = [], upperUv = [], upperIdx = [];
    const lowerPos = [], lowerUv = [], lowerIdx = [];
    const deckPos = [], deckUv = [], deckIdx = [];
    const bandPos = [], bandUv = [], bandIdx = [];

    for (let i = 0; i <= lenSegs; i++) {
      const t = i / lenSegs;
      const x = -len * 0.48 + t * len;

      let wScale;
      if (t < 0.35) {
        wScale = 0.78 + (t / 0.35) * 0.22;
      } else {
        const bt = (t - 0.35) / 0.65;
        wScale = Math.pow(Math.max(0.015, Math.cos(bt * Math.PI * 0.5)), 0.78);
      }
      const hw = maxHalfW * wScale;

      const sheer = 0.78 + Math.pow(Math.max(0, t - 0.35) / 0.65, 1.8) * 0.42;
      const bulwarkTop = sheer + 0.16 + Math.pow(Math.max(0, t - 0.55) / 0.45, 1.5) * 0.10;
      const bandBot = sheer - 0.09;
      const waterlineY = 0.36 + Math.pow(Math.max(0, t - 0.75) / 0.25, 2.0) * 0.06;
      const keelY = 0.02 + Math.pow(Math.max(0, t - 0.75) / 0.25, 2.0) * 0.24;
      const chineY = keelY + 0.18 + (1 - wScale) * 0.06;
      const flare = 1.0 + Math.pow(Math.max(0, t - 0.5) * 2, 1.4) * 0.12;

      // 上部白ハル（左舷上端〜左舷水線、右舷水線〜右舷上端を各側面として構成）
      // 左舷(3点) + 右舷(3点) を別々のストリップにする
      const uPts = [
        [x, bulwarkTop, -hw * flare],
        [x, bandBot, -hw * 0.98],
        [x, waterlineY, -hw * 0.90],
        [x, waterlineY, hw * 0.90],
        [x, bandBot, hw * 0.98],
        [x, bulwarkTop, hw * flare]
      ];
      for (let j = 0; j < 6; j++) {
        upperPos.push(uPts[j][0], uPts[j][1], uPts[j][2]);
        upperUv.push(t * 2.0, (j % 3) * 0.5);
      }

      // 舷側の赤い鉢巻帯（左右各2点）
      const bPts = [
        [x, sheer + 0.02, -hw * 1.005],
        [x, bandBot + 0.01, -hw * 0.995],
        [x, bandBot + 0.01, hw * 0.995],
        [x, sheer + 0.02, hw * 1.005]
      ];
      for (let j = 0; j < 4; j++) {
        bandPos.push(bPts[j][0], bPts[j][1], bPts[j][2]);
        bandUv.push(t * 2.0, j % 2);
      }

      // 下部赤ハル（左舷水線〜キール〜右舷水線）
      const lPts = [
        [x, waterlineY + 0.01, -hw * 0.905],
        [x, chineY, -hw * 0.74],
        [x, keelY, 0],
        [x, chineY, hw * 0.74],
        [x, waterlineY + 0.01, hw * 0.905]
      ];
      for (let j = 0; j < 5; j++) {
        lowerPos.push(lPts[j][0], lPts[j][1], lPts[j][2]);
        lowerUv.push(t * 2.0, j / 4);
      }

      // 甲板
      const camber = 0.04 * wScale;
      deckPos.push(x, sheer, -hw * 0.95, x, sheer + camber, 0, x, sheer, hw * 0.95);
      deckUv.push(t * 3.0, 0, t * 3.0, 0.5, t * 3.0, 1);

      if (i < lenSegs) {
        // 上部白（左舷0-1-2、右舷3-4-5）
        const ur0 = i * 6, ur1 = (i + 1) * 6;
        for (let j = 0; j < 2; j++) {
          upperIdx.push(ur0 + j, ur1 + j, ur0 + j + 1, ur0 + j + 1, ur1 + j, ur1 + j + 1);
        }
        for (let j = 3; j < 5; j++) {
          upperIdx.push(ur0 + j, ur1 + j, ur0 + j + 1, ur0 + j + 1, ur1 + j, ur1 + j + 1);
        }

        // 赤鉢巻帯（左0-1、右2-3）
        const br0 = i * 4, br1 = (i + 1) * 4;
        bandIdx.push(br0, br1, br0 + 1, br0 + 1, br1, br1 + 1);
        bandIdx.push(br0 + 2, br1 + 2, br0 + 3, br0 + 3, br1 + 2, br1 + 3);

        // 下部赤（0-1-2-3-4）
        const lr0 = i * 5, lr1 = (i + 1) * 5;
        for (let j = 0; j < 4; j++) {
          lowerIdx.push(lr0 + j, lr1 + j, lr0 + j + 1, lr0 + j + 1, lr1 + j, lr1 + j + 1);
        }

        // 甲板
        const d0 = i * 3, d1 = (i + 1) * 3;
        deckIdx.push(d0, d0 + 1, d1, d0 + 1, d1 + 1, d1);
        deckIdx.push(d0 + 1, d0 + 2, d1 + 1, d0 + 2, d1 + 2, d1 + 1);
      }
    }

    function makeGeo(pos, uv, idx) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }

    return {
      upperGeo: makeGeo(upperPos, upperUv, upperIdx),
      lowerGeo: makeGeo(lowerPos, lowerUv, lowerIdx),
      bandGeo: makeGeo(bandPos, bandUv, bandIdx),
      deckGeo: makeGeo(deckPos, deckUv, deckIdx)
    };
  }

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
   * @param {string} [options.name='宏大杯']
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

    // 明るい白と鮮やかな船体の赤（潮風汚れ・小剥げ・錆だれ付き）
    const hullWhiteMat = makeBoatPaintMaterial(P, quality, '#f4f1e8', false);
    const hullRedMat = makeBoatPaintMaterial(P, quality, '#d41b30', true);
    const woodDeckMat = P.createWoodMaterial(quality, '#a88258', true, 2, 2);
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

    // 1. 曲面船体（上部白・下部赤・舷側赤帯・木甲板）
    const lofts = buildLoftedFishingHull(quality);

    const upperHullMesh = new THREE.Mesh(lofts.upperGeo, hullWhiteMat);
    upperHullMesh.castShadow = quality === 'high';
    upperHullMesh.receiveShadow = true;
    group.add(upperHullMesh);

    const lowerHullMesh = new THREE.Mesh(lofts.lowerGeo, hullRedMat);
    lowerHullMesh.castShadow = quality === 'high';
    lowerHullMesh.receiveShadow = true;
    group.add(lowerHullMesh);

    const bandMesh = new THREE.Mesh(lofts.bandGeo, hullRedMat);
    group.add(bandMesh);

    const deckMesh = new THREE.Mesh(lofts.deckGeo, woodDeckMat);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    // 船尾トランサム板（白）
    const sternPlate = new THREE.Mesh(P.createRoundedBox(0.10, 0.84, 1.34, 0.03, 1), hullWhiteMat);
    sternPlate.position.set(-2.20, 0.50, 0);
    group.add(sternPlate);

    // 舵（ラダー：赤）
    const rudder = new THREE.Mesh(P.createRoundedBox(0.30, 0.34, 0.05, 0.015, 1), hullRedMat);
    rudder.position.set(-2.26, 0.18, 0);
    group.add(rudder);

    // 魚倉ハッチ
    const hatchFrame = new THREE.Mesh(P.createRoundedBox(0.92, 0.14, 0.76, 0.03, 1), hullWhiteMat);
    hatchFrame.position.set(0.85, 0.86, 0);
    group.add(hatchFrame);
    const hatchLid = new THREE.Mesh(P.createRoundedBox(0.84, 0.05, 0.68, 0.02, 1), woodDeckMat);
    hatchLid.position.set(0.85, 0.94, 0);
    group.add(hatchLid);

    // 2. タイヤフェンダー（船名札に被らないよう船尾・中央側に配置）
    const tireGeo = new THREE.TorusGeometry(0.10, 0.042, quality === 'high' ? 10 : 6, quality === 'high' ? 16 : 10);
    [-1.45, -0.75, -0.05].forEach(function (tx) {
      [-0.87, 0.87].forEach(function (tz) {
        const tire = new THREE.Mesh(tireGeo, rubberMat);
        tire.position.set(tx, 0.54, tz);
        tire.castShadow = quality === 'high';
        group.add(tire);
      });
    });

    // 3. 操舵室（白基調＋赤庇アクセント）
    const cabinGroup = new THREE.Group();
    cabinGroup.position.set(-0.55, 0.80, 0);
    group.add(cabinGroup);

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

    // 操舵室の庇（白基調＋赤ライン）
    const roofGeo = P.createRoundedBox(1.52, 0.08, 1.12, 0.03, bevelSegs);
    const roofMesh = new THREE.Mesh(roofGeo, hullWhiteMat);
    roofMesh.position.set(-0.02, 1.00, 0);
    cabinGroup.add(roofMesh);

    const roofTrim = new THREE.Mesh(P.createRoundedBox(1.54, 0.035, 1.14, 0.015, 1), hullRedMat);
    roofTrim.position.set(-0.02, 0.96, 0);
    cabinGroup.add(roofTrim);

    // 前傾フロントガラス＋窓枠ピラー
    const frontWin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.78), glassMat);
    frontWin.position.set(0.62, 0.68, 0);
    frontWin.rotation.z = 0.145;
    cabinGroup.add(frontWin);

    [-0.26, 0.26].forEach(function (pz) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.045), hullRedMat);
      pillar.position.set(0.62, 0.68, pz);
      pillar.rotation.z = 0.145;
      cabinGroup.add(pillar);
    });

    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.28, 0.99), glassMat);
    sideWin.position.set(0.08, 0.68, 0);
    cabinGroup.add(sideWin);

    const portHoleGeo = new THREE.TorusGeometry(0.09, 0.02, 8, 16);
    [-0.48, 0.48].forEach(function (pz) {
      const ph = new THREE.Mesh(portHoleGeo, stainlessMat);
      ph.position.set(-0.38, 0.66, pz);
      cabinGroup.add(ph);
    });

    // レーダー＆航海灯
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

    // 煙突
    const funnel = new THREE.Mesh(P.createChamferedCylinder(0.085, 0.11, 0.72, 14, 0.02), stainlessMat);
    funnel.position.set(-0.78, 0.85, 0.22);
    funnel.rotation.z = 0.08;
    cabinGroup.add(funnel);

    // 4. 浮き球・救命ブイ
    const buoyMatOrange = new THREE.MeshPhysicalMaterial({ color: 0xe86b24, roughness: 0.15, clearcoat: 0.8, envMap: P.getHarborEnvMap(quality) });
    const buoyMatGreen = new THREE.MeshPhysicalMaterial({ color: 0x2a8f5c, roughness: 0.15, clearcoat: 0.8, envMap: P.getHarborEnvMap(quality) });
    const buoyGeo = new THREE.SphereGeometry(0.11, 12, 10);
    [
      { p: [-1.45, 0.94, -0.48], m: buoyMatOrange },
      { p: [-1.62, 0.92, -0.32], m: buoyMatGreen },
      { p: [-1.42, 0.94, 0.48], m: buoyMatOrange }
    ].forEach(function (b) {
      const bm = new THREE.Mesh(buoyGeo, b.m);
      bm.position.set(b.p[0], b.p[1], b.p[2]);
      group.add(bm);
    });

    const lifeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.042, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xd41b30, roughness: 0.55 })
    );
    lifeRing.position.set(-0.35, 0.45, 0.51);
    cabinGroup.add(lifeRing);

    // 5. マスト＋張りワイヤー
    const mastTop = new THREE.Vector3(-0.08, 3.48, 0);
    const mastBase = new THREE.Vector3(-0.08, 1.78, 0);
    const mast = makeWire(mastBase, mastTop, 0.042, rustMat);
    mast.castShadow = quality === 'high';
    group.add(mast);

    const spreader = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 8), rustMat);
    spreader.rotation.x = Math.PI / 2;
    spreader.position.set(-0.08, 2.75, 0);
    group.add(spreader);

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
        new THREE.MeshStandardMaterial({ color: 0xd41b30, roughness: 0.85, side: THREE.DoubleSide })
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

    // 6. 大型船名札（船首側舷側・ロゴなし・白地に黒）
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 512;
    plateCanvas.height = 176;
    drawBoatPlate(plateCanvas, opts.name || '宏大杯');
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    plateTex.anisotropy = quality === 'high' ? 8 : 2;
    plateTex.needsUpdate = true;

    const plateGeo = new THREE.PlaneGeometry(1.65, 0.56);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.10
    });

    // 船首側の舷側に沿って大きく見やすく配置
    const plateFront = new THREE.Mesh(plateGeo, plateMat);
    plateFront.position.set(0.68, 0.62, 0.78);
    plateFront.rotation.y = 0.24;
    group.add(plateFront);

    const plateBack = new THREE.Mesh(plateGeo, plateMat);
    plateBack.position.set(0.68, 0.62, -0.78);
    plateBack.rotation.y = Math.PI - 0.24;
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

  global.HarborModelsExtra = global.HarborModelsExtra || {};
  global.HarborModelsExtra.createFishingBoat = createFishingBoat;
})(typeof window !== 'undefined' ? window : globalThis);
