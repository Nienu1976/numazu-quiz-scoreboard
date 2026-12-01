/**
 * 7. 回転灯台（ルーレット用）
 * - 3コースの看板が周囲を回転し、正面の光の帯に当たったコースが選ばれる造形。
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

  function drawCourseBoard(canvas, label, colorHex) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = colorHex || '#d61434';
    ctx.fillRect(0, 0, w, 40);

    ctx.strokeStyle = '#101010';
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

  /**
   * 回転灯台（ルーレット用）モデルを生成する
   * @param {Object} [options]
   * @param {Array<{label:string, color?:string}>} [options.courses] 3コースの定義
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createRotatingLighthouse(options) {
    const opts = options || {};
    const courses = opts.courses || [
      { label: '7up-down', color: '#d61434' },
      { label: '7by7', color: '#2260cc' },
      { label: 'Initial7', color: '#209954' }
    ];
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'RotatingLighthouse';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const whiteMat = new THREE.MeshToonMaterial({ color: 0xfcfaf5, gradientMap: toonMap });
    const redMat = new THREE.MeshToonMaterial({ color: 0xd61434, gradientMap: toonMap });
    const darkMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });

    // 土台
    const baseGeo = new THREE.CylinderGeometry(0.95, 1.15, 0.42, 8);
    const baseMesh = new THREE.Mesh(baseGeo, darkMat);
    baseMesh.position.y = 0.21;
    baseMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), edgeMat));
    group.add(baseMesh);

    // 塔身（白＋赤帯）
    const bodyGeo = new THREE.CylinderGeometry(0.42, 0.56, 2.4, 8);
    const bodyMesh = new THREE.Mesh(bodyGeo, whiteMat);
    bodyMesh.position.y = 1.62;
    bodyMesh.castShadow = true;
    bodyMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), edgeMat));
    group.add(bodyMesh);

    const bandGeo = new THREE.CylinderGeometry(0.47, 0.51, 0.48, 8);
    const bandMesh = new THREE.Mesh(bandGeo, redMat);
    bandMesh.position.y = 1.62;
    group.add(bandMesh);

    // 回転リング＋3コース看板
    const rotorGroup = new THREE.Group();
    rotorGroup.position.y = 1.68;
    group.add(rotorGroup);

    const ringGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.16, 12);
    const ringMesh = new THREE.Mesh(ringGeo, darkMat);
    rotorGroup.add(ringMesh);

    const armGeo = new THREE.BoxGeometry(0.12, 0.12, 0.72);
    const boardGeo = new THREE.BoxGeometry(1.42, 0.74, 0.08);
    const boardEdgeGeo = new THREE.EdgesGeometry(boardGeo);
    const boards = [];

    for (let i = 0; i < courses.length; i++) {
      const angle = (i * Math.PI * 2) / courses.length;
      const holder = new THREE.Group();
      holder.rotation.y = angle;

      const arm = new THREE.Mesh(armGeo, darkMat);
      arm.position.set(0, 0, 0.92);
      holder.add(arm);

      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      drawCourseBoard(canvas, courses[i].label, courses[i].color);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;

      const frontMat = new THREE.MeshBasicMaterial({ map: tex });
      const board = new THREE.Mesh(boardGeo, [
        darkMat, darkMat, darkMat, darkMat, frontMat, darkMat
      ]);
      board.position.set(0, 0, 1.30);
      board.castShadow = true;
      board.add(new THREE.LineSegments(boardEdgeGeo, edgeMat));
      holder.add(board);

      rotorGroup.add(holder);
      boards.push({ canvas: canvas, texture: tex, board: board });
    }

    // 上部灯室＋正面照準用の固定スポット光帯（正面 z > 0 を照らす）
    const lanternGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.44, 8);
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
    const lantern = new THREE.Mesh(lanternGeo, lanternMat);
    lantern.position.y = 3.04;
    lantern.add(new THREE.LineSegments(new THREE.EdgesGeometry(lanternGeo), edgeMat));
    group.add(lantern);

    const roofGeo = new THREE.ConeGeometry(0.46, 0.42, 8);
    const roof = new THREE.Mesh(roofGeo, redMat);
    roof.position.y = 3.47;
    roof.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo), edgeMat));
    group.add(roof);

    // 正面方向の指標矢印（逆三角錐）
    const pointerGeo = new THREE.ConeGeometry(0.18, 0.34, 4);
    pointerGeo.rotateX(Math.PI);
    const pointer = new THREE.Mesh(pointerGeo, new THREE.MeshBasicMaterial({ color: 0xffbe0b }));
    pointer.position.set(0, 2.52, 1.30);
    group.add(pointer);

    // 正面への光の帯（台形半透明、グラデなし）
    const beamShape = new THREE.Shape();
    beamShape.moveTo(-0.18, 0);
    beamShape.lineTo(-0.82, -1.65);
    beamShape.lineTo(0.82, -1.65);
    beamShape.lineTo(0.18, 0);
    beamShape.closePath();
    const beamGeo = new THREE.ShapeGeometry(beamShape);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff2a6,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(0, 2.95, 1.36);
    group.add(beamMesh);

    group.userData = {
      rotorGroup: rotorGroup,
      beamMesh: beamMesh,
      setRotation: function (radY) {
        rotorGroup.rotation.y = radY;
      },
      setCourseLabels: function (nextCourses) {
        for (let i = 0; i < boards.length && i < nextCourses.length; i++) {
          drawCourseBoard(boards[i].canvas, nextCourses[i].label, nextCourses[i].color);
          boards[i].texture.needsUpdate = true;
        }
      }
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createRotatingLighthouse = createRotatingLighthouse;
})(typeof window !== 'undefined' ? window : globalThis);
