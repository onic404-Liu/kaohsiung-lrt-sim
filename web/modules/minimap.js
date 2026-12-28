// 右上角「高雄輕軌環狀線即時小地圖（Minimap）」— 內政部國土測繪中心 EMAP 臺灣通用電子地圖底圖版
// - 底圖：即時串流 NLSC EMAP 臺灣通用電子地圖（全環線 z=13 / 局部跟隨 z=15，含真實道路與地標！）
// - 疊加：22.95 km 閉合環狀軌道、38 站節點、下一站黃點標示、即時發光列車方向箭頭
// - 互動：點擊小地圖切換「全環線」／「跟隨」模式

import { ROUTE_DATA, STATIONS } from "./route_top10.js";
import { xzToLatLon, latLonToTile, tileBoundsXZ, nlscTileUrl } from "./nlsc_tiles.js";

export function createLoopMinimap(canvasEl, modeBadgeEl) {
  if (!canvasEl) return { update() {} };

  const ctx = canvasEl.getContext("2d");
  const pts = ROUTE_DATA.points;
  const ptCount = Math.floor(pts.length / 2);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < ptCount; i++) {
    const x = pts[i * 2];
    const z = pts[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cxAll = (minX + maxX) * 0.5;
  const czAll = (minZ + maxZ) * 0.5;
  const maxSpan = Math.max(maxX - minX, maxZ - minZ) * 1.16;

  // NLSC EMAP 圖磚快取（Browser Image 物件）
  const imgCache = new Map();
  function getTileImage(z, tx, ty) {
    const key = `${z}_${tx}_${ty}`;
    let rec = imgCache.get(key);
    if (rec) return rec.ready ? rec.img : null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    rec = { img, ready: false };
    imgCache.set(key, rec);
    img.onload = () => { rec.ready = true; };
    img.src = nlscTileUrl("EMAP", z, tx, ty);
    return null;
  }

  let mode = "loop"; // "loop" | "follow"
  canvasEl.addEventListener("click", () => {
    mode = mode === "loop" ? "follow" : "loop";
    if (modeBadgeEl) modeBadgeEl.textContent = mode === "loop" ? "全環線" : "跟隨";
  });

  function syncSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(90, Math.round(rect.width * dpr));
    const h = Math.max(90, Math.round(rect.height * dpr));
    if (canvasEl.width !== w || canvasEl.height !== h) {
      canvasEl.width = w;
      canvasEl.height = h;
    }
    return { w, h, dpr };
  }

  let lastDraw = 0;
  return {
    update(pose, nextStation, routeDir = 1, nowMs = performance.now()) {
      if (nowMs - lastDraw < 66) return;
      lastDraw = nowMs;

      const { w, h, dpr } = syncSize();
      ctx.fillStyle = "#0b141a";
      ctx.fillRect(0, 0, w, h);

      const centerX = mode === "loop" ? cxAll : pose.pos.x;
      const centerZ = mode === "loop" ? czAll : pose.pos.z;
      const viewSpan = mode === "loop" ? maxSpan : 1750;
      const scale = Math.min(w, h) / viewSpan;
      const hw = w * 0.5;
      const hh = h * 0.5;
      const toPx = (x, z) => [hw + (x - centerX) * scale, hh + (z - centerZ) * scale];

      // 1. 繪製 NLSC 臺灣通用電子地圖（EMAP）底圖圖磚！
      const tileZ = mode === "loop" ? 13 : 15;
      const halfWorldX = (w * 0.5) / scale;
      const halfWorldZ = (h * 0.5) / scale;
      const nwGeo = xzToLatLon(centerX - halfWorldX, centerZ - halfWorldZ);
      const seGeo = xzToLatLon(centerX + halfWorldX, centerZ + halfWorldZ);
      const tMin = latLonToTile(nwGeo.lat, nwGeo.lon, tileZ);
      const tMax = latLonToTile(seGeo.lat, seGeo.lon, tileZ);

      for (let tx = tMin.x; tx <= tMax.x; tx++) {
        for (let ty = tMin.y; ty <= tMax.y; ty++) {
          const img = getTileImage(tileZ, tx, ty);
          if (!img) continue;
          const b = tileBoundsXZ(tx, ty, tileZ);
          const [px0, py0] = toPx(b.xW, b.zN);
          const [px1, py1] = toPx(b.xE, b.zS);
          ctx.drawImage(img, px0, py0, px1 - px0 + 0.5, py1 - py0 + 0.5);
        }
      }

      // 輕微深色濾鏡增加對比，讓亮綠環狀軌道與列車箭頭極度醒目！
      ctx.fillStyle = "rgba(8, 16, 22, 0.24)";
      ctx.fillRect(0, 0, w, h);

      // 2. 繪製 22.95 km 閉合環狀軌道（深綠描邊＋亮綠內線）
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      const step = mode === "loop" ? 4 : 2;
      for (let i = 0; i < ptCount; i += step) {
        const [px, py] = toPx(pts[i * 2], pts[i * 2 + 1]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = "rgba(10, 48, 26, 0.85)";
      ctx.lineWidth = 4.4 * dpr;
      ctx.stroke();
      ctx.strokeStyle = "#2ee673";
      ctx.lineWidth = 2.1 * dpr;
      ctx.stroke();

      // 3. 繪製全線 38 個車站節點（下一站亮黃標示）
      for (const st of STATIONS) {
        const [sx, sy] = toPx(st.x, st.z);
        if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) continue;
        const isNext = nextStation && nextStation.id === st.id;
        ctx.beginPath();
        ctx.arc(sx, sy, (isNext ? 4.0 : (mode === "follow" ? 2.8 : 1.8)) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isNext ? "#fbbf24" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = "#0f3d22";
        ctx.lineWidth = 1.0 * dpr;
        ctx.stroke();

        if (mode === "follow" || isNext) {
          ctx.font = `800 ${(isNext ? 9.5 : 8) * dpr}px 'Noto Sans TC', sans-serif`;
          ctx.lineWidth = 2.6 * dpr;
          ctx.strokeStyle = "rgba(10, 18, 24, 0.92)";
          ctx.strokeText(st.id, sx + 5 * dpr, sy + 3 * dpr);
          ctx.fillStyle = isNext ? "#fde047" : "#f0fdf4";
          ctx.fillText(st.id, sx + 5 * dpr, sy + 3 * dpr);
        }
      }

      // 4. 繪製目前列車位置（發光綠圈＋行進方向三角箭頭）
      const [tx, ty] = toPx(pose.pos.x, pose.pos.z);
      const dirX = pose.tangent.x * routeDir;
      const dirZ = pose.tangent.z * routeDir;
      const heading = Math.atan2(dirZ, dirX);

      ctx.save();
      ctx.translate(tx, ty);
      ctx.beginPath();
      ctx.arc(0, 0, 9.0 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(34, 197, 94, 0.42)";
      ctx.fill();

      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(7.0 * dpr, 0);
      ctx.lineTo(-4.8 * dpr, -4.4 * dpr);
      ctx.lineTo(-2.6 * dpr, 0);
      ctx.lineTo(-4.8 * dpr, 4.4 * dpr);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.restore();

      // 5. 左上角指北小標「N」
      ctx.font = `800 ${8.5 * dpr}px sans-serif`;
      ctx.lineWidth = 2.5 * dpr;
      ctx.strokeStyle = "rgba(10, 18, 24, 0.85)";
      ctx.strokeText("N", 6 * dpr, 13 * dpr);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText("N", 6 * dpr, 13 * dpr);
    },
  };
}
