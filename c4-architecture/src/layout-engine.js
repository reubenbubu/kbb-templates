const NODE_SIZE = {person:[160,116], actor:[160,116], system:[200,116], external:[190,108], container:[190,112],
                   component:[200,112], database:[190,118], datastore:[190,118], queue:[190,108], broker:[190,108], library:[190,104]};
const LAYOUT_CACHE = new Map();
function hashStr(s){ let h = 2166136261; for (let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h,16777619); } return h >>> 0; }

/* Whether a segment runs through a box (read by the measurement of the element limit, lantern-web/scripts/diagram-limit.mjs). */
const segHitsBox = (p, q, b) => Math.min(p[0],q[0]) < b.x+b.w && Math.max(p[0],q[0]) > b.x &&
                                Math.min(p[1],q[1]) < b.y+b.h && Math.max(p[1],q[1]) > b.y;

/* A diagram's boxes in the order the layout takes them: those the spec names, those its boundary holds, those its
   lines join; and which of them the boundary holds. */
function prepareGraph(spec){
  const ids = [], seen = new Set(), meta = {};
  const add = (id, m) => { if (!EL[id]) throw new Error('Unknown element: '+id); if (!seen.has(id)){ seen.add(id); ids.push(id); meta[id] = {}; } if (m) Object.assign(meta[id], m); };
  (spec.nodes||[]).forEach(n => typeof n === 'string' ? add(n) : add(n.id, n));
  (spec.boundary?.contains||[]).forEach(id => add(id));
  spec.edges.forEach(e => { add(e.f); add(e.t); });
  const inside = new Set(spec.boundary?.contains||[]);
  return {ids, meta, N: ids.length, kind: ids.map(id => EL[id].kind), isIn: ids.map(id => inside.has(id)), hasB: inside.size > 0};
}

/* A box's own size: its kind's, widened to fit its name and technology line, taller for wrapped lines,
   its description and its grid of links. */
function naturalSize(id, i, G, spec){
  const k = EL[id].kind, m = G.meta[id];
  const ext = m.ext ?? (G.hasB && !G.isIn[i] && !['person','external'].includes(k));
  const hero = m.hero ?? (k === 'system' && !G.hasB);
  let [w,h] = NODE_SIZE[k]; if (hero){ w = 300; h = 150; }
  { // widen to fit the name and technology line; past the cap they wrap and the box grows taller
    const e = EL[id], per = hero ? NODE_TEXT.nmHero : NODE_TEXT.nm;
    const need = Math.max(e.name.length*per, (e.techLine || '').length*NODE_TEXT.tc, tagOf(e).length*6.5 + 16) + sidePad(k);
    w = Math.max(w, Math.min(hero ? NODE_TEXT.capHero : NODE_TEXT.cap, need));
    const nl = fitText(e.name, w - sidePad(k), per, 2).length, tl = fitText(e.techLine, w - sidePad(k), NODE_TEXT.tc, 2).length;
    h += Math.max(0, nl - 1)*(hero ? 24 : 18) + Math.max(0, tl - 1)*13;
    // and taller for a description of up to four lines, so it is not cut mid-sentence (#934)
    if (!hero && e.desc) h += Math.max(0, Math.min(DESC_LINES, wrap(descOf(e), Math.floor((w - sidePad(k))/NODE_TEXT.ds), 99).length) - 2)*13.5;
  }
  const pills = spec._key ? pillsFor(id, spec._key) : [];
  if (pills.length){ const g = pillGrid(pills); w = Math.max(w, g.w + 2*PILL.pad); h += g.h + 18; }
  return {w, h, ext, hero};
}

/* ---- The layout's own code: pure geometry, no page (#1473, ADR 0151) ----
   Where the boxes go. Every box sits in a cell of a coarse grid of rows and columns; a row is as tall as its
   tallest box and a column as wide as its widest, and the gaps between them are sized for what runs through them.
     - A box is always drawn at the size of its text. No box is stretched to meet its neighbours.
     - A box may sit half a row or half a column off the grid, between the two boxes it faces, so that it meets
       both with a straight line: each box takes two half-columns and two half-rows, and a half-track is as wide
       as half the widest box that uses it.
     - The search builds a few arrangements from the structure of the diagram (its flow in layers, left to right
       and top to bottom; and box by box, each new box put where it costs least) and then improves each by the
       best single move or swap until none helps. No random numbers anywhere.
     - The frame is a rule, not a cost: no move that puts an outsider inside the frame is ever tried.
     - Spare room is spent on clarity: gaps are first sized so that every label has room clear of the frame's
       dashed line, and only if the drawing then does not fit the canvas at full size are they tightened.
   The cost the search lowers is an estimate (straight, one-bend and two-bend line shapes); the choice among
   finished drawings uses the real routes (layoutCase). */

// The long parts of the layout are written as steps (generators): each yield is a point where the page may pause the
// layout and go on later (#1033). stepsDone runs such steps to their end at once, for a caller that does not pause.
const stepsDone = steps => { for (;;) { const r = steps.next(); if (r.done) return r.value; } };

const PLACE = {
  canvas: { w: 1920, h: 920 },
  gapX: 64, gapY: 52,              // least gap between two columns, two rows
  labelPadX: 40, labelPadY: 36,    // room at the two ends of a labelled straight line (arrowhead, clearance)
  frame: { side: 40, top: 44, bottom: 66, personTop: 56, outside: 44 },   // padding inside the frame; least room between the frame and a box outside it
  margin: { x: 36, y: 30 },
  straight: 30,                    // two boxes face each other when their sides overlap by this much
  offsets: false,                  // boxes may sit half a row or column off the grid
  crossAware: false,               // the estimate lets a line pick the shape that clashes least with the others: the last stage of the search
  wOffset: 4,                      // a box off the grid costs this much, so it happens only where it buys something
  // the estimate's weights, in tenths of a bend
  wCross: 100, wBend: 30, wHit: 260, wOverlap: 35, wLen: 0.05, wScale: 700, wArea: 30, wTall: 55, wBack: 8, wPersonLate: 6, wFar: 0,
  maxRounds: 80,
};

// ---------------------------------------------------------------- pixel geometry of a grid placement
// st.col[i], st.row[i]: the first of the two half-columns and half-rows box i takes. Boxes on even numbers
// are on the grid; an odd number is a box half a step off it.
// What a case holds that no placement changes, worked out once: which lines share a pair of boxes and what room their
// labels need, the sizes, who is inside the frame. (The search asks for the geometry of thousands of placements.)
function placePrep(cs) {
  if (cs._pre) return cs._pre;
  const N = cs.boxes.length, ix = cs._ix, pairs = new Map();
  cs.lines.forEach(l => { const k = l.f < l.t ? l.f + '|' + l.t : l.t + '|' + l.f; (pairs.get(k) || pairs.set(k, []).get(k)).push(l); });
  const groups = [];
  for (const grp of pairs.values()) { const a = ix[grp[0].f], b = ix[grp[0].t]; if (a === b) continue;
    const labels = grp.filter(l => l.label && (l.text || l.tech)).map(l => l.label); if (!labels.length) continue;
    groups.push({ a, b, stackH: labels.reduce((t, L) => t + L.h + 8, 0), maxW: Math.max(...labels.map(L => L.w)), rowW: labels.reduce((t, L) => t + L.w + 10, 0), maxH: Math.max(...labels.map(L => L.h)) }); }
  const ins = []; if (cs.frame) cs.boxes.forEach((b, i) => { if (b.inFrame) ins.push(i); });
  const M = cs.lines.length, la = new Int32Array(M), lb = new Int32Array(M); cs.lines.forEach((l, i) => { la[i] = ix[l.f]; lb[i] = ix[l.t]; });
  const sh = new Uint8Array(M * M); for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) { const li = cs.lines[i], lj = cs.lines[j]; sh[i * M + j] = li.f === lj.f || li.f === lj.t || li.t === lj.f || li.t === lj.t ? 1 : 0; }
  // Scratch, filled anew for every placement the search tries (thousands for one diagram, so nothing is allocated
  // per placement). The geometry, twice (roomy and tight); and for every line its candidate shapes: up to four, each
  // of up to three stretches, a stretch held as whether it is level, its first point and its extent.
  const T = 2 * N + 2, f64 = n => new Float64Array(n);
  const grid = () => ({ C: new Int32Array(N), R: new Int32Array(N), nC: 0, nR: 0, colW: f64(T), rowH: f64(T), headAt: f64(T), gapX: f64(T), gapY: f64(T), x0: f64(T), y0: f64(T), ends: new Uint8Array(4 * T), x: f64(N), y: f64(N), vb: [0, 0, 0, 0] });
  const est = { shapes: new Uint8Array(M), pick: new Int32Array(M), bestC: f64(M), stretches: new Uint8Array(4 * M), c: f64(4 * M), bx0: f64(4 * M), bx1: f64(4 * M), by0: f64(4 * M), by1: f64(4 * M),
    level: new Uint8Array(12 * M), fx: f64(12 * M), fy: f64(12 * M), sx0: f64(12 * M), sx1: f64(12 * M), sy0: f64(12 * M), sy1: f64(12 * M), ox0: f64(N), ox1: f64(N), oy0: f64(N), oy1: f64(N), near: new Int32Array(N) };
  return cs._pre = { groups, ins, person: ins.some(i => cs.boxes[i].head), head: cs.boxes.map(b => b.head || 0), w: cs.boxes.map(b => b.nat.w), h: cs.boxes.map(b => b.nat.h), inFrame: cs.boxes.map(b => !!b.inFrame), la, lb, sh, both: cs.lines.map(l => !!l.both),
    isPerson: cs.boxes.map(b => b.kind === 'person'), grids: [grid(), grid()], est };
}
// the half-tracks in use, numbered from 0 in order: arr[i] and arr[i] + 1 for every box
let TRACK_FLAGS = new Int32Array(64);
function tracksUsed(arr, out) {
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const len = hi - lo + 2; if (TRACK_FLAGS.length < len) TRACK_FLAGS = new Int32Array(2 * len);
  const flag = TRACK_FLAGS; flag.fill(0, 0, len);
  for (let i = 0; i < arr.length; i++) { flag[arr[i] - lo] = 1; flag[arr[i] - lo + 1] = 1; }
  let n = 0; for (let k = 0; k < len; k++) flag[k] = flag[k] ? n++ : -1;
  for (let i = 0; i < arr.length; i++) out[i] = flag[arr[i] - lo];
  return n;
}
// The pixels of a placement, written into G (a scratch of placePrep): each box's column and row of half-tracks
// (C, R), its top left corner (x, y; its size is the size of its text) and the drawing's extent (vb).
function gridPixels(cs, st, O, roomy, G) {
  const N = cs.boxes.length, pre = placePrep(cs), W = pre.w, H = pre.h, HEAD = pre.head, C = G.C, R = G.R;
  const nC = G.nC = tracksUsed(st.col, C), nR = G.nR = tracksUsed(st.row, R);
  // a half-track is as large as half the largest box that uses it
  const colW = G.colW, rowH = G.rowH, headAt = G.headAt, gapX = G.gapX, gapY = G.gapY, E = G.ends, T = E.length >> 2, endC = 0, beginC = T, endR = 2 * T, beginR = 3 * T;
  colW.fill(0, 0, nC); rowH.fill(0, 0, nR); headAt.fill(0, 0, nR + 1); gapX.fill(0, 0, nC); gapY.fill(0, 0, nR); E.fill(0);
  for (let i = 0; i < N; i++) { const c = C[i], r = R[i], hw = W[i] / 2, hh = H[i] / 2; if (hw > colW[c]) colW[c] = hw; if (hw > colW[c + 1]) colW[c + 1] = hw; if (hh > rowH[r]) rowH[r] = hh; if (hh > rowH[r + 1]) rowH[r + 1] = hh; if (HEAD[i] > headAt[r]) headAt[r] = HEAD[i]; }
  // a gap follows a half-track where one box ends and another begins
  for (let i = 0; i < N; i++) { E[beginC + C[i]] = 1; E[endC + C[i] + 1] = 1; E[beginR + R[i]] = 1; E[endR + R[i] + 1] = 1; }
  for (let t = 0; t < nC - 1; t++) if (E[endC + t] && E[beginC + t + 1]) gapX[t] = O.gapX;
  for (let t = 0; t < nR - 1; t++) if (E[endR + t] && E[beginR + t + 1]) gapY[t] = O.gapY + headAt[t + 1];
  // the frame's block of half-tracks
  const ins = pre.ins, fb = ins.length > 0; let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity;
  for (let k = 0; k < ins.length; k++) { const i = ins[k]; if (C[i] < c0) c0 = C[i]; if (C[i] + 1 > c1) c1 = C[i] + 1; if (R[i] < r0) r0 = R[i]; if (R[i] + 1 > r1) r1 = R[i] + 1; }
  const F = O.frame, topPad = fb && pre.person ? F.personTop : F.top;
  if (fb) {
    if (c0 > 0) gapX[c0 - 1] = Math.max(gapX[c0 - 1], F.side + F.outside);
    if (c1 < nC - 1) gapX[c1] = Math.max(gapX[c1], F.side + F.outside);
    if (r0 > 0) gapY[r0 - 1] = Math.max(gapY[r0 - 1], topPad + F.outside);
    if (r1 < nR - 1) gapY[r1] = Math.max(gapY[r1], F.bottom + F.outside + headAt[r1 + 1]);
  }
  // room for the label of every line that will run straight across one gap
  const IN = pre.inFrame, groups = pre.groups;
  for (let k = 0; k < groups.length; k++) { const g = groups[k], a = g.a, b = g.b;
    const crossesFrame = fb && IN[a] !== IN[b];
    const rowsShared = Math.min(R[a] + 1, R[b] + 1) - Math.max(R[a], R[b]) + 1, colsShared = Math.min(C[a] + 1, C[b] + 1) - Math.max(C[a], C[b]) + 1;      // half-tracks two boxes have in common: 2, 1 or none
    if (rowsShared >= 1 && (C[a] + 2 === C[b] || C[b] + 2 === C[a])) { const t = Math.min(C[a], C[b]) + 1;
      // twins sit one above the other when the boxes face each other over enough height, else end to end
      const tall = Math.min(H[a], H[b]) * (rowsShared === 2 ? 1 : 0.4) - 24;
      const need = (g.stackH <= tall ? g.maxW : g.rowW) + O.labelPadX + (crossesFrame && roomy ? F.side + 6 : 0);
      if (need > gapX[t]) gapX[t] = need; }
    else if (colsShared >= 1 && (R[a] + 2 === R[b] || R[b] + 2 === R[a])) { const t = Math.min(R[a], R[b]) + 1;
      const wide = Math.min(W[a], W[b]) * (colsShared === 2 ? 1 : 0.4) - 24;
      const need = (g.rowW <= wide ? g.maxH : g.stackH) + O.labelPadY + headAt[t + 1] +
        (crossesFrame && roomy ? (R[a] < R[b] === IN[b] ? topPad : F.bottom) + 6 : 0);
      if (need > gapY[t]) gapY[t] = need; }
  }
  // tracks, then each box in the middle of its two half-tracks (and of the gap between them, if there is one)
  const x0 = G.x0, y0 = G.y0, X = G.x, Y = G.y; let x = 0, y = 0;
  for (let c = 0; c < nC; c++) { x0[c] = x; x += colW[c] + (c < nC - 1 ? gapX[c] : 0); }
  for (let r = 0; r < nR; r++) { y0[r] = y; y += rowH[r] + (r < nR - 1 ? gapY[r] : 0); }
  for (let i = 0; i < N; i++) { const xa = x0[C[i]], xb = x0[C[i] + 1] + colW[C[i] + 1], ya = y0[R[i]], yb = y0[R[i] + 1] + rowH[R[i] + 1];
    X[i] = (xa + xb) / 2 - W[i] / 2; Y[i] = (ya + yb) / 2 - H[i] / 2; }
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let i = 0; i < N; i++) { bx0 = Math.min(bx0, X[i]); by0 = Math.min(by0, Y[i] - HEAD[i]); bx1 = Math.max(bx1, X[i] + W[i]); by1 = Math.max(by1, Y[i] + H[i]); }
  if (fb) { let fx0 = x0[c0], fx1 = x0[c1] + colW[c1], fy0 = y0[r0], fy1 = y0[r1] + rowH[r1];     // the frame spans its whole block of tracks
    for (let k = 0; k < ins.length; k++) { const i = ins[k]; fx0 = Math.min(fx0, X[i]); fx1 = Math.max(fx1, X[i] + W[i]); fy0 = Math.min(fy0, Y[i] - HEAD[i]); fy1 = Math.max(fy1, Y[i] + H[i]); }
    let fx = fx0 - F.side, fw = fx1 - fx0 + 2 * F.side; const fy = fy0 - topPad, fh = fy1 - fy0 + topPad + F.bottom;
    const grow = Math.max(0, cs.frame.caption.w + 40 - fw); if (grow) { fx -= grow / 2; fw += grow; }
    bx0 = Math.min(bx0, fx); by0 = Math.min(by0, fy); bx1 = Math.max(bx1, fx + fw); by1 = Math.max(by1, fy + fh); }
  const vb = G.vb; vb[0] = bx0 - O.margin.x; vb[1] = by0 - O.margin.y; vb[2] = bx1 - bx0 + 2 * O.margin.x; vb[3] = by1 - by0 + 2 * O.margin.y;
  return G;
}

// ---------------------------------------------------------------- the estimate
// How a placement would draw, guessed without routing: every line takes the cheapest of a few shapes (straight
// where its boxes face each other, else a corner either way or a step), and the shapes are counted against each
// other for crossings and shared stretches. With `want` it also gives the placement's pixels.
function estimatePlacement(cs, st, O, want = null) {
  const pre = placePrep(cs), N = cs.boxes.length, M = cs.lines.length, W = pre.w, H = pre.h, HEAD = pre.head;
  let P = gridPixels(cs, st, O, true, pre.grids[0]);
  let scale = Math.min(O.canvas.w / P.vb[2], O.canvas.h / P.vb[3]);
  if (scale < 1) { const T = gridPixels(cs, st, O, false, pre.grids[1]), s2 = Math.min(O.canvas.w / T.vb[2], O.canvas.h / T.vb[3]); if (s2 > scale + 1e-9) { P = T; scale = s2; } }
  const X = P.x, Y = P.y, E = pre.est, shapes = E.shapes, pick = E.pick, bestC = E.bestC, stretches = E.stretches, altC = E.c, bx0 = E.bx0, bx1 = E.bx1, by0 = E.by0, by1 = E.by1;
  const level = E.level, fx = E.fx, fy = E.fy, sx0 = E.sx0, sx1 = E.sx1, sy0 = E.sy0, sy1 = E.sy1, ox0 = E.ox0, ox1 = E.ox1, oy0 = E.oy0, oy1 = E.oy1, near = E.near;
  let cost = 0, nNear = 0;
  // each box as an obstacle (a person's head included), grown by 6
  for (let j = 0; j < N; j++) { const hd = HEAD[j]; ox0[j] = X[j] - 6; ox1[j] = X[j] + W[j] + 6; if (hd) { const yy = Y[j] - hd, hh = H[j] + hd; oy0[j] = yy - 6; oy1[j] = yy + hh + 6; } else { oy0[j] = Y[j] - 6; oy1[j] = Y[j] + H[j] + 6; } }
  // one candidate shape of line li, of np points: what it costs alone (boxes run through, bends, length), and its stretches.
  // The boxes it could run through are those of `near`: the ones that reach into the rectangle round the line's two boxes,
  // which every shape stays inside.
  const wHit = O.wHit, wBend = O.wBend, wLen = O.wLen;
  const shape = (li, np, x0, y0, x1, y1, x2, y2, x3, y3) => {
    const a = li * 4 + shapes[li]++, s0 = a * 3; let hits = 0, len = 0, ax0 = Infinity, ax1 = -Infinity, ay0 = Infinity, ay1 = -Infinity;
    for (let k = 1; k < np; k++) { const px = k === 1 ? x0 : k === 2 ? x1 : x2, py = k === 1 ? y0 : k === 2 ? y1 : y2, qx = k === 1 ? x1 : k === 2 ? x2 : x3, qy = k === 1 ? y1 : k === 2 ? y2 : y3;
      len += Math.abs(px - qx) + Math.abs(py - qy);
      const x0s = px < qx ? px : qx, x1s = px < qx ? qx : px, y0s = py < qy ? py : qy, y1s = py < qy ? qy : py;
      for (let k2 = 0; k2 < nNear; k2++) { const j = near[k2]; if (x0s < ox1[j] && x1s > ox0[j] && y0s < oy1[j] && y1s > oy0[j]) hits++; }
      const s = s0 + k - 1; level[s] = Math.abs(py - qy) < 0.01 ? 1 : 0; fx[s] = px; fy[s] = py; sx0[s] = x0s; sx1[s] = x1s; sy0[s] = y0s; sy1[s] = y1s;
      if (x0s < ax0) ax0 = x0s; if (x1s > ax1) ax1 = x1s; if (y0s < ay0) ay0 = y0s; if (y1s > ay1) ay1 = y1s; }
    stretches[a] = np - 1; altC[a] = hits * wHit + (np - 2) * wBend + len * wLen; bx0[a] = ax0; bx1[a] = ax1; by0[a] = ay0; by1[a] = ay1; };
  const la = pre.la, lb = pre.lb, both = pre.both, straight = O.straight;
  for (let li = 0; li < M; li++) { const ai = la[li], bi = lb[li], aX = X[ai], aY = Y[ai], aW = W[ai], aH = H[ai], bX = X[bi], bY = Y[bi], bW = W[bi], bH = H[bi];
    shapes[li] = 0; nNear = 0;
    { const hx0 = Math.min(aX, bX), hx1 = Math.max(aX + aW, bX + bW), hy0 = Math.min(aY, bY), hy1 = Math.max(aY + aH, bY + bH);
      for (let j = 0; j < N; j++) if (j !== ai && j !== bi && hx0 < ox1[j] && hx1 > ox0[j] && hy0 < oy1[j] && hy1 > oy0[j]) near[nNear++] = j; }
    // the shapes a line between two boxes may take, straight first
    const px0 = Math.max(aX, bX), px1 = Math.min(aX + aW, bX + bW), py0 = Math.max(aY, bY), py1 = Math.min(aY + aH, bY + bH);
    const acx = aX + aW / 2, acy = aY + aH / 2, bcx = bX + bW / 2, bcy = bY + bH / 2;
    const right = bX >= aX + aW, left = bX + bW <= aX, below = bY >= aY + aH, above = bY + bH <= aY;
    if (px1 - px0 >= straight && (below || above)) { const x = (px0 + px1) / 2; shape(li, 2, x, below ? aY + aH : aY, x, below ? bY : bY + bH, 0, 0, 0, 0); }
    if (py1 - py0 >= straight && (right || left)) { const y = (py0 + py1) / 2; shape(li, 2, right ? aX + aW : aX, y, right ? bX : bX + bW, y, 0, 0, 0, 0); }
    if (!shapes[li]) { const sideX = right || left, sideY = below || above;
      const ax = right ? aX + aW : aX, bx = right ? bX : bX + bW, ay = below ? aY + aH : aY, by = below ? bY : bY + bH;
      if (sideX && sideY) shape(li, 3, ax, acy, bcx, acy, bcx, by, 0, 0);                        // across, then down or up into b
      if (sideY && sideX) shape(li, 3, acx, ay, acx, bcy, bx, bcy, 0, 0);                        // down or up, then across into b
      if (sideX) { const mx = (ax + bx) / 2; shape(li, 4, ax, acy, mx, acy, mx, bcy, bx, bcy); }
      if (sideY) { const my = (ay + by) / 2; shape(li, 4, acx, ay, acx, my, bcx, my, bcx, by); }
      if (!shapes[li]) shape(li, 2, acx, acy, bcx, bcy, 0, 0, 0, 0); }
    let best = -1, bc = Infinity; for (let a = li * 4, e = a + shapes[li]; a < e; a++) if (altC[a] < bc - 1e-9) { bc = altC[a]; best = a; }
    pick[li] = best; bestC[li] = bc;
    // flow: a line that points left or up
    const dx = (bX + bW / 2) - (aX + aW / 2), dy = (bY + bH / 2) - (aY + aH / 2);
    if (!both[li] && (Math.abs(dx) >= Math.abs(dy) ? dx < 0 : dy < 0)) cost += O.wBack;      // a line with a head at both ends points neither way
  }
  // crossings and lines on lines between two shapes (a and b: shapes; shared: the lines have a box in common)
  const wCross = O.wCross, wOverlap = O.wOverlap;
  const clash = (a, b, shared) => {
    if (bx0[a] - bx1[b] >= 6 || bx0[b] - bx1[a] >= 6 || by0[a] - by1[b] >= 6 || by0[b] - by1[a] >= 6) return 0;      // too far apart to cross or to share a stretch
    const wc = shared ? wCross * 0.5 : wCross, wo = shared ? wOverlap * 0.4 : wOverlap; let c = 0;
    for (let u = a * 3, ue = u + stretches[a]; u < ue; u++) for (let v = b * 3, ve = v + stretches[b]; v < ve; v++) {
      if (level[u] !== level[v]) { const h = level[u] ? u : v, w = level[u] ? v : u, x = fx[w], y = fy[h];
        if (x > sx0[h] + 1 && x < sx1[h] - 1 && y > sy0[w] + 1 && y < sy1[w] - 1) c += wc; }
      else if (level[u]) { if (Math.abs(fy[u] - fy[v]) < 6 && Math.min(sx1[u], sx1[v]) - Math.max(sx0[u], sx0[v]) > 12) c += wo; }
      else if (Math.abs(fx[u] - fx[v]) < 6 && Math.min(sy1[u], sy1[v]) - Math.max(sy0[u], sy0[v]) > 12) c += wo; }
    return c; };
  const SH = pre.sh;
  // one round in which a line with a choice of shapes takes the one that clashes least with the others (the router does the same, better)
  if (O.crossAware) for (let i = 0; i < M; i++) { if (shapes[i] < 2) continue; let bestAlt = -1, bv = Infinity;
    for (let a = i * 4, e = a + shapes[i]; a < e; a++) { let v = altC[a]; for (let j = 0; j < M && v < bv; j++) if (j !== i) v += clash(a, pick[j], SH[i * M + j] === 1); if (v < bv - 1e-9) { bv = v; bestAlt = a; } }
    pick[i] = bestAlt; bestC[i] = altC[bestAlt]; }
  for (let i = 0; i < M; i++) { cost += bestC[i]; for (let j = i + 1; j < M; j++) cost += clash(pick[i], pick[j], SH[i * M + j] === 1); }
  // the size it is drawn at, and how much of the canvas it takes when it fits
  if (scale < 1) cost += O.wScale * (1 / scale - 1);
  cost += O.wArea * Math.min(1.5, (P.vb[2] * P.vb[3]) / (O.canvas.w * O.canvas.h));
  const aspect = P.vb[2] / Math.max(1, P.vb[3]);
  if (aspect < 1.75) cost += (O.wTall || 0) * (1.75 - aspect);
  // people first: a person in the last row and the last column reads oddly
  const person = pre.isPerson;
  for (let i = 0; i < N; i++) { if (person[i] && P.R[i] > 0 && P.C[i] > 0) cost += O.wPersonLate; if ((st.col[i] & 1) || (st.row[i] & 1)) cost += O.wOffset; }
  if (want) { want.P = { rect: W.map((w, i) => ({ x: X[i], y: Y[i], w, h: H[i] })), vb: P.vb.slice(), C: Array.from(P.C), R: Array.from(P.R) }; want.scale = scale; }
  return cost;
}

// ---------------------------------------------------------------- the frame rule
// a placement is allowed when no two boxes share a cell and no outsider lies in the block of cells the frame's boxes span
function placementAllowed(cs, st) {
  const N = cs.boxes.length;
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (Math.abs(st.col[i] - st.col[j]) < 2 && Math.abs(st.row[i] - st.row[j]) < 2) return false;
  if (!cs.frame) return true;
  let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity, any = false;
  for (let i = 0; i < N; i++) if (cs.boxes[i].inFrame) { any = true; c0 = Math.min(c0, st.col[i]); c1 = Math.max(c1, st.col[i] + 1); r0 = Math.min(r0, st.row[i]); r1 = Math.max(r1, st.row[i] + 1); }
  if (!any) return true;
  for (let i = 0; i < N; i++) if (!cs.boxes[i].inFrame && st.col[i] + 1 >= c0 && st.col[i] <= c1 && st.row[i] + 1 >= r0 && st.row[i] <= r1) return false;
  return true;
}

// ---------------------------------------------------------------- starts built from the structure
// layers by the direction of the lines (longest path from the sources; a line that closes a cycle is ignored), order in a layer by the average place of the neighbours
function flowLayers(ids, lines, ixOf, near) {
  const n = ids.length, out = ids.map(() => []), inn = ids.map(() => []);
  const seenPair = new Set();
  for (const l of lines) { const a = ixOf[l.f], b = ixOf[l.t]; if (a == null || b == null || a === b) continue; const k = a + '>' + b; if (seenPair.has(k)) continue; seenPair.add(k); out[a].push(b); inn[b].push(a); }
  // break cycles: depth-first from each box in index order; an edge to a box on the stack is a back edge
  const state = new Array(n).fill(0), back = new Set();
  const dfs = u => { state[u] = 1; for (const v of out[u]) { if (state[v] === 1) back.add(u + '>' + v); else if (state[v] === 0) dfs(v); } state[u] = 2; };
  const order0 = [...Array(n).keys()].sort((a, b) => (inn[a].length - out[a].length) - (inn[b].length - out[b].length) || a - b);   // sources first
  for (const u of order0) if (state[u] === 0) dfs(u);
  const rank = new Array(n).fill(0); let changed = true, guard = 0;
  if (near) { // near: a box sits right after the nearest box that points to it (the shortest way from a source), so a chain
    // of boxes that all hang off one box shares a layer and the layers are few; a box that only receives lines sits
    // after the last box that points to it
    const fwd = (u, v) => !back.has(u + '>' + v), dist = new Array(n).fill(-1), queue = [];
    for (let u = 0; u < n; u++) if (!inn[u].some(v => fwd(v, u))) { dist[u] = 0; queue.push(u); }
    for (let q = 0; q < queue.length; q++) { const u = queue[q]; for (const v of out[u]) if (fwd(u, v) && dist[v] < 0) { dist[v] = dist[u] + 1; queue.push(v); } }
    for (let u = 0; u < n; u++) rank[u] = Math.max(0, dist[u]);
    for (let u = 0; u < n; u++) { const ins = inn[u].filter(v => fwd(v, u)); if (ins.length && !out[u].some(v => fwd(u, v))) rank[u] = Math.max(...ins.map(v => rank[v])) + 1; }
  } else
  while (changed && guard++ < n + 2) { changed = false; for (let u = 0; u < n; u++) for (const v of out[u]) { if (back.has(u + '>' + v)) continue; if (rank[v] < rank[u] + 1) { rank[v] = rank[u] + 1; changed = true; } } }
  // pull sources toward their targets (a source two layers before its only target is moved next to it)
  for (let u = 0; u < n; u++) { const outs = out[u].filter(v => !back.has(u + '>' + v)); if (!inn[u].filter(v => !back.has(v + '>' + u)).length && outs.length) rank[u] = Math.min(...outs.map(v => rank[v])) - 1; }
  const minRank = Math.min(...rank); for (let u = 0; u < n; u++) rank[u] -= minRank;
  const L = Math.max(...rank) + 1, layers = Array.from({ length: L }, () => []);
  for (let u = 0; u < n; u++) layers[rank[u]].push(u);
  const pos = new Array(n).fill(0); layers.forEach(ly => ly.forEach((u, k) => pos[u] = k - (ly.length - 1) / 2));
  for (let sweep = 0; sweep < 6; sweep++) { const fwd = sweep % 2 === 0;
    for (let li = fwd ? 1 : L - 2; fwd ? li < L : li >= 0; li += fwd ? 1 : -1) { const ly = layers[li];
      const bary = u => { const nb = (fwd ? inn[u] : out[u]).concat(fwd ? out[u].filter(v => rank[v] < rank[u]) : inn[u].filter(v => rank[v] > rank[u])); return nb.length ? nb.reduce((t, v) => t + pos[v], 0) / nb.length : pos[u]; };
      const b = new Map(ly.map(u => [u, bary(u)])); ly.sort((x, y) => b.get(x) - b.get(y) || x - y); ly.forEach((u, k) => pos[u] = k - (ly.length - 1) / 2); } }
  return { rank, layers, pos };
}
function startByLayers(cs, turned, near) {
  const N = cs.boxes.length, ix = cs._ix, col = new Array(N).fill(0), row = new Array(N).fill(0);
  const ins = cs.frame ? cs.boxes.map((b, i) => b.inFrame ? i : -1).filter(i => i >= 0) : [...Array(N).keys()], outs = cs.frame ? cs.boxes.map((b, i) => b.inFrame ? -1 : i).filter(i => i >= 0) : [];
  const ids = ins.map(i => cs.boxes[i].id), ixOf = {}; ids.forEach((id, k) => ixOf[id] = k);
  const Ly = flowLayers(ids, cs.lines, ixOf, near);
  // a layer taller than the block is wide is folded into two columns, so a hub's many neighbours do not make one long column
  const most = Math.max(2, Math.ceil(Math.sqrt(ins.length) * 1.5));
  let c = 0; const height = Math.min(most, Math.max(...Ly.layers.map(l => l.length)));
  Ly.layers.forEach(ly => { for (let k = 0; k < ly.length; k += most) { const part = ly.slice(k, k + most), off = Math.floor((height - part.length) / 2); part.forEach((u, r) => { col[ins[u]] = c; row[ins[u]] = off + r; }); c++; } });
  const c1 = c - 1, r1 = height - 1;
  // outsiders around the block: before it when their lines point in, after it when the lines point out, in the row of their neighbours
  const taken = new Set(); const key = (cc, rr) => cc + ',' + rr;
  const sideOf = o => { let into = 0, outOf = 0, rows = []; for (const l of cs.lines) { const a = ix[l.f], b = ix[l.t]; if (a === o && cs.boxes[b].inFrame) { into++; rows.push(row[b]); } if (b === o && cs.boxes[a].inFrame) { outOf++; rows.push(row[a]); } }
    return { before: into >= outOf, at: rows.length ? Math.round(rows.reduce((t, v) => t + v, 0) / rows.length) : Math.floor(r1 / 2), linked: into + outOf }; };
  const info = outs.map(o => ({ o, ...sideOf(o) })).sort((a, b) => b.linked - a.linked || a.o - b.o);
  for (const { o, before, at, linked } of info) { let cc = before ? -1 : c1 + 1, placed = false;
    if (!linked) cc = c1 + 1;
    for (let ring = 0; ring < 6 && !placed; ring++) { for (let d = 0; d <= r1 + 2 && !placed; d++) for (const rr of d ? [at + d, at - d] : [at]) { if (rr < -1 || rr > r1 + 1) continue; if (!taken.has(key(cc, rr))) { taken.add(key(cc, rr)); col[o] = cc; row[o] = rr; placed = true; break; } }
      cc += before ? -1 : 1; } }
  const two = v => v.map(x => 2 * x);
  return turned ? { col: two(row), row: two(col) } : { col: two(col), row: two(row) };
}
// box by box: the most connected box first, then always the box with the most lines to those already placed, each put in the free cell where the estimate is lowest
function* startBoxByBox(cs, O, turned) {
  const N = cs.boxes.length, ix = cs._ix, deg = new Array(N).fill(0), adj = Array.from({ length: N }, () => new Set());
  cs.lines.forEach(l => { const a = ix[l.f], b = ix[l.t]; if (a !== b) { deg[a]++; deg[b]++; adj[a].add(b); adj[b].add(a); } });
  const placed = [], isPlaced = new Array(N).fill(false), col = new Array(N).fill(0), row = new Array(N).fill(0);
  const pickNext = pool => { let best = -1, bl = -1; for (const i of pool) { if (isPlaced[i]) continue; let links = 0; for (const j of adj[i]) if (isPlaced[j]) links++; const v = links * 100 + deg[i]; if (v > bl) { bl = v; best = i; } } return best; };
  const insiders = [...Array(N).keys()].filter(i => !cs.frame || cs.boxes[i].inFrame), outsiders = [...Array(N).keys()].filter(i => cs.frame && !cs.boxes[i].inFrame);
  for (const pool of [insiders, outsiders]) for (;;) { const i = pickNext(pool); if (i < 0) break;
    if (!placed.length) { col[i] = 0; row[i] = 0; placed.push(i); isPlaced[i] = true; continue; }
    const sub = { boxes: placed.concat(i).map(j => cs.boxes[j]), frame: cs.frame, lines: cs.lines.filter(l => (isPlaced[ix[l.f]] || ix[l.f] === i) && (isPlaced[ix[l.t]] || ix[l.t] === i)) };
    sub._ix = {}; sub.boxes.forEach((b, k) => sub._ix[b.id] = k);
    const cmin = Math.min(...placed.map(j => col[j])) - 1, cmax = Math.max(...placed.map(j => col[j])) + 1, rmin = Math.min(...placed.map(j => row[j])) - 1, rmax = Math.max(...placed.map(j => row[j])) + 1;
    let bc = Infinity, bcell = null; const work = O.work || { units: 0, search: Infinity }, per = sub.boxes.length + sub.lines.length;
    for (let c = cmin; c <= cmax && work.units < work.search; c++) for (let r = rmin; r <= rmax; r++) { const st = { col: placed.map(j => 2 * col[j]).concat(2 * c), row: placed.map(j => 2 * row[j]).concat(2 * r) };
      if (!placementAllowed(sub, st)) continue; const v = estimatePlacement(sub, turned ? { col: st.row, row: st.col } : st, O); work.units += per; if (v < bc - 1e-9) { bc = v; bcell = [c, r]; } }
    if (!bcell) bcell = [cmax + 1, rmin + 1];
    col[i] = bcell[0]; row[i] = bcell[1]; placed.push(i); isPlaced[i] = true; yield; }
  const two = v => v.map(x => 2 * x);
  return turned ? { col: two(row), row: two(col) } : { col: two(col), row: two(row) };
}

// ---------------------------------------------------------------- improvement: the best single move or swap, until none helps
// On the grid first (steps of a whole row or column); then, with offsets, each box is tried half a step
// off in the eight directions; the two take turns until neither helps.
function* improvePlacement(cs, st, O) {
  const N = cs.boxes.length; let cur = estimatePlacement(cs, st, O), rounds = 0, evals = 1;
  // the work counted (layoutCase): an estimate counts one unit for each box and line; past the allowance for the
  // search no further box is tried, and the best move found so far in the round is the last one taken
  const work = O.work || { units: 0, search: Infinity }, per = N + cs.lines.length, spent = () => work.units >= work.search; work.units += per;
  const whole = function* () { let did = false;
    for (; rounds < O.maxRounds; rounds++) {
      const cmin = Math.min(...st.col) - 2, cmax = Math.max(...st.col) + 2, rmin = Math.min(...st.row) - 2, rmax = Math.max(...st.row) + 2;
      let best = null, bc = cur - 1e-6;
      if (spent()) break;
      for (let i = 0; i < N && !spent(); i++) { const c0 = st.col[i], r0 = st.row[i];
        for (let c = cmin + ((c0 - cmin) & 1); c <= cmax; c += 2) for (let r = rmin + ((r0 - rmin) & 1); r <= rmax; r += 2) { if (c === c0 && r === r0) continue; st.col[i] = c; st.row[i] = r;
          if (placementAllowed(cs, st)) { const v = estimatePlacement(cs, st, O); work.units += per; if (!(++evals & 63)) yield; if (v < bc) { bc = v; best = ['move', i, c, r]; } } }
        st.col[i] = c0; st.row[i] = r0; }
      for (let i = 0; i < N && !spent(); i++) for (let j = i + 1; j < N; j++) { [st.col[i], st.col[j]] = [st.col[j], st.col[i]]; [st.row[i], st.row[j]] = [st.row[j], st.row[i]];
        if (placementAllowed(cs, st)) { const v = estimatePlacement(cs, st, O); work.units += per; if (!(++evals & 63)) yield; if (v < bc) { bc = v; best = ['swap', i, j]; } }
        [st.col[i], st.col[j]] = [st.col[j], st.col[i]]; [st.row[i], st.row[j]] = [st.row[j], st.row[i]]; }
      // a whole row or column put elsewhere (what a single move cannot do when the boxes of a row hold each other in place); only while every box is on the grid
      if (st.col.every(v => !(v & 1)) && st.row.every(v => !(v & 1))) for (const axis of ['col', 'row']) { const vals = [...new Set(st[axis])].sort((a, b) => a - b);
        for (let a = 0; a < vals.length && !spent(); a++) for (let b = 0; b < vals.length; b++) { if (a === b) continue; const keep = st[axis].slice();
          const orderT = vals.filter((_, k) => k !== a); orderT.splice(b, 0, vals[a]); const map = new Map(orderT.map((v, k) => [v, 2 * k]));
          for (let i = 0; i < N; i++) st[axis][i] = map.get(keep[i]);
          if (placementAllowed(cs, st)) { const v = estimatePlacement(cs, st, O); work.units += per; if (!(++evals & 63)) yield; if (v < bc) { bc = v; best = ['track', axis, st[axis].slice()]; } }
          for (let i = 0; i < N; i++) st[axis][i] = keep[i]; } }
      if (!best) break;
      if (best[0] === 'move') { st.col[best[1]] = best[2]; st.row[best[1]] = best[3]; }
      else if (best[0] === 'swap') { const [, i, j] = best; [st.col[i], st.col[j]] = [st.col[j], st.col[i]]; [st.row[i], st.row[j]] = [st.row[j], st.row[i]]; }
      else st[best[1]] = best[2];
      cur = bc; did = true;
    }
    return did; };
  const half = function* () { let did = false;
    for (; rounds < O.maxRounds; rounds++) { let best = null, bc = cur - 1e-6;
      if (spent()) break;
      for (let i = 0; i < N && !spent(); i++) { const c0 = st.col[i], r0 = st.row[i];
        for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) { if (!dc && !dr) continue; st.col[i] = c0 + dc; st.row[i] = r0 + dr;
          if (placementAllowed(cs, st)) { const v = estimatePlacement(cs, st, O); work.units += per; if (!(++evals & 63)) yield; if (v < bc) { bc = v; best = [i, c0 + dc, r0 + dr]; } } }
        st.col[i] = c0; st.row[i] = r0; }
      if (!best) break; st.col[best[0]] = best[1]; st.row[best[0]] = best[2]; cur = bc; did = true; }
    return did; };
  yield* whole();
  if (O.offsets) for (let turn = 0; turn < 3; turn++) { if (!(yield* half())) break; if (!(yield* whole())) break; }
  return { st, cost: cur, rounds, evals };
}

// ---------------------------------------------------------------- the placements worth finishing
function* arrangements(cs0, options = {}) {
  const O = { ...PLACE, ...options, frame: { ...PLACE.frame, ...(options.frame || {}) } };
  const cs = { ...cs0 }; cs._ix = {}; cs.boxes.forEach((b, i) => cs._ix[b.id] = i);
  const N = cs.boxes.length; if (!N) return [];
  // (O.starts: the starts to use in place of these; the tests give one the frame rule cannot repair)
  const starts = O.starts ? O.starts.map(x => ({ name: x.name, st: { col: x.st.col.slice(), row: x.st.row.slice() } })) : N === 1 ? [{ name: 'one', st: { col: [0], row: [0] } }] : [
    { name: 'layers across', st: startByLayers(cs, false) }, { name: 'layers down', st: startByLayers(cs, true) },
    { name: 'box by box', st: yield* startBoxByBox(cs, O, false) }, { name: 'box by box, turned', st: yield* startBoxByBox(cs, O, true) }];
  if (N > 1 && O.moreStarts && !O.starts) starts.push({ name: 'near layers across', st: startByLayers(cs, false, true) }, { name: 'near layers down', st: startByLayers(cs, true, true) });
  const out = [], seen = new Set(), begun = new Map();
  // what is left of the allowance for the search is shared evenly among the starts, so the first cannot use up the others' part
  const work = O.work, searchEnd = work ? work.search : Infinity, at0 = work ? work.units : 0; let nth = 0;
  // the plain row: the frame's boxes side by side, then the others, every box in a column of its own. The frame rule
  // always allows it, so a start that cannot be repaired falls back on it and the layout never ends without a drawing.
  const plainRow = () => { const order = cs.boxes.map((b, i) => i).sort((a, b) => (cs.boxes[b].inFrame ? 1 : 0) - (cs.boxes[a].inFrame ? 1 : 0) || a - b), col = new Array(N), row = new Array(N).fill(0); order.forEach((i, k) => col[i] = 2 * k); return { col, row }; };
  for (const s of starts) { if (!placementAllowed(cs, s.st)) { // a start the frame rule forbids is repaired by moving the outsiders out, one row or column at a time
      for (let guard = 0; guard < 40 && !placementAllowed(cs, s.st); guard++) { const i = s.st.col.findIndex((_, k) => !cs.boxes[k].inFrame && !placementAllowed(cs, { col: s.st.col.filter((__, j) => cs.boxes[j].inFrame || j === k), row: s.st.row.filter((__, j) => cs.boxes[j].inFrame || j === k) }));
        if (i < 0) { // two boxes in one cell
          const m = new Map(); let fixed = false; for (let k = 0; k < N && !fixed; k++) { const key = s.st.col[k] + ',' + s.st.row[k]; if (m.has(key)) { s.st.row[k] = Math.max(...s.st.row) + 2; fixed = true; } m.set(key, k); } if (!fixed) break; }
        else s.st.col[i] = Math.max(...s.st.col) + 2; } }
    if (!placementAllowed(cs, s.st)) { s.st = plainRow(); s.name += ', as a plain row'; }
    // a start that is the same as an earlier one would be improved the same way: it is not searched again
    const startSig = s.st.col.join(',') + '|' + s.st.row.join(','); if (begun.has(startSig)) { begun.get(startSig).push(s.name); nth++; continue; }
    const names = [s.name]; begun.set(startSig, names);
    if (work && searchEnd < Infinity) work.search = at0 + Math.max(0, searchEnd - at0) * (++nth) / starts.length;
    const r = yield* improvePlacement(cs, { col: s.st.col.slice(), row: s.st.row.slice() }, O);
    if (work) work.search = searchEnd;
    const want = {}; estimatePlacement(cs, r.st, O, want);
    const sig = want.P.C.join(',') + '|' + want.P.R.join(',') + '|' + r.st.col.map(v => v & 1).join('') + r.st.row.map(v => v & 1).join('');
    if (seen.has(sig)) { const o = out.find(x => x.sig === sig); for (const nm of names) o.from.push(nm); continue; } seen.add(sig);
    out.push({ sig, from: names, cost: r.cost, rounds: r.rounds, evals: r.evals, P: want.P, scale: want.scale, cells: { col: want.P.C, row: want.P.R } }); }
  return out.sort((a, b) => a.cost - b.cost);
}


/* ---- Lines: right-angled routes round the placed boxes ----
   The three steps of Wybrow, Marriott and Stuckey 2009 ("Orthogonal connector routing"):
     1. a routing graph of horizontal and vertical tracks through the free space between the boxes;
     2. for each line the cheapest path, where cost = length + a price per bend, found by a shortest-path search
        whose state is (node, direction of travel);
     3. lines that share a stretch of track are put in an order that adds no needless crossing and are moved apart
        ("nudged") inside the free corridor they run in;
   with two additions the paper leaves as future work and Hegemann and Wolff 2023 discuss:
     - a line pays for every already-routed line it crosses, and all lines are routed again in a second and third
       round against each other (rip up and re-route), so the order of routing matters less;
     - where a line attaches to its box is chosen by the search itself (any side, any track that meets the side)
       and the attachments on one side are then spread in crossing-free order.
   Everything is in a fixed order, ties by index: no random numbers. */
const ROUTE = {
  clear: 14,        // least distance between a line and a box it does not belong to
  // the order of the weights follows the reading studies of the research note: a crossing hurts most, then a
  // bend, and length least. A bend is worth 200 px of detour, a crossing two and a half bends.
  bend: 200,        // a bend costs as much as this many pixels of length
  cross: 500,       // crossing another line
  share: 0.35,      // per pixel of running on a track another line already uses (they are nudged apart later)
  offCentre: 0.12,  // per pixel between the attachment and the middle of the box side
  frameCross: 250,  // crossing the frame's dashed line (one crossing is needed when one end is inside)
  onFrame: 4,       // per pixel of running on the frame's dashed line
  caption: 600,     // running through the frame's caption
  sidePad: 12,      // attachments keep this far from a box corner
  sep: 14,          // preferred distance between two lines nudged apart
  minSep: 7,        // least distance when the corridor is tight
  rounds: 3,
  thin: 10,         // a track through the middle of a gap is left out when another track lies this near
  captionGap: 8,    // a track this far from each edge of the frame's caption
  keepInside: true, // a line crosses the frame's line only as often as it must: never between two boxes inside, once with one inside
  sideFixes: 6,     // at most this many lines are moved off a box side that has no room for them
};

/* The least room across that the lines on one side of a box need: each `on` entry is a line's end stretch there, with
   its length (len) and, when the line's label will sit on it, half the label's size across the stretch (lab) and the
   label's size along it (along). Two such stretches keep the distance nudgeLines gives them: a label's half size and a
   little when a line runs beside a label it cannot be slid past; both labels' half sizes when two labels cannot sit
   one after the other; else `sep`. Every two lines keep their distance, not only neighbours: in an order, each line
   lies as far along as the lines before it push it. The least over every order the lines could leave the side in
   (past five lines: the orders that start with each line and go on with the nearest). */
function sideRoomNeeded(on, sep) {
  const apart = (s, t) => { const common = Math.min(s.len, t.len);
    if (s.lab && t.lab) return Math.max(sep, common >= s.along + t.along + 24 ? Math.max(s.lab, t.lab) + 5 : s.lab + t.lab + 6);
    if (s.lab && common > s.len - s.along - 20) return Math.max(sep, s.lab + 5);
    if (t.lab && common > t.len - t.along - 20) return Math.max(sep, t.lab + 5);
    return sep; };
  const n = on.length; let best = Infinity; if (n < 2) return 0;
  const span = perm => { const at = new Array(n).fill(0); for (let k = 1; k < n; k++) for (let i = 0; i < k; i++) at[k] = Math.max(at[k], at[i] + apart(on[perm[i]], on[perm[k]])); return at[n - 1]; };
  if (n <= 5) eachOrder(on.map((_, i) => i), perm => { const v = span(perm); if (v < best) best = v; });
  else for (let a = 0; a < n; a++) { const perm = [a], used = new Set(perm); while (perm.length < n) { let nx = -1, d = Infinity; for (let j = 0; j < n; j++) if (!used.has(j) && apart(on[perm[perm.length - 1]], on[j]) < d) { d = apart(on[perm[perm.length - 1]], on[j]); nx = j; } perm.push(nx); used.add(nx); } const v = span(perm); if (v < best) best = v; }
  return best;
}

function routeLines(boxes, lines, frame, caption, options = {}) { return stepsDone(routeSteps(boxes, lines, frame, caption, options)); }
function* routeSteps(boxes, lines, frame, caption, options = {}) {
  const O = { ...ROUTE, ...options };
  const N = boxes.length, ix = {}; boxes.forEach((b, i) => ix[b.id] = i);
  // obstacles: each box with its head, grown by the clearance
  const body = boxes.map(b => ({ x: b.x, y: b.y - (b.head || 0), w: b.w, h: b.h + (b.head || 0) }));
  // the grown boxes' edges are tracks, so they are put on the same half-pixel grid as every track (else a track
  // would lie a fraction inside the box it runs along and count as blocked)
  const half = v => Math.round(v * 2) / 2;
  const obst = body.map(b => ({ x0: half(b.x - O.clear), y0: half(b.y - O.clear), x1: half(b.x + b.w + O.clear), y1: half(b.y + b.h + O.clear) }));

  // ---- 1. tracks
  const xsS = new Set(), ysS = new Set();
  const addX = v => xsS.add(Math.round(v * 2) / 2), addY = v => ysS.add(Math.round(v * 2) / 2);
  body.forEach((b, i) => { addX(obst[i].x0); addX(obst[i].x1); addX(b.x + b.w / 2); addY(obst[i].y0); addY(obst[i].y1); addY(b.y + b.h / 2); });
  // the middle of each free gap between two boxes that face each other (the "alley")
  // (also the gap between boxes that do not face each other, so a line can pass between two rows or two columns).
  // These are many and often a few pixels apart; one that lies within `thin` of another track adds nothing
  // (a stretch is moved to its final place afterwards) and is left out, which keeps the search small.
  const midX = [], midY = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { if (i === j) continue; const a = body[i], b = body[j];
    if (a.x + a.w < b.x) midX.push(half((a.x + a.w + b.x) / 2));
    if (a.y + a.h < b.y) midY.push(half((a.y + a.h + b.y) / 2)); }
  // where two boxes joined by a line overlap sideways, the middle of the overlap gives a straight line
  for (const l of lines) { const a = body[ix[l.f]], b = body[ix[l.t]];
    const xo0 = Math.max(a.x, b.x) + O.sidePad, xo1 = Math.min(a.x + a.w, b.x + b.w) - O.sidePad; if (xo1 >= xo0) addX((xo0 + xo1) / 2);
    const yo0 = Math.max(a.y, b.y) + O.sidePad, yo1 = Math.min(a.y + a.h, b.y + b.h) - O.sidePad; if (yo1 >= yo0) addY((yo0 + yo1) / 2); }
  let bx0 = Math.min(...obst.map(o => o.x0)) - 30, bx1 = Math.max(...obst.map(o => o.x1)) + 30, by0 = Math.min(...obst.map(o => o.y0)) - 30, by1 = Math.max(...obst.map(o => o.y1)) + 30;
  if (frame) { bx0 = Math.min(bx0, frame.x - 40); bx1 = Math.max(bx1, frame.x + frame.w + 40); by0 = Math.min(by0, frame.y - 40); by1 = Math.max(by1, frame.y + frame.h + 40);
    // tracks just inside and just outside the frame, so that no line needs to run on the dashed line
    addX(frame.x - O.clear); addX(frame.x + O.clear); addX(frame.x + frame.w - O.clear); addX(frame.x + frame.w + O.clear);
    addY(frame.y - O.clear); addY(frame.y + O.clear); addY(frame.y + frame.h - O.clear); addY(frame.y + frame.h + O.clear); }
  // tracks just beside the frame's caption, so that a line that would run through it can pass beside it and
  // stay as it is otherwise: a straight line stays straight, attached nearer a corner of its boxes
  if (caption) { addX(caption.x - O.captionGap); addX(caption.x + caption.w + O.captionGap); addY(caption.y - O.captionGap); addY(caption.y + caption.h + O.captionGap); }
  // an "In focus" tag is kept clear like the caption: a track to pass it on its right, and one above the frame's
  const tags = options.tags || [], texts = caption ? [caption, ...tags] : tags;
  for (const t of tags) { addX(t.x + t.w + O.captionGap); if (t.box < 0) addY(t.y - O.captionGap); }
  addX(bx0); addX(bx1); addY(by0); addY(by1);
  for (const [mids, set] of [[midX, xsS], [midY, ysS]]) { const have = [...set];
    for (const v of [...new Set(mids)].sort((a, b) => a - b)) { if (set.has(v)) continue; let near = false; for (const h of have) if (Math.abs(h - v) < O.thin) { near = true; break; } if (!near) { set.add(v); have.push(v); } } }
  const xs = [...xsS].filter(v => v >= bx0 && v <= bx1).sort((a, b) => a - b), ys = [...ysS].filter(v => v >= by0 && v <= by1).sort((a, b) => a - b);
  const NX = xs.length, NY = ys.length, node = (i, j) => j * NX + i;
  // a node is free when it lies outside every grown box (on its edge is outside); an edge, E from (i,j) to (i+1,j) or
  // S from (i,j) to (i,j+1), when both its ends are free and its midpoint is outside every grown box
  const ok = new Uint8Array(NX * NY).fill(1), cutH = new Uint8Array(NX * NY), cutV = new Uint8Array(NX * NY);
  for (const o of obst) { let ia = 0, ja = 0; while (ia < NX && !(xs[ia] > o.x0 + 0.01)) ia++; while (ja < NY && !(ys[ja] > o.y0 + 0.01)) ja++;
    let ib = ia, jb = ja; while (ib < NX && xs[ib] < o.x1 - 0.01) ib++; while (jb < NY && ys[jb] < o.y1 - 0.01) jb++;     // the tracks ia .. ib-1 and ja .. jb-1 run through it
    for (let j = ja; j < jb; j++) for (let i = ia; i < ib; i++) ok[node(i, j)] = 0;
    for (let i = 0; i + 1 < NX; i++) { const m = (xs[i] + xs[i + 1]) / 2; if (m > o.x0 + 0.01 && m < o.x1 - 0.01) for (let j = ja; j < jb; j++) cutH[node(i, j)] = 1; }
    for (let j = 0; j + 1 < NY; j++) { const m = (ys[j] + ys[j + 1]) / 2; if (m > o.y0 + 0.01 && m < o.y1 - 0.01) for (let i = ia; i < ib; i++) cutV[node(i, j)] = 1; } }
  const eH = new Uint8Array(NX * NY), eV = new Uint8Array(NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const n = node(i, j); if (!ok[n]) continue;
    if (i + 1 < NX && ok[n + 1] && !cutH[n]) eH[n] = 1;
    if (j + 1 < NY && ok[n + NX] && !cutV[n]) eV[n] = 1; }
  // static costs of the frame and its caption
  const onFrameH = new Float32Array(NX * NY), onFrameV = new Float32Array(NX * NY), capH = new Uint8Array(NX * NY), capV = new Uint8Array(NX * NY);
  const frameCrossH = new Uint8Array(NX * NY), frameCrossV = new Uint8Array(NX * NY);
  for (const c of texts) { let i0 = 0, j0 = 0; while (i0 < NX && xs[i0] <= c.x) i0++; while (j0 < NY && ys[j0] <= c.y) j0++;      // the tracks that run through it start at i0, j0
    for (let j = j0; j < NY && ys[j] < c.y + c.h; j++) for (let i = 0; i + 1 < NX; i++) if (Math.min(xs[i + 1], c.x + c.w) - Math.max(xs[i], c.x) > 0) capH[node(i, j)] = 1;
    for (let i = i0; i < NX && xs[i] < c.x + c.w; i++) for (let j = 0; j + 1 < NY; j++) if (Math.min(ys[j + 1], c.y + c.h) - Math.max(ys[j], c.y) > 0) capV[node(i, j)] = 1; }
  if (frame) { const f = frame, fx1 = f.x + f.w, fy1 = f.y + f.h;
    const inF = (x, y) => x > f.x && x < fx1 && y > f.y && y < fy1;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const k = node(i, j), x = xs[i], y = ys[j];
      if (i + 1 < NX) { const xa = x, xb = xs[i + 1];
        if ((Math.abs(y - f.y) < 5 || Math.abs(y - fy1) < 5) && Math.min(xb, fx1) - Math.max(xa, f.x) > 0) onFrameH[k] = Math.min(xb, fx1) - Math.max(xa, f.x);
        if (inF(xa, y) !== inF(xb, y)) frameCrossH[k] = 1; }
      if (j + 1 < NY) { const ya = y, yb = ys[j + 1];
        if ((Math.abs(x - f.x) < 5 || Math.abs(x - fx1) < 5) && Math.min(yb, fy1) - Math.max(ya, f.y) > 0) onFrameV[k] = Math.min(yb, fy1) - Math.max(ya, f.y);
        if (inF(x, ya) !== inF(x, yb)) frameCrossV[k] = 1; } } }

  // ---- attachments: for each box side, the tracks that meet it
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // E S W N
  const xi = new Map(xs.map((v, i) => [v, i])), yi = new Map(ys.map((v, j) => [v, j]));
  function portsOf(bi) {
    const b = boxes[bi], bb = body[bi], o = obst[bi], out = [], tag = tags.find(t => t.box === bi);      // under the box's own tag is no place to attach
    const cx = bb.x + bb.w / 2, cyBody = b.y + b.h / 2;
    for (let j = 0; j < NY; j++) { const y = ys[j]; if (y < b.y + O.sidePad || y > b.y + b.h - O.sidePad) continue;   // the head of a person is no place to attach
      const off = Math.abs(y - cyBody) * O.offCentre;
      const iE = xi.get(Math.round(o.x1 * 2) / 2), iW = xi.get(Math.round(o.x0 * 2) / 2);
      if (iE != null && ok[node(iE, j)]) out.push({ n: node(iE, j), d: 0, p: [bb.x + bb.w, y], off });
      if (iW != null && ok[node(iW, j)]) out.push({ n: node(iW, j), d: 2, p: [bb.x, y], off }); }
    for (let i = 0; i < NX; i++) { const x = xs[i]; if (x < bb.x + O.sidePad || x > bb.x + bb.w - O.sidePad) continue;
      const off = Math.abs(x - cx) * O.offCentre;
      const jS = yi.get(Math.round(o.y1 * 2) / 2), jN = yi.get(Math.round(o.y0 * 2) / 2);
      if (jS != null && ok[node(i, jS)]) out.push({ n: node(i, jS), d: 1, p: [x, bb.y + bb.h], off });
      if (jN != null && ok[node(i, jN)]) out.push({ n: node(i, jN), d: 3, p: [x, bb.y], off: off + (b.head ? 30 : 0) + (tag && x > tag.x - 4 && x < tag.x + tag.w + 4 ? O.caption : 0) }); }
    return out;
  }
  const ports = boxes.map((_, i) => portsOf(i));

  // ---- 2. shortest paths with crossing and sharing costs
  const useH = new Uint8Array(NX * NY), useV = new Uint8Array(NX * NY);       // lines on each edge
  const thruH = new Uint8Array(NX * NY), thruV = new Uint8Array(NX * NY);     // lines passing straight through each node
  const paths = lines.map(() => null);
  function mark(path, s) {
    if (!path) return;
    const ns = path.nodes;
    for (let k = 1; k < ns.length; k++) { const a = Math.min(ns[k - 1], ns[k]), horiz = Math.abs(ns[k] - ns[k - 1]) === 1; if (horiz) useH[a] += s; else useV[a] += s; }
    for (let k = 0; k < ns.length; k++) { const prevH = k > 0 ? Math.abs(ns[k] - ns[k - 1]) === 1 : path.d0 % 2 === 0, nextH = k < ns.length - 1 ? Math.abs(ns[k + 1] - ns[k]) === 1 : path.d1 % 2 === 0;
      if (prevH && nextH) thruH[ns[k]] += s; else if (!prevH && !nextH) thruV[ns[k]] += s; else { thruH[ns[k]] += s; thruV[ns[k]] += s; } }   // a bend occupies the node both ways
  }
  const insideFrame = bi => frame && boxes[bi].inFrame;
  // The search is A* over (node, direction of travel): the cost so far plus the right-angled distance still to go to
  // the far box (never more than the true rest, so the path found is a cheapest one). Its queue is a heap on typed
  // arrays, four children to a node; ties go to the entry pushed first, so the result never depends on timing. The
  // arrays are kept between searches and stamped, not cleared.
  const inFrameNode = new Uint8Array(NX * NY);
  if (frame) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) inFrameNode[j * NX + i] = xs[i] > frame.x && xs[i] < frame.x + frame.w && ys[j] > frame.y && ys[j] < frame.y + frame.h ? 1 : 0;
  const NN = NX * NY, NS = NN * 4, dist = new Float64Array(NS), prev = new Int32Array(NS), stamp = new Int32Array(NS), startIdx = new Int32Array(NS), goalIdx = new Int32Array(NS), goalStamp = new Int32Array(NS);
  // per (node, direction of leaving): the node reached (-1 when the way is blocked), the edge's index and length, and its
  // fixed cost (length, the frame's line run along or crossed, the caption run through)
  const nbr = new Int32Array(NS).fill(-1), eIdx = new Int32Array(NS), eLen = new Float64Array(NS), eFix = new Float64Array(NS), eOut = new Uint8Array(NS), iOf = new Int32Array(NN), jOf = new Int32Array(NN);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const n = node(i, j); iOf[n] = i; jOf[n] = j;
    for (let d = 0; d < 4; d++) { const ni = i + DIRS[d][0], nj = j + DIRS[d][1]; if (ni < 0 || nj < 0 || ni >= NX || nj >= NY) continue;
      const horiz = d % 2 === 0, ek = horiz ? node(Math.min(i, ni), j) : node(i, Math.min(j, nj)); if (!(horiz ? eH[ek] : eV[ek])) continue;
      const len = horiz ? Math.abs(xs[ni] - xs[i]) : Math.abs(ys[nj] - ys[j]), k = n * 4 + d;
      nbr[k] = node(ni, nj); eIdx[k] = ek; eLen[k] = len; eOut[k] = frame && (horiz ? frameCrossH[ek] : frameCrossV[ek]) ? (inFrameNode[n] ? 1 : 2) : 0;      // 1: the step leaves the frame; 2: it enters
      eFix[k] = len + (frame ? (horiz ? onFrameH[ek] : onFrameV[ek]) * O.onFrame + (horiz ? frameCrossH[ek] : frameCrossV[ek]) * O.frameCross : 0) + (horiz ? capH[ek] : capV[ek]) * O.caption; } }
  let gen = 0, hCap = 1024, hKey = new Float64Array(hCap), hSec = new Float64Array(hCap), hState = new Int32Array(hCap), hN = 0, serial = 0;
  const restOf = new Float64Array(NS), SERIALS = 4194304;      // more entries than one search ever queues (2 to the 22nd)
  // the queue: least (cost so far + least rest) first; among equals the one with the least rest (the furthest along), then
  // the one pushed first. The last two make one second key: the rest, which is a whole number of half pixels, then the serial.
  const hPush = (k, r, s) => { if (hN === hCap) { hCap *= 2; const a = new Float64Array(hCap), a2 = new Float64Array(hCap), b = new Int32Array(hCap); a.set(hKey); a2.set(hSec); b.set(hState); hKey = a; hSec = a2; hState = b; }
    const q = Math.round(r * 2) * SERIALS + serial++; restOf[s] = r; let i = hN++;
    while (i > 0) { const p = (i - 1) >> 2, kp = hKey[p]; if (kp < k || (kp === k && hSec[p] < q)) break; hKey[i] = kp; hSec[i] = hSec[p]; hState[i] = hState[p]; i = p; }
    hKey[i] = k; hSec[i] = q; hState[i] = s; };
  const hDrop = () => { hN--; if (hN > 0) { const k = hKey[hN], q = hSec[hN], s = hState[hN]; let i = 0;
      for (;;) { const c = 4 * i + 1; if (c >= hN) break; const e = c + 4 < hN ? c + 4 : hN; let m = c, km = hKey[c], qm = hSec[c];
        for (let j = c + 1; j < e; j++) { const kj = hKey[j]; if (kj < km || (kj === km && hSec[j] < qm)) { m = j; km = kj; qm = hSec[j]; } }
        if (k < km || (k === km && q < qm)) break; hKey[i] = km; hSec[i] = qm; hState[i] = hState[m]; i = m; }
      hKey[i] = k; hSec[i] = q; hState[i] = s; } };
  const hxA = new Float64Array(NX), hyA = new Float64Array(NY), cxA = new Int8Array(NX), cyA = new Int8Array(NY);
  // A line crosses the frame's line no more often than it must (`walled`): never when both its boxes are inside (1), and
  // only inward (2) or only outward (3) when one is. Leaving the frame and coming back reads as if the line went to
  // something else. (routeLine drops the rule if no way is left.)
  function search(li, walled, ban) {
    const l = lines[li], A = ix[l.f], B = ix[l.t];
    const needCross = frame && insideFrame(A) !== insideFrame(B) ? 1 : 0;
    gen++; hN = 0; serial = 0;
    // what is still to go at the least: the right-angled distance to the far box, the bends no path can do without
    // (none when the far box is straight ahead, one when a single turn can face it, else two), and the frame's line
    // while a line with one end inside is still on the wrong side of it
    const ob = obst[B], bend = O.bend, clear = O.clear, fc = needCross ? O.frameCross : 0, goalIn = insideFrame(B) ? 1 : 0;
    // (a node on the grown box's edge counts as beside it: heading into the box it has arrived, with no bend to go;
    // counted as in line with it, it would be charged two bends too many and the cheapest attachment could be missed)
    for (let i = 0; i < NX; i++) { hxA[i] = Math.max(ob.x0 - xs[i], 0, xs[i] - ob.x1); cxA[i] = xs[i] <= ob.x0 ? -1 : xs[i] >= ob.x1 ? 1 : 0; }
    for (let j = 0; j < NY; j++) { hyA[j] = Math.max(ob.y0 - ys[j], 0, ys[j] - ob.y1); cyA[j] = ys[j] <= ob.y0 ? -1 : ys[j] >= ob.y1 ? 1 : 0; }
    const togo = (n, d) => { const i = iOf[n], j = jOf[n], cx = cxA[i], cy = cyA[j]; let a, b;        // a: -1 when the box is ahead; b: 0 when in line with it
      if (d === 0) { a = cx; b = cy; } else if (d === 2) { a = -cx; b = cy; } else if (d === 1) { a = cy; b = cx; } else { a = -cy; b = cx; }
      return clear + hxA[i] + hyA[j] + (a === -1 && b === 0 ? 0 : a <= 0 && b !== 0 ? bend : 2 * bend) + (fc && inFrameNode[n] !== goalIn ? fc : 0); };
    const pB = ports[B], pA = ports[A];
    for (let k = 0; k < pB.length; k++) { if (ban && ban.has(B * 4 + pB[k].d)) continue; const s = pB[k].n * 4 + (pB[k].d + 2) % 4; if (goalStamp[s] !== gen) { goalStamp[s] = gen; goalIdx[s] = k; } }
    for (let k = 0; k < pA.length; k++) { const p = pA[k], s = p.n * 4 + p.d, c = O.clear + p.off + (thruH[p.n] + thruV[p.n] ? O.cross * 0.5 : 0); if (ban && ban.has(A * 4 + p.d)) continue;
      if (stamp[s] !== gen || c < dist[s]) { stamp[s] = gen; dist[s] = c; prev[s] = -1; startIdx[s] = k; const r = togo(p.n, p.d); hPush(c + r, r, s); } }
    let end = -1, endPort = null, best = Infinity;
    const share = O.share, cross = O.cross;
    while (hN) {
      const f = hKey[0], s = hState[0], rest = restOf[s]; hDrop();
      const c = dist[s];
      if (f > c + rest + 1e-9) continue;                     // an entry made stale by a cheaper way to the same state
      if (f >= best) break;
      const n = s >> 2, d = s & 3;
      if (goalStamp[s] === gen) { const g = pB[goalIdx[s]], tot = c + clear + g.off; if (tot < best) { best = tot; end = s; endPort = g; } }
      const back = (d + 2) & 3, n4 = n << 2;
      for (let nd = 0; nd < 4; nd++) {
        if (nd === back) continue;                           // no turning back
        const k = n4 + nd, nn = nbr[k]; if (nn < 0 || (walled && eOut[k] && (walled === 1 || eOut[k] === walled - 1))) continue;
        const ek = eIdx[k];
        let cost = eFix[k];
        if ((nd & 1) === 0) { cost += useH[ek] * share * eLen[k] + thruV[nn] * cross; if (nd !== d) cost += bend + thruH[n] * cross * 0.25; }     // lines met at the next node; turning on a node another line runs through
        else { cost += useV[ek] * share * eLen[k] + thruH[nn] * cross; if (nd !== d) cost += bend + thruV[n] * cross * 0.25; }
        const ns = (nn << 2) + nd, nc = c + cost;
        const known = stamp[ns] === gen;
        if (!known || nc < dist[ns]) { stamp[ns] = gen; dist[ns] = nc; prev[ns] = s; const r = known ? restOf[ns] : togo(nn, nd); if (nc + r < best) hPush(nc + r, r, ns); else restOf[ns] = r; }      // an entry no better than the way already found would never be taken
      }
    }
    if (end < 0) return null;
    const nodes = []; let s = end; for (;;) { nodes.push(s >> 2); if (prev[s] < 0) break; s = prev[s]; }
    nodes.reverse();
    const sp = pA[startIdx[s]];
    return { nodes, p0: sp.p, p1: endPort.p, d0: sp.d, d1: (endPort.d + 2) % 4, cost: best - needCross * O.frameCross };
  }
  const banned = lines.map(() => null);      // per line: the box sides it may not attach to (side room, below)
  const routeLine = li => { const l = lines[li], a = insideFrame(ix[l.f]), b = insideFrame(ix[l.t]), walled = O.keepInside && frame ? (a && b ? 1 : b ? 2 : a ? 3 : 0) : 0; return (walled && search(li, walled, banned[li])) || search(li, 0, banned[li]); };
  // shortest lines first (by the distance between the boxes), ties by index
  const order = lines.map((l, i) => i).sort((a, b) => { const da = boxGap(body[ix[lines[a].f]], body[ix[lines[a].t]]), db = boxGap(body[ix[lines[b].f]], body[ix[lines[b].t]]); return da - db || a - b; });
  // Every line is routed. Then the lines that meet another line (cross it, share a track with it or turn on it) are
  // taken up and routed again against the others, twice at the most (rip up and re-route). A line that meets none
  // keeps its route, and so does one no other line has moved since it was last routed: both would come out the same
  // or pay for nothing they could avoid. A round that changes no route ends it.
  const samePath = (p, q) => { if (!p || !q) return p === q; if (p.nodes.length !== q.nodes.length || p.d0 !== q.d0 || p.d1 !== q.d1 || p.p0[0] !== q.p0[0] || p.p0[1] !== q.p0[1] || p.p1[0] !== q.p1[0] || p.p1[1] !== q.p1[1]) return false; for (let k = 0; k < p.nodes.length; k++) if (p.nodes[k] !== q.nodes[k]) return false; return true; };
  const meets = p => { for (let k = 0; k < p.nodes.length; k++) if (thruH[p.nodes[k]] + thruV[p.nodes[k]]) return true; return false; };
  const routedAt = new Int32Array(lines.length); let tick = 0, movedAt = 0;
  for (let round = 0; round < O.rounds; round++) { let changed = false;
    for (const li of order) { const was = paths[li];
      if (round > 0 && was && movedAt < routedAt[li]) continue;
      mark(was, -1);
      if (round > 0 && was && !meets(was)) { mark(was, 1); continue; }
      const p = routeLine(li); paths[li] = p; mark(p, 1); routedAt[li] = ++tick;
      if (round === 0 || !samePath(was, p)) { changed = true; movedAt = tick; }
      yield; }
    if (!changed) break; }

  // ---- polylines from the paths: port, track points, port; then collinear points merged
  const polyOf = (p, li) => {
    if (!p) { const a = body[ix[lines[li].f]], b = body[ix[lines[li].t]]; return [[a.x + a.w / 2, a.y + a.h / 2], [b.x + b.w / 2, b.y + b.h / 2]]; }
    const pts = [p.p0, ...p.nodes.map(n => [xs[n % NX], ys[(n / NX) | 0]]), p.p1];
    return simplifyLine(pts);
  };
  // ---- 2b. Side room. A label sits on its line, so a line that runs beside a labelled one keeps half that label's size
  // away, unless the label can be slid past it (nudgeLines, which moves the lines apart, has these distances). The
  // lines on one side of a box therefore need a certain room across; when the side is shorter than that in whatever
  // order they leave it, their labels would lie on the next line. Then the line that can leave the side most cheaply
  // is routed again with that side barred to it, until every side has room or nothing more can be moved (at most
  // `sideFixes` moves).
  if (O.sideFixes) { const hopeless = new Set(), labelOf = li => lines[li].label && (lines[li].text || lines[li].tech) ? lines[li].label : null;
    for (let fix = 0; fix < O.sideFixes; fix++) {
      const sides = new Map(), put = (key, o) => { (sides.get(key) || sides.set(key, []).get(key)).push(o); };
      paths.forEach((p, li) => { if (!p) return; const pts = polyOf(p, li), L = labelOf(li), l = lines[li], n = pts.length - 1; let at = -1, bl = -1;      // the stretch the label will sit on: the longest, as nudgeLines has it
        const lenOf = k => Math.abs(pts[k][0] - pts[k - 1][0]) + Math.abs(pts[k][1] - pts[k - 1][1]);
        if (L) for (let k = 1; k <= n; k++) if (lenOf(k) > bl + 0.5) { bl = lenOf(k); at = k; }
        const end = (side, k) => { const level = side % 2 === 0; return { li, len: lenOf(k), lab: at === k ? (level ? L.h : L.w) / 2 : 0, along: at === k ? (level ? L.w : L.h) : 0 }; };
        put(ix[l.f] * 4 + p.d0, end(p.d0, 1)); put(ix[l.t] * 4 + (p.d1 + 2) % 4, end((p.d1 + 2) % 4, n)); });
      let worst = -1, over = 0.5;
      for (const [key, on] of sides) { if (on.length < 2 || hopeless.has(key) || !on.some(o => o.lab)) continue; const b = boxes[key >> 2], short = sideRoomNeeded(on, O.sep) - (((key & 1) === 0 ? b.h : b.w) - 2 * O.sidePad);
        if (short > over || (short === over && worst >= 0 && key < worst)) { over = short; worst = key; } }
      if (worst < 0) break;
      // which of its lines leaves most cheaply
      let best = null;
      for (const { li } of sides.get(worst)) { const was = paths[li], ban = new Set(banned[li] || []); ban.add(worst);
        mark(was, -1); const keep = banned[li], free = routeLine(li); banned[li] = ban; const other = routeLine(li); banned[li] = keep; mark(was, 1);
        if (other && free && (!best || other.cost - free.cost < best.price - 1e-9)) best = { li, ban, path: other, price: other.cost - free.cost }; }
      if (!best) { hopeless.add(worst); continue; }
      mark(paths[best.li], -1); banned[best.li] = best.ban; paths[best.li] = best.path; mark(best.path, 1); yield; } }
  let polys = paths.map(polyOf); yield;
  // ---- 3. order and nudge the stretches that share a track; spread the attachments on each box side
  polys = nudgeLines(polys, lines, boxes, body, ix, O, O.keepInside ? frame : null);
  return { lines: polys, failed: paths.map((p, i) => p ? -1 : i).filter(i => i >= 0) };
}

/* The "In focus" tags the page draws: on the frame's top line near its left end, and on the top edge of a box, when
   the view is about that frame or box. Lines and labels keep off them as off the frame's caption. */
const FOCUS_TAG = { w: 62, h: 17, frame: { dx: 16, dy: -14.5 }, box: { dx: 9, dy: -13.5 } };
function focusTags(cs, rectOf, frame) {
  const T = FOCUS_TAG, out = [];
  if (frame && cs.frame && cs.frame.focus) out.push({ x: frame.x + T.frame.dx, y: frame.y + T.frame.dy, w: T.w, h: T.h, box: -1 });
  cs.boxes.forEach((b, i) => { if (b.focus) { const r = rectOf(b, i); out.push({ x: r.x + T.box.dx, y: r.y + T.box.dy, w: T.w, h: T.h, box: i }); } });
  return out;
}
const boxGap = (a, b) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)) + Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
function simplifyLine(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) { const p = pts[i], q = out[out.length - 1];
    if (Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) < 0.01) continue;
    if (out.length >= 2) { const r = out[out.length - 2]; if ((Math.abs(r[0] - q[0]) < 0.01 && Math.abs(q[0] - p[0]) < 0.01) || (Math.abs(r[1] - q[1]) < 0.01 && Math.abs(q[1] - p[1]) < 0.01)) { out[out.length - 1] = p; continue; } }
    out.push(p); }
  return out.map(p => [p[0], p[1]]);
}

// Nudging (Wybrow et al. 2009, section 5; Hegemann and Wolff 2023, "edge nudging"): every stretch of a
// line is a variable on the axis across it.
//   - Stretches on one track whose extents overlap are first put in the order that adds the fewest crossings.
//   - Each stretch has a wanted place: the middle of the alley it runs in when moving it there does not
//     lengthen the line (the middle stretch of a Z), else where it is.
//   - Stretches of different lines whose extents overlap keep their order and a least distance; a stretch
//     keeps its side of every box beside it; an end stretch stays on its box side.
//   - The places are found by repeated projection onto these separation constraints (a small stand-in for
//     the solver the papers use), a fixed number of sweeps, so the result is always the same.
function nudgeLines(polys, lines, boxes, body, ix, O, frame = null) {
  const labelOf = li => (lines[li].label && (lines[li].text || lines[li].tech)) ? lines[li].label : null;
  for (const axis of [0, 1, 0, 1]) {             // 0: vertical stretches move in x; 1: horizontal stretches move in y
    const o = axis, a = 1 - axis;                // o: the coordinate that moves; a: the coordinate along the stretch
    // the stretch a line's label will sit on: its longest one (the middle one when several are as long)
    const labelAt = polys.map((pts, li) => { if (!labelOf(li)) return -1; let best = -1, bl = -1; for (let k = 1; k < pts.length; k++) { const len = Math.abs(pts[k][0] - pts[k - 1][0]) + Math.abs(pts[k][1] - pts[k - 1][1]); if (len > bl + 0.5) { bl = len; best = k; } } return best; });
    const S = [];
    polys.forEach((pts, li) => { for (let k = 1; k < pts.length; k++) { const p = pts[k - 1], q = pts[k];
      if (Math.abs(p[o] - q[o]) > 0.01) continue;           // not this orientation
      const fwd = p[a] <= q[a];
      const L = labelAt[li] === k ? labelOf(li) : null;
      S.push({ li, k, pos: p[o], lo: Math.min(p[a], q[a]), hi: Math.max(p[a], q[a]), first: k === 1, last: k === pts.length - 1, n: pts.length - 1,
        lab: L ? (o === 1 ? L.h : L.w) / 2 : 0, along: L ? (o === 1 ? L.w : L.h) : 0,     // half the label's size across the stretch, its size along it
        turnLo: turnAt(pts, k, fwd ? 'start' : 'end', o), turnHi: turnAt(pts, k, fwd ? 'end' : 'start', o),
        prev: pts[k - 2] ? pts[k - 2][o] : null, next: pts[k + 1] ? pts[k + 1][o] : null }); } });
    if (!S.length) continue;
    // bounds from the boxes beside the stretch, and from its own box side for an end stretch
    for (const s of S) { let lb = -Infinity, ub = Infinity; const l = lines[s.li];
      body.forEach((b, bi) => { const id = boxes[bi].id, own = (s.first && id === l.f) || (s.last && id === l.t);
        const b0 = a === 0 ? b.x : b.y, b1 = a === 0 ? b.x + b.w : b.y + b.h, c0 = o === 0 ? b.x : b.y, c1 = o === 0 ? b.x + b.w : b.y + b.h;
        if (own) { const bb = boxes[bi]; const d0 = o === 0 ? bb.x : bb.y, d1 = o === 0 ? bb.x + bb.w : bb.y + bb.h; lb = Math.max(lb, d0 + O.sidePad); ub = Math.min(ub, d1 - O.sidePad); return; }
        if (b1 <= s.lo + 1 || b0 >= s.hi - 1) return;
        // beside a box a line keeps its clearance; where its label cannot be slid past the box, the label's half size
        const room = s.lab && Math.min(b1, s.hi) - Math.max(b0, s.lo) > (s.hi - s.lo) - s.along - 20 ? Math.max(O.clear * 0.8, s.lab + 4) : O.clear * 0.8;
        if (c1 <= s.pos + 0.5) lb = Math.max(lb, c1 + room); else if (c0 >= s.pos - 0.5) ub = Math.min(ub, c0 - room); });
      // a stretch stays on its side of the frame's line: moving it apart from another never takes a line out of the frame or into it
      if (frame) { const f0 = o === 0 ? frame.x : frame.y, f1 = f0 + (o === 0 ? frame.w : frame.h), g0 = a === 0 ? frame.x : frame.y, g1 = g0 + (a === 0 ? frame.w : frame.h);
        if (s.hi > g0 && s.lo < g1) { if (s.pos > f0 && s.pos < f1) { lb = Math.max(lb, f0 + 8); ub = Math.min(ub, f1 - 8); } else if (s.pos <= f0) ub = Math.min(ub, f0 - 8); else lb = Math.max(lb, f1 + 8); } }
      if (lb > ub) { lb = ub = s.pos; }
      s.lb = lb; s.ub = ub;
      // the wanted place
      s.want = s.pos;
      if (!s.first && !s.last && s.prev != null && s.next != null && (s.prev - s.pos) * (s.next - s.pos) < 0) {   // the middle of a Z: sliding it costs no length
        const r0 = Math.min(s.prev, s.next), r1 = Math.max(s.prev, s.next);
        const c0 = Math.max(lb, r0 + 8), c1 = Math.min(ub, r1 - 8);
        if (c1 >= c0) { // the alley: between the nearest boxes on either side, anywhere along the stretch
          s.want = Math.min(c1, Math.max(c0, (Math.max(lb, r0) + Math.min(ub, r1)) / 2)); }
      }
    }
    // groups on one track: the order with the fewest crossings
    const idx = S.map((_, i) => i).sort((i, j) => S[i].pos - S[j].pos || S[i].lo - S[j].lo || S[i].li - S[j].li);
    const used = new Set(), rank = new Array(S.length).fill(0);
    for (const i0 of idx) { if (used.has(i0)) continue; const g = [i0]; used.add(i0);
      for (let gi = 0; gi < g.length; gi++) for (const j of idx) { if (used.has(j)) continue; const s = S[g[gi]], t = S[j];
        if (Math.abs(s.pos - t.pos) < 1 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > -2 && s.li !== t.li) { g.push(j); used.add(j); } }
      if (g.length < 2) continue;
      const costPair = (s, t) => { let c = 0;     // s on the smaller side of t
        if (s.turnLo > 0 && s.lo > t.lo + 0.5 && s.lo < t.hi - 0.5) c++; if (s.turnHi > 0 && s.hi > t.lo + 0.5 && s.hi < t.hi - 0.5) c++;
        if (t.turnLo < 0 && t.lo > s.lo + 0.5 && t.lo < s.hi - 0.5) c++; if (t.turnHi < 0 && t.hi > s.lo + 0.5 && t.hi < s.hi - 0.5) c++;
        if (Math.abs(s.lo - t.lo) <= 0.5 && s.turnLo > t.turnLo) c++; if (Math.abs(s.hi - t.hi) <= 0.5 && s.turnHi > t.turnHi) c++;
        return c; };
      let best = null;
      if (g.length <= 7) { let bc = Infinity; eachOrder(g.map((_, i) => i), perm => { let c = 0; for (let x = 0; x < perm.length && c < bc; x++) for (let y = x + 1; y < perm.length; y++) c += costPair(S[g[perm[x]]], S[g[perm[y]]]); if (c < bc) { bc = c; best = perm.slice(); } }); }
      else best = g.map((_, i) => i).sort((x, y) => (S[g[x]].turnLo + S[g[x]].turnHi) - (S[g[y]].turnLo + S[g[y]].turnHi) || S[g[x]].li - S[g[y]].li);
      const want = g.reduce((t, i) => t + S[i].want, 0) / g.length;
      best.forEach((gi, r) => { rank[g[gi]] = r; S[g[gi]].want = want + (r - (g.length - 1) / 2) * O.sep; });
    }
    // separation constraints between stretches of different lines whose extents overlap
    const cons = [];
    for (let i = 0; i < S.length; i++) for (let j = 0; j < S.length; j++) { if (i === j) continue; const s = S[i], t = S[j];
      if (s.li === t.li) continue;
      if (Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) <= -2) continue;
      const before = s.pos < t.pos - 0.5 || (Math.abs(s.pos - t.pos) <= 0.5 && (rank[i] < rank[j] || (rank[i] === rank[j] && i < j)));
      if (!before) continue;
      // two lines whose labels must sit beside each other need a label's height (or width) between them
      // label room: a label sits on its line, so a line running beside it must keep half the label's size away.
      // Two labels on neighbouring stretches sit one after the other where the stretches are long enough, else side by side.
      let gap = O.sep; const common = Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo);
      if (s.lab && t.lab) gap = Math.max(gap, common >= s.along + t.along + 24 ? Math.max(s.lab, t.lab) + 5 : s.lab + t.lab + 6);
      else if (s.lab && common > (s.hi - s.lo) - s.along - 20) gap = Math.max(gap, s.lab + 5);
      else if (t.lab && common > (t.hi - t.lo) - t.along - 20) gap = Math.max(gap, t.lab + 5);
      cons.push([i, j, gap]); }
    const x = S.map(s => Math.min(s.ub, Math.max(s.lb, s.want)));
    for (let it = 0; it < 120; it++) { let moved = 0;
      for (const [i, j, gap] of cons) { const v = gap - (x[j] - x[i]); if (v > 0.01) { x[i] -= v / 2; x[j] += v / 2; moved += v; } }
      for (let i = 0; i < S.length; i++) x[i] = Math.min(S[i].ub, Math.max(S[i].lb, x[i]));
      if (moved < 0.05) break; }
    // where the room is short, at least keep the order and the least distance
    for (let it = 0; it < 60; it++) { let moved = 0;
      for (const [i, j] of cons) { const v = Math.min(O.minSep, 1e9) - (x[j] - x[i]); if (v > 0.01) { const fi = x[i] - v / 2 >= S[i].lb, fj = x[j] + v / 2 <= S[j].ub; if (fi && fj) { x[i] -= v / 2; x[j] += v / 2; } else if (fi) x[i] = Math.max(S[i].lb, x[i] - v); else if (fj) x[j] = Math.min(S[j].ub, x[j] + v); moved += v; } }
      if (moved < 0.05) break; }
    S.forEach((s, i) => { const pts = polys[s.li], v = Math.round(x[i] * 2) / 2; pts[s.k - 1][o] = v; pts[s.k][o] = v; });
  }
  return polys.map(simplifyLine);
}
function turnAt(pts, k, which, o) {
  // the stretch runs from pts[k-1] to pts[k]; at its start the neighbour is pts[k-2], at its end pts[k+1]
  const at = which === 'start' ? pts[k - 1] : pts[k], nb = which === 'start' ? pts[k - 2] : pts[k + 1];
  if (!nb) return 0;
  return Math.sign(nb[o] - at[o]);
}
function eachOrder(arr, fn) {
  const c = new Array(arr.length).fill(0); fn(arr);
  let i = 1; while (i < arr.length) { if (c[i] < i) { const j = i % 2 ? c[i] : 0; [arr[i], arr[j]] = [arr[j], arr[i]]; fn(arr); c[i]++; i = 1; } else { c[i] = 0; i++; } }
}


/* ---- Labels: a place for every line's label, chosen from spots along the line ----
   Each label has a finite set of candidate places on its own line (after Kakoulis and Tollis); each candidate has
   a cost (what it covers, how far it is from the preferred spot); candidates of different labels clash when they
   overlap; one candidate per label is chosen to keep the total low. The choice is greedy (the label with the
   fewest clean spots first), followed by rounds in which each label is placed again with the others fixed;
   nothing is random. A label sits centred on its line: the line runs behind it. */
const LABEL_SPOT = { step: 6, endGap: 8, headGap: 18, box: 1000, caption: 1000, label: 800, line: 300, twin: 300, frame: 120, over: 80, nearLine: 30, nearBox: 25, nearLabel: 25, offMid: 0.06, rounds: 4 };

function segNearRect(p, q, r, grow = 0) {
  const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
  return x0 < r.x + r.w + grow && x1 > r.x - grow && y0 < r.y + r.h + grow && y1 > r.y - grow;
}

// polys: each line's points; sizes: each line's label {w,h} or null; boxes: obstacle rects {x,y,w,h}
function placeLabels(polys, sizes, boxes, frame, caption, options = {}) {
  const O = { ...LABEL_SPOT, ...options };
  const n = polys.length;
  const cands = polys.map((pts, i) => {
    const L = sizes[i]; if (!L) return []; const two = !!(O.both && O.both[i]);
    const out = []; const segs = []; let maxLen = 0;
    for (let k = 1; k < pts.length; k++) { const p = pts[k - 1], q = pts[k], len = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]); segs.push({ p, q, len, k }); maxLen = Math.max(maxLen, len); }
    for (const s of segs) {
      const horiz = Math.abs(s.p[1] - s.q[1]) < 0.5, ax = horiz ? 0 : 1, size = horiz ? L.w : L.h;
      const dir = Math.sign(s.q[ax] - s.p[ax]) || 1, last = s.k === pts.length - 1, first = s.k === 1;
      // room along the stretch: clear of the arrowhead at the end and of the box at the start (of the arrowhead there too,
      // when the line has a head at both ends)
      const a0 = s.p[ax] + dir * (first ? (two ? O.headGap : O.endGap) : 4), a1 = s.q[ax] - dir * (last ? O.headGap : 4);
      const lo = Math.min(a0, a1) + size / 2, hi = Math.max(a0, a1) - size / 2, mid = (s.p[ax] + s.q[ax]) / 2;
      const spots = [];
      if (hi >= lo) { spots.push(Math.min(hi, Math.max(lo, mid))); for (let v = lo; v <= hi; v += O.step) spots.push(v); spots.push(hi); }
      else spots.push(mid);
      for (const v of spots) {
        const cx = horiz ? v : s.p[0], cy = horiz ? s.p[1] : v;
        const r = { x: cx - L.w / 2, y: cy - L.h / 2, w: L.w, h: L.h };
        let cost = Math.abs(v - mid) * O.offMid + (1 - s.len / maxLen) * 40;      // the longest stretch first, its middle first
        if (hi < lo) cost += O.over + (lo - hi) * 0.5;          // the label is longer than its stretch
        out.push({ r, cost, seg: s.k, horiz });
      }
    }
    return out;
  });
  // static costs: boxes, the caption, the frame's dashed line, other lines
  cands.forEach((cs, i) => { for (const c of cs) { const r = c.r;
    for (const b of boxes) { if (rectsOver(r, b, .5)) c.cost += O.box; else if (rectsOver({ x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 }, b, .5)) c.cost += O.nearBox; }   // on a box; or touching one
    if (caption && rectsOver(r, caption, .5)) c.cost += O.caption;
    if (O.tags) for (const t of O.tags) if (rectsOver(r, t, .5)) c.cost += O.caption;
    polys.forEach((pts, j) => { if (j === i) return; let hit = false, near = false;
      for (let k = 1; k < pts.length; k++) { if (segNearRect(pts[k - 1], pts[k], r, -1)) hit = true; else if (segNearRect(pts[k - 1], pts[k], r, 5)) near = true; }
      if (hit) c.cost += O.line; else if (near) c.cost += O.nearLine; });
    // its own line elsewhere than the stretch it sits on (the label covers one of its own bends)
    const own = polys[i]; for (let k = 1; k < own.length; k++) if (k !== c.seg && segNearRect(own[k - 1], own[k], r, -2)) { c.cost += O.over / 2; break; }
    if (frame) { const f = frame; const edges = [[f.x, f.y, f.x, f.y + f.h], [f.x + f.w, f.y, f.x + f.w, f.y + f.h], [f.x, f.y, f.x + f.w, f.y], [f.x, f.y + f.h, f.x + f.w, f.y + f.h]];
      for (const e of edges) if (segNearRect([e[0], e[1]], [e[2], e[3]], r, -1)) { c.cost += O.frame; break; } }
  } });
  const chosen = new Array(n).fill(null);
  const withOthers = (i, c) => { let cost = c.cost; for (let j = 0; j < n; j++) if (j !== i && chosen[j]) { if (rectsOver(c.r, chosen[j].r, -1)) cost += O.label; else if (rectsOver(c.r, chosen[j].r, -7)) cost += O.nearLabel; } return cost; };
  const pick = i => { let best = null, bc = Infinity; for (const c of cands[i]) { const v = withOthers(i, c); if (v < bc - 1e-9) { bc = v; best = c; } } return best; };
  const order = [...Array(n).keys()].filter(i => cands[i].length).sort((a, b) => cands[a].filter(c => c.cost < 20).length - cands[b].filter(c => c.cost < 20).length || a - b);
  for (const i of order) chosen[i] = pick(i);
  for (let round = 0; round < O.rounds; round++) { let changed = false; for (const i of order) { const c = pick(i); if (c !== chosen[i]) { chosen[i] = c; changed = true; } } if (!changed) break; }
  // Two labels that still lie on each other may have room one after the other that neither finds alone, because each
  // would need the other to move first (two lines between one pair of boxes, in a gap just long enough for both
  // labels). Such a pair is placed together: every spot of the one against every spot of the other.
  for (let again = 0; again < 2; again++) { let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (!chosen[i] || !chosen[j] || !rectsOver(chosen[i].r, chosen[j].r, -1)) continue;
      const keepI = chosen[i], keepJ = chosen[j]; chosen[i] = chosen[j] = null;
      let best = null, bc = withOthers(i, keepI) + withOthers(j, keepJ) + O.label - 1e-9;
      for (const a of cands[i]) { const va = withOthers(i, a); if (va >= bc) continue;
        for (const b of cands[j]) { const v = va + withOthers(j, b) + (rectsOver(a.r, b.r, -1) ? O.label : rectsOver(a.r, b.r, -7) ? O.nearLabel : 0); if (v < bc) { bc = v; best = [a, b]; } } }
      chosen[i] = best ? best[0] : keepI; chosen[j] = best ? best[1] : keepJ; if (best) moved = true; }
    if (!moved) break; }
  return chosen.map(c => c ? { x: Math.round(c.r.x * 2) / 2, y: Math.round(c.r.y * 2) / 2, w: c.r.w, h: c.r.h, cost: Math.round(c.cost) } : null);
}


/* ---- The measures of a drawing ----
   Pure geometry, from where each box, frame, line and label is. Lengths are in the diagram's own pixels.
   A case (what has to be drawn):
     { boxes: [{id, kind, name, nat:{w,h}, inFrame, head}],      nat: the size of the box's text; head: a person's head above its box
       frame: {id, name, caption:{w,h}, badge?} | null,
       lines: [{f, t, text, tech, both, label:{w,h}}] }
   A drawing of it:
     { boxes: {id: {x,y,w,h}}, frame: {x,y,w,h} | null, caption: {x,y,w,h} | null,
       lines: [{pts:[[x,y],...], label:{x,y,w,h} | null}],        a label's rectangle by its top-left corner
       vb: [x,y,w,h] }                                           the drawing's own bounds, margins included
   Faults (each must be zero): a box on a box, a line through a box, a line on a line, a label on a label, a box,
   the caption or another line, a box on the wrong side of the frame, a line through the caption. Flaws (the
   fewer the better): crossings, bends, near misses. docs/research/diagram-layout-algorithms.md gives the studies
   behind them. */
const LAYOUT_CANVAS = { w: 1920, h: 920 };   // widescreen target canvas so diagrams spread horizontally into side space
const LAYOUT_CARD = { w: 1486, h: 804 };       // the diagram's canvas in the page before it is maximized, same screen
const AXIS_EPS = 0.5;

const rectOfBox = b => ({ x: b.x, y: b.y, w: b.w, h: b.h });
const insetRect = (r, d) => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
const overlapLen = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
const rectsOver = (a, b, tol) => a.x < b.x + b.w - tol && a.x + a.w > b.x + tol && a.y < b.y + b.h - tol && a.y + a.h > b.y + tol;
const rectGap = (a, b) => {   // distance between two rectangles (0 when they touch or overlap)
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.sqrt(dx * dx + dy * dy);      // not Math.hypot: products, sums and the square root are rounded the same in every browser
};
const segsOf = pts => { const out = []; for (let i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]); return out; };
const segLen = ([p, q]) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
const isHoriz = ([p, q]) => Math.abs(p[1] - q[1]) < AXIS_EPS;
const isVert = ([p, q]) => Math.abs(p[0] - q[0]) < AXIS_EPS;

// a segment against a rectangle: does it pass through the rectangle's inside
function segHitsRect([p, q], r) {
  // orthogonal segments only need the bounding test; general segments use Liang-Barsky
  if (isHoriz([p, q]) || isVert([p, q])) {
    return Math.min(p[0], q[0]) < r.x + r.w && Math.max(p[0], q[0]) > r.x && Math.min(p[1], q[1]) < r.y + r.h && Math.max(p[1], q[1]) > r.y;
  }
  let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - r.x], [dx, r.x + r.w - p[0]], [-dy, p[1] - r.y], [dy, r.y + r.h - p[1]]]) {
    if (pp === 0) { if (qq < 0) return false; } else { const t = qq / pp; if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
  }
  return t1 - t0 > 1e-9;
}
// the length of an orthogonal segment that lies inside a rectangle
function segInsideLen([p, q], r) {
  if (isHoriz([p, q])) { if (p[1] <= r.y || p[1] >= r.y + r.h) return 0; return Math.max(0, overlapLen(Math.min(p[0], q[0]), Math.max(p[0], q[0]), r.x, r.x + r.w)); }
  if (isVert([p, q])) { if (p[0] <= r.x || p[0] >= r.x + r.w) return 0; return Math.max(0, overlapLen(Math.min(p[1], q[1]), Math.max(p[1], q[1]), r.y, r.y + r.h)); }
  return segHitsRect([p, q], r) ? 1 : 0;
}
function segsCross([a, b], [c, d]) {
  const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
// a bend or an end of one line lying on the inside of another line's segment (a T): reads as a junction
function segTouches([a, b], [c, d]) {
  const on = (p, [s, t]) => {
    if (isHoriz([s, t])) return Math.abs(p[1] - s[1]) < 1.5 && p[0] > Math.min(s[0], t[0]) + 2 && p[0] < Math.max(s[0], t[0]) - 2;
    if (isVert([s, t])) return Math.abs(p[0] - s[0]) < 1.5 && p[1] > Math.min(s[1], t[1]) + 2 && p[1] < Math.max(s[1], t[1]) - 2;
    return false;
  };
  return on(a, [c, d]) || on(b, [c, d]) || on(c, [a, b]) || on(d, [a, b]);
}
// how far two parallel orthogonal segments run along each other, and how far apart they are
function segsAlongside(s, t) {
  for (const ax of [0, 1]) {
    const o = 1 - ax;
    if (Math.abs(s[0][o] - s[1][o]) > AXIS_EPS || Math.abs(t[0][o] - t[1][o]) > AXIS_EPS) continue;
    const len = overlapLen(Math.min(s[0][ax], s[1][ax]), Math.max(s[0][ax], s[1][ax]), Math.min(t[0][ax], t[1][ax]), Math.max(t[0][ax], t[1][ax]));
    if (len > 0) return { len, apart: Math.abs(s[0][o] - t[0][o]) };
  }
  return null;
}
function distSegRect(s, r) {   // orthogonal segment to rectangle
  const sr = { x: Math.min(s[0][0], s[1][0]), y: Math.min(s[0][1], s[1][1]), w: Math.abs(s[0][0] - s[1][0]), h: Math.abs(s[0][1] - s[1][1]) };
  return rectGap(sr, r);
}

// the largest empty axis-aligned rectangle inside `bounds` that holds none of `rects` (exact, by the edges of the rects)
// and is at least minW wide and minH tall
function largestEmptyRect(bounds, rects, minW = 0, minH = 0) {
  const xs = new Set([bounds.x, bounds.x + bounds.w]), ys = new Set([bounds.y, bounds.y + bounds.h]);
  for (const r of rects) { xs.add(Math.max(bounds.x, Math.min(bounds.x + bounds.w, r.x))); xs.add(Math.max(bounds.x, Math.min(bounds.x + bounds.w, r.x + r.w))); ys.add(Math.max(bounds.y, Math.min(bounds.y + bounds.h, r.y))); ys.add(Math.max(bounds.y, Math.min(bounds.y + bounds.h, r.y + r.h))); }
  const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
  const nx = X.length - 1, ny = Y.length - 1;
  const full = Array.from({ length: ny }, () => new Uint8Array(nx));
  for (const r of rects) for (let j = 0; j < ny; j++) { if (Y[j + 1] <= r.y + 1e-6 || Y[j] >= r.y + r.h - 1e-6) continue; for (let i = 0; i < nx; i++) if (X[i + 1] > r.x + 1e-6 && X[i] < r.x + r.w - 1e-6) full[j][i] = 1; }
  let best = { area: 0, x: 0, y: 0, w: 0, h: 0 };
  for (let j0 = 0; j0 < ny; j0++) {
    const free = new Uint8Array(nx).fill(1);
    for (let j1 = j0; j1 < ny; j1++) {
      for (let i = 0; i < nx; i++) if (full[j1][i]) free[i] = 0;
      const h = Y[j1 + 1] - Y[j0];
      let i = 0; while (i < nx) { if (!free[i]) { i++; continue; } let k = i; while (k < nx && free[k]) k++; const w = X[k] - X[i]; if (w >= minW && h >= minH && w * h > best.area) best = { area: w * h, x: X[i], y: Y[j0], w, h }; i = k; }
    }
  }
  return best;
}

function drawingMeasures(cs, lay) {
  const boxIds = cs.boxes.map(b => b.id);
  // Bd: each box as drawn (its body); B: the same as an obstacle (a person's head stands 20 px above its box)
  const Bd = boxIds.map(id => rectOfBox(lay.boxes[id]));
  const B = cs.boxes.map((b, k) => { const r = Bd[k], head = b.head || 0; return { x: r.x, y: r.y - head, w: r.w, h: r.h + head }; });
  const ix = {}; boxIds.forEach((id, i) => ix[id] = i);
  const L = lay.lines.map(l => l.pts.map(p => [p[0], p[1]]));
  const S = L.map(segsOf);
  const m = {};
  m.n = cs.boxes.length; m.m = cs.lines.length; m.frame = cs.frame ? 1 : 0;

  // ---- lines: bends, length, detour
  const bends = L.map(pts => Math.max(0, pts.length - 2));
  m.bends = bends.reduce((a, b) => a + b, 0);
  m.bendsPerLine = m.m ? m.bends / m.m : 0;
  m.bendsMax = Math.max(0, ...bends);
  m.linesStraight = bends.filter(b => b === 0).length;
  m.lines3plusBends = bends.filter(b => b >= 3).length;
  const lens = S.map(ss => ss.reduce((a, s) => a + segLen(s), 0));
  m.lineLength = lens.reduce((a, b) => a + b, 0);
  // the shortest right-angled path between the two boxes' outlines, ignoring everything else
  const direct = cs.lines.map(l => { const a = B[ix[l.f]], b = B[ix[l.t]];
    return Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)) + Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)); });
  m.detour = direct.map((d, i) => lens[i] / Math.max(d, 20));          // per line
  m.detourMax = Math.max(1, ...m.detour);
  m.detourMean = m.m ? m.detour.reduce((a, b) => a + b, 0) / m.m : 1;
  delete m.detour;
  const diag = Math.sqrt(lay.vb[2] * lay.vb[2] + lay.vb[3] * lay.vb[3]);
  m.longestLineShare = Math.max(0, ...lens) / diag;
  // a last stretch into the arrowhead shorter than 24 px: the turn sits on the arrow
  m.shortApproach = S.filter(ss => ss.length > 1 && segLen(ss[ss.length - 1]) < 24).length;
  // a stub: any inner stretch shorter than 12 px (a kink)
  m.kinks = S.reduce((a, ss) => a + ss.filter((s, i) => i > 0 && i < ss.length - 1 && segLen(s) < 12).length, 0);

  // ---- lines against lines
  let crossings = 0, crossingsSharedEnd = 0, touch = 0, onTop = 0, onTopLen = 0, tight = 0, tightLen = 0, tightFan = 0;
  const share = (i, j) => { const a = cs.lines[i], b = cs.lines[j]; return a.f === b.f || a.f === b.t || a.t === b.f || a.t === b.t; };
  const samePair = (i, j) => { const a = cs.lines[i], b = cs.lines[j]; return (a.f === b.f && a.t === b.t) || (a.f === b.t && a.t === b.f); };
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    let top = 0, tg = 0;
    for (const s of S[i]) for (const t of S[j]) {
      if (segsCross(s, t)) { crossings++; if (share(i, j)) crossingsSharedEnd++; continue; }
      if (segTouches(s, t)) touch++;
      const al = segsAlongside(s, t);
      if (al && al.len > 6) { if (al.apart < 3) { top++; onTopLen += al.len; } else if (al.apart < 10) { tg++; tightLen += al.len; } }
    }
    if (top) onTop++;
    // side by side closer than 10 px: a flaw unless the two lines share an end box (a fan out of one box is drawn close on purpose);
    // a fan closer than 7 px is cramped all the same
    if (tg) { if (!share(i, j)) tight++; else if (S[i].some(s => S[j].some(t => { const al = segsAlongside(s, t); return al && al.len > 6 && al.apart >= 3 && al.apart < 7; }))) tightFan++; }
  }
  m.crossings = crossings; m.crossingsSharedEnd = crossingsSharedEnd; m.touches = touch;
  m.linesOnLines = onTop; m.linesOnLinesLen = Math.round(onTopLen);
  m.linesTight = tight;                       // pairs of lines with no shared end running 3 to 10 px apart
  m.fansCramped = tightFan;                   // pairs of lines out of one box running 3 to 7 px apart
  m.crossingsPerLine = m.m ? crossings / m.m : 0;

  // ---- lines against boxes, the frame and its caption
  let through = 0, throughLen = 0, hug = 0;
  S.forEach((ss, i) => { const l = cs.lines[i];
    B.forEach((b, k) => {
      const own = boxIds[k] === l.f || boxIds[k] === l.t;
      const r = insetRect(b, 2);
      let len = 0; for (const s of ss) len += segInsideLen(s, r);
      if (!own && len > 0) { through++; throughLen += len; }
      if (own && len > 6) { through++; throughLen += len; }            // a line that runs through its own box
      if (!own && !len) { for (const s of ss) if (segLen(s) > 12 && distSegRect(s, b) < 8) { hug++; break; } }   // runs within 8 px of a box it does not belong to
    }); });
  m.linesThroughBoxes = through; m.linesHugBoxes = hug;
  m.frameCrossingsExtra = 0; m.linesOnFrame = 0; m.linesThroughCaption = 0;
  if (lay.frame) {
    const f = lay.frame, inside = id => cs.boxes[ix[id]].inFrame;
    S.forEach((ss, i) => { const l = cs.lines[i];
      let x = 0;
      const pin = p => p[0] > f.x && p[0] < f.x + f.w && p[1] > f.y && p[1] < f.y + f.h;
      for (const s of ss) if (pin(s[0]) !== pin(s[1])) x++;
      const expected = inside(l.f) !== inside(l.t) ? 1 : 0;
      m.frameCrossingsExtra += Math.max(0, x - expected);
      // a stretch lying on the dashed frame line
      for (const s of ss) {
        if (isHoriz(s) && (Math.abs(s[0][1] - f.y) < 4 || Math.abs(s[0][1] - f.y - f.h) < 4) && overlapLen(Math.min(s[0][0], s[1][0]), Math.max(s[0][0], s[1][0]), f.x, f.x + f.w) > 6) { m.linesOnFrame++; break; }
        if (isVert(s) && (Math.abs(s[0][0] - f.x) < 4 || Math.abs(s[0][0] - f.x - f.w) < 4) && overlapLen(Math.min(s[0][1], s[1][1]), Math.max(s[0][1], s[1][1]), f.y, f.y + f.h) > 6) { m.linesOnFrame++; break; }
      }
      if (lay.caption) for (const s of ss) if (segHitsRect(s, insetRect(lay.caption, 1))) { m.linesThroughCaption++; break; }
    });
    // a box the frame does not hold drawn inside it, or a box it holds outside
    m.frameWrongBoxes = cs.boxes.filter((b, k) => { const r = B[k]; const within = r.x >= f.x - 1 && r.x + r.w <= f.x + f.w + 1 && r.y >= f.y - 1 && r.y + r.h <= f.y + f.h + 1; const touchesF = rectsOver(r, f, 0);
      return b.inFrame ? !within : touchesF; }).length;
    m.frameAreaShare = (f.w * f.h) / (lay.vb[2] * lay.vb[3]);
    const insideArea = cs.boxes.reduce((a, b, k) => a + (b.inFrame ? B[k].w * B[k].h : 0), 0);
    m.frameFill = insideArea / (f.w * f.h);          // how much of the frame its boxes fill (higher is fuller)
    // The largest rectangle inside the frame with no box in it that could hold one more (the frame's smallest box
    // with the least gap on every side), as a share of the frame: room its boxes leave unused. The strips between the
    // boxes of a tight grid are no such room, however long they are. (A frame of three boxes or more; with fewer the
    // measure says nothing.)
    const held = B.filter((r, k) => cs.boxes[k].inFrame);
    m.frameHole = held.length >= 3 ? largestEmptyRect(f, held, Math.min(...held.map(r => r.w)) + 2 * PLACE.gapX, Math.min(...held.map(r => r.h)) + 2 * PLACE.gapY).area / (f.w * f.h) : 0;
  }

  // ---- labels
  const labels = lay.lines.map(l => l.label ? { x: l.label.x, y: l.label.y, w: l.label.w, h: l.label.h } : null);
  // the "In focus" tags: a label on one, a line through one
  const tags = focusTags(cs, (b, k) => Bd[k], lay.frame); m.labelOnTag = 0; m.linesThroughTag = 0;
  if (tags.length) lay.lines.forEach(l => { for (const t of tags) { if (l.label && rectsOver(l.label, t, 1)) m.labelOnTag++; if (segsOf(l.pts).some(sg => segHitsRect(sg, insetRect(t, 1)))) m.linesThroughTag++; } });
  let ll = 0, lb = 0, lc = 0, lline = 0, lframe = 0, loff = 0, lamb = 0, lnone = 0;
  labels.forEach((r, i) => {
    if (!r) { if (cs.lines[i].text) lnone++; return; }
    for (let j = i + 1; j < labels.length; j++) if (labels[j] && rectsOver(r, labels[j], 1)) ll++;
    for (const b of B) if (rectsOver(r, b, 1)) lb++;
    if (lay.caption && rectsOver(r, lay.caption, 1)) lc++;
    if (lay.frame) { const f = lay.frame;   // the label sits across the dashed frame line
      const crossV = (x) => r.x < x - 1 && r.x + r.w > x + 1 && r.y < f.y + f.h && r.y + r.h > f.y;
      const crossHz = (y) => r.y < y - 1 && r.y + r.h > y + 1 && r.x < f.x + f.w && r.x + r.w > f.x;
      // a label on its own line where that line crosses the frame is expected to straddle it; count only labels whose own line does not cross there
      const ownCrossesHere = S[i].some(s => (isHoriz(s) && (crossV(f.x) || crossV(f.x + f.w)) && s[0][1] > r.y && s[0][1] < r.y + r.h) || (isVert(s) && (crossHz(f.y) || crossHz(f.y + f.h)) && s[0][0] > r.x && s[0][0] < r.x + r.w));
      if ((crossV(f.x) || crossV(f.x + f.w) || crossHz(f.y) || crossHz(f.y + f.h)) && !ownCrossesHere) lframe++;
    }
    // another line (not its own, not a parallel twin) runs under the label
    S.forEach((ss, j) => { if (j === i) return; for (const s of ss) if (segHitsRect(s, insetRect(r, 1))) { lline++; break; } });
    // how far the label is from its own line (0 when the line runs through or touches it)
    const dOwn = Math.min(...S[i].map(s => distSegRect(s, r)));
    if (dOwn > 6) loff++;
    // ambiguity: a foreign line is nearer to the label's centre than its own line is
    const c = [r.x + r.w / 2, r.y + r.h / 2];
    const dc = ss => Math.min(...ss.map(s => distSegRect(s, { x: c[0], y: c[1], w: 0, h: 0 })));
    const own = dc(S[i]); let nearest = Infinity; S.forEach((ss, j) => { if (j !== i && !samePair(i, j)) nearest = Math.min(nearest, dc(ss)); });
    if (nearest + 2 < own) lamb++;
  });
  m.labelOnLabel = ll; m.labelOnBox = lb; m.labelOnCaption = lc; m.labelOnLine = lline; m.labelOnFrame = lframe;
  m.labelOffLine = loff; m.labelAmbiguous = lamb; m.labelMissing = lnone;
  // a label longer than the stretch it sits on (it hangs over the bends at both ends)
  m.labelLongerThanStretch = labels.filter((r, i) => { if (!r) return false; const c = [r.x + r.w / 2, r.y + r.h / 2];
    let best = null, bd = Infinity; for (const s of S[i]) { const d = distSegRect(s, { x: c[0], y: c[1], w: 0, h: 0 }); if (d < bd) { bd = d; best = s; } }
    return best && (isHoriz(best) ? r.w > segLen(best) + 1 : r.h > segLen(best) + 1); }).length;

  // ---- boxes against their content
  const ratios = cs.boxes.map((b, k) => ({ id: b.id, w: Bd[k].w / b.nat.w, h: Bd[k].h / b.nat.h, area: (Bd[k].w * Bd[k].h) / (b.nat.w * b.nat.h) }));
  m.boxAreaRatioMax = Math.max(...ratios.map(r => r.area));
  m.boxAreaRatioMean = ratios.reduce((a, r) => a + r.area, 0) / ratios.length;
  m.boxesOver1_5 = ratios.filter(r => r.area > 1.5).length;
  m.boxesOver2 = ratios.filter(r => r.area > 2).length;
  m.boxHeightRatioMax = Math.max(...ratios.map(r => r.h));
  m.boxWidthRatioMax = Math.max(...ratios.map(r => r.w));
  m.boxesUnderContent = ratios.filter(r => r.w < 0.98 || r.h < 0.98).length;
  m.worstBox = ratios.reduce((a, r) => r.area > a.area ? r : a).id;
  m.boxOnBox = 0; for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) if (rectsOver(B[i], B[j], 0)) m.boxOnBox++;
  // unequal neighbours: the largest drawn box area over the smallest
  const areas = Bd.map(b => b.w * b.h); m.boxAreaSpread = Math.max(...areas) / Math.min(...areas);

  // ---- space
  const vb = { x: lay.vb[0], y: lay.vb[1], w: lay.vb[2], h: lay.vb[3] };
  m.width = Math.round(vb.w); m.height = Math.round(vb.h); m.aspect = vb.w / vb.h;
  const fit = Math.min(LAYOUT_CANVAS.w / vb.w, LAYOUT_CANVAS.h / vb.h);
  m.scale = fit;                                           // the scale the maximized view shows it at; over 1 it is enlarged, under 1 the text is smaller than designed
  m.scaleCard = Math.min(1, LAYOUT_CARD.w / vb.w, LAYOUT_CARD.h / vb.h); // the scale in the page before maximizing (never enlarged there)
  m.small = fit < 0.999 ? 1 : 0;                           // drawn smaller than designed even when maximized
  m.canvasUsed = (vb.w * fit * vb.h * fit) / (LAYOUT_CANVAS.w * LAYOUT_CANVAS.h);   // share of the canvas the drawing's bounds cover when fitted (higher is fuller)
  m.fitsByWidth08 = LAYOUT_CANVAS.w / vb.w >= 0.8 ? 1 : 0;           // the report's own rule
  // content bounds: boxes, frame, labels and lines without the margins
  const all = [...B, ...labels.filter(Boolean)]; if (lay.frame) all.push(lay.frame);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of all) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  for (const pts of L) for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  const cb = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const boxArea = Bd.reduce((a, b) => a + b.w * b.h, 0), natArea = cs.boxes.reduce((a, b) => a + b.nat.w * b.nat.h, 0);
  const labelArea = labels.filter(Boolean).reduce((a, r) => a + r.w * r.h, 0);
  m.inkShare = (boxArea + labelArea) / (cb.w * cb.h);      // share of the content bounds that boxes and labels cover
  m.contentShare = (natArea + labelArea) / (cb.w * cb.h);  // the same with each box at its content's size: what the drawing needs against what it takes
  // ---- crowding: the smallest clearances
  let minBoxGap = Infinity; for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) minBoxGap = Math.min(minBoxGap, rectGap(B[i], B[j]));
  m.minBoxGap = Number.isFinite(minBoxGap) ? minBoxGap : 0;
  let minLabelGap = Infinity, labelsTight = 0;
  labels.forEach((r, i) => { if (!r) return;
    for (let j = i + 1; j < labels.length; j++) if (labels[j]) { const g = rectGap(r, labels[j]); minLabelGap = Math.min(minLabelGap, g); if (g < 4 && !rectsOver(r, labels[j], 1)) labelsTight++; }
    B.forEach((b, k) => { const g = rectGap(r, b); if (g < 4 && !rectsOver(r, b, 1)) labelsTight++; }); });
  m.labelsTight = labelsTight;                             // label within 4 px of another label or a box, not on it
  // ---- direction: the share of lines whose arrow points the diagram's main way (right or down, whichever more lines follow)
  let right = 0, down = 0, left = 0, up = 0;
  cs.lines.forEach(l => { const a = B[ix[l.f]], b = B[ix[l.t]]; const dx = (b.x + b.w / 2) - (a.x + a.w / 2), dy = (b.y + b.h / 2) - (a.y + a.h / 2);
    if (Math.abs(dx) >= Math.abs(dy)) { if (dx > 0) right++; else left++; } else { if (dy > 0) down++; else up++; } });
  m.flowMain = m.m ? Math.max(right, down, left, up) / m.m : 1;
  m.flowBack = m.m ? (left + up) / m.m : 0;                // share of lines pointing left or up

  // ---- the flaw count after Stoerrle 2016: bends, intersections that mean nothing, things on or too near each other
  m.nearMisses = m.linesTight + m.fansCramped + m.linesHugBoxes + m.labelsTight;
  m.flaws = m.bends + m.crossings + m.linesThroughBoxes + m.linesOnLines + m.labelOnLabel + m.labelOnBox + m.labelOnCaption + m.labelOnLine + m.boxOnBox + m.nearMisses;
  m.flawRate = m.flaws / (m.n + m.m + labels.filter(Boolean).length + (lay.frame ? 1 : 0));
  // ---- hard faults in one number (each must be zero) and soft ones
  m.hardFaults = m.linesThroughBoxes + m.linesOnLines + m.labelOnLabel + m.labelOnBox + m.labelOnCaption + m.labelOnLine + m.boxOnBox + (m.frameWrongBoxes || 0) + m.linesThroughCaption + m.labelOnTag + m.linesThroughTag;
  if (lay.ms != null) m.ms = Math.round(lay.ms);
  for (const k of Object.keys(m)) if (typeof m[k] === 'number' && !Number.isInteger(m[k])) m[k] = Math.round(m[k] * 1000) / 1000;
  return m;
}


/* ---- From placed boxes to a finished drawing, and the score a finished drawing is judged by ----
     frameAround(case, rect)             the frame round the boxes it holds: their bounds plus the frame's padding
     finishDrawing(case, rects, frame)   lines (routeLines) and labels (placeLabels) on boxes that are placed
     judgeDrawing(case, rect)            finish + measure + score in one step: what every candidate drawing goes through
     drawingScore(m), growthPrice(...)   the stated score: lower is better */
const DRAW_MARGIN = { x: 36, y: 30 };
const FRAME_PAD = { side: 40, top: 44, bottom: 66, personTop: 56, outside: 44 };   // padding inside the frame; least room between the frame and a box outside it (as place.js)

// The price of growth: growth resists the more a box has grown (owner, 13 Nov 2026). A box at the size of
// its text costs nothing. Growth is priced on how much larger the box is drawn than its text needs (area, the same
// ratio the measures list), and the price rises with the square of it: each further step costs more than the one
// before. `at` is the growth that costs as much as one bend: with 0.4, a box 10% larger costs a sixteenth of a
// bend, 20% a quarter, 40% one bend, 50% one and a half, 70% three, twice its text six and a quarter.
const GROW = { at: 0.4 };
const SCORE = { hard: 1000, cross: 200, bend: 30, multi: 30, near: 12, ambiguous: 15, labelOnFrame: 10, frameCross: 40, onFrame: 20, scale: 700, length: 0.05, back: 8, touch: 25, hole: 300, holeFree: 0.1, tall: 55 };

function growthPrice(cs, rect, G = GROW) {
  let p = 0;
  cs.boxes.forEach((b, i) => { const g = (rect[i].w * rect[i].h) / (b.nat.w * b.nat.h) - 1; if (g > 1e-6) { const r = g / G.at; p += SCORE.bend * r * r; } });      // the square as a product: correctly rounded in every browser, where Math.pow may differ in the last bit
  return p;
}
// The score of a finished drawing: lower is better. Faults first, then what the reading studies of the research note
// found to matter most (crossings, then bends), then near misses, then size and length. A crossing weighs 200 (6.7
// bends): the bar of #1473 puts crossings first and bends second, and among finished drawings of one diagram a lower
// weight often kept the one with a crossing more to save a few bends.
function drawingScore(m) {
  return SCORE.hard * m.hardFaults + SCORE.cross * m.crossings + SCORE.bend * m.bends + SCORE.near * m.nearMisses + SCORE.ambiguous * m.labelAmbiguous + SCORE.labelOnFrame * m.labelOnFrame + SCORE.frameCross * m.frameCrossingsExtra + SCORE.onFrame * m.linesOnFrame +
    SCORE.scale * (1 / Math.min(1, m.scale) - 1) + SCORE.length * m.lineLength + SCORE.back * m.flowBack * m.m + SCORE.touch * m.touches +
    SCORE.tall * Math.max(0, 1.75 - (m.aspect || 1)) +
    // Room inside the frame used unevenly: the largest block of the frame with no box in it that could hold one, past
    // a tenth of the frame; each further tenth weighs a bend. (A quarter was free at first: of the five drawings the
    // review of #1473 called weak for their empty room, four had an empty block of 15% to 24%, which then cost nothing.)
    SCORE.hole * Math.max(0, (m.frameHole || 0) - SCORE.holeFree);
}

function frameAround(cs, rect, F = FRAME_PAD) {
  if (!cs.frame) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, person = false;
  cs.boxes.forEach((b, i) => { if (!b.inFrame) return; const r = rect[i]; x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); y0 = Math.min(y0, r.y - (b.head || 0)); y1 = Math.max(y1, r.y + r.h); if (b.head) person = true; });
  if (x0 === Infinity) return null;
  const top = person ? F.personTop : F.top;
  const f = { x: x0 - F.side, y: y0 - top, w: x1 - x0 + 2 * F.side, h: y1 - y0 + top + F.bottom };
  const grow = Math.max(0, cs.frame.caption.w + 40 - f.w); if (grow) { f.x -= grow / 2; f.w += grow; }
  return f;
}

function captionSpots(cs, frame) {
  if (!frame || !cs.frame) return [];
  const c = cs.frame.caption, f = frame;
  return [
    { x: f.x + 20, y: f.y + f.h - c.h - 12, w: c.w, h: c.h, corner: 'bottom left' },
    { x: f.x + f.w - 20 - c.w, y: f.y + f.h - c.h - 12, w: c.w, h: c.h, corner: 'bottom right', anchor: 'end' },
    { x: f.x + 20, y: f.y + 10, w: c.w, h: c.h, corner: 'top left' },
    { x: f.x + f.w - 20 - c.w, y: f.y + 10, w: c.w, h: c.h, corner: 'top right', anchor: 'end' }];
}

// rects: by box id, or an array in the order of the case's boxes
function finishDrawing(cs, rects, frame, options = {}) { return stepsDone(finishSteps(cs, rects, frame, options)); }
function* finishSteps(cs, rects, frame, options = {}) {
  const at = Array.isArray(rects) ? (b, i) => rects[i] : b => rects[b.id];
  const boxes = cs.boxes.map((b, i) => { const r = at(b, i); return { id: b.id, x: r.x, y: r.y, w: r.w, h: r.h, head: b.head || 0, inFrame: !!b.inFrame }; });
  const obstacles = boxes.map(b => ({ x: b.x, y: b.y - b.head, w: b.w, h: b.h + b.head }));
  const spots = captionSpots(cs, frame);
  const clashes = (polys, r) => { let n = 0; for (const pts of polys) for (let k = 1; k < pts.length; k++) if (segNearRect(pts[k - 1], pts[k], r, 2)) { n++; break; } for (const o of obstacles) if (o.x < r.x + r.w && o.x + o.w > r.x && o.y < r.y + r.h && o.y + o.h > r.y) n += 5; return n; };
  // the lines are first routed as if the frame had no caption; the caption then takes the corner they leave free
  // (the usual corner, bottom left, when it is free); only if every corner has a line through it are the lines
  // routed again around the caption in the least busy corner
  let caption = null;
  const router = fr => ({ ...(options.router || {}), tags: focusTags(cs, at, fr) });
  let routed = yield* routeSteps(boxes, cs.lines, frame, null, router(frame));
  if (spots.length) { let best = spots[0], bc = clashes(routed.lines, spots[0]);
    for (const s of spots.slice(1)) { const c = clashes(routed.lines, s); if (c < bc) { bc = c; best = s; } }
    caption = best;
    if (bc > 0) { const first = routed, again = yield* routeSteps(boxes, cs.lines, frame, caption, router(frame)); if (clashes(again.lines, caption) < bc) routed = again;
      // If going round the caption costs bends (or it cannot be gone round), the frame is made wider on one
      // side instead, just far enough for the caption to sit beside the lines that leave through the bottom of the
      // frame: the lines stay as they were. Only where no box outside the frame is in the way of the wider frame.
      const bendsOf = polys => polys.reduce((n, p) => n + p.length - 2, 0);
      if (options.captionRoom !== false && (bendsOf(routed.lines) > bendsOf(first.lines) || clashes(routed.lines, caption) > 0)) {
        const c = cs.frame.caption, f = frame, strip = { x: f.x, y: f.y + f.h - c.h - 14, w: f.w, h: c.h + 14 }; let lo = Infinity, hi = -Infinity;
        for (const pts of first.lines) for (let k = 1; k < pts.length; k++) if (segNearRect(pts[k - 1], pts[k], strip, 0)) { lo = Math.min(lo, Math.max(f.x, Math.min(pts[k - 1][0], pts[k][0]))); hi = Math.max(hi, Math.min(f.x + f.w, Math.max(pts[k - 1][0], pts[k][0]))); }
        if (lo <= hi) { const opts = [];
          { const fx = Math.min(f.x, lo - 8 - c.w - 20); opts.push({ grow: f.x - fx, frame: { x: fx, y: f.y, w: f.x + f.w - fx, h: f.h }, caption: { x: fx + 20, y: f.y + f.h - c.h - 12, w: c.w, h: c.h, corner: 'bottom left' } }); }
          { const fr = Math.max(f.x + f.w, hi + 8 + c.w + 20); opts.push({ grow: fr - f.x - f.w, frame: { x: f.x, y: f.y, w: fr - f.x, h: f.h }, caption: { x: fr - 20 - c.w, y: f.y + f.h - c.h - 12, w: c.w, h: c.h, corner: 'bottom right', anchor: 'end' } }); }
          opts.sort((a, b) => a.grow - b.grow);
          const clearOf = fr => boxes.every((b, i) => b.inFrame || Math.max(obstacles[i].x - fr.x - fr.w, fr.x - obstacles[i].x - obstacles[i].w) >= FRAME_PAD.outside - 0.01 || Math.max(obstacles[i].y - fr.y - fr.h, fr.y - obstacles[i].y - obstacles[i].h) >= FRAME_PAD.outside - 0.01);
          for (const o of opts) { if (o.grow > c.w + 60 || !clearOf(o.frame)) continue;
            const r2 = yield* routeSteps(boxes, cs.lines, o.frame, o.caption, router(o.frame));
            if (clashes(r2.lines, o.caption) === 0 && bendsOf(r2.lines) < bendsOf(routed.lines) + (clashes(routed.lines, caption) > 0 ? 3 : 0)) { routed = r2; frame = o.frame; caption = o.caption; break; } } } } } }
  const sizes = cs.lines.map(l => (l.text || l.tech) && l.label ? l.label : null); yield;
  const labels = placeLabels(routed.lines, sizes, obstacles, frame, caption, { ...(options.labels || {}), both: cs.lines.map(l => !!l.both), tags: focusTags(cs, at, frame) });
  // bounds of everything drawn
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (ax, ay, bx, by) => { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by); };
  obstacles.forEach(o => add(o.x, o.y, o.x + o.w, o.y + o.h));
  if (frame) add(frame.x, frame.y, frame.x + frame.w, frame.y + frame.h);
  routed.lines.forEach(pts => pts.forEach(p => add(p[0] - 6, p[1] - 6, p[0] + 6, p[1] + 6)));
  labels.forEach(r => { if (r) add(r.x, r.y, r.x + r.w, r.y + r.h); });
  return { boxes: Object.fromEntries(boxes.map(b => [b.id, { x: b.x, y: b.y, w: b.w, h: b.h }])), frame: frame ? { ...frame } : null,
    caption: caption ? { x: caption.x, y: caption.y, w: caption.w, h: caption.h, anchor: caption.anchor || 'start' } : null,
    lines: routed.lines.map((pts, i) => ({ pts, label: labels[i] ? { x: labels[i].x, y: labels[i].y, w: labels[i].w, h: labels[i].h } : null })),
    vb: [x0 - DRAW_MARGIN.x, y0 - DRAW_MARGIN.y, x1 - x0 + 2 * DRAW_MARGIN.x, y1 - y0 + 2 * DRAW_MARGIN.y], failed: routed.failed };
}

// one candidate drawing, judged: rect is an array in the order of the case's boxes; the frame is derived from it
function judgeDrawing(cs, rect, options = {}) { return stepsDone(judgeSteps(cs, rect, options)); }
function* judgeSteps(cs, rect, options = {}) {
  const frame = options.frame !== undefined ? options.frame : frameAround(cs, rect);
  const fin = yield* finishSteps(cs, rect, frame, options); yield;
  const m = drawingMeasures(cs, fin);
  const gp = growthPrice(cs, rect, options.grow || GROW);
  // a line's second and further bends cost more than its first: a reader takes a line with two bends as the
  // thing to remove, and one long detour reads worse than two lines with a corner each
  m.multi = fin.lines.reduce((n, l) => n + Math.max(0, l.pts.length - 3), 0);
  return { fin, m, gp, s: drawingScore(m) + gp - SCORE.back * twoHeadedBack(cs, rect) + (options.multi != null ? options.multi : SCORE.multi) * m.multi };
}
// Lines with a head at both ends. Such a line points neither way, so it never counts as pointing back: the
// measures count it by the way it is stored, and the score takes that count out again.
function twoHeadedBack(cs, rect) {
  let n = 0; const ix = {}; cs.boxes.forEach((b, i) => ix[b.id] = i);
  for (const l of cs.lines) { if (!l.both) continue; const a = rect[ix[l.f]], b = rect[ix[l.t]], dx = (b.x + b.w / 2) - (a.x + a.w / 2), dy = (b.y + b.h / 2) - (a.y + a.h / 2);
    if (Math.abs(dx) >= Math.abs(dy) ? dx <= 0 : dy <= 0) n++; }
  return n;
}


/* ---- The finishing pass ----
   It works on the finished drawing, in pixels, not on the grid. The lines are taken most bends first. For a bent
   line it works out what would let the line run straight: its two boxes must face each other (their sides overlap
   by `face`), with nothing between them, and with room for the line's label. The ways to get there, cheapest first:
     1. sliding one end box, or both, as far as they are free to go with nothing else disturbed;
     2. sliding an end box all the way, pushing along the boxes stacked in its way and taking along the boxes that
        would otherwise lose a straight line of their own (the stack it sits in); or, when the two boxes already
        face each other and another box stands in between, sliding that box out of the way; or putting a box whose
        only lines go to one box beside that box;
     3. growing a box toward the other, after it has slid as far as it freely can, by exactly what is missing.
   Sliding comes first for every line; growth is tried only when no line can be improved by sliding (the last
   resort). Each candidate is drawn for real (routed, labelled, measured) and kept only if the whole drawing is
   better: fewer bends (or as many, with a crossing, a fault or a line's second bend less), no more crossings or
   faults than before, and a lower score. Growth has a price that rises with the growth (growthPrice) and is paid
   for by the line it is for: the price of this step's growth must be less than the bends that line loses are
   worth. After a change that is kept the list of lines is built again; the pass stops when no line can be improved
   or its count of drawings is used up. At the end it says, for every line that keeps two or more bends, why it
   could not be straightened (`why`). Everything is in a fixed order; nothing is random. */
const FINISH = {
  face: 32,                // two boxes face each other when their sides overlap by this much: the line attaches at least 16 px from a corner
  gapX: 64, gapY: 52,      // least gap between two boxes side by side, one above the other (as place.js)
  labelPadX: 40, labelPadY: 36,
  clear: 14,               // the router's clearance round a box
  maxDrawings: 60,         // candidates drawn for real, at the most (a count, not a clock: the same picture on every machine)
  maxKept: 12,
};
const SLACK = 0.01;

function* finishingPass(cs, rect0, options = {}) {
  const O = { ...FINISH, ...options }, F = FRAME_PAD, N = cs.boxes.length, ix = {}; cs.boxes.forEach((b, i) => ix[b.id] = i);
  const head = cs.boxes.map(b => b.head || 0), inF = cs.boxes.map(b => !!(cs.frame && b.inFrame));
  // along an axis (0 = x, 1 = y): where a box begins and ends as an obstacle (a person's head included), and its body
  const lo = (R, i, ax) => ax ? R[i].y - head[i] : R[i].x, hi = (R, i, ax) => ax ? R[i].y + R[i].h : R[i].x + R[i].w;
  const blo = (R, i, ax) => ax ? R[i].y : R[i].x, mid = (R, i, ax) => (blo(R, i, ax) + hi(R, i, ax)) / 2;
  const gap = (R, i, j, ax) => Math.max(lo(R, i, ax), lo(R, j, ax)) - Math.min(hi(R, i, ax), hi(R, j, ax));     // negative when they overlap
  const bov = (R, i, j, ax) => Math.min(hi(R, i, ax), hi(R, j, ax)) - Math.max(blo(R, i, ax), blo(R, j, ax));   // how far the bodies overlap
  const clone = R => R.map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
  // the labels between each pair of boxes
  const pairL = new Map();
  cs.lines.forEach(l => { const a = ix[l.f], b = ix[l.t]; if (a === b || !(l.label && (l.text || l.tech))) return; const k = a < b ? a * N + b : b * N + a, e = pairL.get(k) || { w: 0, h: 0, n: 0, sumW: 0, sumH: 0 }; e.w = Math.max(e.w, l.label.w); e.h = Math.max(e.h, l.label.h); e.n++; e.sumW += l.label.w + 10; e.sumH += l.label.h + 8; pairL.set(k, e); });
  // the room the labels of a pair of boxes need along their lines: one label's size; for two or more lines between the
  // same two boxes, the labels beside each other when the boxes face each other over enough width (or height), else
  // one after the other along the lines (as place.js sizes the gap)
  const roomY = (L, i, j) => L.n < 2 ? L.h : (L.sumW <= Math.min(cs.boxes[i].nat.w, cs.boxes[j].nat.w) - 24 ? L.h : L.sumH);
  const roomX = (L, i, j) => L.n < 2 ? L.w : (L.sumH <= Math.min(cs.boxes[i].nat.h, cs.boxes[j].nat.h) - 24 ? L.w : L.sumW);
  // the least gap two boxes keep along an axis. Boxes joined by a labelled line that face each other across the gap keep
  // the room their label has now; the two boxes of the line being straightened get the room its label needs.
  const need = (base, i, j, ax, target) => { let d = ax ? O.gapY : O.gapX; const L = pairL.get(i < j ? i * N + j : j * N + i);
    if (L) { const crosses = inF[i] !== inF[j];
      const want = ax ? roomY(L, i, j) + O.labelPadY + (crosses ? (inF[mid(base, i, 1) > mid(base, j, 1) ? i : j] ? F.top : F.bottom) + 6 : 0) : roomX(L, i, j) + O.labelPadX + (crosses ? F.side + 6 : 0);
      if (target) d = Math.max(d, want); else if (gap(base, i, j, 1 - ax) < 0) d = Math.max(d, Math.min(want, gap(base, i, j, ax))); }
    return d; };
  const fgap = (R, o, f, ax) => ax ? Math.max(lo(R, o, 1), f.y) - Math.min(hi(R, o, 1), f.y + f.h) : Math.max(R[o].x, f.x) - Math.min(R[o].x + R[o].w, f.x + f.w);
  // is the placement in order: every two boxes apart along one axis at least, every outsider clear of the frame
  const pairOK = (R, base, i, j, tgt) => gap(R, i, j, 0) >= need(base, i, j, 0, tgt) - SLACK || gap(R, i, j, 1) >= need(base, i, j, 1, tgt) - SLACK;
  const outOK = (R, o, f) => fgap(R, o, f, 0) >= F.outside - SLACK || fgap(R, o, f, 1) >= F.outside - SLACK;

  // Moves along one axis and everything they set in motion. `start`: [{ i, shift } | { i, grow, side }]. A box in the way
  // is pushed on (never past another: the order of boxes along the axis stays as it is); a box that would lose a
  // straight line to a box that moved is taken along; an outsider is pushed away by the frame when it grows. A box
  // that would have to move both ways, or a box that is held, ends it: the move is not possible. Returns the new
  // placement or null.
  function settle(base, ax, start, held, straight, target) {
    const R = clone(base), dir = new Int8Array(N), baseOK = new Uint8Array(N * N), f0 = frameAround(cs, base), outBase = new Uint8Array(N);
    for (let i = 0; i < N; i++) { for (let j = i + 1; j < N; j++) if (pairOK(base, base, i, j, false)) baseOK[i * N + j] = 1; if (f0 && !inF[i] && outOK(base, i, f0)) outBase[i] = 1; }
    const isTarget = (i, j) => target && ((target[0] === i && target[1] === j) || (target[0] === j && target[1] === i));
    const shift = (i, d) => { if (Math.abs(d) < SLACK) return true; const s = d > 0 ? 1 : -1; if (held.has(i) || dir[i] === -s) return false; dir[i] = s; if (ax) R[i].y += d; else R[i].x += d; return true; };
    for (const st of start) {
      if (st.shift != null) { const h = held.has(st.i); held.delete(st.i); const ok = shift(st.i, st.shift); if (h) held.add(st.i); if (!ok) return null; }
      else { const r = R[st.i]; if (st.side > 0) { if (ax) r.h += st.grow; else r.w += st.grow; } else { if (ax) { r.y -= st.grow; r.h += st.grow; } else { r.x -= st.grow; r.w += st.grow; } } if (dir[st.i] === -st.side) return null; dir[st.i] = st.side; } }
    for (let round = 0; round < 6 * N + 6; round++) { let changed = false;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { if (i === j || !dir[i]) continue; const a = Math.min(i, j), b = Math.max(i, j); if (!baseOK[a * N + b]) continue;
        if (isTarget(i, j) || pairOK(R, base, i, j, false)) continue;      // the two boxes of the line being straightened are given their room afterwards
        // j stands in the way of i: it is pushed on, away from i, the way they stood before
        const s = mid(base, j, ax) > mid(base, i, ax) || (mid(base, j, ax) === mid(base, i, ax) && j > i) ? 1 : -1, d = need(base, i, j, ax, false) - gap(R, i, j, ax);
        if (d <= SLACK) continue;
        if (!shift(j, s * d)) { if (!shift(i, -s * d)) return null; } changed = true; }
      for (const L of straight) { if (L.ov !== ax) continue; const ov = bov(R, L.a, L.b, ax); if (ov >= L.floor - SLACK) continue; const d = L.floor - ov;
        const up = mid(R, L.a, ax) > mid(R, L.b, ax) ? L.a : L.b, down = up === L.a ? L.b : L.a;      // `up` is further along the axis
        if (!held.has(down) && dir[down] !== -1 && (dir[down] === 1 || dir[up] === 1) && shift(down, d)) { changed = true; continue; }
        if (!held.has(up) && dir[up] !== 1 && shift(up, -d)) { changed = true; continue; }
        if (!shift(down, d)) return null; changed = true; }
      const f = frameAround(cs, R);
      if (f) for (let o = 0; o < N; o++) { if (inF[o] || !outBase[o] || outOK(R, o, f)) continue;
        const s = (ax ? R[o].y + R[o].h / 2 > f0.y + f0.h / 2 : R[o].x + R[o].w / 2 > f0.x + f0.w / 2) ? 1 : -1, d = F.outside - fgap(R, o, f, ax);
        if (d <= SLACK || !shift(o, s * d)) return null; changed = true; }
      if (!changed) { // in order everywhere?
        for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (baseOK[i * N + j] && !isTarget(i, j) && !pairOK(R, base, i, j, false)) return null;
        if (f) for (let o = 0; o < N; o++) if (!inF[o] && outBase[o] && !outOK(R, o, f)) return null;
        return R; } }
    return null;
  }
  // how far box i can slide along ax in direction s with nothing else disturbed
  function freeSlide(R, i, ax, s, straight) {
    let t = Infinity;
    for (let j = 0; j < N; j++) { if (j === i || !pairOK(R, R, i, j, false)) continue; if (gap(R, i, j, 1 - ax) >= need(R, i, j, 1 - ax, false) - SLACK) continue;
      if ((mid(R, j, ax) - mid(R, i, ax)) * s > 0) t = Math.min(t, gap(R, i, j, ax) - need(R, i, j, ax, false)); }
    for (const L of straight) { if (L.ov !== ax || (L.a !== i && L.b !== i)) continue; const v = L.a === i ? L.b : L.a;
      t = Math.min(t, s > 0 ? hi(R, v, ax) - L.floor - blo(R, i, ax) : hi(R, i, ax) - L.floor - blo(R, v, ax)); }
    return Math.max(0, t);
  }
  // how many different boxes each box has a line to
  const partners = cs.boxes.map((_, i) => { const set = new Set(); cs.lines.forEach(l => { const a = ix[l.f], b = ix[l.t]; if (a === i && b !== i) set.add(b); if (b === i && a !== i) set.add(a); }); return set.size; });
  const sigOf = R => R.map(r => Math.round(r.x * 2) + ',' + Math.round(r.y * 2) + ',' + Math.round(r.w * 2) + ',' + Math.round(r.h * 2)).join(';');
  // is there a free way straight across between a and b, which face each other along `line` (0: the line runs along x)
  function blockers(R, a, b, line) { const ov = 1 - line, b0 = Math.max(blo(R, a, ov), blo(R, b, ov)) + 12, b1 = Math.min(hi(R, a, ov), hi(R, b, ov)) - 12;
    const c0 = Math.min(hi(R, a, line), hi(R, b, line)), c1 = Math.max(lo(R, a, line), lo(R, b, line)); const cuts = [], who = [];
    for (let c = 0; c < N; c++) { if (c === a || c === b) continue; if (hi(R, c, line) <= c0 + SLACK || lo(R, c, line) >= c1 - SLACK) continue; const x0 = lo(R, c, ov) - O.clear, x1 = hi(R, c, ov) + O.clear; if (x1 <= b0 || x0 >= b1) continue; cuts.push([x0, x1]); who.push(c); }
    cuts.sort((p, q) => p[0] - q[0]); let at = b0, free = -1; for (const [x0, x1] of cuts) { if (x0 >= at) free = Math.max(free, x0 - at); at = Math.max(at, x1); } if (b1 >= at) free = Math.max(free, b1 - at); if (b1 - b0 < 0) free = -1;
    return { free: cuts.length ? free : b1 - b0, who, band: [b0, b1] }; }

  // the ways to let line li run straight, in tiers, cheapest first; each is a placement to draw
  function candidates(R, li, straight) {
    const l = cs.lines[li], A = ix[l.f], B = ix[l.t]; if (A === B) return [];
    const tiers = [[], [], []], seen = new Set();
    const put = (tier, R2, what) => { if (!R2) return; const sig = sigOf(R2); if (seen.has(sig)) return; seen.add(sig); tiers[tier].push({ R: R2, what, sig }); };
    // after the two boxes face each other: room for the label along the line, and a free way across
    const complete = (R1, line) => { if (!R1) return null; let R2 = R1;
      const want = need(R1, A, B, line, true), g = gap(R1, A, B, line);
      if (g < want - SLACK) { const s = mid(R1, B, line) > mid(R1, A, line) ? 1 : -1, bx = frameAround(cs, R1), outerB = !inF[B] && inF[A] ? true : !inF[A] && inF[B] ? false : null;
        const cx = R1.reduce((t, r) => t + (line ? r.y + r.h / 2 : r.x + r.w / 2), 0) / N, farB = outerB != null ? outerB : Math.abs(mid(R1, B, line) - cx) >= Math.abs(mid(R1, A, line) - cx);
        R2 = (farB ? settle(R1, line, [{ i: B, shift: s * (want - g) }], new Set([A]), straight, null) : null) || settle(R1, line, [{ i: A, shift: -s * (want - g) }], new Set([B]), straight, null) || (farB ? null : settle(R1, line, [{ i: B, shift: s * (want - g) }], new Set([A]), straight, null));
        if (!R2) return null; }
      if (bov(R2, A, B, 1 - line) < O.face - 1) return null;
      return blockers(R2, A, B, line).free >= 0 ? R2 : null; };
    for (const line of [0, 1]) { const mv = 1 - line;                       // the line would run along `line`; the boxes must overlap along `mv`
      if (gap(R, A, B, line) <= 0) continue;                                // side by side along this axis they are not
      const ov = bov(R, A, B, mv), d = O.face - ov, s = mid(R, B, mv) > mid(R, A, mv) ? 1 : -1, name = line ? 'down' : 'across';
      if (d <= SLACK) { // they face each other already: is a box in the way?
        const bl = blockers(R, A, B, line);
        if (bl.free >= 0) { put(0, complete(R, line), `move boxes ${A} and ${B} apart for the label of line ${li} (${name})`); continue; }      // the way is free: all that can be missing is room for the label
        for (const c of bl.who) { const up = bl.band[0] - (lo(R, c, mv) - O.clear) + 2, dn = (hi(R, c, mv) + O.clear) - bl.band[1] + 2;
          put(1, complete(settle(R, mv, [{ i: c, shift: up }], new Set([A, B]), straight, null), line), `box ${c} out of the way of line ${li} (${name})`);
          put(1, complete(settle(R, mv, [{ i: c, shift: -dn }], new Set([A, B]), straight, null), line), `box ${c} out of the way of line ${li} (${name})`); }
        continue; }
      const fa = Math.min(d, freeSlide(R, A, mv, s, straight)), fb = Math.min(d, freeSlide(R, B, mv, -s, straight));
      // 1. free slides: A as far as it is free, B the rest; and the other way round
      if (fa + fb >= d - SLACK) { for (const [x, y] of [[fa, d - fa], [d - fb, fb]]) { const R1 = settle(R, mv, [{ i: A, shift: s * x }, { i: B, shift: -s * y }], new Set(), straight, [A, B]); put(0, complete(R1, line), `slide ${x > SLACK ? 'box ' + A + ' by ' + Math.round(x) : ''}${x > SLACK && y > SLACK ? ' and ' : ''}${y > SLACK ? 'box ' + B + ' by ' + Math.round(y) : ''} to straighten line ${li} (${name})`); } }
      // 2. one end all the way, with its stack; or half each
      put(1, complete(settle(R, mv, [{ i: A, shift: s * d }], new Set([B]), straight, [A, B]), line), `slide box ${A} and its stack by ${Math.round(d)} to straighten line ${li} (${name})`);
      put(1, complete(settle(R, mv, [{ i: B, shift: -s * d }], new Set([A]), straight, [A, B]), line), `slide box ${B} and its stack by ${Math.round(d)} to straighten line ${li} (${name})`);
      { const R1 = settle(R, mv, [{ i: A, shift: s * d / 2 }], new Set([B]), straight, [A, B]); put(1, complete(R1 && settle(R1, mv, [{ i: B, shift: -s * d / 2 }], new Set([A]), straight, [A, B]), line), `slide boxes ${A} and ${B} and their stacks by ${Math.round(d / 2)} each to straighten line ${li} (${name})`); }
      // 3. growth, for what free sliding leaves: A grows toward B, or B toward A
      const rest = d - fa - fb;
      if (rest > SLACK) { const R1 = fa + fb > SLACK ? settle(R, mv, [{ i: A, shift: s * fa }, { i: B, shift: -s * fb }], new Set(), straight, [A, B]) : R;
        if (R1) put(2, complete(settle(R1, mv, [{ i: A, grow: rest, side: s }], new Set([B]), straight, [A, B]), line), `grow box ${A} by ${Math.round(rest)}${fa + fb > SLACK ? ' after sliding' : ''} to straighten line ${li} (${name})`);
        if (R1) put(2, complete(settle(R1, mv, [{ i: B, grow: rest, side: -s }], new Set([A]), straight, [A, B]), line), `grow box ${B} by ${Math.round(rest)}${fa + fb > SLACK ? ' after sliding' : ''} to straighten line ${li} (${name})`); }
    }
    // 4. a box whose only lines go to the other box of this line (a store, a topic, a caller with one line) is put beside
    //    that box, in the middle of one of its four sides, where there is room: nothing else moves
    if (O.reseat !== false) for (const [X, Pn] of [[A, B], [B, A]]) { if (partners[X] !== 1) continue;
      for (const side of [0, 1, 2, 3]) { const ax = side < 2 ? 0 : 1, s = side % 2 ? 1 : -1, R2 = clone(R), crosses = inF[X] !== inF[Pn];
        const want = Math.max(need(R, X, Pn, ax, true), crosses ? (ax ? (s < 0 ? F.personTop : F.bottom) : F.side) + F.outside : 0);
        if (ax === 0) { R2[X].y = R[Pn].y + R[Pn].h / 2 - R[X].h / 2; R2[X].x = s < 0 ? R[Pn].x - want - R[X].w : R[Pn].x + R[Pn].w + want; }
        else { R2[X].x = R[Pn].x + R[Pn].w / 2 - R[X].w / 2; R2[X].y = s < 0 ? lo(R, Pn, 1) - want - R[X].h : hi(R, Pn, 1) + want + head[X]; }
        if (Math.abs(R2[X].x - R[X].x) < 1 && Math.abs(R2[X].y - R[X].y) < 1) continue;
        let ok = true; for (let j = 0; j < N && ok; j++) if (j !== X && j !== Pn && !pairOK(R2, R2, X, j, false)) ok = false;
        const f2 = ok ? frameAround(cs, R2) : null; if (f2) for (let o = 0; o < N && ok; o++) if (!inF[o] && !outOK(R2, o, f2)) ok = false;
        if (!ok || blockers(R2, X, Pn, ax).free < 0) continue;
        put(1, R2, `put box ${X} beside box ${Pn}, the only box it has a line to, to straighten line ${li} (${ax ? 'down' : 'across'})`); } }
    return tiers;
  }

  // the work counted (layoutCase): a drawing counts WORK_DRAWING units for each line and each pair of boxes; past the allowance no further candidate is drawn
  const work = O.work || { units: 0, pass: Infinity }, perDrawing = WORK_DRAWING * Math.max(1, cs.lines.length) * N * N, spent = () => work.units >= work.pass;
  let R = clone(rect0), cur = yield* judgeSteps(cs, R, O), drawings = 1, kept = 0; work.units += perDrawing; yield; const log = [], tried = new Set([sigOf(R)]);
  const start = { bends: cur.m.bends, crossings: cur.m.crossings, hardFaults: cur.m.hardFaults, s: cur.s };
  // Better: no more faults or crossings, a lower score, and fewer bends (or as many, with a crossing or a fault less).
  // Growth is paid for by bends alone: what the growth of this step costs must be less than the bends it removes are
  // worth, so a fault or a crossing that happens to go away never buys a large box.
  const better = (e, c) => e.m.hardFaults <= c.m.hardFaults && e.m.crossings <= c.m.crossings && e.s < c.s - 1e-6 &&
    (e.m.bends < c.m.bends || (e.m.bends === c.m.bends && (e.m.crossings < c.m.crossings || e.m.hardFaults < c.m.hardFaults || e.m.multi < c.m.multi))) &&
    (e.gp <= c.gp + 1e-9 || e.gp - c.gp < SCORE.bend * (c.m.bends - e.m.bends));
  const results = new Map();          // what each candidate drawn came to, for the reasons given at the end
  const straightOf = pts => { const straight = []; pts.forEach((p, i) => { if (p.length !== 2) return; const a = ix[cs.lines[i].f], b = ix[cs.lines[i].t]; if (a === b) return; const ov = Math.abs(p[0][1] - p[1][1]) < 0.5 ? 1 : 0; straight.push({ a, b, ov, floor: Math.min(O.face, bov(R, a, b, ov)) }); }); return straight; };
  for (; kept < O.maxKept && drawings < O.maxDrawings && !spent();) {
    const pts = cur.fin.lines.map(l => l.pts), bl = pts.map(p => p.length - 2);
    const straight = straightOf(pts);
    // the lines to work on: every bent line; and a straight line whose label lies on one of its own two boxes (they
    // stand too close for it: the placement keeps room for a label only between boxes in neighbouring rows or columns)
    // or on an "In focus" tag (the line crosses the frame's line where the tag is, with no room for the label beside it)
    const tagsNow = focusTags(cs, (b, k) => R[k], cur.fin.frame);
    const cramped = i => { const lb = cur.fin.lines[i].label; if (!lb || bl[i] > 0) return false; const l = cs.lines[i]; for (const b of [ix[l.f], ix[l.t]]) { const r = R[b]; if (lb.x < r.x + r.w - 1 && lb.x + lb.w > r.x + 1 && lb.y < r.y + r.h - 1 && lb.y + lb.h > r.y - head[b] + 1) return true; }
      for (const t of tagsNow) if (rectsOver(lb, t, 1)) return true; return false; };
    const order = bl.map((b, i) => i).filter(i => bl[i] > 0 || cramped(i)).sort((a, b) => bl[b] - bl[a] || a - b);
    // Sliding first, for every line; growth only when no line can be improved by sliding (growth is the last resort).
    // Growth is paid for by the line it is for: what this step's growth costs must be less than the bends that line
    // loses are worth, whatever else happens to get better in the same drawing.
    let took = null; const tiersOf = new Map();
    for (const phase of [[0, 1], [2]]) {
      for (const li of order) { if (!tiersOf.has(li)) tiersOf.set(li, candidates(R, li, straight)); const tiers = tiersOf.get(li);
        for (const t of phase) { const tier = tiers[t] || []; let best = null;
          for (const c of tier) { if (tried.has(c.sig) || drawings >= O.maxDrawings || spent()) continue; tried.add(c.sig); const e = yield* judgeSteps(cs, c.R, O); drawings++; work.units += perDrawing; yield;
            const lost = bl[li] - (e.fin.lines[li].pts.length - 2), dear = t === 2 && e.gp > cur.gp + 1e-9 && e.gp - cur.gp >= SCORE.bend * lost;
            results.set(c.sig, { bends: e.m.bends, crossings: e.m.crossings, hardFaults: e.m.hardFaults, s: e.s, gp: e.gp, dear });
            if (!dear && better(e, cur) && (!best || e.s < best.e.s)) best = { c, e }; }
          if (best) { took = best; break; } }
        if (took || drawings >= O.maxDrawings || spent()) break; }
      if (took || drawings >= O.maxDrawings || spent()) break; }
    if (!took) break;
    log.push(`${took.c.what}: bends ${cur.m.bends} -> ${took.e.m.bends}, crossings ${cur.m.crossings} -> ${took.e.m.crossings}, faults ${cur.m.hardFaults} -> ${took.e.m.hardFaults}`);
    R = took.c.R; cur = took.e; kept++;
  }
  // Why each line that keeps two or more bends could not be straightened (the bar of #1473 asks for it): what the
  // ways to straighten it came to when they were drawn, or that none of them can be placed at all.
  const why = {}; { const pts = cur.fin.lines.map(l => l.pts), straight = straightOf(pts), name = i => '"' + (cs.boxes[i].name || cs.boxes[i].id) + '"';
    pts.forEach((p, li) => { if (p.length - 2 < 2) return; const l = cs.lines[li], A = ix[l.f], B = ix[l.t]; if (A === B) return;
      const all = [].concat(...candidates(R, li, straight));
      if (!all.length) { const parts = [];
        for (const line of [0, 1]) { const g = gap(R, A, B, line), d = O.face - bov(R, A, B, 1 - line), dirn = line ? 'one above the other' : 'side by side';
          if (g <= 0) parts.push(`they are not ${dirn}`); else if (d > SLACK) parts.push(`to face each other ${dirn} they would have to close ${Math.round(d)} px and no slide, stack slide or growth that does it can be placed (a box that is held, a box that would have to move both ways, or the frame stands in the way)`);
          else { const bl = blockers(R, A, B, line), cap = cur.fin.caption;
            // would a straight line run through the frame's name?
            const c0 = Math.min(hi(R, A, line), hi(R, B, line)), c1 = Math.max(lo(R, A, line), lo(R, B, line)), capIn = cap && (line ? cap.y < c1 && cap.y + cap.h > c0 && cap.x - 8 <= bl.band[0] && cap.x + cap.w + 8 >= bl.band[1] : cap.x < c1 && cap.x + cap.w > c0 && cap.y - 8 <= bl.band[0] && cap.y + cap.h + 8 >= bl.band[1]);
            parts.push(bl.free < 0 ? `they face each other ${dirn} but ${bl.who.map(name).join(' and ')} stand${bl.who.length > 1 ? '' : 's'} between them and cannot be moved out of the way`
              : capIn ? `they face each other ${dirn}, but a straight line would run through the frame's name, which is as wide as the boxes face each other, and the frame cannot be made wider (a box stands beside it or the name is longer than the room)`
              : `they face each other ${dirn} and the way is free, so the router chose the bends to avoid something else (a crossing, or a line already on that side of the box)`); } }
        why[li] = parts.join('; '); return; }
      let bc = null, be = null, undrawn = 0; for (const c of all) { const e = results.get(c.sig); if (!e) { undrawn++; continue; } if (!be || e.s < be.s) { be = e; bc = c; } }
      if (!be) { why[li] = `${all.length} way${all.length > 1 ? 's' : ''} to straighten it not drawn: the pass stopped at ${spent() ? 'the diagram\'s allowance of work' : 'its limit of ' + (drawings >= O.maxDrawings ? O.maxDrawings + ' drawings' : O.maxKept + ' changes')}`; return; }
      const r = [], m = cur.m;
      if (be.crossings > m.crossings) r.push(`adds ${be.crossings - m.crossings} crossing${be.crossings - m.crossings > 1 ? 's' : ''}`);
      if (be.hardFaults > m.hardFaults) r.push(`adds ${be.hardFaults - m.hardFaults} fault${be.hardFaults - m.hardFaults > 1 ? 's' : ''} (a label on a line, a label or a box)`);
      if (be.bends >= m.bends) r.push(`leaves ${be.bends} bends in the drawing where there are ${m.bends} now (other lines bend instead)`);
      if (!r.length && (be.dear || (be.gp > cur.gp + 1e-9 && be.gp - cur.gp >= SCORE.bend * (m.bends - be.bends)))) r.push('needs a box grown by more than the bends this line would lose are worth (the price of growth)');
      if (!r.length) r.push('makes the drawing worse by the score (drawn smaller, longer lines or near misses)');
      why[li] = `${all.length - undrawn} way${all.length - undrawn > 1 ? 's' : ''} drawn; the best (${bc.what}) ${r.join(' and ')}`; }); }
  return { rect: R, fin: cur.fin, m: cur.m, s: cur.s, drawings, kept, log, start, why };
}


/* ---- The layout: arrangements in stages, each finished, the best kept ----
   The search for an arrangement works on an estimate of how the lines will run. The estimate cannot know which bends
   the finishing pass will take out afterwards, so no one weighting of it is right: an arrangement that looks poor to
   it (many bends) is often the best once the pass has slid its boxes into line. So the search runs in stages, each
   with the estimate weighted another way; every arrangement a stage finds is drawn for real and put through the
   finishing pass, and the best finished drawing so far is kept. A further stage runs only while that drawing still
   has something another arrangement could cure: a crossing, a fault, (tidy) a line with two or more bends, or a
   size below four fifths of the designed one. Most
   diagrams stop after the first stage. Everything is counted, nothing is timed: the stages are in a fixed order and
   the limit on the work is a count of drawings, so the same diagram gives the same picture on any machine. */
/* The allowance of work. The layout counts what it does, in units: an estimate of a placement counts one unit for
   each box and line of the diagram; a drawing (lines routed, labels placed, measured) counts ten for each line times
   the boxes times the boxes, which is how its time grows (a thousand a line at ten boxes, four thousand at twenty).
   On the reference machine a million units take about a third to half a second. The more a diagram has spent, the
   harder it is to spend more (as with a box's growth): past a share of the allowance the costliest kind of further
   work is refused first, then the next:
     stage         no further stage (another weighting of the search, with its arrangements and their drawings)
     search        no further improvement of an arrangement: the search keeps what it has
     arrangement   no further arrangement is finished: the best drawing so far stands
     pass          the finishing pass draws no further candidate
   The first arrangement is always drawn once, whatever has been spent, so every diagram gets a drawing. The count is
   of work, never of time: the same diagram gives the same picture on every machine. The allowance is set so that it
   changes none of the 250 diagrams of the six development reports (the most any of them spends is 6.4 million
   units, and 4.7 million before its last stage); it stops the views far larger than a report draws (ADR 0151 has
   the times at 20, 30, 40 and 60 boxes). */
const WORK_DRAWING = 10;
const WORK_ALLOWANCE = 12e6;
const WORK_LEVELS = { stage: 0.5, search: 0.7, arrangement: 0.85, pass: 1 };
// From the second stage on the search also starts from the near layers (flowLayers): two more starts, so a diagram the
// first stage could not draw cleanly is tried from arrangements of another shape, not only with other weights.
const STAGES = [
  { name: 'crossings dear', place: { wCross: 300 } },                       // a crossing weighs ten bends in the estimate (the pass removes bends, not crossings)
  { name: 'bends cheap', place: { wBend: 10, moreStarts: true } },          // a bend weighs a third: the pass will take many of them out
  { name: 'crossings dear, bends cheap', place: { wCross: 300, wBend: 10, moreStarts: true } },
  { name: 'even', place: { moreStarts: true } },
  { name: 'lines choose their shape against each other', place: { crossAware: true, moreStarts: true } },
];
// stages: at most five weightings. tidy: a line with two or more bends starts a further stage too, up to tidyStages.
// small: so does a drawing below this share of its designed size (the first stage's clean drawing may be a tall or wide
// one that another arrangement draws larger).
// maxDrawings: once this many drawings have been made for a diagram, no further arrangement is drawn (a count, so the
// same picture everywhere; it bounds the slowest diagrams: on the 250 the limit costs 1 crossing and 6 bends, and the
// slowest diagram takes half the time).
// routesPerBox: a drawing costs as much as it has lines to route, so the limit on drawings is also a limit on lines
// routed, which grows with the boxes: a diagram with more than about two and a half lines to a box (every box joined to
// nearly every other) gets fewer drawings.
// Both limits trade time for quality (ADR 0151): on the 250, 200 drawings or 300 routes a box cost two crossings for
// about a twentieth of the time, and three of the 250 still take 4% to 11% longer than the search this replaces.
// work: the allowance of work for one diagram (below), and from which share of it each kind of further work is refused.
const SEARCH = { stages: 5, tidy: true, tidyStages: 3, small: 0.8, maxDrawings: 250, routesPerBox: 600, work: WORK_ALLOWANCE, workLevels: WORK_LEVELS };
const linesBentTwice = fin => fin.lines.reduce((n, l) => n + (l.pts.length - 2 >= 2 ? 1 : 0), 0);
function polishFinalLayout(cs, best, drawOpts = {}) {
  const N = cs.boxes.length;
  if (N < 2 || !best || !best.rect) return best;
  const ix = {}; cs.boxes.forEach((b, i) => ix[b.id] = i);
  const adj = Array.from({ length: N }, () => new Set());
  const lineBetween = (a, b) => cs.lines.find(l => (ix[l.f] === a && ix[l.t] === b) || (ix[l.f] === b && ix[l.t] === a));
  cs.lines.forEach(l => { const a = ix[l.f], b = ix[l.t]; if (a != null && b != null && a !== b) { adj[a].add(b); adj[b].add(a); } });

  const MIN_GAP = 36;
  const hitsBox = (cand, i, rects) => {
    const hi = cs.boxes[i].head || 0;
    const x0 = cand.x - MIN_GAP, x1 = cand.x + cand.w + MIN_GAP;
    const y0 = cand.y - hi - MIN_GAP, y1 = cand.y + cand.h + MIN_GAP;
    for (let j = 0; j < N; j++) {
      if (j === i) continue;
      const r = rects[j], hj = cs.boxes[j].head || 0;
      if (x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y - hj) return true;
    }
    return false;
  };
  const hitsFrame = (cand, i, candRects) => {
    if (!cs.frame || cs.boxes[i].inFrame) return false;
    const f = frameAround(cs, candRects);
    const hi = cs.boxes[i].head || 0, pad = FRAME_PAD.outside;
    return !!(f && cand.x < f.x + f.w + pad && cand.x + cand.w > f.x - pad && cand.y - hi < f.y + f.h + pad && cand.y + cand.h > f.y - pad);
  };
  const tryMove = (cur, i, nx, ny, requireShorter = false) => {
    const ri = cur.rect[i];
    if (Math.abs(nx - ri.x) < 2 && Math.abs(ny - ri.y) < 2) return null;
    const cand = { ...ri, x: Math.round(nx), y: Math.round(ny) };
    if (hitsBox(cand, i, cur.rect)) return null;
    const candRects = cur.rect.map((r, k) => k === i ? cand : r);
    if (hitsFrame(cand, i, candRects)) return null;
    const j = judgeDrawing(cs, candRects, drawOpts);
    if (
      j.m.hardFaults <= cur.m.hardFaults &&
      j.m.crossings <= cur.m.crossings &&
      j.m.bends <= cur.m.bends &&
      j.m.nearMisses <= cur.m.nearMisses &&
      j.m.width <= cur.m.width + 2 &&
      j.m.height <= cur.m.height + 2 &&
      (!requireShorter || j.m.lineLength < cur.m.lineLength - 4)
    ) {
      return { ...cur, s: j.s, m: j.m, fin: j.fin, rect: candRects };
    }
    return null;
  };

  let cur = best;
  for (let pass = 0; pass < 2; pass++) {
    let movedAny = false;

    // Stage A: Single-neighbor leaf centering (e.g., Auth0 centered directly under Commerce Domain)
    for (let i = 0; i < N; i++) {
      if (adj[i].size !== 1) continue;
      const p = [...adj[i]][0], ri = cur.rect[i], rp = cur.rect[p];
      const vertFacing = (ri.y + ri.h <= rp.y) || (rp.y + rp.h <= ri.y);
      const horizFacing = (ri.x + ri.w <= rp.x) || (rp.x + rp.w <= ri.x);
      const overlapX = Math.min(ri.x + ri.w, rp.x + rp.w) - Math.max(ri.x, rp.x);
      const overlapY = Math.min(ri.y + ri.h, rp.y + rp.h) - Math.max(ri.y, rp.y);
      let nx = ri.x, ny = ri.y;
      if (vertFacing && overlapX > 0) nx = rp.x + (rp.w - ri.w) / 2;
      else if (horizFacing && overlapY > 0) ny = rp.y + (rp.h - ri.h) / 2;
      else continue;
      const next = tryMove(cur, i, nx, ny, false);
      if (next) { cur = next; movedAny = true; }
    }

    // Stage B: Hub midpoint centering (center a box symmetrically between its 2+ facing neighbors on one side)
    for (let i = 0; i < N; i++) {
      if (adj[i].size < 2) continue;
      const ri = cur.rect[i], nbs = [...adj[i]].map(k => cur.rect[k]);
      const above = nbs.filter(r => r.y + r.h <= ri.y);
      const below = nbs.filter(r => r.y >= ri.y + ri.h);
      const left = nbs.filter(r => r.x + r.w <= ri.x);
      const right = nbs.filter(r => r.x >= ri.x + ri.w);
      if (above.length >= 2 && !below.length) {
        const midX = (Math.min(...above.map(r => r.x + r.w / 2)) + Math.max(...above.map(r => r.x + r.w / 2))) / 2;
        const next = tryMove(cur, i, midX - ri.w / 2, ri.y, false);
        if (next) { cur = next; movedAny = true; continue; }
      }
      if (below.length >= 2 && !above.length) {
        const midX = (Math.min(...below.map(r => r.x + r.w / 2)) + Math.max(...below.map(r => r.x + r.w / 2))) / 2;
        const next = tryMove(cur, i, midX - ri.w / 2, ri.y, false);
        if (next) { cur = next; movedAny = true; continue; }
      }
      if (left.length >= 2 && !right.length) {
        const midY = (Math.min(...left.map(r => r.y + r.h / 2)) + Math.max(...left.map(r => r.y + r.h / 2))) / 2;
        const next = tryMove(cur, i, ri.x, midY - ri.h / 2, false);
        if (next) { cur = next; movedAny = true; }
      } else if (right.length >= 2 && !left.length) {
        const midY = (Math.min(...right.map(r => r.y + r.h / 2)) + Math.max(...right.map(r => r.y + r.h / 2))) / 2;
        const next = tryMove(cur, i, ri.x, midY - ri.h / 2, false);
        if (next) { cur = next; movedAny = true; }
      }
    }

    // Stage C: Compact over-long straight leaf arrows (trim dead side/vertical voids caused by unrelated rows/cols)
    for (let i = 0; i < N; i++) {
      if (adj[i].size !== 1) continue;
      const p = [...adj[i]][0], ri = cur.rect[i], rp = cur.rect[p];
      const ln = lineBetween(i, p);
      const lblW = ln?.label?.w || 0, lblH = ln?.label?.h || 0;
      const overlapX = Math.min(ri.x + ri.w, rp.x + rp.w) - Math.max(ri.x, rp.x);
      const overlapY = Math.min(ri.y + ri.h, rp.y + rp.h) - Math.max(ri.y, rp.y);
      const hi = cs.boxes[i].head || 0, hp = cs.boxes[p].head || 0;

      if (overlapX >= 24 && ri.y >= rp.y + rp.h) {
        // Leaf sits below partner
        const idealGap = Math.max(54, lblH + 38) + hi;
        const gap = ri.y - (rp.y + rp.h);
        if (gap > idealGap + 18) {
          const next = tryMove(cur, i, ri.x, rp.y + rp.h + idealGap, true);
          if (next) { cur = next; movedAny = true; }
        }
      } else if (overlapX >= 24 && rp.y >= ri.y + ri.h) {
        // Leaf sits above partner
        const idealGap = Math.max(54, lblH + 38) + hp;
        const gap = rp.y - (ri.y + ri.h);
        if (gap > idealGap + 18) {
          const next = tryMove(cur, i, ri.x, rp.y - idealGap - ri.h, true);
          if (next) { cur = next; movedAny = true; }
        }
      } else if (overlapY >= 24 && ri.x >= rp.x + rp.w) {
        // Leaf sits to right of partner
        const idealGap = Math.max(64, lblW + 44);
        const gap = ri.x - (rp.x + rp.w);
        if (gap > idealGap + 24) {
          const next = tryMove(cur, i, rp.x + rp.w + idealGap, ri.y, true);
          if (next) { cur = next; movedAny = true; }
        }
      } else if (overlapY >= 24 && rp.x >= ri.x + ri.w) {
        // Leaf sits to left of partner
        const idealGap = Math.max(64, lblW + 44);
        const gap = rp.x - (ri.x + ri.w);
        if (gap > idealGap + 24) {
          const next = tryMove(cur, i, rp.x - idealGap - ri.w, ri.y, true);
          if (next) { cur = next; movedAny = true; }
        }
      }
    }

    // Stage D: 1D Cut-Line Empty-Channel Compaction (closes wide vertical/horizontal empty canyons)
    const tryCutCompact = axis => {
      const isX = axis === 'x';
      const spans = cur.rect.map((r, idx) => ({
        idx,
        a: isX ? r.x : r.y - (cs.boxes[idx].head || 0),
        b: isX ? r.x + r.w : r.y + r.h
      }));
      // Find maximal empty intervals (a, b) where no box spans across the cut
      const cuts = [...new Set(spans.map(s => s.b))].sort((u, v) => u - v);
      for (const cutEnd of cuts) {
        const rightSide = spans.filter(s => s.a >= cutEnd + 1);
        const leftSide = spans.filter(s => s.b <= cutEnd + 0.5);
        if (!rightSide.length || !leftSide.length || rightSide.length + leftSide.length !== N) continue;
        const nextStart = Math.min(...rightSide.map(s => s.a));
        const emptyGap = nextStart - cutEnd;
        const minKeep = isX ? 64 : 54;
        if (emptyGap <= minKeep + 24) continue;
        // Try pulling the entire far half inward in decreasing fractions of available slack
        const rightSet = new Set(rightSide.map(s => s.idx));
        const maxPull = emptyGap - minKeep;
        for (const frac of [0.8, 0.55, 0.35]) {
          const delta = Math.round(maxPull * frac);
          if (delta < 16) continue;
          const candRects = cur.rect.map((r, k) => rightSet.has(k) ? { ...r, [axis]: r[axis] - delta } : r);
          // Ensure boundary rule still respected
          let frameBad = false;
          if (cs.frame) {
            const f = frameAround(cs, candRects);
            const pad = FRAME_PAD.outside;
            for (let k = 0; k < N; k++) {
              if (cs.boxes[k].inFrame) continue;
              const r = candRects[k], hk = cs.boxes[k].head || 0;
              if (f && r.x < f.x + f.w + pad && r.x + r.w > f.x - pad && r.y - hk < f.y + f.h + pad && r.y + r.h > f.y - pad) { frameBad = true; break; }
            }
          }
          if (frameBad) continue;
          const j = judgeDrawing(cs, candRects, drawOpts);
          const shrunk = isX ? (j.m.width < cur.m.width - 10) : (j.m.height < cur.m.height - 10);
          if (
            shrunk &&
            j.m.hardFaults <= cur.m.hardFaults &&
            j.m.crossings <= cur.m.crossings &&
            j.m.bends <= cur.m.bends &&
            j.m.nearMisses <= cur.m.nearMisses
          ) {
            cur = { ...cur, s: j.s, m: j.m, fin: j.fin, rect: candRects };
            movedAny = true;
            return true;
          }
        }
      }
      return false;
    };
    tryCutCompact('x');
    tryCutCompact('y');

    if (!movedAny) break;
  }
  return cur;
}

function* layoutCase(cs, options = {}) {
  const O = { ...SEARCH, ...options };
  if (cs.lines.length) O.maxDrawings = Math.min(O.maxDrawings, Math.max(1, Math.floor(O.routesPerBox * cs.boxes.length / cs.lines.length)));
  if (!cs.boxes.length) return { tried: [], from: '', log: [], why: {}, grew: {}, drawings: 0, evals: 0, stages: 0, work: 0, workAt: [], score: 0, m: null, boxes: {}, frame: null, caption: null, lines: [], vb: [0, 0, 2 * DRAW_MARGIN.x, 2 * DRAW_MARGIN.y], failed: [] };
  { const has = new Set(cs.boxes.map(b => b.id)); for (const l of cs.lines) for (const id of [l.f, l.t]) if (!has.has(id)) throw new Error('A line names a box the diagram does not have: ' + id); }
  const seen = new Set(), tried = []; let best = null, drawings = 0, evals = 0, stagesRun = 0;
  // the work spent, and where each kind of further work stops (see WORK_ALLOWANCE)
  const A = O.work, LV = O.workLevels, work = { units: 0, search: A * LV.search, pass: A * LV.pass }, workAt = [];
  const STG = O.stageList || STAGES;
  for (let k = 0; k < Math.min(O.stages, STG.length); k++) {
    if (best) { const m = best.m, dirty = m.crossings > 0 || m.hardFaults > 0, untidy = O.tidy && k < O.tidyStages && linesBentTwice(best.fin) > 0, small = O.small > 0 && k < O.tidyStages && Math.min(1, m.scale) < O.small;
      if (!O.always && (!(dirty || untidy || small) || work.units >= A * LV.stage || drawings >= O.maxDrawings)) break; }
    const st = STG[k]; stagesRun++; workAt.push(work.units);
    const cands = yield* arrangements(cs, { canvas: LAYOUT_CANVAS, offsets: true, ...st.place, ...(options.place || {}), work });
    for (const c of cands) { evals += c.evals;
      if (seen.has(c.sig)) continue; seen.add(c.sig);
      if (best && (drawings >= O.maxDrawings || work.units >= A * LV.arrangement)) continue;                 // the drawings or the allowance are used up: what is left of this stage is not drawn
      const r = yield* finishingPass(cs, c.P.rect, { ...(options.finishing || {}), ...(options.draw || {}), work }); drawings += r.drawings;
      tried.push({ stage: st.name, from: c.from.join(' + '), estimate: Math.round(c.cost), before: Math.round(r.start.s), score: Math.round(r.s), crossings: r.m.crossings, bends: r.m.bends, faults: r.m.hardFaults, drawings: r.drawings, width: Math.round(r.fin.vb[2]), height: Math.round(r.fin.vb[3]), frameFill: r.m.frameFill != null ? Math.round(r.m.frameFill * 100) / 100 : null });
      if (!best || r.s < best.s - 1e-9) best = { s: r.s, m: r.m, fin: r.fin, rect: r.rect, from: st.name + ': ' + c.from.join(' + '), log: r.log, why: r.why }; }
  }
  best = polishFinalLayout(cs, best, options.draw || {});
  // what the lists of the bar need: why a line keeps two bends or more, and what each grown box was grown for
  const grew = {}; cs.boxes.forEach((b, i) => { const r = best.rect[i], ratio = (r.w * r.h) / (b.nat.w * b.nat.h); if (ratio < 1.0005) return;
    const steps = best.log.filter(s => s.startsWith(`grow box ${i} `)).map(s => s.replace(/^grow box \d+ by (\d+)( after sliding)? to straighten line (\d+) \((\w+)\).*$/, (_, px, sl, li) => `${px} px${sl ? ' after sliding' : ''} to straighten the line to or from "${(cs.boxes.find(o => o.id === (cs.lines[+li].f === b.id ? cs.lines[+li].t : cs.lines[+li].f)) || {}).name || '?'}"`));
    grew[b.id] = `grown by ${Math.round((ratio - 1) * 100)}%: ${steps.join('; ') || 'pushed or taken along'}`; });
  return { tried, from: best.from, log: best.log, why: best.why, grew, drawings, evals, stages: stagesRun, work: work.units, workAt, score: best.s, m: best.m, ...best.fin };
}

/* About how tall a case will be drawn: the height of its first arrangement, before any search. */
function roughHeight(cs0){
  const N = cs0.boxes.length; if (!N) return 0;
  const cs = {...cs0}; cs._ix = {}; cs.boxes.forEach((b, i) => cs._ix[b.id] = i);
  const want = {}; estimatePlacement(cs, N === 1 ? {col:[0], row:[0]} : startByLayers(cs, false), {...PLACE, canvas: LAYOUT_CANVAS, offsets: true}, want);
  return want.P.vb[3];
}

/* ---- The layout in the page: what a diagram gives the layout, and what is kept of its drawing ---- */
/* The layout is written as steps (generators): each yield is a point where the page may pause it and run it again
   later, so a long layout never holds the page (#1033). runSteps runs one to its end at once. */
function runSteps(steps){ for (;;){ const r = steps.next(); if (r.done) return r.value; } }

/* The boxes, or the frame, a diagram section says it is about (#1064). */
function aboutOf(raw){
  const sec = raw && raw._section;
  return new Set(((sec && sec.about) || []).filter(id => EL[id]));
}

/* What the layout is given (a case, see drawingMeasures): each box with the size of its text, the frame with its
   caption's size, each line with its label's size. */
function layoutCaseOf(spec){
  const G = prepareGraph(spec), sizes = G.ids.map((id, i) => naturalSize(id, i, G, spec));
  const about = aboutOf(spec);
  const boxes = G.ids.map((id, i) => ({id, kind:G.kind[i], name:EL[id].name, nat:{w:sizes[i].w, h:sizes[i].h}, inFrame:G.isIn[i], head:(G.kind[i] === 'person' || G.kind[i] === 'actor') ? 20 : 0, focus:about.has(id)}));
  const b = G.hasB ? EL[spec.boundary.id] : null, c = b && captionSize(b);
  const lines = spec.edges.map(e => { const L = labelBox(e); return {f:e.f, t:e.t, text:e.l || '', tech:e.tech || '', both:!!e.both, label:{w:L.w, h:L.h}}; });
  return {cs:{boxes, frame: b ? {id:spec.boundary.id, name:b.name, caption:{w:c.w, h:c.h}, focus:about.has(spec.boundary.id)} : null, lines}, G, sizes};
}

/* Boxes placed by hand: a spec whose nodes all carry their place (the diagram builder's). */
const isManualLayout = spec => spec.nodes && spec.nodes.length && spec.nodes.every(n => typeof n === 'object' && n.x != null);
/* What a layout is kept under: in this page's memory, and in the browser's storage (#1290). The key comes from what
   the diagram draws alone: its lines, boundary and boxes, never the links its boxes show to other views, so a
   view added or renamed elsewhere does not lay it out again. The links do size a box (pillGrid: how many, and
   each title's length up to PILL.maxChars), so the key holds those sizes, not the titles: a box that gains or
   loses a link, or whose longest link grows past another's length, is sized anew and the diagram laid out again.
   The key also holds what the layout is given of every box and of the frame's name: its kind and the size its texts
   give it. A report made again with the same boxes and lines but other names or descriptions sizes its boxes anew,
   so it must not come back with the places kept for the earlier sizes (a kept layout holds places, not texts). */
function layoutKeys(spec){
  const pillSizes = (spec._key && spec._ids) ? [...spec._ids].map(id => [id, pillsFor(id, spec._key).map(p => Math.min(p.title.length, PILL.maxChars))]).filter(x => x[1].length) : [];
  // (a diagram that cannot be sized, one that names a box the report does not have, gets a key all the same: its
  // layout fails with the reason, the key must not)
  let sized = null;
  try { const {cs} = layoutCaseOf(spec); sized = [cs.boxes.map(b => [b.id, b.kind, b.nat.w, b.nat.h, b.head]), cs.frame ? [cs.frame.caption.w, cs.frame.caption.h] : null]; } catch(e){}
  const key = JSON.stringify([JSON.stringify([spec.edges, spec.boundary, spec.nodes]), pillSizes, [...aboutOf(spec)].sort(), sized]);      // what is in focus carries a tag the lines keep off
  return {key, pkey: 'arc-layout-v27-' + hashStr(key).toString(36)};
}
/* A diagram's layout when it is known without laying it out: placed by hand, laid out on this page
   already, or kept in the browser's storage; null otherwise. */
function knownLayout(spec, keys = null){
  if (isManualLayout(spec)) return spec;
  const {key, pkey} = keys || layoutKeys(spec);
  if (LAYOUT_CACHE.has(key)) return LAYOUT_CACHE.get(key);
  try { const hit = JSON.parse(localStorage.getItem(pkey)); if (hit){ const out = {...spec, ...hit}; LAYOUT_CACHE.set(key, out); return out; } } catch(e){}
  return null;
}
/* A diagram's layout, laid out at once when it is not known yet. */
function layoutDiagram(spec){
  if (isManualLayout(spec)) return spec;
  const keys = layoutKeys(spec);
  const known = knownLayout(spec, keys);
  if (known) return known;
  const job = layoutJob(spec, keys);
  stepLayout(job, Infinity);
  if (job.error) throw job.error;
  return job.value;
}
/* The layout itself, as steps; job.ms counts the time spent in its steps. What is kept of the drawing: each box's
   place and size, the frame, the caption's corner, every line's points and its label's place, the drawing's
   bounds; and the time it took, its score, why each line that keeps two or more bends could not be straightened,
   and what the report's layout check reads (_check, see READABILITY AFTER LAYOUT). */
function layoutCheckOf(lay){
  const m = lay.m; if (!m) return null;
  return {scale: Math.round(Math.min(1, m.scale) * 100) / 100, boxRatio: Math.round(m.boxAreaRatioMax * 100) / 100, faults: m.hardFaults, nearMisses: m.nearMisses,
    bends: m.bends, mostBends: lay.lines.reduce((n, l) => Math.max(n, l.pts.length - 2), 0)};
}
function* layoutSteps(spec, {key, pkey}, job){
  const {cs, G, sizes} = layoutCaseOf(spec);
  const lay = yield* layoutCase(cs);
  const nodes = G.ids.map((id, i) => ({id, ...lay.boxes[id], ext:sizes[i].ext, hero:sizes[i].hero}));
  const kept = {nodes, boundary: lay.frame ? {...spec.boundary, ...lay.frame} : null, vb:lay.vb, lines:lay.lines, caption:lay.caption,
    _ms: job.ms + performance.now() - job.since, _cost: lay.score, _why: lay.why, _check: layoutCheckOf(lay)};
  const out = {...spec, ...kept};
  LAYOUT_CACHE.set(key, out);
  try { localStorage.setItem(pkey, JSON.stringify(kept)); } catch(e){}
  return out;
}

/* Laying out in the background (#1033). A diagram not laid out yet is laid out in slices of at most
   LAYOUT_SLICE_MS between which the page paints and answers the reader, so opening a page never
   freezes it: the page shows at once and each diagram fills in when it is laid out. The slices give
   the same layout as laying out at once. The jobs wait in LAYOUT_QUEUE, the most wanted first. */
const LAYOUT_SLICE_MS = 30;
const LAYOUT_JOBS = new Map(), LAYOUT_QUEUE = [];
function layoutJob(spec, keys){
  let job = LAYOUT_JOBS.get(keys.key);
  if (!job){
    job = {key: keys.key, ms: 0, since: 0, claims: 0, done: false, value: null};
    job.steps = layoutSteps(spec, keys, job);
    job.promise = new Promise((res, rej) => { job.resolve = res; job.reject = rej; });
    job.promise.catch(() => {});
    LAYOUT_JOBS.set(keys.key, job);
  }
  return job;
}
/* Runs a job's steps until it is done or the time is up; true when it is done. */
function stepLayout(job, until){
  if (job.done) return true;
  job.since = performance.now();
  const finish = () => { job.done = true; LAYOUT_JOBS.delete(job.key); const i = LAYOUT_QUEUE.indexOf(job); if (i >= 0) LAYOUT_QUEUE.splice(i, 1); };
  for (;;){
    let r;
    try { r = job.steps.next(); } catch(err){ finish(); job.error = err; job.reject(err); return true; }
    if (r.done){ finish(); job.value = r.value; job.resolve(r.value); return true; }
    if (performance.now() >= until){ job.ms += performance.now() - job.since; return false; }
  }
}
let layoutTicking = false;
const layoutTick = typeof MessageChannel === 'function' ? new MessageChannel() : null;
function nextLayoutSlice(){
  if (layoutTicking || !LAYOUT_QUEUE.length) return;
  layoutTicking = true;
  if (layoutTick) layoutTick.port2.postMessage(0); else setTimeout(layoutSlice, 0);
}
function layoutSlice(){
  layoutTicking = false;
  const until = performance.now() + LAYOUT_SLICE_MS;
  while (LAYOUT_QUEUE.length && performance.now() < until) stepLayout(LAYOUT_QUEUE[0], until);
  nextLayoutSlice();
}
if (layoutTick) layoutTick.port1.onmessage = layoutSlice;
/* A diagram's layout, laid out in the background when it is not known yet: a promise of it. `first`
   puts it ahead of the diagrams already waiting. cancelLayout(promise) gives up the claim. */
function layoutLater(spec, first = false){
  const keys = isManualLayout(spec) ? null : layoutKeys(spec);
  const known = knownLayout(spec, keys);
  if (known) return Promise.resolve(known);
  const job = layoutJob(spec, keys);
  job.claims++;
  // a claim that is not first leaves a job already waiting where it is (#1037)
  const i = LAYOUT_QUEUE.indexOf(job);
  if (first){ if (i >= 0) LAYOUT_QUEUE.splice(i, 1); LAYOUT_QUEUE.unshift(job); }
  else if (i < 0) LAYOUT_QUEUE.push(job);
  nextLayoutSlice();
  const p = job.promise.then(v => v);
  p.job = job;
  return p;
}
/* Gives up a claim on a background layout; the last claim given up drops the job, unfinished. */
function cancelLayout(p){
  const job = p && p.job; if (!job || job.done || --job.claims > 0) return;
  LAYOUT_JOBS.delete(job.key);
  const i = LAYOUT_QUEUE.indexOf(job); if (i >= 0) LAYOUT_QUEUE.splice(i, 1);
}

/* Rounded orthogonal polyline. */
function polyPath(pts, rad=10){
  if (pts.length < 3) return pts.map((p,i)=>(i?'L':'M')+p[0]+','+p[1]).join(' ');
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i=1;i<pts.length-1;i++){
    const [px,py] = pts[i-1], [x,y] = pts[i], [nx,ny] = pts[i+1];
    const r = Math.min(rad, Math.hypot(x-px,y-py)/2, Math.hypot(nx-x,ny-y)/2);
    const ax = x - Math.sign(x-px)*r, ay = y - Math.sign(y-py)*r, bx = x + Math.sign(nx-x)*r, by = y + Math.sign(ny-y)*r;
    d += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
  }
  return d + ` L${pts[pts.length-1][0]},${pts[pts.length-1][1]}`;
}

/* Line labels: wrapped to a capped width with balanced lines, so a long label becomes a compact block
   (two or three even lines) instead of a long strip that pushes boxes apart in a busy diagram. */
const LBL = {maxW:196, cw:6.4, tw:6.2, lh:13.5, th:12, pad:18};
function greedyWrap(words, width){
  const out = []; let cur = '';
  for (const w of words){ if (cur && (cur + ' ' + w).length > width){ out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) out.push(cur); return out;
}
function balancedWrap(text, maxChars){
  text = String(text ?? '').trim(); if (!text) return [];
  if (text.length <= maxChars) return [text];
  const words = text.split(/\s+/), lines = Math.ceil(text.length / maxChars);
  // narrowest width that still fits in the minimum number of lines → even lines, no one-word tail
  for (let width = Math.ceil(text.length / lines); width <= maxChars; width++){
    const r = greedyWrap(words, width);
    if (r.length <= lines) return r;
  }
  return greedyWrap(words, maxChars);
}
const labelCache = new Map();
function labelBox(e){
  const k = e.l + '^@' + (e.tech || '');
  if (labelCache.has(k)) return labelCache.get(k);
  const L = balancedWrap(String(e.l ?? '').replace(/`/g, ''), Math.floor((LBL.maxW - LBL.pad)/LBL.cw)), T = balancedWrap(String(e.tech ?? '').replace(/`/g, ''), Math.floor((LBL.maxW - LBL.pad)/LBL.tw));
  const w = Math.max(0, ...L.map(l => l.length*LBL.cw), ...T.map(l => l.length*LBL.tw)) + LBL.pad;
  const h = 8 + L.length*LBL.lh + T.length*LBL.th + (T.length ? 2 : 0);
  const box = {L, T, w, h}; labelCache.set(k, box); return box;
}

