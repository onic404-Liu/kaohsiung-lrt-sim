// 高雄輕軌環狀線全線 38 站（22.95 km 真實 OpenStreetMap 閉合環狀軌道）
// 1 單位 = 1 公尺，Y-Up 座標系（+X 東、-Z 北），支援順行／逆行無限繞圈！

import * as THREE from "three";

const resp = await fetch("./data/osm_route.json");
if (!resp.ok) throw new Error(`無法載入 osm_route.json (${resp.status})`);
export const ROUTE_DATA = await resp.json();

export const TOTAL_LENGTH = ROUTE_DATA.totalLength;
const STEP_M = ROUTE_DATA.stepM;
const VIADUCT = ROUTE_DATA.viaduct;
const FLAT_PTS = ROUTE_DATA.points;
const SAMPLE_COUNT = Math.floor(FLAT_PTS.length / 2);

// 閉合環狀線里程正規化 [0, TOTAL_LENGTH)
export function wrapS(s) {
  const m = s % TOTAL_LENGTH;
  return m < 0 ? m + TOTAL_LENGTH : m;
}

// 計算環狀線最短有號距離（結果介於 [-TOTAL_LENGTH/2, +TOTAL_LENGTH/2]）
export function signedLoopDelta(fromS, toS) {
  let d = wrapS(toS) - wrapS(fromS);
  const half = TOTAL_LENGTH * 0.5;
  if (d > half) d -= TOTAL_LENGTH;
  if (d < -half) d += TOTAL_LENGTH;
  return d;
}

// 計算沿行駛方向（dir=+1 順行 / dir=-1 逆行）前往目標點的正距離 [0, TOTAL_LENGTH)
export function forwardLoopDist(fromS, toS, dir = 1) {
  const raw = dir === 1 ? (wrapS(toS) - wrapS(fromS)) : (wrapS(fromS) - wrapS(toS));
  return ((raw % TOTAL_LENGTH) + TOTAL_LENGTH) % TOTAL_LENGTH;
}

// 站點清單（全線 38 站，順行 C1 籬仔內 → C37 輕軌機廠 → C1 閉合）
export const STATIONS = ROUTE_DATA.stations.map((st) => ({
  id: st.id,
  name: st.name,
  tag: st.id === "C11" ? "全線唯一高架站・愛河灣" : `高雄輕軌環狀線 ${st.id}`,
  biome: st.id === "C11" ? "bay_viaduct" : "urban_osm",
  s: st.s,
  x: st.x,
  z: st.z,
  lat: st.lat,
  lon: st.lon,
  platformSide: st.platformSide || "left",
  limit: st.limit || 25,
  desc: `OpenStreetMap 真實座標車站（${st.lat.toFixed(4)}, ${st.lon.toFixed(4)}）`,
}));

// ---------- 真實高架坡度（C10 光榮碼頭 ~ C12 駁二大義 跨愛河灣高架橋） ----------
export function elevationAtS(sRaw) {
  const s = wrapS(sRaw);
  const { rampUpStart, crestStart, crestEnd, rampDownEnd, height } = VIADUCT;
  if (s <= rampUpStart || s >= rampDownEnd) return 0;
  if (s < crestStart) {
    const t = (s - rampUpStart) / Math.max(1, crestStart - rampUpStart);
    return height * (0.5 - 0.5 * Math.cos(t * Math.PI));
  }
  if (s <= crestEnd) return height;
  const t = (s - crestEnd) / Math.max(1, rampDownEnd - crestEnd);
  return height * (0.5 + 0.5 * Math.cos(t * Math.PI));
}

export function getBiomeAtS(sRaw) {
  const s = wrapS(sRaw);
  if (s >= VIADUCT.rampUpStart - 120 && s <= VIADUCT.rampDownEnd + 120) return "bay_viaduct";
  return "urban_osm";
}

// ---------- 預計算平滑切線、Yaw 與曲率表（O(1) 查詢，接縫完全連續） ----------
const trackX = new Float64Array(SAMPLE_COUNT);
const trackY = new Float64Array(SAMPLE_COUNT);
const trackZ = new Float64Array(SAMPLE_COUNT);
const trackYaw = new Float64Array(SAMPLE_COUNT);
const trackCurv = new Float32Array(SAMPLE_COUNT);

function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

(function buildTrackTables() {
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    trackX[i] = FLAT_PTS[i * 2];
    trackZ[i] = FLAT_PTS[i * 2 + 1];
    trackY[i] = elevationAtS(i * STEP_M);
  }
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = (i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT;
    const next = (i + 1) % SAMPLE_COUNT;
    const dx = trackX[next] - trackX[prev];
    const dz = trackZ[next] - trackZ[prev];
    // Three.js 約定：yaw=0 朝 -Z（即 dx = -sin(yaw), dz = -cos(yaw)）
    trackYaw[i] = Math.atan2(-dx, -dz);
  }
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = (i - 2 + SAMPLE_COUNT) % SAMPLE_COUNT;
    const next = (i + 2) % SAMPLE_COUNT;
    const dyaw = normalizeAngle(trackYaw[next] - trackYaw[prev]);
    trackCurv[i] = dyaw / (4 * STEP_M);
  }
})();

export function curvatureAtS(sRaw) {
  const s = wrapS(sRaw);
  const idx = Math.floor(s / STEP_M) % SAMPLE_COUNT;
  return trackCurv[idx];
}

export function getPoseAtS(sRaw) {
  const s = wrapS(sRaw);
  const f = s / STEP_M;
  const i0 = Math.floor(f) % SAMPLE_COUNT;
  const i1 = (i0 + 1) % SAMPLE_COUNT;
  const t = f - Math.floor(f);

  const x = trackX[i0] + (trackX[i1] - trackX[i0]) * t;
  const y = trackY[i0] + (trackY[i1] - trackY[i0]) * t;
  const z = trackZ[i0] + (trackZ[i1] - trackZ[i0]) * t;

  const dx = trackX[i1] - trackX[i0];
  const dy = trackY[i1] - trackY[i0];
  const dz = trackZ[i1] - trackZ[i0];
  const tangent = new THREE.Vector3(dx, dy, dz).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
  const pos = new THREE.Vector3(x, y, z);

  const dYaw = normalizeAngle(trackYaw[i1] - trackYaw[i0]);
  const yaw = trackYaw[i0] + dYaw * t;
  return { pos, tangent, right, up, yaw, s };
}

// ---------- 全線 63 處真實 OpenStreetMap 平交路口與五態白燈號誌 ----------
export function createTop10Signals() {
  return ROUTE_DATA.crossings.map((c, idx) => ({
    name: c.name,
    stopS: wrapS(c.s - 14),
    sEnd: wrapS(c.s + 16),
    limit: 35,
    bellS: wrapS(c.s - 30),
    state: idx % 2 === 0 ? "go_solid" : "stop_bar",
    callTriggered: false,
    timer: c.phase || 0,
    passed: false,
    belled: false,
    hasHazard: idx % 5 === 2,
  }));
}

// ---------- 動態限速查詢（進站 25、路口 35、急彎降速、直道 45 km/h） ----------
export function getSpeedLimitAtS(sRaw, signals) {
  const s = wrapS(sRaw);
  for (const st of STATIONS) {
    const d = signedLoopDelta(st.s, s);
    if (d >= -55 && d <= 35) return st.limit;
  }
  for (const sig of signals) {
    const d = signedLoopDelta(sig.stopS, s);
    if (d >= -40 && d <= 40) return sig.limit;
  }
  const curv = Math.abs(curvatureAtS(s));
  if (curv > 0.008) return 25;
  if (curv > 0.004) return 35;
  return 45;
}
