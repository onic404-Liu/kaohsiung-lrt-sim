// 玩家專屬 3D 高雄輕軌列車（供側視全車與車廂乘客視角使用）
// - 外觀：Blender 5 節 Alstom Citadis 305（citadis305.glb，含進站集電弓與上下橋坡度貼合）
// - 內裝：Blender 高雄輕軌明亮奶白車廂（citadis_cabin.glb：雙條 LED 燈帶、綠白座椅、黃色刷卡機、
//         動態 LED 路線顯示屏、6 位抓吊環站立乘客＋4 位就座乘客與慣性搖晃！）

import * as THREE from "three";
import { elevationAtS } from "./route_top10.js";
import { loadCitadis305Template, cloneCitadis305 } from "./tram_loader.js";
import { loadCabinKit, cloneWithTint } from "./asset_loader.js";

function makeLedSignTexture(text) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 104;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#101816";
  ctx.fillRect(0, 0, 512, 104);
  ctx.strokeStyle = "#2b4238";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 96);
  ctx.fillStyle = "#b8f7cd";
  ctx.font = "800 34px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text || "高雄輕軌", 256, 54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlayerTrain(scene) {
  const root = new THREE.Group();
  const exterior = new THREE.Group();
  const interior = new THREE.Group();
  root.add(exterior, interior);

  // ---------- 1. 載入 Blender 精雕 5 節 Alstom Citadis 305 外觀（供側視視角） ----------
  let glbTram = null;
  let currentPanto = 0;
  loadCitadis305Template()
    .then((tpl) => {
      glbTram = cloneCitadis305(tpl);
      glbTram.group.position.set(0, 0, 16.7);
      exterior.add(glbTram.group);
    })
    .catch((err) => console.warn("Failed to load citadis305.glb for player train:", err));

  // ---------- 2. 載入 Blender 明亮高雄輕軌車廂與坐站乘客（供「車廂」視角） ----------
  const passengers = [];
  const straps = [];

  // 車廂專用柔和室內補光（只在 cabin 視角開啟，暖白光讓切面低模乘客展現溫潤立體陰影！）
  const cabinLight1 = new THREE.PointLight(0xfff4e2, 1.55, 13, 1.3);
  cabinLight1.position.set(-0.25, 2.38, 3.6);
  const cabinLight2 = new THREE.PointLight(0xfff4e2, 1.35, 13, 1.3);
  cabinLight2.position.set(0.25, 2.38, 8.2);
  interior.add(cabinLight1, cabinLight2);

  // 車頂懸掛動態 LED 路線顯示牌（正對車廂鏡頭）
  let lastRouteText = "";
  const ledCanvasMat = new THREE.MeshBasicMaterial({ map: makeLedSignTexture("C3 前鎮之星 → C5 夢時代") });
  const ledPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.21), ledCanvasMat);
  ledPlane.position.set(0, 2.42, 4.50);
  ledPlane.rotation.y = Math.PI; // 面向鏡頭（鏡頭位於 z≈1.35 看向 +Z）
  interior.add(ledPlane);

  loadCabinKit()
    .then((kit) => {
      if (kit.CabinShell) {
        interior.add(kit.CabinShell.clone(true));
      }

      // 兩排黃色三角拉環（掛於上方不鏽鋼橫桿 x=±0.56, y=2.26，與站立乘客拳頭精準對齊！）
      if (kit.HandStrap) {
        const strapZs = [2.6, 3.85, 5.10, 6.35, 7.60, 8.85];
        for (const side of [-1, 1]) {
          strapZs.forEach((sz, i) => {
            const pivot = new THREE.Group();
            pivot.position.set(side * 0.56, 2.26, sz);
            const st = kit.HandStrap.clone(true);
            pivot.add(st);
            interior.add(pivot);
            straps.push({ pivot, mul: 0.9 + (i % 3) * 0.1 });
          });
        }
      }

      // 6 位單手抓拉環站立乘客（左排舉靠左窗的左手、右排舉靠右窗的右手，拳頭剛好扣在黃色拉環底桿且完全不擋側臉！）
      if (kit.Pax_StandHold) {
        const standSpecs = [
          // 螢幕左側（+X 排）：舉左手（handRight: false），面朝前略向右窗看，露出帥氣 3/4 側臉＋耳側握環
          { x: 0.36, z: 3.79, yaw: -Math.PI / 2 + 0.32, shirt: 0x734a2c, pants: 0x2c4b69, cuff: 0x4b7091, hoodie: false, handRight: false, scale: 1.00 },
          { x: 0.36, z: 5.04, yaw: -Math.PI / 2 + 0.25, shirt: 0x2c405e, pants: 0x8d7b63, cuff: 0xa8977f, hoodie: false, handRight: false, scale: 0.99 },
          { x: 0.36, z: 6.29, yaw: -Math.PI / 2 + 0.20, shirt: 0x2f7d64, pants: 0x2b3e57, cuff: 0x445d7c, hoodie: false, handRight: false, scale: 0.97 },
          // 螢幕右側（-X 排）：舉右手（handRight: true），面朝前略向左窗看，手臂靠窗完全不遮臉！
          { x: -0.36, z: 3.79, yaw: -Math.PI / 2 - 0.30, shirt: 0xd0d6d9, pants: 0x1d2638, cuff: 0x303d54, hoodie: true, handRight: true, scale: 1.01 },
          { x: -0.36, z: 5.04, yaw: -Math.PI / 2 - 0.24, shirt: 0x9c424e, pants: 0x2c4666, cuff: 0x486688, hoodie: true, handRight: true, scale: 0.97 },
          { x: -0.36, z: 6.29, yaw: -Math.PI / 2 - 0.22, shirt: 0x9e7d52, pants: 0x252c36, cuff: 0x3d4654, hoodie: false, handRight: true, scale: 0.96 },
        ];
        standSpecs.forEach((sp, i) => {
          const holder = new THREE.Group();
          holder.position.set(sp.x, 0.49, sp.z);
          let base = kit.Pax_StandHold;
          if (sp.hoodie && sp.handRight && kit.Pax_StandHoodie_R) base = kit.Pax_StandHoodie_R;
          else if (sp.hoodie && kit.Pax_StandHoodie) base = kit.Pax_StandHoodie;
          else if (!sp.hoodie && sp.handRight && kit.Pax_StandHold_R) base = kit.Pax_StandHold_R;
          const pax = cloneWithTint(base, "ShirtMat", sp.shirt);
          // 同步微調每位乘客的褲子與反摺褲管顏色，呈現自然豐富層次
          pax.traverse((ch) => {
            if (!ch.isMesh || !ch.material) return;
            const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
            const mapped = mats.map((m) => {
              if (m.name === "PantsMat") {
                const c = m.clone();
                c.color.setHex(sp.pants);
                return c;
              }
              if (m.name === "CuffMat") {
                const c = m.clone();
                c.color.setHex(sp.cuff);
                return c;
              }
              return m;
            });
            ch.material = Array.isArray(ch.material) ? mapped : mapped[0];
          });
          pax.rotation.y = sp.yaw;
          pax.scale.setScalar(sp.scale);
          holder.add(pax);
          interior.add(holder);
          passengers.push({ group: holder, mul: 0.88 + (i % 4) * 0.08 });
        });
      }

      // 4 位坐在綠白座椅上的男女乘客（自然面向走道與窗外，含女生溫柔鮑伯頭！）
      if (kit.Pax_Seated) {
        const seatSpecs = [
          { x: -0.94, z: 4.68, yaw: 0.08, shirt: 0x3b6a8c, scale: 0.98, female: false },
          { x: 0.94, z: 4.68, yaw: Math.PI - 0.10, shirt: 0xe6e4de, scale: 0.94, female: true },
          { x: 0.94, z: 5.41, yaw: Math.PI + 0.06, shirt: 0xc97b84, scale: 0.93, female: true },
          { x: -0.94, z: 6.14, yaw: -0.06, shirt: 0x4f7d58, scale: 0.97, female: false },
        ];
        for (const sp of seatSpecs) {
          const base = (sp.female && kit.Pax_Seated_F) ? kit.Pax_Seated_F : kit.Pax_Seated;
          const pax = cloneWithTint(base, "ShirtMat", sp.shirt);
          pax.position.set(sp.x, 0.49, sp.z);
          pax.rotation.y = sp.yaw;
          pax.scale.setScalar(sp.scale);
          interior.add(pax);
        }
      }
    })
    .catch((err) => console.warn("Failed to load citadis_cabin.glb:", err));

  scene.add(root);
  root.rotation.order = "YXZ";

  return {
    root,
    update(pose, accelMs2, cameraMode, routeDir = 1, pantoLift = 0, routeText = "") {
      const trackOffset = routeDir === 1 ? 0 : -5.35;
      const trainLen = 33.4;
      const yFront = elevationAtS(pose.s);
      const yMid = elevationAtS(pose.s - routeDir * (trainLen * 0.5));
      const yRear = elevationAtS(pose.s - routeDir * trainLen);
      const pitch = Math.atan2(yFront - yRear, trainLen);
      const crestClearance = Math.max(0, yMid - 0.5 * (yFront + yRear));

      root.position.set(
        pose.pos.x + pose.right.x * trackOffset,
        yFront + 0.11 + crestClearance,
        pose.pos.z + pose.right.z * trackOffset
      );
      root.rotation.y = routeDir === 1 ? pose.yaw : pose.yaw + Math.PI;
      root.rotation.x = pitch;

      if (glbTram) {
        currentPanto += (pantoLift - currentPanto) * 0.08;
        glbTram.setPantograph(currentPanto);
      }

      const isCabin = cameraMode === "cabin";
      cabinLight1.visible = isCabin;
      cabinLight2.visible = isCabin;

      if (isCabin && routeText && routeText !== lastRouteText) {
        lastRouteText = routeText;
        if (ledCanvasMat.map) ledCanvasMat.map.dispose();
        ledCanvasMat.map = makeLedSignTexture(routeText);
        ledCanvasMat.needsUpdate = true;
      }

      if (cameraMode === "side" || cameraMode === "top") {
        root.visible = true;
        exterior.visible = true;
        interior.visible = false;
      } else if (isCabin) {
        root.visible = true;
        exterior.visible = false;
        interior.visible = true;
      } else {
        root.visible = false;
      }

      // 站立乘客與拉環依縱向加減速慣性前後搖晃
      if (isCabin) {
        const tiltRad = THREE.MathUtils.clamp(accelMs2 * 0.15, -0.28, 0.28);
        for (const p of passengers) {
          p.group.rotation.x = tiltRad * p.mul;
        }
        for (const s of straps) {
          s.pivot.rotation.x = tiltRad * 1.45 * s.mul;
        }
      }
    },
  };
}
