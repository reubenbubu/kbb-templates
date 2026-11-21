#!/usr/bin/env python3
"""
Build & validate C4 Architecture Document (v2) self-contained offline HTML.

Outputs:
  1. c4-architecture-v2.template.html — reusable template with {{ARC_DATA_JSON}} placeholder
  2. c4-architecture-v2.html          — populated standalone HTML document (or --out path)

Usage:
  python3 build.py
  python3 build.py --data path/to/project.json --out path/to/output.html
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
PLACEHOLDER = "{{ARC_DATA_JSON}}"


def validate_semantics(doc: dict) -> list[str]:
    errs = []
    if not isinstance(doc.get("meta"), dict) or not doc["meta"].get("title"):
        errs.append("meta.title is required")
    model = doc.get("model")
    if not isinstance(model, dict) or not isinstance(model.get("elements"), dict):
        return errs + ["model.elements object is required"]

    els = model["elements"]
    rels = model.get("relationships", [])
    rel_ids = {r["id"] for r in rels if "id" in r}
    sources = doc.get("sources") or {"files": [], "locations": []}
    n_files = len(sources.get("files", []))
    n_locs = len(sources.get("locations", []))

    for i, loc in enumerate(sources.get("locations", [])):
        if not loc or not (0 <= loc[0] < n_files):
            errs.append(f"sources.locations[{i}] references invalid file index {loc}")

    def check_ev(ev, ctx):
        if not isinstance(ev, dict):
            return
        for idx in ev.get("sources", []):
            if not (0 <= idx < n_locs):
                errs.append(f"{ctx}: evidence source index {idx} out of range (0..{n_locs - 1})")

    for eid, e in els.items():
        if "parent" in e:
            if e["parent"] not in els:
                errs.append(f"element '{eid}' references unknown parent '{e['parent']}'")
            else:
                seen, cur = {eid}, e["parent"]
                while cur and cur in els:
                    if cur in seen:
                        errs.append(f"cyclic parent chain involving '{eid}'")
                        break
                    seen.add(cur)
                    cur = els[cur].get("parent")
        check_ev(e.get("evidence"), f"element '{eid}'")

    for i, r in enumerate(rels):
        if r.get("from") not in els:
            errs.append(f"relationship[{i}] unknown from '{r.get('from')}'")
        if r.get("to") not in els:
            errs.append(f"relationship[{i}] unknown to '{r.get('to')}'")
        for d in r.get("derivedFrom", []):
            if d not in rel_ids:
                errs.append(f"relationship[{i}] unknown derivedFrom '{d}'")
        check_ev(r.get("evidence"), f"relationship[{i}]")

    for f in model.get("flows", []):
        pset = set(f.get("participants", []))
        for p in pset:
            if p not in els:
                errs.append(f"flow '{f.get('id')}' unknown participant '{p}'")
        depth = 0
        for st in f.get("steps", []):
            if "frame" in st:
                depth += 1
            elif "end" in st:
                depth -= 1
            elif "from" in st:
                if st["from"] not in pset or st["to"] not in pset:
                    errs.append(f"flow '{f.get('id')}' step uses undeclared participant")
            check_ev(st.get("evidence"), f"flow '{f.get('id')}' step")
        if depth != 0:
            errs.append(f"flow '{f.get('id')}' has unbalanced frame/end markers (depth={depth})")

    for coll, key in [("decisions", "affects"), ("findings", "affects")]:
        for item in model.get(coll, []):
            for a in item.get(key, []):
                if a not in els:
                    errs.append(f"{coll} '{item.get('id')}' affects unknown element '{a}'")
            check_ev(item.get("evidence"), f"{coll} '{item.get('id')}'")

    return errs


def build_template_shell(title: str = "C4 Architecture Document") -> str:
    css = (SRC / "styles.css").read_text(encoding="utf-8")
    layout_js = (SRC / "layout-engine.js").read_text(encoding="utf-8")
    app_js = (SRC / "app.js").read_text(encoding="utf-8")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style id="arc-styles">
{css}
</style>
</head>
<body>
<aside class="sidebar" id="sidebar">
  <div class="sb-head">
    <div class="logo">C4</div>
    <div class="sb-title">
      <b id="sbTitle">Architecture</b>
      <span id="sbSub"></span>
    </div>
    <button class="icon-btn" id="sbToggle" title="Collapse sidebar ([)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 18l-6-6 6-6"/></svg>
    </button>
  </div>
  <div class="sb-search">
    <button class="search-trigger" id="searchTrigger">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <span>Search elements, APIs, ADRs...</span>
      <kbd>/</kbd>
    </button>
  </div>
  <nav class="sb-nav" id="sbNav"></nav>
  <div class="sb-foot">
    <div class="theme-strip" id="themeStrip"></div>
  </div>
</aside>

<div class="main">
  <header class="topbar">
    <button class="icon-btn open-sb" id="openSbBtn" title="Open sidebar ([)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
    </button>
    <div class="crumbs" id="crumbs"></div>
    <div class="top-right">
      <span class="pill" id="topStatus"></span>
      <span class="pill" id="topVersion"></span>
    </div>
  </header>
  <main class="content" id="content"></main>
</div>

<aside class="inspector" id="inspector" aria-label="Element Inspector">
  <div class="insp-head" id="inspHead"></div>
  <div class="insp-actions" id="inspActions"></div>
  <div class="insp-body" id="inspBody"></div>
</aside>

<div class="modal-bg" id="cmdBg" hidden>
  <div class="cmd-box">
    <div class="cmd-input-row">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="cmdInput" placeholder="Search runnables, Bitbucket projects, APIs, topics, libraries, ADRs, risks...">
      <kbd style="font:500 11px var(--mono);color:var(--faint)">ESC</kbd>
    </div>
    <div class="cmd-results" id="cmdResults"></div>
  </div>
</div>

<div class="mx-wrap" id="mxWrap" hidden>
  <div class="mx-bar">
    <button class="icon-btn open-sb" id="mxOpenSb" title="Open sidebar ([)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    <b id="mxTitle"></b>
    <span id="mxSub"></span>
    <div class="dtools" style="margin-left:auto">
      <span id="mxSeqTools" style="display:none;align-items:center;gap:2px">
        <button class="icon-btn" id="mxRestart" title="Reset player"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
        <button class="icon-btn" id="mxStepB" title="Previous step (←)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M19 20L9 12l10-8v16zM5 19V5"/></svg></button>
        <button class="icon-btn" id="mxPlay" data-act="play" title="Play flow (Space)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="6 4 20 12 6 20 6 4"/></svg></button>
        <button class="icon-btn" id="mxStepF" title="Next step (→)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4l10 8-10 8V4zM19 5v14"/></svg></button>
        <span class="pcount" id="mxPCount" data-pcount></span>
        <span class="sep"></span>
      </span>
      <button class="icon-btn" id="mxZout" title="Zoom out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8 11h6"/></svg></button>
      <button class="icon-btn" id="mxFit" title="Reset"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
      <button class="icon-btn" id="mxZin" title="Zoom in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg></button>
      <span class="sep"></span>
      <button class="icon-btn" id="mxClose" title="Exit maximize (Esc)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
    </div>
  </div>
  <div class="mx-canvas" id="mxCanvas"></div>
  <div class="mx-foot" id="mxFoot" hidden></div>
</div>

<div class="src-pop" id="srcPop" hidden>
  <div class="src-pop-head" id="srcPopHead"></div>
  <div class="src-pop-body" id="srcPopBody"></div>
</div>

<div class="tip" id="tip"></div>
<div class="toast" id="toast"></div>

<script type="application/json" id="arc-data">
{PLACEHOLDER}
</script>
<script>
{layout_js}
</script>
<script>
{app_js}
</script>
</body>
</html>
"""


def main():
    ap = argparse.ArgumentParser(description="Build self-contained C4 Architecture Document HTML (v2).")
    ap.add_argument("--data", default=str(ROOT / "sample-data.v2.json"), help="Input Schema v2 JSON file")
    ap.add_argument("--out", default=str(ROOT / "c4-architecture-v2.html"), help="Output populated HTML file")
    args = ap.parse_args()

    # 1. Always emit reusable blank template
    tmpl_shell = build_template_shell()
    tmpl_path = ROOT / "c4-architecture-v2.template.html"
    tmpl_path.write_text(tmpl_shell, encoding="utf-8")

    # 2. Load, semantically validate, and inject JSON safely (escape </ to <\/)
    data_obj = json.loads(Path(args.data).read_text(encoding="utf-8"))
    errs = validate_semantics(data_obj)
    if errs:
        raise SystemExit("Semantic validation failed:\n  - " + "\n  - ".join(errs))

    safe_json = json.dumps(data_obj, indent=2, ensure_ascii=False).replace("</", "<\\/")
    populated = build_template_shell(data_obj["meta"]["title"]).replace(PLACEHOLDER, safe_json, 1)
    out_path = Path(args.out)
    out_path.write_text(populated, encoding="utf-8")

    print(f"Template : {tmpl_path} ({len(tmpl_shell):,} bytes)")
    print(f"Document : {out_path} ({len(populated):,} bytes, 0 CDN deps, semantic validation passed)")


if __name__ == "__main__":
    main()
