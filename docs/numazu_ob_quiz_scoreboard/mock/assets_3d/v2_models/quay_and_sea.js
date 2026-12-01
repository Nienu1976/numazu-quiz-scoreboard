/**
 * 4. 岸壁と海面 v2（リアル路線：濡れコンクリート・藻フジツボ帯・錆ボラード・駿河湾PBR海面）
 * - variant: 'low' オプション対応（正面カメラ下端用）。
 * - quality: 'high' | 'low' 対応。userData.update(t) で海面のうねり・波アニメーション。
 */
(function (global) {
  'use strict';

  /**
   * 岸壁と海面モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.width=18]
   * @param {number} [options.depth=8]
   * @param {number} [options.bollardCount=4]
   * @param {'default'|'low'} [options.variant='default']
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createQuayAndSea(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const isLowVariant = opts.variant === 'low';
    const P = global.HarborPBRV2;
    const width = opts.width || 18;
    const depth = opts.depth || 8;
    const bollardCount = opts.bollardCount !== undefined ? opts.bollardCount : 4;
    const bevelSegs = quality === 'high' ? 3 : 1;

    const group = new THREE.Group();
    group.name = 'QuayAndSea';

    // 海面グループ（駿河湾の深い藍・法線マップ＋うねり＋夕暮れ反射）
    const seaGroup = new THREE.Group();
    const waterNormal = P.getWaterNormalTexture(quality);
    const seaSegX = quality === 'high' ? 36 : 16;
    const seaSegZ = quality === 'high' ? 18 : 8;
    const seaGeo = new THREE.PlaneGeometry(width, depth, seaSegX, seaSegZ);
    seaGeo.rotateX(-Math.PI / 2);
    const seaPos = seaGeo.attributes.position;
    const seaBaseY = new Float32Array(seaPos.count);
    for (let i = 0; i < seaPos.count; i++) seaBaseY[i] = seaPos.getY(i);

    const seaMat = new THREE.MeshPhysicalMaterial({
      color: 0x071a36,
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: quality === 'high' ? 0.14 : 0.32,
      metalness: 0.08,
      clearcoat: quality === 'high' ? 0.85 : 0.0,
      clearcoatRoughness: 0.18,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: quality === 'high' ? 1.35 : 0.45
    });

    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.set(0, 0, -depth * 0.15);
    seaMesh.receiveShadow = true;
    seaGroup.add(seaMesh);
    group.add(seaGroup);

    // 岸壁グループ（濡れたコンクリート＋藻・フジツボ帯）
    const quayGroup = new THREE.Group();
    const quayDepth = depth * 0.32;
    const quayHeight = isLowVariant ? 0.44 : 0.92;
    const quayZ = depth * 0.35;

    const concreteWetMat = P.createConcreteMaterial(quality, true);
    const concreteDryMat = P.createConcreteMaterial(quality, false);
    const rustMat = P.createRustMaterial(quality);

    // 岸壁本体（ベベル付き）
    const quayGeo = P.createRoundedBox(width, quayHeight, quayDepth, 0.06, bevelSegs);
    const quayMesh = new THREE.Mesh(quayGeo, concreteWetMat);
    quayMesh.position.set(0, quayHeight / 2 - 0.10, quayZ);
    quayMesh.castShadow = quality === 'high';
    quayMesh.receiveShadow = true;
    quayGroup.add(quayMesh);

    // 乾いた上縁の車止め縁石
    const curbGeo = P.createRoundedBox(width, isLowVariant ? 0.08 : 0.14, 0.24, 0.03, bevelSegs);
    const curbMesh = new THREE.Mesh(curbGeo, concreteDryMat);
    curbMesh.position.set(0, quayHeight - (isLowVariant ? 0.05 : 0.04), quayZ - quayDepth / 2 + 0.14);
    curbMesh.receiveShadow = true;
    quayGroup.add(curbMesh);

    // 錆びた係船柱（LatheGeometry による滑らかなT字・茸型ボラード）
    const radSeg = quality === 'high' ? 20 : 12;
    const bollardPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.18, 0),
      new THREE.Vector2(0.18, 0.05),
      new THREE.Vector2(0.12, 0.08),
      new THREE.Vector2(0.105, isLowVariant ? 0.22 : 0.38),
      new THREE.Vector2(0.165, isLowVariant ? 0.26 : 0.43),
      new THREE.Vector2(0.165, isLowVariant ? 0.30 : 0.48),
      new THREE.Vector2(0.12, isLowVariant ? 0.32 : 0.51),
      new THREE.Vector2(0, isLowVariant ? 0.32 : 0.51)
    ];
    const bollardGeo = new THREE.LatheGeometry(bollardPts, radSeg);
    bollardGeo.computeVertexNormals();

    for (let i = 0; i < bollardCount; i++) {
      const bx = bollardCount === 1 ? 0 : -width * 0.38 + (width * 0.76 * i) / (bollardCount - 1);
      const bMesh = new THREE.Mesh(bollardGeo, rustMat);
      bMesh.position.set(bx, quayHeight - 0.10, quayZ - quayDepth / 2 + 0.48);
      bMesh.castShadow = quality === 'high';
      quayGroup.add(bMesh);
    }

    group.add(quayGroup);

    function update(t) {
      waterNormal.offset.x = t * 0.025;
      waterNormal.offset.y = t * 0.015;
      if (quality === 'high') {
        for (let i = 0; i < seaPos.count; i++) {
          const x = seaPos.getX(i);
          const z = seaPos.getZ(i);
          const wave = Math.sin(x * 0.45 + t * 1.1) * 0.045 + Math.cos(z * 0.65 - t * 0.85) * 0.035;
          seaPos.setY(i, seaBaseY[i] + wave);
        }
        seaPos.needsUpdate = true;
        seaGeo.computeVertexNormals();
      }
    }

    group.userData = {
      seaGroup: seaGroup,
      quayGroup: quayGroup,
      update: update
    };

    return group;
  }

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createQuayAndSea = createQuayAndSea;
})(typeof window !== 'undefined' ? window : globalThis);
