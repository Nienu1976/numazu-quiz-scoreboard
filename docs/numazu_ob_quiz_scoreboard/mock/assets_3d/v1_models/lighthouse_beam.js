/**
 * 2. 灯台と光の帯
 * - 白塔（八角柱テーパー）＋船体の赤帯＋見張り台＋灯室＋台形の光の帯。
 * - 光の帯はグラデーションを使わず、離散的な半透明レイヤーを重ねてグローを表現。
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

  /**
   * 灯台と光の帯モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.height=4.2] 灯台の高さ
   * @param {number} [options.beamLength=9.0] 光の帯の長さ
   * @param {number} [options.beamColor=0xfff2a6] 光の色
   * @param {number} [options.beamOpacity=0.28] 光の帯の基準不透明度
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createLighthouseAndBeam(options) {
    const opts = options || {};
    const height = opts.height || 4.2;
    const beamLength = opts.beamLength || 9.0;
    const beamColor = opts.beamColor !== undefined ? opts.beamColor : 0xfff2a6;
    const beamOpacity = opts.beamOpacity !== undefined ? opts.beamOpacity : 0.28;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'LighthouseAndBeam';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const whiteMat = new THREE.MeshToonMaterial({ color: 0xfcfaf5, gradientMap: toonMap });
    const redMat = new THREE.MeshToonMaterial({ color: 0xd61434, gradientMap: toonMap });
    const baseMat = new THREE.MeshToonMaterial({ color: 0x6f7780, gradientMap: toonMap });
    const darkMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });

    // コンクリート基壇（八角柱）
    const baseH = height * 0.14;
    const baseGeo = new THREE.CylinderGeometry(0.62, 0.78, baseH, 8);
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = baseH / 2;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    baseMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), edgeMat));
    group.add(baseMesh);

    // 塔身（白・赤の帯を段積みにしてくっきり分ける）
    const towerH = height * 0.64;
    const segRatios = [0.28, 0.20, 0.22, 0.16, 0.14];
    const segMats = [whiteMat, redMat, whiteMat, redMat, whiteMat];
    const rBottom = 0.50;
    const rTop = 0.30;

    let curY = baseH;
    for (let i = 0; i < segRatios.length; i++) {
      const sh = towerH * segRatios[i];
      const t0 = (curY - baseH) / towerH;
      const t1 = (curY + sh - baseH) / towerH;
      const rb = rBottom + (rTop - rBottom) * t0;
      const rt = rBottom + (rTop - rBottom) * t1;
      const segGeo = new THREE.CylinderGeometry(rt, rb, sh, 8);
      const segMesh = new THREE.Mesh(segGeo, segMats[i]);
      segMesh.position.y = curY + sh / 2;
      segMesh.castShadow = true;
      segMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(segGeo), edgeMat));
      group.add(segMesh);
      curY += sh;
    }

    // 見張り台バルコニー
    const deckH = 0.12;
    const deckGeo = new THREE.CylinderGeometry(0.46, 0.36, deckH, 8);
    const deckMesh = new THREE.Mesh(deckGeo, darkMat);
    deckMesh.position.y = curY + deckH / 2;
    deckMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(deckGeo), edgeMat));
    group.add(deckMesh);

    // バルコニー手すり（角柱支柱8本＋リング枠）
    const railRingGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.04, 8, 1, true);
    const railRing = new THREE.Mesh(railRingGeo, darkMat);
    railRing.position.y = curY + deckH + 0.16;
    group.add(railRing);

    curY += deckH;

    // ガラス灯室（発光体）
    const lanternH = height * 0.12;
    const lanternY = curY + lanternH / 2;
    const lanternGeo = new THREE.CylinderGeometry(0.28, 0.28, lanternH, 8);
    const lanternMat = new THREE.MeshBasicMaterial({ color: beamColor });
    const lanternMesh = new THREE.Mesh(lanternGeo, lanternMat);
    lanternMesh.position.y = lanternY;
    lanternMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(lanternGeo), edgeMat));
    group.add(lanternMesh);

    // 赤い屋根（八角錐）＋避雷針
    const roofH = height * 0.10;
    const roofGeo = new THREE.ConeGeometry(0.36, roofH, 8);
    const roofMesh = new THREE.Mesh(roofGeo, redMat);
    roofMesh.position.y = curY + lanternH + roofH / 2;
    roofMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo), edgeMat));
    group.add(roofMesh);

    const rodGeo = new THREE.CylinderGeometry(0.018, 0.024, 0.28, 6);
    const rodMesh = new THREE.Mesh(rodGeo, darkMat);
    rodMesh.position.y = curY + lanternH + roofH + 0.14;
    group.add(rodMesh);

    // 光の帯（台形・離散2層グロー・左右/前方にスイープできるピボット）
    const beamPivot = new THREE.Group();
    beamPivot.position.set(0, lanternY, 0);
    group.add(beamPivot);

    function createTrapezoidBeam(length, nearHalfW, farHalfW, opacity, zOffset) {
      const shape = new THREE.Shape();
      shape.moveTo(0, -nearHalfW);
      shape.lineTo(length, -farHalfW);
      shape.lineTo(length, farHalfW);
      shape.lineTo(0, nearHalfW);
      shape.closePath();

      const geo = new THREE.ShapeGeometry(shape);
      const mat = new THREE.MeshBasicMaterial({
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

    // 外側の柔らかい光の帯と、内側の芯となる光の帯（2層でグラデなしグロー）
    const outerBeam = createTrapezoidBeam(beamLength, 0.12, 1.45, beamOpacity * 0.55, 0.02);
    const innerBeam = createTrapezoidBeam(beamLength * 0.92, 0.06, 0.72, beamOpacity, 0.04);
    beamPivot.add(outerBeam);
    beamPivot.add(innerBeam);

    group.userData = {
      beamPivot: beamPivot,
      lanternMat: lanternMat,
      outerBeam: outerBeam,
      innerBeam: innerBeam,
      setBeamAngle: function (radZ) {
        beamPivot.rotation.z = radZ;
      },
      setBeamYaw: function (radY) {
        beamPivot.rotation.y = radY;
      },
      setBeamVisible: function (visible) {
        beamPivot.visible = !!visible;
      }
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createLighthouseAndBeam = createLighthouseAndBeam;
})(typeof window !== 'undefined' ? window : globalThis);
