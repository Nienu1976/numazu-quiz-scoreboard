// 3D 部品（Antigravity の造形: 同ディレクトリの *.js）を、表示側から使いやすい形に包む窓口。
// 造形側の関数名・引数が変わったらここで合わせる（*.js 本体は造形担当の成果物。演出に必要な最小限の調整以外は触らない）。
// 各関数は THREE.Group を返す。造形が無い環境では簡易ボックスにフォールバックしない（造形は同梱）。
import '../../three-global';
import './pbr_common.js';
import './tairyo_flag.js';
import './lighthouse_beam.js';
import './fishing_boat.js';
import './quay_and_sea.js';
import './title_sign.js';
import './harbor_clock_tower.js';
import './fishbox_rack_envelopes.js';
import './pier_and_bollards.js';
import './rotating_lighthouse.js';
import './tide_gauge.js';
import './rope.js';
import type * as THREE from 'three';

/* eslint-disable @typescript-eslint/no-explicit-any */
const EX = (): any => (window as any).HarborModelsExtra;

/** 画質（通常='high'、軽量='low'）。モデル生成時に options.quality として渡す。r2view が軽量モードに連動して設定する */
let quality: 'high' | 'low' = 'high';
export const setHarborQuality = (q: 'high' | 'low') => { quality = q; };
export const harborEnvMap = (): THREE.Texture | null => (window as any).HarborPBR?.getHarborEnvMap?.() ?? null;

/** 大漁旗。名前のみ。userData.update(t) で布が揺れる（t は秒） */
export function taigyoBata(name: string, w = 12.5, h = 7): THREE.Group {
  const g: THREE.Group = EX().createTairyoFlag({ name, subtitle: '', width: w, height: h, quality });
  g.userData.update = (t: number) => g.userData.setWave(t * 1.4);
  return g;
}

/** 灯台と光の帯。userData.beam=光の帯の回転軸（rotation.z で振る）、userData.setBeamStrength(0..1) で明るさ */
export function lighthouse(): THREE.Group {
  const g: THREE.Group = EX().createLighthouseAndBeam({ quality });
  const ud = g.userData;
  const base = [ud.outerBeam, ud.innerBeam].map((m: THREE.Mesh) => (m.material as THREE.Material & { opacity: number }).opacity);
  ud.beam = ud.beamPivot;
  ud.setBeamStrength = (f: number) => [ud.outerBeam, ud.innerBeam].forEach((m: THREE.Mesh, i: number) => { (m.material as any).opacity = base[i]! * f; });
  return g;
}

/** 漁船。userData.attachFlag(flagGroup) でマストに旗を付ける */
export function fishingBoat(): THREE.Group {
  return EX().createFishingBoat({ name: '', defaultMiniFlag: false, quality });
}

/** 看板（宏大杯） */
export function signboard(text: string, w = 3.6, h = 1.1): THREE.Group {
  return EX().createTitleSign({ title: text, width: w, height: h, quality });
}

/** 岸壁と海面 */
export function quay(width = 14): THREE.Group {
  return EX().createQuayAndSea({ width, depth: 4, variant: 'low', quality });
}

/** 港の時計塔。userData.setLamp(true) で灯を赤に（タイムアップ） */
export function clockTower(): THREE.Group {
  const g: THREE.Group = EX().createHarborClockTower({ quality });
  g.userData.setLamp = (red: boolean) => g.userData.setLightColor(red ? 0xd61434 : 0x3ee08f);
  return g;
}

/** 魚箱の棚と封筒（3段×10列=30）。userData.envelopes[i].{group,setOpen,setDone,setLetter} */
export const fishBoxShelf = (letters: string[]): THREE.Group => EX().createFishboxRackAndEnvelopes({ letters, quality });
/** 桟橋と係船杭（3コース×10本）。userData.courses[c].bollards[i].setOccupied(bool, color) */
export const pierWithPosts = (courseNames?: string[]): THREE.Group => EX().createPierAndBollards({ ...(courseNames ? { courseNames } : {}), layout: 'side-by-side', quality });
/** 回転灯台（ルーレット）。userData.setRotation(rad) / setCourseLabels([{label,color}]) */
export const rotatingLighthouse = (courses?: { label: string; color?: string }[]): THREE.Group => EX().createRotatingLighthouse({ ...(courses ? { courses } : {}), quality });
/** 潮位標（7段）。userData.setLevel(0..7) */
export const tideGauge = (): THREE.Group => EX().createTideGauge({ currentLevel: 0, variant: 'slim', quality });
/** ロープ。userData.setEndpoints(p0,p1,sag) */
export const rope = (): THREE.Group => EX().createRope({ quality });
