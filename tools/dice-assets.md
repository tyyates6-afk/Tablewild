# Tablewild dice assets

Run from the repository root with Blender 5.3. Pass the source file as an absolute path.

    blender -b --factory-startup --disable-autoexec "PATH/TO/Tablewild D4 - Tip Read.blend" --python-exit-code 1 -P tools/export-d4.py
    node --test tests/dice-model.test.js

The exporter reads object D4, evaluates its bevel and Boolean modifiers, centers it on the four original corners and scales its outer radius to one. It exports only the evaluated die, leaving the cutter, lights and camera behind. The blend file is never saved.

## Adding another die

1. Adapt the object name, center calculation and output filename. Keep a single untransformed mesh in glTF Y-up coordinates. Keep the body first and the engraved material second. Use uncompressed, tightly packed float32 positions and normals and unsigned 16-bit triangle indices. The lightweight loader handles only this profile.
2. Register the GLB in server.js. Use a relative module URL so static hosting works under a subdirectory. Keep the procedural die for missing assets and unavailable WebGL.
3. The D4 object property `Corner values` maps vertex indices 0 through 3 to results 3, 1, 4, 2. The exporter stores four column-major rotation matrices in the GLB node extras (tip1 through tip4). Each puts the matching tip at the top and shows two of its three matching engravings. Recheck the property if the vertex order changes. For other dice, align the winning face and its upright direction instead.
4. Drive orientation only from the individual die value. Keep modifiers, dropped dice, colors and visibility in the existing roll pipeline. Check all faces in Chrome at rest, then update the geometry regression measurements only after verifying the actual glyphs. Test mixed rolls and WebGL-disabled fallback.
