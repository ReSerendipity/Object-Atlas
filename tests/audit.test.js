import test from 'node:test';
import assert from 'node:assert/strict';
import { auditLayout, measureLayer } from '../src/audit.js';

const part = (id, overrides = {}) => ({
  id, name: id, model: 'slab', color: '#cccccc', description: '测试部件说明文字。', amount: '1 件', taste: '测试',
  position: [0, 0, 0], exploded: [0, 1, 0], scale: [1, 1, 1], rotation: [0, 0, 0], ...overrides,
});
const recipe = layers => ({ id: 'audit-fixture', kind: 'object', stage: 'none', name: '探针夹具', english: 'FIXTURE', subtitle: '副标题', description: '描述', accent: '#c4b998', origin: '测试', tags: ['测试'], layers });

test('measures a part box from its model, scale, rotation and position', () => {
  const box = measureLayer(part('a', { model: 'bowl', position: [2, 0, -1] }));
  assert.ok(box.min.x > 0.4 && box.max.x < 3.6, `bowl centred on x=2: ${box.min.x}..${box.max.x}`);
  assert.equal(Math.round(box.min.y * 100) / 100, 0, 'bowl is foot-anchored');
  assert.equal(measureLayer(part('g', { model: 'glb', asset: { id: 'x', node: '0' } })), null, 'GLB parts are skipped');
});

test('a resting stack raises no warning', () => {
  const audit = auditLayout(recipe([
    part('bowl', { model: 'bowl', position: [0, 0, 0], exploded: [0, 0, 0] }),
    part('plate', { model: 'slab', scale: [1.4, 0.2, 1.4], position: [0, 1.35, 0], exploded: [0, 2.4, 0] }),
  ]));
  assert.deepEqual(audit.warns, [], JSON.stringify(audit.warns));
  assert.equal(audit.checked, 2);
});

test('flags a part that floats with nothing beneath or beside it', () => {
  const audit = auditLayout(recipe([
    part('base', { model: 'slab', position: [0, 0, 0], exploded: [0, 1, 0] }),
    part('drifter', { model: 'sphere', position: [0, 6, 0], exploded: [0, 8, 0] }),
  ]));
  assert.equal(audit.warns.length, 1, JSON.stringify(audit.warns));
  assert.equal(audit.warns[0].code, 'DETACHED');
  assert.match(audit.warns[0].text, /drifter/);
});

test('a part touching another sideways is not detached', () => {
  const audit = auditLayout(recipe([
    part('case', { model: 'cylinder', scale: [1.1, 0.3, 1.1], position: [0, 0.5, 0], exploded: [0, 2, 0] }),
    part('crown', { model: 'cylinder', scale: [0.2, 0.16, 0.2], rotation: [0, 0, Math.PI / 2], position: [0.6, 0.5, 0], exploded: [2, 2, 0] }),
  ]));
  assert.deepEqual(audit.warns, [], JSON.stringify(audit.warns));
});

test('flags exploded targets that still overlap', () => {
  const audit = auditLayout(recipe([
    part('lower', { model: 'cylinder', scale: [0.9, 1.4, 0.9], position: [0, 0.6, 0], exploded: [0, 0.6, 0] }),
    part('upper', { model: 'cylinder', scale: [0.8, 1.5, 0.8], position: [0, 0.6, 0], exploded: [0, 0.9, 0] }),
  ]));
  assert.ok(audit.warns.some(warn => warn.code === 'EXPLODED'), JSON.stringify(audit.warns));
});

test('reports sinking as a review note, not a failure', () => {
  const audit = auditLayout(recipe([
    part('tray', { model: 'cylinder', scale: [2.3, 0.3, 2.3], position: [0, 0.5, 0], exploded: [0, 2, 0] }),
    part('dumpling', { model: 'capsule', scale: [0.5, 0.62, 0.42], rotation: [0, 0, Math.PI / 2], position: [0, 0.52, 0], exploded: [0, 3, 0] }),
  ]));
  assert.equal(audit.warns.length, 0, JSON.stringify(audit.warns));
  assert.ok(audit.notes.some(note => note.code === 'SINK' && /dumpling/.test(note.text)), JSON.stringify(audit.notes));
});

test('nesting a liner inside a shell is a note, never a warning', () => {
  const audit = auditLayout(recipe([
    part('shell', { model: 'cylinder', scale: [0.92, 1.4, 0.92], position: [0, 0.6, 0], exploded: [0, 0.2, 0] }),
    part('liner', { model: 'cylinder', scale: [0.78, 1.5, 0.78], position: [0, 0.62, 0], exploded: [0, 2.2, 0] }),
  ]));
  assert.equal(audit.warns.length, 0, JSON.stringify(audit.warns));
  assert.ok(audit.notes.some(note => note.code === 'NEST'), JSON.stringify(audit.notes));
});

test('counts skipped GLB layers instead of pretending to check them', () => {
  const audit = auditLayout(recipe([
    part('procedural', { model: 'slab' }),
    part('imported', { model: 'glb', asset: { id: 'asset-1', node: '0' } }),
  ]));
  assert.equal(audit.checked, 1);
  assert.equal(audit.skipped, 1);
});
