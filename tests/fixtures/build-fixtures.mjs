import { writeFile } from 'node:fs/promises';

const cube = (hx, hy, hz) => {
  const faces = [
    [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, -hz], [hx, hy, hz], [hx, -hy, hz], [1, 0, 0]],
    [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz], [-1, 0, 0]],
    [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]],
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]],
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
    [[-hx, hy, -hz], [hx, hy, -hz], [hx, -hy, -hz], [-hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz], [0, 0, -1]],
  ];
  const positions = new Float32Array(36 * 3);
  const normals = new Float32Array(36 * 3);
  faces.forEach((face, faceIndex) => {
    for (let vertex = 0; vertex < 6; vertex++) {
      positions.set(face[vertex], (faceIndex * 6 + vertex) * 3);
      normals.set(face[6], (faceIndex * 6 + vertex) * 3);
    }
  });
  return { positions, normals };
};

const cubeArrays = (center, size) => {
  const faces = [
    [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], [1, 0, 0]],
    [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1], [-1, 0, 0]],
    [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], [0, 1, 0]],
    [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [0, -1, 0]],
    [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [0, 0, 1]],
    [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1], [0, 0, -1]],
  ];
  const positions = []; const normals = [];
  for (const face of faces) {
    for (const vertex of [0, 1, 2, 0, 2, 3]) {
      positions.push(center[0] + face[vertex][0] * size[0], center[1] + face[vertex][1] * size[1], center[2] + face[vertex][2] * size[2]);
      normals.push(...face[4]);
    }
  }
  return { positions, normals };
};

const makeSingleMeshGlb = (name, centers, size) => {
  const arrays = centers.map(center => cubeArrays(center, size));
  const positions = new Float32Array(arrays.flatMap(item => item.positions));
  const normals = new Float32Array(arrays.flatMap(item => item.normals));
  const positionBytes = new Uint8Array(positions.buffer); const normalBytes = new Uint8Array(normals.buffer);
  const paddedBin = new Uint8Array(Math.ceil((positionBytes.length + normalBytes.length) / 4) * 4);
  paddedBin.set(positionBytes); paddedBin.set(normalBytes, positionBytes.length);
  const xs = [...positions.filter((_, i) => i % 3 === 0)]; const ys = [...positions.filter((_, i) => i % 3 === 1)]; const zs = [...positions.filter((_, i) => i % 3 === 2)];
  const json = {
    asset: { version: '2.0', generator: 'Object Atlas island fixture' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.3, 0.55, 0.62, 1], metallicFactor: 0.2, roughnessFactor: 0.5 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positionBytes.length }, { buffer: 0, byteOffset: positionBytes.length, byteLength: normalBytes.length }],
    buffers: [{ byteLength: paddedBin.length }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJson = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4); paddedJson.fill(0x20); paddedJson.set(jsonBytes);
  const total = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
  const glb = new Uint8Array(total); const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, paddedJson.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(paddedJson, 20);
  const binOffset = 20 + paddedJson.length; view.setUint32(binOffset, paddedBin.length, true); view.setUint32(binOffset + 4, 0x004e4942, true); glb.set(paddedBin, binOffset + 8);
  return glb;
};

const makeSkinnedAnimatedGlb = () => {
  const { positions, normals } = cubeArrays([0, 0, 0], [0.8, 0.4, 0.6]);
  const positionArray = new Float32Array(positions); const normalArray = new Float32Array(normals);
  const vertexCount = positionArray.length / 3;
  const joints = new Uint16Array(vertexCount * 4); const weights = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) weights[i * 4] = 1;
  const inverseBind = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const times = new Float32Array([0, 1.5]);
  const rotations = new Float32Array([0, 0, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2]);
  const chunks = [positionArray, normalArray, joints, weights, inverseBind, times, rotations];
  const views = []; let offset = 0; const bytes = [];
  for (const chunk of chunks) {
    const raw = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    views.push({ buffer: 0, byteOffset: offset, byteLength: raw.byteLength });
    bytes.push(raw); offset += raw.byteLength;
    const pad = (4 - raw.byteLength % 4) % 4; if (pad) { bytes.push(new Uint8Array(pad)); offset += pad; }
  }
  const bin = new Uint8Array(offset); let cursor = 0; bytes.forEach(part => { bin.set(part, cursor); cursor += part.byteLength; });
  const xs = [...positionArray.filter((_, i) => i % 3 === 0)]; const ys = [...positionArray.filter((_, i) => i % 3 === 1)]; const zs = [...positionArray.filter((_, i) => i % 3 === 2)];
  const json = {
    asset: { version: '2.0', generator: 'Object Atlas skinned fixture' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, skin: 0, name: '蒙皮外壳' }, { name: '旋转骨骼' }],
    skins: [{ joints: [1], inverseBindMatrices: 4, skeleton: 1 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.3, 0.56, 0.62, 1], metallicFactor: 0.25, roughnessFactor: 0.45 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] },
      { bufferView: 1, componentType: 5126, count: vertexCount, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
      { bufferView: 2, componentType: 5123, count: vertexCount, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: vertexCount, type: 'VEC4' },
      { bufferView: 4, componentType: 5126, count: 1, type: 'MAT4' },
      { bufferView: 5, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1.5] },
      { bufferView: 6, componentType: 5126, count: 2, type: 'VEC4' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.byteLength }],
    animations: [{ name: '旋转演示', samplers: [{ input: 5, output: 6, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }] }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJson = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4); paddedJson.fill(0x20); paddedJson.set(jsonBytes);
  const total = 12 + 8 + paddedJson.length + 8 + bin.length;
  const glb = new Uint8Array(total); const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, paddedJson.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(paddedJson, 20);
  const binOffset = 20 + paddedJson.length; view.setUint32(binOffset, bin.length, true); view.setUint32(binOffset + 4, 0x004e4942, true); glb.set(bin, binOffset + 8);
  return glb;
};

const makeGlb = (nodes, extraJson = {}) => {
  const geometry = cube(0.8, 0.25, 0.55);
  const positionBytes = new Uint8Array(geometry.positions.buffer);
  const normalBytes = new Uint8Array(geometry.normals.buffer);
  const bin = new Uint8Array(positionBytes.length + normalBytes.length);
  bin.set(positionBytes); bin.set(normalBytes, positionBytes.length);
  const paddedBin = new Uint8Array(Math.ceil(bin.length / 4) * 4); paddedBin.set(bin);
  const json = {
    asset: { version: '2.0', generator: 'Object Atlas fixture' },
    scene: 0, scenes: [{ nodes: nodes.map((_, index) => index) }],
    nodes: nodes.map((node, index) => ({ mesh: index, name: node.name, translation: node.translation })),
    meshes: nodes.map((_, index) => ({ name: `mesh-${index}`, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: index }] })),
    materials: nodes.map(node => ({ name: `${node.name}-material`, pbrMetallicRoughness: { baseColorFactor: node.color, metallicFactor: 0.35, roughnessFactor: 0.48 } })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-0.8, -0.25, -0.55], max: [0.8, 0.25, 0.55] },
      { bufferView: 1, componentType: 5126, count: 36, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: normalBytes.length, target: 34962 },
    ],
    buffers: [{ byteLength: paddedBin.length }],
    ...extraJson,
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJson = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4); paddedJson.fill(0x20); paddedJson.set(jsonBytes);
  const total = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
  const output = new Uint8Array(total);
  const view = new DataView(output.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, paddedJson.length, true); view.setUint32(16, 0x4e4f534a, true); output.set(paddedJson, 20);
  const binOffset = 20 + paddedJson.length;
  view.setUint32(binOffset, paddedBin.length, true); view.setUint32(binOffset + 4, 0x004e4942, true); output.set(paddedBin, binOffset + 8);
  return output;
};

const colors = { shell: [0.86, 0.46, 0.17, 1], cell: [0.16, 0.55, 0.62, 1], base: [0.23, 0.24, 0.27, 1] };
await writeFile(new URL('./multi-part.glb', import.meta.url), makeGlb([
  { name: '外壳', translation: [0, -0.56, 0], color: colors.shell },
  { name: '能量舱', translation: [0.16, 0, 0.08], color: colors.cell },
  { name: '底座', translation: [-0.12, 0.56, 0], color: colors.base },
]));
await writeFile(new URL('./single-shell.glb', import.meta.url), makeGlb([{ name: '外壳', translation: [0, 0, 0], color: colors.shell }]));
await writeFile(new URL('./single-battery.glb', import.meta.url), makeGlb([{ name: '能量舱', translation: [0, 0, 0], color: colors.cell }]));
await writeFile(new URL('./external-resource.glb', import.meta.url), makeGlb([{ name: '外壳', translation: [0, 0, 0], color: colors.shell }], { images: [{ uri: 'https://example.invalid/texture.png' }] }));
await writeFile(new URL('./meshopt-required.glb', import.meta.url), makeGlb([{ name: '外壳', translation: [0, 0, 0], color: colors.shell }], { extensionsRequired: ['EXT_meshopt_compression'], extensionsUsed: ['EXT_meshopt_compression'] }));
await writeFile(new URL('./ktx2-required.glb', import.meta.url), makeGlb([{ name: '外壳', translation: [0, 0, 0], color: colors.shell }], { extensionsRequired: ['KHR_texture_basisu'], extensionsUsed: ['KHR_texture_basisu'] }));
const manyParts = count => {
  const palette = [colors.shell, colors.cell, colors.base, [0.55, 0.72, 0.34, 1]];
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) => ({
    name: `组件 ${String(i + 1).padStart(3, '0')}`,
    translation: [(i % columns - (columns - 1) / 2) * 1.7, (Math.floor(i / columns) - (Math.ceil(count / columns) - 1) / 2) * 0.95, 0],
    color: palette[i % palette.length],
  }));
};
await writeFile(new URL('./many-parts-128.glb', import.meta.url), makeGlb(manyParts(128)));
await writeFile(new URL('./single-mesh-two-islands.glb', import.meta.url), makeSingleMeshGlb('焊接外壳', [[-1.3, 0, 0], [1.3, 0, 0]], [0.75, 0.35, 0.65]));
await writeFile(new URL('./skinned-animated.glb', import.meta.url), makeSkinnedAnimatedGlb());
await writeFile(new URL('./many-parts-129.glb', import.meta.url), makeGlb(manyParts(129)));
console.log('fixtures written');
