#!/usr/bin/env node
/**
 * Script Name:    diagrammer_cli.js
 * Family:         Canvas_Diagrammer
 * Description:    49-Column Loaded-Chamber CLI tool for Canvas_Diagrammer.
 *                 Persists active_file, selected_shape_id, and selected_line_id
 *                 in .canvas_chamber.json. All BEJSON/MFDB-132 file reads and
 *                 writes execute exclusively via lib_bejson_Canvas_Diagrammer_core
 *                 (which delegates to Core BEJSON, MFDB, and Chunking libraries).
 * Version:        1.0.0
 * Date Created:   2026-11-27
 * Author:         Elton Boehnen · boehnenelton2024@gmail.com · boehnenelton2024.pages.dev · github.com/boehnenelton
 * Format_Creator: Elton Boehnen
 * RELATIONAL_ID:  4d71a9c3-6e28-4f19-83b5-2c90e4a1f76d
 * License:        PolyForm Noncommercial License 1.0.0 (PolyForm-Noncommercial-1.0.0)
 */

'use strict';

const fs = require('fs');
const path = require('path');

const Schemas = require('./lib_bejson_Canvas_Diagrammer_schemas.js');
const Validator = require('./lib_bejson_Canvas_Diagrammer_validator.js');
const DCore = require('./lib_bejson_Canvas_Diagrammer_core.js');

const DIVIDER_49 = '='.repeat(49);
const DIVIDER_DASH_49 = '-'.repeat(49);
const CHAMBER_PATH = path.resolve(__dirname, '../../.canvas_chamber.json');

const EXIT_OK = 0;
const EXIT_OP_ERROR = 1;
const EXIT_SYNTAX_ERROR = 2;

function clamp49(text) {
  const s = String(text || '');
  return s.length <= 49 ? s : s.slice(0, 46) + '...';
}

function loadChamber() {
  if (!fs.existsSync(CHAMBER_PATH)) {
    return { active_file: null, selected_shape_id: null, selected_line_id: null };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CHAMBER_PATH, 'utf8'));
    return {
      active_file: raw.active_file || null,
      selected_shape_id: raw.selected_shape_id !== undefined ? raw.selected_shape_id : null,
      selected_line_id: raw.selected_line_id !== undefined ? raw.selected_line_id : null
    };
  } catch (_) {
    return { active_file: null, selected_shape_id: null, selected_line_id: null };
  }
}

function saveChamber(chamber) {
  const tmp = `${CHAMBER_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(chamber, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, CHAMBER_PATH);
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function parseEndpointSpec(spec) {
  const str = String(spec || '').trim();
  if (str.includes(',')) {
    const parts = str.split(',');
    return { shapeId: null, anchor: null, x: Number(parts[0]), y: Number(parts[1]) };
  }
  if (str.includes(':')) {
    const parts = str.split(':');
    return { shapeId: Number(parts[0]), anchor: parts[1].toUpperCase(), x: 0, y: 0 };
  }
  return { shapeId: Number(str), anchor: null, x: 0, y: 0 };
}

function requireActiveStore(chamber) {
  if (!chamber.active_file) {
    throw new Error('no active file in chamber. run Select-File or New-File first.');
  }
  const store = DCore.createDiagrammerStore();
  DCore.loadDiagramStoreFromFileViaCore(chamber.active_file, store);
  return store;
}

function coerceCustomValue(type, rawVal) {
  if (type === 'number') return Number(rawVal);
  if (type === 'integer') return parseInt(rawVal, 10);
  if (type === 'boolean') return rawVal === 'true' || rawVal === '1';
  return String(rawVal);
}

function printHelp() {
  const lines = [
    DIVIDER_49,
    'CANVAS DIAGRAMMER CLI (49-COL LOADED CHAMBER)',
    DIVIDER_49,
    'CHAMBER & FILES:',
    '  New-File <path> [--name N] [--mode simple|complex]',
    '           [--theme dark|light]',
    '  Select-File <path>',
    '  Import-Chunk <132path> [--out <path>]',
    '  Export-Chunk [--out <132path>]',
    '  Chamber-Status | Clear-Selection',
    '  Canvas-Props [--mode M] [--theme T] [--grid on|off]',
    DIVIDER_DASH_49,
    'SHAPES:',
    '  Select-Shape <id>',
    '  Shape-Add <square|circle|rectangle|diamond>',
    '            [--x X] [--y Y] [--label L] [--color C]',
    '  Shape-Move <x> <y> [--id ID]',
    '  Shape-Resize <w> <h> [--id ID]',
    '  Shape-Paint <hex> [--id ID]',
    '  Shape-Set [--label L] [--context C] [--color H]',
    '  Shape-Add-Field <name> <type> <val> [--id ID]',
    '  Shape-Remove-Field <name> [--id ID]',
    '  Shape-Delete [--id ID]',
    '  Shape-List | Shape-Inspect [--id ID]',
    DIVIDER_DASH_49,
    'LINES (Simple=C | Complex=N,W,S,E):',
    '  Select-Line <id>',
    '  Line-Connect <src> <dst> [--flow neutral|directed|duplex]',
    '  Line-Move <start|end> <id[:N|W|S|E]|x,y> [--id ID]',
    '  Line-Flow <neutral|directed|duplex> [--id ID]',
    '  Line-Delete [--id ID]',
    '  Line-List | Line-Inspect [--id ID]',
    DIVIDER_DASH_49,
    'VALIDATION & HISTORY:',
    '  Validate [--file <path>] | Schema-View',
    '  Undo | Redo | Help',
    DIVIDER_49
  ];
  process.stdout.write(lines.join('\n') + '\n');
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h' || argv[0].toLowerCase() === 'help') {
    printHelp();
    process.exit(EXIT_OK);
  }

  const cmd = argv[0].toLowerCase();
  const { positional, flags } = parseFlags(argv.slice(1));
  const chamber = loadChamber();

  try {
    if (cmd === 'new-file') {
      const target = positional[0];
      if (!target) throw new Error('missing <path> for New-File');
      const resolved = path.resolve(target);
      const autoAnchor = flags['auto-anchor'] === 'on' || flags['auto-anchor'] === 'true';
      const store = DCore.createDiagrammerStore({
        name: flags.name || path.basename(resolved, path.extname(resolved)),
        anchorMode: flags.mode || 'simple',
        autoAnchor: autoAnchor,
        theme: flags.theme || 'dark',
        canvasMode: flags['canvas-mode'] !== undefined ? Number(flags['canvas-mode']) : 1
      });
      store.createNewDiagram({
        name: flags.name || path.basename(resolved, path.extname(resolved)),
        anchorMode: flags.mode || 'simple',
        autoAnchor: autoAnchor,
        theme: flags.theme || 'dark'
      });
      DCore.writeDiagramStoreToFileViaCore(resolved, store);
      chamber.active_file = resolved;
      chamber.selected_shape_id = null;
      chamber.selected_line_id = null;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] CREATED & LOADED: ${path.basename(resolved)}`) + '\n');
      return;
    }

    if (cmd === 'select-file') {
      const target = positional[0];
      if (!target) throw new Error('missing <path> for Select-File');
      const resolved = path.resolve(target);
      const store = DCore.createDiagrammerStore();
      DCore.loadDiagramStoreFromFileViaCore(resolved, store);
      chamber.active_file = resolved;
      chamber.selected_shape_id = null;
      chamber.selected_line_id = null;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] CHAMBER FILE: ${path.basename(resolved)}`) + '\n');
      return;
    }

    if (cmd === 'import-chunk') {
      const src = positional[0];
      if (!src) throw new Error('missing <132path> for Import-Chunk');
      const resolvedSrc = path.resolve(src);
      const outPath = flags.out ? path.resolve(flags.out) : resolvedSrc;
      const store = DCore.createDiagrammerStore();
      DCore.loadDiagramStoreFromFileViaCore(resolvedSrc, store);
      if (outPath !== resolvedSrc) {
        DCore.writeDiagramStoreToFileViaCore(outPath, store);
      }
      chamber.active_file = outPath;
      chamber.selected_shape_id = null;
      chamber.selected_line_id = null;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] IMPORTED 1.32 CHUNK: ${path.basename(outPath)}`) + '\n');
      return;
    }

    if (cmd === 'export-chunk') {
      const store = requireActiveStore(chamber);
      const outPath = flags.out ? path.resolve(flags.out) : chamber.active_file;
      DCore.writeDiagramStoreToFileViaCore(outPath, store);
      process.stdout.write(clamp49(`[✓] EXPORTED 1.32 CHUNK: ${path.basename(outPath)}`) + '\n');
      return;
    }

    if (cmd === 'chamber-status') {
      process.stdout.write(DIVIDER_49 + '\n');
      process.stdout.write(clamp49(`FILE:  ${chamber.active_file ? path.basename(chamber.active_file) : 'NONE'}`) + '\n');
      process.stdout.write(clamp49(`SHAPE: ${chamber.selected_shape_id !== null ? chamber.selected_shape_id : 'NONE'}`) + '\n');
      process.stdout.write(clamp49(`LINE:  ${chamber.selected_line_id !== null ? chamber.selected_line_id : 'NONE'}`) + '\n');
      if (chamber.active_file && fs.existsSync(chamber.active_file)) {
        const store = requireActiveStore(chamber);
        process.stdout.write(clamp49(`MODE:  ${store.state.anchorMode.toUpperCase()} | AUTO: ${store.state.autoAnchor ? 'ON' : 'OFF'} | ${store.state.theme.toUpperCase()}`) + '\n');
        process.stdout.write(clamp49(`COUNT: ${store.state.shapes.length} shapes, ${store.state.lines.length} lines`) + '\n');
      }
      process.stdout.write(DIVIDER_49 + '\n');
      return;
    }

    if (cmd === 'clear-selection') {
      chamber.selected_shape_id = null;
      chamber.selected_line_id = null;
      saveChamber(chamber);
      process.stdout.write('[✓] CHAMBER SELECTION CLEARED\n');
      return;
    }

    if (cmd === 'canvas-props') {
      const store = requireActiveStore(chamber);
      if (flags.name) store.state.dbName = flags.name;
      if (flags.mode) store.setAnchorMode(flags.mode);
      if (flags['auto-anchor'] !== undefined) {
        store.setAutoAnchor(flags['auto-anchor'] === 'on' || flags['auto-anchor'] === 'true');
      }
      if (flags.theme) store.setTheme(flags.theme);
      if (flags.grid) store.state.showGrid = flags.grid === 'on' || flags.grid === 'true';
      if (flags['world-w']) store.state.worldWidth = Number(flags['world-w']);
      if (flags['world-h']) store.state.worldHeight = Number(flags['world-h']);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] PROPS: mode=${store.state.anchorMode} auto=${store.state.autoAnchor ? 'on' : 'off'} theme=${store.state.theme}`) + '\n');
      return;
    }

    if (cmd === 'select-shape') {
      const id = Number(positional[0]);
      const store = requireActiveStore(chamber);
      const s = store.getShapeById(id);
      if (!s) throw new Error(`shape ${id} not found`);
      chamber.selected_shape_id = s.id;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] SELECTED SHAPE #${s.id} (${s.type})`) + '\n');
      return;
    }

    if (cmd === 'shape-add') {
      const type = (positional[0] || 'square').toLowerCase();
      const store = requireActiveStore(chamber);
      const s = store.addShape({
        type: type,
        cx: flags.x !== undefined ? Number(flags.x) : 160,
        cy: flags.y !== undefined ? Number(flags.y) : 160,
        width: flags.w !== undefined ? Number(flags.w) : undefined,
        height: flags.h !== undefined ? Number(flags.h) : undefined,
        label: flags.label,
        context: flags.context,
        color: flags.color
      });
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      chamber.selected_shape_id = s.id;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] ADDED SHAPE #${s.id} ${s.type} @ (${s.cx},${s.cy})`) + '\n');
      return;
    }

    if (cmd === 'shape-move') {
      const x = Number(positional[0]);
      const y = Number(positional[1]);
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      const s = store.moveShape(id, x, y);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] MOVED SHAPE #${s.id} -> (${s.cx},${s.cy})`) + '\n');
      return;
    }

    if (cmd === 'shape-resize') {
      const w = Number(positional[0]);
      const h = Number(positional[1]);
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      const s = store.resizeShape(id, w, h);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] RESIZED SHAPE #${s.id} -> ${s.width}x${s.height}`) + '\n');
      return;
    }

    if (cmd === 'shape-paint') {
      const color = positional[0];
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      const s = store.paintShape(id, color);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] PAINTED SHAPE #${s.id} bg=${s.color} fg=${s.fontColor}`) + '\n');
      return;
    }

    if (cmd === 'shape-set') {
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      const s = store.updateShapeProps(id, {
        label: flags.label,
        context: flags.context,
        color: flags.color
      });
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] UPDATED SHAPE #${s.id} (${s.label})`) + '\n');
      return;
    }

    if (cmd === 'shape-add-field') {
      const [name, type, rawVal] = positional;
      if (!name || !type || rawVal === undefined) {
        throw new Error('usage: Shape-Add-Field <name> <type> <value>');
      }
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      store.addCustomField(id, name, type, coerceCustomValue(type, rawVal));
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] FIELD ADDED ON #${id}: ${name} (${type})`) + '\n');
      return;
    }

    if (cmd === 'shape-remove-field') {
      const name = positional[0];
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      store.removeCustomField(id, name);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] FIELD REMOVED ON #${id}: ${name}`) + '\n');
      return;
    }

    if (cmd === 'shape-delete') {
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      store.deleteShape(id);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      if (chamber.selected_shape_id === id) {
        chamber.selected_shape_id = null;
        saveChamber(chamber);
      }
      process.stdout.write(clamp49(`[✓] DELETED SHAPE #${id}`) + '\n');
      return;
    }

    if (cmd === 'shape-list' || cmd === 'objects-list') {
      const store = requireActiveStore(chamber);
      const total = store.state.shapes.length + store.state.lines.length;
      process.stdout.write(DIVIDER_49 + '\n');
      process.stdout.write(clamp49(`OBJECTS: ${total} (${store.state.shapes.length} shapes, ${store.state.lines.length} lines)`) + '\n');
      for (const s of store.state.shapes) {
        process.stdout.write(clamp49(`SHAPE #${s.id} [${s.type}] "${s.label}" (${s.cx},${s.cy})`) + '\n');
      }
      if (cmd === 'objects-list') {
        for (const l of store.state.lines) {
          process.stdout.write(clamp49(`LINE  #${l.id} [${l.flowMode}] ${l.srcShapeId || 'pt'}:${l.srcAnchor || ''} -> ${l.dstShapeId || 'pt'}:${l.dstAnchor || ''}`) + '\n');
        }
      }
      if (total === 0) process.stdout.write('[*] NO OBJECTS\n');
      process.stdout.write(DIVIDER_49 + '\n');
      return;
    }

    if (cmd === 'shape-inspect') {
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_shape_id;
      if (!id) throw new Error('no shape selected; pass --id or run Select-Shape');
      const s = store.getShapeById(id);
      if (!s) throw new Error(`shape ${id} not found`);
      const anchors = store.getShapeAnchors(s);
      process.stdout.write(DIVIDER_49 + '\n');
      process.stdout.write(clamp49(`SHAPE #${s.id} (${s.type})`) + '\n');
      process.stdout.write(clamp49(`LABEL:   ${s.label}`) + '\n');
      process.stdout.write(clamp49(`CONTEXT: ${s.context}`) + '\n');
      process.stdout.write(clamp49(`POS:     (${s.cx}, ${s.cy}) ${s.width}x${s.height}`) + '\n');
      process.stdout.write(clamp49(`COLOR:   ${s.color} / FONT: ${s.fontColor}`) + '\n');
      process.stdout.write(clamp49(`ANCHORS: ${Object.keys(anchors).join(', ')}`) + '\n');
      process.stdout.write(clamp49(`FIELDS:  ${s.customFields.length}`) + '\n');
      process.stdout.write(DIVIDER_49 + '\n');
      return;
    }

    if (cmd === 'select-line') {
      const id = Number(positional[0]);
      const store = requireActiveStore(chamber);
      const l = store.getLineById(id);
      if (!l) throw new Error(`line ${id} not found`);
      chamber.selected_line_id = l.id;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] SELECTED LINE #${l.id} (${l.flowMode})`) + '\n');
      return;
    }

    if (cmd === 'line-connect') {
      const src = parseEndpointSpec(positional[0]);
      const dst = parseEndpointSpec(positional[1]);
      const store = requireActiveStore(chamber);
      const l = store.connectLine({
        srcShapeId: src.shapeId,
        srcAnchor: src.anchor,
        srcX: src.x,
        srcY: src.y,
        dstShapeId: dst.shapeId,
        dstAnchor: dst.anchor,
        dstX: dst.x,
        dstY: dst.y,
        flowMode: flags.flow || 'neutral'
      });
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      chamber.selected_line_id = l.id;
      saveChamber(chamber);
      process.stdout.write(clamp49(`[✓] CONNECTED LINE #${l.id} (${l.srcShapeId || 'pt'}:${l.srcAnchor || ''} -> ${l.dstShapeId || 'pt'}:${l.dstAnchor || ''})`) + '\n');
      return;
    }

    if (cmd === 'line-move') {
      const side = (positional[0] || '').toLowerCase();
      const target = parseEndpointSpec(positional[1]);
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_line_id;
      if (!id) throw new Error('no line selected; pass --id or run Select-Line');
      const l = store.moveLineEnd(id, side, target);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] MOVED LINE #${l.id} ${side.toUpperCase()}`) + '\n');
      return;
    }

    if (cmd === 'line-flow') {
      const flow = (positional[0] || 'neutral').toLowerCase();
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_line_id;
      if (!id) throw new Error('no line selected; pass --id or run Select-Line');
      const l = store.setLineFlow(id, flow);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      process.stdout.write(clamp49(`[✓] LINE #${l.id} FLOW -> ${l.flowMode.toUpperCase()}`) + '\n');
      return;
    }

    if (cmd === 'line-delete') {
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_line_id;
      if (!id) throw new Error('no line selected; pass --id or run Select-Line');
      store.deleteLine(id);
      DCore.writeDiagramStoreToFileViaCore(chamber.active_file, store);
      if (chamber.selected_line_id === id) {
        chamber.selected_line_id = null;
        saveChamber(chamber);
      }
      process.stdout.write(clamp49(`[✓] DELETED LINE #${id}`) + '\n');
      return;
    }

    if (cmd === 'line-list') {
      const store = requireActiveStore(chamber);
      process.stdout.write(DIVIDER_49 + '\n');
      for (const l of store.state.lines) {
        process.stdout.write(clamp49(`#${l.id} [${l.flowMode}] ${l.srcShapeId || 'pt'}:${l.srcAnchor || ''} -> ${l.dstShapeId || 'pt'}:${l.dstAnchor || ''}`) + '\n');
      }
      if (store.state.lines.length === 0) process.stdout.write('[*] NO LINES\n');
      process.stdout.write(DIVIDER_49 + '\n');
      return;
    }

    if (cmd === 'line-inspect') {
      const store = requireActiveStore(chamber);
      const id = flags.id !== undefined ? Number(flags.id) : chamber.selected_line_id;
      if (!id) throw new Error('no line selected; pass --id or run Select-Line');
      const l = store.getLineById(id);
      if (!l) throw new Error(`line ${id} not found`);
      const ep = store.resolveLineEndpoints(l);
      process.stdout.write(DIVIDER_49 + '\n');
      process.stdout.write(clamp49(`LINE #${l.id} (${l.flowMode})`) + '\n');
      process.stdout.write(clamp49(`SRC: shape=${l.srcShapeId} anchor=${l.srcAnchor} (${ep.srcX},${ep.srcY})`) + '\n');
      process.stdout.write(clamp49(`DST: shape=${l.dstShapeId} anchor=${l.dstAnchor} (${ep.dstX},${ep.dstY})`) + '\n');
      process.stdout.write(DIVIDER_49 + '\n');
      return;
    }

    if (cmd === 'validate') {
      const target = flags.file ? path.resolve(flags.file) : chamber.active_file;
      if (!target) throw new Error('no file to validate');
      const pkg = JSON.parse(fs.readFileSync(target, 'utf8'));
      const res = Validator.validateDiagramPackage(pkg);
      if (!res.valid) {
        process.stderr.write(clamp49(`[X] validation failed: ${res.errors[0]}`) + '\n');
        process.exit(EXIT_OP_ERROR);
      }
      process.stdout.write(clamp49(`[✓] VALID MFDB-132 DIAGRAM: ${path.basename(target)}`) + '\n');
      return;
    }

    if (cmd === 'schema-view') {
      const store = requireActiveStore(chamber);
      process.stdout.write(JSON.stringify(store.exportMfdb132(), null, 2) + '\n');
      return;
    }

    throw new Error(`unknown command: ${argv[0]}`);
  } catch (err) {
    process.stderr.write(clamp49(`[X] ${String(err.message || err).toLowerCase()}`) + '\n');
    process.exit(EXIT_OP_ERROR);
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
