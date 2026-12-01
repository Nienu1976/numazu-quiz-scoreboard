/**
 * 3. 漁船（旗を付け替えられる）
 * - 小型漁船（白・船体の赤・藍の喫水線）。マスト頂部に旗をマウント可能。
 * - 船体側面に優勝者名などを入れられるプレート面付き。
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

  function drawBoatPlate(canvas, text) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d61434';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    const label = text || '沼東丸';
    let fontSize = 44;
    ctx.font = `400 ${fontSize}px "Dela Gothic One", sans-serif`;
    while (ctx.measureText(label).width > w - 32 && fontSize > 18) {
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
   * @param {number} [options.scale=1] 全体スケール
   * @param {string} [options.name='沼東丸'] 船名プレート文字
   * @param {THREE.Group|null} [options.flagGroup=null] マストに最初から取り付ける旗グループ
   * @param {boolean} [options.defaultMiniFlag=true] flagGroup未指定時に標準の小旗を付けるか
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createFishingBoat(options) {
    const opts = options || {};
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'FishingBoat';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const whiteMat = new THREE.MeshToonMaterial({ color: 0xfcfaf5, gradientMap: toonMap });
    const redMat = new THREE.MeshToonMaterial({ color: 0xd61434, gradientMap: toonMap });
    const navyMat = new THREE.MeshToonMaterial({ color: 0x0e2240, gradientMap: toonMap });
    const deckMat = new THREE.MeshToonMaterial({ color: 0xe5dbc2, gradientMap: toonMap });
    const darkMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });
    const winMat = new THREE.MeshBasicMaterial({ color: 0x2260cc });

    // 船体形状（先端が尖った漁船シルエットを押し出し）
    function makeHullLayer(len, halfW, height, bevelFront) {
      const shape = new THREE.Shape();
      const sternX = -len * 0.5;
      const midX = len * 0.18;
      const bowX = len * 0.5 + bevelFront;
      shape.moveTo(sternX, -halfW * 0.88);
      shape.lineTo(midX, -halfW);
      shape.lineTo(bowX, 0);
      shape.lineTo(midX, halfW);
      shape.lineTo(sternX, halfW * 0.88);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      return geo;
    }

    // 船底（赤）
    const lowerGeo = makeHullLayer(4.0, 0.72, 0.34, 0.25);
    const lowerHull = new THREE.Mesh(lowerGeo, redMat);
    lowerHull.position.y = 0;
    lowerHull.castShadow = true;
    lowerHull.add(new THREE.LineSegments(new THREE.EdgesGeometry(lowerGeo), edgeMat));
    group.add(lowerHull);

    // 船体上段（白）
    const upperGeo = makeHullLayer(4.15, 0.78, 0.42, 0.38);
    const upperHull = new THREE.Mesh(upperGeo, whiteMat);
    upperHull.position.y = 0.34;
    upperHull.castShadow = true;
    upperHull.add(new THREE.LineSegments(new THREE.EdgesGeometry(upperGeo), edgeMat));
    group.add(upperHull);

    // 鉢巻の赤帯（サイドアクセント）
    const stripeGeo = makeHullLayer(4.18, 0.795, 0.10, 0.39);
    const stripeMesh = new THREE.Mesh(stripeGeo, redMat);
    stripeMesh.position.y = 0.62;
    group.add(stripeMesh);

    // 甲板（生成り）
    const deckGeo = makeHullLayer(3.85, 0.68, 0.05, 0.28);
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.position.y = 0.74;
    group.add(deckMesh);

    // 操舵室（ブリッジ）
    const cabinGeo = new THREE.BoxGeometry(1.15, 0.88, 0.96);
    const cabinMesh = new THREE.Mesh(cabinGeo, whiteMat);
    cabinMesh.position.set(-0.45, 1.22, 0);
    cabinMesh.castShadow = true;
    cabinMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(cabinGeo), edgeMat));
    group.add(cabinMesh);

    // 操舵室の庇（屋根）
    const roofGeo = new THREE.BoxGeometry(1.32, 0.08, 1.08);
    const roofMesh = new THREE.Mesh(roofGeo, navyMat);
    roofMesh.position.set(-0.42, 1.68, 0);
    roofMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo), edgeMat));
    group.add(roofMesh);

    // 操舵室の窓（正面・側面）
    const frontWinGeo = new THREE.BoxGeometry(0.04, 0.28, 0.76);
    const frontWin = new THREE.Mesh(frontWinGeo, winMat);
    frontWin.position.set(0.13, 1.38, 0);
    group.add(frontWin);

    const sideWinGeo = new THREE.BoxGeometry(0.76, 0.26, 0.98);
    const sideWin = new THREE.Mesh(sideWinGeo, winMat);
    sideWin.position.set(-0.45, 1.38, 0);
    group.add(sideWin);

    // 煙突
    const funnelGeo = new THREE.CylinderGeometry(0.10, 0.13, 0.55, 8);
    const funnel = new THREE.Mesh(funnelGeo, redMat);
    funnel.position.set(-1.18, 1.15, 0);
    funnel.add(new THREE.LineSegments(new THREE.EdgesGeometry(funnelGeo), edgeMat));
    group.add(funnel);

    // マスト（旗を付け替えられる柱）
    const mastGeo = new THREE.CylinderGeometry(0.04, 0.055, 1.75, 6);
    const mast = new THREE.Mesh(mastGeo, darkMat);
    mast.position.set(-0.15, 2.55, 0);
    mast.add(new THREE.LineSegments(new THREE.EdgesGeometry(mastGeo), edgeMat));
    group.add(mast);

    // 旗マウント用グループ
    const flagMount = new THREE.Group();
    flagMount.position.set(-0.15, 3.15, 0);
    group.add(flagMount);

    // デフォルトの小旗（付け替え可能）
    function createDefaultMiniFlag() {
      const fg = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(0, 0.24);
      s.lineTo(-0.85, 0.06);
      s.lineTo(-0.85, -0.06);
      s.lineTo(0, -0.24);
      s.closePath();
      const fGeo = new THREE.ShapeGeometry(s);
      const fMat = new THREE.MeshBasicMaterial({ color: 0xd61434, side: THREE.DoubleSide });
      const fMesh = new THREE.Mesh(fGeo, fMat);
      fMesh.position.set(-0.02, 0, 0);
      fg.add(fMesh);
      return fg;
    }

    function attachFlag(newFlagGroup) {
      while (flagMount.children.length > 0) {
        flagMount.remove(flagMount.children[0]);
      }
      if (newFlagGroup) {
        flagMount.add(newFlagGroup);
      }
    }

    if (opts.flagGroup) {
      attachFlag(opts.flagGroup);
    } else if (opts.defaultMiniFlag !== false) {
      attachFlag(createDefaultMiniFlag());
    }

    // 船体両側面の名前プレート
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 256;
    plateCanvas.height = 96;
    drawBoatPlate(plateCanvas, opts.name || '沼東丸');
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    plateTex.needsUpdate = true;

    const plateGeo = new THREE.PlaneGeometry(1.35, 0.42);
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });

    const plateFront = new THREE.Mesh(plateGeo, plateMat);
    plateFront.position.set(0.35, 0.50, 0.78);
    group.add(plateFront);

    const plateBack = new THREE.Mesh(plateGeo, plateMat);
    plateBack.position.set(0.35, 0.50, -0.78);
    plateBack.rotation.y = Math.PI;
    group.add(plateBack);

    if (opts.scale) {
      group.scale.setScalar(opts.scale);
    }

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

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createFishingBoat = createFishingBoat;
})(typeof window !== 'undefined' ? window : globalThis);
