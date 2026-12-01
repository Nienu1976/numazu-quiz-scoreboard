/**
 * 11. ロープ
 * - F（決勝）の「休み」で札を後ろへ引く表現や係船用。
 * - 低ポリゴンの TubeGeometry + 両端の結び目・金具。始点/終点・たわみを後から変更可能。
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

  function makeRopeTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#d4bc8b';
    ctx.fillRect(0, 0, 64, 64);

    // 縒り目（斜めストライプ・ベタ塗り）
    ctx.fillStyle = '#9e8250';
    for (let i = -64; i < 128; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 7, 0);
      ctx.lineTo(i + 7 + 64, 64);
      ctx.lineTo(i + 64, 64);
      ctx.closePath();
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * ロープモデルを生成する
   * @param {Object} [options]
   * @param {number} [options.length=3.4] 水平長さ
   * @param {number} [options.radius=0.06] ロープ半径
   * @param {number} [options.sag=0.35] 中央のたわみ量
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createRope(options) {
    const opts = options || {};
    const length = opts.length || 3.4;
    const radius = opts.radius || 0.06;
    const initialSag = opts.sag !== undefined ? opts.sag : 0.35;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'Rope';

    const ropeTex = makeRopeTexture();
    const ropeMat = new THREE.MeshToonMaterial({ map: ropeTex, gradientMap: toonMap });
    const knotMat = new THREE.MeshToonMaterial({ color: 0xb89b66, gradientMap: toonMap });
    const metalMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });

    const startPt = new THREE.Vector3(-length / 2, 0, 0);
    const endPt = new THREE.Vector3(length / 2, 0, 0);

    function buildTubeGeo(p0, p1, sag) {
      const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
      mid.y -= sag;
      const curve = new THREE.CatmullRomCurve3([p0, mid, p1]);
      return new THREE.TubeGeometry(curve, 16, radius, 6, false);
    }

    const ropeMesh = new THREE.Mesh(buildTubeGeo(startPt, endPt, initialSag), ropeMat);
    ropeMesh.castShadow = true;
    group.add(ropeMesh);

    // 両端の結び目と金属シャックル
    function createEndHardware() {
      const endG = new THREE.Group();
      const knotGeo = new THREE.CylinderGeometry(radius * 1.65, radius * 1.65, radius * 2.6, 8);
      knotGeo.rotateZ(Math.PI / 2);
      const knot = new THREE.Mesh(knotGeo, knotMat);
      knot.add(new THREE.LineSegments(new THREE.EdgesGeometry(knotGeo), edgeMat));
      endG.add(knot);

      const hookGeo = new THREE.BoxGeometry(radius * 2.4, radius * 2.4, radius * 1.4);
      const hook = new THREE.Mesh(hookGeo, metalMat);
      hook.position.x = radius * 2.0;
      hook.add(new THREE.LineSegments(new THREE.EdgesGeometry(hookGeo), edgeMat));
      endG.add(hook);
      return endG;
    }

    const leftEnd = createEndHardware();
    leftEnd.position.copy(startPt);
    leftEnd.rotation.y = Math.PI;
    group.add(leftEnd);

    const rightEnd = createEndHardware();
    rightEnd.position.copy(endPt);
    group.add(rightEnd);

    group.userData = {
      ropeMesh: ropeMesh,
      setEndpoints: function (p0, p1, sag) {
        ropeMesh.geometry.dispose();
        ropeMesh.geometry = buildTubeGeo(p0, p1, sag !== undefined ? sag : initialSag);
        leftEnd.position.copy(p0);
        rightEnd.position.copy(p1);
      }
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createRope = createRope;
})(typeof window !== 'undefined' ? window : globalThis);
