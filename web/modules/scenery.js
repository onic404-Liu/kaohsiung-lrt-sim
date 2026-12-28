// 高雄輕軌 22.95 km 真實 OpenStreetMap 街景引擎（1,000 m 動態串流分塊）
// - 軌道：雙軌草皮帶、4 條真實鋼軌、C10–C12 愛河灣高架橋與橋墩
// - 街景：動態載入 web/data/chunks/c00.json ~ c22.json，依真實 OSM 多邊形輪廓擠出建築、鋪設真實道路與公園
// - 水域：載入 web/data/osm_water.json 繪製愛河與高雄港水體
// - 效能：每塊將同材質建築與道路合併為單一 BufferGeometry，僅顯示列車前後 ±1 塊（~2km），穩定 60 FPS！

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TOTAL_LENGTH, getPoseAtS, elevationAtS, wrapS } from "./route_top10.js";
import {
  makeGrassTrackTexture,
  makeBuildingFacadeTextures,
  makeWaterBumpTexture,
} from "./textures.js";
import { loadFoliageKit, buildInstancedFromPrototype } from "./asset_loader.js";
import { createNlscGroundSystem } from "./nlsc_tiles.js";

const CHUNK_SIZE = 1000.0;
const NUM_CHUNKS = Math.ceil(TOTAL_LENGTH / CHUNK_SIZE);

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

// 將 OSM 折線 [x0, z0, x1, z1, ...] 轉成平面道路帶狀幾何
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

// 將 OSM 平面多邊形 [x0, z0, ...] 轉成 THREE.Shape（shapeY = -z，rotateX(-PI/2) 後落回 (x, 0, z)！）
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

// 安全的 BufferGeometry 合併（統一轉非索引並只保留 position/normal/uv）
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

export function buildModularWorld(scene) {
  const worldRoot = new THREE.Group();
  scene.add(worldRoot);

  // 1. 覆蓋整個高雄市區的基礎地面（遠方備底）＋ 內政部國土測繪中心 NLSC PHOTO2 高解析空照衛星圖地表！
  const baseGround = new THREE.Mesh(
    new THREE.PlaneGeometry(16000, 16000),
    new THREE.MeshLambertMaterial({ color: 0xaab2aa })
  );
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = -0.30;
  baseGround.receiveShadow = true;
  worldRoot.add(baseGround);

  const nlscGround = createNlscGroundSystem(worldRoot, { layer: "PHOTO2" });

  // 共用材質庫
  const grassTex = makeGrassTrackTexture();
  grassTex.repeat.set(1, 1);
  const matGrass = new THREE.MeshLambertMaterial({ map: grassTex });
  const matRail = new THREE.MeshStandardMaterial({ color: 0x586670, roughness: 0.35, metalness: 0.72 });
  const matRoad = new THREE.MeshLambertMaterial({ color: 0x4f565e, transparent: true, opacity: 0.22, depthWrite: false });
  const matPark = new THREE.MeshLambertMaterial({ color: 0x679455, transparent: true, opacity: 0.18, depthWrite: false });
  const matViaduct = new THREE.MeshLambertMaterial({ color: 0xbac2c7 });
  const matPillar = new THREE.MeshLambertMaterial({ color: 0x9fa8ae });

  const facades = makeBuildingFacadeTextures();
  for (const ft of Object.values(facades)) {
    if (!ft) continue;
    ft.wrapS = THREE.RepeatWrapping;
    ft.wrapT = THREE.RepeatWrapping;
  }
  const matBuildingStyles = [
    new THREE.MeshLambertMaterial({ map: facades.residential, color: 0xf4f0e8 }), // 0 米白住宅
    new THREE.MeshLambertMaterial({ map: facades.shophouse, color: 0xe6e8ea }),   // 1 淺灰透天騎樓
    new THREE.MeshLambertMaterial({ map: facades.brick, color: 0xd99b82 }),       // 2 駁二暖磚紅倉庫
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
  fetch("./data/osm_water.json")
    .then((r) => r.json())
    .then((wdata) => {
      const geos = [];
      for (const flat of wdata.polys || []) {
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

  // 非同步載入 Blender 行道樹原型（點綴真實道路與草皮旁）
  let foliageKit = null;
  loadFoliageKit()
    .then((kit) => { foliageKit = kit; })
    .catch(() => {});

  // 3. 23 個 1,000 m 動態串流分塊（軌道＋真實 OSM 建築＋真實道路＋公園）
  const chunkStates = Array.from({ length: NUM_CHUNKS }, () => ({
    status: "idle", // idle | loading | ready
    group: null,
    treesAdded: false,
  }));

  function buildTrackForChunk(chIdx) {
    const g = new THREE.Group();
    const s0 = chIdx * CHUNK_SIZE;
    const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE + 5);

    // 雙軌草皮軌道帶（-6.8m ~ +1.5m）
    const grassGeo = buildRibbonGeometry(s0, s1, 5.0, -6.8, 1.5, 0.05);
    const grassMesh = new THREE.Mesh(grassGeo, matGrass);
    grassMesh.receiveShadow = true;
    g.add(grassMesh);

    // 4 條鋼軌合併為 1 個 Mesh（極致省 Draw Call）
    const railOffsets = [-0.72, 0.72, -5.35 - 0.72, -5.35 + 0.72];
    const railGeos = railOffsets.map((rOff) => buildRibbonGeometry(s0, s1, 5.0, rOff - 0.05, rOff + 0.05, 0.12));
    const mergedRails = safeMerge(railGeos);
    railGeos.forEach((rg) => rg.dispose());
    if (mergedRails) g.add(new THREE.Mesh(mergedRails, matRail));

    // 若此區段包含愛河灣高架橋（elevation > 0.3m），自動補上混凝土高架橋箱梁與橋墩！
    let hasBridge = false;
    for (let s = s0; s <= s1; s += 20) {
      if (elevationAtS(s) > 0.3) {
        hasBridge = true;
        break;
      }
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

    return g;
  }

  function addChunkTrees(chIdx, group) {
    if (!foliageKit || !foliageKit.Tree_Subtropical) return;
    const s0 = chIdx * CHUNK_SIZE;
    const s1 = Math.min(TOTAL_LENGTH, (chIdx + 1) * CHUNK_SIZE);
    const mats = [];
    const dummy = new THREE.Object3D();
    for (let s = s0 + 18; s < s1; s += 38) {
      if (elevationAtS(s) > 0.4) continue;
      const pose = getPoseAtS(s);
      for (const side of [-8.8, 3.6]) {
        dummy.position.set(
          pose.pos.x + pose.right.x * side,
          pose.pos.y,
          pose.pos.z + pose.right.z * side
        );
        dummy.rotation.set(0, ((s * 13 + side * 7) % 628) * 0.01, 0);
        const sc = 0.85 + ((s * 7) % 35) * 0.01;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        mats.push(dummy.matrix.clone());
      }
    }
    if (mats.length) {
      group.add(buildInstancedFromPrototype(foliageKit.Tree_Subtropical, mats, { castShadow: true, receiveShadow: true }));
    }
  }

  async function ensureChunkLoaded(chIdx) {
    const st = chunkStates[chIdx];
    if (st.status !== "idle") return;
    st.status = "loading";

    // 先同步建立軌道，確保畫面永不出現斷軌！
    const group = buildTrackForChunk(chIdx);
    worldRoot.add(group);
    st.group = group;

    try {
      const idStr = String(chIdx).padStart(2, "0");
      const resp = await fetch(`./data/chunks/c${idStr}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();

      // A. 合併真實 OSM 道路（每塊僅 1 個 Draw Call！）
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

      // B. 合併真實 OSM 公園綠地（每塊僅 1 個 Draw Call！）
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

      // C. 依 5 種高雄建築風格，將真實 OSM 多邊形輪廓擠出並合併（每塊最多 5 個 Draw Calls！）
      const bBuckets = [[], [], [], [], []];
      for (const [height, style, flat] of data.b || []) {
        const sh = flatToShape(flat);
        if (!sh) continue;
        const eg = new THREE.ExtrudeGeometry(sh, { depth: height, bevelEnabled: false });
        eg.rotateX(-Math.PI / 2);
        // 縮放 UV 讓建築立面窗戶比例貼近真實樓層（每 3.4m 一層）
        const uvAttr = eg.attributes.uv;
        if (uvAttr) {
          for (let i = 0; i < uvAttr.count; i++) {
            uvAttr.setXY(i, uvAttr.getX(i) * 0.08, uvAttr.getY(i) * 0.08);
          }
        }
        const sIdx = Math.max(0, Math.min(4, style | 0));
        bBuckets[sIdx].push(eg);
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
        addChunkTrees(chIdx, group);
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
    update(_dt, playerS = 0) {
      const s = wrapS(playerS);
      const curPose = getPoseAtS(s);
      nlscGround.update(curPose.pos.x, curPose.pos.z);
      const curChunk = Math.floor(s / CHUNK_SIZE) % NUM_CHUNKS;

      // 若行道樹原型剛載入完，補進已載入的周邊分塊
      if (foliageKit) {
        for (let off = -1; off <= 1; off++) {
          const idx = (curChunk + off + NUM_CHUNKS) % NUM_CHUNKS;
          const st = chunkStates[idx];
          if (st.group && !st.treesAdded) {
            addChunkTrees(idx, st.group);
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
