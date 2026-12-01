/**
 * 9. 魚箱の棚と封筒 v2（リアル路線：白っぽい杉の木箱棚・生成り和紙封筒・選択強調 setSelected）
 * - 既存の関数名・引数・userData(envelopes[i].{group, flapPivot, innerCard, setOpen, setLetter, setDone})を維持。
 * - 追加要望: setSelected(index, on) で軽く手前に出て縁がわずかに光る。
 */
(function (global) {
  'use strict';

  function drawEnvelopeFront(canvas, letter, isDone) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = isDone ? '#dcd2ba' : '#f4eedc';
    ctx.fillRect(0, 0, w, h);

    // 和紙風の微細繊維ノイズ
    ctx.fillStyle = 'rgba(140, 120, 90, 0.07)';
    for (let i = 0; i < 18; i++) {
      ctx.fillRect((i * 23) % w, (i * 37) % h, 14, 2);
    }

    // 朱の縦帯
    ctx.fillStyle = '#c81432';
    ctx.fillRect(10, 10, 9, h - 20);

    ctx.strokeStyle = '#24201a';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // 頭文字（明るく読みやすく）
    ctx.fillStyle = isDone ? '#5e5a52' : '#101010';
    ctx.font = '400 72px "Dela Gothic One", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter || 'あ', w * 0.54, h * 0.56);

    // 朱の「済」判子
    if (isDone) {
      ctx.save();
      ctx.translate(w * 0.68, h * 0.28);
      ctx.rotate(-0.18);
      ctx.fillStyle = 'rgba(250, 245, 232, 0.9)';
      ctx.fillRect(-26, -18, 52, 36);
      ctx.strokeStyle = '#c81432';
      ctx.lineWidth = 4;
      ctx.strokeRect(-26, -18, 52, 36);
      ctx.fillStyle = '#c81432';
      ctx.font = '400 24px "Dela Gothic One", sans-serif';
      ctx.fillText('済', 0, 2);
      ctx.restore();
    }
  }

  function drawInnerCard(canvas, letter) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#faf7ef';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c81432';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#101010';
    ctx.font = '400 68px "Dela Gothic One", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter || 'あ', w / 2, h / 2 + 2);
  }

  /**
   * 魚箱の棚と封筒モデルを生成する
   * @param {Object} [options]
   * @param {number} [options.rows=3]
   * @param {number} [options.cols=10]
   * @param {string[]} [options.letters]
   * @param {'high'|'low'} [options.quality='high']
   * @returns {THREE.Group}
   */
  function createFishboxRackAndEnvelopes(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBRV2;
    const rows = opts.rows || 3;
    const cols = opts.cols || 10;
    const defaultLetters = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほ'.split('');
    const letters = opts.letters || defaultLetters;
    const bevelSegs = quality === 'high' ? 2 : 1;

    const group = new THREE.Group();
    group.name = 'FishboxRackAndEnvelopes';

    // 魚市場の白っぽい杉板の木箱棚
    const lightWoodMat = P.createWoodMaterial(quality, '#d8c8a8', false);
    const frameWoodMat = P.createWoodMaterial(quality, '#b39870', false);
    const backWoodMat = P.createWoodMaterial(quality, '#8c7250', false);
    const washiTex = P.getWashiTextures(quality);

    const cellW = 0.86;
    const cellH = 1.02;
    const rackW = cols * cellW + 0.24;
    const rackH = rows * cellH + 0.24;
    const rackD = 0.56;

    const backGeo = P.createRoundedBox(rackW, rackH, 0.06, 0.015, 1);
    const backMesh = new THREE.Mesh(backGeo, backWoodMat);
    backMesh.position.set(0, rackH / 2, -rackD / 2);
    backMesh.receiveShadow = true;
    group.add(backMesh);

    const shelfGeo = P.createRoundedBox(rackW, 0.07, rackD, 0.015, bevelSegs);
    for (let r = 0; r <= rows; r++) {
      const shelf = new THREE.Mesh(shelfGeo, lightWoodMat);
      shelf.position.set(0, 0.06 + r * cellH, 0);
      shelf.castShadow = quality === 'high';
      shelf.receiveShadow = true;
      group.add(shelf);
    }

    const divGeo = P.createRoundedBox(0.06, rackH, rackD, 0.015, bevelSegs);
    for (let c = 0; c <= cols; c++) {
      const div = new THREE.Mesh(divGeo, frameWoodMat);
      div.position.set(-rackW / 2 + 0.12 + c * cellW, rackH / 2, 0);
      group.add(div);
    }

    // 封筒の共有ジオメトリ
    const envW = 0.64;
    const envH = 0.82;
    const envBodyGeo = P.createRoundedBox(envW, envH, 0.032, 0.008, 1);

    const flapShape = new THREE.Shape();
    flapShape.moveTo(-envW / 2, 0);
    flapShape.lineTo(envW / 2, 0);
    flapShape.lineTo(0, -envH * 0.34);
    flapShape.closePath();
    const flapGeo = new THREE.ShapeGeometry(flapShape);
    const flapMat = new THREE.MeshStandardMaterial({
      color: 0xebe2cb,
      normalMap: washiTex.normalMap,
      roughness: 0.92,
      side: THREE.DoubleSide
    });
    const innerGeo = new THREE.PlaneGeometry(envW * 0.84, envH * 0.72);
    const glowFrameGeo = P.createRoundedBox(envW + 0.06, envH + 0.06, 0.015, 0.01, 1);

    const envelopes = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const ch = letters[idx % letters.length];
        const ex = -rackW / 2 + 0.12 + (c + 0.5) * cellW;
        const ey = 0.06 + (rows - 1 - r + 0.5) * cellH;

        const envGroup = new THREE.Group();
        envGroup.position.set(ex, ey, 0.06);

        const frontCanvas = document.createElement('canvas');
        frontCanvas.width = 128;
        frontCanvas.height = 160;
        drawEnvelopeFront(frontCanvas, ch, false);
        const frontTex = new THREE.CanvasTexture(frontCanvas);
        frontTex.colorSpace = THREE.SRGBColorSpace;
        frontTex.needsUpdate = true;

        const bodySideMat = new THREE.MeshStandardMaterial({
          color: 0xe6dcc4,
          normalMap: washiTex.normalMap,
          roughness: 0.92
        });
        const bodyMesh = new THREE.Mesh(envBodyGeo, bodySideMat);
        bodyMesh.castShadow = quality === 'high';
        envGroup.add(bodyMesh);

        // 表面（文字面は平坦で明るく）
        const frontFace = new THREE.Mesh(
          new THREE.PlaneGeometry(envW - 0.02, envH - 0.02),
          new THREE.MeshStandardMaterial({
            map: frontTex,
            normalMap: washiTex.normalMap,
            normalScale: new THREE.Vector2(0.25, 0.25),
            roughness: 0.90,
            envMapIntensity: 0.12
          })
        );
        frontFace.position.z = 0.018;
        envGroup.add(frontFace);

        // 選択時の縁発光枠（非表示が既定）
        const glowMat = new THREE.MeshBasicMaterial({
          color: 0xffbe0b,
          transparent: true,
          opacity: 0.75
        });
        const glowFrame = new THREE.Mesh(glowFrameGeo, glowMat);
        glowFrame.position.z = -0.01;
        glowFrame.visible = false;
        envGroup.add(glowFrame);

        // 内側カード
        const innerCanvas = document.createElement('canvas');
        innerCanvas.width = 128;
        innerCanvas.height = 128;
        drawInnerCard(innerCanvas, ch);
        const innerTex = new THREE.CanvasTexture(innerCanvas);
        innerTex.colorSpace = THREE.SRGBColorSpace;
        innerTex.needsUpdate = true;
        const innerCard = new THREE.Mesh(
          innerGeo,
          new THREE.MeshStandardMaterial({ map: innerTex, roughness: 0.9, side: THREE.DoubleSide })
        );
        innerCard.position.set(0, 0.02, 0.020);
        innerCard.visible = false;
        envGroup.add(innerCard);

        // 可動ふた
        const flapPivot = new THREE.Group();
        flapPivot.position.set(0, envH / 2, 0.022);
        flapPivot.add(new THREE.Mesh(flapGeo, flapMat));
        envGroup.add(flapPivot);

        group.add(envGroup);

        (function (state) {
          envelopes.push({
            index: idx,
            group: envGroup,
            flapPivot: flapPivot,
            innerCard: innerCard,
            homePosition: envGroup.position.clone(),
            setOpen: function (ratio) {
              const t = Math.max(0, Math.min(1, ratio));
              flapPivot.rotation.x = -t * Math.PI * 0.85;
              innerCard.visible = t > 0.15;
              innerCard.position.y = 0.02 + t * 0.42;
            },
            setLetter: function (nextCh) {
              state.letter = nextCh;
              drawEnvelopeFront(frontCanvas, state.letter, state.done);
              frontTex.needsUpdate = true;
              drawInnerCard(innerCanvas, state.letter);
              innerTex.needsUpdate = true;
            },
            setDone: function (done) {
              state.done = !!done;
              drawEnvelopeFront(frontCanvas, state.letter, state.done);
              frontTex.needsUpdate = true;
            },
            setSelected: function (on) {
              glowFrame.visible = !!on;
              envGroup.position.z = state.homeZ + (on ? 0.18 : 0);
            }
          });
        })({ letter: ch, done: false, homeZ: 0.06 });
      }
    }

    function setSelected(index, on) {
      if (envelopes[index]) envelopes[index].setSelected(on);
    }

    group.userData = {
      envelopes: envelopes,
      rows: rows,
      cols: cols,
      setSelected: setSelected
    };

    return group;
  }

  global.HarborModelsExtraV2 = global.HarborModelsExtraV2 || {};
  global.HarborModelsExtraV2.createFishboxRackAndEnvelopes = createFishboxRackAndEnvelopes;
})(typeof window !== 'undefined' ? window : globalThis);
