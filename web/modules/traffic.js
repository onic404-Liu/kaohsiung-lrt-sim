// 動態城市生命力模組（22.95 km 環狀線全線版）：
// - 6 列對向 Blender 5 節 Alstom Citadis 305 列車沿環狀線循環交會
// - 玩家周邊動態汽機車與 63 處真實 OSM 平交道號誌連動橫向車流（僅啟用 ±380m 內，極致省效能！）

import * as THREE from "three";
import { TOTAL_LENGTH, getPoseAtS, elevationAtS, wrapS, signedLoopDelta } from "./route_top10.js";
import { loadCitadis305Template, cloneCitadis305 } from "./tram_loader.js";
import { loadVehiclesKit, cloneWithTint } from "./asset_loader.js";

function makeFallbackCar(colorHex) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.72, 4.2),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 })
  );
  body.position.y = 0.65;
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.56, 2.0),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 })
  );
  cab.position.set(0, 1.22, 0.15);
  g.add(body, cab);
  return g;
}

export function createCityTraffic(scene, signals = []) {
  const group = new THREE.Group();
  scene.add(group);

  // 1. 6 列對向 Blender 5 節高雄輕軌列車均勻分布於 22.95 km 環狀線
  const oncomingTrams = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Group();
    mesh.visible = false;
    group.add(mesh);
    oncomingTrams.push({
      mesh,
      s: wrapS((i * TOTAL_LENGTH) / 6 + 320),
      speedMs: 9.2 + (i % 3) * 0.6,
      ready: false,
    });
  }
  loadCitadis305Template()
    .then((tpl) => {
      for (const t of oncomingTrams) {
        const inst = cloneCitadis305(tpl);
        t.mesh.add(inst.group);
        t.ready = true;
      }
    })
    .catch((err) => console.warn("Oncoming tram load error:", err));

  // 2. 環繞玩家的 20 輛平行道路汽機車（隨玩家里程 ±420m 自動循環重排，全線皆有車流！）
  const sedanPalette = [0xd8dde2, 0x3b4958, 0x8d97a1, 0x8b3a3a, 0x3f6b58, 0x4b6a88, 0xe9eef0];
  const mainVehicles = [];
  const laneConfigs = [
    { offsetR: 7.4, dir: 1, baseSpeed: 10.2 },
    { offsetR: 11.4, dir: -1, baseSpeed: 11.0 },
    { offsetR: -12.0, dir: 1, baseSpeed: 9.6 },
    { offsetR: -15.8, dir: -1, baseSpeed: 10.4 },
  ];

  for (let i = 0; i < 20; i++) {
    const lane = laneConfigs[i % laneConfigs.length];
    const kind = i >= 14 || i % 6 === 3 ? "scooter" : (i % 5 === 0 ? "taxi" : (i % 7 === 2 ? "truck" : "sedan"));
    const colorHex = sedanPalette[i % sedanPalette.length];
    const holder = new THREE.Group();
    holder.add(makeFallbackCar(kind === "taxi" ? 0xf2c21a : (kind === "truck" ? 0x2c6eb5 : colorHex)));
    group.add(holder);
    mainVehicles.push({
      mesh: holder,
      kind,
      colorHex,
      laneIdx: i % laneConfigs.length,
      offsetR: lane.offsetR + (kind === "scooter" ? (lane.offsetR > 0 ? 1.2 : -1.2) : 0),
      dir: lane.dir,
      baseSpeedMs: lane.baseSpeed + (i % 3) * 0.8,
      speedMs: lane.baseSpeed + (i % 3) * 0.8,
      s: wrapS(i * 42),
    });
  }

  // 3. 動態路口橫向車流池（18 輛共用於目前玩家周邊最近的 3 個平交道，63 個路口零負擔！）
  const crossPool = [];
  for (let i = 0; i < 18; i++) {
    const pick = i % 4;
    const kind = pick === 0 ? "taxi" : (pick === 1 ? "truck" : (pick === 2 ? "scooter" : "sedan"));
    const colorHex = sedanPalette[(i * 3) % sedanPalette.length];
    const holder = new THREE.Group();
    holder.add(makeFallbackCar(kind === "taxi" ? 0xf2c21a : (kind === "truck" ? 0x2c6eb5 : colorHex)));
    holder.visible = false;
    group.add(holder);
    const lIdx = Math.floor((i % 6) / 3);
    const k = i % 3;
    crossPool.push({
      mesh: holder,
      kind,
      colorHex,
      slotIdx: Math.floor(i / 6), // 0, 1, 2
      dir: lIdx === 0 ? 1 : -1,
      sOff: lIdx === 0 ? -4.2 : 4.2,
      stopR: lIdx === 0 ? -11.2 : 6.2,
      offsetR: -28 + k * 20 + lIdx * 4,
      speedMs: 0,
      targetSpeedMs: kind === "scooter" ? 7.8 : 8.6,
      lastSig: null,
      pose: null,
    });
  }

  // 非同步替換成 Blender 精雕車輛
  loadVehiclesKit()
    .then((kit) => {
      const replace = (v) => {
        const proto =
          v.kind === "taxi" ? kit.Veh_Taxi :
          v.kind === "truck" ? kit.Veh_Truck :
          v.kind === "scooter" ? kit.Veh_Scooter : kit.Veh_Sedan;
        if (!proto) return;
        while (v.mesh.children.length) v.mesh.remove(v.mesh.children[0]);
        const model = v.kind === "sedan" ? cloneWithTint(proto, "Paint", v.colorHex) : proto.clone(true);
        v.mesh.add(model);
      };
      mainVehicles.forEach(replace);
      crossPool.forEach(replace);
    })
    .catch((err) => console.warn("Failed to upgrade vehicles to Blender GLB:", err));

  let activeMainCount = mainVehicles.length;

  return {
    setDensity(level) {
      activeMainCount = level === "high" ? mainVehicles.length : (level === "medium" ? 12 : 6);
      mainVehicles.forEach((v, idx) => {
        if (idx >= activeMainCount) v.mesh.visible = false;
      });
    },
    update(dt, playerS, routeDir = 1) {
      // A. 更新 6 列對向環狀列車（含高架坡度貼合與 ±750m 視距剔除）
      for (const t of oncomingTrams) {
        t.s = wrapS(t.s - routeDir * t.speedMs * dt);
        const dist = Math.abs(signedLoopDelta(playerS, t.s));
        if (!t.ready || dist > 750) {
          t.mesh.visible = false;
          continue;
        }
        t.mesh.visible = true;
        const pMid = getPoseAtS(t.s);
        const yFront = elevationAtS(t.s - routeDir * 16.7);
        const yRear = elevationAtS(t.s + routeDir * 16.7);
        const pitch = Math.atan2(yFront - yRear, 33.4);
        const trackOff = routeDir === 1 ? -5.35 : 0;
        t.mesh.position.set(
          pMid.pos.x + pMid.right.x * trackOff,
          pMid.pos.y + 0.11,
          pMid.pos.z + pMid.right.z * trackOff
        );
        t.mesh.rotation.order = "YXZ";
        t.mesh.rotation.y = routeDir === 1 ? pMid.yaw + Math.PI : pMid.yaw;
        t.mesh.rotation.x = pitch;
      }

      // B. 更新環繞玩家的平行汽機車（含同車道跟車防撞物理，絕不疊車！）
      for (let idx = 0; idx < mainVehicles.length; idx++) {
        const v = mainVehicles[idx];
        if (idx >= activeMainCount) { v.mesh.visible = false; continue; }

        // 檢查同車道正前方最近車輛的安全距離
        let desiredSpeed = v.baseSpeedMs;
        for (let j = 0; j < activeMainCount; j++) {
          if (j === idx) continue;
          const other = mainVehicles[j];
          if (other.laneIdx !== v.laneIdx) continue;
          const aheadDist = signedLoopDelta(v.s, other.s) * v.dir;
          if (aheadDist > 0 && aheadDist < 18) {
            if (aheadDist <= 8.2) {
              desiredSpeed = 0;
            } else {
              const ratio = (aheadDist - 8.2) / 9.8;
              desiredSpeed = Math.min(desiredSpeed, Math.min(other.speedMs, v.baseSpeedMs * ratio));
            }
          }
        }
        v.speedMs += (desiredSpeed - v.speedMs) * Math.min(1, dt * 6.0);
        v.s = wrapS(v.s + v.dir * v.speedMs * dt);

        let rel = signedLoopDelta(playerS, v.s);
        if (rel > 420 || rel < -420) {
          // 重生到另一端時，自動避開同車道既有車輛至少 14m
          let spawnS = wrapS(playerS + (rel > 420 ? -390 : 390));
          for (let tries = 0; tries < 6; tries++) {
            let blocked = false;
            for (let j = 0; j < activeMainCount; j++) {
              if (j === idx || mainVehicles[j].laneIdx !== v.laneIdx) continue;
              if (Math.abs(signedLoopDelta(spawnS, mainVehicles[j].s)) < 14) {
                blocked = true;
                break;
              }
            }
            if (!blocked) break;
            spawnS = wrapS(spawnS - v.dir * 16);
          }
          v.s = spawnS;
        }
        if (elevationAtS(v.s) > 0.35) {
          v.mesh.visible = false;
          continue;
        }
        v.mesh.visible = true;
        const pose = getPoseAtS(v.s);
        v.mesh.position.set(
          pose.pos.x + pose.right.x * v.offsetR,
          pose.pos.y,
          pose.pos.z + pose.right.z * v.offsetR
        );
        v.mesh.rotation.y = v.dir > 0 ? pose.yaw : pose.yaw + Math.PI;
      }

      // C. 找出玩家附近 ±360m 內最近的 3 個平交道，驅動橫向雙向車流（含紅燈依序排隊防撞！）
      const nearbySigs = [];
      for (const sig of signals) {
        const d = Math.abs(signedLoopDelta(playerS, sig.stopS));
        if (d < 360) nearbySigs.push({ sig, d });
      }
      nearbySigs.sort((a, b) => a.d - b.d);

      for (const cv of crossPool) {
        const entry = nearbySigs[cv.slotIdx];
        if (!entry) {
          cv.mesh.visible = false;
          cv.lastSig = null;
          continue;
        }
        const sig = entry.sig;
        if (cv.lastSig !== sig) {
          cv.lastSig = sig;
          cv.pose = getPoseAtS(wrapS(sig.stopS + 14));
        }
        const pose = cv.pose;
        if (pose.pos.y > 0.35) {
          cv.mesh.visible = false;
          continue;
        }
        cv.mesh.visible = true;
        const crossGreen = sig.state === "stop_bar" || sig.state === "confirm_flash";
        const distToStop = (cv.stopR - cv.offsetR) * cv.dir;
        const onTrack = cv.offsetR > -9.2 && cv.offsetR < 4.5;
        let desiredSpeed = cv.targetSpeedMs;

        // 1. 號誌停止線判斷
        if (!crossGreen) {
          if (onTrack) desiredSpeed = cv.targetSpeedMs * 1.25;
          else if (distToStop > 0 && distToStop < 16) desiredSpeed = Math.max(0, (distToStop - 1.5) * 0.6);
          else if (distToStop >= -1.2 && distToStop <= 1.2) desiredSpeed = 0;
        }

        // 2. 同路口、同車道前車防撞排隊判斷（最小安全間距 7.8 m，紅燈整齊排隊不合體！）
        for (const other of crossPool) {
          if (other === cv || other.slotIdx !== cv.slotIdx || other.dir !== cv.dir || !other.mesh.visible) continue;
          const gap = (other.offsetR - cv.offsetR) * cv.dir;
          if (gap > 0 && gap < 16.0) {
            if (gap <= 7.8) {
              desiredSpeed = 0;
            } else {
              const ratio = (gap - 7.8) / 8.2;
              desiredSpeed = Math.min(desiredSpeed, Math.max(0, cv.targetSpeedMs * ratio));
            }
          }
        }

        cv.speedMs += (desiredSpeed - cv.speedMs) * Math.min(1, dt * 6.5);
        const nextR = cv.offsetR + cv.dir * cv.speedMs * dt;

        // 硬性防穿模夾限：確保絕對不侵入同車道前車 7.4m 範圍內
        let clampedR = nextR;
        for (const other of crossPool) {
          if (other === cv || other.slotIdx !== cv.slotIdx || other.dir !== cv.dir || !other.mesh.visible) continue;
          const gapNow = (other.offsetR - cv.offsetR) * cv.dir;
          const gapNext = (other.offsetR - clampedR) * cv.dir;
          if (gapNow > 0 && gapNext < 7.4) {
            clampedR = other.offsetR - cv.dir * 7.4;
            cv.speedMs = 0;
          }
        }
        cv.offsetR = clampedR;

        // 循環重生到入口端時，確保入口處沒有同車道車輛才放行（避免重生疊車）
        if (cv.dir > 0 && cv.offsetR > 42) {
          let minOther = Infinity;
          for (const other of crossPool) {
            if (other !== cv && other.slotIdx === cv.slotIdx && other.dir === cv.dir) {
              if (other.offsetR < minOther) minOther = other.offsetR;
            }
          }
          cv.offsetR = Math.min(-42, minOther - 10.5);
        } else if (cv.dir < 0 && cv.offsetR < -42) {
          let maxOther = -Infinity;
          for (const other of crossPool) {
            if (other !== cv && other.slotIdx === cv.slotIdx && other.dir === cv.dir) {
              if (other.offsetR > maxOther) maxOther = other.offsetR;
            }
          }
          cv.offsetR = Math.max(42, maxOther + 10.5);
        }

        cv.mesh.position.set(
          pose.pos.x + pose.tangent.x * cv.sOff + pose.right.x * cv.offsetR,
          pose.pos.y,
          pose.pos.z + pose.tangent.z * cv.sOff + pose.right.z * cv.offsetR
        );
        cv.mesh.rotation.y = pose.yaw + (cv.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    },
  };
}
