// 模組化街景庫（Three.js InstancedMesh + 連續帶狀幾何）
// 高效能建置 5.32 km 雙軌草皮／高架橋／馬路／海灣水岸／模組建築／龍貓隧道／雨豆樹廊道

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TOTAL_LENGTH, STATIONS, getPoseAtS, getBiomeAtS, elevationAtS } from "./route_top10.js";

// 程式生成簡潔現代建築窗戶與樓層立面貼圖（不含店招／文字，供 InstancedMesh 染色共用）
function makeBuildingFacadeTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  // 底牆
  ctx.fillStyle = "#eef1f3";
  ctx.fillRect(0, 0, 256, 512);
  // 樓層分隔線與整齊窗戶排（8 層 × 4 窗）
  const floors = 8;
  const cols = 4;
  const fh = 512 / floors;
  const cw = 256 / cols;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    // 樓板陰影條
    ctx.fillStyle = "rgba(70, 82, 92, 0.18)";
    ctx.fillRect(0, y0, 256, 5);
    // 陽台／窗戶
    for (let col = 0; col < cols; col++) {
      const x0 = col * cw + 9;
      const w = cw - 18;
      const h = fh * 0.54;
      const yw = y0 + fh * 0.24;
      // 深藍灰玻璃窗
      ctx.fillStyle = "#52697a";
      ctx.fillRect(x0, yw, w, h);
      // 玻璃上方微反光
      ctx.fillStyle = "rgba(185, 218, 240, 0.35)";
      ctx.fillRect(x0 + 2, yw + 2, w - 4, h * 0.38);
      // 窗框細線
      ctx.strokeStyle = "rgba(235, 240, 244, 0.65)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, yw, w, h);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 程式生成柏油車道與白色車道虛線貼圖
function makeRoadLaneTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#3a4046";
  ctx.fillRect(0, 0, 256, 256);
  // 細微路面顆粒
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let y = 0; y < 256; y += 8) {
    ctx.fillRect(0, y, 256, 2);
  }
  // 兩側白邊實線
  ctx.fillStyle = "rgba(235, 240, 242, 0.85)";
  ctx.fillRect(10, 0, 6, 256);
  ctx.fillRect(240, 0, 6, 256);
  // 中央車道白色虛線
  ctx.fillStyle = "rgba(245, 248, 250, 0.92)";
  ctx.fillRect(124, 24, 8, 108);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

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

  // 1. 廣域陸地底盤（清爽綠灰大地，絕不讓水面滲入平地軌道）
  const groundMat = new THREE.MeshLambertMaterial({ color: 0xbfd0b6 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.32, -2600);
  worldGroup.add(ground);

  // 2. 草皮輕軌專用道（地面段，高架橋段 s=1905..2715 改用純水泥無碴道床，避免 Z-fighting）
  const grassTrackMat = new THREE.MeshLambertMaterial({ color: 0x4b8f42 });
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1905, 4.0, -5.6, 2.2, 0.02), grassTrackMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2715, TOTAL_LENGTH, 4.0, -5.6, 2.2, 0.02), grassTrackMat));

  // 沿線公園綠帶與海濱人行步道鋪面（讓軌道兩側與建築／護岸自然銜接）
  const parkMat = new THREE.MeshLambertMaterial({ color: 0x67a354 });
  const plazaMat = new THREE.MeshLambertMaterial({ color: 0xc9cec8 });
  // 亞灣星光水岸公園步道（C8-C9 左側 -6m..-30m）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(1020, 1960, 8, -30, -6.0, -0.06), plazaMat));
  // C11 跨河橋下兩岸地面廣場（強制貼齊地面 y=-0.10m，絕不跟著橋面浮空！）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(1880, 2050, 8, -95, 95, (s) => -elevationAtS(s) - 0.10), parkMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2210, 2730, 8, -95, 95, (s) => -elevationAtS(s) - 0.10), plazaMat));
  // 駁二大義港濱步道（C12 左側 -6m..-30m）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2720, 3160, 8, -30, -6.0, -0.06), plazaMat));
  // 美術館與愛河之心兩側公園綠帶
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(3560, 4820, 10, -42, 42, -0.12), parkMat));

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

  // 4. 伴行柏油車道（附白色車道虛線與白邊線，避開高架段）
  const roadTex = makeRoadLaneTexture();
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex });
  const crossRoadMat = new THREE.MeshLambertMaterial({ color: 0x3a4046 });
  // 右側車道（避開高架段）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1910, 6, 3.2, 13.5, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2710, TOTAL_LENGTH, 6, 3.2, 13.5, 0.0), roadMat));
  // 左側車道（避開海港與高架水岸段）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(0, 1020, 6, -15.5, -6.4, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2710, 3260, 6, -15.5, -6.4, 0.0), roadMat));
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(4120, TOTAL_LENGTH, 6, -15.5, -6.4, 0.0), roadMat));

  // 4B. 現代市區路燈桿（每 28m 一盞，InstancedMesh 高效繪製）
  const lampPositions = [];
  for (let s = 26; s < TOTAL_LENGTH - 26; s += 28) {
    if (s > 1890 && s < 2730) continue; // 高架段不放地面路燈
    if (isNearCrossing(s, signals, 14) || isNearStation(s, 26)) continue;
    const p = getPoseAtS(s);
    lampPositions.push({ pos: p.pos.clone().addScaledVector(p.right, 14.0), yaw: p.yaw, side: 1 });
    const b = getBiomeAtS(s);
    if (b !== "harbor_expo" && b !== "harbor_cruise") {
      lampPositions.push({ pos: p.pos.clone().addScaledVector(p.right, -16.0), yaw: p.yaw, side: -1 });
    }
  }
  const lampPoleMat = new THREE.MeshLambertMaterial({ color: 0x8d99a2 });
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff8de });
  const lampPoleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 6.8, 6), lampPoleMat, lampPositions.length);
  const lampArmInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.09, 0.1), lampPoleMat, lampPositions.length);
  const lampHeadInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.1, 0.22), lampHeadMat, lampPositions.length);
  const lampDummy = new THREE.Object3D();
  lampPositions.forEach((lp, i) => {
    lampDummy.position.set(lp.pos.x, 3.4, lp.pos.z);
    lampDummy.rotation.set(0, lp.yaw, 0);
    lampDummy.scale.set(1, 1, 1);
    lampDummy.updateMatrix();
    lampPoleInst.setMatrixAt(i, lampDummy.matrix);

    const armX = -lp.side * 0.75;
    const armWorld = lp.pos.clone().add(new THREE.Vector3(Math.cos(lp.yaw) * armX, 6.75, -Math.sin(lp.yaw) * armX));
    lampDummy.position.copy(armWorld);
    lampDummy.updateMatrix();
    lampArmInst.setMatrixAt(i, lampDummy.matrix);

    const headX = -lp.side * 1.45;
    const headWorld = lp.pos.clone().add(new THREE.Vector3(Math.cos(lp.yaw) * headX, 6.68, -Math.sin(lp.yaw) * headX));
    lampDummy.position.copy(headWorld);
    lampDummy.updateMatrix();
    lampHeadInst.setMatrixAt(i, lampDummy.matrix);
  });
  worldGroup.add(lampPoleInst, lampArmInst, lampHeadInst);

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

  // 6. 符合真實地形的水域與水泥護岸堤防（絕不在海中央開車！）
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1e86b8,
    roughness: 0.2,
    metalness: 0.16,
  });
  const seawallMat = new THREE.MeshLambertMaterial({ color: 0xd4d9dc });

  // 6A. 高雄港水岸（嚴格位於左側堤防 -30m 以外，強制貼齊海平面 y=-0.18m！）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(1020, 2050, 10, -420, -31, (s) => -elevationAtS(s) - 0.18), waterMat));
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(1020, 2050, 8, -30.5, -0.35, 0.85, 1.4), seawallMat));

  // 6B. 愛河出海口河道（C11 高架橋只跨過 s=2050..2210 約 160m 寬的水道！兩岸皆為陸地護岸）
  const riverPose = getPoseAtS(2130);
  const riverWater = new THREE.Mesh(new THREE.PlaneGeometry(760, 160), waterMat);
  riverWater.rotation.x = -Math.PI / 2;
  riverWater.rotation.z = riverPose.yaw;
  const riverPos = riverPose.pos.clone().addScaledVector(riverPose.right, -120);
  riverWater.position.set(riverPos.x, -0.16, riverPos.z);
  worldGroup.add(riverWater);

  // 愛河河口東岸（s=2050）與西岸（s=2210）立體水泥護岸堤防
  for (const bankS of [2050, 2210]) {
    const bp = getPoseAtS(bankS);
    const bankWall = new THREE.Mesh(new THREE.BoxGeometry(240, 1.2, 2.2), seawallMat);
    bankWall.position.set(bp.pos.x, 0.2, bp.pos.z);
    bankWall.rotation.y = bp.yaw;
    worldGroup.add(bankWall);
  }

  // 6C. 駁二大義港濱水面（嚴格位於左側堤防 -30m 以外，供純白大港橋跨越）
  worldGroup.add(new THREE.Mesh(buildRibbonGeometry(2720, 3160, 10, -420, -31, -0.18), waterMat));
  worldGroup.add(new THREE.Mesh(buildExtrudedWall(2720, 3160, 8, -30.5, -0.35, 0.85, 1.4), seawallMat));

  // 6D. 愛河之心如意湖雙湖水景（嚴格退至軌道 ±42m 安全距離外，並加白色環湖步道框）
  const heartPose = getPoseAtS(4560);
  const lakeRingMat = new THREE.MeshLambertMaterial({ color: 0xdce0dc });
  for (const [offR, offZ, radius] of [[-116, 0, 68], [108, -20, 56]]) {
    const lp = heartPose.pos.clone().addScaledVector(heartPose.right, offR);
    const ring = new THREE.Mesh(new THREE.CircleGeometry(radius + 5, 28), lakeRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(lp.x, -0.07, lp.z + offZ);
    const lake = new THREE.Mesh(new THREE.CircleGeometry(radius, 28), waterMat);
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(lp.x, -0.05, lp.z + offZ);
    worldGroup.add(ring, lake);
  }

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
    const crossRoad = new THREE.Mesh(new THREE.PlaneGeometry(86, len + 4), crossRoadMat);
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

    // 其他路段：標準綠廊行道樹（避開月台、海景左側與 C5 夢時代專屬椰林精細區）
    if (isNearStation(s, 30) || (s >= 495 && s <= 705)) continue;
    const p = getPoseAtS(s);
    if (rand() < 0.75) {
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, 3.4), scale: 0.85 + rand() * 0.3, arch: 0, style: "street" });
    }
    if (biome !== "harbor_expo" && biome !== "harbor_cruise" && rand() < 0.72) {
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -6.8), scale: 0.85 + rand() * 0.3, arch: 0, style: "street" });
    }
  }

  // 補植公園與水岸背景綠樹群（豐富星光公園、真愛碼頭、哈瑪星草皮、美術館與愛河之心！）
  for (let s = 40; s < TOTAL_LENGTH - 40; s += 26) {
    if (s >= 495 && s <= 705) continue; // 讓位給 C5 夢時代專屬精雕廣場與時代公園
    const biome = getBiomeAtS(s);
    const p = getPoseAtS(s);
    // 陸地右側公園與街角綠樹
    if (biome !== "bay_viaduct" || s > 2240) {
      const rOff = 22 + rand() * 34;
      const tp = p.pos.clone().addScaledVector(p.right, rOff);
      tp.y = 0;
      treePlacements.push({ pos: tp, scale: 1.0 + rand() * 0.45, arch: 0, style: "street" });
    }
    // 左側水岸步道樹（港岸堤防內側 -14..-26m）或草皮公園樹（哈瑪星／美術館／愛河之心）
    if (biome === "harbor_expo" || biome === "harbor_cruise" || biome === "pier2_art") {
      if (rand() < 0.65) {
        const tp = p.pos.clone().addScaledVector(p.right, -(14 + rand() * 11));
        tp.y = 0;
        treePlacements.push({ pos: tp, scale: 0.9 + rand() * 0.35, arch: 0, style: "street" });
      }
    } else if (biome === "hamasen_park" || biome === "totoro_tunnel" || biome === "love_river_heart") {
      const tp = p.pos.clone().addScaledVector(p.right, -(18 + rand() * 24));
      tp.y = 0;
      treePlacements.push({ pos: tp, scale: 1.05 + rand() * 0.45, arch: 0, style: "street" });
    }
  }

  // 樹幹與雙層立體樹冠 InstancedMesh（下層濃蔭 + 上層向陽暖綠，告別單一圓球！）
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.8, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4e3b2b });
  const crownGeo = new THREE.IcosahedronGeometry(2.5, 1);
  const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePlacements.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);
  const crownTopInst = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);
  const colorTmp = new THREE.Color();

  treePlacements.forEach((t, i) => {
    const yawTree = rand() * Math.PI * 2;
    dummy.position.set(t.pos.x, t.pos.y + 1.8 * t.scale, t.pos.z);
    dummy.rotation.set(0, yawTree, t.arch * 0.14);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // 下層寬樹冠
    const spreadX = t.style === "totoro" ? 1.75 : (t.style === "raintree" ? 1.85 : 1.12);
    const spreadY = t.style === "totoro" ? 0.92 : (t.style === "raintree" ? 0.68 : 0.78);
    const canopyY = t.style === "totoro" ? 4.5 * t.scale : 3.9 * t.scale;
    dummy.position.set(t.pos.x, t.pos.y + canopyY, t.pos.z);
    dummy.rotation.set(0, yawTree, 0);
    dummy.scale.set(t.scale * spreadX, t.scale * spreadY, t.scale * spreadX);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    // 上層錯落向陽樹冠（形成雙層蓬鬆有機輪廓）
    const offX = (rand() - 0.5) * 0.9 * t.scale;
    const offZ = (rand() - 0.5) * 0.9 * t.scale;
    dummy.position.set(t.pos.x + offX, t.pos.y + canopyY + 1.35 * t.scale, t.pos.z + offZ);
    dummy.rotation.set(0.18, yawTree + 1.1, 0.12);
    dummy.scale.set(t.scale * spreadX * 0.72, t.scale * spreadY * 0.85, t.scale * spreadX * 0.72);
    dummy.updateMatrix();
    crownTopInst.setMatrixAt(i, dummy.matrix);

    const baseH = t.style === "totoro" ? 0.28 : (t.style === "raintree" ? 0.30 : 0.31);
    const baseS = t.style === "totoro" ? 0.55 : 0.45;
    const baseL = t.style === "totoro" ? 0.34 : 0.32;
    colorTmp.setHSL(baseH + rand() * 0.035, baseS, baseL + rand() * 0.06);
    crownInst.setColorAt(i, colorTmp);
    // 上層偏亮微暖綠，增加陽光立體層次
    colorTmp.setHSL(baseH - 0.015 + rand() * 0.03, baseS + 0.06, baseL + 0.10 + rand() * 0.05);
    crownTopInst.setColorAt(i, colorTmp);
  });
  crownInst.instanceColor.needsUpdate = true;
  crownTopInst.instanceColor.needsUpdate = true;
  worldGroup.add(trunkInst, crownInst, crownTopInst);

  // 9. 模組化高雄街景建築群（依各區 Biome 呈現不同比例與色系，素雅現代風格）
  const buildings = [];
  for (let s = 30; s < TOTAL_LENGTH - 30; s += 24) {
    const biome = getBiomeAtS(s);
    if (biome === "bay_viaduct" || biome === "hamasen_park" || biome === "totoro_tunnel") continue;
    if (s >= 495 && s <= 705) continue; // 讓位給 C5 夢時代本館、藍鯨館與時代公園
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

  // 9B. 遠景高雄天際線建築群（第二、三排遠景高樓，填滿空曠地平線，嚴格避開海港水面！）
  const skylineColors = [0xbac6d0, 0xc6cfd6, 0xd0d4d8, 0xb8c2c8, 0xcbc7bf];
  for (let s = 40; s < TOTAL_LENGTH - 40; s += 38) {
    const biome = getBiomeAtS(s);
    const p = getPoseAtS(s);
    // 右側（內陸市區側）全程皆有層次豐富的遠景天際線
    if (!(s >= 2030 && s <= 2230)) { // 避開愛河河口水面
      const distR = 68 + rand() * 95;
      const h = (biome === "harbor_expo" || biome === "harbor_cruise" || biome === "boulevard_mall")
        ? (34 + rand() * 58)
        : (18 + rand() * 38);
      const w = 18 + rand() * 20;
      const d = 16 + rand() * 16;
      const posR = p.pos.clone().addScaledVector(p.right, distR);
      buildings.push({ x: posR.x, y: h * 0.5, z: posR.z, w, h, d, yaw: p.yaw, col: skylineColors[Math.floor(rand() * skylineColors.length)] });
    }
    // 左側非海港段（C3、C5、C14 後方、C21 美術館豪宅天際線、C24/C27 內陸市區）補遠景大樓
    if (biome !== "harbor_expo" && biome !== "harbor_cruise" && biome !== "bay_viaduct" && biome !== "pier2_art") {
      const distL = 78 + rand() * 95;
      const h = biome === "totoro_tunnel" ? (28 + rand() * 44) : (18 + rand() * 34);
      const w = 18 + rand() * 20;
      const d = 16 + rand() * 16;
      const posL = p.pos.clone().addScaledVector(p.right, -distL);
      buildings.push({ x: posL.x, y: h * 0.5, z: posL.z, w, h, d, yaw: p.yaw, col: skylineColors[Math.floor(rand() * skylineColors.length)] });
    }
  }

  const bldGeo = new THREE.BoxGeometry(1, 1, 1);
  const facadeTex = makeBuildingFacadeTexture();
  const bldSideMat = new THREE.MeshLambertMaterial({ map: facadeTex, color: 0xffffff });
  const bldRoofMat = new THREE.MeshLambertMaterial({ color: 0xd8dde0 });
  const bldInst = new THREE.InstancedMesh(bldGeo, [bldSideMat, bldSideMat, bldRoofMat, bldRoofMat, bldSideMat, bldSideMat], buildings.length);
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
