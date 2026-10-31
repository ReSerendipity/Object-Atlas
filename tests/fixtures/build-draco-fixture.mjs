import draco3d from 'draco3d';
import { writeFile } from 'node:fs/promises';

const size = { x: 0.9, y: 0.35, z: 0.65 };
const faces = [
  { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { normal: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
  { normal: [0, 1, 0], corners: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { normal: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { normal: [0, 0, -1], corners: [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]] },
];
const positions = []; const normals = []; const indices = [];
faces.forEach((face, faceIndex) => {
  const base = positions.length / 3;
  for (const corner of face.corners) {
    positions.push(corner[0] * size.x, corner[1] * size.y, corner[2] * size.z);
    normals.push(...face.normal);
  }
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
});

const encoderModule = await draco3d.createEncoderModule();
const decoderModule = await draco3d.createDecoderModule();
const encoder = new encoderModule.Encoder();
const builder = new encoderModule.MeshBuilder();
const mesh = new encoderModule.Mesh();
const vertexCount = positions.length / 3;
builder.AddFacesToMesh(mesh, indices.length / 3, new Uint32Array(indices));
const positionId = builder.AddFloatAttributeToMesh(mesh, encoderModule.POSITION, vertexCount, 3, new Float32Array(positions));
const normalId = builder.AddFloatAttributeToMesh(mesh, encoderModule.NORMAL, vertexCount, 3, new Float32Array(normals));
encoder.SetEncodingMethod(encoderModule.MESH_EDGEBREAKER_ENCODING);
encoder.SetSpeedOptions(5, 5);
encoder.SetAttributeQuantization(encoderModule.POSITION, 14);
encoder.SetAttributeQuantization(encoderModule.NORMAL, 10);
const encoded = new encoderModule.DracoInt8Array();
const encodedLength = encoder.EncodeMeshToDracoBuffer(mesh, encoded);
if (encodedLength <= 0) throw new Error('Draco encoding failed');
const bytes = new Uint8Array(encodedLength);
for (let i = 0; i < encodedLength; i++) bytes[i] = encoded.GetValue(i) & 0xff;
encoderModule.destroy(encoded); encoderModule.destroy(mesh); encoderModule.destroy(builder); encoderModule.destroy(encoder);

const decoder = new decoderModule.Decoder();
const decodedBuffer = new decoderModule.DecoderBuffer();
decodedBuffer.Init(new Int8Array(bytes), bytes.length);
const decodedMesh = new decoderModule.Mesh();
const status = decoder.DecodeBufferToMesh(decodedBuffer, decodedMesh);
if (!status.ok() || decodedMesh.num_points() !== vertexCount) throw new Error(`Draco roundtrip failed: ${status.error_msg()}`);
decoderModule.destroy(decodedMesh); decoderModule.destroy(decodedBuffer); decoderModule.destroy(decoder);

const min = [Math.min(...positions.filter((_, i) => i % 3 === 0)), Math.min(...positions.filter((_, i) => i % 3 === 1)), Math.min(...positions.filter((_, i) => i % 3 === 2))];
const max = [Math.max(...positions.filter((_, i) => i % 3 === 0)), Math.max(...positions.filter((_, i) => i % 3 === 1)), Math.max(...positions.filter((_, i) => i % 3 === 2))];
const json = {
  asset: { version: '2.0', generator: 'Object Atlas Draco fixture' },
  extensionsUsed: ['KHR_draco_mesh_compression'],
  extensionsRequired: ['KHR_draco_mesh_compression'],
  scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: '压缩外壳' }],
  meshes: [{ primitives: [{
    attributes: { POSITION: 0, NORMAL: 1 }, material: 0, mode: 4,
    extensions: { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: positionId, NORMAL: normalId } } },
  }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.82, 0.4, 0.16, 1], metallicFactor: 0.3, roughnessFactor: 0.45 } }],
  accessors: [
    { componentType: 5126, count: vertexCount, type: 'VEC3', min, max },
    { componentType: 5126, count: vertexCount, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
  ],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bytes.length }],
  buffers: [{ byteLength: Math.ceil(bytes.length / 4) * 4 }],
};
let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
const paddedJson = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4); paddedJson.fill(0x20); paddedJson.set(jsonBytes);
const paddedBin = new Uint8Array(Math.ceil(bytes.length / 4) * 4); paddedBin.set(bytes);
const total = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
const glb = new Uint8Array(total);
const view = new DataView(glb.buffer);
view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
view.setUint32(12, paddedJson.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(paddedJson, 20);
const binOffset = 20 + paddedJson.length;
view.setUint32(binOffset, paddedBin.length, true); view.setUint32(binOffset + 4, 0x004e4942, true); glb.set(paddedBin, binOffset + 8);
await writeFile(new URL('./draco-cube.glb', import.meta.url), glb);
console.log({ vertices: vertexCount, faces: indices.length / 3, dracoBytes: bytes.length, glbBytes: total, positionId, normalId });
