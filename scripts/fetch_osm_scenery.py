"""
依據 web/data/osm_route.json 的真實 22.95 km 高雄輕軌環狀線，
分段向 OpenStreetMap (Overpass API) 抓取沿線 130m 走廊內的：
  1. 真實建築輪廓多邊形（way["building"]，含 height / building:levels）
  2. 真實周邊道路（way["highway"]，含路寬等級）
  3. 公園綠地與水體（leisure=park / natural=water / waterway=riverbank）
並自動執行：
  - 軌道安全淨空過濾（避免建築物撞進軌道或月台）
  - 依里程每 1,000 公尺切分成 23 個輕量 Chunk（web/data/chunks/c00.json ~ c22.json），供前端動態串流載入！
  - 輸出全區水體輪廓 web/data/osm_water.json（供 3D 水面＋右上角小地圖使用）
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

BASE_DIR = r"d:\00 AI folder\高雄輕軌\web\data"
ROUTE_PATH = os.path.join(BASE_DIR, "osm_route.json")
CHUNKS_DIR = os.path.join(BASE_DIR, "chunks")
WATER_PATH = os.path.join(BASE_DIR, "osm_water.json")
os.makedirs(CHUNKS_DIR, exist_ok=True)

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]

CHUNK_SIZE = 1000.0  # 每 1000m 一個動態載入分塊


def query_overpass(ql, timeout=90):
    data = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    last_err = None
    for url in OVERPASS_URLS:
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    url,
                    data=data,
                    headers={"User-Agent": "KaohsiungLRTSim/1.0 (personal non-commercial)"},
                )
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except Exception as e:
                last_err = e
                print(f"[WARN] {url} attempt {attempt+1}: {e}", file=sys.stderr)
                time.sleep(2.5 * (attempt + 1))
    raise RuntimeError(f"Overpass failed: {last_err}")


def polygon_area(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


def simplify_ring(pts, tol=1.2):
    """精簡過密多邊形頂點，保留真實轉角同時大幅縮小 JSON 與三角面數"""
    if len(pts) <= 4:
        return pts
    out = [pts[0]]
    for p in pts[1:]:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) >= tol:
            out.append(p)
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < tol:
        out.pop()
    return out


def parse_height(tags, area):
    h_raw = tags.get("height") or tags.get("building:height")
    if h_raw:
        try:
            v = float(str(h_raw).replace("m", "").strip().split()[0])
            if 2.5 <= v <= 360:
                return round(v, 1)
        except Exception:
            pass
    lvl_raw = tags.get("building:levels")
    if lvl_raw:
        try:
            lv = float(str(lvl_raw).strip().split(";")[0])
            if 1 <= lv <= 90:
                return round(lv * 3.4, 1)
        except Exception:
            pass
    # 依建築種類與面積推算合理高度（未標註樓層時）
    btype = tags.get("building", "yes")
    if btype in ("house", "residential", "terrace", "detached"):
        return round(9.5 + (area % 7.0), 1)
    if btype in ("apartments", "commercial", "office", "hotel"):
        return round(18.0 + (area % 16.0), 1)
    if btype in ("warehouse", "industrial", "retail", "school"):
        return round(8.5 + (area % 6.0), 1)
    if area < 90:
        return round(8.5 + (area % 5.0), 1)
    if area < 350:
        return round(14.0 + (area % 10.0), 1)
    return round(20.0 + (area % 14.0), 1)


def pick_style(tags, height, wid):
    """0=米白、1=淺灰、2=暖磚紅、3=藍灰玻璃帷幕、4=淺杏"""
    btype = tags.get("building", "")
    mat = tags.get("building:material", "")
    if btype in ("warehouse", "industrial") or mat == "brick":
        return 2
    if height >= 28 or btype in ("office", "commercial", "hotel") or mat == "glass":
        return 3
    return wid % 5 if (wid % 5) != 2 else 0


def main():
    with open(ROUTE_PATH, "r", encoding="utf-8") as f:
        route = json.load(f)

    origin_lat = route["origin"]["lat"]
    origin_lon = route["origin"]["lon"]
    m_per_lat = 110738.0
    m_per_lon = 111320.0 * math.cos(math.radians(origin_lat))

    def xz_to_latlon(x, z):
        lat = origin_lat - z / m_per_lat
        lon = origin_lon + x / m_per_lon
        return (lat, lon)

    def latlon_to_xz(lat, lon):
        return ((lon - origin_lon) * m_per_lon, -(lat - origin_lat) * m_per_lat)

    flat = route["points"]
    track_pts = [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]
    step_m = route["stepM"]
    total_len = route["totalLength"]
    num_chunks = int(math.ceil(total_len / CHUNK_SIZE))

    # 建立軌道空間索引（每 40m 格子）以高速查詢任意點到軌道的最短距離與對應里程 s
    CELL = 40.0
    track_grid = {}
    for idx, (tx, tz) in enumerate(track_pts):
        gx, gz = int(tx // CELL), int(tz // CELL)
        track_grid.setdefault((gx, gz), []).append((idx, tx, tz))

    def nearest_track(x, z, max_cells=4):
        gx, gz = int(x // CELL), int(z // CELL)
        best_d2 = 1e18
        best_i = -1
        for dx in range(-max_cells, max_cells + 1):
            for dz in range(-max_cells, max_cells + 1):
                for idx, tx, tz in track_grid.get((gx + dx, gz + dz), ()):
                    d2 = (x - tx) ** 2 + (z - tz) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        best_i = idx
        return best_i, math.sqrt(best_d2)

    # 將 22.95 km 環狀線分成 12 個區段依序向 Overpass 抓取建築、道路與公園（避免單次超時）
    NUM_BATCHES = 12
    pts_per_batch = len(track_pts) // NUM_BATCHES

    seen_buildings = {}
    seen_roads = {}
    seen_parks = {}

    for b in range(NUM_BATCHES):
        i0 = b * pts_per_batch
        i1 = len(track_pts) if b == NUM_BATCHES - 1 else (b + 1) * pts_per_batch
        # 每 16 個軌道點（80m）取 1 個查詢錨點
        sample_coords = []
        for idx in range(i0, i1, 16):
            lat, lon = xz_to_latlon(*track_pts[idx])
            sample_coords.append(f"{lat:.5f},{lon:.5f}")
        coord_str = ",".join(sample_coords)

        ql = f"""
        [out:json][timeout:60];
        (
          way["building"](around:130,{coord_str});
          way["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified)$"](around:95,{coord_str});
          way["leisure"="park"](around:130,{coord_str});
        );
        (._;>;);
        out body;
        """
        print(f"[OSM] Batch {b+1:02d}/{NUM_BATCHES} ({len(sample_coords)} anchors)...")
        res = query_overpass(ql)
        nodes = {}
        for el in res.get("elements", []):
            if el["type"] == "node":
                nodes[el["id"]] = latlon_to_xz(el["lat"], el["lon"])
        for el in res.get("elements", []):
            if el["type"] != "way":
                continue
            wid = el["id"]
            tags = el.get("tags", {})
            nids = el.get("nodes", [])
            pts = [nodes[nid] for nid in nids if nid in nodes]
            if len(pts) < 2:
                continue
            if "building" in tags and wid not in seen_buildings and len(pts) >= 4:
                ring = simplify_ring(pts[:-1] if pts[0] == pts[-1] else pts, tol=1.1)
                if len(ring) >= 3:
                    area = polygon_area(ring)
                    if 16.0 <= area <= 120000.0:
                        seen_buildings[wid] = (ring, tags, area)
            elif "highway" in tags and wid not in seen_roads:
                line = simplify_ring(pts, tol=2.0)
                if len(line) >= 2:
                    seen_roads[wid] = (line, tags.get("highway", "residential"))
            elif tags.get("leisure") == "park" and wid not in seen_parks and len(pts) >= 4:
                ring = simplify_ring(pts[:-1] if pts[0] == pts[-1] else pts, tol=2.5)
                if len(ring) >= 3:
                    seen_parks[wid] = ring
        time.sleep(0.8)

    print(f"[OSM] Raw collected: {len(seen_buildings)} buildings, {len(seen_roads)} roads, {len(seen_parks)} parks")

    # 分配進 23 個 1000m Chunk，同時做軌道安全淨空檢查！
    chunks = [{"b": [], "r": [], "p": []} for _ in range(num_chunks)]

    kept_b = 0
    skipped_near_track = 0
    for wid, (ring, tags, area) in seen_buildings.items():
        # 計算中心與每個頂點到軌道最短距離（確保絕不撞進軌道或月台！）
        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        ci, cd = nearest_track(cx, cz)
        if ci < 0 or cd > 145.0:
            continue
        too_close = False
        for px, pz in ring:
            _, vd = nearest_track(px, pz, max_cells=2)
            if vd < 10.5:
                too_close = True
                break
        if too_close:
            skipped_near_track += 1
            continue
        h = parse_height(tags, area)
        style = pick_style(tags, h, wid)
        s_val = ci * step_m
        ch_idx = int(s_val // CHUNK_SIZE) % num_chunks
        # 精簡格式：[height, style, [x0, z0, x1, z1, ...]]
        flat_ring = [round(v, 1) for p in ring for v in p]
        chunks[ch_idx]["b"].append([h, style, flat_ring])
        kept_b += 1

    road_width_map = {
        "trunk": 14.0,
        "primary": 12.0,
        "secondary": 10.0,
        "tertiary": 8.0,
        "residential": 6.0,
        "unclassified": 6.0,
    }
    kept_r = 0
    for wid, (line, htype) in seen_roads.items():
        mx, mz = line[len(line) // 2]
        ci, cd = nearest_track(mx, mz)
        if ci < 0 or cd > 110.0:
            continue
        s_val = ci * step_m
        ch_idx = int(s_val // CHUNK_SIZE) % num_chunks
        w = road_width_map.get(htype, 6.0)
        flat_line = [round(v, 1) for p in line for v in p]
        chunks[ch_idx]["r"].append([w, flat_line])
        kept_r += 1

    for wid, ring in seen_parks.items():
        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        ci, cd = nearest_track(cx, cz)
        if ci < 0 or cd > 150.0:
            continue
        s_val = ci * step_m
        ch_idx = int(s_val // CHUNK_SIZE) % num_chunks
        flat_ring = [round(v, 1) for p in ring for v in p]
        chunks[ch_idx]["p"].append(flat_ring)

    total_kb = 0.0
    for i, ch in enumerate(chunks):
        p = os.path.join(CHUNKS_DIR, f"c{i:02d}.json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump(ch, f, separators=(",", ":"))
        total_kb += os.path.getsize(p) / 1024.0

    print(f"[CHUNKS] Wrote {num_chunks} chunks ({total_kb:.1f} KB total, avg {total_kb/num_chunks:.1f} KB/chunk)")
    print(f"         Buildings kept: {kept_b} (skipped {skipped_near_track} overlapping track), Roads: {kept_r}")

    # 最後抓一次高雄環狀線範圍內的水體（愛河、愛河之心、高雄港灣等）供 3D 水面＋右上角小地圖
    print("[OSM] Fetching water bodies (Love River & Kaohsiung Harbor)...")
    ql_water = """
    [out:json][timeout:60];
    (
      way["natural"="water"](22.588,120.268,22.664,120.334);
      way["waterway"="riverbank"](22.588,120.268,22.664,120.334);
    );
    (._;>;);
    out body;
    """
    res_w = query_overpass(ql_water)
    wnodes = {}
    water_polys = []
    for el in res_w.get("elements", []):
        if el["type"] == "node":
            wnodes[el["id"]] = latlon_to_xz(el["lat"], el["lon"])
    for el in res_w.get("elements", []):
        if el["type"] == "way":
            pts = [wnodes[nid] for nid in el.get("nodes", []) if nid in wnodes]
            if len(pts) >= 4:
                ring = simplify_ring(pts[:-1] if pts[0] == pts[-1] else pts, tol=4.0)
                if len(ring) >= 3 and polygon_area(ring) >= 300.0:
                    water_polys.append([round(v, 1) for p in ring for v in p])

    with open(WATER_PATH, "w", encoding="utf-8") as f:
        json.dump({"polys": water_polys}, f, separators=(",", ":"))
    print(f"[WATER] Wrote {WATER_PATH} ({len(water_polys)} polygons, {os.path.getsize(WATER_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
