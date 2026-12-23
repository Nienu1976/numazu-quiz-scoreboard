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

// 配置は画面座標（16:9 の 1920x1080 換算）で決め、造形の実寸を測って枠に収める。要素どうしは重ねない。
type Rect = [x0: number, y0: number, x1: number, y1: number];
const WINNER = { cx: 1625, cy: 500, h: 580 };                       // 右の列: 優勝者の札
const SIGN: Rect = [580, 20, 1080, 176];                            // 中央上: 看板
const FLAG: Rect[] = [[320, 196, 1340, 780], [320, 196, 1340, 676]]; // 中央: 大漁旗（段0, 段1）
const OTHERS = [{ cy: 935, h: 240, gap: 270 }, { cy: 885, h: 340, gap: 340 }]; // 下段: 2〜4位（段0, 段1）
const OTHERS_CX = 830;
const LIGHT: Rect[] = [[60, 190, 290, 1040], [60, 190, 290, 1040], [60, 130, 290, 820]]; // 左の列: 灯台
const BOAT: Rect = [430, 70, 1270, 810];                            // 段2: 漁船
const BOAT_START: Rect = [320, 40, 1380, 830];
const DOCK_TOP = 850;                                               // 段2: 岸壁（下の帯は 955 から）

export function createChampion(o: {
  scene: THREE.Scene; stage: HTMLElement; camera: THREE.PerspectiveCamera; rigs: () => any[]; lite: () => boolean;
  setRank: (seat: number, rank: number) => void; // 黒板の表示（優勝・準優勝・3位・4位）を更新
  flipTag: (seat: number) => void;
}): Champion {
  let on = false;
  let flag: THREE.Group | null = null, small: THREE.Group | null = null, house: THREE.Group | null = null;
  let boat: THREE.Group | null = null, board: THREE.Group | null = null, dock: THREE.Group | null = null;
  let band: HTMLElement | null = null, white: HTMLElement | null = null;
  const natural = new Map<THREE.Object3D, THREE.Box3>(); // 拡大率1・原点に置いたときの外形
  let t0 = 0, beamAmp = 0, beamOn = false, flagWave = false;
  const timers: number[] = [];
  let settled: gsap.core.Tween | null = null;
  const kill = () => { timers.forEach(clearTimeout); timers.length = 0; settled?.kill(); settled = null; };

  const root = new THREE.Group();
  o.scene.add(root);

  /* ---- 画面座標 → 3D ---- */
  const unit = (z: number) => ((o.camera.position.z - z) * Math.tan((o.camera.fov * Math.PI) / 360)) / 540; // 1px あたりの長さ
  const at = (px: number, py: number, z: number) => new THREE.Vector3((px - 960) * unit(z), o.camera.position.y + (540 - py) * unit(z), z);
  /** 造形を枠に収めるときの位置と拡大率（縦横比は保つ・中央寄せ） */
  function fit(obj: THREE.Object3D, [x0, y0, x1, y1]: Rect, z = 0) {
    const box = natural.get(obj)!;
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const s = Math.min(((x1 - x0) * unit(z)) / size.x, ((y1 - y0) * unit(z)) / size.y);
    return { s, p: at((x0 + x1) / 2, (y0 + y1) / 2, z).sub(c.multiplyScalar(s)) };
  }
  const put = (obj: THREE.Object3D, rect: Rect, z = 0) => { const f = fit(obj, rect, z); G.killTweensOf([obj.position, obj.scale]); obj.position.copy(f.p); obj.scale.setScalar(f.s); };
  const measure = (obj: THREE.Object3D, skip?: THREE.Object3D) => {
    const parent = skip?.parent;
    if (skip) parent!.remove(skip); // 光の帯は大きさに含めない
    obj.updateMatrixWorld(true);
    natural.set(obj, new THREE.Box3().setFromObject(obj));
    if (skip) parent!.add(skip);
  };
  /** 札の置き場所（h は札の高さ px） */
  const cardAt = (cx: number, cy: number, h: number) => ({ p: at(cx, cy, 0), s: (h * unit(0)) / 2.28 });
  const otherAt = (step: number, k: number, n: number) => { const r = OTHERS[step]!; return cardAt(OTHERS_CX + (k - (n - 1) / 2) * r.gap, r.cy, r.h); };

  function build(info: ChampInfo) {
    dispose();
    const lines = info.names[info.order[0]!] ?? [''];
    const name = lines.join('\n'); // 大漁旗は改行で2行に描く
    flag = taigyoBata(name);
    // 旗は札の後ろで暗くなりがちなので、自己発光を加えて名前の文字面を明るく保つ
    flag.traverse((o3: any) => { const m = o3.material; if (m && m.map && 'emissive' in m) { m.emissiveMap = m.map; m.emissive.setScalar(0.55); m.needsUpdate = true; } });
    measure(flag); flag.visible = false; root.add(flag);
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
    }); measure(house, house.userData.beam); house.visible = false; root.add(house);
    board = signboard('宏大杯'); measure(board); board.visible = false; root.add(board);
    boat = fishingBoat(); boat.userData.setPlateText('宏大杯'); boat.visible = false; root.add(boat); boat.userData.attachFlag(small);
    // 漁船は暗く沈みやすいので、材質の自己発光を足して船体の色・船名を遠目でも読めるようにする（造形ファイルは変えない）
    boat.traverse((o3: any) => { const ms = Array.isArray(o3.material) ? o3.material : o3.material ? [o3.material] : []; ms.forEach((m: any) => { if (m && 'emissive' in m && m.map) { m.emissiveMap = m.map; m.emissive.setScalar(0.12); m.needsUpdate = true; } else if (m && 'emissive' in m && m.color) { m.emissive.copy(m.color).multiplyScalar(0.1); } }); }); small.position.set(0.82, 0.35, 0); measure(boat);
    dock = quay(); measure(dock); dock.visible = false; root.add(dock);
    { const bb = natural.get(dock)!; dock.position.set(-(bb.max.x + bb.min.x) / 2, at(960, DOCK_TOP, bb.max.z).y - bb.max.y, 0); }
    o.stage.classList.add('champ-on'); // 上部の見出しは畳む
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
    root.clear(); natural.clear(); o.stage.classList.remove('champ-on'); delete o.stage.dataset.champBoxes;
    flag = small = house = board = boat = dock = null;
    band?.remove(); white?.remove(); band = white = null;
    beamOn = false; flagWave = false;
  }

  /* ---- 静止レイアウト ---- */
  const set = (r: any, v: { p: THREE.Vector3; s: number }) => {
    G.killTweensOf([r.root.position, r.root.scale, r.motionGroup.position]);
    r.motionGroup.position.set(0, 0, 0); // F の「休み」で奥に下げた分は戻す
    r.root.visible = true; r.root.position.copy(v.p); r.root.scale.setScalar(v.s);
  };
  function layout(info: ChampInfo, step: number) {
    const rigs = o.rigs();
    const [w, ...rest] = info.order;
    const sail = step >= 2;
    set(rigs[w!], cardAt(WINNER.cx, WINNER.cy, WINNER.h));
    rest.forEach((s, k) => { if (sail) rigs[s].root.visible = false; else set(rigs[s], otherAt(step, k, rest.length)); });
    flag!.visible = board!.visible = !sail;
    boat!.visible = dock!.visible = small!.visible = sail;
    house!.visible = true; put(house!, LIGHT[step]!, -1.5); // 光の帯は他の要素の奥を通る
    if (sail) put(boat!, BOAT); else { put(flag!, FLAG[step]!); put(board!, SIGN); }
    band!.style.display = sail ? 'flex' : 'none';
    if (sail) { G.killTweensOf(band!); G.set(band!, { clearProps: 'transform' }); fitNames(band!); }
    flagWave = step < 2 && !o.lite();
    beamOn = true; beamAmp = 0.5;
    report();
  }
  /** 重なりの確認用: 見えている主要要素の画面上の矩形（1920x1080 換算）を書き出す */
  function report() {
    o.camera.updateMatrixWorld();
    const out: Record<string, number[]> = {};
    const add = (key: string, box: THREE.Box3) => {
      const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(o.camera));
      const xs = pts.map((v) => (v.x + 1) * 960), ys = pts.map((v) => (1 - v.y) * 540);
      out[key] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
    };
    root.updateMatrixWorld(true);
    Object.entries({ flag, sign: board, lighthouse: house, boat }).forEach(([k, v]) => { if (v?.visible) add(k, natural.get(v)!.clone().applyMatrix4(v.matrixWorld)); });
    o.rigs().forEach((r, i) => { if (r.root.visible) { r.root.updateMatrixWorld(true); add(`card${i}`, new THREE.Box3().setFromObject(r.cardMesh)); } });
    if (band && band.style.display !== 'none') out.band = [0, Math.round(1080 * (1 - band.offsetHeight / (o.stage.clientHeight || 1))), 1920, 1080];
    o.stage.dataset.champBoxes = JSON.stringify(out);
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
      const [wi, ...rest] = info.order;
      const move = (r: any, v: { p: THREE.Vector3; s: number }) => {
        G.to(r.root.position, { x: v.p.x, y: v.p.y, z: v.p.z, duration: 1.2, ease: 'power2.inOut' });
        G.to(r.root.scale, { x: v.s, y: v.s, z: v.s, duration: 1.2, ease: 'power2.inOut' });
      };
      // ③ 札を定位置へ（優勝者は右の列、他は下段）。灯台が出る前に左の列を空ける
      timers.push(window.setTimeout(() => {
        move(rigs[wi!], cardAt(WINNER.cx, WINNER.cy, WINNER.h));
        rest.forEach((s, k) => { G.to(rigs[s].motionGroup.position, { z: 0, duration: 0.4 }); move(rigs[s], otherAt(0, k, rest.length)); });
      }, 1100));
      // ② 灯台の光
      timers.push(window.setTimeout(() => {
        put(house!, LIGHT[0]!, -1.5); house!.visible = true; beamOn = true; beamAmp = 0.9;
        const b = house!.userData.beam as THREE.Object3D;
        house!.userData.setBeamStrength(1);
        G.fromTo(b.rotation, { z: -0.9 }, { z: 0.9, duration: 0.33, ease: 'sine.inOut', yoyo: true, repeat: 11, onComplete: () => { house!.userData.setBeamStrength(0.4); G.to(b.rotation, { z: 0, duration: 0.4 }); } });
      }, 2400));
      // ④⑤ は、判定直後に画面上部へ出る問題文の帯（7秒）が消えてから出す（看板・大漁旗と重ねない）
      timers.push(window.setTimeout(() => {
        o.flipTag(info.order[0]!);
        put(board!, SIGN); board!.visible = true;
        G.from(board!.position, { y: at(960, -200, 0).y, duration: 0.7, ease: 'bounce.out' });
      }, 7400));
      timers.push(window.setTimeout(() => {
        put(flag!, FLAG[0]!); flag!.visible = true; flagWave = true;
        G.from(flag!.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.9, ease: 'power2.out' });
        G.from(flag!.position, { x: at(830, 488, 0).x, y: at(830, 488, 0).y, duration: 0.9, ease: 'power2.out' });
      }, 8400));
      settled = G.delayedCall(10, report); // 動きが終わったあと
    },
    playStep(info, step) {
      on = true;
      if (!flag) { build(info); layout(info, step - 1); }
      const rigs = o.rigs();
      const [w, ...rest] = info.order;
      o.setRank(w!, 1);
      if (o.lite()) { ranks(info, step); layout(info, step); return; }
      delete o.stage.dataset.champBoxes;
      const tween = (obj: THREE.Object3D, rect: Rect, duration: number, z = 0) => {
        const f = fit(obj, rect, z);
        G.to(obj.position, { x: f.p.x, y: f.p.y, z: f.p.z, duration, ease: 'power2.inOut' });
        G.to(obj.scale, { x: f.s, y: f.s, z: f.s, duration, ease: 'power2.inOut' });
      };
      if (step === 1) {
        // ⑥ 旗が少し縮み、2〜4位の札が大きくなって順位を出す
        tween(flag!, FLAG[1]!, 0.6);
        rest.forEach((s, k) => {
          const v = otherAt(1, k, rest.length);
          timers.push(window.setTimeout(() => {
            o.setRank(s, k + 2); o.flipTag(s);
            G.to(rigs[s].root.position, { x: v.p.x, y: v.p.y, z: v.p.z, duration: 0.7, ease: 'power2.out' });
            G.to(rigs[s].root.scale, { x: v.s, y: v.s, z: v.s, duration: 0.7, ease: 'power2.out' });
          }, 700 + k * 900));
        });
        settled = G.delayedCall(4, report); // 動きが終わったあと
      } else {
        // ⑦ 出航: 旗・看板・他の札が引いてから、漁船が沖へ。大漁旗は船のマストへ
        ranks(info, 1);
        rest.forEach((s) => G.to(rigs[s].root.position, { y: -9, duration: 0.6, ease: 'power2.in' }));
        G.to(flag!.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.6, ease: 'power2.in' });
        G.to(board!.position, { y: at(960, -200, 0).y, duration: 0.6, ease: 'power2.in' });
        tween(house!, LIGHT[2]!, 0.6, -1.5);
        timers.push(window.setTimeout(() => {
          rest.forEach((s) => { rigs[s].root.visible = false; });
          flag!.visible = false; board!.visible = false;
          dock!.visible = true; boat!.visible = true; small!.visible = true;
          put(boat!, BOAT_START); tween(boat!, BOAT, 2.6);
        }, 700));
        timers.push(window.setTimeout(() => { band!.style.display = 'flex'; fitNames(band!); G.fromTo(band!, { yPercent: 100 }, { yPercent: 0, duration: 0.5, ease: 'power2.out' }); }, 3200));
        settled = G.delayedCall(5, report); // 動きが終わったあと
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
