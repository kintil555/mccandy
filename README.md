# mccandy

Browser-based Minecraft thumbnail renderer (three.js, no build step).

## Run
`python3 -m http.server` in this folder, open http://localhost:8000. Deploy as-is on GitHub Pages.

## Done (phase 1 of 2)
- 3D player: classic/slim, 64x64 + legacy 64x32 skins, overlay layers, per-part pose + presets, orbit camera, FOV, dutch roll
- Lights (max 6): point / spot / sun, color, intensity, distance, draggable on viewport
- Per-light inner glow (adapts to light color/direction) and gradient glow (brighter near the light)
- Line highlights: additive edge lines on the side facing the light, inner edges, tint
- Hard (unblurred) shadows: opacity, distance gradient, floor catcher
- Color correction: exposure, contrast, saturation, vibrance, hue, temperature, tint, gamma, vignette
- PNG export up to 3840 px wide; "Transparent" checkbox exports an alpha background (glow kept as soft alpha) without changing the preview background

## Phase 2 (done: bloom, save/load preset JSON, closer default camera)
## .bbmodel import (done)
Model tab > "Add .bbmodel…" or drop the file on the viewport. Multiple models allowed; geometry + textures only (cubes, meshes, box/per-face UV, double-sided); animations ignored.

## Duplicate (done)
Select a light or an added .bbmodel, then Ctrl+D, the viewport Duplicate button, or the copy icon in the list. Del removes it. Copies are offset 0.6 and keep pose/transform; max 6 lights.

## Reference image + Batch (done)
- Model tab > Reference image: load / Shift+drop / Ctrl+V, opacity, scale, move, rotate, flip. Preview only, never exported.
- Batch tab: each body part (and added model) rendered on its own transparent layer in the same frame, exported as a ZIP (+ full frame). "Cut hidden parts" keeps only the pixels visible in the final render: covered areas are cut, a part sticking out through another is kept where it shows. Off = each part whole and alone.

## Next
Blockbench-style model editing/import, bloom, presets save/load, skin by username, more passes.

three.js r170 vendored in `vendor/` (MIT).
