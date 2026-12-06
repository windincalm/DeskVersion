import test from 'node:test';
import assert from 'node:assert/strict';
import { historyEditKey } from '../src/lib/history.js';

function base(){
  return {
    shape: 'box',
    transform: { pos:[0,0,0], quat:[0,0,0,1], scale:[1,1,1] },
    colors: {},
    extras: [],
    sketch: { segments: [], points: [] },
    projection: 'perspective',
    orthoStyle: 'oblique',
    is2D: false,
    view2D: null,
    cam3: { pos:[1, 2, 3], zoom: 1 },
    cam2: { pos:[0, 0, 4], zoom: 1 }
  };
}

test('orbit and zoom do not change the edit key', () => {
  const a = base();
  const b = base();
  b.cam3 = { pos:[4, 5, 6], zoom: 2 };
  b.cam2 = { pos:[0, 1, 8], zoom: 3 };
  assert.equal(historyEditKey(a), historyEditKey(b));
});

test('a model edit changes the edit key', () => {
  const a = base();
  const b = base();
  b.shape = 'cyl';
  assert.notEqual(historyEditKey(a), historyEditKey(b));
});

test('axonometric is not treated as a camera-only change', () => {
  const a = base();
  a.projection = 'oblique';
  const b = base();
  b.projection = 'oblique';
  b.orthoStyle = 'axonometric';
  assert.notEqual(historyEditKey(a), historyEditKey(b));
});

test('entering a 2D view changes the edit key', () => {
  const a = base();
  const b = base();
  b.is2D = true;
  b.view2D = 'front';
  assert.notEqual(historyEditKey(a), historyEditKey(b));
});
