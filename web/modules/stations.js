// 高雄輕軌環狀線全線 38 站現代輕軌月台與候車乘客模組（含距離剔除，僅渲染列車周邊車站！）

import * as THREE from "three";
import { STATIONS, getPoseAtS, signedLoopDelta } from "./route_top10.js";
import { loadPassengersKit, cloneWithTint } from "./asset_loader.js";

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
  stopMark: new THREE.PlaneGeometry(2.2, 0.45),
  roof: new THREE.BoxGeometry(2.7, 0.22, 30),
  col: new THREE.BoxGeometry(0.30, 3.3, 0.30),
  band: new THREE.BoxGeometry(0.33, 0.42, 0.33),
  signBox: new THREE.BoxGeometry(2.8, 0.88, 0.16),
  stopPost: new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6),
  stopBoard: new THREE.BoxGeometry(0.45, 0.45, 0.06),
};

const SHARED_MAT = {
  concrete: new THREE.MeshLambertMaterial({ color: 0xc9d0d3 }),
  yellow: new THREE.MeshLambertMaterial({ color: 0xf4c430 }),
  canopy: new THREE.MeshLambertMaterial({ color: 0xf0f4f5 }),
  pillar: new THREE.MeshLambertMaterial({ color: 0xdce2e5 }),
  accent: new THREE.MeshLambertMaterial({ color: 0x22a055 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  stopBlue: new THREE.MeshBasicMaterial({ color: 0x1976d2 }),
};

function buildBasePlatform(st) {
  const g = new THREE.Group();

  const deck = new THREE.Mesh(SHARED_GEO.deck, SHARED_MAT.concrete);
  deck.position.set(-2.6, 0.21, 14);
  deck.receiveShadow = true;
  g.add(deck);

  const edge = new THREE.Mesh(SHARED_GEO.edge, SHARED_MAT.yellow);
  edge.position.set(-1.43, 0.43, 14);
  g.add(edge);

  const stopMark = new THREE.Mesh(SHARED_GEO.stopMark, SHARED_MAT.white);
  stopMark.rotation.x = -Math.PI / 2;
  stopMark.position.set(0, 0.06, 0);
  g.add(stopMark);

  const roof = new THREE.Mesh(SHARED_GEO.roof, SHARED_MAT.canopy);
  roof.position.set(-2.6, 3.65, 14);
  g.add(roof);

  for (let z = 2; z <= 26; z += 8) {
    const col = new THREE.Mesh(SHARED_GEO.col, SHARED_MAT.pillar);
    col.position.set(-2.7, 2.0, z);
    g.add(col);
    const band = new THREE.Mesh(SHARED_GEO.band, SHARED_MAT.accent);
    band.position.set(-2.7, 2.7, z);
    g.add(band);
  }

  const signTex = makeStationSignTexture(st.id, st.name, st.tag);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signBox = new THREE.Mesh(SHARED_GEO.signBox, [
    SHARED_MAT.pillar, SHARED_MAT.pillar, SHARED_MAT.pillar, SHARED_MAT.pillar, signMat, signMat,
  ]);
  signBox.position.set(-2.45, 3.05, 0.6);
  g.add(signBox);

  const stopPost = new THREE.Mesh(SHARED_GEO.stopPost, SHARED_MAT.pillar);
  stopPost.position.set(1.55, 0.9, 0);
  g.add(stopPost);

  const stopBoard = new THREE.Mesh(SHARED_GEO.stopBoard, SHARED_MAT.stopBlue);
  stopBoard.position.set(1.55, 1.85, 0);
  g.add(stopBoard);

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
    root.add(buildBasePlatform(st));
    root.visible = false;
    scene.add(root);
    stationEntries.push({ st, root });
  }

  // 非同步載入 Blender 候車乘客（每站 4 位，只隨車站顯示，零多餘繪製負擔）
  const shirtPalette = [0x3b76a8, 0xd46a4c, 0x3b8c66, 0xd9a738, 0x7c5899, 0xe8ecee];
  loadPassengersKit()
    .then((kit) => {
      const protos = [kit.Pax_Casual, kit.Pax_Commuter, kit.Pax_Student].filter(Boolean);
      if (!protos.length) return;
      stationEntries.forEach(({ st, root }, sIdx) => {
        for (let k = 0; k < 4; k++) {
          const proto = protos[(sIdx + k) % protos.length];
          const p = cloneWithTint(proto, "Shirt", shirtPalette[(sIdx * 3 + k) % shirtPalette.length]);
          const z = 4 + k * 6.5 + ((sIdx + k) % 2) * 1.1;
          const x = -2.35 - (k % 2) * 0.35;
          p.position.set(x, 0.43, z);
          p.rotation.y = Math.PI * 0.5;
          root.add(p);
          paxWaiters.push({ mesh: p, stS: st.s, baseX: x, phase: k * 1.4, boarded: false });
        }
      });
    })
    .catch((err) => console.warn("Failed to load platform passengers:", err));

  return {
    update(dt, elapsed, playerS = 0, doorsOpen = false) {
      // 距離剔除：只顯示玩家前後 ±650 m 內的車站（38 站平常只渲染 1~2 站！）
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
