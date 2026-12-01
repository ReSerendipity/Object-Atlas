import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { listPartNodes, AssetLibrary } from '../src/assets.js';
import { buildObjectRecipe, createAtlasBundle, parseAtlasBundle } from '../src/objectRecipe.js';
import { MAX_PARTS } from '../src/limits.js';

const fixture = name => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const fakeFile = (name, bytes) => ({ name, size: bytes.length, type: 'model/gltf-binary', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
const buildGlb = documents => {
  const chunks = documents.map(document => {
    const raw = Buffer.from(JSON.stringify(document));
    const json = Buffer.alloc(Math.ceil(raw.length / 4) * 4);
    raw.copy(json); json.fill(0x20, raw.length);
    const chunk = Buffer.alloc(8 + json.length);
    chunk.writeUInt32LE(json.length, 0); chunk.writeUInt32LE(0x4e4f534a, 4); json.copy(chunk, 8);
    return chunk;
  });
  const glb = Buffer.alloc(12 + chunks.reduce((total, chunk) => total + chunk.length, 0));
  glb.writeUInt32LE(0x46546c67, 0); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(glb.length, 8);
  let offset = 12;
  for (const chunk of chunks) { chunk.copy(glb, offset); offset += chunk.length; }
  return glb;
};
const externalBufferDocument = uri => ({
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36, uri }],
});
const meshes = group => { const found = []; group.traverse(object => { if (object.isMesh) found.push(object); }); return found; };

const box = (name, x) => { const group = new THREE.Group(); group.name = name; group.position.x = x; const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 0.7), new THREE.MeshStandardMaterial({ color: '#cc8844' })); group.add(mesh); return group; };

test('lists mesh-bearing nodes and their stable child-index paths', () => {
  const scene = new THREE.Group();
  scene.add(box('外壳', -1), box('核心', 0), box('底座', 1));
  const parts = listPartNodes(scene);
  assert.deepEqual(parts.map(part => part.name), ['外壳', '核心', '底座']);
  assert.deepEqual(parts.map(part => part.path), ['0', '1', '2']);
  assert.equal(parts[1].node.parent, scene);
});

test('unwraps a single wrapper so its named children become the parts', () => {
  const scene = new THREE.Group(); const wrapper = new THREE.Group(); wrapper.name = 'assembled';
  wrapper.add(box('左翼', -1), box('右翼', 1)); scene.add(wrapper);
  const parts = listPartNodes(scene);
  assert.deepEqual(parts.map(part => part.name), ['左翼', '右翼']);
  assert.deepEqual(parts.map(part => part.path), ['0/0', '0/1']);
});

test('falls back to a single part when a model has no separable children', () => {
  const scene = new THREE.Group(); scene.add(box('整体', 0));
  const parts = listPartNodes(scene);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].name, '整体');
});

test('imports a multi-part GLB, preserves part names, and centers every pivot', async () => {
  const library = new AssetLibrary();
  const importResult = await library.importFiles([fakeFile('机械样机.glb', await fixture('multi-part.glb'))]);
  assert.equal(importResult.parts.length, 3);
  assert.deepEqual(importResult.parts.map(part => part.name), ['外壳', '能量舱', '底座']);
  const recipe = buildObjectRecipe({ id: 'fixture-object', fileName: '机械样机.glb', files: ['机械样机.glb'], parts: importResult.parts });
  assert.equal(recipe.layers.length, 3);
  for (const layer of recipe.layers) {
    const instance = library.createInstance(layer.asset);
    const bounds = new THREE.Box3().setFromObject(instance);
    const center = bounds.getCenter(new THREE.Vector3());
    assert.ok(center.length() < 0.001, `${layer.name} pivot center ${center.toArray()}`);
    assert.ok(meshes(instance).length, `${layer.name} mesh`);
    assert.notEqual(meshes(instance)[0].material.color.getHex(), 0);
  }
});

test('instances own geometry and materials so disposal never corrupts later recipes', async () => {
  const library = new AssetLibrary();
  const { parts } = await library.importFiles([fakeFile('样机.glb', await fixture('multi-part.glb'))]);
  const ref = { id: parts[0].assetId, node: parts[0].node };
  const first = library.createInstance(ref);
  const second = library.createInstance(ref);
  assert.notEqual(meshes(first)[0].geometry, meshes(second)[0].geometry);
  assert.notEqual(meshes(first)[0].material, meshes(second)[0].material);
  meshes(first)[0].geometry.dispose(); meshes(first)[0].material.dispose();
  const third = library.createInstance(ref);
  assert.ok(meshes(third)[0].geometry.attributes.position.count > 0);
});

test('multiple GLB files become separate parts with distinct assets', async () => {
  const library = new AssetLibrary();
  const result = await library.importFiles([
    fakeFile('外壳.glb', await fixture('single-shell.glb')),
    fakeFile('能量舱.glb', await fixture('single-battery.glb')),
  ]);
  assert.equal(result.parts.length, 2);
  assert.notEqual(result.parts[0].assetId, result.parts[1].assetId);
  assert.deepEqual(result.parts.map(item => item.group), ['外壳', '能量舱']);
  const recipe = buildObjectRecipe({ id: 'two-files', fileName: '组合样机', files: result.fileNames, parts: result.parts });
  assert.notDeepEqual(recipe.layers[0].exploded, recipe.layers[1].exploded);
});

test('rejects empty, oversized, non-GLB, and over-limit part files', async () => {
  const library = new AssetLibrary();
  await assert.rejects(() => library.importFiles([]), /GLB|文件/);
  await assert.rejects(() => library.importFiles([{ ...fakeFile('huge.glb', new Uint8Array(12)), size: 61 * 1024 * 1024 }]), /60|MB/);
  await assert.rejects(() => library.importFiles([fakeFile('fake.glb', new TextEncoder().encode('not a glb file'))]), /GLB/);
  const validGlb = await fixture('multi-part.glb');
  await assert.rejects(() => library.importFiles([fakeFile('fake.gltf', validGlb)]), /GLB|glb/);
});

test('rolls back already parsed assets when a later file in the batch fails', async () => {
  const library = new AssetLibrary();
  const valid = await fixture('single-shell.glb');
  await assert.rejects(() => library.importFiles([
    fakeFile('good.glb', valid),
    fakeFile('broken.glb', new TextEncoder().encode('not a glb file')),
  ]), /GLB/);
  assert.equal(library.size, 0, 'partial batch must not consume asset slots');
  assert.equal(library.bytes, 0, 'partial batch must not consume the byte budget');
});

test('cancels a parse batch and rolls back any registered assets', async () => {
  const library = new AssetLibrary();
  const file = fakeFile('cancel.glb', await fixture('multi-part.glb'));
  const controller = new AbortController();
  await assert.rejects(() => library.importFiles([file], { signal: controller.signal, onProgress: () => controller.abort() }), error => error.name === 'AbortError');
  assert.equal(library.size, 0);
  assert.equal(library.bytes, 0);
});

test('rejects external resource references before the loader can make network requests', async () => {
  const library = new AssetLibrary();
  const external = await fixture('external-resource.glb');
  await assert.rejects(() => library.importFiles([fakeFile('external.glb', external)]), /外部资源|内嵌/);
  assert.equal(library.size, 0);
});

test('rejects duplicate JSON chunks before any external request', async () => {
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; return new Response(Buffer.alloc(36), { status: 200 }); };
  try {
    const safe = externalBufferDocument(undefined);
    const malicious = externalBufferDocument('https://example.invalid/external.bin');
    const library = new AssetLibrary();
    await assert.rejects(() => library.importFiles([fakeFile('duplicate-json.glb', buildGlb([safe, malicious]))]), /重复的 JSON/);
    assert.equal(fetchCalls, 0);
    assert.equal(library.size, 0);
  } finally { globalThis.fetch = previousFetch; }
});

test('rejects object-shaped resource tables before any external request', async () => {
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; return new Response(Buffer.alloc(36), { status: 200 }); };
  try {
    const document = externalBufferDocument('https://example.invalid/external.bin');
    document.buffers = { 0: document.buffers[0] };
    const library = new AssetLibrary();
    await assert.rejects(() => library.importFiles([fakeFile('object-buffers.glb', buildGlb([document]))]), /buffers 必须是数组/);
    assert.equal(fetchCalls, 0);
    assert.equal(library.size, 0);
  } finally { globalThis.fetch = previousFetch; }
});

test('points at the inline transcoder when a KTX2 GLB is parsed without one', async () => {
  const ktx2 = await fixture('ktx2-required.glb');
  const library = new AssetLibrary();
  library.setRenderer({ extensions: { has: () => false } });
  await assert.rejects(() => library.importFiles([fakeFile('ktx2.glb', ktx2)]), /KTX2|构建/);
  assert.equal(library.size, 0);
});

test('imports a GLB that declares the KTX2 extension once the transcoder is present', async () => {
  globalThis.__ATLAS_BASIS_JS__ = 'BASIS_STUB';
  globalThis.__ATLAS_BASIS_WASM__ = Buffer.from('BASIS_STUB').toString('base64');
  try {
    const library = new AssetLibrary();
    library.setRenderer({ extensions: { has: () => false } });
    const result = await library.importFiles([fakeFile('ktx2-required.glb', await fixture('ktx2-required.glb'))]);
    assert.equal(result.parts.length, 1);
    assert.ok(meshes(library.createInstance({ id: result.parts[0].assetId, node: result.parts[0].node })).length);
  } finally {
    delete globalThis.__ATLAS_BASIS_JS__;
    delete globalThis.__ATLAS_BASIS_WASM__;
  }
});

test('imports a Meshopt-compressed multi-part GLB', async () => {
  const library = new AssetLibrary();
  const result = await library.importFiles([fakeFile('meshopt-multi.glb', await fixture('meshopt-multi.glb'))]);
  assert.equal(result.parts.length, 3);
  const recipe = buildObjectRecipe({ id: 'meshopt', fileName: 'Meshopt 样机', files: result.fileNames, parts: result.parts });
  assert.equal(recipe.layers.length, 3);
  assert.ok(library.createInstance(recipe.layers[0].asset));
});

test('re-registering a portable bundle gives fresh local asset IDs', async () => {
  const library = new AssetLibrary();
  const bytes = await fixture('single-shell.glb');
  const mapping = await library.registerBundleAssets([{ id: 'asset-1', fileName: 'a.glb', mime: 'model/gltf-binary', buffer: bytes }]);
  assert.notEqual(mapping.get('asset-1'), 'asset-1');
  assert.ok(library.createInstance({ id: mapping.get('asset-1'), node: '0' }));
});

test('imports a skinned animated GLB as one animated whole-model part', async () => {
  const library = new AssetLibrary();
  const result = await library.importFiles([fakeFile('skinned-animated.glb', await fixture('skinned-animated.glb'))]);
  assert.equal(result.parts.length, 1);
  assert.equal(result.animated, true);
  assert.equal(result.parts[0].node, '*');
  const instance = library.createInstance({ id: result.parts[0].assetId, node: result.parts[0].node });
  assert.equal(instance.userData.animationClips.length, 1);
  let skinned = 0; instance.traverse(child => { if (child.isSkinnedMesh) skinned += 1; });
  assert.equal(skinned, 1);
});

test('splits disconnected geometry islands inside one mesh into selectable parts', async () => {
  const library = new AssetLibrary();
  const result = await library.importFiles([fakeFile('single-mesh-two-islands.glb', await fixture('single-mesh-two-islands.glb'))]);
  assert.equal(result.parts.length, 2);
  const recipe = buildObjectRecipe({ id: 'islands', fileName: '焊接外壳', files: result.fileNames, parts: result.parts });
  assert.equal(recipe.layers.length, 2);
  for (const layer of recipe.layers) {
    const instance = library.createInstance(layer.asset);
    const bounds = new THREE.Box3().setFromObject(instance);
    assert.ok(bounds.getSize(new THREE.Vector3()).length() > 0.5);
  }
});

test('imports a 128-component model and enforces the ceiling', async () => {
  const library = new AssetLibrary();
  const result = await library.importFiles([fakeFile('many-parts-128.glb', await fixture('many-parts-128.glb'))]);
  assert.equal(result.parts.length, MAX_PARTS);
  const recipe = buildObjectRecipe({ id: 'many-128', fileName: '128 parts', files: result.fileNames, parts: result.parts });
  assert.equal(recipe.layers.length, MAX_PARTS);
  const over = new AssetLibrary();
  const tooMany = await fixture('many-parts-129.glb');
  await assert.rejects(() => over.importFiles([fakeFile('many-parts-129.glb', tooMany)]), new RegExp(`${MAX_PARTS}|部件`));
  assert.equal(over.size, 0);
});

test('restores persisted assets under their stored IDs', async () => {
  const target = new AssetLibrary();
  const bytes = await fixture('single-shell.glb');
  const id = 'stored-shell-1';
  const restored = await target.restoreAssets([{ id, fileName: 'shell.glb', buffer: bytes, target: 3.8, recipeId: 'shell-object' }]);
  assert.deepEqual([...restored], [id]);
  assert.ok(target.entries.has(id));
  assert.ok(target.createInstance({ id, node: '0' }));
});

test('scene packs preserve per-asset normalization for multi-file objects', async () => {
  const source = new AssetLibrary();
  const result = await source.importFiles([
    fakeFile('外壳.glb', await fixture('single-shell.glb')),
    fakeFile('能量舱.glb', await fixture('single-battery.glb')),
  ]);
  const recipe = buildObjectRecipe({ id: 'portable-multi', fileName: '组合样机', files: result.fileNames, parts: result.parts });
  const bundle = parseAtlasBundle(JSON.parse(JSON.stringify(createAtlasBundle(recipe, source.getAssetsFor(recipe)))));
  const restored = new AssetLibrary();
  const mapping = await restored.registerBundleAssets(bundle.assets);
  for (const layer of recipe.layers) {
    const original = new THREE.Box3().setFromObject(source.createInstance(layer.asset)).getSize(new THREE.Vector3());
    const copy = new THREE.Box3().setFromObject(restored.createInstance({ id: mapping.get(layer.asset.id), node: layer.asset.node })).getSize(new THREE.Vector3());
    assert.ok(original.distanceTo(copy) < 1e-4, `${layer.name} resized after scene-pack restore: ${original.toArray()} vs ${copy.toArray()}`);
  }
});
