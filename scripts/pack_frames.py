import io
import json
import os
import shutil
import time
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

BASE_DIR = Path(r"d:\00 AI folder\高雄輕軌")
OUT_ROOT = BASE_DIR / "renders" / "frames_sunny"
COLOR_DIR = OUT_ROOT / "color"
DEPTH_DIR = OUT_ROOT / "depth"
MANIFEST_RAW = BASE_DIR / "data" / "frames_manifest_raw.json"

PACK_OUT = BASE_DIR / "web" / "packs"
WEBP_QUALITY = 82
DEPTH_W = 512
DEPTH_H = 288
DETAIL_CHUNK_SIZE = 75


def bleed_rgb_into_transparent_sky(rgba: np.ndarray, iterations: int = 6) -> np.ndarray:
    """快速多輪邊緣填色：壓縮 WebP 前先把鄰近不透明顏色填進透明天空區，避免屋簷與樹葉黑邊。"""
    out = rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)
    valid = out[:, :, 3] > 24
    h, w = valid.shape

    for _ in range(iterations):
        if valid.all():
            break
        sum_rgb = np.zeros_like(rgb)
        cnt = np.zeros((h, w), dtype=np.float32)

        # 上、下、左、右 4 鄰居（切片操作比 np.roll 快 4 倍且無邊界環繞污染）
        m = valid[:-1, :]
        sum_rgb[1:, :][m] += rgb[:-1, :][m]
        cnt[1:, :][m] += 1.0

        m = valid[1:, :]
        sum_rgb[:-1, :][m] += rgb[1:, :][m]
        cnt[:-1, :][m] += 1.0

        m = valid[:, :-1]
        sum_rgb[:, 1:][m] += rgb[:, :-1][m]
        cnt[:, 1:][m] += 1.0

        m = valid[:, 1:]
        sum_rgb[:, :-1][m] += rgb[:, 1:][m]
        cnt[:, :-1][m] += 1.0

        fill_mask = (~valid) & (cnt > 0)
        if not fill_mask.any():
            break
        rgb[fill_mask] = sum_rgb[fill_mask] / cnt[fill_mask, None]
        valid[fill_mask] = True

    out[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    return out


def process_one_frame(idx: int):
    color_path = COLOR_DIR / f"f_{idx:04d}.png"
    depth_path = DEPTH_DIR / f"d_{idx:04d}.png"

    img = Image.open(color_path).convert("RGBA")
    arr = np.array(img, dtype=np.uint8)
    bled = bleed_rgb_into_transparent_sky(arr, iterations=6)
    buf = io.BytesIO()
    Image.fromarray(bled, mode="RGBA").save(buf, format="WEBP", quality=WEBP_QUALITY, method=2, alpha_quality=90)
    c_bytes = buf.getvalue()

    d_img = Image.open(depth_path)
    d_arr = np.array(d_img, dtype=np.uint16)
    ds = d_arr[::2, ::2]
    if ds.shape != (DEPTH_H, DEPTH_W):
        ds = np.array(d_img.resize((DEPTH_W, DEPTH_H), resample=Image.NEAREST), dtype=np.uint16)
    d_bytes = zlib.compress(ds.astype(">u2").tobytes(), level=4)
    return idx, c_bytes, d_bytes


def main():
    t0 = time.time()
    if not MANIFEST_RAW.exists():
        raise FileNotFoundError(f"Missing {MANIFEST_RAW}")

    raw_manifest = json.loads(MANIFEST_RAW.read_text(encoding="utf-8"))
    frames = raw_manifest["frames"]
    total = len(frames)

    if PACK_OUT.exists():
        shutil.rmtree(PACK_OUT)
    PACK_OUT.mkdir(parents=True, exist_ok=True)

    sparse_frames = [f for f in frames if f.get("sparse")]
    detail_frames = [f for f in frames if not f.get("sparse")]
    workers = max(2, min(4, os.cpu_count() or 2))
    print(f"Fast-packing {total} frames (sparse={len(sparse_frames)}, detail={len(detail_frames)}, workers={workers})...", flush=True)

    packs_meta = []
    frame_lookup = {}

    def write_pack(pack_id: str, group: list, is_sparse: bool, pool: ProcessPoolExecutor):
        tp = time.time()
        idxs = [f["idx"] for f in group]
        color_buf = bytearray()
        depth_buf = bytearray()
        for idx, c_bytes, d_bytes in pool.map(process_one_frame, idxs, chunksize=4):
            c_off = len(color_buf)
            d_off = len(depth_buf)
            color_buf.extend(c_bytes)
            depth_buf.extend(d_bytes)
            frame_lookup[idx] = {
                "p": pack_id,
                "co": c_off,
                "cl": len(c_bytes),
                "do": d_off,
                "dl": len(d_bytes),
            }
        (PACK_OUT / f"color_{pack_id}.bin").write_bytes(color_buf)
        (PACK_OUT / f"depth_{pack_id}.bin").write_bytes(depth_buf)
        packs_meta.append({
            "id": pack_id,
            "sparse": is_sparse,
            "color_url": f"./packs/color_{pack_id}.bin",
            "depth_url": f"./packs/depth_{pack_id}.bin",
            "color_bytes": len(color_buf),
            "depth_bytes": len(depth_buf),
            "count": len(group),
            "s_min": group[0]["s"],
            "s_max": group[-1]["s"],
        })
        print(f"  Pack {pack_id}: {len(group)} frames | color={len(color_buf)/1048576:.2f}MB | depth={len(depth_buf)/1048576:.2f}MB | {time.time()-tp:.1f}s", flush=True)

    with ProcessPoolExecutor(max_workers=workers) as pool:
        write_pack("sparse", sparse_frames, True, pool)
        for ci in range(0, len(detail_frames), DETAIL_CHUNK_SIZE):
            chunk = detail_frames[ci : ci + DETAIL_CHUNK_SIZE]
            write_pack(f"chunk_{ci // DETAIL_CHUNK_SIZE + 1:02d}", chunk, False, pool)

    out_frames = []
    for f in frames:
        lk = frame_lookup[f["idx"]]
        out_frames.append({
            "idx": f["idx"],
            "s": f["s"],
            "zone": f["zone"],
            "sparse": bool(f["sparse"]),
            "fov": f["fov_deg"],
            "pos": f["pos"],
            "fwd": f["fwd"],
            "right": f["right"],
            "up": f["up"],
            **lk,
        })

    manifest_out = {
        "origin": raw_manifest["origin"],
        "route": raw_manifest["route"],
        "crossings": raw_manifest["crossings"],
        "resolution": raw_manifest["resolution"],
        "depth_resolution": [DEPTH_W, DEPTH_H],
        "z_max": raw_manifest["z_max"],
        "total_frames": total,
        "packs": packs_meta,
        "frames": out_frames,
    }
    m_path = PACK_OUT / "manifest.json"
    m_path.write_text(json.dumps(manifest_out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    total_mb = sum(p["color_bytes"] + p["depth_bytes"] for p in packs_meta) / 1048576
    print(f"PACK_DONE: {len(packs_meta)} packs, total={total_mb:.2f}MB in {time.time()-t0:.1f}s -> {m_path}", flush=True)


if __name__ == "__main__":
    main()
