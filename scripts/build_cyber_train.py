"""
Blender 5.3 精雕未來磁浮光軌列車「Neo-Citadis 2099」（多節獨立鉸接版）
匯出至 d:/00 AI folder/高雄輕軌/web/models/cyber_maglev.glb：
  - 拆分為 5 個各自以中心底部為原點 (0,0,0) 的獨立物件：
    * Car_0：第 1 節楔形車頭（長 9.2m + 車頭鼻錐）
    * Car_1：第 2 節標準中車（長 9.2m）
    * Car_2：第 3 節流線車尾（長 9.2m + 車尾鼻錐與洋紅尾燈）
    * Coupler_0：第 1-2 節動態鉸接連接囊（伸縮風擋＋琥珀光環）
    * Coupler_1：第 2-3 節動態鉸接連接囊
  - 在 Three.js 端每節沿 3D 軌道曲線各自取樣（間距 10.2m，連接囊位於中點 5.1m），
    實現過彎左右彎折與爬升／俯衝上下起伏的自然鉸接動態！
"""
import os
import bpy
import bmesh

OUT_PATH = r"d:\00 AI folder\高雄輕軌\web\models\cyber_maglev.glb"


def reset_scene():
    """安全清空目前場景物件，不呼叫 read_factory_settings 以避免中斷 live Blender MCP 連線"""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)


def make_mat(name, color, roughness=0.3, metallic=0.5, emission=None, emission_strength=0.0):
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


def add_box(name, size, loc, mat, bevel=0.0, segments=2, rot=(0, 0, 0)):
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
    return obj


def add_aero_nose(name, y_front, mat, flip=False):
    """使用 bmesh 放樣楔形流線空氣力學子彈車頭／車尾"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    sgn = -1.0 if flip else 1.0
    profiles = [
        (0.0, 1.42, 1.24, 0.42, 3.02),
        (1.1, 1.38, 1.12, 0.44, 2.75),
        (2.2, 1.26, 0.90, 0.50, 2.18),
        (3.1, 1.02, 0.65, 0.62, 1.48),
        (3.6, 0.68, 0.48, 0.78, 1.10),
    ]
    rings = []
    for (dy, wb, wt, zb, zt) in profiles:
        y = y_front + sgn * dy
        v0 = bm.verts.new((-wb, y, zb))
        v1 = bm.verts.new((wb, y, zb))
        v2 = bm.verts.new((wt, y, zt))
        v3 = bm.verts.new((-wt, y, zt))
        rings.append([v0, v1, v2, v3])

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(4):
            nk = (k + 1) % 4
            bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def join_parts_at_origin(objs, final_name):
    """將一組零件合併成單一物件，並將原點精準定在 (0, 0, 0)"""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = final_name
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return joined


def build_car_body_parts(prefix, mats):
    """建立單節車廂本體（局部原點位於該節車廂中心底部 (0,0,0)）"""
    parts = [
        add_box(f"{prefix}_BodyLow", (2.84, 9.0, 1.05), (0, 0, 0.94), mats["titanium"], bevel=0.12),
        add_box(f"{prefix}_BodyUp", (2.64, 8.9, 1.52), (0, 0, 2.22), mats["silver"], bevel=0.18),
        add_box(f"{prefix}_WinBand", (2.72, 8.0, 0.95), (0, 0, 2.02), mats["glass"], bevel=0.05),
        add_box(f"{prefix}_RoofPod", (1.55, 6.6, 0.26), (0, 0, 3.06), mats["titanium"], bevel=0.08),
        add_box(f"{prefix}_RoofGlow", (0.28, 6.2, 0.08), (0, 0, 3.20), mats["cyan"]),
    ]
    for sx in (-1, 1):
        parts.append(add_box(f"{prefix}_SideGlow_{sx}", (0.06, 8.6, 0.11), (sx * 1.44, 0, 1.38), mats["cyan"]))
        parts.append(add_box(f"{prefix}_MagSkirt_{sx}", (0.34, 8.2, 0.22), (sx * 1.28, 0, 0.44), mats["titanium"], bevel=0.05))
        parts.append(add_box(f"{prefix}_MagThruster_{sx}", (0.22, 7.8, 0.09), (sx * 1.18, 0, 0.28), mats["cyan"]))
    return parts


def build_coupler_parts(prefix, mats):
    """建立獨立鉸接伸縮連接囊（略長 1.65m 以自然包覆大彎折與上下起伏間隙，原點在中心底部）"""
    return [
        add_box(f"{prefix}_Bellows", (2.22, 1.65, 2.20), (0, 0, 1.72), mats["titanium"], bevel=0.10),
        add_box(f"{prefix}_RingC", (2.34, 0.16, 2.30), (0, 0, 1.72), mats["amber"]),
        add_box(f"{prefix}_RingF", (2.28, 0.10, 2.24), (0, 0.46, 1.72), mats["titanium"]),
        add_box(f"{prefix}_RingB", (2.28, 0.10, 2.24), (0, -0.46, 1.72), mats["titanium"]),
    ]


def build_cyber_train():
    reset_scene()

    mats = {
        "titanium": make_mat("CyberTitanium", (0.14, 0.17, 0.24), roughness=0.22, metallic=0.82),
        "silver": make_mat("CyberSilver", (0.68, 0.76, 0.84), roughness=0.24, metallic=0.78),
        "glass": make_mat("CyberGlass", (0.03, 0.06, 0.12), roughness=0.06, metallic=0.92),
        "cyan": make_mat("GlowCyan", (0.35, 0.92, 1.0), roughness=0.1, emission=(0.35, 0.92, 1.0), emission_strength=3.8),
        "pink": make_mat("GlowPink", (1.0, 0.22, 0.52), roughness=0.1, emission=(1.0, 0.22, 0.52), emission_strength=3.6),
        "amber": make_mat("GlowAmber", (1.0, 0.76, 0.22), roughness=0.1, emission=(1.0, 0.76, 0.22), emission_strength=3.2),
    }

    # 1. 第 1 節車頭 Car_0（局部原點在 (0,0,0)）
    car0_parts = build_car_body_parts("Car0", mats)
    car0_parts.extend([
        add_aero_nose("NoseFront", 4.45, mats["silver"], flip=False),
        add_box("FrontVisor", (2.15, 2.1, 0.72), (0, 5.65, 2.08), mats["glass"], bevel=0.08, rot=(-0.48, 0, 0)),
        add_box("HeadlightBar", (2.18, 0.14, 0.14), (0, 7.55, 1.18), mats["cyan"]),
    ])
    for sx in (-0.98, 0.98):
        car0_parts.append(add_box(f"FrontWing_{sx}", (0.26, 2.2, 0.10), (sx * 1.32, 6.0, 0.75), mats["cyan"], rot=(0, 0, sx * -0.18)))
    join_parts_at_origin(car0_parts, "Car_0")

    # 2. 第 2 節中車 Car_1（局部原點在 (0,0,0)）
    car1_parts = build_car_body_parts("Car1", mats)
    join_parts_at_origin(car1_parts, "Car_1")

    # 3. 第 3 節車尾 Car_2（局部原點在 (0,0,0)）
    car2_parts = build_car_body_parts("Car2", mats)
    car2_parts.extend([
        add_aero_nose("NoseRear", -4.45, mats["titanium"], flip=True),
        add_box("TailLightBar", (2.24, 0.16, 0.18), (0, -7.55, 1.24), mats["pink"]),
        add_box("TailGlowTop", (1.65, 0.12, 0.10), (0, -6.35, 2.28), mats["pink"]),
    ])
    join_parts_at_origin(car2_parts, "Car_2")

    # 4. 兩組獨立動態鉸接連接囊 Coupler_0 / Coupler_1
    join_parts_at_origin(build_coupler_parts("Cpl0", mats), "Coupler_0")
    join_parts_at_origin(build_coupler_parts("Cpl1", mats), "Coupler_1")

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORT] articulated cyber_maglev.glb: {os.path.getsize(OUT_PATH)/1024:.1f} KB")


if __name__ == "__main__":
    build_cyber_train()
