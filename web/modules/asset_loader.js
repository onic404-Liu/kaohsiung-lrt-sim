// 共用 Blender v9 高精細 PBR 資產載入器（支援合併多材質 Mesh 與 InstancedMesh 批量繪製！）
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const cache = new Map();

function loadGlb(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      new Promise((resolve, reject) => {
        loader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => reject(err)
        );
      })
    );
  }
  return cache.get(url);
}

function upgradeOneMaterial(mat, opts) {
  if (!mat) return mat;
  const mName = mat.name || "";
  if (mName.includes("Glass")) {
    mat.envMapIntensity = 1.5;
    mat.roughness = Math.min(mat.roughness ?? 0.12, 0.14);
    return mat;
  }
  if (mName.includes("Paint") || mName.includes("TaxiYellow") || mName.includes("TruckBlue")) {
    if (!mat.isMeshPhysicalMaterial) {
      return new THREE.MeshPhysicalMaterial({
        color: mat.color,
        roughness: 0.2,
        metalness: 0.28,
        clearcoat: 0.9,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.3,
        name: mat.name,
      });
    }
    mat.envMapIntensity = 1.3;
    return mat;
  }
  mat.envMapIntensity = opts.envIntensity ?? 0.75;
  return mat;
}

function enhanceMaterials(root, opts = {}) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = opts.castShadow !== false;
    obj.receiveShadow = opts.receiveShadow !== false;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => upgradeOneMaterial(m, opts));
    } else {
      obj.material = upgradeOneMaterial(obj.material, opts);
    }
  });
}

function extractNamed(scene, names) {
  const out = {};
  for (const n of names) {
    const node = scene.getObjectByName(n);
    if (node) {
      const cloned = node.clone(true);
      cloned.position.set(0, 0, 0);
      cloned.updateMatrixWorld(true);
      out[n] = cloned;
    }
  }
  return out;
}

/**
 * 將任意 Blender 原型（單一 Mesh 或 glTF 多 primitive Group）轉成高效能 InstancedMesh 群組！
 * 若原 glTF 拆分成 3 個材質 primitive，1,000 個實例也只需要 3 次 Draw Call！
 */
export function buildInstancedFromPrototype(proto, matrices, { castShadow = true, receiveShadow = true } = {}) {
  const group = new THREE.Group();
  if (!proto || !matrices.length) return group;

  proto.updateMatrixWorld(true);
  const subMeshes = [];
  proto.traverse((obj) => {
    if (obj.isMesh) subMeshes.push(obj);
  });

  const tmpMat = new THREE.Matrix4();
  for (const m of subMeshes) {
    const inst = new THREE.InstancedMesh(m.geometry, m.material, matrices.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    const localMat = m.matrixWorld;
    for (let i = 0; i < matrices.length; i++) {
      tmpMat.multiplyMatrices(matrices[i], localMat);
      inst.setMatrixAt(i, tmpMat);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  return group;
}

export async function loadVehiclesKit() {
  const scene = await loadGlb("./models/kaohsiung_vehicles.glb");
  enhanceMaterials(scene, { castShadow: true, receiveShadow: true, envIntensity: 0.95 });
  return extractNamed(scene, ["Veh_Taxi", "Veh_Sedan", "Veh_Truck", "Veh_Scooter"]);
}

export async function loadFoliageKit() {
  const scene = await loadGlb("./models/kaohsiung_foliage.glb");
  enhanceMaterials(scene, { castShadow: true, receiveShadow: true, envIntensity: 0.55 });
  return extractNamed(scene, ["Tree_Subtropical", "Tree_RoyalPalm", "Shrub_Planter"]);
}

export async function loadBuildingsKit() {
  const scene = await loadGlb("./models/kaohsiung_buildings.glb");
  enhanceMaterials(scene, { castShadow: true, receiveShadow: true, envIntensity: 0.72 });
  return extractNamed(scene, ["Bld_ArcadeMid", "Bld_BalconyRes", "Bld_GlassTower", "Bld_BrickWarehouse"]);
}

export async function loadPassengersKit() {
  const scene = await loadGlb("./models/kaohsiung_passengers.glb");
  enhanceMaterials(scene, { castShadow: true, receiveShadow: true, envIntensity: 0.6 });
  return extractNamed(scene, ["Pax_Casual", "Pax_Commuter", "Pax_Student"]);
}

export async function loadCockpitGlb() {
  const scene = await loadGlb("./models/citadis_cockpit.glb");
  enhanceMaterials(scene, { castShadow: false, receiveShadow: true, envIntensity: 0.85 });
  const root = scene.clone(true);
  const wiper = root.getObjectByName("CabWiper") || null;
  return { root, wiper };
}

export async function loadCabinKit() {
  const scene = await loadGlb("./models/citadis_cabin.glb");
  enhanceMaterials(scene, { castShadow: false, receiveShadow: true, envIntensity: 0.42 });
  return extractNamed(scene, [
    "CabinShell",
    "HandStrap",
    "Pax_StandHold",
    "Pax_StandHold_R",
    "Pax_StandHoodie",
    "Pax_StandHoodie_R",
    "Pax_Seated",
    "Pax_Seated_F",
  ]);
}

export function cloneWithTint(template, matNameSubstring, colorHex) {
  const copy = template.clone(true);
  if (colorHex !== undefined) {
    copy.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => {
          if ((m.name || "").includes(matNameSubstring)) {
            const c = m.clone();
            c.color.setHex(colorHex);
            return c;
          }
          return m;
        });
      } else if ((obj.material.name || "").includes(matNameSubstring)) {
        obj.material = obj.material.clone();
        obj.material.color.setHex(colorHex);
      }
    });
  }
  return copy;
}
