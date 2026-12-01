import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { MAX_PARTS } from './limits.js';

export const MAX_GLB_BYTES = 60 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_ASSETS = 12;
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
const MAX_TRIANGLES = 2_000_000;
const TARGET_SINGLE = 3.8;
const TARGET_MULTI = 1.7;
const KTX2_CACHE_PATH = 'atlas-inline-basis/';
const assetIdPattern = /^[a-zA-Z0-9_-]{1,48}$/;
let inlineDracoLoader;
let inlineKTX2Loader;

const decodeBase64 = value => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
};

const getKTX2Loader = renderer => {
  if (inlineKTX2Loader) return inlineKTX2Loader;
  const script = globalThis.__ATLAS_BASIS_JS__;
  const wasm = globalThis.__ATLAS_BASIS_WASM__;
  if (typeof script !== 'string' || !script || typeof wasm !== 'string' || !wasm) throw new Error('当前页面未内联 KTX2 解码器，请重新构建页面');
  if (!renderer?.extensions) throw new Error('KTX2 贴图需要先绑定当前 3D 渲染器');
  THREE.Cache.enabled = true;
  THREE.Cache.add(`file:${KTX2_CACHE_PATH}basis_transcoder.js`, script);
  THREE.Cache.add(`file:${KTX2_CACHE_PATH}basis_transcoder.wasm`, decodeBase64(wasm));
  const loader = new KTX2Loader();
  loader.setTranscoderPath(KTX2_CACHE_PATH);
  loader.setWorkerLimit(2);
  loader.detectSupport(renderer);
  inlineKTX2Loader = loader;
  return loader;
};

const getDracoLoader = () => {
  if (inlineDracoLoader) return inlineDracoLoader;
  const decoder = globalThis.__ATLAS_DRACO_DECODER__;
  if (typeof decoder !== 'string' || !decoder) throw new Error('当前页面未内联 Draco 解码器，请重新构建页面');
  class InlineDracoLoader extends DRACOLoader {
    _loadLibrary(url, responseType) {
      if (url === 'draco_decoder.js') return Promise.resolve(decoder);
      return super._loadLibrary(url, responseType);
    }
  }
  inlineDracoLoader = new InlineDracoLoader();
  inlineDracoLoader.setDecoderConfig({ type: 'js' });
  inlineDracoLoader.setWorkerLimit(1);
  return inlineDracoLoader;
};

const hasMesh = node => {
  let found = false;
  node.traverse(child => { if (child.isMesh) found = true; });
  return found;
};
const pathOf = (root, node) => {
  const indices = [];
  let current = node;
  while (current && current !== root) {
    const parent = current.parent;
    if (!parent) return '';
    indices.unshift(parent.children.indexOf(current));
    current = parent;
  }
  return indices.join('/');
};
const branchParts = node => {
  const children = node.children.filter(hasMesh);
  if (!children.length) return [node];
  if (children.length === 1) {
    const deeper = branchParts(children[0]);
    return deeper.length > 1 ? deeper : [node];
  }
  return children;
};
const splitMeshGeometry = mesh => {
  if (!mesh.isMesh || mesh.isSkinnedMesh || Array.isArray(mesh.material)) return null;
  const geometry = mesh.geometry;
  if (!geometry?.attributes?.position || (geometry.morphAttributes && Object.keys(geometry.morphAttributes).length)) return null;
  if (Object.values(geometry.attributes).some(attribute => attribute.isInterleavedBufferAttribute)) return null;
  const position = geometry.attributes.position; const index = geometry.index;
  const triangleCount = Math.floor((index ? index.count : position.count) / 3);
  if (triangleCount < 2) return null;
  const weldedIds = new Int32Array(position.count); const weldedMap = new Map(); let weldedCount = 0;
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;
    if (!weldedMap.has(key)) weldedMap.set(key, weldedCount++);
    weldedIds[i] = weldedMap.get(key);
  }
  if (weldedCount < 2) return null;
  const parent = new Int32Array(weldedCount); for (let i = 0; i < weldedCount; i++) parent[i] = i;
  const find = value => { let root = value; while (parent[root] !== root) root = parent[root]; while (parent[value] !== value) { const next = parent[value]; parent[value] = root; value = next; } return root; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const vertexAt = (triangle, corner) => index ? index.getX(triangle * 3 + corner) : triangle * 3 + corner;
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const a = weldedIds[vertexAt(triangle, 0)]; const b = weldedIds[vertexAt(triangle, 1)]; const c = weldedIds[vertexAt(triangle, 2)];
    union(a, b); union(b, c);
  }
  const islands = new Map();
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const root = find(weldedIds[vertexAt(triangle, 0)]);
    if (!islands.has(root)) islands.set(root, []);
    islands.get(root).push(triangle);
  }
  if (islands.size < 2 || islands.size > MAX_PARTS) return null;
  return [...islands.values()].map(triangles => {
    const sequence = [];
    triangles.forEach(triangle => { for (let corner = 0; corner < 3; corner++) sequence.push(vertexAt(triangle, corner)); });
    const piece = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const data = new attribute.array.constructor(sequence.length * attribute.itemSize);
      sequence.forEach((source, target) => { for (let component = 0; component < attribute.itemSize; component++) data[target * attribute.itemSize + component] = attribute.array[source * attribute.itemSize + component]; });
      piece.setAttribute(name, new THREE.BufferAttribute(data, attribute.itemSize, attribute.normalized));
    }
    piece.computeBoundingBox(); piece.computeBoundingSphere();
    return piece;
  });
};

const splitSingleMeshPart = found => {
  if (found.length !== 1) return false;
  const meshes = []; found[0].node.traverse(object => { if (object.isMesh) meshes.push(object); });
  if (meshes.length !== 1) return false;
  const mesh = meshes[0]; const pieces = splitMeshGeometry(mesh);
  if (!pieces) return false;
  const parent = mesh.parent;
  const groups = pieces.map((geometry, index) => {
    const group = new THREE.Group(); group.name = `${mesh.name || '部件'} ${String(index + 1).padStart(2, '0')}`;
    group.position.copy(mesh.position); group.quaternion.copy(mesh.quaternion); group.scale.copy(mesh.scale);
    const child = new THREE.Mesh(geometry, mesh.material); child.name = group.name;
    child.castShadow = mesh.castShadow; child.receiveShadow = mesh.receiveShadow;
    group.add(child); return group;
  });
  parent.remove(mesh); groups.forEach(group => parent.add(group)); parent.updateMatrixWorld(true);
  return true;
};

const fileTitle = fileName => String(fileName || '').replace(/^.*[\\/]/, '').replace(/\.glb$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || '模型';
const groupOf = (node, root, fallback) => {
  let current = node.parent;
  while (current && current !== root) {
    const name = String(current.name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (name) return name;
    current = current.parent;
  }
  return fallback;
};

export function listPartNodes(root) {
  if (!root || !root.isObject3D) throw new Error('GLB 场景无效');
  root.updateMatrixWorld(true);
  let candidates = root.children.filter(hasMesh);
  if (!candidates.length && hasMesh(root)) candidates = [root];
  if (candidates.length === 1) candidates = branchParts(candidates[0]);
  return candidates.map((node, index) => ({ node, path: pathOf(root, node), name: String(node.name || '').trim() || `部件 ${String(index + 1).padStart(2, '0')}` }));
}

const colorOf = node => {
  let color = '#aebfc6';
  node.traverse(child => {
    if (!child.isMesh) return;
    const material = Array.isArray(child.material) ? child.material[0] : child.material;
    if (material?.color && color === '#aebfc6') color = `#${material.color.getHexString()}`;
  });
  return color;
};

const readAsBytes = buffer => buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

const validGlb = buffer => {
  if (!(buffer instanceof ArrayBuffer) && !ArrayBuffer.isView(buffer)) return false;
  const bytes = readAsBytes(buffer);
  if (bytes.byteLength < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === bytes.byteLength;
};

const inspectGlb = buffer => {
  if (!validGlb(buffer)) throw new Error('不是有效的 GLB 2.0 文件，或文件头已损坏');
  const bytes = readAsBytes(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  let offset = 12;
  let chunkIndex = 0;
  let jsonCount = 0;
  let binCount = 0;
  let json;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) throw new Error('GLB 的 chunk 头已损坏');
    const chunkLength = view.getUint32(offset, true); offset += 4;
    const chunkType = view.getUint32(offset, true); offset += 4;
    if (chunkLength % 4 !== 0) throw new Error('GLB 的 chunk 长度必须按 4 字节对齐');
    if (offset + chunkLength > bytes.byteLength) throw new Error('GLB 的 chunk 数据已损坏');
    if (chunkIndex === 0 && chunkType !== 0x4e4f534a) throw new Error('GLB 的第一个 chunk 必须是 JSON');
    if (chunkType === 0x4e4f534a) {
      jsonCount += 1;
      if (jsonCount > 1) throw new Error('GLB 包含重复的 JSON chunk');
      try { json = JSON.parse(decoder.decode(bytes.subarray(offset, offset + chunkLength))); }
      catch { throw new Error('GLB 的 JSON 清单无法解析'); }
    } else if (chunkType === 0x004e4942) {
      binCount += 1;
      if (binCount > 1) throw new Error('GLB 包含重复的 BIN chunk');
    }
    offset += chunkLength;
    chunkIndex += 1;
  }
  if (jsonCount !== 1 || !json || typeof json !== 'object' || Array.isArray(json)) throw new Error('GLB 必须包含唯一的 JSON 清单');
  for (const key of ['buffers', 'images', 'bufferViews', 'accessors', 'meshes', 'nodes', 'scenes', 'materials', 'textures', 'samplers', 'animations', 'skins', 'cameras']) {
    if (json[key] !== undefined && !Array.isArray(json[key])) throw new Error(`GLB 的 ${key} 必须是数组`);
  }
  const external = [];
  (json.buffers ?? []).forEach((resource, index) => {
    if (!resource || typeof resource !== 'object' || Array.isArray(resource)) throw new Error('GLB 的 buffer 清单无效');
    if (resource.uri === undefined) {
      if (index === 0 && binCount !== 1) throw new Error('GLB 缓冲必须内嵌在 BIN chunk 中');
    } else if (typeof resource.uri !== 'string' || !/^data:/i.test(resource.uri)) external.push(resource.uri);
  });
  (json.images ?? []).forEach(resource => {
    if (!resource || typeof resource !== 'object' || Array.isArray(resource)) throw new Error('GLB 的 image 清单无效');
    if (resource.uri === undefined && resource.bufferView === undefined) throw new Error('GLB 贴图必须内嵌');
    else if (resource.uri !== undefined && (typeof resource.uri !== 'string' || !/^data:/i.test(resource.uri))) external.push(resource.uri);
  });
  if (external.length) throw new Error('GLB 引用了外部资源；请导出为贴图与缓冲全部内嵌的 GLB，页面不会联网加载外部资源');
  const accessors = json.accessors ?? [];
  let triangles = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of Array.isArray(mesh?.primitives) ? mesh.primitives : []) {
      const accessor = primitive.indices === undefined || primitive.indices === null ? accessors[primitive.attributes?.POSITION] : accessors[primitive.indices];
      if (!Number.isFinite(accessor?.count)) continue;
      const mode = primitive.mode ?? 4;
      triangles += mode === 4 ? Math.floor(accessor.count / 3) : mode === 5 || mode === 6 ? Math.max(0, accessor.count - 2) : 0;
    }
  }
  if (triangles > MAX_TRIANGLES) throw new Error('GLB 网格面数超过 200 万，当前 MVP 无法流畅拆解');
  return json;
};

export class AssetLibrary {
  constructor() {
    this.entries = new Map();
    this.counter = 0;
    this.bytes = 0;
    this.renderer = null;
  }

  get size() { return this.entries.size; }

  setRenderer(renderer) {
    this.renderer = renderer || null;
    return this;
  }

  removeEntry(id) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.bytes = Math.max(0, this.bytes - entry.buffer.byteLength);
    this.entries.delete(id);
  }

  nextId() {
    this.counter += 1;
    return `asset-${Date.now().toString(36)}-${this.counter.toString(36)}`;
  }

  async importFiles(files, { onProgress, signal } = {}) {
    const list = Array.from(files || []);
    const aborted = () => { if (signal?.aborted) { const error = new Error('已取消 GLB 导入'); error.name = 'AbortError'; throw error; } };
    if (!list.length) throw new Error('请选择至少一个 GLB 文件');
    if (list.length > MAX_FILES) throw new Error(`一次最多导入 ${MAX_FILES} 个 GLB 文件`);
    for (const file of list) {
      if (!/\.glb$/i.test(file.name || '')) throw new Error('仅支持 .glb 文件；含外部贴图的 .gltf 请先打包为 GLB');
      if (Number(file.size) > MAX_GLB_BYTES) throw new Error('单个 GLB 文件不能超过 60 MB');
    }
    const fileNames = list.map(file => String(file.name || 'asset.glb'));
    const parts = [];
    const added = [];
    try {
      aborted();
      for (let index = 0; index < list.length; index++) {
        const file = list[index];
        await onProgress?.({ current: index + 1, total: list.length, fileName: file.name });
        aborted();
        const buffer = await file.arrayBuffer();
        aborted();
        if (buffer.byteLength > MAX_GLB_BYTES) throw new Error('单个 GLB 文件不能超过 60 MB');
        const entry = await this.registerGlb({ fileName: file.name, buffer, target: list.length > 1 ? TARGET_MULTI : TARGET_SINGLE });
        added.push(entry.id);
        aborted();
        for (const part of entry.parts) {
          parts.push({ assetId: entry.id, node: part.path, name: part.name, center: part.center, size: part.size, color: part.color, group: list.length > 1 ? fileTitle(file.name) : part.group });
        }
        if (parts.length > MAX_PARTS) throw new Error(`检测到超过 ${MAX_PARTS} 个部件；请合并小部件后重试`);
      }
    } catch (error) {
      added.forEach(id => this.removeEntry(id));
      throw error;
    }
    return { parts, fileNames, animated: [...this.entries.values()].some(entry => added.includes(entry.id) && entry.animations.length), entries: [...this.entries.values()].filter(entry => added.includes(entry.id)) };
  }

  async registerGlb({ fileName, buffer, target = TARGET_SINGLE, id: forcedId = null }) {
    if (!Number.isFinite(target) || target < 0.1 || target > 10) throw new Error('GLB 标准化尺寸无效');
    if (forcedId !== null && (!assetIdPattern.test(forcedId) || this.entries.has(forcedId))) throw new Error('本地资产标识无效或重复');
    if (this.entries.size >= MAX_ASSETS) throw new Error(`本次会话最多加载 ${MAX_ASSETS} 个 3D 资产，请刷新页面后继续`);
    if (this.bytes + buffer.byteLength > MAX_TOTAL_BYTES) throw new Error('本次会话 3D 资产总大小不能超过 60 MB，请刷新页面后继续');
    const info = inspectGlb(buffer);
    const declared = [...(info.extensionsRequired || []), ...(info.extensionsUsed || [])];
    const ktx2Loader = declared.includes('KHR_texture_basisu') ? getKTX2Loader(this.renderer) : null;
    let gltf;
    try {
      const data = buffer instanceof ArrayBuffer ? buffer.slice(0) : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      const manager = new THREE.LoadingManager();
      manager.setURLModifier(url => {
        if (/^(?:data:|blob:)/i.test(url)) return url;
        throw new Error('GLB 不允许加载外部资源');
      });
      const loader = new GLTFLoader(manager);
      if (declared.includes('KHR_draco_mesh_compression')) loader.setDRACOLoader(getDracoLoader());
      if (declared.includes('EXT_meshopt_compression')) {
        await MeshoptDecoder.ready;
        loader.setMeshoptDecoder(MeshoptDecoder);
      }
      if (ktx2Loader) loader.setKTX2Loader(ktx2Loader);
      gltf = await loader.parseAsync(data, '');
    } catch {
      throw new Error('GLB 解析失败：文件损坏、缺少贴图或使用了未支持的压缩扩展');
    }
    if (!gltf.scene || !hasMesh(gltf.scene)) throw new Error('GLB 中没有可显示的网格');
    const animations = Array.isArray(gltf.animations) ? gltf.animations : [];
    let found;
    if (animations.length) {
      found = [{ node: gltf.scene, path: '*', name: fileTitle(fileName) }];
    } else {
      found = listPartNodes(gltf.scene);
      if (!found.length) throw new Error('GLB 中没有可拆解的部件');
      if (found.length === 1 && splitSingleMeshPart(found)) found = listPartNodes(gltf.scene);
    }
    if (found.length > MAX_PARTS) throw new Error(`单个文件检测到 ${found.length} 个部件，超过 ${MAX_PARTS} 个上限`);
    const boxes = found.map(part => new THREE.Box3().setFromObject(part.node, true));
    if (boxes.some(box => box.isEmpty())) throw new Error('GLB 中存在空部件，无法计算尺寸');
    const overall = new THREE.Box3();
    boxes.forEach(box => overall.union(box));
    const overallCenter = overall.getCenter(new THREE.Vector3());
    const dimensions = overall.getSize(new THREE.Vector3());
    const maxDim = Math.max(dimensions.x, dimensions.y, dimensions.z);
    if (!Number.isFinite(maxDim) || maxDim < 1e-6) throw new Error('GLB 尺寸无效');
    const scale = target / maxDim;
    const id = forcedId || this.nextId();
    const fallbackGroup = fileTitle(fileName);
    const parts = found.map((part, index) => {
      const box = boxes[index];
      const center = box.getCenter(new THREE.Vector3()).sub(overallCenter).multiplyScalar(scale);
      const size = box.getSize(new THREE.Vector3()).multiplyScalar(scale);
      return { path: part.path, node: part.node, name: part.name, color: colorOf(part.node), center: center.toArray(), size: size.toArray(), group: groupOf(part.node, gltf.scene, fallbackGroup) };
    });
    const entry = { id, fileName: String(fileName || 'asset.glb').slice(0, 120), mime: 'model/gltf-binary', buffer: new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer instanceof ArrayBuffer ? 0 : buffer.byteOffset, buffer.byteLength), root: gltf.scene, scale, target, animations, parts };
    this.entries.set(id, entry);
    this.bytes += entry.buffer.byteLength;
    return entry;
  }

  async registerBundleAssets(assets) {
    if (!Array.isArray(assets) || !assets.length) throw new Error('场景包缺少资产');
    if (this.entries.size + assets.length > MAX_ASSETS) throw new Error(`本次会话最多加载 ${MAX_ASSETS} 个 3D 资产，请刷新页面后继续`);
    const mapping = new Map();
    const added = [];
    try {
      for (const asset of assets) {
        if (mapping.has(asset.id)) continue;
        const entry = await this.registerGlb({ fileName: asset.fileName, buffer: asset.buffer, target: asset.target ?? TARGET_SINGLE });
        mapping.set(asset.id, entry.id);
        added.push(entry.id);
      }
      return mapping;
    } catch (error) {
      added.forEach(id => this.removeEntry(id));
      throw error;
    }
  }

  async restoreAssets(records) {
    const restored = new Set();
    for (const record of records || []) {
      if (!record?.id || !assetIdPattern.test(record.id)) continue;
      if (this.entries.has(record.id)) { restored.add(record.id); continue; }
      await this.registerGlb({ id: record.id, fileName: record.fileName, buffer: record.buffer, target: record.target });
      restored.add(record.id);
    }
    return restored;
  }

  createInstance(ref) {
    const entry = this.entries.get(ref?.id);
    if (!entry) throw new Error('找不到该展品引用的 GLB 资产，请重新导入场景包');
    const whole = ref.node === '*';
    const part = entry.parts.find(item => item.path === ref.node);
    if (!part) throw new Error('场景包与 GLB 的部件路径不匹配，请重新导入');
    const clone = whole ? cloneSkeleton(entry.root) : part.node.clone(true);
    if (!whole) {
      clone.matrix.copy(part.node.matrixWorld);
      clone.matrix.decompose(clone.position, clone.quaternion, clone.scale);
      clone.matrixAutoUpdate = true;
    }
    clone.traverse(child => {
      if (!child.isMesh) return;
      child.geometry = child.geometry.clone();
      child.material = Array.isArray(child.material) ? child.material.map(material => material.clone()) : child.material.clone();
      child.castShadow = true; child.receiveShadow = true;
    });
    const scaled = new THREE.Group(); scaled.scale.setScalar(entry.scale); scaled.add(clone);
    const wrapper = new THREE.Group(); wrapper.add(scaled); wrapper.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(wrapper);
    const center = bounds.getCenter(new THREE.Vector3());
    scaled.position.sub(center);
    if (whole) wrapper.userData.animationClips = entry.animations.map(clip => clip.clone());
    return wrapper;
  }

  getAssetsFor(recipe) {
    const ids = [...new Set(recipe.layers.filter(layer => layer.model === 'glb').map(layer => layer.asset?.id).filter(Boolean))];
    return ids.map(id => {
      const entry = this.entries.get(id);
      if (!entry) throw new Error('当前展品缺少可导出的 GLB 资产');
      return { id, fileName: entry.fileName, mime: entry.mime, target: entry.target, buffer: entry.buffer };
    });
  }
}
