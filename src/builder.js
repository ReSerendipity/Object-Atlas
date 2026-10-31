import { MAX_PARTS } from './limits.js';
import { validateRecipe } from './recipe.js';
import { SUPPORTED_FINISHES } from './models.js';
import { auditLayout, measureLayer } from './audit.js';

/** Measured AABB at scale [1,1,1]; `bottom`/`top` are the y range relative to the part origin. */
export const MODEL_EXTENTS = {
  bowl: { x: 3, y: 1.25, z: 3, bottom: 0, top: 1.25 },
  broth: { x: 2.7, y: 0.07, z: 2.7 }, noodles: { x: 2.3, y: 0.32, z: 2.29 }, bamboo: { x: 0.79, y: 0.22, z: 1.3 },
  peanuts: { x: 1.72, y: 0.26, z: 1.76 }, woodEar: { x: 1.6, y: 0.25, z: 1.83 }, greens: { x: 2.02, y: 0.27, z: 2.2 },
  tofu: { x: 1.66, y: 0.19, z: 1.45 }, bunBottom: { x: 2.4, y: 0.4, z: 2.4 }, patty: { x: 2.45, y: 0.35, z: 2.45 },
  cheese: { x: 1.9, y: 0.2, z: 1.9 }, tomato: { x: 2.08, y: 0.17, z: 2.11 }, onion: { x: 1.93, y: 0.14, z: 1.82 },
  bunTop: { x: 2.44, y: 0.71, z: 2.44, bottom: -0.2, top: 0.51 }, lettuce: { x: 2.58, y: 0.32, z: 2.52 },
  slab: { x: 1, y: 1, z: 1 }, cylinder: { x: 1, y: 1, z: 1 }, sphere: { x: 1, y: 1, z: 1 },
  dome: { x: 1, y: 0.5, z: 1 }, cone: { x: 1, y: 1, z: 1 }, ring: { x: 1, y: 0.2, z: 1 }, capsule: { x: 0.7, y: 1, z: 0.7 },
};

export const PALETTE = [
  { group: '通用基元', items: [
    { model: 'slab', label: '方板', color: '#c9cdd2', finish: 'satin' },
    { model: 'cylinder', label: '圆柱', color: '#b9c0c7', finish: 'metal' },
    { model: 'sphere', label: '球体', color: '#e8e3d8', finish: 'gloss' },
    { model: 'dome', label: '半球', color: '#f2ede2', finish: 'satin' },
    { model: 'cone', label: '锥体', color: '#e0e4e8', finish: 'satin' },
    { model: 'ring', label: '圆环', color: '#d8622f', finish: 'rubber' },
    { model: 'capsule', label: '胶囊', color: '#f4ecdc', finish: 'satin' },
  ] },
  { group: '食物组件', items: [
    { model: 'bowl', label: '碗', color: '#e9d9b9' },
    { model: 'broth', label: '汤汁', color: '#b94513' },
    { model: 'noodles', label: '面条', color: '#f6e3b3' },
    { model: 'greens', label: '叶菜', color: '#4c8829' },
    { model: 'lettuce', label: '大叶', color: '#548f32' },
    { model: 'bamboo', label: '条状配菜', color: '#dcac4c' },
    { model: 'peanuts', label: '颗粒', color: '#bc682b' },
    { model: 'woodEar', label: '薄片', color: '#3d2015' },
    { model: 'tofu', label: '豆皮', color: '#e8b449' },
    { model: 'bunBottom', label: '底胚', color: '#c78131' },
    { model: 'bunTop', label: '顶胚', color: '#cf8533' },
    { model: 'patty', label: '肉饼', color: '#704025' },
    { model: 'cheese', label: '芝士片', color: '#f4b42d' },
    { model: 'tomato', label: '番茄片', color: '#ce3f23' },
    { model: 'onion', label: '洋葱圈', color: '#b483a4' },
  ] },
];

const PALETTE_INDEX = new Map(PALETTE.flatMap(entry => entry.items).map(item => [item.model, item]));
const GOLDEN = Math.PI * 2 * 0.381966;
const clone = value => structuredClone(value);
const round = value => Math.round(value * 1000) / 1000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const extent = model => MODEL_EXTENTS[model] ?? { x: 1, y: 1, z: 1, bottom: -0.5, top: 0.5 };
/** Vertical offsets of a scaled part relative to its origin (rotation is not modelled; the audit measures real boxes). */
export function verticalSpan(model, scale = [1, 1, 1]) {
  const box = extent(model);
  const factor = Math.abs(scale[1] ?? 1);
  return { bottom: (box.bottom ?? -box.y / 2) * factor, top: (box.top ?? box.y / 2) * factor, height: box.y * factor };
}
const stackTop = layer => {
  const span = verticalSpan(layer.model, layer.scale);
  return layer.position[1] + span.top;
};
const restY = (model, scale, surface) => surface - verticalSpan(model, scale).bottom;

const nextPartId = draft => {
  let index = draft.layers.length + 1;
  while (draft.layers.some(layer => layer.id === `part-${String(index).padStart(2, '0')}`)) index += 1;
  return `part-${String(index).padStart(2, '0')}`;
};

export function createDraft(overrides = {}) {
  return {
    id: 'custom-exhibit', kind: 'object', stage: 'none', name: '未命名展品', english: 'NEW EXHIBIT',
    subtitle: '拆开，看见它的结构。', description: '在搭建台里逐件摆放部件。\n合拢能看整体，展开能读结构。',
    accent: '#c4b998', origin: '本机搭建 · 自定义', tags: ['结构拆解', '自建展品'], thumb: 'auto',
    layers: [], ...clone(overrides),
  };
}

export function addPart(draft, model) {
  if (draft.layers.length >= MAX_PARTS) throw new Error(`一件展品最多 ${MAX_PARTS} 个部件`);
  const preset = PALETTE_INDEX.get(model);
  if (!preset) throw new Error(`不在模型库里的部件：${String(model)}`);
  const index = draft.layers.length;
  const surface = index ? stackTop(draft.layers[index - 1]) : 0;
  const scale = [1, 1, 1];
  const angle = index * GOLDEN;
  const layer = {
    id: nextPartId(draft), name: preset.label, model, color: preset.color,
    description: `搭建台加入的「${preset.label}」部件。`, amount: `部件 ${String(index + 1).padStart(2, '0')}`, taste: '原始材质',
    position: [round(Math.cos(angle) * 0.04 * index), round(restY(model, scale, surface)), round(Math.sin(angle) * 0.04 * index)],
    exploded: [0, round(index + 1), 0], scale, rotation: [0, 0, 0],
    ...(preset.finish ? { finish: preset.finish } : {}),
  };
  draft.layers.push(layer);
  fanExploded(draft);
  return layer;
}

export function removePart(draft, id) {
  const index = draft.layers.findIndex(layer => layer.id === id);
  if (index === -1) return false;
  draft.layers.splice(index, 1);
  fanExploded(draft);
  return true;
}

export function movePart(draft, id, delta) {
  const index = draft.layers.findIndex(layer => layer.id === id);
  const target = index + delta;
  if (index === -1 || target < 0 || target >= draft.layers.length) return false;
  const [layer] = draft.layers.splice(index, 1);
  draft.layers.splice(target, 0, layer);
  return true;
}

const vector = (value, limit) => Array.isArray(value) && value.length === 3
  ? value.map(item => clamp(Number.isFinite(Number(item)) ? Number(item) : 0, -limit, limit))
  : null;

export function patchPart(draft, id, changes) {
  const layer = draft.layers.find(item => item.id === id);
  if (!layer) return null;
  const text = (key, max) => {
    if (typeof changes[key] !== 'string') return;
    const value = changes[key].trim().slice(0, max);
    if (value) layer[key] = value;
  };
  text('name', 24); text('description', 240); text('amount', 24); text('taste', 24);
  if (typeof changes.color === 'string' && /^#[\da-f]{6}$/i.test(changes.color)) layer.color = changes.color.toLowerCase();
  if (typeof changes.finish === 'string' && SUPPORTED_FINISHES.includes(changes.finish)) layer.finish = changes.finish;
  if (changes.finish === null) delete layer.finish;
  if (changes.position) layer.position = vector(changes.position, 60) ?? layer.position;
  if (changes.exploded) layer.exploded = vector(changes.exploded, 60) ?? layer.exploded;
  if (changes.scale) layer.scale = vector(changes.scale, 3).map(value => Math.max(0.02, value));
  if (changes.rotation) layer.rotation = vector(changes.rotation, Math.PI * 2) ?? layer.rotation;
  return layer;
}

/** Restack every part in list order so nothing sinks into the part below it. */
export function settleStack(draft) {
  let surface = 0;
  for (const layer of draft.layers) {
    layer.position = [layer.position[0], round(restY(layer.model, layer.scale, surface)), layer.position[2]];
    surface = stackTop(layer);
  }
  return draft;
}

/** Give every part its own band in the exploded view, spreading duplicates sideways. */
export function fanExploded(draft, { gap = 0.42 } = {}) {
  const tallest = Math.max(0.2, ...draft.layers.map(layer => verticalSpan(layer.model, layer.scale).height));
  const step = tallest + gap;
  const columns = new Map();
  draft.layers.forEach((layer, index) => {
    const key = `${round(layer.position[0])}|${round(layer.position[2])}`;
    const twin = columns.get(key) ?? 0;
    columns.set(key, twin + 1);
    const spread = twin * (Math.max(extent(layer.model).x * Math.abs(layer.scale[0]), extent(layer.model).z * Math.abs(layer.scale[2])) + 0.25);
    const angle = index * GOLDEN;
    layer.exploded = [
      round(layer.position[0] + Math.cos(angle) * spread),
      round((index + 1) * step),
      round(layer.position[2] + Math.sin(angle) * spread),
    ];
  });
  return draft;
}

export function toRecipe(draft) {
  return validateRecipe(draft);
}

/** Validate first, then run the same layout gate as the CLI probe. */
export function auditDraft(draft) {
  if (!draft.layers.length) return { ok: false, warns: [{ code: 'EMPTY', text: '还没有任何部件，先从模型库里加一件。' }], notes: [], checked: 0, skipped: 0, bounds: null };
  try {
    return { ok: true, ...auditLayout(toRecipe(draft)) };
  } catch (error) {
    return { ok: false, warns: [{ code: 'INVALID', text: error.message }], notes: [], checked: draft.layers.length, skipped: 0, bounds: null };
  }
}

/** Snapshot history with undo/redo; every entry is a detached deep copy. */
export function createHistory(draft, limit = 60) {
  const entries = [clone(draft)];
  let cursor = 0;
  return {
    current: () => entries[cursor],
    canUndo: () => cursor > 0,
    canRedo: () => cursor < entries.length - 1,
    commit(next) {
      entries.splice(cursor + 1, entries.length - cursor - 1, clone(next));
      while (entries.length > limit) entries.shift();
      cursor = entries.length - 1;
      return entries[cursor];
    },
    undo() { if (cursor > 0) cursor -= 1; return entries[cursor]; },
    redo() { if (cursor < entries.length - 1) cursor += 1; return entries[cursor]; },
    size: () => entries.length,
  };
}

export const measurePart = layer => measureLayer(layer);
