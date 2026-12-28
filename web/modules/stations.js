// 高雄輕軌十大超人氣車站 — 10 座專屬精繪特色站台與地標模組
// 每站包含標準無障礙輕軌月台、站名綠色燈箱牌、停車標線 + 該站專屬高雄地標

import * as THREE from "three";
import { STATIONS, getPoseAtS } from "./route_top10.js";
import { buildDetailedC5DreamMall } from "./station_c5_dreammall.js";
import { loadPassengersKit, cloneWithTint } from "./asset_loader.js";

// 用 Canvas 繪製高解析度高雄輕軌風格站名牌貼圖
function makeStationSignTexture(id, name, tag) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#162028";
  ctx.fillRect(0, 0, 512, 160);
  // 經典高雄輕軌綠條
  ctx.fillStyle = "#22a055";
  ctx.fillRect(0, 0, 132, 160);
  ctx.fillRect(0, 146, 512, 14);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 54px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(id, 66, 80);

  ctx.textAlign = "left";
  ctx.font = "800 46px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.fillText(name, 152, 64);

  ctx.fillStyle = "#b7e8c9";
  ctx.font = "600 24px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.fillText(tag, 152, 114);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 通用現代輕軌月台底座（位於本車左側 -1.75m 處，長 38m）
function buildBasePlatform(st, accentColor = 0x22a055, canopyColor = 0xf0f4f5, withCanopy = true) {
  const g = new THREE.Group();
  const matConcrete = new THREE.MeshLambertMaterial({ color: 0xc9d0d3 });
  const matYellow = new THREE.MeshLambertMaterial({ color: 0xf4c430 });
  const matCanopy = new THREE.MeshLambertMaterial({ color: canopyColor });
  const matPillar = new THREE.MeshLambertMaterial({ color: 0xdce2e5 });
  const matAccent = new THREE.MeshLambertMaterial({ color: accentColor });

  // 月台主體（島式月台位於 x = -2.60m，寬 2.5m -> [-3.85, -1.35]，與 0m 及 -5.35m 雙軌皆保留淨空不穿模）
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 38), matConcrete);
  deck.position.set(-2.6, 0.21, 14);
  g.add(deck);

  // 月台邊緣黃色警示線
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 38), matYellow);
  edge.position.set(-1.43, 0.43, 14);
  g.add(edge);

  // 軌道停止線白條（位於 z = 0，即精確停靠點 st.s）
  const stopMark = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 0.45),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  stopMark.rotation.x = -Math.PI / 2;
  stopMark.position.set(0, 0.06, 0);
  g.add(stopMark);

  // 月台雨遮與立柱
  if (withCanopy) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.24, 30), matCanopy);
    roof.position.set(-2.6, 3.65, 14);
    g.add(roof);

    for (let z = 2; z <= 26; z += 8) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.3, 0.32), matPillar);
      col.position.set(-2.7, 2.0, z);
      g.add(col);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.42, 0.35), matAccent);
      band.position.set(-2.7, 2.7, z);
      g.add(band);
    }
  }

  // 醒目站名燈箱牌（面向來車方向，司機老遠就能看到！）
  const signTex = makeStationSignTexture(st.id, st.name, st.tag);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signBox = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.88, 0.16), [
    matPillar, matPillar, matPillar, matPillar, signMat, signMat,
  ]);
  signBox.position.set(-2.45, 3.05, 0.6);
  g.add(signBox);

  // 右側停車標「停」立牌（位於 z = 0）
  const stopPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), matPillar);
  stopPost.position.set(1.55, 0.9, 0);
  g.add(stopPost);
  const stopBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.45, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x1976d2 })
  );
  stopBoard.position.set(1.55, 1.85, 0);
  g.add(stopBoard);

  return g;
}

export function buildAllHeroStations(scene) {
  const animated = {
    updaters: [],
  };
  const stationGroups = [];

  for (const st of STATIONS) {
    const pose = getPoseAtS(st.s);
    const root = new THREE.Group();
    root.position.copy(pose.pos);
    root.rotation.y = pose.yaw; // 本地座標：-Z 前進、+Z 車後方、+X 右側、-X 左側

    // 第 2 站 C5 夢時代使用專屬超高精細度示範模組！
    if (st.id === "C5") {
      const signTex = makeStationSignTexture(st.id, st.name, st.tag);
      const c5Ctrl = buildDetailedC5DreamMall(root, st, signTex);
      animated.updaters.push(c5Ctrl.update);
      root.traverse((obj) => {
        if (obj.isMesh && obj.material && !obj.material.isMeshBasicMaterial) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      scene.add(root);
      stationGroups.push(root);
      continue;
    }

    // 站體客製配色
    let accent = 0x22a055;
    let canopy = 0xf2f5f6;
    if (st.id === "C3") accent = 0xd94832;      // 原民紅橙意象
    if (st.id === "C12") accent = 0xa84d3a;     // 駁二紅磚意象
    if (st.id === "C11") canopy = 0xe8f4fa;     // 愛河灣海藍白

    const platform = buildBasePlatform(st, accent, canopy, true);
    root.add(platform);

    // ---------- 各站專屬高雄地標 ----------
    if (st.id === "C3") {
      // C3 前鎮之星：雙曲白色天空自行車橋橫跨軌道上方（提高淨空至 7.4m 避免壓頂）
      const matWhite = new THREE.MeshLambertMaterial({ color: 0xf7f9fa });
      const matRed = new THREE.MeshLambertMaterial({ color: 0xd94e34 });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(44, 0.55, 3.8), matWhite);
      deck.position.set(0, 7.4, -24);
      root.add(deck);
      // 標誌性白色斜拱吊索造型
      const arch = new THREE.Mesh(new THREE.TorusGeometry(13.5, 0.42, 8, 28, Math.PI), matWhite);
      arch.position.set(0, 7.4, -24);
      root.add(arch);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(44, 0.24, 3.95), matRed);
      stripe.position.set(0, 7.75, -24);
      root.add(stripe);
      for (const sx of [-16.5, 16.5]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 7.6, 8), matWhite);
        leg.position.set(sx, 3.7, -24);
        root.add(leg);
      }
    }

    if (st.id === "C8") {
      // C8 高雄展覽館：銀白波浪造型展館（左側 -34m）＋ 遠景「高雄 85 大樓」雙腳巨塔（右側 +75m）
      const matWave = new THREE.MeshStandardMaterial({ color: 0xdce4ea, metalness: 0.45, roughness: 0.3 });
      for (let i = 0; i < 5; i++) {
        const arch = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 16, 16, 1, false, 0, Math.PI), matWave);
        arch.rotation.z = Math.PI / 2;
        arch.scale.set(1, 0.75 + (i % 2) * 0.25, 1.2);
        arch.position.set(-34, 4, -36 + i * 18);
        root.add(arch);
      }
      // 高雄 85 大樓標誌性「高」字雙柱塔體（右側遠景）
      const mat85 = new THREE.MeshStandardMaterial({ color: 0x56788d, metalness: 0.35, roughness: 0.35 });
      const legA = new THREE.Mesh(new THREE.BoxGeometry(18, 65, 16), mat85);
      legA.position.set(78, 32.5, -52);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(18, 65, 16), mat85);
      legB.position.set(78, 32.5, -24);
      const mid85 = new THREE.Mesh(new THREE.BoxGeometry(20, 48, 46), mat85);
      mid85.position.set(78, 86, -38);
      const top85 = new THREE.Mesh(new THREE.BoxGeometry(15, 36, 22), mat85);
      top85.position.set(78, 126, -38);
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 22, 6), matWave);
      spire.position.set(78, 154, -38);
      root.add(legA, legB, mid85, top85, spire);
    }

    if (st.id === "C9") {
      // C9 旅運中心：流線銀白巨艦郵輪旅運中心（左側 -36m）
      const matShip = new THREE.MeshStandardMaterial({ color: 0xe8eff4, metalness: 0.4, roughness: 0.25 });
      const matGlass = new THREE.MeshStandardMaterial({ color: 0x3b6e8c, metalness: 0.5, roughness: 0.2 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 78), matShip);
      base.position.set(-36, 8, -16);
      root.add(base);
      // 標誌性傾斜流線鯨魚船首上部結構
      const upper = new THREE.Mesh(new THREE.BoxGeometry(18, 22, 54), matShip);
      upper.position.set(-36, 25, -26);
      upper.rotation.x = -0.22;
      root.add(upper);
      const glassRibbon = new THREE.Mesh(new THREE.BoxGeometry(22.6, 6, 72), matGlass);
      glassRibbon.position.set(-36, 12, -16);
      root.add(glassRibbon);
    }

    if (st.id === "C11") {
      // C11 真愛碼頭（高架站）：對岸高雄流行音樂中心（高流海音館蜂巢／海浪幾何建築群！）
      const matKmc = new THREE.MeshStandardMaterial({ color: 0xf0f4f7, roughness: 0.35, metalness: 0.2 });
      const matKmcBlue = new THREE.MeshStandardMaterial({ color: 0x2b7cb3, roughness: 0.25, metalness: 0.35 });
      // 海音館蜂巢高塔（左側海灣對岸）
      const hexTower = new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 42, 6), matKmc);
      hexTower.position.set(-64, 14, -45);
      root.add(hexTower);
      const hexAccent = new THREE.Mesh(new THREE.CylinderGeometry(16.4, 16.4, 12, 6), matKmcBlue);
      hexAccent.position.set(-64, 24, -45);
      root.add(hexAccent);
      // 鯨魚堤岸幾何群（右側海灣）
      for (let i = 0; i < 4; i++) {
        const whale = new THREE.Mesh(new THREE.ConeGeometry(11, 16, 6), matKmc);
        whale.position.set(42 + i * 4, 1, -70 + i * 24);
        whale.scale.set(1.2, 0.85, 1.5);
        root.add(whale);
      }
    }

    if (st.id === "C12") {
      // C12 駁二大義：紅磚倉庫群 ＋ 純白斜張「大港橋」（左側港灣！）
      const matBrick = new THREE.MeshLambertMaterial({ color: 0xa24d3b });
      const matRoof = new THREE.MeshLambertMaterial({ color: 0x5c362e });
      for (let i = 0; i < 3; i++) {
        const wh = new THREE.Mesh(new THREE.BoxGeometry(14, 7.5, 22), matBrick);
        wh.position.set(18, 3.75, -36 + i * 28);
        root.add(wh);
        const rf = new THREE.Mesh(new THREE.ConeGeometry(11.5, 3.2, 4), matRoof);
        rf.rotation.y = Math.PI / 4;
        rf.scale.set(1, 1, 1.5);
        rf.position.set(18, 9.1, -36 + i * 28);
        root.add(rf);
      }
      // 純白斜張旋轉「大港橋」（左側 -44m）
      const matBridge = new THREE.MeshLambertMaterial({ color: 0xf7fafc });
      const bDeck = new THREE.Mesh(new THREE.BoxGeometry(62, 0.9, 6.5), matBridge);
      bDeck.position.set(-44, 4.2, -22);
      bDeck.rotation.y = 0.25;
      root.add(bDeck);
      // 白色貝殼海豚造型斜塔
      const pylon = new THREE.Mesh(new THREE.ConeGeometry(3.2, 26, 6), matBridge);
      pylon.position.set(-44, 15, -22);
      pylon.rotation.z = -0.28;
      root.add(pylon);
    }

    if (st.id === "C14") {
      // C14 哈瑪星：百年舊鐵道多股道大草皮 ＋ 遠景青翠壽山 ＋ 復古紅磚舊車站
      const matLawn = new THREE.MeshLambertMaterial({ color: 0x62a84b });
      const lawn = new THREE.Mesh(new THREE.PlaneGeometry(180, 220), matLawn);
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.set(32, 0.01, -20);
      root.add(lawn);
      // 舊鐵道多股並排鋼軌展示
      const oldRailMat = new THREE.MeshLambertMaterial({ color: 0x73685f });
      for (let r = 0; r < 5; r++) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 120), oldRailMat);
        rail.position.set(14 + r * 5.2, 0.06, -15);
        root.add(rail);
      }
      // 遠景壽山（青翠圓丘）
      const matHill = new THREE.MeshLambertMaterial({ color: 0x4b7d48 });
      const hill1 = new THREE.Mesh(new THREE.SphereGeometry(120, 18, 12), matHill);
      hill1.scale.set(1.6, 0.55, 1.3);
      hill1.position.set(-95, -10, -140);
      const hill2 = new THREE.Mesh(new THREE.SphereGeometry(95, 16, 10), matHill);
      hill2.scale.set(1.5, 0.48, 1.2);
      hill2.position.set(25, -14, -180);
      root.add(hill1, hill2);
    }

    if (st.id === "C21") {
      // C21 美術館（龍貓隧道出口）：白色圓弧藝術館量體＋綠意草坡
      const matArt = new THREE.MeshLambertMaterial({ color: 0xf4f2ec });
      const museum = new THREE.Mesh(new THREE.CylinderGeometry(24, 26, 14, 20), matArt);
      museum.position.set(42, 7, -18);
      root.add(museum);
      const artWing = new THREE.Mesh(new THREE.BoxGeometry(22, 10, 48), matArt);
      artWing.position.set(48, 5, 12);
      root.add(artWing);
      // 龍貓隧道拱頂標誌性加強綠葉門廊（就在進站前 z = 28..45m）
      const matLeaf = new THREE.MeshLambertMaterial({ color: 0x438a3b });
      for (let z = 34; z <= 58; z += 8) {
        const archLeaf = new THREE.Mesh(new THREE.TorusGeometry(6.2, 1.8, 7, 14, Math.PI), matLeaf);
        archLeaf.position.set(-1.5, 3.6, z);
        root.add(archLeaf);
      }
    }

    if (st.id === "C24") {
      // C24 愛河之心：如意湖雙湖弧形白色景觀橋 ＋ 夜間感暖光橋拱意象
      const matArch = new THREE.MeshLambertMaterial({ color: 0xf4f6f8 });
      const matGlow = new THREE.MeshBasicMaterial({ color: 0xffe49e });
      const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(58, 0.7, 4.2), matArch);
      bridgeDeck.position.set(-54, 3.2, -26);
      bridgeDeck.rotation.y = 0.4;
      root.add(bridgeDeck);
      const bridgeArch = new THREE.Mesh(new THREE.TorusGeometry(19, 0.48, 8, 28, Math.PI), matGlow);
      bridgeArch.position.set(-54, 3.2, -26);
      bridgeArch.rotation.y = 0.4;
      root.add(bridgeArch);
    }

    if (st.id === "C27") {
      // C27 灣仔內（專案起點 M839+CH）：標誌性「雨豆樹穿頂樹洞月台」
      const matTrunk = new THREE.MeshLambertMaterial({ color: 0x4c3828 });
      const matCanopy = new THREE.MeshLambertMaterial({ color: 0x367532 });
      const treePositions = [
        [-2.8, -6], [-2.5, 8], [-2.8, 22], [3.6, -4], [3.5, 12],
      ];
      for (const [tx, tz] of treePositions) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 5.2, 8), matTrunk);
        trunk.position.set(tx, 2.6, tz);
        root.add(trunk);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(4.6, 1), matCanopy);
        crown.scale.set(1.45, 0.65, 1.45);
        crown.position.set(tx, 5.8, tz);
        root.add(crown);
      }
    }

    // 讓所有特色站台、雨遮、橋梁與地標都參與真實動態日照陰影
    root.traverse((obj) => {
      if (obj.isMesh && obj.material && !obj.material.isMeshBasicMaterial) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    scene.add(root);
    stationGroups.push(root);
  }

  // 全線 10 座站台配置立體 Blender 候車乘客（避開黃線與立柱，進站轉頭、開門走上車！）
  const platformPassengers = []; // { stationIdx, stS, obj, baseX, baseZ, phase, boarded }
  const shirtPalette = [0x2c9a68, 0x3f82c4, 0xe88b45, 0xc76489, 0x866bc4, 0xe0bd42, 0x45a3a3, 0xd8dde0];
  loadPassengersKit()
    .then((pKit) => {
      const protos = [pKit.Pax_Casual, pKit.Pax_Commuter, pKit.Pax_Student].filter(Boolean);
      if (!protos.length) return;
      STATIONS.forEach((st, idx) => {
        const root = stationGroups[idx];
        const count = idx === 1 ? 8 : 6; // C5 夢時代人潮較多
        for (let k = 0; k < count; k++) {
          const tpl = protos[(idx + k) % protos.length];
          const colorHex = shirtPalette[(idx * 3 + k) % shirtPalette.length];
          const pax = cloneWithTint(tpl, "ShirtMat", colorHex);
          const bx = -2.25 - (k % 2) * 0.55;
          const bz = 4.2 + k * 3.1;
          pax.position.set(bx, 0.42, bz);
          pax.rotation.y = Math.PI * 0.5; // 預設面向 +X 軌道側
          root.add(pax);
          platformPassengers.push({
            stationIdx: idx,
            stS: st.s,
            obj: pax,
            baseX: bx,
            baseZ: bz,
            phase: (idx * 1.7 + k * 0.9),
          });
        }
      });
    })
    .catch((err) => console.warn("Passengers GLB load fallback:", err));

  let timeAcc = 0;
  return {
    stationGroups,
    update(dt, playerS = 0, boardingStationIdx = -1) {
      timeAcc += dt;
      // 距離分塊剔除：只顯示玩家附近站台（C5 夢時代摩天輪放寬至 760m 保留遠景天際線）
      for (let i = 0; i < stationGroups.length; i++) {
        const maxDist = i === 1 ? 760 : 460;
        stationGroups[i].visible = Math.abs(STATIONS[i].s - playerS) < maxDist;
      }
      // 摩天輪等動畫僅在靠近 C5 時更新
      if (Math.abs(STATIONS[1].s - playerS) < 760) {
        for (const fn of animated.updaters) fn(dt);
      }
      for (const p of platformPassengers) {
        const dS = Math.abs(p.stS - playerS);
        if (dS > 180) continue; // 遠端月台乘客休眠，省 CPU！
        const isBoarding = p.stationIdx === boardingStationIdx;
        if (isBoarding) {
          p.obj.position.x += (-1.35 - p.obj.position.x) * Math.min(1, dt * 2.8);
          const dist = Math.abs(-1.35 - p.obj.position.x);
          const s = Math.max(0.01, Math.min(1, dist / 0.9));
          p.obj.scale.set(s, s, s);
        } else {
          p.obj.position.x += (p.baseX - p.obj.position.x) * Math.min(1, dt * 2.5);
          p.obj.scale.set(1, 1, 1);
          const bob = Math.sin(timeAcc * 2.0 + p.phase) * 0.018;
          p.obj.position.y = 0.42 + bob;
          const targetYaw = dS < 65 ? Math.PI * 0.25 : Math.PI * 0.5;
          p.obj.rotation.y += (targetYaw - p.obj.rotation.y) * Math.min(1, dt * 3.0);
        }
      }
    },
  };
}
