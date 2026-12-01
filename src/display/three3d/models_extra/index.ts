// 3D 部品の簡易モデル（差し替え口）。Antigravity の造形が届いたら、同名の関数を置き換える。
// 契約: 各関数は THREE.Group を返す。原点は部品の底面中央（旗は左上）。色はベタ塗り（グラデ禁止）。
// 造形リストは docs/numazu_ob_quiz_scoreboard/design_system.md の A/B 末尾を参照。
import * as THREE from 'three';

const flat = (c: number) => new THREE.MeshBasicMaterial({ color: c });
const box = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), flat(c));
  m.position.set(x, y, z);
  return m;
};
const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/** 大漁旗: 藍地・赤白の斜め帯・生成りの文字枠。中央に name（名前のみ）。userData.update(t) で布が揺れる */
export function taigyoBata(name: string, w = 12.5, h = 7): THREE.Group {
  const g = new THREE.Group();
  const tex = canvasTex(1024, 574, (c) => {
    c.fillStyle = '#0e2240'; c.fillRect(0, 0, 1024, 574);
    c.fillStyle = '#c8102e';
    for (const o of [-300, 0, 300]) { c.beginPath(); c.moveTo(o, 574); c.lineTo(o + 130, 574); c.lineTo(o + 700, 0); c.lineTo(o + 570, 0); c.fill(); }
    c.fillStyle = '#f6f3ec';
    for (const o of [-150, 150, 450]) { c.beginPath(); c.moveTo(o, 574); c.lineTo(o + 60, 574); c.lineTo(o + 630, 0); c.lineTo(o + 570, 0); c.fill(); }
    c.fillStyle = '#e9dfc6'; c.fillRect(132, 187, 760, 200);
    c.lineWidth = 12; c.strokeStyle = '#141414'; c.strokeRect(132, 187, 760, 200);
    c.fillStyle = '#141414'; c.textAlign = 'center'; c.textBaseline = 'middle';
    let fs = 130;
    c.font = `400 ${fs}px "Dela Gothic One", sans-serif`;
    while (c.measureText(name).width > 700 && fs > 40) { fs -= 6; c.font = `400 ${fs}px "Dela Gothic One", sans-serif`; }
    c.fillText(name, 512, 290);
  });
  const geo = new THREE.PlaneGeometry(w, h, 28, 14);
  const base = Float32Array.from(geo.attributes.position!.array as ArrayLike<number>);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  g.add(mesh);
  g.userData.update = (t: number, amp = 0.35) => {
    const p = geo.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const x = base[i * 3]!, y = base[i * 3 + 1]!;
      (p.array as Float32Array)[i * 3 + 2] = Math.sin(x * 0.9 + t * 2.4) * amp * (0.35 + (x + w / 2) / w) + Math.sin(y * 1.3 + t * 1.7) * amp * 0.25;
    }
    p.needsUpdate = true;
  };
  g.userData.mesh = mesh;
  return g;
}

/** 灯台（白塔・赤帯）。userData.beam は光の帯の Mesh（頂点を原点に下へ広がる台形）。 */
export function lighthouse(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.9, 0.5, 0.9, 0xd8ccad, 0, 0.25));
  g.add(box(0.7, 1.4, 0.7, 0xf6f3ec, 0, 1.2));
  g.add(box(0.72, 0.4, 0.72, 0xc8102e, 0, 1.55));
  g.add(box(0.55, 0.6, 0.55, 0xf6f3ec, 0, 2.2));
  g.add(box(0.7, 0.35, 0.7, 0xffe27a, 0, 2.7));
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(-3.2, -7); shape.lineTo(3.2, -7); shape.closePath();
  const beam = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.set(0, 2.7, 0.3);
  g.add(beam);
  g.userData.beam = beam;
  return g;
}

/** 漁船（小型・船体の赤白）。userData.mast はマスト先端の位置（旗の取り付け点） */
export function fishingBoat(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(3.4, 0.55, 1.0, 0xc8102e, 0, 0.28));
  g.add(box(3.5, 0.18, 1.05, 0xf6f3ec, 0, 0.62));
  g.add(box(1.0, 0.7, 0.8, 0xf6f3ec, -0.6, 1.05));
  g.add(box(0.08, 2.4, 0.08, 0x141414, 0.7, 1.9));
  g.userData.mast = new THREE.Vector3(0.7, 3.0, 0);
  return g;
}

/** 看板（番号標識風・白地赤枠） */
export function signboard(text: string, w = 3.6, h = 0.9): THREE.Group {
  const g = new THREE.Group();
  const tex = canvasTex(1024, Math.round(1024 * h / w), (c) => {
    c.fillStyle = '#f6f3ec'; c.fillRect(0, 0, 1024, 1024);
    c.lineWidth = 28; c.strokeStyle = '#c8102e'; c.strokeRect(14, 14, 996, Math.round(1024 * h / w) - 28);
    c.fillStyle = '#141414'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '400 150px "Dela Gothic One", sans-serif';
    c.fillText(text, 512, Math.round(1024 * h / w) / 2 + 6);
  });
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex })));
  return g;
}

/** 岸壁（コンクリートの縁・係船柱） */
export function quay(width = 14): THREE.Group {
  const g = new THREE.Group();
  g.add(box(width, 0.5, 1.4, 0x5b6475, 0, 0.25));
  for (const x of [-4, 4]) g.add(box(0.3, 0.45, 0.3, 0x141414, x, 0.7));
  return g;
}

// ---- 以下は 3R 以降用の置き場（造形待ち。今は未使用のスタブ。差し替え時に中身を作る） ----
export const pierWithPosts = (): THREE.Group => new THREE.Group();   // 桟橋と係船杭（3R コース選択）
export const rotatingLighthouse = (): THREE.Group => lighthouse();   // 回転灯台（ルーレット）
export const tideGauge = (): THREE.Group => new THREE.Group();       // 潮位標（3R-A）
export const fishBoxShelf = (): THREE.Group => new THREE.Group();    // 魚箱の棚と封筒（3R-C）
/** 港の時計塔（角型）。userData.setLamp(on) で灯を赤に切り替える（簡易モデル） */
export function clockTower(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(1.3, 2.2, 1.0, 0x5b6475, 0, 1.1));
  g.add(box(1.5, 1.5, 1.1, 0xe9dfc6, 0, 2.95));
  g.add(box(1.0, 1.0, 0.05, 0xf6f3ec, 0, 2.95, 0.58));
  g.add(box(0.08, 0.4, 0.06, 0x141414, 0, 3.05, 0.62));
  g.add(box(0.3, 0.08, 0.06, 0x141414, 0.1, 2.95, 0.62));
  g.add(box(1.7, 0.25, 1.2, 0x16325a, 0, 3.85));
  const lamp = box(0.4, 0.4, 0.4, 0xffe27a, 0, 4.1);
  g.add(lamp);
  g.userData.setLamp = (red: boolean) => (lamp.material as THREE.MeshBasicMaterial).color.setHex(red ? 0xc8102e : 0xffe27a);
  return g;
}
export const rope = (): THREE.Group => new THREE.Group();           // ロープ（F の休み）
