// 內政部國土測繪中心（NLSC）WMTS 動態串流 3D 地表系統
// - 近景 z=17（~1.1m/px）PHOTO2 正射空照衛星圖（列車周圍 5×5，約 1.4km × 1.4km）
// - 遠景 z=14（~8.8m/px）PHOTO2 廣域衛星圖（列車周圍 3×3，約 6.8km × 6.8km，消除遠景灰底）
// - 100% 精準對齊 osm_route.json 公尺座標系（+X 東、-Z 北），支援非同步串流與 LRU 快取！

import * as THREE from "three";
import { ROUTE_DATA } from "./route_top10.js";

const ORIGIN_LAT = ROUTE_DATA.origin.lat;
const ORIGIN_LON = ROUTE_DATA.origin.lon;
const M_PER_LAT = 110738.0;
const M_PER_LON = 111320.0 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function xzToLatLon(x, z) {
  return {
    lat: ORIGIN_LAT - z / M_PER_LAT,
    lon: ORIGIN_LON + x / M_PER_LON,
  };
}

export function latLonToXZ(lat, lon) {
  return {
    x: (lon - ORIGIN_LON) * M_PER_LON,
    z: -(lat - ORIGIN_LAT) * M_PER_LAT,
  };
}

export function latLonToTile(lat, lon, zoom) {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { x, y };
}

export function tileBoundsXZ(tx, ty, zoom) {
  const n = 2 ** zoom;
  const lonW = (tx / n) * 360 - 180;
  const lonE = ((tx + 1) / n) * 360 - 180;
  const latN = (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  const latS = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) / Math.PI;
  const nw = latLonToXZ(latN, lonW);
  const se = latLonToXZ(latS, lonE);
  return {
    xW: nw.x,
    xE: se.x,
    zN: nw.z,
    zS: se.z,
    width: Math.abs(se.x - nw.x),
    height: Math.abs(se.z - nw.z),
    cx: (nw.x + se.x) * 0.5,
    cz: (nw.z + se.z) * 0.5,
  };
}

export function nlscTileUrl(layer, z, tx, ty) {
  return `https://wmts.nlsc.gov.tw/wmts/${layer}/default/GoogleMapsCompatible/${z}/${ty}/${tx}`;
}

export function createNlscGroundSystem(scene, { layer = "PHOTO2" } = {}) {
  const group = new THREE.Group();
  scene.add(group);

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin("anonymous");

  const tileCache = new Map(); // key -> { mesh, lastUsed, zoom }
  let frameTick = 0;

  function ensureTile(zoom, tx, ty, yLevel) {
    const key = `${zoom}_${tx}_${ty}`;
    const existing = tileCache.get(key);
    if (existing) {
      existing.lastUsed = frameTick;
      existing.mesh.visible = true;
      return;
    }

    const b = tileBoundsXZ(tx, ty, zoom);
    const geo = new THREE.PlaneGeometry(b.width + 0.35, b.height + 0.35);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(b.cx, yLevel, b.cz);
    mesh.receiveShadow = true;
    mesh.visible = false; // 貼圖載入完成後才顯示，避免白塊閃爍
    group.add(mesh);

    const entry = { mesh, lastUsed: frameTick, zoom };
    tileCache.set(key, entry);

    const url = nlscTileUrl(layer, zoom, tx, ty);
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
        mat.map = tex;
        mat.needsUpdate = true;
        if (entry.lastUsed >= frameTick - 1) mesh.visible = true;
      },
      undefined,
      () => {
        // 單張圖磚偶發逾時時安靜略過，不中斷模擬
      }
    );
  }

  let lastKey = "";
  return {
    group,
    update(worldX, worldZ) {
      const { lat, lon } = xzToLatLon(worldX, worldZ);
      const c17 = latLonToTile(lat, lon, 17);
      const c14 = latLonToTile(lat, lon, 14);
      const curKey = `${c17.x}_${c17.y}`;
      if (curKey === lastKey) return;
      lastKey = curKey;
      frameTick += 1;

      // 先隱藏全部，再開啟目前需要的範圍
      for (const entry of tileCache.values()) {
        entry.mesh.visible = false;
      }

      // 遠景廣域層 z=14（3×3，覆蓋 ~6.8km × 6.8km）
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          ensureTile(14, c14.x + dx, c14.y + dz, -0.18);
        }
      }

      // 近景高解析層 z=17（5×5，覆蓋 ~1.4km × 1.4km）
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          ensureTile(17, c17.x + dx, c17.y + dz, -0.02);
        }
      }

      // LRU 回收超過 90 張的舊圖磚，保持記憶體極度輕盈
      if (tileCache.size > 90) {
        const sorted = [...tileCache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
        const toRemove = sorted.slice(0, tileCache.size - 70);
        for (const [k, ent] of toRemove) {
          group.remove(ent.mesh);
          ent.mesh.geometry.dispose();
          if (ent.mesh.material.map) ent.mesh.material.map.dispose();
          ent.mesh.material.dispose();
          tileCache.delete(k);
        }
      }
    },
  };
}
