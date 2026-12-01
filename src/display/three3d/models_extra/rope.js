/**
 * 11. ロープ v2（リアル路線：3本撚り立体ロープ・端のほつれ・錆びたシャックル金具）
 * - 既存の関数名・引数・userData(ropeMesh, setEndpoints)を維持。
 */
(function (global) {
  'use strict';

  function makeRopeNormalAndColor(quality) {
    const size = quality === 'high' ? 128 : 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d8c398';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#a88d5c';
    for (let i = -size; i < size * 2; i += Math.max(8, size / 6)) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size * 0.10, 0);
      ctx.lineTo(i + size * 0.10 + size, size);
      ctx.lineTo(i + size, size);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * ロープモデルを生成する
   * @param {Object} [options]
   * @param {number} [options.length=3.4]
   * @param {number} [options.radius=0.06]
   * @param {number} [options.sag=0.35]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createRope(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBR;
    const length = opts.length || 3.4;
    const radius = opts.radius || 0.06;
    const initialSag = opts.sag !== undefined ? opts.sag : 0.35;

    const group = new THREE.Group();
    group.name = 'Rope';

    const fabricSet = P.getPhotoSet('fabric', quality, 6, 1);
    const ropeMat = new THREE.MeshStandardMaterial({
      map: fabricSet.map,
      normalMap: fabricSet.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: fabricSet.roughnessMap,
      color: new THREE.Color(0xd8c49a),
      roughness: 0.92,
      metalness: 0.0,
      envMap: P.getHarborEnvMap(quality),
      envMapIntensity: 0.25
    });
    const frayMat = new THREE.MeshStandardMaterial({ color: 0xe3d2aa, roughness: 0.95 });
    const rustMat = P.createRustMaterial(quality);

    const startPt = new THREE.Vector3(-length / 2, 0, 0);
    const endPt = new THREE.Vector3(length / 2, 0, 0);

    const ropeContainer = new THREE.Group();
    group.add(ropeContainer);

    // 3本撚りの立体ジオメトリ（high時は3本の螺旋ストランド、low時は1本）
    function rebuildRopeMeshes(p0, p1, sag) {
      while (ropeContainer.children.length > 0) {
        const ch = ropeContainer.children[0];
        if (ch.geometry) ch.geometry.dispose();
        ropeContainer.remove(ch);
      }

      const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
      mid.y -= sag;
      const baseCurve = new THREE.CatmullRomCurve3([p0, mid, p1]);

      if (quality === 'low') {
        const geo = new THREE.TubeGeometry(baseCurve, 14, radius, 6, false);
        const mesh = new THREE.Mesh(geo, ropeMat);
        ropeContainer.add(mesh);
        return mesh;
      }

      // 3本撚りストランド
      const steps = 36;
      const twists = 14;
      const strandRadius = radius * 0.52;
      const orbitRadius = radius * 0.46;
      let firstMesh = null;

      for (let s = 0; s < 3; s++) {
        const phase = (s * Math.PI * 2) / 3;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const baseP = baseCurve.getPoint(t);
          const ang = t * Math.PI * 2 * twists + phase;
          pts.push(new THREE.Vector3(
            baseP.x,
            baseP.y + Math.sin(ang) * orbitRadius,
            baseP.z + Math.cos(ang) * orbitRadius
          ));
        }
        const strandCurve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(strandCurve, steps, strandRadius, 6, false);
        const mesh = new THREE.Mesh(geo, ropeMat);
        mesh.castShadow = true;
        ropeContainer.add(mesh);
        if (!firstMesh) firstMesh = mesh;
      }
      return firstMesh;
    }

    let primaryMesh = rebuildRopeMeshes(startPt, endPt, initialSag);

    // 両端の結び目・ほつれ房・錆びたシャックル金具
    function createEndHardware() {
      const endG = new THREE.Group();

      // 結び目（滑らかなトーラス＋ほつれ房）
      const knotGeo = P.createChamferedCylinder(radius * 1.55, radius * 1.55, radius * 2.4, 12, radius * 0.35);
      knotGeo.rotateZ(Math.PI / 2);
      endG.add(new THREE.Mesh(knotGeo, ropeMat));

      // ほつれ房（3本の細い房）
      const frayGeo = new THREE.ConeGeometry(radius * 0.45, radius * 2.2, 6);
      frayGeo.rotateZ(-Math.PI / 2);
      [-0.03, 0, 0.03].forEach(function (oy, idx) {
        const fray = new THREE.Mesh(frayGeo, frayMat);
        fray.position.set(-radius * 1.6, oy, (idx - 1) * 0.02);
        endG.add(fray);
      });

      // 錆びたU字シャックル金具
      const shackleGeo = new THREE.TorusGeometry(radius * 1.6, radius * 0.35, 8, 14, Math.PI * 1.3);
      shackleGeo.rotateZ(-Math.PI * 0.65);
      const shackle = new THREE.Mesh(shackleGeo, rustMat);
      shackle.position.x = radius * 2.1;
      endG.add(shackle);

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
      ropeMesh: primaryMesh,
      setEndpoints: function (p0, p1, sag) {
        primaryMesh = rebuildRopeMeshes(p0, p1, sag !== undefined ? sag : initialSag);
        group.userData.ropeMesh = primaryMesh;
        leftEnd.position.copy(p0);
        rightEnd.position.copy(p1);
      }
    };

    return group;
  }

  global.HarborModelsExtra = global.HarborModelsExtra || {};
  global.HarborModelsExtra.createRope = createRope;
})(typeof window !== 'undefined' ? window : globalThis);
