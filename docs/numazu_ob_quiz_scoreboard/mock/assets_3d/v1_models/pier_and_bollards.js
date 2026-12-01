/**
 * 6. 桟橋と係船杭（3コース×10本）
 * - 3R コース選択用。3コースの桟橋デッキと、各10本の係船杭（計30本）。
 * - 各杭に番号・係留状態の色切替ヘルパーを持たせる。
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

  function makeCourseSignTexture(label, bgHex, fgHex) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);

    ctx.fillStyle = fgHex;
    ctx.font = '400 40px "Dela Gothic One", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 50);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 桟橋と係船杭（3コース×10本）モデルを生成する
   * @param {Object} [options]
   * @param {string[]} [options.courseNames=['Aコース', 'Bコース', 'Cコース']] 各コース名
   * @param {string[]} [options.courseColors=['#d61434', '#2260cc', '#209954']] 各コース色
   * @param {number} [options.bollardsPerCourse=10] 1コースあたりの係船杭本数
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createPierAndBollards(options) {
    const opts = options || {};
    const courseNames = opts.courseNames || ['Aコース', 'Bコース', 'Cコース'];
    const courseColors = opts.courseColors || ['#d61434', '#2260cc', '#209954'];
    const bollardsPerCourse = opts.bollardsPerCourse || 10;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'PierAndBollards';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const woodMat = new THREE.MeshToonMaterial({ color: 0xcab895, gradientMap: toonMap });
    const beamMat = new THREE.MeshToonMaterial({ color: 0x6b4729, gradientMap: toonMap });
    const postBaseMat = new THREE.MeshToonMaterial({ color: 0x18202c, gradientMap: toonMap });

    const courseCount = courseNames.length;
    const pierWidth = 10.4;
    const pierDepth = 1.15;
    const rowSpacing = 1.65;

    const pierGeo = new THREE.BoxGeometry(pierWidth, 0.18, pierDepth);
    const pierEdgeGeo = new THREE.EdgesGeometry(pierGeo);
    const legGeo = new THREE.BoxGeometry(0.16, 0.65, 0.16);
    const bollardPostGeo = new THREE.CylinderGeometry(0.085, 0.10, 0.46, 8);
    const bollardCapGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.08, 8);

    const coursesData = [];

    for (let c = 0; c < courseCount; c++) {
      const courseZ = (c - (courseCount - 1) / 2) * rowSpacing;
      const courseColorHex = courseColors[c % courseColors.length];
      const courseGroup = new THREE.Group();
      courseGroup.position.set(0, 0, courseZ);

      // 桟橋デッキ本体
      const deck = new THREE.Mesh(pierGeo, woodMat);
      deck.position.y = 0;
      deck.receiveShadow = true;
      deck.castShadow = true;
      deck.add(new THREE.LineSegments(pierEdgeGeo, edgeMat));
      courseGroup.add(deck);

      // 桟橋脚柱（左右＋中央）
      [-pierWidth * 0.45, 0, pierWidth * 0.45].forEach(function (lx) {
        const leg = new THREE.Mesh(legGeo, beamMat);
        leg.position.set(lx, -0.41, 0);
        courseGroup.add(leg);
      });

      // 左端コース看板
      const signTex = makeCourseSignTexture(courseNames[c], courseColorHex, '#fcfaf5');
      const signGeo = new THREE.BoxGeometry(1.35, 0.52, 0.08);
      const signMat = new THREE.MeshBasicMaterial({ map: signTex });
      const signMesh = new THREE.Mesh(signGeo, [
        postBaseMat, postBaseMat, postBaseMat, postBaseMat, signMat, postBaseMat
      ]);
      signMesh.position.set(-pierWidth / 2 - 0.88, 0.36, 0);
      signMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(signGeo), edgeMat));
      courseGroup.add(signMesh);

      // 係船杭（10本）
      const bollards = [];
      const startX = -pierWidth * 0.43;
      const spanX = pierWidth * 0.86;

      for (let i = 0; i < bollardsPerCourse; i++) {
        const bx = bollardsPerCourse === 1 ? 0 : startX + (spanX * i) / (bollardsPerCourse - 1);
        const bGroup = new THREE.Group();
        bGroup.position.set(bx, 0.09, 0);

        const post = new THREE.Mesh(bollardPostGeo, postBaseMat);
        post.position.y = 0.23;
        post.castShadow = true;
        post.add(new THREE.LineSegments(new THREE.EdgesGeometry(bollardPostGeo), edgeMat));
        bGroup.add(post);

        const capMat = new THREE.MeshToonMaterial({ color: 0xe5dbc2, gradientMap: toonMap });
        const cap = new THREE.Mesh(bollardCapGeo, capMat);
        cap.position.y = 0.48;
        cap.add(new THREE.LineSegments(new THREE.EdgesGeometry(bollardCapGeo), edgeMat));
        bGroup.add(cap);

        courseGroup.add(bGroup);

        bollards.push({
          index: i,
          group: bGroup,
          capMat: capMat,
          setOccupied: function (occupied, hexColor) {
            capMat.color.set(occupied ? (hexColor || courseColorHex) : 0xe5dbc2);
          }
        });
      }

      group.add(courseGroup);
      coursesData.push({
        name: courseNames[c],
        color: courseColorHex,
        group: courseGroup,
        bollards: bollards
      });
    }

    group.userData = {
      courses: coursesData
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createPierAndBollards = createPierAndBollards;
})(typeof window !== 'undefined' ? window : globalThis);
