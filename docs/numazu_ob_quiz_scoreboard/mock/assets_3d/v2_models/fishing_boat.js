/**
 * 3. 漁船 v2（リアル路線：ベベル船体・タイヤフェンダー・木甲板・潮風塗装・操舵室ガラス）
 * - 既存の関数名・引数・userData(flagMount, attachFlag, setPlateText)を維持。
 */
(function (global) {
  'use strict';

  function drawBoatPlate(canvas, text) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#f8f5ec';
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
    const P = global.HarborPBRV2;
    const bevelSegs = quality === 'high' ? 3 : 1;

    const group = new THREE.Group();
    group.name = 'FishingBoat';

    const whitePaint = P.createPaintedMaterial(quality, '#ece8dc', true, 0.58);
    const redPaint = P.createPaintedMaterial(quality, '#b82538', true, 0.55);
    const navyPaint = P.createPaintedMaterial(quality, '#152b4a', true, 0.48);
    const woodDeckMat = P.createWoodMaterial(quality, '#a37b4f', true);
    const rustMat = P.createRustMaterial(quality);
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.90,
      metalness: 0.05
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e4e7a,
      roughness: 0.10,
      metalness: 0.15,
      clearcoat: 0.9,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 1.5
    });

    // 曲線のある船体形状（ベベル付き押し出しで滑らかな舷側）
    function makeSmoothHull(len, halfW, height, bowExt) {
      const shape = new THREE.Shape();
      const sternX = -len * 0.5;
      const midX = len * 0.10;
      const bowX = len * 0.5 + bowExt;
      shape.moveTo(sternX, -halfW * 0.84);
      shape.quadraticCurveTo(midX, -halfW * 1.04, bowX, 0);
      shape.quadraticCurveTo(midX, halfW * 1.04, sternX, halfW * 0.84);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.045,
        bevelSegments: bevelSegs,
        curveSegments: quality === 'high' ? 16 : 8
      });
      geo.rotateX(-Math.PI / 2);
      geo.computeVertexNormals();
      return geo;
    }

    // 喫水線下（赤）
    const lowerHull = new THREE.Mesh(makeSmoothHull(3.9, 0.70, 0.30, 0.25), redPaint);
    lowerHull.position.y = 0.04;
    lowerHull.castShadow = quality === 'high';
    group.add(lowerHull);

    // 船体アッパー（白・潮風汚れ）
    const upperHull = new THREE.Mesh(makeSmoothHull(4.1, 0.76, 0.40, 0.38), whitePaint);
    upperHull.position.y = 0.34;
    upperHull.castShadow = quality === 'high';
    upperHull.receiveShadow = true;
    group.add(upperHull);

    // 鉢巻の赤帯
    const stripe = new THREE.Mesh(makeSmoothHull(4.14, 0.78, 0.08, 0.39), redPaint);
    stripe.position.y = 0.64;
    group.add(stripe);

    // 濡れた木の甲板
    const deck = new THREE.Mesh(makeSmoothHull(3.8, 0.66, 0.04, 0.26), woodDeckMat);
    deck.position.y = 0.75;
    deck.receiveShadow = true;
    group.add(deck);

    // タイヤのフェンダー（両舷側に3個ずつ）
    const tireGeo = new THREE.TorusGeometry(0.11, 0.045, quality === 'high' ? 10 : 6, quality === 'high' ? 16 : 10);
    [-0.95, 0.0, 0.95].forEach(function (tx) {
      [-0.82, 0.82].forEach(function (tz) {
        const tire = new THREE.Mesh(tireGeo, rubberMat);
        tire.position.set(tx, 0.44, tz);
        tire.castShadow = quality === 'high';
        group.add(tire);
      });
    });

    // 操舵室（ベベル付き角丸キャビン）
    const cabinGeo = P.createRoundedBox(1.18, 0.88, 0.98, 0.06, bevelSegs);
    const cabin = new THREE.Mesh(cabinGeo, whitePaint);
    cabin.position.set(-0.45, 1.21, 0);
    cabin.castShadow = quality === 'high';
    cabin.receiveShadow = true;
    group.add(cabin);

    // 操舵室の庇（紺塗装・ベベル）
    const roofGeo = P.createRoundedBox(1.36, 0.10, 1.12, 0.035, bevelSegs);
    const roof = new THREE.Mesh(roofGeo, navyPaint);
    roof.position.set(-0.42, 1.68, 0);
    group.add(roof);

    // ガラス窓（正面・側面）
    const frontWin = new THREE.Mesh(P.createRoundedBox(0.05, 0.28, 0.74, 0.015, 1), glassMat);
    frontWin.position.set(0.14, 1.38, 0);
    group.add(frontWin);

    const sideWin = new THREE.Mesh(P.createRoundedBox(0.76, 0.26, 1.00, 0.015, 1), glassMat);
    sideWin.position.set(-0.45, 1.38, 0);
    group.add(sideWin);

    // 錆びた排気煙突
    const funnelGeo = P.createChamferedCylinder(0.10, 0.13, 0.56, quality === 'high' ? 16 : 10, 0.02);
    const funnel = new THREE.Mesh(funnelGeo, rustMat);
    funnel.position.set(-1.18, 1.16, 0);
    group.add(funnel);

    // マスト（錆鉄）
    const mastGeo = P.createChamferedCylinder(0.038, 0.055, 1.78, 12, 0.01);
    const mast = new THREE.Mesh(mastGeo, rustMat);
    mast.position.set(-0.15, 2.58, 0);
    group.add(mast);

    // 旗マウント用グループ
    const flagMount = new THREE.Group();
    flagMount.position.set(-0.15, 3.18, 0);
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

    const plateGeo = new THREE.PlaneGeometry(1.35, 0.42);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.15
    });

    const plateFront = new THREE.Mesh(plateGeo, plateMat);
    plateFront.position.set(0.32, 0.50, 0.80);
    group.add(plateFront);

    const plateBack = new THREE.Mesh(plateGeo, plateMat);
    plateBack.position.set(0.32, 0.50, -0.80);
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

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createFishingBoat = createFishingBoat;
})(typeof window !== 'undefined' ? window : globalThis);
