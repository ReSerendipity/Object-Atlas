import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PARTS } from '../src/limits.js';
import {
  MODEL_EXTENTS, PALETTE, createDraft, addPart, removePart, movePart, patchPart,
  settleStack, fanExploded, toRecipe, auditDraft, createHistory, verticalSpan,
} from '../src/builder.js';

test('the palette covers every procedural model the validator accepts', async () => {
  const { SUPPORTED_MODELS } = await import('../src/models.js');
  const listed = PALETTE.flatMap(group => group.items.map(item => item.model));
  assert.deepEqual([...listed].sort(), [...SUPPORTED_MODELS].sort(), 'palette and SUPPORTED_MODELS must stay in sync');
  for (const model of listed) assert.ok(MODEL_EXTENTS[model], `${model} needs measured extents`);
});

test('a fresh draft is an empty object exhibit with copy that passes validation once filled', () => {
  const draft = createDraft();
  assert.equal(draft.layers.length, 0);
  assert.equal(draft.kind, 'object');
  assert.equal(draft.thumb, 'auto');
  assert.throws(() => toRecipe(draft), /layers|部件/);
});

test('adding parts stacks them on top of the previous one', () => {
  const draft = createDraft();
  const bowl = addPart(draft, 'bowl');
  assert.deepEqual(bowl.position, [0, 0, 0], 'bowl is foot-anchored');
  const broth = addPart(draft, 'broth');
  assert.ok(Math.abs(broth.position[1] - 1.285) < 1e-6, `broth rests on the bowl rim: ${broth.position[1]}`);
  addPart(draft, 'slab');
  const tops = draft.layers.map(layer => layer.position[1]);
  assert.ok(tops[0] < tops[1] && tops[1] < tops[2], `stack must rise: ${tops.join(',')}`);
  assert.equal(draft.layers[2].id, 'part-03');
});

test('rejects unknown models and the part ceiling', () => {
  const draft = createDraft();
  assert.throws(() => addPart(draft, 'pizza'), /模型库/);
  assert.throws(() => addPart(draft, '__proto__'), /模型库/);
  const full = createDraft();
  for (let index = 0; index < MAX_PARTS; index++) full.layers.push({ id: `p-${index}`, name: '件', model: 'slab', color: '#cccccc', description: '测试部件', amount: '1', taste: 'x', position: [0, index, 0], exploded: [0, index, 0], scale: [1, 1, 1], rotation: [0, 0, 0] });
  assert.throws(() => addPart(full, 'slab'), new RegExp(String(MAX_PARTS)));
});

test('remove and reorder keep the list consistent', () => {
  const draft = createDraft();
  ['slab', 'sphere', 'cone'].forEach(model => addPart(draft, model));
  assert.equal(removePart(draft, 'part-01'), true);
  assert.equal(removePart(draft, 'missing'), false);
  assert.deepEqual(draft.layers.map(layer => layer.model), ['sphere', 'cone']);
  assert.equal(movePart(draft, 'part-03', -1), true);
  assert.deepEqual(draft.layers.map(layer => layer.model), ['cone', 'sphere']);
  assert.equal(movePart(draft, 'part-03', -5), false, 'cannot move past the first row');
});

test('patch clamps numbers and ignores malformed colours or finishes', () => {
  const draft = createDraft();
  const layer = addPart(draft, 'slab');
  patchPart(draft, layer.id, { name: '  底座  ', color: 'red', finish: 'chrome', scale: [9, 0.001, 1], rotation: [99, 0, 0], amount: '' });
  assert.equal(layer.name, '底座');
  assert.equal(layer.color, '#c9cdd2', 'an invalid colour keeps the previous one');
  assert.equal(layer.finish, 'satin', 'an unsupported finish keeps the previous one');
  assert.deepEqual(layer.scale, [3, 0.02, 1]);
  assert.equal(Math.round(layer.rotation[0] * 100) / 100, Math.round(Math.PI * 2 * 100) / 100);
  patchPart(draft, layer.id, { finish: 'metal' });
  assert.equal(layer.finish, 'metal');
  patchPart(draft, layer.id, { finish: null });
  assert.equal(layer.finish, undefined);
});

test('settle removes sinking and keeps the bowl anchored', () => {
  const draft = createDraft();
  addPart(draft, 'bowl');
  addPart(draft, 'cylinder');
  draft.layers[1].position = [0, 0.2, 0];
  settleStack(draft);
  assert.deepEqual(draft.layers[0].position, [0, 0, 0]);
  assert.ok(draft.layers[1].position[1] > 1.2, `broth lifted above the rim: ${draft.layers[1].position[1]}`);
  assert.deepEqual(auditDraft(draft).warns, [], JSON.stringify(auditDraft(draft).warns));
});

test('fan gives every part its own band and spreads identical columns', () => {
  const draft = createDraft();
  ['slab', 'slab', 'slab'].forEach(() => addPart(draft, 'slab'));
  draft.layers.forEach(layer => { layer.position = [0, 0, 0]; });
  fanExploded(draft);
  const heights = draft.layers.map(layer => layer.exploded[1]);
  assert.ok(heights[0] < heights[1] && heights[1] < heights[2], `bands rise: ${heights.join(',')}`);
  const offsets = draft.layers.map(layer => Math.hypot(layer.exploded[0], layer.exploded[2]));
  assert.ok(offsets[1] > offsets[0] && offsets[2] > offsets[1], `same-column twins spread sideways: ${offsets.join(',')}`);
});

test('auditDraft reports an empty draft and an invalid one', () => {
  const empty = createDraft();
  assert.equal(auditDraft(empty).warns[0].code, 'EMPTY');
  const draft = createDraft();
  addPart(draft, 'slab');
  draft.name = '';
  const audit = auditDraft(draft);
  assert.equal(audit.ok, false);
  assert.equal(audit.warns[0].code, 'INVALID');
});

test('history commits, undoes, redoes and truncates the future branch', () => {
  const draft = createDraft();
  const history = createHistory(draft);
  addPart(draft, 'slab');
  history.commit(draft);
  addPart(draft, 'sphere');
  history.commit(draft);
  assert.equal(history.current().layers.length, 2);
  assert.equal(history.undo().layers.length, 1);
  assert.equal(history.undo().layers.length, 0);
  assert.equal(history.canUndo(), false);
  assert.equal(history.redo().layers.length, 1);
  addPart(history.current(), 'cone');
  history.commit(history.current());
  assert.equal(history.canRedo(), false, 'a new edit drops the redo branch');
  assert.equal(history.size(), 3);
});

test('history keeps detached copies so later edits cannot mutate the past', () => {
  const draft = createDraft();
  const history = createHistory(draft);
  addPart(draft, 'slab');
  history.commit(draft);
  addPart(draft, 'sphere');
  history.commit(draft);
  draft.layers[0].position[1] = 42;
  const back = history.undo();
  assert.equal(back.layers.length, 1);
  assert.equal(back.layers[0].position[1], 0.5, 'the committed snapshot is untouched');
});

test('vertical span reports the foot-anchored bowl and the domed cap', () => {
  assert.deepEqual(verticalSpan('bowl', [1, 1, 1]).bottom, 0);
  assert.equal(verticalSpan('bunTop', [1, 1, 1]).top, 0.51);
  assert.equal(verticalSpan('slab', [2, 2, 2]).height, 2);
});
