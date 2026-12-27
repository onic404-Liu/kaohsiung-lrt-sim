// 高雄輕軌十大超人氣車站 — 模組化路線骨架（1 單位 = 1 公尺，Y-Up 座標系）
// 依據高雄輕軌真實站點特色、彎道半徑與高架坡度設計（非實體連續串聯，採精華巡禮路線）

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export const STATIONS = [
  {
    id: "C3",
    name: "前鎮之星",
    tag: "白色雙曲天空單車橋",
    biome: "urban_bridge",
    s: 60,
    platformSide: "left",
    limit: 25,
    desc: "流線白色自行車天空橋橫跨軌道上空，紅橙原民意象站體。",
  },
  {
    id: "C5",
    name: "夢時代",
    tag: "高雄之眼旋轉摩天輪",
    biome: "boulevard_mall",
    s: 600,
    platformSide: "left",
    limit: 25,
    desc: "寬闊時代大道林蔭與夢時代頂樓旋轉摩天輪地標。",
  },
  {
    id: "C8",
    name: "高雄展覽館",
    tag: "波浪展館・85 大樓天際線",
    biome: "harbor_expo",
    s: 1160,
    platformSide: "left",
    limit: 25,
    desc: "波浪鋁合金屋頂展館與亞灣 85 大樓雙塔剪影。",
  },
  {
    id: "C9",
    name: "旅運中心",
    tag: "銀白巨艦郵輪中心",
    biome: "harbor_cruise",
    s: 1700,
    platformSide: "left",
    limit: 25,
    desc: "流線銀白巨艦造型郵輪旅運中心與高雄港水岸。",
  },
  {
    id: "C11",
    name: "真愛碼頭",
    tag: "全線唯一高架站・高流海灣",
    biome: "bay_viaduct",
    s: 2300,
    platformSide: "left",
    limit: 30,
    desc: "高架橋橫越愛河灣出海口，正對高雄流行音樂中心前衛建築群。",
  },
  {
    id: "C12",
    name: "駁二大義",
    tag: "紅磚倉庫・純白大港橋",
    biome: "pier2_art",
    s: 2880,
    platformSide: "left",
    limit: 25,
    desc: "駁二藝術特區紅磚倉庫群與純白斜張水平旋轉大港橋。",
  },
  {
    id: "C14",
    name: "哈瑪星",
    tag: "百年鐵道大草皮・壽山",
    biome: "hamasen_park",
    s: 3420,
    platformSide: "left",
    limit: 25,
    desc: "多股道舊鐵道綠地草皮、復古站房意象與遠景壽山。",
  },
  {
    id: "C21",
    name: "美術館",
    tag: "爆紅小葉欖仁龍貓隧道",
    biome: "totoro_tunnel",
    s: 4020,
    platformSide: "left",
    limit: 25,
    desc: "以站就樹穿梭 400 公尺小葉欖仁綠拱「龍貓隧道」與美術館園區。",
  },
  {
    id: "C24",
    name: "愛河之心",
    tag: "運量冠軍・如意湖大彎道",
    biome: "love_river_heart",
    s: 4600,
    platformSide: "left",
    limit: 25,
    desc: "全線運量王！大彎道緊鄰愛河如意湖水岸與雙湖弧形景觀橋。",
  },
  {
    id: "C27",
    name: "灣仔內",
    tag: "大順路雨豆樹樹洞月台",
    biome: "dashun_raintree",
    s: 5160,
    platformSide: "left",
    limit: 25,
    desc: "專案起點 M839+CH：大順二路雨豆樹綠廊與標誌性樹洞月台。",
  },
];

export const TOTAL_LENGTH = 5320; // 總長 5.32 km（含 C27 樹洞延伸視景）

// ---------- 平面曲率與高程函式（平滑、真實輕軌半徑 >= 140m） ----------
export function curvatureAtS(s) {
  // 正值向左轉，負值向右轉（rad / m）
  if (s > 260 && s < 460) return 0.0022 * Math.sin(((s - 260) / 200) * Math.PI);      // C3->C5 微左彎入時代大道
  if (s > 780 && s < 1040) return -0.0034 * Math.sin(((s - 780) / 260) * Math.PI);    // C5->C8 右轉面向高雄港灣
  if (s > 1340 && s < 1560) return 0.0018 * Math.sin(((s - 1340) / 220) * Math.PI);   // C8->C9 沿港岸微左彎
  if (s > 1960 && s < 2200) return -0.0024 * Math.sin(((s - 1960) / 240) * Math.PI);  // C9->C11 爬坡轉上愛河灣橋
  if (s > 2560 && s < 2780) return 0.0028 * Math.sin(((s - 2560) / 220) * Math.PI);   // C11->C12 下橋左轉進駁二
  if (s > 3060 && s < 3300) return -0.0026 * Math.sin(((s - 3060) / 240) * Math.PI);  // C12->C14 轉向哈瑪星草皮
  if (s > 3620 && s < 3860) return 0.0022 * Math.sin(((s - 3620) / 240) * Math.PI);   // C14->C21 進龍貓隧道 S 彎前半
  if (s > 3860 && s < 4020) return -0.0016 * Math.sin(((s - 3860) / 160) * Math.PI);  // 龍貓隧道柔和反彎
  if (s > 4200 && s < 4520) return -0.0042 * Math.sin(((s - 4200) / 320) * Math.PI);  // C21->C24 愛河之心大彎道！
  if (s > 4740 && s < 4940) return 0.0026 * Math.sin(((s - 4740) / 200) * Math.PI);   // C24->C27 切回大順路直道
  return 0;
}

export function elevationAtS(s) {
  // C11 真愛碼頭高架過愛河灣（s=1900 爬升至 7.2m，s=2140..2480 高架水平段，s=2720 回到地面）
  if (s <= 1900 || s >= 2720) return 0;
  if (s < 2140) {
    const t = (s - 1900) / 240;
    return 7.2 * (0.5 - 0.5 * Math.cos(t * Math.PI));
  }
  if (s <= 2480) return 7.2;
  const t = (s - 2480) / 240;
  return 7.2 * (0.5 + 0.5 * Math.cos(t * Math.PI));
}

export function getBiomeAtS(s) {
  if (s < 340) return "urban_bridge";
  if (s < 900) return "boulevard_mall";
  if (s < 1440) return "harbor_expo";
  if (s < 1940) return "harbor_cruise";
  if (s < 2680) return "bay_viaduct";
  if (s < 3160) return "pier2_art";
  if (s < 3620) return "hamasen_park";
  if (s < 4200) return "totoro_tunnel";
  if (s < 4840) return "love_river_heart";
  return "dashun_raintree";
}

// 預先積分建立 1m 精度的軌道樣本表，查詢任意 s 為 O(1)
const STEP_M = 1.0;
const SAMPLE_COUNT = Math.ceil(TOTAL_LENGTH / STEP_M) + 2;
const trackX = new Float64Array(SAMPLE_COUNT);
const trackY = new Float64Array(SAMPLE_COUNT);
const trackZ = new Float64Array(SAMPLE_COUNT);
const trackYaw = new Float64Array(SAMPLE_COUNT);

(function buildTrackTable() {
  let x = 0;
  let z = 0;
  let yaw = 0; // yaw=0 表示朝 -Z 前進（標準 Three.js 方向）
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const s = i * STEP_M;
    trackX[i] = x;
    trackY[i] = elevationAtS(s);
    trackZ[i] = z;
    trackYaw[i] = yaw;
    const k = curvatureAtS(s + STEP_M * 0.5);
    const yawMid = yaw + k * STEP_M * 0.5;
    x -= Math.sin(yawMid) * STEP_M;
    z -= Math.cos(yawMid) * STEP_M;
    yaw += k * STEP_M;
  }
})();

export function getPoseAtS(sRaw) {
  const s = Math.max(0, Math.min(TOTAL_LENGTH, sRaw));
  const f = s / STEP_M;
  const i0 = Math.min(SAMPLE_COUNT - 2, Math.floor(f));
  const t = f - i0;

  const x = trackX[i0] + (trackX[i0 + 1] - trackX[i0]) * t;
  const y = trackY[i0] + (trackY[i0 + 1] - trackY[i0]) * t;
  const z = trackZ[i0] + (trackZ[i0 + 1] - trackZ[i0]) * t;

  const dx = trackX[i0 + 1] - trackX[i0];
  const dy = trackY[i0 + 1] - trackY[i0];
  const dz = trackZ[i0 + 1] - trackZ[i0];
  const tangent = new THREE.Vector3(dx, dy, dz).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
  const pos = new THREE.Vector3(x, y, z);
  const yaw = trackYaw[i0] + (trackYaw[i0 + 1] - trackYaw[i0]) * t;
  return { pos, tangent, right, up, yaw, s };
}

export function pointOffsetAtS(s, rightM = 0, upM = 0) {
  const p = getPoseAtS(s);
  return p.pos.clone().addScaledVector(p.right, rightM).add(new THREE.Vector3(0, upM, 0));
}

// ---------- 平交路口與專用五態白燈號誌（高架段 C11 無平交路口！） ----------
export function createTop10Signals() {
  return [
    { name: "中山三路口", stopS: 230, sEnd: 262, limit: 35, bellS: 214, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "時代大道口", stopS: 465, sEnd: 495, limit: 35, bellS: 450, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "成功二路口", stopS: 920, sEnd: 952, limit: 35, bellS: 904, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false, hasHazard: true },
    { name: "新光路口", stopS: 1460, sEnd: 1490, limit: 35, bellS: 1444, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "大義街口", stopS: 2770, sEnd: 2798, limit: 30, bellS: 2755, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false, hasHazard: true },
    { name: "公園二路口", stopS: 3180, sEnd: 3208, limit: 35, bellS: 3164, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "美術館路口", stopS: 3650, sEnd: 3680, limit: 30, bellS: 3634, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "博愛一路口", stopS: 4380, sEnd: 4416, limit: 30, bellS: 4364, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false, hasHazard: true },
    { name: "鼎山街口", stopS: 4960, sEnd: 4994, limit: 30, bellS: 4944, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false },
  ];
}

// ---------- 動態限速查詢（進站 25、路口 30-35、高架與直道 45-50 km/h） ----------
export function getSpeedLimitAtS(s, signals) {
  for (const st of STATIONS) {
    if (s >= st.s - 55 && s <= st.s + 35) return st.limit;
  }
  for (const sig of signals) {
    if (s >= sig.stopS - 40 && s <= sig.sEnd + 10) return sig.limit;
  }
  const curv = Math.abs(curvatureAtS(s));
  if (curv > 0.003) return 35;
  if (s >= 2050 && s <= 2550) return 45; // 愛河灣高架橋段
  if (s >= 3680 && s <= 3980) return 35; // 龍貓隧道賞景區
  return 45;
}

export function getZoneLabelAtS(s) {
  for (const st of STATIONS) {
    if (Math.abs(s - st.s) < 65) return `${st.id} ${st.name}站 · ${st.tag}`;
  }
  const b = getBiomeAtS(s);
  const map = {
    urban_bridge: "前鎮凱旋凱旋四路綠廊",
    boulevard_mall: "時代大道林蔭走廊",
    harbor_expo: "亞洲新灣區成功二路",
    harbor_cruise: "高雄港海邊路水岸段",
    bay_viaduct: "愛河灣高架輕軌橋（高流海景）",
    pier2_art: "駁二藝術特區港濱綠道",
    hamasen_park: "哈瑪星百年鐵道文化園區",
    totoro_tunnel: "美術館小葉欖仁「龍貓隧道」",
    love_river_heart: "愛河之心如意湖景觀彎道",
    dashun_raintree: "大順二路雨豆樹綠色隧道",
  };
  return map[b] || "高雄輕軌精華線";
}
