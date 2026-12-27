# -*- coding: utf-8 -*-
"""
高雄輕軌第二代主力車型：Alstom Citadis X05 (305 型) 五節低地板編組 Blender 5.3 建模腳本
- 真實尺寸：全長 33.4 m / 寬 2.65 m / 車頂高 3.60 m（1 unit = 1 meter）
- 編組：M1 (7.4m) - SC1 (5.6m) - NP (5.8m) - SC2 (5.6m) - M2 (7.4m) + 4 組風琴風擋 (各 0.4m)
- 座標系：Blender +Y 為車頭前進方向（glTF export_yup=True 後在 Three.js 為 -Z 朝前、+Y 朝上）
- 特色細節：
  * 流線斜角導圓車頭 + 招牌亮黑微笑面罩 + 弧形前擋風玻璃
  * LED 鷹眼頭燈 / 白色日行燈條 / 紅尾燈 / 橘黃目的地顯示幕
  * 單臂雨刷、左右後視鏡臂、防捲入排障器、連結器蓋板
  * 每側 4 組雙扇滑塞式車門（門縫凹槽、珍珠綠腰帶、開門按鈕標示）、大面積黑框全景側窗
  * 依真車僅於 M1 / NP / M2 下方設置轉向架輪組（SC1 / SC2 為無轉向架懸掛車廂）
  * 車頂 Ecopack 超級電容機箱、散熱格柵與獨立可動子物件 PantographArm（進站可升起快充）
"""

import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_color, roughness=0.35, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emission
    return mat


def create_mesh_obj(name, bm, mat, parent=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj


def add_beveled_box(bm, center, size, bevel_width=0.06, segments=2):
    sx, sy, sz = size
    cx, cy, cz = center
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel_width > 0:
        verts = ret["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel_width,
            segments=segments,
            affect='EDGES',
            clamp_overlap=True,
        )
    return ret["verts"]


def add_cylinder(bm, center, radius, depth, segments=14, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    mat = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_z, 4, 'Z')
        @ Matrix.Rotation(rot_y, 4, 'Y')
        @ Matrix.Rotation(rot_x, 4, 'X')
    )
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=depth,
        matrix=mat,
    )


def build_cab_body_bm(y_inner, y_nose, is_front=True):
    """以 bmesh 剖面放樣建立流線斜角前傾車頭 (M1 / M2) 珍珠白主體"""
    bm = bmesh.new()
    sign = 1.0 if is_front else -1.0
    length = abs(y_nose - y_inner)

    # 沿車身方向 5 個斷面：從平直車廂接縫漸縮並前傾至流線鼻頭
    stations = [
        (0.00, 1.325, 0.36, 3.30, 0.00),
        (0.55, 1.325, 0.36, 3.30, 0.00),
        (0.76, 1.29,  0.34, 3.24, -0.04),
        (0.92, 1.18,  0.32, 3.04, -0.14),
        (1.00, 0.98,  0.34, 2.74, -0.26),
    ]

    rings = []
    for t, hw, z_bot, z_top, top_pullback in stations:
        y = y_inner + sign * (t * length)
        y_top = y + sign * top_pullback
        # 8 點圓潤倒角斷面（底部微收、頂部導圓）
        pts = [
            (-hw * 0.94, y,     z_bot),
            ( hw * 0.94, y,     z_bot),
            ( hw,        y,     z_bot + 0.28),
            ( hw,        y,     z_top - 0.34),
            ( hw * 0.88, y_top, z_top - 0.04),
            ( hw * 0.45, y_top, z_top + 0.04),
            (-hw * 0.45, y_top, z_top + 0.04),
            (-hw * 0.88, y_top, z_top - 0.04),
            (-hw,        y,     z_top - 0.34),
            (-hw,        y,     z_bot + 0.28),
        ]
        rings.append([bm.verts.new(p) for p in pts])

    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            if is_front:
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            else:
                bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    # 封口兩端
    if is_front:
        bm.faces.new(tuple(reversed(rings[0])))
        bm.faces.new(tuple(rings[-1]))
    else:
        bm.faces.new(tuple(rings[0]))
        bm.faces.new(tuple(reversed(rings[-1])))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_mid_section_bm(y_center, length):
    """建立中間車廂 (SC1 / NP / SC2) 帶柔和車頂倒角的車體剖面"""
    bm = bmesh.new()
    hw = 1.325
    z_bot = 0.36
    z_top = 3.30
    hl = length * 0.5
    pts_2d = [
        (-hw * 0.94, z_bot),
        ( hw * 0.94, z_bot),
        ( hw,        z_bot + 0.28),
        ( hw,        z_top - 0.34),
        ( hw * 0.88, z_top - 0.04),
        ( hw * 0.45, z_top + 0.04),
        (-hw * 0.45, z_top + 0.04),
        (-hw * 0.88, z_top - 0.04),
        (-hw,        z_top - 0.34),
        (-hw,        z_bot + 0.28),
    ]
    r0 = [bm.verts.new((x, y_center - hl, z)) for x, z in pts_2d]
    r1 = [bm.verts.new((x, y_center + hl, z)) for x, z in pts_2d]
    n = len(pts_2d)
    for j in range(n):
        jn = (j + 1) % n
        bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(tuple(reversed(r0)))
    bm.faces.new(tuple(r1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_citadis305():
    clear_scene()

    root = bpy.data.objects.new("Citadis305_Root", None)
    bpy.context.collection.objects.link(root)

    # PBR 材質定義（真實高雄輕軌珍珠白 + 珍珠綠 + 亮黑科技面罩 + 高反光深玻璃）
    mat_white = make_pbr_mat("Mat_PearlWhite", (0.93, 0.95, 0.94, 1.0), roughness=0.28, metallic=0.10)
    mat_green = make_pbr_mat("Mat_KaohsiungGreen", (0.09, 0.56, 0.30, 1.0), roughness=0.30, metallic=0.14)
    mat_black_gloss = make_pbr_mat("Mat_MaskBlack", (0.035, 0.042, 0.048, 1.0), roughness=0.16, metallic=0.35)
    mat_glass = make_pbr_mat("Mat_TintGlass", (0.05, 0.11, 0.15, 1.0), roughness=0.06, metallic=0.55)
    mat_bellows = make_pbr_mat("Mat_Bellows", (0.11, 0.12, 0.13, 1.0), roughness=0.88, metallic=0.05)
    mat_dark_metal = make_pbr_mat("Mat_BogieMetal", (0.14, 0.16, 0.18, 1.0), roughness=0.62, metallic=0.72)
    mat_panto = make_pbr_mat("Mat_PantographMetal", (0.68, 0.72, 0.75, 1.0), roughness=0.32, metallic=0.85)
    mat_roof_box = make_pbr_mat("Mat_RoofShroud", (0.85, 0.88, 0.87, 1.0), roughness=0.38, metallic=0.12)
    mat_headlight = make_pbr_mat("Mat_Headlight", (1.0, 0.97, 0.86, 1.0), roughness=0.1, emission=(1.0, 0.95, 0.78, 1.0), emission_strength=3.2)
    mat_drl = make_pbr_mat("Mat_DRL", (0.92, 0.98, 1.0, 1.0), roughness=0.1, emission=(0.88, 0.96, 1.0, 1.0), emission_strength=2.2)
    mat_taillight = make_pbr_mat("Mat_Taillight", (0.95, 0.12, 0.10, 1.0), roughness=0.15, emission=(1.0, 0.12, 0.08, 1.0), emission_strength=2.8)
    mat_dest_led = make_pbr_mat("Mat_DestLED", (1.0, 0.62, 0.08, 1.0), roughness=0.2, emission=(1.0, 0.60, 0.06, 1.0), emission_strength=2.4)
    mat_door_btn = make_pbr_mat("Mat_DoorButton", (0.96, 0.76, 0.15, 1.0), roughness=0.3, emission=(0.96, 0.76, 0.15, 1.0), emission_strength=0.6)

    # 5 節編組座標：總長 = 7.4 + 0.4 + 5.6 + 0.4 + 5.8 + 0.4 + 5.6 + 0.4 + 7.4 = 33.4m
    # 中心 0.0，前端 y=+16.7，後端 y=-16.7
    sections = [
        ("M2_Rear", -16.7, -9.3,  "cab_rear"),
        ("SC2",      -8.9, -3.3,  "mid"),
        ("NP_Mid",   -2.9,  2.9,  "mid_np"),
        ("SC1",       3.3,  8.9,  "mid"),
        ("M1_Front",  9.3, 16.7,  "cab_front"),
    ]
    bellow_centers = [-9.1, -3.1, 3.1, 9.1]

    bm_green = bmesh.new()
    bm_black = bmesh.new()
    bm_glass = bmesh.new()
    bm_bellows = bmesh.new()
    bm_bogie = bmesh.new()
    bm_roof = bmesh.new()
    bm_head = bmesh.new()
    bm_drl = bmesh.new()
    bm_tail = bmesh.new()
    bm_dest = bmesh.new()
    bm_btn = bmesh.new()

    # 1. 建立 5 節車體主殼 + 塗裝色帶 + 全景側窗
    for name, y0, y1, kind in sections:
        yc = (y0 + y1) * 0.5
        length = y1 - y0
        if kind == "cab_front":
            bm_body = build_cab_body_bm(y0, y1, is_front=True)
            create_mesh_obj(f"Body_{name}", bm_body, mat_white, root, smooth=True)
        elif kind == "cab_rear":
            bm_body = build_cab_body_bm(y1, y0, is_front=False)
            create_mesh_obj(f"Body_{name}", bm_body, mat_white, root, smooth=True)
        else:
            bm_body = build_mid_section_bm(yc, length)
            create_mesh_obj(f"Body_{name}", bm_body, mat_white, root, smooth=True)

        # 左右側珍珠綠下裙塗裝與車頂流線綠帶
        side_len = length - (2.1 if "cab" in kind else 0.1)
        side_yc = yc + (-0.95 if kind == "cab_front" else (0.95 if kind == "cab_rear" else 0.0))
        for sx in (-1.0, 1.0):
            # 珍珠綠裙板
            add_beveled_box(bm_green, (sx * 1.315, side_yc, 0.62), (0.07, side_len, 0.48), 0.015, 1)
            # 珍珠綠上腰線飾條
            add_beveled_box(bm_green, (sx * 1.24, side_yc, 3.12), (0.14, side_len, 0.24), 0.03, 1)
            # 黑框全景車窗帶
            add_beveled_box(bm_black, (sx * 1.30, side_yc, 1.94), (0.06, side_len - 0.16, 1.44), 0.02, 1)
            add_beveled_box(bm_glass, (sx * 1.325, side_yc, 1.94), (0.04, side_len - 0.42, 1.22), 0.01, 1)

        # 依真車設定：每節 SC1 / SC2（各 2 組，全車每側 4 組）雙扇滑塞式車門細節
        if kind == "mid":
            for dy in (-1.35, 1.35):
                for sx in (-1.0, 1.0):
                    # 車門外框細條
                    add_beveled_box(bm_black, (sx * 1.335, yc + dy, 1.68), (0.03, 1.42, 2.28), 0.01, 1)
                    # 門板珍珠綠直條（模擬雙扇滑門）
                    add_beveled_box(bm_green, (sx * 1.345, yc + dy, 0.96), (0.03, 1.32, 0.68), 0.01, 1)
                    # 雙扇玻璃門窗
                    add_beveled_box(bm_glass, (sx * 1.35, yc + dy - 0.34, 1.98), (0.03, 0.56, 1.26), 0.01, 1)
                    add_beveled_box(bm_glass, (sx * 1.35, yc + dy + 0.34, 1.98), (0.03, 0.56, 1.26), 0.01, 1)
                    # 乘客自主開門黃色按鈕
                    add_beveled_box(bm_btn, (sx * 1.365, yc + dy, 1.32), (0.02, 0.14, 0.14), 0.005, 1)

        # 車頂側邊流線導流板 + 空調設備罩
        add_beveled_box(bm_roof, (0.0, side_yc, 3.40), (2.06, side_len - 0.25, 0.22), 0.05, 2)
        if kind == "mid_np":
            # NP 中央車廂：Ecopack 超級電容儲能箱 & 散熱格柵
            add_beveled_box(bm_roof, (0.0, yc - 1.15, 3.56), (1.88, 2.15, 0.34), 0.05, 2)
            add_beveled_box(bm_black, (0.0, yc - 1.15, 3.74), (1.42, 1.45, 0.06), 0.01, 1)
        elif "cab" in kind:
            ac_y = yc + (-1.05 if kind == "cab_front" else 1.05)
            add_beveled_box(bm_roof, (0.0, ac_y, 3.54), (1.76, 2.6, 0.28), 0.05, 2)
            add_beveled_box(bm_black, (0.0, ac_y, 3.69), (1.28, 1.95, 0.05), 0.01, 1)

    # 2. 兩端流線車頭精密細節（Citadis 305 招牌黑微笑面罩 / 擋風玻璃 / LED 頭尾燈 / 目的幕 / 雨刷 / 後視鏡 / 排障器）
    for is_front in (True, False):
        sgn = 1.0 if is_front else -1.0
        # 黑色科技感微笑面罩
        add_beveled_box(bm_black, (0.0, sgn * 16.48, 1.72), (2.12, 0.56, 2.12), 0.14, 2)
        # 大面積前傾擋風玻璃
        add_beveled_box(bm_glass, (0.0, sgn * 16.58, 1.98), (1.88, 0.42, 1.24), 0.08, 2)
        # 車頭頂部 LED 橘黃點陣目的地顯示幕
        add_beveled_box(bm_dest, (0.0, sgn * 16.50, 2.74), (1.26, 0.14, 0.18), 0.02, 1)
        # 底部流線黑色防捲入排障器 + 連結器蓋板
        add_beveled_box(bm_black, (0.0, sgn * 16.56, 0.44), (2.06, 0.52, 0.36), 0.08, 2)
        add_beveled_box(bm_green, (0.0, sgn * 16.72, 0.72), (1.76, 0.28, 0.34), 0.06, 2)
        # 雙側鷹眼頭燈 / 日行燈 / 尾燈
        for sx in (-1.0, 1.0):
            if is_front:
                add_beveled_box(bm_head, (sx * 0.74, sgn * 16.74, 0.96), (0.34, 0.14, 0.18), 0.02, 1)
                add_beveled_box(bm_drl,  (sx * 0.86, sgn * 16.66, 1.24), (0.14, 0.12, 0.36), 0.02, 1)
            else:
                add_beveled_box(bm_tail, (sx * 0.74, sgn * 16.74, 0.96), (0.36, 0.14, 0.16), 0.02, 1)
            # 左右後照鏡支架與鏡面
            add_beveled_box(bm_black, (sx * 1.44, sgn * 15.85, 2.18), (0.28, 0.07, 0.07), 0.01, 1)
            add_beveled_box(bm_black, (sx * 1.56, sgn * 15.82, 2.02), (0.12, 0.16, 0.36), 0.02, 1)
        # 單臂前雨刷
        add_beveled_box(bm_black, (0.12, sgn * 16.79, 1.66), (0.04, 0.05, 0.95), 0.008, 1)

    # 3. 4 組折疊式風琴關節風擋
    for by in bellow_centers:
        for i in range(4):
            off = -0.15 + i * 0.10
            sz = 2.34 if i % 2 == 0 else 2.26
            sy = 2.48 if i % 2 == 0 else 2.36
            add_beveled_box(bm_bellows, (0.0, by + off, 1.72), (sy, 0.09, sz), 0.015, 1)

    # 4. 轉向架與鋼輪組（依真實 Citadis 305 僅設於 M1 / NP / M2 下方）
    for bogie_y in (-12.5, 0.0, 12.5):
        add_beveled_box(bm_bogie, (0.0, bogie_y, 0.34), (1.82, 2.35, 0.28), 0.03, 1)
        for wy in (-0.85, 0.85):
            # 輪軸
            add_cylinder(bm_bogie, (0.0, bogie_y + wy, 0.31), 0.07, 1.66, 10, rot_y=math.pi / 2)
            # 左右鋼輪（標準軌距 1.435m -> 半軌距 0.7175m）
            for sx in (-0.7175, 0.7175):
                add_cylinder(bm_bogie, (sx, bogie_y + wy, 0.31), 0.31, 0.13, 16, rot_y=math.pi / 2)

    create_mesh_obj("Livery_Green", bm_green, mat_green, root, smooth=True)
    create_mesh_obj("Mask_And_Frames", bm_black, mat_black_gloss, root, smooth=True)
    create_mesh_obj("Windows_Glass", bm_glass, mat_glass, root, smooth=True)
    create_mesh_obj("Articulation_Bellows", bm_bellows, mat_bellows, root, smooth=False)
    create_mesh_obj("Bogies_Wheels", bm_bogie, mat_dark_metal, root, smooth=True)
    create_mesh_obj("Roof_Ecopack_AC", bm_roof, mat_roof_box, root, smooth=True)
    create_mesh_obj("Headlights", bm_head, mat_headlight, root, smooth=False)
    create_mesh_obj("DRL_Lights", bm_drl, mat_drl, root, smooth=False)
    create_mesh_obj("Taillights", bm_tail, mat_taillight, root, smooth=False)
    create_mesh_obj("Dest_LED", bm_dest, mat_dest_led, root, smooth=False)
    create_mesh_obj("Door_Buttons", bm_btn, mat_door_btn, root, smooth=False)

    # 5. NP 中央車廂上方可動「單臂快充集電弓」(獨立子物件 PantographArm)
    panto_base = bpy.data.objects.new("PantographBase", None)
    panto_base.location = (0.0, 1.35, 3.54)
    bpy.context.collection.objects.link(panto_base)
    panto_base.parent = root

    bm_pb = bmesh.new()
    for sx in (-0.52, 0.52):
        add_cylinder(bm_pb, (sx, -0.35, 0.08), 0.08, 0.18, 10)
        add_cylinder(bm_pb, (sx,  0.35, 0.08), 0.08, 0.18, 10)
    add_beveled_box(bm_pb, (0.0, 0.0, 0.18), (1.16, 0.85, 0.08), 0.015, 1)
    create_mesh_obj("Pantograph_Insulators", bm_pb, mat_dark_metal, panto_base, smooth=True)

    # 集電弓可動臂（原點位於轉軸處，Three.js 可即時平緩升起充電！）
    panto_arm = bpy.data.objects.new("PantographArm", None)
    panto_arm.location = (0.0, -0.25, 0.22)
    bpy.context.collection.objects.link(panto_arm)
    panto_arm.parent = panto_base

    bm_pa = bmesh.new()
    # 下臂
    add_beveled_box(bm_pa, (0.0, 0.55, 0.18), (0.14, 1.25, 0.08), 0.015, 1)
    # 肘關節
    add_cylinder(bm_pa, (0.0, 1.15, 0.22), 0.07, 0.42, 10, rot_y=math.pi / 2)
    # 上臂雙叉
    for sx in (-0.18, 0.18):
        add_beveled_box(bm_pa, (sx, 0.52, 0.34), (0.05, 1.32, 0.05), 0.01, 1)
    # 頂部碳刷集電滑板弓頭
    add_beveled_box(bm_pa, (0.0, -0.05, 0.42), (1.58, 0.22, 0.06), 0.015, 1)
    add_beveled_box(bm_pa, (0.0, -0.05, 0.47), (1.36, 0.08, 0.05), 0.01, 1)
    create_mesh_obj("Pantograph_Frame", bm_pa, mat_panto, panto_arm, smooth=True)

    # 儲存 .blend 專案與匯出輕量 .glb
    out_blend = os.path.abspath(r"d:\00 AI folder\高雄輕軌\blender\citadis305_kaohsiung.blend")
    out_glb = os.path.abspath(r"d:\00 AI folder\高雄輕軌\web\models\citadis305.glb")
    os.makedirs(os.path.dirname(out_blend), exist_ok=True)
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
    )
    size_kb = os.path.getsize(out_glb) / 1024
    print(f"CITADIS305_EXPORT_OK: {out_glb} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    build_citadis305()
