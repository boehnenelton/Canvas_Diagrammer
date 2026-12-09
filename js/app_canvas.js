/**
 * Module: js/app_canvas.js
 * Purpose: Layer 3 connector line objects, Layer 4 shapes & anchors (Simple 1-anchor
 *          vs Complex N/W/S/E shown when using Line tools), compact selection toolbar,
 *          in-place selection without mid-pointerdown DOM replacement, and long-press handlers.
 */

(function () {
  'use strict';

  function init(ctx) {
    const store = ctx.store;
    const state = store.state;
    const stage = ctx.stage;
    const objectLayer = ctx.objectLayer;
    const connectorLayer = ctx.connectorLayer;
    const selectionToolbar = ctx.selectionToolbar;
    const trackerX = ctx.trackerX;
    const trackerY = ctx.trackerY;
    const rulers = ctx.rulers;
    const tools = ctx.tools;

    let dragContext = null;
    let panDrag = null;
    let panX = 0;
    let panY = 0;
    let zoom = 1;
    const MIN_ZOOM = 0.25;
    const MAX_ZOOM = 2.5;
    const ZOOM_STEP = 1.25;
    let longPressTimer = null;
    let longPressStart = null;
    let pendingLineSource = null;
    let suppressSelectRerender = false;

    function getCanvasBounds() {
      const vw = stage.clientWidth || 1;
      const vh = stage.clientHeight || 1;
      if (typeof store.getWorldInfo === 'function') {
        const wi = store.getWorldInfo();
        if (wi && wi.canvasMode >= 1 && wi.worldWidth > 0 && wi.worldHeight > 0) {
          return { w: wi.worldWidth, h: wi.worldHeight };
        }
      }
      if (state.canvasMode >= 1 && state.worldWidth > 0 && state.worldHeight > 0) {
        return { w: state.worldWidth, h: state.worldHeight };
      }
      return {
        w: (state.stageWidth && state.stageWidth > 0) ? state.stageWidth : vw,
        h: (state.stageHeight && state.stageHeight > 0) ? state.stageHeight : vh
      };
    }

    function clampPan() {
      const vw = stage.clientWidth || 1;
      const vh = stage.clientHeight || 1;
      const bounds = getCanvasBounds();
      const minPanX = Math.round(vw / 2 - bounds.w * zoom);
      const maxPanX = Math.round(vw / 2);
      const minPanY = Math.round(vh / 2 - bounds.h * zoom);
      const maxPanY = Math.round(vh / 2);
      panX = Math.min(maxPanX, Math.max(minPanX, panX));
      panY = Math.min(maxPanY, Math.max(minPanY, panY));
    }

    function applyPan() {
      clampPan();
      const tf = `translate(${panX}px, ${panY}px) scale(${zoom})`;
      objectLayer.style.transformOrigin = '0 0';
      objectLayer.style.transform = tf;
      if (connectorLayer) {
        connectorLayer.style.transformOrigin = '0 0';
        connectorLayer.style.transform = tf;
      }
      if (rulers && typeof rulers.setPanOffset === 'function') {
        rulers.setPanOffset(panX, panY);
      }
      updateSelectionToolbar();
    }

    function drawArrowHead(c, x1, y1, x2, y2, size) {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      c.fillStyle = '#DE2626';
      c.beginPath();
      c.moveTo(x2, y2);
      c.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
      c.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
      c.closePath();
      c.fill();
    }

    function takeScreenshot() {
      const w = Math.max(1, stage.clientWidth || 800);
      const h = Math.max(1, stage.clientHeight || 600);
      const dpr = Math.min(2, window.devicePixelRatio || 2);
      const out = document.createElement('canvas');
      out.width = Math.floor(w * dpr);
      out.height = Math.floor(h * dpr);
      const c = out.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isDark = state.theme !== 'light';
      c.fillStyle = isDark ? '#111111' : '#FFFFFF';
      c.fillRect(0, 0, w, h);

      // Optional 8-lane / Ry=32 grid
      if (state.showGrid) {
        const lanes = window.BEJSON_CANVAS_CORE ? window.BEJSON_CANVAS_CORE.BEHTML_LANES : 8;
        const ry = window.BEJSON_CANVAS_CORE ? window.BEJSON_CANVAS_CORE.BEHTML_RY : 32;
        const laneW = w / lanes;
        c.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.12)';
        c.lineWidth = 1;
        for (let i = 1; i < lanes; i++) {
          const lx = Math.round(i * laneW + panX) + 0.5;
          if (lx < 0 || lx > w) continue;
          c.beginPath();
          c.moveTo(lx, 0);
          c.lineTo(lx, h);
          c.stroke();
        }
        c.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
        const startRowY = Math.floor(-panY / ry) * ry;
        for (let wy = startRowY; wy <= h - panY; wy += ry) {
          const sy = wy + panY;
          if (sy <= 0 || sy >= h) continue;
          c.beginPath();
          c.moveTo(0, sy + 0.5);
          c.lineTo(w, sy + 0.5);
          c.stroke();
        }
      }

      c.save();
      c.translate(panX, panY);
      c.scale(zoom, zoom);

      // Layer 3: Connector lines
      state.lines.forEach(function (line) {
        const ep = store.resolveLineEndpoints(line);
        c.strokeStyle = '#DE2626';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(ep.srcX, ep.srcY);
        c.lineTo(ep.dstX, ep.dstY);
        c.stroke();
        if (line.flowMode === 'directed' || line.flowMode === 'duplex') {
          drawArrowHead(c, ep.srcX, ep.srcY, ep.dstX, ep.dstY, 10);
        }
        if (line.flowMode === 'duplex') {
          drawArrowHead(c, ep.dstX, ep.dstY, ep.srcX, ep.srcY, 10);
        }
      });

      // Layer 4: Shapes
      const Schemas = window.BEJSON_CANVAS_DIAGRAMMER_SCHEMAS;
      state.shapes.forEach(function (shape) {
        const sw = shape.width || 64;
        const sh = shape.height || 64;
        c.save();
        c.translate(shape.cx, shape.cy);
        c.fillStyle = shape.color || '#D4D4D4';
        c.strokeStyle = '#000000';
        c.lineWidth = 2;

        if (shape.type === 'circle') {
          c.beginPath();
          c.ellipse(0, 0, sw / 2, sh / 2, 0, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        } else if (shape.type === 'diamond') {
          c.save();
          c.rotate(Math.PI / 4);
          c.fillRect(-sw / 2, -sh / 2, sw, sh);
          c.strokeRect(-sw / 2, -sh / 2, sw, sh);
          c.restore();
        } else {
          c.fillRect(-sw / 2, -sh / 2, sw, sh);
          c.strokeRect(-sw / 2, -sh / 2, sw, sh);
        }

        // Wrapped label
        const lines = (Schemas && typeof Schemas.formatShapeLabelLines === 'function')
          ? Schemas.formatShapeLabelLines(shape.label)
          : [String(shape.label || '')];
        c.fillStyle = shape.fontColor || '#000000';
        c.font = '700 11px "Roboto Mono", monospace';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const lineH = 13;
        const startY = -((lines.length - 1) * lineH) / 2;
        lines.forEach(function (ln, idx) {
          c.fillText(ln, 0, startY + idx * lineH);
        });
        c.restore();
      });

      c.restore();

      const dataUrl = out.toDataURL('image/png');
      const safeName = String(state.dbName || 'diagram').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const filename = `${safeName}_screenshot.png`;
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return { dataUrl: dataUrl, filename: filename, width: out.width, height: out.height };
    }

    function setZoomCentered(nextZoom) {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      const cx = (stage.clientWidth || 1) / 2;
      const cy = (stage.clientHeight || 1) / 2;
      const wx = (cx - panX) / zoom;
      const wy = (cy - panY) / zoom;
      zoom = clamped;
      panX = Math.round(cx - wx * zoom);
      panY = Math.round(cy - wy * zoom);
      applyPan();
    }

    function zoomIn() { setZoomCentered(zoom * ZOOM_STEP); }
    function zoomOut() { setZoomCentered(zoom / ZOOM_STEP); }

    function clearLongPress() {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      longPressStart = null;
    }

    function getScreenCoords(e) {
      const rect = stage.getBoundingClientRect();
      return {
        x: Math.round(e.clientX - rect.left),
        y: Math.round(e.clientY - rect.top)
      };
    }

    function getStageCoords(e) {
      const screen = getScreenCoords(e);
      return {
        x: Math.round((screen.x - panX) / zoom),
        y: Math.round((screen.y - panY) / zoom)
      };
    }

    function updateSelectionToolbar() {
      if (!selectionToolbar) return;
      if (state.activeToolId === 'line') {
        selectionToolbar.classList.add('be-hidden');
        return;
      }
      const shape = state.selectedShapeId ? store.getShapeById(state.selectedShapeId) : null;
      const line = !shape && state.selectedLineId ? store.getLineById(state.selectedLineId) : null;
      if (!shape && !line) {
        selectionToolbar.classList.add('be-hidden');
        return;
      }
      const isLine = Boolean(line);
      selectionToolbar.querySelectorAll('[data-sel-action]').forEach(function (btn) {
        const act = btn.dataset.selAction;
        if (act === 'flip-flow') {
          btn.classList.toggle('be-hidden', !isLine);
        } else if (act === 'move' || act === 'lock' || act === 'quick-label' || act === 'connect') {
          btn.classList.toggle('be-hidden', isLine);
        } else {
          btn.classList.remove('be-hidden');
        }
      });
      selectionToolbar.classList.remove('be-hidden');
      if (shape) {
        selectionToolbar.style.left = `${shape.cx * zoom + panX}px`;
        selectionToolbar.style.top = `${Math.max(36, (shape.cy - shape.height / 2) * zoom + panY - 8)}px`;
      } else if (line) {
        selectionToolbar.style.left = `${(line.cx || 0) * zoom + panX}px`;
        selectionToolbar.style.top = `${Math.max(36, (line.cy || 0) * zoom + panY - 24)}px`;
      }
    }

    function syncShapeSelectionClassesInPlace() {
      const shapeEls = objectLayer.querySelectorAll('.be-shape');
      shapeEls.forEach(function (el) {
        const sid = Number(el.dataset.shapeId);
        el.classList.toggle('be-shape--selected', sid === state.selectedShapeId);
      });
      updateSelectionToolbar();
    }

    function bindLineObjectInteractions(targetEl, line) {
      targetEl.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        store.selectLine(line.id);
        clearLongPress();
      });
      targetEl.addEventListener('pointerup', clearLongPress);
      targetEl.addEventListener('click', function (e) {
        e.stopPropagation();
        clearLongPress();
        store.selectLine(line.id);
        updateSelectionToolbar();
      });
    }

    function renderLines() {
      if (!connectorLayer) return;
      const defs = connectorLayer.querySelector('defs');
      connectorLayer.innerHTML = '';
      if (defs) connectorLayer.appendChild(defs);

      state.lines.forEach(function (line) {
        const ep = store.resolveLineEndpoints(line);
        const midX = Math.round((ep.srcX + ep.dstX) / 2);
        const midY = Math.round((ep.srcY + ep.dstY) / 2);
        line.cx = midX;
        line.cy = midY;
        const isSelected = line.id === state.selectedLineId;

        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', 'be-line-object' + (isSelected ? ' be-line-object--selected' : ''));
        g.dataset.lineId = String(line.id);
        g.dataset.entityName = line.entityName || `line_${String(line.id).padStart(3, '0')}`;

        // Wide transparent hit line for reliable touch & click selection
        const hitLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        hitLine.setAttribute('x1', String(ep.srcX));
        hitLine.setAttribute('y1', String(ep.srcY));
        hitLine.setAttribute('x2', String(ep.dstX));
        hitLine.setAttribute('y2', String(ep.dstY));
        hitLine.setAttribute('class', 'be-connector-hit');
        hitLine.dataset.lineId = String(line.id);
        bindLineObjectInteractions(hitLine, line);
        g.appendChild(hitLine);

        // Visible connector line
        const svgLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        svgLine.setAttribute('x1', String(ep.srcX));
        svgLine.setAttribute('y1', String(ep.srcY));
        svgLine.setAttribute('x2', String(ep.dstX));
        svgLine.setAttribute('y2', String(ep.dstY));
        svgLine.setAttribute('class', 'be-connector-line' + (isSelected ? ' be-connector-line--selected' : ''));
        svgLine.dataset.lineId = String(line.id);

        if (line.flowMode === 'directed') {
          svgLine.setAttribute('marker-end', 'url(#cd-arrow-end)');
        } else if (line.flowMode === 'duplex') {
          svgLine.setAttribute('marker-start', 'url(#cd-arrow-start)');
          svgLine.setAttribute('marker-end', 'url(#cd-arrow-end)');
        }
        bindLineObjectInteractions(svgLine, line);
        g.appendChild(svgLine);

        // Midpoint object handle dot so lines are visibly selectable canvas objects
        const midDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        midDot.setAttribute('cx', String(midX));
        midDot.setAttribute('cy', String(midY));
        midDot.setAttribute('r', isSelected ? '6' : '4');
        midDot.setAttribute('class', 'be-line-midpoint' + (isSelected ? ' be-line-midpoint--selected' : ''));
        midDot.dataset.lineId = String(line.id);
        bindLineObjectInteractions(midDot, line);
        g.appendChild(midDot);

        connectorLayer.appendChild(g);
      });
    }

    function renderShapes() {
      objectLayer.innerHTML = '';
      if (state.activeToolId !== 'line') {
        pendingLineSource = null;
      }
      // Show anchor dots ONLY when using the Line tool so anchors never block dragging shapes
      const showLineAnchors = state.activeToolId === 'line';

      state.shapes.forEach(function (shape) {
        const isSelected = shape.id === state.selectedShapeId;
        const el = document.createElement('div');
        el.className = `be-shape be-shape--${shape.type}` + (isSelected ? ' be-shape--selected' : '');
        el.dataset.shapeId = String(shape.id);
        el.dataset.entityName = shape.entityName || `shape_${String(shape.id).padStart(3, '0')}`;
        el.style.width = `${shape.width}px`;
        el.style.height = `${shape.height}px`;
        el.style.left = `${shape.cx - shape.width / 2}px`;
        el.style.top = `${shape.cy - shape.height / 2}px`;
        el.style.backgroundColor = shape.color;
        el.style.color = shape.fontColor;

        const labelEl = document.createElement('span');
        labelEl.className = 'be-shape__label';
        const Schemas = window.BEJSON_CANVAS_DIAGRAMMER_SCHEMAS;
        labelEl.textContent = (Schemas && typeof Schemas.formatShapeLabelLines === 'function')
          ? Schemas.formatShapeLabelLines(shape.label).join('\n')
          : (shape.label || '');
        el.appendChild(labelEl);

        objectLayer.appendChild(el);

        if (showLineAnchors) {
          const anchors = store.getShapeAnchors(shape);
          Object.keys(anchors).forEach(function (anchorKey) {
            const pt = anchors[anchorKey];
            const isSourceAnchor = Boolean(
              pendingLineSource &&
              pendingLineSource.shapeId === shape.id &&
              pendingLineSource.anchor === anchorKey
            );
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'be-anchor-dot' + (isSourceAnchor ? ' be-anchor-dot--active' : '');
            dot.style.left = `${pt.x}px`;
            dot.style.top = `${pt.y}px`;
            dot.title = `${shape.label} [${anchorKey}]`;
            dot.textContent = anchorKey;
            dot.dataset.anchorShapeId = String(shape.id);
            dot.dataset.anchorKey = anchorKey;
            dot.addEventListener('pointerdown', function (e) {
              e.stopPropagation();
              e.preventDefault();
              handleAnchorClick(shape.id, anchorKey);
            });
            objectLayer.appendChild(dot);
          });
        }
      });

      updateSelectionToolbar();
    }

    function handleAnchorClick(shapeId, anchorKey) {
      if (!pendingLineSource) {
        pendingLineSource = { shapeId: shapeId, anchor: anchorKey };
        renderShapes();
        return;
      }
      if (pendingLineSource.shapeId === shapeId && pendingLineSource.anchor === anchorKey) {
        pendingLineSource = null;
        renderShapes();
        return;
      }
      if (pendingLineSource.shapeId === shapeId && state.anchorMode !== 'simple') {
        // Switching to a different anchor on the same source shape updates Anchor 1
        pendingLineSource = { shapeId: shapeId, anchor: anchorKey };
        renderShapes();
        return;
      }
      const flowMode = state.activeOptionByTool.line || 'neutral';
      try {
        store.connectLine({
          srcShapeId: pendingLineSource.shapeId,
          srcAnchor: pendingLineSource.anchor,
          dstShapeId: shapeId,
          dstAnchor: anchorKey,
          flowMode: flowMode
        });
        pendingLineSource = null;
        renderAll();
      } catch (err) {
        pendingLineSource = null;
        renderShapes();
        if (ctx.onError) ctx.onError(err.message || String(err));
      }
    }

    function updateConnectedLineCoords(shapeId) {
      if (!connectorLayer) return;
      state.lines.forEach(function (line) {
        if (line.srcShapeId !== shapeId && line.dstShapeId !== shapeId) return;
        const ep = store.resolveLineEndpoints(line);
        const midX = Math.round((ep.srcX + ep.dstX) / 2);
        const midY = Math.round((ep.srcY + ep.dstY) / 2);
        line.srcX = ep.srcX;
        line.srcY = ep.srcY;
        line.dstX = ep.dstX;
        line.dstY = ep.dstY;
        line.cx = midX;
        line.cy = midY;
        connectorLayer.querySelectorAll(`line[data-line-id="${line.id}"]`).forEach(function (svgLine) {
          svgLine.setAttribute('x1', String(ep.srcX));
          svgLine.setAttribute('y1', String(ep.srcY));
          svgLine.setAttribute('x2', String(ep.dstX));
          svgLine.setAttribute('y2', String(ep.dstY));
        });
        const midDot = connectorLayer.querySelector(`circle.be-line-midpoint[data-line-id="${line.id}"]`);
        if (midDot) {
          midDot.setAttribute('cx', String(midX));
          midDot.setAttribute('cy', String(midY));
        }
      });
    }

    function renderAll() {
      renderLines();
      renderShapes();
    }

    if (selectionToolbar) {
      selectionToolbar.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-sel-action]');
        if (!btn) return;
        const action = btn.dataset.selAction;
        if (state.selectedLineId && !state.selectedShapeId) {
          if (action === 'flip-flow') {
            const line = store.getLineById(state.selectedLineId);
            if (line) {
              const tmpShape = line.srcShapeId;
              const tmpAnchor = line.srcAnchor;
              line.srcShapeId = line.dstShapeId;
              line.srcAnchor = line.dstAnchor;
              line.dstShapeId = tmpShape;
              line.dstAnchor = tmpAnchor;
              renderLines();
              updateSelectionToolbar();
            }
          } else if (action === 'props') {
            if (ctx.onOpenLineDialog) ctx.onOpenLineDialog(state.selectedLineId);
          } else if (action === 'delete') {
            store.deleteLine(state.selectedLineId);
            updateSelectionToolbar();
          }
          return;
        }
        if (!state.selectedShapeId) return;
        if (action === 'move') {
          tools.selectMainTool('select', true);
        } else if (action === 'lock') {
          const shape = store.getShapeById(state.selectedShapeId);
          if (shape) {
            shape.locked = !shape.locked;
            btn.textContent = shape.locked ? 'Unlock' : 'Lock';
            renderShapes();
          }
        } else if (action === 'quick-label') {
          const shape = store.getShapeById(state.selectedShapeId);
          if (shape) {
            const nextLabel = window.prompt('Shape Label:', shape.label || '');
            if (nextLabel !== null) {
              shape.label = nextLabel;
              renderShapes();
            }
          }
        } else if (action === 'paint') {
          tools.selectMainTool('paint', true);
        } else if (action === 'connect') {
          const srcId = state.selectedShapeId;
          tools.selectMainTool('line', true);
          if (state.anchorMode === 'simple' && srcId) {
            pendingLineSource = { shapeId: srcId, anchor: 'C' };
            renderShapes();
          }
        } else if (action === 'props') {
          if (ctx.onOpenShapeProps) ctx.onOpenShapeProps(state.selectedShapeId);
        } else if (action === 'delete') {
          store.deleteShape(state.selectedShapeId);
        }
      });
    }

    stage.addEventListener('pointermove', function (e) {
      const screen = getScreenCoords(e);
      trackerX.style.display = 'block';
      trackerY.style.display = 'block';
      trackerX.style.left = `${screen.x}px`;
      trackerY.style.top = `${screen.y}px`;

      if (panDrag && panDrag.pointerId === e.pointerId) {
        panX = Math.round(panDrag.startPanX + (e.clientX - panDrag.startClientX));
        panY = Math.round(panDrag.startPanY + (e.clientY - panDrag.startClientY));
        applyPan();
        const coordsAfterPan = getStageCoords(e);
        rulers.updateHud(coordsAfterPan.x, coordsAfterPan.y);
        return;
      }

      const coords = getStageCoords(e);

      if (longPressStart && (Math.hypot(coords.x - longPressStart.x, coords.y - longPressStart.y) > 6)) {
        clearLongPress();
      }

      if (dragContext) {
        const targetX = coords.x - dragContext.offsetX;
        const targetY = coords.y - dragContext.offsetY;
        if (!dragContext.hasMoved) {
          const shape = store.getShapeById(dragContext.shapeId);
          if (shape && (targetX !== shape.cx || targetY !== shape.cy)) {
            store.snapshot();
            dragContext.hasMoved = true;
          }
        }
        const moved = store.moveShape(
          dragContext.shapeId,
          targetX,
          targetY,
          true
        );
        const el = objectLayer.querySelector(`[data-shape-id="${moved.id}"]`);
        if (el) {
          el.style.left = `${moved.cx - moved.width / 2}px`;
          el.style.top = `${moved.cy - moved.height / 2}px`;
        }
        if (state.autoAnchor) {
          renderLines();
        } else {
          updateConnectedLineCoords(moved.id);
        }
        updateSelectionToolbar();
      }

      rulers.updateHud(coords.x, coords.y);
    });

    stage.addEventListener('pointerleave', function () {
      clearLongPress();
      if (!dragContext && !panDrag) {
        trackerX.style.display = 'none';
        trackerY.style.display = 'none';
      }
    });

    stage.addEventListener('pointerdown', function (e) {
      if ((e.pointerType === 'mouse' && e.button !== 0) || !state.isInitialized) return;
      if (e.target.closest('.be-selection-toolbar') || e.target.closest('.be-anchor-dot') || e.target.closest('.be-zoom-overlay')) return;

      const coords = getStageCoords(e);

      // Dedicated Pan (Hand) tool mode: pan regardless of hit target
      if (state.activeToolId === 'selector' && state.activeOptionByTool.selector === 'selector-pan') {
        panDrag = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: panX,
          startPanY: panY
        };
        stage.style.cursor = 'grabbing';
        try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        rulers.updateHud(coords.x, coords.y);
        return;
      }

      if (state.activeToolId === 'shape') {
        const shapeType = state.activeOptionByTool.shape || 'square';
        store.addShape({ type: shapeType, cx: coords.x, cy: coords.y });
        tools.selectMainTool('selector', true);
        rulers.updateHud(coords.x, coords.y);
        return;
      }

      const hitEl = e.target.closest('.be-shape');
      if (hitEl) {
        const id = Number(hitEl.dataset.shapeId);
        const shape = store.getShapeById(id);
        if (!shape) return;

        if (state.activeToolId === 'paint') {
          const swatch = state.activeOptionByTool.paint;
          if (swatch) {
            try { store.paintShape(id, swatch); }
            catch (err) { if (ctx.onError) ctx.onError(err.message || String(err)); }
          }
          return;
        }

        if (state.activeToolId === 'line') {
          const anchor = state.anchorMode === 'simple'
            ? 'C'
            : store.resolveClosestAnchor(shape, coords.x, coords.y);
          handleAnchorClick(id, anchor);
          return;
        }

        // Update selection in-place without destroying hitEl mid-pointerdown
        suppressSelectRerender = true;
        try {
          store.selectShape(id);
        } finally {
          suppressSelectRerender = false;
        }
        syncShapeSelectionClassesInPlace();
        renderLines();

        clearLongPress();

        dragContext = {
          shapeId: id,
          offsetX: coords.x - shape.cx,
          offsetY: coords.y - shape.cy,
          hasMoved: false
        };
        try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        rulers.updateHud(coords.x, coords.y);
      } else {
        pendingLineSource = null;
        store.selectShape(null);
        store.selectLine(null);
        panDrag = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: panX,
          startPanY: panY
        };
        stage.style.cursor = 'grabbing';
        try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        rulers.updateHud(coords.x, coords.y);
      }
    });

    function endPan(e) {
      if (panDrag && (!e || panDrag.pointerId === e.pointerId)) {
        const pid = panDrag.pointerId;
        panDrag = null;
        stage.style.cursor = '';
        try {
          if (stage.hasPointerCapture(pid)) {
            stage.releasePointerCapture(pid);
          }
        } catch (_) { /* ignore */ }
      }
    }

    stage.addEventListener('pointerup', function (e) {
      clearLongPress();
      endPan(e);
      if (dragContext) {
        const wasMoved = dragContext.hasMoved;
        dragContext = null;
        try {
          if (stage.hasPointerCapture(e.pointerId)) {
            stage.releasePointerCapture(e.pointerId);
          }
        } catch (_) { /* ignore */ }
        if (wasMoved) {
          renderAll();
        } else {
          syncShapeSelectionClassesInPlace();
        }
      }
    });

    stage.addEventListener('pointercancel', function (e) {
      clearLongPress();
      endPan(e);
      if (dragContext) {
        dragContext = null;
        try {
          if (stage.hasPointerCapture(e.pointerId)) {
            stage.releasePointerCapture(e.pointerId);
          }
        } catch (_) { /* ignore */ }
        renderAll();
      }
    });

    stage.addEventListener('contextmenu', function (e) {
      if (e.target.closest('.be-shape') || e.target.closest('.be-anchor-dot') || e.target.closest('.be-line-object')) {
        e.preventDefault();
      }
    });

    store.subscribe(function (_state, reason) {
      if (reason === 'diagram:new' || reason === 'diagram:import') {
        panX = 0;
        panY = 0;
        zoom = 1;
        applyPan();
      }
      if (suppressSelectRerender && reason === 'shape:select') {
        rulers.updateHud();
        return;
      }
      if (reason !== 'shape:move') {
        renderAll();
      }
      rulers.updateHud();
    });

    return {
      renderShapes: renderAll,
      getPanOffset: function () { return { x: panX, y: panY }; },
      getZoom: function () { return zoom; },
      zoomIn: zoomIn,
      zoomOut: zoomOut,
      applyPan: applyPan,
      clampPan: clampPan,
      takeScreenshot: takeScreenshot,
      resetPan: function () { panX = 0; panY = 0; zoom = 1; applyPan(); },
      renderLines: renderLines
    };
  }

  window.BEAppCanvas = { init: init };
})();
