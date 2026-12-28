"""
Blender 5.3 極限精雕「高雄輕軌 Citadis 305 明亮車廂＋Cycles 烘焙光影＋bmesh 連續切面低模乘客」
匯出至 d:/00 AI folder/高雄輕軌/web/models/citadis_cabin.glb：
  - CabinShell（Cycles 光追烘焙 1024×1024 濃郁柔和陰影＋窗外斜陽光斑＋圓潤雙色桶椅＋弧形不鏽鋼門邊扶手＋黃色刷卡機）
  - HandStrap（真實閉合流線圓角三角形黃色拉環）
  - Pax_StandHold（bmesh 連續放樣短袖 T-shirt＋反摺褲管＋帆布鞋＋切面低模頭髮五官＋單手精準握環）
  - Pax_StandHoodie（bmesh 連續放樣長袖連帽帽 T＋單手精準握環）
  - Pax_Seated / Pax_Seated_F（bmesh 連續放樣自然坐姿男女乘客，含短髮／溫柔鮑伯頭）
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

OUT_PATH = r"d:\00 AI folder\高雄輕軌\web\models\citadis_cabin.glb"


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, size, loc, mat, parent=None, bevel=0.0, segments=2, rot=(0, 0, 0), smooth=None):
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
    use_smooth = (bevel > 0) if smooth is None else smooth
    bpy.ops.object.shade_smooth() if use_smooth else bpy.ops.object.shade_flat()
    if parent:
        obj.parent = parent
    return obj


def add_cyl(name, radius, depth, loc, mat, parent=None, vertices=14, rot=(0, 0, 0), radius2=None, smooth=True):
    if radius2 is not None:
        bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=radius2, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth() if smooth else bpy.ops.object.shade_flat()
    if parent:
        obj.parent = parent
    return obj


def add_ico(name, radius, loc, mat, parent=None, subdiv=2, scale=(1, 1, 1), rot=(0, 0, 0), smooth=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth() if smooth else bpy.ops.object.shade_flat()
    if parent:
        obj.parent = parent
    return obj


def add_tube(name, points, radius, mat, parent=None, cyclic=False, res=8):
    curve_data = bpy.data.curves.new(name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 4
    curve_data.resolution_u = res
    spline = curve_data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
    spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        mesh_obj.parent = parent
    return mesh_obj


def add_loft(name, rings, mat, parent=None, segs=10, cap_start=True, cap_end=True, flat=True):
    """使用 bmesh 沿垂直截面環 rings=[(cx, cy, cz, rx, ry), ...] 無縫放樣切面低模形體"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    vert_rings = []
    for (cx, cy, cz, rx, ry) in rings:
        ring_verts = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            vx = cx + rx * math.cos(a)
            vy = cy + ry * math.sin(a)
            ring_verts.append(bm.verts.new((vx, vy, cz)))
        vert_rings.append(ring_verts)

    for r in range(len(vert_rings) - 1):
        r0 = vert_rings[r]
        r1 = vert_rings[r + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_start and len(vert_rings) > 0:
        bm.faces.new(list(reversed(vert_rings[0])))
    if cap_end and len(vert_rings) > 0:
        bm.faces.new(vert_rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = not flat
    if parent:
        obj.parent = parent
    return obj


def add_limb_loft(name, joints, mat, parent=None, segs=8, cap_start=True, cap_end=True, flat=True):
    """沿 3D 關節鏈 joints=[((x,y,z), rx, ry), ...] 連續放樣平滑轉折的手臂／雙腿"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    pts = [Vector(j[0]) for j in joints]
    n = len(pts)
    vert_rings = []

    prev_u = None
    for idx in range(n):
        p = pts[idx]
        rx, ry = joints[idx][1], joints[idx][2]
        if idx == 0:
            t = (pts[1] - pts[0]).normalized()
        elif idx == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t1 = (pts[idx] - pts[idx - 1]).normalized()
            t2 = (pts[idx + 1] - pts[idx]).normalized()
            t = (t1 + t2)
            t = t.normalized() if t.length > 1e-4 else t1

        if prev_u is None:
            ref = Vector((1.0, 0.0, 0.0)) if abs(t.x) < 0.85 else Vector((0.0, 1.0, 0.0))
            u = (ref - t * ref.dot(t)).normalized()
        else:
            u = (prev_u - t * prev_u.dot(t))
            if u.length < 1e-4:
                ref = Vector((0.0, 0.0, 1.0)) if abs(t.z) < 0.85 else Vector((1.0, 0.0, 0.0))
                u = (ref - t * ref.dot(t)).normalized()
            else:
                u.normalize()
        v = t.cross(u).normalized()
        prev_u = u

        ring_verts = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            pos = p + u * (rx * math.cos(a)) + v * (ry * math.sin(a))
            ring_verts.append(bm.verts.new(pos))
        vert_rings.append(ring_verts)

    for r in range(n - 1):
        r0 = vert_rings[r]
        r1 = vert_rings[r + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_start:
        bm.faces.new(list(reversed(vert_rings[0])))
    if cap_end:
        bm.faces.new(vert_rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = not flat
    if parent:
        obj.parent = parent
    return obj


def make_empty(name, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    bpy.context.collection.objects.link(e)
    return e


def join_children_as_mesh(empty_parent, target_name):
    children = [obj for obj in list(empty_parent.children) if obj.type == "MESH"]
    if not children:
        return empty_parent
    origin = empty_parent.location.copy()
    bpy.ops.object.select_all(action="DESELECT")
    for ch in children:
        ch.parent = None
        ch.location = ch.location + origin
        ch.select_set(True)
    bpy.context.view_layer.objects.active = children[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    bpy.data.objects.remove(empty_parent, do_unlink=True)
    joined.name = target_name
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return joined


def bake_cabin_shell_cycles(shell_obj):
    """使用 Blender Cycles 烘焙車廂濃郁柔和光影（AO + 頂部 LED + 窗外斜射暖陽光斑）至 1024×1024 貼圖"""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 1

    # 柔和天光（略降低強度讓椅底與車廂角落更有立體層次）
    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.80, 0.86, 0.92, 1.0)
    bg.inputs["Strength"].default_value = 0.45

    # 窗外斜射暖陽光（在淺灰地板上打出清晰的斜射陽光斑與座椅柔和陰影！）
    sun_data = bpy.data.lights.new("BakeSun", type="SUN")
    sun_data.energy = 4.8
    sun_data.color = (1.0, 0.94, 0.82)
    sun_data.angle = math.radians(4.5)
    sun_obj = bpy.data.objects.new("BakeSun", sun_data)
    sun_obj.rotation_euler = (math.radians(54), math.radians(22), math.radians(-58))
    bpy.context.collection.objects.link(sun_obj)

    # 車頂溫潤室內條形補光（柔和不死白）
    temp_lights = [sun_obj]
    for ly in (-2.8, -6.2, -9.8, -12.8):
        ld = bpy.data.lights.new(f"CabinArea_{ly}", type="AREA")
        ld.shape = "RECTANGLE"
        ld.size = 1.0
        ld.size_y = 2.5
        ld.energy = 24.0
        ld.color = (1.0, 0.96, 0.89)
        lo = bpy.data.objects.new(f"CabinArea_{ly}", ld)
        lo.location = (0, ly, 2.52)
        bpy.context.collection.objects.link(lo)
        temp_lights.append(lo)

    bpy.ops.object.select_all(action="DESELECT")
    shell_obj.select_set(True)
    bpy.context.view_layer.objects.active = shell_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")

    bake_img = bpy.data.images.new("CabinBakedLight", width=1024, height=1024, alpha=False)
    for slot in shell_obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = bake_img
        for n in nt.nodes:
            n.select = False
        tex_node.select = True
        nt.nodes.active = tex_node

    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 4
    bpy.ops.object.bake(type="COMBINED")

    baked_mat = bpy.data.materials.new("CabinBakedMat")
    baked_mat.use_nodes = True
    nt = baked_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = bake_img
    # 調降自發光至 0.56，保留濃郁暖影與地板陽光斑，不再發白！
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.04
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.56

    shell_obj.data.materials.clear()
    shell_obj.data.materials.append(baked_mat)

    for lobj in temp_lights:
        bpy.data.objects.remove(lobj, do_unlink=True)


def add_faceted_head(parent, base_z, mat_skin, mat_hair, mat_eye, female=False):
    """bmesh 連續放樣切面低模頭頸＋五官＋包覆至後頸的立體切面髮型"""
    # 脖子（連續收窄至下巴底）
    add_loft("Neck", [
        (-0.005, 0.0, base_z - 0.145, 0.056, 0.054),
        (0.000, 0.0, base_z - 0.095, 0.046, 0.045),
        (0.006, 0.0, base_z - 0.055, 0.050, 0.048),
    ], mat_skin, parent, segs=8, flat=True)

    # 切面低模頭型（下巴→雙頰→額頭→頭頂）
    add_loft("Head", [
        (0.022, 0.0, base_z - 0.095, 0.045, 0.042),
        (0.015, 0.0, base_z - 0.058, 0.088, 0.078),
        (0.010, 0.0, base_z - 0.008, 0.108, 0.096),
        (0.005, 0.0, base_z + 0.048, 0.112, 0.100),
        (-0.004, 0.0, base_z + 0.098, 0.092, 0.086),
        (-0.010, 0.0, base_z + 0.125, 0.042, 0.040),
    ], mat_skin, parent, segs=10, flat=True)

    # 俐落立體鼻子（朝 +X）
    add_ico("Nose", 0.020, (0.118, 0.0, base_z - 0.016), mat_skin, parent, subdiv=1, scale=(1.15, 0.65, 1.15), smooth=False)
    # 雙耳
    for sy in (-0.096, 0.096):
        add_ico("Ear", 0.025, (0.002, sy, base_z - 0.012), mat_skin, parent, subdiv=1, scale=(0.65, 0.42, 1.15), smooth=False)
    # 雙眼與眉毛
    for sy in (-0.038, 0.038):
        add_ico("Eye", 0.012, (0.104, sy, base_z + 0.012), mat_eye, parent, subdiv=1, scale=(0.6, 0.9, 1.1), smooth=False)
        add_box("Brow", (0.012, 0.030, 0.008), (0.105, sy, base_z + 0.036), mat_hair, parent, smooth=False)

    # 切面低模髮型（包覆頭頂＋後腦杓延伸至後頸 nape，對齊特寫參考圖！）
    if female:
        add_loft("HairBob", [
            (-0.025, 0.0, base_z - 0.115, 0.098, 0.115),
            (-0.018, 0.0, base_z - 0.035, 0.116, 0.118),
            (-0.012, 0.0, base_z + 0.048, 0.124, 0.114),
            (-0.012, 0.0, base_z + 0.112, 0.102, 0.098),
            (-0.012, 0.0, base_z + 0.142, 0.048, 0.046),
        ], mat_hair, parent, segs=10, flat=True)
        # 溫柔瀏海與側髮
        add_box("Bangs", (0.055, 0.165, 0.052), (0.088, 0.0, base_z + 0.072), mat_hair, parent, smooth=False)
        for sy in (-0.095, 0.095):
            add_box("SideHair", (0.095, 0.038, 0.175), (0.028, sy, base_z - 0.025), mat_hair, parent, smooth=False)
    else:
        # 男生立體切面短髮（包覆頭頂、前額與後腦杓，順著頭型自然延伸收口至後頸！）
        add_loft("HairCrown", [
            (-0.032, 0.0, base_z - 0.072, 0.084, 0.088),
            (-0.024, 0.0, base_z - 0.012, 0.110, 0.106),
            (0.002, 0.0, base_z + 0.056, 0.122, 0.112),
            (-0.006, 0.0, base_z + 0.112, 0.104, 0.098),
            (-0.010, 0.0, base_z + 0.144, 0.048, 0.046),
        ], mat_hair, parent, segs=10, flat=True)
        # 柔和斜切瀏海（服貼額頭，不再像方塊）
        add_ico("FrontFringe", 0.082, (0.046, 0.0, base_z + 0.072), mat_hair, parent, subdiv=1, scale=(0.88, 1.15, 0.56), smooth=False)


def add_sneaker(parent, x_center, y_side, mat_shoe, mat_sole, mat_toe):
    """低筒帆布球鞋（深色切面鞋身＋明顯白鞋底＋鞋頭白蓋）"""
    add_box("Sole", (0.245, 0.096, 0.022), (x_center + 0.038, y_side, 0.011), mat_sole, parent, smooth=False)
    add_box("ShoeBody", (0.220, 0.088, 0.054), (x_center + 0.030, y_side, 0.046), mat_shoe, parent, bevel=0.012, segments=1, smooth=False)
    add_box("ShoeToe", (0.055, 0.084, 0.034), (x_center + 0.128, y_side, 0.034), mat_toe, parent, bevel=0.008, segments=1, smooth=False)


def build_standing_passenger(name, loc, mats, hoodie=False, hand_side=1):
    """bmesh 連續放樣切面低模站立乘客：hand_side=+1 舉左手、-1 舉右手，拳頭精準對齊拉環（z=1.485 m）且不擋臉！"""
    p = make_empty(name, loc=loc)
    m_skin, m_hair, m_eye, m_shirt, m_pants, m_cuff, m_shoe, m_sole = mats
    hs = hand_side
    ds = -hand_side

    # 1. 雙腳帆布鞋＋露出的腳踝＋反摺褲管＋連續收窄雙腿＋臀部骨盆（完全無接縫！）
    for sy in (-0.088, 0.088):
        add_sneaker(p, 0.0, sy, m_shoe, m_sole, m_sole)
        add_loft("Ankle", [
            (0.002, sy, 0.058, 0.036, 0.034),
            (0.000, sy, 0.096, 0.037, 0.035),
        ], m_skin, p, segs=8, flat=True)
        add_loft("Cuff", [
            (0.000, sy, 0.088, 0.049, 0.047),
            (0.000, sy, 0.132, 0.051, 0.049),
        ], m_cuff, p, segs=8, flat=True)
        add_limb_loft("Leg", [
            ((0.000, sy, 0.128), 0.046, 0.044),
            ((-0.006, sy, 0.280), 0.055, 0.052),
            ((0.008, sy, 0.455), 0.058, 0.056),
            ((0.002, sy * 0.96, 0.640), 0.072, 0.068),
            ((0.000, sy * 0.88, 0.785), 0.082, 0.076),
        ], m_pants, p, segs=8, flat=True)

    add_loft("Pelvis", [
        (-0.006, 0.0, 0.720, 0.095, 0.160),
        (-0.008, 0.0, 0.785, 0.106, 0.172),
        (-0.002, 0.0, 0.855, 0.102, 0.164),
    ], m_pants, p, segs=10, flat=True)

    # 2. 連續放樣上衣軀幹
    add_loft("Torso", [
        (-0.002, 0.0, 0.805, 0.114, 0.176),
        (0.000, 0.0, 0.945, 0.106, 0.166),
        (0.004, 0.0, 1.115, 0.118, 0.184),
        (0.002, 0.0, 1.255, 0.114, 0.194),
        (-0.004, 0.0, 1.335, 0.088, 0.155),
        (-0.006, 0.0, 1.368, 0.064, 0.076),
    ], m_shirt, p, segs=10, flat=True)

    if hoodie:
        add_loft("Hood", [
            (-0.045, 0.0, 1.315, 0.085, 0.120),
            (-0.065, 0.0, 1.375, 0.090, 0.110),
            (-0.045, 0.0, 1.425, 0.060, 0.085),
        ], m_shirt, p, segs=8, flat=True)
        add_box("Pocket", (0.025, 0.21, 0.13), (0.105, 0.0, 0.93), m_shirt, p, smooth=False)

    # 3. 切面低模頭部＋五官＋後頸包覆短髮
    add_faceted_head(p, 1.495, m_skin, m_hair, m_eye, female=False)

    # 4. 垂放手（ds 側）
    if hoodie:
        add_limb_loft("ArmDown", [
            ((0.000, ds * 0.175, 1.280), 0.056, 0.052),
            ((0.000, ds * 0.222, 1.135), 0.048, 0.046),
            ((0.018, ds * 0.228, 0.985), 0.044, 0.042),
            ((0.032, ds * 0.220, 0.840), 0.038, 0.036),
        ], m_shirt, p, segs=8, flat=True)
        add_ico("HandDown", 0.038, (0.036, ds * 0.215, 0.800), m_skin, p, subdiv=1, scale=(1.0, 0.78, 1.25), smooth=False)
    else:
        add_limb_loft("SleeveDown", [
            ((0.000, ds * 0.170, 1.285), 0.062, 0.058),
            ((0.002, ds * 0.220, 1.175), 0.054, 0.052),
        ], m_shirt, p, segs=8, flat=True)
        add_limb_loft("BareArmDown", [
            ((0.002, ds * 0.218, 1.185), 0.042, 0.040),
            ((0.004, ds * 0.226, 1.045), 0.038, 0.036),
            ((0.022, ds * 0.222, 0.915), 0.034, 0.032),
            ((0.034, ds * 0.215, 0.825), 0.028, 0.026),
        ], m_skin, p, segs=8, flat=True)
        add_ico("HandDown", 0.036, (0.038, ds * 0.212, 0.788), m_skin, p, subdiv=1, scale=(1.0, 0.75, 1.25), smooth=False)

    # 5. 舉起握環手（hs 側，位於耳側微前 x=0.055, y=hs*0.215, z=1.485，完全不擋側臉！）
    if hoodie:
        add_limb_loft("ArmUp", [
            ((0.000, hs * 0.175, 1.280), 0.056, 0.052),
            ((0.035, hs * 0.245, 1.230), 0.048, 0.046),
            ((0.068, hs * 0.268, 1.265), 0.044, 0.042),
            ((0.068, hs * 0.242, 1.385), 0.040, 0.038),
            ((0.058, hs * 0.220, 1.455), 0.035, 0.033),
        ], m_shirt, p, segs=8, flat=True)
    else:
        add_limb_loft("SleeveUp", [
            ((0.000, hs * 0.172, 1.285), 0.062, 0.058),
            ((0.038, hs * 0.242, 1.242), 0.054, 0.052),
        ], m_shirt, p, segs=8, flat=True)
        add_limb_loft("BareArmUp", [
            ((0.030, hs * 0.232, 1.248), 0.042, 0.040),
            ((0.068, hs * 0.268, 1.265), 0.038, 0.037),
            ((0.068, hs * 0.242, 1.385), 0.034, 0.032),
            ((0.058, hs * 0.220, 1.455), 0.028, 0.026),
        ], m_skin, p, segs=8, flat=True)

    add_ico("FistUp", 0.042, (0.055, hs * 0.215, 1.485), m_skin, p, subdiv=1, scale=(1.05, 0.95, 1.0), smooth=False)

    return join_children_as_mesh(p, name)


def build_seated_passenger(name, loc, mats, female=False):
    """bmesh 連續放樣自然坐姿男女乘客"""
    ps = make_empty(name, loc=loc)
    m_skin, m_hair, m_eye, m_shirt, m_pants, m_cuff, m_shoe, m_sole = mats

    # 雙腿坐姿連續放樣（臀部→大腿向前→膝蓋→小腿向下→反摺褲管→球鞋）
    for sy in (-0.082, 0.082):
        add_sneaker(ps, 0.34, sy, m_shoe, m_sole, m_sole)
        add_loft("Ankle", [
            (0.340, sy, 0.056, 0.034, 0.032),
            (0.338, sy, 0.090, 0.035, 0.033),
        ], m_skin, ps, segs=8, flat=True)
        add_loft("Cuff", [
            (0.338, sy, 0.084, 0.046, 0.044),
            (0.336, sy, 0.124, 0.048, 0.046),
        ], m_cuff, ps, segs=8, flat=True)
        add_limb_loft("SitLeg", [
            ((0.336, sy, 0.120), 0.045, 0.043),
            ((0.332, sy, 0.290), 0.052, 0.050),
            ((0.315, sy, 0.455), 0.058, 0.056),
            ((0.185, sy, 0.470), 0.068, 0.064),
            ((0.025, sy * 0.88, 0.475), 0.076, 0.072),
        ], m_pants, ps, segs=8, flat=True)

    # 臀部坐墊貼合
    add_loft("SitPelvis", [
        (-0.010, 0.0, 0.425, 0.095, 0.155),
        (-0.015, 0.0, 0.505, 0.102, 0.160),
    ], m_pants, ps, segs=10, flat=True)

    # 坐姿上衣軀幹
    w_scale = 0.90 if female else 1.0
    add_loft("SitTorso", [
        (-0.012, 0.0, 0.495, 0.106 * w_scale, 0.160 * w_scale),
        (-0.018, 0.0, 0.640, 0.098 * w_scale, 0.152 * w_scale),
        (-0.024, 0.0, 0.800, 0.110 * w_scale, 0.172 * w_scale),
        (-0.026, 0.0, 0.935, 0.104 * w_scale, 0.176 * w_scale),
        (-0.022, 0.0, 1.005, 0.078 * w_scale, 0.135 * w_scale),
        (-0.018, 0.0, 1.032, 0.058, 0.068),
    ], m_shirt, ps, segs=10, flat=True)

    # 雙手自然放於大腿上
    for sy in (-1, 1):
        add_limb_loft(f"SitSleeve_{sy}", [
            ((-0.020, sy * 0.160 * w_scale, 0.945), 0.054, 0.050),
            ((0.025, sy * 0.195 * w_scale, 0.835), 0.046, 0.044),
        ], m_shirt, ps, segs=8, flat=True)
        add_limb_loft(f"SitArm_{sy}", [
            ((0.022, sy * 0.192 * w_scale, 0.840), 0.036, 0.034),
            ((0.075, sy * 0.190 * w_scale, 0.700), 0.033, 0.031),
            ((0.185, sy * 0.115 * w_scale, 0.590), 0.028, 0.026),
        ], m_skin, ps, segs=8, flat=True)
        add_ico(f"SitHand_{sy}", 0.032, (0.215, sy * 0.085 * w_scale, 0.575), m_skin, ps, subdiv=1, smooth=False)

    add_faceted_head(ps, 1.155, m_skin, m_hair, m_eye, female=female)
    return join_children_as_mesh(ps, name)


def build_cabin():
    reset_scene()

    # 車廂烘焙用 PBR 材質（加深一點地板與座椅飽和度，搭配柔和斜陽光斑呈現電影級層次）
    mat_floor = make_mat("CabinFloor", (0.69, 0.72, 0.71), roughness=0.78)
    mat_floor_ring = make_mat("CabinFloorRing", (0.56, 0.59, 0.58), roughness=0.62, metallic=0.2)
    mat_ceil = make_mat("CabinCeiling", (0.91, 0.91, 0.87), roughness=0.68)
    mat_wall = make_mat("CabinWall", (0.87, 0.88, 0.84), roughness=0.62)
    mat_frame = make_mat("WindowFrame", (0.10, 0.12, 0.14), roughness=0.45)
    mat_led = make_mat("CabinLedStrip", (1.0, 0.99, 0.95), roughness=0.1, emission=(1.0, 0.98, 0.92), emission_strength=3.2)
    mat_metal = make_mat("StainlessRail", (0.74, 0.76, 0.78), roughness=0.28, metallic=0.55)
    mat_seat_green = make_mat("SeatGreen", (0.37, 0.69, 0.29), roughness=0.50)
    mat_seat_gray = make_mat("SeatGray", (0.74, 0.76, 0.75), roughness=0.52)
    mat_seat_shell = make_mat("SeatShell", (0.82, 0.83, 0.82), roughness=0.48)
    mat_seat_base = make_mat("SeatBase", (0.42, 0.45, 0.47), roughness=0.65)
    mat_yellow = make_mat("ValidatorYellow", (0.94, 0.75, 0.11), roughness=0.34)
    mat_led_box = make_mat("LedSignBox", (0.84, 0.85, 0.82), roughness=0.48)
    mat_led_screen = make_mat("LedScreenDark", (0.06, 0.09, 0.08), roughness=0.2)

    # ===== 1. CabinShell =====
    shell = make_empty("CabinShell")

    add_box("Floor", (2.48, 14.2, 0.10), (0, -7.1, 0.44), mat_floor, shell)
    add_cyl("Turntable", 0.76, 0.014, (0, -9.8, 0.495), mat_floor_ring, shell, vertices=28)

    add_box("CeilCenter", (1.36, 14.2, 0.08), (0, -7.1, 2.74), mat_ceil, shell, bevel=0.02)
    for sx in (-1, 1):
        add_box("CeilCove", (0.68, 14.2, 0.07), (sx * 0.96, -7.1, 2.58), mat_ceil, shell, bevel=0.02, rot=(0, sx * 0.36, 0))
        add_box("LedStrip", (0.14, 13.6, 0.03), (sx * 0.72, -7.1, 2.66), mat_led, shell, rot=(0, sx * 0.24, 0))
        add_box("LowerWall", (0.08, 14.2, 0.62), (sx * 1.24, -7.1, 0.80), mat_wall, shell)
        add_box("UpperHeader", (0.10, 14.2, 0.22), (sx * 1.24, -7.1, 2.42), mat_wall, shell)
        for py in (-1.2, -4.4, -7.6, -10.8, -13.8):
            add_box("WinPillar", (0.10, 0.26, 1.56), (sx * 1.23, py, 1.62), mat_wall, shell, bevel=0.015)
            add_box("WinTrim1", (0.04, 0.05, 1.52), (sx * 1.19, py + 0.14, 1.62), mat_frame, shell)
            add_box("WinTrim2", (0.04, 0.05, 1.52), (sx * 1.19, py - 0.14, 1.62), mat_frame, shell)

    add_box("RearBulkL", (0.72, 0.14, 2.30), (-0.88, -14.1, 1.62), mat_wall, shell)
    add_box("RearBulkR", (0.72, 0.14, 2.30), (0.88, -14.1, 1.62), mat_wall, shell)
    add_box("RearTop", (1.06, 0.14, 0.42), (0, -14.1, 2.54), mat_wall, shell)
    add_box("RearDoorFrame", (1.04, 0.08, 1.92), (0, -14.12, 1.44), mat_frame, shell)

    add_box("SignBox", (1.18, 0.14, 0.30), (0, -4.6, 2.42), mat_led_box, shell, bevel=0.025)
    add_box("SignFace", (1.04, 0.03, 0.22), (0, -4.52, 2.42), mat_led_screen, shell)
    for sx in (-0.42, 0.42):
        add_cyl("SignHanger", 0.016, 0.24, (sx, -4.6, 2.64), mat_metal, shell, vertices=8)

    for sx in (-1, 1):
        add_cyl("TopRail", 0.020, 13.4, (sx * 0.56, -7.1, 2.26), mat_metal, shell, vertices=10, rot=(math.pi / 2, 0, 0))
        for ry in (-2.2, -5.4, -8.6, -11.8):
            add_tube(f"Strut_{sx}_{ry}", [
                (sx * 0.56, ry, 2.26),
                (sx * 0.62, ry, 2.36),
                (sx * 0.78, ry, 2.64),
            ], 0.015, mat_metal, shell)
        for vy in (-3.25, -9.2):
            add_tube(f"DoorLoop_{sx}_{vy}", [
                (sx * 1.18, vy, 2.08),
                (sx * 0.95, vy, 2.05),
                (sx * 0.86, vy, 1.90),
                (sx * 0.84, vy, 0.88),
                (sx * 0.92, vy, 0.74),
                (sx * 1.18, vy, 0.72),
            ], 0.020, mat_metal, shell)
            add_box("Validator", (0.14, 0.16, 0.28), (sx * 0.84, vy, 1.24), mat_yellow, shell, bevel=0.025)
            add_box("ValScreen", (0.04, 0.10, 0.09), (sx * 0.76, vy, 1.30), mat_frame, shell)

    seat_ys = [-2.55, -3.95, -4.68, -5.41, -6.14, -6.87, -10.5, -11.23, -11.96]
    for idx, sy in enumerate(seat_ys):
        for sx in (-1, 1):
            is_gray = (idx == 0 or idx == 6)
            sm = mat_seat_gray if is_gray else mat_seat_green
            add_box("SeatPedestal", (0.36, 0.60, 0.34), (sx * 1.02, sy, 0.65), mat_seat_base, shell, bevel=0.02)
            add_box("ShellBottom", (0.46, 0.66, 0.09), (sx * 0.96, sy, 0.86), mat_seat_shell, shell, bevel=0.035, segments=3)
            add_box("ShellBack", (0.10, 0.66, 0.60), (sx * 1.15, sy, 1.18), mat_seat_shell, shell, bevel=0.035, segments=3, rot=(0, sx * 0.12, 0))
            add_box("PadCushion", (0.38, 0.56, 0.05), (sx * 0.94, sy, 0.91), sm, shell, bevel=0.02, segments=2)
            add_box("PadBack", (0.06, 0.54, 0.48), (sx * 1.10, sy, 1.19), sm, shell, bevel=0.02, segments=2, rot=(0, sx * 0.12, 0))

    shell_mesh = join_children_as_mesh(shell, "CabinShell")
    bake_cabin_shell_cycles(shell_mesh)

    # ===== 2. HandStrap（真實閉合流線圓角三角形黃色拉環）=====
    mat_strap = make_mat("HandStrapYellow", (0.94, 0.76, 0.14), roughness=0.38)
    strap = make_empty("HandStrap", loc=(4.0, 0, 0))
    add_tube("StrapBelt", [(0, 0, 0.0), (0, 0, -0.10)], 0.012, mat_strap, strap)
    add_tube("StrapTri", [
        (0.0, 0.0, -0.09),
        (-0.055, 0.0, -0.22),
        (-0.068, 0.0, -0.265),
        (-0.042, 0.0, -0.285),
        (0.042, 0.0, -0.285),
        (0.068, 0.0, -0.265),
        (0.055, 0.0, -0.22),
    ], 0.013, mat_strap, strap, cyclic=True)
    join_children_as_mesh(strap, "HandStrap")

    # ===== 3. bmesh 精雕切面低模乘客 =====
    mat_skin = make_mat("SkinTone", (0.90, 0.75, 0.62), roughness=0.58)
    mat_hair = make_mat("HairTone", (0.20, 0.13, 0.08), roughness=0.76)
    mat_eye = make_mat("EyeDark", (0.07, 0.06, 0.06), roughness=0.32)
    mat_shirt = make_mat("ShirtMat", (0.62, 0.42, 0.25), roughness=0.78)
    mat_pants = make_mat("PantsMat", (0.18, 0.30, 0.42), roughness=0.82)
    mat_cuff = make_mat("CuffMat", (0.36, 0.49, 0.60), roughness=0.82)
    mat_shoe = make_mat("ShoeMat", (0.13, 0.14, 0.16), roughness=0.74)
    mat_sole = make_mat("ShoeSole", (0.90, 0.90, 0.88), roughness=0.65)
    pax_mats = (mat_skin, mat_hair, mat_eye, mat_shirt, mat_pants, mat_cuff, mat_shoe, mat_sole)

    build_standing_passenger("Pax_StandHold", (7.0, 0, 0), pax_mats, hoodie=False, hand_side=1)
    build_standing_passenger("Pax_StandHold_R", (8.6, 0, 0), pax_mats, hoodie=False, hand_side=-1)
    build_standing_passenger("Pax_StandHoodie", (10.2, 0, 0), pax_mats, hoodie=True, hand_side=1)
    build_standing_passenger("Pax_StandHoodie_R", (11.8, 0, 0), pax_mats, hoodie=True, hand_side=-1)
    build_seated_passenger("Pax_Seated", (13.6, 0, 0), pax_mats, female=False)
    build_seated_passenger("Pax_Seated_F", (15.4, 0, 0), pax_mats, female=True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORT] citadis_cabin.glb (bmesh Faceted + Cycles Baked): {os.path.getsize(OUT_PATH)/1024:.1f} KB")


if __name__ == "__main__":
    build_cabin()
