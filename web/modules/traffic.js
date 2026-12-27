// 動態城市生命力模組：對向高雄輕軌列車交會 + 兩側柏油車道動態車流
// - 對向軌道（-3.5m）行駛綠白塗裝 Citadis 305 三節編組輕軌（帶頭燈、尾燈與陰影）
// - 左右柏油車道行駛雙向小客車、計程車與公車（避開高架與海港無車道段）

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { TOTAL_LENGTH, getPoseAtS } from "./route_top10.js";
import { loadCitadis305Template, cloneCitadis305 } from "./tram_loader.js";

function buildOncomingLrtTrain() {
  const train = new THREE.Group();
  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf1f5f4, roughness: 0.32, metalness: 0.15 });
  const matGreen = new THREE.MeshStandardMaterial({ color: 0x269d56, roughness: 0.38, metalness: 0.12 });
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x1e2e38, roughness: 0.12, metalness: 0.72 });
  const matBellows = new THREE.MeshLambertMaterial({ color: 0x2a2f34 });
  const matHead = new THREE.MeshBasicMaterial({ color: 0xfff8cf });
  const matTail = new THREE.MeshBasicMaterial({ color: 0xff3b30 });

  // 三節低地板流線車廂（本地座標：-Z 為車頭前進方向）
  const carSpecs = [
    { z: -9.5, len: 8.6 },
    { z: 0, len: 7.4 },
    { z: 9.5, len: 8.6 },
  ];

  for (const c of carSpecs) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.58, 2.55, c.len), matWhite);
    body.position.set(0, 1.62, c.z);
    body.castShadow = true;
    body.receiveShadow = true;
    train.add(body);

    // 高雄輕軌招牌綠色側帶與車裙
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.56, c.len + 0.04), matGreen);
    skirt.position.set(0, 0.72, c.z);
    train.add(skirt);

    const roofBand = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.28, c.len - 0.1), matGreen);
    roofBand.position.set(0, 2.95, c.z);
    train.add(roofBand);

    // 連續深色車窗帶
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.64, 1.05, c.len - 0.9), matGlass);
    win.position.set(0, 1.88, c.z);
    train.add(win);
  }

  // 關節風擋連接器
  for (const bz of [-4.75, 4.75]) {
    const bellows = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.35, 1.15), matBellows);
    bellows.position.set(0, 1.58, bz);
    train.add(bellows);
  }

  // 前後擋風玻璃與雙頭燈／尾燈
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.28, 0.18), matGlass);
  frontGlass.position.set(0, 1.82, -13.85);
  train.add(frontGlass);

  const backGlass = frontGlass.clone();
  backGlass.position.z = 13.85;
  train.add(backGlass);

  for (const hx of [-0.82, 0.82]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), matHead);
    hl.position.set(hx, 0.95, -13.92);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), matTail);
    tl.position.set(hx, 0.95, 13.92);
    train.add(hl, tl);
  }

  return train;
}

function buildTrafficVehicle(type, colorHex) {
  const g = new THREE.Group();
  const matBody = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4, metalness: 0.22 });
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x20303b, roughness: 0.16, metalness: 0.6 });
  const matWheel = new THREE.MeshLambertMaterial({ color: 0x1b1e22 });
  const matHead = new THREE.MeshBasicMaterial({ color: 0xfff6c7 });
  const matTail = new THREE.MeshBasicMaterial({ color: 0xff3b30 });

  if (type === "scooter") {
    // 台灣街頭低多邊形機車＋騎士剪影
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.56, 1.55), matBody);
    body.position.set(0, 0.52, 0);
    body.castShadow = true;
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.45, 0.34), matBody);
    shield.position.set(0, 0.85, -0.58);
    const riderBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.32), new THREE.MeshLambertMaterial({ color: 0x3a4956 }));
    riderBody.position.set(0, 1.08, 0.05);
    riderBody.castShadow = true;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), new THREE.MeshStandardMaterial({ color: 0xe8edf0, roughness: 0.3 }));
    helmet.position.set(0, 1.54, 0.02);
    g.add(body, shield, riderBody, helmet);
    for (const wz of [-0.52, 0.52]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 8), matWheel);
      w.rotation.z = Math.PI / 2;
      w.position.set(0, 0.24, wz);
      g.add(w);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.06), matHead);
    hl.position.set(0, 0.96, -0.76);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.06), matTail);
    tl.position.set(0, 0.68, 0.78);
    g.add(hl, tl);
  } else if (type === "truck") {
    // 台灣街頭常見藍色小貨車
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.52, 2.75), matBody);
    bed.position.set(0, 0.92, 0.88);
    bed.castShadow = true;
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.34, 4.1), matWheel);
    chassis.position.set(0, 0.52, 0.1);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.74, 1.25, 1.48), matBody);
    cab.position.set(0, 1.25, -1.25);
    cab.castShadow = true;
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 0.08), matGlass);
    win.position.set(0, 1.52, -2.0);
    g.add(chassis, bed, cab, win);
    for (const [wx, wz] of [[-0.84, -1.25], [0.84, -1.25], [-0.84, 1.25], [0.84, 1.25]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 8), matWheel);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.16, 0.08), matHead);
    hl.position.set(0, 0.76, -2.0);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 0.08), matTail);
    tl.position.set(0, 0.72, 2.26);
    g.add(hl, tl);
  } else if (type === "bus") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.55, 9.6), matBody);
    body.position.y = 1.65;
    body.castShadow = true;
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 8.6), matGlass);
    win.position.y = 2.05;
    g.add(body, win);
    for (const [wx, wz] of [[-1.18, -2.9], [1.18, -2.9], [-1.18, 2.9], [1.18, 2.9]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.3, 10), matWheel);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.46, wz);
      g.add(w);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.08), matHead);
    hl.position.set(0, 0.92, -4.82);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.08), matTail);
    tl.position.set(0, 0.92, 4.82);
    g.add(hl, tl);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.7, 4.35), matBody);
    body.position.y = 0.66;
    body.castShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 2.15), matBody);
    cab.position.set(0, 1.24, 0.2);
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.44, 1.98), matGlass);
    win.position.set(0, 1.25, 0.2);
    g.add(body, cab, win);
    if (type === "taxi") {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.32), matHead);
      sign.position.set(0, 1.6, 0.1);
      g.add(sign);
    }
    for (const [wx, wz] of [[-0.9, -1.32], [0.9, -1.32], [-0.9, 1.32], [0.9, 1.32]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 8), matWheel);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.08), matHead);
    hl.position.set(0, 0.68, -2.19);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.08), matTail);
    tl.position.set(0, 0.68, 2.19);
    g.add(hl, tl);
  }
  return g;
}

function hasRoadAt(s, laneSide) {
  if (s >= 1900 && s <= 2720) return false; // C11 高架段無伴行地面車道
  if (laneSide < 0) {
    // 左側車道存在區段：0..1010, 2720..3250, 4130..TOTAL_LENGTH
    return s < 1010 || (s > 2720 && s < 3250) || s > 4130;
  }
  return true;
}

export function createCityTraffic(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // 1. 兩列對向高雄輕軌列車（載入 Blender 精雕 5 節 Alstom Citadis 305 GLB！）
  const oncomingTrams = [
    { mesh: new THREE.Group(), s: 420, speedMs: 9.2, ready: false },
    { mesh: new THREE.Group(), s: 2520, speedMs: 10.2, ready: false },
  ];
  oncomingTrams.forEach((t) => {
    t.mesh.visible = false;
    group.add(t.mesh);
  });
  loadCitadis305Template()
    .then((tpl) => {
      for (const t of oncomingTrams) {
        const inst = cloneCitadis305(tpl);
        t.mesh.add(inst.group);
        t.ready = true;
      }
    })
    .catch((err) => {
      console.warn("Fallback to procedural tram:", err);
      for (const t of oncomingTrams) {
        t.mesh.add(buildOncomingLrtTrain());
        t.ready = true;
      }
    });

  // 2. 兩側柏油車道動態車流（左側車道隨島式月台外移至 -11.0 / -15.0m）
  const palette = [0xd8dde2, 0x3b4958, 0x9aa3ab, 0x8b3a3a, 0x3f6b58, 0xe8c530, 0x4b6a88];
  const vehicles = [];
  const laneConfigs = [
    { offsetR: 6.2, dir: 1, baseSpeed: 10.5 },
    { offsetR: 10.6, dir: -1, baseSpeed: 11.2 },
    { offsetR: -11.0, dir: 1, baseSpeed: 9.8 },
    { offsetR: -15.0, dir: -1, baseSpeed: 10.4 },
  ];

  for (let i = 0; i < 32; i++) {
    const lane = laneConfigs[i % laneConfigs.length];
    const isScooter = i >= 24 || i % 7 === 3;
    const isTaxi = !isScooter && i % 5 === 0;
    const isTruck = !isScooter && !isTaxi && i % 8 === 2;
    const isBus = !isScooter && !isTaxi && !isTruck && i % 9 === 0;
    const type = isScooter ? "scooter" : (isBus ? "bus" : (isTruck ? "truck" : (isTaxi ? "taxi" : "car")));
    const col = isTaxi ? 0xf2c21a : (isTruck ? 0x2c6eb5 : (isBus ? 0xe9eef0 : palette[i % palette.length]));
    const mesh = buildTrafficVehicle(type, col);
    group.add(mesh);
    // 機車靠右側車道緣行駛，更像高雄街頭！
    const extraOff = isScooter ? (lane.offsetR > 0 ? 1.4 : -1.2) : 0;
    vehicles.push({
      mesh,
      offsetR: lane.offsetR + extraOff,
      dir: lane.dir,
      speedMs: lane.baseSpeed + (isScooter ? -0.8 : (i % 4) * 1.0),
      s: ((i * 163) % (TOTAL_LENGTH - 120)) + 60,
    });
  }

  let maxActiveCars = vehicles.length;
  let maxActiveTrams = oncomingTrams.length;

  return {
    setDensity(level) {
      // level: "high" | "medium" | "low"
      if (level === "high") {
        maxActiveCars = vehicles.length;
        maxActiveTrams = oncomingTrams.length;
      } else if (level === "medium") {
        maxActiveCars = 12;
        maxActiveTrams = 2;
      } else {
        maxActiveCars = 6;
        maxActiveTrams = 1;
      }
    },
    update(dt, playerS, routeDir = 1) {
      // 更新對向輕軌列車（順行時對向位於 -5.35m 往 -s 駛來；逆行時對向位於 0m 往 +s 駛來）
      const oncomingOffsetR = routeDir === 1 ? -5.35 : 0;
      oncomingTrams.forEach((tram, idx) => {
        const active = tram.ready && idx < maxActiveTrams;
        tram.mesh.visible = active;
        if (!active) return;
        tram.s += (routeDir === 1 ? -1 : 1) * tram.speedMs * dt;
        // 如果離玩家太遠就循環到玩家前方 320~580m，確保行駛時常能看到交會！
        if (routeDir === 1) {
          if (tram.s < playerS - 180 || tram.s > playerS + 900 || tram.s < 20) {
            tram.s = Math.min(TOTAL_LENGTH - 60, playerS + 320 + Math.random() * 260);
          }
        } else {
          if (tram.s > playerS + 180 || tram.s < playerS - 900 || tram.s > TOTAL_LENGTH - 20) {
            tram.s = Math.max(60, playerS - (320 + Math.random() * 260));
          }
        }
        const pose = getPoseAtS(tram.s);
        const pos = pose.pos.clone().addScaledVector(pose.right, oncomingOffsetR);
        tram.mesh.position.copy(pos);
        tram.mesh.rotation.y = routeDir === 1 ? pose.yaw + Math.PI : pose.yaw; // 朝玩家反方向開來
      });

      // 更新左右馬路車流
      vehicles.forEach((v, idx) => {
        if (idx >= maxActiveCars) {
          v.mesh.visible = false;
          return;
        }
        v.s += v.dir * v.speedMs * dt;
        if (v.s < 25) v.s = TOTAL_LENGTH - 40;
        if (v.s > TOTAL_LENGTH - 25) v.s = 40;
        const visible = hasRoadAt(v.s, Math.sign(v.offsetR)) && Math.abs(v.s - playerS) < 420;
        v.mesh.visible = visible;
        if (!visible) return;

        const pose = getPoseAtS(v.s);
        const pos = pose.pos.clone().addScaledVector(pose.right, v.offsetR);
        v.mesh.position.copy(pos);
        v.mesh.rotation.y = v.dir > 0 ? pose.yaw : pose.yaw + Math.PI;
      });
    },
  };
}
