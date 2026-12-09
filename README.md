# Illustrate

A single-file vector editor with 3D effects. Open `index.html` in a modern browser. No build step.
Pathfinder and objects-on-path use Paper.js, loaded from a CDN, so those need an internet connection.

## Tools
- Selection (V), direct selection of anchors and handles (A), magic wand by fill (W), lasso / marquee (Q)
- Rectangle (R), ellipse (E), polygon and star (G), line (L), text (T)
- Pen with anchors and curves (P): click for corners, drag for curves, Enter to finish, click the first anchor to close
- Pencil / blob / bristle brush (B) with smoothed strokes

## Objects and organisation
- Clipping masks (Ctrl+7 / Ctrl+Alt+7), shift-click multi-select
- Pathfinder: unite, minus front, intersect, exclude, divide
- Objects on path: place the selected objects evenly along a path
- Smart snapping to edges and centres of other objects while moving
- Layers: visibility, lock, rename, move selection between layers
- Artboards: several per file, presets for web, Instagram, A4 and mobile; export the active one

## Colour and type
- RGB or CMYK colour entry, two-colour or multi-stop gradients
- Font family, weight and tracking for text

## Effects
- Drop shadow, inner shadow, bevel with specular highlight, extrude (3D depth and angle)

## Files
- Undo / redo, autosave in localStorage, demo scene
- Export SVG and PNG (active artboard)
