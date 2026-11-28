/**
 * Module: js/app_canvas.js
 * Purpose: Layer 3 connector lines, Layer 4 shapes & anchors (Simple 1-anchor vs
 *          Complex N/W/S/E), compact selection toolbar, and long-press handlers.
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
    let longPressTimer = null;
    let longPressStart = null;
    let pendingLineSource = null;

    function clearLongPress() {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      longPressStart = null;
    }

    function getStageCoords(e) {
      const rect = stage.getBoundingClientRect();
      return {
        x: Math.round(e.clientX - rect.left),
        y: Math.round(e.clientY - rect.top)
      };
    }

    function updateSelectionToolbar() {
      if (!selectionToolbar) return;
      const shape = state.selectedShapeId ? store.getShapeById(state.selectedShapeId) : null;
      if (!shape) {
        selectionToolbar.classList.add('be-hidden');
        return;
      }
      selectionToolbar.classList.remove('be-hidden');
      selectionToolbar.style.left = `${shape.cx}px`;
      selectionToolbar.style.top = `${Math.max(36, shape.cy - shape.height / 2 - 8)}px`;
    }

    function renderLines() {
      if (!connectorLayer) return;
      const defs = connectorLayer.querySelector('defs');
      connectorLayer.innerHTML = '';
      if (defs) connectorLayer.appendChild(defs);

      state.lines.forEach(function (line) {
        const ep = store.resolveLineEndpoints(line);
        const svgLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        svgLine.setAttribute('x1', String(ep.srcX));
        svgLine.setAttribute('y1', String(ep.srcY));
        svgLine.setAttribute('x2', String(ep.dstX));
        svgLine.setAttribute('y2', String(ep.dstY));
        svgLine.setAttribute('class', 'be-connector-line' + (line.id === state.selectedLineId ? ' be-connector-line--selected' : ''));
        svgLine.dataset.lineId = String(line.id);

        if (line.flowMode === 'directed') {
          svgLine.setAttribute('marker-end', 'url(#cd-arrow-end)');
        } else if (line.flowMode === 'duplex') {
          svgLine.setAttribute('marker-start', 'url(#cd-arrow-start)');
          svgLine.setAttribute('marker-end', 'url(#cd-arrow-end)');
        }

        svgLine.addEventListener('pointerdown', function (e) {
          e.stopPropagation();
          store.selectLine(line.id);
          clearLongPress();
          longPressTimer = setTimeout(function () {
            if (ctx.onOpenLineDialog) ctx.onOpenLineDialog(line.id);
          }, 450);
        });
        svgLine.addEventListener('pointerup', clearLongPress);
        svgLine.addEventListener('click', function (e) {
          e.stopPropagation();
          store.selectLine(line.id);
          if (ctx.onOpenLineDialog) ctx.onOpenLineDialog(line.id);
        });

        connectorLayer.appendChild(svgLine);
      });
    }

    function renderShapes() {
      objectLayer.innerHTML = '';
      const showAllAnchors = state.activeToolId === 'line';

      state.shapes.forEach(function (shape) {
        const isSelected = shape.id === state.selectedShapeId;
        const el = document.createElement('div');
        el.className = `be-shape be-shape--${shape.type}` + (isSelected ? ' be-shape--selected' : '');
        el.dataset.shapeId = String(shape.id);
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

        if (isSelected || showAllAnchors) {
          const anchors = store.getShapeAnchors(shape);
          Object.keys(anchors).forEach(function (anchorKey) {
            const pt = anchors[anchorKey];
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'be-anchor-dot' +
              (pendingLineSource && pendingLineSource.shapeId === shape.id && pendingLineSource.anchor === anchorKey ? ' be-anchor-dot--active' : '');
            dot.style.left = `${pt.x}px`;
            dot.style.top = `${pt.y}px`;
            dot.title = `${shape.label} [${anchorKey}]`;
            dot.textContent = anchorKey;
            dot.dataset.anchorShapeId = String(shape.id);
            dot.dataset.anchorKey = anchorKey;
            dot.addEventListener('pointerdown', function (e) {
              e.stopPropagation();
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
      const flowMode = state.activeOptionByTool.line || 'neutral';
      store.connectLine({
        srcShapeId: pendingLineSource.shapeId,
        srcAnchor: pendingLineSource.anchor,
        dstShapeId: shapeId,
        dstAnchor: anchorKey,
        flowMode: flowMode
      });
      pendingLineSource = null;
      tools.selectMainTool('selector', true);
    }

    function renderAll() {
      renderLines();
      renderShapes();
    }

    if (selectionToolbar) {
      selectionToolbar.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-sel-action]');
        if (!btn || !state.selectedShapeId) return;
        const action = btn.dataset.selAction;
        if (action === 'paint') {
          tools.selectMainTool('paint', true);
        } else if (action === 'connect') {
          tools.selectMainTool('line', true);
        } else if (action === 'props') {
          if (ctx.onOpenShapeProps) ctx.onOpenShapeProps(state.selectedShapeId);
        } else if (action === 'delete') {
          store.deleteShape(state.selectedShapeId);
        }
      });
    }

    stage.addEventListener('pointermove', function (e) {
      const coords = getStageCoords(e);
      trackerX.style.display = 'block';
      trackerY.style.display = 'block';
      trackerX.style.left = `${coords.x}px`;
      trackerY.style.top = `${coords.y}px`;

      if (longPressStart && (Math.hypot(coords.x - longPressStart.x, coords.y - longPressStart.y) > 6)) {
        clearLongPress();
      }

      if (dragContext) {
        const moved = store.moveShape(
          dragContext.shapeId,
          coords.x - dragContext.offsetX,
          coords.y - dragContext.offsetY,
          true
        );
        const el = objectLayer.querySelector(`[data-shape-id="${moved.id}"]`);
        if (el) {
          el.style.left = `${moved.cx - moved.width / 2}px`;
          el.style.top = `${moved.cy - moved.height / 2}px`;
        }
        renderLines();
        updateSelectionToolbar();
      }

      rulers.updateHud(coords.x, coords.y);
    });

    stage.addEventListener('pointerleave', function () {
      clearLongPress();
      if (!dragContext) {
        trackerX.style.display = 'none';
        trackerY.style.display = 'none';
      }
    });

    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !state.isInitialized) return;
      if (e.target.closest('.be-selection-toolbar') || e.target.closest('.be-anchor-dot')) return;

      const coords = getStageCoords(e);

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
          if (swatch) store.paintShape(id, swatch);
          return;
        }

        if (state.activeToolId === 'line') {
          const anchor = state.anchorMode === 'simple'
            ? 'C'
            : store.resolveClosestAnchor(shape, coords.x, coords.y);
          handleAnchorClick(id, anchor);
          return;
        }

        store.selectShape(id);
        store.snapshot();
        longPressStart = { x: coords.x, y: coords.y };
        clearLongPress();
        longPressStart = { x: coords.x, y: coords.y };
        longPressTimer = setTimeout(function () {
          dragContext = null;
          if (ctx.onOpenShapeProps) ctx.onOpenShapeProps(id);
        }, 450);

        dragContext = {
          shapeId: id,
          offsetX: coords.x - shape.cx,
          offsetY: coords.y - shape.cy
        };
        stage.setPointerCapture(e.pointerId);
        rulers.updateHud(coords.x, coords.y);
      } else {
        pendingLineSource = null;
        store.selectShape(null);
        store.selectLine(null);
        rulers.updateHud(coords.x, coords.y);
      }
    });

    stage.addEventListener('pointerup', function (e) {
      clearLongPress();
      if (dragContext) {
        dragContext = null;
        if (stage.hasPointerCapture(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
        renderShapes();
      }
    });

    store.subscribe(function (_state, reason) {
      if (reason !== 'shape:move') {
        renderAll();
      }
      rulers.updateHud();
    });

    return {
      renderShapes: renderAll,
      renderLines: renderLines
    };
  }

  window.BEAppCanvas = { init: init };
})();
