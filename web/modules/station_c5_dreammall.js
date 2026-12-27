// 第 2 站「C5 夢時代站」超高精細度示範模組
// 包含：夢時代本館、藍鯨館、立體空橋、24 車廂重力下垂「高雄之眼」摩天輪、
//       時代大道大王椰子林蔭、左側時代公園、以及精雕現代輕軌月台（刷卡機、長椅、玻璃背牆、斜坡）

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// 夢時代暖米白石材＋玻璃帷幕立面貼圖（純幾何現代建築，無侵權商標）
function makeMallFacadeTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#ece5d9";
  ctx.fillRect(0, 0, 512, 256);

  // 水平石材分層線與大片玻璃帷幕帶
  for (let row = 0; row < 4; row++) {
    const y = row * 64;
    ctx.fillStyle = "#d9d0c1";
    ctx.fillRect(0, y, 512, 6);
    // 連續玻璃帶
    ctx.fillStyle = row === 0 ? "#4c7d9c" : "#5e8dab";
    ctx.fillRect(10, y + 14, 492, 34);
    // 玻璃斜向日光反光
    ctx.fillStyle = "rgba(210, 238, 255, 0.34)";
    for (let x = 20; x < 490; x += 48) {
      ctx.fillRect(x, y + 16, 18, 30);
    }
    // 垂直鋁窗框
    ctx.fillStyle = "#c8c2b6";
    for (let x = 10; x <= 502; x += 32) {
      ctx.fillRect(x, y + 12, 3, 38);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 藍鯨館海洋藍弧形玻璃帷幕貼圖
function makeBlueWhaleTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#1c6da8");
  grad.addColorStop(0.5, "#2b8ac4");
  grad.addColorStop(1, "#18598a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // 流線白色水平百葉遮陽鰭片
  ctx.fillStyle = "rgba(235, 246, 255, 0.55)";
  for (let y = 16; y < 256; y += 28) {
    ctx.fillRect(0, y, 256, 4);
  }
  ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
  for (let x = 0; x < 256; x += 32) {
    ctx.fillRect(x, 0, 2, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 建立一棵高聳的「大王椰子樹」（時代大道招牌行道樹！）
function createRoyalPalm(height = 9.5) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0xa69d8e });
  const shaftMat = new THREE.MeshLambertMaterial({ color: 0x5c8c42 });
  const frondMat = new THREE.MeshLambertMaterial({ color: 0x3f8a39, side: THREE.DoubleSide });

  // 略帶膨肚的灰白大王椰子樹幹
  const lowerH = height * 0.78;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, lowerH, 8), trunkMat);
  trunk.position.y = lowerH * 0.5;
  g.add(trunk);

  // 翠綠葉鞘（樹幹最頂段）
  const shaftH = height * 0.22;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, shaftH, 8), shaftMat);
  shaft.position.y = lowerH + shaftH * 0.5;
  g.add(shaft);

  // 9 片放射狀弧形羽狀椰葉
  const crownY = height;
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2;
    const frondPivot = new THREE.Group();
    frondPivot.position.y = crownY;
    frondPivot.rotation.y = ang;
    // 葉柄微垂
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.62, 3.6, 4), frondMat);
    leaf.scale.set(0.35, 1.0, 1.0);
    leaf.rotation.z = -Math.PI * 0.58 - (i % 2) * 0.14;
    leaf.position.set(1.55, 0.15 - (i % 2) * 0.22, 0);
    frondPivot.add(leaf);
    g.add(frondPivot);
  }
  return g;
}

// 精雕 C5 夢時代站現代無障礙月台（取代通用月台）
function buildDetailedC5Platform(st, signTex) {
  const g = new THREE.Group();
  const matGranite = new THREE.MeshLambertMaterial({ color: 0xd0d5d8 });
  const matDarkStrip = new THREE.MeshLambertMaterial({ color: 0x5d676e });
  const matYellow = new THREE.MeshLambertMaterial({ color: 0xf4c430 });
  const matWhite = new THREE.MeshLambertMaterial({ color: 0xf4f7f9 });
  const matLrtGreen = new THREE.MeshLambertMaterial({ color: 0x22a055 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x8ec5e0,
    transparent: true,
    opacity: 0.42,
    roughness: 0.15,
    metalness: 0.3,
  });
  const matWood = new THREE.MeshLambertMaterial({ color: 0xa67346 });
  const matLed = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });

  // 主月台底板（島式月台寬 2.5m 置中於 -2.6m -> [-3.85, -1.35]，與雙軌 0m / -5.35m 保持安全淨空）
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 38), matGranite);
  deck.position.set(-2.6, 0.21, 14);
  g.add(deck);

  // 前後無障礙斜坡
  for (const [rz, rotX] of [[-6.5, -0.14], [34.5, 0.14]]) {
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.18, 3.4), matGranite);
    ramp.position.set(-2.6, 0.14, rz);
    ramp.rotation.x = rotX;
    g.add(ramp);
  }

  // 防滑深色條與黃色導盲磚線
  const darkBand = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 37.8), matDarkStrip);
  darkBand.position.set(-1.72, 0.43, 14);
  const tactile = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 37.8), matYellow);
  tactile.position.set(-1.42, 0.435, 14);
  g.add(darkBand, tactile);

  // 軌道白停止線與右側「停」標誌
  const stopMark = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.48), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  stopMark.rotation.x = -Math.PI / 2;
  stopMark.position.set(0, 0.06, 0);
  g.add(stopMark);

  const stopPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.85, 6), matWhite);
  stopPost.position.set(1.55, 0.92, 0);
  const stopBoard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.06), new THREE.MeshBasicMaterial({ color: 0x1976d2 }));
  stopBoard.position.set(1.55, 1.9, 0);
  g.add(stopPost, stopBoard);

  // 現代雙翼流線雨遮＋暖白底部 LED 燈條（收窄至不侵犯對向軌道淨空）
  const roofMain = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.22, 32), matWhite);
  roofMain.position.set(-2.6, 3.85, 14);
  const roofAccent = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.08, 32.1), matLrtGreen);
  roofAccent.position.set(-2.6, 3.98, 14);
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 30), matLed);
  ledStrip.position.set(-2.6, 3.72, 14);
  g.add(roofMain, roofAccent, ledStrip);

  // 雕塑感 V 型鋼柱與玻璃擋風背牆
  for (let z = 1; z <= 27; z += 6.5) {
    const colA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.45, 0.22), matWhite);
    colA.position.set(-3.35, 2.15, z - 0.35);
    colA.rotation.x = 0.08;
    const colB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.45, 0.22), matWhite);
    colB.position.set(-3.35, 2.15, z + 0.35);
    colB.rotation.x = -0.08;
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.45, 0.95), matLrtGreen);
    collar.position.set(-3.35, 2.75, z);
    g.add(colA, colB, collar);
  }
  const glassBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.35, 26), matGlass);
  glassBack.position.set(-3.72, 1.65, 14);
  g.add(glassBack);

  // 月台木紋候車長椅（4 張）
  for (const bz of [5, 11, 18, 24]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 2.4), matWood);
    seat.position.set(-3.1, 0.85, bz);
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.1), matDarkStrip);
    leg1.position.set(-3.1, 0.62, bz - 0.85);
    const leg2 = leg1.clone();
    leg2.position.z = bz + 0.85;
    g.add(seat, leg1, leg2);
  }

  // 高雄輕軌招牌「綠色電子票證刷卡機柱」（2 座）
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x76e0ff });
  for (const vz of [-2.2, 29.8]) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.32, 0.24), matLrtGreen);
    body.position.set(-2.35, 1.08, vz);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.28), matDarkStrip);
    head.position.set(-2.35, 1.62, vz);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.16), screenMat);
    scr.position.set(-2.35, 1.63, vz - 0.15);
    g.add(body, head, scr);
  }

  // 醒目站名燈箱牌
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signBox = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.94, 0.18), [
    matWhite, matWhite, matWhite, matWhite, signMat, signMat,
  ]);
  signBox.position.set(-2.55, 3.12, 0.4);
  g.add(signBox);

  return g;
}

export function buildDetailedC5DreamMall(root, st, signTex) {
  // 1. 精雕 C5 月台本體
  root.add(buildDetailedC5Platform(st, signTex));

  // 2. 時代廣場迎賓大鋪面、花台與斑馬線
  const matPlaza = new THREE.MeshLambertMaterial({ color: 0xd9d5cc });
  const matStep = new THREE.MeshLambertMaterial({ color: 0xc5bfb3 });
  const matHedge = new THREE.MeshLambertMaterial({ color: 0x3b7d38 });
  const plazaR = new THREE.Mesh(new THREE.PlaneGeometry(78, 178), matPlaza);
  plazaR.rotation.x = -Math.PI / 2;
  plazaR.position.set(54, 0.02, -4);
  root.add(plazaR);

  // 車站前方行人穿越道斑馬線（z = -12m）
  const matWhite = new THREE.MeshBasicMaterial({ color: 0xf4f6f8 });
  for (let x = -16; x <= 14; x += 1.6) {
    if (x > -7.8 && x < 2.2) continue; // 避開加寬後的草皮雙軌區
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 3.6), matWhite);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(x, 0.04, -12);
    root.add(stripe);
  }

  // 3. 夢時代購物中心本館（右側 +48m，z = -62..+18m）
  const mallTex = makeMallFacadeTexture();
  mallTex.repeat.set(3, 1.5);
  const matMallSide = new THREE.MeshLambertMaterial({ map: mallTex });
  const matMallWall = new THREE.MeshLambertMaterial({ color: 0xe8e0d3 });
  const matMallRoof = new THREE.MeshLambertMaterial({ color: 0xd2ccc0 });
  const matGlassAtrium = new THREE.MeshStandardMaterial({ color: 0x5d96ba, roughness: 0.16, metalness: 0.45 });
  const matAccentBar = new THREE.MeshBasicMaterial({ color: 0xffb74d });

  const mainMall = new THREE.Mesh(new THREE.BoxGeometry(38, 25, 78), [
    matMallSide, matMallSide, matMallRoof, matMallRoof, matMallSide, matMallSide,
  ]);
  mainMall.position.set(48, 12.5, -22);
  root.add(mainMall);

  // 本館挑高圓弧玻璃中庭大廳＋迎賓雨遮＋階梯廣場
  const atrium = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 23, 20, 1, false, -Math.PI * 0.5, Math.PI), matGlassAtrium);
  atrium.position.set(29, 11.5, -22);
  root.add(atrium);

  const marquee = new THREE.Mesh(new THREE.BoxGeometry(8, 0.7, 28), matMallWall);
  marquee.position.set(25.5, 5.2, -22);
  const marqueeGlow = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.18, 28.2), matAccentBar);
  marqueeGlow.position.set(25.5, 5.55, -22);
  root.add(marquee, marqueeGlow);

  // 迎賓廣場 3 層寬階梯與植栽花台
  for (let i = 0; i < 3; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(4 - i * 1.1, 0.35, 36), matStep);
    step.position.set(21 + i * 1.1, 0.175 + i * 0.35, -22);
    root.add(step);
  }
  for (const hz of [-48, -36, -6, 8]) {
    const planter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.65, 6.5), matMallWall);
    planter.position.set(22, 0.32, hz);
    const hedge = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.75, 5.9), matHedge);
    hedge.position.set(22, 0.9, hz);
    root.add(planter, hedge);
  }

  // 4. 標誌性「藍鯨館」（右側 +44m，z = +26..+72m）＋ 立體空中走廊空橋！
  const whaleTex = makeBlueWhaleTexture();
  whaleTex.repeat.set(2, 1);
  const matWhale = new THREE.MeshStandardMaterial({ map: whaleTex, roughness: 0.22, metalness: 0.32 });
  const whaleBase = new THREE.Mesh(new THREE.CylinderGeometry(20, 22, 20, 24), matWhale);
  whaleBase.scale.set(0.85, 1.0, 1.25);
  whaleBase.position.set(44, 10, 48);
  root.add(whaleBase);

  // 藍鯨館流線白色露台環
  for (const ry of [6.5, 13.0, 19.5]) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(21.4, 21.4, 0.65, 24), matMallWall);
    fin.scale.set(0.85, 1.0, 1.25);
    fin.position.set(44, ry, 48);
    root.add(fin);
  }

  // 連接本館與藍鯨館的立體玻璃空橋
  const skybridge = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.4, 24), matGlassAtrium);
  skybridge.position.set(36, 11.5, 20);
  const skybridgeFrame = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.6, 24.4), matMallWall);
  skybridgeFrame.position.set(36, 9.1, 20);
  const skybridgeTop = skybridgeFrame.clone();
  skybridgeTop.position.y = 13.9;
  root.add(skybridge, skybridgeFrame, skybridgeTop);

  // 5. 超精細「高雄之眼」旋轉摩天輪（雙鋼骨環＋24 輻射鋼索＋24 顆重力垂直繽紛車廂！）
  const wheelCenter = new THREE.Vector3(38, 46, -24);
  const wheelGroup = new THREE.Group();
  wheelGroup.position.copy(wheelCenter);
  wheelGroup.rotation.y = Math.PI * 0.14;

  const rimOuter = new THREE.Mesh(
    new THREE.TorusGeometry(17.5, 0.42, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0xffeef6 })
  );
  const rimMid = new THREE.Mesh(
    new THREE.TorusGeometry(15.2, 0.28, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0x76dcff })
  );
  const rimInner = new THREE.Mesh(
    new THREE.TorusGeometry(9.2, 0.22, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd166 })
  );
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(2.4, 2.4, 2.6, 16),
    new THREE.MeshLambertMaterial({ color: 0xf4f7fa })
  );
  hub.rotation.x = Math.PI / 2;
  wheelGroup.add(rimOuter, rimMid, rimInner, hub);

  const spokeMat = new THREE.MeshBasicMaterial({ color: 0xe6f2fa });
  const cabColors = [0xff6b8b, 0xffbe0b, 0x4cc9f0, 0x72efdd, 0x80ed99, 0xc77dff];
  const cabGlassMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff });
  const gondolas = [];

  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    if (i < 12) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 35, 5), spokeMat);
      spoke.rotation.z = ang;
      wheelGroup.add(spoke);
    }
    // 每個車廂包在獨立 Pivot 中，旋轉時反轉角度以保持重力垂直下垂！
    const cabPivot = new THREE.Group();
    cabPivot.position.set(Math.cos(ang) * 17.5, Math.sin(ang) * 17.5, 0);
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 5), spokeMat);
    hanger.position.y = -0.35;
    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 1.55, 1.35),
      new THREE.MeshLambertMaterial({ color: cabColors[i % cabColors.length] })
    );
    pod.position.y = -1.2;
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.58, 1.15), cabGlassMat);
    win.position.y = -1.08;
    cabPivot.add(hanger, pod, win);
    wheelGroup.add(cabPivot);
    gondolas.push(cabPivot);
  }
  root.add(wheelGroup);

  // 雙排 A 字型鋼構支撐塔（落地至本館頂樓 y = 25m）
  const matTower = new THREE.MeshLambertMaterial({ color: 0xd8e0e6 });
  for (const tz of [-6.5, 6.5]) {
    for (const tx of [-2.4, 2.4]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.55, 24, 8), matTower);
      leg.position.set(wheelCenter.x + tx, 34.5, wheelCenter.z + tz * 0.72);
      leg.rotation.x = tz > 0 ? -0.24 : 0.24;
      root.add(leg);
    }
  }

  // 6. 時代大道「大王椰子樹」雙排林蔭（沿軌道兩側 -105m .. +95m）
  for (let z = -98; z <= 92; z += 14) {
    // 右側車道外緣椰林（+15.8m）
    const pR = createRoyalPalm(9.2 + (Math.abs(z) % 3) * 0.7);
    pR.position.set(15.8, 0, z);
    root.add(pR);
    // 左側時代公園緣椰林（-19.2m，配合左側車道外移）
    if (z < -16 || z > 38) {
      const pL = createRoyalPalm(8.8 + (Math.abs(z + 5) % 3) * 0.6);
      pL.position.set(-19.2, 0, z);
      root.add(pL);
    }
  }

  // 7. 左側「時代公園」（草坡、白色現代張力帆遮陽涼亭、步道花台與彩色兒童遊具意象）
  const matLawn = new THREE.MeshLambertMaterial({ color: 0x5ca648 });
  const parkLawn = new THREE.Mesh(new THREE.PlaneGeometry(66, 175), matLawn);
  parkLawn.rotation.x = -Math.PI / 2;
  parkLawn.position.set(-50, 0.015, -4);
  root.add(parkLawn);

  // 公園蜿蜒步道與白色現代遮陽涼亭（2 座）
  const matPath = new THREE.MeshLambertMaterial({ color: 0xe3dfd5 });
  const parkPath = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 165), matPath);
  parkPath.rotation.x = -Math.PI / 2;
  parkPath.position.set(-25, 0.03, -4);
  root.add(parkPath);

  const matSail = new THREE.MeshLambertMaterial({ color: 0xfafcff, side: THREE.DoubleSide });
  for (const pz of [-34, 24]) {
    const sail = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.6, 4), matSail);
    sail.position.set(-34, 5.2, pz);
    sail.rotation.y = Math.PI / 4;
    root.add(sail);
    for (const [px, oz] of [[-38.5, -4.5], [-29.5, -4.5], [-38.5, 4.5], [-29.5, 4.5]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.4, 6), matTower);
      pole.position.set(px, 2.2, pz + oz);
      root.add(pole);
    }
  }

  // 公園趣味彩色幾何遊具丘（兒童遊戲區意象）
  const playColors = [0xff7b54, 0xffd166, 0x4cc9f0];
  playColors.forEach((col, i) => {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.8 - i * 0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshLambertMaterial({ color: col })
    );
    dome.position.set(-42 - i * 5.2, 0, -4 + i * 7.5);
    root.add(dome);
  });

  // 公園景觀矮燈柱
  const matBollard = new THREE.MeshLambertMaterial({ color: 0x454f56 });
  const matWarmLamp = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  for (let z = -72; z <= 64; z += 18) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.3, 6), matBollard);
    bollard.position.set(-22.4, 0.65, z);
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 6), matWarmLamp);
    bulb.position.set(-22.4, 1.38, z);
    root.add(bollard, bulb);
  }

  return {
    update(dt) {
      wheelGroup.rotation.z += dt * 0.22;
      // 每個摩天輪車廂反向補償角度，維持真實重力垂直下垂！
      for (const cab of gondolas) {
        cab.rotation.z = -wheelGroup.rotation.z;
      }
    },
  };
}
