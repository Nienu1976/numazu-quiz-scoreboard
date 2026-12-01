/**
 * 4. 岸壁と海面
 * - コンクリートの岸壁・係船柱（ボラード）と、フラットな藍の海面。
 * - 波はグラデーションを使わず、三角柱のリブ（形状）で表現。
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
   * 岸壁と海面モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.width=18] 全体の横幅
   * @param {number} [options.depth=8] 全体の奥行き
   * @param {number} [options.bollardCount=4] 係船柱の本数
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createQuayAndSea(options) {
    const opts = options || {};
    const width = opts.width || 18;
    const depth = opts.depth || 8;
    const bollardCount = opts.bollardCount !== undefined ? opts.bollardCount : 4;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'QuayAndSea';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x091322 });
    const concreteMat = new THREE.MeshToonMaterial({ color: 0x8e97a2, gradientMap: toonMap });
    const concreteDarkMat = new THREE.MeshToonMaterial({ color: 0x626b75, gradientMap: toonMap });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
    const blackMat = new THREE.MeshBasicMaterial({ color: 0x101010 });
    const ironMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });

    // 海面グループ（奥〜手前のフラットな藍）
    const seaGroup = new THREE.Group();
    const seaBaseMat = new THREE.MeshBasicMaterial({ color: 0x0a1a33 });
    const seaBaseGeo = new THREE.PlaneGeometry(width, depth);
    seaBaseGeo.rotateX(-Math.PI / 2);
    const seaBase = new THREE.Mesh(seaBaseGeo, seaBaseMat);
    seaBase.position.set(0, 0, -depth * 0.15);
    seaBase.receiveShadow = true;
    seaGroup.add(seaBase);

    // 形で表現する波リブ（フラットな藍の別色・白波ライン）
    const waveMat = new THREE.MeshBasicMaterial({ color: 0x16345e });
    const foamMat = new THREE.MeshBasicMaterial({ color: 0x26548a });
    const waveRows = 4;
    for (let r = 0; r < waveRows; r++) {
      const z = -depth * 0.45 + r * 1.15;
      const segCount = 9;
      const segW = width / segCount;
      for (let c = 0; c < segCount; c++) {
        if ((r + c) % 2 !== 0) continue;
        const crestGeo = new THREE.ConeGeometry(0.16, segW * 0.72, 3);
        crestGeo.rotateZ(Math.PI / 2);
        const crest = new THREE.Mesh(crestGeo, r % 2 === 0 ? waveMat : foamMat);
        crest.position.set(-width / 2 + (c + 0.5) * segW, 0.04, z);
        seaGroup.add(crest);
      }
    }
    group.add(seaGroup);

    // 岸壁グループ（手前側または左側のコンクリート堤防）
    const quayGroup = new THREE.Group();
    const quayDepth = depth * 0.32;
    const quayHeight = 0.92;
    const quayZ = depth * 0.35;

    const quayGeo = new THREE.BoxGeometry(width, quayHeight, quayDepth);
    const quayMesh = new THREE.Mesh(quayGeo, concreteMat);
    quayMesh.position.set(0, quayHeight / 2 - 0.12, quayZ);
    quayMesh.receiveShadow = true;
    quayMesh.castShadow = true;
    quayMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(quayGeo), edgeMat));
    quayGroup.add(quayMesh);

    // 岸壁上縁の車止め縁石（白・黄黒）
    const curbGeo = new THREE.BoxGeometry(width, 0.14, 0.24);
    const curbMesh = new THREE.Mesh(curbGeo, concreteDarkMat);
    curbMesh.position.set(0, quayHeight - 0.05, quayZ - quayDepth / 2 + 0.14);
    curbMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(curbGeo), edgeMat));
    quayGroup.add(curbMesh);

    // 岸壁前面の警戒ライン（黄・黒の交互ブロック、グラデなし）
    const stripeCount = 18;
    const stripeW = width / stripeCount;
    const stripeGeo = new THREE.BoxGeometry(stripeW * 0.98, 0.12, 0.04);
    for (let i = 0; i < stripeCount; i++) {
      const sMesh = new THREE.Mesh(stripeGeo, i % 2 === 0 ? yellowMat : blackMat);
      sMesh.position.set(-width / 2 + (i + 0.5) * stripeW, quayHeight - 0.18, quayZ - quayDepth / 2 - 0.01);
      quayGroup.add(sMesh);
    }

    // 係船柱（ボラード）
    const basePlateGeo = new THREE.BoxGeometry(0.42, 0.06, 0.42);
    const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.44, 8);
    const capGeo = new THREE.CylinderGeometry(0.17, 0.14, 0.10, 8);

    for (let i = 0; i < bollardCount; i++) {
      const bx = bollardCount === 1 ? 0 : -width * 0.38 + (width * 0.76 * i) / (bollardCount - 1);
      const bGroup = new THREE.Group();
      bGroup.position.set(bx, quayHeight - 0.12, quayZ - quayDepth / 2 + 0.48);

      const bp = new THREE.Mesh(basePlateGeo, ironMat);
      bp.position.y = 0.03;
      bGroup.add(bp);

      const post = new THREE.Mesh(postGeo, ironMat);
      post.position.y = 0.25;
      post.castShadow = true;
      post.add(new THREE.LineSegments(new THREE.EdgesGeometry(postGeo), edgeMat));
      bGroup.add(post);

      const cap = new THREE.Mesh(capGeo, ironMat);
      cap.position.y = 0.49;
      cap.add(new THREE.LineSegments(new THREE.EdgesGeometry(capGeo), edgeMat));
      bGroup.add(cap);

      quayGroup.add(bGroup);
    }

    group.add(quayGroup);

    group.userData = {
      seaGroup: seaGroup,
      quayGroup: quayGroup
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createQuayAndSea = createQuayAndSea;
})(typeof window !== 'undefined' ? window : globalThis);
