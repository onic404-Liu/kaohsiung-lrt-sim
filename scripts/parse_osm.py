import json
import math
from pathlib import Path

ORIGIN_LAT = 22.6535625
ORIGIN_LON = 120.3189375

METERS_PER_DEG_LAT = 110740.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))


def to_xy(lat: float, lon: float):
    """將經緯度換算為以 M839+CH 為原點 (0, 0) 的公尺座標 (東向 X, 北向 Y)"""
    x = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    y = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return round(x, 3), round(y, 3)


def dist_point_to_segment(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return math.hypot(px - proj_x, py - proj_y)


def min_dist_to_corridor(px, py, polyline):
    if not polyline:
        return 9999.0
    best = 9999.0
    for i in range(len(polyline) - 1):
        ax, ay = polyline[i]
        bx, by = polyline[i + 1]
        d = dist_point_to_segment(px, py, ax, ay, bx, by)
        if d < best:
            best = d
    return best


def main():
    base_dir = Path(r"d:\00 AI folder\高雄輕軌")
    raw_path = base_dir / "data" / "osm_raw.json"
    data = json.loads(raw_path.read_text(encoding="utf-8"))

    nodes = {}
    ways = []
    relations = []

    for el in data.get("elements", []):
        if el["type"] == "node":
            x, y = to_xy(el["lat"], el["lon"])
            nodes[el["id"]] = {
                "id": el["id"],
                "lat": el["lat"],
                "lon": el["lon"],
                "x": x,
                "y": y,
                "tags": el.get("tags", {}),
            }
        elif el["type"] == "way":
            ways.append(el)
        elif el["type"] == "relation":
            relations.append(el)

    railways = []
    platforms = []
    highways = []
    buildings = []
    addresses = []
    pois = []
    trees = []
    signals = []

    for nid, n in nodes.items():
        tags = n["tags"]
        if not tags:
            continue
        if "addr:housenumber" in tags:
            addresses.append({
                "id": nid,
                "x": n["x"],
                "y": n["y"],
                "housenumber": tags.get("addr:housenumber"),
                "street": tags.get("addr:street", ""),
                "name": tags.get("name", ""),
            })
        if tags.get("railway") or tags.get("public_transport"):
            pois.append({
                "id": nid,
                "x": n["x"],
                "y": n["y"],
                "lat": n["lat"],
                "lon": n["lon"],
                "tags": tags,
            })
        if tags.get("natural") == "tree":
            trees.append({"id": nid, "x": n["x"], "y": n["y"], "tags": tags})
        if tags.get("highway") == "traffic_signals":
            signals.append({"id": nid, "x": n["x"], "y": n["y"], "tags": tags})

    for w in ways:
        tags = w.get("tags", {})
        pts = []
        for nid in w.get("nodes", []):
            if nid in nodes:
                pts.append([nodes[nid]["x"], nodes[nid]["y"]])
        if len(pts) < 2:
            continue

        if "railway" in tags:
            if tags["railway"] == "platform" or tags.get("public_transport") == "platform":
                platforms.append({"id": w["id"], "tags": tags, "points": pts})
            else:
                railways.append({"id": w["id"], "tags": tags, "points": pts})
        elif tags.get("public_transport") == "platform":
            platforms.append({"id": w["id"], "tags": tags, "points": pts})

        if "highway" in tags:
            highways.append({"id": w["id"], "tags": tags, "points": pts})

        if "building" in tags:
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            buildings.append({
                "id": w["id"],
                "tags": tags,
                "points": pts,
                "center": [round(cx, 2), round(cy, 2)],
            })
            if "addr:housenumber" in tags:
                addresses.append({
                    "id": w["id"],
                    "x": round(cx, 2),
                    "y": round(cy, 2),
                    "housenumber": tags.get("addr:housenumber"),
                    "street": tags.get("addr:street", ""),
                    "name": tags.get("name", ""),
                })

    print(f"Total nodes: {len(nodes)}, ways: {len(ways)}")
    print(f"Railways: {len(railways)}, Platforms: {len(platforms)}, Highways: {len(highways)}")
    print(f"Buildings: {len(buildings)}, Addresses: {len(addresses)}, Trees: {len(trees)}, Signals: {len(signals)}")

    print("\n--- Railway / Transit POIs ---")
    for p in pois:
        print(p["id"], f"({p['x']}, {p['y']}) [{p['lat']}, {p['lon']}]", p["tags"])

    print("\n--- Platforms ---")
    for pl in platforms:
        cx = round(sum(p[0] for p in pl["points"]) / len(pl["points"]), 1)
        cy = round(sum(p[1] for p in pl["points"]) / len(pl["points"]), 1)
        print(pl["id"], f"center=({cx}, {cy}) pts={len(pl['points'])}", pl["tags"])

    print("\n--- Railways ---")
    for r in railways:
        p0, p1 = r["points"][0], r["points"][-1]
        print(r["id"], f"{p0} -> {p1} (pts={len(r['points'])})", r["tags"])

    # Filter corridor buildings within bounding corridor from C27 (-120, 80) to C28 (+650, -350)
    corridor_line = [[-80.0, 45.0], [0.0, 0.0], [560.0, -270.0], [650.0, -315.0]]
    corridor_buildings = []
    for b in buildings:
        cx, cy = b["center"]
        d = min_dist_to_corridor(cx, cy, corridor_line)
        if d <= 110.0:
            b["corridor_dist"] = round(d, 1)
            corridor_buildings.append(b)

    print(f"\nBuildings within 110m of C27-C28 corridor: {len(corridor_buildings)}")
    named_b = [b for b in corridor_buildings if b["tags"].get("name") or b["tags"].get("addr:housenumber") or b["tags"].get("building:levels")]
    print(f"Corridor buildings with name/address/levels: {len(named_b)}")
    for b in named_b[:30]:
        print(" ", b["id"], b["center"], f"dist={b['corridor_dist']}m", b["tags"])

    out = {
        "origin": {"plus_code": "7QJ2M839+CH", "lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "railways": railways,
        "platforms": platforms,
        "highways": highways,
        "corridor_buildings": corridor_buildings,
        "addresses": addresses,
        "pois": pois,
        "trees": trees,
        "signals": signals,
    }
    out_path = base_dir / "data" / "corridor_metric.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Wrote:", out_path)


if __name__ == "__main__":
    main()
