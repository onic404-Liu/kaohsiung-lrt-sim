// 右上角「高雄輕軌環狀線即時小地圖（Minimap）」
// 繪製真實 22.95 km OpenStreetMap 閉合環狀線、高雄港/愛河水體、38 站節點與即時列車位置箭頭
// 支援點擊切換：全線環狀總覽（loop） / 列車局部放大（follow）

import { ROUTE_DATA, STATIONS } from "./route_top10.js";

export function createLoopMinimap(canvasEl, modeBadgeEl) {
  if (!canvasEl) return { update() {} };

  const ctx = canvasEl.getContext("2d");
  const pts = ROUTE_DATA.points;
  const ptCount = Math.floor(pts.length / 2);

  // 計算整條環狀線世界座標外框
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < ptCount; i++) {
    const x = pts[i * 2];
    const z = pts[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const cxAll = (minX + maxX) * 0.5;
  const czAll = (minZ + maxZ) * 0.5;
  const maxSpan = Math.max(spanX, spanZ) * 1.16;

  // 非同步載入愛河與高雄港水體輪廓，讓小地圖更有高雄地理辨識度！
  let waterPolys = [];
  fetch("./data/osm_water.json")
    .then((r) => r.json())
    .then((d) => { waterPolys = d.polys || []; })
    .catch(() => {});

  let mode = "loop"; // "loop" | "follow"
  canvasEl.addEventListener("click", () => {
    mode = mode === "loop" ? "follow" : "loop";
    if (modeBadgeEl) modeBadgeEl.textContent = mode === "loop" ? "全環線" : "跟隨";
  });

  // 確保 Retina 高清繪製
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
      // 15 Hz 繪製即可，極度省效能！
      if (nowMs - lastDraw < 66) return;
      lastDraw = nowMs;

      const { w, h, dpr } = syncSize();
      ctx.clearRect(0, 0, w, h);

      const centerX = mode === "loop" ? cxAll : pose.pos.x;
      const centerZ = mode === "loop" ? czAll : pose.pos.z;
      const viewSpan = mode === "loop" ? maxSpan : 1750;
      const scale = Math.min(w, h) / viewSpan;
      const hw = w * 0.5;
      const hh = h * 0.5;

      const toPx = (x, z) => [hw + (x - centerX) * scale, hh + (z - centerZ) * scale];

      // 1. 繪製高雄港與愛河水體
      if (waterPolys.length) {
        ctx.fillStyle = "rgba(42, 138, 186, 0.34)";
        for (const poly of waterPolys) {
          if (poly.length < 6) continue;
          ctx.beginPath();
          const [sx, sy] = toPx(poly[0], poly[1]);
          ctx.moveTo(sx, sy);
          for (let i = 2; i < poly.length; i += 2) {
            const [px, py] = toPx(poly[i], poly[i + 1]);
            ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      // 2. 繪製 22.95 km 閉合環狀軌道（外框深綠＋內線亮綠）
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
      ctx.strokeStyle = "rgba(34, 160, 85, 0.35)";
      ctx.lineWidth = 4.2 * dpr;
      ctx.stroke();
      ctx.strokeStyle = "#34d375";
      ctx.lineWidth = 1.9 * dpr;
      ctx.stroke();

      // 3. 繪製全線 38 個車站節點（下一站以亮橘黃標示！）
      for (const st of STATIONS) {
        const [sx, sy] = toPx(st.x, st.z);
        if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) continue;
        const isNext = nextStation && nextStation.id === st.id;
        ctx.beginPath();
        ctx.arc(sx, sy, (isNext ? 3.8 : (mode === "follow" ? 2.6 : 1.7)) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isNext ? "#fbbf24" : "#e2f5ea";
        ctx.fill();
        if (mode === "follow" || isNext) {
          ctx.font = `700 ${(isNext ? 9.5 : 8) * dpr}px 'Noto Sans TC', sans-serif`;
          ctx.fillStyle = isNext ? "#fde68a" : "rgba(235, 245, 240, 0.85)";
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
      // 外圈光暈
      ctx.beginPath();
      ctx.arc(0, 0, 8.5 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(52, 211, 117, 0.28)";
      ctx.fill();

      // 方向箭頭
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(6.5 * dpr, 0);
      ctx.lineTo(-4.5 * dpr, -4.2 * dpr);
      ctx.lineTo(-2.5 * dpr, 0);
      ctx.lineTo(-4.5 * dpr, 4.2 * dpr);
      ctx.closePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#15803d";
      ctx.lineWidth = 1.3 * dpr;
      ctx.stroke();
      ctx.restore();

      // 5. 左上角指北小標「N」
      ctx.font = `800 ${8.5 * dpr}px sans-serif`;
      ctx.fillStyle = "rgba(210, 225, 220, 0.7)";
      ctx.fillText("N", 6 * dpr, 13 * dpr);
    },
  };
}
