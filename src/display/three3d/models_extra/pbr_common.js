/**
 * 沼津港 3Dリアル造形 v3 共通PBRマテリアル・実写テクスチャローダ・ジオメトリ基盤
 * - CC0 実写PBRテクスチャ（Poly Haven: wood, rust, painted, concrete, fabric, plaster, env_dawn）を使用
 * - quality: 'high' (1K) | 'low' (512px, 追加マップ省略) を切り替え
 * - DataURLバンドル経由で file:// でも CORS/Tainted エラーなくオフライン動作
 */
(function (global) {
  'use strict';

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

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

  const loadedTexCache = {};

  function getDataUrl(key, quality) {
    const p1k = global.HarborPhotoTextures1K;
    const p512 = global.HarborPhotoTextures512;
    if (quality === 'high' && p1k && p1k[key]) return p1k[key];
    if (p512 && p512[key]) return p512[key];
    if (p1k && p1k[key]) return p1k[key];
    return null;
  }

  function loadPhotoTexture(key, quality, isColor, repX, repY) {
    const q = quality === 'low' ? 'low' : 'high';
    const cacheKey = key + '_' + q + '_' + (repX || 1) + '_' + (repY || 1);
    if (loadedTexCache[cacheKey]) return loadedTexCache[cacheKey];

    // 1x1 プレースホルダーから即時生成し、DataURL Image 読み込み完了で自動更新
    const fallbackCanvas = makeCanvas(4, 4);
    const fctx = fallbackCanvas.getContext('2d');
    fctx.fillStyle = isColor ? '#888888' : '#8080ff';
    fctx.fillRect(0, 0, 4, 4);

    const tex = new THREE.CanvasTexture(fallbackCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX || 1, repY || 1);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = q === 'high' ? 8 : 2;

    const dataUrl = getDataUrl(key, q);
    if (dataUrl) {
      const img = new Image();
      img.onload = function () {
        tex.image = img;
        tex.needsUpdate = true;
      };
      img.src = dataUrl;
    }

    loadedTexCache[cacheKey] = tex;
    return tex;
  }

  let cachedEnvHigh = null;
  let cachedEnvLow = null;
  function getHarborEnvMap(quality) {
    const q = quality === 'low' ? 'low' : 'high';
    if (q === 'high' && cachedEnvHigh) return cachedEnvHigh;
    if (q === 'low' && cachedEnvLow) return cachedEnvLow;

    const dataUrl = getDataUrl('env_dawn', q);
    if (dataUrl) {
      const c = makeCanvas(4, 2);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0e2240';
      ctx.fillRect(0, 0, 4, 2);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const img = new Image();
      img.onload = function () {
        tex.image = img;
        tex.needsUpdate = true;
      };
      img.src = dataUrl;
      if (q === 'high') cachedEnvHigh = tex;
      else cachedEnvLow = tex;
      return tex;
    }

    // フォールバック環境マップ
    const w = 256, h = 128, c = makeCanvas(w, h), ctx = c.getContext('2d');
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#09172e');
    sg.addColorStop(0.48, '#2b4162');
    sg.addColorStop(0.52, '#081428');
    sg.addColorStop(1, '#040b18');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 実写PBRテクスチャセットを取得する
   * @param {'wood'|'rust'|'painted'|'concrete'|'fabric'|'plaster'} alias
   * @param {'high'|'low'} quality
   * @param {number} [repX=1]
   * @param {number} [repY=1]
   */
  function getPhotoSet(alias, quality, repX, repY) {
    const q = quality === 'low' ? 'low' : 'high';
    return {
      map: loadPhotoTexture(alias + '_diff', q, true, repX, repY),
      normalMap: loadPhotoTexture(alias + '_nor', q, false, repX, repY),
      roughnessMap: q === 'high' ? loadPhotoTexture(alias + '_rough', q, false, repX, repY) : null
    };
  }

  function createWoodMaterial(quality, tintHex, wet, repX, repY) {
    const tx = getPhotoSet('wood', quality, repX || 1, repY || 1);
    return new THREE.MeshStandardMaterial({
      map: tx.map,
      normalMap: tx.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tx.roughnessMap,
      color: new THREE.Color(tintHex || (wet ? 0x9b8063 : 0xdccab2)),
      roughness: wet ? 0.35 : 0.80,
      metalness: 0.04,
      envMap: getHarborEnvMap(quality),
      envMapIntensity: wet ? 0.95 : 0.35
    });
  }

  function createRustMaterial(quality, repX, repY) {
    const tx = getPhotoSet('rust', quality, repX || 1, repY || 1);
    return new THREE.MeshStandardMaterial({
      map: tx.map,
      normalMap: tx.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tx.roughnessMap,
      roughness: 0.72,
      metalness: 0.65,
      envMap: getHarborEnvMap(quality),
      envMapIntensity: 0.90
    });
  }

  function createPaintedMaterial(quality, hex, weathered, roughness, repX, repY) {
    const alias = weathered ? 'painted' : 'plaster';
    const tx = getPhotoSet(alias, quality, repX || 1, repY || 1);
    return new THREE.MeshStandardMaterial({
      map: tx.map,
      normalMap: tx.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tx.roughnessMap,
      color: new THREE.Color(hex || '#ffffff'),
      roughness: roughness !== undefined ? roughness : 0.58,
      metalness: weathered ? 0.22 : 0.06,
      envMap: getHarborEnvMap(quality),
      envMapIntensity: 0.60
    });
  }

  function createConcreteMaterial(quality, wetBottom, repX, repY) {
    const tx = getPhotoSet('concrete', quality, repX || 2, repY || 1);
    return new THREE.MeshStandardMaterial({
      map: tx.map,
      normalMap: tx.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tx.roughnessMap,
      color: new THREE.Color(wetBottom ? 0x8b9094 : 0xbec2c6),
      roughness: wetBottom ? 0.48 : 0.90,
      metalness: 0.04,
      envMap: getHarborEnvMap(quality),
      envMapIntensity: wetBottom ? 0.75 : 0.28
    });
  }

  function createPlasterMaterial(quality, tintHex, repX, repY) {
    const tx = getPhotoSet('plaster', quality, repX || 2, repY || 2);
    return new THREE.MeshStandardMaterial({
      map: tx.map,
      normalMap: tx.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tx.roughnessMap,
      color: new THREE.Color(tintHex || 0xeae2d0),
      roughness: 0.88,
      metalness: 0.02,
      envMap: getHarborEnvMap(quality),
      envMapIntensity: 0.30
    });
  }

  function getWaterNormalTexture(quality) {
    // 海面法線はコンクリート/漆喰の微細凹凸＋プロシージャル合成ではなく専用タイリング波紋
    const q = quality === 'low' ? 'low' : 'high';
    const sz = q === 'high' ? 256 : 128;
    const c = makeCanvas(sz, sz);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(sz, sz);
    const dst = img.data;
    const tau = Math.PI * 2;
    for (let y = 0; y < sz; y++) {
      const v = (y / sz) * tau;
      for (let x = 0; x < sz; x++) {
        const u = (x / sz) * tau;
        const dx = Math.cos(u * 3 + v * 2) * 0.4 + Math.sin(u * 7 - v * 5) * 0.25;
        const dy = Math.cos(u * 3 + v * 2) * 0.3 - Math.sin(u * 7 - v * 5) * 0.25;
        let nx = -dx * 0.8, ny = -dy * 0.8, nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        const idx = (y * sz + x) * 4;
        dst[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 4);
    tex.needsUpdate = true;
    return tex;
  }

  function getFabricNormalTexture(quality) {
    return getPhotoSet('fabric', quality, 3, 2).normalMap;
  }

  function getWashiTextures(quality) {
    const tx = getPhotoSet('fabric', quality, 2, 2);
    return { map: tx.map, normalMap: tx.normalMap };
  }

  global.HarborPBR = {
    makeCanvas: makeCanvas,
    createRoundedBox: createRoundedBox,
    createChamferedCylinder: createChamferedCylinder,
    getHarborEnvMap: getHarborEnvMap,
    getPhotoSet: getPhotoSet,
    getWaterNormalTexture: getWaterNormalTexture,
    getFabricNormalTexture: getFabricNormalTexture,
    getWashiTextures: getWashiTextures,
    createWoodMaterial: createWoodMaterial,
    createRustMaterial: createRustMaterial,
    createPaintedMaterial: createPaintedMaterial,
    createConcreteMaterial: createConcreteMaterial,
    createPlasterMaterial: createPlasterMaterial
  };
})(typeof window !== 'undefined' ? window : globalThis);
