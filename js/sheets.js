/* Frami S Xlife System Standards (Doka USA, PE-stamped, sheets A000-A024): what each sheet covers
 * and how the planner uses it. Images are in sheets/ (rendered from the stamped PDF in the repository).
 */
(function (root) {
  'use strict';
  // status: 'auto' = applied automatically, 'part' = partly applied, 'ref' = reference only
  root.FramiSheets = [
    { no: 'A000', title: 'Cover sheet', status: 'ref', note: 'Title sheet of the PE-stamped Frami S Xlife System Standards.' },
    { no: 'A001', title: 'Index of sheets', status: 'ref', note: 'List of all standard sheets.' },
    { no: 'A002', title: 'General safety notes', status: 'ref', note: 'General notes and design basis (1,000 psf concrete pressure unless noted). Read before using any detail.' },
    { no: 'A003', title: 'System components', status: 'auto', note: 'Panels, corners and accessories. The material list uses these components and article numbers.' },
    { no: 'A004', title: 'Bracing and walkway attachment', status: 'auto', note: 'Frami bracket 60 working platform (Formwork tab, Walkway): brackets 6\'-0" o/c at 25 psf or 4\'-0" o/c at 50 psf, planks and guardrail by the contractor, Handrail clamps S at open ends. Bracing head EB on the struts.' },
    { no: 'A005', title: 'Plumbing and bracing', status: 'auto', note: 'Strut and pipe brace spacing chart by height and wind (10 or 15 psf). Struts 260/340/540 and Pipe braces 22\'-40\' with heads, shoes and bracing clips. Shown as S and P in the elevation.' },
    { no: 'A006', title: 'Doka express anchor', status: 'auto', note: 'One Doka express anchor and coil for every strut shoe and bracing clip. Min. 3,000 psi concrete.' },
    { no: 'A007', title: 'Joining panels and form ties', status: 'auto', note: 'Wedge clamps at panel joints, taper ties by wall thickness with Super plates.' },
    { no: 'A008', title: 'Fillers', status: 'part', note: 'Closures use job-built timber filler blocks with Frami adjustable clamps, universal walings 0.70m and wedge clamps (detail 14R). Steel fillers are not used.' },
    { no: 'A009', title: 'Job-built fillers', status: 'auto', note: 'Job-built filler blocks, cut to width and running the full form height.' },
    { no: 'A010', title: 'Increased tensile loads', status: 'auto', note: 'One extra wedge clamp on 6\' and 9\' joints within 6\'-0" of a corner or bulkhead.' },
    { no: 'A011', title: '90° corners', status: 'auto', note: 'Inside corner 1\'-0" legs and Frami S outside corner. Outside panel sized by wall thickness with a closure filler and a 0.70m waling. Clamps and clips from the chart.' },
    { no: 'A012', title: 'Corners with universal panels', status: 'ref', note: 'Alternative corner method using Xlife universal panels on the 2" hole grid. The planner uses the A011 corner; use this sheet where a universal-panel corner is preferred.' },
    { no: 'A013', title: 'Pilasters', status: 'auto', note: 'Pilaster tool: 2 pilaster panels, a front panel 1\'-0" to 2\'-0" wide, fixing bolts and Super plates by height (8" to 20" deep). Up to 24" deep with outside corners (21C).' },
    { no: 'A014', title: 'T-walls', status: 'auto', note: 'Two inside corners at the stem. Back-face panel with fillers and a 0.70m waling or WS10 waling.' },
    { no: 'A015', title: 'Hinged corners', status: 'auto', note: 'Corners from 60° to 180°: hinged inside corner I and hinged outside corner A, clamps and 1.25m walings from chart 23C.' },
    { no: 'A016', title: 'Bulkheads', status: 'auto', note: 'Lumber bulkhead by others. Up to 18": stop-end waler ties. 18" to 30": universal walings with fixing bolts and Super plates.' },
    { no: 'A017', title: 'Bulkhead elevations', status: 'auto', note: 'Stop-end waler tie and waling positions by bulkhead height, drawn in the elevation.' },
    { no: 'A018', title: 'Overlaps', status: 'part', note: 'Wall ends can be set to "Overlap existing wall" (details 27/27B): extra ties by height, 1.25m walings and a water seal by others. Lumber overlaps and corners against existing walls (27A, 27C-27F) are for reference.' },
    { no: 'A019', title: 'Gang elevation and stacking', status: 'part', note: 'Wedge clamps at stacking joints are counted. Gang walings at stacking joints (Frami, Framax, WS10 or C5 channel) follow the working drawings.' },
    { no: 'A020', title: 'Columns', status: 'auto', note: 'Column tool: Xlife panels with outside corners for 6", 12", 18" and 24" sides (29A), or four universal panels up to 32"x32" on the 2" grid (29). 1,650 psf concrete pressure. Optional 3/4" chamfer ledge.' },
    { no: 'A021', title: 'Bias-cut corner and shaft forms', status: 'ref', note: 'Shaft formwork with Framax bias-cut corners I. Not laid out automatically: plan shafts from this sheet.' },
    { no: 'A022', title: 'Lifting by crane', status: 'auto', note: 'Crane-handled gangs (Formwork tab, Handling): gang size limited to 2 lifting hooks (1,100 lbs each, about 270 sq ft). Lifting hooks and a 4-part chain are listed.' },
    { no: 'A023', title: 'Single-sided pedestals and grade beams', status: 'auto', note: 'Walls can be formed on one face only, up to 6\'-0": panels laid down up to 3\'-0", adjusting struts 120, Struts 260 or 340 and bracing clips by pour height. No form ties.' },
    { no: 'A024', title: 'Low columns and pedestals', status: 'auto', note: 'Columns up to 9\'-0": 2 adjusting struts or Struts 260 with bracing clips. None needed for pedestals 2\'-0" wide or more and up to 4\'-0" high.' }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
