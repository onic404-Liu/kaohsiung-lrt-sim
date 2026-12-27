// 程式化 PBR 材質貼圖庫（免下載大圖檔、手機秒開、去塑膠積木感）
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTex(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 1. 高解析自然高雄草皮軌道貼圖（1024×1024 細緻草葉噪點、修剪條紋與泥土點綴，避免近景馬賽克）
export function makeGrassTrackTexture() {
  const rand = mulberry32(101);
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#5f8a4c";
  ctx.fillRect(0, 0, 1024, 1024);

  // 柔和修剪色帶
  for (let x = 0; x < 1024; x += 128) {
    ctx.fillStyle = x % 256 === 0 ? "rgba(255,255,232,0.05)" : "rgba(22,42,18,0.06)";
    ctx.fillRect(x, 0, 128, 1024);
  }

  // 細微有機底噪斑塊（減少重複感）
  for (let i = 0; i < 900; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 10 + rand() * 28;
    ctx.fillStyle = rand() > 0.5 ? "rgba(116,154,78,0.09)" : "rgba(56,88,44,0.09)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 超密細草葉筆觸
  for (let i = 0; i < 28000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = rand();
    if (r < 0.42) ctx.fillStyle = "rgba(128, 168, 86, 0.34)";
    else if (r < 0.80) ctx.fillStyle = "rgba(58, 92, 46, 0.32)";
    else if (r < 0.94) ctx.fillStyle = "rgba(162, 158, 96, 0.24)";
    else ctx.fillStyle = "rgba(110, 96, 72, 0.20)";
    ctx.fillRect(x, y, 1.4 + rand() * 1.8, 3.5 + rand() * 6.5);
  }

  return finalizeTex(c, 2, 2, true);
}

// 2. 柏油車道貼圖（顆粒噪音、磨損車轍痕、兩側白邊與虛線）
export function makeAsphaltRoadTexture() {
  const rand = mulberry32(202);
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#464b52";
  ctx.fillRect(0, 0, 512, 512);

  // 細緻瀝青石粒
  for (let i = 0; i < 8500; i++) {
    const v = 54 + Math.floor(rand() * 36);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.32)`;
    ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }

  // 兩車道輪胎磨損壓痕（略深且微亮）
  const wheelBands = [85, 165, 345, 425];
  for (const bx of wheelBands) {
    const g = ctx.createLinearGradient(bx - 24, 0, bx + 24, 0);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(22,25,30,0.22)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(bx - 24, 0, 48, 512);
  }

  // 兩側白邊實線
  ctx.fillStyle = "rgba(226, 230, 232, 0.78)";
  ctx.fillRect(14, 0, 9, 512);
  ctx.fillRect(489, 0, 9, 512);

  // 中央白色車道虛線
  ctx.fillStyle = "rgba(236, 239, 240, 0.86)";
  ctx.fillRect(250, 42, 12, 198);

  return finalizeTex(c, 1, 1, true);
}

// 3. 四款高雄建築立面貼圖（玻璃商辦 / 暖色陽台大樓 / 騎樓透天 / 紅磚倉庫）
export function makeBuildingFacadeTextures() {
  const rand = mulberry32(303);

  // (A) 玻璃帷幕商辦大樓
  const cComm = document.createElement("canvas");
  cComm.width = 256;
  cComm.height = 512;
  {
    const ctx = cComm.getContext("2d");
    ctx.fillStyle = "#b8c7d1";
    ctx.fillRect(0, 0, 256, 512);
    for (let f = 0; f < 10; f++) {
      const y = f * 51.2;
      const g = ctx.createLinearGradient(0, y, 0, y + 40);
      g.addColorStop(0, "#6f92a8");
      g.addColorStop(0.45, "#46687f");
      g.addColorStop(1, "#335066");
      ctx.fillStyle = g;
      ctx.fillRect(6, y + 5, 244, 38);
      // 隨機反光亮窗
      for (let col = 0; col < 6; col++) {
        if (rand() > 0.55) {
          ctx.fillStyle = "rgba(205, 232, 248, 0.24)";
          ctx.fillRect(10 + col * 40, y + 7, 34, 34);
        }
        ctx.fillStyle = "rgba(210, 224, 234, 0.5)";
        ctx.fillRect(8 + col * 40, y + 4, 2, 40);
      }
      ctx.fillStyle = "#cfd8de";
      ctx.fillRect(0, y + 43, 256, 8);
    }
  }

  // (B) 高雄暖米色陽台住宅大樓
  const cRes = document.createElement("canvas");
  cRes.width = 256;
  cRes.height = 512;
  {
    const ctx = cRes.getContext("2d");
    ctx.fillStyle = "#dfd9ce";
    ctx.fillRect(0, 0, 256, 512);
    for (let f = 0; f < 8; f++) {
      const y = f * 64;
      // 磁磚細紋分層
      ctx.fillStyle = "rgba(95, 86, 74, 0.14)";
      ctx.fillRect(0, y, 256, 4);
      for (let col = 0; col < 4; col++) {
        const x = col * 64 + 8;
        // 陰影凹陷陽台
        ctx.fillStyle = "#54636e";
        ctx.fillRect(x, y + 14, 48, 30);
        // 玻璃微光
        ctx.fillStyle = rand() > 0.5 ? "rgba(182, 212, 232, 0.25)" : "rgba(40, 52, 62, 0.25)";
        ctx.fillRect(x + 3, y + 16, 20, 24);
        // 白色陽台欄杆
        ctx.fillStyle = "#ece7de";
        ctx.fillRect(x - 2, y + 36, 52, 11);
        ctx.fillStyle = "#b8b0a3";
        ctx.fillRect(x - 2, y + 46, 52, 4);
      }
    }
  }

  // (C) 台灣騎樓連棟透天（無任何文字與假招牌）
  const cShop = document.createElement("canvas");
  cShop.width = 256;
  cShop.height = 256;
  {
    const ctx = cShop.getContext("2d");
    ctx.fillStyle = "#d9d1c5";
    ctx.fillRect(0, 0, 256, 256);
    // 2–4 樓磁磚與鐵窗感
    for (let f = 0; f < 3; f++) {
      const y = f * 60 + 8;
      ctx.fillStyle = f === 0 ? "#c8bfb2" : "#dfd8cc";
      ctx.fillRect(0, y, 256, 56);
      for (let col = 0; col < 4; col++) {
        const x = col * 64 + 12;
        ctx.fillStyle = "#48545e";
        ctx.fillRect(x, y + 14, 40, 28);
        ctx.strokeStyle = "#e6e2da";
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y + 14, 40, 28);
        // 橫向冷氣架線條
        ctx.fillStyle = "#8a9298";
        ctx.fillRect(x + 6, y + 44, 14, 6);
      }
    }
    // 一樓深色陰影騎樓柱列
    ctx.fillStyle = "#2d3236";
    ctx.fillRect(0, 188, 256, 68);
    ctx.fillStyle = "#c9c1b4";
    for (let col = 0; col <= 4; col++) {
      ctx.fillRect(col * 64 - 5, 188, 10, 68);
    }
    ctx.fillStyle = "#b5aca0";
    ctx.fillRect(0, 182, 256, 8);
  }

  // (D) 駁二紅磚老倉庫立面
  const cBrick = document.createElement("canvas");
  cBrick.width = 256;
  cBrick.height = 256;
  {
    const ctx = cBrick.getContext("2d");
    ctx.fillStyle = "#985242";
    ctx.fillRect(0, 0, 256, 256);
    // 磚縫紋理
    for (let y = 0; y < 256; y += 16) {
      const off = (y / 16) % 2 === 0 ? 0 : 16;
      for (let x = -16; x < 256; x += 32) {
        const shade = Math.floor((rand() - 0.5) * 24);
        ctx.fillStyle = `rgb(${152 + shade}, ${82 + Math.floor(shade * 0.6)}, ${66 + Math.floor(shade * 0.5)})`;
        ctx.fillRect(x + off + 1, y + 1, 30, 14);
      }
    }
    // 復古拱形工業窗
    for (let col = 0; col < 3; col++) {
      const cx = col * 85 + 42;
      ctx.fillStyle = "#3a4044";
      ctx.beginPath();
      ctx.arc(cx, 128, 18, Math.PI, 0);
      ctx.lineTo(cx + 18, 178);
      ctx.lineTo(cx - 18, 178);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#d8cec4";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  return {
    commercial: finalizeTex(cComm, 1, 1, true),
    residential: finalizeTex(cRes, 1, 1, true),
    shophouse: finalizeTex(cShop, 1, 1, true),
    brick: finalizeTex(cBrick, 1, 1, true),
  };
}

// 4. 柔和葉片透光樹冠貼圖（Alpha Cutout，告別硬邦邦的幾何多面體球！）
export function makeFoliageCardTexture() {
  const rand = mulberry32(404);
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);

  // 多簇有機交疊的葉群
  for (let i = 0; i < 62; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 78;
    const lx = 128 + Math.cos(ang) * dist;
    const ly = 128 + Math.sin(ang) * dist * 0.85;
    const rx = 16 + rand() * 20;
    const ry = 10 + rand() * 14;
    const rot = rand() * Math.PI;
    const l = 38 + Math.floor(rand() * 22);
    const s = 32 + Math.floor(rand() * 18);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `hsl(${96 + rand() * 24}, ${s}%, ${l}%)`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = finalizeTex(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// 5. 流動水面波紋 Bump 貼圖
export function makeWaterBumpTexture() {
  const rand = mulberry32(505);
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 320; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 18 + rand() * 44;
    const h = 3 + rand() * 7;
    const b = rand() > 0.5 ? 205 : 60;
    ctx.fillStyle = `rgba(${b},${b},${b},0.22)`;
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTex(c, 6, 6, false);
}
