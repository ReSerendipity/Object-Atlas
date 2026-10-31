import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';

// Dynamic import makes the initial missing implementation an explicit assertion failure.
let models;
try {
  models = await import('../src/models.js');
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
}

const KIT = ['slab', 'cylinder', 'sphere', 'dome', 'cone', 'ring', 'capsule'];
const INGREDIENTS = [
  'bowl', 'broth', 'noodles', 'bamboo', 'peanuts', 'woodEar', 'greens', 'tofu',
  'bunBottom', 'patty', 'cheese', 'tomato', 'onion', 'lettuce', 'bunTop',
];
const TYPES = [...INGREDIENTS, ...KIT];

function create(type, options) {
  assert.equal(typeof models?.createFoodModel, 'function', 'createFoodModel must be implemented');
  return models.createFoodModel(type, options);
}

function meshes(group) {
  const result = [];
  group.traverse((object) => { if (object.isMesh) result.push(object); });
  return result;
}

function dispose(group) {
  const geometries = new Set();
  const materials = new Set();
  for (const mesh of meshes(group)) {
    geometries.add(mesh.geometry);
    for (const material of [].concat(mesh.material)) materials.add(material);
  }
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

function fingerprint(group) {
  group.updateMatrixWorld(true);
  const hash = createHash('sha256');
  for (const mesh of meshes(group)) {
    hash.update(JSON.stringify(mesh.matrixWorld.elements));
    for (const attribute of Object.values(mesh.geometry.attributes)) {
      const array = attribute.array;
      hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
    }
    if (mesh.geometry.index) hash.update(Buffer.from(mesh.geometry.index.array.buffer));
    hash.update(JSON.stringify([].concat(mesh.material).map((material) => [
      material.color.toArray(), material.roughness, material.metalness,
    ])));
  }
  return hash.digest('hex');
}

function bounds(group) {
  return new THREE.Box3().setFromObject(group, true);
}

test('advertises exactly the reusable recipe model types', () => {
  assert.deepEqual(models?.SUPPORTED_MODELS, TYPES);
});

test('rejects unknown and inherited object-property model names', () => {
  assert.equal(typeof models?.createFoodModel, 'function');
  for (const type of ['pizza', '', undefined, null, 'toString', '__proto__', 'constructor']) {
    assert.throws(() => models.createFoodModel(type), /unknown|unsupported/i);
  }
});

for (const type of TYPES) {
  test(`${type}: generates finite, shaded, nonempty geometry without scene infrastructure`, () => {
    const group = create(type);
    try {
      assert.ok(group.isGroup);
      assert.deepEqual(group.position.toArray(), [0, 0, 0]);
      const all = meshes(group);
      assert.ok(all.length > 0 && all.length < 160, `${type}: mesh budget`);
      group.traverse((object) => assert.ok(!object.isLight && !object.isCamera));
      for (const mesh of all) {
        const { geometry } = mesh;
        const positions = geometry.getAttribute('position');
        const normals = geometry.getAttribute('normal');
        assert.ok(positions?.count >= 3);
        assert.equal(normals?.count, positions.count, `${mesh.name}: matching normals`);
        for (const attribute of [positions, normals]) {
          for (const value of attribute.array) assert.ok(Number.isFinite(value), `${mesh.name}: finite attributes`);
        }
        for (let i = 0; i < normals.count; i++) {
          const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
          assert.ok(Math.abs(length - 1) < 0.0001, `${mesh.name}: unit normal at vertex ${i}, got ${length}`);
        }
        geometry.computeBoundingBox();
        const size = geometry.boundingBox.getSize(new THREE.Vector3());
        assert.ok(size.x > 1e-6 && size.y > 1e-6 && size.z > 1e-6, `${mesh.name}: nondegenerate bounds ${size.toArray()}`);
        if (geometry.index) {
          for (const index of geometry.index.array) assert.ok(index >= 0 && index < positions.count);
        }
        for (const material of [].concat(mesh.material)) {
          assert.ok(material.isMeshStandardMaterial || material.isMeshPhysicalMaterial);
          assert.ok(material.roughness >= 0.15 && material.roughness <= 1);
          assert.ok(material.metalness >= 0 && material.metalness <= 1);
          assert.equal(material.map, null);
          assert.equal(material.normalMap, null);
        }
        assert.equal(mesh.receiveShadow, true);
        assert.equal(typeof mesh.castShadow, 'boolean');
      }
      const box = bounds(group);
      assert.ok(!box.isEmpty());
      assert.ok([...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite));
      assert.ok(box.getSize(new THREE.Vector3()).length() > 0.5);
      assert.ok(box.min.x >= -1.6 && box.max.x <= 1.6 && box.min.z >= -1.6 && box.max.z <= 1.6, `${type}: food footprint`);
    } finally { dispose(group); }
  });

  test(`${type}: preserves seeded output and owns its disposable resources`, () => {
    const first = create(type, { seed: 17 });
    const second = create(type, { seed: 17 });
    const defaults = create(type);
    const explicitDefault = create(type, { seed: 1 });
    try {
      assert.equal(fingerprint(first), fingerprint(second));
      assert.equal(fingerprint(defaults), fingerprint(explicitDefault));
      const geometries = new Set(meshes(first).map((mesh) => mesh.geometry));
      const materials = new Set(meshes(first).flatMap((mesh) => [].concat(mesh.material)));
      for (const mesh of meshes(second)) {
        assert.ok(!geometries.has(mesh.geometry));
        for (const material of [].concat(mesh.material)) assert.ok(!materials.has(material));
      }
      const before = fingerprint(second);
      meshes(first)[0].geometry.attributes.position.setX(0, 123);
      meshes(first)[0].material.color.set('#000000');
      assert.equal(fingerprint(second), before, 'mutation must not leak across recipes');
    } finally { [first, second, defaults, explicitDefault].forEach(dispose); }
  });

  test(`${type}: accepts caller color without mutating the supplied Color`, () => {
    const color = new THREE.Color('#9876ef');
    const original = color.clone();
    const group = create(type, { color, seed: 5 });
    const black = create(type, { color: 0 });
    try {
      assert.ok(meshes(group).some((mesh) => mesh.material.color.equals(original)), 'primary material takes override exactly');
      assert.ok(color.equals(original));
      assert.ok(meshes(black).some((mesh) => mesh.material.color.getHex() === 0), 'zero is a valid override');
    } finally { dispose(group); dispose(black); }
  });
}

test('organic models change geometry or placement with seed', () => {
  for (const type of ['noodles', 'peanuts', 'woodEar', 'greens', 'tofu', 'patty', 'lettuce', 'bunTop']) {
    const first = create(type, { seed: 1 });
    const second = create(type, { seed: 2 });
    try { assert.notEqual(fingerprint(first), fingerprint(second), type); }
    finally { dispose(first); dispose(second); }
  }
});

test('bowl is a thick lathed vessel with foot at 0 and rim at 1.25', () => {
  const group = create('bowl');
  try {
    const box = bounds(group);
    assert.ok(Math.abs(box.min.y) < 0.002);
    assert.ok(Math.abs(box.max.y - 1.25) < 0.002);
    assert.ok(Math.abs(box.max.x - 1.5) < 0.015);
    const vessel = meshes(group).find((mesh) => mesh.geometry.type === 'LatheGeometry');
    assert.ok(vessel, 'ceramic vessel must use LatheGeometry');
    const profile = vessel.geometry.parameters.points;
    assert.ok(profile.some((point) => point.x > 1.4 && point.y > 1.2));
    assert.ok(profile.filter((point) => point.x > 0.8 && point.y > 0.4).length >= 8, 'inner and outer wall profile');
    assert.ok(meshes(group).some((mesh) => mesh.material.metalness > 0.3), 'copper trim');
  } finally { dispose(group); }
});

test('layers are y-centered and shallow, with the explicit tall bunTop exception', () => {
  for (const type of INGREDIENTS.filter((name) => !['bowl', 'bunTop'].includes(name))) {
    const group = create(type);
    try {
      const box = bounds(group);
      assert.ok(Math.abs((box.min.y + box.max.y) / 2) < 0.01, `${type}: local y center`);
      const height = box.max.y - box.min.y;
      assert.ok(height < (['greens', 'lettuce'].includes(type) ? 0.85 : 0.65), `${type}: height ${height}`);
    } finally { dispose(group); }
  }
  const bun = create('bunTop');
  try {
    const box = bounds(bun);
    assert.ok(Math.abs(box.min.y + 0.2) < 0.01);
    assert.ok(box.max.y >= 0.49 && box.max.y < 0.54);
    assert.ok(box.max.x > 1.2 && box.max.x < 1.25);
    assert.ok(meshes(bun).filter((mesh) => /sesame/i.test(mesh.name)).length >= 35);
  } finally { dispose(bun); }
});

test('soup and noodles have the requested actual geometry and scale', () => {
  const soup = create('broth');
  const noodles = create('noodles');
  try {
    const liquid = meshes(soup).find((mesh) => mesh.geometry.type === 'CylinderGeometry');
    assert.ok(liquid);
    assert.equal(liquid.geometry.parameters.radiusTop, 1.35);
    assert.equal(liquid.geometry.parameters.height, 0.06);
    assert.ok(meshes(soup).filter((mesh) => /oil/i.test(mesh.name)).length >= 5);
    assert.ok(meshes(soup).some((mesh) => /pepper/i.test(mesh.name)));
    const strands = meshes(noodles).filter((mesh) => mesh.geometry.type === 'TubeGeometry');
    assert.ok(strands.length >= 26 && strands.length <= 38);
    assert.ok(!meshes(noodles).some((mesh) => mesh.geometry.type === 'TorusGeometry'));
    assert.ok(bounds(noodles).getSize(new THREE.Vector3()).y <= 0.36);
    assert.ok(bounds(noodles).getSize(new THREE.Vector3()).x >= 2.1);
  } finally { dispose(soup); dispose(noodles); }
});

test('complete soup and burger stay within the dish mesh budget', () => {
  for (const types of [INGREDIENTS.slice(0, 8), INGREDIENTS.slice(8)]) {
    const groups = types.map((type) => create(type));
    try { assert.ok(groups.reduce((count, group) => count + meshes(group).length, 0) < 400); }
    finally { groups.forEach(dispose); }
  }
});

test('generic kit normalizes every primitive into a centered unit cube', () => {
  for (const type of KIT) {
    const group = create(type);
    try {
      const box = bounds(group);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      assert.ok(size.x <= 1.001 && size.y <= 1.001 && size.z <= 1.001, `${type}: unit cube ${size.toArray()}`);
      for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(center[axis]) < 0.001, `${type}: centered on ${axis}`);
      assert.equal(meshes(group).length <= 2, true, `${type}: kit stays cheap`);
    } finally { dispose(group); }
  }
});

test('generic kit maps finish to material and falls back when unknown', () => {
  const of = finish => {
    const group = create('slab', { color: '#808080', finish });
    try { return meshes(group)[0].material; } finally { dispose(group); }
  };
  assert.ok(of('metal').metalness > 0.5 && of('metal').roughness < 0.4);
  assert.ok(of('rubber').metalness === 0 && of('rubber').roughness > 0.9);
  assert.ok(of('matte').roughness > 0.7);
  assert.equal(of(undefined).roughness, of('satin').roughness, 'unknown or missing finish falls back to satin');
  assert.equal(of('chrome').roughness, of('satin').roughness, 'an unsupported finish must not throw at build time');
  assert.ok(of('gloss').isMeshPhysicalMaterial && of('gloss').clearcoat > 0);
});
