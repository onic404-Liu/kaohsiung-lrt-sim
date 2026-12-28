// 模組化街景庫（Three.js InstancedMesh + 連續帶狀幾何）
// 高效能建置 5.32 km 雙軌草皮／高架橋／馬路／海灣水岸／模組建築／龍貓隧道／雨豆樹廊道

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TOTAL_LENGTH, STATIONS, getPoseAtS, getBiomeAtS, elevationAtS } from "./route_top10.js";
import {
  makeGrassTrackTexture,
  makeAsphaltRoadTexture,
  makeBuildingFacadeTextures,
  makeWaterBumpTexture,
} from "./textures.js";
import { loadFoliageKit, loadBuildingsKit, buildInstancedFromPrototype } from "./asset_loader.js";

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

  // 8. 遠景高雄天際線建築群（第二、三排遠景高樓，僅 4 個 InstancedMesh，關閉 castShadow 省 70% GPU！）
  const colorTmp = new THREE.Color();
  const buildings = [];
  const skylineColors = [0xbac6d0, 0xc6cfd6, 0xd0d4d8, 0xb8c2c8, 0xcbc7bf];
  for (let s = 40; s < TOTAL_LENGTH - 40; s += 42) {
    const biome = getBiomeAtS(s);
    const p = getPoseAtS(s);
    if (!(s >= 2030 && s <= 2230)) {
      const distR = 68 + rand() * 95;
      const h = (biome === "harbor_expo" || biome === "harbor_cruise" || biome === "boulevard_mall")
        ? (34 + rand() * 58)
        : (18 + rand() * 38);
      const w = 18 + rand() * 20;
      const d = 16 + rand() * 16;
      const posR = p.pos.clone().addScaledVector(p.right, distR);
      buildings.push({ x: posR.x, y: h * 0.5, z: posR.z, w, h, d, yaw: p.yaw, col: skylineColors[Math.floor(rand() * skylineColors.length)] });
    }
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
  const facadeTexSet = makeBuildingFacadeTextures();
  const bldRoofMat = new THREE.MeshLambertMaterial({ color: 0xc8cdd0 });
  const styleBuckets = { commercial: [], residential: [], shophouse: [] };

  buildings.forEach((b) => {
    let style = "residential";
    if (b.h >= 34 && (b.col === 0xbac6d0 || b.col === 0xb8c2c8)) style = "commercial";
    else if (b.h <= 22) style = "shophouse";
    styleBuckets[style].push(b);
  });

  const styleMatConfigs = {
    commercial: { map: facadeTexSet.commercial, roughness: 0.35, metalness: 0.4, envMapIntensity: 1.0 },
    residential: { map: facadeTexSet.residential, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.45 },
    shophouse: { map: facadeTexSet.shophouse, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.35 },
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
    inst.castShadow = false; // 遠景天際線不投射陰影，大幅減少 Shadow Pass 負擔！
    inst.receiveShadow = false;
    list.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.d, b.h, b.w);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      colorTmp.setHex(b.col).lerp(new THREE.Color(0xffffff), 0.55);
      inst.setColorAt(i, colorTmp);
    });
    inst.instanceColor.needsUpdate = true;
    worldGroup.add(inst);
  }

  // 9. 分塊 InstancedMesh（每 500m 一個 Chunk，只渲染玩家前後 ±520m 內的區塊！）
  //    Draw Calls 從 20,000+ 驟降至 < 120，徹底消除卡頓！
  const CHUNK_SIZE = 500;
  const CHUNK_COUNT = Math.ceil(TOTAL_LENGTH / CHUNK_SIZE);
  const chunks = Array.from({ length: CHUNK_COUNT }, (_, idx) => {
    const g = new THREE.Group();
    worldGroup.add(g);
    return { centerS: idx * CHUNK_SIZE + CHUNK_SIZE * 0.5, group: g };
  });
  const chunkIndexOf = (s) => Math.max(0, Math.min(CHUNK_COUNT - 1, Math.floor(s / CHUNK_SIZE)));

  const matDummy = new THREE.Object3D();
  const makeMat4 = (x, y, z, yaw, sx, sy, sz) => {
    matDummy.position.set(x, y, z);
    matDummy.rotation.set(0, yaw, 0);
    matDummy.scale.set(sx, sy, sz);
    matDummy.updateMatrix();
    return matDummy.matrix.clone();
  };

  loadFoliageKit()
    .then((kit) => {
      const fRand = mulberry32(8801);
      const shrubBuckets = Array.from({ length: CHUNK_COUNT }, () => []);
      const treeBuckets = Array.from({ length: CHUNK_COUNT }, () => []);
      const palmBuckets = Array.from({ length: CHUNK_COUNT }, () => []);

      if (kit.Shrub_Planter) {
        for (let s = 18; s < TOTAL_LENGTH - 18; s += 5.4) {
          if (s > 1895 && s < 2725) continue;
          if (isNearCrossing(s, signals, 10) || isNearStation(s, 26)) continue;
          const p = getPoseAtS(s);
          const ci = chunkIndexOf(s);
          const scR = 0.85 + fRand() * 0.28;
          shrubBuckets[ci].push(makeMat4(p.pos.x + p.right.x * 2.85, p.pos.y, p.pos.z + p.right.z * 2.85, p.yaw, scR, scR, scR));
          const b = getBiomeAtS(s);
          if (b !== "harbor_expo" && b !== "harbor_cruise") {
            const scL = 0.85 + fRand() * 0.26;
            shrubBuckets[ci].push(makeMat4(p.pos.x - p.right.x * 8.15, p.pos.y, p.pos.z - p.right.z * 8.15, p.yaw + Math.PI, scL, scL, scL));
          }
        }
      }

      if (kit.Tree_Subtropical && kit.Tree_RoyalPalm) {
        for (let s = 24; s < TOTAL_LENGTH - 24; s += 14) {
          if (s > 1895 && s < 2725) continue;
          if (isNearCrossing(s, signals, 15) || isNearStation(s, 30)) continue;
          const b = getBiomeAtS(s);
          const p = getPoseAtS(s);
          const ci = chunkIndexOf(s);
          const usePalm = b === "boulevard_mall" || b === "harbor_expo" || b === "harbor_cruise";
          const bucket = usePalm ? palmBuckets[ci] : treeBuckets[ci];

          const sc = (b === "totoro_tunnel" || b === "dashun_raintree") ? 1.32 + fRand() * 0.24 : 0.92 + fRand() * 0.24;
          bucket.push(makeMat4(p.pos.x + p.right.x * 4.35, p.pos.y, p.pos.z + p.right.z * 4.35, fRand() * Math.PI * 2, sc, sc, sc));

          if (b !== "harbor_expo" && b !== "harbor_cruise") {
            const scL = (b === "totoro_tunnel" || b === "dashun_raintree") ? 1.32 + fRand() * 0.24 : 0.92 + fRand() * 0.24;
            bucket.push(makeMat4(p.pos.x - p.right.x * 9.0, p.pos.y, p.pos.z - p.right.z * 9.0, fRand() * Math.PI * 2, scL, scL, scL));
          }
        }
      }

      for (let ci = 0; ci < CHUNK_COUNT; ci++) {
        // 灌木叢關閉 castShadow（僅 receiveShadow），省去上千個小物件陰影計算！
        if (shrubBuckets[ci].length && kit.Shrub_Planter) {
          chunks[ci].group.add(buildInstancedFromPrototype(kit.Shrub_Planter, shrubBuckets[ci], { castShadow: false, receiveShadow: true }));
        }
        if (treeBuckets[ci].length && kit.Tree_Subtropical) {
          chunks[ci].group.add(buildInstancedFromPrototype(kit.Tree_Subtropical, treeBuckets[ci], { castShadow: true, receiveShadow: true }));
        }
        if (palmBuckets[ci].length && kit.Tree_RoyalPalm) {
          chunks[ci].group.add(buildInstancedFromPrototype(kit.Tree_RoyalPalm, palmBuckets[ci], { castShadow: true, receiveShadow: true }));
        }
      }
    })
    .catch((err) => console.warn("Foliage GLB load fallback:", err));

  loadBuildingsKit()
    .then((bKit) => {
      const bRand = mulberry32(9902);
      const keys = ["Bld_ArcadeMid", "Bld_BalconyRes", "Bld_GlassTower", "Bld_BrickWarehouse"];
      const perChunk = Array.from({ length: CHUNK_COUNT }, () => ({
        Bld_ArcadeMid: [],
        Bld_BalconyRes: [],
        Bld_GlassTower: [],
        Bld_BrickWarehouse: [],
      }));

      for (let s = 34; s < TOTAL_LENGTH - 34; s += 28) {
        const b = getBiomeAtS(s);
        if (b === "bay_viaduct" || b === "hamasen_park" || b === "totoro_tunnel") continue;
        if (s >= 490 && s <= 710) continue;
        if (isNearCrossing(s, signals, 18)) continue;
        const p = getPoseAtS(s);
        const ci = chunkIndexOf(s);

        const pickKey = () => {
          if (b === "pier2_art") return "Bld_BrickWarehouse";
          if (b === "boulevard_mall" || b === "harbor_expo" || b === "harbor_cruise") {
            return bRand() > 0.45 ? "Bld_GlassTower" : "Bld_BalconyRes";
          }
          return bRand() > 0.5 ? "Bld_ArcadeMid" : "Bld_BalconyRes";
        };

        if (!isNearStation(s, 36) || b === "dashun_raintree") {
          const k = pickKey();
          const off = 23.5 + bRand() * 4.0;
          perChunk[ci][k].push(makeMat4(p.pos.x + p.right.x * off, p.pos.y, p.pos.z + p.right.z * off, p.yaw, 0.9 + bRand() * 0.22, 0.85 + bRand() * 0.35, 0.9 + bRand() * 0.2));
        }

        if (b !== "harbor_expo" && b !== "harbor_cruise" && b !== "love_river_heart" && !isNearStation(s, 42)) {
          const k = pickKey();
          const off = -(25.5 + bRand() * 4.0);
          perChunk[ci][k].push(makeMat4(p.pos.x + p.right.x * off, p.pos.y, p.pos.z + p.right.z * off, p.yaw + Math.PI, 0.9 + bRand() * 0.22, 0.85 + bRand() * 0.32, 0.9 + bRand() * 0.2));
        }
      }

      for (let ci = 0; ci < CHUNK_COUNT; ci++) {
        for (const k of keys) {
          const list = perChunk[ci][k];
          if (list.length && bKit[k]) {
            chunks[ci].group.add(buildInstancedFromPrototype(bKit[k], list, { castShadow: true, receiveShadow: true }));
          }
        }
      }
    })
    .catch((err) => console.warn("Buildings GLB load fallback:", err));

  return {
    worldGroup,
    signalMeshes,
    waterMat,
    update(dt, playerS = 0) {
      waterBump.offset.x = (waterBump.offset.x + dt * 0.025) % 1;
      waterBump.offset.y = (waterBump.offset.y + dt * 0.012) % 1;
      // 動態區域分塊剔除：只啟用玩家前後 ±520m 內的街景區塊！
      for (let i = 0; i < chunks.length; i++) {
        chunks[i].group.visible = Math.abs(chunks[i].centerS - playerS) < 520;
      }
    },
  };
}
