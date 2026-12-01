import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFoodModel } from './models.js';
import { createExplosionContext, getLayerPosition } from './recipe.js';
import { MAX_POSITION } from './limits.js';

const disposeObject = root => {
  const geometries = new Set(); const materials = new Set();
  root.traverse(object => { if (object.geometry) geometries.add(object.geometry); if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach(m => materials.add(m)); });
  geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose());
};

export class FoodViewer {
  constructor(container, { onPick, onProgress, onDemoStop, onTransform, onExplodeMode, assets }) {
    this.container = container; this.onPick = onPick; this.onProgress = onProgress; this.onDemoStop = onDemoStop; this.onTransform = onTransform; this.onExplodeMode = onExplodeMode; this.assets = assets;
    this.stageVisible = true; this.gizmoStart = null; this.gizmoEnabled = false; this.suppressPickUntil = 0;
    this.mixers = []; this.animationAvailable = false; this.animationPlaying = false;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.progress = 0.82; this.target = 0.82; this.dirty = true; this.refit = 0; this.labelsEnabled = true; this.selectedId = null; this.demo = false; this.dragging = false; this.explodeMode = false;
    this.autoRotateEnabled = false; this.autoRotateDelay = 3000; this.lastInteraction = performance.now();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 1000);
    this.camera.position.set(6, 6, 12);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.prepend(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); this.stopDemo(); const loading = document.querySelector('#loading'); loading.hidden = false; loading.classList.add('error'); loading.textContent = '图形上下文已丢失，请刷新页面重试。'; container.dataset.ready = 'false'; });
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.48;
    room.dispose(); pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight('#fff0cf', '#4e5540', 0.9));
    const key = new THREE.DirectionalLight('#ffdda5', 2.8); key.position.set(-4, 9, 7); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -5, right: 5, top: 8, bottom: -5, near: 0.5, far: 25 }); key.shadow.bias = -0.001; key.shadow.normalBias = 0.035;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#ffe3a5', 1.8); rim.position.set(5, 7, -5); this.scene.add(rim);
    const fill = new THREE.DirectionalLight('#d9e9d2', 0.55); fill.position.set(2, 3, 7); this.scene.add(fill);
    this.food = new THREE.Group(); this.scene.add(this.food);
    this.podium = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.83, 1.87, 0.19, 96), new THREE.MeshStandardMaterial({ color: '#303528', roughness: 0.7, metalness: 0.12 })); base.position.y = -0.12; base.receiveShadow = true; this.podium.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.79, 0.009, 6, 96), new THREE.MeshStandardMaterial({ color: '#b4a374', metalness: 0.55, roughness: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.y = -0.016; this.podium.add(ring);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.08 })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -0.23; shadow.receiveShadow = true; this.podium.add(shadow);
    this.scene.add(this.podium);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08; this.controls.enablePan = false;
    this.controls.minPolarAngle = Math.PI * 0.18; this.controls.maxPolarAngle = Math.PI * 0.55;
    this.controls.minDistance = 3; this.controls.maxDistance = 500; this.controls.autoRotateSpeed = 0.6;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.controls.addEventListener('start', () => { this.dragging = true; this.refit = 0; this.lastInteraction = performance.now(); this.controls.autoRotate = false; this.stopDemo(); });
    this.controls.addEventListener('end', () => { this.dragging = false; });
    this.applyExplodeControls();
    this.container.dataset.autoRotate = 'off';
    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.setMode('translate'); this.transformControls.setSize(0.8);
    this.scene.add(this.transformControls.getHelper());
    this.transformControls.addEventListener('mouseDown', () => {
      const object = this.transformControls.object; const layer = object?.userData?.layer;
      if (!layer) return;
      this.suppressPickUntil = performance.now() + 400;
      this.controls.enabled = false;
      this.gizmoStart = { objectPosition: object.position.clone(), position: [...layer.position], exploded: [...layer.exploded] };
    });
    this.transformControls.addEventListener('objectChange', () => {
      const object = this.transformControls.object; const layer = object?.userData?.layer;
      if (!object || !layer || !this.gizmoStart) return;
      const delta = object.position.clone().sub(this.gizmoStart.objectPosition);
      layer.position = [0, 1, 2].map(axis => Math.max(-MAX_POSITION, Math.min(MAX_POSITION, this.gizmoStart.position[axis] + delta.getComponent(axis))));
      layer.exploded = [0, 1, 2].map(axis => Math.max(-MAX_POSITION, Math.min(MAX_POSITION, this.gizmoStart.exploded[axis] + delta.getComponent(axis))));
      this.positionStage(); this.dirty = true;
      this.onTransform?.(layer);
    });
    this.transformControls.addEventListener('mouseUp', () => {
      this.suppressPickUntil = performance.now() + 250;
      this.controls.enabled = true;
      this.gizmoStart = null; this.refit = 20; this.dirty = true;
    });
    this.container.dataset.gizmo = 'off';
    this.raycaster = new THREE.Raycaster(); this.pointer = new THREE.Vector2();
    this._box = new THREE.Box3(); this._corner = new THREE.Vector3(); this.hoverId = null; this.hoverCheck = 0;
    this.renderer.domElement.addEventListener('pointerdown', e => { this.pointerDown = [e.clientX, e.clientY]; });
    this.renderer.domElement.addEventListener('pointerup', e => {
      if (performance.now() < this.suppressPickUntil) return;
      if (!this.pointerDown || Math.hypot(e.clientX - this.pointerDown[0], e.clientY - this.pointerDown[1]) > 6) return;
      const rect = this.renderer.domElement.getBoundingClientRect(); this.pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.food.children.filter(c => c.visible), true);
      if (hits.length) this.onPick(hits[0].object.userData.layerId);
      else { const fallback = this.pickAtScreen(e.clientX, e.clientY, 12); if (fallback) this.onPick(fallback); }
    });
    this.renderer.domElement.addEventListener('pointermove', e => {
      if (e.buttons || performance.now() < this.suppressPickUntil) { this.setHover(null); return; }
      const now = performance.now(); if (now - this.hoverCheck < 80) return; this.hoverCheck = now;
      this.setHover(this.pickAtScreen(e.clientX, e.clientY, 24));
    });
    this.renderer.domElement.addEventListener('pointerleave', () => this.setHover(null));
    container.addEventListener('keydown', e => {
      if (e.target !== container) return;
      const delta = this.camera.position.clone().sub(this.controls.target);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') delta.applyAxisAngle(new THREE.Vector3(0, 1, 0), e.key === 'ArrowLeft' ? -0.12 : 0.12);
      else if (['+', '=', '-', '_'].includes(e.key)) delta.multiplyScalar(['+', '='].includes(e.key) ? 0.9 : 1.1);
      else if (e.key === 'Escape') { this.onPick(null); return; } else return;
      e.preventDefault(); this.stopDemo(); delta.clampLength(3, 500); this.camera.position.copy(this.controls.target).add(delta); this.controls.update(); this.dirty = true;
    });
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(container);
    this.previous = performance.now(); this.animate = this.animate.bind(this); this.frame = requestAnimationFrame(this.animate);
  }

  load(recipe) {
    const old = [...this.food.children];
    const next = new THREE.Group();
    const explodeCtx = createExplosionContext(recipe);
    try {
      recipe.layers.forEach((layer, index) => {
        let object;
        if (layer.model === 'glb') {
          if (!this.assets) throw new Error('当前查看器没有挂载 GLB 资产库');
          object = this.assets.createInstance(layer.asset);
        } else {
          object = createFoodModel(layer.model, { color: layer.color, seed: index + 11, finish: layer.finish });
        }
        object.name = layer.id; object.userData.layer = layer;
        object.scale.fromArray(layer.scale); object.rotation.set(...layer.rotation);
        object.position.fromArray(getLayerPosition(layer, 0.82, explodeCtx));
        object.traverse(mesh => { mesh.userData.layerId = layer.id; });
        next.add(object);
      });
    } catch (error) { disposeObject(next); throw error; }
    this.stopDemo();
    if (this.gizmoEnabled) this.disableGizmo();
    this.mixers.forEach(({ mixer }) => mixer.stopAllAction());
    this.mixers = []; this.animationAvailable = false; this.animationPlaying = false;
    this.controls.autoRotate = false; this.lastInteraction = performance.now();
    this.container.dataset.autoRotate = this.autoRotateEnabled ? 'waiting' : 'off';
    this.isolatedId = null; this.setHover(null);
    this.explodeCtx = explodeCtx;
    old.forEach(object => { this.food.remove(object); disposeObject(object); });
    [...next.children].forEach(object => this.food.add(object));
    this.food.children.forEach(object => {
      const clips = object.userData.animationClips;
      if (!clips?.length) return;
      const mixer = new THREE.AnimationMixer(object);
      const actions = clips.map(clip => { const action = mixer.clipAction(clip); action.play(); action.paused = true; return action; });
      this.mixers.push({ mixer, actions }); this.animationAvailable = true;
    });
    this.recipe = recipe; this.progress = 0.82; this.target = 0.82; this.selectedId = null;
    this.podium.visible = this.stageVisible;
    this.container.dataset.podium = this.podium.visible ? 'visible' : 'hidden';
    this.positionStage();
    this.refit = 0;
    this.buildLabels(); this.resize(); this.resetCamera(); this.onProgress(this.progress); this.syncExplodeMode();
    this.render();
  }

  buildLabels() {
    const host = document.querySelector('#scene-labels'); host.replaceChildren(); this.labels = [];
    const candidates = [];
    const labels = Math.min(5, Math.max(0, this.recipe.layers.length - 1));
    for (let i = 0; i < labels; i++) candidates.push(this.recipe.layers[1 + Math.round(i * (this.recipe.layers.length - 2) / Math.max(1, labels - 1))]);
    candidates.forEach((layer, index) => {
      const tag = document.createElement('button'); tag.className = 'scene-tag'; tag.type = 'button'; tag.setAttribute('aria-label', `标注 ${layer.name}`);
      const number = document.createElement('small'); number.textContent = `${this.recipe.layers.findIndex(l => l.id === layer.id) + 1}`.padStart(2, '0');
      const text = document.createElement('span'); text.textContent = layer.name; tag.append(number, text); tag.addEventListener('click', () => this.onPick(layer.id)); host.append(tag);
      this.labels.push({ element: tag, object: this.food.children.find(object => object.name === layer.id), side: index % 2 ? -1 : 1 });
    });
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height, false); this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
    if (this.recipe) { this.fit(true); this.render(); }
  }

  fit(immediate = false) {
    const bounds = new THREE.Box3();
    this.food.children.filter(child => child.visible).forEach(child => bounds.expandByObject(child));
    if (bounds.isEmpty()) return;
    if (this.podium.visible) bounds.min.y = Math.min(bounds.min.y, this.podium.position.y - 0.24);
    const center = bounds.getCenter(new THREE.Vector3()); const size = bounds.getSize(new THREE.Vector3());
    const vertical = Math.max(2.6, size.y * 0.94 + size.z * 0.36);
    const horizontal = Math.max(3.5, size.x * 0.91 + size.z * 0.3);
    const distance = Math.max(vertical, horizontal / this.camera.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(16))) * 1.13 + size.z * 0.26;
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const ease = immediate ? 1 : 0.12;
    const currentDistance = this.camera.position.distanceTo(this.controls.target);
    this.controls.target.lerp(center, ease);
    this.camera.position.copy(this.controls.target).addScaledVector(direction, THREE.MathUtils.lerp(currentDistance, distance, ease));
    this.controls.update();
  }

  resetCamera() {
    this.controls.target.set(0, 3, 0); this.camera.position.set(5.4, 7.4, 11.2); this.controls.update(); this.fit(true); this.dirty = true;
  }

  setExplosion(value) { this.target = Math.max(0, Math.min(1, value)); this.refit = 90; this.dirty = true; }
  applyExplodeControls() {
    if (!this.controls) return;
    this.controls.enablePan = true;
    this.controls.enableRotate = !this.explodeMode;
    if (this.controls.mouseButtons) this.controls.mouseButtons.LEFT = this.explodeMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    if (this.controls.touches) this.controls.touches.ONE = this.explodeMode ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    this.container.dataset.explodeMode = this.explodeMode ? 'pan' : 'orbit';
    this.onExplodeMode?.(this.explodeMode);
  }
  syncExplodeMode() {
    const next = this.explodeMode ? this.progress > 0.78 : this.progress >= 0.8;
    if (next === this.explodeMode) return;
    this.explodeMode = next; this.applyExplodeControls();
  }
  setLabels(enabled) { this.labelsEnabled = enabled; this.dirty = true; }
  setAutoRotate(enabled) {
    this.autoRotateEnabled = enabled; this.lastInteraction = performance.now();
    this.controls.autoRotate = false; this.controls.autoRotateSpeed = 0.6;
    this.container.dataset.autoRotate = enabled ? 'waiting' : 'off';
    this.dirty = true;
  }
  updateAutoRotate(now = performance.now()) {
    if (!this.autoRotateEnabled) {
      if (this.controls.autoRotate) this.controls.autoRotate = false;
      if (this.container.dataset.autoRotate !== 'off') this.container.dataset.autoRotate = 'off';
      return;
    }
    const idle = now - this.lastInteraction;
    const active = !this.dragging && idle >= this.autoRotateDelay;
    const state = active ? 'running' : 'waiting';
    if (this.container.dataset.autoRotate !== state) this.container.dataset.autoRotate = state;
    if (this.controls.autoRotate !== active) this.controls.autoRotate = active;
    if (active) this.controls.autoRotateSpeed = 0.6 * Math.min(1, (idle - this.autoRotateDelay) / 600);
  }
  setDemo(enabled) { this.demo = enabled; this.demoStarted = performance.now(); this.demoFrom = this.progress; if (enabled) this.setExplosion(0); this.dirty = true; }
  stopDemo() { if (this.demo) { this.demo = false; this.onDemoStop(); } }

  enableGizmo(id) {
    const object = this.food.children.find(child => child.name === id);
    if (!object) return false;
    this.gizmoEnabled = true;
    this.transformControls.attach(object);
    this.container.dataset.gizmo = 'on';
    this.dirty = true; this.render();
    return true;
  }

  setAnimationPlaying(enabled) {
    this.animationPlaying = !!enabled && this.animationAvailable;
    this.mixers.forEach(({ actions }) => actions.forEach(action => { action.paused = !this.animationPlaying; }));
    this.dirty = true; if (this.recipe) this.render();
    return this.animationPlaying;
  }

  setHover(id) {
    if (id === this.hoverId) return;
    this.hoverId = id; this.container.dataset.hover = id ?? '';
    const canvas = this.renderer?.domElement;
    if (canvas) canvas.style.cursor = id ? 'pointer' : '';
  }
  screenRect(object, pad = 0) {
    const box = this._box.setFromObject(object);
    if (box.isEmpty()) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const point = this._corner.set(x, y, z).project(this.camera);
      const sx = (point.x + 1) / 2 * rect.width; const sy = (1 - point.y) / 2 * rect.height;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
    }
    if (!Number.isFinite(minX)) return null;
    return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad, width: maxX - minX, height: maxY - minY };
  }
  pickAtScreen(clientX, clientY, pad = 0) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    let best = null, bestArea = Infinity;
    for (const object of this.food.children) {
      if (!object.visible) continue;
      const box = this.screenRect(object, pad);
      if (!box || x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
      const area = box.width * box.height;
      if (area < bestArea) { bestArea = area; best = object.name; }
    }
    return best;
  }

  measurePerformance(duration = 1200) {
    return new Promise(resolve => {
      const start = performance.now();
      let frames = 0;
      const gl = this.renderer.getContext();
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const step = now => {
        this.renderer.render(this.scene, this.camera);
        frames += 1;
        if (now - start < duration) { requestAnimationFrame(step); return; }
        const info = this.renderer.info.render;
        const size = this.renderer.getSize(new THREE.Vector2());
        resolve({ fps: frames / ((now - start) / 1000), frames, duration: now - start, drawCalls: info.calls, triangles: info.triangles, gpu, width: size.x, height: size.y, pixelRatio: this.renderer.getPixelRatio() });
      };
      requestAnimationFrame(step);
    });
  }

  disableGizmo() {
    this.transformControls.detach();
    this.gizmoEnabled = false;
    this.gizmoStart = null;
    this.controls.enabled = true;
    this.container.dataset.gizmo = 'off';
    this.dirty = true;
    if (this.recipe) this.render();
  }

  setSelection(id) {
    this.selectedId = id;
    if (this.gizmoEnabled) {
      const object = id ? this.food.children.find(child => child.name === id) : null;
      if (object) this.transformControls.attach(object); else this.transformControls.detach();
    }
    this.food.children.forEach(object => object.traverse(mesh => {
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach(material => { if (material.emissive) { material.emissive.set(object.name === id ? '#925b24' : '#000000'); material.emissiveIntensity = object.name === id ? 0.17 : 0; } });
    }));
    this.labels.forEach(label => label.element.classList.toggle('selected', label.object.name === id)); this.dirty = true;
  }

  updateLayer(layer) {
    const object = this.food.children.find(child => child.name === layer.id);
    if (!object) return false;
    object.userData.layer = layer;
    object.scale.fromArray(layer.scale);
    object.rotation.set(...layer.rotation);
    const index = this.recipe?.layers.findIndex(item => item.id === layer.id) ?? -1;
    if (index >= 0) this.recipe.layers[index] = layer;
    this.explodeCtx = createExplosionContext(this.recipe);
    this.food.children.forEach(child => child.position.fromArray(getLayerPosition(child.userData.layer, this.progress, this.explodeCtx)));
    this.positionStage(); this.refit = 30; this.dirty = true; this.render();
    return true;
  }

  setVisibility(hidden, isolatedId = null) {
    this.isolatedId = isolatedId || null;
    this.food.children.forEach(object => { object.visible = !hidden.has(object.name) && (!isolatedId || object.name === isolatedId); });
    this.podium.visible = this.stageVisible && !this.isolatedId;
    this.container.dataset.podium = this.podium.visible ? 'visible' : 'hidden';
    this.positionStage(); this.refit = 45; this.dirty = true;
  }

  setStage(visible) {
    this.stageVisible = !!visible;
    this.podium.visible = this.stageVisible && !this.isolatedId;
    this.container.dataset.podium = this.podium.visible ? 'visible' : 'hidden';
    this.positionStage(); this.refit = 45; this.dirty = true;
    if (this.recipe) this.render();
  }

  positionStage() {
    if (!this.podium || !this.food) return;
    const bounds = new THREE.Box3();
    this.food.children.filter(child => child.visible).forEach(child => bounds.expandByObject(child));
    if (!bounds.isEmpty()) this.podium.position.y = bounds.min.y + 0.015;
  }

  updateLabels() {
    const { width, height } = this.container.getBoundingClientRect();
    this.labels?.forEach(({ element, object, side }) => {
      const position = object.getWorldPosition(new THREE.Vector3()).project(this.camera);
      const x = (position.x + 1) * width / 2 + side * Math.min(125, width * 0.27);
      const y = (1 - position.y) * height / 2;
      const visible = this.labelsEnabled && object.visible && this.progress > 0.3 && position.z < 1 && y > 15 && y < height - 15;
      element.hidden = !visible;
      if (visible) {
        const tagWidth = element.offsetWidth || 90;
        const minX = tagWidth / 2 + 6; const maxX = Math.max(minX, width - tagWidth / 2 - 76);
        element.style.left = `${Math.max(minX, Math.min(maxX, x))}px`; element.style.top = `${y}px`;
      }
    });
  }

  animate(now) {
    this.frame = requestAnimationFrame(this.animate);
    const delta = Math.min((now - this.previous) / 1000, 0.06); this.previous = now;
    if (document.hidden || !this.recipe) return;
    if (this.demo) {
      const elapsed = (now - this.demoStarted) / 1000;
      const cycle = elapsed % 10;
      const target = cycle < 2 ? this.demoFrom * (1 - cycle / 2) : cycle < 3 ? 0 : cycle < 6 ? (cycle - 3) / 3 : cycle < 8 ? 1 : (10 - cycle) / 2;
      this.setExplosion(target);
    }
    if (Math.abs(this.progress - this.target) > 0.0001) {
      this.progress = this.reducedMotion ? this.target : THREE.MathUtils.damp(this.progress, this.target, 7, delta);
      if (Math.abs(this.progress - this.target) < 0.001) this.progress = this.target;
      this.food.children.forEach(object => object.position.fromArray(getLayerPosition(object.userData.layer, this.progress, this.explodeCtx)));
      this.positionStage(); this.onProgress(this.progress); this.syncExplodeMode(); this.dirty = true;
    }
    if (this.animationPlaying && this.mixers.length) {
      this.mixers.forEach(({ mixer }) => mixer.update(delta));
      this.dirty = true;
    }
    if (this.refit > 0 && !this.dragging) { this.fit(this.reducedMotion); this.refit--; this.dirty = true; }
    this.updateAutoRotate(now);
    this.controls.update(delta);
    if (this.dirty) this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera); this.updateLabels(); this.dirty = false;
    this.container.dataset.ready = 'true'; this.container.dataset.recipe = this.recipe.id;
    this.container.setAttribute('aria-busy', 'false'); document.querySelector('#loading').hidden = true;
  }
}
