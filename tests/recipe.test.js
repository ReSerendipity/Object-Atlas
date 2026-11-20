import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { MAX_PARTS, MAX_POSITION } from '../src/limits.js';

const source = new URL('../src/recipe.js', import.meta.url);
test('recipe engine is available', () => assert.ok(existsSync(source), 'recipe engine has not been implemented'));
if (existsSync(source)) {
  const { validateRecipe, getLayerPosition, createExplosionContext, createRecipeState } = await import(source);
  const fixture = () => ({ id: 'demo', name: '演示食物', english: 'DEMO', subtitle: '试验', description: '可替换组合', accent: '#ee8844', origin: '厨房', tags: ['柔软'], layers: [{ id: 'one', name: '面包', model: 'bunTop', color: '#f2a140', description: '烤面包', amount: '1 片', taste: '松软', position: [0, 1, 0], exploded: [0, 5, 0], scale: [1, 1, 1], rotation: [0, 0, 0] }] });
  test('accepts a new food without a fixed recipe ID', () => assert.equal(validateRecipe(fixture()).id, 'demo'));
  test('rejects unknown model before rendering', () => { const r = fixture(); r.layers[0].model = '__proto__'; assert.throws(() => validateRecipe(r), /model|模型/); });
  test('rejects duplicate layer IDs', () => { const r = fixture(); r.layers.push({ ...r.layers[0] }); assert.throws(() => validateRecipe(r), /重复|duplicate/); });
  test('rejects NaN and positions beyond the supported coordinate envelope', () => { for (const value of [NaN, Infinity, MAX_POSITION + 1]) { const r = fixture(); r.layers[0].position[0] = value; assert.throws(() => validateRecipe(r), /position|位置/); } const edge = fixture(); edge.layers[0].exploded[0] = MAX_POSITION; assert.equal(validateRecipe(edge).layers[0].exploded[0], MAX_POSITION); });
  test('accepts 128 layers and rejects empty or excessive collections', () => {
    const empty = fixture(); empty.layers = []; assert.throws(() => validateRecipe(empty), /食材|layers/);
    const full = fixture(); full.layers = Array.from({ length: MAX_PARTS }, (_, i) => ({ ...fixture().layers[0], id: `layer-${i}` }));
    assert.equal(validateRecipe(full).layers.length, MAX_PARTS);
    full.layers.push({ ...fixture().layers[0], id: 'overflow' }); assert.throws(() => validateRecipe(full), /食材|layers/);
  });
  test('rejects CSS injection through imported colors', () => { const r = fixture(); r.accent = 'red;background:url(https://example.invalid)'; assert.throws(() => validateRecipe(r), /颜色|accent/); });
  test('returns normalized clone without executable or extra properties', () => { const r = fixture(); r.html = '<script>alert(1)</script>'; const clean = validateRecipe(r); assert.equal(clean.html, undefined); assert.notEqual(clean.layers, r.layers); });
  test('interpolates positions and clamps both endpoints', () => { const layer = fixture().layers[0]; assert.deepEqual(getLayerPosition(layer, -1), [0, 1, 0]); assert.deepEqual(getLayerPosition(layer, 0.5), [0, 3, 0]); assert.deepEqual(getLayerPosition(layer, 2), [0, 5, 0]); });
  test('keeps the linear path when no explosion context is supplied', () => { const layer = fixture().layers[0]; assert.deepEqual(getLayerPosition(layer, 0.45), [0, 2.8, 0]); assert.deepEqual(getLayerPosition(layer, 0.45, null), [0, 2.8, 0]); });
  test('two-stage explosion spreads groups into a ring, then lands on the cells', () => {
    const r = fixture();
    r.layers = [
      { ...r.layers[0], id: 'a', group: '甲', position: [0, 0, 0], exploded: [10, 0, 0] },
      { ...r.layers[0], id: 'b', group: '乙', position: [0, 0, 0], exploded: [-10, 0, 0] },
    ];
    const ctx = createExplosionContext(r);
    assert.equal(ctx.centerY, 0);
    assert.equal(ctx.angles.size, 2);
    assert.deepEqual(getLayerPosition(r.layers[0], 0, ctx), [0, 0, 0]);
    assert.ok(Math.abs(getLayerPosition(r.layers[0], 0.45, ctx)[2] - 0.48) < 1e-9);
    assert.ok(Math.abs(getLayerPosition(r.layers[1], 0.45, ctx)[2] + 0.48) < 1e-9);
    assert.ok(Math.abs(getLayerPosition(r.layers[0], 0.45, ctx)[0]) < 1e-9);
    assert.ok(Math.abs(getLayerPosition(r.layers[1], 0.45, ctx)[0]) < 1e-9);
    assert.deepEqual(getLayerPosition(r.layers[0], 1, ctx), [10, 0, 0]);
    assert.deepEqual(getLayerPosition(r.layers[1], 1, ctx), [-10, 0, 0]);
  });
  test('falls back to per-layer groups when a recipe has no group labels', () => {
    const r = fixture(); r.layers.push({ ...r.layers[0], id: 'two', position: [0, 2, 0] });
    const ctx = createExplosionContext(r);
    assert.equal(ctx.angles.size, 2);
    assert.equal(ctx.centerY, 1.5);
    const first = getLayerPosition(r.layers[0], 0.45, ctx); const second = getLayerPosition(r.layers[1], 0.45, ctx);
    assert.ok(Math.abs(first[0] - second[0]) > 1e-6 || Math.abs(first[2] - second[2]) > 1e-6);
  });  test('switching food clears old selection and hidden IDs', () => { const state = createRecipeState(fixture()); state.select('one'); state.toggleVisibility('one'); const next = fixture(); next.id = 'other'; next.layers[0].id = 'two'; state.setRecipe(next); assert.equal(state.selectedId, null); assert.deepEqual([...state.hidden], []); assert.equal(state.recipe.id, 'other'); });
  test('selection and visibility reject unknown layer IDs', () => { const state = createRecipeState(fixture()); assert.throws(() => state.select('absent')); assert.throws(() => state.toggleVisibility('absent')); });
  test('visibility toggles independently for two ingredients', () => { const r = fixture(); r.layers.push({ ...r.layers[0], id: 'two' }); const state = createRecipeState(r); state.toggleVisibility('one'); state.toggleVisibility('two'); state.toggleVisibility('one'); assert.deepEqual([...state.hidden], ['two']); });

  const objectFixture = () => { const r = fixture(); r.kind = 'object'; r.stage = 'none'; r.layers[0].model = 'glb'; r.layers[0].asset = { id: 'asset-1', node: '0/2' }; return r; };
  test('accepts a GLB-backed generic object with a portable asset reference', () => { const clean = validateRecipe(objectFixture()); assert.equal(clean.kind, 'object'); assert.equal(clean.stage, 'none'); assert.deepEqual(clean.layers[0].asset, { id: 'asset-1', node: '0/2' }); const whole = objectFixture(); whole.layers[0].asset.node = '*'; assert.equal(validateRecipe(whole).layers[0].asset.node, '*'); });
  test('defaults legacy recipes to food with a pedestal', () => { const clean = validateRecipe(fixture()); assert.equal(clean.kind, 'food'); assert.equal(clean.stage, 'pedestal'); });
  test('rejects unknown exhibit kinds and stages', () => { const kind = objectFixture(); kind.kind = 'vehicle'; assert.throws(() => validateRecipe(kind), /kind|类型/); const stage = objectFixture(); stage.stage = 'floating'; assert.throws(() => validateRecipe(stage), /stage|底座/); });
  test('rejects GLB layers without a safe asset reference', () => {
    for (const asset of [undefined, null, { id: '', node: '0' }, { id: 'asset-1', node: '' }, { id: 'asset-1', node: '0/../1' }, { id: 'asset-1', node: 'x' }]) {
      const r = objectFixture(); r.layers[0].asset = asset; assert.throws(() => validateRecipe(r), /asset|资产/);
    }
    const r = objectFixture(); r.layers[0].asset.extra = '<script>'; assert.deepEqual(validateRecipe(r).layers[0].asset, { id: 'asset-1', node: '0/2' });
  });
  test('rejects GLB model names that are not the generic kind', () => { const r = objectFixture(); r.layers[0].model = 'glb:asset-1'; assert.throws(() => validateRecipe(r), /model|模型/); });
  test('normalizes and validates an optional component group', () => {
    const grouped = fixture(); grouped.layers[0].group = '  传动组  ';
    assert.equal(validateRecipe(grouped).layers[0].group, '传动组');
    assert.equal(validateRecipe(fixture()).layers[0].group, undefined);
    const numeric = fixture(); numeric.layers[0].group = 42; assert.throws(() => validateRecipe(numeric), /group|分组/);
    const long = fixture(); long.layers[0].group = 'x'.repeat(25); assert.throws(() => validateRecipe(long), /group|分组/);
  });

  test('validates the optional per-layer material finish', () => {
    const metal = fixture(); metal.layers[0].finish = 'metal';
    assert.equal(validateRecipe(metal).layers[0].finish, 'metal');
    assert.equal(validateRecipe(fixture()).layers[0].finish, undefined);
    for (const bad of ['chrome', 'METAL', ' metal ', 3]) {
      const r = fixture(); r.layers[0].finish = bad;
      assert.throws(() => validateRecipe(r), /finish|材质/);
    }
  });

  test('carries an optional gallery thumbnail key', () => {
    const r = fixture(); r.thumb = 'sushi';
    assert.equal(validateRecipe(r).thumb, 'sushi');
    assert.equal(validateRecipe(fixture()).thumb, undefined);
    const bad = fixture(); bad.thumb = 42; assert.throws(() => validateRecipe(bad), /id|thumb/);
  });

  test('ships built-in exhibits across foods and objects that all validate', async () => {
    const { SUPPORTED_MODELS } = await import('../src/models.js');
    const { recipes } = await import('../src/recipes.js');
    const clean = recipes.map(validateRecipe);
    assert.equal(new Set(clean.map(recipe => recipe.id)).size, clean.length, 'exhibit ids must be unique');
    const foods = clean.filter(recipe => recipe.kind === 'food');
    const objects = clean.filter(recipe => recipe.kind === 'object');
    assert.ok(foods.length >= 5, `at least five built-in foods, got ${foods.length}`);
    assert.ok(objects.length >= 4, `at least four built-in objects, got ${objects.length}`);
    for (const recipe of foods) assert.ok(recipe.thumb === 'auto' || typeof recipe.thumb === 'string', `${recipe.id}: a food must declare its own gallery art`);
    for (const recipe of clean) {
      assert.ok(recipe.layers.length >= 5, `${recipe.id}: an exhibit needs at least five explodable parts`);
      assert.equal(new Set(recipe.layers.map(layer => layer.id)).size, recipe.layers.length, `${recipe.id}: duplicate layer id`);
      for (const layer of recipe.layers) {
        assert.ok(layer.model === 'glb' || SUPPORTED_MODELS.includes(layer.model), `${recipe.id}/${layer.id}: unknown model ${layer.model}`);
        assert.ok(layer.name.length >= 2 && layer.description.length >= 8, `${recipe.id}/${layer.id}: thin copy`);
      }
      if (recipe.kind === 'object') assert.equal(recipe.stage, 'none', `${recipe.id}: objects ship without a pedestal`);
    }
    const primitiveUse = clean.flatMap(recipe => recipe.layers).filter(layer => layer.model === 'slab' || layer.model === 'cylinder');
    assert.ok(primitiveUse.length >= 8, 'the generic kit must actually be used by the built-in content');
    for (const recipe of clean) {
      const digits = [...recipe.subtitle.matchAll(/\d+/g)].map(match => Number(match[0]));
      assert.ok(!digits.length || digits.some(value => value === recipe.layers.length), `${recipe.id}: subtitle counts parts as ${digits.join('/')}, but has ${recipe.layers.length} layers`);
    }
  });
}
