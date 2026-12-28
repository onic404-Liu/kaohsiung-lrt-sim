// 高雄輕軌環狀線全線 38 站「極限清晰精緻月台」與候車乘客模組
// - 每站皆標配：3D 雙軌混凝土枕木(InstancedMesh)、玻璃採光雨遮＋鋼構斜撐、黃色刷卡機×4、
//               自動售票機、木質候車長椅×3、現代雙臂路燈×8、6 位 Blender 候車乘客
// - C11 真愛碼頭高架站額外配置景觀玻璃護欄；C12 駁二大義額外掛載紅磚倉庫群與左側港灣大港橋
// - 全線採共用幾何／材質＋±650m 距離剔除，38 站同時存在但平常只渲染眼前 1~2 站，極致省效能！

import * as THREE from "three";
import { STATIONS, getPoseAtS, signedLoopDelta } from "./route_top10.js";
import { loadPassengersKit, cloneWithTint } from "./asset_loader.js";
import { buildUltraC12Pier2 } from "./station_c12_pier2.js";

function makeStationSignTexture(id, name, tag) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#162028";
  ctx.fillRect(0, 0, 512, 160);
  ctx.fillStyle = "#22a055";
  ctx.fillRect(0, 0, 148, 160);
  ctx.fillRect(0, 146, 512, 14);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 48px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(id, 74, 80);

  ctx.textAlign = "left";
  ctx.font = "800 44px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.fillText(name, 164, 64);

  ctx.fillStyle = "#b7e8c9";
  ctx.font = "600 22px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.fillText(tag, 164, 114);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SHARED_GEO = {
  deck: new THREE.BoxGeometry(2.5, 0.42, 38),
  edge: new THREE.BoxGeometry(0.18, 0.04, 38),
  ramp: new THREE.BoxGeometry(2.4, 0.22, 3.2),
  stopMark: new THREE.PlaneGeometry(2.2, 0.45),
  roof: new THREE.BoxGeometry(2.7, 0.20, 30),
  glassCanopy: new THREE.BoxGeometry(2.92, 0.06, 30.4),
  col: new THREE.BoxGeometry(0.30, 3.3, 0.30),
  band: new THREE.BoxGeometry(0.33, 0.42, 0.33),
  brace: new THREE.BoxGeometry(0.08, 0.9, 0.08),
  signBox: new THREE.BoxGeometry(2.8, 0.88, 0.16),
  stopPost: new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6),
  stopBoard: new THREE.BoxGeometry(0.45, 0.45, 0.06),
  sleeper: new THREE.BoxGeometry(2.1, 0.06, 0.22),
  benchTop: new THREE.BoxGeometry(0.45, 0.08, 2.4),
  benchLeg: new THREE.BoxGeometry(0.36, 0.42, 0.08),
  valPost: new THREE.CylinderGeometry(0.045, 0.055, 1.15, 8),
  valBox: new THREE.BoxGeometry(0.18, 0.34, 0.16),
  valScreen: new THREE.BoxGeometry(0.19, 0.10, 0.11),
  tvm: new THREE.BoxGeometry(0.68, 1.68, 0.52),
  tvmScreen: new THREE.BoxGeometry(0.42, 0.34, 0.54),
  lampPole: new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8),
  lampArm: new THREE.BoxGeometry(1.3, 0.08, 0.08),
  lampHead: new THREE.BoxGeometry(0.55, 0.12, 0.24),
  viaductRail: new THREE.BoxGeometry(0.08, 1.1, 38),
};

const SHARED_MAT = {
  concrete: new THREE.MeshLambertMaterial({ color: 0xc9d0d3 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xf4c41c, roughness: 0.35 }),
  canopy: new THREE.MeshLambertMaterial({ color: 0xf0f4f5 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: 0xaad4eb,
    roughness: 0.14,
    metalness: 0.05,
    transparent: true,
    opacity: 0.42,
  }),
  pillar: new THREE.MeshLambertMaterial({ color: 0xdce2e5 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.35, metalness: 0.68 }),
  steelLight: new THREE.MeshStandardMaterial({ color: 0xdbe3e8, roughness: 0.3, metalness: 0.52 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x9c6b43, roughness: 0.72 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b2228, roughness: 0.55 }),
  accent: new THREE.MeshLambertMaterial({ color: 0x22a055 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  stopBlue: new THREE.MeshBasicMaterial({ color: 0x1976d2 }),
  sleeper: new THREE.MeshStandardMaterial({ color: 0x5a5e60, roughness: 0.9 }),
  warmLamp: new THREE.MeshBasicMaterial({ color: 0xfff3c4 }),
};

// 預先算好 180 根站區雙軌 3D 枕木的矩陣（全線 38 站直接共用！）
const SLEEPER_MATRICES = (() => {
  const mats = [];
  const dummy = new THREE.Object3D();
  for (let z = -22; z <= 48; z += 0.8) {
    for (const tx of [0, -5.35]) {
      dummy.position.set(tx, 0.075, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }
  }
  return mats;
})();

function buildDetailedPlatform(st) {
  const g = new THREE.Group();

  // 1. 月台主體＋前後無障礙斜坡＋黃色導盲警示線
  const deck = new THREE.Mesh(SHARED_GEO.deck, SHARED_MAT.concrete);
  deck.position.set(-2.6, 0.21, 14);
  deck.receiveShadow = true;
  g.add(deck);

  for (const [rz, rotX] of [[-6.4, 0.12], [34.4, -0.12]]) {
    const ramp = new THREE.Mesh(SHARED_GEO.ramp, SHARED_MAT.concrete);
    ramp.position.set(-2.6, 0.11, rz);
    ramp.rotation.x = rotX;
    ramp.receiveShadow = true;
    g.add(ramp);
  }

  const edge = new THREE.Mesh(SHARED_GEO.edge, SHARED_MAT.yellow);
  edge.position.set(-1.43, 0.43, 14);
  g.add(edge);

  const edgeOpp = new THREE.Mesh(SHARED_GEO.edge, SHARED_MAT.yellow);
  edgeOpp.position.set(-3.77, 0.43, 14);
  g.add(edgeOpp);

  // 2. 軌道停止線白條與右側「停」標誌
  const stopMark = new THREE.Mesh(SHARED_GEO.stopMark, SHARED_MAT.white);
  stopMark.rotation.x = -Math.PI / 2;
  stopMark.position.set(0, 0.085, 0);
  g.add(stopMark);

  const stopPost = new THREE.Mesh(SHARED_GEO.stopPost, SHARED_MAT.pillar);
  stopPost.position.set(1.55, 0.9, 0);
  g.add(stopPost);

  const stopBoard = new THREE.Mesh(SHARED_GEO.stopBoard, SHARED_MAT.stopBlue);
  stopBoard.position.set(1.55, 1.85, 0);
  g.add(stopBoard);

  // 3. 站區 70m 雙軌 3D 混凝土枕木（單一 InstancedMesh，僅 1 Draw Call！）
  const sleepers = new THREE.InstancedMesh(SHARED_GEO.sleeper, SHARED_MAT.sleeper, SLEEPER_MATRICES.length);
  sleepers.receiveShadow = true;
  for (let i = 0; i < SLEEPER_MATRICES.length; i++) {
    sleepers.setMatrixAt(i, SLEEPER_MATRICES[i]);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  g.add(sleepers);

  // 4. 現代玻璃採光雨遮＋立柱＋鋼構斜撐桁架＋3 組木質候車長椅
  const roof = new THREE.Mesh(SHARED_GEO.roof, SHARED_MAT.canopy);
  roof.position.set(-2.6, 3.65, 14);
  g.add(roof);

  const glassTop = new THREE.Mesh(SHARED_GEO.glassCanopy, SHARED_MAT.glass);
  glassTop.position.set(-2.6, 3.79, 14);
  g.add(glassTop);

  for (let z = 2; z <= 26; z += 8) {
    const col = new THREE.Mesh(SHARED_GEO.col, SHARED_MAT.pillar);
    col.position.set(-2.7, 2.0, z);
    col.castShadow = true;
    g.add(col);

    const band = new THREE.Mesh(SHARED_GEO.band, SHARED_MAT.accent);
    band.position.set(-2.7, 2.7, z);
    g.add(band);

    for (const sx of [-1, 1]) {
      const brace = new THREE.Mesh(SHARED_GEO.brace, SHARED_MAT.steel);
      brace.position.set(-2.7 + sx * 0.45, 3.32, z);
      brace.rotation.z = sx * 0.65;
      g.add(brace);
    }

    if (z < 22) {
      const bench = new THREE.Mesh(SHARED_GEO.benchTop, SHARED_MAT.wood);
      bench.position.set(-2.65, 0.86, z + 4);
      bench.castShadow = true;
      g.add(bench);
      for (const lz of [-0.9, 0.9]) {
        const leg = new THREE.Mesh(SHARED_GEO.benchLeg, SHARED_MAT.steel);
        leg.position.set(-2.65, 0.63, z + 4 + lz);
        g.add(leg);
      }
    }
  }

  // 5. 高雄輕軌招牌黃色電子票證刷卡機（4 座）＋ 自動售票機（1 座）
  for (const vz of [1.6, 10.5, 18.5, 26.8]) {
    const post = new THREE.Mesh(SHARED_GEO.valPost, SHARED_MAT.steel);
    post.position.set(-2.05, 0.98, vz);
    g.add(post);
    const val = new THREE.Mesh(SHARED_GEO.valBox, SHARED_MAT.yellow);
    val.position.set(-2.05, 1.38, vz);
    val.castShadow = true;
    g.add(val);
    const scr = new THREE.Mesh(SHARED_GEO.valScreen, SHARED_MAT.dark);
    scr.position.set(-2.05, 1.44, vz);
    g.add(scr);
  }
  const tvm = new THREE.Mesh(SHARED_GEO.tvm, SHARED_MAT.steelLight);
  tvm.position.set(-2.65, 1.26, 29.2);
  tvm.castShadow = true;
  g.add(tvm);
  const tvmScreen = new THREE.Mesh(SHARED_GEO.tvmScreen, SHARED_MAT.dark);
  tvmScreen.position.set(-2.65, 1.56, 29.2);
  g.add(tvmScreen);

  // 6. 現代造型雙臂路燈（車站前後每隔 18m，共 8 盞）
  for (let z = -20; z <= 46; z += 18) {
    for (const lx of [-8.2, 4.4]) {
      const pole = new THREE.Mesh(SHARED_GEO.lampPole, SHARED_MAT.steel);
      pole.position.set(lx, 3.1, z);
      g.add(pole);
      const armDir = lx > 0 ? -1 : 1;
      const arm = new THREE.Mesh(SHARED_GEO.lampArm, SHARED_MAT.steel);
      arm.position.set(lx + armDir * 0.65, 6.1, z);
      g.add(arm);
      const head = new THREE.Mesh(SHARED_GEO.lampHead, SHARED_MAT.warmLamp);
      head.position.set(lx + armDir * 1.15, 6.02, z);
      g.add(head);
    }
  }

  // 7. C11 真愛碼頭高架站專屬玻璃安全護欄
  if (st.id === "C11") {
    for (const rx of [-7.1, 1.8]) {
      const rail = new THREE.Mesh(SHARED_GEO.viaductRail, SHARED_MAT.glass);
      rail.position.set(rx, 0.65, 14);
      g.add(rail);
    }
  }

  // 8. 站名燈箱牌（面向來車）
  const signTex = makeStationSignTexture(st.id, st.name, st.tag);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signBox = new THREE.Mesh(SHARED_GEO.signBox, [
    SHARED_MAT.pillar, SHARED_MAT.pillar, SHARED_MAT.pillar, SHARED_MAT.pillar, signMat, signMat,
  ]);
  signBox.position.set(-2.45, 3.05, 0.6);
  g.add(signBox);

  return g;
}

export function buildAllHeroStations(scene) {
  const stationEntries = [];
  const paxWaiters = [];

  for (const st of STATIONS) {
    const pose = getPoseAtS(st.s);
    const root = new THREE.Group();
    root.position.copy(pose.pos);
    root.rotation.y = pose.yaw;
    root.add(buildDetailedPlatform(st));
    if (st.id === "C12") {
      buildUltraC12Pier2(root);
    }
    root.visible = false;
    scene.add(root);
    stationEntries.push({ st, root });
  }

  // 非同步載入 Blender 候車乘客（每站 6 位，隨距離剔除零多餘繪製負擔）
  const shirtPalette = [0x3b76a8, 0xd46a4c, 0x3b8c66, 0xd9a738, 0x7c5899, 0xe8ecee];
  loadPassengersKit()
    .then((kit) => {
      const protos = [kit.Pax_Casual, kit.Pax_Commuter, kit.Pax_Student].filter(Boolean);
      if (!protos.length) return;
      stationEntries.forEach(({ st, root }, sIdx) => {
        for (let k = 0; k < 6; k++) {
          const proto = protos[(sIdx + k) % protos.length];
          const p = cloneWithTint(proto, "Shirt", shirtPalette[(sIdx * 3 + k) % shirtPalette.length]);
          const z = 3.2 + k * 4.5 + ((sIdx + k) % 2) * 0.8;
          const x = -2.25 - (k % 2) * 0.42;
          p.position.set(x, 0.43, z);
          p.rotation.y = Math.PI * 0.5;
          root.add(p);
          paxWaiters.push({ mesh: p, stS: st.s, baseX: x, phase: k * 1.3, boarded: false });
        }
      });
    })
    .catch((err) => console.warn("Failed to load platform passengers:", err));

  return {
    update(dt, elapsed, playerS = 0, doorsOpen = false) {
      for (const entry of stationEntries) {
        const dist = Math.abs(signedLoopDelta(playerS, entry.st.s));
        entry.root.visible = dist < 650;
      }
      for (const w of paxWaiters) {
        const dist = Math.abs(signedLoopDelta(playerS, w.stS));
        if (dist > 60) {
          if (w.boarded) {
            w.boarded = false;
            w.mesh.visible = true;
            w.mesh.position.x = w.baseX;
          }
          continue;
        }
        if (doorsOpen && dist < 24) {
          w.mesh.position.x += dt * 1.15;
          if (w.mesh.position.x > -1.25) {
            w.mesh.visible = false;
            w.boarded = true;
          }
        } else {
          w.mesh.position.y = 0.43 + Math.abs(Math.sin(elapsed * 2.2 + w.phase)) * 0.015;
        }
      }
    },
  };
}
