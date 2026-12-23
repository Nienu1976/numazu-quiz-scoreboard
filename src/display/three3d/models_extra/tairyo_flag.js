/**
 * 1. 大漁旗 v2（リアル路線：綿布PBR・染めのにじみ・竹竿・真鍮擬宝珠）
 * - 既存の関数名・引数・userData(setText, setWave)を維持しつつ quality: 'high'|'low' を追加。
 * - HarborPBR が未定義の場合はここで初期化する（index.ts 無変更で本番動作させるため）。
 */
import { drawName } from '../../name';
(function (global) {
  'use strict';

  // --- HarborPBR 最小ブートストラップ（pbr_common.js 未読込時の自動初期化） ---
  if (!global.HarborPBR) {
    // pbr_common.js と同等の簡易共有基盤を構築
    const makeCanvas = function (w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    };
    const mulberry32 = function (seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const heightToNormalTexture = function (heightData, w, h, strength, rx, ry) {
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const dst = img.data;
      const str = strength || 2.0;
      for (let y = 0; y < h; y++) {
        const ym = (y - 1 + h) % h, yp = (y + 1) % h;
        for (let x = 0; x < w; x++) {
          const xm = (x - 1 + w) % w, xp = (x + 1) % w;
          const dx = (heightData[y * w + xp] - heightData[y * w + xm]) / 255.0;
          const dy = (heightData[yp * w + x] - heightData[ym * w + x]) / 255.0;
          let nx = -dx * str, ny = -dy * str, nz = 1.0;
          const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
          const idx = (y * w + x) * 4;
          dst[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
          dst[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
          dst[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
          dst[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
      if (rx || ry) tex.repeat.set(rx || 1, ry || 1);
      tex.needsUpdate = true;
      return tex;
    };
    let cachedEnv = null;
    const getHarborEnvMap = function () {
      if (cachedEnv) return cachedEnv;
      const w = 512, h = 256, c = makeCanvas(w, h), ctx = c.getContext('2d');
      const sg = ctx.createLinearGradient(0, 0, 0, h);
      sg.addColorStop(0, '#09172e'); sg.addColorStop(0.42, '#132d54');
      sg.addColorStop(0.5, '#2b4162'); sg.addColorStop(0.52, '#081428'); sg.addColorStop(1, '#040b18');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
      const og = ctx.createRadialGradient(w * 0.22, h * 0.47, 4, w * 0.22, h * 0.47, w * 0.22);
      og.addColorStop(0, 'rgba(255,168,92,0.9)'); og.addColorStop(1, 'rgba(217,107,39,0)');
      ctx.fillStyle = og; ctx.fillRect(0, 0, w, h);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedEnv = tex;
      return tex;
    };
    const createRoundedBox = function (w, h, d, radius, segments) {
      const r = Math.min(radius || 0.04, w * 0.25, h * 0.25, d * 0.25);
      const seg = segments || 2;
      const hw = w / 2 - r, hh = h / 2 - r;
      const s = new THREE.Shape();
      s.moveTo(-hw, -hh - r); s.lineTo(hw, -hh - r); s.quadraticCurveTo(hw + r, -hh - r, hw + r, -hh);
      s.lineTo(hw + r, hh); s.quadraticCurveTo(hw + r, hh + r, hw, hh + r);
      s.lineTo(-hw, hh + r); s.quadraticCurveTo(-hw - r, hh + r, -hw - r, hh);
      s.lineTo(-hw - r, -hh); s.quadraticCurveTo(-hw - r, -hh - r, -hw, -hh - r);
      const depth = Math.max(0.002, d - r * 2);
      const geo = new THREE.ExtrudeGeometry(s, { depth: depth, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: seg, curveSegments: Math.max(2, seg) });
      geo.translate(0, 0, -depth / 2); geo.computeVertexNormals();
      return geo;
    };
    const createChamferedCylinder = function (rt, rb, h, radialSegs, bevel) {
      const b = Math.min(bevel || 0.03, h * 0.2, rt * 0.3, rb * 0.3);
      const hh = h / 2;
      const pts = [new THREE.Vector2(0, -hh), new THREE.Vector2(Math.max(0.001, rb - b), -hh), new THREE.Vector2(rb, -hh + b), new THREE.Vector2(rt, hh - b), new THREE.Vector2(Math.max(0.001, rt - b), hh), new THREE.Vector2(0, hh)];
      const geo = new THREE.LatheGeometry(pts, radialSegs || 24);
      geo.computeVertexNormals();
      return geo;
    };
    const texCache = {};
    const getWoodTextures = function (q, tint, wet) {
      const k = 'w_' + q + '_' + (tint || '') + '_' + (wet ? 1 : 0);
      if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 256 : 512, c = makeCanvas(sz, sz), ctx = c.getContext('2d'), rnd = mulberry32(101);
      ctx.fillStyle = tint || '#b69062'; ctx.fillRect(0, 0, sz, sz);
      const hd = new Float32Array(sz * sz), img = ctx.getImageData(0, 0, sz, sz), d = img.data, ph = sz / 6;
      for (let y = 0; y < sz; y++) {
        const seam = (y % ph) < 2 || (y % ph) > ph - 2;
        const off = Math.floor(y / ph) * 37.3;
        for (let x = 0; x < sz; x++) {
          const i = y * sz + x, g = Math.sin(y * 0.38 + Math.sin(x * 0.03 + off) * 6 + off) * 0.5 + 0.5;
          hd[i] = seam ? 20 : (g * 0.65 + rnd() * 0.2) * 200;
          const f = (hd[i] / 255 - 0.5) * 0.35, wm = wet ? 0.68 : 1;
          d[i * 4] = Math.max(0, Math.min(255, Math.round(d[i * 4] * (1 + f) * wm)));
          d[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(d[i * 4 + 1] * (1 + f) * wm)));
          d[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(d[i * 4 + 2] * (1 + f) * wm)));
        }
      }
      ctx.putImageData(img, 0, 0);
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
      const res = { map: map, normalMap: heightToNormalTexture(hd, sz, sz, 2.2), roughnessMap: null };
      texCache[k] = res; return res;
    };
    const getRustTextures = function (q) {
      const k = 'r_' + q; if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 256 : 512, c = makeCanvas(sz, sz), ctx = c.getContext('2d'), rnd = mulberry32(202);
      ctx.fillStyle = '#2b323b'; ctx.fillRect(0, 0, sz, sz);
      const hd = new Float32Array(sz * sz); for (let i = 0; i < sz * sz; i++) hd[i] = 160 + rnd() * 25;
      for (let s = 0; s < 60; s++) {
        const sx = Math.floor(rnd() * sz), sy = Math.floor(rnd() * sz), sw = 4 + rnd() * 14, sh = 20 + rnd() * (sz * 0.4);
        ctx.fillStyle = rnd() > 0.4 ? 'rgba(138,58,26,0.72)' : 'rgba(92,36,16,0.65)'; ctx.fillRect(sx, sy, sw, sh);
      }
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
      const res = { map: map, normalMap: heightToNormalTexture(hd, sz, sz, 2.5), roughnessMap: null, metalnessMap: null };
      texCache[k] = res; return res;
    };
    const getConcreteTextures = function (q, wb) {
      const k = 'c_' + q + '_' + (wb ? 1 : 0); if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 256 : 512, c = makeCanvas(sz, sz), ctx = c.getContext('2d'), rnd = mulberry32(303);
      ctx.fillStyle = '#8b9198'; ctx.fillRect(0, 0, sz, sz);
      const hd = new Float32Array(sz * sz), img = ctx.getImageData(0, 0, sz, sz), d = img.data;
      for (let y = 0; y < sz; y++) {
        const ny = y / sz;
        for (let x = 0; x < sz; x++) {
          const i = y * sz + x, p = i * 4, n = (rnd() - 0.5) * 32;
          hd[i] = 140 + n;
          let r = 148 + n * 0.4, g = 152 + n * 0.4, b = 156 + n * 0.4;
          if (wb && ny > 0.55) { const wf = Math.min(1, (ny - 0.55) * 3); r *= 1 - wf * 0.4; g *= 1 - wf * 0.36; b *= 1 - wf * 0.32; }
          if (wb && ny > 0.7 && ny < 0.9 && Math.sin(x * 0.1) + rnd() * 0.5 > 0.3) { r = 48; g = 74; b = 38; }
          d[p] = r; d[p + 1] = g; d[p + 2] = b;
        }
      }
      ctx.putImageData(img, 0, 0);
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
      const res = { map: map, normalMap: heightToNormalTexture(hd, sz, sz, 2.3), roughnessMap: null };
      texCache[k] = res; return res;
    };
    const getWaterNormalTexture = function (q) {
      const k = 'wn_' + q; if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 256 : 512, hd = new Float32Array(sz * sz), tau = Math.PI * 2;
      for (let y = 0; y < sz; y++) {
        const v = (y / sz) * tau;
        for (let x = 0; x < sz; x++) {
          const u = (x / sz) * tau;
          hd[y * sz + x] = 128 + (Math.sin(u * 3 + v * 2) * 0.35 + Math.cos(u * 7 - v * 5) * 0.22 + Math.sin(u * 13 + v * 11) * 0.12) * 110;
        }
      }
      texCache[k] = heightToNormalTexture(hd, sz, sz, 2.4, 4, 3);
      return texCache[k];
    };
    const getFabricNormalTexture = function (q) {
      const k = 'fn_' + q; if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 128 : 256, hd = new Float32Array(sz * sz);
      for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) hd[y * sz + x] = ((x % 4 < 2) ^ (y % 4 < 2)) ? 170 : 100;
      texCache[k] = heightToNormalTexture(hd, sz, sz, 1.4, 8, 6);
      return texCache[k];
    };
    const getWashiTextures = function (q) {
      return { normalMap: getFabricNormalTexture(q) };
    };
    const getPaintedSurfaceTextures = function (q, hex, weathered) {
      const k = 'ps_' + q + '_' + hex + '_' + (weathered ? 1 : 0); if (texCache[k]) return texCache[k];
      const sz = q === 'low' ? 256 : 512, c = makeCanvas(sz, sz), ctx = c.getContext('2d'), rnd = mulberry32(505);
      ctx.fillStyle = hex; ctx.fillRect(0, 0, sz, sz);
      if (weathered) {
        for (let s = 0; s < 40; s++) {
          ctx.fillStyle = rnd() > 0.4 ? 'rgba(90,78,62,0.16)' : 'rgba(130,56,26,0.22)';
          ctx.fillRect(rnd() * sz, rnd() * sz, 2 + rnd() * 8, 16 + rnd() * (sz * 0.3));
        }
      }
      const hd = new Float32Array(sz * sz); for (let i = 0; i < sz * sz; i++) hd[i] = 150 + (rnd() - 0.5) * 12;
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
      texCache[k] = { map: map, normalMap: heightToNormalTexture(hd, sz, sz, 1.1), roughnessMap: null };
      return texCache[k];
    };
    global.HarborPBR = {
      makeCanvas: makeCanvas, mulberry32: mulberry32, heightToNormalTexture: heightToNormalTexture,
      createRoundedBox: createRoundedBox, createChamferedCylinder: createChamferedCylinder,
      getHarborEnvMap: getHarborEnvMap, getWoodTextures: getWoodTextures, getRustTextures: getRustTextures,
      getConcreteTextures: getConcreteTextures, getWaterNormalTexture: getWaterNormalTexture,
      getFabricNormalTexture: getFabricNormalTexture, getWashiTextures: getWashiTextures,
      getPaintedSurfaceTextures: getPaintedSurfaceTextures,
      createWoodMaterial: function (q, t, w) { const tx = getWoodTextures(q, t, w); return new THREE.MeshStandardMaterial({ map: tx.map, normalMap: tx.normalMap, roughness: w ? 0.38 : 0.82, metalness: 0.04, envMap: getHarborEnvMap(), envMapIntensity: w ? 0.85 : 0.3 }); },
      createRustMaterial: function (q) { const tx = getRustTextures(q); return new THREE.MeshStandardMaterial({ map: tx.map, normalMap: tx.normalMap, roughness: 0.72, metalness: 0.65, envMap: getHarborEnvMap(), envMapIntensity: 0.85 }); },
      createPaintedMaterial: function (q, hex, w, r) { const tx = getPaintedSurfaceTextures(q, hex, w); return new THREE.MeshStandardMaterial({ map: tx.map, normalMap: tx.normalMap, roughness: r !== undefined ? r : 0.55, metalness: 0.12, envMap: getHarborEnvMap(), envMapIntensity: 0.55 }); },
      createConcreteMaterial: function (q, wb) { const tx = getConcreteTextures(q, wb); return new THREE.MeshStandardMaterial({ map: tx.map, normalMap: tx.normalMap, roughness: 0.88, metalness: 0.02, envMap: getHarborEnvMap(), envMapIntensity: wb ? 0.65 : 0.25 }); }
    };
  }

  function drawFlagCanvas(canvas, name, subtitle) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // 藍の地（綿布らしい深み・わずかな染めムラ）
    ctx.fillStyle = '#0e2240';
    ctx.fillRect(0, 0, w, h);

    // 放射状の赤白斜め帯（染め抜き風：境界にわずかなにじみ効果）
    const cx = 0;
    const cy = h * 0.5;
    const rays = [
      { a0: -0.58, a1: -0.40, color: '#c81432' },
      { a0: -0.40, a1: -0.26, color: '#f4efe2' },
      { a0: -0.26, a1: -0.10, color: '#c81432' },
      { a0: 0.10, a1: 0.26, color: '#c81432' },
      { a0: 0.26, a1: 0.40, color: '#f4efe2' },
      { a0: 0.40, a1: 0.58, color: '#c81432' }
    ];
    const len = w * 1.5;
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(r.a0) * len, cy + Math.sin(r.a0) * len);
      ctx.lineTo(cx + Math.cos(r.a1) * len, cy + Math.sin(r.a1) * len);
      ctx.closePath();
      ctx.fill();
    }

    // 上下の波ギザギザ文様
    const teeth = 16;
    const step = w / teeth;
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 0; i <= teeth; i++) ctx.lineTo(i * step, i % 2 === 0 ? 28 : 8);
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= teeth; i++) ctx.lineTo(i * step, h - (i % 2 === 0 ? 28 : 8));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // 左端の竿側補強布＋右端のフリンジ
    ctx.fillStyle = '#c81432';
    ctx.fillRect(0, 0, 34, h);
    ctx.fillStyle = '#ffbe0b';
    ctx.fillRect(w - 22, 0, 22, h);

    // 綿の織りムラ・染めにじみオーバーレイ
    ctx.fillStyle = 'rgba(20, 16, 12, 0.06)';
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 2);
    }

    // 中央の生成り文字枠（明るく読みやすく）
    const boxX = Math.round(w * 0.19);
    const boxY = Math.round(h * 0.18);
    const boxW = Math.round(w * 0.66);
    const boxH = Math.round(h * 0.64);

    ctx.fillStyle = 'rgba(10, 14, 22, 0.45)';
    ctx.fillRect(boxX + 10, boxY + 10, boxW, boxH);

    ctx.fillStyle = '#f5efe0';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    ctx.strokeStyle = '#c81432';
    ctx.lineWidth = Math.round(w * 0.015);
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = Math.round(w * 0.005);
    ctx.strokeRect(boxX + 16, boxY + 16, boxW - 32, boxH - 32);

    // 名前文字
    const mainText = name || '優勝者名';
    const maxTextW = boxW - 64;
    ctx.fillStyle = '#101010';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textY = subtitle ? boxY + boxH * 0.43 : boxY + boxH * 0.5;
    // 2行名は改行区切りで届く。全角4文字までは基準の大きさのまま
    drawName(ctx, mainText, {
      x: boxX + boxW * 0.5, maxW: maxTextW,
      font: (s) => `400 ${s}px "Dela Gothic One", sans-serif`,
      one: { size: Math.round(w * 0.13), y: textY },
      // 2行は下が看板に隠れるので上に寄せる
      two: { size: Math.round(w * 0.1), y: [boxY + boxH * 0.19, boxY + boxH * 0.43] }
    });

    if (subtitle) {
      let subSize = Math.round(w * 0.058);
      ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      while (ctx.measureText(subtitle).width > maxTextW && subSize > 14) {
        subSize -= 2;
        ctx.font = `700 ${subSize}px "BIZ UDPGothic", sans-serif`;
      }
      ctx.fillStyle = '#c81432';
      ctx.fillText(subtitle, boxX + boxW * 0.5, boxY + boxH * 0.74);
    }
  }

  /**
   * 大漁旗モデルを生成する
   * @param {Object} [options]
   * @param {string} [options.name='優勝者名']
   * @param {string} [options.subtitle='第50期']
   * @param {number} [options.width=3.6]
   * @param {number} [options.height=2.4]
   * @param {number} [options.wavePhase=0.4]
   * @param {'high'|'low'} [options.quality='high']
   * @param {THREE.Texture} [options.toonMap] 互換用（無視）
   * @returns {THREE.Group}
   */
  function createTairyoFlag(options) {
    const opts = options || {};
    const quality = opts.quality === 'low' ? 'low' : 'high';
    const P = global.HarborPBR;
    const width = opts.width || 3.6;
    const height = opts.height || 2.4;
    const wavePhase = opts.wavePhase !== undefined ? opts.wavePhase : 0.4;

    const group = new THREE.Group();
    group.name = 'TairyoFlag';

    // 竹竿（滑らかな木目＋竹節リング）
    const poleX = -width / 2 - 0.07;
    const poleHeight = height + 1.15;
    const poleMat = P.createWoodMaterial(quality, '#9e7c4c', false);
    const poleGeo = P.createChamferedCylinder(0.052, 0.072, poleHeight, quality === 'high' ? 18 : 10, 0.015);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(poleX, -0.35, 0);
    pole.castShadow = true;
    group.add(pole);

    // 竹の節リング（4箇所）
    const nodeGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.04, 12);
    for (let i = 0; i < 4; i++) {
      const node = new THREE.Mesh(nodeGeo, poleMat);
      node.position.set(poleX, -0.35 - poleHeight * 0.32 + i * (poleHeight * 0.22), 0);
      group.add(node);
    }

    // 竿先の真鍮擬宝珠（LatheGeometry で滑らかな壺型）
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a83e,
      metalness: 0.85,
      roughness: 0.24,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 1.0
    });
    const giboshiPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.075, 0),
      new THREE.Vector2(0.09, 0.05),
      new THREE.Vector2(0.05, 0.11),
      new THREE.Vector2(0.095, 0.17),
      new THREE.Vector2(0.06, 0.24),
      new THREE.Vector2(0.01, 0.30),
      new THREE.Vector2(0, 0.31)
    ];
    const finialGeo = new THREE.LatheGeometry(giboshiPts, quality === 'high' ? 18 : 10);
    const finial = new THREE.Mesh(finialGeo, brassMat);
    finial.position.set(poleX, -0.35 + poleHeight / 2 - 0.02, 0);
    finial.castShadow = true;
    group.add(finial);

    // 横棒＋旗結び紐
    const barGeo = P.createChamferedCylinder(0.028, 0.032, width + 0.16, 12, 0.01);
    barGeo.rotateZ(Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, poleMat);
    bar.position.set(0, height / 2 + 0.06, 0);
    group.add(bar);

    const tieMat = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.9 });
    const tieGeo = new THREE.TorusGeometry(0.045, 0.012, 6, 12);
    for (let t = 0; t < 5; t++) {
      const tie = new THREE.Mesh(tieGeo, tieMat);
      tie.position.set(-width * 0.44 + t * (width * 0.22), height / 2 + 0.04, 0);
      tie.rotation.y = Math.PI / 2;
      group.add(tie);
    }

    // 綿布テクスチャ（high: 1024px, low: 512px）
    const canvas = document.createElement('canvas');
    canvas.width = quality === 'high' ? 1024 : 512;
    canvas.height = quality === 'high' ? 680 : 340;
    drawFlagCanvas(canvas, opts.name || '優勝者名', opts.subtitle !== undefined ? opts.subtitle : '第50期');

    const flagTex = new THREE.CanvasTexture(canvas);
    flagTex.colorSpace = THREE.SRGBColorSpace;
    flagTex.anisotropy = quality === 'high' ? 8 : 2;
    flagTex.needsUpdate = true;

    const segX = quality === 'high' ? 28 : 14;
    const segY = quality === 'high' ? 18 : 9;
    const clothGeo = new THREE.PlaneGeometry(width, height, segX, segY);
    const posAttr = clothGeo.attributes.position;
    const basePositions = new Float32Array(posAttr.array.length);
    basePositions.set(posAttr.array);

    const fabricNormal = P.getFabricNormalTexture(quality);
    const clothMat = new THREE.MeshPhysicalMaterial({
      map: flagTex,
      normalMap: fabricNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.86,
      metalness: 0.0,
      sheen: quality === 'high' ? 0.65 : 0.0,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(0xfff0d4),
      transmission: quality === 'high' ? 0.08 : 0.0,
      thickness: 0.05,
      envMap: P.getHarborEnvMap(),
      envMapIntensity: 0.22,
      side: THREE.DoubleSide
    });

    const flagMesh = new THREE.Mesh(clothGeo, clothMat);
    flagMesh.castShadow = quality === 'high';
    flagMesh.receiveShadow = true;
    group.add(flagMesh);

    function applyWave(phase) {
      const arr = posAttr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = basePositions[i];
        const by = basePositions[i + 1];
        const t = Math.max(0, (bx + width / 2) / width);
        const ny = (by / height);
        // 裾ほど大きく、自然な布のたわみとしわ
        const zWave = Math.sin(t * 4.8 - phase) * 0.24 * Math.pow(t, 1.15)
          + Math.sin(t * 9.5 - phase * 1.4 + ny * 2.2) * 0.045 * t;
        const yWave = Math.sin(t * 3.2 - phase * 0.8) * 0.07 * t - Math.pow(t, 1.4) * 0.05;
        arr[i] = bx - Math.pow(t, 2) * 0.06;
        arr[i + 1] = by + yWave;
        arr[i + 2] = zWave;
      }
      posAttr.needsUpdate = true;
      clothGeo.computeVertexNormals();
    }

    // low 画質時は初期の自然なドレープで静止し、setWave を軽量化
    applyWave(wavePhase);

    function setWave(phase) {
      if (quality === 'low') return;
      applyWave(phase);
    }

    group.userData = {
      flagMesh: flagMesh,
      canvas: canvas,
      texture: flagTex,
      basePositions: basePositions,
      setWave: setWave,
      setText: function (newName, newSubtitle) {
        drawFlagCanvas(canvas, newName, newSubtitle);
        flagTex.needsUpdate = true;
      }
    };

    return group;
  }

  global.HarborModelsExtra = global.HarborModelsExtra || {};
  global.HarborModelsExtra.createTairyoFlag = createTairyoFlag;
})(typeof window !== 'undefined' ? window : globalThis);
