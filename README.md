# Frami S Xlife Planner

A browser-based planning tool for **Doka Frami S Xlife** wall formwork, in imperial units (ft-in, lbs, psf).
It's modeled on the look and workflow of the Trägerschalung / DokaXdek planners.

Open `index.html` in a browser. There's no build step and no server.

## What it does (v1)

- **Structure:** draw walls on a plan with a foot grid. Click points or type exact lengths (`24'6`, `24.5`, `294"`). Ortho is on by default and Shift toggles it. There's a rectangle tool for outside, centerline or inside dimensions. You can set thickness and pour height per wall, and undo/redo.
- **PDF Import:** load a CAD-exported PDF floor plan as an underlay. The scale is read from the drawing when it can be found, or picked from a list or calibrated by clicking two points. **Detect walls** finds pairs of parallel lines 6" to 30" apart and adds them as walls (joined at corners) for you to review. The Wall tool snaps to the drawing's line ends for tracing. Scanned PDFs have no line data, so they can only be traced.
- **Formwork:** lays out Frami S Xlife panels automatically on both faces of every wall:
  - panel widths 3'-0" … 6", limited by the permitted concrete pressure (1000 / 1200 / 1500 psf)
  - walls up to 9': upright 3', 4', 6' or 9' panels; taller walls use the 6" grid, with upright 9' panels and panels laid horizontally on top ("3 up, 1 down": 12' = three 3'x9' upright under one 3'x9' laid flat), up to 27'. Upright-only stacking is an option
  - job-built timber filler blocks, cut to width, for closures under 6" (bridged with universal walings and wedge clamps)
  - 90° corners (A011), hinged corners from 60° to 180° (A015), T-walls (A014) and lumber bulkheads with stop-end waler ties or universal walings (A016/A017)
  - plumbing accessories by the A005 spacing chart (struts 260/340/540, pipe braces 22'-40', bracing heads and clips, express anchors)
  - optional Frami bracket 60 walkways (A004) and crane-handled gangs with lifting hooks (A022)
  - pilasters (A013), single-sided pours up to 6' (A023) and overlaps onto existing walls (A018)
- **Columns:** Xlife panels with outside corners (A020 29A) or universal-panel pinwheels up to 32"x32" (29), with pedestal bracing from A024.
- **System Standards tab:** all 25 stamped sheets (A000–A024) as images (`sheets/`), each tagged with how the planner applies it.
  - an elevation view of each wall face
- **Material list:** panels, corners, filler blocks, wedge clamps, Frami clamps, walings, taper ties (by wall thickness), Super plates, plumbing struts and anchors, with Doka article numbers and weights. Export it as CSV (opens in Excel) or print it to PDF.
- Projects autosave in the browser and can be saved or opened as `.frami.json` files.

## Source data

All panel sizes, rules and article numbers come from *User Information Framed formwork Frami S Xlife*, 999803214 – 01/2026 (en-US), which is included in this repository under [`docs/reference/`](docs/reference/) as the original PDF and a searchable text version.
The PE-stamped *Frami S Xlife System Standards* (sheets A000–A024) are also in [`docs/reference/`](docs/reference/) as a reference. The extra clamps near corners and bulkheads come from sheet A010.
The rules live in `js/catalog.js`. The layout and material logic is in `js/engine.js`.

## Not yet covered

Universal-panel corners (A012), lumber overlaps and corners against existing walls (A018 27A, 27C–27F), mixed universal/standard columns (A020 29B), gang stacking walers (A019) and bias-cut shaft forms (A021) are reference only: open them in the System Standards tab.
Tie quantities are simplified estimates. Check every plan against the User Information and with a Doka technician.

## Files

- `index.html`: page layout
- `css/style.css`: styling
- `js/catalog.js`: Frami S Xlife article list and rules
- `js/engine.js`: corner detection, panel layout and material list
- `js/detect.js`: wall detection from PDF line work
- `js/sheets.js`: System Standards sheet list and how each sheet is used
- `sheets/`: sheet images rendered from the stamped PDF
- `docs/reference/`: the User Information and System Standards PDFs, with text versions
- `js/app.js`: drawing, views, PDF import and export
- `lib/`: pdf.js 3.11.174 (Apache-2.0), used to read PDF drawings in the browser
