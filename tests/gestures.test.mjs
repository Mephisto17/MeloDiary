import test from 'node:test';
import assert from 'node:assert/strict';
import {distanceBetween, midpointBetween, clampCanvasZoom, pinchZoom,
  createTouchLedger, shouldSuppressNativeClick} from '../web/gestures.mjs';

test('pinch distance ratio is translation-independent and clamps to 40–350%', () => {
  const a = {clientX: 20, clientY: 30}, b = {clientX: 80, clientY: 110};
  assert.equal(distanceBetween(a, b), 100);
  assert.deepEqual(midpointBetween(a, b), {clientX: 50, clientY: 70});
  assert.equal(pinchZoom(1.2, 100, 150), 1.8);
  assert.equal(pinchZoom(1, 100, 1), .4);
  assert.equal(pinchZoom(2, 100, 1000), 3.5);
  assert.equal(pinchZoom(1.2, 0, 100), 1.2);
  assert.equal(clampCanvasZoom(NaN), 1);
});

test('secondary non-primary touch joins pinch and both lifted fingers stay tainted', () => {
  const ledger = createTouchLedger();
  ledger.down({pointerId: 1, isPrimary: true, clientX: 10, clientY: 20});
  assert.equal(ledger.blocked, false);
  ledger.down({pointerId: 2, isPrimary: false, clientX: 50, clientY: 20});
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.points.size, 2);
  assert.deepEqual(ledger.up(2), {remaining: 1, suppressClick: true});
  ledger.move({pointerId: 1, clientX: 30, clientY: 20});
  assert.equal(ledger.blocked, true, 'remaining finger must not become a note-entry tap');
  assert.deepEqual(ledger.up(1), {remaining: 0, suppressClick: true});
  ledger.down({pointerId: 3, isPrimary: true, clientX: 10, clientY: 20});
  assert.equal(ledger.blocked, false, 'the next independent single touch may tap normally');
});

test('third finger and cancellation preserve the remaining pinch sequence', () => {
  const ledger = createTouchLedger();
  for (const pointerId of [7, 8, 9]) ledger.down({pointerId, clientX: pointerId * 10, clientY: 0});
  assert.deepEqual(ledger.up(7), {remaining: 2, suppressClick: true});
  assert.deepEqual(ledger.up(9), {remaining: 1, suppressClick: true});
  assert.equal(ledger.blocked, true);
  ledger.clear();
  assert.equal(ledger.points.size, 0);
  assert.equal(ledger.blocked, false);
});

test('ghost native clicks are suppressed while manual/keyboard taps remain usable', () => {
  assert.equal(shouldSuppressNativeClick({detail: 1}, 1900, 1100), true);
  assert.equal(shouldSuppressNativeClick({detail: 1}, 1900, 1900), false);
  assert.equal(shouldSuppressNativeClick({detail: 0}, 1900, 1100), false);
  assert.equal(shouldSuppressNativeClick({target: {}}, 1900, 1100), false);
});
