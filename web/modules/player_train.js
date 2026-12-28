// 玩家專屬 3D 高雄輕軌列車（供上方俯視與車廂乘客視角使用）
// - 外觀：綠白塗裝 Alstom Citadis 305 三節編組（本地座標：車頭位於 z = 0，朝 -Z 前進，車尾向 +Z 延伸）
// - 內裝：第 1 節車廂配備地板、座椅、扶手欄杆、8 支吊環與 8 位會隨慣性前後搖晃的 3D 乘客！

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { elevationAtS } from "./route_top10.js";
import { loadCitadis305Template, cloneCitadis305 } from "./tram_loader.js";

export function createPlayerTrain(scene) {
  const root = new THREE.Group();
  const exterior = new THREE.Group();
  const interior = new THREE.Group();
  root.add(exterior, interior);

  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x7cb0ca,
    roughness: 0.12,
    metalness: 0.4,
    transparent: true,
    opacity: 0.32,
  });
  const matBellows = new THREE.MeshLambertMaterial({ color: 0x2b3136 });

  // ---------- 1. 載入 Blender 精雕 5 節 Alstom Citadis 305 外觀（供俯視視角） ----------
  let glbTram = null;
  let currentPanto = 0;
  loadCitadis305Template()
    .then((tpl) => {
      glbTram = cloneCitadis305(tpl);
      // 模型全長 33.4m 置中於原點，後移 +16.7m 使車頭鼻尖精準對齊玩家座標 s，-Z 朝前！
      glbTram.group.position.set(0, 0, 16.7);
      exterior.add(glbTram.group);
    })
    .catch((err) => console.warn("Failed to load citadis305.glb for player train:", err));

  // ---------- 2. 精緻 3D 車廂內裝與 8 位搖晃乘客（供「車廂乘客」視角） ----------
  const matFloor = new THREE.MeshLambertMaterial({ color: 0x455059 });
  const matWall = new THREE.MeshLambertMaterial({ color: 0xe6ece9, side: THREE.DoubleSide });
  const matRail = new THREE.MeshStandardMaterial({ color: 0xc8d2d6, metalness: 0.8, roughness: 0.25 });
  const matSeat = new THREE.MeshLambertMaterial({ color: 0x2a8c57 });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 10.6), matFloor);
  floor.position.set(0, 0.48, 5.2);
  interior.add(floor);

  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.1, 10.6), matWall);
  ceiling.position.set(0, 2.86, 5.2);
  interior.add(ceiling);

  // 左右半透明車窗＋下牆板（讓外面真實街景透進來！）
  for (const sx of [-1.22, 1.22]) {
    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 10.6), matWall);
    lowerWall.position.set(sx, 0.88, 5.2);
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.56, 10.2), matGlass);
    sideGlass.position.set(sx, 2.02, 5.2);
    interior.add(lowerWall, sideGlass);

    // 側邊綠絨長椅
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 7.6), matSeat);
    bench.position.set(sx > 0 ? sx - 0.24 : sx + 0.24, 0.92, 5.6);
    const benchBase = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 7.4), matBellows);
    benchBase.position.set(sx > 0 ? sx - 0.24 : sx + 0.24, 0.7, 5.6);
    interior.add(bench, benchBase);
  }

  // 車廂後壁（風擋門）
  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.4, 0.14), matWall);
  rearWall.position.set(0, 1.68, 10.45);
  interior.add(rearWall);

  // 兩排上方不鏽鋼扶手桿
  for (const rx of [-0.46, 0.46]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 9.6, 8), matRail);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(rx, 2.38, 5.2);
    interior.add(bar);
  }

  // 8 位立體 3D 站立乘客（含頭部、身體、雙腿與吊環），依加減速慣性同步前後傾！
  const shirtColors = [0x8fd3a8, 0x6bb5e8, 0xf2a65a, 0xd8e3e8, 0xc39be8, 0xe98aa6, 0x5ec9b8, 0xf0d264];
  const skinColors = [0xf3d8c4, 0xe8c8b0, 0xf5dcc9, 0xe2c2a8];
  const passengers = [];
  const straps = [];

  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2);
    const side = i % 2 === 0 ? -1 : 1;
    const pz = 2.6 + row * 1.85;
    const px = side * (0.42 + (i % 3 === 0 ? 0.08 : 0));

    // 吊環 Pivot（略微靠前至扶手外側，避免擋到臉部）
    const strapPivot = new THREE.Group();
    strapPivot.position.set(side * 0.46, 2.38, pz - 0.12);
    const strapLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.28, 6),
      new THREE.MeshBasicMaterial({ color: 0xdfe8e3 })
    );
    strapLine.position.y = -0.14;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.055, 0.013, 6, 14),
      new THREE.MeshBasicMaterial({ color: 0xf4c430 })
    );
    ring.position.y = -0.32;
    strapPivot.add(strapLine, ring);
    interior.add(strapPivot);
    straps.push({ pivot: strapPivot, mul: 0.9 + (i % 4) * 0.1 });

    // 乘客 Pivot（腳底在地板 y = 0.54m）
    const pax = new THREE.Group();
    pax.position.set(px, 0.54, pz);

    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.62, 10),
      new THREE.MeshLambertMaterial({ color: shirtColors[i] })
    );
    torso.position.y = 1.06;

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 12, 10),
      new THREE.MeshLambertMaterial({ color: skinColors[i % skinColors.length] })
    );
    head.position.y = 1.54;

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshLambertMaterial({ color: i % 2 === 0 ? 0x241d18 : 0x3b2c22 })
    );
    hair.position.y = 1.56;

    const legMat = new THREE.MeshLambertMaterial({ color: i % 2 === 0 ? 0x2d3b46 : 0x3c4c57 });
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.72, 8), legMat);
    legL.position.set(-0.075, 0.36, 0);
    const legR = legL.clone();
    legR.position.x = 0.075;

    // 舉起手抓吊環
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.52, 6),
      new THREE.MeshLambertMaterial({ color: shirtColors[i] })
    );
    arm.position.set(side * 0.06, 1.48, -0.05);
    arm.rotation.z = side * 0.18;

    pax.add(legL, legR, torso, head, hair, arm);
    interior.add(pax);
    passengers.push({ group: pax, mul: 0.88 + (i % 4) * 0.1 });
  }

  scene.add(root);
  root.rotation.order = "YXZ";

  return {
    root,
    update(pose, accelMs2, cameraMode, routeDir = 1, pantoLift = 0) {
      const trackOffset = routeDir === 1 ? 0 : -5.35;
      // 雙點高程取樣（車頭 s 到車尾 s - 33.4m），讓 33.4m 列車精準貼合上下橋坡度不穿模！
      const trainLen = 33.4;
      const yFront = elevationAtS(pose.s);
      const yMid = elevationAtS(pose.s - routeDir * (trainLen * 0.5));
      const yRear = elevationAtS(pose.s - routeDir * trainLen);
      const pitch = Math.atan2(yFront - yRear, trainLen);
      // 橋頂凸坡淨空補償 + 鋼軌頂面高度 (0.11m)，防止低地板車裙吃進橋面
      const crestClearance = Math.max(0, yMid - 0.5 * (yFront + yRear));

      root.position.set(
        pose.pos.x + pose.right.x * trackOffset,
        yFront + 0.11 + crestClearance,
        pose.pos.z + pose.right.z * trackOffset
      );
      root.rotation.y = routeDir === 1 ? pose.yaw : pose.yaw + Math.PI;
      root.rotation.x = pitch;

      // 平滑升／降車頂快充集電弓
      if (glbTram) {
        currentPanto += (pantoLift - currentPanto) * 0.08;
        glbTram.setPantograph(currentPanto);
      }

      // 依視角自動切換外殼／內裝顯示，避免擋住駕駛室或車廂鏡頭
      if (cameraMode === "side" || cameraMode === "top") {
        root.visible = true;
        exterior.visible = true;
        interior.visible = false;
      } else if (cameraMode === "cabin") {
        root.visible = true;
        exterior.visible = false;
        interior.visible = true;
      } else {
        root.visible = false;
      }

      // 乘客與吊環依縱向加減速慣性前後傾斜
      const tiltRad = THREE.MathUtils.clamp(accelMs2 * 0.18, -0.34, 0.34);
      for (const p of passengers) {
        p.group.rotation.x = tiltRad * p.mul;
      }
      for (const s of straps) {
        s.pivot.rotation.x = tiltRad * 1.4 * s.mul;
      }
    },
  };
}
