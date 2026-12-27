// 模組化街景庫（Three.js InstancedMesh + 連續帶狀幾何）
// 高效能建置 5.32 km 雙軌草皮／高架橋／馬路／海灣水岸／模組建築／龍貓隧道／雨豆樹廊道

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TOTAL_LENGTH, STATIONS, getPoseAtS, getBiomeAtS, elevationAtS } from "./route_top10.js";
import {
  makeGrassTrackTexture,
  makeAsphaltRoadTexture,
  makeBuildingFacadeTextures,
  makeFoliageCardTexture,
  makeWaterBumpTexture,
} from "./textures.js";
import { loadFoliageKit, loadBuildingsKit } from "./asset_loader.js";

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

  // 1. 廣域陸地底盤（柔和暖灰綠大地，接收動態日照陰影）
  const groundMat = new THREE.MeshLambertMaterial({ color: 0xbac4b4 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.32, -2600);
  ground.receiveShadow = true;
  worldGroup.add(ground);

  // 2. 自然草皮輕軌專用道（降飽和真實草叢紋理，接收陰影）
  const grassTex = makeGrassTrackTexture();
  const grassTrackMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  const grassA = new THREE.Mesh(buildRibbonGeometry(0, 1905, 4.0, -7.6, 2.2, 0.02), grassTrackMat);
  const grassB = new THREE.Mesh(buildRibbonGeometry(2715, TOTAL_LENGTH, 4.0, -7.6, 2.2, 0.02), grassTrackMat);
  grassA.receiveShadow = true;
  grassB.receiveShadow = true;
  worldGroup.add(grassA, grassB);

  // 沿線公園綠帶與海濱人行步道鋪面（自然灰石與草坪，接收陰影）
  const parkMat = new THREE.MeshLambertMaterial({ color: 0x6f8e5b });
  const plazaMat = new THREE.MeshLambertMaterial({ color: 0xc8cbc6 });
  const plazaSpecs = [
    [1020, 1960, 8, -30, -6.0, -0.06, plazaMat],
    [1880, 2050, 8, -95, 95, (s) => -elevationAtS(s) - 0.10, parkMat],
    [2210, 2730, 8, -95, 95, (s) => -elevationAtS(s) - 0.10, plazaMat],
    [2720, 3160, 8, -30, -6.0, -0.06, plazaMat],
    [3560, 4820, 10, -42, 42, -0.12, parkMat],
  ];
  for (const [s0, s1, stp, l, r, yf, mat] of plazaSpecs) {
    const m = new THREE.Mesh(buildRibbonGeometry(s0, s1, stp, l, r, yf), mat);
    m.receiveShadow = true;
    worldGroup.add(m);
  }

  // 雙側緣石（暖灰水泥條，略微投陰影；左側加寬容納島式月台與對向軌道）
  const curbMat = new THREE.MeshLambertMaterial({ color: 0xcfd4d0 });
  const curbL = new THREE.Mesh(buildExtrudedWall(0, TOTAL_LENGTH, 6, -7.75, 0, 0.22, 0.35), curbMat);
  const curbR = new THREE.Mesh(buildExtrudedWall(0, TOTAL_LENGTH, 6, 2.35, 0, 0.22, 0.35), curbMat);
  curbL.receiveShadow = true;
  curbR.receiveShadow = true;
  worldGroup.add(curbL, curbR);

  // 3. 雙向鋼軌（本車軌道 0m + 對向軌道 -5.35m，留出島式月台淨空，絕不穿模！）
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x8d99a3,
    metalness: 0.85,
    roughness: 0.22,
    envMapIntensity: 1.35,
  });
  const halfGauge = 0.7175;
  const railOffsets = [-halfGauge, halfGauge, -5.35 - halfGauge, -5.35 + halfGauge];
  for (const rOff of railOffsets) {
    const rGeo = buildExtrudedWall(0, TOTAL_LENGTH, 3.0, rOff, 0.03, 0.11, 0.09);
    const railMesh = new THREE.Mesh(rGeo, railMat);
    railMesh.receiveShadow = true;
    worldGroup.add(railMesh);
  }

  // 3B. 地面草皮軌道嵌入式混凝土枕木墊塊（高效率 InstancedMesh，每 1.35m 一支，避開高架與路口黃墊）
  const sleeperList = [];
  for (let s = 4; s < TOTAL_LENGTH - 4; s += 1.35) {
    if (s > 1898 && s < 2722) continue;
    if (isNearCrossing(s, signals, 1.5)) continue;
    sleeperList.push(s);
  }
  const sleeperGeo = new THREE.BoxGeometry(2.15, 0.04, 0.26);
  const sleeperMat = new THREE.MeshLambertMaterial({ color: 0xc2c7bf });
  const sleeperInst = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperList.length * 2);
  sleeperInst.receiveShadow = true;
  const slDummy = new THREE.Object3D();
  sleeperList.forEach((s, idx) => {
    const pose = getPoseAtS(s);
    // 順行軌 (0m)
    slDummy.position.set(pose.pos.x, 0.035, pose.pos.z);
    slDummy.rotation.set(0, pose.yaw, 0);
    slDummy.scale.set(1, 1, 1);
    slDummy.updateMatrix();
    sleeperInst.setMatrixAt(idx * 2, slDummy.matrix);
    // 逆行軌 (-5.35m)
    const pCcw = pose.pos.clone().addScaledVector(pose.right, -5.35);
    slDummy.position.set(pCcw.x, 0.035, pCcw.z);
    slDummy.updateMatrix();
    sleeperInst.setMatrixAt(idx * 2 + 1, slDummy.matrix);
  });
  worldGroup.add(sleeperInst);

  // 4. 伴行柏油車道（顆粒瀝青 + 磨損車轍 + 白色虛線，接收陰影）
  const roadTex = makeAsphaltRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.88, metalness: 0.04 });
  const crossRoadMat = new THREE.MeshStandardMaterial({ color: 0x454a51, roughness: 0.9, metalness: 0.04 });
  const roadRanges = [
    [0, 1910, 6, 3.2, 13.5],
    [2710, TOTAL_LENGTH, 6, 3.2, 13.5],
    [0, 1020, 6, -17.5, -8.4],
    [2710, 3260, 6, -17.5, -8.4],
    [4120, TOTAL_LENGTH, 6, -17.5, -8.4],
  ];
  for (const [s0, s1, stp, l, r] of roadRanges) {
    const rm = new THREE.Mesh(buildRibbonGeometry(s0, s1, stp, l, r, 0.0), roadMat);
    rm.receiveShadow = true;
    worldGroup.add(rm);
  }

  // 4B. 現代市區路燈桿（每 28m 一盞，InstancedMesh 高效繪製）
  const lampPositions = [];
  for (let s = 26; s < TOTAL_LENGTH - 26; s += 28) {
    if (s > 1890 && s < 2730) continue; // 高架段不放地面路燈
    if (isNearCrossing(s, signals, 14) || isNearStation(s, 26)) continue;
    const p = getPoseAtS(s);
    lampPositions.push({ pos: p.pos.clone().addScaledVector(p.right, 14.0), yaw: p.yaw, side: 1 });
    const b = getBiomeAtS(s);
    if (b !== "harbor_expo" && b !== "harbor_cruise") {
      lampPositions.push({ pos: p.pos.clone().addScaledVector(p.right, -18.0), yaw: p.yaw, side: -1 });
    }
  }
  const lampPoleMat = new THREE.MeshLambertMaterial({ color: 0x8d99a2 });
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff8de });
  const lampPoleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 6.8, 6), lampPoleMat, lampPositions.length);
  lampPoleInst.castShadow = true;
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

  // 5. 高架橋結構（C11 真愛碼頭跨愛河灣高架段 s=1900..2720，加寬容納島式月台與 -5.35m 對向軌道）
  const viaductMat = new THREE.MeshLambertMaterial({ color: 0xd4d9dd });
  const viaductMesh = new THREE.Mesh(buildExtrudedWall(1900, 2720, 4, -2.65, -1.15, 1.15, 11.2), viaductMat);
  viaductMesh.castShadow = true;
  viaductMesh.receiveShadow = true;
  worldGroup.add(viaductMesh);
  const railWallMat = new THREE.MeshLambertMaterial({ color: 0xe4e9ed });
  const vWallL = new THREE.Mesh(buildExtrudedWall(1900, 2720, 4, -8.1, 0, 1.15, 0.32), railWallMat);
  const vWallR = new THREE.Mesh(buildExtrudedWall(1900, 2720, 4, 2.75, 0, 1.15, 0.32), railWallMat);
  vWallL.castShadow = true;
  vWallL.receiveShadow = true;
  vWallR.castShadow = true;
  vWallR.receiveShadow = true;
  worldGroup.add(vWallL, vWallR);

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
    const c = p.pos.clone().addScaledVector(p.right, -2.65);
    dummy.position.set(c.x, c.y * 0.5 - 0.5, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, Math.max(0.2, c.y / 8.0), 1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx, dummy.matrix);
  });
  worldGroup.add(pierInst);

  // 6. 符合真實地形的水域與水泥護岸堤防（流動波紋 + 藍天環境反射，絕不在海中央開車！）
  const waterBump = makeWaterBumpTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1f7ba3,
    roughness: 0.14,
    metalness: 0.28,
    bumpMap: waterBump,
    bumpScale: 0.35,
    envMapIntensity: 1.45,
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
    const yellowPad = new THREE.Mesh(new THREE.PlaneGeometry(10.5, len), crossMat);
    yellowPad.rotation.x = -Math.PI / 2;
    yellowPad.rotation.z = pose.yaw;
    const padC = pose.pos.clone().addScaledVector(pose.right, -2.65);
    yellowPad.position.set(padC.x, 0.045, padC.z);
    worldGroup.add(yellowPad);

    // 右側伴行車道與左側車道白色斑馬線（提升高雄平交路口辨識度）
    const zebraGeo = new THREE.PlaneGeometry(0.55, 2.8);
    for (const zSide of [1, -1]) {
      const zS = zSide === 1 ? sig.stopS - 1.6 : sig.sEnd + 1.6;
      const pZ = getPoseAtS(zS);
      for (let off = 4.0; off <= 12.6; off += 1.35) {
        const stripe = new THREE.Mesh(zebraGeo, stopLineMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.rotation.z = pZ.yaw;
        const sp = pZ.pos.clone().addScaledVector(pZ.right, off);
        stripe.position.set(sp.x, 0.052, sp.z);
        worldGroup.add(stripe);
      }
      if (zS < 1010 || (zS > 2720 && zS < 3250) || zS > 4130) {
        for (let off = -16.6; off <= -9.2; off += 1.35) {
          const stripe = new THREE.Mesh(zebraGeo, stopLineMat);
          stripe.rotation.x = -Math.PI / 2;
          stripe.rotation.z = pZ.yaw;
          const sp = pZ.pos.clone().addScaledVector(pZ.right, off);
          stripe.position.set(sp.x, 0.052, sp.z);
          worldGroup.add(stripe);
        }
      }
    }

    // 順行白色停止線（0m 軌）
    const pStop = getPoseAtS(sig.stopS);
    const stopBar = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.55), stopLineMat);
    stopBar.rotation.x = -Math.PI / 2;
    stopBar.rotation.z = pStop.yaw;
    stopBar.position.set(pStop.pos.x, 0.055, pStop.pos.z);
    worldGroup.add(stopBar);

    // 逆行白色停止線（-5.35m 軌）
    const pStopCcw = getPoseAtS(sig.sEnd);
    const stopBarCcw = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.55), stopLineMat);
    stopBarCcw.rotation.x = -Math.PI / 2;
    stopBarCcw.rotation.z = pStopCcw.yaw;
    const stopPosCcw = pStopCcw.pos.clone().addScaledVector(pStopCcw.right, -5.35);
    stopBarCcw.position.set(stopPosCcw.x, 0.055, stopPosCcw.z);
    worldGroup.add(stopBarCcw);

    // 建立雙向各一支 3D 專用號誌燈柱（只面向各自方向來車，絕不再框到對向背面！）
    const buildDirSignalPole = (dir, poleS, rightOffset) => {
      const pPole = getPoseAtS(poleS);
      const poleGroup = new THREE.Group();
      const basePos = pPole.pos.clone().addScaledVector(pPole.right, rightOffset);
      poleGroup.position.copy(basePos);
      poleGroup.rotation.y = dir === 1 ? pPole.yaw : pPole.yaw + Math.PI;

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

      signalMeshes.push({
        sig,
        dir,
        matHor,
        matVer,
        matTri,
        worldHeadPos: basePos.clone().add(new THREE.Vector3(0, 3.65, 0)),
      });
    };

    buildDirSignalPole(1, sig.stopS + 1.5, 2.25);   // 順行專用（右側 +2.25m）
    buildDirSignalPole(-1, sig.sEnd - 1.5, -7.60);  // 逆行專用（逆行右側 -7.60m）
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
        treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -8.2), scale: 1.25 + rand() * 0.25, arch: 1, style: "totoro" });
        treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, 3.1), scale: 1.25 + rand() * 0.25, arch: -1, style: "totoro" });
        // 額外中段補密（4.75m 間隔）
        const pMid = getPoseAtS(s + 4.75);
        treePlacements.push({ pos: pMid.pos.clone().addScaledVector(pMid.right, -8.4), scale: 1.15 + rand() * 0.2, arch: 1, style: "totoro" });
        treePlacements.push({ pos: pMid.pos.clone().addScaledVector(pMid.right, 3.3), scale: 1.15 + rand() * 0.2, arch: -1, style: "totoro" });
      }
      continue;
    }

    // 大順二路雨豆樹綠廊（s=4840..5300）
    if (biome === "dashun_raintree") {
      const p = getPoseAtS(s);
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -8.3), scale: 1.35 + rand() * 0.22, arch: 0.6, style: "raintree" });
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
      treePlacements.push({ pos: p.pos.clone().addScaledVector(p.right, -8.8), scale: 0.85 + rand() * 0.3, arch: 0, style: "street" });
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

  // 樹幹 + 雙層有機樹冠 + 交叉透光葉片卡（告別單調幾何球！）
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.8, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x544030 });
  const crownGeo = new THREE.IcosahedronGeometry(2.35, 1);
  const crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const foliageTex = makeFoliageCardTexture();
  const leafCardGeo = new THREE.PlaneGeometry(5.6, 4.4);
  const leafCardMat = new THREE.MeshLambertMaterial({
    map: foliageTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    color: 0xffffff,
  });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePlacements.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);
  const crownTopInst = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);
  const leafCardInstA = new THREE.InstancedMesh(leafCardGeo, leafCardMat, treePlacements.length);
  const leafCardInstB = new THREE.InstancedMesh(leafCardGeo, leafCardMat, treePlacements.length);
  trunkInst.castShadow = true;
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  crownTopInst.castShadow = true;
  const colorTmp = new THREE.Color();

  treePlacements.forEach((t, i) => {
    const yawTree = rand() * Math.PI * 2;
    dummy.position.set(t.pos.x, t.pos.y + 1.8 * t.scale, t.pos.z);
    dummy.rotation.set(0, yawTree, t.arch * 0.14);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    const spreadX = t.style === "totoro" ? 1.7 : (t.style === "raintree" ? 1.8 : 1.08);
    const spreadY = t.style === "totoro" ? 0.85 : (t.style === "raintree" ? 0.65 : 0.75);
    const canopyY = t.style === "totoro" ? 4.5 * t.scale : 3.9 * t.scale;
    dummy.position.set(t.pos.x, t.pos.y + canopyY, t.pos.z);
    dummy.rotation.set(0, yawTree, 0);
    dummy.scale.set(t.scale * spreadX, t.scale * spreadY, t.scale * spreadX);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    const offX = (rand() - 0.5) * 0.9 * t.scale;
    const offZ = (rand() - 0.5) * 0.9 * t.scale;
    dummy.position.set(t.pos.x + offX, t.pos.y + canopyY + 1.3 * t.scale, t.pos.z + offZ);
    dummy.rotation.set(0.18, yawTree + 1.1, 0.12);
    dummy.scale.set(t.scale * spreadX * 0.72, t.scale * spreadY * 0.85, t.scale * spreadX * 0.72);
    dummy.updateMatrix();
    crownTopInst.setMatrixAt(i, dummy.matrix);

    // 兩片交叉的透光葉片裙邊，柔化樹冠外緣稜角！
    const cardScale = t.scale * (t.style === "totoro" ? 1.4 : (t.style === "raintree" ? 1.48 : 1.12));
    dummy.position.set(t.pos.x, t.pos.y + canopyY + 0.55 * t.scale, t.pos.z);
    dummy.rotation.set(0.14, yawTree, 0);
    dummy.scale.set(cardScale, cardScale, cardScale);
    dummy.updateMatrix();
    leafCardInstA.setMatrixAt(i, dummy.matrix);
    dummy.rotation.set(-0.14, yawTree + Math.PI * 0.5, 0);
    dummy.updateMatrix();
    leafCardInstB.setMatrixAt(i, dummy.matrix);

    // 更自然柔和的高雄亞熱帶綠（降低過度螢光飽和度）
    const baseH = t.style === "totoro" ? 0.27 : (t.style === "raintree" ? 0.28 : 0.29);
    const baseS = t.style === "totoro" ? 0.38 : 0.32;
    const baseL = t.style === "totoro" ? 0.33 : 0.32;
    colorTmp.setHSL(baseH + rand() * 0.035, baseS, baseL + rand() * 0.06);
    crownInst.setColorAt(i, colorTmp);
    leafCardInstA.setColorAt(i, colorTmp);
    colorTmp.setHSL(baseH - 0.015 + rand() * 0.03, baseS + 0.04, baseL + 0.09 + rand() * 0.05);
    crownTopInst.setColorAt(i, colorTmp);
    leafCardInstB.setColorAt(i, colorTmp);
  });
  crownInst.instanceColor.needsUpdate = true;
  crownTopInst.instanceColor.needsUpdate = true;
  leafCardInstA.instanceColor.needsUpdate = true;
  leafCardInstB.instanceColor.needsUpdate = true;
  worldGroup.add(trunkInst, crownInst, crownTopInst, leafCardInstA, leafCardInstB);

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

  // 4 款高雄建築立面分桶 InstancedMesh（玻璃商辦 / 陽台住宅 / 騎樓透天 / 紅磚倉庫）
  const bldGeo = new THREE.BoxGeometry(1, 1, 1);
  const facadeTexSet = makeBuildingFacadeTextures();
  const bldRoofMat = new THREE.MeshLambertMaterial({ color: 0xc8cdd0 });
  const styleBuckets = { commercial: [], residential: [], shophouse: [], brick: [] };

  buildings.forEach((b) => {
    let style = "residential";
    if (b.col === 0x9c5141 || b.col === 0xb37459 || b.col === 0xa35947) {
      style = "brick";
    } else if (b.h >= 30 && (b.col === 0xc2d1dc || b.col === 0xbac6d0 || b.col === 0xb8c2c8)) {
      style = "commercial";
    } else if (b.h <= 17) {
      style = "shophouse";
    }
    styleBuckets[style].push(b);
  });

  const styleMatConfigs = {
    commercial: { map: facadeTexSet.commercial, roughness: 0.25, metalness: 0.45, envMapIntensity: 1.3 },
    residential: { map: facadeTexSet.residential, roughness: 0.8, metalness: 0.05, envMapIntensity: 0.5 },
    shophouse: { map: facadeTexSet.shophouse, roughness: 0.85, metalness: 0.02, envMapIntensity: 0.4 },
    brick: { map: facadeTexSet.brick, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.35 },
  };

  for (const [style, list] of Object.entries(styleBuckets)) {
    if (!list.length) continue;
    const cfg = styleMatConfigs[style];
    const sideMat = new THREE.MeshStandardMaterial({
      map: cfg.map,
      roughness: cfg.roughness,
      metalness: cfg.metalness,
      envMapIntensity: cfg.envMapIntensity,
    });
    const inst = new THREE.InstancedMesh(bldGeo, [sideMat, sideMat, bldRoofMat, bldRoofMat, sideMat, sideMat], list.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    list.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.d, b.h, b.w);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      // 保留各立面貼圖原色再微調柔和明暗
      colorTmp.setHex(style === "brick" ? 0xffffff : b.col).lerp(new THREE.Color(0xffffff), 0.55);
      inst.setColorAt(i, colorTmp);
    });
    inst.instanceColor.needsUpdate = true;
    worldGroup.add(inst);
  }

  // 10. 晴朗高雄天空穹頂（緩慢飄動軟雲層 + 暖陽太陽耀光！）
  const skyGeo = new THREE.SphereGeometry(4800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2d6da8) },
      horizonColor: { value: new THREE.Color(0xdcebf6) },
      bottomColor: { value: new THREE.Color(0xc5d0c8) },
      sunDir: { value: new THREE.Vector3(0.46, 0.58, 0.28).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));

        // 暖陽與大氣光暈
        float sunDot = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.94, 0.80) * pow(sunDot, 12.0) * 0.28;
        col += vec3(1.0, 0.98, 0.90) * pow(sunDot, 220.0) * 0.9;

        // 緩慢飄動的立體柔邊雲層
        if (h > 0.03) {
          vec2 cuv = (d.xz / (h + 0.18)) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
          float c = fbm(cuv);
          float cloudMask = smoothstep(0.49, 0.78, c) * smoothstep(0.03, 0.22, h);
          vec3 cloudCol = mix(vec3(0.88, 0.92, 0.96), vec3(1.0, 0.99, 0.96), clamp(sunDot * 0.6 + 0.4, 0.0, 1.0));
          col = mix(col, cloudCol, cloudMask * 0.78);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  worldGroup.add(skyDome);

  // 11. 載入 Blender v8 精細植栽（軌道旁灌木綠籬＋大王椰子＋立體行道樹）與第一排立體高雄建築
  const blenderSceneryGroup = new THREE.Group();
  worldGroup.add(blenderSceneryGroup);

  loadFoliageKit()
    .then((kit) => {
      const fRand = mulberry32(8801);
      // 11A. 雙側緣石旁灌木綠籬（Shrub_Planter，大幅提升概念圖視覺層次！）
      if (kit.Shrub_Planter) {
        for (let s = 18; s < TOTAL_LENGTH - 18; s += 5.2) {
          if (s > 1895 && s < 2725) continue; // 高架段不放灌木
          if (isNearCrossing(s, signals, 10) || isNearStation(s, 26)) continue;
          const p = getPoseAtS(s);
          // 右側緣石 (+2.85m)
          const shR = kit.Shrub_Planter.clone(true);
          shR.position.copy(p.pos).addScaledVector(p.right, 2.85);
          shR.rotation.y = p.yaw;
          const scR = 0.85 + fRand() * 0.3;
          shR.scale.set(scR, scR, scR);
          blenderSceneryGroup.add(shR);
          // 左側緣石 (-8.15m)
          const b = getBiomeAtS(s);
          if (b !== "harbor_expo" && b !== "harbor_cruise") {
            const shL = kit.Shrub_Planter.clone(true);
            shL.position.copy(p.pos).addScaledVector(p.right, -8.15);
            shL.rotation.y = p.yaw + Math.PI;
            const scL = 0.85 + fRand() * 0.28;
            shL.scale.set(scL, scL, scL);
            blenderSceneryGroup.add(shL);
          }
        }
      }
      // 11B. 時代大道／港濱段大王椰子樹（Tree_RoyalPalm）＋ 亞熱帶立體行道樹（Tree_Subtropical）
      if (kit.Tree_Subtropical && kit.Tree_RoyalPalm) {
        // 隱藏原本的圓球 InstancedMesh 樹冠，改用 Blender 立體多枝樹冠！
        crownInst.visible = false;
        crownTopInst.visible = false;
        trunkInst.visible = false;
        leafCardInstA.visible = false;
        leafCardInstB.visible = false;

        for (let s = 24; s < TOTAL_LENGTH - 24; s += 14) {
          if (s > 1895 && s < 2725) continue;
          if (isNearCrossing(s, signals, 15) || isNearStation(s, 30)) continue;
          const b = getBiomeAtS(s);
          const p = getPoseAtS(s);
          const usePalm = b === "boulevard_mall" || b === "harbor_expo" || b === "harbor_cruise";
          const tpl = usePalm ? kit.Tree_RoyalPalm : kit.Tree_Subtropical;

          const tR = tpl.clone(true);
          tR.position.copy(p.pos).addScaledVector(p.right, 4.35);
          tR.rotation.y = fRand() * Math.PI * 2;
          const sc = (b === "totoro_tunnel" || b === "dashun_raintree") ? 1.32 + fRand() * 0.25 : 0.92 + fRand() * 0.26;
          tR.scale.set(sc, sc, sc);
          blenderSceneryGroup.add(tR);

          if (b !== "harbor_expo" && b !== "harbor_cruise") {
            const tL = tpl.clone(true);
            tL.position.copy(p.pos).addScaledVector(p.right, -9.0);
            tL.rotation.y = fRand() * Math.PI * 2;
            const scL = (b === "totoro_tunnel" || b === "dashun_raintree") ? 1.32 + fRand() * 0.25 : 0.92 + fRand() * 0.26;
            tL.scale.set(scL, scL, scL);
            blenderSceneryGroup.add(tL);
          }
        }
      }
    })
    .catch((err) => console.warn("Foliage GLB load fallback:", err));

  loadBuildingsKit()
    .then((bKit) => {
      const bRand = mulberry32(9902);
      const added = [];
      for (let s = 34; s < TOTAL_LENGTH - 34; s += 30) {
        const b = getBiomeAtS(s);
        if (b === "bay_viaduct" || b === "hamasen_park" || b === "totoro_tunnel") continue;
        if (s >= 490 && s <= 710) continue; // 保留給 C5 夢時代本館與摩天輪
        if (isNearCrossing(s, signals, 18)) continue;
        const p = getPoseAtS(s);

        const pickProto = () => {
          if (b === "pier2_art") return bKit.Bld_BrickWarehouse;
          if (b === "boulevard_mall" || b === "harbor_expo" || b === "harbor_cruise") {
            return bRand() > 0.45 ? bKit.Bld_GlassTower : bKit.Bld_BalconyRes;
          }
          return bRand() > 0.5 ? bKit.Bld_ArcadeMid : bKit.Bld_BalconyRes;
        };

        // 右側第一排立體 Blender 建築（面朝軌道）
        const protoR = pickProto();
        if (protoR && (!isNearStation(s, 36) || b === "dashun_raintree")) {
          const obj = protoR.clone(true);
          obj.position.copy(p.pos).addScaledVector(p.right, 23.5 + bRand() * 4.0);
          obj.rotation.y = p.yaw;
          obj.scale.set(0.9 + bRand() * 0.22, 0.85 + bRand() * 0.35, 0.9 + bRand() * 0.2);
          blenderSceneryGroup.add(obj);
          added.push(obj);
        }

        // 左側第一排立體 Blender 建築（避開海港與湖景）
        const protoL = pickProto();
        if (protoL && b !== "harbor_expo" && b !== "harbor_cruise" && b !== "love_river_heart" && !isNearStation(s, 42)) {
          const obj = protoL.clone(true);
          obj.position.copy(p.pos).addScaledVector(p.right, -(25.5 + bRand() * 4.0));
          obj.rotation.y = p.yaw + Math.PI;
          obj.scale.set(0.9 + bRand() * 0.22, 0.85 + bRand() * 0.32, 0.9 + bRand() * 0.2);
          blenderSceneryGroup.add(obj);
          added.push(obj);
        }
      }
      void added;
    })
    .catch((err) => console.warn("Buildings GLB load fallback:", err));

  return {
    worldGroup,
    skyDome,
    skyMat,
    signalMeshes,
    waterMat,
    leafCardInstA,
    leafCardInstB,
    update(dt) {
      skyMat.uniforms.uTime.value += dt;
      waterBump.offset.x = (waterBump.offset.x + dt * 0.025) % 1;
      waterBump.offset.y = (waterBump.offset.y + dt * 0.012) % 1;
    },
  };
}
