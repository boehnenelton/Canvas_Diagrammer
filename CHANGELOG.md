# Canvas_Diagrammer Changelog

All notable changes to the Canvas_Diagrammer project will be documented in this file.

The format is based on Keep a Changelog, and this project adheres to PolyForm Noncommercial License 1.0.0.

## [1.0.0-PKG103] - 2026-11-28
- Cleaned repository of legacy framework artifacts, obsolete tests, and scratch files.
- Resized all UI screenshot assets in `images/` to the 420p aspect-ratio standard.
- Authored comprehensive, zero-filler `README.md` passing hostile audit verification.
- Bumped `Package_Version` to 103 in `bejson_project.json` with minting of new `Versioned_UUID`.
- Initialized dedicated standalone git repository for `Canvas_Diagrammer`.

## [1.0.0-PKG102] - 2026-11-28
- Built `lib/Canvas_Diagrammer/` extension family (`schemas`, `validator`, `core`, `diagrammer_cli.js`) on top of immutable `lib/core/` and `lib/lib_bejson_canvas_core.js`.
- Enforced immutable diagram anchor mode at creation: Simple (`1` center anchor `C`) or Complex (`4` addressed anchors `N`, `W`, `S`, `E`), theme-aware gray/`#DE2626` paint with automatic font inversion, and `neutral`/`directed`/`duplex` connector lines.
- Wired Vanilla JS UI (`index.html`, `css/behtml_panels.css`, `js/app_tools.js`, `js/app_canvas.js`, `js/app_panels.js`, `js/app_main.js`) with Layers 0–6, Selection Toolbar, Canvas Properties dialog, Line dialog, and Layer 6 Shape Properties panel.
- Built loaded-chamber Node.js CLI `diagrammer_cli.js` with full command suite (`chamber`, `create-diagram`, `select-file`, `add-shape`, `select-shape`, `move-shape`, `delete-shape`, `list-shapes`, `connect-line`, `select-line`, `set-line-flow`, `delete-line`, `list-lines`, `auto-reanchor`, `set-shape-prop`, `get-shape-prop`, `paint-shape`, `export-chunk`, `validate`).
- Added `tests/test_canvas_diagrammer.js` and verified Core + Diagrammer test suites.
