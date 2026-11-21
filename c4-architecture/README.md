# C4 Architecture Document (v2) — Schema & Self-Contained Viewer

A single-file, 100% offline HTML architecture viewer and JSON Schema (Draft 2020-12) designed for multi-repo production estates (e.g., ~70 deployable runnables across ~30 Bitbucket projects rolling up into ~5 domains).

## Files

| File | Purpose |
| :--- | :--- |
| `architecture-document.v2.schema.json` | Machine-validatable Draft 2020-12 JSON Schema (`meta` + `sources` + `model` + `views` + optional `pages`) |
| `sample-data.v2.json` | Sample dataset ("Atlas Platform") exercising every C4 level, shared libraries, boundary L3, flows, ADRs, findings, deployment, and source evidence |
| `c4-architecture-v2.template.html` | Reusable standalone HTML template containing a single `{{ARC_DATA_JSON}}` slot inside `<script type="application/json" id="arc-data">` |
| `c4-architecture-v2.html` | Populated standalone offline HTML demo (open directly in any browser) |
| `build.py` | Semantic validator + bundler (`python3 build.py --data my-project.json --out my-project.html`) |
| `src/styles.css` | 4 offline themes (`Light`, `Blueprint`, `Midnight`, `Graphite`), diagram-first layout, unified tree sidebar, Inspector drawer, maximize mode, print styles |
| `src/layout-engine.js` | Deterministic orthogonal C4 auto-layout engine with widescreen scoring + 4-stage guarded post-finishing polish (`polishFinalLayout`) |
| `src/app.js` | Graph projection (`2 boxes → 1 line → 1 description`), unified hierarchy tree, Element & Edge Inspector, Sequence Player, Global Search (`/`), Diagram Builder with mirror-aligned multi-outlines, and universal right-click Evidence Popover |

## Generating an HTML Document from Your Pipeline

```bash
python3 build.py --data path/to/your-project.json --out path/to/your-project.html
```

Or inject directly into `c4-architecture-v2.template.html` by replacing `{{ARC_DATA_JSON}}` with your JSON string (escaping `</` as `<\/` so script tags are never broken).
