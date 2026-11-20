import { SUPPORTED_MODELS, SUPPORTED_FINISHES } from './models.js';
import { MAX_PARTS, MAX_POSITION } from './limits.js';

const text = (value, label, max = 160) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${label} 需要 1–${max} 个字符`);
  return value.trim();
};
const color = (value, label) => {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw new Error(`${label} 颜色必须为 #RRGGBB`);
  return value;
};
const vector = (value, label, min, max) => {
  if (!Array.isArray(value) || value.length !== 3 || value.some(n => !Number.isFinite(n) || n < min || n > max)) throw new Error(`${label} 需要三个 ${min} 至 ${max} 之间的数值`);
  return [...value];
};
const identifier = value => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(value)) throw new Error('id 只能包含字母、数字、下划线或短横线');
  return value;
};

const KINDS = ['food', 'object'];
const STAGES = ['pedestal', 'none'];
const finish = value => {
  if (!SUPPORTED_FINISHES.includes(value)) throw new Error(`材质档 finish 只能是 ${SUPPORTED_FINISHES.join(' / ')}`);
  return value;
};
const nodePath = value => {
  if (value === '*') return value;
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\/(0|[1-9]\d*))*$/.test(value)) throw new Error('GLB asset 部件路径无效');
  return value;
};

export function validateRecipe(input) {
  if (!input || typeof input !== 'object') throw new Error('食谱必须是 JSON 对象');
  if (!Array.isArray(input.layers) || !input.layers.length || input.layers.length > MAX_PARTS) throw new Error(`部件 layers 数量必须在 1–${MAX_PARTS} 之间`);
  if (!Array.isArray(input.tags) || input.tags.length > 5) throw new Error('tags 最多包含五个口味标签');
  const kind = input.kind ?? 'food';
  if (!KINDS.includes(kind)) throw new Error('展品类型 kind 只能是 food 或 object');
  const stage = input.stage ?? (kind === 'object' ? 'none' : 'pedestal');
  if (!STAGES.includes(stage)) throw new Error('展台 stage 只能是 pedestal 或 none');
  const ids = new Set();
  return {
    id: identifier(input.id), kind, stage, name: text(input.name, '名称', 24), english: text(input.english, '英文名', 64),
    subtitle: text(input.subtitle, '副标题', 48), description: text(input.description, '简介', 240),
    accent: color(input.accent, 'accent'), origin: text(input.origin, '来源', 32), tags: input.tags.map(t => text(t, '标签', 12)),
    ...(input.thumb === undefined ? {} : { thumb: identifier(input.thumb) }),
    layers: input.layers.map((layer, index) => {
      if (!layer || typeof layer !== 'object') throw new Error(`第 ${index + 1} 层食材无效`);
      const id = identifier(layer.id);
      if (ids.has(id)) throw new Error(`食材 id 重复：${id}`);
      ids.add(id);
      const isGlb = layer.model === 'glb';
      if (!isGlb && !SUPPORTED_MODELS.includes(layer.model)) throw new Error(`不支持的食材模型 model：${String(layer.model)}`);
      const asset = isGlb ? (() => {
        if (!layer.asset || typeof layer.asset !== 'object') throw new Error('GLB 食材缺少 asset 资产引用');
        if (typeof layer.asset.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(layer.asset.id)) throw new Error('GLB asset 资产标识无效');
        return { id: layer.asset.id, node: nodePath(layer.asset.node) };
      })() : undefined;
      return {
        id, name: text(layer.name, '食材名称', 24), model: layer.model, color: color(layer.color, '食材'),
        description: text(layer.description, '食材说明', 240), amount: text(layer.amount, '用量', 24), taste: text(layer.taste, '风味', 24),
        ...(layer.group === undefined ? {} : { group: text(layer.group, '部件分组', 24) }),
        ...(layer.finish === undefined ? {} : { finish: finish(layer.finish) }),
        ...(asset ? { asset } : {}),
        position: vector(layer.position, 'position 位置', -MAX_POSITION, MAX_POSITION), exploded: vector(layer.exploded, 'exploded 位置', -MAX_POSITION, MAX_POSITION),
        scale: vector(layer.scale ?? [1, 1, 1], 'scale 缩放', 0.02, 3), rotation: vector(layer.rotation ?? [0, 0, 0], 'rotation 旋转', -Math.PI * 2, Math.PI * 2),
      };
    }),
  };
}

const EXPLODE_SPLIT = 0.45;
const RING_RADIUS = 0.48;
const RING_LIFT = 0.28;
const groupKey = layer => layer.group ?? layer.id;

export function createExplosionContext(recipe) {
  const layers = recipe?.layers ?? [];
  if (!layers.length) return null;
  const groups = [];
  const angles = new Map();
  layers.forEach(layer => {
    const key = groupKey(layer);
    if (!angles.has(key)) { angles.set(key, groups.length); groups.push(key); }
  });
  angles.forEach((index, key) => angles.set(key, index / groups.length * Math.PI * 2));
  const sortedY = layers.map(layer => layer.position[1]).sort((a, b) => a - b);
  const middle = Math.floor(sortedY.length / 2);
  const centerY = sortedY.length % 2 ? sortedY[middle] : (sortedY[middle - 1] + sortedY[middle]) / 2;
  return { angles, centerY };
}

export function getLayerPosition(layer, progress, ctx = null) {
  const t = Math.max(0, Math.min(1, progress));
  if (!ctx) return layer.position.map((start, i) => start + (layer.exploded[i] - start) * t);
  const angle = ctx.angles.get(groupKey(layer)) ?? 0;
  const a = Math.min(1, t / EXPLODE_SPLIT);
  const b = Math.max(0, (t - EXPLODE_SPLIT) / (1 - EXPLODE_SPLIT));
  const ring = [
    Math.sin(angle) * RING_RADIUS * a,
    (layer.position[1] - ctx.centerY) * RING_LIFT * a,
    Math.cos(angle) * RING_RADIUS * a,
  ];
  return layer.position.map((start, i) => start + ring[i] + (layer.exploded[i] - start - ring[i]) * b);
}

export function createRecipeState(recipe) {
  const state = {
    recipe: validateRecipe(recipe), selectedId: null, hidden: new Set(),
    setRecipe(next) { this.recipe = validateRecipe(next); this.selectedId = null; this.hidden.clear(); },
    select(id) { if (id !== null && !this.recipe.layers.some(l => l.id === id)) throw new Error('未知食材'); this.selectedId = id; },
    toggleVisibility(id) { if (!this.recipe.layers.some(l => l.id === id)) throw new Error('未知食材'); this.hidden.has(id) ? this.hidden.delete(id) : this.hidden.add(id); },
  };
  return state;
}
