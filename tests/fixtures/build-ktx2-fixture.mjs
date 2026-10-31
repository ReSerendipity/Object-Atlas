import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const size = 8;
const pixels = Buffer.alloc(size * size * 3);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const offset = (y * size + x) * 3;
  const color = ((x < size / 2) ^ (y < size / 2)) ? [220, 120, 45] : [40, 150, 160];
  pixels[offset] = color[0]; pixels[offset + 1] = color[1]; pixels[offset + 2] = color[2];
}
const png = await sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
const ktx2 = await encodeToKTX2(new Uint8Array(png), {
  isUASTC: true, generateMipmap: false,
  imageDecoder: async buffer => {
    const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  },
});

const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
const chunks = [
  { data: new Uint8Array(positions.buffer), target: 34962 },
  { data: new Uint8Array(normals.buffer), target: 34962 },
  { data: new Uint8Array(uvs.buffer), target: 34962 },
  { data: new Uint8Array(indices.buffer), target: 34963 },
  { data: ktx2 },
];
const views = []; const bytes = []; let offset = 0;
for (const chunk of chunks) {
  views.push({ buffer: 0, byteOffset: offset, byteLength: chunk.data.byteLength, ...(chunk.target ? { target: chunk.target } : {}) });
  bytes.push(chunk.data); offset += chunk.data.byteLength;
  const pad = (4 - chunk.data.byteLength % 4) % 4;
  if (pad) { bytes.push(new Uint8Array(pad)); offset += pad; }
}
const bin = new Uint8Array(offset); let cursor = 0; for (const part of bytes) { bin.set(part, cursor); cursor += part.byteLength; }

const json = {
  asset: { version: '2.0', generator: 'Object Atlas KTX2 fixture' },
  extensionsUsed: ['KHR_texture_basisu'], extensionsRequired: ['KHR_texture_basisu'],
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'KTX2 面板' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  materials: [{ name: '棋盘贴图', doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.55 } }],
  textures: [{ sampler: 0, source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
  images: [{ bufferView: 4, mimeType: 'image/ktx2' }],
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] },
    { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 1] },
    { bufferView: 2, componentType: 5126, count: 4, type: 'VEC2', min: [0, 0], max: [1, 1] },
    { bufferView: 3, componentType: 5123, count: 6, type: 'SCALAR' },
  ],
  bufferViews: views, buffers: [{ byteLength: bin.byteLength }],
};
const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
const paddedJson = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4); paddedJson.fill(0x20); paddedJson.set(jsonBytes);
const total = 12 + 8 + paddedJson.length + 8 + bin.length;
const glb = new Uint8Array(total); const view = new DataView(glb.buffer);
view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
view.setUint32(12, paddedJson.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(paddedJson, 20);
const binOffset = 20 + paddedJson.length; view.setUint32(binOffset, bin.length, true); view.setUint32(binOffset + 4, 0x004e4942, true); glb.set(bin, binOffset + 8);
await writeFile(new URL('./ktx2-textured.glb', import.meta.url), glb);
console.log({ pngBytes: png.length, ktx2Bytes: ktx2.length, glbBytes: glb.length });