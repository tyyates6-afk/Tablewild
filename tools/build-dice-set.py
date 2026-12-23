"""Generate TableWild's face-reading dice with Blender 5.3.

Run with blender -b --factory-startup --python-exit-code 1 -P tools/build-dice-set.py.
The existing d4 assets are independent and are not opened or written.
"""
from itertools import combinations, product
from math import cos, sin, pi, sqrt, atan2
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1] / "assets/dice"
SOURCE = ROOT / "blender"
SOURCE.mkdir(parents=True, exist_ok=True)

KINDS = {
    "d6": (6, [str(n) for n in range(1, 7)]),
    "d8": (8, [str(n) for n in range(1, 9)]),
    "d10": (10, [str(n) for n in range(1, 11)]),
    "d12": (12, [str(n) for n in range(1, 13)]),
    "d20": (20, [str(n) for n in range(1, 21)]),
    "d10-tens": (10, [f"{n}0" for n in range(10)]),
    "d10-ones": (10, [str(n) for n in range(10)]),
}


def vertices(sides):
    phi = (1 + sqrt(5)) / 2
    points = []
    if sides in (6, 12):
        points.extend(product((-1, 1), repeat=3))
    if sides == 8:
        for axis in range(3):
            points.extend(tuple(sign if k == axis else 0 for k in range(3)) for sign in (-1, 1))
    if sides == 10:
        slope = (1 - cos(pi / 5)) / (1 + cos(pi / 5))
        points.extend((cos(i*pi/5), sin(i*pi/5), (-1)**i * 1.16 * slope) for i in range(10))
        points.extend(((0, 0, -1.16), (0, 0, 1.16)))
    if sides in (12, 20):
        for a, b in product((-1, 1), repeat=2):
            x, y = (a / phi, b * phi) if sides == 12 else (a, b * phi)
            points.extend(((0, x, y), (y, 0, x), (x, y, 0)))
    scale = max(Vector(point).length for point in points)
    return [Vector(point) / scale for point in points]


def supporting_faces(points):
    faces = {}
    for a, b, c in combinations(points, 3):
        normal = (b - a).cross(c - a)
        if normal.length < 1e-6:
            continue
        normal.normalize()
        if normal.dot(a) < 0:
            normal.negate()
        distances = [normal.dot(p - a) for p in points]
        if max(distances) > 1e-5:
            continue
        ids = tuple(i for i, distance in enumerate(distances) if abs(distance) < 1e-5)
        if ids in faces:
            continue
        center = sum((points[i] for i in ids), Vector()) / len(ids)
        u = (points[ids[0]] - center).normalized()
        v = normal.cross(u)
        ordered = sorted(ids, key=lambda i: atan2(v.dot(points[i] - center), u.dot(points[i] - center)))
        faces[ids] = (ordered, normal, center)
    return list(faces.values())


def number_faces(faces, labels):
    remaining = list(faces)
    for i in range(len(labels) // 2):
        a = remaining.pop(0)
        opposite = min(range(len(remaining)), key=lambda j: a[1].dot(remaining[j][1]))
        b = remaining.pop(opposite)
        assert a[1].dot(b[1]) < -.99999
        yield a, labels[i]
        yield b, labels[-i-1]


def material(name, color, roughness):
    item = bpy.data.materials.new(name)
    item.diffuse_color = color
    item.use_nodes = True
    shader = item.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Roughness"].default_value = roughness
    return item


def mesh_object(name, coords, polygons):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(coords, [], polygons)
    mesh.update()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(item)
    return item


def gltf(v):
    return Vector((v.x, v.z, -v.y))


def add_number(cutters, editable, points, face, label, lavender):
    ids, normal, center = face
    if len(ids) == 4 and all(abs((points[i] - center).length - (points[ids[0]] - center).length) < .001 for i in ids):
        up = ((points[ids[0]] + points[ids[1]]) * .5 - center).normalized()
    else:
        up = (max((points[i] - center for i in ids), key=lambda v: round(v.length, 6))).normalized()
    right = up.cross(normal).normalized()
    up = normal.cross(right).normalized()
    outline = [Vector((right.dot(points[i] - center), up.dot(points[i] - center))) for i in ids]

    font = bpy.data.curves.new("Engraving " + label, "FONT")
    font.body = label
    font.resolution_u = 3
    font.extrude = .05
    font.materials.append(lavender)
    text = bpy.data.objects.new(label + " editable text", font)
    editable.objects.link(text)
    evaluated = text.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    points2d = [v.co.copy() for v in mesh.vertices]
    x0, x1 = min(v.x for v in points2d), max(v.x for v in points2d)
    y0, y1 = min(v.y for v in points2d), max(v.y for v in points2d)
    xmid, ymid = (x0 + x1)/2, (y0 + y1)/2
    half_width, half_height = (x1-x0)/2, (y1-y0)/2
    # Fit the entire glyph bounds inside each polygon with room for the bevel.
    scale = float("inf")
    for a, b in zip(outline, outline[1:] + outline[:1]):
        edge = b - a
        outward = Vector((edge.y, -edge.x)).normalized()
        bound = abs(outward.x)*half_width + abs(outward.y)*half_height
        scale = min(scale, (outward.dot(a) - .035) / bound)
    scale *= .80 if len(ids) == 3 else .70
    # A narrow digit such as 1 should be the same height as the other labels.
    scale = min(scale, max(p.length for p in outline) * .66 / (y1 - y0))
    for v in points2d:
        v.x = (v.x - xmid) * scale
        v.y = (v.y - ymid) * scale
        v.z = .028 if v.z > 0 else -.019
    offset = len(cutters[0])
    cutters[0].extend(center + right*v.x + up*v.y + normal*v.z for v in points2d)
    cutters[1].extend(tuple(offset + i for i in p.vertices) for p in mesh.polygons)
    evaluated.to_mesh_clear()

    # Keep the source text so glyphs can be edited and used to rebuild cutters.
    text.rotation_euler = Matrix((right, up, normal)).transposed().to_euler()
    text.scale = (scale, scale, .47)
    text.location = center - right*xmid*scale - up*ymid*scale + normal*.0045
    text.hide_set(True)
    text.hide_render = True

    # World Y is the result normal. Overhead screen Y follows glyph up.
    axes = (gltf(right), gltf(normal), gltf(-up))
    return [round(axis[k], 8) for k in range(3) for axis in axes]


def clean_cutter(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    invalid = sum(not e.is_manifold for e in bm.edges)
    if invalid:
        raise ValueError(f"{obj.name}: {invalid} open or duplicate edges")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def export(name, die):
    evaluated = die.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = bpy.data.meshes.new_from_object(evaluated)
    mesh.calc_loop_triangles()
    assert len(mesh.materials) == 2 and len(mesh.loop_triangles) < 7500
    checks = bmesh.new()
    checks.from_mesh(mesh)
    assert all(edge.is_manifold for edge in checks.edges), name
    checks.free()
    asset = bpy.data.objects.new("TableWild " + name, mesh)
    for key in die.keys():
        if key.startswith("face_"):
            asset[key] = list(die[key])
    bpy.context.collection.objects.link(asset)
    bpy.ops.object.select_all(action="DESELECT")
    asset.select_set(True)
    bpy.context.view_layer.objects.active = asset
    bpy.ops.export_scene.gltf(filepath=str(ROOT / (name + ".glb")), export_format="GLB",
        use_selection=True, export_extras=True, export_texcoords=False, export_tangents=False,
        export_animations=False, export_cameras=False, export_lights=False)
    return len(mesh.loop_triangles)


def build(name, sides, labels):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    plum = material("Midnight Plum", (.0176419597, .0109600946, .0307134595, 1), .4)
    lavender = material("Lilac Inlay", (.693871975, .577580571, 1, 1), .4)
    points = vertices(sides)
    faces = supporting_faces(points)
    assert len(faces) == sides
    die = mesh_object(name.upper(), points, [face[0] for face in faces])
    die.data.materials.append(plum)
    bevel = die.modifiers.new("Soft bevels", "BEVEL")
    bevel.width = .025
    bevel.segments = 4
    editable = bpy.data.collections.new("Editable numeral sources")
    bpy.context.scene.collection.children.link(editable)
    cutters = ([], [])
    for face, label in number_faces(faces, labels):
        die["face_" + label] = add_number(cutters, editable, points, face, label, lavender)

    cutter = mesh_object("Engraving cutters", *cutters)
    cutter.data.materials.append(lavender)
    clean_cutter(cutter)
    cutter.hide_render = True
    cutter.hide_set(True)
    cutter.display_type = "WIRE"
    engrave = die.modifiers.new("Cut and color numerals", "BOOLEAN")
    engrave.operation = "DIFFERENCE"
    engrave.object = cutter
    engrave.material_mode = "TRANSFER"
    bpy.context.view_layer.objects.active = die
    die.select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                viewport = area.spaces.active
                viewport.shading.color_type = "MATERIAL"
                viewport.region_3d.view_distance = 3.4
                viewport.region_3d.view_rotation = Vector((2, -3, 2)).to_track_quat("Z", "Y")

    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / (name + ".blend")), compress=True)
    return export(name, die)


args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
if args:
    if len(args) != 2 or args[0] != "--export" or args[1] not in KINDS:
        raise ValueError("Pass -- --export with a face-reading die filename stem")
    name = args[1]
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE / (name + ".blend")))
    print(name, export(name, bpy.data.objects[name.upper()]), "triangles")
else:
    for name, kind in KINDS.items():
        print(name, build(name, *kind), "triangles")

