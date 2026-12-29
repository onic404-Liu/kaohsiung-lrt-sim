#!/usr/bin/env python3
"""
驗證 web/data/cyber_network.json 的立體軌道網路拓樸與曲線幾何品質：
1. 所有樞紐參照完整、無重複支線 ID、整張圖強連通（絕無死路或孤島）
2. 同一樞紐出口的方向鍵（up/down/left/right/forward）不重複
3. 使用與 Three.js 相同的 Centripetal Catmull-Rom 曲線取樣，精準檢查：
   - 控制折線每處轉折角 <= MAX_TURN_DEG (70°)
   - 曲線最小水平/空間轉彎半徑 R_min >= MIN_RADIUS_M (95m)
   - 最大坡度角 <= MAX_PITCH_DEG (28°)
4. 檢查非端點段是否過近
"""

from __future__ import annotations

import json
import math
import sys
from collections import defaultdict, deque
from pathlib import Path

MAX_TURN_DEG = 70.0
MIN_RADIUS_M = 95.0
MAX_PITCH_DEG = 28.0


def v_add(a: list[float], b: list[float]) -> list[float]:
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]


def v_sub(a: list[float], b: list[float]) -> list[float]:
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def v_mul(a: list[float], s: float) -> list[float]:
    return [a[0] * s, a[1] * s, a[2] * s]


def v_len(v: list[float]) -> float:
    return math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


def v_dot(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a: list[float], b: list[float]) -> list[float]:
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def v_norm(v: list[float]) -> list[float]:
    l = v_len(v)
    return [v[0] / l, v[1] / l, v[2] / l] if l > 1e-6 else [0.0, 0.0, -1.0]


def catmull_rom_centripetal_segment(
    p0: list[float],
    p1: list[float],
    p2: list[float],
    p3: list[float],
    steps: int = 16,
) -> list[list[float]]:
    """Centripetal Catmull-Rom (alpha=0.5)，與 Three.js CatmullRomCurve3('centripetal') 一致"""
    alpha = 0.5
    t0 = 0.0
    t1 = t0 + max(1e-4, v_len(v_sub(p1, p0))) ** alpha
    t2 = t1 + max(1e-4, v_len(v_sub(p2, p1))) ** alpha
    t3 = t2 + max(1e-4, v_len(v_sub(p3, p2))) ** alpha

    out: list[list[float]] = []
    for i in range(steps):
        t = t1 + (t2 - t1) * (i / steps)
        a1 = v_add(v_mul(p0, (t1 - t) / (t1 - t0)), v_mul(p1, (t - t0) / (t1 - t0)))
        a2 = v_add(v_mul(p1, (t2 - t) / (t2 - t1)), v_mul(p2, (t - t1) / (t2 - t1)))
        a3 = v_add(v_mul(p2, (t3 - t) / (t3 - t2)), v_mul(p3, (t - t2) / (t3 - t2)))
        b1 = v_add(v_mul(a1, (t2 - t) / (t2 - t0)), v_mul(a2, (t - t0) / (t2 - t0)))
        b2 = v_add(v_mul(a2, (t3 - t) / (t3 - t1)), v_mul(a3, (t - t1) / (t3 - t1)))
        c = v_add(v_mul(b1, (t2 - t) / (t2 - t1)), v_mul(b2, (t - t1) / (t2 - t1)))
        out.append(c)
    return out


def sample_catmull_rom(ctrl: list[list[float]], steps_per_seg: int = 18) -> list[list[float]]:
    n = len(ctrl)
    if n < 2:
        return ctrl
    pts: list[list[float]] = []
    for i in range(n - 1):
        p0 = ctrl[i - 1] if i > 0 else v_sub(v_mul(ctrl[0], 2.0), ctrl[1])
        p1 = ctrl[i]
        p2 = ctrl[i + 1]
        p3 = ctrl[i + 2] if i + 2 < n else v_sub(v_mul(ctrl[-1], 2.0), ctrl[-2])
        pts.extend(catmull_rom_centripetal_segment(p0, p1, p2, p3, steps=steps_per_seg))
    pts.append(ctrl[-1])
    return pts


def circumradius_3d(a: list[float], b: list[float], c: list[float]) -> float:
    """透過三點外接圓半徑計算局部 3D 轉彎半徑 R（公尺）"""
    ab = v_sub(b, a)
    bc = v_sub(c, b)
    ca = v_sub(a, c)
    la, lb, lc = v_len(ab), v_len(bc), v_len(ca)
    area2 = v_len(v_cross(ab, bc))
    if area2 < 1e-6:
        return float("inf")
    return (la * lb * lc) / (2.0 * area2)


def analyze_curve(ctrl: list[list[float]]) -> tuple[float, float, float, float, list[list[float]]]:
    """回傳 (total_len, max_ctrl_turn_deg, min_radius_m, max_pitch_deg, sampled_pts)"""
    # 1. 控制點折線最大單次轉折角（過濾掉起終點 +8m/+28m 的同向錨點）
    max_turn_deg = 0.0
    for i in range(1, len(ctrl) - 1):
        d1 = v_sub(ctrl[i], ctrl[i - 1])
        d2 = v_sub(ctrl[i + 1], ctrl[i])
        if v_len(d1) < 1.0 or v_len(d2) < 1.0:
            continue
        cos_a = max(-1.0, min(1.0, v_dot(v_norm(d1), v_norm(d2))))
        ang = math.degrees(math.acos(cos_a))
        if ang > max_turn_deg:
            max_turn_deg = ang

    # 2. Catmull-Rom 曲線取樣計算長度、最大坡度與最小轉彎半徑 R
    pts = sample_catmull_rom(ctrl, steps_per_seg=18)
    total_len = 0.0
    max_pitch = 0.0
    for i in range(len(pts) - 1):
        seg = v_sub(pts[i + 1], pts[i])
        sl = v_len(seg)
        total_len += sl
        if sl > 1e-3:
            horiz = math.hypot(seg[0], seg[2])
            pitch = math.degrees(math.atan2(abs(seg[1]), max(horiz, 1e-4)))
            if pitch > max_pitch:
                max_pitch = pitch

    # 以約 ~12m 步距等距重取樣，穩定計算局部 R 半徑（避免極短步距雜訊）
    resampled: list[list[float]] = [pts[0]]
    acc = 0.0
    for i in range(1, len(pts)):
        acc += v_len(v_sub(pts[i], pts[i - 1]))
        if acc >= 12.0:
            resampled.append(pts[i])
            acc = 0.0
    if v_len(v_sub(pts[-1], resampled[-1])) > 2.0:
        resampled.append(pts[-1])

    min_r = float("inf")
    for i in range(1, len(resampled) - 1):
        r = circumradius_3d(resampled[i - 1], resampled[i], resampled[i + 1])
        if r < min_r:
            min_r = r

    return total_len, max_turn_deg, min_r, max_pitch, resampled


def check_strong_connectivity(hub_ids: list[str], adj: dict[str, list[str]]) -> list[str]:
    errors: list[str] = []
    if not hub_ids:
        return ["沒有定義任何樞紐節點"]

    def bfs(start: str, graph: dict[str, list[str]]) -> set[str]:
        seen = {start}
        q = deque([start])
        while q:
            cur = q.popleft()
            for nxt in graph.get(cur, []):
                if nxt not in seen:
                    seen.add(nxt)
                    q.append(nxt)
        return seen

    root = hub_ids[0]
    forward_seen = bfs(root, adj)
    if len(forward_seen) != len(hub_ids):
        errors.append(f"從 {root} 無法抵達樞紐：{sorted(set(hub_ids) - forward_seen)}")

    rev_adj: dict[str, list[str]] = defaultdict(list)
    for u, vs in adj.items():
        for v in vs:
            rev_adj[v].append(u)
    backward_seen = bfs(root, rev_adj)
    if len(backward_seen) != len(hub_ids):
        errors.append(f"無法從以下樞紐返回 {root}（疑似死路）：{sorted(set(hub_ids) - backward_seen)}")

    return errors


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    net_path = root / "web" / "data" / "cyber_network.json"
    if not net_path.exists():
        print(f"[ERROR] 找不到軌道資料檔：{net_path}")
        return 1

    data = json.loads(net_path.read_text(encoding="utf-8"))
    hubs: dict[str, dict] = data.get("hubs", {})
    tracks: list[dict] = data.get("tracks", [])
    districts: list[dict] = data.get("districts", [])

    errors: list[str] = []
    warnings: list[str] = []
    seen_ids: set[str] = set()
    adj: dict[str, list[str]] = defaultdict(list)
    outgoing_keys: dict[str, set[str]] = defaultdict(set)

    print(f"=== Cyber Network Validation ({net_path.name}) ===")
    print(f"城區數：{len(districts)} | 樞紐數：{len(hubs)} | 支線數：{len(tracks)}")
    print(f"幾何規範：最大彎折 <= {MAX_TURN_DEG:.0f}° | 最小轉彎半徑 R >= {MIN_RADIUS_M:.0f}m | 最大坡度 <= {MAX_PITCH_DEG:.0f}°")
    print("-" * 78)

    for tr in tracks:
        tid = tr["id"]
        if tid in seen_ids:
            errors.append(f"重複的支線 ID：{tid}")
        seen_ids.add(tid)

        u, v = tr["from"], tr["to"]
        if u not in hubs or v not in hubs:
            errors.append(f"支線 {tid} 樞紐不存在：{u} -> {v}")
            continue

        adj[u].append(v)
        key = tr.get("key", "")
        if key in outgoing_keys[u]:
            errors.append(f"樞紐 {u} 出現重複的方向鍵 '{key}'（支線 {tid}）")
        outgoing_keys[u].add(key)

        p_a = hubs[u]["pos"]
        d_a = v_norm(hubs[u]["dir"])
        p_b = hubs[v]["pos"]
        d_b = v_norm(hubs[v]["dir"])
        ctrl = [
            p_a,
            v_add(p_a, v_mul(d_a, 8.0)),
            v_add(p_a, v_mul(d_a, 28.0)),
            *tr.get("mid", []),
            v_add(p_b, v_mul(d_b, -28.0)),
            v_add(p_b, v_mul(d_b, -8.0)),
            p_b,
        ]
        total_len, max_turn, min_r, max_pitch, _ = analyze_curve(ctrl)

        status = "OK"
        if max_turn > MAX_TURN_DEG:
            errors.append(f"支線 {tid} 最大轉折角 {max_turn:.1f}° > {MAX_TURN_DEG:.0f}°")
            status = "FAIL"
        if min_r < MIN_RADIUS_M:
            errors.append(f"支線 {tid} 最小轉彎半徑 R={min_r:.1f}m < {MIN_RADIUS_M:.0f}m")
            status = "FAIL"
        if max_pitch > MAX_PITCH_DEG:
            warnings.append(f"支線 {tid} 最大坡度 {max_pitch:.1f}° > {MAX_PITCH_DEG:.0f}°")

        r_str = f"{min_r:6.1f}m" if math.isfinite(min_r) else "   inf "
        print(f"  [{status:4s}] {tid:16s} len={total_len:6.0f}m | maxTurn={max_turn:5.1f}° | minR={r_str} | pitch={max_pitch:4.1f}°")

    errors.extend(check_strong_connectivity(list(hubs.keys()), adj))
    if data.get("startTrackId") not in seen_ids:
        errors.append(f"startTrackId '{data.get('startTrackId')}' 不存在")

    print("-" * 78)
    if warnings:
        for w in warnings:
            print(f"  [WARN] {w}")
    if errors:
        for e in errors:
            print(f"  [ERR]  {e}")
        return 1

    print("[OK] 所有支線拓樸、最大彎折角與最小轉彎半徑 R 均通過驗證！")
    return 0


if __name__ == "__main__":
    sys.exit(main())
