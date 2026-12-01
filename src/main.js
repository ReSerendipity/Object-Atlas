import './style.css';
import { recipes } from './recipes.js';
import { validateRecipe, createRecipeState } from './recipe.js';
import { INGREDIENT_MODELS, PRIMITIVE_MODELS, SUPPORTED_FINISHES } from './models.js';
import { PALETTE, createDraft, addPart, removePart, movePart, patchPart, settleStack, fanExploded, toRecipe, auditDraft, createHistory } from './builder.js';
import { FoodViewer } from './viewer.js';
import { AssetLibrary } from './assets.js';
import { buildObjectRecipe, createAtlasBundle, parseAtlasBundle } from './objectRecipe.js';
import { MAX_POSITION } from './limits.js';
import { localStore } from './storage.js';

const $ = selector => document.querySelector(selector);
const icon = name => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg; };
const node = (tag, className, text) => { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; };
const assetLibrary = new AssetLibrary();
const collection = recipes.map(validateRecipe);
const state = createRecipeState(collection[0]);
let isolated = false;
let viewer;
const animationDebug = $('#animation-debug');
if (new URLSearchParams(location.search).get('debug') === 'animation' && animationDebug) animationDebug.hidden = false;
const updateAnimationDebug = () => {
  if (!animationDebug || animationDebug.hidden || !viewer?.recipe) return;
  const progress = viewer.progress;
  const values = {
    progress: `${(progress * 100).toFixed(1)}%`,
    target: `${(viewer.target * 100).toFixed(1)}%`,
    phase: progress <= 0 ? 'assembled' : progress < 0.45 ? 'scatter' : progress < 1 ? 'pack' : 'exploded',
    mode: viewer.container.dataset.explodeMode || 'orbit',
    autoRotate: viewer.container.dataset.autoRotate || 'off',
    demo: viewer.demo ? 'on' : 'off',
  };
  Object.entries(values).forEach(([key, value]) => {
    const field = animationDebug.querySelector(`[data-debug-field="${key}"]`);
    if (field) field.textContent = value;
  });
};
const debugAnimationFrame = () => {
  if (!animationDebug || animationDebug.hidden) return;
  updateAnimationDebug();
  requestAnimationFrame(debugAnimationFrame);
};
$('#close-animation-debug')?.addEventListener('click', () => { animationDebug.hidden = true; });
requestAnimationFrame(debugAnimationFrame);
let toastTimeout;
let objectSequence = 0;
let partQuery = '';
const collapsedGroups = new Set();
let gizmoEnabled = false;
let glbImporting = false;
let importAbort = null;
let performanceBaseline = null;
let persistEnabled = false;
let persistTimer;
let saveQueue = Promise.resolve();
const persistedAssetIds = new Set();
const persistedRecipeIds = new Set();
const savedVaultItems = new Map();
const presetIds = new Set(recipes.map(recipe => recipe.id));
const autoThumb = recipe => {
  const colors = [...new Set(recipe.layers.map(layer => layer.color))].slice(0, 4);
  const bars = colors.map((shade, index) => `<rect x="${11 + index}" y="${12 + index * 6.4}" width="${30 - index * 2}" height="4.8" rx="2.4" fill="${shade}" stroke="${shade}"/>`).join('');
  return `<svg viewBox="0 0 52 44" aria-hidden="true"><ellipse cx="26" cy="37" rx="19" ry="4" fill="#343827" stroke="none"/>${bars}</svg>`;
};
const thumbArt = recipe => (recipe.thumb === 'auto' ? autoThumb(recipe) : recipe.thumb && Object.hasOwn(thumbs, recipe.thumb) ? thumbs[recipe.thumb] : recipe.kind === 'object' ? thumbs.object : thumbs.noodles);
const toast = message => { clearTimeout(toastTimeout); $('#toast').textContent = message; $('#toast').classList.add('visible'); toastTimeout = setTimeout(() => $('#toast').classList.remove('visible'), 3000); };
const stopDemoUI = () => { $('#play').setAttribute('aria-pressed', 'false'); $('#play').setAttribute('aria-label', '自动演示'); $('#play').querySelector('use').setAttribute('href', '#i-play'); $('#play').querySelector('span').textContent = '自动演示'; };
const syncVisibility = () => viewer.setVisibility(state.hidden, isolated ? state.selectedId : null);
const partWord = recipe => recipe.kind === 'object' ? '部件' : '食材';
const kindCopy = recipe => recipe.kind === 'object'
  ? { chapter: '结构解构', composition: '结构组成', hint: '每一个部件，都各司其职。', selectionTitle: '从一件，到全部', selectionCopy: '点击模型或部件名称，\n查看它在整体中的位置。', notes: 'PART NOTES', library: '更多拆解', exportLabel: '导出场景包' }
  : { chapter: '风味解构', composition: '风味构成', hint: '每一层，都是恰到好处。', selectionTitle: '从一味，到一碗', selectionCopy: '点击模型或食材名称，\n发现每一层的风味故事。', notes: 'INGREDIENT NOTES', library: '探索另一道风味', exportLabel: '导出当前食谱' };

function upsertRecipe(recipe) {
  const index = collection.findIndex(item => item.id === recipe.id);
  if (index >= 0) collection[index] = recipe; else collection.push(recipe);
  return collection.findIndex(item => item.id === recipe.id);
}

const setVaultStatus = (text, state = 'ok') => {
  const element = $('#vault-status');
  if (!element) return;
  element.textContent = text; element.dataset.state = state;
  document.body.dataset.vaultState = state;
};

async function writeSnapshot(recipe) {
  if (recipe.kind === 'object') {
    const assets = assetLibrary.getAssetsFor(recipe);
    const newAssets = assets.filter(asset => !persistedAssetIds.has(asset.id)).map(asset => ({ id: asset.id, recipeId: recipe.id, fileName: asset.fileName, mime: asset.mime, target: asset.target, buffer: asset.buffer }));
    if (newAssets.length) {
      await localStore.saveAssets(newAssets);
      newAssets.forEach(asset => persistedAssetIds.add(asset.id));
    }
  }
  if (!presetIds.has(recipe.id)) {
    const updatedAt = Date.now();
    await localStore.saveRecipe({ id: recipe.id, recipe, updatedAt });
    persistedRecipeIds.add(recipe.id);
    savedVaultItems.set(recipe.id, { id: recipe.id, name: recipe.name, kind: recipe.kind, updatedAt });
    if ($('#config-dialog')?.open) renderVaultList();
  }
  await localStore.setSetting('lastRecipeId', recipe.id);
  document.body.dataset.savedRecipe = recipe.id;
  document.body.dataset.savedAt = String(Date.now());
  document.body.dataset.vaultCount = String(persistedRecipeIds.size);
  setVaultStatus(persistedRecipeIds.size ? `已保存 ${persistedRecipeIds.size} 件本地展品` : '本地存储已就绪；导入的展品会自动保存。');
}

function queuePersist(recipe) {
  if (!persistEnabled || !recipe) return;
  let snapshot;
  try { snapshot = JSON.parse(JSON.stringify(recipe)); } catch { return; }
  saveQueue = saveQueue.then(() => writeSnapshot(snapshot)).catch(error => setVaultStatus(`本地保存失败：${error.message}`, 'error'));
}

function schedulePersist(immediate = false) {
  if (!persistEnabled) return;
  clearTimeout(persistTimer);
  const run = () => queuePersist(state.recipe);
  if (immediate) run(); else persistTimer = setTimeout(run, 450);
}

function renderVaultList() {
  const list = $('#vault-list');
  if (!list) return;
  list.replaceChildren();
  const items = [...savedVaultItems.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  list.hidden = !items.length;
  items.forEach(item => {
    const row = node('div', 'vault-item'); const info = node('div');
    info.append(node('strong', '', item.name), node('small', '', item.kind === 'object' ? '物件 · 本地保存' : '食谱 · 本地保存'));
    const remove = node('button', 'vault-delete', '删除'); remove.type = 'button'; remove.setAttribute('aria-label', `删除本地展品 ${item.name}`);
    remove.addEventListener('click', () => {
      if (!remove.dataset.armed) {
        remove.dataset.armed = 'true'; remove.classList.add('armed'); remove.textContent = '确认删除';
        remove._timer = setTimeout(() => { remove.dataset.armed = ''; remove.classList.remove('armed'); remove.textContent = '删除'; }, 3000);
        return;
      }
      clearTimeout(remove._timer); remove.disabled = true; remove.textContent = '删除中…';
      deleteVaultItem(item).catch(error => toast(`删除失败：${error.message}`));
    });
    row.append(info, remove); list.append(row);
  });
}

async function deleteVaultItem(item) {
  persistEnabled = false; clearTimeout(persistTimer);
  await saveQueue;
  try {
    await localStore.deleteRecipe(item.id);
    savedVaultItems.delete(item.id); persistedRecipeIds.delete(item.id);
    const wasCurrent = state.recipe.id === item.id;
    const index = collection.findIndex(recipe => recipe.id === item.id);
    if (index >= 0) collection.splice(index, 1);
    renderRecipeButtons();
    if (wasCurrent) applyRecipe(collection[0]);
    await localStore.setSetting('lastRecipeId', state.recipe.id);
    document.body.dataset.savedRecipe = state.recipe.id;
    document.body.dataset.vaultCount = String(savedVaultItems.size);
    document.body.dataset.vaultState = 'ok';
    setVaultStatus(savedVaultItems.size ? `已保存 ${savedVaultItems.size} 件本地展品` : '本地存储已就绪；导入的展品会自动保存。');
    renderVaultList();
    toast(`已删除本地展品「${item.name}」`);
  } catch (error) {
    setVaultStatus(`删除失败：${error.message}`, 'error');
    renderVaultList();
    throw error;
  } finally {
    persistEnabled = true;
  }
}

async function restoreLocalVault() {
  try {
    if (!await localStore.available()) {
      persistEnabled = false;
      document.body.dataset.vaultReady = 'unavailable';
      setVaultStatus('本地存储不可用；请使用“导出场景包”长期保存。', 'error');
      return;
    }
    const { recipes: storedRecipes, assets: storedAssets, settings } = await localStore.loadAll();
    performanceBaseline = settings.find(setting => setting.key === 'performanceBaseline')?.value ?? null;
    storedRecipes.forEach(record => {
      persistedRecipeIds.add(record.id);
      if (record.recipe) savedVaultItems.set(record.id, { id: record.id, name: record.recipe.name, kind: record.recipe.kind, updatedAt: record.updatedAt });
    });
    const assetsByRecipe = new Map();
    storedAssets.forEach(asset => {
      if (!assetsByRecipe.has(asset.recipeId)) assetsByRecipe.set(asset.recipeId, []);
      assetsByRecipe.get(asset.recipeId).push(asset);
    });
    const ordered = [...storedRecipes].sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
    const restoredIds = [];
    let skipped = 0;
    for (const record of ordered) {
      try {
        const recipe = validateRecipe(record.recipe);
        if (presetIds.has(recipe.id) || collection.some(item => item.id === recipe.id)) continue;
        if (recipe.kind === 'object') {
          const assets = assetsByRecipe.get(recipe.id) || [];
          const needed = new Set(recipe.layers.filter(layer => layer.model === 'glb').map(layer => layer.asset.id));
          if ([...needed].some(id => !assets.some(asset => asset.id === id))) { skipped += 1; continue; }
          await assetLibrary.restoreAssets(assets.filter(asset => needed.has(asset.id)));
          assets.forEach(asset => persistedAssetIds.add(asset.id));
        }
        collection.push(recipe);
        restoredIds.push(recipe.id);
      } catch { skipped += 1; }
    }
    document.body.dataset.vaultCount = String(persistedRecipeIds.size);
    persistEnabled = true;
    const last = settings.find(setting => setting.key === 'lastRecipeId')?.value ?? null;
    const target = collection.find(item => item.id === last) ?? (restoredIds.length ? collection.find(item => item.id === restoredIds[restoredIds.length - 1]) : null);
    if (target && target.id !== state.recipe.id) applyRecipe(target);
    else renderRecipeButtons();
    document.body.dataset.vaultReady = 'true';
    setVaultStatus(skipped ? `已保存 ${persistedRecipeIds.size} 件；${skipped} 件因资产缺失或超出限额未恢复。` : persistedRecipeIds.size ? `已保存 ${persistedRecipeIds.size} 件本地展品；已恢复上次展品。` : '本地存储已就绪；导入的展品会自动保存。', skipped ? 'error' : 'ok');
    document.body.dataset.vaultState = skipped ? 'error' : 'ok';
  } catch (error) {
    persistEnabled = false;
    document.body.dataset.vaultReady = 'error';
    setVaultStatus(`本地存档读取失败：${error.message}`, 'error');
  }
}

const groupOf = layer => layer.group || (state.recipe.kind === 'object' ? '部件' : '食材');
const selectedLayer = () => state.selectedId ? (state.recipe.layers.find(layer => layer.id === state.selectedId) ?? null) : null;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function populateEditor(layer) {
  if (!layer) return;
  document.querySelectorAll('#part-editor [data-edit]').forEach(input => {
    const property = input.dataset.edit; const axis = Number(input.dataset.axis);
    let value = layer[property]?.[axis] ?? 0;
    if (property === 'rotation') value = value * 180 / Math.PI;
    input.value = String(Math.round(value * 100) / 100);
  });
}

function applyEditor() {
  const layer = selectedLayer(); if (!layer) return false;
  const next = { position: [], exploded: [], scale: [], rotation: [] };
  for (const input of document.querySelectorAll('#part-editor [data-edit]')) {
    if (input.value.trim() === '') return false;
    const value = Number(input.value);
    if (!Number.isFinite(value)) return false;
    next[input.dataset.edit][Number(input.dataset.axis)] = value;
  }
  layer.position = next.position.map(value => clamp(value, -MAX_POSITION, MAX_POSITION));
  layer.exploded = next.exploded.map(value => clamp(value, -MAX_POSITION, MAX_POSITION));
  layer.scale = next.scale.map(value => clamp(value, 0.1, 3));
  layer.rotation = next.rotation.map(value => clamp(value * Math.PI / 180, -Math.PI * 2, Math.PI * 2));
  viewer.updateLayer(layer);
  const saved = collection.find(recipe => recipe.id === state.recipe.id);
  const target = saved?.layers.find(item => item.id === layer.id);
  if (target) Object.assign(target, { position: layer.position, exploded: layer.exploded, scale: layer.scale, rotation: layer.rotation });
  schedulePersist();
  return true;
}

function renderIngredients() {
  const list = $('#ingredient-list');
  const scrollTop = list.scrollTop;
  list.replaceChildren();
  const object = state.recipe.kind === 'object';
  const query = partQuery.trim().toLowerCase();
  const matched = state.recipe.layers.map((layer, index) => ({ layer, index })).filter(({ layer }) => !query || `${layer.name} ${layer.amount} ${layer.taste} ${layer.group || ''} ${layer.description}`.toLowerCase().includes(query));
  const appendRow = ({ layer, index }, parent) => {
    const row = node('div', 'ingredient-row'); row.dataset.layerId = layer.id;
    row.classList.toggle('selected', state.selectedId === layer.id); row.classList.toggle('is-hidden', state.hidden.has(layer.id));
    const select = node('button', 'ingredient-select'); select.type = 'button'; select.setAttribute('aria-label', `查看 ${layer.name}`); select.setAttribute('aria-pressed', String(state.selectedId === layer.id));
    const swatch = node('span', 'ingredient-swatch'); swatch.style.setProperty('--ingredient', layer.color);
    select.append(node('span', 'ingredient-index', String(index + 1).padStart(2, '0')), swatch, node('span', 'ingredient-title', layer.name), node('span', 'ingredient-amount', layer.amount));
    select.addEventListener('click', () => selectIngredient(layer.id));
    const eye = node('button', 'visibility-button'); const hidden = state.hidden.has(layer.id); eye.setAttribute('aria-label', `${hidden ? '显示' : '隐藏'} ${layer.name}`); eye.title = `${hidden ? '显示' : '隐藏'}${partWord(state.recipe)}`; eye.append(icon(hidden ? 'hidden' : 'eye'));
    eye.addEventListener('click', () => {
      state.toggleVisibility(layer.id);
      if (state.hidden.has(layer.id) && gizmoEnabled && state.selectedId === layer.id) setGizmoState(false);
      syncVisibility(); renderIngredients();
    });
    row.append(select, eye); parent.append(row);
    return row;
  };

  const groups = new Map();
  state.recipe.layers.forEach((layer, index) => {
    const name = groupOf(layer);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ layer, index });
  });
  if (!query && groups.size > 1) {
    [...groups.entries()].forEach(([name, items], groupIndex) => {
      const wrapper = node('div', 'ingredient-group');
      const collapsed = collapsedGroups.has(name);
      const toggle = node('button', 'ingredient-group-toggle'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.setAttribute('aria-controls', `ingredient-group-${groupIndex}`);
      toggle.append(node('span', 'group-caret', '›'), node('span', 'group-name', name), node('span', 'group-count', String(items.length)));
      toggle.addEventListener('click', () => { if (collapsedGroups.has(name)) collapsedGroups.delete(name); else collapsedGroups.add(name); renderIngredients(); });
      wrapper.id = `ingredient-group-${groupIndex}`;
      wrapper.append(toggle);
      items.forEach(item => { const row = appendRow(item, wrapper); row.hidden = collapsed; });
      list.append(wrapper);
    });
  } else {
    matched.forEach(item => appendRow(item, list));
  }
  $('#layer-count').textContent = `${String(state.recipe.layers.length).padStart(2, '0')} ${object ? 'PARTS' : 'LAYERS'}`;
  $('#part-search-count').textContent = query ? `${matched.length} / ${state.recipe.layers.length}` : '';
  $('#part-empty').textContent = `没有匹配的${partWord(state.recipe)}`;
  $('#part-empty').hidden = !query || matched.length > 0;
  list.scrollTop = query ? 0 : scrollTop;
}

function setGizmoState(enabled) {
  gizmoEnabled = !!enabled && !!state.selectedId;
  if (gizmoEnabled) gizmoEnabled = viewer.enableGizmo(state.selectedId);
  else viewer.disableGizmo();
  const button = $('#transform-toggle');
  button.setAttribute('aria-pressed', String(gizmoEnabled));
  button.querySelector('span').textContent = gizmoEnabled ? '结束拖动' : '在画面中拖动';
}

function selectIngredient(id) {
  state.select(id);
  if (id === null) isolated = false;
  if (isolated) state.hidden.delete(id);
  const layer = id ? state.recipe.layers.find(item => item.id === id) : null;
  if (layer) collapsedGroups.delete(groupOf(layer));
  if (id === null && gizmoEnabled) setGizmoState(false);
  viewer.setSelection(id); syncVisibility(); renderIngredients();
  $('#detail').hidden = !id; $('#selection-tip').hidden = !!id;
  if (layer) {
    $('#detail-name').textContent = layer.name; $('#detail-taste').textContent = layer.taste; $('#detail-description').textContent = layer.description;
    populateEditor(layer);
    requestAnimationFrame(() => $('#detail').scrollIntoView({ block: 'nearest' }));
  }
  $('#isolate').setAttribute('aria-pressed', String(isolated)); $('#isolate span').textContent = isolated ? '显示全部' : '单独查看';
}

const thumbs = {
  noodles: '<svg viewBox="0 0 52 44" aria-hidden="true"><ellipse cx="26" cy="31" rx="20" ry="6" fill="#343827" stroke="none"/><path d="M7 20h38c-2 13-8 17-19 17S9 33 7 20" fill="#e1cfab" stroke="#f1dfb9"/><ellipse cx="26" cy="20" rx="19" ry="6" fill="#9f4720" stroke="#edddad"/><path d="M12 19c2-8 25-6 25 0s-21 7-22 1 27-2 21 3M20 17c-3-10 21-9 18-3" stroke="#edcf86" stroke-width="2"/><path d="m15 14-4-6 8 3-3-6 7 5" fill="#688540" stroke="#688540"/><path d="M26 7c-3-3 4-5 0-8" stroke="#a8a081" opacity=".5"/></svg>',
  burger: '<svg viewBox="0 0 52 44" aria-hidden="true"><ellipse cx="26" cy="36" rx="20" ry="4" fill="#343827" stroke="none"/><path d="M8 30h36v4c-1 6-34 6-36 0Z" fill="#c98c43" stroke="#deac69"/><path d="m7 28 7-3 7 3 7-2 10 2 8-2" stroke="#6c9147" stroke-width="4"/><rect x="8" y="22" width="36" height="5" rx="2" fill="#68402b" stroke="#895434"/><path d="m8 20 36 1-5 5-12-3-12 3Z" fill="#e8b646" stroke="#e8b646"/><path d="M8 18c0-18 36-18 36 0Z" fill="#cd8d40" stroke="#e0aa65"/><path d="m17 11 2-2m5-3 2 2m6 2 3-1m2 5 2 1m-17-1 2 1" stroke="#f0d6a1" stroke-width="1.5"/></svg>',
  object: '<svg viewBox="0 0 52 44" aria-hidden="true"><ellipse cx="26" cy="38" rx="18" ry="4" fill="#343827" stroke="none"/><path d="m8 27 12-6 12 6-12 6Z" fill="#7b8580"/><path d="m16 16 8-4 8 4-8 4Z" fill="#c9ab77"/><path d="m33 21 8-4 8 4-8 4Z" fill="#8d9d9f"/><path d="M8 27v4l12 5v-4m20-11v4l-8 4" fill="none" stroke="#aeb5a6"/></svg>',
  sushi: '<svg viewBox="0 0 52 44" aria-hidden="true"><ellipse cx="26" cy="37" rx="21" ry="4" fill="#343827" stroke="none"/><rect x="4" y="29" width="44" height="5" rx="2" fill="#7f5636" stroke="#a9793f"/><g><rect x="7" y="21" width="12" height="7" rx="3.5" fill="#f7f2e5" stroke="#d9cfae"/><rect x="6" y="17" width="14" height="5" rx="2" fill="#ef8a4f" stroke="#f7b98a"/></g><g><rect x="21" y="21" width="12" height="7" rx="3.5" fill="#f7f2e5" stroke="#d9cfae"/><rect x="20" y="17" width="14" height="5" rx="2" fill="#e9b98a" stroke="#f3d5ae"/></g><g><rect x="35" y="21" width="12" height="7" rx="3.5" fill="#f7f2e5" stroke="#d9cfae"/><rect x="34" y="17" width="14" height="5" rx="2" fill="#8a5326" stroke="#b3793f"/></g><path d="M24 12c2-3 5-3 7 0" stroke="#8fbf4a"/><circle cx="15" cy="11" r="2" fill="#8fbf4a" stroke="#b6dc7d"/></svg>',
};

function renderRecipeButtons() {
  const host = $('#recipe-buttons'); host.replaceChildren();
  collection.forEach(recipe => {
    const object = recipe.kind === 'object';
    const button = node('button', 'recipe-card'); button.classList.toggle('active', state.recipe.id === recipe.id); button.setAttribute('aria-pressed', String(state.recipe.id === recipe.id)); button.setAttribute('aria-label', `切换到${recipe.name}`);
    const art = node('span', 'recipe-art'); art.innerHTML = thumbArt(recipe);
    const meta = node('span', 'recipe-meta'); meta.append(node('span', '', recipe.name), node('small', '', `${String(recipe.layers.length).padStart(2, '0')} ${object ? '个部件' : '层风味'} · 可交互`));
    const arrow = icon('arrow'); arrow.classList.add('recipe-arrow'); button.append(art, meta, arrow); button.addEventListener('click', () => safeApply(recipe)); host.append(button);
  });
  $('.topbar nav a span').textContent = String(collection.length).padStart(2, '0');
  document.body.dataset.collection = collection.length > 2 ? 'many' : 'few';
  $('#recipe-collection-hint').textContent = `COLLECTION · ${String(collection.length).padStart(2, '0')}`;
  requestAnimationFrame(() => {
    const list = $('#recipe-buttons'); const scrollable = list.scrollHeight > list.clientHeight + 1;
    list.classList.toggle('is-scrollable', scrollable);
    list.setAttribute('aria-label', scrollable ? `${collection.length} 件展品，可上下滚动查看全部` : `${collection.length} 件展品`);
  });
}

function applyRecipe(recipe, { temporary = false } = {}) {
  const clean = validateRecipe(recipe);
  const stageOn = clean.stage !== 'none';
  viewer.load(clean);
  viewer.setAutoRotate(false);
  viewer.setStage(stageOn);
  const index = temporary ? collection.length : upsertRecipe(clean);
  state.setRecipe(clean); isolated = false;
  const copy = kindCopy(clean);
  partQuery = ''; collapsedGroups.clear();
  const search = $('#part-search'); search.value = ''; search.placeholder = `搜索${partWord(clean)}`; search.setAttribute('aria-label', `搜索${partWord(clean)}`);
  document.body.dataset.kind = clean.kind;
  document.documentElement.style.setProperty('--accent', clean.accent);
  document.title = `${clean.name} · 解物志`;
  $('#food-name').textContent = clean.name; $('#food-name').classList.toggle('long-title', [...clean.name].length > 9);
  $('#food-english').textContent = clean.english; $('#food-subtitle').textContent = clean.subtitle; $('#food-description').textContent = clean.description; $('#food-origin').textContent = clean.origin;
  $('#chapter-label').textContent = copy.chapter; $('#chapter-number').textContent = String(index + 1).padStart(3, '0');
  $('#ingredients-panel').setAttribute('aria-label', `${partWord(clean)}与详情`);
  $('#composition-title').textContent = copy.composition; $('#ingredients-hint').textContent = copy.hint;
  $('#selection-title').textContent = copy.selectionTitle; $('#selection-copy').textContent = copy.selectionCopy; $('#detail-kicker-label').textContent = copy.notes; $('#pick-hint').textContent = partWord(clean);
  $('#editor-title').textContent = `调整${partWord(clean)}`; $('#part-editor').open = false;
  gizmoEnabled = false; $('#transform-toggle').setAttribute('aria-pressed', 'false'); $('#transform-toggle span').textContent = '在画面中拖动';
  const animation = $('#animation-toggle'); animation.hidden = !viewer.animationAvailable; animation.setAttribute('aria-pressed', 'false'); animation.setAttribute('aria-label', '播放模型动画'); animation.title = '播放模型动画'; animation.querySelector('use').setAttribute('href', '#i-play');
  $('#recipe-library-title').textContent = copy.library; $('#export-label').textContent = copy.exportLabel;
  $('#stage-toggle').setAttribute('aria-pressed', String(stageOn));
  $('#flavor-tags').replaceChildren(...clean.tags.map(tag => node('span', '', tag)));
  $('#detail').hidden = true; $('#selection-tip').hidden = false; $('#isolate').setAttribute('aria-pressed', 'false'); $('#isolate span').textContent = '单独查看';
  $('#rotate-toggle').setAttribute('aria-pressed', 'false'); $('#explosion').value = '82'; $('#explosion').style.setProperty('--progress', '82%');
  $('#scene-mode').textContent = 'EXPLODED VIEW'; stopDemoUI(); renderIngredients(); renderRecipeButtons();
  if (persistEnabled) queuePersist(state.recipe);
}

function safeApply(recipe) {
  try { applyRecipe(recipe); return true; }
  catch (error) { toast(error.message); return false; }
}

function setExplosion(value) {
  viewer.stopDemo(); viewer.setExplosion(value / 100); $('#explosion').value = String(value); $('#explosion').style.setProperty('--progress', `${value}%`);
}

const download = (text, fileName, type = 'application/json') => {
  const url = URL.createObjectURL(new Blob([text], { type })); const a = node('a'); a.href = url; a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};

try {
  viewer = new FoodViewer($('#stage'), {
    assets: assetLibrary, onPick: selectIngredient, onDemoStop: stopDemoUI,
    onTransform: layer => {
      const target = state.recipe.layers.find(item => item.id === layer.id);
      if (!target) return;
      target.position = [...layer.position]; target.exploded = [...layer.exploded];
      const saved = collection.find(recipe => recipe.id === state.recipe.id)?.layers.find(item => item.id === layer.id);
      if (saved) Object.assign(saved, { position: target.position, exploded: target.exploded });
      populateEditor(target); schedulePersist();
    },
    onProgress: progress => {
      const amount = Math.round(progress * 100); $('#explosion-output').value = `${amount}%`; $('#scene-mode').textContent = amount < 5 ? 'ASSEMBLED VIEW' : 'EXPLODED VIEW';
      if (viewer?.demo) { $('#explosion').value = String(amount); $('#explosion').style.setProperty('--progress', `${amount}%`); }
    },
    onExplodeMode: pan => {
      if ($('#gesture-hint')) $('#gesture-hint').textContent = pan ? '拖动平移' : '拖动旋转';
      $('#stage').setAttribute('aria-label', pan ? '交互式三维展品：拖拽平移、滚轮缩放；方向键旋转，加减键缩放' : '交互式三维展品：拖拽旋转、滚轮缩放；方向键旋转，加减键缩放');
    },
  });
  assetLibrary.setRenderer(viewer.renderer);
  applyRecipe(collection[0]);
} catch (error) {
  const loading = $('#loading'); loading.classList.add('error'); loading.replaceChildren(node('strong', '', '暂时无法启动 3D 视图'), node('span', '', '请使用支持 WebGL 2 的新版 Edge 或 Chrome，并启用图形加速。'));
  $('#stage').setAttribute('aria-busy', 'false');
  document.querySelectorAll('.control-deck button,.scene-tools button,#explosion,#open-config').forEach(control => { control.disabled = true; });
  console.error(error);
}

document.querySelectorAll('#part-editor [data-edit]').forEach(input => {
  input.addEventListener('input', () => applyEditor());
  input.addEventListener('change', () => { const layer = selectedLayer(); if (layer) populateEditor(layer); schedulePersist(true); });
});
$('#part-search').addEventListener('input', event => { partQuery = event.target.value; renderIngredients(); });
$('#part-search').addEventListener('keydown', event => { if (event.key === 'Escape' && event.target.value) { event.target.value = ''; partQuery = ''; renderIngredients(); } });
$('#explosion').addEventListener('input', event => setExplosion(Number(event.target.value)));
$('#collapse').addEventListener('click', () => setExplosion(0));
$('#expand').addEventListener('click', () => setExplosion(100));
$('#reset').addEventListener('click', () => { viewer.stopDemo(); viewer.setAutoRotate(false); $('#rotate-toggle').setAttribute('aria-pressed', 'false'); isolated = false; state.hidden.clear(); selectIngredient(null); setExplosion(82); viewer.resetCamera(); toast(`已恢复默认视角与全部${partWord(state.recipe)}`); });
$('#rotate-toggle').addEventListener('click', event => { const enabled = event.currentTarget.getAttribute('aria-pressed') !== 'true'; event.currentTarget.setAttribute('aria-pressed', String(enabled)); viewer.setAutoRotate(enabled); });
$('#animation-toggle').addEventListener('click', event => {
  const enabled = event.currentTarget.getAttribute('aria-pressed') !== 'true';
  const playing = viewer.setAnimationPlaying(enabled);
  event.currentTarget.setAttribute('aria-pressed', String(playing));
  event.currentTarget.setAttribute('aria-label', playing ? '暂停模型动画' : '播放模型动画');
  event.currentTarget.title = playing ? '暂停模型动画' : '播放模型动画';
  event.currentTarget.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
});
$('#stage-toggle').addEventListener('click', event => {
  const enabled = event.currentTarget.getAttribute('aria-pressed') !== 'true';
  event.currentTarget.setAttribute('aria-pressed', String(enabled)); viewer.setStage(enabled);
  state.recipe.stage = enabled ? 'pedestal' : 'none';
  const saved = collection.find(item => item.id === state.recipe.id); if (saved) saved.stage = state.recipe.stage;
  schedulePersist(true);
});
$('#labels-toggle').addEventListener('click', event => { const enabled = event.currentTarget.getAttribute('aria-pressed') !== 'true'; event.currentTarget.setAttribute('aria-pressed', String(enabled)); viewer.setLabels(enabled); });
$('#play').addEventListener('click', () => { const enabled = !viewer.demo; viewer.setDemo(enabled); if (!enabled) stopDemoUI(); else { $('#play').setAttribute('aria-pressed', 'true'); $('#play').setAttribute('aria-label', '暂停演示'); $('#play use').setAttribute('href', '#i-pause'); $('#play span').textContent = '暂停演示'; } });
$('#close-detail').addEventListener('click', () => selectIngredient(null));
$('#transform-toggle').addEventListener('click', () => { if (!state.selectedId) return; setGizmoState(!gizmoEnabled); });
$('#isolate').addEventListener('click', () => { isolated = !isolated; if (isolated) state.hidden.delete(state.selectedId); syncVisibility(); renderIngredients(); $('#isolate').setAttribute('aria-pressed', String(isolated)); $('#isolate span').textContent = isolated ? '显示全部' : '单独查看'; });
$('#open-config').addEventListener('click', () => {
  viewer.stopDemo(); renderVaultList(); renderPerformanceStatus();
  $('#import-error').textContent = ''; $('#export-error').textContent = ''; $('#glb-error').textContent = ''; $('#glb-status').textContent = '';
  if (typeof clearArmed !== 'undefined') {
    clearTimeout(clearTimer); clearArmed = false;
    const clearButton = $('#clear-storage'); clearButton.classList.remove('armed'); clearButton.textContent = '清空本地存档';
  }
  $('#config-dialog').showModal();
});
$('#close-config').addEventListener('click', () => $('#config-dialog').close());
$('#open-credits').addEventListener('click', event => { event.preventDefault(); $('#credits-dialog').showModal(); });
$('#close-credits').addEventListener('click', () => $('#credits-dialog').close());
$('#model-types').textContent = `食材模型 ${INGREDIENT_MODELS.join(' / ')} ｜ 通用基元 ${PRIMITIVE_MODELS.join(' / ')}`;

$('#export-recipe').addEventListener('click', () => {
  const exportError = text => { const element = $('#export-error'); if (element) element.textContent = text || ''; };
  exportError('');
  try {
    if (state.recipe.kind === 'object') {
      const assets = assetLibrary.getAssetsFor(state.recipe);
      const bundle = createAtlasBundle(state.recipe, assets);
      const fileName = `${state.recipe.id}.object-atlas.json`;
      download(JSON.stringify(bundle), fileName);
      // Close the modal so the success toast is not hidden behind the dialog backdrop.
      $('#config-dialog').close();
      toast(assets.length ? `场景包已导出：${fileName}（含 ${assets.length} 个 GLB 资产）` : `场景包已导出：${fileName}（纯基元展品，无需 GLB）`);
    } else {
      const fileName = `${state.recipe.id}.json`;
      download(JSON.stringify(state.recipe, null, 2), fileName);
      $('#config-dialog').close();
      toast(`食谱已导出：${fileName}，可编辑后重新导入`);
    }
  } catch (error) { exportError(error.message); toast(`导出失败：${error.message}`); }
});

$('#import-label').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('#recipe-file').click(); } });
$('#glb-label').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!event.currentTarget.getAttribute('aria-busy')) $('#glb-files').click(); } });

$('#recipe-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  $('#import-error').textContent = '';
  try {
    if (file.size > 95 * 1024 * 1024) throw new Error('JSON 文件不能超过 95 MB');
    let parsed; try { parsed = JSON.parse(await file.text()); } catch { throw new Error('无法读取 JSON，请检查括号、引号与逗号后重试。'); }
    if (parsed?.format === 'object-atlas') {
      const bundle = parseAtlasBundle(parsed);
      const source = validateRecipe(bundle.recipe);
      if (source.kind !== 'object') throw new Error('场景包中的展品必须是 object 类型');
      const mapping = bundle.assets.length ? await assetLibrary.registerBundleAssets(bundle.assets) : new Map();
      const rewritten = { ...source, layers: source.layers.map(layer => layer.model === 'glb' ? { ...layer, asset: { ...layer.asset, id: mapping.get(layer.asset.id) } } : layer) };
      if (rewritten.layers.some(layer => layer.model === 'glb' && !layer.asset.id)) throw new Error('场景包缺少某个部件的 GLB 资产');
      applyRecipe(rewritten);
      toast(`已载入场景包「${rewritten.name}」`);
    } else {
      if (file.size > 100 * 1024) throw new Error('普通食谱 JSON 不能超过 100 KB；含 GLB 的展品请导入场景包');
      const next = validateRecipe(parsed);
      if (next.kind === 'object') throw new Error('含 GLB 的物件请通过「导出场景包」携带资产后重新导入');
      applyRecipe(next);
      toast(`已载入「${next.name}」`);
    }
    $('#config-dialog').close();
  } catch (error) { $('#import-error').textContent = error.message; }
  finally { event.target.value = ''; }
});

let clearArmed = false;
let clearTimer;
$('#clear-storage').addEventListener('click', async event => {
  const button = event.currentTarget;
  if (!clearArmed) {
    clearArmed = true; button.classList.add('armed'); button.textContent = '再次点击确认清空';
    clearTimer = setTimeout(() => { clearArmed = false; button.classList.remove('armed'); button.textContent = '清空本地存档'; }, 3500);
    return;
  }
  clearTimeout(clearTimer); clearArmed = false;
  button.disabled = true; button.textContent = '正在清空…';
  persistEnabled = false; clearTimeout(persistTimer);
  await saveQueue;
  try {
    await localStore.clearAll();
    persistedAssetIds.clear(); persistedRecipeIds.clear(); savedVaultItems.clear(); performanceBaseline = null; renderVaultList();
    for (let index = collection.length - 1; index >= 0; index--) if (!presetIds.has(collection[index].id)) collection.splice(index, 1);
    const removedCurrent = !presetIds.has(state.recipe.id);
    if (removedCurrent) applyRecipe(collection[0]);
    else renderRecipeButtons();
    document.body.dataset.savedRecipe = ''; document.body.dataset.vaultCount = '0'; document.body.dataset.vaultState = 'ok'; document.body.dataset.savedAt = '';
    setVaultStatus('本地存档已清空；当前会话中的展品仍可导出。');
    toast('本地存档已清空');
  } catch (error) {
    setVaultStatus(`清空失败：${error.message}`, 'error');
  } finally {
    button.disabled = false; button.classList.remove('armed'); button.textContent = '清空本地存档';
    persistEnabled = true;
  }
});

async function importGlbFiles(files) {
  if (glbImporting || !files.length) return;
  glbImporting = true;
  const controller = new AbortController(); importAbort = controller;
  const input = $('#glb-files'); const label = $('#glb-label'); const cancel = $('#glb-cancel');
  $('#glb-error').textContent = ''; $('#glb-status').textContent = `准备解析 ${files.length} 个 GLB 文件…`;
  input.disabled = true; label.setAttribute('aria-busy', 'true'); label.style.opacity = '0.5';
  cancel.hidden = false; cancel.disabled = false;
  try {
    await new Promise(resolve => setTimeout(resolve, 20));
    const result = await assetLibrary.importFiles(files, {
      signal: controller.signal,
      onProgress: async ({ current, total, fileName }) => {
        $('#glb-status').textContent = `正在解析 ${current}/${total}：${fileName}`;
        await new Promise(resolve => setTimeout(resolve, 16));
      },
    });
    if (controller.signal.aborted) throw Object.assign(new Error('已取消 GLB 导入'), { name: 'AbortError' });
    const id = `object-${Date.now().toString(36)}-${(objectSequence += 1).toString(36)}`;
    const recipe = buildObjectRecipe({ id, fileName: result.fileNames.length === 1 ? result.fileNames[0] : '组合物件', files: result.fileNames, parts: result.parts });
    applyRecipe(recipe);
    $('#config-dialog').close();
    toast(result.animated ? `已载入动画模型「${recipe.name}」· 可播放骨骼动画` : result.parts.length === 1 ? `已载入「${recipe.name}」；只识别到 1 个部件，拆解效果有限` : `已拆解「${recipe.name}」· ${result.parts.length} 个部件`);
  } catch (error) {
    if (error.name === 'AbortError') toast('已取消 GLB 导入');
    else $('#glb-error').textContent = error.message;
  } finally { glbImporting = false; if (importAbort === controller) importAbort = null; input.disabled = false; input.value = ''; label.removeAttribute('aria-busy'); label.style.opacity = ''; $('#glb-status').textContent = ''; cancel.hidden = true; }
}

$('#glb-cancel').addEventListener('click', () => {
  if (!importAbort) return;
  importAbort.abort(); $('#glb-status').textContent = '正在取消导入…'; $('#glb-cancel').disabled = true;
});

function renderPerformanceStatus() {
  const element = $('#perf-status'); if (!element) return;
  if (!performanceBaseline) { element.textContent = '尚未测量。'; delete element.dataset.fps; return; }
  element.textContent = `上次基线：${Number(performanceBaseline.fps).toFixed(1)} FPS · ${performanceBaseline.drawCalls} draw calls · ${Number(performanceBaseline.triangles).toLocaleString()} 三角面 · ${performanceBaseline.gpu}（${performanceBaseline.recipeName || '展品'}）`;
  element.dataset.fps = String(performanceBaseline.fps);
  element.dataset.draws = String(performanceBaseline.drawCalls);
  element.dataset.tris = String(performanceBaseline.triangles);
  element.dataset.gpu = performanceBaseline.gpu;
}

$('#measure-performance').addEventListener('click', async event => {
  const button = event.currentTarget; button.disabled = true; button.textContent = '测量中…';
  const element = $('#perf-status'); element.textContent = '正在连续渲染当前展品…'; element.dataset.state = 'ok';
  try {
    const result = await viewer.measurePerformance(1200);
    const previous = performanceBaseline;
    const comparable = previous && previous.recipeId === state.recipe.id && previous.gpu === result.gpu;
    const delta = comparable ? result.fps - previous.fps : null;
    performanceBaseline = { ...result, recipeId: state.recipe.id, recipeName: state.recipe.name, at: Date.now() };
    await localStore.setSetting('performanceBaseline', performanceBaseline).catch(() => {});
    element.textContent = `当前 ${result.fps.toFixed(1)} FPS · ${result.drawCalls} draw calls · ${Number(result.triangles).toLocaleString()} 三角面 · ${result.width}×${result.height} @${result.pixelRatio}x · ${result.gpu}${delta === null ? '' : `；较上次 ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} FPS`}`;
    element.dataset.fps = String(result.fps); element.dataset.draws = String(result.drawCalls); element.dataset.tris = String(result.triangles); element.dataset.gpu = result.gpu;
    element.dataset.state = 'ok';
  } catch (error) {
    element.textContent = `测量失败：${error.message}`; element.dataset.state = 'error';
  } finally { button.disabled = false; button.textContent = '测量当前展品'; }
});

$('#glb-files').addEventListener('change', async event => {
  const files = [...event.target.files]; event.target.value = '';
  await importGlbFiles(files);
});

const dropZone = $('#glb-drop');
const clearDrop = () => dropZone.classList.remove('dragging');
['dragenter', 'dragover'].forEach(type => dropZone.addEventListener(type, event => {
  event.preventDefault(); clearDrop();
  event.dataTransfer.dropEffect = 'copy';
  if (!glbImporting) dropZone.classList.add('dragging');
}));
dropZone.addEventListener('dragleave', event => { if (!dropZone.contains(event.relatedTarget)) clearDrop(); });
dropZone.addEventListener('drop', event => {
  event.preventDefault(); clearDrop();
  const files = [...(event.dataTransfer?.files || [])].filter(file => /\.glb$/i.test(file.name));
  if (!files.length) { $('#glb-error').textContent = '请拖入 .glb 文件'; return; }
  importGlbFiles(files);
});

/* ---------- Exhibit builder ---------- */
const DEGREES = 180 / Math.PI;
const builder = { history: createHistory(createDraft()), selected: null, previewing: false, restore: null, persistBefore: false, audit: null };
const builderDraft = () => builder.history.current();
const builderError = text => { $('#builder-error').textContent = text || ''; };

function editBuilder(mutate) {
  const next = structuredClone(builderDraft());
  const created = mutate(next);
  if (created?.id) builder.selected = created.id;
  builder.history.commit(next);
  builder.audit = null;
  renderBuilder();
  if (builder.previewing) refreshPreview();
  return created;
}

function renderPalette() {
  const host = $('#builder-palette');
  if (host.dataset.ready) return;
  host.dataset.ready = 'true';
  for (const group of PALETTE) {
    host.append(node('p', 'builder-group-title', group.group));
    for (const item of group.items) {
      const button = node('button', 'palette-item'); button.type = 'button'; button.title = item.model;
      const swatch = node('i'); swatch.style.background = item.color;
      button.append(swatch, node('span', '', item.label));
      button.addEventListener('click', () => editBuilder(draft => addPart(draft, item.model)));
      host.append(button);
    }
  }
}

function renderFields(draft) {
  const host = $('#builder-fields'); host.replaceChildren();
  const layer = draft.layers.find(item => item.id === builder.selected);
  if (!layer) { host.append(node('p', 'builder-hint', '在中间选中一个部件，就能改名称、颜色、材质与坐标。删除用列表右侧的「删」。')); return; }
  const field = (key, label, value, kind) => {
    const wrap = node('label', 'builder-field');
    wrap.append(node('span', '', label));
    const input = node(kind === 'area' ? 'textarea' : kind === 'select' ? 'select' : 'input');
    if (kind !== 'select') input.type = kind === 'color' ? 'color' : 'text';
    input.value = value; input.dataset.bfield = key;
    if (kind === 'select') for (const option of ['', ...SUPPORTED_FINISHES]) { const element = node('option', '', option || '默认（跟随模型）'); element.value = option; input.append(element); }
    wrap.append(input); host.append(wrap);
  };
  field('name', '名称', layer.name);
  field('description', '说明', layer.description, 'area');
  field('amount', '用量', layer.amount);
  field('taste', '质感', layer.taste);
  field('color', '颜色', layer.color, 'color');
  field('finish', '材质档', layer.finish ?? '', 'select');
  const vector = (key, label, values, degrees) => {
    const wrap = node('div', 'builder-field');
    wrap.append(node('span', '', label));
    const grid = node('div', 'builder-vector');
    values.forEach((value, axis) => {
      const cell = node('label', 'editor-field');
      cell.append(node('b', '', ['X', 'Y', 'Z'][axis]));
      const input = node('input'); input.type = 'number'; input.step = degrees ? '5' : '0.05';
      input.value = String(degrees ? Math.round(value * DEGREES) : value);
      input.dataset.bvec = key; input.dataset.axis = String(axis);
      input.setAttribute('aria-label', `${label} ${['X', 'Y', 'Z'][axis]}`);
      cell.append(input); grid.append(cell);
    });
    wrap.append(grid); host.append(wrap);
  };
  vector('position', '合拢位置', layer.position);
  vector('exploded', '展开位置', layer.exploded);
  vector('scale', '尺寸（= 世界单位）', layer.scale);
  vector('rotation', '旋转°', layer.rotation, true);
}

function renderAudit(draft) {
  const line = $('#builder-audit');
  if (!builder.audit) {
    line.dataset.state = '';
    line.textContent = draft.layers.length ? '体检未运行：改完点「体检」，红灯清零再采纳。' : '还没有部件。';
    return;
  }
  const { warns, notes, skipped } = builder.audit;
  const blocks = [];
  blocks.push(warns.length ? `红灯 ${warns.length}\n${warns.map(warn => `· ${warn.text}`).join('\n')}` : '红灯 0：无悬空、展开后互不遮挡');
  if (notes.length) blocks.push(`复核 ${notes.length} 项（嵌套或沉入，多为有意设计，看预览确认）`);
  if (skipped) blocks.push(`${skipped} 个 GLB 部件不参与探针`);
  line.dataset.state = warns.length ? 'bad' : notes.length ? 'warn' : 'ok';
  line.textContent = blocks.join('\n');
}

function renderBuilder() {
  const draft = builderDraft();
  renderPalette();
  const name = $('#builder-name'); if (document.activeElement !== name) name.value = draft.name;
  const kind = $('#builder-kind'); if (document.activeElement !== kind) kind.value = draft.kind;
  const accent = $('#builder-accent'); if (document.activeElement !== accent) accent.value = draft.accent;
  $('#builder-count').textContent = String(draft.layers.length);

  const list = $('#builder-parts'); list.replaceChildren();
  if (!draft.layers.length) list.append(node('li', 'builder-empty', '还没有部件：从左侧模型库里点一下就能加。'));
  draft.layers.forEach((layer, index) => {
    const row = node('li', 'builder-row'); row.classList.toggle('selected', builder.selected === layer.id);
    const swatch = node('i'); swatch.style.background = layer.color;
    const label = node('button', 'row-name', `${String(index + 1).padStart(2, '0')} ${layer.name}`);
    label.type = 'button'; label.setAttribute('aria-label', `选中 ${layer.name}`);
    label.addEventListener('click', () => { builder.selected = layer.id; renderBuilder(); });
    const control = (text, title, run) => { const button = node('button', '', text); button.type = 'button'; button.title = title; button.setAttribute('aria-label', `${title} ${layer.name}`); button.addEventListener('click', run); return button; };
    row.append(swatch, label,
      control('↑', '上移', () => editBuilder(draft2 => movePart(draft2, layer.id, -1))),
      control('↓', '下移', () => editBuilder(draft2 => movePart(draft2, layer.id, 1))),
      control('删', '删除部件', () => editBuilder(draft2 => { removePart(draft2, layer.id); if (builder.selected === layer.id) builder.selected = null; })));
    list.append(row);
  });

  renderFields(draft);
  renderAudit(draft);
  $('[data-b="undo"]').disabled = !builder.history.canUndo();
  $('[data-b="redo"]').disabled = !builder.history.canRedo();
}

function refreshPreview() {
  try {
    const recipe = toRecipe(builderDraft());
    applyRecipe(recipe, { temporary: true });
    $('#preview-name').textContent = `预览：${recipe.name} · ${recipe.layers.length} 件`;
    builderError('');
  } catch (error) { builderError(error.message); }
}

function startPreview() {
  try {
    toRecipe(builderDraft());
  } catch (error) { builderError(error.message); return; }
  if (!builder.previewing) {
    builder.restore = structuredClone(state.recipe);
    builder.persistBefore = persistEnabled;
    persistEnabled = false;
    builder.previewing = true;
  }
  builderError('');
  $('#builder-dialog').close();
  $('#builder-preview-bar').hidden = false;
  refreshPreview();
  toast('预览中：可旋转、拆解、拖动滑杆');
}

function stopPreview({ keep = false } = {}) {
  if (!builder.previewing) return;
  builder.previewing = false;
  $('#builder-preview-bar').hidden = true;
  persistEnabled = builder.persistBefore;
  if (!keep && builder.restore) applyRecipe(builder.restore);
  builder.restore = null;
}

function commitDraft() {
  let recipe;
  try { recipe = toRecipe(builderDraft()); } catch (error) { builderError(error.message); return; }
  const audit = auditDraft(builderDraft());
  builder.audit = audit;
  renderBuilder();
  if (audit.warns.length) { builderError(`体检未通过：${audit.warns[0].text}`); toast('体检有红灯，先修掉再加进图鉴'); return; }
  const id = collection.some(item => item.id === recipe.id) ? `custom-${Date.now().toString(36)}` : recipe.id;
  const final = { ...recipe, id };
  upsertRecipe(final);
  stopPreview({ keep: true });
  persistEnabled = true;
  applyRecipe(final);
  builderError('');
  toast(`已加入图鉴：${final.name}`);
  builder.history = createHistory(createDraft());
  builder.selected = null;
  builder.audit = null;
  renderBuilder();
}

$('#open-builder').addEventListener('click', () => {
  $('#config-dialog').close();
  builderError('');
  renderBuilder();
  $('#builder-dialog').showModal();
});
$('#builder-close').addEventListener('click', () => { if (builder.previewing) $('#builder-dialog').showModal(); else $('#builder-dialog').close(); });
$('#builder-preview-bar').addEventListener('click', event => {
  const action = event.target.dataset?.p;
  if (!action) return;
  if (action === 'edit') { stopPreview(); $('#builder-dialog').showModal(); }
  if (action === 'commit') commitDraft();
  if (action === 'exit') { stopPreview(); $('#builder-dialog').showModal(); }
});
$('#builder-preview').addEventListener('click', startPreview);
$('#builder-export').addEventListener('click', () => {
  try {
    const recipe = toRecipe(builderDraft());
    download(JSON.stringify(recipe, null, 2), `${recipe.id}.exhibit.json`);
    toast('已导出展品 JSON');
  } catch (error) { builderError(error.message); }
});
$('#builder-import-label').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('#builder-file').click(); } });
$('#builder-file').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 100 * 1024) throw new Error('草稿 JSON 不能超过 100 KB');
    const parsed = JSON.parse(await file.text());
    const recipe = validateRecipe(parsed.format === 'object-atlas' ? parsed.recipe : parsed);
    if (recipe.layers.some(layer => layer.model === 'glb')) throw new Error('搭建台只编辑程序化部件；含 GLB 的展品请用「导入 JSON 食谱 / 场景包」');
    builder.history = createHistory(recipe);
    builder.selected = recipe.layers[0]?.id ?? null;
    builder.audit = null;
    builderError('');
    renderBuilder();
    toast(`已载入草稿「${recipe.name}」到搭建台`);
  } catch (error) { builderError(`草稿读取失败：${error.message}`); }
});
$('#builder-name').addEventListener('change', event => editBuilder(draft => { draft.name = event.target.value.trim().slice(0, 24) || draft.name; }));
$('#builder-accent').addEventListener('change', event => editBuilder(draft => { draft.accent = event.target.value; }));
$('#builder-kind').addEventListener('change', event => editBuilder(draft => {
  draft.kind = event.target.value === 'food' ? 'food' : 'object';
  draft.stage = draft.kind === 'food' ? 'pedestal' : 'none';
}));
$('#builder-fields').addEventListener('change', event => {
  const element = event.target;
  const id = builder.selected;
  if (!id) return;
  if (element.dataset.bfield) {
    const key = element.dataset.bfield;
    const value = key === 'finish' ? (element.value || null) : element.value;
    editBuilder(draft => patchPart(draft, id, { [key]: value }));
    return;
  }
  if (element.dataset.bvec) {
    const key = element.dataset.bvec;
    const axis = Number(element.dataset.axis);
    const layer = builderDraft().layers.find(item => item.id === id);
    if (!layer) return;
    const numbers = [...layer[key]];
    const raw = Number(element.value);
    numbers[axis] = Number.isFinite(raw) ? (key === 'rotation' ? raw / DEGREES : raw) : numbers[axis];
    editBuilder(draft => patchPart(draft, id, { [key]: numbers }));
  }
});
document.querySelectorAll('.builder-tools [data-b]').forEach(button => button.addEventListener('click', () => {
  const action = button.dataset.b;
  if (action === 'settle') editBuilder(settleStack);
  else if (action === 'fan') editBuilder(fanExploded);
  else if (action === 'audit') { builder.audit = auditDraft(builderDraft()); renderBuilder(); }
  else if (action === 'undo' || action === 'redo') {
    const draft = action === 'undo' ? builder.history.undo() : builder.history.redo();
    builder.audit = null;
    if (draft && !draft.layers.some(layer => layer.id === builder.selected)) builder.selected = draft.layers[0]?.id ?? null;
    renderBuilder();
    if (builder.previewing) refreshPreview();
  }
}));
$('#builder-dialog').addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
  event.preventDefault();
  const button = $(event.shiftKey ? '[data-b="redo"]' : '[data-b="undo"]');
  if (!button.disabled) button.click();
});

/* 09 · D3 入口发现性：移动端首屏提示「下面有 3D 展台 / 哪里能搭建」。
 * 只做提示与跳转，不碰 3D 场景、卡片数据与导入导出逻辑；滚到画布即淡出。 */
{
  const hint = $('#stage-hint');
  if (hint) {
    const shell = $('#stage')?.closest('.scene-shell');
    const jump = $('#jump-stage');
    const builderButton = $('#jump-builder');
    const dismiss = () => {
      if (hint.classList.contains('is-dismissed')) return;
      hint.classList.add('is-dismissed');
      hint.setAttribute('aria-hidden', 'true');
    };
    const check = () => {
      if (!shell) return;
      if (shell.getBoundingClientRect().top < window.innerHeight * 0.72) dismiss();
    };
    jump?.addEventListener('click', () => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      shell?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    });
    builderButton?.addEventListener('click', () => { $('#open-builder').click(); });
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    check();
  }
}

restoreLocalVault();
