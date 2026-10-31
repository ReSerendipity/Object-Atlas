import test from 'node:test';
import assert from 'node:assert/strict';
import { buildObjectRecipe, createAtlasBundle, parseAtlasBundle } from '../src/objectRecipe.js';
import { MAX_PARTS, MAX_POSITION } from '../src/limits.js';

const part = (i, center = [0, i - 1, 0], size = [1, 0.7, 1]) => ({
  assetId: 'asset-1', node: `${i}`, name: `部件 ${i + 1}`, center, size, color: '#b8c4cc',
});
const meta = (parts, extra = {}) => ({ id: 'object-demo', fileName: '样机_外壳.glb', files: ['样机_外壳.glb'], ...extra, parts });

test('builds a generic object recipe with one layer per detected part', () => {
  const recipe = buildObjectRecipe(meta([part(0), part(1), part(2)]));
  assert.equal(recipe.kind, 'object');
  assert.equal(recipe.stage, 'none');
  assert.equal(recipe.layers.length, 3);
  assert.equal(recipe.name, '样机 外壳');
  assert.ok(recipe.layers.every(layer => layer.model === 'glb' && layer.asset.id === 'asset-1'));
  assert.deepEqual(recipe.layers[1].position, [0, 0, 0]);
});

test('preserves semantic groups and defaults ungrouped parts', () => {
  const grouped = buildObjectRecipe(meta([{ ...part(0), group: '推进组' }, part(1)]));
  assert.equal(grouped.layers[0].group, '推进组');
  assert.equal(grouped.layers[1].group, '部件');
});

test('uses the supplied file title and keeps layer names distinct', () => {
  const recipe = buildObjectRecipe(meta([{ ...part(0), name: 'body' }, { ...part(1), name: 'body' }], { id: 'robot-1', fileName: 'Robot Arm.glb' }));
  assert.equal(recipe.name, 'Robot Arm');
  assert.notEqual(recipe.layers[0].id, recipe.layers[1].id);
  assert.deepEqual(recipe.layers.map(layer => layer.name), ['body', 'body']);
});

test('moves every part away from the center when exploded', () => {
  const recipe = buildObjectRecipe(meta([part(0), part(1), part(2)]));
  recipe.layers.forEach(layer => {
    const travel = layer.exploded.map((value, axis) => value - layer.position[axis]);
    assert.ok(Math.hypot(...travel) > 0.8, `${layer.id} must separate`);
    assert.ok(layer.exploded.every(value => Number.isFinite(value) && Math.abs(value) <= 12));
  });
  assert.ok(recipe.layers[2].exploded[1] > recipe.layers[0].exploded[1]);
});

test('fans out coincident parts and keeps a non-overlapping kit in the assembled state', () => {
  const recipe = buildObjectRecipe(meta([part(0, [0, 0, 0]), part(1, [0, 0, 0]), part(2, [0, 0, 0])], { id: 'collapse', fileName: 'a.glb' }));
  const targets = recipe.layers.map(layer => layer.exploded.join(','));
  assert.equal(new Set(targets).size, 3);
  assert.equal(new Set(recipe.layers.map(layer => layer.position.join(','))).size, 3, 'kit parts must not stack at 0%');
});

test('rejects empty, excessive, or malformed part collections', () => {
  assert.throws(() => buildObjectRecipe(meta([])), /部件|part/i);
  assert.throws(() => buildObjectRecipe(meta(Array.from({ length: MAX_PARTS + 1 }, (_, i) => part(i)))), new RegExp(`${MAX_PARTS}|部件`, 'i'));
  assert.throws(() => buildObjectRecipe(meta([{ ...part(0), center: [NaN, 0, 0] }])), /center|位置/i);
  assert.throws(() => buildObjectRecipe(meta([{ ...part(0), assetId: 'bad id;' }])), /asset|资产/i);
});

test('supports a 128-component model without collapsing or exceeding safe coordinates', () => {
  const parts = Array.from({ length: MAX_PARTS }, (_, i) => part(i, [0, 0, 0]));
  const recipe = buildObjectRecipe(meta(parts, { id: 'capacity', fileName: 'capacity.glb' }));
  assert.equal(recipe.layers.length, MAX_PARTS);
  assert.equal(new Set(recipe.layers.map(layer => layer.position.join(','))).size, MAX_PARTS, 'kit positions stay distinct');
  for (const layer of recipe.layers) {
    for (const point of [layer.position, layer.exploded]) {
      assert.ok(point.every(value => Number.isFinite(value) && Math.abs(value) <= MAX_POSITION), `${layer.id} outside ${MAX_POSITION}: ${point}`);
    }
  }
});

test('builds a portable scene bundle and restores the exact recipe and asset bytes', () => {
  const recipe = buildObjectRecipe(meta([part(0)]));
  const bytes = new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0, 12, 0, 0, 0]);
  const bundle = createAtlasBundle(recipe, [{ id: 'asset-1', fileName: '样机.glb', mime: 'model/gltf-binary', buffer: bytes }]);
  assert.equal(bundle.format, 'object-atlas');
  assert.equal(bundle.assets[0].data, 'Z2xURgIAAAAMAAAA');
  const restored = parseAtlasBundle(JSON.parse(JSON.stringify(bundle)));
  assert.deepEqual(restored.recipe, recipe);
  assert.deepEqual([...restored.assets[0].buffer], [...bytes]);
});

test('rejects malformed portable bundles before touching the scene', () => {
  const recipe = buildObjectRecipe(meta([part(0)]));
  assert.throws(() => parseAtlasBundle(null), /场景包/);
  assert.throws(() => parseAtlasBundle({ format: 'object-atlas', version: 2, recipe, assets: [] }), /版本/);
  assert.throws(() => parseAtlasBundle({ format: 'object-atlas', version: 1, recipe, assets: [] }), /资产/);
  assert.throws(() => parseAtlasBundle({ format: 'object-atlas', version: 1, recipe, assets: [{ id: 'asset-1', fileName: 'x.glb', mime: 'model/gltf-binary', data: 'not-base64%' }] }), /资产/);
  assert.throws(() => parseAtlasBundle({ format: 'object-atlas', version: 1, recipe, assets: [{ id: 'asset-1', fileName: 'x.glb', mime: 'model/gltf-binary', target: 0, data: 'Z2xURgIAAAAMAAAA' }] }), /尺寸/);
});
