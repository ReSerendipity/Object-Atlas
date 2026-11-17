import { MAX_PARTS, MAX_POSITION } from './limits.js';

const MAX_ASSETS = 12;
const GOLDEN = Math.PI * 2 * 0.381966;
const assetIdPattern = /^[a-zA-Z0-9_-]{1,48}$/;
const nodePattern = /^(?:\*|(0|[1-9]\d*)(\/(0|[1-9]\d*))*)$/;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const zero = value => Math.abs(value) < 1e-12 ? 0 : value;
const clampNumber = (value, size) => zero(clamp(Number.isFinite(value) ? value : 0, -size, size));
const finite = (value, label) => {
  if (!Number.isFinite(value)) throw new Error(`${label} 包含无效数值`);
  return value;
};
const color = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : '#aebfc6';
const titleFromFile = name => {
  const clean = String(name || '').replace(/^.*[\\/]/, '').replace(/\.glb$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || '未命名物件').slice(0, 24);
};
const safeName = (value, fallback) => String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24) || fallback;
const vector = (value, label) => {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${label} 位置需要三个数值`);
  return value.map((item, index) => finite(Number(item), `${label}[${index}]`));
};

export function buildObjectRecipe({ id, fileName, files = [], parts }) {
  if (!assetIdPattern.test(id || '')) throw new Error('物件 id 只能使用字母、数字、下划线或短横线');
  if (!Array.isArray(parts) || !parts.length) throw new Error('没有检测到可拆解的部件');
  if (parts.length > MAX_PARTS) throw new Error(`部件数量不能超过 ${MAX_PARTS} 个`);
  const normalized = parts.map((part, index) => {
    if (!part || !assetIdPattern.test(part.assetId || '')) throw new Error('GLB 资产标识无效');
    if (typeof part.node !== 'string' || !nodePattern.test(part.node)) throw new Error('GLB 部件路径无效');
    const center = vector(part.center, `第 ${index + 1} 个部件位置`);
    const size = vector(part.size, `第 ${index + 1} 个部件尺寸`).map(value => clamp(Math.abs(value), 0.01, 100));
    return { ...part, center, size, name: safeName(part.name, `部件 ${String(index + 1).padStart(2, '0')}`), color: color(part.color) };
  });

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  normalized.forEach(part => {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], part.center[axis] - part.size[axis] / 2);
      max[axis] = Math.max(max[axis], part.center[axis] + part.size[axis] / 2);
    }
  });
  const overall = min.map((value, axis) => (value + max[axis]) / 2);
  const recentered = normalized.map(part => part.center.map((value, axis) => zero(value - overall[axis])));
  const kitMode = Math.max(...recentered.map(position => Math.hypot(...position))) < 0.2;
  const kitPositions = [];
  if (kitMode) {
    const spacing = Math.max(...normalized.map(part => Math.max(...part.size))) + 0.12;
    const columns = Math.ceil(Math.sqrt(normalized.length));
    const rows = Math.ceil(normalized.length / columns);
    for (let index = 0; index < normalized.length; index++) {
      const column = index % columns; const row = Math.floor(index / columns);
      kitPositions.push([(column - (columns - 1) / 2) * spacing, ((rows - 1) / 2 - row) * spacing * 0.55, 0]);
    }
  }

  const layers = normalized.map((part, index) => {
    const position = kitMode ? kitPositions[index] : recentered[index];
    let direction = [position[0], position[1], position[2]];
    if (Math.hypot(...direction) < 0.12) {
      const angle = index * GOLDEN;
      direction = [Math.cos(angle) * 0.78, ((index % 3) - 1) * 0.35 + 0.15, Math.sin(angle) * 0.78];
    }
    const length = Math.hypot(...direction) || 1;
    const distance = 1.35 + Math.min(0.9, Math.max(...part.size) * 0.3);
    const exploded = position.map((value, axis) => clampNumber(value + direction[axis] / length * distance, MAX_POSITION));
    return {
      id: `part-${String(index + 1).padStart(2, '0')}`,
      name: part.name,
      model: 'glb',
      asset: { id: part.assetId, node: part.node },
      color: part.color,
      group: safeName(part.group, '部件'),
      description: `来自「${String(fileName || '本地模型').slice(0, 60)}」的可独立查看部件。`,
      amount: `部件 ${String(index + 1).padStart(2, '0')}`,
      taste: '原始材质',
      position, exploded, scale: [1, 1, 1], rotation: [0, 0, 0],
    };
  });

  const multipleFiles = Array.isArray(files) && files.length > 1;
  const sources = multipleFiles ? `${files.length} 个 GLB 部件文件` : `GLB 文件「${String(fileName || '本地模型').slice(0, 60)}」`;
  return {
    id,
    kind: 'object',
    stage: 'none',
    name: titleFromFile(fileName),
    english: `OBJECT STUDY · ${layers.length} PARTS`.slice(0, 64),
    subtitle: multipleFiles ? '拆开，各见其形。' : '拆开，看见它的结构。',
    description: `从${sources}中识别出 ${layers.length} 个部件。\n${multipleFiles ? '合拢时并排陈列，展开后逐件查看。' : '合拢能看整体，展开能读结构。'}`,
    accent: '#c4b998',
    origin: Array.isArray(files) && files.length > 1 ? `本地导入 · ${files.length} 个 GLB` : '本地导入 · GLB',
    tags: ['结构拆解', `${layers.length} 个部件`, '本地模型'],
    layers,
  };
}

const bytesToBase64 = bytes => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
};
const base64ToBytes = text => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export function createAtlasBundle(recipe, assets) {
  if (!recipe || recipe.kind !== 'object') throw new Error('只有通用物件支持场景包');
  if (!Array.isArray(assets)) throw new Error('场景包缺少 3D 资产');
  const glbLayers = Array.isArray(recipe.layers) ? recipe.layers.filter(layer => layer && layer.model === 'glb') : [];
  if (!assets.length && glbLayers.length) throw new Error('场景包缺少 3D 资产');
  if (assets.length > MAX_ASSETS) throw new Error(`场景包资产数量不能超过 ${MAX_ASSETS} 个`);
  const packed = assets.map(asset => {
    if (!asset || !assetIdPattern.test(asset.id || '')) throw new Error('场景包的资产标识无效');
    if (!(asset.buffer instanceof Uint8Array) || !asset.buffer.length) throw new Error('场景包的资产数据为空');
    return { id: asset.id, fileName: String(asset.fileName || 'asset.glb').slice(0, 120), mime: 'model/gltf-binary', target: asset.target ?? 3.8, data: bytesToBase64(asset.buffer) };
  });
  return { format: 'object-atlas', version: 1, recipe, assets: packed };
}

export function parseAtlasBundle(value) {
  if (!value || typeof value !== 'object' || value.format !== 'object-atlas') throw new Error('这不是有效的物件场景包');
  if (value.version !== 1) throw new Error('不支持的场景包版本');
  if (!value.recipe || typeof value.recipe !== 'object') throw new Error('场景包缺少展品配置');
  if (!Array.isArray(value.assets)) throw new Error('场景包缺少 3D 资产');
  if (value.assets.length > MAX_ASSETS) throw new Error(`场景包资产数量不能超过 ${MAX_ASSETS} 个`);
  // 纯基元场景包允许 assets 为空，但展品配置必须完整且不含 GLB 部件。
  const layers = Array.isArray(value.recipe.layers) ? value.recipe.layers : null;
  if (!layers || !layers.length) throw new Error('场景包缺少展品配置');
  if (!value.assets.length && layers.some(layer => layer && layer.model === 'glb')) throw new Error('场景包缺少 GLB 资产');
  const assets = value.assets.map((asset, index) => {
    if (!asset || !assetIdPattern.test(asset.id || '')) throw new Error(`第 ${index + 1} 个资产标识无效`);
    if (asset.mime !== 'model/gltf-binary') throw new Error('场景包只支持 GLB 资产');
    const target = asset.target ?? 3.8;
    if (typeof target !== 'number' || !Number.isFinite(target) || target < 0.1 || target > 10) throw new Error('场景包资产的标准化尺寸无效');
    if (typeof asset.data !== 'string' || !asset.data || !/^[A-Za-z0-9+/]+={0,2}$/.test(asset.data)) throw new Error('场景包中的资产数据无效');
    let buffer;
    try { buffer = base64ToBytes(asset.data); } catch { throw new Error('场景包中的资产无法解码'); }
    if (buffer.length < 12 || String.fromCharCode(...buffer.subarray(0, 4)) !== 'glTF') throw new Error('场景包中的资产不是 GLB 文件');
    return { id: asset.id, fileName: String(asset.fileName || 'asset.glb').slice(0, 120), mime: asset.mime, buffer, target };
  });
  return { recipe: value.recipe, assets };
}
