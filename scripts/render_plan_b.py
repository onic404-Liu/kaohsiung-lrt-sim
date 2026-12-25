import bpy
import json
import math
import shutil
import time
from mathutils import Vector
from pathlib import Path

BASE_DIR = Path(r"d:\00 AI folder\高雄輕軌")
BLEND_PATH = BASE_DIR / "blender" / "kaohsiung_lrt_c28_c27.blend"
SPEC_PATH = BASE_DIR / "data" / "scene_spec.json"
OUT_ROOT = BASE_DIR / "renders" / "frames_sunny"
COLOR_DIR = OUT_ROOT / "color"
DEPTH_DIR = OUT_ROOT / "depth"
MANIFEST_RAW = BASE_DIR / "data" / "frames_manifest_raw.json"

RES_X = 1024
RES_Y = 576
Z_MAX_METERS = 250.0


def build_station_schedule():
    """方案 B（快速版，約 524 張）：車站、路口、樹洞區加密 0.7~0.8m，中段雨豆樹直線區 2.3m。"""
    segments = [
        (66.0, 118.0, 0.70, "c28_station_jianguo"),
        (118.0, 322.0, 2.30, "dashun_corridor_1"),
        (322.0, 344.0, 0.80, "wanzhong_crossing"),
        (344.0, 526.0, 2.30, "dashun_corridor_2"),
        (526.0, 554.0, 0.80, "zhuangjing_crossing"),
        (554.0, 722.0, 2.30, "dashun_corridor_3"),
        (722.0, 823.0, 0.70, "c27_station_treehole"),
    ]
    pts = []
    for s0, s1, step, zone in segments:
        cur = s0
        while cur < s1 - 1e-4:
            pts.append((round(cur, 3), zone))
            cur += step
    pts.append((823.0, "c27_station_treehole"))

    # 確保兩個精準停車基準點也在序列內 (C28 s=66.0, C27 s=750.5)
    existing = {p[0] for p in pts}
    for key_s, zone in [(66.0, "c28_station_jianguo"), (750.5, "c27_station_treehole")]:
        if all(abs(key_s - es) > 0.15 for es in existing):
            pts.append((key_s, zone))
    pts.sort(key=lambda x: x[0])
    return pts


def main():
    t_start_all = time.time()
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    track = spec["track_main"]
    s_arr = [0.0]
    for i in range(len(track) - 1):
        s_arr.append(s_arr[-1] + math.hypot(track[i + 1][0] - track[i][0], track[i + 1][1] - track[i][1]))

    def sample(sv):
        sv = max(0.0, min(s_arr[-1], sv))
        for i in range(len(s_arr) - 1):
            if s_arr[i] <= sv <= s_arr[i + 1] or i == len(s_arr) - 2:
                L = s_arr[i + 1] - s_arr[i]
                t = 0.0 if L == 0 else (sv - s_arr[i]) / L
                ax, ay = track[i]
                bx, by = track[i + 1]
                tx, ty = (bx - ax) / L, (by - ay) / L
                return ax + t * (bx - ax), ay + t * (by - ay), tx, ty, ty, -tx

    # 依做法 D 規定：先移除舊畫面再重算，避免新舊混用
    if OUT_ROOT.exists():
        shutil.rmtree(OUT_ROOT)
    COLOR_DIR.mkdir(parents=True, exist_ok=True)
    DEPTH_DIR.mkdir(parents=True, exist_ok=True)

    # 清理舊測試暫存資料夾
    test_z = BASE_DIR / "renders" / "_test_z"
    if test_z.exists():
        shutil.rmtree(test_z)

    bpy.ops.wm.open_mainfile(filepath=str(BLEND_PATH))
    scene = bpy.context.scene
    vl = bpy.context.view_layer
    vl.use_pass_z = True

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = RES_X
    scene.render.resolution_y = RES_Y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 15  # 快速存檔，稍後由 pack_frames.py 統一補色並壓成 WebP 分包

    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "use_raytracing"):
            scene.eevee.use_raytracing = False
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 12

    # Blender 5.3 Compositor：RGBA 畫面與 16-bit 單通道 Z-Depth 距離圖完全分開輸出，避免任何通道污染
    ng = bpy.data.node_groups.new("PlanB_DepthComp", "CompositorNodeTree")
    scene.compositing_node_group = ng
    rl = ng.nodes.new("CompositorNodeRLayers")
    go = ng.nodes.new("NodeGroupOutput")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    ng.links.new(rl.outputs["Image"], go.inputs["Image"])

    mr = ng.nodes.new("ShaderNodeMapRange")
    mr.clamp = True
    mr.inputs["From Min"].default_value = 0.0
    mr.inputs["From Max"].default_value = Z_MAX_METERS
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 1.0
    ng.links.new(rl.outputs["Depth"], mr.inputs["Value"])

    fo = ng.nodes.new("CompositorNodeOutputFile")
    fo.format.media_type = "IMAGE"
    fo.directory = str(DEPTH_DIR)
    fo.file_name = "_tmp_"
    fo.format.file_format = "PNG"
    fo.format.color_mode = "BW"
    fo.format.color_depth = "16"
    fo.format.compression = 15
    fo.file_output_items.new("FLOAT", "z")
    ng.links.new(mr.outputs["Result"], fo.inputs["z"])

    cam = scene.camera
    eye_h = spec["route"]["camera_eye_height"]
    fov_deg = float(spec["route"]["camera_fov_deg"])
    cam.data.lens_unit = "FOV"
    cam.data.angle = math.radians(fov_deg)

    schedule = build_station_schedule()
    total = len(schedule)
    print(f"PLAN_B_START: total_frames={total}, res={RES_X}x{RES_Y}, z_max={Z_MAX_METERS}m", flush=True)

    frames_meta = []
    tmp_z_path = DEPTH_DIR / "_tmp_z.png"

    for idx, (sv, zone) in enumerate(schedule):
        tf = time.time()
        px, py, tx, ty, rx, ry = sample(sv)
        lx, ly, _, _, _, _ = sample(min(s_arr[-1], sv + 18.0))
        eye = Vector((px, py, eye_h))
        target = Vector((lx, ly, eye_h - 0.30))
        cam.location = eye
        direction = (target - eye).normalized()
        rot_quat = direction.to_track_quat("-Z", "Y")
        cam.rotation_euler = rot_quat.to_euler()

        # 記錄右/上/前單位基底向量供 WebGL 深度重投影精準還原三維座標
        right_v = rot_quat @ Vector((1, 0, 0))
        up_v = rot_quat @ Vector((0, 1, 0))
        fwd_v = rot_quat @ Vector((0, 0, -1))

        color_file = COLOR_DIR / f"f_{idx:04d}.png"
        depth_file = DEPTH_DIR / f"d_{idx:04d}.png"
        scene.render.filepath = str(color_file)
        bpy.ops.render.render(write_still=True)

        if tmp_z_path.exists():
            tmp_z_path.replace(depth_file)
        else:
            raise RuntimeError(f"Expected depth output missing: {tmp_z_path}")

        dt = time.time() - tf
        is_sparse = (idx % 8 == 0) or (idx == total - 1) or (abs(sv - 750.5) < 0.05)

        frames_meta.append({
            "idx": idx,
            "s": sv,
            "zone": zone,
            "sparse": is_sparse,
            "fov_deg": round(fov_deg, 4),
            "pos": [round(eye.x, 4), round(eye.y, 4), round(eye.z, 4)],
            "fwd": [round(fwd_v.x, 5), round(fwd_v.y, 5), round(fwd_v.z, 5)],
            "right": [round(right_v.x, 5), round(right_v.y, 5), round(right_v.z, 5)],
            "up": [round(up_v.x, 5), round(up_v.y, 5), round(up_v.z, 5)],
        })

        if idx % 20 == 0 or idx == total - 1 or idx < 3:
            elapsed = time.time() - t_start_all
            avg = elapsed / (idx + 1)
            eta = avg * (total - idx - 1)
            print(f"[{idx+1:3d}/{total}] s={sv:6.2f}m ({zone}) dt={dt:.2f}s avg={avg:.2f}s ETA={int(eta//60)}m{int(eta%60):02d}s", flush=True)

    manifest = {
        "origin": spec["origin"],
        "route": {
            "name": spec["route"]["name"],
            "start_s": 66.0,
            "c28_stop_s": 66.0,
            "c27_stop_s": 750.5,
            "end_s": 823.0,
            "tree_hole_view_s": 810.0,
        },
        "crossings": spec["crossings"],
        "resolution": [RES_X, RES_Y],
        "z_max": Z_MAX_METERS,
        "total_frames": total,
        "frames": frames_meta,
    }
    MANIFEST_RAW.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PLAN_B_DONE: {total} frames rendered in {(time.time()-t_start_all)/60:.2f} min -> {MANIFEST_RAW}", flush=True)


if __name__ == "__main__":
    main()
