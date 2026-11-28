import {notesInRect} from './score.mjs';

const MIN_ZOOM = .4, MAX_ZOOM = 3.5, DRAG_THRESHOLD = 6;
let suppressUntil = 0;
export const distanceBetween = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
export const midpointBetween = (a, b) => ({clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2});
export const clampCanvasZoom = value => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(value) ? value : 1));
export function pinchZoom(startZoom, startDistance, currentDistance) {
  return clampCanvasZoom(startDistance >= 2 && Number.isFinite(currentDistance)
    ? startZoom * Math.max(0, currentDistance) / startDistance : startZoom);
}
export function shouldSuppressNativeClick(event, deadline, now = Date.now()) {
  return event?.detail > 0 && now < deadline;
}
export const shouldSuppressCanvasClick = event => shouldSuppressNativeClick(event, suppressUntil);
const suppressClicks = () => {suppressUntil = Date.now() + 900;};

/** A second finger taints the whole touch sequence, including the last finger lifted. */
export function createTouchLedger() {
  const points = new Map();
  let wasMultiTouch = false;
  return {
    points,
    get blocked() {return wasMultiTouch;},
    down(event) {
      if (!points.size) wasMultiTouch = false;
      points.set(event.pointerId, {pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY});
      if (points.size >= 2) wasMultiTouch = true;
    },
    move(event) {
      if (points.has(event.pointerId)) points.set(event.pointerId,
        {pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY});
    },
    up(pointerId) {
      const suppressClick = wasMultiTouch;
      points.delete(pointerId);
      return {remaining: points.size, suppressClick};
    },
    clear() {points.clear(); wasMultiTouch = false;},
  };
}

/**
 * Install touch pinch/pan and touch/mouse marquee selection on one editor viewport.
 * setZoom updates the existing DOM synchronously, preserving the provided screen anchor.
 * Returns a cleanup function. onTap/onSelection may synchronously replace this DOM.
 */
export function installCanvasGestures({viewport, page, getScore, getZoom, setZoom,
  isSelectionEnabled, getSelectedIds = () => [], onSelection, onTap}) {
  if (!viewport || !page) return () => {};
  const touches = createTouchLedger();
  let single = null, pinch = null, disposed = false;
  const handlers = [];
  const insidePage = target => !!target && page.contains(target);
  const isControl = target => !!target?.closest?.('button,input,select,textarea,a,[contenteditable="true"],[data-action]');
  const svg = () => page.querySelector('svg');
  const capture = id => {try {viewport.setPointerCapture(id);} catch { /* Synthetic or cancelled pointer. */ }};
  const release = id => {try {if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);} catch { /* Detached viewport. */ }};
  const prevent = event => {if (event.cancelable !== false) event.preventDefault();};

  function point(event) {
    const root = svg();
    if (!root) return null;
    const vb = root.viewBox.baseVal;
    let x, y;
    try {
      const matrix = root.getScreenCTM();
      if (matrix) {
        const p = root.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
        const local = p.matrixTransform(matrix.inverse()); x = local.x; y = local.y;
      }
    } catch { /* Hidden or detached SVG: use its visible rectangle below. */ }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      x = vb.x + (event.clientX - rect.left) * vb.width / rect.width;
      y = vb.y + (event.clientY - rect.top) * vb.height / rect.height;
    }
    return {x: Math.max(vb.x, Math.min(vb.x + vb.width, x)), y: Math.max(vb.y, Math.min(vb.y + vb.height, y))};
  }

  function paintSelection(ids) {
    const wanted = new Set(ids);
    page.querySelectorAll('.score-event').forEach(element => element.classList.toggle('is-selected', wanted.has(element.dataset.eventId)));
  }
  function cancelSingle(restore = true) {
    if (!single) return;
    single.overlay?.remove();
    if (restore && single.selection) paintSelection(single.originalVisualSelection);
    single = null;
  }
  function beginPinch() {
    cancelSingle();
    const pair = [...touches.points.values()].slice(0, 2);
    if (pair.length < 2) {pinch = null; return;}
    pinch = {ids: pair.map(p => p.pointerId), startDistance: distanceBetween(...pair),
      startZoom: getZoom(), lastMidpoint: midpointBetween(...pair)};
    suppressClicks();
  }
  function beginSingle(event, touch) {
    const inPage = insidePage(event.target);
    const selection = inPage && !!isSelectionEnabled();
    single = {pointerId: event.pointerId, touch, target: event.target, inPage, selection,
      startClient: {clientX: event.clientX, clientY: event.clientY},
      lastClient: {clientX: event.clientX, clientY: event.clientY}, start: point(event), end: point(event),
      moved: false, add: !!event.shiftKey, previousIds: [...getSelectedIds()],
      originalVisualSelection: [...page.querySelectorAll('.score-event.is-selected')].map(element => element.dataset.eventId),
    };
  }
  function moveSingle(event, autoscroll = true) {
    if (!single || single.pointerId !== event.pointerId) return;
    single.moved ||= distanceBetween(event, single.startClient) > DRAG_THRESHOLD;
    if (single.moved) {
      if (single.selection) {
        if (autoscroll) {
          const rect = viewport.getBoundingClientRect();
          if (event.clientY > rect.bottom - 20) viewport.scrollTop += 14;
          else if (event.clientY < rect.top + 20) viewport.scrollTop -= 14;
          if (event.clientX > rect.right - 20) viewport.scrollLeft += 14;
          else if (event.clientX < rect.left + 20) viewport.scrollLeft -= 14;
        }
        single.end = point(event);
        if (single.start && single.end) {
          if (!single.overlay) {
            single.overlay = page.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
            for (const [key, value] of Object.entries({class: 'selection-marquee', fill: '#687da0',
              'fill-opacity': '.12', stroke: '#667a9d', 'stroke-width': '1.5', 'stroke-dasharray': '6 4',
              'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none'})) single.overlay.setAttribute(key, value);
            svg().append(single.overlay);
          }
          const bounds = {x1: single.start.x, y1: single.start.y, x2: single.end.x, y2: single.end.y};
          for (const [key, value] of Object.entries({x: Math.min(bounds.x1, bounds.x2), y: Math.min(bounds.y1, bounds.y2),
            width: Math.abs(bounds.x1 - bounds.x2), height: Math.abs(bounds.y1 - bounds.y2)})) single.overlay.setAttribute(key, value);
          paintSelection([...notesInRect(getScore(), bounds), ...(single.add ? single.previousIds : [])]);
        }
      } else if (single.touch) {
        viewport.scrollLeft -= event.clientX - single.lastClient.clientX;
        viewport.scrollTop -= event.clientY - single.lastClient.clientY;
      }
    }
    single.lastClient = {clientX: event.clientX, clientY: event.clientY};
  }

  function down(event) {
    if (disposed || isControl(event.target)) return;
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (!touch) {
      if (event.button !== 0 || single || touches.points.size || !insidePage(event.target) || !isSelectionEnabled()) return;
      beginSingle(event, false); capture(event.pointerId); prevent(event); return;
    }
    touches.down(event); capture(event.pointerId);
    if (touches.points.size >= 2) {
      if (!pinch) beginPinch();
    } else if (!touches.blocked) beginSingle(event, true);
    prevent(event);
  }
  function move(event) {
    if (disposed) return;
    touches.move(event);
    if (touches.points.has(event.pointerId) && touches.points.size >= 2) {
      if (!pinch || pinch.ids.some(id => !touches.points.has(id))) beginPinch();
      const pair = pinch.ids.map(id => touches.points.get(id));
      const midpoint = midpointBetween(...pair);
      setZoom(pinchZoom(pinch.startZoom, pinch.startDistance, distanceBetween(...pair)), midpoint);
      // Scale around the current midpoint, then translate with the midpoint's motion.
      viewport.scrollLeft -= midpoint.clientX - pinch.lastMidpoint.clientX;
      viewport.scrollTop -= midpoint.clientY - pinch.lastMidpoint.clientY;
      pinch.lastMidpoint = midpoint;
      suppressClicks(); prevent(event); return;
    }
    if (touches.blocked && touches.points.has(event.pointerId)) {prevent(event); return;}
    if (single?.pointerId === event.pointerId) {moveSingle(event); prevent(event);}
  }
  function finish(event, cancelled = false) {
    if (disposed) return;
    const isTouch = touches.points.has(event.pointerId);
    if (!isTouch && single?.pointerId !== event.pointerId) return;
    const wasPinch = isTouch && touches.blocked;
    if (!cancelled && single?.pointerId === event.pointerId && !wasPinch) moveSingle(event, false);
    const done = single;
    if (wasPinch || cancelled) cancelSingle();
    else single = null;
    if (isTouch) touches.up(event.pointerId);
    release(event.pointerId); suppressClicks(); prevent(event);
    if (wasPinch || cancelled) {
      if (touches.points.size >= 2) beginPinch();
      else pinch = null;
      return;
    }
    if (!done) return;
    done.overlay?.remove();
    // Clear capture/state before callbacks, because they can replace the editor DOM.
    if (done.selection && done.moved && done.start && done.end) {
      const ids = notesInRect(getScore(), {x1: done.start.x, y1: done.start.y, x2: done.end.x, y2: done.end.y});
      onSelection?.([...new Set([...ids, ...(done.add ? done.previousIds : [])])]);
    } else if (!done.moved && done.inPage) onTap?.({target: done.target, clientX: event.clientX, clientY: event.clientY});
  }
  function wheel(event) {
    if (!event.ctrlKey || isControl(event.target)) return;
    const factor = Math.exp(Math.max(-2, Math.min(2, -event.deltaY * .005)));
    setZoom(clampCanvasZoom(getZoom() * factor), {clientX: event.clientX, clientY: event.clientY});
    suppressClicks(); prevent(event);
  }
  function click(event) {
    if (insidePage(event.target) && !isControl(event.target) && shouldSuppressCanvasClick(event)) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }
  function listen(type, callback, options = {passive: false}) {
    viewport.addEventListener(type, callback, options);
    handlers.push([type, callback, options]);
  }
  listen('pointerdown', down);
  listen('pointermove', move);
  listen('pointerup', event => finish(event));
  listen('pointercancel', event => finish(event, true));
  listen('lostpointercapture', event => finish(event, true));
  listen('wheel', wheel);
  listen('click', click, true);
  return () => {
    if (disposed) return;
    disposed = true;
    if (single || touches.points.size) suppressClicks();
    cancelSingle();
    for (const id of touches.points.keys()) release(id);
    touches.clear(); pinch = null;
    for (const [type, callback, options] of handlers) viewport.removeEventListener(type, callback, options);
  };
}
