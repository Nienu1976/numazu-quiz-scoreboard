/**
 * 沼津港 3Dリアル造形 共通PBRマテリアル・ベベルジオメトリ・環境マップ基盤
 * - すべてプロシージャル生成（オフライン完結・file://でもCORSエラーなし）
 * - quality: 'high' | 'low' に応じてテクスチャ解像度と法線マップ等を切り替え
 * - 既存の models.js 等からも window.HarborPBRV2 経由で再利用可能
 */
(function (global) {
  'use strict';

  if (global.HarborPBRV2) return;

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // 決定論的疑似乱数（毎回同じリアルな質感を得るため）
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * 高さデータ配列(0..255)から法線マップ(CanvasTexture)を生成する
   */
  function heightToNormalTexture(heightData, w, h, strength, repeatX, repeatY) {
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const dst = img.data;
    const str = strength || 2.0;

    for (let y = 0; y < h; y++) {
      const ym = (y - 1 + h) % h;
      const yp = (y + 1) % h;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w;
        const xp = (x + 1) % w;
        const dx = (heightData[y * w + xp] - heightData[y * w + xm]) / 255.0;
        const dy = (heightData[yp * w + x] - heightData[ym * w + x]) / 255.0;
        let nx = -dx * str;
        let ny = -dy * str;
        let nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx /= len;
        ny /= len;
        nz /= len;
        const idx = (y * w + x) * 4;
        dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.needsUpdate = true;
    return tex;
  }

  function makeGrayTexture(data, w, h, repeatX, repeatY) {
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const dst = img.data;
    for (let i = 0; i < w * h; i++) {
      const v = data[i];
      const idx = i * 4;
      dst[idx] = v;
      dst[idx + 1] = v;
      dst[idx + 2] = v;
      dst[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 6面ベベル付きの箱ジオメトリ（角丸矩形の押し出し＋ベベル）
   */
  function createRoundedBox(w, h, d, radius, segments) {
    const r = Math.min(radius || 0.04, w * 0.25, h * 0.25, d * 0.25);
    const seg = segments || 2;
    const hw = w / 2 - r;
    const hh = h / 2 - r;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hh - r);
    shape.lineTo(hw, -hh - r);
    shape.quadraticCurveTo(hw + r, -hh - r, hw + r, -hh);
    shape.lineTo(hw + r, hh);
    shape.quadraticCurveTo(hw + r, hh + r, hw, hh + r);
    shape.lineTo(-hw, hh + r);
    shape.quadraticCurveTo(-hw - r, hh + r, -hw - r, hh);
    shape.lineTo(-hw - r, -hh);
    shape.quadraticCurveTo(-hw - r, -hh - r, -hw, -hh - r);

    const depth = Math.max(0.002, d - r * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: r,
      bevelSize: r,
      bevelSegments: seg,
      curveSegments: Math.max(2, seg)
    });
    geo.translate(0, 0, -depth / 2);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 上下端に面取りがある滑らかな円柱（LatheGeometry）
   */
  function createChamferedCylinder(rTop, rBot, height, radialSegments, bevel) {
    const b = Math.min(bevel || 0.03, height * 0.2, rTop * 0.3, rBot * 0.3);
    const hh = height / 2;
    const pts = [
      new THREE.Vector2(0, -hh),
      new THREE.Vector2(Math.max(0.001, rBot - b), -hh),
      new THREE.Vector2(rBot, -hh + b),
      new THREE.Vector2(rTop, hh - b),
      new THREE.Vector2(Math.max(0.001, rTop - b), hh),
      new THREE.Vector2(0, hh)
    ];
    const geo = new THREE.LatheGeometry(pts, radialSegments || 24);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 夕暮れマジックアワー直後の港湾環境マップ（EquirectangularReflectionMapping）
   * 正面上方の作業灯(冷白)＋左奥の橙の残光＋藍の空と海面反射
   */
  let cachedEnvMap = null;
  function getHarborEnvMap() {
    if (cachedEnvMap) return cachedEnvMap;
    const w = 512;
    const h = 256;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');

    // 空〜海面の垂直グラデーション（3D空間の環境光用）
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0.0, '#09172e');
    skyGrad.addColorStop(0.38, '#132d54');
    skyGrad.addColorStop(0.49, '#324869');
    skyGrad.addColorStop(0.51, '#091529');
    skyGrad.addColorStop(1.0, '#040b18');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 左奥の橙の残光（マジックアワー）
    const sunGrad = ctx.createRadialGradient(w * 0.22, h * 0.47, 4, w * 0.22, h * 0.47, w * 0.24);
    sunGrad.addColorStop(0.0, 'rgba(255, 168, 92, 0.92)');
    sunGrad.addColorStop(0.35, 'rgba(217, 107, 39, 0.45)');
    sunGrad.addColorStop(1.0, 'rgba(217, 107, 39, 0.0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);

    // 正面上方の作業灯のハイライト
    const workGrad = ctx.createRadialGradient(w * 0.55, h * 0.26, 2, w * 0.55, h * 0.26, w * 0.14);
    workGrad.addColorStop(0.0, 'rgba(240, 248, 255, 0.95)');
    workGrad.addColorStop(0.5, 'rgba(200, 225, 255, 0.30)');
    workGrad.addColorStop(1.0, 'rgba(200, 225, 255, 0.0)');
    ctx.fillStyle = workGrad;
    ctx.fillRect(0, 0, w, h);

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    cachedEnvMap = tex;
    return tex;
  }

  // キャッシュ済みテクスチャセット（high / low）
  const texCache = {};

  function getWoodTextures(quality, tintHex, wet) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'wood_' + q + '_' + (tintHex || 'default') + '_' + (wet ? 'w' : 'd');
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 512 : 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rnd = mulberry32(101);

    ctx.fillStyle = tintHex || '#b69062';
    ctx.fillRect(0, 0, size, size);

    const hData = new Float32Array(size * size);
    const rData = new Uint8Array(size * size);
    const planks = 6;
    const plankH = size / planks;

    // 木目＋板目地
    for (let y = 0; y < size; y++) {
      const plankIdx = Math.floor(y / plankH);
      const localY = y % plankH;
      const isSeam = localY < 2 || localY > plankH - 2;
      const offset = plankIdx * 37.3;

      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const grain = Math.sin((y * 0.38 + Math.sin(x * 0.03 + offset) * 6.0) + offset) * 0.5 + 0.5;
        const fine = rnd() * 0.22;
        let hVal = (grain * 0.65 + fine) * 200;
        if (isSeam) hVal = 20;
        hData[idx] = hVal;
        rData[idx] = wet ? (isSeam ? 230 : Math.round(65 + grain * 45)) : Math.round(165 + grain * 60);
      }
    }

    // 色キャンバスに木目と目地を描画
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const f = (hData[i] / 255 - 0.5) * 0.36;
      const wetMul = wet ? 0.68 : 1.0;
      d[i * 4] = Math.max(0, Math.min(255, Math.round((d[i * 4] * (1 + f)) * wetMul)));
      d[i * 4 + 1] = Math.max(0, Math.min(255, Math.round((d[i * 4 + 1] * (1 + f)) * wetMul)));
      d[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((d[i * 4 + 2] * (1 + f)) * wetMul)));
    }
    ctx.putImageData(img, 0, 0);

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;

    const normalMap = heightToNormalTexture(hData, size, size, 2.2);
    const roughnessMap = q === 'high' ? makeGrayTexture(rData, size, size) : null;

    const res = { map: map, normalMap: normalMap, roughnessMap: roughnessMap };
    texCache[key] = res;
    return res;
  }

  function getRustTextures(quality) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'rust_' + q;
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 512 : 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rnd = mulberry32(202);

    // 地金（暗色鉄）
    ctx.fillStyle = '#2b323b';
    ctx.fillRect(0, 0, size, size);

    const hData = new Float32Array(size * size);
    const rData = new Uint8Array(size * size);
    const mData = new Uint8Array(size * size);

    for (let i = 0; i < size * size; i++) {
      hData[i] = 160 + rnd() * 25;
      rData[i] = 95;
      mData[i] = 215;
    }

    // 縦に流れた錆跡と斑点
    const streaks = q === 'high' ? 90 : 45;
    for (let s = 0; s < streaks; s++) {
      const sx = Math.floor(rnd() * size);
      const sy = Math.floor(rnd() * size);
      const sw = Math.floor(3 + rnd() * (size * 0.05));
      const sh = Math.floor(size * (0.15 + rnd() * 0.5));
      ctx.fillStyle = rnd() > 0.4 ? 'rgba(138, 58, 26, 0.72)' : 'rgba(92, 36, 16, 0.65)';
      ctx.fillRect(sx, sy, sw, sh);

      for (let yy = sy; yy < Math.min(size, sy + sh); yy++) {
        for (let xx = sx; xx < Math.min(size, sx + sw); xx++) {
          const idx = yy * size + xx;
          hData[idx] = 110 + rnd() * 70;
          rData[idx] = 225;
          mData[idx] = 55;
        }
      }
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;

    const normalMap = heightToNormalTexture(hData, size, size, 2.6);
    const roughnessMap = q === 'high' ? makeGrayTexture(rData, size, size) : null;
    const metalnessMap = q === 'high' ? makeGrayTexture(mData, size, size) : null;

    const res = { map: map, normalMap: normalMap, roughnessMap: roughnessMap, metalnessMap: metalnessMap };
    texCache[key] = res;
    return res;
  }

  function getConcreteTextures(quality, wetBottom) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'concrete_' + q + '_' + (wetBottom ? 'wb' : 'dry');
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 512 : 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rnd = mulberry32(303);

    ctx.fillStyle = '#8b9198';
    ctx.fillRect(0, 0, size, size);

    const hData = new Float32Array(size * size);
    const rData = new Uint8Array(size * size);

    for (let y = 0; y < size; y++) {
      const ny = y / size; // 0: 上, 1: 下(海面側)
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const n = rnd();
        const pore = n < 0.04 ? -50 : (n - 0.5) * 35;
        hData[idx] = 140 + pore;
        if (wetBottom && ny > 0.55) {
          rData[idx] = 55; // 海面付近は濡れてツヤが出る
        } else {
          rData[idx] = 225; // 上面は乾いてマット
        }
      }
    }

    // 打ちっぱなし型枠の横線と下部の藻・フジツボ帯
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      const ny = y / size;
      const isJoint = (y % Math.floor(size / 4)) < 2;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const p = idx * 4;
        const noise = (hData[idx] - 140) * 0.45;
        let r = 148 + noise;
        let g = 152 + noise;
        let b = 156 + noise;

        if (isJoint) {
          r -= 28; g -= 28; b -= 28;
        }
        if (wetBottom) {
          if (ny > 0.52) {
            // 濡れて暗くなる
            const wetF = Math.min(1, (ny - 0.52) * 3.5);
            r *= (1 - wetF * 0.42);
            g *= (1 - wetF * 0.38);
            b *= (1 - wetF * 0.35);
          }
          if (ny > 0.68 && ny < 0.90) {
            // 藻とフジツボの帯
            const algaeNoise = Math.sin(x * 0.09) * Math.cos(y * 0.14) + rnd() * 0.6;
            if (algaeNoise > 0.25) {
              r = 46 + rnd() * 20;
              g = 72 + rnd() * 24;
              b = 38 + rnd() * 14;
              hData[idx] += 35;
            }
          }
        }
        d[p] = Math.max(0, Math.min(255, Math.round(r)));
        d[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
        d[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }
    }
    ctx.putImageData(img, 0, 0);

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;

    const normalMap = heightToNormalTexture(hData, size, size, 2.4);
    const roughnessMap = q === 'high' ? makeGrayTexture(rData, size, size) : null;

    const res = { map: map, normalMap: normalMap, roughnessMap: roughnessMap };
    texCache[key] = res;
    return res;
  }

  function getWaterNormalTexture(quality) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'water_n_' + q;
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 512 : 256;
    const hData = new Float32Array(size * size);
    const tau = Math.PI * 2;
    for (let y = 0; y < size; y++) {
      const v = (y / size) * tau;
      for (let x = 0; x < size; x++) {
        const u = (x / size) * tau;
        const w1 = Math.sin(u * 3 + v * 2) * 0.35;
        const w2 = Math.cos(u * 7 - v * 5) * 0.22;
        const w3 = Math.sin(u * 13 + v * 11) * 0.12;
        const w4 = Math.cos(u * 23 - v * 19) * 0.06;
        hData[y * size + x] = 128 + (w1 + w2 + w3 + w4) * 110;
      }
    }
    const tex = heightToNormalTexture(hData, size, size, 2.5, 4, 3);
    texCache[key] = tex;
    return tex;
  }

  function getFabricNormalTexture(quality) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'fabric_n_' + q;
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 256 : 128;
    const hData = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const weave = ((x % 4 < 2) ^ (y % 4 < 2)) ? 170 : 100;
        const wrinkle = Math.sin(x * 0.08 + y * 0.05) * 18;
        hData[y * size + x] = weave + wrinkle;
      }
    }
    const tex = heightToNormalTexture(hData, size, size, 1.4, 8, 6);
    texCache[key] = tex;
    return tex;
  }

  function getWashiTextures(quality) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'washi_' + q;
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 256 : 128;
    const rnd = mulberry32(404);
    const hData = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) hData[i] = 120 + rnd() * 35;

    // 和紙の繊維線
    for (let f = 0; f < 160; f++) {
      let fx = rnd() * size;
      let fy = rnd() * size;
      const ang = rnd() * Math.PI * 2;
      const len = 8 + rnd() * 20;
      for (let t = 0; t < len; t++) {
        const px = (Math.floor(fx + Math.cos(ang) * t) + size) % size;
        const py = (Math.floor(fy + Math.sin(ang) * t) + size) % size;
        hData[py * size + px] = 200;
      }
    }

    const normalMap = heightToNormalTexture(hData, size, size, 1.5, 2, 2);
    texCache[key] = { normalMap: normalMap };
    return texCache[key];
  }

  function getPaintedSurfaceTextures(quality, baseHex, weathered) {
    const q = quality === 'low' ? 'low' : 'high';
    const key = 'paint_' + q + '_' + baseHex + '_' + (weathered ? 'w' : 'c');
    if (texCache[key]) return texCache[key];

    const size = q === 'high' ? 512 : 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rnd = mulberry32(505 + baseHex.length);

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    const hData = new Float32Array(size * size);
    const rData = new Uint8Array(size * size);
    for (let i = 0; i < size * size; i++) {
      hData[i] = 150 + (rnd() - 0.5) * 14;
      rData[i] = weathered ? 140 : 95;
    }

    if (weathered) {
      // 潮風汚れ・水垢・錆汁
      for (let s = 0; s < 55; s++) {
        const sx = rnd() * size;
        const sy = rnd() * size;
        const sw = 2 + rnd() * 10;
        const sh = 20 + rnd() * (size * 0.35);
        ctx.fillStyle = rnd() > 0.35 ? 'rgba(90, 78, 62, 0.16)' : 'rgba(130, 56, 26, 0.24)';
        ctx.fillRect(sx, sy, sw, sh);
      }
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;

    const normalMap = heightToNormalTexture(hData, size, size, 1.2);
    const roughnessMap = q === 'high' ? makeGrayTexture(rData, size, size) : null;

    const res = { map: map, normalMap: normalMap, roughnessMap: roughnessMap };
    texCache[key] = res;
    return res;
  }

  /**
   * 使い回し可能なマテリアル生成ヘルパー
   */
  function createWoodMaterial(quality, tintHex, wet) {
    const tex = getWoodTextures(quality, tintHex, wet);
    return new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: tex.roughnessMap,
      roughness: wet ? 0.38 : 0.82,
      metalness: 0.04,
      envMap: getHarborEnvMap(),
      envMapIntensity: wet ? 0.9 : 0.35
    });
  }

  function createRustMaterial(quality) {
    const tex = getRustTextures(quality);
    return new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.roughnessMap,
      metalnessMap: tex.metalnessMap,
      roughness: 0.72,
      metalness: 0.65,
      envMap: getHarborEnvMap(),
      envMapIntensity: 0.85
    });
  }

  function createPaintedMaterial(quality, hex, weathered, roughness) {
    const tex = getPaintedSurfaceTextures(quality, hex, weathered);
    return new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: tex.roughnessMap,
      roughness: roughness !== undefined ? roughness : 0.55,
      metalness: 0.12,
      envMap: getHarborEnvMap(),
      envMapIntensity: 0.55
    });
  }

  function createConcreteMaterial(quality, wetBottom) {
    const tex = getConcreteTextures(quality, wetBottom);
    return new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      envMap: getHarborEnvMap(),
      envMapIntensity: wetBottom ? 0.65 : 0.25
    });
  }

  global.HarborPBRV2 = {
    makeCanvas: makeCanvas,
    mulberry32: mulberry32,
    heightToNormalTexture: heightToNormalTexture,
    createRoundedBox: createRoundedBox,
    createChamferedCylinder: createChamferedCylinder,
    getHarborEnvMap: getHarborEnvMap,
    getWoodTextures: getWoodTextures,
    getRustTextures: getRustTextures,
    getConcreteTextures: getConcreteTextures,
    getWaterNormalTexture: getWaterNormalTexture,
    getFabricNormalTexture: getFabricNormalTexture,
    getWashiTextures: getWashiTextures,
    getPaintedSurfaceTextures: getPaintedSurfaceTextures,
    createWoodMaterial: createWoodMaterial,
    createRustMaterial: createRustMaterial,
    createPaintedMaterial: createPaintedMaterial,
    createConcreteMaterial: createConcreteMaterial
  };
})(typeof window !== 'undefined' ? window : globalThis);
