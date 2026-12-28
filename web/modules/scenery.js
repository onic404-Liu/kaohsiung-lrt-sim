// 高雄輕軌 22.95 km 真實 OpenStreetMap 全線升級街景引擎（1,000 m 動態串流分塊）
// - 地表：NLSC PHOTO2 四層超高清空照衛星地表（腳下 z=20 13cm 級 ~ 遠景 z=14）
// - 軌道：雙軌草皮帶、4 條真實鋼軌、全線連續 3D 雙軌混凝土枕木(InstancedMesh)、水泥路緣石、C10–C12 高架橋
// - 林蔭與照明：Blender 大王椰子樹＋雨豆樹喬木＋軌道灌木綠籬＋全線雙排現代路燈(InstancedMesh)
// - 路口：63 處真實 OSM 平交道實體五態白燈號誌柱（即時亮滅）＋黃色網狀禁停區＋白色停止線
// - 建築：真實 OSM 多邊形擠出＋針對 OSM 漏畫區段自動補齊高雄透天／商辦大樓（避開既有建築、高架與水域）

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TOTAL_LENGTH, getPoseAtS, elevationAtS, wrapS, signedLoopDelta } from "./route_top10.js";
import {
  makeGrassTrackTexture,
  makeBuildingFacadeTextures,
  makeWaterBumpTexture,
} from "./textures.js";
import { loadFoliageKit, buildInstancedFromPrototype } from "./asset_loader.js";
import { createNlscGroundSystem } from "./nlsc_tiles.js";

const CHUNK_SIZE = 1000.0;
const NUM_CHUNKS = Math.ceil(TOTAL_LENGTH / CHUNK_SIZE);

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

function buildRoadStripGeo(flatCoords, width, y = 0.025) {
  const n = Math.floor(flatCoords.length / 2);
  if (n < 2) return null;
  const hw = width * 0.5;
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  let distAcc = 0;

  for (let i = 0; i < n; i++) {
    const x = flatCoords[i * 2];
    const z = flatCoords[i * 2 + 1];
    let dx = 0;
    let dz = 0;
    if (i === 0) {
      dx = flatCoords[2] - x;
      dz = flatCoords[3] - z;
    } else if (i === n - 1) {
      dx = x - flatCoords[(i - 1) * 2];
      dz = z - flatCoords[(i - 1) * 2 + 1];
      distAcc += Math.hypot(dx, dz);
    } else {
      const dx1 = x - flatCoords[(i - 1) * 2];
      const dz1 = z - flatCoords[(i - 1) * 2 + 1];
      distAcc += Math.hypot(dx1, dz1);
      const dx2 = flatCoords[(i + 1) * 2] - x;
      const dz2 = flatCoords[(i + 1) * 2 + 1] - z;
      const l1 = Math.hypot(dx1, dz1) || 1;
      const l2 = Math.hypot(dx2, dz2) || 1;
      dx = dx1 / l1 + dx2 / l2;
      dz = dz1 / l1 + dz2 / l2;
    }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    pos.push(x - nx * hw, y, z - nz * hw, x + nx * hw, y, z + nz * hw);
    norm.push(0, 1, 0, 0, 1, 0);
    uv.push(0, distAcc * 0.08, 1, distAcc * 0.08);
    if (i < n - 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function flatToShape(flat) {
  const n = Math.floor(flat.length / 2);
  if (n < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(flat[0], -flat[1]);
  for (let i = 1; i < n; i++) {
    shape.lineTo(flat[i * 2], -flat[i * 2 + 1]);
  }
  shape.closePath();
  return shape;
}

function safeMerge(geos) {
  const clean = [];
  for (const g of geos) {
    if (!g) continue;
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (!ng.attributes.normal) ng.computeVertexNormals();
    if (!ng.attributes.uv) {
      const cnt = ng.attributes.position.count;
      ng.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    for (const k of Object.keys(ng.attributes)) {
      if (k !== "position" && k !== "normal" && k !== "uv") ng.deleteAttribute(k);
    }
    clean.push(ng);
  }
  if (!clean.length) return null;
  const merged = mergeGeometries(clean, false);
  clean.forEach((g) => g.dispose());
  return merged;
}

export function buildModularWorld(scene, signals = []) {
  const worldRoot = new THREE.Group();
  scene.add(worldRoot);

  // 1. 覆蓋整個高雄市區的基礎地面 ＋ 內政部國土測繪中心 NLSC PHOTO2 超高清空照地表
  const baseGround = new THREE.Mesh(
    new THREE.PlaneGeometry(16000, 16000),
    new THREE.MeshLambertMaterial({ color: 0xaab2aa })
  );
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = -0.30;
  baseGround.receiveShadow = true;
  worldRoot.add(baseGround);

  const nlscGround = createNlscGroundSystem(worldRoot, { layer: "PHOTO2" });

  // 共用幾何與材質
  const grassTex = makeGrassTrackTexture();
  grassTex.repeat.set(1, 1);
  const matGrass = new THREE.MeshLambertMaterial({ map: grassTex });
  const matRail = new THREE.MeshStandardMaterial({ color: 0x586670, roughness: 0.35, metalness: 0.72 });
  const matCurb = new THREE.MeshLambertMaterial({ color: 0xd0d5d8 });
  const matSleeper = new THREE.MeshStandardMaterial({ color: 0x5a5e60, roughness: 0.9 });
  const matRoad = new THREE.MeshLambertMaterial({ color: 0x4f565e, transparent: true, opacity: 0.22, depthWrite: false });
  const matPark = new THREE.MeshLambertMaterial({ color: 0x679455, transparent: true, opacity: 0.18, depthWrite: false });
  const matViaduct = new THREE.MeshLambertMaterial({ color: 0xbac2c7 });
  const matPillar = new THREE.MeshLambertMaterial({ color: 0x9fa8ae });
  const matLampPole = new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.38, metalness: 0.65 });
  const matLampHead = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const matYellowHatch = new THREE.MeshBasicMaterial({ color: 0xf4c41c, transparent: true, opacity: 0.52 });
  const matStopWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const matSigPost = new THREE.MeshStandardMaterial({ color: 0x262f38, roughness: 0.45, metalness: 0.5 });
  const matSigYellowBand = new THREE.MeshLambertMaterial({ color: 0xf4c41c });

  const geoSleeper = new THREE.BoxGeometry(2.05, 0.055, 0.22);
  const geoLampPole = new THREE.CylinderGeometry(0.065, 0.10, 6.2, 7);
  const geoLampHead = new THREE.BoxGeometry(0.75, 0.14, 0.26);

  const facades = makeBuildingFacadeTextures();
  for (const ft of Object.values(facades)) {
    if (!ft) continue;
    ft.wrapS = THREE.RepeatWrapping;
    ft.wrapT = THREE.RepeatWrapping;
  }
  const matBuildingStyles = [
    new THREE.MeshLambertMaterial({ map: facades.residential, color: 0xf4f0e8 }), // 0 米白住宅
    new THREE.MeshLambertMaterial({ map: facades.shophouse, color: 0xe6e8ea }),   // 1 淺灰透天騎樓
    new THREE.MeshLambertMaterial({ map: facades.brick, color: 0xd99b82 }),       // 2 暖磚紅倉庫
    new THREE.MeshLambertMaterial({ map: facades.commercial, color: 0xc2d8ea }),  // 3 藍灰玻璃帷幕
    new THREE.MeshLambertMaterial({ map: facades.residential, color: 0xebe0cc }), // 4 淺杏大樓
  ];

  // 2. 非同步載入高雄港／愛河真實水體多邊形
  const waterBump = makeWaterBumpTexture();
  const matWater = new THREE.MeshStandardMaterial({
    color: 0x2a7ea6,
    roughness: 0.25,
    metalness: 0.15,
    bumpMap: waterBump,
    bumpScale: 0.08,
  });
  let waterBoxes = [];
  fetch("./data/osm_water.json")
    .then((r) => r.json())
    .then((wdata) => {
      const geos = [];
      for (const flat of wdata.polys || []) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0; i < flat.length; i += 2) {
          if (flat[i] < minX) minX = flat[i];
          if (flat[i] > maxX) maxX = flat[i];
          if (flat[i + 1] < minZ) minZ = flat[i + 1];
          if (flat[i + 1] > maxZ) maxZ = flat[i + 1];
        }
        waterBoxes.push([minX - 18, maxX + 18, minZ - 18, maxZ + 18]);
        const sh = flatToShape(flat);
        if (!sh) continue;
        const g = new THREE.ShapeGeometry(sh);
        g.rotateX(-Math.PI / 2);
        g.translate(0, -0.15, 0);
        geos.push(g);
      }
      const merged = safeMerge(geos);
      geos.forEach((g) => g.dispose());
      if (merged) {
        const mesh = new THREE.Mesh(merged, matWater);
        mesh.receiveShadow = true;
        worldRoot.add(mesh);
      }
    })
    .catch((err) => console.warn("OSM water load failed:", err));

  function isNearWater(x, z) {
    for (const [x0, x1, z0, z1] of waterBoxes) {
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
    }
    return false;
  }

  let foliageKit = null;
  loadFoliageKit()
    .then((kit) => { foliageKit = kit; })
    .catch(() => {});

  // 供 app.js 即時驅動 63 處實體輕軌五態白燈號誌柱！
  const signalMeshes = [];

  function buildCrossingPropsForChunk(chIdx, group) {
    const s0 = chIdx * CHUNK_SIZE;
    const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE);
    for (const sig of signals) {
      if (sig.stopS < s0 || sig.stopS >= s1) continue;
      if (elevationAtS(sig.stopS) > 0.35) continue;

      const midS = wrapS(sig.stopS + 14);
      const poseMid = getPoseAtS(midS);

      // 路口黃色網狀禁停區
      const hatch = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 15.0), matYellowHatch);
      hatch.rotation.x = -Math.PI / 2;
      hatch.rotation.z = -poseMid.yaw;
      hatch.position.set(poseMid.pos.x + poseMid.right.x * -2.65, poseMid.pos.y + 0.065, poseMid.pos.z + poseMid.right.z * -2.65);
      group.add(hatch);

      // 順行與逆行各建一座實體輕軌五態白燈號誌柱＋白色停止線
      for (const dir of [1, -1]) {
        const stopS = dir === 1 ? sig.stopS : sig.sEnd;
        const sp = getPoseAtS(stopS);
        const trackOff = dir === 1 ? 0 : -5.35;
        const postSide = dir === 1 ? 2.15 : -7.45;

        const stopLine = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.45), matStopWhite);
        stopLine.rotation.x = -Math.PI / 2;
        stopLine.rotation.z = -sp.yaw;
        stopLine.position.set(sp.pos.x + sp.right.x * trackOff, sp.pos.y + 0.075, sp.pos.z + sp.right.z * trackOff);
        group.add(stopLine);

        const poleGroup = new THREE.Group();
        poleGroup.position.set(sp.pos.x + sp.right.x * postSide, sp.pos.y, sp.pos.z + sp.right.z * postSide);
        poleGroup.rotation.y = dir === 1 ? sp.yaw : sp.yaw + Math.PI;

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 3.8, 8), matSigPost);
        pole.position.y = 1.9;
        poleGroup.add(pole);

        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.7, 8), matSigYellowBand);
        band.position.y = 1.1;
        poleGroup.add(band);

        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.84, 0.24), matSigPost);
        housing.position.set(0, 3.55, 0);
        poleGroup.add(housing);

        const matHor = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const matVer = new THREE.MeshBasicMaterial({ color: 0x20252a });
        const matTri = new THREE.MeshBasicMaterial({ color: 0x20252a });

        const barHor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 0.04), matHor);
        barHor.position.set(0, 3.42, 0.13);
        const barVer = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.30, 0.04), matVer);
        barVer.position.set(0, 3.42, 0.135);
        const triDot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.04), matTri);
        triDot.position.set(0, 3.76, 0.13);
        poleGroup.add(barHor, barVer, triDot);

        group.add(poleGroup);

        const worldHeadPos = new THREE.Vector3(
          poleGroup.position.x,
          poleGroup.position.y + 3.55,
          poleGroup.position.z
        );
        signalMeshes.push({ sig, dir, matHor, matVer, matTri, worldHeadPos });
      }
    }
  }

  const chunkStates = Array.from({ length: NUM_CHUNKS }, () => ({
    status: "idle",
    group: null,
    treesAdded: false,
  }));

  function buildTrackForChunk(chIdx) {
    const g = new THREE.Group();
    const s0 = chIdx * CHUNK_SIZE;
    const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE + 5);

    // 1. 雙軌草皮軌道帶（-6.8m ~ +1.5m）
    const grassGeo = buildRibbonGeometry(s0, s1, 5.0, -6.8, 1.5, 0.05);
    const grassMesh = new THREE.Mesh(grassGeo, matGrass);
    grassMesh.receiveShadow = true;
    g.add(grassMesh);

    // 2. 兩側立體淺灰水泥路緣石（區隔軌道草皮與空照柏油路，合併為 1 個 Mesh！）
    const curbGeos = [
      buildRibbonGeometry(s0, s1, 5.0, -7.12, -6.78, 0.14),
      buildRibbonGeometry(s0, s1, 5.0, 1.48, 1.82, 0.14),
    ];
    const mergedCurbs = safeMerge(curbGeos);
    curbGeos.forEach((cg) => cg.dispose());
    if (mergedCurbs) g.add(new THREE.Mesh(mergedCurbs, matCurb));

    // 3. 4 條真實鋼軌合併為 1 個 Mesh
    const railOffsets = [-0.72, 0.72, -5.35 - 0.72, -5.35 + 0.72];
    const railGeos = railOffsets.map((rOff) => buildRibbonGeometry(s0, s1, 5.0, rOff - 0.05, rOff + 0.05, 0.12));
    const mergedRails = safeMerge(railGeos);
    railGeos.forEach((rg) => rg.dispose());
    if (mergedRails) g.add(new THREE.Mesh(mergedRails, matRail));

    // 4. 全線連續 3D 雙軌混凝土枕木（每 1.6m 一根，單一 InstancedMesh 僅 1 Draw Call！）
    const dummy = new THREE.Object3D();
    const slMats = [];
    for (let s = s0; s < s1; s += 1.6) {
      const pose = getPoseAtS(s);
      for (const tx of [0, -5.35]) {
        dummy.position.set(pose.pos.x + pose.right.x * tx, pose.pos.y + 0.072, pose.pos.z + pose.right.z * tx);
        dummy.rotation.set(0, pose.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        slMats.push(dummy.matrix.clone());
      }
    }
    if (slMats.length) {
      const slInst = new THREE.InstancedMesh(geoSleeper, matSleeper, slMats.length);
      slInst.receiveShadow = true;
      for (let i = 0; i < slMats.length; i++) slInst.setMatrixAt(i, slMats[i]);
      slInst.instanceMatrix.needsUpdate = true;
      g.add(slInst);
    }

    // 5. 全線雙排現代造型路燈（每 36m 一對，2 個 InstancedMesh 僅 2 Draw Calls！）
    const poleMats = [];
    const headMats = [];
    for (let s = s0 + 14; s < s1; s += 36) {
      if (elevationAtS(s) > 0.35) continue;
      const pose = getPoseAtS(s);
      for (const lx of [-8.0, 3.2]) {
        dummy.position.set(pose.pos.x + pose.right.x * lx, pose.pos.y + 3.1, pose.pos.z + pose.right.z * lx);
        dummy.rotation.set(0, pose.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMats.push(dummy.matrix.clone());

        const hOff = lx > 0 ? lx - 0.65 : lx + 0.65;
        dummy.position.set(pose.pos.x + pose.right.x * hOff, pose.pos.y + 6.1, pose.pos.z + pose.right.z * hOff);
        dummy.updateMatrix();
        headMats.push(dummy.matrix.clone());
      }
    }
    if (poleMats.length) {
      const pInst = new THREE.InstancedMesh(geoLampPole, matLampPole, poleMats.length);
      const hInst = new THREE.InstancedMesh(geoLampHead, matLampHead, headMats.length);
      for (let i = 0; i < poleMats.length; i++) {
        pInst.setMatrixAt(i, poleMats[i]);
        hInst.setMatrixAt(i, headMats[i]);
      }
      pInst.instanceMatrix.needsUpdate = true;
      hInst.instanceMatrix.needsUpdate = true;
      g.add(pInst, hInst);
    }

    // 6. 高架橋箱梁與橋墩（C10–C12 愛河灣段）
    let hasBridge = false;
    for (let s = s0; s <= s1; s += 20) {
      if (elevationAtS(s) > 0.3) { hasBridge = true; break; }
    }
    if (hasBridge) {
      const deckGeo = buildRibbonGeometry(s0, s1, 5.0, -7.2, 1.9, (s) => (elevationAtS(s) > 0.2 ? -0.35 : -1.2));
      g.add(new THREE.Mesh(deckGeo, matViaduct));
      const pillarGeos = [];
      for (let s = s0; s < s1; s += 32) {
        const y = elevationAtS(s);
        if (y > 1.0) {
          const pose = getPoseAtS(s);
          const col = new THREE.CylinderGeometry(0.65, 0.8, y, 8);
          col.translate(pose.pos.x + pose.right.x * -2.65, y * 0.5 - 0.35, pose.pos.z + pose.right.z * -2.65);
          pillarGeos.push(col);
        }
      }
      const mergedPillars = safeMerge(pillarGeos);
      pillarGeos.forEach((pg) => pg.dispose());
      if (mergedPillars) g.add(new THREE.Mesh(mergedPillars, matPillar));
    }

    // 7. 該區段所有真實 OSM 平交道實體五態白燈號誌柱＋網狀線＋停止線
    buildCrossingPropsForChunk(chIdx, g);

    return g;
  }

  function addChunkFoliage(chIdx, group) {
    if (!foliageKit) return;
    const s0 = chIdx * CHUNK_SIZE;
    const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE);
    const rand = mulberry32(chIdx * 7919 + 101);
    const dummy = new THREE.Object3D();

    const treeMats = [];
    const palmMats = [];
    const shrubMats = [];

    // 避開平交道 ±18m 不種樹或灌木
    const nearCrossing = (s) => signals.some((sig) => Math.abs(signedLoopDelta(s, sig.stopS + 14)) < 20);

    for (let s = s0 + 12; s < s1; s += 24) {
      if (elevationAtS(s) > 0.4 || nearCrossing(s)) continue;
      const pose = getPoseAtS(s);
      for (const side of [-8.8, 3.8]) {
        const px = pose.pos.x + pose.right.x * side;
        const pz = pose.pos.z + pose.right.z * side;
        if (isNearWater(px, pz)) continue;
        dummy.position.set(px, pose.pos.y, pz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const sc = 0.82 + rand() * 0.36;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        if (foliageKit.Tree_RoyalPalm && rand() < 0.32) {
          palmMats.push(dummy.matrix.clone());
        } else if (foliageKit.Tree_Subtropical) {
          treeMats.push(dummy.matrix.clone());
        }
      }
    }

    // 軌道旁點綴矮灌木花台（每 16m 一叢，不投射陰影超省效能！）
    if (foliageKit.Shrub_Planter) {
      for (let s = s0 + 8; s < s1; s += 16) {
        if (elevationAtS(s) > 0.4 || nearCrossing(s)) continue;
        const pose = getPoseAtS(s);
        for (const side of [-7.5, 2.35]) {
          if (rand() < 0.35) continue;
          dummy.position.set(pose.pos.x + pose.right.x * side, pose.pos.y, pose.pos.z + pose.right.z * side);
          dummy.rotation.set(0, pose.yaw + (rand() - 0.5) * 0.4, 0);
          dummy.scale.set(0.85, 0.75 + rand() * 0.3, 0.9);
          dummy.updateMatrix();
          shrubMats.push(dummy.matrix.clone());
        }
      }
    }

    if (treeMats.length && foliageKit.Tree_Subtropical) {
      group.add(buildInstancedFromPrototype(foliageKit.Tree_Subtropical, treeMats, { castShadow: true, receiveShadow: true }));
    }
    if (palmMats.length && foliageKit.Tree_RoyalPalm) {
      group.add(buildInstancedFromPrototype(foliageKit.Tree_RoyalPalm, palmMats, { castShadow: true, receiveShadow: true }));
    }
    if (shrubMats.length && foliageKit.Shrub_Planter) {
      group.add(buildInstancedFromPrototype(foliageKit.Shrub_Planter, shrubMats, { castShadow: false, receiveShadow: true }));
    }
  }

  async function ensureChunkLoaded(chIdx) {
    const st = chunkStates[chIdx];
    if (st.status !== "idle") return;
    st.status = "loading";

    const group = buildTrackForChunk(chIdx);
    worldRoot.add(group);
    st.group = group;

    try {
      const idStr = String(chIdx).padStart(2, "0");
      const resp = await fetch(`./data/chunks/c${idStr}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();

      // A. 真實 OSM 道路（微透明與空照圖融合）
      const roadGeos = [];
      for (const [w, flat] of data.r || []) {
        const rg = buildRoadStripGeo(flat, w, 0.025);
        if (rg) roadGeos.push(rg);
      }
      const mergedRoads = safeMerge(roadGeos);
      roadGeos.forEach((g) => g.dispose());
      if (mergedRoads) {
        const rm = new THREE.Mesh(mergedRoads, matRoad);
        rm.receiveShadow = true;
        group.add(rm);
      }

      // B. 真實 OSM 公園
      const parkGeos = [];
      for (const flat of data.p || []) {
        const sh = flatToShape(flat);
        if (!sh) continue;
        const pg = new THREE.ShapeGeometry(sh);
        pg.rotateX(-Math.PI / 2);
        pg.translate(0, 0.01, 0);
        parkGeos.push(pg);
      }
      const mergedParks = safeMerge(parkGeos);
      parkGeos.forEach((g) => g.dispose());
      if (mergedParks) {
        const pm = new THREE.Mesh(mergedParks, matPark);
        pm.receiveShadow = true;
        group.add(pm);
      }

      // C. 真實 OSM 多邊形建築擠出 + 記錄中心點供「OSM 空白街區智慧補齊」避讓！
      const bBuckets = [[], [], [], [], []];
      const existingCenters = [];
      for (const [height, style, flat] of data.b || []) {
        const sh = flatToShape(flat);
        if (!sh) continue;
        let cx = 0, cz = 0;
        const n = Math.floor(flat.length / 2);
        for (let i = 0; i < n; i++) { cx += flat[i * 2]; cz += flat[i * 2 + 1]; }
        existingCenters.push([cx / n, cz / n]);

        const eg = new THREE.ExtrudeGeometry(sh, { depth: height, bevelEnabled: false });
        eg.rotateX(-Math.PI / 2);
        const uvAttr = eg.attributes.uv;
        if (uvAttr) {
          for (let i = 0; i < uvAttr.count; i++) {
            uvAttr.setXY(i, uvAttr.getX(i) * 0.08, uvAttr.getY(i) * 0.08);
          }
        }
        bBuckets[Math.max(0, Math.min(4, style | 0))].push(eg);
      }

      // D. 智慧補齊 OSM 漏畫建築的空白街區（避開既有 OSM 建築 24m 內、高架橋與水域，0 額外 Draw Call！）
      const rand = mulberry32(chIdx * 4099 + 37);
      const s0 = chIdx * CHUNK_SIZE;
      const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE);
      const hasExistingNear = (x, z) => {
        for (const [ex, ez] of existingCenters) {
          const dx = x - ex, dz = z - ez;
          if (dx * dx + dz * dz < 26 * 26) return true;
        }
        return false;
      };

      for (let s = s0 + 18; s < s1; s += 30) {
        if (elevationAtS(s) > 0.35) continue;
        const pose = getPoseAtS(s);
        for (const sideSign of [-1, 1]) {
          const distSide = sideSign > 0 ? (25 + rand() * 14) : -(30 + rand() * 14);
          const bx = pose.pos.x + pose.right.x * distSide;
          const bz = pose.pos.z + pose.right.z * distSide;
          if (isNearWater(bx, bz) || hasExistingNear(bx, bz)) continue;

          const bw = 11 + rand() * 9;
          const bd = 14 + rand() * 11;
          const bh = rand() < 0.35 ? (22 + rand() * 18) : (10 + rand() * 10);
          const box = new THREE.BoxGeometry(bw, bh, bd);
          // 縮放 UV 讓窗格密度與真實樓層一致
          const uv = box.attributes.uv;
          for (let i = 0; i < uv.count; i++) {
            uv.setXY(i, uv.getX(i) * (bw / 10), uv.getY(i) * (bh / 14));
          }
          box.rotateY(pose.yaw);
          box.translate(bx, bh * 0.5, bz);
          const styleIdx = bh > 26 ? 3 : (rand() < 0.4 ? 1 : (rand() < 0.7 ? 0 : 4));
          bBuckets[styleIdx].push(box);
          existingCenters.push([bx, bz]);
        }
      }

      bBuckets.forEach((geos, sIdx) => {
        if (!geos.length) return;
        const merged = safeMerge(geos);
        geos.forEach((g) => g.dispose());
        if (merged) {
          const bm = new THREE.Mesh(merged, matBuildingStyles[sIdx]);
          bm.castShadow = true;
          bm.receiveShadow = true;
          group.add(bm);
        }
      });

      if (foliageKit && !st.treesAdded) {
        addChunkFoliage(chIdx, group);
        st.treesAdded = true;
      }
      st.status = "ready";
    } catch (err) {
      console.warn(`Chunk c${chIdx} load error:`, err);
      st.status = "ready";
    }
  }

  let lastCurChunk = -1;
  return {
    root: worldRoot,
    signalMeshes,
    update(_dt, playerS = 0) {
      const s = wrapS(playerS);
      const curPose = getPoseAtS(s);
      nlscGround.update(curPose.pos.x, curPose.pos.z);

      const curChunk = Math.floor(s / CHUNK_SIZE) % NUM_CHUNKS;

      if (foliageKit) {
        for (let off = -1; off <= 1; off++) {
          const idx = (curChunk + off + NUM_CHUNKS) % NUM_CHUNKS;
          const st = chunkStates[idx];
          if (st.group && !st.treesAdded) {
            addChunkFoliage(idx, st.group);
            st.treesAdded = true;
          }
        }
      }

      if (curChunk === lastCurChunk) return;
      lastCurChunk = curChunk;

      const activeSet = new Set([
        (curChunk - 1 + NUM_CHUNKS) % NUM_CHUNKS,
        curChunk,
        (curChunk + 1) % NUM_CHUNKS,
      ]);

      for (let i = 0; i < NUM_CHUNKS; i++) {
        const st = chunkStates[i];
        if (activeSet.has(i)) {
          if (st.status === "idle") ensureChunkLoaded(i);
          if (st.group) st.group.visible = true;
        } else if (st.group) {
          st.group.visible = false;
        }
      }
    },
  };
}
