import bpy
import bmesh
import json
import math
import random
import time
from mathutils import Vector
from pathlib import Path

BASE_DIR = Path(r"d:\00 AI folder\高雄輕軌")
SPEC_PATH = BASE_DIR / "data" / "scene_spec.json"
BLEND_PATH = BASE_DIR / "blender" / "kaohsiung_lrt_c28_c27.blend"
PREVIEW_DIR = BASE_DIR / "renders" / "preview_check"


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, roughness=0.75, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0, noise_amt=0.0, noise_scale=35.0, bump_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

    bsdf.inputs["Base Color"].default_value = (base_color[0], base_color[1], base_color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs and alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"

    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if noise_amt > 0 or bump_strength > 0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 7.0
        tex.inputs["Roughness"].default_value = 0.65
        nt.links.new(tex_coord.outputs["Object"], tex.inputs["Vector"])

        if noise_amt > 0:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            c1 = [min(1.0, c * (1.0 + noise_amt * 0.45)) for c in base_color]
            c2 = [max(0.0, c * (1.0 - noise_amt * 0.65)) for c in base_color]
            mix.inputs[6].default_value = (c1[0], c1[1], c1[2], 1.0)
            mix.inputs[7].default_value = (c2[0], c2[1], c2[2], 1.0)
            nt.links.new(tex.outputs["Fac"], mix.inputs["Factor"])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

        if bump_strength > 0:
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = bump_strength
            bump.inputs["Distance"].default_value = 0.15
            nt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


class PolylineSampler:
    def __init__(self, pts):
        self.pts = pts
        self.s = [0.0]
        for i in range(len(pts) - 1):
            self.s.append(self.s[-1] + math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))
        self.total_len = self.s[-1]

    def sample(self, s_val):
        s_val = max(0.0, min(self.total_len, s_val))
        for i in range(len(self.s) - 1):
            if self.s[i] <= s_val <= self.s[i + 1] or i == len(self.s) - 2:
                L = self.s[i + 1] - self.s[i]
                t = 0.0 if L == 0 else (s_val - self.s[i]) / L
                ax, ay = self.pts[i]
                bx, by = self.pts[i + 1]
                tx, ty = (bx - ax) / L, (by - ay) / L
                rx, ry = ty, -tx
                return ax + t * (bx - ax), ay + t * (by - ay), tx, ty, rx, ry
        return self.pts[-1][0], self.pts[-1][1], -0.78, 0.62, 0.62, 0.78


def new_mesh_obj(name, bm, mat, collection, smooth=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    if mat:
        obj.data.materials.append(mat)
    collection.objects.link(obj)
    return obj


def add_strip_along_sampler(bm, sampler, s_start, s_end, step, offset_left, offset_right, z_bottom, z_top):
    s_vals = []
    cur = s_start
    while cur < s_end - 1e-4:
        s_vals.append(cur)
        cur += step
    s_vals.append(s_end)
    if len(s_vals) < 2:
        return

    rings = []
    for sv in s_vals:
        px, py, _, _, rx, ry = sampler.sample(sv)
        p_l_top = bm.verts.new((px + rx * offset_left, py + ry * offset_left, z_top))
        p_r_top = bm.verts.new((px + rx * offset_right, py + ry * offset_right, z_top))
        p_r_bot = bm.verts.new((px + rx * offset_right, py + ry * offset_right, z_bottom))
        p_l_bot = bm.verts.new((px + rx * offset_left, py + ry * offset_left, z_bottom))
        rings.append((p_l_top, p_r_top, p_r_bot, p_l_bot))

    for i in range(len(rings) - 1):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[i + 1]
        bm.faces.new((a0, a1, b1, b0))
        bm.faces.new((a1, a2, b2, b1))
        bm.faces.new((a3, b3, b2, a2))
        bm.faces.new((a0, b0, b3, a3))
    bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))


def add_box_in_bm(bm, center, dir_t, dir_r, len_t, len_r, z0, z1):
    cx, cy = center
    tx, ty = dir_t
    rx, ry = dir_r
    ht = len_t * 0.5
    hr = len_r * 0.5
    corners_2d = [
        (cx - tx * ht - rx * hr, cy - ty * ht - ry * hr),
        (cx - tx * ht + rx * hr, cy - ty * ht + ry * hr),
        (cx + tx * ht + rx * hr, cy + ty * ht + ry * hr),
        (cx + tx * ht - rx * hr, cy + ty * ht - ry * hr),
    ]
    vb = [bm.verts.new((x, y, z0)) for x, y in corners_2d]
    vt = [bm.verts.new((x, y, z1)) for x, y in corners_2d]
    bm.faces.new((vt[0], vt[1], vt[2], vt[3]))
    bm.faces.new((vb[3], vb[2], vb[1], vb[0]))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((vb[i], vb[j], vt[j], vt[i]))


def extrude_polygon_prism(bm, poly_2d, z0, z1):
    area = 0.0
    n = len(poly_2d)
    for i in range(n):
        x1, y1 = poly_2d[i]
        x2, y2 = poly_2d[(i + 1) % n]
        area += (x1 * y2 - x2 * y1)
    pts = list(poly_2d) if area > 0 else list(reversed(poly_2d))

    vb = [bm.verts.new((x, y, z0)) for x, y in pts]
    vt = [bm.verts.new((x, y, z1)) for x, y in pts]
    try:
        bm.faces.new(vt)
        bm.faces.new(list(reversed(vb)))
    except ValueError:
        pass
    for i in range(len(pts)):
        j = (i + 1) % 4 if n == 4 else (i + 1) % len(pts)
        try:
            bm.faces.new((vb[i], vb[j], vt[j], vt[i]))
        except ValueError:
            pass


def build_rain_tree_prototype(proto_idx, rng, mat_trunk, mat_leaf_a, mat_leaf_b):
    """建立可重複實例化 (Instancing) 的平滑雨豆樹原型 Mesh，極省 VRAM 且渲染極快"""
    bm = bmesh.new()
    height = 9.2
    trunk_h = height * 0.38
    ret_c = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=10,
        radius1=0.40, radius2=0.26, depth=trunk_h
    )
    for v in ret_c["verts"]:
        v.co.z += trunk_h * 0.5
    for f in bm.faces:
        f.material_index = 0

    branch_tips = []
    n_branches = 5
    base_ang = rng.uniform(0, math.pi * 2)
    for bi in range(n_branches):
        ang = base_ang + bi * (math.pi * 2 / n_branches) + rng.uniform(-0.25, 0.25)
        b_len = height * rng.uniform(0.30, 0.40)
        tilt = rng.uniform(0.68, 0.90)
        p0 = Vector((0.0, 0.0, trunk_h * 0.86))
        p1 = p0 + Vector((math.cos(ang) * math.sin(tilt) * b_len, math.sin(ang) * math.sin(tilt) * b_len, math.cos(tilt) * b_len))
        branch_tips.append(p1)

        dir_v = (p1 - p0).normalized()
        side_v = dir_v.cross(Vector((0, 0, 1)))
        if side_v.length < 0.01:
            side_v = Vector((1, 0, 0))
        side_v.normalize()
        up_v = side_v.cross(dir_v).normalized()
        r0, r1 = 0.17, 0.09
        pts_ring = [(math.cos(a), math.sin(a)) for a in [k * math.pi / 3 for k in range(6)]]
        c0 = [bm.verts.new(p0 + side_v * cx * r0 + up_v * cy * r0) for cx, cy in pts_ring]
        c1 = [bm.verts.new(p1 + side_v * cx * r1 + up_v * cy * r1) for cx, cy in pts_ring]
        for k in range(6):
            kn = (k + 1) % 6
            f = bm.faces.new((c0[k], c0[kn], c1[kn], c1[k]))
            f.material_index = 0

    for mat_slot, centers in [
        (1, list(branch_tips) + [Vector((0.0, 0.0, height * 0.85))]),
        (2, [Vector((math.cos(base_ang + k * 1.05) * 2.45, math.sin(base_ang + k * 1.05) * 2.45, height * rng.uniform(0.68, 0.88))) for k in range(6)]),
    ]:
        prev_faces = set(bm.faces)
        for c in centers:
            rx_c = rng.uniform(1.95, 2.85)
            ry_c = rng.uniform(1.95, 2.85)
            rz_c = rng.uniform(0.90, 1.35)
            ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
            for v in ret["verts"]:
                nx, ny, nz = v.co.x, v.co.y, v.co.z
                jitter = 1.0 + 0.11 * math.sin(nx * 4.3 + proto_idx) * math.cos(ny * 4.7 + c.x) + 0.06 * math.sin(nz * 6.1)
                v.co.x = c.x + nx * rx_c * jitter
                v.co.y = c.y + ny * ry_c * jitter
                v.co.z = c.z + nz * rz_c * jitter
        for f in bm.faces:
            if f not in prev_faces:
                f.material_index = mat_slot

    mesh = bpy.data.meshes.new(f"RainTree_ProtoMesh_{proto_idx}")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat_trunk)
    mesh.materials.append(mat_leaf_a)
    mesh.materials.append(mat_leaf_b)
    return mesh


def main():
    t0 = time.time()
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    clear_scene()
    scene = bpy.context.scene

    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    def make_col(cname):
        c = bpy.data.collections.new(cname)
        scene.collection.children.link(c)
        return c

    col_ground = make_col("01_Ground_Roads")
    col_track = make_col("02_LRT_Track")
    col_stations = make_col("03_Stations_Platforms")
    col_trees = make_col("04_RainTrees_Greenery")
    col_bldgs = make_col("05_Buildings")
    col_props = make_col("06_Signals_Streetlights")

    mats = {
        "far_ground": make_mat("FarGround", [0.46, 0.46, 0.45], roughness=0.92),
        "asphalt": make_mat("Asphalt", [0.20, 0.21, 0.22], roughness=0.86, noise_amt=0.16, noise_scale=18.0, bump_strength=0.12),
        "sidewalk": make_mat("Sidewalk", [0.58, 0.57, 0.55], roughness=0.84, noise_amt=0.08, noise_scale=25.0),
        "grass_track": make_mat("GrassTrack", [0.21, 0.44, 0.15], roughness=0.90, noise_amt=0.35, noise_scale=6.5, bump_strength=0.22),
        "hedge": make_mat("CenterHedge", [0.15, 0.34, 0.12], roughness=0.88, noise_amt=0.28, noise_scale=12.0, bump_strength=0.25),
        "yellow_crossing": make_mat("YellowCrossing", [0.75, 0.59, 0.27], roughness=0.82, noise_amt=0.12, noise_scale=14.0),
        "green_crosswalk": make_mat("GreenCrosswalk", [0.15, 0.47, 0.27], roughness=0.80),
        "white_marking": make_mat("WhiteMarking", [0.88, 0.88, 0.86], roughness=0.65),
        "yellow_tactile": make_mat("YellowTactile", [0.86, 0.68, 0.10], roughness=0.62),
        "curb_concrete": make_mat("CurbConcrete", [0.64, 0.64, 0.62], roughness=0.82, noise_amt=0.10),
        "steel_rail": make_mat("SteelRail", [0.62, 0.64, 0.68], roughness=0.22, metallic=0.90),
        "rail_groove": make_mat("RailGroove", [0.24, 0.25, 0.26], roughness=0.72, metallic=0.30),
        "canopy_white": make_mat("CanopyWhite", [0.91, 0.92, 0.93], roughness=0.34, metallic=0.08),
        "pillar_grey": make_mat("PillarGrey", [0.66, 0.68, 0.70], roughness=0.40, metallic=0.35),
        "platform_floor": make_mat("PlatformFloor", [0.72, 0.71, 0.69], roughness=0.75, noise_amt=0.08),
        "glass_back": make_mat("PlatformGlass", [0.72, 0.81, 0.83], roughness=0.15, alpha=0.45),
        "bldg_glass": make_mat("BuildingGlass", [0.15, 0.21, 0.26], roughness=0.14, metallic=0.48),
        "arcade_dark": make_mat("ArcadeInterior", [0.26, 0.27, 0.28], roughness=0.75),
        "solar_panel": make_mat("SolarPanel", [0.09, 0.13, 0.22], roughness=0.22, metallic=0.55),
        "lrt_green": make_mat("LRTGreen", [0.16, 0.60, 0.27], roughness=0.35),
        "signal_black": make_mat("SignalBlack", [0.08, 0.08, 0.09], roughness=0.55),
        "signal_warn": make_mat("SignalWarnYellow", [0.85, 0.66, 0.08], roughness=0.50),
        "signal_go": make_mat("SignalWhiteBar", [0.96, 0.99, 1.0], roughness=0.2, emission=[0.96, 0.99, 1.0], emission_strength=6.5),
        "traffic_green": make_mat("TrafficGreen", [0.15, 0.95, 0.45], roughness=0.2, emission=[0.15, 0.95, 0.45], emission_strength=5.0),
        "lamp_light": make_mat("LampPanel", [0.98, 0.97, 0.92], roughness=0.2, emission=[0.98, 0.97, 0.92], emission_strength=3.0),
        "stop_sign_blue": make_mat("StopMarkerBlue", [0.09, 0.35, 0.75], roughness=0.35),
        "trunk": make_mat("RainTreeTrunk", [0.31, 0.26, 0.21], roughness=0.92, noise_amt=0.24, noise_scale=12.0, bump_strength=0.30),
        "leaf_a": make_mat("RainTreeLeafA", [0.16, 0.38, 0.12], roughness=0.76, noise_amt=0.30, noise_scale=18.0, bump_strength=0.32),
        "leaf_b": make_mat("RainTreeLeafB", [0.24, 0.48, 0.15], roughness=0.72, noise_amt=0.28, noise_scale=22.0, bump_strength=0.28),
    }

    sampler_main = PolylineSampler(spec["track_main"])
    sampler_opp = PolylineSampler(spec["track_opp"])
    crossings = spec["crossings"]

    def is_in_crossing(sv, pad=0.0):
        for cr in crossings:
            if cr["s_start"] - pad <= sv <= cr["s_end"] + pad:
                return True
        return False

    def is_in_platform_zone(sv, pad=4.0):
        for pl in spec["platforms"]:
            if pl["s_min"] - pad <= sv <= pl["s_max"] + pad:
                return True
        return False

    # 1. 超大範圍城市基底地面 (徹底消除地平線與邊緣建築下方任何透明空隙破口！)
    bm_far = bmesh.new()
    add_strip_along_sampler(bm_far, sampler_main, -80.0, 960.0, 40.0, -240.0, 240.0, -0.35, -0.04)
    new_mesh_obj("City_Base_Ground", bm_far, mats["far_ground"], col_ground)

    bm_asphalt = bmesh.new()
    add_strip_along_sampler(bm_asphalt, sampler_main, -40.0, 940.0, 8.0, -34.0, 30.0, -0.10, 0.0)
    for cr in crossings:
        s_mid = (cr["s_start"] + cr["s_end"]) * 0.5
        px, py, tx, ty, rx, ry = sampler_main.sample(s_mid)
        add_box_in_bm(bm_asphalt, (px, py), (tx, ty), (rx, ry), cr["road_width"], 220.0, -0.08, 0.005)
    new_mesh_obj("Dashun_Asphalt_Road", bm_asphalt, mats["asphalt"], col_ground)

    bm_sw = bmesh.new()
    cur_s = -20.0
    while cur_s < 920.0:
        nxt_s = min(920.0, cur_s + 4.0)
        if not is_in_crossing((cur_s + nxt_s) * 0.5, pad=2.0):
            add_strip_along_sampler(bm_sw, sampler_main, cur_s, nxt_s, 4.0, 11.8, 110.0, -0.03, 0.14)
            add_strip_along_sampler(bm_sw, sampler_main, cur_s, nxt_s, 4.0, -120.0, -16.2, -0.03, 0.14)
        cur_s = nxt_s
    new_mesh_obj("Sidewalks_And_Blocks", bm_sw, mats["sidewalk"], col_ground)

    # 車道標線、軌道白色停止橫線與路口綠底斑馬線
    bm_mark = bmesh.new()
    bm_green_cw = bmesh.new()
    cur_s = 0.0
    while cur_s < 900.0:
        if not is_in_crossing(cur_s, pad=4.0):
            add_strip_along_sampler(bm_mark, sampler_main, cur_s, cur_s + 3.5, 3.5, 7.92, 8.08, 0.0, 0.015)
            add_strip_along_sampler(bm_mark, sampler_main, cur_s, cur_s + 3.5, 3.5, -12.58, -12.42, 0.0, 0.015)
        cur_s += 8.5

    # 兩站輕軌軌道白色停止線標線 (方便司機員目視對位！)
    for stop_sv in [spec["route"]["c28_stop_s"] + 2.2, spec["route"]["c27_stop_s"]]:
        spx, spy, stx, sty, srx, sry = sampler_main.sample(stop_sv)
        add_box_in_bm(bm_mark, (spx, spy), (stx, sty), (srx, sry), 0.32, 2.30, 0.046, 0.062)

    for cr in crossings:
        for edge_s in [cr["s_start"] - 1.8, cr["s_end"] + 1.8]:
            px, py, tx, ty, rx, ry = sampler_main.sample(edge_s)
            add_box_in_bm(bm_green_cw, (px - rx * 2.2, py - ry * 2.2), (tx, ty), (rx, ry), 2.8, 28.0, 0.005, 0.022)
            for off_r in range(-15, 12, 2):
                add_box_in_bm(bm_mark, (px + rx * off_r, py + ry * off_r), (tx, ty), (rx, ry), 2.4, 0.85, 0.022, 0.030)
    new_mesh_obj("Road_White_Markings", bm_mark, mats["white_marking"], col_ground)
    new_mesh_obj("Green_Crosswalks", bm_green_cw, mats["green_crosswalk"], col_ground)

    # 2. 植草軌道、路口土黃色跨越鋪面、花台緣石、1435mm 雙股鋼軌
    bm_grass = bmesh.new()
    bm_yellow = bmesh.new()
    bm_curb = bmesh.new()
    bm_hedge = bmesh.new()

    step_s = 3.0
    cur_s = -20.0
    while cur_s < 920.0:
        nxt_s = min(920.0, cur_s + step_s)
        mid_s = (cur_s + nxt_s) * 0.5
        px, py, _, _, rx, ry = sampler_main.sample(max(0.0, min(sampler_main.total_len, mid_s)))
        best_opp_d = 5.5
        for j in range(len(spec["track_opp"]) - 1):
            ax, ay = spec["track_opp"][j]
            bx, by = spec["track_opp"][j + 1]
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
            d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d < best_opp_d or j == 0:
                best_opp_d = d

        left_edge = -(best_opp_d + 1.85)
        right_edge = 1.85

        if is_in_crossing(mid_s):
            add_strip_along_sampler(bm_yellow, sampler_main, max(0.0, cur_s), nxt_s, step_s, left_edge - 2.2, right_edge + 2.2, 0.0, 0.035)
        elif cur_s >= 0.0:
            add_strip_along_sampler(bm_grass, sampler_main, cur_s, nxt_s, step_s, left_edge, right_edge, 0.0, 0.045)
            add_strip_along_sampler(bm_curb, sampler_main, cur_s, nxt_s, step_s, right_edge, right_edge + 2.35, 0.0, 0.22)
            add_strip_along_sampler(bm_curb, sampler_main, cur_s, nxt_s, step_s, left_edge - 2.35, left_edge, 0.0, 0.22)
            add_strip_along_sampler(bm_grass, sampler_main, cur_s, nxt_s, step_s, right_edge + 0.18, right_edge + 2.17, 0.22, 0.25)
            add_strip_along_sampler(bm_grass, sampler_main, cur_s, nxt_s, step_s, left_edge - 2.17, left_edge - 0.18, 0.22, 0.25)
            if not is_in_platform_zone(mid_s, pad=6.0):
                mid_off = -best_opp_d * 0.5
                add_strip_along_sampler(bm_hedge, sampler_main, cur_s, nxt_s, step_s, mid_off - 0.36, mid_off + 0.36, 0.04, 0.48)
        cur_s = nxt_s

    new_mesh_obj("LRT_Grass_Trackbed", bm_grass, mats["grass_track"], col_track)
    new_mesh_obj("LRT_Yellow_Crossings", bm_yellow, mats["yellow_crossing"], col_track)
    new_mesh_obj("LRT_Outer_Curbs", bm_curb, mats["curb_concrete"], col_track)
    new_mesh_obj("LRT_Center_Hedge", bm_hedge, mats["hedge"], col_track)

    bm_rails = bmesh.new()
    bm_groove = bmesh.new()
    half_gauge = 1.435 * 0.5
    for smp, s_max in [(sampler_main, 920.0), (sampler_opp, sampler_opp.total_len)]:
        for rail_sign in (-1.0, 1.0):
            rc = rail_sign * half_gauge
            add_strip_along_sampler(bm_groove, smp, 0.0, min(s_max, 920.0), 4.0, rc - 0.11, rc + 0.11, 0.02, 0.055)
            add_strip_along_sampler(bm_rails, smp, 0.0, min(s_max, 920.0), 4.0, rc - 0.035, rc + 0.035, 0.050, 0.084)
    new_mesh_obj("LRT_Steel_Rails", bm_rails, mats["steel_rail"], col_track)
    new_mesh_obj("LRT_Rail_Grooves", bm_groove, mats["rail_groove"], col_track)

    # 3. 四座分離式中央側式月台 & C27 西北側唯一「雨豆樹穿頂樹洞月台」
    bm_plat_floor = bmesh.new()
    bm_plat_tactile = bmesh.new()
    bm_canopy = bmesh.new()
    bm_pillars = bmesh.new()
    bm_glass = bmesh.new()
    bm_lamps = bmesh.new()
    bm_brand = bmesh.new()

    tree_hole_world_pos = None

    for pl in spec["platforms"]:
        s0, s1 = pl["s_min"], pl["s_max"]
        cx_osm = sum(p[0] for p in pl["points"]) / len(pl["points"])
        cy_osm = sum(p[1] for p in pl["points"]) / len(pl["points"])
        s_mid = (s0 + s1) * 0.5
        px_m, py_m, tx_m, ty_m, rx_m, ry_m = sampler_main.sample(s_mid)
        lat_off = (cx_osm - px_m) * rx_m + (cy_osm - py_m) * ry_m
        plat_half_w = 1.55
        off_l = lat_off - plat_half_w
        off_r = lat_off + plat_half_w

        add_strip_along_sampler(bm_plat_floor, sampler_main, s0, s1, 2.5, off_l, off_r, 0.0, 0.35)
        add_strip_along_sampler(bm_plat_floor, sampler_main, s0 - 4.5, s0, 4.5, off_l + 0.2, off_r - 0.2, 0.0, 0.20)
        add_strip_along_sampler(bm_plat_floor, sampler_main, s1, s1 + 4.5, 4.5, off_l + 0.2, off_r - 0.2, 0.0, 0.20)

        if pl["open_side"] == "NE":
            add_strip_along_sampler(bm_plat_tactile, sampler_main, s0 + 0.5, s1 - 0.5, 4.0, off_r - 0.38, off_r - 0.08, 0.35, 0.362)
            add_strip_along_sampler(bm_glass, sampler_main, s0 + 1.0, s1 - 1.0, 4.0, off_l + 0.05, off_l + 0.14, 0.35, 2.55)
        else:
            add_strip_along_sampler(bm_plat_tactile, sampler_main, s0 + 0.5, s1 - 0.5, 4.0, off_l + 0.08, off_l + 0.38, 0.35, 0.362)
            add_strip_along_sampler(bm_glass, sampler_main, s0 + 1.0, s1 - 1.0, 4.0, off_r - 0.14, off_r - 0.05, 0.35, 2.55)

        cur_p = s0 + 4.0
        while cur_p <= s1 - 3.5:
            if not (pl.get("has_tree_hole") and abs(cur_p - pl["tree_hole_s"]) < 3.6):
                ppx, ppy, ptx, pty, prx, pry = sampler_main.sample(cur_p)
                col_x = ppx + prx * lat_off
                col_y = ppy + pry * lat_off
                add_box_in_bm(bm_pillars, (col_x, col_y), (ptx, pty), (prx, pry), 0.32, 0.32, 0.35, 4.05)
                add_box_in_bm(bm_lamps, (col_x + ptx * 2.2, col_y + pty * 2.2), (ptx, pty), (prx, pry), 1.8, 0.45, 3.98, 4.03)
                add_box_in_bm(bm_pillars, (col_x - ptx * 1.8, col_y - pty * 1.8), (ptx, pty), (prx, pry), 1.6, 0.55, 0.35, 0.80)
            cur_p += 7.2

        for end_sv in [s0 + 1.2, s1 - 1.2]:
            epx, epy, etx, ety, erx, ery = sampler_main.sample(end_sv)
            bx, by = epx + erx * lat_off, epy + ery * lat_off
            add_box_in_bm(bm_canopy, (bx, by), (etx, ety), (erx, ery), 0.25, 0.88, 0.35, 3.05)
            add_box_in_bm(bm_brand, (bx, by), (etx, ety), (erx, ery), 0.28, 0.90, 2.30, 2.90)

        can_l = off_l - 0.38
        can_r = off_r + 0.38
        if not pl.get("has_tree_hole"):
            add_strip_along_sampler(bm_canopy, sampler_main, s0 - 0.5, s1 + 0.5, 4.0, can_l, can_r, 4.03, 4.26)
        else:
            ths = pl["tree_hole_s"]
            hole_half_s = 1.75
            add_strip_along_sampler(bm_canopy, sampler_main, s0 - 0.5, ths - hole_half_s, 3.0, can_l, can_r, 4.03, 4.26)
            add_strip_along_sampler(bm_canopy, sampler_main, ths + hole_half_s, s1 + 0.5, 2.0, can_l, can_r, 4.03, 4.26)
            add_strip_along_sampler(bm_canopy, sampler_main, ths - hole_half_s, ths + hole_half_s, 1.5, can_l, lat_off - 1.08, 4.03, 4.26)
            add_strip_along_sampler(bm_canopy, sampler_main, ths - hole_half_s, ths + hole_half_s, 1.5, lat_off + 1.08, can_r, 4.03, 4.26)
            tpx, tpy, ttx, tty, trx, try_ = sampler_main.sample(ths)
            hx, hy = tpx + trx * lat_off, tpy + try_ * lat_off
            add_box_in_bm(bm_pillars, (hx, hy), (ttx, tty), (trx, try_), 1.55, 1.55, 0.35, 0.60)
            tree_hole_world_pos = (hx, hy, tpx + ttx * 8.5 + trx * lat_off, tpy + tty * 8.5 + try_ * lat_off)

    new_mesh_obj("Station_Platforms", bm_plat_floor, mats["platform_floor"], col_stations)
    new_mesh_obj("Station_Yellow_Tactile", bm_plat_tactile, mats["yellow_tactile"], col_stations)
    new_mesh_obj("Station_White_Canopies", bm_canopy, mats["canopy_white"], col_stations)
    new_mesh_obj("Station_Pillars_Furniture", bm_pillars, mats["pillar_grey"], col_stations)
    new_mesh_obj("Station_Back_Glass", bm_glass, mats["glass_back"], col_stations)
    new_mesh_obj("Station_Ceiling_Lamps", bm_lamps, mats["lamp_light"], col_stations)
    new_mesh_obj("Station_Green_Signs", bm_brand, mats["lrt_green"], col_stations)

    # 4. 輕軌專用號誌燈、無共面閃爍的立體停止位置目標牌、路口懸臂道路號誌架與雙懸臂路燈
    bm_sig_pole = bmesh.new()
    bm_sig_box = bmesh.new()
    bm_sig_light = bmesh.new()
    bm_traffic_g = bmesh.new()
    bm_stop_mark = bmesh.new()
    bm_stop_white = bmesh.new()
    bm_streetlights = bmesh.new()

    signal_stations = [
        (73.2, True),
        (324.5, False),
        (529.5, False),
        (751.2, True),
    ]
    for sig_s, has_stop_sign in signal_stations:
        spx, spy, stx, sty, srx, sry = sampler_main.sample(sig_s)
        pole_x, pole_y = spx + srx * 1.92, spy + sry * 1.92
        add_box_in_bm(bm_sig_pole, (pole_x, pole_y), (stx, sty), (srx, sry), 0.16, 0.16, 0.20, 2.45)
        add_box_in_bm(bm_sig_box, (pole_x, pole_y), (stx, sty), (srx, sry), 0.24, 0.38, 2.45, 3.35)
        add_box_in_bm(bm_sig_light, (pole_x - stx * 0.135, pole_y - sty * 0.135), (stx, sty), (srx, sry), 0.03, 0.07, 2.65, 3.12)

        if has_stop_sign:
            # 修正 Z-fighting：立柱在後，藍色牌面往前偏移 -0.07m，白色中心條再往前偏移 -0.095m！
            mpx, mpy = spx - srx * 1.55, spy - sry * 1.55
            add_box_in_bm(bm_streetlights, (mpx, mpy), (stx, sty), (srx, sry), 0.07, 0.07, 0.35, 1.85)
            add_box_in_bm(bm_stop_mark, (mpx - stx * 0.06, mpy - sty * 0.06), (stx, sty), (srx, sry), 0.04, 0.36, 1.40, 1.82)
            add_box_in_bm(bm_stop_white, (mpx - stx * 0.09, mpy - sty * 0.09), (stx, sty), (srx, sry), 0.02, 0.10, 1.48, 1.74)

    # 在建工路口與鼎山街口兩側車道設置懸臂交通號誌桿 (綠燈直行)
    for cr in crossings:
        if cr["major"]:
            gpx, gpy, gtx, gty, grx, gry = sampler_main.sample(cr["s_end"] + 2.8)
            gx, gy = gpx + grx * 11.5, gpy + gry * 11.5
            add_box_in_bm(bm_streetlights, (gx, gy), (gtx, gty), (grx, gry), 0.24, 0.24, 0.0, 6.2)
            add_box_in_bm(bm_streetlights, (gx - grx * 2.8, gy - gry * 2.8), (gtx, gty), (grx, gry), 0.16, 5.6, 5.85, 6.02)
            add_box_in_bm(bm_sig_box, (gx - grx * 4.2, gy - gry * 4.2), (gtx, gty), (grx, gry), 0.25, 1.05, 5.68, 6.05)
            add_box_in_bm(bm_traffic_g, (gx - grx * 4.4 - gtx * 0.14, gy - gry * 4.4 - gty * 0.14), (gtx, gty), (grx, gry), 0.03, 0.22, 5.75, 5.97)

    cur_l = 168.0
    while cur_l < 705.0:
        if not is_in_crossing(cur_l, pad=8.0):
            lpx, lpy, ltx, lty, lrx, lry = sampler_main.sample(cur_l)
            cx_l, cy_l = lpx - lrx * 2.4, lpy - lry * 2.4
            add_box_in_bm(bm_streetlights, (cx_l, cy_l), (ltx, lty), (lrx, lry), 0.20, 0.20, 0.05, 7.6)
            add_box_in_bm(bm_streetlights, (cx_l, cy_l), (ltx, lty), (lrx, lry), 0.14, 3.8, 7.45, 7.62)
        cur_l += 34.0

    new_mesh_obj("LRT_Signal_WarnPoles", bm_sig_pole, mats["signal_warn"], col_props)
    new_mesh_obj("LRT_Signal_Boxes", bm_sig_box, mats["signal_black"], col_props)
    new_mesh_obj("LRT_Signal_WhiteGo", bm_sig_light, mats["signal_go"], col_props)
    new_mesh_obj("Road_Traffic_Green", bm_traffic_g, mats["traffic_green"], col_props)
    new_mesh_obj("LRT_Stop_Position_Signs", bm_stop_mark, mats["stop_sign_blue"], col_props)
    new_mesh_obj("LRT_Stop_Position_WhiteGlyph", bm_stop_white, mats["white_marking"], col_props)
    new_mesh_obj("Dashun_Streetlights_Poles", bm_streetlights, mats["pillar_grey"], col_props)

    # 5. 雨豆樹綠色隧道 + C27 穿頂樹洞主角雨豆樹 (採用 5 組平滑雨豆樹原型 Mesh Instancing，極速且省記憶體！)
    rng = random.Random(20261224)
    tree_protos = [
        build_rain_tree_prototype(pi, rng, mats["trunk"], mats["leaf_a"], mats["leaf_b"])
        for pi in range(5)
    ]
    tree_count = 0

    def spawn_tree(tname, x, y, z_base, scale_xy, height):
        nonlocal tree_count
        pmesh = tree_protos[tree_count % len(tree_protos)]
        obj = bpy.data.objects.new(tname, pmesh)
        obj.location = (x, y, z_base)
        obj.scale = (scale_xy, scale_xy, height / 9.2)
        obj.rotation_euler = (0.0, 0.0, rng.uniform(0.0, math.pi * 2))
        col_trees.objects.link(obj)
        tree_count += 1

    if tree_hole_world_pos is not None:
        hx, hy, hx2, hy2 = tree_hole_world_pos
        spawn_tree("C27_TreeHole_HeroRainTree", hx, hy, 0.35, 1.28, 10.2)
        spawn_tree("C27_Slope_CompanionRainTree", hx2, hy2, 0.05, 1.05, 8.8)

    s_tree = 18.0
    while s_tree < 890.0:
        in_c27_treehole_sightline = (794.0 <= s_tree <= 826.0)
        if not is_in_crossing(s_tree, pad=8.0):
            px, py, tx, ty, rx, ry = sampler_main.sample(s_tree)
            best_opp_d = min(math.hypot(px - pt[0], py - pt[1]) for pt in spec["track_opp"])
            best_opp_d = max(4.1, min(7.6, best_opp_d))

            ne_off = 3.65 if in_c27_treehole_sightline else 3.10
            tx_ne = px + rx * (ne_off + rng.uniform(-0.15, 0.15))
            ty_ne = py + ry * (ne_off + rng.uniform(-0.15, 0.15))
            spawn_tree(f"RainTree_NE_{int(s_tree)}", tx_ne, ty_ne, 0.22, rng.uniform(0.92, 1.15), rng.uniform(8.3, 10.2))

            s_sw = s_tree + rng.uniform(-2.0, 2.0)
            if not is_in_crossing(s_sw, pad=8.0):
                px2, py2, _, _, rx2, ry2 = sampler_main.sample(s_sw)
                sw_extra = 3.65 if (794.0 <= s_sw <= 826.0) else 3.10
                off_sw = -(best_opp_d + sw_extra + rng.uniform(-0.15, 0.15))
                tx_sw = px2 + rx2 * off_sw
                ty_sw = py2 + ry2 * off_sw
                spawn_tree(f"RainTree_SW_{int(s_sw)}", tx_sw, ty_sw, 0.22, rng.uniform(0.92, 1.15), rng.uniform(8.3, 10.2))

        s_tree += rng.uniform(11.8, 14.5)

    # 6. 沿線建築群 (含 1F 騎樓暗部店面、樓層陽台腰線與深色玻璃窗)
    mat_cache = {}
    def get_color_mat(rgb, rough=0.80):
        key = (round(rgb[0], 2), round(rgb[1], 2), round(rgb[2], 2), round(rough, 2))
        if key not in mat_cache:
            mat_cache[key] = make_mat(f"BldgMat_{len(mat_cache)}", rgb, roughness=rough, noise_amt=0.06, noise_scale=16.0)
        return mat_cache[key]

    bm_solar = bmesh.new()
    bm_glass_bldg = bmesh.new()
    bm_arcade_shop = bmesh.new()

    for ob in spec["osm_buildings"]:
        bm_b = bmesh.new()
        h = ob["height"]
        extrude_polygon_prism(bm_b, ob["points"], -0.05, h)
        b_mat = get_color_mat(ob["color"], rough=0.65 if ob["type"] in ("hypermarket", "showroom") else 0.80)
        new_mesh_obj(f"OSM_Bldg_{ob['id']}_{ob['name']}", bm_b, b_mat, col_bldgs)

        if ob["roof_solar"]:
            bm_hyper = bmesh.new()
            add_strip_along_sampler(bm_hyper, sampler_main, 682.0, 756.0, 12.0, -48.0, -19.2, -0.05, 15.2)
            new_mesh_obj("ProsperityPlaza_FrontVolume", bm_hyper, b_mat, col_bldgs)
            add_strip_along_sampler(bm_glass_bldg, sampler_main, 702.0, 738.0, 12.0, -19.3, -18.95, 4.2, 13.5)
            bm_red = bmesh.new()
            add_strip_along_sampler(bm_red, sampler_main, 695.0, 744.0, 12.0, -19.5, -16.8, 3.6, 4.25)
            new_mesh_obj("ProsperityPlaza_RedCanopy", bm_red, get_color_mat(ob["accent"], 0.45), col_bldgs)
            for row_off in range(-44, -22, 4):
                add_strip_along_sampler(bm_solar, sampler_main, 686.0, 752.0, 16.0, row_off - 1.4, row_off + 1.4, 15.25, 15.65)
        elif ob["type"] == "showroom":
            add_strip_along_sampler(bm_glass_bldg, sampler_main, 626.0, 656.0, 10.0, -20.5, -18.8, 0.2, 6.8)

    grouped_bms = {}
    bm_accents = {}
    bm_ledges = bmesh.new()

    for ib in spec["infill_buildings"]:
        c_key = (round(ib["color"][0], 2), round(ib["color"][1], 2), round(ib["color"][2], 2))
        if c_key not in grouped_bms:
            grouped_bms[c_key] = bmesh.new()
        bm_cur = grouped_bms[c_key]

        s0, s1 = ib["s_start"], ib["s_end"]
        s_mid = (s0 + s1) * 0.5
        w_t = max(2.0, s1 - s0)
        depth = ib["depth"]
        floors = ib["floors"]
        total_h = floors * 3.35 + 0.85
        sgn = 1.0 if ib["side"] == "NE" else -1.0
        off_front = ib["offset"]

        px, py, tx, ty, rx, ry = sampler_main.sample(s_mid)
        c1_dist = sgn * (off_front + 2.6 + (depth - 2.6) * 0.5)
        add_box_in_bm(bm_cur, (px + rx * c1_dist, py + ry * c1_dist), (tx, ty), (rx, ry), w_t - 0.14, depth - 2.6, 0.0, 3.65)
        # 1F 騎樓內店面深色玻璃門面
        shop_dist = sgn * (off_front + 2.52)
        add_box_in_bm(bm_arcade_shop, (px + rx * shop_dist, py + ry * shop_dist), (tx, ty), (rx, ry), w_t * 0.78, 0.12, 0.15, 2.85)

        for p_end in (-w_t * 0.44, w_t * 0.44):
            col_dist = sgn * (off_front + 0.35)
            add_box_in_bm(bm_cur, (px + tx * p_end + rx * col_dist, py + ty * p_end + ry * col_dist), (tx, ty), (rx, ry), 0.48, 0.55, 0.0, 3.65)

        if floors >= 2:
            c2_dist = sgn * (off_front + depth * 0.5)
            add_box_in_bm(bm_cur, (px + rx * c2_dist, py + ry * c2_dist), (tx, ty), (rx, ry), w_t - 0.10, depth, 3.65, total_h)

            win_dist = sgn * (off_front - 0.06)
            ledge_dist = sgn * (off_front - 0.18)
            for fl in range(2, min(floors + 1, 16)):
                wz0 = (fl - 1) * 3.35 + 1.15
                wz1 = wz0 + 1.35
                if wz1 < total_h - 0.6:
                    add_box_in_bm(bm_glass_bldg, (px + rx * win_dist, py + ry * win_dist), (tx, ty), (rx, ry), w_t * 0.72, 0.14, wz0, wz1)
                    add_box_in_bm(bm_ledges, (px + rx * ledge_dist, py + ry * ledge_dist), (tx, ty), (rx, ry), w_t * 0.86, 0.28, wz0 - 0.18, wz0 - 0.02)

        if ib.get("verified") and ib.get("accent"):
            ac = ib["accent"]
            ak = (round(ac[0], 2), round(ac[1], 2), round(ac[2], 2))
            if ak not in bm_accents:
                bm_accents[ak] = bmesh.new()
            ac_dist = sgn * (off_front - 0.15)
            add_box_in_bm(bm_accents[ak], (px + rx * ac_dist, py + ry * ac_dist), (tx, ty), (rx, ry), w_t * 0.92, 0.28, 3.55, 4.45)

    for idx_g, (ck, bm_g) in enumerate(grouped_bms.items()):
        new_mesh_obj(f"Corridor_Buildings_Group_{idx_g}", bm_g, get_color_mat(ck, 0.82), col_bldgs)
    for idx_a, (ak, bm_a) in enumerate(bm_accents.items()):
        new_mesh_obj(f"Verified_Building_Accents_{idx_a}", bm_a, get_color_mat(ak, 0.55), col_bldgs)

    new_mesh_obj("Building_Window_Ledges", bm_ledges, mats["curb_concrete"], col_bldgs)
    new_mesh_obj("Building_Arcade_Shopfronts", bm_arcade_shop, mats["arcade_dark"], col_bldgs)
    new_mesh_obj("Building_Windows_CurtainWalls", bm_glass_bldg, mats["bldg_glass"], col_bldgs)
    new_mesh_obj("Hypermarket_Roof_SolarPanels", bm_solar, mats["solar_panel"], col_bldgs)

    # 7. 燈光與環境
    sun_data = bpy.data.lights.new(name="Kaohsiung_Afternoon_Sun", type="SUN")
    sun_data.energy = 4.5
    sun_data.color = (1.0, 0.95, 0.87)
    sun_data.angle = math.radians(1.5)
    sun_obj = bpy.data.objects.new(name="Kaohsiung_Afternoon_Sun", object_data=sun_data)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(44.0), math.radians(14.0), math.radians(132.0))

    world = bpy.data.worlds.new("Kaohsiung_ClearSky_World")
    scene.world = world
    world.use_nodes = True
    w_bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    w_bg.inputs[0].default_value = (0.62, 0.76, 0.92, 1.0)
    w_bg.inputs[1].default_value = 0.82

    # 8. 攝影機
    cam_data = bpy.data.cameras.new(name="LRT_Cab_Camera")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(spec["route"]["camera_fov_deg"])
    cam_data.clip_start = 0.3
    cam_data.clip_end = 1000.0
    cam_obj = bpy.data.objects.new("LRT_Cab_Camera", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    def place_camera_at_s(s_pos):
        px, py, tx, ty, rx, ry = sampler_main.sample(s_pos)
        lx, ly, _, _, _, _ = sampler_main.sample(min(sampler_main.total_len, s_pos + 18.0))
        eye = Vector((px, py, spec["route"]["camera_eye_height"]))
        target = Vector((lx, ly, spec["route"]["camera_eye_height"] - 0.30))
        cam_obj.location = eye
        direction = (target - eye).normalized()
        rot_quat = direction.to_track_quat("-Z", "Y")
        cam_obj.rotation_euler = rot_quat.to_euler()

    place_camera_at_s(spec["route"]["start_s"])

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "use_raytracing"):
            scene.eevee.use_raytracing = False
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 16

    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    print(f"Saved refined Blender scene: {BLEND_PATH} (trees={tree_count}, build_time={time.time()-t0:.2f}s)")

    # 9. 輸出起點、中間、終點三張確認圖 (再加一張近看 C27 樹洞特寫檢核)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100

    preview_shots = [
        ("01_start_C28_Kaohsiung_Industrial_High_School", 68.0),
        ("02_mid_Dashun_RainTree_Green_Tunnel", 435.0),
        ("03_end_C27_Wanzihnei_StopLine_TreeHole_Ahead", 748.5),
        ("04_bonus_C27_TreeHole_CloseCheck", 808.0),
    ]
    for label, sv in preview_shots:
        t_r = time.time()
        place_camera_at_s(sv)
        out_img = PREVIEW_DIR / f"{label}.png"
        scene.render.filepath = str(out_img)
        bpy.ops.render.render(write_still=True)
        print(f"Rendered preview {label} (s={sv}m) in {time.time()-t_r:.2f}s -> {out_img}")

    # 10. 實測關閉 raytracing (保留太陽陰影與 16 samples) 連續渲染 5 張 1152x648 的真實單張秒數
    scene.render.resolution_x = 1152
    scene.render.resolution_y = 648
    bench_times = []
    for bi, sv in enumerate([100.0, 250.0, 400.0, 550.0, 700.0]):
        tb = time.time()
        place_camera_at_s(sv)
        scene.render.filepath = str(PREVIEW_DIR / f"_bench_fast_{bi}.png")
        bpy.ops.render.render(write_still=True)
        bench_times.append(time.time() - tb)
    avg_sec = sum(bench_times) / len(bench_times)
    print(f"BENCHMARK_FAST_AVG_SEC: {avg_sec:.3f} (samples: {[round(x,3) for x in bench_times]})")


if __name__ == "__main__":
    main()
