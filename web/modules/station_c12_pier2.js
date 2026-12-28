// C12 駁二大義專屬地標精雕模組（搭配 stations.js 共用精緻月台，避免重複疊加！）
// - 右側：駁二大義紅磚斜屋頂倉庫群（C7 / C8 / C9 掛牌＋白框工業窗＋深灰鐵捲門，保留人行道淨空）
// - 左側：純白斜張旋轉大港橋（精準移至左側高雄港第三船渠真實水面位置！）

import * as THREE from "three";
import { makeBuildingFacadeTextures } from "./textures.js";

function makeWarehouseSign(label, sub) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1b242c";
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = "#e0a94f";
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 54px 'Noto Sans TC', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 128, 48);
  ctx.fillStyle = "#e8c482";
  ctx.font = "700 22px 'Noto Sans TC', sans-serif";
  ctx.fillText(sub, 128, 96);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildUltraC12Pier2(root) {
  const g = new THREE.Group();
  const facades = makeBuildingFacadeTextures();
  const brickTex = facades.brick;
  brickTex.wrapS = THREE.RepeatWrapping;
  brickTex.wrapT = THREE.RepeatWrapping;
  brickTex.repeat.set(3, 1.5);

  const matSteel = new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.32, metalness: 0.72 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x1b2228, roughness: 0.55 });
  const matBrick = new THREE.MeshStandardMaterial({ map: brickTex, color: 0xb95c44, roughness: 0.85 });
  const matRoofTile = new THREE.MeshStandardMaterial({ color: 0x583c34, roughness: 0.78 });
  const matTrim = new THREE.MeshStandardMaterial({ color: 0xf2efe9, roughness: 0.6 });
  const matWhiteBridge = new THREE.MeshStandardMaterial({ color: 0xf7f9fb, roughness: 0.32, metalness: 0.18 });
  const matCable = new THREE.MeshStandardMaterial({ color: 0xd4dde4, roughness: 0.3, metalness: 0.7 });

  // 1. 駁二大義紅磚斜屋頂倉庫群（位於軌道右側 +22m，保留大義街完整人行道淨空）
  function buildPier2Warehouse(wx, wz, len, width, wallH, label) {
    const wg = new THREE.Group();
    wg.position.set(wx, 0, wz);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(width, wallH, len), matBrick);
    wall.position.y = wallH * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    wg.add(wall);

    const roofSlope = Math.hypot(width * 0.56, 2.6);
    const roofAngle = Math.atan2(2.6, width * 0.56);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(roofSlope, 0.18, len + 0.8), matRoofTile);
      panel.position.set(side * width * 0.28, wallH + 1.25, 0);
      panel.rotation.z = -side * roofAngle;
      panel.castShadow = true;
      wg.add(panel);
    }

    for (let z = -len * 0.36; z <= len * 0.36; z += 5.4) {
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.85, 2.2), matTrim);
      winFrame.position.set(-width * 0.5 - 0.03, wallH * 0.62, z);
      wg.add(winFrame);
      const winGlass = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.55, 1.9), matDark);
      winGlass.position.set(-width * 0.5 - 0.04, wallH * 0.62, z);
      wg.add(winGlass);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.2, 3.6), matSteel);
    door.position.set(-width * 0.5 - 0.04, 1.6, 0);
    wg.add(door);

    const signTex = makeWarehouseSign(label, "PIER-2 DAYI");
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 1.2, 2.4),
      [matDark, new THREE.MeshBasicMaterial({ map: signTex }), matDark, matDark, matDark, matDark]
    );
    sign.position.set(-width * 0.5 - 0.12, wallH - 0.9, 0);
    wg.add(sign);

    return wg;
  }

  g.add(buildPier2Warehouse(21.5, -18, 22, 11.5, 6.2, "C7 倉庫"));
  g.add(buildPier2Warehouse(21.5, 12, 24, 11.5, 6.6, "C8 倉庫"));
  g.add(buildPier2Warehouse(21.5, 42, 22, 11.5, 6.2, "C9 倉庫"));

  // 2. 高雄經典地標「純白斜張旋轉大港橋」（精準位於車站左側 -48m 高雄港第三船渠真實水面！）
  const bridge = new THREE.Group();
  bridge.position.set(-48, 0.2, 8);
  bridge.rotation.y = Math.PI * 0.05;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(62, 0.9, 7.6), matWhiteBridge);
  deck.position.y = 3.6;
  deck.castShadow = true;
  bridge.add(deck);
  for (const bz of [-3.6, 3.6]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(62, 1.15, 0.22), matWhiteBridge);
    rail.position.set(0, 4.5, bz);
    bridge.add(rail);
  }
  const pivotPier = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 4.0, 18), matWhiteBridge);
  pivotPier.position.set(4, 1.6, 0);
  bridge.add(pivotPier);
  const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.85, 24, 14), matWhiteBridge);
  pylon.position.set(4, 13.5, 0);
  pylon.rotation.z = 0.22;
  pylon.castShadow = true;
  bridge.add(pylon);

  const topPt = new THREE.Vector3(1.3, 24.0, 0);
  for (let i = 0; i < 10; i++) {
    const anchorX = -26 + i * 5.8;
    if (Math.abs(anchorX - 4) < 3) continue;
    for (const az of [-3.4, 3.4]) {
      const botPt = new THREE.Vector3(anchorX, 4.2, az);
      const dist = topPt.distanceTo(botPt);
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, dist, 5), matCable);
      cable.position.copy(topPt).add(botPt).multiplyScalar(0.5);
      cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), botPt.clone().sub(topPt).normalize());
      bridge.add(cable);
    }
  }
  g.add(bridge);

  root.add(g);
}
