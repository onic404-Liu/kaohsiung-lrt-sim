// 動態城市生命力模組 v8：
// - 對向 5 節 Blender Alstom Citadis 305 列車交會
// - 主線兩側柏油車道動態汽機車（Blender 倒角流線車漆 Clearcoat）
// - 全線 9 處平交路口「號誌連動橫向雙向車流」：
//     * 輕軌橫線停（stop_bar / confirm_flash）→ 橫向綠燈，汽機車連續橫越軌道！
//     * 輕軌準備／通行（prepare_solid / go_solid）→ 橫向紅燈，未進路口者煞停排隊，已在軌道者加速淨空！

import * as THREE from "three";
import { TOTAL_LENGTH, getPoseAtS, elevationAtS } from "./route_top10.js";
import { loadCitadis305Template, cloneCitadis305 } from "./tram_loader.js";
import { loadVehiclesKit, cloneWithTint } from "./asset_loader.js";

function makeFallbackCar(colorHex) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.72, 4.2),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 })
  );
  body.position.y = 0.65;
  body.castShadow = true;
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.56, 2.0),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 })
  );
  cab.position.set(0, 1.22, 0.15);
  g.add(body, cab);
  return g;
}

function hasRoadAt(s, laneSide) {
  if (s >= 1900 && s <= 2720) return false;
  if (laneSide < 0) return s < 1010 || (s > 2720 && s < 3250) || s > 4130;
  return true;
}

export function createCityTraffic(scene, signals = []) {
  const group = new THREE.Group();
  scene.add(group);

  // 1. 兩列對向 Blender 5 節高雄輕軌列車
  const oncomingTrams = [
    { mesh: new THREE.Group(), s: 360, speedMs: 9.2, ready: false },
    { mesh: new THREE.Group(), s: 2420, speedMs: 10.2, ready: false },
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
    .catch((err) => console.warn("Oncoming tram load error:", err));

  // 2. 主線車流（32 輛）＋ 平交路口橫向雙向車流（每路口 6 輛）
  const sedanPalette = [0xd8dde2, 0x3b4958, 0x8d97a1, 0x8b3a3a, 0x3f6b58, 0x4b6a88, 0xe9eef0];
  const mainVehicles = [];
  const laneConfigs = [
    { offsetR: 6.2, dir: 1, baseSpeed: 10.5 },
    { offsetR: 10.6, dir: -1, baseSpeed: 11.2 },
    { offsetR: -11.0, dir: 1, baseSpeed: 9.8 },
    { offsetR: -15.0, dir: -1, baseSpeed: 10.4 },
  ];

  for (let i = 0; i < 32; i++) {
    const lane = laneConfigs[i % laneConfigs.length];
    const kind = i >= 24 || i % 7 === 3 ? "scooter" : (i % 5 === 0 ? "taxi" : (i % 8 === 2 ? "truck" : "sedan"));
    const colorHex = sedanPalette[i % sedanPalette.length];
    const holder = new THREE.Group();
    holder.add(makeFallbackCar(kind === "taxi" ? 0xf2c21a : (kind === "truck" ? 0x2c6eb5 : colorHex)));
    group.add(holder);
    mainVehicles.push({
      mesh: holder,
      kind,
      colorHex,
      offsetR: lane.offsetR + (kind === "scooter" ? (lane.offsetR > 0 ? 1.4 : -1.2) : 0),
      dir: lane.dir,
      speedMs: lane.baseSpeed + (kind === "scooter" ? -0.8 : (i % 4) * 1.0),
      s: ((i * 163) % (TOTAL_LENGTH - 120)) + 60,
    });
  }

  // 橫交路口雙向車流（與輕軌五態白燈號誌即時連動！）
  const crossVehicles = [];
  signals.forEach((sig, sIdx) => {
    const midS = (sig.stopS + sig.sEnd) * 0.5;
    const pose = getPoseAtS(midS);
    // 2 條橫交車道：dir=+1 由左往右穿越，dir=-1 由右往左穿越
    const crossLanes = [
      { sOff: -4.2, dir: 1, stopR: -11.2 },
      { sOff: 4.2, dir: -1, stopR: 6.2 },
    ];
    crossLanes.forEach((cl, lIdx) => {
      for (let k = 0; k < 3; k++) {
        const pick = (sIdx + lIdx + k) % 4;
        const kind = pick === 0 ? "taxi" : (pick === 1 ? "truck" : (pick === 2 ? "scooter" : "sedan"));
        const colorHex = sedanPalette[(sIdx * 3 + k) % sedanPalette.length];
        const holder = new THREE.Group();
        holder.add(makeFallbackCar(kind === "taxi" ? 0xf2c21a : (kind === "truck" ? 0x2c6eb5 : colorHex)));
        group.add(holder);
        // 起始平均分布於 [-38, +34] 讓一接近紅燈路口就看得到車流正在橫越！
        const initR = -30 + k * 20 + lIdx * 4;
        crossVehicles.push({
          mesh: holder,
          kind,
          colorHex,
          sig,
          basePos: pose.pos.clone().addScaledVector(pose.tangent, cl.sOff),
          right: pose.right.clone(),
          yaw: pose.yaw + (cl.dir > 0 ? -Math.PI / 2 : Math.PI / 2),
          crossS: midS + cl.sOff,
          dir: cl.dir,
          stopR: cl.stopR,
          offsetR: initR,
          speedMs: 0,
          targetSpeedMs: kind === "scooter" ? 7.8 : 8.6,
        });
      }
    });
  });

  // 背景載入 Blender 精細車模並平滑置換所有 fallback 方塊車
  loadVehiclesKit()
    .then((kit) => {
      const replaceMesh = (v) => {
        const tpl =
          v.kind === "taxi" ? kit.Veh_Taxi :
          v.kind === "truck" ? kit.Veh_Truck :
          v.kind === "scooter" ? kit.Veh_Scooter : kit.Veh_Sedan;
        if (!tpl) return;
        while (v.mesh.children.length > 0) v.mesh.remove(v.mesh.children[0]);
        const fine = (v.kind === "sedan" || v.kind === "scooter")
          ? cloneWithTint(tpl, "PaintBody", v.colorHex)
          : tpl.clone(true);
        v.mesh.add(fine);
      };
      mainVehicles.forEach(replaceMesh);
      crossVehicles.forEach(replaceMesh);
    })
    .catch((err) => console.warn("Vehicles GLB load fallback:", err));

  let maxActiveCars = mainVehicles.length;
  let maxActiveTrams = oncomingTrams.length;

  return {
    setDensity(level) {
      if (level === "high") {
        maxActiveCars = mainVehicles.length;
        maxActiveTrams = oncomingTrams.length;
      } else if (level === "medium") {
        maxActiveCars = 16;
        maxActiveTrams = 2;
      } else {
        maxActiveCars = 8;
        maxActiveTrams = 1;
      }
    },

    // 供主程式判定玩家闖紅燈時是否撞上正在橫越軌道的車輛
    checkCrossCollision(playerS, routeDir = 1) {
      const myTrackR = routeDir === 1 ? 0 : -5.35;
      for (const cv of crossVehicles) {
        if (!cv.mesh.visible) continue;
        if (Math.abs(cv.crossS - playerS) < 3.6 && Math.abs(cv.offsetR - myTrackR) < 2.35) {
          return cv.sig.name;
        }
      }
      return null;
    },

    update(dt, playerS, routeDir = 1) {
      // 1. 對向輕軌列車（零 clone + 上下橋雙點坡度俯仰貼合，絕不穿進橋面！）
      const oncomingOffsetR = routeDir === 1 ? -5.35 : 0;
      const oncomingMoveDir = routeDir === 1 ? -1 : 1;
      oncomingTrams.forEach((tram, idx) => {
        const active = tram.ready && idx < maxActiveTrams;
        tram.mesh.visible = active;
        if (!active) return;
        tram.s += oncomingMoveDir * tram.speedMs * dt;
        if (routeDir === 1) {
          if (tram.s < playerS - 180 || tram.s > playerS + 900 || tram.s < 20) {
            tram.s = Math.min(TOTAL_LENGTH - 60, playerS + 320 + Math.random() * 240);
          }
        } else {
          if (tram.s > playerS + 180 || tram.s < playerS - 900 || tram.s > TOTAL_LENGTH - 20) {
            tram.s = Math.max(60, playerS - (320 + Math.random() * 240));
          }
        }
        const pose = getPoseAtS(tram.s);
        const yFront = elevationAtS(tram.s + oncomingMoveDir * 16.7);
        const yMid = elevationAtS(tram.s);
        const yRear = elevationAtS(tram.s - oncomingMoveDir * 16.7);
        const pitch = Math.atan2(yFront - yRear, 33.4);
        const yCenter = Math.max(yMid, 0.5 * (yFront + yRear)) + 0.11;

        tram.mesh.rotation.order = "YXZ";
        tram.mesh.position.set(
          pose.pos.x + pose.right.x * oncomingOffsetR,
          yCenter,
          pose.pos.z + pose.right.z * oncomingOffsetR
        );
        tram.mesh.rotation.y = routeDir === 1 ? pose.yaw + Math.PI : pose.yaw;
        tram.mesh.rotation.x = pitch;
      });

      // 2. 主線兩側伴行車流（縮短至 320m 剔除、零 clone）
      mainVehicles.forEach((v, idx) => {
        if (idx >= maxActiveCars) {
          v.mesh.visible = false;
          return;
        }
        v.s += v.dir * v.speedMs * dt;
        if (v.s < 25) v.s = TOTAL_LENGTH - 40;
        if (v.s > TOTAL_LENGTH - 25) v.s = 40;
        const visible = hasRoadAt(v.s, Math.sign(v.offsetR)) && Math.abs(v.s - playerS) < 320;
        v.mesh.visible = visible;
        if (!visible) return;
        const pose = getPoseAtS(v.s);
        v.mesh.position.set(
          pose.pos.x + pose.right.x * v.offsetR,
          pose.pos.y,
          pose.pos.z + pose.right.z * v.offsetR
        );
        v.mesh.rotation.y = v.dir > 0 ? pose.yaw : pose.yaw + Math.PI;
      });

      // 3. 平交路口橫向號誌連動車流（縮短至 220m 剔除、零 clone）
      crossVehicles.forEach((cv) => {
        const near = Math.abs(cv.crossS - playerS) < 220;
        cv.mesh.visible = near;
        if (!near) return;

        const lrtRed = cv.sig.state === "stop_bar" || cv.sig.state === "confirm_flash";
        let desire = cv.targetSpeedMs;

        if (!lrtRed) {
          const distToStop = (cv.stopR - cv.offsetR) * cv.dir;
          if (distToStop >= -0.5 && distToStop < 16.0) {
            desire = Math.max(0, (distToStop / 10.0) * cv.targetSpeedMs - 0.8);
            if (distToStop < 1.2) desire = 0;
          } else if (distToStop < -0.5 && cv.offsetR > -11.5 && cv.offsetR < 6.5) {
            desire = cv.targetSpeedMs * 1.25;
          }
        }

        cv.speedMs += (desire - cv.speedMs) * Math.min(1, dt * 4.5);
        cv.offsetR += cv.dir * cv.speedMs * dt;
        if (cv.dir > 0 && cv.offsetR > 38) cv.offsetR = -42;
        if (cv.dir < 0 && cv.offsetR < -42) cv.offsetR = 38;

        cv.mesh.position.set(
          cv.basePos.x + cv.right.x * cv.offsetR,
          cv.basePos.y,
          cv.basePos.z + cv.right.z * cv.offsetR
        );
        cv.mesh.rotation.y = cv.yaw;
      });
    },
  };
}
