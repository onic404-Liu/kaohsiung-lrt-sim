// 內政部國土測繪中心（NLSC）WMTS 三層動態超高清 3D 地表系統
// - 極近景 z=20（~0.13m/px，清晰度較 z=17 提升 64 倍！）列車腳下 3×3（約 210m × 210m）
// - 近景   z=19（~0.27m/px）列車周圍 5×5（約 700m × 700m）
// - 遠景   z=14（~8.8m/px） 列車周圍 3×3（約 6.8km × 6.8km，消除遠景灰底）
// 100% 精準對齊 osm_route.json 公尺座標系（+X 東、-Z 北），附非同步串流與 LRU 快取！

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

  const tileCache = new Map();
  let frameTick = 0;

  function ensureTile(zoom, tx, ty, yLevel) {
    const key = `${zoom}_${tx}_${ty}`;
    const existing = tileCache.get(key);
    if (existing) {
      existing.lastUsed = frameTick;
      if (existing.loaded) existing.mesh.visible = true;
      return;
    }

    const b = tileBoundsXZ(tx, ty, zoom);
    const geo = new THREE.PlaneGeometry(b.width + 0.18, b.height + 0.18);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(b.cx, yLevel, b.cz);
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);

    const entry = { mesh, lastUsed: frameTick, zoom, loaded: false };
    tileCache.set(key, entry);

    const url = nlscTileUrl(layer, zoom, tx, ty);
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        mat.map = tex;
        mat.needsUpdate = true;
        entry.loaded = true;
        if (entry.lastUsed >= frameTick - 1) mesh.visible = true;
      },
      undefined,
      () => {}
    );
  }

  let lastKey = "";
  return {
    group,
    update(worldX, worldZ) {
      const { lat, lon } = xzToLatLon(worldX, worldZ);
      const c20 = latLonToTile(lat, lon, 20);
      const c19 = latLonToTile(lat, lon, 19);
      const c17 = latLonToTile(lat, lon, 17);
      const c14 = latLonToTile(lat, lon, 14);
      const curKey = `${c20.x}_${c20.y}`;
      if (curKey === lastKey) return;
      lastKey = curKey;
      frameTick += 1;

      for (const entry of tileCache.values()) {
        entry.mesh.visible = false;
      }

      // 遠景廣域層 z=14（3×3，覆蓋 ~6.8km × 6.8km）
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          ensureTile(14, c14.x + dx, c14.y + dz, -0.22);
        }
      }

      // 中景層 z=17（3×3，覆蓋 ~850m × 850m）
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          ensureTile(17, c17.x + dx, c17.y + dz, -0.10);
        }
      }

      // 近景高解析層 z=19（3×3，覆蓋 ~420m × 420m，0.27m/px）
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          ensureTile(19, c19.x + dx, c19.y + dz, -0.045);
        }
      }

      // 腳下超高清層 z=20（3×3，覆蓋 ~210m × 210m，0.13m/px！）
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          ensureTile(20, c20.x + dx, c20.y + dz, -0.015);
        }
      }

      // LRU 回收超過 120 張的舊圖磚
      if (tileCache.size > 120) {
        const sorted = [...tileCache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
        const toRemove = sorted.slice(0, tileCache.size - 90);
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
