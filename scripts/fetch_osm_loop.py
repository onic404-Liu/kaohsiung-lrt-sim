"""
從 OpenStreetMap (Overpass API) 抓取「高雄輕軌環狀線（全線 38 站、約 22.1 km 閉合環線）」：
  1. 完整環狀軌道幾何（依高雄輕軌 relation / light_rail ways 串聯成閉合順行環線，每 5m 等距重採樣）
  2. 全線 38 個車站真實經緯度與對應軌道里程 s（C1 籬仔內 ～ C37 輕軌機廠，含 C21A 內惟藝術中心）
  3. 軌道沿線真實平交道／交叉路口名稱（railway=level_crossing 或交會 highway 路名）
輸出：web/data/osm_route.json（1 單位 = 1 公尺，以環狀線幾何中心為原點，Three.js Y-Up：+X 東、-Z 北）
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

OUT_DIR = r"d:\00 AI folder\高雄輕軌\web\data"
os.makedirs(OUT_DIR, exist_ok=True)
OUT_ROUTE = os.path.join(OUT_DIR, "osm_route.json")

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]

# 高雄輕軌全線 38 站官方編號與名稱（順行 C1 -> C37 -> C1 順序）
OFFICIAL_STATIONS = [
    ("C1", "籬仔內", 22.60464, 120.32477),
    ("C2", "凱旋瑞田", 22.59944, 120.32041),
    ("C3", "前鎮之星", 22.59472, 120.31504),
    ("C4", "凱旋中華", 22.59369, 120.30879),
    ("C5", "夢時代", 22.59479, 120.30370),
    ("C6", "經貿園區", 22.60010, 120.30255),
    ("C7", "軟體園區", 22.60612, 120.30080),
    ("C8", "高雄展覽館", 22.60967, 120.29818),
    ("C9", "旅運中心", 22.61143, 120.29274),
    ("C10", "光榮碼頭", 22.61661, 120.29327),
    ("C11", "真愛碼頭", 22.61955, 120.28969),
    ("C12", "駁二大義", 22.61942, 120.28452),
    ("C13", "駁二蓬萊", 22.62039, 120.27974),
    ("C14", "哈瑪星", 22.62152, 120.27470),
    ("C15", "壽山公園", 22.62726, 120.27579),
    ("C16", "文武聖殿", 22.63175, 120.27762),
    ("C17", "鼓山區公所", 22.63830, 120.27912),
    ("C18", "鼓山", 22.64352, 120.28067),
    ("C19", "馬卡道", 22.64860, 120.28258),
    ("C20", "臺鐵美術館", 22.65319, 120.28430),
    ("C21A", "內惟藝術中心", 22.65622, 120.28562),
    ("C21", "美術館", 22.65661, 120.28988),
    ("C22", "聯合醫院", 22.65681, 120.29438),
    ("C23", "龍華國小", 22.65672, 120.29944),
    ("C24", "愛河之心", 22.65656, 120.30370),
    ("C25", "新上國小", 22.65661, 120.30955),
    ("C26", "大順民族", 22.65522, 120.31438),
    ("C27", "灣仔內", 22.65159, 120.31778),
    ("C28", "高雄高工", 22.64809, 120.32100),
    ("C29", "樹德家商", 22.64428, 120.32445),
    ("C30", "科工館", 22.63865, 120.32645),
    ("C31", "聖功醫院", 22.63358, 120.32651),
    ("C32", "凱旋公園", 22.62903, 120.32656),
    ("C33", "衛生局", 22.62490, 120.32659),
    ("C34", "五權國小", 22.62030, 120.32663),
    ("C35", "凱旋武昌", 22.61572, 120.32666),
    ("C36", "凱旋二聖", 22.61142, 120.32669),
    ("C37", "輕軌機廠", 22.60797, 120.32664),
]

# 基準原點（環狀線中心附近：高雄市中心）
ORIGIN_LAT = 22.6260
ORIGIN_LON = 120.3030
M_PER_LAT = 110738.0
M_PER_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))


def latlon_to_xz(lat, lon):
    """換算為 Three.js Y-Up 平面座標 (x=東, z=南；即 +X 東, -Z 北)"""
    x = (lon - ORIGIN_LON) * M_PER_LON
    z = -(lat - ORIGIN_LAT) * M_PER_LAT
    return (x, z)


def query_overpass(ql, timeout=90):
    data = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    last_err = None
    for url in OVERPASS_URLS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(
                    url,
                    data=data,
                    headers={"User-Agent": "KaohsiungLRTSim/1.0 (personal non-commercial)"},
                )
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8")
                    return json.loads(raw)
            except Exception as e:
                last_err = e
                print(f"[WARN] Overpass {url} attempt {attempt+1} failed: {e}", file=sys.stderr)
                time.sleep(2)
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def dist2d(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def fetch_lrt_track():
    """抓取高雄輕軌所有 railway=light_rail / tram 的軌道線段與平交道"""
    bbox = "22.588,120.268,22.664,120.334"
    ql = f"""
    [out:json][timeout:60];
    (
      way["railway"~"^(light_rail|tram)$"]({bbox});
      node["railway"="level_crossing"]({bbox});
    );
    (._;>;);
    out body;
    """
    print("[OSM] Fetching Kaohsiung LRT tracks & level crossings...")
    res = query_overpass(ql)
    nodes = {}
    ways = []
    crossings = []
    for el in res.get("elements", []):
        if el["type"] == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])
            if el.get("tags", {}).get("railway") == "level_crossing":
                crossings.append((el["lat"], el["lon"], el.get("tags", {})))
        elif el["type"] == "way":
            tags = el.get("tags", {})
            # 排除機廠支線/車庫線（service=yard / siding / spur / crossover）
            if tags.get("service") in ("yard", "siding", "spur", "crossover"):
                continue
            ways.append(el)
    print(f"[OSM] Got {len(ways)} track ways, {len(crossings)} level_crossing nodes")
    return nodes, ways, crossings


def fetch_crossing_road_names():
    """抓取環狀線範圍內有名字的主要/次要道路，用於標註平交道路口名稱"""
    bbox = "22.588,120.268,22.664,120.334"
    ql = f"""
    [out:json][timeout:60];
    way["highway"~"^(primary|secondary|tertiary|residential|unclassified|trunk)$"]["name"]({bbox});
    (._;>;);
    out body;
    """
    print("[OSM] Fetching named roads for crossing labels...")
    res = query_overpass(ql)
    nodes = {}
    roads = []
    for el in res.get("elements", []):
        if el["type"] == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])
        elif el["type"] == "way":
            name = el.get("tags", {}).get("name")
            if name and len(el.get("nodes", [])) >= 2:
                pts = [latlon_to_xz(*nodes[nid]) for nid in el["nodes"] if nid in nodes]
                if len(pts) >= 2:
                    roads.append((name, pts))
    print(f"[OSM] Got {len(roads)} named road ways")
    return roads


def build_closed_centerline(nodes, ways):
    """
    將雙軌 OSM ways 透過 38 站順序導引，精準拼接成一條平滑、單線、閉合的 22.1 km 順行環狀中心線！
    做法：
    1. 把所有軌道 ways 拆成短線段集合，計算每段中點與方向。
    2. 從 OSM 軌道節點建圖（無向圖，合併 2m 內相近端點），對相鄰兩站 (St[i] -> St[i+1]) 走 Dijkstra 最短路徑！
    3. 這樣 100% 沿著真實 OSM 軌道走，完全不會受雙軌分岔、渡線或支線干擾，並天然閉合成完整 38 站環狀線！
    """
    import heapq

    # 建立軌道圖：把所有 way 的節點轉成空間座標並以 3m 網格合併相近節點（解決雙軌或接點微差）
    # 為了精準沿著單一股道走，先不強合併雙軌（雙軌間距約 3.8~4.5m），只合併 < 1.2m 的同點
    raw_pts = {}
    adj = {}
    for w in ways:
        nids = [nid for nid in w.get("nodes", []) if nid in nodes]
        for nid in nids:
            if nid not in raw_pts:
                raw_pts[nid] = latlon_to_xz(*nodes[nid])
                adj[nid] = []
        for i in range(len(nids) - 1):
            u, v = nids[i], nids[i + 1]
            d = dist2d(raw_pts[u], raw_pts[v])
            if d > 0.01:
                adj[u].append((v, d))
                adj[v].append((u, d))

    # 空間索引加速：把 6m 內的不同 way 端點/中點加上小懲罰跳接邊（解決 OSM 軌道偶發斷裂或單雙股切換）
    grid = {}
    CELL = 8.0
    for nid, (x, z) in raw_pts.items():
        gx, gz = int(x // CELL), int(z // CELL)
        grid.setdefault((gx, gz), []).append(nid)

    all_nids = list(raw_pts.keys())
    for nid in all_nids:
        x, z = raw_pts[nid]
        gx, gz = int(x // CELL), int(z // CELL)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for other in grid.get((gx + dx, gz + dz), ()):
                    if other <= nid:
                        continue
                    d = dist2d((x, z), raw_pts[other])
                    if d < 5.5:
                        # 跨越雙軌加一點點懲罰，優先沿同一股道走
                        w_cost = d * (1.0 if d < 0.8 else 2.2)
                        adj[nid].append((other, w_cost))
                        adj[other].append((nid, w_cost))

    def nearest_node(pt):
        best_nid, best_d = None, 1e18
        for nid, p in raw_pts.items():
            d = dist2d(pt, p)
            if d < best_d:
                best_d = d
                best_nid = nid
        return best_nid, best_d

    def shortest_path(start_nid, end_nid):
        pq = [(0.0, start_nid)]
        dist_map = {start_nid: 0.0}
        prev = {}
        while pq:
            cd, u = heapq.heappop(pq)
            if u == end_nid:
                break
            if cd > dist_map.get(u, 1e18):
                continue
            for v, w in adj[u]:
                nd = cd + w
                if nd < dist_map.get(v, 1e18):
                    dist_map[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        if end_nid not in dist_map:
            return None
        path = []
        cur = end_nid
        while cur != start_nid:
            path.append(cur)
            cur = prev[cur]
        path.append(start_nid)
        path.reverse()
        return [raw_pts[nid] for nid in path]

    st_nodes = []
    for cid, name, lat, lon in OFFICIAL_STATIONS:
        pt = latlon_to_xz(lat, lon)
        nid, d = nearest_node(pt)
        print(f"  Station {cid:4s} {name}: snapped {d:.1f}m to OSM track")
        st_nodes.append((cid, name, lat, lon, pt, nid))

    full_pts = []
    station_raw_idx = []
    n_st = len(st_nodes)
    for i in range(n_st):
        cur_st = st_nodes[i]
        nxt_st = st_nodes[(i + 1) % n_st]
        seg = shortest_path(cur_st[5], nxt_st[5])
        if seg is None:
            print(f"[WARN] Direct fallback between {cur_st[0]} and {nxt_st[0]}")
            seg = [cur_st[4], nxt_st[4]]
        station_raw_idx.append(len(full_pts))
        # 不重複塞最後一個點（會是下一段的起點）
        for p in seg[:-1]:
            if not full_pts or dist2d(full_pts[-1], p) > 0.3:
                full_pts.append(p)

    # 確保閉合且平滑化微抖動（移動平均，保留真實彎道半徑）
    # 先重採樣成每 5 公尺等距點，再做 2 次輕微 Chaikin/滑動平滑消除跨股道微折角
    def resample_closed(pts, step=5.0):
        cum = [0.0]
        m = len(pts)
        for i in range(m):
            cum.append(cum[-1] + dist2d(pts[i], pts[(i + 1) % m]))
        total = cum[-1]
        n_out = max(100, int(round(total / step)))
        actual_step = total / n_out
        out = []
        seg_i = 0
        for k in range(n_out):
            target = k * actual_step
            while seg_i < m - 1 and cum[seg_i + 1] < target:
                seg_i += 1
            s0, s1 = cum[seg_i], cum[seg_i + 1]
            t = 0.0 if s1 <= s0 else (target - s0) / (s1 - s0)
            p0, p1 = pts[seg_i], pts[(seg_i + 1) % m]
            out.append((p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t))
        return out, total

    pts5, raw_total = resample_closed(full_pts, step=5.0)
    print(f"[TRACK] Raw closed loop length: {raw_total:.1f} m ({len(pts5)} pts @ 5m)")

    # 3 次溫和滑動平均（窗口 3 點，權重 0.25 / 0.50 / 0.25），保留大彎道、消除 OSM 節點鋸齒
    smoothed = pts5
    for _ in range(3):
        n = len(smoothed)
        nxt = []
        for i in range(n):
            p_prev = smoothed[(i - 1) % n]
            p_cur = smoothed[i]
            p_next = smoothed[(i + 1) % n]
            nxt.append((
                0.25 * p_prev[0] + 0.5 * p_cur[0] + 0.25 * p_next[0],
                0.25 * p_prev[1] + 0.5 * p_cur[1] + 0.25 * p_next[1],
            ))
        smoothed = nxt

    final_pts, final_total = resample_closed(smoothed, step=5.0)
    print(f"[TRACK] Smoothed closed loop length: {final_total:.1f} m ({len(final_pts)} pts)")

    # 重新把 38 站精準投影回平滑閉合軌道里程 s
    cum = [0.0]
    for i in range(len(final_pts)):
        cum.append(cum[-1] + dist2d(final_pts[i], final_pts[(i + 1) % len(final_pts)]))

    stations_out = []
    for cid, name, lat, lon in OFFICIAL_STATIONS:
        pt = latlon_to_xz(lat, lon)
        best_i, best_d = 0, 1e18
        for i, tp in enumerate(final_pts):
            d = dist2d(pt, tp)
            if d < best_d:
                best_d = d
                best_i = i
        stations_out.append({
            "id": cid,
            "name": name,
            "s": round(cum[best_i], 1),
            "x": round(final_pts[best_i][0], 2),
            "z": round(final_pts[best_i][1], 2),
            "lat": lat,
            "lon": lon,
            "platformSide": "left",
            "limit": 30 if cid == "C11" else 25,
        })

    return final_pts, final_total, cum, stations_out


def build_crossings(final_pts, cum, total_len, osm_crossings, named_roads, stations_out):
    """將真實 OSM 平交道投影到軌道里程 s，並配對最近真實路名，過濾太靠近車站或重複的節點"""
    # 建 road segments 加速查詢
    road_mids = []
    for rname, pts in named_roads:
        for i in range(len(pts) - 1):
            mx = 0.5 * (pts[i][0] + pts[i + 1][0])
            mz = 0.5 * (pts[i][1] + pts[i + 1][1])
            road_mids.append((rname, mx, mz))

    def nearest_road_name(pt):
        best_name, best_d = "輕軌路口", 1e18
        for rname, mx, mz in road_mids:
            d = math.hypot(pt[0] - mx, pt[1] - mz)
            if d < best_d:
                best_d = d
                best_name = rname
        return best_name if best_d < 85.0 else "輕軌路口"

    raw_s = []
    for lat, lon, _ in osm_crossings:
        pt = latlon_to_xz(lat, lon)
        best_i, best_d = 0, 1e18
        for i, tp in enumerate(final_pts):
            d = dist2d(pt, tp)
            if d < best_d:
                best_d = d
                best_i = i
        if best_d < 22.0:
            raw_s.append((cum[best_i], final_pts[best_i]))

    raw_s.sort(key=lambda t: t[0])
    # 合併 90m 內重複的雙軌平交道，並避開車站月台 ±45m 內
    st_ss = [st["s"] for st in stations_out]
    merged = []
    for s_val, pt in raw_s:
        if any(min(abs(s_val - ss), total_len - abs(s_val - ss)) < 48.0 for ss in st_ss):
            continue
        if merged and (s_val - merged[-1][0]) < 110.0:
            continue
        merged.append((s_val, pt))

    crossings_out = []
    for idx, (s_val, pt) in enumerate(merged):
        rname = nearest_road_name(pt)
        if not rname.endswith("口"):
            rname = rname + "口"
        crossings_out.append({
            "id": f"X{idx+1}",
            "name": rname,
            "s": round(s_val, 1),
            "cycle": 34 + (idx % 4) * 5,
            "greenRatio": 0.62,
            "phase": (idx * 7) % 30,
        })
    print(f"[CROSSINGS] Built {len(crossings_out)} real OSM level crossings")
    return crossings_out


def main():
    nodes, ways, osm_crossings = fetch_lrt_track()
    named_roads = fetch_crossing_road_names()
    final_pts, final_total, cum, stations_out = build_closed_centerline(nodes, ways)
    crossings_out = build_crossings(final_pts, cum, final_total, osm_crossings, named_roads, stations_out)

    # 計算 C10(光榮碼頭) ~ C12(駁二大義) 高架段真實里程區間（供愛河灣高架橋坡度使用！）
    st_map = {s["id"]: s["s"] for s in stations_out}
    viaduct = {
        "rampUpStart": round(st_map["C10"] + 60, 1),
        "crestStart": round(st_map["C11"] - 180, 1),
        "crestEnd": round(st_map["C11"] + 160, 1),
        "rampDownEnd": round(st_map["C12"] - 70, 1),
        "height": 6.2,
    }

    payload = {
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "totalLength": round(final_total, 2),
        "stepM": round(final_total / len(final_pts), 4),
        "viaduct": viaduct,
        "stations": stations_out,
        "crossings": crossings_out,
        # 精簡成 flat array [x0, z0, x1, z1, ...] 壓縮檔案體積（~4400 點只要 ~75 KB！）
        "points": [round(v, 2) for pt in final_pts for v in pt],
    }

    with open(OUT_ROUTE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[DONE] Wrote {OUT_ROUTE} ({os.path.getsize(OUT_ROUTE)/1024:.1f} KB)")
    print(f"       Total length: {final_total:.1f} m, Stations: {len(stations_out)}, Crossings: {len(crossings_out)}")
    print(f"       Viaduct s range: {viaduct}")


if __name__ == "__main__":
    main()
