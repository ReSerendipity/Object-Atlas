import test from 'node:test';
import assert from 'node:assert/strict';
import { packLayout } from '../src/packedLayout.js';

const parts = (count, size = [1, 0.7, 1]) => Array.from({ length: count }, (_, i) => ({ id: `p-${i}`, size }));

test('returns one cell per part and keeps them inside the reported bounds', () => {
  const layout = packLayout(parts(9));
  assert.equal(layout.cells.length, 9);
  assert.ok(layout.cells.every(cell => cell && Number.isFinite(cell.x) && Number.isFinite(cell.y)));
  for (const cell of layout.cells) {
    assert.ok(cell.x - cell.width / 2 >= -layout.width / 2 - 1e-9);
    assert.ok(cell.x + cell.width / 2 <= layout.width / 2 + 1e-9);
    assert.ok(cell.y - cell.height / 2 >= -layout.height / 2 - 1e-9);
    assert.ok(cell.y + cell.height / 2 <= layout.height / 2 + 1e-9);
  }
});

test('never overlaps two cells', () => {
  const layout = packLayout(parts(17, [0.4, 1.2, 0.4]));
  for (let i = 0; i < layout.cells.length; i++) {
    const a = layout.cells[i];
    for (let j = i + 1; j < layout.cells.length; j++) {
      const b = layout.cells[j];
      const overlapX = Math.min(a.x + a.width / 2, b.x + b.width / 2) - Math.max(a.x - a.width / 2, b.x - b.width / 2);
      const overlapY = Math.min(a.y + a.height / 2, b.y + b.height / 2) - Math.max(a.y - a.height / 2, b.y - b.height / 2);
      assert.ok(overlapX <= 1e-9 || overlapY <= 1e-9, `cells ${i} and ${j} overlap`);
    }
  }
});

test('is deterministic for the same input', () => {
  const a = packLayout(parts(12));
  const b = packLayout(parts(12));
  assert.deepEqual(a.cells, b.cells);
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
});

test('narrower aspect packs taller and no wider than a wide aspect', () => {
  const narrow = packLayout(parts(20), { aspect: 0.5 });
  const wide = packLayout(parts(20), { aspect: 1.5 });
  assert.ok(narrow.width <= wide.width + 1e-9, `narrow ${narrow.width} > wide ${wide.width}`);
  assert.ok(narrow.height >= wide.height - 1e-9, `narrow ${narrow.height} < wide ${wide.height}`);
});

test('handles the 128-part ceiling without duplicate cells', () => {
  const layout = packLayout(parts(128));
  assert.equal(layout.cells.length, 128);
  assert.equal(new Set(layout.cells.map(cell => `${cell.x.toFixed(3)},${cell.y.toFixed(3)}`)).size, 128);
  assert.ok(layout.width <= 60 && layout.height <= 60, `layout ${layout.width}×${layout.height} exceeds the app clamp`);
});
