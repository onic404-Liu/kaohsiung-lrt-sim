"""
Blender 5.3 批次產製「高雄輕軌 v8 極限畫質」5 套輕量高精細 PBR .glb 資產庫
匯出至 d:/00 AI folder/高雄輕軌/web/models/：
  1. kaohsiung_vehicles.glb   (Veh_Taxi, Veh_Sedan, Veh_Truck, Veh_Scooter)
  2. kaohsiung_foliage.glb    (Tree_Subtropical, Tree_RoyalPalm, Shrub_Planter)
  3. kaohsiung_buildings.glb  (Bld_ArcadeMid, Bld_BalconyRes, Bld_GlassTower, Bld_BrickWarehouse)
  4. kaohsiung_passengers.glb (Pax_Casual, Pax_Commuter, Pax_Student)
  5. citadis_cockpit.glb      (3D A柱/儀表台/CabWiper，掛載於 camera 原點朝 -Z)

Blender 座標：Z-up、+Y 為前方（glTF 匯出時自動轉為 Three.js Y-up、-Z 為前方）。
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

OUT_DIR = r"d:\00 AI folder\高雄輕軌\web\models"
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0, alpha=1.0, coat=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
    return mat


def add_box(name, size, loc, mat, parent=None, bevel=0.0, segments=2, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth() if bevel > 0 else bpy.ops.object.shade_flat()
    if parent:
        obj.parent = parent
    return obj


def add_cyl(name, radius, depth, loc, mat, parent=None, vertices=12, rot=(0, 0, 0), radius2=None):
    if radius2 is not None:
        bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=radius2, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        obj.parent = parent
    return obj


def add_ico(name, radius, loc, mat, parent=None, subdiv=1, scale=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_flat()
    if parent:
        obj.parent = parent
    return obj


def make_empty(name, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    bpy.context.collection.objects.link(e)
    return e


def join_children_as_mesh(empty_parent, target_name=None):
    """將父 Empty 底下所有子 Mesh 合併為單一多材質 Mesh（原點位於父 Empty 位置），讓 Three.js 單次 Draw Call 或 InstancedMesh 繪製！"""
    children = [obj for obj in list(empty_parent.children) if obj.type == "MESH"]
    if not children:
        return empty_parent
    origin = empty_parent.location.copy()
    name = target_name or empty_parent.name

    bpy.ops.object.select_all(action="DESELECT")
    for ch in children:
        ch.parent = None
        ch.location = ch.location + origin
        ch.select_set(True)
    bpy.context.view_layer.objects.active = children[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    # 先刪除舊 Empty 節點，避免 Blender 因同名而把合併後的 Mesh 自動改名成 .001！
    bpy.data.objects.remove(empty_parent, do_unlink=True)

    joined.name = name
    # 將 Mesh 原點精準對齊原 Empty 位置（底部 y=0）
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return joined


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(path) / 1024
    print(f"[EXPORT] {filename}: {size_kb:.1f} KB")


# =====================================================================
# 1. kaohsiung_vehicles.glb (計程車 / 轎車 / 藍色小貨車 / 台灣機車)
# =====================================================================
def build_vehicles():
    reset_scene()
    mat_taxi = make_mat("TaxiYellow", (0.95, 0.72, 0.04), roughness=0.22, metallic=0.18, coat=0.9)
    mat_paint = make_mat("PaintBody", (0.85, 0.87, 0.90), roughness=0.20, metallic=0.35, coat=0.95)
    mat_truck = make_mat("TruckBlue", (0.10, 0.36, 0.68), roughness=0.30, metallic=0.22, coat=0.75)
    mat_glass = make_mat("AutoGlass", (0.06, 0.11, 0.16), roughness=0.06, metallic=0.82, coat=1.0)
    mat_tire = make_mat("TireRubber", (0.08, 0.08, 0.09), roughness=0.88)
    mat_rim = make_mat("AlloyRim", (0.76, 0.79, 0.83), roughness=0.25, metallic=0.85)
    mat_trim = make_mat("DarkTrim", (0.12, 0.13, 0.15), roughness=0.65)
    mat_head = make_mat("HeadLight", (1.0, 0.96, 0.82), roughness=0.1, emission=(1.0, 0.95, 0.78), emission_strength=3.0)
    mat_tail = make_mat("TailLight", (0.95, 0.08, 0.06), roughness=0.15, emission=(1.0, 0.1, 0.06), emission_strength=2.2)
    mat_sign = make_mat("TaxiSign", (1.0, 0.93, 0.65), roughness=0.2, emission=(1.0, 0.9, 0.55), emission_strength=1.8)
    mat_rider = make_mat("RiderJacket", (0.16, 0.25, 0.34), roughness=0.72)
    mat_helmet = make_mat("RiderHelmet", (0.90, 0.92, 0.94), roughness=0.22, coat=0.8)

    def add_wheel(parent, x, y, r=0.33, w=0.24):
        add_cyl(f"Tire", r, w, (x, y, r), mat_tire, parent, vertices=14, rot=(0, math.pi / 2, 0))
        add_cyl(f"Rim", r * 0.58, w + 0.02, (x, y, r), mat_rim, parent, vertices=10, rot=(0, math.pi / 2, 0))

    # --- Veh_Taxi (4.45m, 朝 +Y) ---
    taxi = make_empty("Veh_Taxi")
    add_box("TaxiChassis", (1.84, 4.45, 0.58), (0, 0, 0.56), mat_taxi, taxi, bevel=0.10, segments=2)
    add_box("TaxiBumperF", (1.82, 0.22, 0.22), (0, 2.18, 0.34), mat_trim, taxi, bevel=0.05)
    add_box("TaxiBumperR", (1.82, 0.22, 0.22), (0, -2.18, 0.34), mat_trim, taxi, bevel=0.05)
    add_box("TaxiCabin", (1.58, 2.28, 0.58), (0, -0.10, 1.12), mat_taxi, taxi, bevel=0.12, segments=2)
    add_box("TaxiWin", (1.62, 2.02, 0.44), (0, -0.10, 1.14), mat_glass, taxi, bevel=0.04)
    add_box("TaxiRoofSign", (0.52, 0.26, 0.18), (0, 0.05, 1.50), mat_sign, taxi, bevel=0.03)
    for sx in (-0.64, 0.64):
        add_box("TaxiHL", (0.34, 0.08, 0.15), (sx, 2.21, 0.66), mat_head, taxi, bevel=0.02)
        add_box("TaxiTL", (0.38, 0.08, 0.14), (sx, -2.21, 0.68), mat_tail, taxi, bevel=0.02)
    for wx in (-0.88, 0.88):
        for wy in (1.36, -1.36):
            add_wheel(taxi, wx, wy, 0.33, 0.24)

    # --- Veh_Sedan (4.40m, 可換色 PaintBody) ---
    sedan = make_empty("Veh_Sedan", loc=(4.5, 0, 0))
    add_box("SedanChassis", (1.82, 4.38, 0.56), (0, 0, 0.54), mat_paint, sedan, bevel=0.11, segments=2)
    add_box("SedanCabin", (1.56, 2.20, 0.54), (0, -0.16, 1.06), mat_paint, sedan, bevel=0.13, segments=2)
    add_box("SedanWin", (1.60, 1.94, 0.40), (0, -0.16, 1.08), mat_glass, sedan, bevel=0.04)
    add_box("SedanBumper", (1.80, 4.44, 0.16), (0, 0, 0.30), mat_trim, sedan, bevel=0.04)
    for sx in (-0.62, 0.62):
        add_box("SedanHL", (0.34, 0.08, 0.14), (sx, 2.18, 0.62), mat_head, sedan, bevel=0.02)
        add_box("SedanTL", (0.38, 0.08, 0.13), (sx, -2.18, 0.66), mat_tail, sedan, bevel=0.02)
    for wx in (-0.86, 0.86):
        for wy in (1.34, -1.34):
            add_wheel(sedan, wx, wy, 0.32, 0.23)

    # --- Veh_Truck (4.15m 藍色小貨車發財車) ---
    truck = make_empty("Veh_Truck", loc=(9.0, 0, 0))
    add_box("TruckFrame", (1.66, 4.05, 0.26), (0, 0.0, 0.46), mat_trim, truck, bevel=0.03)
    add_box("TruckCab", (1.76, 1.48, 1.38), (0, 1.24, 1.22), mat_truck, truck, bevel=0.09, segments=2)
    add_box("TruckWinF", (1.64, 0.10, 0.60), (0, 1.96, 1.42), mat_glass, truck, bevel=0.02)
    add_box("TruckWinS", (1.80, 0.92, 0.52), (0, 1.28, 1.42), mat_glass, truck, bevel=0.02)
    add_box("TruckBed", (1.80, 2.58, 0.48), (0, -0.78, 0.82), mat_truck, truck, bevel=0.03)
    for sx in (-0.62, 0.62):
        add_box("TruckHL", (0.30, 0.08, 0.16), (sx, 1.98, 0.72), mat_head, truck, bevel=0.02)
        add_box("TruckTL", (0.30, 0.08, 0.14), (sx, -2.07, 0.62), mat_tail, truck, bevel=0.02)
    for wx in (-0.82, 0.82):
        for wy in (1.26, -1.24):
            add_wheel(truck, wx, wy, 0.32, 0.22)

    # --- Veh_Scooter (1.75m 台灣機車 + 騎士) ---
    sc = make_empty("Veh_Scooter", loc=(13.5, 0, 0))
    add_box("ScBody", (0.52, 1.48, 0.46), (0, -0.04, 0.54), mat_paint, sc, bevel=0.08, segments=2)
    add_box("ScShield", (0.56, 0.28, 0.56), (0, 0.54, 0.84), mat_paint, sc, bevel=0.07)
    add_box("ScSeat", (0.38, 0.76, 0.14), (0, -0.22, 0.78), mat_trim, sc, bevel=0.04)
    add_cyl("ScHandle", 0.035, 0.70, (0, 0.44, 1.06), mat_trim, sc, vertices=8, rot=(0, math.pi / 2, 0))
    add_box("ScHL", (0.20, 0.07, 0.11), (0, 0.69, 0.96), mat_head, sc, bevel=0.02)
    add_box("ScTL", (0.18, 0.07, 0.10), (0, -0.78, 0.68), mat_tail, sc, bevel=0.02)
    for wy in (0.56, -0.54):
        add_cyl("ScWheel", 0.24, 0.13, (0, wy, 0.24), mat_tire, sc, vertices=12, rot=(0, math.pi / 2, 0))
    # 騎士
    add_box("RiderTorso", (0.40, 0.26, 0.56), (0, -0.10, 1.12), mat_rider, sc, bevel=0.06)
    add_ico("RiderHelmet", 0.165, (0, -0.04, 1.56), mat_helmet, sc, subdiv=2)

    join_children_as_mesh(taxi, "Veh_Taxi")
    join_children_as_mesh(sedan, "Veh_Sedan")
    join_children_as_mesh(truck, "Veh_Truck")
    join_children_as_mesh(sc, "Veh_Scooter")
    export_glb("kaohsiung_vehicles.glb")


# =====================================================================
# 2. kaohsiung_foliage.glb (亞熱帶行道樹 / 大王椰子樹 / 軌道旁灌木綠籬)
# =====================================================================
def build_foliage():
    reset_scene()
    mat_bark = make_mat("BarkBrown", (0.32, 0.24, 0.17), roughness=0.92)
    mat_palm_bark = make_mat("PalmBark", (0.58, 0.55, 0.49), roughness=0.88)
    mat_shaft = make_mat("PalmShaft", (0.28, 0.50, 0.20), roughness=0.72)
    mat_leaf1 = make_mat("LeafDark", (0.18, 0.36, 0.14), roughness=0.78)
    mat_leaf2 = make_mat("LeafMid", (0.26, 0.48, 0.18), roughness=0.74)
    mat_leaf3 = make_mat("LeafLight", (0.36, 0.58, 0.22), roughness=0.70)

    # --- Tree_Subtropical (多枝立體風格化樹冠) ---
    tree = make_empty("Tree_Subtropical")
    add_cyl("TrunkMain", 0.26, 3.6, (0, 0, 1.8), mat_bark, tree, vertices=8, radius2=0.16)
    branch_specs = [
        ((0.45, 0.25, 3.4), (0.35, -0.45, 0), 1.8),
        ((-0.50, -0.20, 3.3), (-0.30, 0.52, 0), 1.7),
        ((0.10, -0.55, 3.6), (-0.52, -0.15, 0), 1.6),
        ((-0.15, 0.50, 3.7), (0.48, 0.22, 0), 1.5),
    ]
    for loc, rot, length in branch_specs:
        add_cyl("Branch", 0.10, length, loc, mat_bark, tree, vertices=6, rot=rot, radius2=0.05)

    clusters = [
        ((0.0, 0.0, 4.9), 1.65, (1.15, 1.08, 0.78), mat_leaf1),
        ((1.15, 0.65, 4.4), 1.25, (1.10, 0.95, 0.76), mat_leaf2),
        ((-1.20, -0.45, 4.2), 1.30, (1.05, 1.08, 0.78), mat_leaf1),
        ((0.35, -1.15, 4.5), 1.15, (1.08, 0.92, 0.74), mat_leaf2),
        ((-0.35, 1.12, 4.7), 1.18, (1.02, 1.02, 0.72), mat_leaf3),
        ((0.55, 0.25, 5.7), 1.12, (1.12, 0.96, 0.68), mat_leaf3),
        ((-0.62, -0.15, 5.5), 1.05, (1.04, 1.08, 0.70), mat_leaf2),
    ]
    for loc, r, sc, m in clusters:
        add_ico("LeafCluster", r, loc, m, tree, subdiv=1, scale=sc)

    # --- Tree_RoyalPalm (時代大道大王椰子樹) ---
    palm = make_empty("Tree_RoyalPalm", loc=(8.0, 0, 0))
    add_cyl("PalmLower", 0.34, 4.0, (0, 0, 2.0), mat_palm_bark, palm, vertices=10, radius2=0.38)
    add_cyl("PalmUpper", 0.38, 4.2, (0, 0, 6.1), mat_palm_bark, palm, vertices=10, radius2=0.22)
    add_cyl("PalmShaft", 0.24, 2.0, (0, 0, 9.1), mat_shaft, palm, vertices=10, radius2=0.20)
    for i in range(11):
        ang = (i / 11.0) * math.pi * 2
        droop = 1.18 if i % 2 == 0 else 1.48
        fx = math.cos(ang) * 1.95
        fy = math.sin(ang) * 1.95
        fz = 10.05 - (0.35 if i % 2 == 1 else 0.0)
        add_box(
            f"Frond_{i}",
            (3.9, 0.68, 0.08),
            (fx, fy, fz),
            mat_leaf2 if i % 2 == 0 else mat_leaf3,
            palm,
            rot=(0.0, droop - math.pi / 2, ang),
        )

    # --- Shrub_Planter (軌道緣石旁低矮灌木綠籬，長約 4.2m) ---
    shrub = make_empty("Shrub_Planter", loc=(16.0, 0, 0))
    spots = [
        (0.0, -1.4, 0.42, 0.56, mat_leaf1),
        (0.12, -0.6, 0.50, 0.62, mat_leaf2),
        (-0.08, 0.2, 0.46, 0.58, mat_leaf3),
        (0.08, 1.0, 0.52, 0.60, mat_leaf1),
        (-0.06, 1.7, 0.40, 0.52, mat_leaf2),
    ]
    for sx, sy, sz, r, m in spots:
        add_ico("ShrubClump", r, (sx, sy, sz), m, shrub, subdiv=1, scale=(0.95, 1.25, 0.78))

    join_children_as_mesh(tree, "Tree_Subtropical")
    join_children_as_mesh(palm, "Tree_RoyalPalm")
    join_children_as_mesh(shrub, "Shrub_Planter")
    export_glb("kaohsiung_foliage.glb")


# =====================================================================
# 3. kaohsiung_buildings.glb (4 款立體高雄建築原型)
# =====================================================================
def build_buildings():
    reset_scene()
    mat_cream = make_mat("CreamWall", (0.86, 0.83, 0.78), roughness=0.82)
    mat_gray = make_mat("ConcreteGray", (0.72, 0.75, 0.77), roughness=0.84)
    mat_brick = make_mat("BrickRed", (0.58, 0.26, 0.20), roughness=0.88)
    mat_glass_dark = make_mat("WinGlass", (0.14, 0.24, 0.34), roughness=0.10, metallic=0.72, coat=0.9)
    mat_glass_blue = make_mat("TowerBlueGlass", (0.20, 0.44, 0.62), roughness=0.08, metallic=0.80, coat=1.0)
    mat_alu = make_mat("AluFrame", (0.80, 0.83, 0.86), roughness=0.35, metallic=0.65)
    mat_store = make_mat("WarmStore", (0.98, 0.84, 0.58), roughness=0.2, emission=(0.98, 0.80, 0.48), emission_strength=1.1)
    mat_tank = make_mat("SteelTank", (0.78, 0.81, 0.84), roughness=0.22, metallic=0.92)

    # --- Bld_ArcadeMid (5 層台灣騎樓透天：寬 12m × 深 11m × 高 16.5m) ---
    b1 = make_empty("Bld_ArcadeMid")
    add_box("MainMass", (10.2, 11.8, 12.6), (0.9, 0, 10.2), mat_cream, b1)
    # 1F 深凹騎樓柱列 + 暖光店面櫥窗
    add_box("StoreCore", (8.2, 11.6, 3.8), (1.9, 0, 1.9), mat_gray, b1)
    add_box("StoreGlow", (0.18, 9.6, 2.6), (-2.25, 0, 1.5), mat_store, b1)
    for py in (-5.4, -1.8, 1.8, 5.4):
        add_box("ArcadePillar", (0.55, 0.55, 3.9), (-4.0, py, 1.95), mat_cream, b1)
    # 2–5 樓立體外推陽台欄板與凹窗 + 冷氣室外機
    for fl in range(4):
        z = 5.4 + fl * 3.1
        add_box("Slab", (10.8, 12.2, 0.28), (0.6, 0, z - 1.25), mat_gray, b1)
        for wy in (-3.6, 0.0, 3.6):
            add_box("WinPane", (0.16, 2.4, 1.85), (-4.24, wy, z), mat_glass_dark, b1)
            add_box("BalRail", (0.62, 2.6, 0.92), (-4.55, wy, z - 0.55), mat_alu, b1)
            add_box("AcBox", (0.42, 0.72, 0.50), (-4.42, wy + 1.45, z - 0.35), mat_gray, b1)
    # 屋頂女兒牆與不鏽鋼水塔
    add_box("Parapet", (10.6, 12.2, 0.9), (0.7, 0, 16.95), mat_gray, b1)
    add_cyl("WaterTank", 0.75, 1.8, (2.2, 2.6, 18.0), mat_tank, b1, vertices=12)

    # --- Bld_BalconyRes (10 層暖米白陽台住宅大樓：寬 16m × 深 13m × 高 31m) ---
    b2 = make_empty("Bld_BalconyRes", loc=(22, 0, 0))
    add_box("ResCore", (12.6, 15.8, 30.0), (0.0, 0, 15.0), mat_cream, b2)
    for fl in range(9):
        z = 4.6 + fl * 2.95
        add_box("ResBand", (13.4, 16.4, 0.24), (0, 0, z - 1.15), mat_gray, b2)
        for sx in (-6.35, 6.35):
            for wy in (-5.0, 0.0, 5.0):
                add_box("ResWin", (0.18, 3.4, 2.0), (sx, wy, z), mat_glass_dark, b2)
                add_box("ResBal", (0.75, 3.6, 0.98), (sx + (0.35 if sx > 0 else -0.35), wy, z - 0.62), mat_alu, b2)
    add_box("ResCrown", (9.2, 10.6, 2.8), (0, 0, 31.4), mat_gray, b2)

    # --- Bld_GlassTower (14 層亞灣藍玻璃帷幕商辦：寬 18m × 深 15m × 高 48m) ---
    b3 = make_empty("Bld_GlassTower", loc=(48, 0, 0))
    add_box("TowerGlass", (14.4, 17.6, 46.0), (0, 0, 23.0), mat_glass_blue, b3)
    for fl in range(11):
        z = 4.0 + fl * 4.0
        add_box("TowerBelt", (14.9, 18.1, 0.42), (0, 0, z), mat_alu, b3)
    for wy in (-7.2, -3.6, 0.0, 3.6, 7.2):
        add_box("MullionX", (14.8, 0.24, 46.2), (0, wy, 23.1), mat_alu, b3)
    for wx in (-6.0, -2.0, 2.0, 6.0):
        add_box("MullionY", (0.24, 18.0, 46.2), (wx, 0, 23.1), mat_alu, b3)
    add_box("TowerCap", (12.0, 14.2, 3.2), (0, 0, 47.6), mat_alu, b3)

    # --- Bld_BrickWarehouse (駁二紅磚老倉庫：寬 18m × 深 12m × 高 8.5m) ---
    b4 = make_empty("Bld_BrickWarehouse", loc=(74, 0, 0))
    add_box("WareBody", (11.6, 17.8, 6.4), (0, 0, 3.2), mat_brick, b4)
    # 雙斜屋頂
    add_box("RoofL", (6.5, 18.4, 0.35), (-3.0, 0, 7.3), mat_gray, b4, rot=(0, -0.32, 0))
    add_box("RoofR", (6.5, 18.4, 0.35), (3.0, 0, 7.3), mat_gray, b4, rot=(0, 0.32, 0))
    for wy in (-6.0, -2.0, 2.0, 6.0):
        for sx in (-5.85, 5.85):
            add_box("WareWin", (0.16, 1.9, 2.6), (sx, wy, 3.0), mat_glass_dark, b4)
            add_box("WarePilaster", (0.36, 0.62, 6.4), (sx, wy + 2.0, 3.2), mat_brick, b4)

    join_children_as_mesh(b1, "Bld_ArcadeMid")
    join_children_as_mesh(b2, "Bld_BalconyRes")
    join_children_as_mesh(b3, "Bld_GlassTower")
    join_children_as_mesh(b4, "Bld_BrickWarehouse")
    export_glb("kaohsiung_buildings.glb")


# =====================================================================
# 4. kaohsiung_passengers.glb (3 款站台立體候車乘客，面向 +X)
# =====================================================================
def build_passengers():
    reset_scene()
    mat_skin = make_mat("SkinTone", (0.91, 0.78, 0.66), roughness=0.65)
    mat_hair = make_mat("HairDark", (0.14, 0.11, 0.09), roughness=0.78)
    mat_shirt = make_mat("ShirtMat", (0.34, 0.68, 0.56), roughness=0.75)
    mat_pants = make_mat("PantsDark", (0.18, 0.22, 0.28), roughness=0.82)
    mat_bag = make_mat("BagColor", (0.28, 0.22, 0.18), roughness=0.70)
    mat_shoe = make_mat("ShoeColor", (0.15, 0.16, 0.18), roughness=0.75)

    def make_person(name, loc, bag_kind=None, height_scale=1.0):
        p = make_empty(name, loc=loc)
        add_box("ShoeL", (0.24, 0.11, 0.09), (0.04, 0.10, 0.045), mat_shoe, p, bevel=0.02)
        add_box("ShoeR", (0.24, 0.11, 0.09), (0.04, -0.10, 0.045), mat_shoe, p, bevel=0.02)
        add_cyl("LegL", 0.068, 0.76 * height_scale, (0, 0.10, 0.44 * height_scale), mat_pants, p, vertices=8)
        add_cyl("LegR", 0.068, 0.76 * height_scale, (0, -0.10, 0.44 * height_scale), mat_pants, p, vertices=8)
        add_box("Torso", (0.24, 0.38, 0.56 * height_scale), (0, 0, 1.06 * height_scale), mat_shirt, p, bevel=0.06)
        add_cyl("ArmL", 0.046, 0.52 * height_scale, (0, 0.24, 1.06 * height_scale), mat_shirt, p, vertices=8)
        add_cyl("ArmR", 0.046, 0.52 * height_scale, (0, -0.24, 1.06 * height_scale), mat_shirt, p, vertices=8)
        add_ico("Head", 0.125, (0, 0, 1.50 * height_scale), mat_skin, p, subdiv=2)
        add_ico("Hair", 0.132, (-0.015, 0, 1.54 * height_scale), mat_hair, p, subdiv=2, scale=(1.0, 1.0, 0.72))
        if bag_kind == "backpack":
            add_box("Backpack", (0.18, 0.28, 0.38), (-0.19, 0, 1.08 * height_scale), mat_bag, p, bevel=0.04)
        elif bag_kind == "tote":
            add_box("ToteBag", (0.12, 0.26, 0.28), (0.04, -0.28, 0.76 * height_scale), mat_bag, p, bevel=0.03)
        return p

    p1 = make_person("Pax_Casual", (0, 0, 0), None, 1.00)
    p2 = make_person("Pax_Commuter", (1.8, 0, 0), "tote", 1.04)
    p3 = make_person("Pax_Student", (3.6, 0, 0), "backpack", 0.94)
    join_children_as_mesh(p1, "Pax_Casual")
    join_children_as_mesh(p2, "Pax_Commuter")
    join_children_as_mesh(p3, "Pax_Student")

    export_glb("kaohsiung_passengers.glb")


# =====================================================================
# 5. citadis_cockpit.glb (真實 3D 駕駛室 A 柱 / 儀表台 / CabWiper)
#    掛載於 camera 原點，glTF 匯出後朝 -Z 視線方向！
# =====================================================================
def build_cockpit():
    reset_scene()
    mat_pillar = make_mat("CabPillar", (0.10, 0.12, 0.14), roughness=0.58, metallic=0.25)
    mat_trim = make_mat("CabTrim", (0.20, 0.23, 0.26), roughness=0.45, metallic=0.45)
    mat_dash = make_mat("CabDash", (0.11, 0.13, 0.16), roughness=0.62, metallic=0.18)
    mat_wiper = make_mat("CabWiperMat", (0.06, 0.07, 0.08), roughness=0.42, metallic=0.60)

    root = make_empty("CockpitRoot")
    # 在 Blender 中鏡頭在 (0,0,0) 朝 +Y 看；距離鏡頭 +0.92m 放置極簡立體窗框（保留超寬中央視野！）
    add_box("PillarL", (0.11, 0.14, 1.35), (-1.04, 0.92, 0.0), mat_pillar, root, bevel=0.02, rot=(0, 0.10, 0))
    add_box("PillarTrimL", (0.03, 0.10, 1.35), (-0.98, 0.90, 0.0), mat_trim, root, bevel=0.008, rot=(0, 0.10, 0))
    add_box("PillarR", (0.11, 0.14, 1.35), (1.04, 0.92, 0.0), mat_pillar, root, bevel=0.02, rot=(0, -0.10, 0))
    add_box("PillarTrimR", (0.03, 0.10, 1.35), (0.98, 0.90, 0.0), mat_trim, root, bevel=0.008, rot=(0, -0.10, 0))

    # 上方車頂遮陽框（細薄不擋天際線與摩天輪）
    add_box("HeaderBar", (2.28, 0.18, 0.085), (0.0, 0.94, 0.56), mat_pillar, root, bevel=0.018)
    # 下方儀表台前緣
    add_box("DashEdge", (2.34, 0.36, 0.11), (0.0, 0.90, -0.54), mat_dash, root, bevel=0.03, segments=2)
    add_box("DashLip", (2.28, 0.08, 0.025), (0.0, 0.96, -0.47), mat_trim, root, bevel=0.008)

    # 獨立具名 3D 雨刷（原點位於樞紐）
    wiper = make_empty("CabWiper", loc=(0.06, 0.98, -0.47))
    wiper.parent = root
    add_box("WiperBlade", (0.58, 0.022, 0.022), (-0.27, 0.0, 0.022), mat_wiper, wiper, bevel=0.004, rot=(0, 0.05, 0))

    export_glb("citadis_cockpit.glb")


if __name__ == "__main__":
    build_vehicles()
    build_foliage()
    build_buildings()
    build_passengers()
    build_cockpit()
    print("[DONE] All 5 Kaohsiung LRT v8 ultra assets exported.")
