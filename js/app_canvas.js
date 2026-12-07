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

    function applyPan() {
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
      resetPan: function () { panX = 0; panY = 0; zoom = 1; applyPan(); },
      renderLines: renderLines
    };
  }

  window.BEAppCanvas = { init: init };
})();
