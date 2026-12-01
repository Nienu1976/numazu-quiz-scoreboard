/**
 * 9. 魚箱の棚と封筒
 * - 3R-C (Initial7) 用。デフォルト 3段×10列（計30枠）の木製魚箱ラックと封筒30枚。
 * - 各封筒は「ふた（フラップ）が開く構造」と「頭文字の差し替え」「済判子」を持つ。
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

  function drawEnvelopeFront(canvas, letter, isDone) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = isDone ? '#d8ccad' : '#f5efe0';
    ctx.fillRect(0, 0, w, h);

    // 赤い縦ライン（和封筒・荷札風）
    ctx.fillStyle = '#d61434';
    ctx.fillRect(10, 10, 10, h - 20);

    ctx.strokeStyle = '#101010';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // 頭文字
    ctx.fillStyle = isDone ? '#666666' : '#101010';
    ctx.font = '400 72px "Dela Gothic One", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter || 'あ', w * 0.54, h * 0.56);

    // 「済」の丸枠なし四角判子（楕円禁止）
    if (isDone) {
      ctx.save();
      ctx.translate(w * 0.68, h * 0.28);
      ctx.rotate(-0.2);
      ctx.fillStyle = '#fcfaf5';
      ctx.fillRect(-26, -18, 52, 36);
      ctx.strokeStyle = '#d61434';
      ctx.lineWidth = 4;
      ctx.strokeRect(-26, -18, 52, 36);
      ctx.fillStyle = '#d61434';
      ctx.font = '400 24px "Dela Gothic One", sans-serif';
      ctx.fillText('済', 0, 2);
      ctx.restore();
    }
  }

  function drawInnerCard(canvas, letter) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d61434';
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
   * @param {number} [options.rows=3] 段数
   * @param {number} [options.cols=10] 列数
   * @param {string[]} [options.letters] 各封筒の頭文字配列
   * @param {THREE.Texture} [options.toonMap] トゥーン用ランプテクスチャ
   * @returns {THREE.Group}
   */
  function createFishboxRackAndEnvelopes(options) {
    const opts = options || {};
    const rows = opts.rows || 3;
    const cols = opts.cols || 10;
    const defaultLetters = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほ'.split('');
    const letters = opts.letters || defaultLetters;
    const toonMap = getToonMap(opts.toonMap);

    const group = new THREE.Group();
    group.name = 'FishboxRackAndEnvelopes';

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x101010 });
    const woodMat = new THREE.MeshToonMaterial({ color: 0xc8b28a, gradientMap: toonMap });
    const darkWoodMat = new THREE.MeshToonMaterial({ color: 0x7d5734, gradientMap: toonMap });
    const backMat = new THREE.MeshToonMaterial({ color: 0x162947, gradientMap: toonMap });

    const cellW = 0.86;
    const cellH = 1.02;
    const rackW = cols * cellW + 0.24;
    const rackH = rows * cellH + 0.24;
    const rackD = 0.56;

    // 棚の背板
    const backGeo = new THREE.BoxGeometry(rackW, rackH, 0.06);
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.set(0, rackH / 2, -rackD / 2);
    backMesh.receiveShadow = true;
    group.add(backMesh);

    // 棚の横板（rows + 1本）
    const shelfGeo = new THREE.BoxGeometry(rackW, 0.07, rackD);
    const shelfEdgeGeo = new THREE.EdgesGeometry(shelfGeo);
    for (let r = 0; r <= rows; r++) {
      const sy = 0.06 + r * cellH;
      const shelf = new THREE.Mesh(shelfGeo, woodMat);
      shelf.position.set(0, sy, 0);
      shelf.castShadow = true;
      shelf.receiveShadow = true;
      shelf.add(new THREE.LineSegments(shelfEdgeGeo, edgeMat));
      group.add(shelf);
    }

    // 棚の縦仕切り板（cols + 1本）
    const divGeo = new THREE.BoxGeometry(0.06, rackH, rackD);
    const divEdgeGeo = new THREE.EdgesGeometry(divGeo);
    for (let c = 0; c <= cols; c++) {
      const dx = -rackW / 2 + 0.12 + c * cellW;
      const div = new THREE.Mesh(divGeo, darkWoodMat);
      div.position.set(dx, rackH / 2, 0);
      div.add(new THREE.LineSegments(divEdgeGeo, edgeMat));
      group.add(div);
    }

    // 封筒の共有ジオメトリ
    const envW = 0.64;
    const envH = 0.82;
    const envBodyGeo = new THREE.BoxGeometry(envW, envH, 0.03);
    const envBodyEdgeGeo = new THREE.EdgesGeometry(envBodyGeo);

    // ふた（三角形フラップ：上辺 y=0 をピボットにして下向きに垂れる）
    const flapShape = new THREE.Shape();
    flapShape.moveTo(-envW / 2, 0);
    flapShape.lineTo(envW / 2, 0);
    flapShape.lineTo(0, -envH * 0.34);
    flapShape.closePath();
    const flapGeo = new THREE.ShapeGeometry(flapShape);
    const flapMat = new THREE.MeshToonMaterial({
      color: 0xe5dbc2,
      gradientMap: toonMap,
      side: THREE.DoubleSide
    });
    const innerGeo = new THREE.PlaneGeometry(envW * 0.84, envH * 0.72);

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

        const frontMat = new THREE.MeshBasicMaterial({ map: frontTex });
        const bodySideMat = new THREE.MeshToonMaterial({ color: 0xe5dbc2, gradientMap: toonMap });
        const bodyMesh = new THREE.Mesh(envBodyGeo, [
          bodySideMat, bodySideMat, bodySideMat, bodySideMat,
          frontMat, bodySideMat
        ]);
        bodyMesh.castShadow = true;
        bodyMesh.add(new THREE.LineSegments(envBodyEdgeGeo, edgeMat));
        envGroup.add(bodyMesh);

        // 内側の中身カード（ふたが開いたときに上にスライドして見せる用）
        const innerCanvas = document.createElement('canvas');
        innerCanvas.width = 128;
        innerCanvas.height = 128;
        drawInnerCard(innerCanvas, ch);
        const innerTex = new THREE.CanvasTexture(innerCanvas);
        innerTex.colorSpace = THREE.SRGBColorSpace;
        innerTex.needsUpdate = true;
        const innerCard = new THREE.Mesh(innerGeo, new THREE.MeshBasicMaterial({ map: innerTex, side: THREE.DoubleSide }));
        innerCard.position.set(0, 0.02, 0.018);
        innerCard.visible = false;
        envGroup.add(innerCard);

        // 可動ふたピボット（封筒の上端に配置）
        const flapPivot = new THREE.Group();
        flapPivot.position.set(0, envH / 2, 0.022);
        const flapMesh = new THREE.Mesh(flapGeo, flapMat);
        flapMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(flapGeo), edgeMat));
        flapPivot.add(flapMesh);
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
              // 0で閉じ、1で上方にめくれ上がる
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
            }
          });
        })({ letter: ch, done: false });
      }
    }

    group.userData = {
      envelopes: envelopes,
      rows: rows,
      cols: cols
    };

    return group;
  }

  global.HarborModelsExtraV1 = global.HarborModelsExtraV1 || {};
  global.HarborModelsExtraV1.createFishboxRackAndEnvelopes = createFishboxRackAndEnvelopes;
})(typeof window !== 'undefined' ? window : globalThis);
