# TableWild dice assets

The runtime loads the GLBs in `assets/dice/`. The editable Blender sources are in `assets/dice/blender/`. The source includes the body, bevel and engraving modifiers, the Boolean cutter mesh, and a hidden collection containing the editable text used to make those cutters. Edit a cutter directly or replace it with a mesh made from the edited text before exporting it.

## Build and export

Run from the repository root with Blender 5.3. Rebuild all generated face-reading dice from the script, or export a single edited source without regenerating the Blender file.

    blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/build-dice-set.py
    blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/build-dice-set.py -- --export d20
    node --test tests/dice-model.test.js tests/dice-set.test.js

The d4 uses the original tip-reading geometry and an independent exporter.

    blender -b --factory-startup --disable-autoexec assets/dice/blender/d4.blend --python-exit-code 1 -P tools/export-d4.py

## Asset format

- Each GLB contains a single untransformed mesh with separate plum body and lilac engraving materials. The renderer recolors the body for player colors. Keep positions and normals as packed float32 and triangle indices as unsigned 16-bit. No textures or animation tracks are needed.
- The face-reading dice have a `face_<label>` property for each engraved result. Each is a column-major rotation from model space to world space, with the selected face outward along world up and its glyph upright in the overhead view. The d4 uses the original `tip1` through `tip4` metadata. Keep the keys aligned with the actual engravings when editing the mesh.
- Standalone d10 faces are 1–10. A percentile roll uses `d10-tens` for 00–90 and `d10-ones` for 0–9, with 00 and 0 representing 100. Both render from the same authoritative percentile value.
- Register new GLBs in `server.js`. When the model is unavailable, confirm the procedural version still displays the same result. Check each exported pose overhead and test mixed, percentile, and large pools.
