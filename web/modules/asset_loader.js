// 共用 Blender v8 高精細 PBR 資產載入器（平行載入＋快取＋車漆 Clearcoat / 玻璃反射強化）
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

function enhanceMaterials(root, opts = {}) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = opts.castShadow !== false;
    obj.receiveShadow = opts.receiveShadow !== false;
    const mat = obj.material;
    if (!mat) return;
    const mName = mat.name || "";

    if (mName.includes("Glass")) {
      mat.envMapIntensity = 1.6;
      mat.roughness = Math.min(mat.roughness ?? 0.12, 0.14);
    } else if (mName.includes("Paint") || mName.includes("TaxiYellow") || mName.includes("TruckBlue")) {
      // 車漆清漆光澤反光
      if (!mat.isMeshPhysicalMaterial) {
        const phys = new THREE.MeshPhysicalMaterial({
          color: mat.color,
          roughness: 0.2,
          metalness: 0.28,
          clearcoat: 0.9,
          clearcoatRoughness: 0.14,
          envMapIntensity: 1.35,
          name: mat.name,
        });
        obj.material = phys;
      } else {
        mat.envMapIntensity = 1.35;
      }
    } else {
      mat.envMapIntensity = opts.envIntensity ?? 0.8;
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
      out[n] = cloned;
    }
  }
  return out;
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

export function cloneWithTint(template, matNameSubstring, colorHex) {
  const copy = template.clone(true);
  if (colorHex !== undefined) {
    copy.traverse((obj) => {
      if (obj.isMesh && obj.material && (obj.material.name || "").includes(matNameSubstring)) {
        obj.material = obj.material.clone();
        obj.material.color.setHex(colorHex);
      }
    });
  }
  return copy;
}
