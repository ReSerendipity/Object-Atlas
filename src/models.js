import * as THREE from 'three';

export const INGREDIENT_MODELS = Object.freeze([
  'bowl', 'broth', 'noodles', 'bamboo', 'peanuts', 'woodEar', 'greens', 'tofu',
  'bunBottom', 'patty', 'cheese', 'tomato', 'onion', 'lettuce', 'bunTop',
]);

// Generic kit: any new exhibit composes these with per-layer scale/rotation/finish.
export const PRIMITIVE_MODELS = Object.freeze(['slab', 'cylinder', 'sphere', 'dome', 'cone', 'ring', 'capsule']);

export const SUPPORTED_MODELS = Object.freeze([...INGREDIENT_MODELS, ...PRIMITIVE_MODELS]);

export const SUPPORTED_FINISHES = Object.freeze(['matte', 'satin', 'gloss', 'metal', 'rubber']);

const FINISHES = {
  matte: color => new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.02 }),
  satin: color => new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.1 }),
  gloss: color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, metalness: 0.04, clearcoat: 0.55, clearcoatRoughness: 0.22 }),
  metal: color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.29, metalness: 0.88, clearcoat: 0.18 }),
  rubber: color => new THREE.MeshStandardMaterial({ color, roughness: 0.94, metalness: 0 }),
};

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

function seededRandom(seed) {
  let state = 2166136261;
  for (const character of String(seed)) {
    state = Math.imul(state ^ character.charCodeAt(0), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function material(color, roughness = 0.55, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...options });
}

function mesh(parent, name, geometry, surface, position = [0, 0, 0]) {
  const object = new THREE.Mesh(geometry, surface);
  object.name = name;
  object.position.set(...position);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

function ellipsoid(parent, name, radii, surface, position, segments = 12) {
  const geometry = new THREE.SphereGeometry(1, segments, 8);
  geometry.scale(...radii);
  return mesh(parent, name, geometry, surface, position);
}

function tube(parent, name, points, radius, surface, segments = 24) {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  return mesh(parent, name, new THREE.TubeGeometry(curve, segments, radius, 6, false), surface);
}

function ring(parent, name, radius, thickness, surface, y = 0) {
  const object = mesh(parent, name, new THREE.TorusGeometry(radius, thickness, 6, 48), surface, [0, y, 0]);
  object.rotation.x = Math.PI / 2;
  return object;
}

function lathe(points, segments = 64) {
  const geometry = new THREE.LatheGeometry(points.map(([radius, y]) => new THREE.Vector2(radius, y)), segments);
  // Three r180 leaves the final profile normal at the edge's original length.
  geometry.normalizeNormals();
  return geometry;
}

// A sampled, optionally closed sheet. Thickness is real geometry, not a texture.
function sheet(sample, columns = 20, rows = 20, thickness = 0.012) {
  const positions = [];
  const indices = [];
  const stride = columns + 1;
  const layerSize = stride * (rows + 1);
  const layers = thickness > 0 ? 2 : 1;
  for (let layer = 0; layer < layers; layer++) {
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const [x, y, z] = sample(column / columns, row / rows);
        positions.push(x, y + (layer === 0 ? thickness / 2 : -thickness / 2), z);
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = layer * layerSize + row * stride + column;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (layer === 0) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
    }
  }
  if (layers === 2) {
    const edge = [];
    for (let i = 0; i <= columns; i++) edge.push(i);
    for (let j = 1; j <= rows; j++) edge.push(j * stride + columns);
    for (let i = columns - 1; i >= 0; i--) edge.push(rows * stride + i);
    for (let j = rows - 1; j > 0; j--) edge.push(j * stride);
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      indices.push(a, b, a + layerSize, b, b + layerSize, a + layerSize);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function shade(geometry, amount) {
  const colors = [];
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const value = THREE.MathUtils.clamp(amount(positions.getX(i), positions.getY(i), positions.getZ(i)), 0.35, 1.1);
    colors.push(value, value, value);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function deform(geometry, transform) {
  const positions = geometry.attributes.position;
  const originalNormals = geometry.attributes.normal.clone();
  for (let i = 0; i < positions.count; i++) {
    positions.setXYZ(i, ...transform(positions.getX(i), positions.getY(i), positions.getZ(i)));
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  // SphereGeometry includes unused pole/seam vertices with no adjacent faces.
  // Preserve their analytic normals instead of leaving zero vectors after recomputation.
  const normals = geometry.attributes.normal;
  for (let i = 0; i < normals.count; i++) {
    if (Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) < 1e-8) {
      normals.setXYZ(i, originalNormals.getX(i), originalNormals.getY(i), originalNormals.getZ(i));
    }
  }
  geometry.normalizeNormals();
  return geometry;
}

function diskPoint(random, radius) {
  const angle = random() * TAU;
  const distance = Math.sqrt(random()) * radius;
  return [Math.cos(angle) * distance, Math.sin(angle) * distance];
}

function subgroup(parent, name, position, angle = 0) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
  group.rotation.y = angle;
  parent.add(group);
  return group;
}

function bowl({ group, primary }) {
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: primary('#f1e5cb'), roughness: 0.24, metalness: 0,
    clearcoat: 0.32, clearcoatRoughness: 0.25,
  });
  // Trace the underside, exterior, rounded lip, then interior floor.
  mesh(group, 'ceramic-vessel', lathe([
    [0, 0], [0.52, 0], [0.58, 0.025], [0.60, 0.09], [0.63, 0.13],
    [0.78, 0.23], [0.95, 0.40], [1.15, 0.65], [1.35, 0.98],
    [1.48, 1.18], [1.50, 1.23], [1.48, 1.25], [1.44, 1.245],
    [1.405, 1.19], [1.28, 0.985], [1.08, 0.67], [0.88, 0.43],
    [0.70, 0.28], [0.49, 0.19], [0, 0.19],
  ]), ceramic);
  const copper = material('#b6804e', 0.34, { metalness: 0.65 });
  ring(group, 'copper-rim-inlay', 1.49, 0.006, copper, 1.21);
  ring(group, 'copper-foot-inlay', 0.618, 0.006, copper, 0.118);
}

function broth({ group, primary, random }) {
  const liquid = mesh(group, 'broth-surface', new THREE.CylinderGeometry(1.35, 1.35, 0.06, 64),
    material(primary('#a84724'), 0.22));
  liquid.castShadow = false;
  const oil = new THREE.MeshPhysicalMaterial({ color: '#e8a13f', roughness: 0.18, metalness: 0, clearcoat: 0.65 });
  for (let i = 0; i < 13; i++) {
    const [x, z] = diskPoint(random, 1.2);
    const size = 0.028 + random() * 0.065;
    const drop = ellipsoid(group, `amber-oil-${i}`, [size, 0.005, size * (0.65 + random() * 0.35)], oil, [x, 0.033, z]);
    drop.castShadow = false;
  }
  const pepper = material('#8b2515', 0.53);
  for (let i = 0; i < 14; i++) {
    const [x, z] = diskPoint(random, 1.24);
    const fleck = ellipsoid(group, `pepper-fleck-${i}`, [0.009 + random() * 0.014, 0.006, 0.008], pepper, [x, 0.032, z], 8);
    fleck.rotation.y = random() * TAU;
  }
}

function noodles({ group, primary, random }) {
  const cream = material(primary('#f5ddb0'), 0.42, { vertexColors: true });
  for (let i = 0; i < 32; i++) {
    const phase = random() * TAU;
    const turns = 1.25 + random() * 0.65;
    const points = [];
    for (let j = 0; j <= 38; j++) {
      const t = j / 38;
      const angle = phase + t * TAU * turns;
      const radius = 0.16 + 0.94 * t + 0.045 * Math.sin(t * TAU * 2 + phase);
      points.push([
        Math.cos(angle) * radius + 0.018 * Math.sin(angle * 3),
        -0.11 + i / 31 * 0.22 + 0.025 * Math.sin(angle * 2 + phase),
        Math.sin(angle) * radius + 0.018 * Math.cos(angle * 4),
      ]);
    }
    const strand = tube(group, `noodle-strand-${i}`, points, 0.023 + random() * 0.006, cream, 76);
    shade(strand.geometry, (x, y, z) => 0.91 + 0.06 * Math.sin(3 * x + 4 * z + phase));
  }
}

function bamboo({ group, primary, random }) {
  const golden = material(primary('#d3a044'), 0.48, { vertexColors: true });
  for (let i = 0; i < 16; i++) {
    const length = 0.55 + random() * 0.36;
    const width = 0.075 + random() * 0.055;
    const phase = random() * TAU;
    const geometry = sheet((u, v) => [
      (u - 0.5) * width * (1 + 0.08 * Math.sin(v * 11 + phase)),
      0.025 * Math.sin(v * Math.PI) + 0.009 * Math.sin(v * 9 + phase) + 0.007 * Math.cos(u * 12),
      (v - 0.5) * length,
    ], 6, 16, 0.022);
    shade(geometry, (x, y, z) => 0.87 + 0.1 * Math.sin(x * 130 + z * 3));
    const strip = mesh(group, `pickled-bamboo-strip-${i}`, geometry, golden,
      [(random() - 0.5) * 0.58, (random() - 0.5) * 0.16, (random() - 0.5) * 0.5]);
    strip.rotation.set((random() - 0.5) * 0.1, (random() - 0.5) * 1.1 + 0.3, (random() - 0.5) * 0.1);
  }
}

function peanuts({ group, primary, random }) {
  const skin = new THREE.MeshPhysicalMaterial({
    color: primary('#9c462b'), roughness: 0.31, metalness: 0,
    clearcoat: 0.22, clearcoatRoughness: 0.3, vertexColors: true,
  });
  for (let i = 0; i < 34; i++) {
    const phase = random() * TAU;
    const geometry = deform(new THREE.SphereGeometry(1, 16, 10), (x, y, z) => {
      const lobes = 0.7 + 0.36 * Math.sin(Math.abs(x) * Math.PI);
      const bump = 1 + 0.055 * Math.sin(x * 20 + phase) * Math.cos(z * 15);
      return [x * 0.16, y * 0.077 * lobes * bump, z * 0.083 * lobes * bump];
    });
    shade(geometry, (x, y, z) => 0.83 + 0.14 * Math.sin(x * 57 + phase) * Math.cos(z * 71));
    const angle = i * 2.399963 + (random() - 0.5) * 0.3;
    const radius = 0.85 * Math.sqrt((i + 0.5) / 34);
    const bean = mesh(group, `paired-peanut-${i}`, geometry, skin,
      [radius * Math.cos(angle), (random() - 0.5) * 0.11, radius * Math.sin(angle)]);
    bean.rotation.set((random() - 0.5) * 0.35, random() * TAU, (random() - 0.5) * 0.3);
  }
}

function woodEar({ group, primary, random }) {
  const dark = material(primary('#302019'), 0.36, { side: THREE.DoubleSide, vertexColors: true });
  const edge = material('#6a4935', 0.43);
  for (let i = 0; i < 12; i++) {
    const phase = random() * TAU;
    const radius = 0.24 + random() * 0.12;
    const sample = (u, v) => {
      const angle = (u - 0.5) * Math.PI * 1.65;
      const r = radius * (0.07 + 0.93 * v) * (1 + 0.11 * Math.sin(angle * 5 + phase) * v);
      return [r * Math.cos(angle), 0.11 * v * v + 0.042 * Math.sin(angle * 7 + phase) * v ** 3, r * Math.sin(angle) * 0.85];
    };
    const angle = i * 2.399963;
    const distance = 0.66 * Math.sqrt((i + 1) / 12);
    const ear = subgroup(group, `wood-ear-${i}`, [Math.cos(angle) * distance, (random() - 0.5) * 0.1, Math.sin(angle) * distance], random() * TAU);
    const geometry = sheet(sample, 32, 12, 0.012);
    shade(geometry, (x, y) => 0.72 + 1.5 * y);
    mesh(ear, 'ruffled-mushroom-surface', geometry, dark);
    tube(ear, 'soft-brown-curled-edge', Array.from({ length: 33 }, (_, j) => sample(j / 32, 1)), 0.007, edge, 40);
  }
}

function greens({ group, primary, random }) {
  const leaf = material(primary('#438b35'), 0.53, { side: THREE.DoubleSide, vertexColors: true });
  const stem = material('#dce6ad', 0.49);
  const vein = material('#a3c875', 0.57);
  for (let i = 0; i < 6; i++) {
    const phase = random() * TAU;
    const angle = i * TAU / 6 + (random() - 0.5) * 0.4;
    const bokchoy = subgroup(group, `bokchoy-${i}`, [Math.sin(angle) * 0.27, (random() - 0.5) * 0.07, Math.cos(angle) * 0.27], angle);
    const sample = (u, v) => {
      const across = u * 2 - 1;
      const width = 0.016 + 0.29 * Math.sin(Math.PI * v) ** 0.7;
      return [across * width, 0.05 + 0.1 * Math.sin(Math.PI * v) - 0.035 * across ** 2 + 0.022 * across ** 2 * Math.sin(v * 16 + phase), -0.12 + v * 0.96];
    };
    const geometry = sheet(sample, 16, 22, 0.013);
    shade(geometry, (x, y, z) => 0.87 + 0.12 * Math.cos(z * 11 + x * 8));
    mesh(bokchoy, 'rounded-bokchoy-blade', geometry, leaf);
    tube(bokchoy, 'pale-bokchoy-stem', [[0, -0.012, -0.48], [0, 0.016, -0.24], [0, 0.065, -0.1], [0, 0.14, 0.22], [0, 0.113, 0.57]], 0.038, stem, 22);
    for (let j = 0; j < 3; j++) {
      const v = 0.23 + j * 0.18;
      for (const side of [-1, 1]) {
        const points = [sample(0.5, v), sample(0.5 + side * 0.22, v + 0.07), sample(0.5 + side * 0.4, v + 0.16)];
        points.forEach((point) => { point[1] += 0.013; });
        tube(bokchoy, `leaf-vein-${j}-${side}`, points, 0.007, vein, 8);
      }
    }
  }
}

function tofu({ group, primary, random }) {
  const golden = material(primary('#e5b869'), 0.71, { side: THREE.DoubleSide, vertexColors: true });
  const bubble = material('#f2cf86', 0.69);
  const pore = material('#b58340', 0.85);
  for (let i = 0; i < 7; i++) {
    const width = 0.53 + random() * 0.2;
    const length = 0.38 + random() * 0.17;
    const phase = random() * TAU;
    const angle = i * 2.399963;
    const radius = 0.56 * Math.sqrt(i / 6);
    const wafer = subgroup(group, `crispy-tofu-sheet-${i}`, [Math.cos(angle) * radius, (random() - 0.5) * 0.16, Math.sin(angle) * radius], random() * TAU);
    const sample = (u, v) => [
      (u - 0.5) * width * (1 + 0.06 * Math.sin(v * 17 + phase)),
      0.012 * Math.sin(u * 6 * Math.PI) * Math.sin(v * 8 * Math.PI) + 0.03 * (u - 0.5) ** 2 + 0.016 * Math.sin(v * 6 + phase),
      (v - 0.5) * length * (1 + 0.07 * Math.cos(u * 14 + phase)),
    ];
    const geometry = sheet(sample, 22, 22, 0.026);
    shade(geometry, (x, y, z) => 0.88 + 0.09 * Math.cos(x * 50) * Math.cos(z * 70));
    mesh(wafer, 'quilted-golden-wafer', geometry, golden);
    for (let j = 0; j < 9; j++) {
      const point = sample(0.1 + random() * 0.8, 0.1 + random() * 0.8);
      point[1] += 0.017;
      const size = 0.011 + random() * 0.015;
      ellipsoid(wafer, j < 6 ? `crisp-bubble-${j}` : `toasted-pore-${j}`, [size, j < 6 ? 0.009 : 0.003, size * 0.75], j < 6 ? bubble : pore, point, 8);
    }
  }
}

function bunBottom({ group, primary, random }) {
  const bread = material(primary('#d59a54'), 0.64, { vertexColors: true });
  const geometry = lathe([
    [0, -0.2], [0.88, -0.2], [1.1, -0.16], [1.19, -0.075],
    [1.2, -0.025], [1.18, 0.055], [1.1, 0.135], [0.89, 0.19], [0, 0.2],
  ]);
  shade(geometry, (x, y, z) => 0.76 + 0.23 * (y + 0.2) / 0.4 + 0.035 * Math.sin(x * 18 + z * 14));
  mesh(group, 'toasted-bottom-bun', geometry, bread);
  const crumb = material('#a97238', 0.87);
  for (let i = 0; i < 22; i++) {
    const [x, z] = diskPoint(random, 0.86);
    const y = 0.2 - Math.hypot(x, z) / 0.89 * 0.01;
    ellipsoid(group, `bread-crumb-pore-${i}`, [0.01 + random() * 0.009, 0.003, 0.012], crumb, [x, y, z], 8);
  }
}

function patty({ group, primary, random }) {
  const phase = random() * TAU;
  const top = (x, z) => 0.16 + 0.008 * Math.sin(x * 15 + phase) * Math.cos(z * 13);
  const geometry = deform(new THREE.CylinderGeometry(1.22, 1.22, 0.32, 64, 3), (x, y, z) => {
    const angle = Math.atan2(z, x);
    const irregular = 1 + 0.014 * Math.sin(angle * 11 + phase) + 0.009 * Math.cos(angle * 19);
    return [x * irregular, y + 0.008 * Math.sin(x * 15 + phase) * Math.cos(z * 13), z * irregular];
  });
  shade(geometry, (x, y, z) => 0.76 + 0.14 * Math.sin(x * 28 + phase) * Math.cos(z * 23) + 0.06 * Math.sin(x * 61 + z * 54));
  mesh(group, 'irregular-browned-patty', geometry, material(primary('#71412a'), 0.83, { vertexColors: true }));
  const char = material('#38231a', 0.94);
  const crust = material('#a06736', 0.78);
  for (let i = 0; i < 38; i++) {
    const [x, z] = diskPoint(random, 1.12);
    const fleck = ellipsoid(group, `seared-crust-${i}`, [0.019 + random() * 0.045, 0.009, 0.014 + random() * 0.022], i % 3 ? char : crust, [x, top(x, z) + 0.004, z], 8);
    fleck.rotation.y = random() * TAU;
  }
}

function cheese({ group, primary }) {
  const geometry = sheet((u, v) => {
    const x = u * 2 - 1;
    const z = v * 2 - 1;
    return [x * 0.95, 0.045 - 0.15 * Math.abs(x * z) ** 3 + 0.012 * Math.sin(u * 3 + v * 4), z * 0.95];
  }, 24, 24, 0.028);
  mesh(group, 'melted-square-cheese', geometry, material(primary('#f5c044'), 0.39, { side: THREE.DoubleSide }));
}

function tomato({ group, primary, random }) {
  const flesh = material(primary('#d8432b'), 0.39);
  const skin = material('#a92519', 0.32);
  const jelly = material('#ef7950', 0.28);
  const seed = material('#f4c076', 0.5);
  const center = material('#e99369', 0.48);
  for (let i = 0; i < 3; i++) {
    const angle = i * TAU / 3 + 0.2;
    const slice = subgroup(group, `tomato-slice-${i}`, [Math.cos(angle) * 0.51, i * 0.035 - 0.035, Math.sin(angle) * 0.51], random() * TAU);
    mesh(slice, 'tomato-red-flesh', new THREE.CylinderGeometry(0.62, 0.62, 0.085, 48), flesh);
    ring(slice, 'tomato-skin-rim', 0.603, 0.013, skin, 0.036);
    ellipsoid(slice, 'tomato-core', [0.14, 0.006, 0.14], center, [0, 0.045, 0]);
    for (let j = 0; j < 5; j++) {
      const a = j * TAU / 5;
      const x = Math.sin(a) * 0.32;
      const z = Math.cos(a) * 0.32;
      const lobe = ellipsoid(slice, `inset-seed-lobe-${j}`, [0.118, 0.007, 0.18], jelly, [x, 0.043, z]);
      lobe.rotation.y = a;
      for (let k = 0; k < 2; k++) {
        const offset = (k - 0.5) * 0.08;
        const pip = ellipsoid(slice, `tomato-seed-${j}-${k}`, [0.017, 0.005, 0.032], seed,
          [x + Math.cos(a) * offset, 0.052, z - Math.sin(a) * offset], 8);
        pip.rotation.y = a + (random() - 0.5) * 0.7;
      }
    }
  }
}

function onion({ group, primary, random }) {
  const white = material(primary('#f1dedb'), 0.44);
  const purple = material('#ab638b', 0.48);
  for (let i = 0; i < 3; i++) {
    const angle = i * TAU / 3 + 0.5;
    const layers = subgroup(group, `onion-ring-group-${i}`, [Math.cos(angle) * 0.55, (i - 1) * 0.035, Math.sin(angle) * 0.55], random() * TAU);
    for (let j = 0; j < 3; j++) {
      const radius = 0.46 - j * 0.105;
      mesh(layers, `onion-flesh-ring-${j}`, lathe([
        [radius - 0.027, -0.033], [radius + 0.027, -0.033],
        [radius + 0.027, 0.033], [radius - 0.027, 0.033], [radius - 0.027, -0.033],
      ], 40), white);
      ring(layers, `purple-onion-skin-${j}`, radius + 0.024, 0.006, purple, 0.031);
    }
  }
}

function lettuce({ group, primary, random }) {
  const leaf = material(primary('#78ad3d'), 0.58, { side: THREE.DoubleSide, vertexColors: true });
  const vein = material('#afd46b', 0.6);
  for (let i = 0; i < 7; i++) {
    const angle = i * TAU / 7 + (random() - 0.5) * 0.2;
    const phase = random() * TAU;
    const blade = subgroup(group, `lettuce-leaf-${i}`, [Math.sin(angle) * 0.21, (random() - 0.5) * 0.055, Math.cos(angle) * 0.21], angle);
    const sample = (u, v) => {
      const across = u * 2 - 1;
      const width = 0.012 + 0.44 * Math.sin(v * Math.PI) ** 0.65;
      return [across * width * (1 + 0.09 * Math.sin(v * 22 + phase)),
        0.02 + 0.08 * Math.sin(v * Math.PI) + 0.085 * across ** 2 * Math.sin(v * 8 * Math.PI + phase) + 0.03 * Math.sin(v * TAU + phase),
        -0.25 + v * 1.36];
    };
    const geometry = sheet(sample, 20, 32, 0.012);
    shade(geometry, (x, y, z) => 0.88 + 0.1 * Math.sin(z * 9 + x * 13 + phase));
    mesh(blade, 'ruffled-lettuce-blade', geometry, leaf);
    const midrib = Array.from({ length: 12 }, (_, j) => {
      const point = sample(0.5, 0.04 + j / 11 * 0.88);
      point[1] += 0.014;
      return point;
    });
    tube(blade, 'lettuce-midrib', midrib, 0.011, vein, 18);
    for (let j = 0; j < 2; j++) {
      for (const side of [-1, 1]) {
        const v = 0.28 + j * 0.24;
        const points = [sample(0.5, v), sample(0.5 + side * 0.22, v + 0.07), sample(0.5 + side * 0.42, v + 0.15)];
        points.forEach((point) => { point[1] += 0.012; });
        tube(blade, `lettuce-side-vein-${j}-${side}`, points, 0.0055, vein, 10);
      }
    }
  }
}

function bunTop({ group, primary, random }) {
  const radius = 1.22;
  const height = 0.7;
  const profile = [[0, -0.2], [radius, -0.2]];
  for (let i = 1; i <= 28; i++) {
    const angle = Math.PI / 2 * (1 - i / 28);
    profile.push([radius * Math.sin(angle), -0.2 + height * Math.cos(angle)]);
  }
  const geometry = lathe(profile, 72);
  shade(geometry, (x, y, z) => 0.7 + 0.27 * Math.sqrt(Math.max(0, (y + 0.2) / height)) + 0.028 * Math.sin(x * 17 + z * 13));
  mesh(group, 'golden-domed-bun', geometry, material(primary('#dca04e'), 0.58, { vertexColors: true }));
  const sesame = material('#f4e4bc', 0.63);
  const toasted = material('#a66c30', 0.81);
  for (let i = 0; i < 82; i++) {
    const [x, z] = diskPoint(random, i < 64 ? 1.1 : 1.16);
    const y = -0.2 + height * Math.sqrt(1 - (x * x + z * z) / (radius * radius));
    const normal = new THREE.Vector3(x / radius ** 2, (y + 0.2) / height ** 2, z / radius ** 2).normalize();
    const isSeed = i < 64;
    const grain = ellipsoid(group, isSeed ? `sesame-seed-${i}` : `toasted-bun-freckle-${i}`,
      isSeed ? [0.024, 0.009, 0.05 + random() * 0.012] : [0.012, 0.003, 0.018],
      isSeed ? sesame : toasted, [x + normal.x * 0.004, y + normal.y * 0.004, z + normal.z * 0.004], 8);
    grain.quaternion.setFromUnitVectors(UP, normal);
    grain.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, random() * TAU));
  }
}

const kitSurface = (primary, finish, fallback) => (FINISHES[finish] ?? FINISHES.satin)(primary(fallback));

// Generic kit: each primitive fits a unit cube, so a layer's scale reads as its size in world units.
function slab({ group, primary, finish }) {
  mesh(group, 'kit-slab', new THREE.BoxGeometry(1, 1, 1), kitSurface(primary, finish, '#c9cdd2'));
}

function cylinderModel({ group, primary, finish }) {
  mesh(group, 'kit-cylinder', new THREE.CylinderGeometry(0.5, 0.5, 1, 48), kitSurface(primary, finish, '#c9cdd2'));
}

function sphereModel({ group, primary, finish }) {
  mesh(group, 'kit-sphere', new THREE.SphereGeometry(0.5, 32, 16), kitSurface(primary, finish, '#c9cdd2'));
}

function dome({ group, primary, finish }) {
  const surface = kitSurface(primary, finish, '#c9cdd2');
  mesh(group, 'kit-dome', new THREE.SphereGeometry(0.5, 32, 16, 0, TAU, 0, Math.PI / 2), surface);
  mesh(group, 'kit-dome-cut-face', new THREE.CylinderGeometry(0.5, 0.5, 0.006, 48), surface);
}

function cone({ group, primary, finish }) {
  mesh(group, 'kit-cone', new THREE.CylinderGeometry(0.18, 0.5, 1, 48), kitSurface(primary, finish, '#c9cdd2'));
}

function ringModel({ group, primary, finish }) {
  const object = mesh(group, 'kit-ring', new THREE.TorusGeometry(0.4, 0.1, 12, 48), kitSurface(primary, finish, '#c9cdd2'));
  object.rotation.x = Math.PI / 2;
}

function capsule({ group, primary, finish }) {
  mesh(group, 'kit-capsule', new THREE.CapsuleGeometry(0.35, 0.3, 8, 24), kitSurface(primary, finish, '#c9cdd2'));
}

const BUILDERS = new Map(Object.entries({
  bowl, broth, noodles, bamboo, peanuts, woodEar, greens, tofu,
  bunBottom, patty, cheese, tomato, onion, lettuce, bunTop,
  slab, cylinder: cylinderModel, sphere: sphereModel, dome, cone, ring: ringModel, capsule,
}));

/** Each result owns its geometry/materials; no renderer or DOM is required. */
export function createFoodModel(type, { color, seed = 1, finish } = {}) {
  const build = BUILDERS.get(type);
  if (!build) throw new Error(`Unknown food model: ${String(type)}`);
  const group = new THREE.Group();
  group.name = type;
  build({ group, random: seededRandom(seed), primary: (fallback) => color ?? fallback, finish });

  // Bowl is foot-anchored; bunTop explicitly keeps its -.2 base / +.5 crown.
  // Other layers center their actual geometry, including small surface details.
  if (type !== 'bowl' && type !== 'bunTop') {
    const bounds = new THREE.Box3().setFromObject(group, true);
    const center = bounds.getCenter(new THREE.Vector3());
    for (const child of group.children) child.position.sub(center);
  }
  group.updateMatrixWorld(true);
  return group;
}
