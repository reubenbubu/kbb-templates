/* ==========================================================================
   ATLAS C4 ARCHITECTURE VIEWER v2 — APPLICATION ENGINE
   ========================================================================== */
const DATA = JSON.parse(document.getElementById('arc-data').textContent);
const META = DATA.meta || {};
const MODEL = DATA.model || { elements: {}, relationships: [] };
const SOURCES = DATA.sources || { files: [], locations: [] };
const VIEWS = DATA.views || { c4: [], deployment: [] };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CUSTOM_LABELS = META.labels || {};
const KIND = {
  person:    { label: CUSTOM_LABELS.person    || 'Person',      plural: 'People' },
  actor:     { label: CUSTOM_LABELS.actor     || 'Actor',       plural: 'Actors' },
  system:    { label: CUSTOM_LABELS.system    || 'System',      plural: (CUSTOM_LABELS.system || 'System') + 's' },
  external:  { label: CUSTOM_LABELS.external  || 'External',    plural: 'External Systems' },
  container: { label: CUSTOM_LABELS.container || 'Container',   plural: (CUSTOM_LABELS.container || 'Container') + 's' },
  datastore: { label: CUSTOM_LABELS.datastore || 'Data Store',  plural: 'Data Stores' },
  database:  { label: CUSTOM_LABELS.datastore || 'Data Store',  plural: 'Data Stores' },
  broker:    { label: CUSTOM_LABELS.broker    || 'Broker',      plural: 'Brokers & Topics' },
  queue:     { label: CUSTOM_LABELS.broker    || 'Broker',      plural: 'Brokers & Topics' },
  component: { label: CUSTOM_LABELS.component || 'Component',   plural: (CUSTOM_LABELS.component || 'Component') + 's' },
  library:   { label: CUSTOM_LABELS.library   || 'Library',     plural: 'Shared Libraries' }
};
const LEVEL_META = {
  landscape:  { badge: 'L0', label: 'Landscape' },
  context:    { badge: 'L1', label: CUSTOM_LABELS.system || 'Context' },
  containers: { badge: 'L2', label: (CUSTOM_LABELS.container || 'Container') + 's' },
  components: { badge: 'L3', label: (CUSTOM_LABELS.component || 'Component') + 's' }
};

/* ==========================================================================
   ICONS
   ========================================================================== */
const ICON = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  flow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 4v16M12 4v16M19 4v16M5 9h7M12 14h7"/></svg>',
  plug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z"/></svg>',
  pkg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 0 1 0 9z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  build: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M10 6.5h4.5a3 3 0 0 1 3 3V14"/></svg>',
  zin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg>',
  zout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8 11h6"/></svg>',
  fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  max: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  png: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  stepb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5v14M18 6l-8 6 8 6z"/></svg>',
  stepf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5v14M6 6l8 6-8 6z"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  tidy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h14"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>'
};

/* ==========================================================================
   MARKDOWN-LITE (SAFE, ZERO CONTROL CHARS)
   ========================================================================== */
function mdInline(s) {
  const tokens = [];
  const stash = html => { const idx = tokens.length; tokens.push(html); return `%%TOK${idx}%%`; };
  let out = esc(s || '');
  out = out.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${c}</code>`));
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|#\/[^)\s]+|mailto:[^)\s]+)\)/g, (_, label, href) => {
    const ext = /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : '';
    return stash(`<a href="${href}"${ext}>${label}</a>`);
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return out.replace(/%%TOK(\d+)%%/g, (_, i) => tokens[Number(i)]);
}
function md(s) {
  if (!s) return '';
  return String(s).trim().split(/\n\s*\n/).map(block => {
    const lines = block.split('\n');
    if (lines.every(l => /^\s*-\s+/.test(l))) {
      return `<ul>${lines.map(l => `<li>${mdInline(l.replace(/^\s*-\s+/, ''))}</li>`).join('')}</ul>`;
    }
    return `<p>${lines.map(mdInline).join('<br>')}</p>`;
  }).join('');
}

/* ==========================================================================
   NORMALIZED ARCHITECTURE GRAPH INDEX
   ========================================================================== */
const EL = {};
const REPOS_BY_NAME = {};
(META.repositories || []).forEach(r => { REPOS_BY_NAME[r.name] = r; });

for (const [id, raw] of Object.entries(MODEL.elements || {})) {
  const techLine = [raw.technology, raw.technicalName && raw.technicalName !== raw.name ? raw.technicalName : ''].filter(Boolean).join(' · ');
  EL[id] = {
    id,
    ...raw,
    tech: raw.technology || '',
    techLine,
    desc: raw.description || '',
    actor: raw.kind === 'actor',
    unknown: raw.kind === 'actor' && raw.role === 'unknown',
    identity: raw.role === 'identity'
  };
}

const RELS = (MODEL.relationships || []).map((r, i) => ({
  id: r.id || `rel-${i}`,
  interaction: r.interaction || 'sync',
  ...r
}));
const RELS_BY_ID = Object.fromEntries(RELS.map(r => [r.id, r]));

const CHILDREN = {};
for (const e of Object.values(EL)) {
  if (e.parent && EL[e.parent]) (CHILDREN[e.parent] = CHILDREN[e.parent] || []).push(e.id);
}

const REL_IN = {}, REL_OUT = {}, LIB_USES = {}, LIB_USED_BY = {};
for (const r of RELS) {
  if (!EL[r.from] || !EL[r.to]) continue;
  if (r.interaction === 'build') {
    (LIB_USES[r.from] = LIB_USES[r.from] || []).push(r);
    (LIB_USED_BY[r.to] = LIB_USED_BY[r.to] || []).push(r);
  } else {
    (REL_OUT[r.from] = REL_OUT[r.from] || []).push(r);
    (REL_IN[r.to] = REL_IN[r.to] || []).push(r);
  }
}

// Detect shared-write datastores automatically (2+ distinct top-level container writers)
const DATASTORE_WRITERS = {};
const SHARED_WRITE_STORES = new Set();
for (const r of RELS) {
  const dst = EL[r.to], src = EL[r.from];
  if (!dst || !src || dst.kind !== 'datastore') continue;
  if (r.access === 'write' || r.access === 'read-write') {
    const writer = src.kind === 'component' && src.parent ? src.parent : src.id;
    (DATASTORE_WRITERS[dst.id] = DATASTORE_WRITERS[dst.id] || new Set()).add(writer);
  }
}
for (const [id, set] of Object.entries(DATASTORE_WRITERS)) {
  if (set.size > 1) SHARED_WRITE_STORES.add(id);
}

// Secondary cross-reference indices
const FLOWS = MODEL.flows || [];
const IFACES = MODEL.interfaces || [];
const DEPLOYMENTS = MODEL.deployments || [];
const DECISIONS = MODEL.decisions || [];
const FINDINGS = MODEL.findings || [];
const DRIVERS = MODEL.drivers || {};
const GLOSSARY = MODEL.glossary || [];

const FLOWS_BY_EL = {}, IFACES_BY_EL = {}, ADRS_BY_EL = {}, FINDINGS_BY_EL = {}, DEPLOY_BY_EL = {};
FLOWS.forEach(f => (f.participants || []).forEach(id => (FLOWS_BY_EL[id] = FLOWS_BY_EL[id] || []).push(f)));
IFACES.forEach(ifc => {
  const ids = new Set([ifc.owner, ...(ifc.producers || []), ...(ifc.consumers || [])]);
  ids.forEach(id => (IFACES_BY_EL[id] = IFACES_BY_EL[id] || []).push(ifc));
});
DECISIONS.forEach(d => (d.affects || []).forEach(id => (ADRS_BY_EL[id] = ADRS_BY_EL[id] || []).push(d)));
FINDINGS.forEach(f => (f.affects || []).forEach(id => (FINDINGS_BY_EL[id] = FINDINGS_BY_EL[id] || []).push(f)));
function indexDeployNode(dep, node, trail) {
  const nextTrail = [...trail, node.name];
  (node.instances || []).forEach(inst => {
    (DEPLOY_BY_EL[inst.element] = DEPLOY_BY_EL[inst.element] || []).push({
      env: dep.name, path: nextTrail.join(' › '), replicas: inst.replicas, trustZone: node.trustZone, notes: inst.notes
    });
  });
  (node.children || []).forEach(c => indexDeployNode(dep, c, nextTrail));
}
DEPLOYMENTS.forEach(d => (d.nodes || []).forEach(n => indexDeployNode(d, n, [])));

// C4 Views & Drilldown map (top-right corner icon target!)
const C4_VIEWS = VIEWS.c4 || [];
const VIEW_BY_ID = Object.fromEntries(C4_VIEWS.map(v => [v.id, v]));
const DRILL_MAP = {};
for (const v of C4_VIEWS) {
  if (v.subject && !DRILL_MAP[v.subject]) DRILL_MAP[v.subject] = { viewId: v.id, title: v.title, level: v.level };
}
for (const v of C4_VIEWS) {
  if (v.boundary && !DRILL_MAP[v.boundary] && v.level === 'containers') {
    DRILL_MAP[v.boundary] = { viewId: v.id, title: v.title, level: v.level };
  }
}

// Runtime semantic validation (non-intrusive: logs warnings and surfaces only if broken)
function validateDocument() {
  const errs = [];
  for (const [id, e] of Object.entries(EL)) {
    if (e.parent && !EL[e.parent]) errs.push(`Element "${id}" references unknown parent "${e.parent}"`);
    const seen = new Set([id]); let cur = e.parent;
    while (cur && EL[cur]) { if (seen.has(cur)) { errs.push(`Cyclic parent hierarchy at "${id}"`); break; } seen.add(cur); cur = EL[cur].parent; }
  }
  for (const r of RELS) {
    if (!EL[r.from]) errs.push(`Relationship "${r.id}" references unknown from "${r.from}"`);
    if (!EL[r.to]) errs.push(`Relationship "${r.id}" references unknown to "${r.to}"`);
  }
  for (const f of FLOWS) {
    const ps = new Set(f.participants || []);
    for (const p of ps) if (!EL[p]) errs.push(`Flow "${f.id}" references unknown participant "${p}"`);
    for (const s of (f.steps || [])) {
      if (s.from && (!ps.has(s.from) || !ps.has(s.to))) errs.push(`Flow "${f.id}" step uses undeclared participant`);
    }
  }
  if (errs.length) console.warn('[C4 Document Validation]', errs);
  return errs;
}
const VALIDATION_WARNINGS = validateDocument();

let BUILD_INIT_SAVED = null;
// Load any saved Builder state embedded in #arc-built
(() => {
  const el = document.getElementById('arc-built');
  if (!el || !el.textContent.trim()) return;
  try {
    const saved = JSON.parse(el.textContent);
    if (Array.isArray(saved.ids)) BUILD_INIT_SAVED = saved;
  } catch (e) {}
})();
function ancestorsOf(id) {
  const out = []; let cur = EL[id]?.parent; const seen = new Set([id]);
  while (cur && EL[cur] && !seen.has(cur)) { seen.add(cur); out.push(cur); cur = EL[cur].parent; }
  return out;
}
function descendantsOf(id) {
  const out = [], q = [...(CHILDREN[id] || [])];
  while (q.length) { const x = q.shift(); out.push(x); (CHILDREN[x] || []).forEach(c => q.push(c)); }
  return out;
}

/* ==========================================================================
   LAYOUT ENGINE ADAPTER HELPERS (REQUIRED BY layout-engine.js)
   ========================================================================== */
const NODE_TEXT = { nm: 7.7, nmHero: 10.4, tc: 6.3, ds: 6.0, cap: 270, capHero: 380 };
const DESC_LINES = 3; // crisp 3-line max box aesthetic without prematurely truncating short sentences
const PILL = { pad: 12, head: 18, h: 18, gap: 8, rowGap: 4, maxChars: 24 };
const sidePad = k => (k === 'queue' || k === 'broker') ? 54 : (k === 'person' || k === 'actor') ? 36 : 30;
const tagOf = e => e.tag || KIND[e.kind]?.label || e.kind;
const descOf = e => (e.desc || '').replace(/\*\*/g, '').replace(/`/g, '');
const pillsFor = () => [];
const pillGrid = () => null;
const boundaryLabel = e => e.tag || KIND[e.kind]?.label || e.kind;
function captionSize(e) {
  const line2 = `[${boundaryLabel(e)}${e.tech ? ': ' + e.tech : ''}]`;
  return { line2, w: Math.max(e.name.length * 7.6, line2.length * 6.4) + 12, h: 38 };
}
function wrap(text, max, lines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const out = []; let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; }
    else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) out.push(cur);
  if (lines && out.length > lines) {
    const sliced = out.slice(0, lines);
    sliced[lines - 1] = sliced[lines - 1].replace(/[\s,.;:]*$/, '') + '…';
    return sliced;
  }
  return out;
}
function fitText(text, maxPx, perChar, maxLines) {
  text = String(text ?? '').trim(); if (!text) return [];
  const max = Math.max(4, Math.floor(maxPx / perChar));
  if (text.length <= max) return [text];
  const parts = [];
  text.split(/\s+/).forEach((w, wi) => (w.length > max ? w.split(/(?<=[.\-\/_:])/) : [w]).forEach((p, pi) => parts.push({ t: p, sp: wi > 0 && pi === 0 })));
  const greedy = width => {
    const out = []; let cur = '';
    for (const p of parts) {
      const next = cur ? cur + (p.sp ? ' ' : '') + p.t : p.t;
      if (cur && next.length > width) { out.push(cur); cur = p.t; } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  };
  let lines = greedy(max);
  const want = Math.min(lines.length, maxLines);
  for (let width = Math.ceil(text.length / want); width < max; width++) {
    const r = greedy(width);
    if (r.length <= want && r.every(l => l.length <= max)) { lines = r; break; }
  }
  lines = lines.map(l => l.length > max ? l.slice(0, max - 1) + '…' : l);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const l = lines[maxLines - 1];
    lines[maxLines - 1] = (l.length >= max ? l.slice(0, max - 1) : l).replace(/[\s,.;:·]*$/, '') + '…';
  }
  return lines;
}

/* ==========================================================================
   PROJECTING A C4 VIEW (STRICT: 2 BOXES → 1 LINE → 1 DESCRIPTION)
   ========================================================================== */
function collectRelSources(rel) {
  const out = new Set(rel.evidence?.sources || []);
  (rel.derivedFrom || []).forEach(id => {
    const sub = RELS_BY_ID[id];
    if (sub?.evidence?.sources) sub.evidence.sources.forEach(s => out.add(s));
  });
  return [...out];
}
function collectElementSources(id) {
  const e = EL[id]; if (!e) return [];
  const out = new Set(e.evidence?.sources || []);
  if (e.members) e.members.forEach(m => (EL[m]?.evidence?.sources || []).forEach(s => out.add(s)));
  return [...out];
}

function collapseEdgesForPairs(rawRels) {
  // Rule: 2 boxes -> 1 line -> 1 description (per unordered pair, directional or bidirectional)
  const dirMap = new Map();
  for (const r of rawRels) {
    if (r.from === r.to) continue;
    const dk = `${r.from}->${r.to}`;
    if (!dirMap.has(dk)) dirMap.set(dk, []);
    dirMap.get(dk).push(r);
  }
  const pairDone = new Set();
  const out = [];
  for (const [dk, list] of dirMap.entries()) {
    const [f, t] = dk.split('->');
    const pk = f < t ? `${f}|${t}` : `${t}|${f}`;
    if (pairDone.has(pk)) continue;
    pairDone.add(pk);
    const rev = dirMap.get(`${t}->${f}`) || [];
    const all = [...list, ...rev];
    const hasRev = rev.length > 0;
    // Prefer an explicit rolled-up relationship (one with derivedFrom) if present
    const curated = list.find(r => r.derivedFrom?.length) || list[0];
    const techs = [...new Set(all.map(r => r.technology).filter(Boolean))];
    const labels = [...new Set(all.map(r => r.label).filter(Boolean))];
    const label = all.length === 1 ? (curated.label || '')
      : curated.derivedFrom?.length && !hasRev ? curated.label
      : labels.length === 1 ? labels[0]
      : `${labels[0] || 'Integrates'}${labels.length > 1 ? ` (+${labels.length - 1})` : ''}`;
    const tech = techs.slice(0, 2).join(' · ');
    const srcSet = new Set();
    const derivedIds = new Set();
    let origin = 'observed';
    for (const r of all) {
      collectRelSources(r).forEach(s => srcSet.add(s));
      if (r.id) derivedIds.add(r.id);
      (r.derivedFrom || []).forEach(d => derivedIds.add(d));
      if (r.evidence?.origin === 'inferred') origin = 'inferred';
    }
    const interaction = all.every(r => r.interaction === 'build') ? 'build'
      : all.every(r => r.interaction === 'async') ? 'async'
      : all.every(r => r.interaction === 'data') ? 'data' : 'sync';
    out.push({
      f, t, l: label, tech, both: hasRev,
      interaction,
      origin,
      rels: all,
      derivedIds: [...derivedIds],
      sources: [...srcSet]
    });
  }
  return out;
}

function resolveC4View(v) {
  const inc = v.include || {};
  const excluded = new Set(v.exclude || []);
  const core = new Set();

  (inc.elements || []).forEach(id => { if (EL[id]) core.add(id); });
  (inc.childrenOf || []).forEach(pid => (CHILDREN[pid] || []).forEach(cid => core.add(cid)));
  if (inc.project) {
    Object.values(EL).forEach(e => {
      if (e.kind !== 'library' && e.kind !== 'component' && e.ownership?.project === inc.project) core.add(e.id);
    });
  }
  if (inc.kinds) {
    const ks = new Set(inc.kinds);
    Object.values(EL).forEach(e => { if (ks.has(e.kind)) core.add(e.id); });
  }
  if (inc.tag) {
    Object.values(EL).forEach(e => { if ((e.tags || []).includes(inc.tag)) core.add(e.id); });
  }
  (v.boundaryContains || []).forEach(id => { if (EL[id]) core.add(id); });
  excluded.forEach(id => core.delete(id));

  // Optional presentation group cards
  const memberToGroup = {};
  (v.groups || []).forEach(g => {
    EL[g.id] = { id: g.id, kind: g.kind, name: g.name, tag: KIND[g.kind]?.label, desc: `${g.members.length} grouped items`, members: g.members };
    g.members.forEach(m => { memberToGroup[m] = g.id; });
  });

  const relCfg = v.relationships || {};
  const includeBuild = !!relCfg.includeBuild;
  const visible = new Set(core);

  if (inc.includeNeighbors !== false) {
    const allowNeighbor = id => {
      const e = EL[id]; if (!e || excluded.has(id) || e.kind === 'library') return false;
      if (v.level === 'landscape' || v.level === 'context') return ['person', 'actor', 'system', 'external'].includes(e.kind);
      if (v.level === 'containers') return e.kind !== 'component';
      return true;
    };
    for (const r of RELS) {
      if (!includeBuild && r.interaction === 'build') continue;
      if (core.has(r.from) && allowNeighbor(r.to)) visible.add(r.to);
      if (core.has(r.to) && allowNeighbor(r.from)) visible.add(r.from);
    }
  }
  // Remove boundary element itself from nodes
  if (v.boundary) visible.delete(v.boundary);

  // Map endpoints (supports roll-up when aggregate !== false and group cards)
  const mapEnd = id => {
    if (memberToGroup[id]) return memberToGroup[id];
    if (visible.has(id)) return id;
    if (relCfg.aggregate !== false) {
      for (const anc of ancestorsOf(id)) {
        if (visible.has(anc)) return anc;
      }
    }
    return null;
  };

  const insideList = v.boundary ? (v.boundaryContains || [...visible].filter(id => EL[id]?.parent === v.boundary)) : [];
  const insideSet = new Set(insideList);
  const keepEdge = (a, b) => !insideSet.size || insideSet.has(a) || insideSet.has(b);

  let rawRels = [];
  if (relCfg.mode === 'explicit' && relCfg.explicit) {
    rawRels = relCfg.explicit;
  } else {
    const exRel = new Set(relCfg.excludeIds || []);
    // Prefer direct relationships between visible boxes first; fall back to rolled-up
    const directPairs = new Set();
    for (const r of RELS) {
      if (!includeBuild && r.interaction === 'build') continue;
      if (exRel.has(r.id)) continue;
      if (visible.has(r.from) && visible.has(r.to) && keepEdge(r.from, r.to)) {
        rawRels.push(r);
        directPairs.add(`${r.from}->${r.to}`);
      }
    }
    if (relCfg.aggregate !== false) {
      for (const r of RELS) {
        if (!includeBuild && r.interaction === 'build') continue;
        if (exRel.has(r.id)) continue;
        if (visible.has(r.from) && visible.has(r.to)) continue;
        const mf = mapEnd(r.from), mt = mapEnd(r.to);
        if (mf && mt && mf !== mt && keepEdge(mf, mt) && !directPairs.has(`${mf}->${mt}`)) {
          rawRels.push({ ...r, from: mf, to: mt });
        }
      }
    }
  }

  const edges = collapseEdgesForPairs(rawRels);
  const inside = insideList;
  const boundary = v.boundary && inside.length ? { id: v.boundary, contains: inside.filter(id => visible.has(id)) } : null;
  const focusSet = new Set(v.focus || []);
  const nodes = [...visible].map(id => ({
    id,
    hero: v.level === 'context' && focusSet.has(id),
    ext: boundary ? !boundary.contains.includes(id) && !['person', 'actor', 'external'].includes(EL[id].kind) : EL[id].kind === 'external'
  }));

  return {
    _key: v.id,
    _view: v,
    _section: { about: v.focus || [] },
    _ids: visible,
    nodes,
    edges,
    boundary
  };
}

/* ==========================================================================
   SVG RENDERING (CLEAN BOXES + INDEPENDENT TOP-RIGHT DRILLDOWN ICON)
   ========================================================================== */
let UID = 0;
let CURRENT_EDGES = new Map();

function idKey(x, cy) {
  return `<g class="idkey"><circle cx="${x + 3.5}" cy="${cy}" r="3"/><path d="M${x + 6.5},${cy} H${x + 13} M${x + 10.5},${cy} v2.6 M${x + 12.6},${cy} v2"/></g>`;
}
function focusMark(x, y) {
  return `<g class="fmark"><rect x="${x}" y="${y}" width="58" height="16" rx="8"/><text x="${x + 29}" y="${y + 11.2}" text-anchor="middle">In focus</text></g>`;
}

function nodeSVG(n, viewId, uid) {
  const e = EL[n.id];
  const k = e.kind;
  const { x, y, w, h } = n, cx = x + w / 2;
  const drill = DRILL_MAP[n.id] && DRILL_MAP[n.id].viewId !== viewId ? DRILL_MAP[n.id] : (e.externalDocUrl ? { external: e.externalDocUrl, title: e.name } : null);
  let shape = '', lkx = x + w - 16, lky = y + 16, topPad = 0;

  if (k === 'datastore' || k === 'database') {
    const ry = 9; topPad = ry; lky = y + ry + 14;
    shape = `<path class="shape" d="M${x},${y + ry} A${w / 2},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${w / 2},${ry} 0 0 1 ${x},${y + h - ry} Z"/>
             <path class="lip" d="M${x},${y + ry} A${w / 2},${ry} 0 0 0 ${x + w},${y + ry}"/>`;
  } else if (k === 'broker' || k === 'queue') {
    const rx = 13; lkx = x + w - rx - 16;
    shape = `<path class="shape" d="M${x + rx},${y} H${x + w - rx} A${rx},${h / 2} 0 0 1 ${x + w - rx},${y + h} H${x + rx} A${rx},${h / 2} 0 0 1 ${x + rx},${y} Z"/>
             <path class="lip" d="M${x + w - rx},${y} A${rx},${h / 2} 0 0 0 ${x + w - rx},${y + h}"/>`;
  } else {
    shape = `<rect class="shape" x="${x}" y="${y}" width="${w}" height="${h}" rx="${(k === 'person' || k === 'actor') ? 20 : 12}"/>`;
  }

  if (k === 'person' || k === 'actor') {
    topPad = 12;
    shape += `<circle class="head" cx="${cx}" cy="${y}" r="16"/>` + (k === 'person'
      ? `<circle class="glyph" cx="${cx}" cy="${y - 4}" r="4.8"/><path class="glyph" d="M${cx - 8},${y + 9.5} a8,7 0 0 1 16,0 z"/>`
      : `<text class="aglyph" x="${cx}" y="${y + 5.5}">?</text>`);
  }

  const hero = !!n.hero;
  const tag = tagOf(e);
  const nmL = fitText(e.name, w - sidePad(k) - (drill ? 18 : 0), hero ? NODE_TEXT.nmHero : NODE_TEXT.nm, 2);
  const tcL = fitText(e.techLine, w - sidePad(k), NODE_TEXT.tc, 1);
  const desc = e.desc ? wrap(descOf(e), Math.floor((w - (hero ? 52 : sidePad(k))) / (hero ? 6.5 : NODE_TEXT.ds)), DESC_LINES) : [];

  const nameH = nmL.length * (hero ? 22 : 18);
  const techH = tcL.length ? 15 : 0;
  const bottomPad = (k === 'datastore' || k === 'database') ? 9 : 0;
  const calcH = () => 18 + 8 + nameH + techH + (desc.length ? 4 + desc.length * (hero ? 16 : 13.5) : 0);
  let popped = false;
  while (desc.length && calcH() > h - topPad - bottomPad - 10) { desc.pop(); popped = true; }
  if (popped && desc.length && !desc[desc.length - 1].endsWith('…')) {
    desc[desc.length - 1] = desc[desc.length - 1].replace(/[\s,.;:]*$/, '') + '…';
  }
  const blockH = calcH();
  let ty = y + topPad + (h - topPad - bottomPad - blockH) / 2;

  const idp = !!e.identity, keyW = idp ? 17 : 0;
  const tagShown = fitText(tag, w - 34 - keyW - (drill ? 18 : 0), 6.4, 1)[0];
  const tagW = tagShown.length * 6.4 + 16 + keyW;
  let t = `<rect class="tagbg" x="${cx - tagW / 2}" y="${ty}" width="${tagW}" height="18" rx="9"/>`
    + (idp ? idKey(cx - tagW / 2 + 7, ty + 9) : '')
    + `<text class="tag" x="${cx + keyW / 2}" y="${ty + 12.6}" text-anchor="middle">${esc(tagShown)}</text>`;
  ty += 25;
  nmL.forEach((l, i) => t += `<text class="nm" x="${cx}" y="${ty + (hero ? 17 : 13.5) + i * (hero ? 22 : 18)}" text-anchor="middle">${esc(l)}</text>`);
  ty += nameH;
  tcL.forEach((l, i) => t += `<text class="tc" x="${cx}" y="${ty + 11 + i * 13}" text-anchor="middle">${esc(l)}</text>`);
  ty += techH;
  desc.forEach((d, i) => t += `<text class="ds" x="${cx}" y="${ty + 4 + 11.5 + i * (hero ? 16 : 13.5)}" text-anchor="middle">${esc(d)}</text>`);

  // Independent Top-Right Drilldown Icon!
  let icon = '';
  if (drill) {
    const attr = drill.viewId ? `data-drill-view="${drill.viewId}"` : `data-drill-url="${esc(drill.external)}"`;
    const tip = drill.viewId ? `Drill into ${drill.title}` : `Open external doc: ${drill.title}`;
    icon += `<g class="lk" ${attr} data-tip="${esc(tip)}" transform="translate(${lkx},${lky})">
      <circle class="lk-hit" r="15"/>
      <circle class="lk-bg" r="10"/>
      <path d="M-3.6,-1.6 V-3.6 H-1.6 M1.6,-3.6 H3.6 V-1.6 M3.6,1.6 V3.6 H1.6 M-1.6,3.6 H-3.6 V1.6"/>
    </g>`;
  }
  // Warning dot if this element has a high/critical finding or shared-write DB warning
  const hasCrit = SHARED_WRITE_STORES.has(n.id) || (FINDINGS_BY_EL[n.id] || []).some(f => f.severity === 'critical' || f.severity === 'high');
  if (hasCrit) {
    const wx = x + 13, wy = y + ((k === 'datastore' || k === 'database') ? 22 : 14);
    icon += `<g class="warn-dot" transform="translate(${wx},${wy})"><circle r="7.5"/><text y="3.3">!</text><title>Has high/critical architectural finding — click box to inspect</title></g>`;
  }

  if (n.focus) shape = `<rect class="fring" x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${h + 10}" rx="17"/>` + shape;
  if (n.focus) icon += focusMark(x + 10, y - 13);

  return `<g class="node k-${k}${e.actor ? ' actor' : ''}${idp ? ' idp' : ''}${n.ext ? ' ext' : ''}${hero ? ' hero' : ''}${n.focus ? ' focus' : ''}" data-id="${n.id}" data-tip="${esc(e.name)}" data-sub="Click to inspect · Right-click for evidence">${shape}${t}${icon}</g>`;
}

function edgeSVG(g, uid, idx) {
  const { e, pts } = g;
  const d = polyPath(pts);
  const asyncCls = e.interaction === 'async' ? ' async' : e.interaction === 'build' ? ' build' : '';
  const mEnd = e.interaction === 'async' ? `aro-${uid}` : `ar-${uid}`;
  const mStart = e.both ? ` marker-start="url(#${mEnd})"` : '';
  return `<g class="edge${asyncCls}" data-edge-idx="${idx}" data-f="${e.f}" data-t="${e.t}">
    <path class="ln-hit" d="${d}"/>
    <path class="ln" d="${d}"${mStart} marker-end="url(#${mEnd})"/>
  </g>`;
}
function edgeLabelSVG(g, idx) {
  const { e, w, h, mx, my } = g;
  const { L, T } = labelBox(e), top = my - h / 2;
  const asyncCls = e.interaction === 'async' ? ' async' : e.interaction === 'build' ? ' build' : '';
  return `<g class="edge elbl${asyncCls}" data-edge-idx="${idx}" data-f="${e.f}" data-t="${e.t}">
    <g class="lbl">
      <rect x="${mx - w / 2}" y="${my - h / 2}" width="${w}" height="${h}" rx="7"/>
      ${L.map((l, i) => `<text class="t1" x="${mx}" y="${top + 14.5 + i * LBL.lh}" text-anchor="middle">${esc(l)}</text>`).join('')}
      ${T.map((l, j) => `<text class="t2" x="${mx}" y="${top + 15.5 + L.length * LBL.lh + j * LBL.th}" text-anchor="middle">${esc(l)}</text>`).join('')}
    </g>
  </g>`;
}

function drawGeometry(spec) {
  let lay = spec.lines && spec.lines.length === spec.edges.length ? spec : null;
  if (!lay) {
    const b = spec.boundary && spec.boundary.x != null ? spec.boundary : null;
    const inside = new Set(b ? b.contains || [] : []);
    const c = b && captionSize(EL[b.id]);
    const cs = {
      boxes: spec.nodes.map(n => ({ id: n.id, nat: { w: n.w, h: n.h }, inFrame: inside.has(n.id), head: (EL[n.id].kind === 'person' || EL[n.id].kind === 'actor') ? 20 : 0 })),
      frame: b ? { id: b.id, caption: { w: c.w, h: c.h } } : null,
      lines: spec.edges.map(e => { const L = labelBox(e); return { f: e.f, t: e.t, text: e.l || '', tech: e.tech || '', both: !!e.both, label: { w: L.w, h: L.h } }; })
    };
    lay = finishDrawing(cs, spec.nodes, b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null);
  }
  const geoms = spec.edges.map((e, i) => {
    const L = lay.lines[i], B = labelBox(e), pts = L.pts.map(p => p.slice());
    const r = L.label || { x: (pts[0][0] + pts[1][0]) / 2 - B.w / 2, y: (pts[0][1] + pts[1][1]) / 2 - B.h / 2 };
    return { e, pts, w: B.w, h: B.h, mx: r.x + B.w / 2, my: r.y + B.h / 2 };
  });
  let caption = null;
  if (spec.boundary && spec.boundary.x != null) {
    const b = spec.boundary, c = captionSize(EL[b.id]), at = lay.caption || { x: b.x + 20, y: b.y + b.h - 50 }, end = at.anchor === 'end';
    caption = { x: at.x, y: at.y, w: c.w, h: c.h, tx: end ? at.x + c.w : at.x, anchor: end ? 'end' : 'start', line2: c.line2 };
  }
  return { geoms, caption };
}

function renderC4SVG(rawSpec, viewId) {
  const spec = layoutDiagram(rawSpec);
  const uid = ++UID;
  const { geoms, caption } = drawGeometry(spec);
  CURRENT_EDGES = new Map();
  geoms.forEach((g, idx) => CURRENT_EDGES.set(`${uid}:${idx}`, g.e));
  const focusSet = new Set(rawSpec._view?.focus || []);

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${spec.vb.join(' ')}" preserveAspectRatio="xMidYMid meet" data-uid="${uid}" data-view="${viewId}">
    <defs>
      <marker id="ar-${uid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse"><path class="arrow" d="M0,1 L9.5,5 L0,9 L2.2,5 z"/></marker>
      <marker id="arh-${uid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse"><path class="arrow-hl" d="M0,1 L9.5,5 L0,9 L2.2,5 z"/></marker>
      <marker id="aro-${uid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="arrow-open" d="M1,1.5 L9,5 L1,8.5"/></marker>
      <marker id="aroh-${uid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="arrow-open-hl" d="M1,1.5 L9,5 L1,8.5"/></marker>
    </defs>`;

  const renderBoundarySVG = (b, cap) => {
    const e = EL[b.id]; if (!e) return '';
    return `<g class="boundary k-${e.kind}" data-id="${b.id}" data-tip="${esc(e.name)} (Outline)">
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="18"/>
      <text class="bn" x="${cap.tx}" y="${cap.y + 16}" text-anchor="${cap.anchor}">${esc(e.name)}</text>
      <text class="bt" x="${cap.tx}" y="${cap.y + 33}" text-anchor="${cap.anchor}">${esc(cap.line2)}</text>
    </g>`;
  };
  if (spec.extraBoundaries?.length) {
    spec.extraBoundaries.forEach(b => {
      const c = captionSize(EL[b.id]);
      const spots = [
        { x: b.x + 18, y: b.y + b.h - 46, tx: b.x + 18, anchor: 'start' },
        { x: b.x + b.w - 18 - c.w, y: b.y + b.h - 46, tx: b.x + b.w - 18, anchor: 'end' }
      ];
      const hits = sp => geoms.filter(g => !(sp.x + c.w + 6 < g.mx - g.w / 2 || sp.x - 6 > g.mx + g.w / 2 || sp.y + c.h + 4 < g.my - g.h / 2 || sp.y - 4 > g.my + g.h / 2)).length;
      const pick = hits(spots[0]) <= hits(spots[1]) ? spots[0] : spots[1];
      s += renderBoundarySVG(b, { tx: pick.tx, y: pick.y, anchor: pick.anchor, line2: c.line2 });
    });
  } else if (spec.boundary) {
    s += renderBoundarySVG(spec.boundary, caption);
  }
  s += geoms.map((g, i) => edgeSVG(g, uid, i)).join('');
  s += geoms.map((g, i) => edgeLabelSVG(g, i)).join('');
  s += spec.nodes.map(n => nodeSVG(focusSet.has(n.id) ? { ...n, focus: true } : n, viewId, uid)).join('');
  return s + '</svg>';
}

/* ==========================================================================
   SEQUENCE DIAGRAM RENDERER + INTERACTIVE STEP PLAYER
   ========================================================================== */
function renderFlowSVG(flow) {
  const uid = ++UID;
  const P = flow.participants, n = P.length, padX = 100;
  const W = Math.max(1080, 2 * padX + (n - 1) * 165);
  const gap = (W - 2 * padX) / Math.max(1, n - 1);
  const X = {}; P.forEach((id, i) => X[id] = padX + i * gap);
  const boxW = Math.min(gap - 20, 168), headY = 20, headH = 60;
  let y = headY + headH + 44;
  const msgs = [], frames = [], stack = [], notes = [], acts = [], open = {}, stops = [];
  let num = 0, entry = null;
  const depth = id => (open[id] || []).length;

  const cloneOpen = (startY) => {
    const c = {};
    for (const id in open) if (open[id].length) c[id] = open[id].map(o => ({ ...o, y0: startY ?? o.y0, restored: startY != null }));
    return c;
  };
  const closeCalleeBars = (callerId, closeY) => {
    for (const id in open) {
      if (id === callerId) continue;
      const arr = open[id];
      while (arr.length && arr[arr.length - 1].caller === callerId) {
        const o = arr.pop();
        acts.push({ id, y0: o.y0, y1: Math.min(closeY, o.y0 + 18), depth: arr.length });
      }
    }
  };

  for (const step of flow.steps) {
    if (step.frame) {
      const f = { kind: step.frame, label: step.label || '', y0: y - 16, parts: [], ids: new Set(), depth: stack.length, snap: step.frame === 'alt' ? cloneOpen() : null };
      stack.push(f); frames.push(f); y += 36; continue;
    }
    if (step.else !== undefined) {
      const f = stack[stack.length - 1];
      const divY = y - 14;
      for (const id in open) {
        while (open[id].length) {
          const o = open[id].pop();
          if (!o.restored) acts.push({ id, y0: o.y0, y1: Math.min(divY - 8, o.y0 + 18), depth: open[id].length });
        }
      }
      if (f.snap) {
        for (const id in f.snap) open[id] = f.snap[id].map(o => ({ ...o, y0: divY + 12, restored: true }));
      }
      f.parts.push({ y: divY, label: step.else }); y += 36; continue;
    }
    if (step.end) {
      const f = stack.pop();
      for (const id in open) {
        while (open[id].length && open[id][open[id].length - 1].restored) open[id].pop();
      }
      f.y1 = y - 12; y += 26; continue;
    }
    if (step.note) {
      if (step.role === 'later') continue;
      const item = { text: step.note, over: step.over || [], role: step.role, evidence: step.evidence, y };
      if (step.role === 'start' && !entry && !msgs.length) { entry = item; y += 50; continue; }
      if (step.role === 'stop' || step.role === 'no-listener') {
        stops.push({ ...item, n: stops.length + 1 });
        stack.forEach(f => item.over.forEach(id => f.ids.add(id)));
        y += 40; continue;
      }
      notes.push(item); stack.forEach(f => item.over.forEach(id => f.ids.add(id))); y += 40; continue;
    }
    const type = step.type === 'return' ? 'ret' : (step.type || 'sync');
    // Auto-close any unreturned sync callee bars owned by m.from before m.from moves on
    closeCalleeBars(step.from, y - 16);
    const m = { f: step.from, t: step.to, m: step.message, c: step.code, info: step.info, evidence: step.evidence, y, n: ++num, type, self: step.from === step.to };
    stack.forEach(f => { f.ids.add(m.f); f.ids.add(m.t); });
    m.fd = depth(m.f); m.td = depth(m.t);
    msgs.push(m);
    if (m.self) { y += 58; continue; }
    const act = step.activate ?? (type === 'sync');
    const deact = step.deactivate ?? (type === 'ret');
    if (deact && depth(m.f)) { const o = open[m.f].pop(); acts.push({ id: m.f, y0: o.y0, y1: y, depth: open[m.f].length }); }
    if (act) { (open[m.t] = open[m.t] || []).push({ y0: y, caller: m.f }); m.activates = true; }
    y += 44;
  }
  for (const id in open) while (open[id].length) {
    const o = open[id].pop();
    if (!o.restored) acts.push({ id, y0: o.y0, y1: Math.min(y - 22, o.y0 + 18), depth: open[id].length });
  }
  const H = y + 26;

  const seqMeta = new Map();
  let s = `<svg xmlns="http://www.w3.org/2000/svg" class="seq" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" data-uid="${uid}" data-flow="${flow.id}">
    <defs>
      <marker id="sf-${uid}" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="marrow" d="M0,1 L10,5 L0,9 z"/></marker>
      <marker id="so-${uid}" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="marrow-o" d="M1,1 L9.5,5 L1,9"/></marker>
      <marker id="sr-${uid}" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="marrow-r" d="M1,1 L9.5,5 L1,9"/></marker>
    </defs>`;

  let frameLabels = '';
  frames.forEach(f => {
    const idx = [...f.ids].map(id => P.indexOf(id)).filter(i => i >= 0);
    if (!idx.length) return;
    const inset = f.depth * 12;
    const x0 = X[P[Math.min(...idx)]] - 78 + inset, x1 = X[P[Math.max(...idx)]] + 78 - inset;
    const tw = f.kind.length * 8 + 22;
    s += `<g class="frame"><rect class="fb" x="${x0}" y="${f.y0}" width="${x1 - x0}" height="${f.y1 - f.y0}" rx="8"/>${f.parts.map(p => `<line class="fsep" x1="${x0}" x2="${x1}" y1="${p.y}" y2="${p.y}"/>`).join('')}</g>`;
    frameLabels += `<g class="frame">
      <path class="ftab" d="M${x0 + 8},${f.y0} H${x0 + tw} V${f.y0 + 14} L${x0 + tw - 8},${f.y0 + 22} H${x0} V${f.y0 + 8} A8,8 0 0 1 ${x0 + 8},${f.y0} Z"/>
      <text class="fk" x="${x0 + 10}" y="${f.y0 + 15.5}">${f.kind}</text>
      <rect class="fgbg" x="${x0 + tw + 5}" y="${f.y0 + 4}" width="${f.label.length * 7 + 18}" height="17" rx="4"/>
      <text class="fg" x="${x0 + tw + 10}" y="${f.y0 + 15.5}">[${esc(f.label)}]</text>
      ${f.parts.map(p => `<rect class="fgbg" x="${x0 + 7}" y="${p.y + 4}" width="${p.label.length * 7 + 18}" height="17" rx="4"/><text class="fg" x="${x0 + 12}" y="${p.y + 16}">[${esc(p.label)}]</text>`).join('')}</g>`;
  });

  P.forEach(id => { s += `<line class="lifeline" data-id="${id}" x1="${X[id]}" x2="${X[id]}" y1="${headY + headH}" y2="${H - 14}"/>`; });
  acts.sort((a, b) => a.depth - b.depth).forEach(a => {
    s += `<rect class="act k-${EL[a.id].kind}" data-id="${a.id}" x="${X[a.id] - 6 + a.depth * 6}" y="${a.y0 - 3}" width="12" height="${a.y1 - a.y0 + 6}" rx="2.5"/>`;
  });
  s += frameLabels;

  P.forEach(id => {
    const e = EL[id], x = X[id] - boxW / 2, tag = tagOf(e);
    const tagW = Math.min(tag.length * 6.2 + 14, boxW - 14);
    const drill = DRILL_MAP[id];
    s += `<g class="node k-${e.kind}${e.identity ? ' idp' : ''}" data-id="${id}" data-tip="${esc(e.name)}" data-sub="Click to inspect · Right-click for evidence">
      <rect class="shape" x="${x}" y="${headY}" width="${boxW}" height="${headH}" rx="11"/>
      <rect class="tagbg" x="${X[id] - tagW / 2}" y="${headY + 10}" width="${tagW}" height="17" rx="8.5"/>
      <text class="tag" x="${X[id]}" y="${headY + 22}" text-anchor="middle" style="font-size:8.8px">${esc(fitText(tag, boxW - 24, 6.2, 1)[0])}</text>
      <text class="nm" x="${X[id]}" y="${headY + 45}" text-anchor="middle" style="font-size:12.5px">${esc(fitText(e.name, boxW - 22, 7.2, 1)[0])}</text>
      ${drill ? `<g class="lk" data-drill-view="${drill.viewId}" data-tip="Drill into ${esc(drill.title)}" transform="translate(${x + boxW - 13},${headY + 13})"><circle class="lk-hit" r="13"/><circle class="lk-bg" r="7.5"/><path d="M-2.5,-1 V-2.5 H-1 M1,-2.5 H2.5 V-1 M2.5,1 V2.5 H1 M-1,2.5 H-2.5 V1" style="stroke-width:1.4"/></g>` : ''}
    </g>`;
  });

  const regStep = (key, label, ev) => { seqMeta.set(key, { label, evidence: ev }); return `data-seq-ev="${key}"`; };
  if (entry) {
    const to = msgs.length ? msgs[0].f : P[0], x2 = X[to] - 7, y0 = entry.y;
    const evAttr = regStep(`${uid}:entry`, entry.text, entry.evidence);
    s += `<g class="entry" data-over="${to}" data-y="${y0}" ${evAttr}><circle class="dot" cx="14" cy="${y0}" r="4.5"/><path class="ln" d="M14,${y0} H${x2}" marker-end="url(#sf-${uid})"/>
      <g class="mlbl"><rect x="20" y="${y0 - 22}" width="${Math.min(entry.text.length * 6.4 + 14, W - 40)}" height="19" rx="5"/></g>
      <text class="et" x="25" y="${y0 - 8}">${esc(fitText(entry.text, W - 60, 6.4, 1)[0])}</text></g>`;
  }
  notes.forEach((nt, idx) => {
    const anchor = nt.over[0] || P[0], lines = wrap(nt.text, 64, 2);
    const w = Math.min(Math.max(...lines.map(l => l.length)) * 6.2 + 20, W - 24);
    const left = X[anchor] + 14 + w > W - 8 ? X[anchor] - 14 - w : X[anchor] + 14;
    const evAttr = regStep(`${uid}:n${idx}`, nt.text, nt.evidence);
    s += `<g class="note" data-over="${nt.over.join(' ')}" data-y="${nt.y}" ${evAttr}><rect x="${left}" y="${nt.y - 14}" width="${w}" height="${lines.length * 15 + 10}" rx="6"/>${lines.map((l, i) => `<text x="${left + 10}" y="${nt.y + 1 + i * 15}">${esc(l)}</text>`).join('')}</g>`;
  });
  stops.forEach((st, idx) => {
    const id = st.over[0] || P[P.length - 1], x = X[id], left = P.indexOf(id) === P.length - 1, dir = left ? -1 : 1, y0 = st.y;
    const evAttr = regStep(`${uid}:s${idx}`, st.text, st.evidence);
    const dot = cx => `<circle cx="${cx}" cy="${y0}" r="8.5"/><text class="sn" x="${cx}" y="${y0 + 3.3}" text-anchor="middle">${st.n}</text>`;
    if (st.role === 'no-listener') {
      s += `<g class="nolisten" data-over="${id}" data-y="${y0}" ${evAttr}>${dot(x)}<text class="st" x="${x + dir * 14}" y="${y0 + 4}" text-anchor="${left ? 'end' : 'start'}">no listener</text></g>`;
    } else {
      const xe = x + dir * 64;
      s += `<g class="stop" data-over="${id}" data-y="${y0}" ${evAttr}><path class="ln" d="M${x + dir * 7},${y0} H${xe}"/><line class="bar" x1="${xe}" x2="${xe}" y1="${y0 - 8}" y2="${y0 + 8}"/>${dot(xe + dir * 16)}<text class="st" x="${xe + dir * 30}" y="${y0 + 4}" text-anchor="${left ? 'end' : 'start'}">not followed</text></g>`;
    }
  });

  msgs.forEach(m => {
    const marker = m.type === 'ret' ? `sr-${uid}` : m.type === 'async' ? `so-${uid}` : `sf-${uid}`;
    const textW = m.m.length * 6.6 + (m.c ? m.c.length * 6.5 + 8 : 0);
    const evAttr = regStep(`${uid}:m${m.n}`, `${EL[m.f]?.name} → ${EL[m.t]?.name}: ${m.m}`, m.evidence);
    const label = (lx, anchorStart) => {
      const total = textW + 24;
      const sx = clamp(anchorStart ? lx : lx - total / 2, 8, W - total - 12);
      return `<g class="mlbl"><rect x="${sx - 4}" y="${m.y - 25}" width="${total + 8}" height="19" rx="5"/>
        <g class="num" transform="translate(${sx + 8},${m.y - 15.5})"><circle r="8"/><text text-anchor="middle" y="3.3">${m.n}</text></g>
        <text class="mt${m.type === 'ret' ? ' r' : ''}" x="${sx + 22}" y="${m.y - 11}">${esc(m.m)}${m.c ? `<tspan class="mc" dx="8">${esc(m.c)}</tspan>` : ''}</text></g>`;
    };
    if (m.self) {
      const x = X[m.f] + (m.fd ? 6 : 0);
      s += `<g class="smsg" data-f="${m.f}" data-t="${m.t}" data-y="${m.y}" ${evAttr}><path class="msg ${m.type}" d="M${x},${m.y} H${x + 40} V${m.y + 24} H${x + 2}" marker-end="url(#${marker})"/>${label(x + 8, true)}</g>`;
      return;
    }
    const dir = X[m.t] > X[m.f] ? 1 : -1;
    const x1 = X[m.f] + dir * (m.fd ? 6 : 0);
    const x2 = X[m.t] - dir * ((m.td || m.activates) ? 6 : 0);
    s += `<g class="smsg" data-f="${m.f}" data-t="${m.t}" data-y="${m.y}" ${evAttr}><path class="msg ${m.type}" d="M${x1},${m.y} H${x2}" marker-end="url(#${marker})"/>${label((x1 + x2) / 2, false)}</g>`;
  });
  P.forEach(id => { s += `<line class="lfhit" data-id="${id}" x1="${X[id]}" x2="${X[id]}" y1="${headY + headH}" y2="${H - 14}"/>`; });

  return { svg: s + '</svg>', msgs, stops, seqMeta };
}

/* ==========================================================================
   DIAGRAM VIEWER INTERACTION (PAN, ZOOM, HOVER, CLICK-INSPECT, CORNER-DRILL)
   ========================================================================== */
let viewerAbort = null;
const tipEl = $('#tip');
function showTip(t, sub, e) {
  tipEl.innerHTML = esc(t) + (sub ? `<span>${esc(sub)}</span>` : '');
  tipEl.classList.add('on');
  moveTip(e);
}
function moveTip(e) {
  const r = tipEl.getBoundingClientRect();
  tipEl.style.left = clamp(e.clientX + 14, 8, innerWidth - r.width - 8) + 'px';
  tipEl.style.top = clamp(e.clientY + 18, 8, innerHeight - r.height - 8) + 'px';
}
function hideTip() { tipEl.classList.remove('on'); }
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), 2200);
}

function attachViewer(svg, signal) {
  const base = svg.getAttribute('viewBox').split(/\s+/).map(Number);
  svg.dataset.natVb = base.join(' ');
  const st = { x: base[0], y: base[1], w: base[2], h: base[3] };
  const apply = () => svg.setAttribute('viewBox', `${st.x} ${st.y} ${st.w} ${st.h}`);
  const toSvg = (cx, cy) => { const p = svg.createSVGPoint(); p.x = cx; p.y = cy; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const computeTightFit = (maxScale = 1.85) => {
    const host = svg.parentElement || svg;
    const r = host.getBoundingClientRect();
    const cw = r.width, ch = r.height;
    if (!cw || !ch) return { x: base[0], y: base[1], w: base[2], h: base[3] };
    let bx = base[0], by = base[1], bw = base[2], bh = base[3];
    try {
      const bb = svg.getBBox();
      if (bb.width > 0 && bb.height > 0) { bx = bb.x; by = bb.y; bw = bb.width; bh = bb.height; }
    } catch (e) {}
    const pad = 32;
    const availW = Math.max(40, cw - pad * 2);
    const availH = Math.max(40, ch - pad * 2);
    const s = Math.max(0.05, Math.min(maxScale, availW / bw, availH / bh));
    const vw = cw / s, vh = ch / s;
    return { x: bx + (bw - vw) / 2, y: by + (bh - vh) / 2, w: vw, h: vh };
  };
  let userMoved = false;
  const v = {
    zoom(f, cx, cy) {
      userMoved = true;
      const fit = computeTightFit();
      const nw = clamp(st.w / f, base[2] / 6, Math.max(fit.w, base[2]) * 2.5); f = st.w / nw;
      let px = st.x + st.w / 2, py = st.y + st.h / 2;
      if (cx != null) { const p = toSvg(cx, cy); px = p.x; py = p.y; }
      st.x = px - (px - st.x) / f; st.y = py - (py - st.y) / f; st.w /= f; st.h /= f; apply();
    },
    reset() {
      userMoved = false;
      const f = computeTightFit();
      st.x = f.x; st.y = f.y; st.w = f.w; st.h = f.h; apply();
    },
    fitIfAuto() {
      if (!userMoved) v.reset();
    },
    fitTight() {
      v.reset();
    }
  };
  v.reset();
  requestAnimationFrame(() => { if (!userMoved) v.reset(); });
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => { if (!userMoved) v.reset(); });
    ro.observe(svg.parentElement || svg);
    signal.addEventListener('abort', () => ro.disconnect(), { once: true });
  }

  let drag = null, moved = false;
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.lk')) return;
    const r = svg.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, sx: st.x, sy: st.y, scale: Math.max(st.w / r.width, st.h / r.height) };
    moved = false;
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) > 4) { moved = true; svg.classList.add('panning'); hideTip(); }
    if (moved) { userMoved = true; st.x = drag.sx - dx * drag.scale; st.y = drag.sy - dy * drag.scale; apply(); }
  }, { signal });
  window.addEventListener('pointerup', () => { if (drag) { drag = null; svg.classList.remove('panning'); } }, { signal });

  // Exact User Click Semantics:
  // 1) Top-right corner icon (.lk) -> DRILL DOWN!
  // 2) Anywhere else on box (.node) -> OPEN INSPECTOR DRAWER!
  // 3) Any edge (.edge) -> OPEN EDGE INSPECTOR DRAWER!
  // 4) Boundary (.boundary) -> OPEN BOUNDARY ELEMENT INSPECTOR!
  svg.addEventListener('click', e => {
    if (moved) { e.stopPropagation(); moved = false; return; }
    const lk = e.target.closest('.lk');
    if (lk) {
      e.stopPropagation();
      hideTip();
      if (lk.dataset.drillView) navigate(`#/view/${lk.dataset.drillView}`);
      else if (lk.dataset.drillUrl) window.open(lk.dataset.drillUrl, '_blank', 'noopener');
      return;
    }
    const node = e.target.closest('.node');
    if (node) {
      openElementInspector(node.dataset.id, svg);
      return;
    }
    const edge = e.target.closest('.edge');
    if (edge && edge.dataset.edgeIdx != null) {
      const edgeObj = CURRENT_EDGES.get(`${svg.dataset.uid}:${edge.dataset.edgeIdx}`);
      if (edgeObj) openEdgeInspector(edgeObj, svg, edge.dataset.edgeIdx);
      return;
    }
    const bnd = e.target.closest('.boundary');
    if (bnd) openElementInspector(bnd.dataset.id, svg);
  });

  svg.addEventListener('wheel', e => {
    if (!(maxState || e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    v.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  }, { passive: false });

  // Hover tracing
  const uid = svg.dataset.uid;
  const setEdgeMarker = (ed, hl) => {
    const ln = ed.querySelector('.ln'); if (!ln) return;
    const baseM = ed.classList.contains('async') ? (hl ? `aroh-${uid}` : `aro-${uid}`) : (hl ? `arh-${uid}` : `ar-${uid}`);
    ln.setAttribute('marker-end', `url(#${baseM})`);
    if (ln.hasAttribute('marker-start')) ln.setAttribute('marker-start', `url(#${baseM})`);
  };

  svg.addEventListener('mouseover', e => {
    const lk = e.target.closest('.lk');
    if (lk) { showTip(lk.dataset.tip, 'Click icon to drill down', e); return; }
    const n = e.target.closest('.node');
    if (n && !svg.classList.contains('seq')) {
      const id = n.dataset.id;
      svg.classList.add('dim');
      $$('.node', svg).forEach(x => x.classList.toggle('hl', x.dataset.id === id));
      $$('.edge', svg).forEach(ed => {
        const on = ed.dataset.f === id || ed.dataset.t === id;
        ed.classList.toggle('hl', on);
        setEdgeMarker(ed, on);
        if (on) $$(`.node[data-id="${ed.dataset.f === id ? ed.dataset.t : ed.dataset.f}"]`, svg).forEach(x => x.classList.add('hl'));
      });
      if (n.dataset.tip) showTip(n.dataset.tip, n.dataset.sub, e);
      return;
    }
    const ed = e.target.closest('.edge');
    if (ed) {
      const idx = ed.dataset.edgeIdx;
      $$(`.edge[data-edge-idx="${idx}"]`, svg).forEach(x => { x.classList.add('hl'); setEdgeMarker(x, true); });
      showTip(`${EL[ed.dataset.f]?.name || ed.dataset.f} → ${EL[ed.dataset.t]?.name || ed.dataset.t}`, 'Click line to inspect · Right-click for evidence', e);
    }
  });
  svg.addEventListener('mousemove', e => { if (tipEl.classList.contains('on')) moveTip(e); });
  svg.addEventListener('mouseout', e => {
    const t = e.target.closest('.node, .edge, .lk');
    if (t && !t.contains(e.relatedTarget)) {
      svg.classList.remove('dim');
      $$('.hl', svg).forEach(x => x.classList.remove('hl'));
      $$('.edge', svg).forEach(ed => setEdgeMarker(ed, false));
      hideTip();
    }
  });

  if (svg.classList.contains('seq')) {
    const focusLine = id => {
      if (svg.classList.contains('playing')) id = null;
      svg.classList.toggle('lfon', !!id);
      $$('.smsg', svg).forEach(m => m.classList.toggle('on', !!id && (m.dataset.f === id || m.dataset.t === id)));
      $$('.note,.stop,.nolisten,.entry', svg).forEach(n => n.classList.toggle('on', !!id && (n.dataset.over || '').split(' ').includes(id)));
      $$('.lifeline,.act', svg).forEach(l => l.classList.toggle('on', !!id && l.dataset.id === id));
      $$('.node', svg).forEach(n => n.classList.toggle('glow', !!id && n.dataset.id === id));
    };
    svg.addEventListener('mouseover', e => { const l = e.target.closest('.lfhit, .node'); if (l) focusLine(l.dataset.id); });
    svg.addEventListener('mouseout', e => { const l = e.target.closest('.lfhit, .node'); if (l && !l.contains(e.relatedTarget)) focusLine(null); });
  }

  svg._viewer = v;
  return v;
}

/* ==========================================================================
   SEQUENCE PLAYER
   ========================================================================== */
function playerSteps(svg) { return $$('.entry,.smsg,.note,.stop,.nolisten', svg).sort((a, b) => Number(a.dataset.y) - Number(b.dataset.y)); }
function playerState(svg) { return svg._player || (svg._player = { i: -1, timer: null }); }
function playerStop(svg) { const p = playerState(svg); clearInterval(p.timer); p.timer = null; }
function playerShow(svg) {
  const p = playerState(svg), steps = playerSteps(svg), on = p.i >= 0;
  svg.classList.toggle('playing', on);
  if (on) svg.classList.remove('lfon');
  const ids = new Set();
  steps.forEach((el, k) => {
    el.classList.toggle('cur', k === p.i);
    el.classList.toggle('past', on && k < p.i);
    if (k === p.i) {
      (el.classList.contains('smsg') ? [el.dataset.f, el.dataset.t] : (el.dataset.over || '').split(' ')).forEach(id => id && ids.add(id));
    }
  });
  $$('.lifeline,.act,.node', svg).forEach(l => l.classList.toggle('pon', on && ids.has(l.dataset.id)));
  const card = svg.closest('.dcard, .mx-wrap');
  const playBtn = card && $('[data-act="play"]', card);
  const count = card && $('[data-pcount]', card);
  if (playBtn) playBtn.innerHTML = p.timer ? ICON.pause : ICON.play;
  if (count) count.textContent = on ? `${p.i + 1} / ${steps.length}` : '';
  const mxPlay = $('#mxPlay'), mxCount = $('#mxPCount');
  if (mxPlay && mxPlay !== playBtn) mxPlay.innerHTML = p.timer ? ICON.pause : ICON.play;
  if (mxCount && mxCount !== count) mxCount.textContent = on ? `${p.i + 1} / ${steps.length}` : '';
}
function playerAct(svg, act) {
  const p = playerState(svg), n = playerSteps(svg).length;
  if (!n) return;
  if (act === 'restart') { playerStop(svg); p.i = -1; }
  if (act === 'stepf') { playerStop(svg); p.i = Math.min(p.i + 1, n - 1); }
  if (act === 'stepb') { playerStop(svg); p.i = Math.max(p.i - 1, 0); }
  if (act === 'play') {
    if (p.timer) playerStop(svg);
    else {
      if (p.i >= n - 1) p.i = -1;
      const tick = () => {
        if (!svg.isConnected) { playerStop(svg); return; }
        p.i++;
        if (p.i >= n - 1) { p.i = n - 1; playerStop(svg); }
        playerShow(svg);
      };
      p.timer = setInterval(tick, 1050);
      tick();
      return;
    }
  }
  playerShow(svg);
}

/* ==========================================================================
   PNG EXPORT & MAXIMIZE OVERLAY
   ========================================================================== */
async function exportSVGToPNG(svg, filename) {
  const clone = svg.cloneNode(true);
  const vb = (svg.dataset.natVb || svg.getAttribute('viewBox')).split(/\s+/).map(Number);
  clone.setAttribute('viewBox', vb.join(' '));
  clone.setAttribute('width', vb[2]); clone.setAttribute('height', vb[3]);
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  const rootCS = getComputedStyle(document.documentElement);
  const vars = ['--font','--font-display','--mono','--bg','--surface','--surface-2','--border','--border-strong','--text','--text-2','--muted','--accent','--accent-2','--on-accent','--canvas','--node-base','--edge','--edge-hl','--warn','--bad','--c-person','--c-actor','--c-system','--c-external','--c-container','--c-datastore','--c-database','--c-broker','--c-queue','--c-component','--c-library','--c-identity'];
  const varBlock = `:root{${vars.map(k => `${k}:${rootCS.getPropertyValue(k)}`).join(';')}}`;
  style.textContent = varBlock + '\n' + ($('#arc-styles')?.textContent || '');
  clone.insertBefore(style, clone.firstChild);
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', vb[0]); bg.setAttribute('y', vb[1]); bg.setAttribute('width', vb[2]); bg.setAttribute('height', vb[3]);
  bg.setAttribute('fill', rootCS.getPropertyValue('--canvas').trim() || '#fff');
  clone.insertBefore(bg, style.nextSibling);
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
  const scale = 2, canvas = document.createElement('canvas');
  canvas.width = Math.round(vb[2] * scale); canvas.height = Math.round(vb[3] * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);
  const a = document.createElement('a');
  a.download = `${filename || 'diagram'}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  toast('Saved PNG (2x)');
}

let maxState = null;
let mxResizeObs = null;
function openMax(card) {
  const canvas = $('.dcanvas', card), svg = $('svg', canvas) || (maxState && maxState.card === card ? maxState.svg : null);
  if (!svg) return;
  maxState = { canvas, svg, card };
  $('#mxTitle').textContent = $('.dtitle b', card)?.textContent || 'Diagram';
  $('#mxSub').textContent = $('.dtitle span', card)?.textContent || '';
  const isSeq = svg.classList.contains('seq');
  const seqTools = $('#mxSeqTools');
  if (seqTools) seqTools.style.display = isSeq ? 'inline-flex' : 'none';
  const foot = $('#mxFoot');
  if (foot) {
    const notesEl = $('.seq-notes', card);
    const legEl = $('.dlegend', card);
    foot.innerHTML = (notesEl ? notesEl.outerHTML : '') + (legEl ? legEl.outerHTML : '');
    foot.hidden = !foot.innerHTML;
  }
  $('#mxCanvas').replaceChildren(svg);
  $('#mxWrap').hidden = false;
  document.body.classList.add('mx-open');
  if (isSeq) playerShow(svg);
  svg._viewer?.reset();
  requestAnimationFrame(() => maxState?.svg._viewer?.reset());
  if (!mxResizeObs && typeof ResizeObserver === 'function') {
    mxResizeObs = new ResizeObserver(() => {
      if (maxState && !$('#mxWrap').hidden) maxState.svg._viewer?.fitIfAuto?.();
    });
    mxResizeObs.observe($('#mxCanvas'));
  }
}
function closeMax() {
  if (!maxState) return;
  if (maxState.canvas.isConnected && maxState.svg) {
    maxState.canvas.replaceChildren(maxState.svg);
    maxState.svg._viewer?.reset();
    requestAnimationFrame(() => maxState?.svg?._viewer?.reset());
  }
  const prevSvg = maxState.svg;
  maxState = null;
  $('#mxWrap').hidden = true;
  const foot = $('#mxFoot');
  if (foot) { foot.innerHTML = ''; foot.hidden = true; }
  document.body.classList.remove('mx-open');
  if (prevSvg?.isConnected) requestAnimationFrame(() => prevSvg._viewer?.reset());
}

/* ==========================================================================
   UNIVERSAL RIGHT-CLICK EVIDENCE POPOVER (CLICKABLE BITBUCKET DEEP LINKS!)
   ========================================================================== */
let CURRENT_SEQ_META = new Map();
function buildRepoLink(repo, path, lines) {
  const r = REPOS_BY_NAME[repo];
  if (!r?.url) return null;
  const base = r.url.replace(/\/$/, '');
  if (!path) return base;
  const lineHash = lines ? `#${lines.replace('-', '-')}` : '';
  const ref = r.commit || r.branch || 'main';
  return `${base}/browse/${path}?at=${encodeURIComponent(ref)}${lineHash}`;
}
function renderSourcesList(indices) {
  if (!indices || !indices.length) return '<div style="font-size:12px;color:var(--muted)">No file locations recorded for this item.</div>';
  const byRepo = {};
  for (const idx of indices) {
    const loc = SOURCES.locations[idx]; if (!loc) continue;
    const f = SOURCES.files[loc[0]]; if (!f) continue;
    const repo = f[0], path = f[1] || '', lines = loc[1] || '';
    (byRepo[repo] = byRepo[repo] || []).push({ path, lines });
  }
  return Object.entries(byRepo).map(([repo, items]) => {
    const proj = REPOS_BY_NAME[repo]?.project;
    return `<div class="src-repo">${esc(repo)}${proj ? ` · ${esc(proj)}` : ''}</div>` +
      items.map(it => {
        const url = buildRepoLink(repo, it.path, it.lines);
        const label = it.path || '(repository root)';
        return `<div class="src-loc">
          ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>` : `<span>${esc(label)}</span>`}
          ${it.lines ? `<span class="lines">L${esc(it.lines)}</span>` : ''}
        </div>`;
      }).join('');
  }).join('');
}

function openEvidencePopover(title, origin, sourceIndices, x, y) {
  const pop = $('#srcPop');
  const originLabel = origin === 'inferred' ? 'Inferred' : origin === 'authored' ? 'Authored' : 'Observed';
  const originCls = origin === 'inferred' ? 'inferred' : origin === 'authored' ? 'info' : 'ok';
  $('#srcPopHead').innerHTML = `<b>${esc(title)}</b><span class="badge ${originCls}">${originLabel}</span>`;
  $('#srcPopBody').innerHTML = renderSourcesList(sourceIndices);
  pop.hidden = false;
  const r = pop.getBoundingClientRect();
  pop.style.left = clamp(x + 8, 10, innerWidth - r.width - 10) + 'px';
  pop.style.top = clamp(y + 8, 10, innerHeight - r.height - 10) + 'px';
}
function closeEvidencePopover() { $('#srcPop').hidden = true; }

document.addEventListener('contextmenu', e => {
  const node = e.target.closest('svg .node, svg .boundary');
  if (node && EL[node.dataset.id]) {
    e.preventDefault();
    const el = EL[node.dataset.id];
    openEvidencePopover(el.name, el.evidence?.origin || 'observed', collectElementSources(el.id), e.clientX, e.clientY);
    return;
  }
  const edge = e.target.closest('svg .edge[data-edge-idx]');
  if (edge) {
    const svg = edge.closest('svg');
    const edgeObj = CURRENT_EDGES.get(`${svg.dataset.uid}:${edge.dataset.edgeIdx}`);
    if (edgeObj) {
      e.preventDefault();
      openEvidencePopover(`${EL[edgeObj.f]?.name} → ${EL[edgeObj.t]?.name}`, edgeObj.origin, edgeObj.sources, e.clientX, e.clientY);
      return;
    }
  }
  const seqEv = e.target.closest('[data-seq-ev]');
  if (seqEv && CURRENT_SEQ_META.has(seqEv.dataset.seqEv)) {
    e.preventDefault();
    const m = CURRENT_SEQ_META.get(seqEv.dataset.seqEv);
    openEvidencePopover(m.label, m.evidence?.origin || 'observed', m.evidence?.sources || [], e.clientX, e.clientY);
    return;
  }
  const anyEv = e.target.closest('[data-ev-sources]');
  if (anyEv) {
    e.preventDefault();
    const srcs = anyEv.dataset.evSources ? anyEv.dataset.evSources.split(',').map(Number).filter(n => !Number.isNaN(n)) : [];
    openEvidencePopover(anyEv.dataset.evTitle || 'Evidence', anyEv.dataset.evOrigin || 'observed', srcs, e.clientX, e.clientY);
  }
});
document.addEventListener('pointerdown', e => {
  const pop = $('#srcPop');
  if (!pop.hidden && !e.target.closest('#srcPop')) closeEvidencePopover();
});

function evAttrs(title, ev) {
  const srcs = ev?.sources || [];
  return `data-ev-title="${esc(title)}" data-ev-origin="${esc(ev?.origin || 'observed')}" data-ev-sources="${srcs.join(',')}"`;
}

/* ==========================================================================
   SLIDE-OVER ELEMENT & EDGE INSPECTOR DRAWER (ANTI-CLUTTER CAPPED LISTS)
   ========================================================================== */
let INSPECTOR_LIMIT_EXPANDED = new Set();
let CURRENT_INSPECTED_EL = null;
let refreshBuilderUI = null;

function isInBuilder(id) { return BUILD.ids.has(id) || BUILD.holders.has(id); }

function toggleBuilderElement(id) {
  const e = EL[id]; if (!e) return;
  BUILD.history.push(snapshotBuild());
  if (BUILD.holders.has(id)) {
    BUILD.holders.delete(id);
    if (BUILD.selected === id) BUILD.selected = null;
    BUILD.pos = {};
    toast(`Removed ${e.name} outline`);
  } else if (BUILD.ids.has(id)) {
    BUILD.ids.delete(id);
    delete BUILD.pos[id];
    if (BUILD.selected === id) BUILD.selected = null;
    BUILD.pos = {};
    toast(`Removed ${e.name} from diagram`);
  } else {
    if (e.kind === 'library') {
      BUILD.includeLibs = true;
      const cb = $('#bldLibs'); if (cb) cb.checked = true;
    }
    if (holderDescendants(id, BUILD.ids).length > 0) BUILD.holders.add(id);
    else BUILD.ids.add(id);
    BUILD.pos = {};
    toast(`Added ${e.name} to diagram`);
  }
  if (refreshBuilderUI && location.hash.startsWith('#/builder')) refreshBuilderUI();
  if (CURRENT_INSPECTED_EL && document.body.classList.contains('inspector-open')) {
    openElementInspector(CURRENT_INSPECTED_EL);
  }
}

const inBuilderMode = () => location.hash.startsWith('#/builder');
function builderCardBtnHTML(id) {
  if (!inBuilderMode()) return '';
  const on = isInBuilder(id);
  const title = on ? 'Remove from diagram' : 'Add to diagram';
  return `<button class="rc-bld-btn${on ? ' on' : ''}" data-bld-card-toggle="${id}" title="${title}">${on ? '− Remove' : '+ Add'}</button>`;
}

function closeInspector() {
  CURRENT_INSPECTED_EL = null;
  document.body.classList.remove('inspector-open');
  $$('svg .selected').forEach(x => x.classList.remove('selected'));
}

function renderCappedRelList(rels, dir, key) {
  const CAP = 5;
  const expanded = INSPECTOR_LIMIT_EXPANDED.has(key);
  const shown = expanded ? rels : rels.slice(0, CAP);
  const html = shown.map(r => {
    const peerId = dir === 'in' ? r.from : r.to;
    const peer = EL[peerId]; if (!peer) return '';
    const arrow = dir === 'in' ? '←' : '→';
    return `<div class="rel-card" data-inspect-el="${peer.id}" ${evAttrs(`${EL[r.from]?.name} → ${EL[r.to]?.name}`, r.evidence)}>
      <div class="rel-card-top">
        <span class="lvl-dot k-${peer.kind}"></span>
        <span class="rc-name">${arrow} ${esc(peer.name)}</span>
        ${builderCardBtnHTML(peer.id)}
      </div>
      ${r.label ? `<div class="rel-card-sub">${esc(r.label)}</div>` : ''}
      <div class="rel-card-meta">
        ${r.technology ? `<span>${esc(r.technology)}</span>` : ''}
        ${r.access ? `<span class="badge">${esc(r.access)}</span>` : ''}
        ${r.auth ? `<span class="badge info">${esc(r.auth)}</span>` : ''}
        ${r.version ? `<span class="badge">${esc(r.version)}</span>` : ''}
      </div>
    </div>`;
  }).join('');
  const more = rels.length > CAP && !expanded
    ? `<button class="show-more-btn" data-expand-key="${key}">Show all ${rels.length} connections</button>` : '';
  return `<div class="rel-list">${html}</div>${more}`;
}

function openElementInspector(id, activeSvg = null) {
  const e = EL[id]; if (!e) return;
  CURRENT_INSPECTED_EL = id;
  if (activeSvg) {
    $$('.selected', activeSvg).forEach(x => x.classList.remove('selected'));
    $(`.node[data-id="${id}"]`, activeSvg)?.classList.add('selected');
  }

  const drill = DRILL_MAP[id];
  const own = e.ownership || {};
  const inbound = REL_IN[id] || [];
  const outbound = REL_OUT[id] || [];
  const libsUsed = LIB_USES[id] || [];
  const libConsumers = LIB_USED_BY[id] || [];
  const flows = FLOWS_BY_EL[id] || [];
  const ifaces = IFACES_BY_EL[id] || [];
  const adrs = ADRS_BY_EL[id] || [];
  const findings = FINDINGS_BY_EL[id] || [];
  const deploys = DEPLOY_BY_EL[id] || [];
  const srcs = collectElementSources(id);

  const kickerBadges = [
    `<span class="badge kind k-${e.kind}">${esc(tagOf(e))}</span>`,
    e.role ? `<span class="badge info">${esc(e.role)}</span>` : '',
    own.criticality ? `<span class="badge ${own.criticality === 'critical' || own.criticality === 'high' ? 'high' : own.criticality === 'medium' ? 'med' : 'low'}">${esc(own.criticality)}</span>` : '',
    own.lifecycle && own.lifecycle !== 'active' ? `<span class="badge warn">${esc(own.lifecycle)}</span>` : '',
    e.evidence?.origin === 'inferred' ? `<span class="badge inferred">Inferred</span>` : '',
    SHARED_WRITE_STORES.has(id) ? `<span class="badge bad">Shared-Write DB</span>` : ''
  ].filter(Boolean).join('');

  $('#inspHead').innerHTML = `
    <div class="insp-head-main">
      <div class="insp-kicker">${kickerBadges}</div>
      <h2>${esc(e.name)}</h2>
      ${e.techLine ? `<div class="insp-tech">${esc(e.techLine)}</div>` : ''}
    </div>
    <button class="icon-btn" id="inspCloseBtn" title="Close inspector (Esc)">${ICON.close}</button>`;

  const actions = [];
  if (drill) actions.push(`<button class="text-btn primary" data-go-view="${drill.viewId}">Open ${esc(LEVEL_META[drill.level]?.label || 'Internals')} →</button>`);
  if (e.externalDocUrl) actions.push(`<a class="text-btn primary" href="${esc(e.externalDocUrl)}" target="_blank" rel="noopener">Open External Doc ↗</a>`);
  if (inBuilderMode()) {
    const inBld = isInBuilder(id);
    actions.push(`<button class="text-btn" data-bld-card-toggle="${id}" style="${inBld ? 'color:var(--bad)' : ''}">${inBld ? '− Remove from diagram' : '+ Add to diagram'}</button>`);
  }
  if (e.parent && EL[e.parent]) actions.push(`<button class="text-btn" data-inspect-el="${e.parent}">Parent: ${esc(EL[e.parent].name)}</button>`);
  if (!inBuilderMode()) actions.push(`<button class="text-btn" data-open-builder-el="${id}">Explore in Builder</button>`);
  $('#inspActions').innerHTML = actions.join('');

  let body = '';
  if (e.desc || e.details) {
    body += `<div class="insp-sec">
      ${e.desc ? `<p class="insp-desc">${mdInline(e.desc)}</p>` : ''}
      ${e.details ? `<div class="insp-desc">${md(e.details)}</div>` : ''}
    </div>`;
  }

  const kv = [];
  if (own.project) kv.push(['Bitbucket Project', own.project]);
  if (own.repository) kv.push(['Repository', own.repository]);
  if (own.team) kv.push(['Owner Team', own.team]);
  if (e.technicalName) kv.push(['Technical Name', e.technicalName]);
  if (kv.length) {
    body += `<div class="insp-sec"><div class="insp-meta-grid">${kv.map(([k, v]) => `<div class="insp-kv"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div></div>`;
  }

  if (e.members?.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Grouped Members</span><span>${e.members.length}</span></div>
      <div class="affects-row">${e.members.map(m => elChipHTML(m)).join('')}</div></div>`;
  }

  const childIds = (CHILDREN[id] || []).filter(cid => EL[cid]);
  if (childIds.length) {
    const cKey = `kids:${id}`, cExp = INSPECTOR_LIMIT_EXPANDED.has(cKey), cCap = 6;
    const shownKids = cExp ? childIds : childIds.slice(0, cCap);
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Children</span><span>${childIds.length}</span></div>
      <div class="rel-list">${shownKids.map(cid => {
        const ch = EL[cid];
        return `<div class="rel-card" data-inspect-el="${ch.id}" ${evAttrs(ch.name, ch.evidence)}>
          <div class="rel-card-top">
            <span class="lvl-dot k-${ch.kind}"></span>
            <span class="rc-name">${esc(ch.name)}</span>
            ${builderCardBtnHTML(ch.id)}
          </div>
          ${ch.desc ? `<div class="rel-card-sub">${esc(ch.desc)}</div>` : ''}
        </div>`;
      }).join('')}</div>${childIds.length > cCap && !cExp ? `<button class="show-more-btn" data-expand-key="${cKey}">Show all ${childIds.length} children</button>` : ''}</div>`;
  }

  if (inbound.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Going In (Inbound)</span><span>${inbound.length}</span></div>${renderCappedRelList(inbound, 'in', `in:${id}`)}</div>`;
  }
  if (outbound.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Going Out (Outbound)</span><span>${outbound.length}</span></div>${renderCappedRelList(outbound, 'out', `out:${id}`)}</div>`;
  }
  if (libsUsed.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Shared Libraries Used</span><span>${libsUsed.length}</span></div>${renderCappedRelList(libsUsed, 'out', `lib:${id}`)}</div>`;
  }
  if (libConsumers.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Blast Radius — Used By</span><span>${libConsumers.length}</span></div>${renderCappedRelList(libConsumers, 'in', `libby:${id}`)}</div>`;
  }
  if (ifaces.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Interfaces & Contracts</span><span>${ifaces.length}</span></div>
      <div class="rel-list">${ifaces.map(ifc => `<div class="rel-card" data-nav="#/interfaces">
        <div class="rel-card-top"><span class="badge info">${esc(ifc.kind)}</span><span>${esc(ifc.name)}</span></div>
        ${ifc.protocol ? `<div class="rel-card-meta"><span>${esc(ifc.protocol)}</span>${ifc.auth ? `<span>${esc(ifc.auth)}</span>` : ''}</div>` : ''}
      </div>`).join('')}</div></div>`;
  }
  if (findings.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Risks & Findings</span><span>${findings.length}</span></div>
      <div class="rel-list">${findings.map(f => `<div class="rel-card" data-nav="#/findings">
        <div class="rel-card-top"><span class="badge ${sevCls(f.severity)}">${esc(f.severity)}</span><span>${esc(f.title)}</span></div>
        ${f.summary ? `<div class="rel-card-sub">${mdInline(f.summary)}</div>` : ''}
      </div>`).join('')}</div></div>`;
  }
  if (adrs.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Architecture Decisions</span><span>${adrs.length}</span></div>
      <div class="rel-list">${adrs.map(d => `<div class="rel-card" data-nav="#/decisions">
        <div class="rel-card-top"><span class="badge">${esc(d.id)}</span><span>${esc(d.title)}</span></div>
      </div>`).join('')}</div></div>`;
  }
  if (flows.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Sequence Flows</span><span>${flows.length}</span></div>
      <div class="rel-list">${flows.map(f => `<div class="rel-card" data-nav="#/flow/${f.id}">
        <div class="rel-card-top"><span>${esc(f.title)}</span></div>
        ${f.trigger ? `<div class="rel-card-meta"><span>${esc(f.trigger)}</span></div>` : ''}
      </div>`).join('')}</div></div>`;
  }
  if (deploys.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Deployment</span><span>${deploys.length}</span></div>
      <div class="rel-list">${deploys.map(d => `<div class="rel-card" data-nav="#/deployment">
        <div class="rel-card-top"><span>${esc(d.env)}</span></div>
        <div class="rel-card-sub">${esc(d.path)}</div>
        ${d.replicas ? `<div class="rel-card-meta"><span>${esc(d.replicas)}</span></div>` : ''}
      </div>`).join('')}</div></div>`;
  }
  if (srcs.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Source Evidence</span><span>${srcs.length}</span></div>${renderSourcesList(srcs)}</div>`;
  }

  $('#inspBody').innerHTML = body;
  $('#inspCloseBtn').onclick = closeInspector;
  document.body.classList.add('inspector-open');
}

function syncInspectorBuilderButtons() {
  $$('[data-bld-card-toggle]', $('#inspector')).forEach(btn => {
    const id = btn.dataset.bldCardToggle, on = isInBuilder(id);
    if (btn.classList.contains('rc-bld-btn')) {
      btn.classList.toggle('on', on);
      btn.textContent = on ? '− Remove' : '+ Add';
      btn.title = on ? 'Remove from Diagram Builder' : 'Add to Diagram Builder';
    } else {
      btn.textContent = on ? '− Remove from Builder' : '+ Add to Builder';
      btn.style.color = on ? 'var(--bad)' : '';
    }
  });
}

function openEdgeInspector(edgeObj, activeSvg = null, edgeIdx = null) {
  CURRENT_INSPECTED_EL = null;
  if (activeSvg) {
    $$('.selected', activeSvg).forEach(x => x.classList.remove('selected'));
    if (edgeIdx != null) $$(`.edge[data-edge-idx="${edgeIdx}"]`, activeSvg).forEach(x => x.classList.add('selected'));
  }
  const f = EL[edgeObj.f], t = EL[edgeObj.t];
  $('#inspHead').innerHTML = `
    <div class="insp-head-main">
      <div class="insp-kicker">
        <span class="badge info">${esc(edgeObj.interaction)}</span>
        ${edgeObj.both ? '<span class="badge">bidirectional</span>' : ''}
        ${edgeObj.origin === 'inferred' ? '<span class="badge inferred">Inferred</span>' : ''}
      </div>
      <h2>${esc(f?.name || edgeObj.f)} ${edgeObj.both ? '↔' : '→'} ${esc(t?.name || edgeObj.t)}</h2>
      ${edgeObj.tech ? `<div class="insp-tech">${esc(edgeObj.tech)}</div>` : ''}
    </div>
    <button class="icon-btn" id="inspCloseBtn" title="Close inspector (Esc)">${ICON.close}</button>`;

  $('#inspActions').innerHTML = `${elChipHTML(edgeObj.f)}${elChipHTML(edgeObj.t)}`;

  const underlying = [];
  const seen = new Set();
  (edgeObj.derivedIds || []).forEach(id => {
    const r = RELS_BY_ID[id];
    if (r && !seen.has(r.id)) { seen.add(r.id); underlying.push(r); }
  });

  let body = `<div class="insp-sec"><p class="insp-desc">${esc(edgeObj.l || 'Integration between elements.')}</p></div>`;
  if (underlying.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Underlying Integrations</span><span>${underlying.length}</span></div>
      <div class="rel-list">${underlying.map(r => `<div class="rel-card" ${evAttrs(`${EL[r.from]?.name} → ${EL[r.to]?.name}`, r.evidence)}>
        <div class="rel-card-top"><span>${esc(EL[r.from]?.name || r.from)} → ${esc(EL[r.to]?.name || r.to)}</span></div>
        ${r.label ? `<div class="rel-card-sub">${esc(r.label)}</div>` : ''}
        <div class="rel-card-meta">
          ${r.technology ? `<span>${esc(r.technology)}</span>` : ''}
          ${r.access ? `<span class="badge">${esc(r.access)}</span>` : ''}
          ${r.auth ? `<span class="badge info">${esc(r.auth)}</span>` : ''}
        </div>
      </div>`).join('')}</div></div>`;
  }
  if (edgeObj.sources?.length) {
    body += `<div class="insp-sec"><div class="insp-sec-title"><span>Source Evidence</span><span>${edgeObj.sources.length}</span></div>${renderSourcesList(edgeObj.sources)}</div>`;
  }
  $('#inspBody').innerHTML = body;
  $('#inspCloseBtn').onclick = closeInspector;
  document.body.classList.add('inspector-open');
}

$('#inspector').addEventListener('click', e => {
  const bldToggle = e.target.closest('[data-bld-card-toggle]');
  if (bldToggle) { e.stopPropagation(); toggleBuilderElement(bldToggle.dataset.bldCardToggle); return; }
  const elBtn = e.target.closest('[data-inspect-el]');
  if (elBtn) { openElementInspector(elBtn.dataset.inspectEl); return; }
  const goV = e.target.closest('[data-go-view]');
  if (goV) { navigate(`#/view/${goV.dataset.goView}`); return; }
  const nav = e.target.closest('[data-nav]');
  if (nav) { navigate(nav.dataset.nav); return; }
  const exp = e.target.closest('[data-expand-key]');
  if (exp) {
    INSPECTOR_LIMIT_EXPANDED.add(exp.dataset.expandKey);
    const id = exp.dataset.expandKey.split(':')[1];
    if (id) openElementInspector(id);
    return;
  }
  const bld = e.target.closest('[data-open-builder-el]');
  if (bld) { openBuilderSeeded([bld.dataset.openBuilderEl]); }
});

function sevCls(sev) {
  return sev === 'critical' ? 'crit' : sev === 'high' ? 'high' : sev === 'medium' ? 'med' : sev === 'low' ? 'low' : 'info';
}
function elChipHTML(id) {
  const e = EL[id]; if (!e) return '';
  return `<button class="el-chip k-${e.kind}" data-inspect-el="${e.id}"><i class="k-${e.kind}"></i>${esc(e.name)}</button>`;
}

/* ==========================================================================
   UNIFIED HIERARCHY TREE SIDEBAR (TREE MODE vs BITBUCKET PROJECT MODE)
   ========================================================================== */
let SIDEBAR_SLICE = 'tree'; // 'tree' | 'project'
const OPEN_TREE_NODES = new Set(C4_VIEWS.filter(v => !v.parentView || v.level === 'context').map(v => v.id));

function buildViewTree() {
  const kids = {}; const roots = [];
  for (const v of C4_VIEWS) {
    if (v.parentView && VIEW_BY_ID[v.parentView]) (kids[v.parentView] = kids[v.parentView] || []).push(v);
    else roots.push(v);
  }
  return { roots, kids };
}

function renderSidebar(activeHash) {
  const { roots, kids } = buildViewTree();
  // Auto-open ancestors of active view
  if (activeHash.startsWith('#/view/')) {
    let cur = VIEW_BY_ID[activeHash.slice(7)];
    while (cur) { OPEN_TREE_NODES.add(cur.id); cur = cur.parentView ? VIEW_BY_ID[cur.parentView] : null; }
  }

  const renderTreeNode = v => {
    const ch = kids[v.id] || [];
    const open = OPEN_TREE_NODES.has(v.id);
    const active = activeHash === `#/view/${v.id}`;
    const dotKind = v.level === 'landscape' ? 'system' : v.level === 'context' ? 'system' : v.level === 'containers' ? 'container' : 'component';
    return `<div class="tree-node${open ? ' open' : ''}" data-tree-id="${v.id}">
      <div class="tree-row">
        ${ch.length ? `<button class="tree-twisty" data-twisty="${v.id}" aria-label="Toggle">${ICON.chev}</button>` : '<span class="tree-spacer"></span>'}
        <a class="nav-item${active ? ' active' : ''}" href="#/view/${v.id}" title="${esc(v.title)}">
          <span class="lvl-dot k-${dotKind}"></span>
          <span class="ntxt">${esc(v.title)}</span>
          <span class="lvl-tag">${LEVEL_META[v.level]?.badge || ''}</span>
        </a>
      </div>
      ${ch.length ? `<div class="tree-kids">${ch.map(renderTreeNode).join('')}</div>` : ''}
    </div>`;
  };

  let archHTML = '';
  if (SIDEBAR_SLICE === 'tree') {
    archHTML = roots.map(renderTreeNode).join('');
  } else {
    // Group by Bitbucket project
    const projects = [...new Set(Object.values(EL).map(e => e.ownership?.project).filter(Boolean))].sort();
    archHTML = projects.map(proj => {
      const views = C4_VIEWS.filter(v => v.include?.project === proj || (v.subject && EL[v.subject]?.ownership?.project === proj));
      const count = Object.values(EL).filter(e => e.ownership?.project === proj && e.kind === 'container').length;
      return `<div class="tree-node open">
        <div class="tree-row">
          <span class="tree-spacer"></span>
          <a class="nav-item${activeHash === `#/directory?project=${proj}` ? ' active' : ''}" href="#/directory?project=${encodeURIComponent(proj)}">
            <span class="lvl-dot k-container"></span>
            <span class="ntxt">${esc(proj)}</span>
            <span class="nav-count">${count}</span>
          </a>
        </div>
        ${views.length ? `<div class="tree-kids">${views.map(v => `<a class="nav-item${activeHash === `#/view/${v.id}` ? ' active' : ''}" href="#/view/${v.id}"><span class="ntxt">${esc(v.title)}</span><span class="lvl-tag">${LEVEL_META[v.level]?.badge || ''}</span></a>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
  }

  const libsCount = Object.values(EL).filter(e => e.kind === 'library').length;
  const refItems = [
    IFACES.length || Object.values(EL).some(e => e.kind === 'datastore') ? { href: '#/interfaces', icon: ICON.plug, label: 'Interfaces & Data', count: IFACES.length } : null,
    libsCount ? { href: '#/libraries', icon: ICON.pkg, label: 'Shared Libraries', count: libsCount } : null,
    DEPLOYMENTS.length ? { href: '#/deployment', icon: ICON.cloud, label: 'Deployment', count: DEPLOYMENTS.length } : null,
    DECISIONS.length ? { href: '#/decisions', icon: ICON.doc, label: 'Decisions (ADRs)', count: DECISIONS.length } : null,
    FINDINGS.length ? { href: '#/findings', icon: ICON.warn, label: 'Risks & Findings', count: FINDINGS.length } : null,
    GLOSSARY.length ? { href: '#/glossary', icon: ICON.book, label: 'Glossary', count: GLOSSARY.length } : null,
    { href: '#/directory', icon: ICON.grid, label: 'Directory', count: Object.keys(EL).length }
  ].filter(Boolean);

  $('#sbNav').innerHTML = `
    <a class="nav-item${activeHash === '#/' || !activeHash ? ' active' : ''}" href="#/">${ICON.home}<span class="ntxt">Overview</span></a>

    <div class="nav-section-head">
      <span>Architecture</span>
      <span class="nav-slice-tabs">
        <button class="${SIDEBAR_SLICE === 'tree' ? 'on' : ''}" data-slice="tree">Tree</button>
        <button class="${SIDEBAR_SLICE === 'project' ? 'on' : ''}" data-slice="project">Projects</button>
      </span>
    </div>
    ${archHTML}

    ${FLOWS.length ? `<div class="nav-section-head"><span>Flows</span><span>${FLOWS.length}</span></div>
      ${FLOWS.map(f => `<a class="nav-item${activeHash === `#/flow/${f.id}` ? ' active' : ''}" href="#/flow/${f.id}">${ICON.flow}<span class="ntxt">${esc(f.title)}</span></a>`).join('')}` : ''}

    <div class="nav-section-head"><span>Reference</span></div>
    ${refItems.map(it => `<a class="nav-item${activeHash.startsWith(it.href) ? ' active' : ''}" href="${it.href}">${it.icon}<span class="ntxt">${it.label}</span><span class="nav-count">${it.count}</span></a>`).join('')}

    <div class="nav-section-head"><span>Explore</span></div>
    <a class="nav-item${activeHash === '#/builder' ? ' active' : ''}" href="#/builder">${ICON.build}<span class="ntxt">Diagram Builder</span></a>
  `;
}

$('#sbNav').addEventListener('click', e => {
  const tw = e.target.closest('[data-twisty]');
  if (tw) {
    const id = tw.dataset.twisty;
    if (OPEN_TREE_NODES.has(id)) OPEN_TREE_NODES.delete(id); else OPEN_TREE_NODES.add(id);
    tw.closest('.tree-node').classList.toggle('open');
    return;
  }
  const sl = e.target.closest('[data-slice]');
  if (sl) { SIDEBAR_SLICE = sl.dataset.slice; renderSidebar(location.hash || '#/'); }
});

/* ==========================================================================
   VIEWS & PAGES
   ========================================================================== */
function setCrumbs(parts) {
  $('#crumbs').innerHTML = parts.map((p, i) => {
    const sep = i ? '<span class="sep">/</span>' : '';
    return sep + (p.href ? `<a href="${p.href}">${esc(p.label)}</a>` : `<b>${esc(p.label)}</b>`);
  }).join('');
}

function renderOverview() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Overview' }]);
  const runnables = Object.values(EL).filter(e => e.kind === 'container');
  const domains = Object.values(EL).filter(e => e.kind === 'system');
  const projects = [...new Set(Object.values(EL).map(e => e.ownership?.project).filter(Boolean))];
  const critFindings = FINDINGS.filter(f => f.severity === 'critical' || f.severity === 'high');

  const topViews = C4_VIEWS.filter(v => !v.parentView || v.level === 'context');
  const repos = META.repositories || [];

  content.innerHTML = `
    <div class="hero" ${evAttrs(META.title, META.subtitleEvidence)}>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        ${META.id ? `<span class="badge">${esc(META.id)}</span>` : ''}
        ${META.scope ? `<span class="badge info">${esc(META.scope)}</span>` : ''}
        ${META.classification ? `<span class="badge">${esc(META.classification)}</span>` : ''}
      </div>
      <h1>${esc(META.title)}</h1>
      ${META.subtitle ? `<p>${mdInline(META.subtitle)}</p>` : ''}
      <div class="hero-bar">
        ${C4_VIEWS[0] ? `<a class="text-btn primary" href="#/view/${C4_VIEWS[0].id}">Open ${esc(C4_VIEWS[0].title)} →</a>` : ''}
        <a class="text-btn" href="#/builder">Open Diagram Builder</a>
        <span class="pill">${domains.length} ${esc(KIND.system.plural)} · ${projects.length} Projects · ${runnables.length} ${esc(KIND.container.plural)}</span>
        ${critFindings.length ? `<a class="pill" href="#/findings" style="border-color:color-mix(in srgb,var(--bad) 45%,transparent);color:var(--bad)">${critFindings.length} High/Critical Findings</a>` : ''}
      </div>
      ${repos.length ? `<details style="margin-top:12px;font-size:12px;color:var(--muted)">
        <summary style="cursor:pointer">Analyzed ${repos.length} repositories (${esc(META.updated || '')})</summary>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
          ${repos.map(r => `<a class="badge" href="${esc(r.url || '#')}" target="_blank" rel="noopener">${esc(r.project ? r.project + '/' : '')}${esc(r.name)} @ ${esc((r.commit || '').slice(0, 7))}</a>`).join('')}
        </div>
      </details>` : ''}
    </div>

    <div class="card-grid">
      ${topViews.map(v => `<a class="nav-card" href="#/view/${v.id}">
        <div class="nc-top"><span class="badge info">${LEVEL_META[v.level]?.badge} · ${LEVEL_META[v.level]?.label}</span></div>
        <b>${esc(v.title)}</b>
        ${v.summary ? `<p>${mdInline(v.summary)}</p>` : ''}
      </a>`).join('')}
    </div>

    ${(DRIVERS.qualityAttributes?.length || DRIVERS.crossCutting?.length) ? `
    <div class="panel">
      <div class="panel-head"><h3>Architectural Drivers & Cross-Cutting Patterns</h3></div>
      <div style="padding:14px 16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
        ${(DRIVERS.qualityAttributes || []).map(q => `<div class="item-subbox"><h4>${esc(q.category)}</h4><b>${mdInline(q.target)}</b>${q.notes ? `<p style="margin:4px 0 0;color:var(--muted)">${mdInline(q.notes)}</p>` : ''}</div>`).join('')}
        ${(DRIVERS.crossCutting || []).map(c => `<div class="item-subbox"><h4>${esc(c.topic)}</h4><b>${esc(c.pattern || '')}</b><p style="margin:4px 0 0;color:var(--muted)">${mdInline(c.summary)}</p></div>`).join('')}
      </div>
    </div>` : ''}

    ${META.outOfScope?.length ? `<div class="panel"><div class="panel-head"><h3>Explicitly Out of Scope</h3></div>
      <ul style="margin:0;padding:12px 16px 14px 32px;font-size:13px;color:var(--text-2)">${META.outOfScope.map(x => `<li>${mdInline(x)}</li>`).join('')}</ul></div>` : ''}
  `;
}

let activeLayoutPromise = null;
function renderC4ViewPage(viewId) {
  const v = VIEW_BY_ID[viewId];
  if (!v) { renderOverview(); return; }
  if (activeLayoutPromise) { cancelLayout(activeLayoutPromise); activeLayoutPromise = null; }
  const content = $('#content');
  content.className = 'content diagram-mode';

  // Breadcrumb trail following parentView hierarchy
  const trail = [];
  let cur = v;
  while (cur) { trail.unshift(cur); cur = cur.parentView ? VIEW_BY_ID[cur.parentView] : null; }
  setCrumbs(trail.map((item, i) => i === trail.length - 1 ? { label: item.title } : { label: item.title, href: `#/view/${item.id}` }));

  const spec = resolveC4View(v);
  const kindsPresent = [...new Set(spec.nodes.map(n => EL[n.id].kind))];
  const hasAsync = spec.edges.some(e => e.interaction === 'async');

  content.innerHTML = `
    <div class="diag-head">
      <div>
        <h1><span class="badge info">${LEVEL_META[v.level]?.badge || ''}</span>${esc(v.title)}</h1>
        ${v.summary ? `<p>${mdInline(v.summary)}</p>` : ''}
      </div>
      <div class="diag-head-meta">
        ${v.subject && EL[v.subject] ? `<button class="text-btn" data-inspect-el="${v.subject}">Inspect ${esc(EL[v.subject].name)}</button>` : ''}
      </div>
    </div>
    <div class="dcard" id="activeCard">
      <div class="dbar">
        <div class="dtitle"><b>${esc(v.caption || v.title)}</b><span>${spec.nodes.length} elements · ${spec.edges.length} connections</span></div>
        <div class="dtools">
          <button class="icon-btn" data-act="zout" title="Zoom out">${ICON.zout}</button>
          <button class="icon-btn" data-act="fit" title="Reset view">${ICON.fit}</button>
          <button class="icon-btn" data-act="zin" title="Zoom in">${ICON.zin}</button>
          <span class="sep"></span>
          <button class="icon-btn" data-act="png" title="Export PNG (2x)">${ICON.png}</button>
          <button class="icon-btn" data-act="build" title="Open in Diagram Builder">${ICON.build}</button>
          <button class="icon-btn" data-act="max" title="Maximize (Esc to exit)">${ICON.max}</button>
        </div>
      </div>
      <div class="dcanvas"><div style="height:100%;display:grid;place-items:center;color:var(--muted);font-size:13px">Laying out diagram…</div></div>
      <div class="dlegend">
        ${kindsPresent.map(k => `<span class="lg"><i class="sw k-${k}"></i>${esc(KIND[k]?.label || k)}</span>`).join('')}
        ${spec.boundary ? `<span class="lg"><i class="sw bnd k-${EL[spec.boundary.id].kind}"></i>Boundary</span>` : ''}
        <span class="lg"><i class="sw-line"></i>Sync</span>
        ${hasAsync ? '<span class="lg"><i class="sw-line async"></i>Async</span>' : ''}
        <span class="hint">Click box/line to inspect · Top-right icon to drill down · Right-click for evidence</span>
      </div>
    </div>
  `;

  $('.diag-head')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-inspect-el]');
    if (btn) openElementInspector(btn.dataset.inspectEl);
  });

  const mountDrawn = laid => {
    const card = $('#activeCard');
    if (!card || location.hash !== `#/view/${v.id}`) return;
    $('.dcanvas', card).innerHTML = renderC4SVG(laid, v.id);
    if (viewerAbort) viewerAbort.abort();
    viewerAbort = new AbortController();
    const svg = $('.dcanvas > svg', card);
    attachViewer(svg, viewerAbort.signal);

    $('.dtools', card).onclick = e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'zin') svg._viewer.zoom(1.25);
      if (b.dataset.act === 'zout') svg._viewer.zoom(1 / 1.25);
      if (b.dataset.act === 'fit') svg._viewer.reset();
      if (b.dataset.act === 'png') exportSVGToPNG(svg, v.id);
      if (b.dataset.act === 'max') openMax(card);
      if (b.dataset.act === 'build') openBuilderSeeded(spec.nodes.map(n => n.id));
    };

    if (maxState) {
      maxState = null;
      openMax(card);
    }
  };

  const known = knownLayout(spec);
  if (known) {
    mountDrawn(known);
  } else {
    const p = layoutLater(spec, true);
    activeLayoutPromise = p;
    p.then(laid => { if (activeLayoutPromise === p) activeLayoutPromise = null; mountDrawn(laid); })
     .catch(err => console.error('[layout]', err));
  }
}

function renderFlowPage(flowId) {
  const flow = FLOWS.find(f => f.id === flowId);
  if (!flow) { renderOverview(); return; }
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Flows' }, { label: flow.title }]);

  const { svg, msgs, stops, seqMeta } = renderFlowSVG(flow);
  CURRENT_SEQ_META = seqMeta;

  content.innerHTML = `
    <div class="diag-head">
      <div>
        <h1>${esc(flow.title)}</h1>
        ${flow.summary ? `<p>${mdInline(flow.summary)}</p>` : ''}
      </div>
      <div class="diag-head-meta">
        ${flow.trigger ? `<span class="pill">${esc(flow.trigger)}</span>` : ''}
        ${flow.consistency ? `<span class="badge info">${esc(flow.consistency)} consistency</span>` : ''}
      </div>
    </div>

    <div class="dcard" id="activeCard" style="margin-bottom:14px">
      <div class="dbar">
        <div class="dtitle"><b>Sequence Diagram</b><span>${flow.participants.length} participants · ${msgs.length} steps</span></div>
        <div class="dtools">
          <button class="icon-btn" data-act="restart" title="Reset player">${ICON.restart}</button>
          <button class="icon-btn" data-act="stepb" title="Previous step (←)">${ICON.stepb}</button>
          <button class="icon-btn" data-act="play" title="Play flow (Space)">${ICON.play}</button>
          <button class="icon-btn" data-act="stepf" title="Next step (→)">${ICON.stepf}</button>
          <span class="pcount" data-pcount></span>
          <span class="sep"></span>
          <button class="icon-btn" data-act="zout" title="Zoom out">${ICON.zout}</button>
          <button class="icon-btn" data-act="fit" title="Reset view">${ICON.fit}</button>
          <button class="icon-btn" data-act="zin" title="Zoom in">${ICON.zin}</button>
          <button class="icon-btn" data-act="png" title="Export PNG">${ICON.png}</button>
          <button class="icon-btn" data-act="max" title="Maximize">${ICON.max}</button>
        </div>
      </div>
      <div class="dcanvas" style="flex:none;height:min(74vh,760px)">${svg}</div>
      ${stops.length ? `<ol class="seq-notes">${stops.map(st => `<li><span class="sdot">${st.n}</span><span>${esc(st.text)}</span></li>`).join('')}</ol>` : ''}
      <div class="dlegend">
        <span class="lg"><i class="sw-line"></i>Sync call</span>
        <span class="lg"><i class="sw-line async"></i>Async / Return</span>
        <span class="hint">Hover lifeline to isolate · Space / ← → to step · Right-click any step for evidence</span>
      </div>
    </div>

    <details class="panel">
      <summary class="panel-head" style="cursor:pointer;list-style:none"><h3>Step-by-Step Walkthrough (${msgs.length} steps)</h3><span class="badge">Toggle</span></summary>
      <table class="clean">
        <thead><tr><th>#</th><th>From → To</th><th>Action</th><th>Contract</th><th>Notes</th></tr></thead>
        <tbody>${msgs.map(m => `<tr ${evAttrs(`${EL[m.f]?.name} → ${EL[m.t]?.name}: ${m.m}`, m.evidence)}>
          <td class="mono">${m.n}</td>
          <td style="white-space:nowrap">${elChipHTML(m.f)} → ${elChipHTML(m.t)}</td>
          <td><b>${esc(m.m)}</b></td>
          <td class="mono">${m.c ? `<code>${esc(m.c)}</code>` : ''}</td>
          <td>${m.info ? mdInline(m.info) : ''}</td>
        </tr>`).join('')}</tbody>
      </table>
    </details>
  `;

  if (viewerAbort) viewerAbort.abort();
  viewerAbort = new AbortController();
  const card = $('#activeCard'), svgEl = $('.dcanvas > svg', card);
  attachViewer(svgEl, viewerAbort.signal);

  $('.dtools', card).addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (['play', 'stepb', 'stepf', 'restart'].includes(b.dataset.act)) { playerAct(svgEl, b.dataset.act); return; }
    if (b.dataset.act === 'zin') svgEl._viewer.zoom(1.25);
    if (b.dataset.act === 'zout') svgEl._viewer.zoom(1 / 1.25);
    if (b.dataset.act === 'fit') svgEl._viewer.reset();
    if (b.dataset.act === 'png') exportSVGToPNG(svgEl, flow.id);
    if (b.dataset.act === 'max') openMax(card);
  });

  if (maxState) {
    maxState = null;
    openMax(card);
  }
}

/* ==========================================================================
   DEDICATED ARCHITECT REFERENCE PAGES
   ========================================================================== */
let IFACE_TAB = 'apis';
function renderInterfacesPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Interfaces & Data' }]);

  const apis = IFACES.filter(i => ['rest', 'grpc', 'graphql', 'webhook', 'batch', 'other'].includes(i.kind));
  const events = IFACES.filter(i => ['event', 'queue'].includes(i.kind));
  const stores = Object.values(EL).filter(e => e.kind === 'datastore');

  let body = '';
  if (IFACE_TAB === 'apis') {
    body = apis.map(i => `<div class="panel" ${evAttrs(i.name, i.evidence)}>
      <div class="panel-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge info">${esc(i.kind)}</span>
          <h3>${esc(i.name)}</h3>
          ${elChipHTML(i.owner)}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${i.visibility ? `<span class="badge">${esc(i.visibility)}</span>` : ''}
          ${i.auth ? `<span class="badge ok">${esc(i.auth)}</span>` : ''}
          ${i.protocol ? `<span class="mono" style="font-size:11.5px;color:var(--muted)">${esc(i.protocol)}</span>` : ''}
        </div>
      </div>
      ${i.operations?.length ? `<table class="clean"><thead><tr><th>Operation</th><th>Summary</th></tr></thead><tbody>
        ${i.operations.map(op => `<tr ${evAttrs(op.name, op.evidence)}><td class="mono"><code>${esc(op.name)}</code></td><td>${mdInline(op.summary || '')}</td></tr>`).join('')}
      </tbody></table>` : ''}
    </div>`).join('') || '<p style="color:var(--muted)">No API interfaces recorded.</p>';
  } else if (IFACE_TAB === 'events') {
    body = `<div class="panel"><table class="clean">
      <thead><tr><th>Channel / Topic</th><th>Protocol</th><th>Producers</th><th>Consumers</th><th>Contracts</th></tr></thead>
      <tbody>${events.map(ev => `<tr ${evAttrs(ev.name, ev.evidence)}>
        <td><b>${esc(ev.name)}</b><div style="font-size:12px;color:var(--muted)">${mdInline(ev.summary || '')}</div></td>
        <td class="mono">${esc(ev.protocol || '')}</td>
        <td><div class="affects-row" style="margin:0">${(ev.producers || []).map(elChipHTML).join('')}</div></td>
        <td><div class="affects-row" style="margin:0">${(ev.consumers || []).map(elChipHTML).join('')}</div></td>
        <td class="mono">${(ev.operations || []).map(o => `<code>${esc(o.name)}</code>`).join(' ')}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  } else {
    body = `<div class="panel"><table class="clean">
      <thead><tr><th>Data Store</th><th>Technology</th><th>Writers</th><th>Readers</th><th>Ownership Status</th></tr></thead>
      <tbody>${stores.map(st => {
        const writers = [...(DATASTORE_WRITERS[st.id] || [])];
        const readers = [...new Set((REL_IN[st.id] || []).filter(r => r.access === 'read').map(r => EL[r.from]?.kind === 'component' ? EL[r.from].parent : r.from))];
        const shared = SHARED_WRITE_STORES.has(st.id);
        return `<tr ${evAttrs(st.name, st.evidence)}>
          <td>${elChipHTML(st.id)}<div style="font-size:12px;color:var(--muted);margin-top:3px">${esc(st.desc)}</div></td>
          <td class="mono">${esc(st.tech)}</td>
          <td><div class="affects-row" style="margin:0">${writers.map(elChipHTML).join('')}</div></td>
          <td><div class="affects-row" style="margin:0">${readers.map(elChipHTML).join('') || '<span style="color:var(--faint)">—</span>'}</div></td>
          <td>${shared ? '<span class="badge bad">Shared-Write Risk (' + writers.length + ' writers)</span>' : '<span class="badge ok">Single Owner</span>'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
  }

  content.innerHTML = `
    <div class="page-title-row">
      <div><h1>Interfaces & Data Ownership</h1><p>System seams: exposed APIs, async channels, and database write ownership (right-click any row for evidence).</p></div>
      <div class="tab-pills">
        <button class="${IFACE_TAB === 'apis' ? 'on' : ''}" data-itab="apis">APIs (${apis.length})</button>
        <button class="${IFACE_TAB === 'events' ? 'on' : ''}" data-itab="events">Events & Topics (${events.length})</button>
        <button class="${IFACE_TAB === 'stores' ? 'on' : ''}" data-itab="stores">Data Stores (${stores.length})</button>
      </div>
    </div>
    ${body}
  `;
  content.querySelectorAll('[data-itab]').forEach(b => b.onclick = () => { IFACE_TAB = b.dataset.itab; renderInterfacesPage(); });
}

function renderLibrariesPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Shared Libraries' }]);
  const libs = Object.values(EL).filter(e => e.kind === 'library');

  content.innerHTML = `
    <div class="page-title-row">
      <div><h1>Shared Libraries & Blast Radius</h1><p>Internal packages and contract libraries—showing every runnable affected when a library changes.</p></div>
    </div>
    <div class="stack">
      ${libs.map(lib => {
        const deps = LIB_USED_BY[lib.id] || [];
        const versions = [...new Set(deps.map(d => d.version).filter(Boolean))];
        const skew = versions.length > 1;
        return `<div class="item-card" ${evAttrs(lib.name, lib.evidence)}>
          <div class="item-card-head">
            <span class="badge kind k-library">${esc(lib.tag || 'Shared Library')}</span>
            <b>${esc(lib.name)}</b>
            ${lib.technicalName ? `<code>${esc(lib.technicalName)}</code>` : ''}
            <span class="badge info" style="margin-left:auto">${deps.length} consumers</span>
            ${skew ? `<span class="badge warn">Version skew (${versions.join(', ')})</span>` : ''}
          </div>
          <div class="item-card-body">${mdInline(lib.desc)}</div>
          <div class="affects-row">
            <span style="font:600 10.5px var(--mono);color:var(--muted);text-transform:uppercase">Used by:</span>
            ${deps.map(d => `<button class="el-chip k-${EL[d.from]?.kind}" data-inspect-el="${d.from}"><i class="k-${EL[d.from]?.kind}"></i>${esc(EL[d.from]?.name)}${d.version ? ` <span class="mono" style="color:var(--muted)">${esc(d.version)}</span>` : ''}</button>`).join('')}
          </div>
        </div>`;
      }).join('')}
    </div>
  `;
}

function renderDeploymentPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Deployment Topology' }]);

  const renderNode = node => `
    <div class="dep-node${node.trustZone ? ' tz-' + node.trustZone : ''}" ${evAttrs(node.name, node.evidence)}>
      <div class="dep-head">
        <b>${esc(node.name)}</b>
        ${node.trustZone ? `<span class="badge ${node.trustZone === 'public' ? 'warn' : node.trustZone === 'restricted' ? 'high' : 'info'}">${esc(node.trustZone)}</span>` : ''}
        ${node.technology ? `<span class="mono" style="font-size:11.5px;color:var(--muted)">${esc(node.technology)}</span>` : ''}
      </div>
      ${node.instances?.length ? `<div class="dep-inst-list">${node.instances.map(inst => {
        const el = EL[inst.element]; if (!el) return '';
        return `<div class="dep-inst" data-inspect-el="${el.id}" ${evAttrs(el.name, inst.evidence || el.evidence)}>
          <b><span class="lvl-dot k-${el.kind}"></span>${esc(el.name)}</b>
          ${inst.replicas ? `<small>${esc(inst.replicas)}</small>` : ''}
          ${inst.notes ? `<small style="color:var(--warn)">${esc(inst.notes)}</small>` : ''}
        </div>`;
      }).join('')}</div>` : ''}
      ${node.children?.length ? `<div class="dep-children">${node.children.map(renderNode).join('')}</div>` : ''}
    </div>`;

  content.innerHTML = `
    <div class="page-title-row">
      <div><h1>Deployment & Trust Boundaries</h1><p>Click any deployed runnable or store to inspect dependencies and ownership.</p></div>
    </div>
    ${DEPLOYMENTS.map(dep => `<div style="margin-bottom:20px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><h2 style="margin:0;font-size:16px">${esc(dep.name)}</h2><span class="badge ok">${esc(dep.environment)}</span></div>
      <div class="dep-grid">${dep.nodes.map(renderNode).join('')}</div>
    </div>`).join('')}
  `;
}

function renderDecisionsPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Architecture Decisions (ADRs)' }]);
  content.innerHTML = `
    <div class="page-title-row">
      <div><h1>Architecture Decision Records</h1><p>Structured decisions linked directly to the elements they shape.</p></div>
    </div>
    <div class="stack">
      ${DECISIONS.map(d => `<div class="item-card" ${evAttrs(`${d.id}: ${d.title}`, d.evidence)}>
        <div class="item-card-head">
          <span class="badge">${esc(d.id)}</span>
          <b>${esc(d.title)}</b>
          <span class="badge ${d.status === 'accepted' ? 'ok' : d.status === 'deprecated' || d.status === 'rejected' ? 'bad' : 'info'}" style="margin-left:auto">${esc(d.status)}</span>
          ${d.date ? `<span class="mono" style="font-size:11.5px;color:var(--muted)">${esc(d.date)}</span>` : ''}
        </div>
        <div class="item-card-cols">
          ${d.context ? `<div class="item-subbox"><h4>Context</h4>${md(d.context)}</div>` : ''}
          ${d.decision ? `<div class="item-subbox"><h4>Decision</h4>${md(d.decision)}</div>` : ''}
        </div>
        ${d.consequences && typeof d.consequences === 'object' ? `<div class="item-card-cols">
          ${d.consequences.positive?.length ? `<div class="item-subbox"><h4 style="color:var(--ok)">Positive Trade-Offs</h4><ul>${d.consequences.positive.map(x => `<li>${mdInline(x)}</li>`).join('')}</ul></div>` : ''}
          ${d.consequences.negative?.length ? `<div class="item-subbox"><h4 style="color:var(--warn)">Negative Trade-Offs</h4><ul>${d.consequences.negative.map(x => `<li>${mdInline(x)}</li>`).join('')}</ul></div>` : ''}
        </div>` : ''}
        ${d.affects?.length ? `<div class="affects-row"><span style="font:600 10px var(--mono);color:var(--muted);text-transform:uppercase">Affects:</span>${d.affects.map(elChipHTML).join('')}</div>` : ''}
      </div>`).join('')}
    </div>
  `;
}

let FINDING_FILTER = 'all';
function renderFindingsPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Risks & Findings' }]);
  const list = FINDING_FILTER === 'all' ? FINDINGS : FINDINGS.filter(f => f.kind === FINDING_FILTER);
  const rank = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  list.sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));

  content.innerHTML = `
    <div class="page-title-row">
      <div><h1>Risks, Tech Debt, Smells & Unknowns</h1><p>Evidence-backed findings sorted by severity. Right-click any card for source locations.</p></div>
      <div class="tab-pills">
        ${['all', 'risk', 'debt', 'smell', 'unknown'].map(k => `<button class="${FINDING_FILTER === k ? 'on' : ''}" data-fk="${k}">${k === 'all' ? `All (${FINDINGS.length})` : k}</button>`).join('')}
      </div>
    </div>
    <div class="stack">
      ${list.map(f => `<div class="item-card" ${evAttrs(f.title, f.evidence)}>
        <div class="item-card-head">
          <span class="badge ${sevCls(f.severity)}">${esc(f.severity)}</span>
          <span class="badge">${esc(f.kind)}</span>
          ${f.category ? `<span class="badge info">${esc(f.category)}</span>` : ''}
          <b>${esc(f.title)}</b>
        </div>
        ${f.summary ? `<div class="item-card-body">${md(f.summary)}</div>` : ''}
        ${(f.impact || f.recommendation) ? `<div class="item-card-cols">
          ${f.impact ? `<div class="item-subbox"><h4>Impact</h4>${md(f.impact)}</div>` : ''}
          ${f.recommendation ? `<div class="item-subbox"><h4>Recommendation</h4>${md(f.recommendation)}</div>` : ''}
        </div>` : ''}
        ${f.affects?.length ? `<div class="affects-row"><span style="font:600 10px var(--mono);color:var(--muted);text-transform:uppercase">Affects:</span>${f.affects.map(elChipHTML).join('')}</div>` : ''}
      </div>`).join('')}
    </div>
  `;
  content.querySelectorAll('[data-fk]').forEach(b => b.onclick = () => { FINDING_FILTER = b.dataset.fk; renderFindingsPage(); });
}

function renderGlossaryPage() {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: 'Glossary' }]);
  content.innerHTML = `
    <div class="page-title-row"><div><h1>Domain Glossary</h1><p>Ubiquitous language across repositories and teams.</p></div></div>
    <div class="panel"><table class="clean">
      <thead><tr><th>Term</th><th>Definition</th><th>Scope</th></tr></thead>
      <tbody>${GLOSSARY.map(g => `<tr>
        <td><b>${esc(g.term)}</b>${g.aliases?.length ? `<div style="font-size:11.5px;color:var(--muted)">aka ${esc(g.aliases.join(', '))}</div>` : ''}</td>
        <td>${mdInline(g.definition)}</td>
        <td class="mono">${esc(g.scope || '')}</td>
      </tr>`).join('')}</tbody>
    </table></div>
  `;
}

function renderDirectoryPage(queryProject = '') {
  const content = $('#content');
  content.className = 'content';
  setCrumbs([{ label: 'Reference' }, { label: queryProject ? `Directory — ${queryProject}` : 'Element Directory' }]);
  let filterText = '', filterKind = 'all', filterProj = queryProject || 'all';
  const projects = [...new Set(Object.values(EL).map(e => e.ownership?.project).filter(Boolean))].sort();
  const kinds = [...new Set(Object.values(EL).filter(e => !e.members).map(e => e.kind))];

  const drawTable = () => {
    const rows = Object.values(EL).filter(e => !e.members).filter(e => {
      if (filterKind !== 'all' && e.kind !== filterKind) return false;
      if (filterProj !== 'all' && e.ownership?.project !== filterProj) return false;
      if (filterText) {
        const hay = `${e.name} ${e.technicalName || ''} ${e.tech} ${e.desc} ${e.ownership?.project || ''} ${e.ownership?.team || ''}`.toLowerCase();
        if (!hay.includes(filterText)) return false;
      }
      return true;
    });
    $('#dirBody').innerHTML = rows.map(e => `<tr style="cursor:pointer" data-inspect-el="${e.id}" ${evAttrs(e.name, e.evidence)}>
      <td>${elChipHTML(e.id)}${e.technicalName ? `<div class="mono" style="font-size:11px;color:var(--muted);margin-top:2px">${esc(e.technicalName)}</div>` : ''}</td>
      <td><span class="badge kind k-${e.kind}">${esc(tagOf(e))}</span></td>
      <td class="mono">${esc(e.ownership?.project || '—')}</td>
      <td class="mono">${esc(e.tech || '—')}</td>
      <td>${esc(e.desc)}</td>
      <td>${DRILL_MAP[e.id] ? `<a class="text-btn" href="#/view/${DRILL_MAP[e.id].viewId}" onclick="event.stopPropagation()">View →</a>` : ''}</td>
    </tr>`).join('');
  };

  content.innerHTML = `
    <div class="page-title-row"><div><h1>Element Directory</h1><p>Click any row to open the Inspector drawer; right-click for source evidence.</p></div></div>
    <div class="filter-bar">
      <input class="filter-input" id="dirSearch" placeholder="Filter by name, tech, team, project...">
      <select class="filter-input" id="dirKind" style="min-width:140px">
        <option value="all">All kinds</option>
        ${kinds.map(k => `<option value="${k}">${esc(KIND[k]?.label || k)}</option>`).join('')}
      </select>
      <select class="filter-input" id="dirProj" style="min-width:150px">
        <option value="all">All Bitbucket projects</option>
        ${projects.map(p => `<option value="${esc(p)}"${p === filterProj ? ' selected' : ''}>${esc(p)}</option>`).join('')}
      </select>
    </div>
    <div class="panel"><table class="clean">
      <thead><tr><th>Element</th><th>Kind</th><th>Project</th><th>Technology</th><th>Responsibility</th><th></th></tr></thead>
      <tbody id="dirBody"></tbody>
    </table></div>
  `;
  drawTable();
  $('#dirSearch').oninput = e => { filterText = e.target.value.trim().toLowerCase(); drawTable(); };
  $('#dirKind').onchange = e => { filterKind = e.target.value; drawTable(); };
  $('#dirProj').onchange = e => { filterProj = e.target.value; drawTable(); };
}

/* ==========================================================================
   INTERACTIVE DIAGRAM BUILDER (#/builder) — POWERED DIRECTLY BY MODEL GRAPH
   ========================================================================== */
const BUILD = {
  ids: new Set(['api-gateway', 'order-service', 'payment-service', 'orders-db', 'order-events']),
  holders: new Set(),
  pos: {},
  selected: null,
  includeLibs: false,
  history: []
};
const PRISTINE_HTML = '<!doctype html>\n' + document.documentElement.outerHTML;
function encodeBuildState() {
  const obj = { ids: [...BUILD.ids], holders: [...BUILD.holders], includeLibs: BUILD.includeLibs };
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function loadBuildFromHashOrSaved(hash) {
  const m = /[?&]s=([A-Za-z0-9_-]+)/.exec(hash || '');
  if (m) {
    try {
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const obj = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (Array.isArray(obj.ids)) {
        BUILD.ids = new Set(obj.ids.filter(id => EL[id]));
        BUILD.holders = new Set((obj.holders || []).filter(id => EL[id]));
        BUILD.includeLibs = !!obj.includeLibs;
        BUILD.pos = {};
        return;
      }
    } catch (e) {}
  }
  if (BUILD_INIT_SAVED) {
    BUILD.ids = new Set(BUILD_INIT_SAVED.ids.filter(id => EL[id]));
    BUILD.holders = new Set((BUILD_INIT_SAVED.holders || []).filter(id => EL[id]));
    BUILD.includeLibs = !!BUILD_INIT_SAVED.includeLibs;
    BUILD.pos = BUILD_INIT_SAVED.pos || {};
    BUILD_INIT_SAVED = null;
  }
}
function downloadBuilderHTML() {
  const payload = JSON.stringify({
    ids: [...BUILD.ids],
    holders: [...BUILD.holders],
    includeLibs: BUILD.includeLibs,
    pos: BUILD.pos
  }).replace(/<\//g, '<\\/');
  const closeTag = '</' + 'script>';
  const tag = `<script type="application/json" id="arc-built">${payload}${closeTag}`;
  const re = new RegExp('<script[^>]*id="arc-built"[^>]*>[\\s\\S]*?' + closeTag);
  const out = re.test(PRISTINE_HTML)
    ? PRISTINE_HTML.replace(re, tag)
    : PRISTINE_HTML.replace('</body>', `${tag}\n</body>`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out], { type: 'text/html;charset=utf-8' }));
  a.download = `${(META.id || 'c4-architecture').toLowerCase()}-custom.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Saved standalone HTML with your diagram');
}

function openBuilderSeeded(seedIds) {
  BUILD.history.push(snapshotBuild());
  BUILD.ids = new Set(seedIds.filter(id => EL[id]));
  BUILD.pos = {};
  BUILD.selected = null;
  navigate('#/builder');
}
function snapshotBuild() {
  return { ids: [...BUILD.ids], holders: [...BUILD.holders], pos: JSON.parse(JSON.stringify(BUILD.pos)), includeLibs: BUILD.includeLibs };
}

function holderDescendants(hid, visibleSet) {
  return descendantsOf(hid).filter(d => visibleSet.has(d));
}

function buildGraphSpec() {
  const visible = new Set([...BUILD.ids].filter(id => !BUILD.holders.has(id)));
  // Filter relationships directly from MODEL.relationships!
  const mapEnd = id => {
    if (visible.has(id)) return id;
    for (const anc of ancestorsOf(id)) if (visible.has(anc) && !BUILD.holders.has(anc)) return anc;
    return null;
  };
  const raw = [];
  const directPairs = new Set();
  for (const r of RELS) {
    if (!BUILD.includeLibs && r.interaction === 'build') continue;
    if (visible.has(r.from) && visible.has(r.to)) {
      raw.push(r);
      directPairs.add(`${r.from}->${r.to}`);
    }
  }
  for (const r of RELS) {
    if (!BUILD.includeLibs && r.interaction === 'build') continue;
    if (visible.has(r.from) && visible.has(r.to)) continue;
    const mf = mapEnd(r.from), mt = mapEnd(r.to);
    if (mf && mt && mf !== mt && !directPairs.has(`${mf}->${mt}`)) raw.push({ ...r, from: mf, to: mt });
  }
  const edges = collapseEdgesForPairs(raw);
  const nodes = [...visible].map(id => {
    const p = BUILD.pos[id];
    const base = NODE_SIZE[EL[id].kind] || [190, 110];
    return p ? { id, x: p.x, y: p.y, w: p.w || base[0], h: p.h || base[1] } : { id };
  });
  // When exactly 1 holder has visible children, hand it natively to layoutDiagram as spec.boundary!
  const activeHolders = [...BUILD.holders].map(hid => ({ id: hid, contains: holderDescendants(hid, visible) })).filter(h => h.contains.length);
  const boundary = activeHolders.length === 1 ? activeHolders[0] : null;
  return { _key: 'builder', _ids: visible, nodes, edges, boundary, _holders: activeHolders };
}

function computeBuilderFrames(nodes, activeHolders) {
  if (!activeHolders?.length) return [];
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  // Draw outer ancestors before inner holders so nested outlines layer cleanly
  const sorted = [...activeHolders].sort((a, b) => ancestorsOf(a.id).length - ancestorsOf(b.id).length);
  const frames = [];
  // Compute inner first so outer frames expand cleanly around inner frames
  const boxByHolder = {};
  for (let i = sorted.length - 1; i >= 0; i--) {
    const h = sorted[i];
    const rects = h.contains.map(id => byId[id]).filter(Boolean);
    // Also include any inner holder frame whose holder is a descendant of h.id
    for (const [innerId, fb] of Object.entries(boxByHolder)) {
      if (ancestorsOf(innerId).includes(h.id)) rects.push(fb);
    }
    if (!rects.length) continue;
    const padX = 28, padTop = 28, padBot = 58;
    const x0 = Math.min(...rects.map(r => r.x)) - padX;
    const y0 = Math.min(...rects.map(r => r.y)) - padTop;
    const x1 = Math.max(...rects.map(r => r.x + r.w)) + padX;
    const y1 = Math.max(...rects.map(r => r.y + r.h)) + padBot;
    const capW = captionSize(EL[h.id]).w + 36;
    const w = Math.max(x1 - x0, capW);
    boxByHolder[h.id] = { id: h.id, x: x0, y: y0, w, h: y1 - y0, contains: h.contains };
  }
  sorted.forEach(h => { if (boxByHolder[h.id]) frames.push(boxByHolder[h.id]); });
  return frames;
}

function layoutMultiHolder(spec) {
  const holders = spec._holders || [];
  const holderIds = new Set(holders.map(h => h.id));
  // Top-level holders are those not nested inside another active holder
  const topHolders = holders.filter(h => !ancestorsOf(h.id).some(a => holderIds.has(a)));
  const memberToTop = {};
  topHolders.forEach(h => h.contains.forEach(id => { memberToTop[id] = h.id; }));
  const freeIds = spec.nodes.map(n => n.id).filter(id => !memberToTop[id]);

  // 1. Lay out each top-level holder's internal subgraph independently
  const padX = 28, padTop = 28, padBot = 58;
  const subLayouts = {};
  const macroItems = [];

  for (const h of topHolders) {
    const innerSet = new Set(h.contains);
    const innerNodes = h.contains.map(id => ({ id }));
    const innerEdges = spec.edges.filter(e => innerSet.has(e.f) && innerSet.has(e.t));
    // Check if there is a nested holder inside this top-level holder
    const nested = holders.filter(nh => nh.id !== h.id && ancestorsOf(nh.id).includes(h.id));
    const subSpec = {
      _key: `bld-sub-${h.id}`,
      _ids: innerSet,
      nodes: innerNodes,
      edges: innerEdges,
      boundary: nested.length === 1 ? nested[0] : null
    };
    const subLaid = layoutDiagram(subSpec);
    const subFrames = nested.length ? computeBuilderFrames(subLaid.nodes, nested) : [];
    const allRects = [...subLaid.nodes, ...subFrames];
    const minX = Math.min(...allRects.map(r => r.x));
    const minY = Math.min(...allRects.map(r => r.y));
    const maxX = Math.max(...allRects.map(r => r.x + r.w));
    const maxY = Math.max(...allRects.map(r => r.y + r.h));
    const capW = captionSize(EL[h.id]).w + 36;
    const w = Math.max(maxX - minX + padX * 2, capW);
    const hPx = (maxY - minY) + padTop + padBot;
    subLayouts[h.id] = {
      nodes: subLaid.nodes.map(n => ({ ...n, x: n.x - minX + padX, y: n.y - minY + padTop })),
      w, h: hPx
    };
    macroItems.push({ id: h.id, isHolder: true, w, h: hPx });
  }

  for (const id of freeIds) {
    const e = EL[id], base = NODE_SIZE[e.kind] || [190, 112];
    const need = Math.max(e.name.length * NODE_TEXT.nm, (e.techLine || '').length * NODE_TEXT.tc, tagOf(e).length * 6.5 + 16) + sidePad(e.kind);
    const w = Math.max(base[0], Math.min(NODE_TEXT.cap, need));
    const h = base[1];
    macroItems.push({ id, isHolder: false, w, h });
  }

  // 2. Phase 1: Lay out top-level outlines (topHolders) first as disjoint non-overlapping super-boxes
  const holderMacro = macroItems.filter(m => m.isHolder);
  const freeMacro = macroItems.filter(m => !m.isHolder);
  const macroOf = id => memberToTop[id] || id;
  const outDeg = {}, inDeg = {};
  holderMacro.forEach(m => { outDeg[m.id] = 0; inDeg[m.id] = 0; });
  spec.edges.forEach(e => {
    const a = macroOf(e.f), b = macroOf(e.t);
    if (a !== b && outDeg[a] != null && inDeg[b] != null) { outDeg[a]++; inDeg[b]++; }
  });
  holderMacro.sort((a, b) => (outDeg[b.id] - inDeg[b.id]) - (outDeg[a.id] - inDeg[a.id]));

  // Helper: mirror a sub-layout's nodes along X and/or Y while preserving 100% of internal geometry!
  const mirrorSub = (sub, fx, fy) => {
    const innerW = sub.w - padX * 2, innerH = sub.h - padTop - padBot;
    return sub.nodes.map(n => ({
      ...n,
      x: fx ? Math.round(padX + innerW - (n.x - padX) - n.w) : n.x,
      y: fy ? Math.round(padTop + innerH - (n.y - padTop) - n.h) : n.y
    }));
  };
  const crossSegsIntersect = (a, b, c, d) => {
    const cr = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };

  const GAP = 128;
  const crossEdges = spec.edges.filter(e => {
    const a = macroOf(e.f), b = macroOf(e.t);
    return a !== b && subLayouts[a] && subLayouts[b];
  });

  const tryLayout = (items, cols) => {
    const pos = {};
    const rows = [];
    for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
    const colW = Array(cols).fill(0);
    rows.forEach(r => r.forEach((it, c) => { colW[c] = Math.max(colW[c], it.w); }));
    let cy = 0;
    rows.forEach(r => {
      const rowH = Math.max(...r.map(it => it.h));
      let cx = 0;
      r.forEach((it, c) => {
        pos[it.id] = { x: cx + (colW[c] - it.w) / 2, y: cy + (rowH - it.h) / 2, rowY: cy, rowH };
        cx += colW[c] + GAP;
      });
      cy += rowH + GAP;
    });

    // Optimize mirror symmetry (fx, fy) per outline so cross-outline ports face each other with 0 crossings!
    const flips = {};
    items.forEach(it => { flips[it.id] = [false, false]; });
    const scoreFlips = (fl, curPos) => {
      const center = {};
      for (const it of items) {
        const off = curPos[it.id], [fx, fy] = fl[it.id];
        mirrorSub(subLayouts[it.id], fx, fy).forEach(n => {
          center[n.id] = { x: off.x + n.x + n.w / 2, y: off.y + n.y + n.h / 2 };
        });
      }
      const segs = [];
      let dist = 0, dySum = 0;
      for (const e of crossEdges) {
        const p = center[e.f], q = center[e.t];
        if (!p || !q) continue;
        segs.push([p, q]);
        dist += Math.hypot(p.x - q.x, p.y - q.y);
        dySum += Math.abs(p.y - q.y);
      }
      let crossings = 0;
      for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
          if (crossSegsIntersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) crossings++;
        }
      }
      return crossings * 5000 + dist + dySum * 0.6;
    };

    if (items.length <= 3 && crossEdges.length) {
      // Exact search over all 4^k mirror combinations (<= 64 checks!)
      let bestF = null, bestFS = Infinity;
      const combos = [[false, false], [true, false], [false, true], [true, true]];
      const walk = idx => {
        if (idx === items.length) {
          const sc = scoreFlips(flips, pos);
          if (sc < bestFS) { bestFS = sc; bestF = JSON.parse(JSON.stringify(flips)); }
          return;
        }
        for (const c of combos) { flips[items[idx].id] = c; walk(idx + 1); }
      };
      walk(0);
      if (bestF) Object.assign(flips, bestF);
    } else if (crossEdges.length) {
      // Fast coordinate descent for 4+ outlines
      for (let pass = 0; pass < 2; pass++) {
        for (const it of items) {
          let bestC = flips[it.id], bestS = scoreFlips(flips, pos);
          for (const c of [[false, false], [true, false], [false, true], [true, true]]) {
            flips[it.id] = c;
            const sc = scoreFlips(flips, pos);
            if (sc < bestS) { bestS = sc; bestC = c; }
          }
          flips[it.id] = bestC;
        }
      }
    }

    // Fine-tune vertical alignment of shorter outlines in a side-by-side row so cross-outline arrows go straight horizontal!
    if (cols >= 2 && crossEdges.length) {
      for (const r of rows) {
        if (r.length < 2) continue;
        const maxH = Math.max(...r.map(it => it.h));
        for (const it of r) {
          if (it.h >= maxH - 20) continue;
          const off = pos[it.id], [fx, fy] = flips[it.id];
          const myNodes = Object.fromEntries(mirrorSub(subLayouts[it.id], fx, fy).map(n => [n.id, n]));
          const deltas = [];
          for (const e of crossEdges) {
            const mine = myNodes[e.f] || myNodes[e.t];
            if (!mine) continue;
            const otherId = myNodes[e.f] ? e.t : e.f;
            const otherH = macroOf(otherId);
            if (!pos[otherH] || otherH === it.id) continue;
            const [ofx, ofy] = flips[otherH];
            const otherNode = mirrorSub(subLayouts[otherH], ofx, ofy).find(n => n.id === otherId);
            if (!otherNode) continue;
            const otherY = pos[otherH].y + otherNode.y + otherNode.h / 2;
            const wantOffY = otherY - (mine.y + mine.h / 2);
            deltas.push(wantOffY);
          }
          if (deltas.length) {
            const avgY = deltas.reduce((s, v) => s + v, 0) / deltas.length;
            pos[it.id].y = Math.round(clamp(avgY, off.rowY, off.rowY + off.rowH - it.h));
          }
        }
      }
    }

    const totalW = colW.reduce((s, w) => s + w, 0) + Math.max(0, cols - 1) * GAP;
    const totalH = Math.max(1, cy - GAP);
    const fit = Math.min(1, 2200 / totalW, 920 / totalH);
    const scalePenalty = (1 / Math.max(0.15, fit) - 1) * 1800;
    const aspect = totalW / totalH;
    const tallPenalty = aspect < 1.5 ? (1.5 - aspect) * 400 : 0;
    const flipScore = scoreFlips(flips, pos);
    return { pos, flips, score: scalePenalty + tallPenalty + flipScore * 0.45 };
  };

  const colOpts = [1, 2, Math.min(3, holderMacro.length)].filter((c, i, a) => c <= holderMacro.length && a.indexOf(c) === i);
  const trials = [];
  for (const c of colOpts) {
    trials.push(tryLayout(holderMacro, c));
    if (holderMacro.length === 2 && c === 2) trials.push(tryLayout([holderMacro[1], holderMacro[0]], 2));
  }
  const best = trials.sort((a, b) => a.score - b.score)[0];

  // Translate all nodes inside top-level outlines using the optimal mirror orientations
  const placedNodes = [];
  const placedById = {};
  const holderRects = {};
  for (const it of holderMacro) {
    const off = best.pos[it.id], [fx, fy] = best.flips[it.id];
    holderRects[it.id] = { x: Math.round(off.x), y: Math.round(off.y), w: it.w, h: it.h };
    mirrorSub(subLayouts[it.id], fx, fy).forEach(n => {
      const pn = { ...n, x: Math.round(n.x + off.x), y: Math.round(n.y + off.y) };
      placedNodes.push(pn);
      placedById[pn.id] = pn;
    });
  }

  // 3. Phase 2: Tuck each free outside box right beside its connected target box & outline!
  const freeObstacles = Object.values(holderRects).map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h, pad: 44 }));
  const curBounds = () => {
    const rs = [...Object.values(holderRects), ...placedNodes];
    return {
      x0: Math.min(...rs.map(r => r.x)), y0: Math.min(...rs.map(r => r.y)),
      x1: Math.max(...rs.map(r => r.x + r.w)), y1: Math.max(...rs.map(r => r.y + r.h))
    };
  };
  const overlapsAny = (x, y, w, h, head) => {
    const x0 = x, x1 = x + w, y0 = y - head, y1 = y + h;
    for (const o of freeObstacles) {
      if (x0 < o.x + o.w + o.pad && x1 > o.x - o.pad && y0 < o.y + o.h + o.pad && y1 > o.y - o.pad) return true;
    }
    return false;
  };

  for (const it of freeMacro) {
    const head = (EL[it.id].kind === 'person' || EL[it.id].kind === 'actor') ? 22 : 0;
    // Find connected placed targets
    const targets = [];
    spec.edges.forEach(e => {
      if (e.f === it.id && placedById[e.t]) targets.push(placedById[e.t]);
      if (e.t === it.id && placedById[e.f]) targets.push(placedById[e.f]);
    });
    const hostId = targets.length ? macroOf(targets[0].id) : holderMacro[0]?.id;
    const hr = holderRects[hostId] || Object.values(holderRects)[0];
    const tx = targets.length ? targets.reduce((s, t) => s + t.x + t.w / 2, 0) / targets.length : hr.x + hr.w / 2;
    const ty = targets.length ? targets.reduce((s, t) => s + t.y + t.h / 2, 0) / targets.length : hr.y + hr.h / 2;

    const OUT = 64;
    const rawSpots = [];
    const shifts = [0, -140, 140, -280, 280];
    for (const sh of shifts) {
      // Bottom & top of connected outline, aligned with target X
      rawSpots.push({ x: Math.round(clamp(tx - it.w / 2 + sh, hr.x, hr.x + hr.w - it.w)), y: Math.round(hr.y + hr.h + OUT + head) });
      rawSpots.push({ x: Math.round(clamp(tx - it.w / 2 + sh, hr.x, hr.x + hr.w - it.w)), y: Math.round(hr.y - OUT - it.h) });
      // Right & left of connected outline, aligned with target Y
      rawSpots.push({ x: Math.round(hr.x + hr.w + OUT), y: Math.round(clamp(ty - it.h / 2 + sh, hr.y, hr.y + hr.h - it.h)) });
      rawSpots.push({ x: Math.round(hr.x - OUT - it.w), y: Math.round(clamp(ty - it.h / 2 + sh, hr.y, hr.y + hr.h - it.h)) });
    }
    const b0 = curBounds(), w0 = b0.x1 - b0.x0, h0 = b0.y1 - b0.y0;
    let pick = null, bestSc = Infinity;
    for (const sp of rawSpots) {
      if (overlapsAny(sp.x, sp.y, it.w, it.h, head)) continue;
      const cx = sp.x + it.w / 2, cy = sp.y + it.h / 2;
      const dist = targets.length ? targets.reduce((s, t) => s + Math.hypot(cx - (t.x + t.w / 2), cy - (t.y + t.h / 2)), 0) : 0;
      const nw = Math.max(b0.x1, sp.x + it.w) - Math.min(b0.x0, sp.x);
      const nh = Math.max(b0.y1, sp.y + it.h) - Math.min(b0.y0, sp.y - head);
      const grow = (nw - w0) * 0.7 + (nh - h0) * 1.1;
      const sc = dist + grow;
      if (sc < bestSc) { bestSc = sc; pick = sp; }
    }
    if (!pick) pick = { x: Math.round(hr.x + hr.w + OUT), y: Math.round(hr.y) };
    const pn = { id: it.id, x: pick.x, y: pick.y, w: it.w, h: it.h };
    placedNodes.push(pn);
    placedById[pn.id] = pn;
    freeObstacles.push({ x: pick.x, y: pick.y - head, w: it.w, h: it.h + head, pad: 44 });
  }

  const frames = computeBuilderFrames(placedNodes, holders);
  const allRects = [...placedNodes, ...frames];
  const pad = 56;
  const x0 = Math.min(...allRects.map(r => r.x)) - pad;
  const y0 = Math.min(...allRects.map(r => r.y)) - pad;
  const x1 = Math.max(...allRects.map(r => r.x + r.w)) + pad;
  const y1 = Math.max(...allRects.map(r => r.y + r.h)) + pad;
  return {
    ...spec,
    nodes: placedNodes,
    boundary: null,
    extraBoundaries: frames,
    vb: [x0, y0, Math.max(420, x1 - x0), Math.max(300, y1 - y0)]
  };
}

function turnIntoOutline(id) {
  const kids = (CHILDREN[id] || []).filter(k => BUILD.includeLibs || EL[k]?.kind !== 'library');
  if (!kids.length) return;
  BUILD.history.push(snapshotBuild());
  BUILD.ids.delete(id);
  delete BUILD.pos[id];
  BUILD.holders.add(id);
  // If none of its descendants are on the canvas yet, add its direct children;
  // otherwise keep whichever subset of children the user already chose!
  const already = holderDescendants(id, BUILD.ids);
  if (!already.length) kids.forEach(k => BUILD.ids.add(k));
  BUILD.pos = {};
  BUILD.selected = id;
}

function collapseOutlineToBox(id) {
  BUILD.history.push(snapshotBuild());
  BUILD.holders.delete(id);
  // Remove descendants (and any nested holders inside it) and restore id as a single box
  descendantsOf(id).forEach(d => { BUILD.ids.delete(d); BUILD.holders.delete(d); delete BUILD.pos[d]; });
  BUILD.ids.add(id);
  BUILD.pos = {};
  BUILD.selected = id;
}

function renderBuilderPage(hash = '') {
  loadBuildFromHashOrSaved(hash);
  const content = $('#content');
  content.className = 'content diagram-mode';
  setCrumbs([{ label: 'Explore' }, { label: 'Diagram Builder' }]);

  content.innerHTML = `
    <div class="diag-head">
      <div>
        <h1>Diagram Builder</h1>
        <p>Drag elements from the model graph. Enforces 2 boxes → 1 line → 1 description with live right-click evidence.</p>
      </div>
    </div>
    <div class="bld-layout">
      <div class="bld-panel">
        <div class="bld-phead">
          <input class="filter-input" id="bldSearch" style="min-width:0;width:100%" placeholder="Filter elements...">
          <label class="bld-toggle"><input type="checkbox" id="bldLibs"${BUILD.includeLibs ? ' checked' : ''}> Include Shared Libraries</label>
        </div>
        <div class="bld-plist" id="bldList"></div>
      </div>
      <div class="dcard" id="bldCard">
        <div class="dbar">
          <div class="dtitle"><b>Ad-Hoc Canvas</b><span id="bldCount"></span></div>
          <div class="dtools">
            <button class="text-btn" id="bldTidy" title="Run deterministic auto-layout">${ICON.tidy} Tidy</button>
            <button class="icon-btn" id="bldUndo" title="Undo">${ICON.undo}</button>
            <span class="sep"></span>
            <button class="icon-btn" data-act="zout" title="Zoom out">${ICON.zout}</button>
            <button class="icon-btn" data-act="fit" title="Reset view">${ICON.fit}</button>
            <button class="icon-btn" data-act="zin" title="Zoom in">${ICON.zin}</button>
            <span class="sep"></span>
            <button class="icon-btn" id="bldShare" title="Copy shareable URL for this custom diagram">${ICON.share}</button>
            <button class="icon-btn" id="bldSaveHtml" title="Save standalone HTML with this custom diagram">${ICON.save}</button>
            <button class="icon-btn" id="bldPng" title="Save PNG (2x)">${ICON.png}</button>
            <button class="icon-btn" data-act="max" title="Maximize (Esc to exit)">${ICON.max}</button>
            <button class="text-btn" id="bldClear">Clear</button>
          </div>
        </div>
        <div class="bld-selbar" id="bldSelBar" hidden></div>
        <div class="dcanvas" id="bldCanvas"></div>
        <div class="dlegend">
          <span class="hint">Drag any box to reposition · Click box to expand neighbors or inspect · Right-click for evidence</span>
        </div>
      </div>
    </div>
  `;

  const linkedToCanvas = () => {
    const linked = new Set();
    if (!BUILD.ids.size && !BUILD.holders.size) return linked;
    // Children of any active outline are always bright so you can pick any chosen children!
    for (const hid of BUILD.holders) {
      descendantsOf(hid).forEach(d => linked.add(d));
    }
    const onCanvas = new Set();
    for (const id of BUILD.ids) {
      onCanvas.add(id);
      descendantsOf(id).forEach(d => onCanvas.add(d));
    }
    const markWithAncestors = id => {
      linked.add(id);
      ancestorsOf(id).forEach(a => linked.add(a));
    };
    for (const r of RELS) {
      if (!BUILD.includeLibs && r.interaction === 'build') continue;
      if (onCanvas.has(r.from) && !onCanvas.has(r.to)) markWithAncestors(r.to);
      if (onCanvas.has(r.to) && !onCanvas.has(r.from)) markWithAncestors(r.from);
    }
    return linked;
  };

  const renderList = (q = '') => {
    const linked = linkedToCanvas();
    const hasAny = BUILD.ids.size > 0 || BUILD.holders.size > 0;
    const groups = {};
    Object.values(EL).filter(e => !e.members).forEach(e => {
      if (!BUILD.includeLibs && e.kind === 'library') return;
      if (q && !`${e.name} ${e.ownership?.project || ''} ${e.tech}`.toLowerCase().includes(q)) return;
      const g = KIND[e.kind]?.plural || e.kind;
      (groups[g] = groups[g] || []).push(e);
    });
    $('#bldList').innerHTML = Object.entries(groups).map(([g, items]) =>
      `<div class="bld-group-title">${esc(g)} (${items.length})</div>` +
      items.map(e => {
        const isIn = BUILD.ids.has(e.id);
        const isHolder = BUILD.holders.has(e.id);
        const isUnlinked = hasAny && !isIn && !isHolder && !linked.has(e.id);
        const tip = isHolder ? 'Drawn as outline around its children — click to select or collapse'
          : isIn ? 'On canvas — click to remove'
          : isUnlinked ? 'Not directly linked to current diagram — click to add anyway'
          : 'Linked to current diagram — click to add';
        return `<button class="bld-el-btn k-${e.kind}${isHolder ? ' holder' : isIn ? ' in' : ''}${isUnlinked ? ' unlinked' : ''}" data-bld-toggle="${e.id}" title="${esc(tip)}">
          <i class="k-${e.kind}"></i><span>${esc(e.name)}</span>${isHolder ? '<span class="bld-pill">outline</span>' : ''}
        </button>`;
      }).join('')
    ).join('');
  };

  const renderCanvas = () => {
    const spec = buildGraphSpec();
    if (!spec.nodes.length) {
      $('#bldCanvas').innerHTML = '<div style="height:100%;display:grid;place-items:center;color:var(--muted);font-size:13.5px">Pick elements from the left panel to start building.</div>';
      $('#bldCount').textContent = '0 elements';
      $('#bldSelBar').hidden = true;
      return;
    }
    const allPositioned = spec.nodes.every(n => n.x != null);
    let laid;
    if (allPositioned) {
      const frames = computeBuilderFrames(spec.nodes, spec._holders);
      const rects = [...spec.nodes, ...frames];
      const pad = 56;
      const x0 = Math.min(...rects.map(r => r.x)) - pad;
      const y0 = Math.min(...rects.map(r => r.y)) - pad;
      const x1 = Math.max(...rects.map(r => r.x + r.w)) + pad;
      const y1 = Math.max(...rects.map(r => r.y + r.h)) + pad;
      laid = {
        ...spec,
        boundary: frames.length === 1 ? frames[0] : null,
        extraBoundaries: frames.length > 1 ? frames : null,
        vb: [x0, y0, Math.max(420, x1 - x0), Math.max(300, y1 - y0)]
      };
    } else if (spec._holders.length > 1) {
      laid = layoutMultiHolder(spec);
      laid.nodes.forEach(n => { BUILD.pos[n.id] = { x: n.x, y: n.y, w: n.w, h: n.h }; });
    } else {
      laid = layoutDiagram(spec);
      laid.nodes.forEach(n => { BUILD.pos[n.id] = { x: n.x, y: n.y, w: n.w, h: n.h }; });
    }
    $('#bldCanvas').innerHTML = renderC4SVG(laid, 'builder');
    const outlineTxt = spec._holders.length ? ` · ${spec._holders.length} outline${spec._holders.length > 1 ? 's' : ''}` : '';
    $('#bldCount').textContent = `${laid.nodes.length} elements · ${laid.edges.length} connections${outlineTxt}`;

    const svg = $('#bldCanvas svg');
    if (viewerAbort) viewerAbort.abort();
    viewerAbort = new AbortController();
    attachViewer(svg, viewerAbort.signal);

    // Click a boundary outline to select it in the Builder toolbar!
    svg.addEventListener('click', e => {
      const bnd = e.target.closest('.boundary');
      if (bnd && !e.target.closest('.node') && BUILD.holders.has(bnd.dataset.id)) {
        BUILD.selected = bnd.dataset.id;
        renderSelBar();
      }
    });

    // Enable drag-to-reposition on builder boxes
    let dragBox = null;
    svg.addEventListener('pointerdown', e => {
      const node = e.target.closest('.node');
      if (!node || e.button !== 0 || e.target.closest('.lk')) return;
      e.stopPropagation();
      const id = node.dataset.id;
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const start = pt.matrixTransform(svg.getScreenCTM().inverse());
      dragBox = { id, sx: start.x, sy: start.y, ox: BUILD.pos[id].x, oy: BUILD.pos[id].y, moved: false };
    }, true);
    window.addEventListener('pointermove', e => {
      if (!dragBox) return;
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const cur = pt.matrixTransform(svg.getScreenCTM().inverse());
      const dx = cur.x - dragBox.sx, dy = cur.y - dragBox.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragBox.moved = true;
      if (dragBox.moved) {
        BUILD.pos[dragBox.id].x = Math.round(dragBox.ox + dx);
        BUILD.pos[dragBox.id].y = Math.round(dragBox.oy + dy);
        const g = $(`.node[data-id="${dragBox.id}"]`, svg);
        if (g) g.setAttribute('transform', `translate(${Math.round(dx)},${Math.round(dy)})`);
      }
    }, { signal: viewerAbort.signal });
    window.addEventListener('pointerup', () => {
      if (!dragBox) return;
      const wasMoved = dragBox.moved, id = dragBox.id;
      dragBox = null;
      if (wasMoved) { BUILD.history.push(snapshotBuild()); renderCanvas(); }
      else { BUILD.selected = id; renderSelBar(); }
    }, { signal: viewerAbort.signal });

    renderSelBar();
    syncInspectorBuilderButtons();
    if (maxState && maxState.card?.id === 'bldCard' && !$('#mxWrap').hidden) {
      maxState.canvas = $('#bldCanvas');
      maxState.svg = svg;
      $('#mxSub').textContent = $('#bldCount').textContent;
      $('#mxCanvas').replaceChildren(svg);
      svg._viewer?.reset();
      requestAnimationFrame(() => svg._viewer?.reset());
    }
  };

  const renderSelBar = () => {
    const bar = $('#bldSelBar');
    const id = BUILD.selected;
    if (!id || (!BUILD.ids.has(id) && !BUILD.holders.has(id))) { bar.hidden = true; return; }
    const e = EL[id];
    const isHolder = BUILD.holders.has(id);
    const allKids = (CHILDREN[id] || []).filter(k => BUILD.includeLibs || EL[k]?.kind !== 'library');
    const missingKids = allKids.filter(k => !BUILD.ids.has(k) && !BUILD.holders.has(k));

    if (isHolder) {
      bar.hidden = false;
      bar.innerHTML = `<span class="badge info">Outline</span><b>${esc(e.name)}</b>
        <button class="text-btn primary" id="bCollapseBox">Collapse to box</button>
        ${missingKids.length ? `<button class="text-btn" id="bAddKids">+ Add remaining children (${missingKids.length})</button>` : ''}
        <button class="text-btn" id="bInspect">Inspect</button>
        <button class="text-btn" id="bRemoveOutline" style="color:var(--bad)">Remove outline</button>`;
      $('#bCollapseBox').onclick = () => { collapseOutlineToBox(id); renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
      if ($('#bAddKids')) $('#bAddKids').onclick = () => { BUILD.history.push(snapshotBuild()); missingKids.forEach(x => BUILD.ids.add(x)); BUILD.pos = {}; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
      $('#bInspect').onclick = () => openElementInspector(id);
      $('#bRemoveOutline').onclick = () => { BUILD.history.push(snapshotBuild()); BUILD.holders.delete(id); BUILD.selected = null; BUILD.pos = {}; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
      return;
    }

    const inN = (REL_IN[id] || []).map(r => r.from).filter(x => !BUILD.ids.has(x) && !BUILD.holders.has(x));
    const outN = [...(REL_OUT[id] || []), ...(BUILD.includeLibs ? (LIB_USES[id] || []) : [])].map(r => r.to).filter(x => !BUILD.ids.has(x) && !BUILD.holders.has(x));
    bar.hidden = false;
    bar.innerHTML = `<b>${esc(e.name)}</b>
      ${allKids.length ? `<button class="text-btn primary" id="bToOutline">Turn into outline</button>` : ''}
      ${inN.length ? `<button class="text-btn" id="bAddIn">+ Incoming (${inN.length})</button>` : ''}
      ${outN.length ? `<button class="text-btn" id="bAddOut">+ Outgoing (${outN.length})</button>` : ''}
      ${missingKids.length ? `<button class="text-btn" id="bAddKids">+ Children (${missingKids.length})</button>` : ''}
      <button class="text-btn" id="bInspect">Inspect</button>
      <button class="text-btn" id="bRemove" style="color:var(--bad)">Remove</button>`;
    if ($('#bToOutline')) $('#bToOutline').onclick = () => { turnIntoOutline(id); renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
    if ($('#bAddIn')) $('#bAddIn').onclick = () => { BUILD.history.push(snapshotBuild()); inN.forEach(x => BUILD.ids.add(x)); BUILD.pos = {}; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
    if ($('#bAddOut')) $('#bAddOut').onclick = () => { BUILD.history.push(snapshotBuild()); outN.forEach(x => BUILD.ids.add(x)); BUILD.pos = {}; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
    if ($('#bAddKids')) $('#bAddKids').onclick = () => { BUILD.history.push(snapshotBuild()); missingKids.forEach(x => BUILD.ids.add(x)); BUILD.pos = {}; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
    $('#bInspect').onclick = () => openElementInspector(id);
    $('#bRemove').onclick = () => { BUILD.history.push(snapshotBuild()); BUILD.ids.delete(id); delete BUILD.pos[id]; BUILD.selected = null; renderList($('#bldSearch').value.toLowerCase()); renderCanvas(); };
  };

  refreshBuilderUI = () => {
    renderList(($('#bldSearch')?.value || '').trim().toLowerCase());
    renderCanvas();
  };
  renderList();
  renderCanvas();

  $('#bldSearch').oninput = e => renderList(e.target.value.trim().toLowerCase());
  $('#bldLibs').onchange = e => { BUILD.includeLibs = e.target.checked; renderList($('#bldSearch').value.trim().toLowerCase()); renderCanvas(); };
  $('#bldList').onclick = e => {
    const b = e.target.closest('[data-bld-toggle]'); if (!b) return;
    const id = b.dataset.bldToggle;
    BUILD.history.push(snapshotBuild());
    if (BUILD.holders.has(id)) {
      BUILD.holders.delete(id);
      if (BUILD.selected === id) BUILD.selected = null;
      BUILD.pos = {};
    } else if (BUILD.ids.has(id)) {
      BUILD.ids.delete(id); delete BUILD.pos[id];
      if (BUILD.selected === id) BUILD.selected = null;
    } else {
      // Smart behavior: if this parent already has chosen children on the canvas, wrap them as an outline!
      if (holderDescendants(id, BUILD.ids).length > 0) {
        BUILD.holders.add(id);
        BUILD.selected = id;
      } else {
        BUILD.ids.add(id);
        BUILD.selected = id;
      }
      BUILD.pos = {};
    }
    renderList($('#bldSearch').value.trim().toLowerCase());
    renderCanvas();
  };
  $('#bldTidy').onclick = () => {
    BUILD.history.push(snapshotBuild());
    BUILD.pos = {};
    renderCanvas();
    const svg = $('#bldCanvas svg');
    if (svg?._viewer) {
      svg._viewer.fitTight();
      requestAnimationFrame(() => svg._viewer?.fitTight());
    }
    toast('Tidied & fitted to viewport');
  };
  $('#bldUndo').onclick = () => {
    const prev = BUILD.history.pop(); if (!prev) return;
    BUILD.ids = new Set(prev.ids); BUILD.holders = new Set(prev.holders); BUILD.pos = prev.pos; BUILD.includeLibs = prev.includeLibs;
    $('#bldLibs').checked = BUILD.includeLibs;
    renderList($('#bldSearch').value.trim().toLowerCase());
    renderCanvas();
  };
  $('#bldClear').onclick = () => { BUILD.history.push(snapshotBuild()); BUILD.ids.clear(); BUILD.holders.clear(); BUILD.pos = {}; BUILD.selected = null; renderList(); renderCanvas(); };
  $('#bldShare').onclick = async () => {
    const code = encodeBuildState();
    const url = `${location.href.split('#')[0]}#/builder?s=${code}`;
    try { await navigator.clipboard.writeText(url); toast('Shareable diagram link copied'); }
    catch (e) { location.hash = `#/builder?s=${code}`; toast('Updated URL bar with shareable link'); }
  };
  $('#bldSaveHtml').onclick = downloadBuilderHTML;
  $('#bldPng').onclick = () => { const svg = $('#bldCanvas svg'); if (svg) exportSVGToPNG(svg, 'custom-diagram'); };
  $('#bldCard .dtools').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'max') { openMax($('#bldCard')); return; }
    const svg = $('#bldCanvas svg'); if (!svg?._viewer) return;
    if (b.dataset.act === 'zin') svg._viewer.zoom(1.25);
    if (b.dataset.act === 'zout') svg._viewer.zoom(1 / 1.25);
    if (b.dataset.act === 'fit') svg._viewer.reset();
  });
}

/* ==========================================================================
   GLOBAL COMMAND-PALETTE SEARCH (/ or Ctrl+K)
   ========================================================================== */
const SEARCH_INDEX = [];
Object.values(EL).filter(e => !e.members).forEach(e => SEARCH_INDEX.push({
  type: tagOf(e), kind: e.kind, title: e.name,
  sub: [e.technicalName, e.ownership?.project, e.tech, e.desc].filter(Boolean).join(' · '),
  run: () => openElementInspector(e.id)
}));
C4_VIEWS.forEach(v => SEARCH_INDEX.push({ type: `Diagram ${LEVEL_META[v.level]?.badge}`, title: v.title, sub: v.summary || '', run: () => navigate(`#/view/${v.id}`) }));
FLOWS.forEach(f => SEARCH_INDEX.push({ type: 'Flow', title: f.title, sub: f.trigger || f.summary || '', run: () => navigate(`#/flow/${f.id}`) }));
IFACES.forEach(i => {
  SEARCH_INDEX.push({ type: `Interface · ${i.kind}`, title: i.name, sub: i.summary || i.protocol || '', run: () => navigate('#/interfaces') });
  (i.operations || []).forEach(op => SEARCH_INDEX.push({ type: i.kind.toUpperCase(), title: op.name, sub: `${i.name} · ${op.summary || ''}`, run: () => navigate('#/interfaces') }));
});
DECISIONS.forEach(d => SEARCH_INDEX.push({ type: d.id, title: d.title, sub: d.status, run: () => navigate('#/decisions') }));
FINDINGS.forEach(f => SEARCH_INDEX.push({ type: `${f.severity} ${f.kind}`, title: f.title, sub: f.summary || '', run: () => navigate('#/findings') }));
GLOSSARY.forEach(g => SEARCH_INDEX.push({ type: 'Glossary', title: g.term, sub: g.definition, run: () => navigate('#/glossary') }));

let cmdIdx = 0, cmdItems = [];
function openSearch() {
  $('#cmdBg').hidden = false;
  $('#cmdInput').value = '';
  renderSearchResults('');
  setTimeout(() => $('#cmdInput').focus(), 10);
}
function closeSearch() { $('#cmdBg').hidden = true; }
function renderSearchResults(q) {
  const term = q.trim().toLowerCase();
  cmdItems = (term ? SEARCH_INDEX.filter(it => `${it.title} ${it.sub} ${it.type}`.toLowerCase().includes(term)) : SEARCH_INDEX).slice(0, 20);
  cmdIdx = 0;
  $('#cmdResults').innerHTML = cmdItems.map((it, i) => `<button class="cmd-item${i === 0 ? ' on' : ''}" data-cmd-i="${i}">
    <span class="badge${it.kind ? ` kind k-${it.kind}` : ' info'}">${esc(it.type)}</span>
    <div class="cm-main"><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></div>
  </button>`).join('') || '<div style="padding:18px;text-align:center;color:var(--muted);font-size:13px">No matching items</div>';
}
$('#cmdInput').addEventListener('input', e => renderSearchResults(e.target.value));
$('#cmdInput').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); cmdIdx = Math.min(cmdIdx + 1, cmdItems.length - 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cmdIdx = Math.max(cmdIdx - 1, 0); }
  else if (e.key === 'Enter' && cmdItems[cmdIdx]) { e.preventDefault(); const fn = cmdItems[cmdIdx].run; closeSearch(); fn(); return; }
  else if (e.key === 'Escape') { closeSearch(); return; }
  $$('.cmd-item', $('#cmdResults')).forEach((el, i) => el.classList.toggle('on', i === cmdIdx));
});
$('#cmdResults').addEventListener('click', e => {
  const b = e.target.closest('[data-cmd-i]'); if (!b) return;
  const fn = cmdItems[Number(b.dataset.cmdI)]?.run;
  closeSearch();
  if (fn) fn();
});
$('#cmdBg').addEventListener('click', e => { if (e.target === $('#cmdBg')) closeSearch(); });

/* ==========================================================================
   THEMES (4 CRISP: 2 LIGHT, 2 DARK), ROUTER & GLOBAL KEYS
   ========================================================================== */
const THEMES = [
  { id: 'studio',    label: 'Light',     dot: '#F6F7FA' },
  { id: 'blueprint', label: 'Blueprint', dot: '#1D6FD6' },
  { id: 'midnight',  label: 'Midnight',  dot: '#0B0F17' },
  { id: 'graphite',  label: 'Graphite',  dot: '#20242B' }
];
function setTheme(id) {
  if (id === 'paper') id = 'blueprint';
  if (!THEMES.some(t => t.id === id)) id = 'midnight';
  if (id === 'studio') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', id);
  try { localStorage.setItem('arc-v2-theme', id); } catch (e) {}
  $$('.theme-chip').forEach(b => b.classList.toggle('on', b.dataset.theme === id));
}
$('#themeStrip').innerHTML = THEMES.map(t => `<button class="theme-chip" data-theme="${t.id}"><i style="background:${t.dot}"></i>${t.label}</button>`).join('');
$('#themeStrip').addEventListener('click', e => { const b = e.target.closest('[data-theme]'); if (b) setTheme(b.dataset.theme); });
setTheme((() => { try { return localStorage.getItem('arc-v2-theme') || 'midnight'; } catch (e) { return 'midnight'; } })());

function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}
function route() {
  const h = location.hash || '#/';
  closeEvidencePopover();
  if (maxState && !h.startsWith('#/view/') && !h.startsWith('#/flow/')) closeMax();
  renderSidebar(h);
  if (h === '#/' || h === '#') renderOverview();
  else if (h.startsWith('#/view/')) renderC4ViewPage(h.slice(7));
  else if (h.startsWith('#/flow/')) renderFlowPage(h.slice(7));
  else if (h.startsWith('#/interfaces')) renderInterfacesPage();
  else if (h.startsWith('#/libraries')) renderLibrariesPage();
  else if (h.startsWith('#/deployment')) renderDeploymentPage();
  else if (h.startsWith('#/decisions')) renderDecisionsPage();
  else if (h.startsWith('#/findings')) renderFindingsPage();
  else if (h.startsWith('#/glossary')) renderGlossaryPage();
  else if (h.startsWith('#/directory')) {
    const m = /project=([^&]+)/.exec(h);
    renderDirectoryPage(m ? decodeURIComponent(m[1]) : '');
  }
  else if (h.startsWith('#/builder')) renderBuilderPage(h);
  else renderOverview();
  if (CURRENT_INSPECTED_EL && document.body.classList.contains('inspector-open')) {
    openElementInspector(CURRENT_INSPECTED_EL);
  }
}

// Global delegated click for element chips anywhere in content
$('#content').addEventListener('click', e => {
  const chip = e.target.closest('[data-inspect-el]');
  if (chip && !e.target.closest('svg')) { openElementInspector(chip.dataset.inspectEl); }
});

$('#searchTrigger').onclick = openSearch;
$('#sbToggle').onclick = () => document.body.classList.toggle('sb-collapsed');
$('#openSbBtn').onclick = () => document.body.classList.remove('sb-collapsed');
$('#mxOpenSb').onclick = () => document.body.classList.remove('sb-collapsed');
$('#mxClose').onclick = closeMax;
$('#mxZin').onclick = () => maxState?.svg._viewer?.zoom(1.25);
$('#mxZout').onclick = () => maxState?.svg._viewer?.zoom(1 / 1.25);
$('#mxFit').onclick = () => maxState?.svg._viewer?.reset();
$('#mxRestart').onclick = () => { if (maxState?.svg.classList.contains('seq')) playerAct(maxState.svg, 'restart'); };
$('#mxStepB').onclick = () => { if (maxState?.svg.classList.contains('seq')) playerAct(maxState.svg, 'stepb'); };
$('#mxPlay').onclick = () => { if (maxState?.svg.classList.contains('seq')) playerAct(maxState.svg, 'play'); };
$('#mxStepF').onclick = () => { if (maxState?.svg.classList.contains('seq')) playerAct(maxState.svg, 'stepf'); };

document.addEventListener('keydown', e => {
  const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
  if (!inInput && e.key === '/') { e.preventDefault(); openSearch(); return; }
  if (!inInput && e.key === '[') { document.body.classList.toggle('sb-collapsed'); return; }
  if (e.key === 'Escape') {
    if (!$('#cmdBg').hidden) closeSearch();
    else if (!$('#srcPop').hidden) closeEvidencePopover();
    else if (maxState) closeMax();
    else closeInspector();
    return;
  }
  if (!inInput) {
    const seq = $('svg.seq');
    if (seq) {
      if (e.key === ' ') { e.preventDefault(); playerAct(seq, 'play'); }
      if (e.key === 'ArrowRight') { e.preventDefault(); playerAct(seq, 'stepf'); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); playerAct(seq, 'stepb'); }
    }
  }
});

// Boot chrome identity
$('#sbTitle').textContent = META.title || 'Architecture';
$('#sbSub').textContent = [META.id, META.version && 'v' + META.version].filter(Boolean).join(' · ');
if (META.status) $('#topStatus').innerHTML = `<i class="dot"></i>${esc(META.status)}`; else $('#topStatus').remove();
if (META.version) $('#topVersion').textContent = 'v' + META.version; else $('#topVersion').remove();
document.title = `${META.title || 'Architecture'} — C4 Document`;

window.addEventListener('hashchange', route);
route();
