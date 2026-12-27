// 共用 Blender Alstom Citadis 305 5 節低地板列車 GLB 載入與複製模組
// - 單次載入 ./models/citadis305.glb 並快取，供「玩家列車（俯視）」與「對向交會列車」共用
// - 支援控制 NP 中央車廂車頂 PantographArm（0 = 收折行駛 / 1 = 進站升起快充）

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

let _templatePromise = null;

export function loadCitadis305Template() {
  if (!_templatePromise) {
    const loader = new GLTFLoader();
    _templatePromise = new Promise((resolve, reject) => {
      loader.load(
        "./models/citadis305.glb",
        (gltf) => {
          const root = gltf.scene;
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (obj.material) {
                obj.material.envMapIntensity = obj.material.name?.includes("Glass") ? 1.45 : 0.9;
              }
            }
          });
          resolve(root);
        },
        undefined,
        (err) => reject(err)
      );
    });
  }
  return _templatePromise;
}

export function cloneCitadis305(template) {
  const group = template.clone(true);
  const pantoArm = group.getObjectByName("PantographArm");
  const basePosY = pantoArm ? pantoArm.position.y : 0;
  const baseRotX = pantoArm ? pantoArm.rotation.x : 0;

  return {
    group,
    setPantograph(tRaw) {
      if (!pantoArm) return;
      const t = THREE.MathUtils.clamp(tRaw, 0, 1);
      // 進站停妥充電時，單臂集電弓於原地向上平滑抬升
      pantoArm.position.y = basePosY + t * 0.22;
      pantoArm.rotation.x = baseRotX;
      pantoArm.scale.y = 1.0 + t * 0.55;
    },
  };
}
