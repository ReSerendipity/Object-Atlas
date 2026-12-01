import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FoodViewer } from '../src/viewer.js';
import { recipes } from '../src/recipes.js';
import { createExplosionContext, getLayerPosition } from '../src/recipe.js';

const fakeElement = () => ({ children: [], classList: { toggle() {} }, setAttribute() {}, addEventListener() {}, append(...items) { this.children.push(...items); }, replaceChildren() { this.children = []; } });

const viewerShell = extra => Object.assign(Object.create(FoodViewer.prototype), {
  food: new THREE.Group(), podium: new THREE.Group(), controls: {}, stageVisible: true, container: { dataset: {} },
  mixers: [], animationAvailable: false, animationPlaying: false,
  stopDemo() {}, buildLabels() {}, resetCamera() {}, resize() {}, render() {}, positionStage() {}, onProgress() {}, ...extra,
});

test('loading a new food restores the podium after isolated viewing', () => {
  const viewer = viewerShell();
  viewer.podium.visible = false;
  viewer.load(recipes[1]);
  assert.equal(viewer.podium.visible, true);
  assert.equal(viewer.food.children.length, 7);
});

test('stage visibility survives recipe changes but isolation always hides it', () => {
  const viewer = viewerShell({ stageVisible: false });
  viewer.load(recipes[0]);
  assert.equal(viewer.podium.visible, false);
  viewer.setStage(true);
  assert.equal(viewer.podium.visible, true);
  viewer.setVisibility(new Set(), viewer.food.children[1].name);
  assert.equal(viewer.podium.visible, false);
  viewer.setStage(true);
  assert.equal(viewer.podium.visible, false);
  viewer.setVisibility(new Set(), null);
  assert.equal(viewer.podium.visible, true);
});

test('updates a selected layer on the two-stage path and refreshes its context', () => {
  const viewer = viewerShell();
  viewer.load(recipes[0]);
  viewer.progress = viewer.target = 0.45;
  const layer = { ...viewer.recipe.layers[0], position: [1, 2, 3], exploded: [4, 5, 6], scale: [2, 2, 2], rotation: [0, 0, 1] };
  assert.equal(viewer.updateLayer(layer), true);
  const object = viewer.food.children.find(child => child.name === layer.id);
  const expectedContext = createExplosionContext(viewer.recipe);
  assert.equal(viewer.explodeCtx.centerY, expectedContext.centerY);
  assert.deepEqual(object.position.toArray(), getLayerPosition(layer, 0.45, expectedContext));
  assert.notDeepEqual(object.position.toArray(), getLayerPosition(layer, 0.45));
  assert.deepEqual(object.scale.toArray(), [2, 2, 2]);
  assert.deepEqual(object.rotation.toArray().slice(0, 3), [0, 0, 1]);
  assert.equal(viewer.recipe.layers[0], layer);
});

test('animate keeps the 45 percent frame on the two-stage path', () => {
  const previousDocument = globalThis.document;
  const previousRaf = globalThis.requestAnimationFrame;
  globalThis.document = { hidden: false };
  globalThis.requestAnimationFrame = () => 0;
  try {
    const viewer = viewerShell({ controls: { update() {} }, autoRotateEnabled: false, autoRotateDelay: 3000, reducedMotion: true, previous: 0, refit: 0 });
    viewer.load(recipes[0]);
    viewer.progress = 0.82; viewer.target = 0.45;
    viewer.animate(16);
    const object = viewer.food.children[0];
    assert.equal(viewer.progress, 0.45);
    assert.deepEqual(object.position.toArray(), getLayerPosition(object.userData.layer, 0.45, viewer.explodeCtx));
  } finally {
    globalThis.document = previousDocument;
    globalThis.requestAnimationFrame = previousRaf;
  }
});

test('loads GLB-backed parts through the asset library and keeps the old scene on failure', () => {
  const object = new THREE.Group(); object.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const assets = { createInstance(ref) { if (ref.id === 'missing') throw new Error('missing asset'); const copy = object.clone(true); copy.name = ref.node; return copy; } };
  const viewer = viewerShell({ assets });
  viewer.load({ ...recipes[0], kind: 'object', stage: 'none', layers: [{ ...recipes[0].layers[0], model: 'glb', asset: { id: 'asset-1', node: '0' } }] });
  assert.equal(viewer.food.children.length, 1);
  const previous = viewer.food.children[0];
  const previousContext = viewer.explodeCtx;
  assert.throws(() => viewer.load({ ...recipes[0], kind: 'object', stage: 'none', layers: [{ ...recipes[0].layers[0], model: 'glb', asset: { id: 'missing', node: '0' } }] }), /missing asset/);
  assert.equal(viewer.food.children[0], previous, 'failed load must keep the working scene mounted');
  assert.equal(viewer.explodeCtx, previousContext, 'failed load must keep the working animation context');
});

test('ingredient IDs matching internal mesh names bind labels to their top-level layer', () => {
  const previousDocument = globalThis.document;
  const host = fakeElement();
  globalThis.document = { createElement: fakeElement, querySelector: () => host };
  try {
    const food = new THREE.Group(); const bowl = new THREE.Group(); bowl.name = 'bowl';
    const internal = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); internal.name = 'ceramic-vessel'; bowl.add(internal); food.add(bowl);
    const broth = new THREE.Group(); broth.name = 'broth'; food.add(broth);
    const noodles = new THREE.Group(); noodles.name = 'ceramic-vessel'; food.add(noodles);
    const viewer = Object.assign(Object.create(FoodViewer.prototype), { food, recipe: { layers: [{ id: 'bowl', name: '碗' }, { id: 'broth', name: '汤' }, { id: 'ceramic-vessel', name: '粉' }] }, onPick() {} });
    viewer.buildLabels();
    assert.ok(viewer.labels.some(label => label.object === noodles), 'labels must use the top-level layer, not the internal mesh');
    assert.ok(viewer.labels.every(label => label.object !== internal));
    internal.geometry.dispose(); internal.material.dispose();
  } finally { globalThis.document = previousDocument; }
});
