import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { DistrictSpec, TrackData } from "./types.ts";
import { makeCyberBuildingTexture } from "./visuals.ts";

// 城市真實地面下沉至 -320m，讓高空軌道（y = 6m ~ 66m）享有 326m ~ 386m 的壯觀萬丈深淵視野！
export const GROUND_Y = -320;

/**
 * 2D 空間雜湊網格：將軌道取樣點索引至 32m 格子中，讓建築生成避障查詢維持 O(1) 時間複雜度。
 */
export class TrackClearanceGrid {
  private readonly cellSize: number;
  private readonly cells = new Map<string, Array<[number, number]>>();

  constructor(tracks: Iterable<TrackData>, cellSize = 32) {
    this.cellSize = cellSize;
    for (const tr of tracks) {
      for (let s = 0; s <= tr.length; s += 14) {
        const p = tr.curve.getPointAt(Math.min(1, s / tr.length));
        const cx = Math.floor(p.x / cellSize);
        const cz = Math.floor(p.z / cellSize);
        const key = `${cx},${cz}`;
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push([p.x, p.z]);
      }
    }
  }

  isClear(x: number, z: number, minClear = 26): boolean {
    const r2 = minClear * minClear;
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const span = Math.ceil(minClear / this.cellSize);

    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const bucket = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const ox = x - bucket[i][0];
          const oz = z - bucket[i][1];
          if (ox * ox + oz * oz < r2) return false;
        }
      }
    }
    return true;
  }
}

type ArchetypeKey = "box" | "stepped" | "octa" | "twin" | "spire";

interface ArchetypeDef {
  key: ArchetypeKey;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

interface ActiveChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  meshes: THREE.InstancedMesh[];
  buildingCount: number;
}

function makeMergedNormalizedGeo(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(nonIndexed, false);
  for (const g of parts) g.dispose();
  for (const g of nonIndexed) g.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(1, 1, 1);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 建立 5 種單位化（寬高深約 1x1x1，中心在 y=0，底面在 y=-0.5）賽博建築原型幾何體。
 * 全城所有區塊共用這 5 份幾何體，絕不重複配置顯存。
 */
function buildArchetypes(): ArchetypeDef[] {
  const texGlass = makeCyberBuildingTexture("glass");
  const texNeon = makeCyberBuildingTexture("neon_grid");
  const texStrip = makeCyberBuildingTexture("vertical_strip");

  const matGlass = new THREE.MeshStandardMaterial({
    map: texGlass,
    emissiveMap: texGlass,
    emissive: 0xffffff,
    emissiveIntensity: 0.72,
    roughness: 0.28,
    metalness: 0.52,
  });
  const matNeon = new THREE.MeshStandardMaterial({
    map: texNeon,
    emissiveMap: texNeon,
    emissive: 0xffffff,
    emissiveIntensity: 0.78,
    roughness: 0.34,
    metalness: 0.42,
  });
  const matStrip = new THREE.MeshStandardMaterial({
    map: texStrip,
    emissiveMap: texStrip,
    emissive: 0xffffff,
    emissiveIntensity: 0.75,
    roughness: 0.26,
    metalness: 0.58,
  });

  // 1. 經典摩天樓
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  // 2. 階梯退縮超塔（3 段收窄）
  const s1 = new THREE.BoxGeometry(1.0, 0.52, 1.0);
  s1.translate(0, -0.24, 0);
  const s2 = new THREE.BoxGeometry(0.76, 0.30, 0.76);
  s2.translate(0, 0.17, 0);
  const s3 = new THREE.BoxGeometry(0.46, 0.18, 0.46);
  s3.translate(0, 0.41, 0);
  const steppedGeo = makeMergedNormalizedGeo([s1, s2, s3]);

  // 3. 八角柱科幻塔
  const octaGeo = new THREE.CylinderGeometry(0.52, 0.58, 1.0, 8, 1);

  // 4. 雙子連體塔（兩座塔身＋高空連橋）
  const tL = new THREE.BoxGeometry(0.42, 1.0, 0.78);
  tL.translate(-0.29, 0, 0);
  const tR = new THREE.BoxGeometry(0.42, 0.92, 0.78);
  tR.translate(0.29, -0.04, 0);
  const bridge = new THREE.BoxGeometry(0.32, 0.10, 0.44);
  bridge.translate(0, 0.18, 0);
  const twinGeo = makeMergedNormalizedGeo([tL, tR, bridge]);

  // 5. 尖塔天線摩天樓
  const base = new THREE.BoxGeometry(0.92, 0.78, 0.92);
  base.translate(0, -0.11, 0);
  const crown = new THREE.BoxGeometry(0.52, 0.10, 0.52);
  crown.translate(0, 0.33, 0);
  const spire = new THREE.CylinderGeometry(0.02, 0.08, 0.24, 6);
  spire.translate(0, 0.48, 0);
  const spireGeo = makeMergedNormalizedGeo([base, crown, spire]);

  return [
    { key: "box", geometry: boxGeo, material: matNeon },
    { key: "stepped", geometry: steppedGeo, material: matStrip },
    { key: "octa", geometry: octaGeo, material: matGlass },
    { key: "twin", geometry: twinGeo, material: matStrip },
    { key: "spire", geometry: spireGeo, material: matGlass },
  ];
}

function makeChunkPrng(cx: number, cz: number): () => number {
  let s = ((cx * 73856093) ^ (cz * 19349663) ^ 0x5f3759df) >>> 0;
  if (s === 0) s = 1337;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * 500m × 500m 區塊串流城市管理器：
 * - 依據玩家座標動態載入周圍 (2*radius+1)^2 個區塊
 * - 離開視野的區塊嚴格 dispose InstancedMesh 緩衝，避免長時間掛機 GPU 記憶體洩漏
 * - 搭配遠景天際線剪影環，營造無邊無際的巨大未來都會感
 */
export class CityChunkManager {
  private readonly chunkSize = 500;
  private readonly viewRadius = 2; // 5x5 = 25 chunks (2.5km x 2.5km 即時細節區)
  private readonly root = new THREE.Group();
  private readonly archetypes: ArchetypeDef[];
  private readonly activeChunks = new Map<string, ActiveChunk>();
  private readonly clearance: TrackClearanceGrid;
  private readonly districts: DistrictSpec[];
  private lastCenterKey = "";
  private totalVisibleBuildings = 0;

  constructor(scene: THREE.Scene, clearance: TrackClearanceGrid, districts: DistrictSpec[]) {
    this.clearance = clearance;
    this.districts = districts;
    this.archetypes = buildArchetypes();
    scene.add(this.root);
    this.buildDistantSkylineRing();
  }

  get activeChunkCount(): number {
    return this.activeChunks.size;
  }

  get visibleBuildingCount(): number {
    return this.totalVisibleBuildings;
  }

  /**
   * 根據玩家世界座標更新已載入的 Chunk（僅在跨越區塊邊界時觸發，平日每幀 O(1) 零成本）
   */
  update(playerX: number, playerZ: number): void {
    const cx = Math.floor(playerX / this.chunkSize);
    const cz = Math.floor(playerZ / this.chunkSize);
    const centerKey = `${cx},${cz}`;
    if (centerKey === this.lastCenterKey) return;
    this.lastCenterKey = centerKey;

    const needed = new Set<string>();
    for (let dx = -this.viewRadius; dx <= this.viewRadius; dx++) {
      for (let dz = -this.viewRadius; dz <= this.viewRadius; dz++) {
        const ncx = cx + dx;
        const ncz = cz + dz;
        const key = `${ncx},${ncz}`;
        needed.add(key);
        if (!this.activeChunks.has(key)) {
          const chunk = this.createChunk(ncx, ncz, key);
          this.activeChunks.set(key, chunk);
          this.root.add(chunk.group);
          this.totalVisibleBuildings += chunk.buildingCount;
        }
      }
    }

    for (const [key, chunk] of this.activeChunks.entries()) {
      if (!needed.has(key)) {
        this.root.remove(chunk.group);
        for (const m of chunk.meshes) {
          m.dispose();
        }
        this.totalVisibleBuildings -= chunk.buildingCount;
        this.activeChunks.delete(key);
      }
    }
  }

  private resolveDistrict(x: number, z: number): DistrictSpec | null {
    let best: DistrictSpec | null = null;
    let bestScore = Infinity;
    for (const d of this.districts) {
      const dx = x - d.center[0];
      const dz = z - d.center[1];
      const normDist = Math.hypot(dx, dz) / Math.max(1, d.radius);
      if (normDist < 1.35 && normDist < bestScore) {
        bestScore = normDist;
        best = d;
      }
    }
    return best;
  }

  private createChunk(cx: number, cz: number, key: string): ActiveChunk {
    const group = new THREE.Group();
    const rand = makeChunkPrng(cx, cz);

    const startX = cx * this.chunkSize;
    const startZ = cz * this.chunkSize;
    const gridStep = 46;

    const buckets: Array<{ matrices: THREE.Matrix4[]; colors: THREE.Color[] }> = this.archetypes.map(
      () => ({ matrices: [], colors: [] }),
    );

    const dummy = new THREE.Object3D();
    const baseColor = new THREE.Color();
    const tintColor = new THREE.Color();
    let count = 0;

    for (let lx = 22; lx < this.chunkSize; lx += gridStep) {
      for (let lz = 22; lz < this.chunkSize; lz += gridStep) {
        const bx = startX + lx + (rand() - 0.5) * 18;
        const bz = startZ + lz + (rand() - 0.5) * 18;

        // 保留南側高雄港極遠處開闊海灣，但市區範圍內全數向下延伸至 -320m 地面！
        if (bz > 340 && bx > -320 && bx < 260) continue;

        const dist = this.resolveDistrict(bx, bz);
        const density = dist ? dist.density : 0.78;
        if (rand() > density) continue;

        const isClear = this.clearance.isClear(bx, bz, 26);

        let topY: number;
        if (isClear) {
          // 軌道兩側摩天大樓：一路從 y = -320m 拔地而起衝上高空（總高 355m ~ 495m）！
          const [minH, maxH] = dist ? dist.heightRange : [32, 118];
          topY = minH + Math.pow(rand(), 1.35) * (maxH - minH);
        } else {
          // 軌道正下方的「底層深淵高樓海」：頂部嚴格壓在 y = -18m ~ -145m（離最低軌道 y=6m 仍有 24m+ 安全淨空！）
          topY = -145 + rand() * 127;
        }

        const bh = Math.max(40, topY - GROUND_Y);
        const bw = 18 + rand() * 18;
        const bd = 18 + rand() * 18;

        // 依屋頂高度選擇合適原型（高空超塔多用階梯／尖塔／雙子塔，底層高樓海多用方塔／八角塔／雙子塔）
        let archIdx = 0;
        const rArch = rand();
        if (topY > 100) {
          archIdx = rArch < 0.36 ? 1 : rArch < 0.64 ? 4 : rArch < 0.85 ? 3 : 2;
        } else if (topY > 40) {
          archIdx = rArch < 0.32 ? 0 : rArch < 0.58 ? 2 : rArch < 0.8 ? 1 : 3;
        } else {
          archIdx = rArch < 0.58 ? 0 : rArch < 0.82 ? 2 : 3;
        }

        dummy.position.set(bx, GROUND_Y + bh * 0.5, bz);
        dummy.rotation.set(0, Math.floor(rand() * 4) * (Math.PI / 2), 0);
        dummy.scale.set(bw, bh, bd);
        dummy.updateMatrix();

        // 混合白色基底與城區主色；底層高樓稍微壓暗一點點營造垂直縱深感
        const depthMul = isClear ? 1.0 : 0.84;
        baseColor.setRGB(
          (0.88 + rand() * 0.12) * depthMul,
          (0.90 + rand() * 0.10) * depthMul,
          (0.94 + rand() * 0.06) * depthMul,
        );
        if (dist) {
          tintColor.set(dist.accentHex);
          baseColor.lerp(tintColor, 0.16 + rand() * 0.12);
        }

        buckets[archIdx].matrices.push(dummy.matrix.clone());
        buckets[archIdx].colors.push(baseColor.clone());
        count++;
      }
    }

    const meshes: THREE.InstancedMesh[] = [];
    for (let i = 0; i < this.archetypes.length; i++) {
      const b = buckets[i];
      if (b.matrices.length === 0) continue;
      const def = this.archetypes[i];
      const inst = new THREE.InstancedMesh(def.geometry, def.material, b.matrices.length);
      for (let j = 0; j < b.matrices.length; j++) {
        inst.setMatrixAt(j, b.matrices[j]);
        inst.setColorAt(j, b.colors[j]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      meshes.push(inst);
    }

    return { key, cx, cz, group, meshes, buildingCount: count };
  }

  /**
   * 遠景剪影天際線環（1.5km ~ 2.7km 外圍低面數剪影，僅佔 1 個 Draw Call）
   */
  private buildDistantSkylineRing(): void {
    const count = 180;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x16122b,
      emissive: 0x2a1842,
      emissiveIntensity: 0.55,
      roughness: 0.7,
      metalness: 0.2,
    });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const rand = makeChunkPrng(999, -999);

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.05;
      const dist = 1550 + rand() * 1150;
      const x = Math.cos(angle) * dist;
      const z = -180 + Math.sin(angle) * dist;
      // 南方海面保留開闊夕陽海平線
      const isHarborOpening = z > 1100 && Math.abs(x) < 900;
      const topY = isHarborOpening ? GROUND_Y + 8 : 90 + rand() * 210;
      const h = Math.max(8, topY - GROUND_Y);
      const w = 42 + rand() * 58;
      dummy.position.set(x, GROUND_Y + h * 0.5, z);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    this.root.add(inst);
  }
}
