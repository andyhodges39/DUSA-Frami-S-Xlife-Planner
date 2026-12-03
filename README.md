# Frami S Xlife Planner

A browser-based planning tool for **Doka Frami S Xlife** wall formwork, in imperial units (ft-in, lbs, psf).
It's modeled on the look and workflow of the Trägerschalung / DokaXdek planners.

Open `index.html` in a browser. There's no build step and no server.

## What it does (v1)

- **Structure:** draw walls on a plan with a foot grid. Click points or type exact lengths (`24'6`, `24.5`, `294"`). Ortho is on by default and Shift toggles it. There's a rectangle tool for outside, centerline or inside dimensions. You can set thickness and pour height per wall, and undo/redo.
- **Formwork:** lays out Frami S Xlife panels automatically on both faces of every wall:
  - panel widths 3'-0" … 6", limited by the permitted concrete pressure (1000 / 1200 / 1500 psf)
  - vertical stacking of 3', 4', 6' and 9' panels up to 27'
  - job-built timber filler blocks, cut to width, for closures under 6" (bridged with universal walings and wedge clamps)
  - 90° corners with a Frami S Xlife inside corner and a Frami S outside corner
  - an elevation view of each wall face
- **Material list:** panels, corners, filler blocks, wedge clamps, Frami clamps, walings, taper ties (by wall thickness), Super plates, plumbing struts and anchors, with Doka article numbers and weights. Export it as CSV (opens in Excel) or print it to PDF.
- Projects autosave in the browser and can be saved or opened as `.frami.json` files.

## Source data

All panel sizes, rules and article numbers come from *User Information Framed formwork Frami S Xlife*, 999803214 – 01/2026 (en-US), which is included in this repository.
The rules live in `js/catalog.js`. The layout and material logic is in `js/engine.js`.

## Not yet covered

Acute/obtuse corners, T-junctions, bulkheads/stop-ends, columns, footings, the 8'-0"x9'-0" panel, horizontal panel use, universal-panel corners, lifting accessories and platforms.
Tie quantities are simplified estimates. Check every plan against the User Information and with a Doka technician.

## Files

- `index.html`: page layout
- `css/style.css`: styling
- `js/catalog.js`: Frami S Xlife article list and rules
- `js/engine.js`: corner detection, panel layout and material list
- `js/app.js`: drawing, views and export
