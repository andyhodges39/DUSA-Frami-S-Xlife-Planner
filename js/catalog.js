/* Frami S Xlife catalog and rules.
 * Source: Doka "User Information Framed formwork Frami S Xlife", 999803214 - 01/2026 (en-US).
 * All lengths in inches, weights in lbs. Page numbers refer to that booklet.
 */
(function (root) {
  'use strict';

  // Panel widths (p. 18) and heights used in the planner.
  var PANEL_WIDTHS = [36, 30, 24, 18, 12, 6];
  var PANEL_HEIGHTS = [108, 72, 48, 36];

  // Article list (pp. 103-108). Key -> {name, art, lbs}
  var A = {};
  function add(key, name, art, lbs) { A[key] = { key: key, name: name, art: art, lbs: lbs }; }

  // Frami S Xlife panels: [width][height] = [article, lbs]
  var panelData = {
    108: { 36: ['588801500', 181.0], 30: ['588802500', 159.0], 24: ['588803500', 145.0], 18: ['588804500', 116.0], 12: ['588805500', 95.5], 6: ['588806500', 63.5] },
    72: { 36: ['588811500', 135.0], 30: ['588812500', 109.0], 24: ['588813500', 98.8], 18: ['588814500', 80.2], 12: ['588815500', 65.3], 6: ['588816500', 41.9] },
    48: { 36: ['588854500', 94.8], 30: ['588855500', 75.8], 24: ['588856500', 66.1], 18: ['588857500', 55.1], 12: ['588858500', 46.1], 6: ['588859500', 29.3] },
    36: { 36: ['588821500', 69.4], 30: ['588822500', 61.3], 24: ['588823500', 53.1], 18: ['588824500', 45.2], 12: ['588825500', 37.5], 6: ['588826500', 21.8] }
  };
  PANEL_HEIGHTS.forEach(function (h) {
    PANEL_WIDTHS.forEach(function (w) {
      var d = panelData[h][w];
      add('panel_' + w + 'x' + h, 'Frami S Xlife panel ' + fmtFI(w) + 'x' + fmtFI(h), d[0], d[1]);
    });
  });

  var insideCorner = { 108: ['588817500', 138.0], 72: ['588818500', 94.1], 48: ['588861500', 67.2], 36: ['588819500', 52.5] };
  var outsideCorner = { 108: ['588827000', 54.0], 72: ['588828000', 35.5], 48: ['588862000', 24.3], 36: ['588829000', 17.4] };
  PANEL_HEIGHTS.forEach(function (h) {
    add('ic_' + h, 'Frami S Xlife inside corner 1\'-0"x' + fmtFI(h), insideCorner[h][0], insideCorner[h][1]);
    add('oc_' + h, 'Frami S outside corner ' + fmtFI(h), outsideCorner[h][0], outsideCorner[h][1]);
  });

  // Hinged corners for acute/obtuse angles (pp. 44-45, System Standards A015), galvanized
  var hingedI = { 108: ['588831500', 162.0], 72: ['588832500', 109.0], 48: ['588863500', 76.5], 36: ['588833500', 60.4] };
  var hingedA = { 108: ['588894000', 65.0], 72: ['588893000', 43.0], 48: ['588892000', 28.9], 36: ['588891000', 20.9] };
  PANEL_HEIGHTS.forEach(function (h) {
    add('hi_' + h, 'Frami S hinged inside corner I galv. ' + fmtFI(h), hingedI[h][0], hingedI[h][1]);
    add('ha_' + h, 'Frami S hinged outside corner A galv. ' + fmtFI(h), hingedA[h][0], hingedA[h][1]);
  });

  // Steel fillers [width][height]
  var fillers = {
    2: { 108: ['588842000', 22.5], 72: ['588845000', 15.0], 48: ['588866000', 11.0], 36: ['588848000', 9.7] },
    1.5: { 108: ['588843000', 20.9], 72: ['588846000', 13.9], 48: ['588867000', 10.4], 36: ['588849000', 8.6] },
    1: { 108: ['588844000', 15.4], 72: ['588847000', 9.3], 48: ['588868000', 7.5], 36: ['588850000', 6.4] }
  };
  var fillerLabel = { 2: '2"', 1.5: '1 1/2"', 1: '1"' };
  [2, 1.5, 1].forEach(function (w) {
    PANEL_HEIGHTS.forEach(function (h) {
      add('filler_' + w + 'x' + h, 'Frami S steel filler ' + fillerLabel[w] + 'x' + fmtFI(h), fillers[w][h][0], fillers[w][h][1]);
    });
  });

  add('wedge', 'Frami wedge clamp', '588441000', 2.4);
  add('stopend', 'Frami stop-end waler tie 15-45cm', '588498000', 19.4);
  add('clamp', 'Frami clamp', '588433000', 2.6);
  add('adjclamp', 'Frami adjustable clamp', '588436000', 7.9);
  add('clip', 'Frami clip', '588434000', 0.57);
  add('waling070', 'Frami universal waling 0.70m', '588439000', 8.2);
  add('waling125', 'Frami universal waling 1.25m', '588440000', 14.1);
  add('fxwaling150', 'Framax S universal waling 1.50m', '588520000', 39.2);
  add('ws10', 'Multi-purpose waling WS10 Top50 6\'-0"', '581603000', 82.2);
  add('fixbolt', 'Frami universal fixing bolt 5-12cm', '588479000', 0.95);
  add('tt32', 'Taper tie 3/4"-1"x32" & 15.0mm ends', '585820000', 3.7);
  add('tt38', 'Taper tie 3/4"-1"x38" & 15.0mm ends', '585821000', 4.9);
  add('tt44', 'Taper tie 3/4"-1"x44" & 15.0mm ends', '585822000', 6.0);
  add('tt52', 'Taper tie 3/4"-1"x52" & 15.0mm ends', '585823000', 7.1);
  add('superplate', 'Super plate 15.0', '581966000', 2.2);
  add('strut260', 'Plumbing strut 260 IB', '588437500', 28.2);
  add('strut340', 'Plumbing strut 340 IB EF', '588247500', 32.8);
  add('strut540', 'Plumbing strut 540 IB EF', '588250500', 63.7);
  add('propshoe', 'Prop shoe EB', '588245500', 4.0);
  add('strutheadeb', 'Strut head EB', '588945000', 3.1);
  add('strutshoeeb', 'Strut shoe EB', '588946000', 2.1);
  add('bracingclip', 'Frami bracing clip', '588495000', 1.5);
  add('pipebrace1221', 'Pipe brace 12\'-0"-21\'-0"', '585091000', 160.0);
  add('pipebrace2240', 'Pipe brace 22\'-0"-40\'-0"', '585092000', 410.0);
  add('pipeshoe', 'Pipe brace shoe S', '585088500', 6.4);
  add('speedbolt', 'Speed bolt 3/4"x4"', '585650000', 0.64);
  add('speednut', 'Speed nut 3/4"', '585652000', 0.2);
  add('bracinghead', 'Frami S bracing head EB', '588853500', 8.6);
  add('anchor', 'Doka express anchor 16x125mm', '588631000', 0.68);
  add('coil', 'Doka coil 16mm', '588633000', 0.02);
  // Pilaster panels (A013), universal panels (A012, A018, A020), column accessories (A020, A024)
  [[108, '588838500', 206.0], [72, '588839500', 144.0], [48, '588865500', 99.6], [36, '588840500', 78.9]].forEach(function (r) {
    add('pil_' + r[0], 'Frami S Xlife pilaster panel ' + fmtFI(r[0]), r[1], r[2]);
  });
  [[108, '588807500', 237.0], [72, '588808500', 162.0], [48, '588860500', 107.0], [36, '588809500', 83.8], [24, '588810500', 56.2]].forEach(function (r) {
    add('upanel_' + r[0], 'Frami S Xlife universal panel 3\'-0"x' + fmtFI(r[0]), r[1], r[2]);
  });
  add('triledge', 'Frami S frontal triangular ledge 3/4" 9\'-0"', '588878000', 3.7);
  add('adjstrut120', 'Adjusting strut 120 IB', '588248500', 16.8);
  A['seal'] = { key: 'seal', name: 'Horizontal water seal at overlap (by others), linear ft', art: '', lbs: 0, sort: 0, unit: 'LF' };
  // Working platform (A004 detail 1) and crane handling (A022)
  add('bracket60', 'Frami bracket 60', '588442000', 17.0);
  add('handrailclamp', 'Handrail clamp S', '580470000', 25.4);
  add('liftinghook', 'Frami lifting hook', '588438000', 16.5);
  add('chain4', 'Doka 4-part chain 3.20m', '588620000', 33.1);
  // Site-provided walkway lumber (A004 detail 1, UI p. 68), quantity in linear feet
  A['wk_plank'] = { key: 'wk_plank', name: 'Scaffold plank 2x10 (site-provided), linear ft', art: '', lbs: 0, sort: 1, unit: 'LF' };
  A['wk_rail'] = { key: 'wk_rail', name: 'Guardrail 2x4 (site-provided), linear ft', art: '', lbs: 0, sort: 2, unit: 'LF' };
  A['wk_mid'] = { key: 'wk_mid', name: 'Midrail / toe-board 1x6 (site-provided), linear ft', art: '', lbs: 0, sort: 3, unit: 'LF' };

  // Job-built filler block (dimensional lumber / plywood), cut to width. Not a Doka article.
  // Framax S bias-cut corner I (A021 detail 32, UI pp. 39-41): a steel stripping corner for shaft insides.
  // Each leg is 12" (30 cm), so it closes the inside corner like an Xlife inside corner and the outside
  // panel joints line up the same way. Stripping play: 1 1/8" (30 mm) and 2 1/4" (60 mm).
  // Joined to the Frami panels with Framax quick-acting clamps RU + Frami profile adapters, tied with
  // Frami tie-adapters. 1.35 m units go with 3'-0" and 4'-0" panels (4 clamps RU), 2.70 m with 6'-0" and
  // 9'-0" panels (6 clamps RU). One stripping spindle I with ratchet for every 2 corners.
  var BIAS_LEG = 12;
  function biasLeg() { return BIAS_LEG; }
  A['bc_270'] = { key: 'bc_270', name: 'Framax S bias-cut corner I 2.70m', art: '588527000', lbs: 388, sort: 6 };
  A['bc_135'] = { key: 'bc_135', name: 'Framax S bias-cut corner I 1.35m', art: '588528000', lbs: 207, sort: 5 };
  A['bc_spindle'] = { key: 'bc_spindle', name: 'Framax stripping spindle I with ratchet', art: '588653000', lbs: 12.1, sort: 4 };
  A['bc_ruclamp'] = { key: 'bc_ruclamp', name: 'Framax quick-acting clamp RU', art: '588153400', lbs: 6.8, sort: 3 };
  A['bc_profad'] = { key: 'bc_profad', name: 'Frami profile adapter for bias-cut corner I', art: '588491000', lbs: 1.3, sort: 2 };
  A['bc_shoe'] = { key: 'bc_shoe', name: 'Frami panel shoe (inside shaft, at least 2 per side)', art: '588490000', lbs: 2.9, sort: 0.8 };
  A['bc_bolt'] = { key: 'bc_bolt', name: 'Hexagon bolt ISO 4019 M16x45 8.8 galv. + hexagon nut ISO 4032 M16 (stacking bias-cut corners)', art: '', lbs: 0.25, sort: 0.5 };
  A['bc_tiead'] = { key: 'bc_tiead', name: 'Frami tie-adapter for bias-cut corner I', art: '588492000', lbs: 1, sort: 1 };
  function biasCornerKey(h) { return h <= 48 + 1e-6 ? 'bc_135' : 'bc_270'; }
  function biasCornerClamps(h) { return h <= 48 + 1e-6 ? 4 : 6; }
  function fillerBlockKey(w, h) {
    var key = 'fb_' + w + 'x' + h;
    if (!A[key]) A[key] = { key: key, name: 'Filler block ' + fmtFI(w) + ' x ' + fmtFI(h) + ' (job-built timber)', art: '', lbs: 0, sort: w * 1000 + h };
    return key;
  }

  // Lumber bulkhead (job-built, by others), System Standards A016/A017
  function lumberKey(t, h) {
    var key = 'lb_' + t + 'x' + h;
    if (!A[key]) A[key] = { key: key, name: 'Lumber bulkhead ' + fmtFI(t) + ' wall x ' + fmtFI(h) + ' (job-built, by others)', art: '', lbs: 0, sort: t * 1000 + h };
    return key;
  }

  // Universal waling bulkhead (System Standards A016 detail 25, per 9'-0" of form height):
  // up to 16": 3 Frami walings 0.70m, 24": 5 Frami 1.25m, 28": 4 Framax 1.50m, 30": 5 Framax 1.50m; 2 fixing bolts each.
  function bulkheadWalings(t) {
    if (t <= 16) return { key: 'waling070', n: 3 };
    if (t <= 24) return { key: 'waling125', n: 5 };
    if (t <= 28) return { key: 'fxwaling150', n: 4 };
    if (t <= 30) return { key: 'fxwaling150', n: 5 };
    return null;
  }

  // Hinged corner set: Frami clamps for both vertical joints, by height and the width of the panel next to it (A015 23C)
  function hingedClamps(h, panelW) {
    var t2 = { 36: 4, 48: 4, 72: 6, 108: 8 }, t3 = { 36: 4, 48: 6, 72: 8, 108: 12 };
    return (panelW <= 24 ? t2 : t3)[h];
  }
  // Universal walings 1.25m per hinged corner side (A015 23C)
  function hingedWalings(h) { return h >= 108 ? 8 : 4; }

  // 90° corner (A011 details 20-20E): max. width of the outside panel next to the outside corner, by wall thickness
  function outsideCornerPanelMax(t) {
    if (t <= 16) return 24;
    if (t <= 20) return 30;
    return 36;
  }

  // Inter-panel connection: Frami wedge clamps per vertical joint, upright panels (p. 21)
  function clampsPerVerticalJoint(h) { return h >= 108 ? 3 : 2; }
  // Wedge clamps along a horizontal joint (stacked panels), by panel width (p. 21 horizontal table)
  function clampsPerHorizontalJoint(w) { return w >= 24 ? 2 : 1; }

  // Frami stop-end waler ties 15-45cm per bulkhead panel, upright, by height (p. 48).
  // Wall thickness 6" to 18". Single panels not part of a gang need at least 2.
  function stopEndTies(h) { return h >= 108 ? 3 : h >= 48 ? 2 : 1; }

  // Tie levels per panel height (p. 18 system grid; 9' panels need only 2 ties in the vertical, p. 23).
  function tieLevels(h) { return h >= 72 ? 2 : 1; }

  // Taper tie length by wall thickness (p. 23)
  function taperTieKey(t) {
    if (t <= 12) return 'tt32';
    if (t <= 18) return 'tt38';
    if (t <= 24) return 'tt44';
    if (t <= 30) return 'tt52';
    return null;
  }

  // Max panel width by permitted fresh-concrete pressure (p. 17)
  var PRESSURE_CLASSES = [
    { psf: 1000, kn: 48, maxWidth: 36 },
    { psf: 1200, kn: 58, maxWidth: 30 },
    { psf: 1500, kn: 72, maxWidth: 24 }
  ];

  // Steel filler combinations in 1/2" increments (pp. 26-29)
  var FILLER_COMBOS = {
    1: [1], 1.5: [1.5], 2: [2], 2.5: [1, 1.5], 3: [1, 2], 3.5: [1.5, 2],
    4: [2, 2], 4.5: [1, 1.5, 2], 5: [1.5, 1.5, 2], 5.5: [1.5, 2, 2]
  };

  // Vertical stacking combinations, bottom -> top (pp. 25, 54-57)
  var STACKS = [
    [36], [48], [72], [48, 48], [108], [72, 36], [72, 48], [108, 36], [72, 72],
    [108, 48], [108, 72], [108, 108], [108, 108, 36], [108, 108, 48], [108, 108, 72], [108, 108, 108]
  ];

  // Outside corner: Frami clamps (and clips) per corner by height and wall thickness (p. 33)
  function outsideCornerClamps(h, t) {
    var col = t <= 16 ? 0 : t <= 24 ? 1 : 2;
    var table = { 36: [4, 4, 4], 48: [6, 6, 6], 72: [6, 8, 8], 108: [10, 12, 12] };
    var clips = (col === 2 && h >= 72) ? 4 : 0;
    return { clamps: table[h][col], clips: clips };
  }

  // Plumbing accessories, System Standards A005 detail 3 / UI p. 59.
  // Max influence width (o/c) per strut and per pipe brace at 10 psf / 15 psf.
  // Each position: strut + shoe + head + Frami bracing clip (A005 detail 3B), anchored with Doka express anchors.
  var BRACE_TABLE = [
    { ft: 6,  strut: 260, s: [108, 72] },
    { ft: 9,  strut: 260, s: [108, 72] },
    { ft: 12, strut: 340, s: [144, 108] },
    { ft: 15, strut: 540, s: [180, 120] },
    { ft: 18, strut: 540, s: [126, 81] },
    { ft: 21, strut: 340, s: [144, 108], pb: [144, 108] },
    { ft: 22, strut: 340, s: [144, 108], pb: [144, 108] },
    { ft: 24, strut: 340, s: [126, 81], pb: [144, 108] },
    { ft: 27, strut: 540, s: [144, 108], pb: [144, 108] }
  ];
  function bracing(height, windPsf) {
    var col = windPsf <= 10 ? 0 : 1;
    var ft = height / 12, row = null;
    for (var i = 0; i < BRACE_TABLE.length; i++) if (ft <= BRACE_TABLE[i].ft + 1e-6) { row = BRACE_TABLE[i]; break; }
    if (!row) return null;
    var strut = { 260: ['strut260', 'strutheadeb', 'strutshoeeb', 'bracingclip'],
                  340: ['strut340', 'propshoe', 'bracinghead', 'bracingclip'],
                  540: ['strut540', 'propshoe', 'bracinghead', 'bracingclip'] }[row.strut];
    var r = { label: (row.strut === 260 ? 'Plumbing strut 260' : 'Strut ' + row.strut), parts: strut, influence: row.s[col], anchors: 2, rowFt: row.ft };
    if (row.pb) r.pipe = { label: 'Pipe brace 22\'-40\'', parts: ['pipebrace2240', 'pipeshoe', 'speedbolt', 'speedbolt', 'speednut', 'speednut', 'bracinghead'], influence: row.pb[col], anchors: 1 };
    return r;
  }

  // Frami bracket 60 working platform (A004 detail 1): max o/c 6'-0" at 25 psf, 4'-0" at 50 psf live load.
  function walkwaySpacing(liveLoadPsf) { return liveLoadPsf >= 50 ? 48 : 72; }

  // Crane handling (UI p. 10, A022): 2 Frami lifting hooks lift approx. 270 sq ft (1100 lbs per hook, sling angle up to 30 deg).
  var GANG_MAX_SF = 270, HOOK_SWL_LBS = 1100;

  // ---- imperial formatting ----
  function roundIn(v) { return Math.ceil(v - 0.5 - 1e-9); }
  function fmtFI(inches) {
    // 108 -> 9'-0"   6 -> 6"
    var neg = inches < 0; inches = Math.abs(inches);
    // whole inches: up to and including 1/2" rounds down, over 1/2" rounds up (pieces under 1" keep 1/16")
    var r = inches >= 1 ? roundIn(inches) : Math.round(inches * 16) / 16;
    var ft = Math.floor(r / 12 + 1e-9);
    var inch = r - ft * 12;
    var whole = Math.floor(inch + 1e-9);
    var frac = inch - whole;
    var fs = '';
    if (frac > 1e-6) {
      var n = Math.round(frac * 16), d = 16;
      while (n % 2 === 0) { n /= 2; d /= 2; }
      fs = (whole ? ' ' : '') + n + '/' + d;
    }
    var inStr = (whole || !fs ? whole : '') + fs + '"';
    if (ft === 0) return (neg ? '-' : '') + inStr;
    return (neg ? '-' : '') + ft + "'-" + inStr;
  }

  // Pilaster (A013 chart): universal fixing bolts 5-12cm + Super plates per single pilaster panel
  function pilasterBolts(h) { return { 36: 2, 48: 2, 72: 3, 108: 4 }[h] || 2; }

  // Overlap onto an existing wall (A018 27B): form ties per overlap by panel height, tie position X up to 6"
  function overlapTies(h) { return { 36: 2, 48: 2, 72: 3, 108: 4 }[h] || 2; }

  // Single-sided pedestals and grade beams (A023 23A-23D), pour height up to 6'-0"
  function singleSidedStrut(h) {
    if (h <= 36) return { label: 'Adjusting strut 120 IB (A023 23A)', parts: ['adjstrut120', 'strutheadeb', 'strutshoeeb'] };
    if (h <= 48) return { label: 'Plumbing strut 260 IB (A023 23B)', parts: ['strut260', 'strutheadeb', 'strutshoeeb'] };
    return { label: 'Plumbing strut 340 IB EF (A023 ' + (h <= 60 ? '23C' : '23D') + ')', parts: ['strut340', 'bracinghead', 'propshoe'] };
  }

  // Columns (A020): Xlife panels + outside corners for 6"/12"/18"/24" sides (29A), universal panels up to 32"x32" (29)
  var COLUMN_29A = { clamps: { 36: 16, 48: 24, 72: 32, 108: 48 }, clips: { 36: 8, 48: 8, 72: 16, 108: 16 } };
  var UNIV_STACKS = { 2: [24], 3: [36], 4: [48], 5: [36, 24], 6: [72], 7: [48, 36], 8: [72, 24], 9: [108], 10: [72, 48], 11: [108, 24],
    12: [108, 36], 13: [108, 48], 14: [108, 36, 24], 15: [108, 72], 16: [108, 48, 36], 17: [108, 72, 24], 18: [108, 108] };
  var UNIV_BOLTS = { 108: 6, 72: 4, 48: 3, 36: 2, 24: 1 };

  root.FramiCatalog = {
    PANEL_WIDTHS: PANEL_WIDTHS, PANEL_HEIGHTS: PANEL_HEIGHTS, ARTICLES: A,
    clampsPerVerticalJoint: clampsPerVerticalJoint, clampsPerHorizontalJoint: clampsPerHorizontalJoint,
    tieLevels: tieLevels, stopEndTies: stopEndTies, taperTieKey: taperTieKey, PRESSURE_CLASSES: PRESSURE_CLASSES,
    FILLER_COMBOS: FILLER_COMBOS, fillerBlockKey: fillerBlockKey, biasCornerKey: biasCornerKey, roundIn: roundIn, biasCornerClamps: biasCornerClamps, BIAS_LEG: BIAS_LEG, biasLeg: biasLeg, lumberKey: lumberKey, bulkheadWalings: bulkheadWalings, hingedClamps: hingedClamps, hingedWalings: hingedWalings, outsideCornerPanelMax: outsideCornerPanelMax, STACKS: STACKS, outsideCornerClamps: outsideCornerClamps,
    pilasterBolts: pilasterBolts, overlapTies: overlapTies, singleSidedStrut: singleSidedStrut, COLUMN_29A: COLUMN_29A, UNIV_STACKS: UNIV_STACKS, UNIV_BOLTS: UNIV_BOLTS,
    bracing: bracing, walkwaySpacing: walkwaySpacing, GANG_MAX_SF: GANG_MAX_SF, HOOK_SWL_LBS: HOOK_SWL_LBS, fmtFI: fmtFI
  };
})(typeof window !== 'undefined' ? window : globalThis);
