"""
Blender 5.3 精雕未來磁浮光軌列車「Neo-Citadis 2099」
匯出至 d:/00 AI folder/高雄輕軌/web/models/cyber_maglev.glb：
  - 3 節流線未來車廂（楔形空氣力學車頭＋貫穿青藍 LED 燈眉＋鈦銀消光金屬車身）
  - 全景深黑鏡面車窗＋兩側青藍全息光帶＋車頂能源散熱鰭片＋車底磁浮推進光環＋洋紅貫穿尾燈
  - 原點位於第 1 節車頭中心底部，朝 -Y（匯出 glTF Y-Up 後朝 -Z 前進！）
"""
import math
import os
import bpy
import bmesh

OUT_PATH = r"d:\00 AI folder\高雄輕軌\web\models\cyber_maglev.glb"


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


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
    """使用 bmesh 放樣楔形流線空氣力學子彈車頭"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    # 截面從車體銜接處往前收尖（y 方向）
    sgn = -1.0 if flip else 1.0
    # rings: (y_off, half_w_bot, half_w_top, z_bot, z_top)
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


def build_cyber_train():
    reset_scene()

    mat_titanium = make_mat("CyberTitanium", (0.14, 0.17, 0.24), roughness=0.22, metallic=0.82)
    mat_silver = make_mat("CyberSilver", (0.68, 0.76, 0.84), roughness=0.24, metallic=0.78)
    mat_glass = make_mat("CyberGlass", (0.03, 0.06, 0.12), roughness=0.06, metallic=0.92)
    mat_cyan = make_mat("GlowCyan", (0.35, 0.92, 1.0), roughness=0.1, emission=(0.35, 0.92, 1.0), emission_strength=3.8)
    mat_pink = make_mat("GlowPink", (1.0, 0.22, 0.52), roughness=0.1, emission=(1.0, 0.22, 0.52), emission_strength=3.6)
    mat_amber = make_mat("GlowAmber", (1.0, 0.76, 0.22), roughness=0.1, emission=(1.0, 0.76, 0.22), emission_strength=3.2)

    # Blender Y 軸：前方為 +Y（export_yup=True 轉 Three.js 後為 -Z 前進！）
    # 3 節車廂沿 -Y 排列（y = 0, -10.2, -20.4）
    car_ys = [0.0, -10.2, -20.4]
    for idx, cy in enumerate(car_ys):
        # 主車體（鈦銀雙色分層）
        add_box(f"BodyLow_{idx}", (2.84, 9.2, 1.05), (0, cy, 0.94), mat_titanium, bevel=0.12)
        add_box(f"BodyUp_{idx}", (2.64, 9.1, 1.52), (0, cy, 2.22), mat_silver, bevel=0.18)
        # 全景鏡面玻璃窗帶
        add_box(f"WinBand_{idx}", (2.72, 8.2, 0.95), (0, cy, 2.02), mat_glass, bevel=0.05)
        # 車頂流線散熱鰭片＋能源核心光條
        add_box(f"RoofPod_{idx}", (1.55, 6.8, 0.26), (0, cy, 3.06), mat_titanium, bevel=0.08)
        add_box(f"RoofGlow_{idx}", (0.28, 6.4, 0.08), (0, cy, 3.20), mat_cyan)
        # 兩側青藍全息光帶＋下方磁浮推進光翼
        for sx in (-1, 1):
            add_box(f"SideGlow_{idx}_{sx}", (0.06, 8.8, 0.11), (sx * 1.44, cy, 1.38), mat_cyan)
            add_box(f"MagSkirt_{idx}_{sx}", (0.34, 8.4, 0.22), (sx * 1.28, cy, 0.44), mat_titanium, bevel=0.05)
            add_box(f"MagThruster_{idx}_{sx}", (0.22, 8.0, 0.09), (sx * 1.18, cy, 0.28), mat_cyan)

        # 貫通車廂彈性連接囊
        if idx < 2:
            add_box(f"Bellows_{idx}", (2.25, 1.15, 2.25), (0, cy - 5.1, 1.72), mat_titanium, bevel=0.08)
            add_box(f"BellowsRing_{idx}", (2.34, 0.16, 2.32), (0, cy - 5.1, 1.72), mat_amber)

    # 第 1 節楔形空氣力學車頭（位於 +Y 前端）
    add_aero_nose("NoseFront", 4.55, mat_silver, flip=False)
    add_box("FrontVisor", (2.15, 2.1, 0.72), (0, 5.75, 2.08), mat_glass, bevel=0.08, rot=(-0.48, 0, 0))
    add_box("HeadlightBar", (2.18, 0.14, 0.14), (0, 7.65, 1.18), mat_cyan)
    for sx in (-0.98, 0.98):
        add_box(f"FrontWing_{sx}", (0.26, 2.2, 0.10), (sx * 1.32, 6.1, 0.75), mat_cyan, rot=(0, 0, sx * -0.18))

    # 第 3 節流線車尾＋洋紅貫穿尾燈
    add_aero_nose("NoseRear", -24.95, mat_titanium, flip=True)
    add_box("TailLightBar", (2.24, 0.16, 0.18), (0, -28.05, 1.24), mat_pink)
    add_box("TailGlowTop", (1.65, 0.12, 0.10), (0, -26.85, 2.28), mat_pink)

    # 合併為單一高效能 Mesh 匯出
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = "CyberMaglev2099"
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORT] cyber_maglev.glb: {os.path.getsize(OUT_PATH)/1024:.1f} KB")


if __name__ == "__main__":
    build_cyber_train()
