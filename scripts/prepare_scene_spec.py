import json
import math
from pathlib import Path

BASE_DIR = Path(r"d:\00 AI folder\高雄輕軌")


def dist_pt_seg(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    if L2 == 0:
        return math.hypot(px - ax, py - ay), 0.0, ax, ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
    qx, qy = ax + t * dx, ay + t * dy
    return math.hypot(px - qx, py - qy), t, qx, qy


def main():
    metric = json.loads((BASE_DIR / "data" / "corridor_metric.json").read_text(encoding="utf-8"))
    lots = json.loads((BASE_DIR / "data" / "front_row_lots.json").read_text(encoding="utf-8"))

    # 主行駛軌道: 445644638 (由東南 C28 往西北 C27 逆行，東北側軌道)
    raw_t1 = next(r["points"] for r in metric["railways"] if r["id"] == 445644638)
    # 對向軌道: 445644639 (由西北 C27 往東南 C28 順行，西南側軌道)
    raw_t2 = next(r["points"] for r in metric["railways"] if r["id"] == 445644639)

    track_main = [pt for pt in raw_t1 if -150 <= pt[0] <= 610 and -490 <= pt[1] <= 120]
    track_opp = [pt for pt in raw_t2 if -150 <= pt[0] <= 630 and -525 <= pt[1] <= 120]

    s_main = [0.0]
    for i in range(len(track_main) - 1):
        s_main.append(s_main[-1] + math.hypot(track_main[i + 1][0] - track_main[i][0], track_main[i + 1][1] - track_main[i][1]))

    def project(px, py):
        best_d = 9999.0
        best_s = 0.0
        best_side = 1
        for i in range(len(track_main) - 1):
            ax, ay = track_main[i]
            bx, by = track_main[i + 1]
            d, t, _, _ = dist_pt_seg(px, py, ax, ay, bx, by)
            if d < best_d:
                best_d = d
                best_s = s_main[i] + t * (s_main[i + 1] - s_main[i])
                dx, dy = bx - ax, by - ay
                cross = dx * (py - ay) - dy * (px - ax)
                # cross < 0 為行進方向右側 (東北側 NE), cross > 0 為左側 (西南側 SW)
                best_side = 1 if cross < 0 else -1
        return best_s, best_d, best_side

    def sample_track(s_target):
        s_target = max(0.0, min(s_main[-1], s_target))
        for i in range(len(s_main) - 1):
            if s_main[i] <= s_target <= s_main[i + 1] or i == len(s_main) - 2:
                L = s_main[i + 1] - s_main[i]
                t = 0.0 if L == 0 else (s_target - s_main[i]) / L
                ax, ay = track_main[i]
                bx, by = track_main[i + 1]
                tx, ty = (bx - ax) / L, (by - ay) / L
                # 右側法向量 (指向東北側 NE): (ty, -tx)
                # 驗證: tx=-0.78, ty=0.62 -> right=(0.62, 0.78) 指向 (+X 東, +Y 北) 正確！
                rx, ry = ty, -tx
                return ax + t * (bx - ax), ay + t * (by - ay), tx, ty, rx, ry
        return 0, 0, -0.78, 0.62, 0.62, 0.78

    # 檢查對向軌道與主軌道的距離變化
    spacings = []
    for s_test in range(20, 860, 40):
        px, py, _, _, _, _ = sample_track(s_test)
        best_opp = min(
            dist_pt_seg(px, py, track_opp[j][0], track_opp[j][1], track_opp[j + 1][0], track_opp[j + 1][1])[0]
            for j in range(len(track_opp) - 1)
        )
        spacings.append((s_test, round(best_opp, 2)))
    print("Track center-to-center spacing along s:", spacings)

    # 橫交路口區間 (在這些 s 範圍內，軌道鋪面改為土黃色混凝土，且不種植雨豆樹與灌木籬)
    crossings = [
        {"name": "建工路", "s_start": 80.0, "s_end": 114.0, "road_width": 26.0, "major": True},
        {"name": "灣中街", "s_start": 326.0, "s_end": 339.0, "road_width": 11.0, "major": False},
        {"name": "莊敬路", "s_start": 531.0, "s_end": 549.0, "road_width": 15.0, "major": True},
        {"name": "鼎山街", "s_start": 763.0, "s_end": 793.0, "road_width": 22.0, "major": True},
    ]

    # 四座分離式中央側式月台 (全部採用 OSM 原始頂點，並標註空照街景核對屬性)
    platform_specs = []
    for pl in metric["platforms"]:
        pid = pl["id"]
        # 去除重複首尾點
        pts = pl["points"][:-1] if pl["points"][0] == pl["points"][-1] else pl["points"]
        s_list = [project(p[0], p[1])[0] for p in pts]
        info = {
            "id": pid,
            "points": pts,
            "s_min": round(min(s_list), 2),
            "s_max": round(max(s_list), 2),
        }
        if pid == 1226936348:
            info.update({
                "station_code": "C28",
                "station_name": "高雄高工",
                "role": "origin_active",  # 往西北列車過建工路口前停靠此月台 (左側開門)
                "open_side": "NE",
                "has_tree_hole": False,
                "stop_s": 72.5,
            })
        elif pid == 1226936347:
            info.update({
                "station_code": "C28",
                "station_name": "高雄高工",
                "role": "opposite",
                "open_side": "SW",
                "has_tree_hole": False,
            })
        elif pid == 1226936343:
            info.update({
                "station_code": "C27",
                "station_name": "灣仔內",
                "role": "destination_active",  # 往西北列車過鼎山街口前停靠此月台 (左側開門)
                "open_side": "NE",
                "has_tree_hole": False,
                "stop_s": 751.5,
            })
        elif pid == 1226936342:
            info.update({
                "station_code": "C27",
                "station_name": "灣仔內",
                "role": "tree_hole_landmark",  # 鼎山街口西北側唯一的「以站就樹」樹洞月台！
                "open_side": "SW",
                "has_tree_hole": True,
                # 樹洞位於西北端後段約頂棚尾端 1/4 處 (約 s = 832m)
                "tree_hole_s": 832.0,
            })
        platform_specs.append(info)

    # 檢查 OSM 既有大型地標建築多邊形
    osm_buildings = []
    for b in metric["corridor_buildings"]:
        pts = b["points"][:-1] if b["points"][0] == b["points"][-1] else b["points"]
        if len(pts) < 3:
            continue
        cx, cy = b["center"]
        bs, bd, bside = project(cx, cy)
        tags = b["tags"]
        name = tags.get("name", "")
        # 依空照與街景核對賦予真實高度與灰亮色系 (不飽和寫實色調)
        levels = int(tags.get("building:levels", 0) or 0)
        color = [0.78, 0.77, 0.74]  # 預設素色淺灰米
        accent = None
        roof_solar = False
        btype = "generic"

        if "萬家福" in name or tags.get("addr:housenumber") == "849":
            name = "萬家福 鼎山店"
            levels = 4  # 挑高 3 層量販店約等於一般 4~4.5 層高 (15m)
            height = 15.5
            color = [0.36, 0.38, 0.41]  # 深炭灰/鐵灰金屬外牆板
            accent = [0.78, 0.18, 0.18]  # 1F 鮮紅入口雨棚
            roof_solar = True
            btype = "hypermarket"
        elif "Honda" in name:
            height = 8.5  # 挑高雙層汽車展間
            color = [0.84, 0.85, 0.87]  # 銀白金屬外牆與玻璃帷幕
            accent = [0.72, 0.16, 0.18]
            btype = "showroom"
        elif "台灣中油" in name:
            height = 6.2
            color = [0.88, 0.89, 0.90]
            accent = [0.14, 0.36, 0.68]  # 中油藍白紅雨棚
            btype = "gas_station"
        elif "丁丁藥局" in name:
            height = 8.0
            color = [0.86, 0.85, 0.82]
            accent = [0.18, 0.32, 0.65]
            btype = "retail"
        elif "大順黃昏市場" in name:
            height = 6.5
            color = [0.68, 0.69, 0.67]
        elif "圖資大樓" in name:
            height = 22.0  # 6F
            color = [0.83, 0.81, 0.76]  # 米白色校舍
        elif "力行樓" in name:
            height = 18.5  # 5F
            color = [0.83, 0.81, 0.76]
        else:
            height = (levels * 3.4) if levels > 0 else 12.0

        osm_buildings.append({
            "id": b["id"],
            "name": name,
            "type": btype,
            "points": pts,
            "s": round(bs, 1),
            "d": round(bd, 1),
            "side": "NE" if bside > 0 else "SW",
            "height": height,
            "color": color,
            "accent": accent,
            "roof_solar": roof_solar,
        })

    # 沿街第一排建築補齊 (針對 OSM 缺多邊形的街廓，依門牌中點分界 + 街景核對樓層色調補建，查不到細節處保持素色)
    # 先量測大順二路道路牆面線距離主軌道中心線的偏移量:
    # 主軌道 (東北側軌道) 往右 (東北側 NE): 外側雨豆樹綠帶 (+2.2m ~ +4.5m) -> 東北側兩線車道 (+4.5m ~ +11.5m) -> 人行道與騎樓牆面線約 +13.5m!
    # 主軌道往左 (西南側 SW): 雙軌間距 (-3.8m ~ -6.5m) -> 西南側雨豆樹綠帶 (-6.5m ~ -9.0m) -> 西南側兩線車道 (-9.0m ~ -16.0m) -> 騎樓牆面線約 -18.0m!
    print(f"OSM polygon buildings in corridor: {len(osm_buildings)}")
    for ob in osm_buildings:
        print(f"  OSM Bldg {ob['id']}: s={ob['s']}m d={ob['d']}m {ob['side']} h={ob['height']}m {ob['name']}")

    def point_in_poly_or_near(px, py, margin=6.0):
        for ob in osm_buildings:
            xs = [p[0] for p in ob["points"]]
            ys = [p[1] for p in ob["points"]]
            if min(xs) - margin <= px <= max(xs) + margin and min(ys) - margin <= py <= max(ys) + margin:
                return True
        return False

    def in_crossing(s_val, pad=8.0):
        for cr in crossings:
            if cr["s_start"] - pad <= s_val <= cr["s_end"] + pad:
                return True
        return False

    # 整理兩側沿街建築分塊 (從 s=10m 到 s=880m)
    infill_buildings = []
    # 1) 街景明確核對的指標轉角與大樓 (OSM 無 building polygon 但有門牌點與街景實測樓層顏色)
    verified_landmarks = [
        # 東南角 高雄銀行灣內分行 (大順二路470號, 5F 米白磁磚+藍綠玻璃+青藍招牌)
        {"name": "高雄銀行 灣內分行", "side": "NE", "s_start": 48.0, "s_end": 74.0, "offset": 14.5, "depth": 18.0, "floors": 5, "color": [0.84, 0.82, 0.76], "accent": [0.16, 0.48, 0.58], "verified": True},
        # 高雄高工大順側圍牆內校舍 (信義樓 5F 米白)
        {"name": "高雄高工 校舍與圍牆", "side": "NE", "s_start": 5.0, "s_end": 44.0, "offset": 18.5, "depth": 16.0, "floors": 5, "color": [0.83, 0.81, 0.77], "accent": None, "verified": True},
        # 建工路西南角 12~13F 住宅商辦大樓 (1F 享溫馨KTV, 灰米+暖紅磚色水平帶)
        {"name": "建工路西南角13F大樓", "side": "SW", "s_start": 42.0, "s_end": 73.0, "offset": 19.0, "depth": 20.0, "floors": 13, "color": [0.76, 0.71, 0.68], "accent": [0.65, 0.36, 0.30], "verified": True},
        # 建工路西北角 11F 圓弧轉角大樓 (淺粉米色+鮭魚粉飾條)
        {"name": "建工路西北角11F大樓", "side": "SW", "s_start": 116.0, "s_end": 146.0, "offset": 19.0, "depth": 19.0, "floors": 11, "color": [0.81, 0.74, 0.70], "accent": [0.72, 0.54, 0.49], "verified": True},
        # 大順二路635巷旁 15F 住宅大樓
        {"name": "大順二路635巷15F大樓", "side": "SW", "s_start": 152.0, "s_end": 180.0, "offset": 21.0, "depth": 20.0, "floors": 15, "color": [0.77, 0.72, 0.64], "accent": None, "verified": True},
        # 大順二路530號 台北富邦銀行三民分行 (6F 淺灰石材商業大樓+藍色招牌)
        {"name": "台北富邦銀行 三民分行", "side": "NE", "s_start": 258.0, "s_end": 288.0, "offset": 14.2, "depth": 18.0, "floors": 6, "color": [0.76, 0.77, 0.78], "accent": [0.14, 0.42, 0.68], "verified": True},
        # 大順二路725~729號 15F 住宅大樓 (OSM fl=15, 暖赤陶棕/粉橘磚紅配米黃)
        {"name": "大順二路725號15F大樓", "side": "SW", "s_start": 442.0, "s_end": 472.0, "offset": 19.5, "depth": 22.0, "floors": 15, "color": [0.72, 0.55, 0.47], "accent": [0.82, 0.78, 0.70], "verified": True},
        # 莊敬路轉角西南側：2026年1月最新街景已由圍籬改為開放式停車場 (留空地鋪面，不蓋樓！)
        # 鼎山街東北角 4F 圓弧轉角透天 (大順二路722號一帶，米黃/淺棕褐磁磚)
        {"name": "鼎山街東北角4F透天(722號區段)", "side": "NE", "s_start": 725.0, "s_end": 758.0, "offset": 14.0, "depth": 15.0, "floors": 4, "color": [0.79, 0.75, 0.67], "accent": None, "verified": True},
        # 鼎山街西北角 4F 圓弧轉角透天 (淺米白磁磚+1F深紅飾帶)
        {"name": "鼎山街西北角4F透天", "side": "NE", "s_start": 796.0, "s_end": 828.0, "offset": 14.0, "depth": 15.0, "floors": 4, "color": [0.84, 0.82, 0.77], "accent": [0.68, 0.24, 0.22], "verified": True},
        # 鼎山街西北側中油千越大順加油站 (約 s=845~875m NE側, 藍白雨棚)
        {"name": "台灣中油 千越大順站", "side": "NE", "s_start": 845.0, "s_end": 875.0, "offset": 15.5, "depth": 16.0, "floors": 2, "color": [0.88, 0.89, 0.90], "accent": [0.14, 0.38, 0.70], "verified": True},
        # 鼎山街西南角 2F 商業透天 (摩斯漢堡等淺米白2F店面)
        {"name": "鼎山街西南角2F店面", "side": "SW", "s_start": 796.0, "s_end": 820.0, "offset": 18.2, "depth": 15.0, "floors": 2, "color": [0.86, 0.84, 0.79], "accent": None, "verified": True},
        # 大順二路861號 15F「光の艷」住宅大樓 (OSM fl=15, 深灰石材基座+暖米黃/卡其褐主體)
        {"name": "大順二路861號15F大樓", "side": "SW", "s_start": 822.0, "s_end": 850.0, "offset": 20.0, "depth": 22.0, "floors": 15, "color": [0.78, 0.73, 0.63], "accent": [0.32, 0.32, 0.34], "verified": True},
    ]

    # 開放式停車場區域 (莊敬路×大順二路東南側轉角 s=498~530m SW側, 2026/01街景確認拆除圍籬改為停車場，不補透天)
    open_zones_sw = [(498.0, 532.0)]  # 莊敬路轉角停車場

    def is_occupied(side, s_mid):
        if in_crossing(s_mid, pad=6.0):
            return True
        if side == "SW":
            for a, b in open_zones_sw:
                if a <= s_mid <= b:
                    return True
            # 萬家福鼎山店 (s=685~762m SW側) 與 Honda展間 (s=600~665m SW側) 已有 OSM 或專區涵蓋
            if 605.0 <= s_mid <= 762.0:
                return True
        if side == "NE":
            # 建工路口東側丁丁藥局/中油一帶 s=114~145m
            if 114.0 <= s_mid <= 135.0:
                return True
        for vl in verified_landmarks:
            if vl["side"] == side and (vl["s_start"] - 2.0 <= s_mid <= vl["s_end"] + 2.0):
                return True
        return False

    infill_buildings.extend(verified_landmarks)

    # 針對其餘大順二路沿街門牌區段（樹冠遮擋無法逐戶確認招牌與細部顏色處），
    # 依門牌間距（每戶面寬約 4.8m~5.5m）建立 3~4 層素色騎樓透天（不編造招牌，保持灰米/淺灰素色）
    plain_palette = [
        [0.82, 0.81, 0.78],  # 素米白
        [0.77, 0.76, 0.74],  # 素淺灰
        [0.80, 0.78, 0.73],  # 素淺米黃
        [0.74, 0.75, 0.73],  # 素灰綠白
    ]
    unverified_ranges = []
    for side, base_offset in [("NE", 14.0), ("SW", 18.5)]:
        s_cur = 15.0
        idx = 0
        while s_cur < 895.0:
            w = 5.2 if (idx % 3 != 0) else 5.8
            s_mid = s_cur + w * 0.5
            if not is_occupied(side, s_mid):
                # 檢查實際座標是否與 OSM 大型建物重疊
                px, py, _, _, rx, ry = sample_track(s_mid)
                sgn = 1.0 if side == "NE" else -1.0
                bx = px + rx * sgn * (base_offset + 7.0)
                by = py + ry * sgn * (base_offset + 7.0)
                if not point_in_poly_or_near(bx, by, margin=4.0):
                    floors = 4 if ((idx + (1 if side == "NE" else 2)) % 3 != 0) else 3
                    if 475 <= s_mid <= 595 and side == "NE" and idx % 4 == 0:
                        floors = 5
                    infill_buildings.append({
                        "name": f"素色沿街透天_{side}_{int(s_mid)}m",
                        "side": side,
                        "s_start": round(s_cur, 2),
                        "s_end": round(s_cur + w - 0.15, 2),
                        "offset": base_offset,
                        "depth": 14.5,
                        "floors": floors,
                        "color": plain_palette[idx % len(plain_palette)],
                        "accent": None,
                        "verified": False,  # 標記為因樹冠遮擋/無單戶資料而保持素色之區塊
                    })
                    unverified_ranges.append((side, round(s_cur, 1), round(s_cur + w, 1)))
            s_cur += w
            idx += 1

    spec = {
        "origin": metric["origin"],
        "track_main": track_main,
        "track_opp": track_opp,
        "s_main": [round(v, 3) for v in s_main],
        "route": {
            "name": "C28 高雄高工站 ➔ C27 灣仔內站（逆行／往西北）",
            "start_s": 66.0,       # C28 東南側月台發車位置 (停止線在 72.5m，發車點在月台內 66.0m~71.0m，設 70.0m 發車即可完整看到前方建工路口！)
            "c28_stop_s": 70.5,
            "c27_stop_s": 750.5,   # C27 東南側月台停止線 (前方隔鼎山街口正對 C27 西北側樹洞月台 s=801~842m！)
            "end_s": 766.5,        # 預留 16m 過走緩衝區
            "camera_eye_height": 2.18,  # Citadis X05 司機員坐姿眼高約軌面以上 2.18m
            "camera_fov_deg": 62.0,     # 寬廣自然的擋風玻璃視野
        },
        "crossings": crossings,
        "platforms": platform_specs,
        "osm_buildings": osm_buildings,
        "infill_buildings": infill_buildings,
    }

    out_path = BASE_DIR / "data" / "scene_spec.json"
    out_path.write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved scene_spec.json: {len(osm_buildings)} OSM bldgs, {len(infill_buildings)} infill/landmark bldgs ({len(unverified_ranges)} plain unverified lots)")


if __name__ == "__main__":
    main()
