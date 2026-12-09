/**
 * Module: js/app_main.js
 * Purpose: Application bootstrap, menu bar controller, keyboard shortcuts, and module wiring.
 */

(function () {
  'use strict';

  const store = window.BEJSON_CANVAS_DIAGRAMMER_CORE.createDiagrammerStore({
    name: 'untitled_diagram',
    anchorMode: 'simple',
    theme: 'dark',
    canvasMode: 1
  });
  if (typeof store.setSnapToGrid === 'function') {
    store.setSnapToGrid(true);
  }
  const state = store.state;

  const mainToolsTrack = document.getElementById('be-maintools-track');
  const toolOptionsTrack = document.getElementById('be-tooloptions-track');
  const menuItems = Array.from(document.querySelectorAll('.be-menubar__item'));

  const stage = document.getElementById('be-canvas-stage');
  const objectLayer = document.getElementById('be-object-layer');
  const connectorLayer = document.getElementById('be-connector-layer');
  const selectionToolbar = document.getElementById('be-selection-toolbar');
  const baseGridCanvas = document.getElementById('be-base-grid');
  const rulerXCanvas = document.getElementById('be-ruler-x-canvas');
  const rulerYCanvas = document.getElementById('be-ruler-y-canvas');
  const trackerX = document.getElementById('be-tracker-x');
  const trackerY = document.getElementById('be-tracker-y');
  const coordsHud = document.getElementById('be-coords-hud');

  const viewGridCheck = document.getElementById('be-check-grid');
  const viewSnapCheck = document.getElementById('be-check-snap');
  const viewZoomCheck = document.getElementById('be-check-zoom');
  const viewAutoAnchorCheck = document.getElementById('be-check-auto-anchor');
  const viewObjectsCheck = document.getElementById('be-check-objects');
  const viewSchemaCheck = document.getElementById('be-check-schema');
  const zoomOverlay = document.getElementById('be-zoom-overlay');
  const zoomInBtn = document.getElementById('be-zoom-in-btn');
  const zoomOutBtn = document.getElementById('be-zoom-out-btn');
  let showZoomControls = false;

  let canvas = null;

  const tools = window.BEAppTools.init({
    store: store,
    mainToolsTrack: mainToolsTrack,
    toolOptionsTrack: toolOptionsTrack,
    stage: stage,
    onToolChanged: function () {
      if (canvas) canvas.renderShapes();
    }
  });

  const rulers = window.BEAppRulers.init({
    store: store,
    stage: stage,
    baseGridCanvas: baseGridCanvas,
    rulerXCanvas: rulerXCanvas,
    rulerYCanvas: rulerYCanvas,
    coordsHud: coordsHud
  });

  function syncMenuChecks(panelState) {
    if (viewGridCheck) viewGridCheck.textContent = state.showGrid ? 'ON' : '';
    if (viewSnapCheck) viewSnapCheck.textContent = state.snapToGrid ? 'ON' : '';
    if (viewZoomCheck) viewZoomCheck.textContent = showZoomControls ? 'ON' : '';
    if (zoomOverlay) zoomOverlay.classList.toggle('be-hidden', !showZoomControls);
    if (viewAutoAnchorCheck) {
      viewAutoAnchorCheck.textContent = (state.anchorMode === 'complex' && state.autoAnchor) ? 'ON' : '';
    }
    if (viewObjectsCheck) viewObjectsCheck.textContent = panelState.showObjects ? 'ON' : '';
    if (viewSchemaCheck) viewSchemaCheck.textContent = panelState.showSchema ? 'ON' : '';
  }

  const panels = window.BEAppPanels.init({
    store: store,
    stage: stage,
    onPanelsChanged: syncMenuChecks
  });

  canvas = window.BEAppCanvas.init({
    store: store,
    stage: stage,
    objectLayer: objectLayer,
    connectorLayer: connectorLayer,
    selectionToolbar: selectionToolbar,
    trackerX: trackerX,
    trackerY: trackerY,
    rulers: rulers,
    tools: tools,
    onOpenShapeProps: panels.openShapeProps,
    onOpenLineDialog: panels.openLineDialog,
    onError: panels.showStatusError
  });

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (canvas && typeof canvas.zoomIn === 'function') canvas.zoomIn();
    });
  }
  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (canvas && typeof canvas.zoomOut === 'function') canvas.zoomOut();
    });
  }

  function closeAllMenus() {
    menuItems.forEach(function (item) {
      item.classList.remove('be-menubar__item--open');
      const trigger = item.querySelector('.be-menubar__trigger');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
  }

  function openMenu(targetItem) {
    closeAllMenus();
    targetItem.classList.add('be-menubar__item--open');
    const trigger = targetItem.querySelector('.be-menubar__trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
  }

  menuItems.forEach(function (item) {
    const trigger = item.querySelector('.be-menubar__trigger');
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      if (item.classList.contains('be-menubar__item--open')) closeAllMenus();
      else openMenu(item);
    });
  });

  document.addEventListener('click', function (e) {
    const selectToolBtn = e.target.closest('[data-select-tool]');
    if (selectToolBtn) {
      tools.selectMainTool(selectToolBtn.dataset.selectTool, true);
      closeAllMenus();
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === 'file:new') panels.openStartupGate(state.isInitialized);
      else if (action === 'file:open') panels.triggerImportFileDialog();
      else if (action === 'file:save') panels.exportMfdb132File();
      else if (action === 'edit:undo') store.undo();
      else if (action === 'edit:redo') store.redo();
      else if (action === 'edit:properties') panels.openCanvasProps();
      else if (action === 'edit:delete') store.deleteSelected();
      else if (action === 'view:grid') {
        store.setShowGrid(!state.showGrid);
        rulers.drawRulersAndGrid();
        syncMenuChecks(panels.panelState);
      } else if (action === 'view:snap') {
        store.setSnapToGrid(!state.snapToGrid);
        syncMenuChecks(panels.panelState);
      } else if (action === 'view:zoom') {
        showZoomControls = !showZoomControls;
        syncMenuChecks(panels.panelState);
      } else if (action === 'view:auto-anchor') {
        if (state.anchorMode === 'complex') {
          store.setAutoAnchor(!state.autoAnchor);
          syncMenuChecks(panels.panelState);
        }
      } else if (action === 'view:objects') panels.toggleObjectsPanel();
      else if (action === 'view:schema') panels.toggleSchemaPanel();
      else if (action === 'view:screenshot') {
        if (canvas && typeof canvas.takeScreenshot === 'function') {
          canvas.takeScreenshot();
        }
      }
      closeAllMenus();
      return;
    }

    if (!e.target.closest('.be-menubar')) closeAllMenus();
  });

  document.addEventListener('keydown', function (e) {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.key === 'Escape') {
      closeAllMenus();
      if (!isTyping) {
        store.selectShape(null);
        store.selectLine(null);
        rulers.updateHud();
      }
      return;
    }

    if (isTyping || !state.isInitialized) return;
    if (e.key === 'Delete' || e.key === 'Backspace') store.deleteSelected();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
    }
  });

  store.subscribe(function (_s, reason) {
    if (reason === 'diagram:import' || reason === 'view:grid') {
      rulers.drawRulersAndGrid();
      syncMenuChecks(panels.panelState);
    }
    if (reason === 'view:snap') syncMenuChecks(panels.panelState);
  });

  window.addEventListener('resize', function () {
    if (canvas && typeof canvas.applyPan === 'function') canvas.applyPan();
    rulers.drawRulersAndGrid();
    rulers.updateHud();
  });

  tools.renderMainTools();
  tools.renderToolOptions();
  tools.updateStageCursor();
  rulers.drawRulersAndGrid();
  canvas.renderShapes();
  rulers.updateHud();
  syncMenuChecks(panels.panelState);
  panels.openStartupGate(false);

  window.BEHTML_DIAGRAMMER_APP = {
    store: store,
    tools: tools,
    rulers: rulers,
    canvas: canvas,
    panels: panels
  };
})();
