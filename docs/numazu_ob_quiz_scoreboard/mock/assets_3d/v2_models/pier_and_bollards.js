/**
 * 6. 桟橋と係船杭（3コース×10本） v2（リアル路線：濡れた木板隙間・錆係船杭・ロープ擦れ金属光沢）
 * - layout: 'default' | 'side-by-side' オプション追加（横並び配置で正面カメラでも隠れない）。
 * - 既存の関数名・引数・userData(courses[c].bollards[i].setOccupied)を維持。
 */
(function (global) {
  'use strict';

  function makeCourseSignTexture(label, bgHex, fgHex) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#141414';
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
   * @param {string[]} [options.courseNames=['Aコース', 'Bコース', 'Cコース']]
   * @param {string[]} [options.courseColors=['#d61434', '#2260cc', '#209954']]
   * @param {number} [options.bollardsPerCourse=10]
   * @param {'default'|'side-by-side'} [options.layout='default']
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createPierAndBollards(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const layout = opts.layout === 'side-by-side' ? 'side-by-side' : 'default';
    const P = global.HarborPBRV2;
    const courseNames = opts.courseNames || ['Aコース', 'Bコース', 'Cコース'];
    const courseColors = opts.courseColors || ['#d61434', '#2260cc', '#209954'];
    const bollardsPerCourse = opts.bollardsPerCourse || 10;
    const bevelSegs = quality === 'high' ? 2 : 1;

    const group = new THREE.Group();
    group.name = 'PierAndBollards';

    const wetWoodMat = P.createWoodMaterial(quality, '#9e7c52', true);
    const beamWoodMat = P.createWoodMaterial(quality, '#5e4226', true);
    const rustMat = P.createRustMaterial(quality);
    const wornSteelMat = new THREE.MeshStandardMaterial({
      color: 0xaab4be,
      metalness: 0.88,
      roughness: 0.25,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 1.2
    });

    const courseCount = courseNames.length;
    const pierWidth = layout === 'side-by-side' ? 4.4 : 10.4;
    const pierDepth = 1.15;
    const rowSpacing = 1.65;
    const colSpacing = 4.9;

    // 木板を隙間を空けて並べる（high: 16枚 / low: 8枚）
    const plankCount = quality === 'high' ? (layout === 'side-by-side' ? 10 : 18) : 8;
    const plankW = (pierWidth - (plankCount - 1) * 0.03) / plankCount;
    const plankGeo = P.createRoundedBox(plankW, 0.12, pierDepth, 0.02, 1);

    const railBeamGeo = P.createRoundedBox(pierWidth * 0.96, 0.14, 0.14, 0.02, 1);
    const legGeo = P.createChamferedCylinder(0.08, 0.09, 0.65, 12, 0.015);

    // 係船杭（錆びた柱＋ロープ擦れで光るリング部＋上部状態キャップ）
    const radSeg = quality === 'high' ? 16 : 10;
    const bollardPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.115, 0),
      new THREE.Vector2(0.115, 0.04),
      new THREE.Vector2(0.085, 0.07),
      new THREE.Vector2(0.080, 0.36),
      new THREE.Vector2(0.112, 0.40),
      new THREE.Vector2(0.112, 0.44),
      new THREE.Vector2(0, 0.44)
    ];
    const postGeo = new THREE.LatheGeometry(bollardPts, radSeg);
    postGeo.computeVertexNormals();
    const wearRingGeo = new THREE.CylinderGeometry(0.083, 0.083, 0.09, radSeg);
    const capGeo = P.createChamferedCylinder(0.09, 0.09, 0.06, radSeg, 0.015);

    const coursesData = [];

    for (let c = 0; c < courseCount; c++) {
      const cx = layout === 'side-by-side' ? (c - (courseCount - 1) / 2) * colSpacing : 0;
      const cz = layout === 'side-by-side' ? 0 : (c - (courseCount - 1) / 2) * rowSpacing;
      const courseColorHex = courseColors[c % courseColors.length];
      const courseGroup = new THREE.Group();
      courseGroup.position.set(cx, 0, cz);

      // 濡れた木板デッキ（隙間あり）
      for (let p = 0; p < plankCount; p++) {
        const px = -pierWidth / 2 + plankW / 2 + p * (plankW + 0.03);
        const plank = new THREE.Mesh(plankGeo, wetWoodMat);
        plank.position.set(px, 0.02, 0);
        plank.castShadow = quality === 'high';
        plank.receiveShadow = true;
        courseGroup.add(plank);
      }

      // 下部桁材と脚柱
      [-pierDepth * 0.32, pierDepth * 0.32].forEach(function (bz) {
        const beam = new THREE.Mesh(railBeamGeo, beamWoodMat);
        beam.position.set(0, -0.10, bz);
        courseGroup.add(beam);
      });
      [-pierWidth * 0.42, 0, pierWidth * 0.42].forEach(function (lx) {
        const leg = new THREE.Mesh(legGeo, beamWoodMat);
        leg.position.set(lx, -0.42, 0);
        courseGroup.add(leg);
      });

      // コース看板（文字は平坦で明るく）
      const signTex = makeCourseSignTexture(courseNames[c], courseColorHex, '#faf7ef');
      const signBackGeo = P.createRoundedBox(1.36, 0.52, 0.08, 0.025, bevelSegs);
      const signBack = new THREE.Mesh(signBackGeo, rustMat);
      if (layout === 'side-by-side') {
        signBack.position.set(0, 0.62, -pierDepth * 0.46);
      } else {
        signBack.position.set(-pierWidth / 2 - 0.88, 0.36, 0);
      }
      const signFace = new THREE.Mesh(
        new THREE.PlaneGeometry(1.30, 0.46),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.88, envMapIntensity: 0.12 })
      );
      signFace.position.z = 0.043;
      signBack.add(signFace);
      courseGroup.add(signBack);

      // 係船杭（10本）
      const bollards = [];
      const startX = -pierWidth * 0.42;
      const spanX = pierWidth * 0.84;

      for (let i = 0; i < bollardsPerCourse; i++) {
        const bx = bollardsPerCourse === 1 ? 0 : startX + (spanX * i) / (bollardsPerCourse - 1);
        const bGroup = new THREE.Group();
        bGroup.position.set(bx, 0.08, 0);

        const post = new THREE.Mesh(postGeo, rustMat);
        post.castShadow = quality === 'high';
        bGroup.add(post);

        // ロープ擦れで光る金属リング
        const wearRing = new THREE.Mesh(wearRingGeo, wornSteelMat);
        wearRing.position.y = 0.22;
        bGroup.add(wearRing);

        // 状態表示キャップ
        const capMat = new THREE.MeshStandardMaterial({
          color: 0xe5dbc2,
          roughness: 0.45,
          metalness: 0.2
        });
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.y = 0.47;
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

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createPierAndBollards = createPierAndBollards;
})(typeof window !== 'undefined' ? window : globalThis);
