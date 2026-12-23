// F（決勝）の優勝演出（design_system.md A の絵コンテ）。札・正面カメラ・ID付きcueの仕組みは他の画面と共通。
// 段: ①決着 ②灯台の光 ③札が前へ ④優勝 ⑤大漁旗（ここまで自動）→ 待機 → 「次へ」⑥準優勝以下 → 「次へ」⑦出航。
// 状態（champStep）は描画の正。演出は cue（champNext／決着の cue）のときだけ再生し、undo・再接続は静止レイアウトで即反映。
// 3D部品は models_extra の簡易モデル（Antigravityの造形で差し替え可）。表示は名前のみ（期・所属は出さない）。
import * as THREE from 'three';
import { gsap as G } from 'gsap';
import { fitNames, nameHtml } from './name';
import { fishingBoat, lighthouse, quay, signboard, taigyoBata } from './three3d/models_extra';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface ChampInfo { order: number[]; names: string[][]; label: string } // order: 席index（優勝, 2位, 3位, 4位）

export interface Champion {
  active(): boolean;
  /** 静止レイアウトで即時表示（step: 0=待機（⑤まで完了）, 1=準優勝以下, 2=出航） */
  show(info: ChampInfo, step: number): void;
  /** ①〜⑤を再生（決着の直後） */
  playIntro(info: ChampInfo): void;
  /** step へ1段進める演出（⑥⑦） */
  playStep(info: ChampInfo, step: number): void;
  clear(): void;
  tick(now: number, dt: number): void;
}

export function createChampion(o: {
  scene: THREE.Scene; stage: HTMLElement; rigs: () => any[]; lite: () => boolean;
  setRank: (seat: number, rank: number) => void; // 黒板の表示（優勝・準優勝・3位・4位）を更新
  flipTag: (seat: number) => void;
}): Champion {
  let on = false;
  let flag: THREE.Group | null = null, small: THREE.Group | null = null, house: THREE.Group | null = null;
  let boat: THREE.Group | null = null, board: THREE.Group | null = null, dock: THREE.Group | null = null;
  let band: HTMLElement | null = null, white: HTMLElement | null = null;
  let bw = 3.5; // 漁船の自然幅（造形の大きさに依らず画面上の大きさを揃える）
  let t0 = 0, beamAmp = 0, beamOn = false, flagWave = false;
  const timers: number[] = [];
  const kill = () => { timers.forEach(clearTimeout); timers.length = 0; };

  const root = new THREE.Group();
  o.scene.add(root);

  function build(info: ChampInfo) {
    dispose();
    const lines = info.names[info.order[0]!] ?? [''];
    const name = lines.join('\n'); // 大漁旗は改行で2行に描く
    flag = taigyoBata(name);
    // 旗は札の後ろで暗くなりがちなので、自己発光を加えて名前の文字面を明るく保つ
    flag.traverse((o3: any) => { const m = o3.material; if (m && m.map && 'emissive' in m) { m.emissiveMap = m.map; m.emissive.setScalar(0.55); m.needsUpdate = true; } });
    flag.position.set(0, 2.4, -1.8); flag.visible = false; root.add(flag);
    small = taigyoBata(name, 1.6, 1.1); small.visible = false;
    house = lighthouse();
    // 灯台: 実写テクスチャ（錆びた塗装）が乗って暗い赤茶に見えるため、白・赤の塗装面だけテクスチャ乗算を外して白×赤の帯に戻す（法線は残して質感は保つ）
    house.traverse((o3: any) => {
      const ms = Array.isArray(o3.material) ? o3.material : o3.material ? [o3.material] : [];
      ms.forEach((m: any) => {
        if (!m || !m.map || !m.color || m.type !== 'MeshStandardMaterial') return;
        const c = m.color;
        if (c.r > 0.75 && c.g > 0.7) { m.map = null; m.color.setRGB(0.92, 0.9, 0.86); m.emissive.setScalar(0.12); m.needsUpdate = true; }
        else if (c.r > 0.35 && c.g < 0.1) { m.map = null; m.color.setHex(0xc8102e); m.emissive.setHex(0x330508); m.needsUpdate = true; }
      });
    }); house.position.set(-5.4, -2.0, -1.2); house.scale.setScalar(1.0); house.visible = false; root.add(house);
    board = signboard('宏大杯'); board.position.set(0, 5, 2.6); board.visible = false; root.add(board);
    boat = fishingBoat(); boat.userData.setPlateText('宏大杯'); boat.visible = false; { const bb = new THREE.Box3().setFromObject(boat); bw = bb.max.x - bb.min.x || 3.5; } root.add(boat); boat.userData.attachFlag(small);
    // 漁船は暗く沈みやすいので、材質の自己発光を足して船体の色・船名を遠目でも読めるようにする（造形ファイルは変えない）
    boat.traverse((o3: any) => { const ms = Array.isArray(o3.material) ? o3.material : o3.material ? [o3.material] : []; ms.forEach((m: any) => { if (m && 'emissive' in m && m.map) { m.emissiveMap = m.map; m.emissive.setScalar(0.12); m.needsUpdate = true; } else if (m && 'emissive' in m && m.color) { m.emissive.copy(m.color).multiplyScalar(0.1); } }); }); small.position.set(0.82, 0.35, 0);
    dock = quay(); dock.visible = false; root.add(dock); { const bb = new THREE.Box3().setFromObject(dock); dock.position.set(-(bb.max.x + bb.min.x) / 2, -1.2 - bb.max.y, 2.2); }
    band = document.createElement('div');
    band.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:6.5cqw;background:#f6f3ec;color:#141414;display:none;align-items:center;justify-content:center;font:400 3cqw "Dela Gothic One",sans-serif;border-top:.5cqw solid #c8102e;z-index:11';
    band.style.gap = '2cqw';
    band.innerHTML = `<span>宏大杯　優勝</span>${nameHtml(lines, 'champ-name')}`;
    white = document.createElement('div');
    white.style.cssText = 'position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:12';
    o.stage.append(band, white);
  }
  function dispose() {
    kill();
    root.clear(); flag = small = house = board = boat = dock = null;
    band?.remove(); white?.remove(); band = white = null;
    beamOn = false; flagWave = false;
  }

  /* ---- 静止レイアウト ---- */
  const set = (r: any, x: number, y: number, z: number, s: number) => { G.killTweensOf([r.root.position, r.root.scale]); r.root.position.set(x, y, z); r.root.scale.setScalar(s); };
  function layout(info: ChampInfo, step: number) {
    const rigs = o.rigs();
    const [w, ...rest] = info.order;
    if (step === 0) {
      set(rigs[w!], 0, -0.9, 2.2, 1.25);
      rest.forEach((s, k) => set(rigs[s], 2.4 + k * 1.2, -2.75, 0, 0.5));
      flag!.visible = true; board!.visible = true; board!.position.set(0, 0.9, 2.6); house!.visible = true;
      boat!.visible = false; dock!.visible = false; small!.visible = false; band!.style.display = 'none';
      flag!.position.set(0, 2.4, -1.8); flag!.scale.setScalar(0.75);
    } else if (step === 1) {
      set(rigs[w!], 0, 0.9, 2.0, 1.0);
      rest.forEach((s, k) => set(rigs[s], -3.0 + k * 3.0, -1.9, 1.0, 0.9));
      flag!.visible = true; flag!.scale.setScalar(0.75); board!.visible = false; house!.visible = true;
      boat!.visible = false; dock!.visible = false; small!.visible = false; band!.style.display = 'none';
    } else {
      rest.forEach((s) => { set(rigs[s], 0, -9, 0, 0.5); });
      boat!.visible = true; boat!.position.set(0.5, -1.5, -1.2); boat!.scale.setScalar(3.5 / bw);
      set(rigs[w!], 0.1, -0.15, -0.9, 0.45);
      flag!.visible = false; small!.visible = true;
      board!.visible = false; dock!.visible = true; house!.visible = true; band!.style.display = 'flex'; fitNames(band!);
    }
    flagWave = step < 2 && !o.lite();
    beamOn = true; beamAmp = 0.5;
  }
  function ranks(info: ChampInfo, step: number) {
    o.setRank(info.order[0]!, 1);
    if (step >= 1) info.order.slice(1).forEach((s, k) => o.setRank(s, k + 2));
  }

  return {
    active: () => on,
    show(info, step) {
      on = true; build(info); ranks(info, step); layout(info, step);
      const b = house!.userData.beam as THREE.Object3D; b.rotation.z = 0; house!.userData.setBeamStrength(0.4);
    },
    playIntro(info) {
      on = true; build(info);
      const rigs = o.rigs();
      o.setRank(info.order[0]!, 1);
      if (o.lite()) { layout(info, 0); return; }
      t0 = performance.now();
      // ① 決着: 白フラッシュ＋優勝者の札が高く跳ねる
      G.fromTo(white!, { opacity: 1 }, { opacity: 0, duration: 0.25, ease: 'power1.out' });
      const w = rigs[info.order[0]!];
      G.timeline().to(w.motionGroup.position, { y: 0.5, z: 0.4, duration: 0.2, ease: 'power2.out', delay: 0.4 }).to(w.motionGroup.position, { y: 0, z: 0, duration: 0.8, ease: 'bounce.out' });
      // ② 灯台の光: 3往復
      timers.push(window.setTimeout(() => {
        house!.visible = true; beamOn = true; beamAmp = 0.9;
        const b = house!.userData.beam as THREE.Object3D;
        house!.userData.setBeamStrength(1);
        G.fromTo(b.rotation, { z: -0.9 }, { z: 0.9, duration: 0.33, ease: 'sine.inOut', yoyo: true, repeat: 5, onComplete: () => { house!.userData.setBeamStrength(0.4); G.to(b.rotation, { z: 0, duration: 0.4 }); } });
      }, 1000));
      // ③ 札が前へ（他は下段へ退く）
      timers.push(window.setTimeout(() => {
        const [wi, ...rest] = info.order;
        const r = rigs[wi!];
        G.to(r.root.position, { x: 0, y: -0.9, z: 2.2, duration: 1.2, ease: 'power2.inOut' });
        G.to(r.root.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 1.2, ease: 'power2.inOut' });
        rest.forEach((s, k) => {
          G.to(rigs[s].root.position, { x: 2.4 + k * 1.2, y: -2.75, z: 0, duration: 1.2, ease: 'power2.inOut' });
          G.to(rigs[s].root.scale, { x: 0.5, y: 0.5, z: 0.5, duration: 1.2, ease: 'power2.inOut' });
        });
      }, 3000));
      // ④ 優勝: 黒板が裏返り、看板が降りてくる
      timers.push(window.setTimeout(() => {
        o.flipTag(info.order[0]!);
        board!.visible = true; board!.position.set(0, 5.2, 2.6);
        G.to(board!.position, { y: 0.9, duration: 0.7, ease: 'bounce.out' });
      }, 4500));
      // ⑤ 大漁旗
      timers.push(window.setTimeout(() => {
        flag!.visible = true; flagWave = true; flag!.scale.setScalar(0.4);
        G.to(flag!.scale, { x: 0.75, y: 0.75, z: 0.75, duration: 0.9, ease: 'back.out(1.4)' });
      }, 6000));
    },
    playStep(info, step) {
      on = true;
      if (!flag) { build(info); layout(info, step - 1); }
      const rigs = o.rigs();
      const [w, ...rest] = info.order;
      if (o.lite()) { ranks(info, step); layout(info, step); return; }
      if (step === 1) {
        G.to(rigs[w!].root.position, { y: 0.9, z: 2.0, duration: 0.8, ease: 'power2.inOut' });
        G.to(rigs[w!].root.scale, { x: 1, y: 1, z: 1, duration: 0.8 });
        rest.forEach((s, k) => {
          timers.push(window.setTimeout(() => {
            o.setRank(s, k + 2); o.flipTag(s);
            G.to(rigs[s].root.position, { x: -3.0 + k * 3.0, y: -1.9, z: 1.0, duration: 0.7, ease: 'back.out(1.4)' });
            G.to(rigs[s].root.scale, { x: 0.9, y: 0.9, z: 0.9, duration: 0.7, ease: 'back.out(1.4)' });
          }, 300 + k * 900));
        });
        board!.visible = false;
      } else {
        // ⑦ 出航: 手前の岸壁から船が沖へ。大漁旗は船のマストへ
        ranks(info, 1);
        dock!.visible = true; boat!.visible = true; small!.visible = true;
        boat!.position.set(0.5, -3.1, 2.4); boat!.scale.setScalar(5.6 / bw);
        G.to(boat!.position, { x: 0.5, y: -1.5, z: -1.2, duration: 3.2, ease: 'power1.inOut' });
        G.to(boat!.scale, { x: 3.5 / bw, y: 3.5 / bw, z: 3.5 / bw, duration: 3.2, ease: 'power1.inOut' });
        const r = rigs[w!];
        G.to(r.root.position, { x: 0.1, y: -0.15, z: -0.9, duration: 3.2, ease: 'power1.inOut' });
        G.to(r.root.scale, { x: 0.45, y: 0.45, z: 0.45, duration: 3.2, ease: 'power1.inOut' });
        rest.forEach((s) => G.to(rigs[s].root.position, { y: -9, duration: 2.2, ease: 'power2.in', delay: 0.2 }));
        G.to(flag!.scale, { x: 0.12, y: 0.12, z: 0.12, duration: 1.8, ease: 'power2.in', onComplete: () => { flag!.visible = false; small!.visible = true; } });
        board!.visible = false;
        timers.push(window.setTimeout(() => { band!.style.display = 'flex'; fitNames(band!); G.fromTo(band!, { yPercent: 100 }, { yPercent: 0, duration: 0.5, ease: 'power2.out' }); }, 3200));
      }
    },
    clear() { on = false; dispose(); },
    tick(now) {
      if (!on) return;
      const t = now / 1000;
      if (flag && flag.visible && flagWave) (flag.userData.update as (t: number, a?: number) => void)(t);
      if (small && small.visible && !o.lite()) (small.userData.update as (t: number, a?: number) => void)(t, 0.05);
      if (house && beamOn && !G.isTweening(house.userData.beam.rotation) && !o.lite()) house.userData.beam.rotation.z = Math.sin(t * 0.5) * 0.35; // 待機中の弱いスイープ
    },
  };
}
