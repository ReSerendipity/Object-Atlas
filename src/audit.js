import * as THREE from 'three';
import { createFoodModel } from './models.js';

const CONTACT = 0.06;
const EXPLODED_RATIO = 0.35;
const SINK_RATIO = 0.3;
const NEST_RATIO = 0.85;

const sizeOf = box => box.getSize(new THREE.Vector3());
const volumeOf = box => {
  const size = sizeOf(box);
  return Math.max(1e-6, size.x) * Math.max(1e-6, size.y) * Math.max(1e-6, size.z);
};

const overlapRatio = (a, b) => {
  const width = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const height = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
  const depth = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  if (width <= 0 || height <= 0 || depth <= 0) return 0;
  return (width * height * depth) / Math.min(volumeOf(a), volumeOf(b));
};

const footprintInside = (inner, outer) => {
  const width = Math.min(inner.max.x, outer.max.x) - Math.max(inner.min.x, outer.min.x);
  const depth = Math.min(inner.max.z, outer.max.z) - Math.max(inner.min.z, outer.min.z);
  if (width <= 0 || depth <= 0) return 0;
  return (width * depth) / Math.max(1e-6, (inner.max.x - inner.min.x) * (inner.max.z - inner.min.z));
};

/** Axis-aligned bounds of one procedural part placed at `position`. GLB parts return null. */
export function measureLayer(layer, position = layer.position) {
  if (!layer || layer.model === 'glb') return null;
  const object = createFoodModel(layer.model, { color: layer.color, seed: 1, finish: layer.finish });
  object.scale.fromArray(layer.scale);
  object.rotation.set(...layer.rotation);
  object.position.fromArray(position);
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  object.traverse(child => {
    if (!child.isMesh) return;
    child.geometry.dispose();
    for (const material of [].concat(child.material)) material.dispose();
  });
  return box;
}

/**
 * Layout gate for one exhibit. `warns` are defects; `notes` are review hints
 * (a glass inset into a case and a dumpling sunk through a tray look identical to a box test).
 */
export function auditLayout(recipe, { contact = CONTACT, explodedRatio = EXPLODED_RATIO } = {}) {
  const parts = recipe.layers.map(layer => ({ layer, box: measureLayer(layer) })).filter(part => part.box);
  const result = { warns: [], notes: [], checked: parts.length, skipped: recipe.layers.length - parts.length, bounds: null };
  if (!parts.length) return result;

  const bounds = new THREE.Box3();
  for (const part of parts) bounds.union(part.box);
  result.bounds = bounds;
  const floor = bounds.min.y;

  for (const part of parts) {
    const box = part.box;
    const touches = parts.some(other => other !== part && overlapRatio(box, other.box) > 0.02);
    const restsOn = parts.filter(other => other !== part && other.box.max.y <= box.min.y + contact && footprintInside(box, other.box) > 0.1);
    const gap = box.min.y - (restsOn.length ? Math.max(...restsOn.map(other => other.box.max.y)) : floor);
    if (gap > contact && !touches) result.warns.push({ code: 'DETACHED', part: part.layer.name, gap, text: `「${part.layer.name}」悬空 ${gap.toFixed(2)}，既没落在部件上也不与任何部件接触` });
    for (const other of parts) {
      if (other === part) continue;
      const sink = (other.box.max.y - box.min.y) / Math.max(1e-6, sizeOf(box).y);
      if (sink > SINK_RATIO && sink < 1 && footprintInside(box, other.box) > 0.6 && overlapRatio(box, other.box) > 0.2) {
        result.notes.push({ code: 'SINK', text: `「${part.layer.name}」沉入「${other.layer.name}」${(sink * 100).toFixed(0)}%`, parts: [part.layer.id, other.layer.id] });
      }
    }
  }

  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const ratio = overlapRatio(parts[i].box, parts[j].box);
    if (ratio > NEST_RATIO) result.notes.push({ code: 'NEST', text: `「${parts[i].layer.name}」与「${parts[j].layer.name}」近乎同轴嵌套 ${(ratio * 100).toFixed(0)}%`, parts: [parts[i].layer.id, parts[j].layer.id] });
  }

  const exploded = recipe.layers.map(layer => measureLayer(layer, layer.exploded)).filter(Boolean);
  for (let i = 0; i < exploded.length; i++) for (let j = i + 1; j < exploded.length; j++) {
    const ratio = overlapRatio(exploded[i], exploded[j]);
    if (ratio > explodedRatio) result.warns.push({ code: 'EXPLODED', text: `展开后「${recipe.layers[i].name}」与「${recipe.layers[j].name}」仍重叠 ${(ratio * 100).toFixed(0)}%`, parts: [recipe.layers[i].id, recipe.layers[j].id] });
  }
  return result;
}
