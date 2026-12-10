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
- Model tab > Background > Image: upload / Shift+drop / Ctrl+V, uniform scale, move, rotate, opacity, flip. Behind the model and exported by default; "On top" is for tracing and is never exported.
- Batch tab: pick which parts (and added models) to render, and per part either "Cut hidden" (keeps only the pixels visible in the final render; a part sticking out through another stays where it shows) or "Whole" (rendered complete and alone). Same frame, transparent layers, ZIP export (+ full frame).

## Highlight lines in Batch (done)
Each batch row has **Part** (cut/whole), **Lines** (in part / separate / none) and **Line cut** (cut/whole). "Separate" exports `part_lines.png` (line highlights + edge lines only) that restacks on the part with Normal blending; optionally merged into one `lines.png`. Check the split math with `node test/unblend.test.mjs`.

## UI
Blockbench-style layout: menu bar with mode tabs, toolbar, outliner, viewport, side panel, status bar.

## Projects: save and autosave (done)
File menu: New, Open (Ctrl+O), Save (Ctrl+S), Save as (Ctrl+Shift+S). A `.mccandy` file holds the whole scene: look, pose, lights, camera, skin, .bbmodel objects, background image, output and batch settings. The scene is autosaved in the browser (IndexedDB) and restored on the next visit; a dot next to the name means the file on disk is out of date. Chrome/Edge overwrite the same file; Firefox, Safari and Brave (by default) download a new copy.

## Next
Blockbench-style model editing/import, bloom, presets save/load, skin by username, more passes.

three.js r170 vendored in `vendor/` (MIT).
