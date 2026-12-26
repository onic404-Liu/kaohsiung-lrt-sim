// 模組化街景庫（Three.js InstancedMesh + 連續帶狀幾何）
// 高效能建置 5.32 km 雙軌草皮／高架橋／馬路／海灣水岸／模組建築／龍貓隧道／雨豆樹廊道

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TOTAL_LENGTH, STATIONS, getPoseAtS, getBiomeAtS } from "./route_top10.js";

// 決定性偽亂數（確保每次載入街景完全一致）
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 沿軌道生成連續帶狀網格（可設左右偏移與高度偏移）
function buildRibbonGeometry(sStart, sEnd, stepM, leftOff, rightOff, yOffFn) {
  const count = Math.max(2, Math.floor((sEnd - sStart) / stepM) + 1);
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = [];

  for (let i = 0; i < count; i++) {
    const s = i === count - 1 ? sEnd : sStart + i * stepM;
    const pose = getPoseAtS(s);
    const dy = typeof yOffFn === "function" ? yOffFn(s) : yOffFn;
    const pL = pose.pos.clone().addScaledVector(pose.right, leftOff);
    const pR = pose.pos.clone().addScaledVector(pose.right, rightOff);
    pL.y += dy;
    pR.y += dy;

    const vi = i * 6;
    positions[vi + 0] = pL.x;
    positions[vi + 1] = pL.y;
    positions[vi + 2] = pL.z;
    positions[vi + 3] = pR.x;
    positions[vi + 4] = pR.y;
    positions[vi + 5] = pR.z;

    normals[vi + 0] = 0; normals[vi + 1] = 1; normals[vi + 2] = 0;
    normals[vi + 3] = 0; normals[vi + 4] = 1; normals[vi + 5] = 0;

    const ui = i * 4;
    uvs[ui + 0] = 0; uvs[ui + 1] = s * 0.1;
    uvs[ui + 2] = 1; uvs[ui + 3] = s * 0.1;

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// 沿軌道生成立體方條（用於高架橋護欄或月台邊緣）
function buildExtrudedWall(sStart, sEnd, stepM, offsetR, yBase, height, thickness) {
  const count = Math.max(2, Math.floor((sEnd - sStart) / stepM) + 1);
  const hw = thickness * 0.5;
  const positions = [];
  const indices = [];

  for (let i = 0; i < count; i++) {
    const s = i === count - 1 ? sEnd : sStart + i * stepM;
    const pose = getPoseAtS(s);
    const c = pose.pos.clone().addScaledVector(pose.right, offsetR);
    const p0 = c.clone().addScaledVector(pose.right, -hw); p0.y += yBase;
    const p1 = c.clone().addScaledVector(pose.right, hw);  p1.y += yBase;
    const p2 = p1.clone(); p2.y += height;
    const p3 = p0.clone(); p3.y += height;
    positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
    if (i < count - 1) {
      const a = i * 4;
      const b = a + 4;
      // 頂面
      indices.push(a + 3, a + 2, b + 3, a + 2, b + 2, b + 3);
      // 左側面
      indices.push(a + 0, a + 3, b + 0, a + 3, b + 3, b + 0);
      // 右側面
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// 檢查 s 是否在任一平交路口或車站月台附近
function isNearCrossing(s, signals, margin = 16) {
  for (const sig of signals) {
    if (s >= sig.stopS - margin && s <= sig.sEnd + margin) return true;
  }
  return false;
}

function isNearStation(s, margin = 38) {
  for (const st of STATIONS) {
    if (Math.abs(s - st.s) < margin) return true;
  }
  return false;
}

export function buildModularWorld(scene, signals) {
  const rand = mulberry32(20261226);
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  // 1. 廣域地平面與柔和晴空地平線
  const groundMat = new THREE.MeshLambertMaterial({ color: 0xc8d2c6 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.32, -2600);
  worldGroup.add(ground);

  // 2. 草皮輕軌專用道（地面段，高架橋段 s=1905..2715 改用純水泥無碴道床，避免 Z-fighting）
  const grassTrackMat = new THREE.MeshLambertMaterial({ color: 0x4b8f42 });
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1905, 4.0, -5.6, 2.2, 0.02), grassTrackMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2715, TOTAL_LENGTH, 4.0, -5.6, 2.2, 0.02), grassTrackMat));

  // 雙側緣石（白灰水泥條）
  const curbMat = new THREE.MeshLambertMaterial({ color: 0xd8ddd8 });
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(0, TOTAL_LENGTH, 6, -5.75, 0, 0.22, 0.35), curbMat));
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(0, TOTAL_LENGTH, 6, 2.35, 0, 0.22, 0.35), curbMat));

  // 3. 雙向鋼軌（本車軌道 0m + 對向軌道 -3.5m，標準軌距 1.435m）
  const railMat = new THREE.MeshStandardMaterial({ color: 0x6f7a82, metalness: 0.72, roughness: 0.32 });
  const halfGauge = 0.7175;
  const railOffsets = [-halfGauge, halfGauge, -3.5 - halfGauge, -3.5 + halfGauge];
  for (const rOff of railOffsets) {
    const rGeo = buildExtrudedWall(0, TOTAL_LENGTH, 3.0, rOff, 0.03, 0.11, 0.09);
    worldGroup.add(new THREE.Mesh(rGeo, railMat));
  }

  // 4. 伴行柏油車道（地面段左右兩側）
  const roadMat = new THREE.MeshLambertMaterial({ color: 0x3b4046 });
  // 右側車道（避開高架段）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1910, 6, 3.2, 13.5, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2710, TOTAL_LENGTH, 6, 3.2, 13.5, 0.0), roadMat));
  // 左側車道（避開海港與高架水岸段）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1020, 6, -15.5, -6.4, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2710, 3260, 6, -15.5, -6.4, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(4120, TOTAL_LENGTH, 6, -15.5, -6.4, 0.0), roadMat));

  // 5. 高架橋結構（C11 真愛碼頭跨愛河灣高架段 s=1900..2720）
  const viaductMat = new THREE.MeshLambertMaterial({ color: 0xd9dee2 });
  const viaductDeck = buildExtrudedWall(1900, 2720, 4, -1.7, -1.15, 1.15, 9.2);
  worldGroup.add(new THREE.Mesh(viaductDeck, viaductMat));
  const railWallMat = new THREE.MeshLambertMaterial({ color: 0xeaf0f4 });
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(1900, 2720, 4, -6.15, 0, 1.15, 0.32), railWallMat));
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(1900, 2720, 4, 2.75, 0, 1.15, 0.32), railWallMat));

  // 高架橋墩（每 24m 一座）
  const pierGeo = new THREE.CylinderGeometry(0.95, 1.15, 8.2, 10);
  const pierMat = new THREE.MeshLambertMaterial({ color: 0xbec6cc });
  const pierPositions = [];
  for (let s = 1940; s <= 2680; s += 24) {
    const p = getPoseAtS(s);
    if (p.pos.y > 1.2) pierPositions.push(p);
  }
  const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, pierPositions.length);
  const dummy = new THREE.Object3D();
  pierPositions.forEach((p, idx) => {
    const c = p.pos.clone().addScaledVector(p.right, -1.7);
    dummy.position.set(c.x, c.y * 0.5 - 0.5, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, Math.max(0.2, c.y / 8.0), 1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx, dummy.matrix);
  });
  worldGroup.add(pierInst);

  // 6. 高雄港灣、愛河灣與愛河之心水面（動態微微反光）
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1e86b8,
    roughness: 0.2,
    metalness: 0.16,
  });
  // 愛河灣出海口大片藍海（精準覆蓋 C11 真愛碼頭高架橋正下方與左右港灣！）
  const bayCenter = getPoseAtS(2300);
  const bayWater = new THREE.Mesh(new THREE.PlaneGeometry(950, 950), waterMat);
  bayWater.rotation.x = -Math.PI / 2;
  bayWater.position.set(bayCenter.pos.x, -0.04, bayCenter.pos.z);
  worldGroup.add(bayWater);

  // 高雄港水岸（C8 展覽館 / C9 旅運中心左側海景）
  const portCenter = getPoseAtS(1450);
  const portPos = portCenter.pos.clone().addScaledVector(portCenter.right, -320);
  const portWater = new THREE.Mesh(new THREE.PlaneGeometry(600, 1100), waterMat);
  portWater.rotation.x = -Math.PI / 2;
  portWater.rotation.z = portCenter.yaw;
  portWater.position.set(portPos.x, -0.04, portPos.z);
  worldGroup.add(portWater);

  // 愛河之心如意湖雙湖水景（C24 左右水岸）
  const heartPose = getPoseAtS(4560);
  const heartLakeGeo = new THREE.CircleGeometry(95, 28);
  const heartLakeL = new THREE.Mesh(heartLakeGeo, waterMat);
  heartLakeL.rotation.x = -Math.PI / 2;
  const hPosL = heartPose.pos.clone().addScaledVector(heartPose.right, -110);
  heartLakeL.position.set(hPosL.x, -0.03, hPosL.z);
  worldGroup.add(heartLakeL);

  const heartLakeR = new THREE.Mesh(new THREE.CircleGeometry(72, 24), waterMat);
  heartLakeR.rotation.x = -Math.PI / 2;
  const hPosR = heartPose.pos.clone().addScaledVector(heartPose.right, 95);
  heartLakeR.position.set(hPosR.x, -0.03, hPosR.z - 25);
  worldGroup.add(heartLakeR);

  // 7. 平交路口黃黑警示鋪面＋白色停止線＋3D 專用號誌燈柱
  const crossMat = new THREE.MeshLambertMaterial({ color: 0xd9a94a });
  const stopLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const poleMat = new THREE.MeshLambertMaterial({ color: 0xe6b422 });
  const boxMat = new THREE.MeshLambertMaterial({ color: 0x181d22 });
  const signalMeshes = [];

  for (const sig of signals) {
    const midS = (sig.stopS + sig.sEnd) * 0.5;
    const len = sig.sEnd - sig.stopS;
    const pose = getPoseAtS(midS);

    // 橫交大馬路
    const crossRoad = new THREE.Mesh(new THREE.PlaneGeometry(86, len + 4), roadMat);
    crossRoad.rotation.x = -Math.PI / 2;
    crossRoad.rotation.z = pose.yaw;
    crossRoad.position.set(pose.pos.x, 0.035, pose.pos.z);
    worldGroup.add(crossRoad);

    // 軌道穿越黃色警戒鋪面
    const yellowPad = new THREE.Mesh(new THREE.PlaneGeometry(8.5, len), crossMat);
    yellowPad.rotation.x = -Math.PI / 2;
    yellowPad.rotation.z = pose.yaw;
    const padC = pose.pos.clone().addScaledVector(pose.right, -1.7);
    yellowPad.position.set(padC.x, 0.045, padC.z);
    worldGroup.add(yellowPad);

    // 白色停止線
    const pStop = getPoseAtS(sig.stopS);
    const stopBar = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.55), stopLineMat);
    stopBar.rotation.x = -Math.PI / 2;
    stopBar.rotation.z = pStop.yaw;
    stopBar.position.set(pStop.pos.x, 0.055, pStop.pos.z);
    worldGroup.add(stopBar);

    // 3D 實體專用號誌燈柱（右側 2.2m，高 3.8m）
    const pPole = getPoseAtS(sig.stopS + 1.5);
    const poleGroup = new THREE.Group();
    const basePos = pPole.pos.clone().addScaledVector(pPole.right, 2.25);
    poleGroup.position.copy(basePos);
    poleGroup.rotation.y = pPole.yaw;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 8), poleMat);
    pole.position.y = 1.9;
    poleGroup.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.92, 0.28), boxMat);
    head.position.set(0, 3.65, 0);
    poleGroup.add(head);

    // 發光燈面（水平條＋垂直條＋三角形，由主程式即時切燈號！）
    const matHor = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const matVer = new THREE.MeshBasicMaterial({ color: 0x22262a });
    const matTri = new THREE.MeshBasicMaterial({ color: 0x22262a });
    const mHor = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.09), matHor);
    mHor.position.set(0, 3.48, 0.15);
    const mVer = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.36), matVer);
    mVer.position.set(0, 3.52, 0.155);
    const mTri = new THREE.Mesh(new THREE.CircleGeometry(0.11, 3), matTri);
    mTri.position.set(0, 3.88, 0.15);
    mTri.rotation.z = Math.PI / 2;
    poleGroup.add(mHor, mVer, mTri);
    worldGroup.add(poleGroup);

    signalMeshes.push({ sig, matHor, matVer, matTri, worldHeadPos: basePos.clone().add(new THREE.Vector3(0, 3.65, 0)) });
  }

  // 8. 模組化行道樹庫（普通路樹、大順路雨豆樹、美術館「龍貓隧道」小葉欖仁拱頂！）
  const treePlacements = [];
  for (let s = 20; s < TOTAL_LENGTH - 20; s += 9.5) {
    const biome = getBiomeAtS(s);
    if (biome === "bay_viaduct") continue; // 高架海灣橋不種樹
    if (isNearCrossing(s, signals, 15)) continue;

    // 龍貓隧道（s=3640..4050）：超密集雙排小葉欖仁形成拱形綠隧道！
    if (s >= 3640 && s <= 4050) {
      const p = getPoseAtS(s);
      const isAtC21 = Math.abs(s - 4020) < 26;
      if (!isAtC21) {
        treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -6.2), scale: 1.25 + rand() * 0.25, arch: 1, style: "totoro" });
        treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, 3.1), scale: 1.25 + rand() * 0.25, arch: -1, style: "totoro" });
        // 額外中段補密（4.75m 間隔）
        const pMid = getPoseAtS(s + 4.75);
        treePlacements.push({ pos: pMid.pos.clone().addScaledVector(pMid.right, -6.4), scale: 1.15 + rand() * 0.2, arch: 1, style: "totoro" });
        treePlacements.push({ pos: pMid.pos.clone().addScaledVector(pMid.right, 3.3), scale: 1.15 + rand() * 0.2, arch: -1, style: "totoro" });
      }
      continue;
    }

    // 大順二路雨豆樹綠廊（s=4840..5300）
    if (biome === "dashun_raintree") {
      const p = getPoseAtS(s);
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -6.3), scale: 1.35 + rand() * 0.22, arch: 0.6, style: "raintree" });
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, 3.2), scale: 1.35 + rand() * 0.22, arch: -0.6, style: "raintree" });
      continue;
    }

    // 其他路段：標準綠廊行道樹（避開月台與海景左側）
    if (isNearStation(s, 30)) continue;
    const p = getPoseAtS(s);
    if (rand() < 0.75) {
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, 3.4), scale: 0.85 + rand() * 0.3, arch: 0, style: "street" });
    }
    if (biome !== "harbor_expo" && biome !== "harbor_cruise" && rand() < 0.72) {
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -6.8), scale: 0.85 + rand() * 0.3, arch: 0, style: "street" });
    }
  }

  // 樹幹與樹冠 InstancedMesh
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.8, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4e3b2b });
  const crownGeo = new THREE.IcosahedronGeometry(2.6, 1);
  const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePlacements.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);
  const colorTmp = new THREE.Color();

  treePlacements.forEach((t, i) => {
    dummy.position.set(t.pos.x, t.pos.y + 1.8 * t.scale, t.pos.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, t.arch * 0.14);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // 樹冠（龍貓隧道與雨豆樹拉寬覆蓋軌道上方！）
    const spreadX = t.style === "totoro" ? 1.75 : (t.style === "raintree" ? 1.85 : 1.05);
    const spreadY = t.style === "totoro" ? 1.15 : (t.style === "raintree" ? 0.82 : 0.95);
    const canopyY = t.style === "totoro" ? 4.8 * t.scale : 4.2 * t.scale;
    dummy.position.set(t.pos.x, t.pos.y + canopyY, t.pos.z);
    dummy.scale.set(t.scale * spreadX, t.scale * spreadY, t.scale * spreadX);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    if (t.style === "totoro") {
      colorTmp.setHSL(0.28 + rand() * 0.04, 0.58, 0.36 + rand() * 0.09);
    } else if (t.style === "raintree") {
      colorTmp.setHSL(0.30 + rand() * 0.04, 0.48, 0.30 + rand() * 0.08);
    } else {
      colorTmp.setHSL(0.31 + rand() * 0.05, 0.44, 0.35 + rand() * 0.09);
    }
    crownInst.setColorAt(i, colorTmp);
  });
  crownInst.instanceColor.needsUpdate = true;
  worldGroup.add(trunkInst, crownInst);

  // 9. 模組化高雄街景建築群（依各區 Biome 呈現不同比例與色系，素雅現代風格）
  const buildings = [];
  for (let s = 30; s < TOTAL_LENGTH - 30; s += 24) {
    const biome = getBiomeAtS(s);
    if (biome === "bay_viaduct" || biome === "hamasen_park" || biome === "totoro_tunnel") continue;
    if (isNearCrossing(s, signals, 18)) continue;
    const p = getPoseAtS(s);

    // 右側街區建築
    if (!isNearStation(s, 36) || biome === "dashun_raintree") {
      const w = 12 + rand() * 12;
      const d = 14 + rand() * 10;
      let h = 14 + rand() * 24;
      let col = 0xd4d8dc;
      if (biome === "boulevard_mall" || biome === "harbor_expo" || biome === "harbor_cruise") {
        h = 26 + rand() * 44; // 亞灣高樓商辦
        col = rand() > 0.5 ? 0xc2d1dc : 0xd8dfe6;
      } else if (biome === "pier2_art") {
        h = 7 + rand() * 4; // 駁二紅磚低矮倉庫群
        col = rand() > 0.35 ? 0x9c5141 : 0xb37459;
      } else if (biome === "dashun_raintree") {
        h = 12 + rand() * 28; // 大順路透天＋大樓混雜
        col = rand() > 0.5 ? 0xd9d2c7 : 0xcbd0d4;
      } else if (biome === "love_river_heart") {
        h = 20 + rand() * 34;
        col = 0xd6dbe0;
      }
      const posR = p.pos.clone().addScaledVector(p.right, 24 + d * 0.5 + rand() * 5);
      buildings.push({ x: posR.x, y: h * 0.5, z: posR.z, w, h, d, yaw: p.yaw, col });
    }

    // 左側街區建築（海港、愛河之心湖面區不放左側建築，保留開闊水景！）
    if (biome !== "harbor_expo" && biome !== "harbor_cruise" && biome !== "love_river_heart" && !isNearStation(s, 42)) {
      const w = 12 + rand() * 12;
      const d = 14 + rand() * 10;
      let h = biome === "pier2_art" ? (7 + rand() * 4) : (12 + rand() * 26);
      let col = biome === "pier2_art" ? 0xa35947 : (rand() > 0.5 ? 0xd5d0c8 : 0xc7ced4);
      const posL = p.pos.clone().addScaledVector(p.right, -(25 + d * 0.5 + rand() * 5));
      buildings.push({ x: posL.x, y: h * 0.5, z: posL.z, w, h, d, yaw: p.yaw, col });
    }
  }

  const bldGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const bldInst = new THREE.InstancedMesh(bldGeo, bldMat, buildings.length);
  buildings.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.set(b.d, b.h, b.w);
    dummy.updateMatrix();
    bldInst.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(b.col);
    bldInst.setColorAt(i, colorTmp);
  });
  bldInst.instanceColor.needsUpdate = true;
  worldGroup.add(bldInst);

  // 10. 晴朗高雄天空穹頂（柔和藍天漸層）
  const skyGeo = new THREE.SphereGeometry(4800, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2e75b8) },
      horizonColor: { value: new THREE.Color(0xd7eaf7) },
      bottomColor: { value: new THREE.Color(0xc9d7d2) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  worldGroup.add(skyDome);

  return {
    worldGroup,
    skyDome,
    signalMeshes,
    waterMat,
  };
}
