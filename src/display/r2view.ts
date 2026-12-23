// 2R 3D 表示。見た目・演出は docs/.../mock/2r_mock_3d.html が正。ルール計算はせず、受信状態だけで描く。
import './three-global';
import './three3d/textures.js';
import './three3d/models.js';
import * as THREE from 'three';
import { gsap as G } from 'gsap';
import { createChampion } from './champion';
import { nameHtml, nameLines } from './name';
import type { SfShow } from './sfShow';
import { clockTower, fishBoxShelf, harborEnvMap, pierWithPosts, rotatingLighthouse, setHarborQuality, tideGauge } from './three3d/models_extra';
import type { DisplayCourse, DisplayCue, DisplayPayload, DisplayRound, PlateKey } from '../shared/protocol';

type R2 = NonNullable<DisplayPayload['r2']>;

/* eslint-disable @typescript-eslint/no-explicit-any */
const HT = (window as any).HarborTextures;
const HM = (window as any).HarborModels;
const LOSE = 2;
/** 準決勝の札: タイムレース中は残り時間の板の下に1段、板を畳んだ後は大きく2段（席順は左上から） */
const SF_RACE = { y: -1.3, s: 0.85 }, SF_AFTER = { top: 1.12, bottom: -1.75, s: 1.18, gap: 2.35 };
/** 勝ち抜けを強調するときに持ち上げる高さ */
const SF_LIFT = 0.1;
/** 2段組の下段の高さ。リーチの外枠（脈打ちを含む）が画面下端で切れない位置 */
const LOWER_ROW_Y = -1.99;
const PLATE_C: Record<PlateKey, string> = { red: 'r', blue: 'b', yellow: 'y', green: 'g' };
const pad = (i: number) => String(i + 1).padStart(2, '0');

interface P { selector?: boolean; topRed?: boolean; champRank?: number; kind?: string; score: number; cc: number; w: number; rest: number; sd: boolean; sdDim: boolean; n: string; n2?: string; k: string; c: string; o: number; x: number; st: 'play' | 'win' | 'out'; rank: number; holder: boolean; /** SF の黒板（伏せ札・開けた得点） */ sf?: { mode: 'hidden' | 'open' | 'pass' | 'tie'; place: number }; /** SF の直前の判定 */ flash?: 'ok' | 'ng'; /** SF の勝ち抜け強調 */ lift?: boolean }

export interface R2View {
  /** cues が無ければ状態だけで即時反映（演出なし）。ある場合のみ、その演出を再生する */
  apply(r2: R2, cues?: DisplayCue[]): void;
  /** 3R-A / 3R-B / ExR2 / F とサドンデス（札が並ぶ画面）を3Dで表示 */
  applyRound(r: DisplayRound, cues?: DisplayCue[], sf?: SfShow): void;
  /** コース選択: 桟橋と係船杭（選ばれた人数ぶん点灯）。名前などの読み物は2D HUD */
  applyCourse(c: DisplayCourse, cues?: DisplayCue[]): void;
  resize(): void;
  setActive(on: boolean): void;
}

export function createR2View(stage: HTMLElement, canvas: HTMLCanvasElement, flash: HTMLElement, hud: { label: HTMLElement; left: HTMLElement; config?: (kind: string, questionNo: number) => void; onEndBand?: () => void }): R2View {
  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const lite = reducedMotion || /[?&]lite=1/.test(location.search); // 軽量: アニメ即時（確認用・動きを減らす設定）
  setHarborQuality(lite ? 'low' : 'high'); // 造形の画質を軽量モードに連動
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance' });
  renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = lite ? THREE.BasicShadowMap : THREE.PCFShadowMap; // 影は高画質のみ（PCFSoft は three で廃止）
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e2240);
  const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 60);
  camera.position.set(0, 0.14, 14.1); // 正面固定（design_system.md）
  camera.lookAt(0, 0.14, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 1.05));
  const dirLight = new THREE.DirectionalLight(0xf4f8ff, 1.15);
  dirLight.position.set(2.5, 6.0, 12.0);
  dirLight.castShadow = !lite;
  dirLight.shadow.mapSize.set(1024, 1024);
  Object.assign(dirLight.shadow.camera, { near: 1, far: 26, left: -8, right: 8, top: 5, bottom: -5 });
  scene.add(dirLight);
  // 夕方の終わり（design_system.md 3D質感方針）: 正面上方の作業灯（冷白）＋左奥の橙の残光（リム）＋藍の環境。札の文字面は作業灯で明るく保つ
  const rim = new THREE.DirectionalLight(0xff9a52, 0.55);
  rim.position.set(-7, 2.5, -4);
  scene.add(rim);
  const env = harborEnvMap();
  if (env) scene.environment = env;
  const fill = new THREE.DirectionalLight(0xeef6ff, 0.42);
  fill.position.set(-3.5, 2.0, 10.0);
  scene.add(fill);

  const shared = HM.createSharedAssets(Math.min(renderer.capabilities.getMaxAnisotropy(), 4));
  HM.createHarborStage(scene, shared.toonMap);

  let S: P[] = [];
  let rigs: any[] = [];
  let doneNow = false;
  let curKind = '2R';
  let timers: number[] = [];
  let active = false;
  let rafId: number | null = null;
  let last = performance.now();
  let fontsReady = false;

  const holderIdx = () => S.findIndex((p) => p.holder);
  const reachOf = (i: number) => {
    const p = S[i]!;
    return !p.kind && p.st === 'play' && (p.o >= 4 || (p.o >= 3 && p.holder));
  };

  function buildRigs(n: number, scale = 1) {
    rigs.forEach((r) => scene.remove(r.root));
    const perMax = curKind === 'SF' ? 7 : curKind === '3R-C' ? 10 : 6;
    const rows = Math.ceil(n / perMax);
    rigs = S.map((p, i) => {
      const rig = HM.createCardRig(shared, p, i, LOSE);
      const per = Math.min(perMax, Math.ceil(n / rows)); // 行ごとの枚数を均等に
      const row = Math.floor(i / per);
      const inRow = Math.min(per, n - row * per);
      const col = i % per;
      rig.root.position.set((col - (inRow - 1) / 2) * 1.98 * scale, rows === 1 ? (curKind === 'SF' ? -1.3 : curKind === '3R-C' ? -2.0 : -0.6) : row === 0 ? 0.85 : LOWER_ROW_Y, 0);
      rig.root.scale.setScalar(scale);
      if (curKind === '3R-A') {
        // 潮位標（7段）: 札の右の隙間に小さく置く。×で0へ落ちる
        const gauge = tideGauge();
        gauge.scale.setScalar(0.5); gauge.position.set(0.99, -0.7, 0.08);
        rig.motionGroup.add(gauge);
        rig.gauge = gauge; rig.gaugeLevel = -1;
      }
      scene.add(rig.root);
      return rig;
    });
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);

  function syncTex(i: number, front: boolean, tag: boolean) {
    const p = S[i]!, rig = rigs[i];
    const reach = reachOf(i);
    if (front) {
      const key = `${p.n}|${p.n2 ?? ''}|${p.k}|${p.c}|${p.holder}|${p.st === 'win'}|${reach}|${p.sd}|${p.selector ?? ''}|${p.topRed ?? ''}|${p.flash ?? ''}`;
      if (rig.lastFrontKey !== key) {
        HT.drawCardFront(rig.frontCanvas, p, i, p.holder, p.st === 'win', reach);
        rig.frontTex.needsUpdate = true;
        rig.lastFrontKey = key;
      }
    }
    if (tag) {
      const key = `${p.kind ?? ''}|${reach}|${p.champRank ?? 0}|${p.o}|${p.x}|${p.st}|${p.rank}|${p.score}|${p.cc}|${p.w}|${p.rest}|${p.sf?.mode ?? ''}|${p.sf?.place ?? ''}|${p.flash ?? ''}`;
      if (rig.lastTagKey !== key) {
        HT.drawScoreTag(rig.tagCanvas, { ...p, reach, c: p.cc, kind: p.kind === '2R' ? undefined : p.kind }, LOSE);
        rig.tagTex.needsUpdate = true;
        rig.lastTagKey = key;
      }
      if (rig.gauge && !rig.gaugeBusy && rig.gaugeLevel !== p.score) { rig.gauge.userData.setLevel(Math.max(0, Math.min(7, p.score))); rig.gaugeLevel = p.score; }
    }
  }

  function syncMast(i: number) {
    const p = S[i]!, rig = rigs[i];
    const reach = reachOf(i);
    // サドンデス中は対象外の札を暗くする
    for (const m of [rig.cardMesh.material[4], rig.cardMesh.material[5]]) m.color.setScalar(p.sdDim ? 0.35 : 1);
    rig.haloGroup.visible = p.holder;
    rig.reachHaloGroup.visible = reach || !!p.lift;
    rig.reachHaloGroup.scale.set(1, 1, 1);
    rig.mastGroup.visible = p.st === 'play' && !p.kind; // 回転灯は2Rの連答権のみ
    if (p.holder) {
      rig.domeMat.color.setHex(0xc9ffe0);
      rig.domeMat.emissive.setHex(0x3ee08f);
      rig.domeMat.emissiveIntensity = 1.4;
      rig.beamsGroup.visible = !lite;
    } else {
      rig.domeMat.color.setHex(0x33425a);
      rig.domeMat.emissive.setHex(0x000000);
      rig.domeMat.emissiveIntensity = 0;
      rig.beamsGroup.visible = false;
      rig.rotator.rotation.y = 0;
    }
  }

  function immediate(i: number) {
    const p = S[i]!, rig = rigs[i];
    G.killTweensOf([rig.motionGroup.position, rig.motionGroup.scale, rig.flipGroup.rotation, rig.tagPivot.rotation, rig.seaMesh.scale, rig.popMesh.position, rig.popMesh.scale]);
    rig.motionGroup.position.set(0, p.st === 'out' ? -0.18 : p.lift ? SF_LIFT : 0, restZ(i));
    rig.motionGroup.scale.set(1, 1, 1);
    rig.flipGroup.rotation.set(0, p.st === 'out' ? Math.PI : 0, 0);
    rig.tagPivot.rotation.set(0, 0, 0);
    rig.popMesh.visible = false;
    rig.seaMesh.visible = p.st === 'out';
    rig.seaMesh.scale.set(1, p.st === 'out' ? 1 : 0.001, 1);
    syncTex(i, true, true);
    syncMast(i);
  }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; G.globalTimeline.timeScale(1); }
  function renderAll() {
    clearTimers();
    G.killTweensOf(flash);
    G.killTweensOf(scene.position);
    G.set(flash, { clearProps: 'all' });
    scene.position.set(0, 0, 0);
    S.forEach((_, i) => immediate(i));
    flash.style.visibility = doneNow ? 'visible' : 'hidden';
    if (doneNow) { flash.textContent = `${hud.label.dataset.group ?? ''} 終了`; hud.onEndBand?.(); }
  }

  /* ---- 演出（mock と同一） ---- */
  const fast = () => lite || reducedMotion;
  function flipTag(i: number) {
    const rig = rigs[i];
    if (fast()) { syncTex(i, false, true); return; }
    G.timeline()
      .to(rig.tagPivot.rotation, { x: Math.PI / 2, duration: 0.13, ease: 'power1.in', onComplete: () => syncTex(i, false, true) })
      .fromTo(rig.tagPivot.rotation, { x: -Math.PI / 2 }, { x: 0, duration: 0.44, ease: 'back.out(2.8)' });
  }
  function hop(i: number) {
    if (fast()) return;
    const rig = rigs[i];
    G.timeline()
      .to(rig.motionGroup.position, { y: 0.24, z: 0.22, duration: 0.14, ease: 'power2.out' })
      .to(rig.motionGroup.position, { y: 0, z: 0, duration: 0.55, ease: 'bounce.out' });
  }
  function popBanner(i: number, text: string, mode: boolean | string) {
    const rig = rigs[i];
    const isRen = mode === true || mode === 'ren';
    const isReachPop = mode === 'reach';
    HT.drawPopup(rig.popCanvas, text, mode);
    rig.popTex.needsUpdate = true;
    rig.popMesh.visible = true;
    if (fast()) {
      rig.popMesh.position.set(0, 1.38, 0.42);
      rig.popMesh.scale.set(1, 1, 1);
      timers.push(window.setTimeout(() => { rig.popMesh.visible = false; }, isRen || isReachPop ? 1000 : 500));
      return;
    }
    const startScale = isReachPop ? 2.1 : isRen ? 1.7 : 0.7;
    const long = isRen || isReachPop;
    G.timeline({ onComplete: () => { rig.popMesh.visible = false; } })
      .fromTo(rig.popMesh.position, { y: 0.9, z: 0.25 }, { y: isReachPop ? 1.58 : 1.48, z: isReachPop ? 0.75 : 0.55, duration: long ? 0.36 : 0.24, ease: 'back.out(2.8)' })
      .fromTo(rig.popMesh.scale, { x: startScale, y: startScale }, { x: isReachPop ? 1.15 : 1, y: isReachPop ? 1.15 : 1, duration: long ? 0.36 : 0.24, ease: 'back.out(2.5)' }, '<')
      .to(rig.popMesh.position, { y: 2.02, duration: 0.42, ease: 'power1.in', delay: isReachPop ? 1.25 : isRen ? 1.05 : 0.55 })
      .to(rig.popMesh.scale, { x: 0.01, y: 0.01, duration: 0.32, ease: 'power1.in' }, '<0.1');
  }
  function reachShow(i: number) {
    const rig = rigs[i];
    popBanner(i, 'リーチ!!', 'reach');
    if (fast()) return;
    // 下段は拡大中だけ持ち上げて、外枠が画面下端で切れないようにする
    if (rig.root.position.y === LOWER_ROW_Y) G.timeline().to(rig.motionGroup.position, { y: 0.2, duration: 0.16, ease: 'power2.out' }).to(rig.motionGroup.position, { y: 0, duration: 0.45, ease: 'power2.in' });
    G.timeline()
      .to(rig.motionGroup.scale, { x: 1.1, y: 1.1, z: 1.1, duration: 0.16, ease: 'power2.out' })
      .to(rig.motionGroup.position, { z: 0.42, duration: 0.16, ease: 'power2.out' }, '<')
      .to(rig.motionGroup.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: 'elastic.out(1.2, 0.35)' })
      .to(rig.motionGroup.position, { z: 0, duration: 0.45, ease: 'elastic.out(1.2, 0.35)' }, '<');
  }
  function endShow() {
    hud.onEndBand?.(); // セット結果画面への切り替えは、帯が出てから数える
    flash.textContent = `${hud.label.dataset.group ?? ''} 終了`;
    flash.style.visibility = 'visible';
    if (!fast()) G.fromTo(flash, { scaleY: 0 }, { scaleY: 1, duration: 0.4, ease: 'back.out(2)' });
  }
  function winShow(i: number, final: boolean) {
    const p = S[i]!;
    if (fast()) { syncTex(i, true, true); syncMast(i); if (final) endShow(); return; }
    const rig = rigs[i];
    G.timeline({ delay: 0.42 })
      .to(rig.tagPivot.rotation, { x: Math.PI / 2, duration: 0.16, ease: 'power1.in', onComplete: () => { syncTex(i, true, true); syncMast(i); } })
      .fromTo(rig.tagPivot.rotation, { x: -Math.PI / 2 }, { x: 0, duration: 0.5, ease: 'back.out(2.5)' })
      .fromTo(scene.position, { x: -0.18 }, { x: 0, duration: 0.45, ease: 'elastic.out(1.2, 0.25)' }, '<')
      .add(() => {
        flash.innerHTML = `<small>${p.rank}抜け</small>${nameHtml(nameLines(p.n, p.n2), '')}<small>${pad(i)}</small>`;
        flash.style.visibility = 'visible';
      }, '<')
      .fromTo(flash, { xPercent: -100 }, { xPercent: 0, duration: 0.28, ease: 'power3.out' }, '<')
      .to(flash, { xPercent: 100, duration: 0.3, ease: 'power3.in', delay: 0.9 })
      .add(() => {
        flash.style.visibility = 'hidden';
        G.set(flash, { clearProps: 'all' });
        if (final) endShow();
      });
  }
  function dropGauge(i: number) {
    const rig = rigs[i];
    if (!rig?.gauge || fast()) return;
    const from = rig.gaugeLevel as number, to = S[i]!.score;
    if (from <= to) return;
    rig.gaugeBusy = true;
    const o = { v: from };
    G.to(o, { v: to, duration: 0.5, ease: 'power2.in', onUpdate: () => rig.gauge.userData.setLevel(Math.round(o.v)), onComplete: () => { rig.gaugeBusy = false; rig.gaugeLevel = to; rig.gauge.userData.setLevel(to); } });
  }
  function sink(i: number) {
    const rig = rigs[i];
    syncMast(i);
    rig.seaMesh.visible = true;
    if (fast()) { immediate(i); return; }
    G.timeline({ delay: 0.32 })
      .to(rig.flipGroup.rotation, { y: Math.PI, duration: 0.72, ease: 'power2.inOut' })
      .to(rig.seaMesh.scale, { y: 1, duration: 0.95, ease: 'power1.inOut' }, '-=0.2')
      .to(rig.motionGroup.position, { y: -0.18, duration: 0.95, ease: 'power1.inOut' }, '<');
  }

  /* ---- 状態の受信 ---- */
  function toState(r2: R2): P[] {
    const sdOn = r2.phase === 'sd' || r2.phase === 'needSD';
    return r2.seats.map((s) => ({
      sd: sdOn && r2.sdPlayers.includes(s.seatNo), sdDim: sdOn && !r2.sdPlayers.includes(s.seatNo),
      n: s.displayName, n2: s.displayName2, k: '', c: s.plate ? PLATE_C[s.plate] : 'g',
      o: s.o, x: s.x, st: s.status, rank: s.winOrder ?? 0, holder: s.isHolder, score: 0, cc: 0, w: 0, rest: 0,
    }));
  }

  interface Model { envelopes?: { initial: string; used: boolean; current: boolean }[]; timeUp?: boolean; revealed?: boolean; sfAfter?: boolean; champ?: { order: number[]; step: number }; kind: string; label: string; phase: R2['phase']; sdRemaining?: number; seatsToWin: number; winCount: number; seats: P[]; questionNo: number }
  const REST_SCALE = (n: number, kind: string) => (kind === 'F' && n <= 4 ? 1.4 : kind === 'SF' ? SF_RACE.s : kind === '3R-C' ? 0.6 : 1);
  const champ = createChampion({
    scene, stage, camera, rigs: () => rigs, lite: () => lite,
    setRank: (seat, rank) => { if (S[seat]) { S[seat]!.champRank = rank; syncTex(seat, false, true); } },
    flipTag: (seat) => flipTag(seat),
  });
  let champKey = '';
  let tower: ReturnType<typeof clockTower> | null = null;
  let rack: ReturnType<typeof fishBoxShelf> | null = null;
  let pier: ReturnType<typeof pierWithPosts> | null = null;
  const syncExtras = (kind: string, timeUp: boolean, envs?: { initial: string; used: boolean; current: boolean }[]) => {
    if (kind !== 'COURSE' && pier) { scene.remove(pier); pier = null; }
    if (kind === 'COURSE' && !pier) {
      pier = pierWithPosts();
      const bb = new THREE.Box3().setFromObject(pier);
      const sc = Math.min(9 / (bb.max.x - bb.min.x), 2.2 / (bb.max.y - bb.min.y));
      pier.scale.setScalar(sc);
      pier.position.set(-((bb.max.x + bb.min.x) / 2) * sc, -3.3 - bb.min.y * sc, 0);
      scene.add(pier);
    }
    if (kind === '3R-C' && envs?.length) {
      if (!rack) {
        rack = fishBoxShelf(envs.map((e) => e.initial));
        const bb = new THREE.Box3().setFromObject(rack);
        const sc = Math.min(11.2 / (bb.max.x - bb.min.x), 3.5 / (bb.max.y - bb.min.y));
        // 棚は暗く見えるので、テクスチャ付き材質に弱い自己発光を足す（造形ファイルは変えない）
        rack.traverse((o3: any) => { const ms = Array.isArray(o3.material) ? o3.material : o3.material ? [o3.material] : []; ms.forEach((m: any) => { if (m && m.map && 'emissive' in m) { m.emissiveMap = m.map; m.emissive.setScalar(0.4); m.needsUpdate = true; } }); });
        rack.scale.setScalar(sc);
        rack.position.set(-((bb.max.x + bb.min.x) / 2) * sc, -1.05 - bb.min.y * sc, 0.1);
        scene.add(rack);
      }
      envs.forEach((e, k) => {
        const env = rack!.userData.envelopes[k]; if (!env) return;
        env.setLetter?.(e.initial); env.setDone(e.used);
        env.setSelected?.(!!e.current);
        env.group.position.z = env.homePosition.z + (e.current ? 0.9 : 0);
        env.setOpen(e.current ? 1 : 0);
      });
    }
    if (kind !== '3R-C' && rack) { scene.remove(rack); rack = null; }
    if (kind === 'SF' && !tower) { tower = clockTower(); tower.position.set(-5.4, -1.3, -1.4); tower.scale.setScalar(0.65); scene.add(tower); }
    if (kind !== 'SF' && tower) { scene.remove(tower); tower = null; }
    tower?.userData.setLamp?.(timeUp);
  };
  function layoutSf(after: boolean, animate: boolean) {
    const n = rigs.length, per = Math.ceil(n / 2);
    rigs.forEach((rig, i) => {
      const row = i < per ? 0 : 1, inRow = row ? n - per : per;
      const sc = after ? SF_AFTER.s : SF_RACE.s;
      const x = after ? (i - row * per - (inRow - 1) / 2) * SF_AFTER.gap : (i - (n - 1) / 2) * 1.98 * sc;
      const y = !after ? SF_RACE.y : row ? SF_AFTER.bottom : SF_AFTER.top;
      G.killTweensOf([rig.root.position, rig.root.scale]);
      if (animate && !fast()) {
        G.to(rig.root.position, { x, y, duration: 0.8, ease: 'power2.inOut' });
        G.to(rig.root.scale, { x: sc, y: sc, z: sc, duration: 0.8, ease: 'power2.inOut' });
      } else { rig.root.position.set(x, y, 0); rig.root.scale.setScalar(sc); }
    });
    if (tower) tower.visible = !after; // 大きく並べた札の後ろに時計塔がのぞかないように
  }
  // F の休み: 札が後ろへ引かれる（名前は読める大きさを保つ）。SF は1行・やや小さめに
  const restZ = (i: number) => (S[i]?.kind === 'F' && S[i]!.rest > 0 ? -1.3 : 0);
  const syncRest = (i: number, animate: boolean) => {
    const rig = rigs[i]; if (!rig || S[i]?.kind !== 'F') return;
    const z = restZ(i);
    if (!animate || fast()) rig.motionGroup.position.z = z;
    else if (rig.motionGroup.position.z !== z) G.to(rig.motionGroup.position, { z, duration: 0.7, ease: 'power2.inOut' });
  };
  function applyCore(m: Model, cues?: DisplayCue[]) {
    hud.label.textContent = '宏大杯　' + (m.kind === 'SF' && m.timeUp && m.phase !== 'sd' && m.phase !== 'needSD' ? `${m.label}　タイムアップ` : m.phase === 'sd' ? `${m.label}　サドンデス${m.sdRemaining !== undefined ? `　残り${m.sdRemaining}問` : ''}` : m.phase === 'needSD' ? `${m.label}　同点・サドンデス待ち` : m.label);
    hud.label.dataset.group = m.label;
    hud.left.textContent = String(Math.max(0, m.seatsToWin - m.winCount));
    hud.config?.(m.phase === 'sd' || m.phase === 'needSD' ? 'SD' : m.kind, m.questionNo);
    // 演出中に次の状態が来たら、前の演出は即座に完了させる
    if (rigs.length) renderAll();
    const scale = REST_SCALE(m.seats.length, m.kind);
    const sameLayout = rigs.length === m.seats.length && S.length === m.seats.length && curKind === m.kind;
    S = m.seats;
    curKind = m.kind;
    // 優勝演出中と準決勝（札を主役にする）は「終了」帯を出し続けない
    doneNow = m.phase === 'done' && !m.champ && m.kind !== 'SF';
    if (!sameLayout || (champ.active() && !m.champ)) buildRigs(m.seats.length, scale);
    syncExtras(m.kind, !!m.timeUp, m.envelopes);
    if (m.kind === 'SF') {
      // 並べ直す瞬間だけ、前の並びから動かす
      const move = !!cues?.some((c) => c.kind === 'sfAfter');
      if (move) layoutSf(false, false);
      layoutSf(!!m.sfAfter, move);
    }
    if (champ.active() && !m.champ) champ.clear();
    if (m.champ) {
      // 優勝演出（F）。決着の cue のときだけ ①〜⑤、champNext のときだけ ⑥⑦ を再生。それ以外は静止レイアウトで即時反映
      flash.style.visibility = 'hidden';
      S.forEach((_, i) => { syncTex(i, true, false); syncMast(i); });
      const info = { order: m.champ.order, names: S.map((p) => nameLines(p.n, p.n2)), label: m.label };
      const key = `${m.label}|${m.champ.order.join(',')}`;
      const cs = (cues ?? []).find((c) => c.kind === 'champNext');
      if (cs && cs.step === 0 && fontsReady) {
        // 操作画面の「最初から再生」: 札を作り直して決着から流す
        champ.clear(); buildRigs(m.seats.length, scale); renderAll();
        champKey = key; champ.playIntro(info); S.forEach((_, i) => { if (i !== info.order[0]) syncTex(i, false, true); });
      } else if (cs && champ.active() && champKey === key) champ.playStep(info, m.champ.step);
      else if (cues?.length && !cs && !champ.active() && fontsReady) { champKey = key; champ.playIntro(info); S.forEach((_, i) => { if (i !== info.order[0]) syncTex(i, false, true); }); }
      else { champKey = key; champ.show(info, m.champ.step); }
      return;
    }
    const list = (cues ?? []).filter((c) => c.seat === undefined || c.seat < S.length);
    if (!list.length || !fontsReady) { renderAll(); return; }

    // 状態は即時に新しい値へ。札の表面は先に更新し、黒板だけ演出で遅らせて切り替える
    scene.position.set(0, 0, 0);
    flash.style.visibility = 'hidden';
    S.forEach((_, i) => { syncTex(i, true, false); syncMast(i); });
    const has = (kind: string, i: number) => list.some((c) => c.kind === kind && c.seat === i);
    const wins = list.filter((c) => c.kind === 'win' || c.kind === 'autoWin').map((c) => c.seat!);
    const hasReal = list.some((c) => c.kind === 'win');
    const endShowNow = list.some((c) => c.kind === 'groupEnd');
    const lastWin = wins[wins.length - 1];
    const step = fast() ? 500 : 1900;
    const first = fast() ? 300 : 1500;
    const touched = new Set<number>();

    list.forEach((c) => {
      const i = c.seat ?? -1;
      if (i >= 0) touched.add(i);
      switch (c.kind) {
        case 'correct':
        case 'rentou2': {
          if (curKind === 'SF') { syncTex(i, false, true); hop(i); break; } // 数字は出さず、札の色で誰が正解かを見せる
          const pop = () => (curKind === '3R-B' ? popBanner(i, `正${S[i]!.cc} × 誤${S[i]!.w} ＝ ${S[i]!.cc * S[i]!.w}`, 'ren') : popBanner(i, c.kind === 'rentou2' ? '連答 +2' : '+1', c.kind === 'rentou2' ? 'ren' : false));
          if (S[i]!.st === 'win') { hop(i); pop(); }
          else { flipTag(i); hop(i); if (!has('reach', i)) pop(); }
          break;
        }
        case 'reach': reachShow(i); break;
        case 'sfOpen': flipTag(i); hop(i); break;
        case 'sfFinal':
          S.forEach((p, k) => { if (p.lift && !fast()) G.fromTo(rigs[k].motionGroup.position, { y: 0 }, { y: SF_LIFT, duration: 0.8, ease: 'elastic.out(1.2, 0.4)' }); else if (p.lift) rigs[k].motionGroup.position.y = SF_LIFT; });
          break;
        case 'wrong':
          dropGauge(i);
          syncTex(i, false, true);
          if (curKind === '3R-B' && !fast()) popBanner(i, `正${S[i]!.cc} × 誤${S[i]!.w} ＝ ${S[i]!.cc * S[i]!.w}`, 'ren');
          if (curKind === '3R-A') { popBanner(i, '×　0点に戻る', false); if (!fast()) G.timeline().to(rigs[i].motionGroup.position, { y: -0.14, duration: 0.25, ease: 'power2.in' }).to(rigs[i].motionGroup.position, { y: 0, duration: 0.5, ease: 'bounce.out' }); }
          if (!fast()) G.fromTo(rigs[i].motionGroup.position, { x: -0.14 }, { x: 0, duration: 0.45, ease: 'elastic.out(1.4, 0.2)' });
          break;
        case 'lose': sink(i); break;
        case 'timeUp':
          // SF タイムアップ: 全札が0.3秒止まる（上位2枚の帯は赤＝状態で反映済み）
          if (!fast()) { G.globalTimeline.timeScale(0.0001); timers.push(window.setTimeout(() => G.globalTimeline.timeScale(1), 300)); }
          break;
        case 'win': winShow(i, i === lastWin && endShowNow); break;
        case 'autoWin': {
          const k = wins.indexOf(i) - (hasReal ? 1 : 0);
          timers.push(window.setTimeout(() => { syncTex(i, true, false); winShow(i, i === lastWin && endShowNow); }, first + k * step));
          break;
        }
        case 'groupEnd':
          if (curKind === 'SF') {
            // 発表前だけ「終了」の帯を短く出す。発表済みなら札の強調を隠さない
            if (m.revealed) hud.onEndBand?.();
            else { timers.push(window.setTimeout(endShow, 300)); timers.push(window.setTimeout(() => { flash.style.visibility = 'hidden'; }, 2800)); }
            break;
          }
          // 勝ち抜けの演出が無いとき（打ち切り・サドンデス決着）だけ、ここで帯を出す
          if (!wins.length) timers.push(window.setTimeout(endShow, fast() ? 300 : 1200));
          break;
      }
    });
    S.forEach((_, i) => syncRest(i, true));
    // 演出を持たない席は黒板をそのまま反映
    S.forEach((_, i) => { if (!touched.has(i)) syncTex(i, false, true); });
  }

  function apply(r2: R2, cues?: DisplayCue[]) {
    applyCore({ kind: '2R', label: r2.label, phase: r2.phase, sdRemaining: r2.sdRemaining, seatsToWin: r2.seatsToWin, winCount: r2.winCount, seats: toState(r2), questionNo: r2.questionNo ?? 0 }, cues);
  }
  function applyRound(r: DisplayRound, cues?: DisplayCue[], sf?: SfShow) {
    const sdOn = r.phase === 'sd' || r.phase === 'needSD';
    const seats: P[] = r.seats.map((s, i) => {
      const p: P = {
        kind: r.kind, sd: sdOn && r.sdPlayers.includes(s.seatNo), sdDim: sdOn && !r.sdPlayers.includes(s.seatNo),
        n: s.displayName, n2: s.displayName2, k: '', c: s.plate ? PLATE_C[s.plate] : 'g',
        o: s.o, x: s.x, st: s.status, rank: s.winOrder ?? 0, holder: false, score: s.score, cc: s.c, w: s.w, rest: s.rest, selector: s.isSelector,
      };
      if (r.kind !== 'SF') return p;
      // 準決勝: 得点と勝ち抜けは結果発表まで伏せる（受信した status は使わない）
      const open = !!sf?.open.includes(s.seatNo), pass = !!sf?.final && sf.winners.includes(s.seatNo), tie = !!sf?.final && sf.tied.includes(s.seatNo);
      p.sf = { mode: pass ? 'pass' : tie ? 'tie' : open ? 'open' : 'hidden', place: sf?.place[s.seatNo] ?? 0 };
      p.st = pass ? 'win' : 'play';
      p.rank = pass ? sf!.place[s.seatNo]! : 0;
      p.topRed = pass;
      p.lift = pass;
      p.flash = sf?.flash[i];
      if (sf?.final && !sdOn) p.sdDim = !pass && !tie; // 勝ち抜け（と同点）以外を暗くする
      return p;
    });
    const winner = r.seats.findIndex((s) => s.status === 'win');
    const order = (r.finalRanking ?? []).map((no) => r.seats.findIndex((s) => s.seatNo === no)).filter((i) => i >= 0);
    const isChamp = r.kind === 'F' && r.phase === 'done' && winner >= 0 && order.length === r.seats.length && order[0] === winner;
    applyCore({ envelopes: r.envelopes, timeUp: !!r.timer?.timeUp, revealed: !!r.sfReveal, sfAfter: !!sf?.after, kind: r.kind, label: r.label, phase: r.phase, sdRemaining: r.sdRemaining, seatsToWin: r.seatsToWin, winCount: r.winCount, seats, questionNo: r.questionNo, ...(isChamp ? { champ: { order, step: r.champStep ?? 0 } } : {}) }, cues);
  }

  let roulette: ReturnType<typeof rotatingLighthouse> | null = null;
  function applyCourse(c: DisplayCourse, cues?: DisplayCue[]) {
    if (roulette) { scene.remove(roulette); roulette = null; }
    hud.config?.('COURSE', 0);
    if (champ.active()) champ.clear();
    rigs.forEach((r) => scene.remove(r.root));
    rigs = []; S = []; curKind = 'COURSE'; doneNow = false;
    syncExtras('COURSE', false);
    const colors = ['#d61434', '#2260cc', '#209954'];
    c.courses.forEach((k, ci) => {
      const bl = pier?.userData.courses?.[ci]?.bollards ?? [];
      bl.forEach((b: any, i: number) => b.setOccupied(i < k.members.length, colors[ci]));
    });
    // ルーレット: 回転灯台が回り、操作画面で指定されたコースの看板で止まる（演出のみ）
    const rc = cues?.find((x) => x.kind === 'roulette');
    if (rc) {
      roulette = rotatingLighthouse(c.courses.map((k, i) => ({ label: `${k.id}コース`, color: colors[i] })));
      roulette.position.set(0, -1.6, 2.0);
      roulette.scale.setScalar(1.2);
      scene.add(roulette);
      const idx = rc.courseIndex ?? 0;
      if (fast()) roulette.userData.setRotation(-(idx * Math.PI * 2) / 3); else roulette.userData.spinTo(idx, 2.6);
      const mine = roulette;
      timers.push(window.setTimeout(() => { if (roulette === mine) { scene.remove(mine); roulette = null; } }, 4200));
    }
  }

  /* ---- 描画ループ ---- */
  function tick(now: number) {
    if (document.hidden || !active) { rafId = null; return; }
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const h = holderIdx();
    if (h >= 0 && rigs[h]) {
      const rig = rigs[h];
      if (!reducedMotion) rig.rotator.rotation.y += dt * 5.2;
      if (!lite) rig.domeMat.emissiveIntensity = 1.0 + 0.5 * Math.sin(now * 0.008);
    }
    if (!lite && !reducedMotion) {
      const pulse = 1.0 + 0.024 * (0.5 + 0.5 * Math.sin(now * 0.006));
      rigs.forEach((r) => { if (r.reachHaloGroup.visible) r.reachHaloGroup.scale.set(pulse, pulse, 1); });
    }
    champ.tick(now, dt);
    renderer.render(scene, camera);
    if (rigs.length && !performance.getEntriesByName('numazu-first-render').length) performance.mark('numazu-first-render'); // 起動計測用
    rafId = requestAnimationFrame(tick);
  }
  function setActive(on: boolean) {
    active = on;
    if (on && rafId === null) { last = performance.now(); resize(); rafId = requestAnimationFrame(tick); }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && active && rafId === null) { last = performance.now(); rafId = requestAnimationFrame(tick); } });

  /* ---- フォント読込完了後に全テクスチャを再描画（unicode-range 分割対応） ---- */
  const loadFonts = () => {
    const txt = S.map((p) => p.n + (p.n2 ?? '')).join('') + '失格抜け勝ち○×リーチ連答権正解+0123456789';
    return Promise.all([
      document.fonts.load('900 40px "Big Shoulders Stencil Display"', '0123456789'),
      document.fonts.load('400 40px "Dela Gothic One"', txt),
      document.fonts.load('700 40px "BIZ UDPGothic"', txt),
    ]).catch(() => undefined).then(() => document.fonts.ready);
  };
  const refreshFonts = () => loadFonts().then(() => {
    fontsReady = true;
    rigs.forEach((rig, i) => {
      rig.lastFrontKey = ''; rig.lastTagKey = '';
      HT.drawCardBack(rig.backCanvas, S[i]);
      rig.backTex.needsUpdate = true;
      syncTex(i, true, true);
    });
  });
  let fontsRequested = false;
  function afterApply() {
    if (!fontsRequested) { fontsRequested = true; void refreshFonts(); }
    else if (fontsReady) {
      // 名前が増えたときの未読込グリフ対策
      void loadFonts().then(() => { rigs.forEach((rig, i) => { rig.lastFrontKey = ''; rig.lastTagKey = ''; HT.drawCardBack(rig.backCanvas, S[i]); rig.backTex.needsUpdate = true; syncTex(i, true, true); }); });
    }
  }
  return {
    applyRound(r: DisplayRound, cues?: DisplayCue[], sf?: SfShow) { applyRound(r, cues, sf); afterApply(); },
    applyCourse(c, cues) { applyCourse(c, cues); },
    apply(r2: R2, cues?: DisplayCue[]) { apply(r2, cues); afterApply(); },
    resize,
    setActive,
  };
}
