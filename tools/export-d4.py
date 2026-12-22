"""Run with Blender -b --factory-startup --disable-autoexec INPUT.blend -P tools/export-d4.py."""
from pathlib import Path
import bpy
from mathutils import Vector

target = Path(__file__).resolve().parents[1] / "assets/dice/d4.glb"
source = bpy.data.objects["D4"]
evaluated = source.evaluated_get(bpy.context.evaluated_depsgraph_get())
mesh = bpy.data.meshes.new_from_object(evaluated)
center = sum((v.co for v in source.data.vertices), Vector()) / 4
radius = max((v.co - center).length for v in mesh.vertices)
for v in mesh.vertices:
    v.co = (v.co - center) / radius
mesh.update()
die = bpy.data.objects.new("Tablewild D4", mesh)
bpy.context.collection.objects.link(die)
bpy.ops.object.select_all(action='DESELECT')
die.select_set(True)
bpy.context.view_layer.objects.active = die
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True,
                          export_texcoords=False, export_tangents=False, export_animations=False,
                          export_cameras=False, export_lights=False)
