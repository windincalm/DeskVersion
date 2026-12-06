
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

/* 纯逻辑模块：工具函数、几何工厂、标注绘制 */
import { clamp01, hexToRgb, rgbToHsv, hsvToRgb, hsvToHex, svgMake, clearSvg, easeInOutCubic } from './lib/util.js';
import { prism, makeGeometries, buildSurfaceGroups, buildColorGeometry, BASE_FACE_COLOR, COLOR_EPS, COLOR_SMOOTH_COS } from './lib/geometry.js';
import { projectBoxBoundsToScreen, addDimArrow, addDimText, drawDimensionSet } from './lib/dim.js';
import { historyEditKey } from './lib/history.js';

/* 扩展内核：功能注册 / 工具路由 / 服务注入。新功能只写 features/ 下的一个文件 */
import { bindPointerRouter, mountFeatures, provideServices, activeTool } from './core/extend.js';
import './features/index.js';

const INK = 0x171c1b;
const wrap3d = document.getElementById('wrap3d');
const platesEl = document.getElementById('plates');
const stdBtnsEl = document.getElementById('stdBtns');
const shapeBtnsEl = document.getElementById('shapeBtns');
const viewTag = document.getElementById('viewTag');
const vecTxt = document.getElementById('vecTxt');
const rotSpeedEl = document.getElementById('rotSpeed');
const rotSpeedVal = document.getElementById('rotSpeedVal');
const rotSpeedReset = document.getElementById('rotSpeedReset');
const xrayBtn = document.getElementById('xrayBtn');
const xrayState = document.getElementById('xrayState');
const xraySub = xrayBtn.querySelector('.xray-sub');
const dashRow = document.getElementById('dashRow');
const dashBtn = document.getElementById('dashBtn');
const dashState = document.getElementById('dashState');
const xrayTransRow = document.getElementById('xrayTransRow');
const xrayTrans = document.getElementById('xrayTrans');
const xrayTransVal = document.getElementById('xrayTransVal');
const gridBtn = document.getElementById('gridBtn');
const gridState = document.getElementById('gridState');
const stageHint = document.querySelector('.stage-hint');
const axesLegend = document.querySelector('.axes');

const colorTab = document.getElementById('colorTab');
const colorPanel = document.getElementById('colorPanel');
const colorClose = document.getElementById('colorClose');
const colorCollapse = document.getElementById('colorCollapse');
const colorWheel = document.getElementById('colorWheel');
const wheelDisc = document.getElementById('wheelDisc');
const wheelMarker = document.getElementById('wheelMarker');
const colorSwatches = document.getElementById('colorSwatches');
const colorValue = document.getElementById('colorValue');
const colorValueVal = document.getElementById('colorValueVal');
const colorChip = document.getElementById('colorChip');
const colorHex = document.getElementById('colorHex');
const fixedBtn = document.getElementById('fixedBtn');
const gizmo = document.getElementById('gizmo');
const gizmoRotate = document.getElementById('gizmoRotate');
const gizmoScale = document.getElementById('gizmoScale');
const transformPanel = document.getElementById('transformPanel');
const transformHint = document.getElementById('transformHint');
const transformTip = document.getElementById('transformTip');
const transformModes = document.querySelectorAll('.transform-mode');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const resetObjectBtn = document.getElementById('resetObjectBtn');
const clearColorsBtn = document.getElementById('clearColorsBtn');
const exportProjectBtn = document.getElementById('exportProjectBtn');
const importProjectBtn = document.getElementById('importProjectBtn');
const projectFile = document.getElementById('projectFile');
const projectStatus = document.getElementById('projectStatus');
const projectionRow = document.getElementById('projectionRow');
const projPerspBtn = document.getElementById('projPersp');
const projObliqueBtn = document.getElementById('projOblique');
/* 第三个投影方式：正等轴测。和斜二测共用 obliqueCamera，靠 orthoStyle 区分剪切与否 */
const projAxonBtn = document.getElementById('projAxon');
const projFoot = document.getElementById('projFoot');
const dimLayer = document.getElementById('dimLayer');
const sheetDims = document.getElementById('sheetDims');
const dimBtn = document.getElementById('dimBtn');
const dimScaleInput = document.getElementById('dimScale');
const primGrid = document.getElementById('primGrid');
const primReplace = document.getElementById('primReplace');
const primDoneBtn = document.getElementById('primDoneBtn');
const primClearBtn = document.getElementById('primClearBtn');
const designOpenBtn = document.getElementById('designOpenBtn');
const primStatus = document.getElementById('primStatus');
const colorOpenBtn = document.getElementById('colorOpenBtn');
const fixedOpenBtn = document.getElementById('fixedOpenBtn');
const dockTabBtns = document.querySelectorAll('.dock-tabbtn');
const dockGroups = document.querySelectorAll('.dock-group');
const sheetBtn = document.getElementById('sheetBtn');
const sheetOverlay = document.getElementById('sheetOverlay');
const sheetInner = document.getElementById('sheetInner');
const sheetCanvas = document.getElementById('sheetCanvas');
const sheetClose = document.getElementById('sheetClose');
const sheetLabelFront = document.getElementById('sheetLabelFront');
const sheetLabelTop = document.getElementById('sheetLabelTop');
const sheetLabelLeft = document.getElementById('sheetLabelLeft');
const sheetTitleblock = document.getElementById('sheetTitleblock');
const sheetShapeName = document.getElementById('sheetShapeName');
const stageEl = document.querySelector('.stage');

/* 旋转灵敏度：0.15×（极稳）～ 2.00×（极快），步进 0.01，无级调节 */
const ROTATE_SPEED_DEFAULT = 0.55;
const ROTATE_SPEED_MIN = 0.15;
const ROTATE_SPEED_MAX = 2.00;
const ROTATE_SPEED_KEY = 'orthographicLab.rotateSpeed';

/* ========== 六个标准视图（第一角，dir 为相机所在方向） ========== */
const VIEWS = [
  { key:'front',  name:'主视图', sub:'F', dir:[0,0,1],  up:[0,1,0]  },
  { key:'top',    name:'俯视图', sub:'T', dir:[0,1,0],  up:[0,0,-1] },
  { key:'left',   name:'左视图', sub:'L', dir:[-1,0,0], up:[0,1,0]  },
  { key:'right',  name:'右视图', sub:'R', dir:[1,0,0],  up:[0,1,0]  },
  { key:'bottom', name:'仰视图', sub:'B', dir:[0,-1,0], up:[0,0,1]  },
  { key:'back',   name:'后视图', sub:'K', dir:[0,0,-1], up:[0,1,0]  }
];

/* ========== 几何体 ========== */
const SHAPE_DEFS = [
  { id:'box',  name:'长方体' },
  { id:'cyl',  name:'圆柱'   },
  { id:'cone', name:'圆台'   },
  { id:'hex',  name:'六棱柱' },
  { id:'tri',  name:'三棱柱' },
  { id:'step', name:'台阶体' }
];



/* ========== 大窗口：三维实体 ========== */
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias:true });
} catch (err) {
  showWebGLFallback('创建主视口 WebGL 上下文失败：' + (err && err.message ? err.message : err));
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0xf0f0ea, 1);
wrap3d.appendChild(renderer.domElement);

/* ---------- 扩展内核接线：工具优先接管指针，未消费才落到原有交互 ---------- */
bindPointerRouter(renderer.domElement);

/* 注意：不要把 THREE 命名空间当值传进来。一旦它被当成运行期对象引用，
   esbuild 就没法按属性 tree-shake，单文件会白白多背 300 KB。
   功能模块要用 three 就自己具名 import。 */
const pickNdc = new THREE.Vector2();

provideServices({
  renderer,
  /* scene 在下面才创建。这里若直接读 scene，esbuild 把 const 降成 var 后
     拿到的是 undefined，功能模块一用就崩。跟 getSolidGroup 一样改成调用时再取。 */
  getScene: () => scene,
  getSolidGroup: () => solidGroup,
  getActiveCamera: () => (is2D ? camera2D : camera),
  getMmPerUnit: () => mmPerUnit,
  getCanvasRect: () => renderer.domElement.getBoundingClientRect(),
  refreshHint: () => syncStageHint(),

  /* 统一的拾取入口：功能模块不自己建 Raycaster，避免多份 three 解析路径 */
  pickAt(clientX, clientY){
    const rect = renderer.domElement.getBoundingClientRect();
    pickNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pickNdc, is2D ? camera2D : camera);
    const group = solidGroup;
    if (!group) return null;
    const hits = raycaster.intersectObjects(group.children, true);
    for (let i = 0; i < hits.length; i++){
      const o = hits[i].object;
      if (o && o.isMesh) return hits[i].point.clone();
    }
    return null;
  }
});

/* 3D 不可用时的可见说明（老旧显卡 / 远程桌面 / 关了硬件加速） */
function showWebGLFallback(reason){
  if (document.getElementById('webgl-fail')) return;
  const d = document.createElement('div');
  d.id = 'webgl-fail';
  d.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;'
    + 'background:#fdfcf6;color:#171c1b;font:13px/1.9 "Microsoft YaHei","PingFang SC",system-ui,sans-serif;'
    + 'padding:32px;text-align:center;white-space:pre-line';
  d.textContent = '当前环境无法启用 3D 加速（WebGL 不可用）。\n' + reason
    + '\n\n可以这样试：\n1. 更新显卡驱动；\n2. 浏览器设置里开启“使用硬件加速”；\n'
    + '3. 远程桌面下软件渲染受限，请在本机直接打开；\n4. 换用最新版 Chrome / Edge。';
  (document.querySelector('.stage') || document.body).appendChild(d);
}
document.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  showWebGLFallback('WebGL 上下文已丢失（显存不足或被系统回收）。工程会自动保存，刷新页面即可恢复。');
}, true);

const scene = new THREE.Scene();
const perspectiveCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
const obliqueCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
let projectionMode = 'perspective';
let camera = perspectiveCamera;
let controls = null;

scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe0d6, 0.62));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
keyLight.position.set(4.5, 8, 6);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xdce6ee, 0.42);
rimLight.position.set(-7, 3, -5);
scene.add(rimLight);
const fillLight = new THREE.DirectionalLight(0xffffff, 0.28);
fillLight.position.set(0, -4, 3);
scene.add(fillLight);

const axesHelper = new THREE.AxesHelper(1.9);
axesHelper.material.transparent = true;
axesHelper.material.opacity = 0.5;
scene.add(axesHelper);

const grid = new THREE.GridHelper(16, 32, 0xc9cac2, 0xdadbd2);
grid.position.y = -1.62;
grid.material.transparent = true;
grid.material.opacity = 0.9;
scene.add(grid);

const perspectiveControls = new OrbitControls(perspectiveCamera, renderer.domElement);
const obliqueControls = new OrbitControls(obliqueCamera, renderer.domElement);

function configureOrbit(c){
  c.enableDamping = true;
  c.dampingFactor = 0.09;
  c.rotateSpeed = ROTATE_SPEED_DEFAULT;
  c.enablePan = false;
  c.minPolarAngle = 0.08;
  c.maxPolarAngle = Math.PI - 0.08;
  c.target.set(0, 0, 0);
}

configureOrbit(perspectiveControls);
configureOrbit(obliqueControls);
obliqueControls.enabled = false;
controls = perspectiveControls;

/* 二维标准视图使用独立的平行投影相机 */
const camera2D = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const controls2D = new OrbitControls(camera2D, renderer.domElement);
controls2D.enableDamping = true;
controls2D.dampingFactor = 0.09;
controls2D.enableRotate = false;
controls2D.enablePan = false;
controls2D.minZoom = 0.55;
controls2D.maxZoom = 4;
controls2D.enabled = false;
controls2D.target.set(0, 0, 0);

let is2D = false;
let placementActive = false;
let view2D = null;

/* ========== 视图偏移：把取景框让出右侧 dock ========== */
/* dock 是 absolute 覆盖层，画布仍是整幅。setViewOffset 只平移不缩放，模型会从左沿被切；
   这里改成「虚拟视口」：
   1) 用可见区宽高比构建视锥 —— 像素保持正方形，不拉伸；
   2) 把 NDC 仿射映射进可见矩形（x' = kx·x + tx，y' = ky·y + ty），后乘进 projectionMatrix；
   3) 同步 projectionMatrixInverse —— 拾取、投影、标注读的都是这台相机。
   三台主视图相机都包在 updateProjectionMatrix 里，任何调用点都会自动重新贴偏移。 */
const VIEWPORT_MIN_W = 300;   /* 可见区宽度下限（CSS px），窄屏也不把画面挤没 */
const VIEWPORT_MIN_H = 200;   /* 底部抽屉模式下可见区高度下限 */
let viewportBoxCache = null;

function invalidateViewportBox(){ viewportBoxCache = null; }

function readViewportInset(cw, ch){
  const none = { l:0, r:0, t:0, b:0 };
  const d = document.getElementById('dock');
  if (!d || d.classList.contains('is-closed')) return none;
  const dr = d.getBoundingClientRect();
  const wr = wrap3d.getBoundingClientRect();
  if (dr.width <= 1 || dr.height <= 1 || wr.width <= 1 || wr.height <= 1) return none;

  /* ≤899px 时 .dock 被 CSS 改成 left/right:8 的整宽抽屉（integrated.html:813），
     右侧并没有被占，这一刻让位改到底部 */
  if (dr.width >= wr.width * 0.6){
    const clearB = Math.max(0, wr.bottom - dr.top);
    return { l:0, r:0, t:0, b:Math.min(clearB, Math.max(0, ch - VIEWPORT_MIN_H)) };
  }

  /* 右侧栏：dock 左沿到画布右沿，452 + 12 边距都在这一个数里 */
  const clearR = Math.max(0, wr.right - dr.left);
  return { l:0, r:Math.min(clearR, Math.max(0, cw - VIEWPORT_MIN_W)), t:0, b:0 };
}

function viewportBox(){
  if (viewportBoxCache) return viewportBoxCache;
  const cw = Math.max(1, wrap3d.clientWidth);
  const ch = Math.max(1, wrap3d.clientHeight);
  const ins = readViewportInset(cw, ch);
  viewportBoxCache = {
    cw, ch,
    w: Math.max(1, cw - ins.l - ins.r),
    h: Math.max(1, ch - ins.t - ins.b),
    l: ins.l, t: ins.t
  };
  return viewportBoxCache;
}

/* 把 NDC 压进可见矩形：p' = k·p + t，直接后乘投影矩阵 */
function applyViewportClip(cam){
  const vp = viewportBox();
  const kx = vp.w / vp.cw, ky = vp.h / vp.ch;
  const tx = (2 * vp.l + vp.w - vp.cw) / vp.cw;
  const ty = (vp.ch - 2 * vp.t - vp.h) / vp.ch;
  if (kx === 1 && ky === 1 && tx === 0 && ty === 0) return;
  const m = cam.projectionMatrix.elements;
  /* three 是列主序 + 列向量：p_clip = P·p_view，后乘 M 只改 clip 空间的 x / y 两行 */
  for (let c = 0; c < 4; c++){
    const x = m[c * 4], y = m[c * 4 + 1], w = m[c * 4 + 3];
    m[c * 4]     = kx * x + tx * w;
    m[c * 4 + 1] = ky * y + ty * w;
  }
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

/* 透视 / 二维相机各包一层；斜二测在 updateObliqueProjection 末尾接（见第 3 节）。
   小窗 p.cam、图纸 v.cam 走原生 updateProjectionMatrix，不受影响 */
const basePerspectiveProjection = THREE.PerspectiveCamera.prototype.updateProjectionMatrix;
perspectiveCamera.updateProjectionMatrix = function(){
  const vp = viewportBox();
  this.aspect = vp.w / vp.h;    // 可见区比例：NDC 压缩后像素仍为正方形
  basePerspectiveProjection.call(this);
  applyViewportClip(this);
};
const baseOrthoProjection = THREE.OrthographicCamera.prototype.updateProjectionMatrix;
camera2D.updateProjectionMatrix = function(){
  baseOrthoProjection.call(this);
  applyViewportClip(this);
};

/* ========== 三维投影方式：灭点透视 / 斜二测 ========== */
function syncOrbitEnabled(){
  const canOrbit = !is2D && !fixedMode && !placementActive;
  perspectiveControls.enabled = canOrbit && projectionMode === 'perspective';
  obliqueControls.enabled = canOrbit && projectionMode === 'oblique';
}

/* 三态高亮，唯一真源是 projectionMode + orthoStyle 的组合：
     perspective                        → 灭点透视
     oblique + orthoStyle 'oblique'     → 斜二测
     oblique + orthoStyle 'axonometric' → 正等轴测
   别给按钮各自记状态。projFoot 的文案与 updateReadout() 里那份逐字相同，
   同一帧谁后写都一致，改一处必须改两处 */
function syncProjectionUI(){
  const persp = projectionMode === 'perspective';
  const axon  = !persp && orthoStyle === 'axonometric';
  const oblq  = !persp && !axon;
  projPerspBtn.classList.toggle('is-on', persp);
  projObliqueBtn.classList.toggle('is-on', oblq);
  projAxonBtn.classList.toggle('is-on', axon);
  projPerspBtn.setAttribute('aria-pressed', persp ? 'true' : 'false');
  projObliqueBtn.setAttribute('aria-pressed', oblq ? 'true' : 'false');
  projAxonBtn.setAttribute('aria-pressed', axon ? 'true' : 'false');
  projFoot.textContent = is2D
    ? '正交 · 二维视图'
    : (persp ? '灭点透视 · 有灭点'
             : (orthoStyle === 'axonometric' ? '正等轴测 · 平行投影' : '斜二测 · 无灭点'));
  projFoot.dataset.os = String(orthoStyle);
}

function setProjectionMode(mode, record){
  if (mode !== 'perspective' && mode !== 'oblique') return;
  if (placementActive) stopPlacement();
  /* 离开正等轴测也算“变了”：那时 mode 仍是 oblique，只比 mode 会判成没变，
     于是不记历史、不自动保存。先存旧 orthoStyle 再复位 */
  const wasAxon = orthoStyle === 'axonometric';
  resetOrthoStyle();
  const changed = mode !== projectionMode || wasAxon;
  projectionMode = mode;
  camera = mode === 'oblique' ? obliqueCamera : perspectiveCamera;
  controls = mode === 'oblique' ? obliqueControls : perspectiveControls;

  /* 二维视图期间这两个按钮仍可点：渲染走 camera2D，指针却已经换到另一台相机。
     把新相机对齐到当前二维视图方向，退出二维后才不会跳到那台相机的陈旧视角；
     updateProjectionMatrix 同时让斜二测的剪切量按新距离重新算（不调会残留旧的 dist 偏移） */
  if (is2D && view2D){
    const v = findView(view2D);
    if (v){
      const dir = new THREE.Vector3(v.dir[0], v.dir[1], v.dir[2]).normalize();
      camera.up.set(v.up[0], v.up[1], v.up[2]);
      camera.position.copy(dir.multiplyScalar(fitDistance()));
      camera.lookAt(0, 0, 0);
      controls.target.set(0, 0, 0);
      controls.update();
      camera.updateProjectionMatrix();
    }
  }

  syncOrbitEnabled();

  /* aspect 的唯一来源是 viewportBox()：updateProjectionMatrix 包装会自己写，
     这里再赋一次 clientWidth/clientHeight 会立刻被盖掉，还会变成第二个真相 */
  if (mode === 'perspective') perspectiveCamera.updateProjectionMatrix();
  else obliqueCamera.updateProjectionMatrix();

  if (gizmo && !gizmo.hidden) updateGizmoPosition();
  syncProjectionUI();
  syncStageHint();
  updateReadout();
  renderLive();

  if (record && changed){
    pushHistory();
    autoSaveProject();
  }
}

projPerspBtn.addEventListener('click', () => setProjectionMode('perspective', true));
/* 斜二测：orthoStyle 复位与矩阵重建都在 setProjectionMode('oblique') 内部完成
   （resetOrthoStyle + obliqueCamera.updateProjectionMatrix），外面不要再做一遍 */
projObliqueBtn.addEventListener('click', () => setProjectionMode('oblique', true));
/* 正等轴测：借 obliqueCamera 关掉剪切，视向由 setIsometric 摆到 (1,1,1)。
   已在等轴测时重复点不记历史 */
projAxonBtn.addEventListener('click', () => {
  const wasAxon = orthoStyle === 'axonometric';
  setIsometric();
  if (!wasAxon) pushHistory();
});

/* ========== 尺寸标注 ========== */
const DIM_ON_KEY = 'orthographicLab.dimensionsOn.v1';
const DIM_SCALE_KEY = 'orthographicLab.mmPerUnit.v1';
let dimensionsOn = true;
let mmPerUnit = 100;

function clampMmPerUnit(v){
  const n = Number(v);
  if (!Number.isFinite(n)) return mmPerUnit;
  return Math.max(0.01, Math.min(100000, n));
}

function loadDimensionSettings(){
  try {
    const onRaw = localStorage.getItem(DIM_ON_KEY);
    if (onRaw !== null) dimensionsOn = onRaw !== '0';
    const scaleRaw = localStorage.getItem(DIM_SCALE_KEY);
    if (scaleRaw !== null){
      const n = Number(scaleRaw);
      if (Number.isFinite(n) && n > 0) mmPerUnit = clampMmPerUnit(n);
    }
  } catch (err) { /* ignore */ }
  syncDimUI();
}

function syncDimUI(){
  dimBtn.textContent = dimensionsOn ? '开' : '关';
  dimBtn.classList.toggle('is-on', dimensionsOn);
  dimBtn.setAttribute('aria-pressed', dimensionsOn ? 'true' : 'false');
  dimBtn.title = dimensionsOn ? '隐藏总体尺寸' : '显示总体尺寸';
  dimScaleInput.value = String(mmPerUnit);
}

function setDimensionsOn(on, persist){
  dimensionsOn = !!on;
  syncDimUI();
  if (persist){
    try { localStorage.setItem(DIM_ON_KEY, dimensionsOn ? '1' : '0'); } catch (err) { /* ignore */ }
    if (projectReady) autoSaveProject();
  }
  drawMainDimensions();
  if (sheetOpen) renderSheet();
}

function setMmPerUnit(v, persist){
  mmPerUnit = clampMmPerUnit(v);
  syncDimUI();
  if (persist){
    try { localStorage.setItem(DIM_SCALE_KEY, String(mmPerUnit)); } catch (err) { /* ignore */ }
    if (projectReady) autoSaveProject();
  }
  drawMainDimensions();
  if (sheetOpen) renderSheet();
}



function formatDimension(worldValue, prefix){
  const mm = Math.abs(worldValue) * mmPerUnit;
  let s;
  if (mm >= 100) s = mm.toFixed(0);
  else if (mm >= 10) s = mm.toFixed(1);
  else s = mm.toFixed(2);
  s = s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return (prefix ? prefix + ' ' : '') + s + ' mm';
}

function getWorldDimensionBox(){
  if (!solidGroup) return null;
  const box = new THREE.Box3().setFromObject(solidGroup);
  return box.isEmpty() ? null : box;
}





let dimRedrawKey = '';

function dimLayerSignature(width, height){
  camera2D.updateMatrixWorld(true);
  return [
    width, height, view2D, mmPerUnit, dimensionsOn ? 1 : 0, camera2D.zoom,
    solidGroup.uuid,
    solidGroup.matrixWorld.elements.join(','),
    camera2D.matrixWorld.elements.join(','),
    camera2D.projectionMatrix.elements.join(',')
  ].join('|');
}

function drawMainDimensions(){
  if (!dimLayer) return;
  if (!is2D || !dimensionsOn || !view2D || !solidGroup){
    if (dimLayer.style.display !== 'none'){ clearSvg(dimLayer); dimLayer.style.display = 'none'; }
    dimRedrawKey = '';
    return;
  }
  const width = wrap3d.clientWidth;
  const height = wrap3d.clientHeight;
  if (width <= 0 || height <= 0){
    if (dimLayer.style.display !== 'none'){ clearSvg(dimLayer); dimLayer.style.display = 'none'; }
    dimRedrawKey = '';
    return;
  }
  /* 相机、物体、比例都没变就不要重建这十几个节点：loop 每帧都会调进来，
     靠这个签名把静止画面的 60fps 重建全部挡掉；缩放/进视图/改比例签名会变，照常重画 */
  const key = dimLayerSignature(width, height);
  if (key === dimRedrawKey && dimLayer.style.display === 'block') return;
  dimRedrawKey = key;
  clearSvg(dimLayer);
  dimLayer.style.display = 'block';
  dimLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const box = getWorldDimensionBox();
  if (!box) return;
  const size = box.getSize(new THREE.Vector3());
  const bounds = projectBoxBoundsToScreen(box, camera2D, width, height);
  if (!bounds) return;

  let hWorld = size.x, vWorld = size.y, hAxis = '长', vAxis = '高';
  if (view2D === 'top' || view2D === 'bottom'){
    vWorld = size.z; vAxis = '宽';
  } else if (view2D === 'left' || view2D === 'right'){
    hWorld = size.z; hAxis = '宽';
  }

  drawDimensionSet(dimLayer, bounds, {
    h: formatDimension(hWorld, hAxis),
    v: formatDimension(vWorld, vAxis)
  }, {
    width, height, margin: 28, fontSize: 10.5,
    color: '#2e3936', strokeWidth: 0.95
  });
}

function drawSheetDimensions(width, height, box, front, top, left){
  if (!sheetDims) return;
  clearSvg(sheetDims);
  if (!dimensionsOn || !box) return;

  sheetDims.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const size = box.getSize(new THREE.Vector3());
  const items = [
    { cam:sheetCams.front, rect:front, hw:size.x, vw:size.y, hAxis:'长', vAxis:'高' },
    { cam:sheetCams.top,   rect:top,   hw:size.x, vw:size.z, hAxis:'长', vAxis:'宽' },
    { cam:sheetCams.left,  rect:left,  hw:size.z, vw:size.y, hAxis:'宽', vAxis:'高' }
  ];

  items.forEach(item => {
    const bounds = projectBoxBoundsToScreen(box, item.cam, width, height, item.rect);
    if (!bounds) return;
    drawDimensionSet(sheetDims, bounds, {
      h: formatDimension(item.hw, item.hAxis),
      v: formatDimension(item.vw, item.vAxis)
    }, {
      width, height, margin: 15, fontSize: 8.2,
      color: '#2e3936', strokeWidth: 0.75
    });
  });
}

dimBtn.addEventListener('click', () => setDimensionsOn(!dimensionsOn, true));
dimScaleInput.addEventListener('change', () => {
  const v = Number(dimScaleInput.value);
  if (Number.isFinite(v) && v > 0) setMmPerUnit(v, true);
  else syncDimUI();
});
dimScaleInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') dimScaleInput.blur();
});
loadDimensionSettings();

/* ========== 地面网格线开关 ========== */
const GRID_KEY = 'orthographicLab.showGrid';
let gridOn = true;

function syncGridUI(){
  gridBtn.setAttribute('aria-checked', gridOn ? 'true' : 'false');
  gridState.textContent = gridOn ? '开' : '关';
}

function applyGridVisibility(){
  grid.visible = gridOn && !is2D;
}

function setGridOn(on, persist){
  gridOn = Boolean(on);
  syncGridUI();
  applyGridVisibility();
  if (persist){
    try { localStorage.setItem(GRID_KEY, gridOn ? '1' : '0'); } catch (err) { /* ignore */ }
  }
}

gridBtn.addEventListener('click', () => { setGridOn(!gridOn, true); });

(function initGrid(){
  try {
    const saved = localStorage.getItem(GRID_KEY);
    if (saved !== null) gridOn = saved !== '0';
  } catch (err) { /* ignore */ }
  syncGridUI();
  applyGridVisibility();
})();

/* ========== 旋转灵敏度无级调节 ========== */
let rotateSpeedSaveTimer = 0;
let rotateSpeedPending = null;

function flushRotateSpeed(){
  if (rotateSpeedPending === null) return;
  const v = rotateSpeedPending;
  rotateSpeedPending = null;
  try { localStorage.setItem(ROTATE_SPEED_KEY, String(v)); } catch (e) { /* 隐私模式/file:// 禁存时忽略 */ }
}

function persistRotateSpeed(speed){
  rotateSpeedPending = speed;
  if (rotateSpeedSaveTimer) clearTimeout(rotateSpeedSaveTimer);
  rotateSpeedSaveTimer = setTimeout(() => {
    rotateSpeedSaveTimer = 0;
    flushRotateSpeed();
  }, 180);
}
window.addEventListener('pagehide', flushRotateSpeed);

function clampSpeed(v){
  if (v == null || (typeof v === 'string' && v.trim() === '')) return ROTATE_SPEED_DEFAULT;
  const n = Number(v);
  if (!Number.isFinite(n)) return ROTATE_SPEED_DEFAULT;
  return Math.min(ROTATE_SPEED_MAX, Math.max(ROTATE_SPEED_MIN, n));
}

function applyRotateSpeed(v, persist){
  const speed = clampSpeed(v);
  perspectiveControls.rotateSpeed = speed;
  obliqueControls.rotateSpeed = speed;

  rotSpeedEl.value = speed.toFixed(2);
  const ratio = (speed - ROTATE_SPEED_MIN) / (ROTATE_SPEED_MAX - ROTATE_SPEED_MIN);
  rotSpeedEl.style.setProperty('--fill', (ratio * 100).toFixed(2) + '%');
  rotSpeedVal.textContent = speed.toFixed(2) + '×';
  rotSpeedEl.setAttribute('aria-valuetext', speed.toFixed(2) + ' 倍速');
  rotSpeedReset.classList.toggle('is-default', Math.abs(speed - ROTATE_SPEED_DEFAULT) < 1e-6);

  if (persist) persistRotateSpeed(speed);
}

rotSpeedEl.addEventListener('input', () => { applyRotateSpeed(rotSpeedEl.value, true); });
rotSpeedEl.addEventListener('dblclick', () => { applyRotateSpeed(ROTATE_SPEED_DEFAULT, true); });
rotSpeedReset.addEventListener('click', () => {
  applyRotateSpeed(ROTATE_SPEED_DEFAULT, true);
  rotSpeedEl.focus({ preventScroll:true });
});

(function initRotateSpeed(){
  let saved = null;
  try { saved = localStorage.getItem(ROTATE_SPEED_KEY); } catch (e) { /* 忽略 */ }
  applyRotateSpeed(saved === null ? ROTATE_SPEED_DEFAULT : saved, false);
})();

/* ========== 小窗格场景（共用一份线框几何） ========== */
const pScene = new THREE.Scene();
const fillMat  = new THREE.MeshBasicMaterial({ color:0xd5d8cf, depthWrite:false, depthTest:true });
const pEdgeMat = new THREE.LineBasicMaterial({ color:INK, depthTest:true, depthWrite:false, transparent:true, opacity:0.95 });

/* 小窗格配置：三个固定标准视图 + 一个跟随视角 */
const PLATES = [
  { id:'front', name:'主视图',  type:'fixed', dir:[0,0,1],  up:[0,1,0]  },
  { id:'top',   name:'俯视图',  type:'fixed', dir:[0,1,0],  up:[0,0,-1] },
  { id:'left',  name:'左视图',  type:'fixed', dir:[-1,0,0], up:[0,1,0]  },
  { id:'live',  name:'当前视向', type:'live' }
];

PLATES.forEach(p => {
  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'plate' + (p.type === 'live' ? ' live' : ' fixed');
  box.title = p.type === 'live' ? '回到三维自由视角' : '点这里把「' + p.name + '」放大到主画面';

  const cv = document.createElement('div');
  cv.className = 'plate-canvas';
  box.appendChild(cv);

  const label = document.createElement('span');
  label.className = 'plate-name';
  label.textContent = p.name;
  box.appendChild(label);

  platesEl.appendChild(box);

  let r = null;
  try {
    r = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    cv.appendChild(r.domElement);
  } catch (err) {
    showWebGLFallback('创建小视口 WebGL 上下文失败，已改用无小窗模式。');
    r = null;
  }

  p.el = box;
  p.canvasWrap = cv;
  p.renderer = r;
  p.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  p.label = label;

  box.addEventListener('click', () => {
    if (p.type === 'live') setIso();
    else enter2D(p.id);
    pushHistory();
  });
});

/* ========== 页面卸载：小窗 WebGL 上下文回收 ========== */
function disposePlateRenderers(){
  PLATES.forEach(p => {
    const r = p.renderer;
    if (!r) return;
    p.renderer = null;                        /* renderPlate 的 !p.renderer 守卫会直接跳过 */
    try {
      r.dispose();
      if (r.forceContextLoss) r.forceContextLoss();
    } catch (err) { /* 上下文已丢：忽略 */ }
  });
}
window.addEventListener('pagehide', e => {
  if (e.persisted) return;                    /* 进 bfcache 不销毁，回来还要继续画 */
  disposePlateRenderers();
});

/* ========== 材质 / 状态 ========== */
const PLATE_FILL_COLOR = '#d5d8cf';
const solidMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  vertexColors: true,
  metalness: 0.18,
  roughness: 0.44
});
/* 二维标准视图使用平涂材质：和右上角小窗一样，不参与三维光照 */
const flat2DMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  vertexColors: true,
  depthWrite: false,
  depthTest: true
});
const vertexPointMat = new THREE.PointsMaterial({
  color: 0x2c5c7e,
  size: 7,
  sizeAttenuation: false,
  depthTest: false,
  transparent: true,
  opacity: 0.95
});
let vertexPoints = null;
const edgeMat  = new THREE.LineBasicMaterial({ color:INK, transparent:true, opacity:0.92 });

/* ========== 逐面颜色 ========== */
const raycaster = new THREE.Raycaster();
const shapeFaceColors = new Map();
let solidMeshes = [];
let colorMode = false;
let colorPanelOpen = false;
let fixedMode = false;
let gizmoVisible = false;
let pivotMode = 'center';
const pivotLocal = new THREE.Vector3();
const objectCenterLocal = new THREE.Vector3();
let currentVertexLocals = [];
let transformDrag = null;
let projectReady = false;
let isRestoring = false;
let history = [];
let historyIndex = -1;
let pendingColor = '#FF6B5A';
let colorHSV = { h: 6, s: 0.65, v: 1 };
let wheelPointerId = null;
let colorPress = null;







/* 把三角面按“连续且接近共面”合并成可点击的曲面/平面 */


function applyFaceColorToMesh(mesh, groupIndex, hex){
  const info = mesh.userData;
  const group = info.faceGroups[groupIndex];
  if (!group) return;

  const attr = info.colorGeometry.attributes.color;
  const c = new THREE.Color(hex);
  group.triangles.forEach(t => {
    const o = t * 3;
    for (let k = 0; k < 3; k++){
      attr.setXYZ(o + k, c.r, c.g, c.b);
    }
  });
  attr.needsUpdate = true;

  let saved = mesh.userData.colorPalette;
  if (!saved){
    saved = [];
    mesh.userData.colorPalette = saved;
  }
  saved[groupIndex] = hex;
}

function pickFaceAt(clientX, clientY){
  if (!colorMode || !solidMeshes.length) return;

  const rect = renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  if (is2D) raycaster.setFromCamera(ndc, camera2D);
  else if (projectionMode === 'oblique') setMainRayFromNDC(ndc);
  else raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(solidMeshes, false);
  if (!hits.length) return;

  const hit = hits[0];
  const mesh = hit.object;
  const groupIndex = mesh.userData.triangleToGroup ? mesh.userData.triangleToGroup[hit.faceIndex] : -1;
  if (groupIndex < 0) return;

  applyFaceColorToMesh(mesh, groupIndex, pendingColor);
  pushHistory();
}

/* ========== 颜色面板 ========== */
const COLOR_SWATCHES = [
  { hex:'#FFFFFF', name:'白色' },
  { hex:'#D9D9D9', name:'浅灰' },
  { hex:'#9A9A9A', name:'灰色' },
  { hex:'#3A3A3A', name:'深灰' },
  { hex:'#171C1B', name:'黑色' },
  { hex:'#D24B3E', name:'红色' },
  { hex:'#E08A3C', name:'橙色' },
  { hex:'#E0C34A', name:'黄色' },
  { hex:'#5A9E5B', name:'绿色' },
  { hex:'#32A8A0', name:'青色' },
  { hex:'#3F6FA8', name:'蓝色' },
  { hex:'#8A5AA8', name:'紫色' },
  { hex:'#C45A8A', name:'粉色' },
  { hex:'#BCC2BE', name:'原色' }
];

function updateColorUI(){
  const v = colorHSV.v;

  const hRad = colorHSV.h * Math.PI / 180;
  wheelMarker.style.left = (50 + Math.sin(hRad) * colorHSV.s * 50) + '%';
  wheelMarker.style.top = (50 - Math.cos(hRad) * colorHSV.s * 50) + '%';

  colorValue.value = String(Math.round(v * 100));
  colorValueVal.textContent = Math.round(v * 100) + '%';
  colorValue.style.setProperty('--fill', (v * 100).toFixed(2) + '%');

  colorChip.style.background = pendingColor;
  colorHex.textContent = pendingColor;

  Array.prototype.forEach.call(colorSwatches.children, btn => {
    const active = btn.dataset.hex === pendingColor;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function setHSV(h, s, v){
  h = ((h % 360) + 360) % 360;
  s = clamp01(s);
  v = clamp01(v);
  colorHSV = { h, s, v };
  pendingColor = hsvToHex(h, s, v);
  updateColorUI();
}

function setPendingColor(hex){
  const rgb = hexToRgb(hex);
  if (!rgb) return;
  colorHSV = rgbToHsv(rgb.r, rgb.g, rgb.b);
  pendingColor = hsvToHex(colorHSV.h, colorHSV.s, colorHSV.v);
  updateColorUI();
}

function colorFromWheelPointer(e){
  const rect = wheelDisc.getBoundingClientRect();
  const radius = Math.min(rect.width, rect.height) / 2;
  if (radius <= 0) return;
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  let hue = Math.atan2(dx, -dy) * 180 / Math.PI;
  if (hue < 0) hue += 360;
  const sat = Math.min(1, Math.hypot(dx, dy) / radius);
  setHSV(hue, sat, Number(colorValue.value) / 100);
}

function syncColorUI(){
  colorPanel.hidden = !colorPanelOpen;
  colorTab.hidden = colorPanelOpen;
  colorTab.classList.toggle('is-active', colorMode);
  colorTab.setAttribute('aria-expanded', colorPanelOpen ? 'true' : 'false');
  colorTab.setAttribute('aria-label', colorMode ? '颜色调节进行中，点击打开面板（Y）' : '打开颜色调节（Y）');
  colorTab.title = colorMode ? '颜色调节进行中 · 点击打开面板（Y）' : '打开颜色调节（Y）';
  fixedBtn.style.setProperty('--fixed-right', colorPanelOpen ? '744px' : '600px');
  syncCursor();
  syncStageHint();
}

function openColorPanel(){
  colorMode = true;
  colorPanelOpen = true;
  colorPress = null;
  hideGizmo();
  syncColorUI();
  requestAnimationFrame(() => {
    updateColorUI();
    colorWheel.focus({ preventScroll: true });
  });
}

function hideColorPanel(){
  if (!colorMode) return;
  colorPanelOpen = false;
  colorPress = null;
  syncColorUI();
  colorTab.focus({ preventScroll: true });
}

function exitColorMode(){
  colorMode = false;
  colorPanelOpen = false;
  colorPress = null;
  syncColorUI();
  colorTab.focus({ preventScroll: true });
}

function focusSensitivity(){
  if (dock && dock.classList.contains('is-closed')) setDock(true);
  requestAnimationFrame(() => {
    rotSpeedEl.focus({ preventScroll: true });
    try { rotSpeedEl.scrollIntoView({ block: 'nearest' }); } catch (err) { /* ignore */ }
  });
}

COLOR_SWATCHES.forEach(item => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'color-swatch';
  btn.dataset.hex = item.hex;
  btn.style.background = item.hex;
  btn.title = item.name + ' ' + item.hex;
  btn.setAttribute('aria-label', item.name + ' ' + item.hex);
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => { setPendingColor(item.hex); });
  colorSwatches.appendChild(btn);
});

setPendingColor(pendingColor);
syncColorUI();

colorTab.addEventListener('click', openColorPanel);
colorClose.addEventListener('click', exitColorMode);
colorCollapse.addEventListener('click', hideColorPanel);

document.addEventListener('contextmenu', e => {
  if (sheetOpen){
    e.preventDefault();
    closeSheet();
    return;
  }
  if (placementActive){
    e.preventDefault();
    stopPlacement();
    return;
  }
  const el = e.target instanceof Element ? e.target : null;
  const inControl = selector => !!(el && el.closest(selector));
  let handled = false;

  /* 右键点在某个功能键上：优先退出这个功能本身 */
  if (inControl('#colorTab, #colorPanel') && (colorMode || colorPanelOpen)){
    exitColorMode();
    handled = true;
  } else if (inControl('#fixedBtn, #transformPanel, #gizmo') && fixedMode){
    setFixedMode(false);
    handled = true;
  } else if (inControl('#xrayBtn, #xrayTransRow') && xrayOn && !is2D){
    setXray(false);
    handled = true;
  } else if (inControl('#dashBtn, #dashRow') && dashedOn && !is2D){
    setDashed(false);
    handled = true;
  } else if (inControl('#gridBtn') && gridOn){
    setGridOn(false, true);
    handled = true;
  } else if (inControl('.plate, .btn[data-key]') && is2D){
    leave2D();
    pushHistory();
    handled = true;
  }

  /* 点在空白处或其他位置：按当前层级退出一层功能 */
  if (!handled){
    if (colorMode || colorPanelOpen){
      exitColorMode();
      handled = true;
    } else if (fixedMode){
      setFixedMode(false);
      handled = true;
    } else if (is2D){
      leave2D();
      pushHistory();
      handled = true;
    } else if (xrayOn){
      setXray(false);
      handled = true;
    } else if (gridOn){
      setGridOn(false, true);
      handled = true;
    }
  }

  if (handled) e.preventDefault();
});

wheelDisc.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  colorWheel.focus({ preventScroll: true });
  wheelPointerId = e.pointerId;
  try { wheelDisc.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  colorFromWheelPointer(e);
});
wheelDisc.addEventListener('pointermove', e => {
  if (wheelPointerId !== e.pointerId) return;
  e.preventDefault();
  colorFromWheelPointer(e);
});
function endWheelPointer(e){
  if (wheelPointerId !== e.pointerId) return;
  wheelPointerId = null;
  try { wheelDisc.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
}
wheelDisc.addEventListener('pointerup', endWheelPointer);
wheelDisc.addEventListener('pointercancel', endWheelPointer);

colorWheel.addEventListener('keydown', e => {
  const step = e.shiftKey ? 8 : 2;
  let { h, s, v } = colorHSV;
  if (e.key === 'ArrowLeft') h = (h - step + 360) % 360;
  else if (e.key === 'ArrowRight') h = (h + step) % 360;
  else if (e.key === 'ArrowUp') s = clamp01(s + (e.shiftKey ? 0.08 : 0.02));
  else if (e.key === 'ArrowDown') s = clamp01(s - (e.shiftKey ? 0.08 : 0.02));
  else return;
  e.preventDefault();
  setHSV(h, s, v);
});

colorValue.addEventListener('input', () => {
  setHSV(colorHSV.h, colorHSV.s, Number(colorValue.value) / 100);
});

renderer.domElement.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button !== 0) return;
  if (!colorMode && !fixedMode) return;
  colorPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener('pointerup', e => {
  if (!colorPress || e.pointerId !== colorPress.id){
    colorPress = null;
    return;
  }
  const press = colorPress;
  colorPress = null;
  if (!colorMode && !fixedMode) return;
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) return;
  if (colorMode) pickFaceAt(e.clientX, e.clientY);
  else handleFixedObjectClick(e.clientX, e.clientY);
});
renderer.domElement.addEventListener('pointercancel', () => { colorPress = null; });

/* ========== 固定 / 物体变换 ========== */
function syncCursor(){
  renderer.domElement.style.cursor = (colorMode || (fixedMode && pivotMode !== 'center')) ? 'crosshair' : '';
}

function syncStageHint(){
  /* 工具有自己的提示文案，别在旁边抢 */
  if (activeTool()) return;
  stageHint.textContent = placementActive
    ? '放置基本图形 · 左键落位 / 右键退出'
    : (is2D
        ? '二维标准视图 / 滚轮缩放'
        : (fixedMode
            ? (colorMode ? '已固定 · 调色中（U 退出后可调整）' : '已固定 · 点击物体调整')
            : (projectionMode === 'oblique'
                ? (orthoStyle === 'axonometric'
                    ? '正等轴测 · 拖动旋转 / 滚轮缩放'
                    : '斜二测 · 拖动旋转 / 滚轮缩放')
                : '拖动旋转 · 滚轮缩放 · 点小窗切视图 · M 测量')));
  syncModeBadge();
}

function setViewButtonsDisabled(disabled){
  Array.prototype.forEach.call(stdBtnsEl.children, btn => { btn.disabled = disabled; });
  Array.prototype.forEach.call(shapeBtnsEl.children, btn => { btn.disabled = disabled; });
  PLATES.forEach(p => { if (p.el) p.el.disabled = disabled; });
}

function updateTransformUI(){
  transformModes.forEach(btn => {
    const on = btn.dataset.pivot === pivotMode;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  if (pivotMode === 'center') transformHint.textContent = '拖动圆环旋转 · 方块缩放';
  else if (pivotMode === 'vertex') transformHint.textContent = '点击物体顶点作为支点';
  else transformHint.textContent = '点击物体表面任意点作为支点';
  if (vertexPoints){
    vertexPoints.visible = fixedMode && !is2D && !colorMode && gizmoVisible && pivotMode === 'vertex';
  }
  syncCursor();
}

function updateGizmoPosition(){
  if (!gizmoVisible || is2D || !solidGroup){
    gizmo.hidden = true;
    transformPanel.hidden = true;
    return;
  }

  const world = solidGroup.localToWorld(pivotLocal.clone());
  const projected = world.project(camera);
  if (projected.z < -1 || projected.z > 1){
    gizmo.hidden = true;
    transformPanel.hidden = true;
    return;
  }

  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  gizmo.hidden = false;
  transformPanel.hidden = false;
  gizmo.style.left = ((projected.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
  gizmo.style.top = ((-projected.y * 0.5 + 0.5) * h).toFixed(1) + 'px';
}

function showGizmo(){
  if (!fixedMode || is2D || colorMode || !solidGroup) return;
  gizmoVisible = true;
  updateGizmoPosition();
  updateTransformUI();
}

function hideGizmo(){
  gizmoVisible = false;
  gizmo.hidden = true;
  transformPanel.hidden = true;
  if (vertexPoints) vertexPoints.visible = false;
}

function setPivotMode(mode){
  if (mode !== 'center' && mode !== 'vertex' && mode !== 'point') return;
  pivotMode = mode;
  if (mode === 'center') pivotLocal.copy(objectCenterLocal);
  updateTransformUI();
  if (gizmoVisible) updateGizmoPosition();
}

function rotateObjectAroundPivot(axis, angle, pivotWorld){
  if (!solidGroup || !Number.isFinite(angle) || Math.abs(angle) < 1e-8) return;
  const q = new THREE.Quaternion().setFromAxisAngle(axis.clone().normalize(), angle);
  const offset = solidGroup.position.clone().sub(pivotWorld);
  solidGroup.position.copy(pivotWorld).add(offset.applyQuaternion(q));
  solidGroup.quaternion.premultiply(q);
  solidGroup.updateMatrixWorld(true);
  invalidateFitRadius();
  syncProjections();
}

function syncProjections(){
  if (!solidGroup || !projGroup) return;
  projGroup.position.copy(solidGroup.position);
  projGroup.quaternion.copy(solidGroup.quaternion);
  projGroup.scale.copy(solidGroup.scale);
  projGroup.updateMatrixWorld(true);

  /* 变换会同时改变包围球半径和中心：斜二测视锥和两套 Orbit 的最小/最大距离
     都要跟着重算，否则放大后被裁、也拉不远。max 取当前距离，避免缩放瞬间把镜头夹回去 */
  const fr = getFitRadius();
  const minD = fr * 1.35;
  const maxD = Math.max(fr * 5.2, camera.position.distanceTo(controls.target));
  perspectiveControls.minDistance = minD;
  perspectiveControls.maxDistance = maxD;
  obliqueControls.minDistance = minD;
  obliqueControls.maxDistance = maxD;
  if (projectionMode === 'oblique' && !is2D) obliqueCamera.updateProjectionMatrix();

  renderPlates();
}

function handleFixedObjectClick(clientX, clientY){
  if (!fixedMode || is2D || colorMode || !solidGroup) return;

  const rect = renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  // 顶点模式下顶点本身是可见的小点，优先按屏幕距离拾取（包括背面的点）
  if (pivotMode === 'vertex' && gizmoVisible && currentVertexLocals.length){
    const localX = clientX - rect.left, localY = clientY - rect.top;
    let best = null, bestDist = Infinity;
    currentVertexLocals.forEach(v => {
      const p = solidGroup.localToWorld(v.clone()).project(camera);
      if (p.z < -1 || p.z > 1) return;
      const sx = (p.x * 0.5 + 0.5) * rect.width;
      const sy = (-p.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - localX, sy - localY);
      if (d < bestDist){ bestDist = d; best = v; }
    });
    if (best && bestDist <= 16){
      pivotLocal.copy(best);
      updateGizmoPosition();
      return;
    }
  }

  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  if (projectionMode === 'oblique') setMainRayFromNDC(ndc);
  else raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(solidMeshes, false);
  if (!hits.length) return;

  const hit = hits[0];
  if (!gizmoVisible){
    pivotMode = 'center';
    pivotLocal.copy(objectCenterLocal);
    showGizmo();
    return;
  }

  if (pivotMode === 'center'){
    pivotLocal.copy(objectCenterLocal);
  } else if (pivotMode === 'vertex'){
    const local = solidGroup.worldToLocal(hit.point.clone());
    let best = null, bestDist = Infinity;
    currentVertexLocals.forEach(v => {
      const d = v.distanceToSquared(local);
      if (d < bestDist){ bestDist = d; best = v; }
    });
    if (best) pivotLocal.copy(best);
  } else {
    pivotLocal.copy(solidGroup.worldToLocal(hit.point.clone()));
  }

  showGizmo();
  updateGizmoPosition();
}

function setFixedMode(on){
  on = Boolean(on);
  if (on === fixedMode) return;
  if (on && placementActive) stopPlacement();
  fixedMode = on;
  fixedBtn.classList.toggle('is-active', fixedMode);
  fixedBtn.setAttribute('aria-pressed', fixedMode ? 'true' : 'false');
  fixedBtn.title = fixedMode
    ? '已固定 · 点击解除固定 · 右键退出'
    : '固定视图与坐标轴，锁定后只能移动三维物体';

  pivotMode = 'center';
  pivotLocal.copy(objectCenterLocal);
  hideGizmo();
  setViewButtonsDisabled(fixedMode);

  syncOrbitEnabled();

  syncStageHint();
  syncCursor();
}

fixedBtn.addEventListener('click', () => setFixedMode(!fixedMode));

transformModes.forEach(btn => {
  btn.addEventListener('click', () => setPivotMode(btn.dataset.pivot));
});

function endTransformDrag(e){
  if (!transformDrag || transformDrag.id !== e.pointerId) return;
  const el = transformDrag.type === 'rotate' ? gizmoRotate : gizmoScale;
  try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  transformDrag = null;
  pushHistory();
}

gizmoRotate.addEventListener('pointerdown', e => {
  if (!gizmoVisible || e.button !== 0) return;
  e.preventDefault();
  transformDrag = { type:'rotate', id:e.pointerId, x:e.clientX, y:e.clientY };
  try { gizmoRotate.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});

gizmoRotate.addEventListener('pointermove', e => {
  if (!transformDrag || transformDrag.type !== 'rotate' || transformDrag.id !== e.pointerId) return;
  e.preventDefault();
  const dx = e.clientX - transformDrag.x;
  const dy = e.clientY - transformDrag.y;
  transformDrag.x = e.clientX;
  transformDrag.y = e.clientY;

  const pivotWorld = solidGroup.localToWorld(pivotLocal.clone());
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  rotateObjectAroundPivot(up, dx * 0.012, pivotWorld);
  rotateObjectAroundPivot(right, dy * 0.012, pivotWorld);
  updateGizmoPosition();
});

gizmoScale.addEventListener('pointerdown', e => {
  if (!gizmoVisible || e.button !== 0) return;
  e.preventDefault();
  transformDrag = {
    type:'scale',
    id:e.pointerId,
    startY:e.clientY,
    startScale: solidGroup.scale.x
  };
  try { gizmoScale.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});

gizmoScale.addEventListener('pointermove', e => {
  if (!transformDrag || transformDrag.type !== 'scale' || transformDrag.id !== e.pointerId) return;
  e.preventDefault();
  const factor = Math.exp((transformDrag.startY - e.clientY) * 0.007);
  const nextScale = Math.min(5, Math.max(0.2, transformDrag.startScale * factor));
  solidGroup.scale.setScalar(nextScale);
  solidGroup.updateMatrixWorld(true);
  invalidateFitRadius();
  syncProjections();
  updateGizmoPosition();
});

gizmoRotate.addEventListener('pointerup', endTransformDrag);
gizmoRotate.addEventListener('pointercancel', endTransformDrag);
gizmoScale.addEventListener('pointerup', endTransformDrag);
gizmoScale.addEventListener('pointercancel', endTransformDrag);

/* ========== 虚线控制（透视的子选项） ========== */
/* 只写深度的“遮挡体”：把它当作实体表面，用来判断哪些棱线被挡住 */
const depthOnlyMat = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: true,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1
});

/* 被遮挡的棱线：只在“比实体表面更远”的像素处出现，并画成虚线 */
const hiddenEdgeMat = new THREE.LineDashedMaterial({
  color: 0x2f3835,
  dashSize: 0.12,
  gapSize: 0.08,
  transparent: true,
  opacity: 0.92,
  depthFunc: THREE.GreaterDepth,
  depthWrite: false
});

/* 大窗二维视图的虚线段更短，按工程制图的比例走 */
const hidden2DMat = new THREE.LineDashedMaterial({
  color: 0x2f3835,
  dashSize: 0.045,
  gapSize: 0.03,
  transparent: true,
  opacity: 0.92,
  depthFunc: THREE.GreaterDepth,
  depthWrite: false
});

function setMainHiddenLineMaterial(mat){
  dashGroups.forEach(g => {
    g.traverse(o => { if (o.isLine) o.material = mat; });
  });
}

let dashedOn = false;
let dashOccluders = [];
let dashGroups = [];

/* 把零散的棱线接成连续折线，虚线才能沿整条棱均匀分布 */
function buildHiddenLineGroup(geo, threshold){
  const edgeGeo = new THREE.EdgesGeometry(geo, threshold);
  const pos = edgeGeo.attributes.position;
  const EPS = 1e-4;
  const keyAt = i => Math.round(pos.getX(i) / EPS) + ',' + Math.round(pos.getY(i) / EPS) + ',' + Math.round(pos.getZ(i) / EPS);

  const pointByKey = new Map();
  const edges = [];
  const adjacency = new Map();

  for (let i = 0; i < pos.count; i += 2){
    const a = keyAt(i);
    const b = keyAt(i + 1);
    if (a === b) continue;

    if (!pointByKey.has(a)) pointByKey.set(a, new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    if (!pointByKey.has(b)) pointByKey.set(b, new THREE.Vector3(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)));

    const id = edges.length;
    edges.push({ a, b });
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a).push(id);
    adjacency.get(b).push(id);
  }

  const used = new Uint8Array(edges.length);
  const chains = [];

  function walk(startNode, startEdge){
    const chain = [pointByKey.get(startNode).clone()];
    let node = startNode;
    let edgeId = startEdge;

    while (edgeId !== undefined && !used[edgeId]){
      used[edgeId] = 1;
      const edge = edges[edgeId];
      const next = edge.a === node ? edge.b : edge.a;
      chain.push(pointByKey.get(next).clone());
      node = next;

      const list = adjacency.get(node) || [];
      if (list.length !== 2) break;
      edgeId = list.find(id => !used[id]);
    }
    return chain;
  }

  /* 从分叉点出发，各自走出连续折线 */
  adjacency.forEach((list, node) => {
    if (list.length === 2) return;
    list.forEach(id => {
      if (!used[id]) chains.push(walk(node, id));
    });
  });

  /* 剩下的都是首尾相接的闭合轮廓（圆柱/圆台的上下圆边） */
  for (let id = 0; id < edges.length; id++){
    if (!used[id]) chains.push(walk(edges[id].a, id));
  }

  edgeGeo.dispose();

  const group = new THREE.Group();
  group.renderOrder = 4;

  chains.forEach(pts => {
    if (pts.length < 2) return;
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(g, hiddenEdgeMat);
    line.computeLineDistances();
    line.renderOrder = 4;
    group.add(line);
  });

  return group;
}

function syncDashUI(){
  dashBtn.setAttribute('aria-checked', dashedOn ? 'true' : 'false');
  dashState.textContent = dashedOn ? '开' : '关';
}

function syncXrayRows(){
  const show = xrayOn && !is2D;
  dashRow.hidden = !show;
  xrayTransRow.hidden = !show;
}

function applyDashedState(){
  const active = is2D || (xrayOn && dashedOn);
  dashOccluders.forEach(o => { o.visible = active; });
  dashGroups.forEach(g => { g.visible = active; });
  solidMat.depthTest = !active;

  /* 遮挡体只用于判断棱线；地面网格和坐标轴仍要能透过来看 */
  grid.material.depthTest = !active;
  axesHelper.material.depthTest = !active;

  /* visible / depthTest / 材质替换都不体现在矩阵里，只能显式喊一帧 */
  requestFrame();
}

function setDashed(on){
  if (is2D) return;
  on = Boolean(on) && xrayOn;
  if (on === dashedOn){
    syncDashUI();
    return;
  }
  dashedOn = on;
  syncDashUI();
  applyDashedState();
  if (projectReady && !isRestoring) autoSaveProject();
}

/* ========== 透视看内部 ========== */
const XRAY_FADE_MS = 460;      // 过渡时长，毫秒
let xrayOn = false;
let xrayFadeRAF = 0;
let xrayFadeToken = 0;
let xrayTransparency = 85;     // 透视时表面透明百分比
let xrayOpacity = (100 - xrayTransparency) / 100;


function setXrayTransparency(value){
  const val = Math.max(40, Math.min(95, Math.round(Number(value) || 85)));
  xrayTransparency = val;
  xrayOpacity = (100 - val) / 100;

  xrayTrans.value = String(val);
  xrayTransVal.textContent = val + '%';
  const ratio = (val - 40) / (95 - 40);
  xrayTrans.style.setProperty('--fill', (ratio * 100).toFixed(2) + '%');

  if (xrayOn && !is2D && xrayFadeRAF === 0){
    solidMat.opacity = xrayOpacity;
  }
  scheduleXraySave();
}

/* 滑杆的 input 每个像素都来一次。画面立刻跟上，整份工程的 localStorage
   写入跟旋转灵敏度一样：拖动中 180ms 合并，松手（change）和离开页面时落盘。 */
let xraySaveTimer = 0;

function flushXraySave(){
  if (!xraySaveTimer) return;
  clearTimeout(xraySaveTimer);
  xraySaveTimer = 0;
  if (projectReady && !isRestoring) autoSaveProject();
}

function scheduleXraySave(){
  if (!projectReady || isRestoring) return;
  if (xraySaveTimer) clearTimeout(xraySaveTimer);
  xraySaveTimer = setTimeout(flushXraySave, 180);
}
window.addEventListener('pagehide', flushXraySave);

function syncXrayUI(){
  xrayBtn.setAttribute('aria-checked', xrayOn ? 'true' : 'false');
  xrayState.textContent = xrayOn ? '开' : '关';
}

function setXray(on){
  if (is2D) return;
  on = Boolean(on);
  if (on === xrayOn){
    syncXrayUI();
    return;
  }
  xrayOn = on;
  syncXrayUI();

  /* 虚线控制是透视的子选项：透视打开才出现，透视关闭立即收回并复位 */
  syncXrayRows();
  if (!on && dashedOn){
    dashedOn = false;
    syncDashUI();
  }
  applyDashedState();

  const startOpacity = solidMat.opacity;
  const token = ++xrayFadeToken;
  if (xrayFadeRAF) cancelAnimationFrame(xrayFadeRAF);

  /* 在“完全不透明”的状态下切换透明渲染，切换瞬间视觉上无跳变 */
  solidMat.transparent = true;
  solidMat.depthWrite = false;
  solidMat.needsUpdate = true;

  const t0 = performance.now();

  function step(now){
    if (token !== xrayFadeToken) return;

    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    const target = on ? xrayOpacity : 1;
    solidMat.opacity = startOpacity + (target - startOpacity) * eased;
    requestFrame();                       /* 透明度不体现在矩阵里，每步都得喊一帧（含收尾那步） */

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }

    xrayFadeRAF = 0;
    solidMat.opacity = on ? xrayOpacity : 1;

    /* 关闭时等表面恢复到完全不透明，再切回普通渲染，避免尾帧突然变实 */
    if (!on){
      solidMat.transparent = false;
      solidMat.depthWrite = true;
      solidMat.opacity = 1;
      solidMat.needsUpdate = true;
    }
  }

  xrayFadeRAF = requestAnimationFrame(step);
  if (projectReady && !isRestoring) autoSaveProject();
}

/* ========== 二维标准视图 ========== */
function fit2DCamera(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w <= 0 || h <= 0) return;

  /* 按可见区取景：视锥铺进左侧可见矩形，模型正好落在 dock 左边，
     标注的 28px 边距也不会被画布左沿吃掉 */
  const vp = viewportBox();
  const aspect = vp.w / vp.h;
  const fitR = getFitRadius();
  const half = fitR * 1.4;
  const hV = aspect >= 1 ? half : half / aspect;
  camera2D.left = -hV * aspect;
  camera2D.right = hV * aspect;
  camera2D.top = hV;
  camera2D.bottom = -hV;
  camera2D.near = 0.1;
  camera2D.far = (fitR * 4 + 6) * 3;
  camera2D.updateProjectionMatrix();
}

function update2DCamera(key){
  const v = findView(key);
  if (!v) return;

  const dir = new THREE.Vector3(v.dir[0], v.dir[1], v.dir[2]).normalize();
  const fitR = getFitRadius();
  const D = fitR * 4 + 6;
  camera2D.up.set(v.up[0], v.up[1], v.up[2]);
  camera2D.position.copy(dir).multiplyScalar(D);
  camera2D.lookAt(0, 0, 0);
  camera2D.zoom = 1;
  controls2D.target.set(0, 0, 0);
  fit2DCamera();
  controls2D.update();
}

function apply2DMaterial(){
  solidMeshes.forEach(mesh => { mesh.material = flat2DMat; });
}

function refreshFaceColorBuffer(use2DBase){
  const base = new THREE.Color(use2DBase ? PLATE_FILL_COLOR : BASE_FACE_COLOR);

  solidMeshes.forEach(mesh => {
    const saved = mesh.userData.colorPalette || [];
    const groups = mesh.userData.faceGroups;
    const attr = mesh.userData.colorGeometry.attributes.color;
    groups.forEach((group, gi) => {
      const c = saved[gi] ? new THREE.Color(saved[gi]) : base;
      group.triangles.forEach(t => {
        const o = t * 3;
        for (let k = 0; k < 3; k++){
          attr.setXYZ(o + k, c.r, c.g, c.b);
        }
      });
    });
    attr.needsUpdate = true;
  });
}

function restore3DMaterial(){
  solidMeshes.forEach(mesh => { mesh.material = solidMat; });
}

function makeSolidOpaqueFor2D(){
  if (xrayFadeRAF) cancelAnimationFrame(xrayFadeRAF);
  xrayFadeRAF = 0;
  xrayFadeToken++;

  solidMat.transparent = false;
  solidMat.depthWrite = true;
  solidMat.depthTest = true;
  solidMat.opacity = 1;
  solidMat.polygonOffset = true;
  solidMat.polygonOffsetFactor = 1;
  solidMat.polygonOffsetUnits = 1;
  solidMat.needsUpdate = true;

  dashOccluders.forEach(o => { o.visible = true; });
  dashGroups.forEach(g => { g.visible = true; });
  grid.material.depthTest = true;
  axesHelper.material.depthTest = true;
}

function updatePlateActive(){
  PLATES.forEach(p => {
    if (p.el) p.el.classList.toggle('is-2d-active', is2D && p.id === view2D);
  });
}

function enter2D(key){
  if (!findView(key)) return;
  if (fixedMode) return;
  resetOrthoStyle();
  if (placementActive) stopPlacement();
  if (is2D && view2D === key){
    update2DCamera(key);
    updateReadout();
    return;
  }

  is2D = true;
  view2D = key;
  hideGizmo();
  makeSolidOpaqueFor2D();
  apply2DMaterial();
  refreshFaceColorBuffer(true);
  edgeMat.depthTest = true;
  edgeMat.depthWrite = false;
  setMainHiddenLineMaterial(hidden2DMat);

  grid.visible = false;
  gridBtn.hidden = true;
  fixedBtn.hidden = true;
  axesHelper.visible = false;
  axesLegend.style.display = 'none';
  renderer.setClearColor(0xfdfcf6, 1);
  syncStageHint();
  setViewButtonsDisabled(false);

  xrayBtn.disabled = true;
  xrayBtn.setAttribute('aria-disabled', 'true');
  xraySub.textContent = '二维视图不使用 · 返回三维恢复';
  xrayBtn.title = '二维标准视图不使用透视，返回三维后恢复';
  syncXrayRows();

  updatePlateActive();
  syncOrbitEnabled();
  controls2D.enabled = true;
  update2DCamera(key);
  updateReadout();
  renderLive();
}

function fadeInXrayFrom2D(){
  if (!xrayOn) return;

  const startOpacity = solidMat.opacity;
  const token = ++xrayFadeToken;
  if (xrayFadeRAF) cancelAnimationFrame(xrayFadeRAF);

  solidMat.transparent = true;
  solidMat.depthWrite = false;
  solidMat.depthTest = true;
  solidMat.needsUpdate = true;

  const t0 = performance.now();
  function step(now){
    if (token !== xrayFadeToken) return;

    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    solidMat.opacity = startOpacity + (xrayOpacity - startOpacity) * eased;
    requestFrame();                       /* 从二维回来：过渡期间主循环必须陪着出帧 */

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }
    xrayFadeRAF = 0;
    solidMat.opacity = xrayOpacity;
    applyDashedState();
  }
  xrayFadeRAF = requestAnimationFrame(step);
}

function leave2D(){
  if (!is2D) return;

  is2D = false;
  view2D = null;
  gridBtn.hidden = false;
  fixedBtn.hidden = false;
  hideGizmo();
  applyGridVisibility();
  axesHelper.visible = true;
  axesLegend.style.display = '';
  renderer.setClearColor(0xf0f0ea, 1);
  syncStageHint();
  setViewButtonsDisabled(false);

  solidMat.polygonOffset = false;
  solidMat.polygonOffsetFactor = 0;
  solidMat.polygonOffsetUnits = 0;
  solidMat.needsUpdate = true;

  restore3DMaterial();
  refreshFaceColorBuffer(false);
  edgeMat.depthTest = true;
  edgeMat.depthWrite = true;
  setMainHiddenLineMaterial(hiddenEdgeMat);

  xrayBtn.disabled = false;
  xrayBtn.removeAttribute('aria-disabled');
  xraySub.textContent = '快捷键 X · 显示背面轮廓';
  xrayBtn.title = '透视看内部（快捷键 X）· 右键退出';
  syncXrayRows();

  updatePlateActive();
  controls2D.enabled = false;
  syncOrbitEnabled();

  if (xrayOn){
    fadeInXrayFrom2D();
  } else {
    applyDashedState();
    solidMat.opacity = 1;
    solidMat.transparent = false;
    solidMat.depthWrite = true;
    solidMat.needsUpdate = true;
  }

  updateReadout();
  syncCursor();
}

xrayBtn.addEventListener('click', () => setXray(!xrayOn));
dashBtn.addEventListener('click', () => { if (!is2D && xrayOn) setDashed(!dashedOn); });
xrayTrans.addEventListener('input', () => setXrayTransparency(xrayTrans.value));
xrayTrans.addEventListener('change', flushXraySave);
setXrayTransparency(xrayTrans.value);

/* ========== 统一键盘分发 ========== */
/* 原 5 处 document keydown 全部收敛到这里：一张表 + 一个 handler。
   order 小者先跑，命中即停 —— 命中即停是必需的：分级 Escape 原来靠前一处监听的
   stopPropagation 挡住后面的监听，合并进同一 tick 后 closeDesign() 会把
   dOpen 翻成 false，不 return 的话同一次按键会继续把 dock 关掉。 */
function kbdTag(el){ return el && el.tagName ? el.tagName.toLowerCase() : ''; }

/* 三个原始监听各自的聚焦守卫，逐字保留：三者对 range / checkbox 的态度本来就不同 */
function kbdInTextLike(e){          /* 原 3163：任何表单控件都吃掉单键，range 也不例外 */
  const t = kbdTag(e.target);
  return t === 'input' || t === 'textarea' || t === 'select' || !!(e.target && e.target.isContentEditable);
}
function kbdInTextField(e){         /* 原 3180：只挡文本类，range 放行（灵敏度滑块） */
  const el = e.target, t = kbdTag(el);
  return t === 'textarea' || t === 'select' || (t === 'input' && el.type !== 'range') || !!(el && el.isContentEditable);
}
function kbdInTextOrControl(e){     /* 原 5969：range / checkbox / radio / button 放行 */
  const el = e.target, t = kbdTag(el);
  if (!el) return false;
  return !!el.isContentEditable || t === 'textarea' ||
         (t === 'input' && ['range', 'checkbox', 'radio', 'button'].indexOf(el.type) === -1);
}

/* 三组前置闸门：defaultPrevented / 修饰键 / 模态状态，与原三处一一对应（第二组没有 is2D） */
function kbdPlain(e){ return !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey; }
function kbdGateSingle(e){ return kbdPlain(e) && !kbdInTextLike(e) && !(sheetOpen || is2D || dOpen || placementActive); }
function kbdGateColor(e){ return kbdPlain(e) && !kbdInTextField(e) && !(sheetOpen || dOpen || placementActive); }
function kbdGateUndo(e){ return (e.ctrlKey || e.metaKey) && !e.altKey && !dOpen && !kbdInTextOrControl(e); }
function kbdDesignUndo(e){ return dOpen && (e.ctrlKey || e.metaKey) && !e.altKey && !kbdInTextOrControl(e); }

function kbdKeyIs(e, key){
  const k = (e.key || '').toLowerCase();
  if (typeof key === 'string') return key === k;
  for (let i = 0; i < key.length; i++){ if (key[i] === k) return true; }
  return false;
}

/* order：10 设计窗 > 20 Escape 分级 > 30 全局单键 > 40 撤销重做 */
const DV_KEYMAP = [
  /* 10 设计窗：原捕获阶段监听，dOpen 一开就独占；原实现没有输入框守卫、也不看修饰键，这里照旧不加 */
  { order: 10, key: 'w', when: () => dOpen, run: () => setDesignMode('translate'), prevent: true },
  { order: 10, key: 'e', when: () => dOpen, run: () => setDesignMode('rotate'), prevent: true },
  { order: 10, key: 'r', when: () => dOpen, run: () => setDesignMode('scale'), prevent: true },
  { order: 10, key: ['delete', 'backspace'], when: () => dOpen, run: () => deleteSelectedDesign(), prevent: true },
  { order: 10, key: 'escape', when: () => dOpen, prevent: true, stop: true, run: () => {
      if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); updateDesignStatus(); }
      else { closeDesign(); }
    } },
  /* 设计窗自己的撤销，必须比全局 order 40 先命中。全局闸门在设计窗开着时整条关掉，
     以前没有把按键接过来，所以 Ctrl+Z / Ctrl+Y 在设计窗里什么都不做。 */
  { order: 10, key: 'z', when: e => kbdDesignUndo(e), run: e => { if (e.shiftKey) redoDesign(); else undoDesign(); }, prevent: true },
  { order: 10, key: 'y', when: e => kbdDesignUndo(e) && !e.shiftKey, run: () => redoDesign(), prevent: true },

  /* 20 Escape 分级：原实现不判 defaultPrevented、不判修饰键、不看输入框 */
  { order: 20, key: 'escape', prevent: false, when: () => !dOpen, run: () => {
      if (placementActive){ stopPlacement(); return; }
      if (sheetOpen){ closeSheet(); return; }
      if (colorMode){
        if (colorPanelOpen) hideColorPanel();
        else colorTab.focus({ preventScroll: true });
        return;
      }
      if (dock && !dock.classList.contains('is-closed')){
        setDock(false);
        dockTab.focus({ preventScroll: true });
      }
    } },

  /* 30 全局单键：X/D 与 Y/U/I/L 的闸门不同，靠各自的 when 挂 */
  { order: 30, key: 'x', when: e => kbdGateSingle(e), run: () => setXray(!xrayOn), prevent: true },
  { order: 30, key: 'd', when: e => kbdGateSingle(e) && xrayOn, run: () => setDashed(!dashedOn), prevent: true },
  { order: 30, key: 'y', when: e => kbdGateColor(e), run: () => openColorPanel(), prevent: true },
  { order: 30, key: 'u', when: e => kbdGateColor(e) && (colorMode || colorPanelOpen), run: () => exitColorMode(), prevent: true },
  { order: 30, key: 'i', when: e => kbdGateColor(e) && colorMode, run: () => hideColorPanel(), prevent: true },
  { order: 30, key: 'l', when: e => kbdGateColor(e), run: () => focusSensitivity(), prevent: true },

  /* 40 撤销 / 重做 */
  { order: 40, key: 'z', when: e => kbdGateUndo(e), run: e => { if (e.shiftKey) redo(); else undo(); }, prevent: true },
  { order: 40, key: 'y', when: e => kbdGateUndo(e), run: () => redo(), prevent: true }
];
DV_KEYMAP.sort((a, b) => a.order - b.order);   /* 表按 order 排；同 order 内保持书写顺序 */

/* 功能注册：把 features/ 里的按钮、快捷键挂上来。单键守卫沿用原有语义——
   表单控件里不抢键，设计窗/图纸打开时不抢键。 */
mountFeatures({
  keymap: DV_KEYMAP,
  isBlocked: e => {
    const t = e.target;
    const tag = t && t.tagName ? t.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (t && t.isContentEditable) return true;
    return dOpen || sheetOpen;
  }
});

function dvDispatch(e){
  /* 原代码全程没有 e.repeat 判断：按住不放会连续触发，这里同样不拦 */
  for (let i = 0; i < DV_KEYMAP.length; i++){
    const it = DV_KEYMAP[i];
    if (!kbdKeyIs(e, it.key)) continue;
    if (it.when && !it.when(e)) continue;
    if (it.prevent) e.preventDefault();
    if (it.run) it.run(e);
    if (it.stop) e.stopPropagation();
    return;   /* 命中即停，等价于原来每个分支里的 return / stopPropagation */
  }
}

document.addEventListener('keydown', dvDispatch);

/* ========== 全局单键 Y / U / I / L 已并入统一键盘分发（DV_KEYMAP order 30） ========== */

syncXrayUI();
syncDashUI();

let solidGroup = null;
let projGroup = null;
let R = 1.8;
let fitRadiusCache = 0;
let fitRadiusDirty = true;

function invalidateFitRadius(){
  fitRadiusDirty = true;
}

/* 二维小窗/大窗按物体当前世界包围球自动取景，绕顶点旋转或放大后也不会裁切 */
function getFitRadius(){
  if (!solidGroup) return R;
  if (!fitRadiusDirty && fitRadiusCache > 0) return fitRadiusCache;
  const sphere = new THREE.Box3().setFromObject(solidGroup).getBoundingSphere(new THREE.Sphere());
  fitRadiusCache = Math.max(1.2, sphere.center.length() + sphere.radius);
  fitRadiusDirty = false;
  return fitRadiusCache;
}

/* 取景距离：34° 垂直视角与当前画幅的水平视角取较窄者，再留 12% 余量。
   原来各处写死 fitDistance()，正好卡在裁切边缘——长方体默认就顶到底边。 */
function fitDistance(){
  const vFov = ((perspectiveCamera && perspectiveCamera.fov) || 34) * Math.PI / 180;
  /* 用可见区宽高比而不是整幅画布：dock 展开时水平视角更窄，
     仍按 W/H 算距离，模型会顶到可见区两边 */
  const vp = viewportBox();
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, vp.w / vp.h));
  const half = Math.min(vFov, hFov) / 2;
  return Math.max(R * 3.0, (R / Math.max(0.12, Math.sin(half))) * 1.12);
}

/* ========== 取景到当前模型 ========== */
/* 只改距离，不动视向和 up：换形体/叠加组合后 R 变了，相机还停在旧距离上就会把物体顶出画幅 */
let lastFitR = 0;                    /* 上一次真正取景时的 R，用于 15% 判定 */
const FIT_REFIT_RATIO = 0.15;

function fitViewToModel(opts){
  opts = opts || {};

  if (is2D){
    /* 二维视图朝向由 view2D 定死，这里只重算正交视锥；
       camera2D 的 up/position/lookAt/zoom 一律不碰（update2DCamera 才管那些） */
    fit2DCamera();
    drawMainDimensions();
    lastFitR = R;
    requestFrame();
    return;
  }

  const dist = fitDistance();
  const target = controls.target;                     /* 目前恒为原点，但不写死 */
  const dir = camera.position.clone().sub(target);
  if (dir.lengthSq() < 1e-12) dir.set(1, 0.85, 1.35);  /* 相机压在原点上时给个等轴测方向 */
  dir.normalize();

  /* 先放开 Orbit 的上限：窄画幅下 fitDistance() 可能大于 buildShape 设的 R*5.2，
     不放开 controls.update() 会把相机夹回去，取景等于没做 */
  const room = dist * 1.02;
  perspectiveControls.maxDistance = Math.max(perspectiveControls.maxDistance, room);
  obliqueControls.maxDistance = Math.max(obliqueControls.maxDistance, room);

  camera.position.copy(target).addScaledVector(dir, dist);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();                    /* 斜二测剪切量按新距离重算 */
  controls.update();
  if (projectionMode === 'oblique' && camera === obliqueCamera) obliqueCamera.updateProjectionMatrix();

  if (gizmoVisible) updateGizmoPosition();
  renderLive();
  drawMainDimensions();
  updateReadout();
  lastFitR = R;
  requestFrame();
}

/* ========== 斜二测：无灭点的平行斜投影 ========== */
/* 正面 X/Y 保持真形，深度轴 45°、长度减半 */
/* 正交投影有两种用法：斜二测（45° 剪切）与正等轴测（不剪切，纯平行投影）。
   等轴测时直接跳过剪切，其余视锥逻辑共用。 */
var orthoStyle = 'oblique';

const OBLIQUE_K = -0.3535533905932738;



function applyObliqueShear(cam, dist){
  if (orthoStyle === 'axonometric') return;   /* 平行投影，不加斜向挪移 */
  const m = cam.projectionMatrix.elements;
  const mx = m[0];
  const my = m[5];
  m[8] += mx * OBLIQUE_K;
  m[9] += my * OBLIQUE_K;
  m[12] += mx * OBLIQUE_K * dist;
  m[13] += my * OBLIQUE_K * dist;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

/* 斜投影下正交拾取射线需要沿斜向，而不是相机正前方 */
function setMainRayFromNDC(ndc){
  raycaster.setFromCamera(ndc, camera);
  const dir = new THREE.Vector3(OBLIQUE_K, OBLIQUE_K, -1).normalize().transformDirection(camera.matrixWorld);
  raycaster.ray.direction.copy(dir);
}

function updateObliqueProjection(){
  /* 视锥按可见区宽高比建：offset 只把 NDC 映射进可见矩形，
     不换 aspect 的话斜二测会被横向压扁 */
  const vp = viewportBox();
  const aspect = vp.w / vp.h;
  /* 取景半径必须和二维小窗/二维视图同源：包围球半径 + 中心偏移（getFitRadius）。
     只吃建形时的 R，放大或转到偏心位置后视锥就不够，物体被裁 */
  const halfBase = Math.max(1.1, getFitRadius() * 1.45);
  const halfH = aspect >= 1 ? halfBase : halfBase / aspect;
  const halfW = halfH * aspect;

  obliqueCamera.left = -halfW;
  obliqueCamera.right = halfW;
  obliqueCamera.top = halfH;
  obliqueCamera.bottom = -halfH;
  THREE.OrthographicCamera.prototype.updateProjectionMatrix.call(obliqueCamera);

  const dist = Math.max(0.001, obliqueCamera.position.distanceTo(obliqueControls.target));
  applyObliqueShear(obliqueCamera, dist);
  /* 顺序不能反：先剪切（改 m[8]/m[12]，保留 45° 斜边），再 clip（x 行整体乘 k）。
     反过来的话等于先缩放再剪切，斜边的屏幕斜率会跟着 dock 宽度变 */
  applyViewportClip(obliqueCamera);
}

obliqueCamera.updateProjectionMatrix = updateObliqueProjection;

let currentShape = 'box';
let currentTag = '自由视角';

/* 组合建模：额外放置的基本体 + 空间草图（线/点） */
let extraItems = [];          // { id, pos:[x,y,z], colors:[] }
let sketchSegments = [];      // [x1,y1,z1, x2,y2,z2, ...]
let sketchPoints = [];        // [x,y,z, ...]

let placingId = null;
let placementGhost = null;
let placementReplace = false;
const placementPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

const sketchLineMat = new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.95 });
const pointTex = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#171c1b';
  ctx.beginPath();
  ctx.arc(16, 16, 4.5, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(cv);
})();
const sketchPointMat = new THREE.PointsMaterial({
  map: pointTex, color: 0xffffff, size: 10, sizeAttenuation: false,
  transparent: true, depthTest: false
});

function clearGroups(){
  /* 同一份几何会被 4 个对象共用（颜色网格、depthOnly 遮挡体、小窗平涂、棱线），
     geometry.dispose() 对同一对象重复调用是幂等的，所以按 traverse 全量释放即可；
     材质都是全局单例，绝不能在这里 dispose */
  if (solidGroup){
    solidGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    scene.remove(solidGroup);
    solidGroup = null;
  }
  if (projGroup){
    projGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    pScene.remove(projGroup);
    projGroup = null;
  }
  /* 释放后立刻断引用：setMainHiddenLineMaterial / applyDashedState 只遍历这两个数组，
     留着旧对象就会继续对已 dispose 的组做材质赋值 */
  dashGroups.length = 0;
  dashOccluders.length = 0;
  solidMeshes.length = 0;
  vertexPoints = null;
}

/* ========== 构建几何体 ========== */
function buildShape(id, opts){
  opts = opts || {};
  const keepView = !!opts.keepView;
  const keepTransform = !!opts.keepTransform;
  const prevTransform = keepTransform && solidGroup ? {
    pos: solidGroup.position.clone(),
    quat: solidGroup.quaternion.clone(),
    scale: solidGroup.scale.clone()
  } : null;
  const viewState = keepView ? cameraSnapshot(camera, controls) : null;

  clearGroups();
  dashOccluders.length = 0;
  dashGroups.length = 0;
  solidMeshes.length = 0;
  currentVertexLocals = [];
  objectCenterLocal.set(0, 0, 0);
  hideGizmo();
  currentShape = id;

  const basePalette = shapeFaceColors.get(id) || [];
  if (!shapeFaceColors.has(id)) shapeFaceColors.set(id, basePalette);

  const solidSources = [];
  makeGeometries(id).forEach(geo => {
    solidSources.push({ geo, palette:basePalette, extraIndex:null });
  });
  extraItems.forEach((item, idx) => {
    if (!Array.isArray(item.colors)) item.colors = [];
    const pos = item.pos || [0, 0, 0];
    makeGeometries(item.id).forEach(geo => {
      geo.translate(pos[0], pos[1], pos[2]);
      solidSources.push({ geo, palette:item.colors, extraIndex:idx });
    });
  });

  solidGroup = new THREE.Group();
  projGroup  = new THREE.Group();

  solidSources.forEach(source => {
    const geo = source.geo;
    const colorInfo = buildColorGeometry(geo, source.palette);
    const mesh = new THREE.Mesh(colorInfo.colorGeo, solidMat);
    mesh.renderOrder = 3;
    mesh.userData.faceGroups = colorInfo.groups;
    mesh.userData.triangleToGroup = colorInfo.groupOf;
    mesh.userData.colorGeometry = colorInfo.colorGeo;
    mesh.userData.colorPalette = source.palette;
    mesh.userData.extraIndex = source.extraIndex;
    solidMeshes.push(mesh);

    const posAttr = colorInfo.colorGeo.attributes.position;
    const seen = new Set();
    for (let i = 0; i < posAttr.count; i++){
      const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
      const key = Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
      if (seen.has(key)) continue;
      seen.add(key);
      currentVertexLocals.push(new THREE.Vector3(x, y, z));
    }

    const visibleEdges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 26), edgeMat);
    visibleEdges.renderOrder = 5;
    mesh.add(visibleEdges);
    solidGroup.add(mesh);

    const depthMesh = new THREE.Mesh(geo, depthOnlyMat);
    depthMesh.renderOrder = 2;
    depthMesh.visible = false;
    solidGroup.add(depthMesh);
    dashOccluders.push(depthMesh);

    const hiddenLines = buildHiddenLineGroup(geo, 26);
    hiddenLines.visible = false;
    solidGroup.add(hiddenLines);
    dashGroups.push(hiddenLines);

    const pFill = new THREE.Mesh(geo, fillMat);
    pFill.renderOrder = 3;
    projGroup.add(pFill);

    const pOccluder = new THREE.Mesh(geo, depthOnlyMat);
    pOccluder.renderOrder = 2;
    projGroup.add(pOccluder);

    const pEdges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 26), pEdgeMat);
    pEdges.renderOrder = 5;
    projGroup.add(pEdges);

    const pHidden = buildHiddenLineGroup(geo, 26);
    pHidden.renderOrder = 4;
    projGroup.add(pHidden);
  });

  /* 空间草图：线段 + 参考点 */
  for (let i = 0; i + 5 < sketchSegments.length; i += 6){
    const a = new THREE.Vector3(sketchSegments[i], sketchSegments[i+1], sketchSegments[i+2]);
    const b = new THREE.Vector3(sketchSegments[i+3], sketchSegments[i+4], sketchSegments[i+5]);
    const lg = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line3 = new THREE.LineSegments(lg, sketchLineMat);
    line3.renderOrder = 6;
    solidGroup.add(line3);
    const pg = new THREE.BufferGeometry().setFromPoints([a, b]);
    const lineP = new THREE.LineSegments(pg, pEdgeMat);
    lineP.renderOrder = 5;
    projGroup.add(lineP);
  }
  for (let i = 0; i + 2 < sketchPoints.length; i += 3){
    const p = new THREE.Vector3(sketchPoints[i], sketchPoints[i+1], sketchPoints[i+2]);
    const g1 = new THREE.BufferGeometry().setFromPoints([p]);
    const dot3 = new THREE.Points(g1, sketchPointMat);
    dot3.renderOrder = 7;
    solidGroup.add(dot3);
    const g2 = new THREE.BufferGeometry().setFromPoints([p]);
    const dotP = new THREE.Points(g2, sketchPointMat);
    dotP.renderOrder = 6;
    projGroup.add(dotP);
  }

  if (currentVertexLocals.length){
    new THREE.Box3().setFromPoints(currentVertexLocals).getCenter(objectCenterLocal);
    vertexPoints = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(currentVertexLocals),
      vertexPointMat
    );
    vertexPoints.renderOrder = 20;
    vertexPoints.visible = false;
    solidGroup.add(vertexPoints);
  } else {
    vertexPoints = null;
  }

  if (prevTransform){
    solidGroup.position.copy(prevTransform.pos);
    solidGroup.quaternion.copy(prevTransform.quat);
    solidGroup.scale.copy(prevTransform.scale);
    solidGroup.updateMatrixWorld(true);
    projGroup.position.copy(prevTransform.pos);
    projGroup.quaternion.copy(prevTransform.quat);
    projGroup.scale.copy(prevTransform.scale);
    projGroup.updateMatrixWorld(true);
  }

  const box3 = new THREE.Box3().setFromObject(solidGroup);
  R = Math.max(1.2, box3.getBoundingSphere(new THREE.Sphere()).radius);
  invalidateFitRadius();

  scene.add(solidGroup);
  pScene.add(projGroup);

  axesHelper.scale.setScalar(Math.max(0.6, R * 1.25) / 1.9);
  perspectiveControls.minDistance = R * 1.35;
  perspectiveControls.maxDistance = R * 5.2;
  obliqueControls.minDistance = R * 1.35;
  obliqueControls.maxDistance = R * 5.2;

  if (keepView && viewState){
    applyCameraSnapshot(camera, controls, viewState);
  } else {
    const dir = camera.position.length() > 0.001
      ? camera.position.clone().normalize()
      : new THREE.Vector3(1, 0.85, 1.35).normalize();
    camera.position.copy(dir.multiplyScalar(fitDistance()));
    camera.lookAt(0, 0, 0);
    controls.target.set(0, 0, 0);
    controls.update();
  }
  obliqueCamera.updateProjectionMatrix();

  renderPlates();
  updateReadout();
  if (is2D && view2D){
    makeSolidOpaqueFor2D();
    apply2DMaterial();
    refreshFaceColorBuffer(true);
    edgeMat.depthTest = true;
    edgeMat.depthWrite = false;
    setMainHiddenLineMaterial(hidden2DMat);
    update2DCamera(view2D);
  }
  applyDashedState();
  syncPlacementUI();

  /* 取景：非 keepView（换形体）一律重取景；keepView（叠加/清除/草图/还原）
     只在 R 相对上次取景变化超过 15%、或调用方显式 refit 时才动相机 */
  const rBase = lastFitR;
  const rChanged = rBase <= 0 || Math.abs(R - rBase) > Math.abs(rBase) * FIT_REFIT_RATIO;
  if (opts.refit === true || !keepView || rChanged){
    fitViewToModel({ source: opts.refit ? 'refit' : (keepView ? 'grow' : 'shape') });
  }

  /* 几何换了、材质换了，矩阵签名不一定看得出来：显式再喊一帧 */
  requestFrame();
}

/* ========== 基本图形：点选后在主场景落位 ========== */
function placementRayFromEvent(e){
  const rect = renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  if (projectionMode === 'oblique') setMainRayFromNDC(ndc);
  else raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}

function placementLocalFromEvent(e){
  if (!solidGroup) return null;
  const ray = placementRayFromEvent(e);
  if (!ray) return null;
  const hit = new THREE.Vector3();
  if (!ray.intersectPlane(placementPlane, hit)) return null;
  solidGroup.updateMatrixWorld(true);
  return solidGroup.worldToLocal(hit.clone());
}

function syncPlacementGhostMatrix(local){
  if (!placementGhost) return;
  if (!solidGroup){
    placementGhost.matrix.makeTranslation(local.x, local.y, local.z);
  } else {
    solidGroup.updateMatrixWorld(true);
    const t = new THREE.Matrix4().makeTranslation(local.x, local.y, local.z);
    placementGhost.matrix.copy(solidGroup.matrixWorld).multiply(t);
  }
  placementGhost.matrixAutoUpdate = false;
  placementGhost.matrixWorldNeedsUpdate = true;
}

function createPlacementGhost(id){
  if (placementGhost){
    scene.remove(placementGhost);
    placementGhost.geometry.dispose();
    placementGhost.material.dispose();
    placementGhost = null;
  }
  const geo = makeGeometries(id)[0];
  if (!geo) return;
  const edgeGeo = new THREE.EdgesGeometry(geo, 26);
  geo.dispose();
  placementGhost = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({
    color:0x2c5c7e, transparent:true, opacity:0.78, depthTest:false
  }));
  placementGhost.renderOrder = 30;
  placementGhost.matrixAutoUpdate = false;
  scene.add(placementGhost);
}

function syncPlacementUI(){
  Array.prototype.forEach.call(document.querySelectorAll('#primGrid button[data-id]'), b => {
    b.classList.toggle('on', placementActive && b.dataset.id === placingId);
  });
  const done = document.getElementById('primDoneBtn');
  if (done) done.disabled = !placementActive;
  const bar = document.getElementById('primPlaceBar');
  if (bar) bar.hidden = !placementActive;
  if (primStatus){
    const def = SHAPE_DEFS.find(s => s.id === placingId);
    primStatus.textContent = placementActive
      ? (def ? '放置：' + def.name : '放置中')
      : (extraItems.length ? '已组合 ' + extraItems.length + ' 个形体' : '可添加形体');
  }
}

function startPlacement(id){
  if (!SHAPE_DEFS.some(s => s.id === id)) return;
  if (sheetOpen) closeSheet();
  if (is2D) leave2D();
  if (fixedMode) setFixedMode(false);
  if (colorMode || colorPanelOpen) exitColorMode();
  if (typeof dOpen !== 'undefined' && dOpen) closeDesign();

  placementActive = true;
  placingId = id;
  createPlacementGhost(id);
  renderer.domElement.style.cursor = 'crosshair';
  syncOrbitEnabled();
  syncStageHint();
  syncPlacementUI();
  updatePaletteActive();
}

function stopPlacement(){
  if (!placementActive) return;
  placementActive = false;
  placingId = null;
  renderer.domElement.style.cursor = '';
  if (placementGhost){
    scene.remove(placementGhost);
    placementGhost.geometry.dispose();
    placementGhost.material.dispose();
    placementGhost = null;
  }
  syncOrbitEnabled();
  syncStageHint();
  syncPlacementUI();
  updatePaletteActive();
}

function addPlacementAtEvent(e){
  if (!placementActive || !placingId) return;
  const local = placementLocalFromEvent(e);
  if (!local) return;

  let replaced = false;
  if (placementReplace && solidMeshes.length){
    const ray = placementRayFromEvent(e);
    if (ray){
      const hits = raycaster.intersectObjects(solidMeshes, false);
      const hit = hits.find(h => h.object && h.object.userData.extraIndex != null);
      if (hit){
        const idx = hit.object.userData.extraIndex;
        if (extraItems[idx]){
          extraItems[idx].id = placingId;
          extraItems[idx].colors = [];
          replaced = true;
        }
      }
    }
  }
  if (!replaced){
    extraItems.push({ id:placingId, pos:[local.x, local.y, local.z], colors:[] });
  }

  buildShape(currentShape, { keepView:true, keepTransform:true, refit:true });
  syncPlacementGhostMatrix(local);
  pushHistory();
  syncPlacementUI();
  updatePaletteActive();
}

function clearComposition(){
  if (!extraItems.length && !sketchSegments.length && !sketchPoints.length) return;
  if (placementActive) stopPlacement();
  extraItems = [];
  sketchSegments = [];
  sketchPoints = [];
  resetDesignContent();
  buildShape(currentShape, { keepView:true, keepTransform:true, refit:true });
  pushHistory();
  updatePaletteActive();
  syncPlacementUI();
}

function updatePaletteActive(){
  const btns = document.querySelectorAll('#primGrid button[data-id]');
  Array.prototype.forEach.call(btns, b => {
    b.classList.toggle('is-placing', placementActive && b.dataset.id === placingId);
  });
}

renderer.domElement.addEventListener('pointermove', e => {
  if (!placementActive) return;
  const local = placementLocalFromEvent(e);
  if (!local) return;
  syncPlacementGhostMatrix(local);
  requestFrame();          /* 幽灵不在 solidGroup 里，矩阵签名看不见它，必须显式唤醒 */
});

renderer.domElement.addEventListener('pointerdown', e => {
  if (!placementActive || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  addPlacementAtEvent(e);
});

/* ========== 设计图形：独立三维草图窗口 ========== */
const DRAW_PLANES = {
  top:   { name:'水平面', normal:new THREE.Vector3(0,1,0), u:new THREE.Vector3(1,0,0), v:new THREE.Vector3(0,0,1) },
  front: { name:'正立面', normal:new THREE.Vector3(0,0,1), u:new THREE.Vector3(1,0,0), v:new THREE.Vector3(0,1,0) },
  left:  { name:'侧平面', normal:new THREE.Vector3(1,0,0), u:new THREE.Vector3(0,0,1), v:new THREE.Vector3(0,1,0) }
};
let drawPlaneKey = 'top';
let drawPlane = new THREE.Plane(DRAW_PLANES.top.normal, 0);
let drawU = DRAW_PLANES.top.u, drawV = DRAW_PLANES.top.v;
let auxActive = false, auxLocked = false;
let auxAngle = 0, auxOffset = 0;
let viewLocked = true;                 // 固定视角：锁定相机旋转（默认开启）
let snapEnabled = true;                // 自动捕捉总开关
const snapKinds = {                    // 各类自动捕捉点
  endpoint:true, midpoint:true, center:true,
  quadrant:true, intersection:true, origin:true
};
let dSnapDots = null, dSnapCross = null, dSnapDotTex = null;
let dSnapCandidates = [], dSnapHitPoint = null, dSnapLabel = '';
const SNAP_PX = 14;                    // 屏幕空间吸附半径（像素）

function computeAux(){
  const a = THREE.MathUtils.degToRad(auxAngle);
  const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  const u = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  const v = new THREE.Vector3(0, 1, 0);
  return { normal:n, u, v, constant:-auxOffset };
}

function activePlane(){
  if (auxActive) return computeAux();
  const p = DRAW_PLANES[drawPlaneKey];
  return { normal:p.normal, u:p.u, v:p.v, constant:0 };
}

let dOverlay = null, dWrapEl = null;
let dR = null, dS = null, dC = null, dO = null, dT = null;
let dObjs = [], dSel = null, dMode = null, dOpen = false;
let dUndo = [];
let dRedo = [];

/* dOpen 是设计窗开合的唯一状态。window.__designOpen 只是它的别名，
   冒烟和外部探活读得到，赋值也会写回 dOpen，不会再出现两份布尔值。 */
function setDesignOpen(open){ dOpen = !!open; }
Object.defineProperty(window, '__designOpen', {
  configurable: true,
  enumerable: true,
  get(){ return dOpen; },
  set(v){ dOpen = !!v; }
});
let dSelectMode = false, dConnPicks = [];
let dDrawTool = null, dDrawStart = null, dDrawPreview = null;
let dHover = null, dPlaneActive = false, dPlaneMesh = null;

const dMat = new THREE.MeshStandardMaterial({ color:0xbcc2be, metalness:0.18, roughness:0.44 });
const dMatSel = new THREE.MeshStandardMaterial({ color:0x9fb8c9, metalness:0.22, roughness:0.34, emissive:0x1f4e79, emissiveIntensity:0.22 });
const dEdgeMat = new THREE.LineBasicMaterial({ color:INK, transparent:true, opacity:0.72 });
const dLineMat = new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.95 });
const dLineMatSel = new THREE.LineBasicMaterial({ color:0x1f4e79 });
const dLineMatHover = new THREE.LineBasicMaterial({ color:0xe07b3a });

/* ---- 设计窗资源释放（幂等） ----
   设计对象是「一个对象一份 geometry」：线段/圆的线框、线段端点圆点、点对象的圆点各自 new 了
   BufferGeometry；端点与圆点还各自 new 了 PointsMaterial（贴图 map 共用 pointTex）。
   dMat / dMatSel / dEdgeMat / dLineMat / dLineMatSel / dLineMatHover 与 pointTex 是全局单例，
   dispose 掉整个设计窗会变黑，必须跳过。 */
const D_SHARED_MATS = new Set([dMat, dMatSel, dEdgeMat, dLineMat, dLineMatSel, dLineMatHover]);
const D_SHARED_TEX = new Set([pointTex]);
const dDisposedObjs = new WeakSet();

function disposeDesignMaterial(m){
  if (!m || Array.isArray(m)) return;
  if (D_SHARED_MATS.has(m)) return;                 /* 共享材质：绝不释放 */
  if (m.map && !D_SHARED_TEX.has(m.map)) m.map.dispose();
  m.dispose();
}

function disposeDesignObject(o){
  if (!o || typeof o.traverse !== 'function') return false;
  if (dDisposedObjs.has(o)) return false;           /* 幂等：同一对象第二次直接返回 */
  dDisposedObjs.add(o);
  const mats = [];
  o.traverse(c => {
    if (c.geometry && typeof c.geometry.dispose === 'function') c.geometry.dispose();
    const m = c.material;
    if (Array.isArray(m)) m.forEach(x => mats.push(x));   /* Three.js 的 material 可能是数组 */
    else if (m) mats.push(m);
  });
  mats.forEach(disposeDesignMaterial);
  if (dSel === o) dSel = null;
  if (dHover === o) dHover = null;
  if (dT && dT.object === o) dT.detach();
  if (o.parent) o.parent.remove(o);
  return true;
}

function designTrsOf(o){
  return o ? { p:o.position.clone(), q:o.quaternion.clone(), s:o.scale.clone() } : null;
}

function applyDesignTrs(o, t){
  if (!o || !t) return o;
  o.position.copy(t.p); o.quaternion.copy(t.q); o.scale.copy(t.s);
  o.updateMatrix(); o.updateMatrixWorld(true);
  return o;
}

/* dUndo 只存「重建参数 + 变换」；obj 字段只用来把更早的 add 记录改指向重建对象 */
function rebuildDesignObject(rec){
  if (!rec) return null;
  const src = rec.src || null;
  if (!src) return null;
  let o = null;
  if (src.kind === 'line') o = makeDesignLine(src.a, src.b);
  else if (src.kind === 'circle') o = makeDesignCircle(src.center, src.r, src.u, src.v);
  else if (src.kind === 'point') o = makeDesignPoint(src.pos);
  return o ? applyDesignTrs(o, rec.trs) : null;
}

function designUndoRecord(o){
  return { obj:o || null, src:(o && o.userData ? o.userData.dSrc || null : null), trs:designTrsOf(o) };
}

/* 撤销重建换来的是新对象：把历史里还指着旧对象的记录改指新的，
   否则「add A → 清空 → 撤销清空 → 再撤销」会把重建出来的 A 留在场景里 */
function designRetarget(oldObj, newObj){
  if (!oldObj || !newObj || oldObj === newObj) return;
  const walk = r => {
    if (!r) return;
    if (r.obj === oldObj) r.obj = newObj;
    if (Array.isArray(r.recs)) r.recs.forEach(x => { if (x && x.obj === oldObj) x.obj = newObj; });
  };
  dUndo.forEach(walk);
  dRedo.forEach(walk);
}

function syncDesignUndoUI(){
  const u = document.getElementById('designUndoBtn');
  const r = document.getElementById('designRedoBtn');
  if (u) u.disabled = dUndo.length === 0;
  if (r) r.disabled = dRedo.length === 0;
}

/* 新的用户操作：压入撤销栈，清掉重做分支，最多留 500 步 */
function pushDesignUndo(act){
  dUndo.push(act);
  if (dUndo.length > 500) dUndo.splice(0, dUndo.length - 500);
  dRedo = [];
  syncDesignUndoUI();
}

function removeDesignObject(obj){
  if (!obj) return;
  if (dT && dT.object === obj) dT.detach();
  if (dS) dS.remove(obj);
  dObjs = dObjs.filter(o => o !== obj);
  disposeDesignObject(obj);
}

function placeRebuiltDesign(rec){
  const o = rebuildDesignObject(rec);
  if (!o || !dS) return null;
  designRetarget(rec.obj, o);
  dS.add(o);
  if (dObjs.indexOf(o) < 0) dObjs.push(o);
  return o;
}
/* ---- 设计窗资源释放 end ---- */

function buildDesignUI(){
  const overlay = document.createElement('div');
  overlay.className = 'design-overlay';
  overlay.id = 'designOverlay';
  overlay.innerHTML =
    '<div class="design-panel" role="dialog" aria-modal="true" aria-label="三维设计图形">' +
      '<div class="design-head">' +
        '<div>' +
          '<h2>设计图形 · 三维草图</h2>' +
          '<span class="sub">选「线段 / 圆 / 点」在基准面画图 · 可移动/旋转/缩放 · 完成并叠加到当前模型</span>' +
        '</div>' +
        '<button class="x" type="button" id="designClose" aria-label="关闭">✕</button>' +
      '</div>' +
      '<div class="design-body">' +
        '<div class="design-tools" id="designTools"></div>' +
        '<div class="design-canvas-wrap" id="designCanvas"><div class="design-badge">三维空间 · 物体 0</div><button class="d-quit" type="button" id="designQuit">退出绘图</button></div>' +
      '</div>' +
      '<div class="design-actions">' +
        '<button type="button" id="designUndoBtn">撤销上一步</button>' +
        '<button type="button" id="designRedoBtn">重做</button>' +
        '<button type="button" id="designClearBtn">清空当前草图</button>' +
        '<button type="button" class="design-submit" id="designApplyBtn">完成并应用到视图台</button>' +
      '</div>' +
      '<div class="design-foot">' +
        '<span>左键旋转 · 滚轮缩放 · 右键退出</span>' +
        '<span>W 移动 · E 旋转 · R 缩放 · Delete 删除 · Ctrl+Z 撤销 · Ctrl+Y 重做 · Esc 关闭</span>' +
      '</div>' +
    '</div>';
  document.body.appendChild(overlay);

  overlay.addEventListener('click', e => { if (e.target === overlay) closeDesign(); });
  overlay.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    closeDesign();
  });
  overlay.querySelector('#designClose').addEventListener('click', closeDesign);
  overlay.querySelector('#designQuit').addEventListener('click', () => {
    if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); updateDesignStatus(); }
  });

  fillDesignTools();
  overlay.querySelector('#designUndoBtn').addEventListener('click', undoDesign);
  overlay.querySelector('#designRedoBtn').addEventListener('click', redoDesign);
  overlay.querySelector('#designClearBtn').addEventListener('click', clearDesign);
  syncDesignUndoUI();
  overlay.querySelector('#designApplyBtn').addEventListener('click', applyDesign);
  return overlay;
}

function makeDesignSection(title, open){
  const cap = document.createElement('div');
  cap.className = 'cap' + (open ? ' open' : '');
  cap.textContent = title;
  const body = document.createElement('div');
  body.className = 'cap-body' + (open ? ' open' : '');
  cap.addEventListener('click', () => {
    cap.classList.toggle('open');
    body.classList.toggle('open');
  });
  return { cap, body };
}

function fillDesignTools(){
  const box = document.getElementById('designTools');
  if (!box) return;
  box.innerHTML = '';

  const s0 = makeDesignSection('基准面', true);
  Object.keys(DRAW_PLANES).forEach(k => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = DRAW_PLANES[k].name; b.dataset.plane = k;
    b.addEventListener('click', () => setDrawPlane(k));
    s0.body.appendChild(b);
  });
  const auxBtn = document.createElement('button');
  auxBtn.type = 'button'; auxBtn.textContent = '活动面'; auxBtn.dataset.plane = 'aux';
  auxBtn.addEventListener('click', () => setDrawPlane('aux'));
  s0.body.appendChild(auxBtn);

  const viewBtn = document.createElement('button');
  viewBtn.type = 'button'; viewBtn.textContent = '看向当前面';
  viewBtn.addEventListener('click', viewDrawPlane);
  s0.body.appendChild(viewBtn);

  const auxBox = document.createElement('div');
  auxBox.id = 'auxBox';
  auxBox.style.display = 'none';
  auxBox.style.flexDirection = 'column';
  auxBox.style.gap = '5px';
  auxBox.innerHTML =
    '<label style="display:flex;align-items:center;gap:6px"><span style="min-width:34px">角度</span>' +
      '<input id="auxAng" type="range" min="0" max="180" step="1" value="0" style="flex:1">' +
      '<output id="auxAngOut">0°</output></label>' +
    '<label style="display:flex;align-items:center;gap:6px"><span style="min-width:34px">平移</span>' +
      '<input id="auxOff" type="range" min="-3" max="3" step="0.1" value="0" style="flex:1">' +
      '<output id="auxOffOut">0.0</output></label>' +
    '<label class="d-check"><input id="auxLock" type="checkbox">固定此面</label>' +
    '<label class="d-check"><input id="auxViewLock" type="checkbox" checked>固定视角</label>' +
    '<div class="d-hint">勾选后画线/画圆时锁定相机旋转，滚轮缩放仍可用。</div>';
  s0.body.appendChild(auxBox);

  const ang = auxBox.querySelector('#auxAng');
  const angOut = auxBox.querySelector('#auxAngOut');
  ang.addEventListener('input', () => {
    auxAngle = Number(ang.value); angOut.textContent = auxAngle + '°';
    if (!auxLocked) applyActivePlane();
  });
  const off = auxBox.querySelector('#auxOff');
  const offOut = auxBox.querySelector('#auxOffOut');
  off.addEventListener('input', () => {
    auxOffset = Number(off.value); offOut.textContent = auxOffset.toFixed(1);
    if (!auxLocked) applyActivePlane();
  });
  const lock = auxBox.querySelector('#auxLock');
  lock.addEventListener('change', () => {
    auxLocked = lock.checked;
    syncAuxControls();
  });
  const vlock = auxBox.querySelector('#auxViewLock');
  vlock.addEventListener('change', () => {
    viewLocked = vlock.checked;
    applyViewLock();
    updateDesignStatus();
  });
  box.appendChild(s0.cap); box.appendChild(s0.body);

  const s1 = makeDesignSection('绘图', true);
  const icons = {
    line:'<svg width="14" height="14" viewBox="0 0 16 16"><line x1="2" y1="13" x2="14" y2="3" stroke="currentColor" stroke-width="1.6"/></svg>',
    circle:'<svg width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    point:'<svg width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.6" fill="currentColor"/></svg>'
  };
  [['line','线段'],['circle','圆'],['point','点']].forEach(([t,label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.tool = t;
    b.style.display = 'flex'; b.style.alignItems = 'center'; b.style.gap = '6px'; b.style.justifyContent = 'center';
    b.innerHTML = icons[t] + '<span>' + label + '</span>';
    b.addEventListener('click', () => setDrawTool(t));
    s1.body.appendChild(b);
  });
  box.appendChild(s1.cap); box.appendChild(s1.body);

  const sSnap = makeDesignSection('自动捕捉', true);
  const snapToggle = document.createElement('button');
  snapToggle.type = 'button'; snapToggle.id = 'snapToggle';
  snapToggle.textContent = snapEnabled ? '关闭自动捕捉' : '开启自动捕捉';
  snapToggle.classList.toggle('on', snapEnabled);
  snapToggle.addEventListener('click', () => {
    snapEnabled = !snapEnabled;
    if (!snapEnabled) setSnapHit(null);
    snapToggle.textContent = snapEnabled ? '关闭自动捕捉' : '开启自动捕捉';
    snapToggle.classList.toggle('on', snapEnabled);
    refreshSnapCandidates();
    updateDesignStatus();
  });
  sSnap.body.appendChild(snapToggle);

  const snapGrid = document.createElement('div');
  snapGrid.className = 'd-check-grid';
  [['endpoint','端点'],['midpoint','中点'],['center','圆心'],
   ['quadrant','象限点'],['intersection','交点'],['origin','原点']].forEach(([k, label]) => {
    const lab = document.createElement('label');
    lab.className = 'd-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!snapKinds[k]; cb.dataset.snap = k;
    cb.addEventListener('change', () => {
      snapKinds[k] = cb.checked;
      setSnapHit(null);
      refreshSnapCandidates();
      updateDesignStatus();
    });
    const sp = document.createElement('span');
    sp.textContent = label;
    lab.appendChild(cb); lab.appendChild(sp);
    snapGrid.appendChild(lab);
  });
  sSnap.body.appendChild(snapGrid);

  const snapHint = document.createElement('div');
  snapHint.className = 'd-hint';
  snapHint.innerHTML = '绿色点＝可捕捉点；靠近时变为<b>绿色十字</b>并精确吸附。不吸附时仍可自由绘制。';
  sSnap.body.appendChild(snapHint);
  box.appendChild(sSnap.cap); box.appendChild(sSnap.body);

  const s2 = makeDesignSection('变换', true);
  const row = document.createElement('div');
  row.className = 'row2';
  [['translate','移动 W'],['rotate','旋转 E'],['scale','缩放 R']].forEach(([m,label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.dataset.mode = m;
    b.addEventListener('click', () => setDesignMode(m));
    row.appendChild(b);
  });
  const del = document.createElement('button');
  del.type = 'button'; del.textContent = '删除';
  del.addEventListener('click', deleteSelectedDesign);
  row.appendChild(del);
  s2.body.appendChild(row);
  box.appendChild(s2.cap); box.appendChild(s2.body);

  const sSel = makeDesignSection('选择与连线', true);
  const selToggle = document.createElement('button');
  selToggle.type = 'button'; selToggle.id = 'selToggle';
  selToggle.textContent = '开启选择';
  selToggle.addEventListener('click', () => {
    dSelectMode = !dSelectMode;
    if (!dSelectMode) dConnPicks = [];
    selToggle.textContent = dSelectMode ? '关闭选择' : '开启选择';
    selToggle.classList.toggle('on', dSelectMode);
  });
  sSel.body.appendChild(selToggle);
  const connBtn = document.createElement('button');
  connBtn.type = 'button'; connBtn.textContent = '连接两端点';
  connBtn.addEventListener('click', connectSelected);
  sSel.body.appendChild(connBtn);
  box.appendChild(sSel.cap); box.appendChild(sSel.body);

  const sSens = makeDesignSection('旋转灵敏度', true);
  const sensRow = document.createElement('div');
  sensRow.className = 'd-sens';
  const sld = document.createElement('input');
  sld.type = 'range'; sld.min = '0.15'; sld.max = '2'; sld.step = '0.01';
  sld.value = ROTATE_SPEED_DEFAULT;
  sld.setAttribute('aria-label', '设计器旋转灵敏度');
  const out = document.createElement('output');
  out.textContent = Number(sld.value).toFixed(2) + '×';
  sld.addEventListener('input', () => {
    out.textContent = Number(sld.value).toFixed(2) + '×';
    if (dO) dO.rotateSpeed = Number(sld.value);
  });
  sensRow.appendChild(sld); sensRow.appendChild(out);
  sSens.body.appendChild(sensRow);
  box.appendChild(sSens.cap); box.appendChild(sSens.body);

  const s4 = makeDesignSection('对象历史', true);
  const hist = document.createElement('div');
  hist.id = 'designHistory';
  hist.style.display = 'flex'; hist.style.flexDirection = 'column'; hist.style.gap = '4px';
  s4.body.appendChild(hist);
  box.appendChild(s4.cap); box.appendChild(s4.body);

  markModeButton();
}

function disposeDesignRenderer(){
  if (!dR) return;
  const r = dR;
  dR = null;
  try {
    r.dispose();
    if (r.forceContextLoss) r.forceContextLoss();
  } catch (err) { /* 上下文已丢：忽略 */ }
}
window.addEventListener('pagehide', e => {
  if (e.persisted) return;
  disposeDesignRenderer();
});

function initDesignEngine(){
  if (dR) return;
  dWrapEl = document.getElementById('designCanvas');
  dR = new THREE.WebGLRenderer({ antialias:true });
  dR.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  dR.setClearColor(0xf7f6ef, 1);
  dWrapEl.appendChild(dR.domElement);

  dS = new THREE.Scene();
  dS.add(new THREE.HemisphereLight(0xffffff, 0xdfe0d6, 0.72));
  const l1 = new THREE.DirectionalLight(0xffffff, 1.0); l1.position.set(6, 10, 8); dS.add(l1);
  const l2 = new THREE.DirectionalLight(0xdce6ee, 0.42); l2.position.set(-8, 4, -6); dS.add(l2);
  const dGrid = new THREE.GridHelper(16, 80, 0xc4c6bd, 0xdedcd5);
  dGrid.position.y = -2;
  dS.add(dGrid);
  const dAxes = new THREE.AxesHelper(2.4);
  dAxes.material.transparent = true;
  dAxes.material.opacity = 0.55;
  dS.add(dAxes);

  const originDot = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0)]),
    new THREE.PointsMaterial({ map:pointTex, color:0xffffff, size:13, sizeAttenuation:false, transparent:true, depthTest:false })
  );
  dS.add(originDot);

  dC = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  dC.position.set(7.5, 6.5, 9.5);
  dC.lookAt(0, 0, 0);

  dO = new OrbitControls(dC, dR.domElement);
  dO.enableDamping = true;
  dO.dampingFactor = 0.09;
  dO.enablePan = false;
  dO.mouseButtons = { LEFT:THREE.MOUSE.ROTATE, MIDDLE:THREE.MOUSE.DOLLY, RIGHT:null };
  dO.target.set(0, 0, 0);
  dO.rotateSpeed = ROTATE_SPEED_DEFAULT;
  dO.update();

  dT = new TransformControls(dC, dR.domElement);
  dT.setSize(0.85);
  dT.translationSnap = 0.2;
  dT.rotationSnap = Math.PI / 12;
  dT.scaleSnap = 0.1;
  dT.addEventListener('dragging-changed', e => { dO.enabled = !e.value; });
  dT.addEventListener('objectChange', () => { if (snapEnabled) refreshSnapCandidates(); });
  dS.add(dT);

  ensureSnapVisuals();
  applyViewLock();

  dR.domElement.addEventListener('pointerdown', onDesignPointerDown);
  dR.domElement.addEventListener('pointermove', onDesignPointerMove);
  dR.domElement.addEventListener('pointerleave', () => setSnapHit(null));
  requestAnimationFrame(resizeDesign);
}

function planePoint(e){
  if (!dR) return null;
  const rect = dR.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  ), dC);
  const pt = new THREE.Vector3();
  return ray.ray.intersectPlane(drawPlane, pt) ? pt : null;
}

/* ---------- 自动捕捉：几何点收集 ---------- */
function pushSnapPoint(list, p, label){
  const key = Math.round(p.x * 1e5) + ',' + Math.round(p.y * 1e5) + ',' + Math.round(p.z * 1e5);
  const seen = list.__seen || (list.__seen = new Set());   /* 仅挂在内部数组上，不进入 forEach/some */
  if (seen.has(key)) return;
  seen.add(key);
  list.push({ point: p.clone(), label: label });
}

const _segU = new THREE.Vector3(), _segV = new THREE.Vector3(), _segW = new THREE.Vector3();
const _segA = new THREE.Vector3(), _segB = new THREE.Vector3();

function segSegIntersect(p1, q1, p2, q2){
  /* AABB 早退：任一轴分离超过 0.04 必无交点，省掉整段解算 */
  if (Math.max(p1.x, q1.x) < Math.min(p2.x, q2.x) - 0.04) return null;
  if (Math.max(p2.x, q2.x) < Math.min(p1.x, q1.x) - 0.04) return null;
  if (Math.max(p1.y, q1.y) < Math.min(p2.y, q2.y) - 0.04) return null;
  if (Math.max(p2.y, q2.y) < Math.min(p1.y, q1.y) - 0.04) return null;
  if (Math.max(p1.z, q1.z) < Math.min(p2.z, q2.z) - 0.04) return null;
  if (Math.max(p2.z, q2.z) < Math.min(p1.z, q1.z) - 0.04) return null;
  const u = _segU.copy(q1).sub(p1);
  const v = _segV.copy(q2).sub(p2);
  const w0 = _segW.copy(p1).sub(p2);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v);
  const d = u.dot(w0), e = v.dot(w0);
  const denom = a * c - b * b;
  if (a < 1e-9 || c < 1e-9 || denom < 1e-9) return null;
  let s = (b * e - c * d) / denom;
  s = Math.min(1, Math.max(0, s));
  let t = (e + s * b) / c;
  if (t < 0){ t = 0; s = Math.min(1, Math.max(0, -d / a)); }
  else if (t > 1){ t = 1; s = Math.min(1, Math.max(0, (b - d) / a)); }
  const ca = _segA.copy(p1).addScaledVector(u, s);
  const cb = _segB.copy(p2).addScaledVector(v, t);
  if (ca.distanceTo(cb) > 0.04) return null;
  return new THREE.Vector3().addVectors(ca, cb).multiplyScalar(0.5);   /* 命中才分配 */
}

function collectSnapCandidates(){
  const list = [];
  if (dS) dS.updateMatrixWorld(true);
  const lines = [];
  dObjs.forEach(o => {
    const kind = o.userData.kind;
    if (kind === 'line'){
      const pos = o.geometry.attributes.position;
      if (!pos || pos.count < 2) return;
      const a = new THREE.Vector3().fromBufferAttribute(pos, 0).applyMatrix4(o.matrixWorld);
      const b = new THREE.Vector3().fromBufferAttribute(pos, 1).applyMatrix4(o.matrixWorld);
      if (snapKinds.endpoint){ pushSnapPoint(list, a, '端点'); pushSnapPoint(list, b, '端点'); }
      if (snapKinds.midpoint) pushSnapPoint(list, a.clone().add(b).multiplyScalar(0.5), '中点');
      if (snapKinds.intersection) lines.push([a, b]);
    } else if (kind === 'circle'){
      if (!snapKinds.center && !snapKinds.quadrant) return;
      const pos = o.geometry.attributes.position;
      if (!pos || pos.count < 4) return;
      const n = pos.count;
      const world = [];
      const sum = new THREE.Vector3();
      for (let i = 0; i < n; i++){
        const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        world.push(v); sum.add(v);
      }
      if (snapKinds.center) pushSnapPoint(list, sum.multiplyScalar(1 / n), '圆心');
      if (snapKinds.quadrant){
        const ring = Math.round(n / 2);
        [0, ring / 4, ring / 2, ring * 3 / 4].forEach(k => {
          const idx = Math.min(n - 1, Math.round(k) * 2);
          if (world[idx]) pushSnapPoint(list, world[idx], '象限点');
        });
      }
    } else if (kind === 'point'){
      if (snapKinds.endpoint) pushSnapPoint(list, new THREE.Vector3(0,0,0).applyMatrix4(o.matrixWorld), '点');
    }
  });
  if (snapKinds.intersection){
    for (let i = 0; i < lines.length; i++){
      for (let j = i + 1; j < lines.length; j++){
        const p = segSegIntersect(lines[i][0], lines[i][1], lines[j][0], lines[j][1]);
        if (p) pushSnapPoint(list, p, '交点');
      }
    }
  }
  if (snapKinds.origin) pushSnapPoint(list, new THREE.Vector3(0,0,0), '原点');
  return list;
}

function ensureSnapVisuals(){
  if (!dS) return;
  if (!dSnapDots){
    if (!dSnapDotTex){
      const cv = document.createElement('canvas');
      cv.width = cv.height = 32;
      const cx = cv.getContext('2d');
      cx.clearRect(0, 0, 32, 32);
      cx.fillStyle = '#ffffff';
      cx.beginPath(); cx.arc(16, 16, 5.6, 0, Math.PI * 2); cx.fill();
      dSnapDotTex = new THREE.CanvasTexture(cv);
    }
    dSnapDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
      map:dSnapDotTex, color:0x21b45b, size:10, sizeAttenuation:false,
      transparent:true, alphaTest:0.1, depthTest:false, depthWrite:false
    }));
    dSnapDots.frustumCulled = false;
    dSnapDots.renderOrder = 997;
    dSnapDots.visible = false;
    dS.add(dSnapDots);
  }
  if (!dSnapCross){
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    dSnapCross = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      color:0x12b04f, transparent:true, opacity:1, depthTest:false, depthWrite:false
    }));
    dSnapCross.frustumCulled = false;
    dSnapCross.renderOrder = 998;
    dSnapCross.visible = false;
    dS.add(dSnapCross);
  }
}

function refreshSnapDotGeometry(){
  ensureSnapVisuals();
  if (!dSnapDots) return;
  const pts = [];
  dSnapCandidates.forEach(c => {
    if (dSnapHitPoint && c.point.distanceToSquared(dSnapHitPoint) < 1e-8) return;
    pts.push(c.point);
  });
  dSnapDots.geometry.dispose();
  dSnapDots.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  dSnapDots.visible = snapEnabled && pts.length > 0;
  if (dSnapCross) dSnapCross.visible = snapEnabled && !!dSnapHitPoint;
}

function refreshSnapCandidates(){
  dSnapCandidates = (dS && snapEnabled) ? collectSnapCandidates() : [];
  if (dSnapHitPoint && !dSnapCandidates.some(c => c.point.distanceToSquared(dSnapHitPoint) < 1e-6)){
    dSnapHitPoint = null; dSnapLabel = '';
    updateDesignStatus();
  }
  refreshSnapDotGeometry();
}

function setSnapHit(cand){
  const same = (!cand && !dSnapHitPoint) ||
    (cand && dSnapHitPoint && cand.label === dSnapLabel &&
     cand.point.distanceToSquared(dSnapHitPoint) < 1e-8);
  if (same) return;
  dSnapHitPoint = cand ? cand.point.clone() : null;
  dSnapLabel = cand ? cand.label : '';
  refreshSnapDotGeometry();
  updateDesignStatus();
}

function findSnapAtEvent(e){
  if (!snapEnabled || !dC || !dR || !dSnapCandidates.length) return null;
  const rect = dR.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  const dir = dC.getWorldDirection(new THREE.Vector3());
  const rel = new THREE.Vector3();
  const v = new THREE.Vector3();
  let best = null, bestD = SNAP_PX;
  for (let i = 0; i < dSnapCandidates.length; i++){
    const c = dSnapCandidates[i];
    rel.copy(c.point).sub(dC.position);
    if (rel.dot(dir) <= 0) continue;           // 相机后方
    v.copy(c.point).project(dC);
    if (v.z < -1 || v.z > 1) continue;
    const px = (v.x * 0.5 + 0.5) * rect.width;
    const py = (-v.y * 0.5 + 0.5) * rect.height;
    const d = Math.hypot(px - sx, py - sy);
    if (d < bestD){ bestD = d; best = c; }
  }
  return best;
}

function updateSnapCrossVisual(){
  if (!dSnapCross) return;
  if (!snapEnabled || !dSnapHitPoint || !dC){ dSnapCross.visible = false; return; }
  const dist = dC.position.distanceTo(dSnapHitPoint);
  const s = Math.max(0.01, dist * 0.011);
  const right = new THREE.Vector3().setFromMatrixColumn(dC.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(dC.matrixWorld, 1);
  const h1 = dSnapHitPoint.clone().addScaledVector(right, -s);
  const h2 = dSnapHitPoint.clone().addScaledVector(right, s);
  const v1 = dSnapHitPoint.clone().addScaledVector(up, -s);
  const v2 = dSnapHitPoint.clone().addScaledVector(up, s);
  const pos = dSnapCross.geometry.attributes.position;
  pos.setXYZ(0, h1.x, h1.y, h1.z);
  pos.setXYZ(1, h2.x, h2.y, h2.z);
  pos.setXYZ(2, v1.x, v1.y, v1.z);
  pos.setXYZ(3, v2.x, v2.y, v2.z);
  pos.needsUpdate = true;
  dSnapCross.geometry.computeBoundingSphere();
  dSnapCross.visible = true;
}

function setDrawTool(t){
  dDrawTool = (dDrawTool === t) ? null : t;
  cancelDraw();
  if (dSel) selectDesignObj(null);        /* 还原选中材质 + detach */
  else if (dT) dT.detach();
  restoreDesignHover();                   /* 清掉橙色 hover 残留 */
  setSnapHit(null);
  applyViewLock();                        /* 绘制态锁旋转 */
  markToolButtons();
  updateDesignStatus();
}

function cancelPreviewOnly(){
  if (dDrawPreview){
    dS.remove(dDrawPreview);
    dDrawPreview.geometry.dispose();
    if (dDrawPreview.material) dDrawPreview.material.dispose();
    dDrawPreview = null;
  }
}
function cancelDraw(){ cancelPreviewOnly(); dDrawStart = null; }

function showLinePreview(a, b){
  cancelPreviewOnly();
  const g = new THREE.BufferGeometry().setFromPoints([a, b]);
  dDrawPreview = new THREE.Line(g, new THREE.LineDashedMaterial({
    color:0x2c5c7e, dashSize:0.08, gapSize:0.06, transparent:true, opacity:0.9
  }));
  dDrawPreview.computeLineDistances();
  dS.add(dDrawPreview);
}

function applyActivePlane(){
  const p = activePlane();
  const moved = !drawPlane ||
    drawPlane.normal.distanceToSquared(p.normal) > 1e-8 ||
    Math.abs(drawPlane.constant - p.constant) > 1e-6;
  if (moved) cancelDraw();              /* 平面变了：丢弃旧面的起点与虚线预览 */
  drawPlane = new THREE.Plane(p.normal, p.constant);
  drawU = p.u; drawV = p.v;
  updateDrawPlaneVisual();
}

function setDrawPlane(k){
  if (k === 'aux'){
    auxActive = !auxActive;
    dPlaneActive = auxActive;
    if (auxActive){
      applyActivePlane();                 /* drawPlaneKey 保持上一个基准面，不再写成 'aux' */
    } else {
      auxLocked = false;
      if (dPlaneMesh){
        dS.remove(dPlaneMesh);
        dPlaneMesh.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        dPlaneMesh = null;
      }
      const back = DRAW_PLANES[drawPlaneKey] || DRAW_PLANES.top;
      drawPlaneKey = DRAW_PLANES[drawPlaneKey] ? drawPlaneKey : 'top';
      drawPlane = new THREE.Plane(back.normal, 0);
      drawU = back.u; drawV = back.v;
      cancelDraw();
    }
    syncPlaneButtons(); syncAuxControls(); applyViewLock(); updateDesignStatus();
    return;
  }
  if (!DRAW_PLANES[k]) return;
  if (!auxActive && k === drawPlaneKey && dPlaneActive){
    dPlaneActive = false;
    if (dPlaneMesh){
      dS.remove(dPlaneMesh);
      dPlaneMesh.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      dPlaneMesh = null;
    }
    cancelDraw();
    syncPlaneButtons(); syncAuxControls(); updateDesignStatus();
    return;
  }
  auxActive = false; auxLocked = false;
  drawPlaneKey = k;
  dPlaneActive = true;
  applyActivePlane();
  cancelDraw();
  syncPlaneButtons(); syncAuxControls(); applyViewLock(); updateDesignStatus();
}

function syncPlaneButtons(){
  Array.prototype.forEach.call(document.querySelectorAll('#designTools button[data-plane]'),
    b => b.classList.toggle('on', b.dataset.plane === (auxActive ? 'aux' : drawPlaneKey) && dPlaneActive));
}

function applyViewLock(){
  if (!dO) return;
  /* 勾了「固定视角」时：活动面 或 正在绘图 都锁旋转（滚轮缩放仍可用） */
  dO.enableRotate = !(viewLocked && (auxActive || !!dDrawTool));
}

function syncAuxControls(){
  const box = document.getElementById('auxBox');
  if (!box) return;
  box.style.display = auxActive ? 'flex' : 'none';
  const ang = document.getElementById('auxAng'), off = document.getElementById('auxOff'), lk = document.getElementById('auxLock');
  const vlk = document.getElementById('auxViewLock');
  const angOut = document.getElementById('auxAngOut'), offOut = document.getElementById('auxOffOut');
  if (ang){ ang.disabled = auxLocked; ang.value = auxAngle; }
  if (off){ off.disabled = auxLocked; off.value = auxOffset; }
  if (angOut) angOut.textContent = auxAngle + '°';
  if (offOut) offOut.textContent = auxOffset.toFixed(1);
  if (lk) lk.checked = auxLocked;
  if (vlk) vlk.checked = viewLocked;
  applyViewLock();
}

function updateDrawPlaneVisual(){
  if (!dS) return;
  if (dPlaneMesh){
    dS.remove(dPlaneMesh);
    dPlaneMesh.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    dPlaneMesh = null;
  }
  if (!dPlaneActive) return;               /* 平面已关：只清理，不重建 */
  const p = activePlane();
  const n = p.normal;
  const g = new THREE.Group();
  g.position.copy(n.clone().multiplyScalar(-p.constant));
  const quad = new THREE.PlaneGeometry(6, 6);   /* 与描边共用，随 fill 一起被 dispose */
  const fill = new THREE.Mesh(
    quad,
    new THREE.MeshBasicMaterial({ color:0xbcd0e0, transparent:true, opacity:0.28, side:THREE.DoubleSide, depthWrite:false })
  );
  fill.lookAt(n.clone().multiplyScalar(2));
  g.add(fill);
  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(quad),
    new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.6 })
  );
  border.lookAt(n.clone().multiplyScalar(2));
  g.add(border);
  dPlaneMesh = g;
  dS.add(g);
}

function viewDrawPlane(){
  if (!dC) return;
  const p = activePlane();
  const n = p.normal;
  dC.position.copy(n.clone().multiplyScalar(8));
  dC.up.set(0, 1, 0);
  if (Math.abs(n.y) > 0.9) dC.up.set(0, 0, 1);
  dC.lookAt(0, 0, 0);
  dO.target.set(0, 0, 0);
  dO.update();
}

function showCirclePreview(center, r){
  cancelPreviewOnly();
  const pts = [];
  for (let i = 0; i <= 64; i++){
    const a = i / 64 * Math.PI * 2;
    pts.push(new THREE.Vector3().copy(center)
      .addScaledVector(drawU, Math.cos(a) * r)
      .addScaledVector(drawV, Math.sin(a) * r));
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  dDrawPreview = new THREE.Line(g, new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.9 }));
  dS.add(dDrawPreview);
}

function isDesignLine(o){ return !!(o && (o.isLineSegments || o.isLine || o.isLineLoop)); }

function restoreDesignHover(){
  if (!dHover) return;
  if (isDesignLine(dHover)) dHover.material = (dHover === dSel) ? dLineMatSel : dLineMat;
  if (dHover.userData.kind === 'point'){
    const dot = dHover.children.find(c => c.isPoints);
    if (dot) dot.material.color.set(0xffffff);
  }
  dHover = null;
}

function designRay(e){
  const rect = dR.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  ), dC);
  ray.params.Line.threshold = 6;
  ray.params.Points = { threshold: 6 };
  return ray;
}

function onDesignPointerMove(e){
  if (!dR) return;
  if (dDrawTool){
    const hit = findSnapAtEvent(e);
    setSnapHit(hit);
    let pt = hit ? hit.point.clone() : planePoint(e);
    if (!pt || !dDrawStart) return;
    if (dDrawTool === 'line') showLinePreview(dDrawStart, pt);
    else if (dDrawTool === 'circle') showCirclePreview(dDrawStart, Math.max(0.01, dDrawStart.distanceTo(pt)));
    return;
  }
  if (snapEnabled && dT && dT.dragging && !onDesignPointerMove._snapRAF){
    onDesignPointerMove._snapRAF = requestAnimationFrame(() => {
      onDesignPointerMove._snapRAF = 0;
      if (dOpen && snapEnabled) refreshSnapCandidates();
    });
  }
  const hits = designRay(e).intersectObjects(dObjs, true);
  let target = null;
  if (hits.length){
    target = hits[0].object;
    while (target.parent && !target.userData.kind && target !== dS) target = target.parent;
    if (!target.userData.kind) target = null;
  }
  if (target !== dHover){
    restoreDesignHover();
    dHover = target;
    if (dHover && isDesignLine(dHover) && dHover !== dSel) dHover.material = dLineMatHover;
    if (dHover && dHover.userData.kind === 'point'){
      const dot = dHover.children.find(c => c.isPoints);
      if (dot) dot.material.color.set(0xe07b3a);
    }
    dR.domElement.style.cursor = dHover ? 'pointer' : '';
  }
}

function makeDesignLine(a, b){
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const line = new THREE.LineSegments(geo, dLineMat);
  line.userData.kind = 'line';
  line.userData.dSrc = { kind:'line', a:a.clone(), b:b.clone() };
  const ends = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints([a, b]),
    new THREE.PointsMaterial({ map:pointTex, color:0xffffff, size:9, sizeAttenuation:false, transparent:true, depthTest:false })
  );
  line.add(ends);
  return line;
}

function makeDesignCircle(center, r, u, v){
  const U = u || drawU, V = v || drawV;      /* 不传就沿用当前绘图平面，与旧行为一致 */
  const pairs = [];
  const N = 64;
  const pts = [];
  for (let i = 0; i < N; i++){
    const a = i / N * Math.PI * 2;
    pts.push(new THREE.Vector3().copy(center)
      .addScaledVector(U, Math.cos(a) * r)
      .addScaledVector(V, Math.sin(a) * r));
  }
  for (let i = 0; i < N; i++) pairs.push(pts[i], pts[(i + 1) % N]);
  const ring = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs), dLineMat);
  ring.userData.kind = 'circle';
  ring.userData.dSrc = { kind:'circle', center:center.clone(), r, u:U.clone(), v:V.clone() };
  return ring;
}

function makeDesignPoint(pos){
  const g = new THREE.Group();
  g.userData.kind = 'point';
  g.userData.dSrc = { kind:'point', pos:pos.clone() };
  const dot = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints([pos]),
    new THREE.PointsMaterial({ map:pointTex, color:0xffffff, size:11, sizeAttenuation:false, transparent:true, depthTest:false })
  );
  g.add(dot);
  return g;
}

function onDesignPointerDown(e){
  if (e.button !== 0) return;
  if (!dT || dT.dragging || dT.axis) return;
  if (dDrawTool && snapEnabled) refreshSnapCandidates();
  const snapHit = dDrawTool ? findSnapAtEvent(e) : null;
  if (dDrawTool) setSnapHit(snapHit);
  let pt = snapHit ? snapHit.point.clone() : planePoint(e);

  if (dDrawTool === 'line'){
    if (!pt) return;
    if (!dDrawStart){
      dDrawStart = pt.clone();
      showLinePreview(dDrawStart, pt);
      updateDesignStatus();
    } else {
      const rod = makeDesignLine(dDrawStart, pt);
      dS.add(rod); dObjs.push(rod); pushDesignUndo({ type:'add', obj:rod });
      selectDesignObj(rod); refreshDesignHistory(); refreshSnapCandidates(); cancelDraw();
      updateDesignStatus();
    }
    return;
  }
  if (dDrawTool === 'circle'){
    if (!pt) return;
    if (!dDrawStart){
      dDrawStart = pt.clone();
      showCirclePreview(dDrawStart, 0.01);
      updateDesignStatus();
    } else {
      const r = dDrawStart.distanceTo(pt);
      if (r > 0.02){
        const c = makeDesignCircle(dDrawStart, r);
        dS.add(c); dObjs.push(c); pushDesignUndo({ type:'add', obj:c });
        selectDesignObj(c); refreshDesignHistory(); refreshSnapCandidates();
      }
      cancelDraw();
      updateDesignStatus();
    }
    return;
  }
  if (dDrawTool === 'point'){
    if (snapHit){
      addDesignPointAt(snapHit.point);
    } else {
      const hits = designRay(e).intersectObjects(dObjs, true);
      if (hits.length) addDesignPointAt(hits[0].point);
    }
    return;
  }

  const hits = designRay(e).intersectObjects(dObjs, true);
  if (hits.length){
    let target = hits[0].object;
    while (target.parent && !target.userData.kind && target !== dS) target = target.parent;
    selectDesignObj(target.userData.kind ? target : null);
    if (dSelectMode && target.userData.kind){
      const anc = designAnchorOf(target, hits[0].point);
      if (anc) dConnPicks.push(anc);
    }
  } else selectDesignObj(null);
}

function addDesignPointAt(pos){
  const p = makeDesignPoint(pos);
  dS.add(p); dObjs.push(p); pushDesignUndo({ type:'add', obj:p });
  selectDesignObj(p); refreshDesignHistory(); refreshSnapCandidates();
}

function selectDesignObj(obj){
  if (dSel){
    dSel.material = isDesignLine(dSel) ? dLineMat : dMat;
  }
  dSel = obj || null;
  if (dSel){
    dSel.material = isDesignLine(dSel) ? dLineMatSel : dMatSel;
    if (dT) dT.detach();
  } else if (dT) dT.detach();
  updateDesignStatus();
}

function deleteSelectedDesign(){
  if (!dSel) return;
  const target = dSel;
  const rec = designUndoRecord(target);          /* 先记下重建参数，dispose 之后几何就没了 */
  dSel = null;
  removeDesignObject(target);
  pushDesignUndo({ type:'del', obj:rec.obj, src:rec.src, trs:rec.trs });
  refreshSnapCandidates();
  refreshDesignHistory();
  updateDesignStatus();
}

function finishDesignHistoryEdit(){
  dConnPicks = [];
  refreshSnapCandidates();
  refreshDesignHistory();
  updateDesignStatus();
  markToolButtons();
  syncDesignUndoUI();
}

function undoDesign(){
  if (!dUndo.length) return;
  if (dDrawStart || dDrawPreview) cancelDraw();        /* 撤销打断进行中的绘制 */
  const act = dUndo.pop();
  if (act.type === 'add'){
    const rec = designUndoRecord(act.obj);
    removeDesignObject(act.obj);
    dRedo.push({ type:'add', src:rec.src, trs:rec.trs });
  } else if (act.type === 'del'){
    const o = placeRebuiltDesign(act);
    if (o) dRedo.push({ type:'del', obj:o, src:act.src, trs:designTrsOf(o) });
  } else if (act.type === 'clear'){
    const back = [];
    (act.recs || []).forEach(rec => {
      const o = rebuildDesignObject(rec);
      if (!o) return;
      designRetarget(rec.obj, o);
      dS.add(o);
      back.push(o);
    });
    dObjs = back;                                      /* 不与历史项共享数组 */
    dRedo.push({ type:'clear', recs:back.map(o => designUndoRecord(o)) });
  }
  finishDesignHistoryEdit();
}

function redoDesign(){
  if (!dRedo.length) return;
  if (dDrawStart || dDrawPreview) cancelDraw();
  const act = dRedo.pop();
  if (act.type === 'add'){
    const o = placeRebuiltDesign(act);
    if (o) dUndo.push({ type:'add', obj:o });
  } else if (act.type === 'del'){
    const rec = designUndoRecord(act.obj);
    removeDesignObject(act.obj);
    dUndo.push({ type:'del', obj:rec.obj, src:rec.src, trs:rec.trs });
  } else if (act.type === 'clear'){
    const recs = dObjs.map(o => designUndoRecord(o));
    dObjs.slice().forEach(o => removeDesignObject(o));
    dObjs = [];
    dSel = null;
    dUndo.push({ type:'clear', recs });
  }
  finishDesignHistoryEdit();
}

function clearDesign(){
  if (!dObjs.length && !dDrawTool && !dDrawStart && !dConnPicks.length) return;
  if (dSel) selectDesignObj(null);
  dT.detach();
  cancelDraw();
  dDrawTool = null;
  markToolButtons();
  if (dObjs.length) pushDesignUndo({ type:'clear', recs:dObjs.map(o => designUndoRecord(o)) });
  dObjs.forEach(o => { dS.remove(o); disposeDesignObject(o); });
  dObjs = []; dSel = null; dConnPicks = [];     /* 连线拾取点跟着清，避免连到已删对象 */
  setSnapHit(null);
  refreshSnapCandidates();
  refreshDesignHistory(); updateDesignStatus();
}

function resetDesignContent(){
  if (!dS) return;
  if (dT) dT.detach();
  cancelDraw();
  dDrawTool = null;
  dObjs.forEach(o => { dS.remove(o); disposeDesignObject(o); });
  dObjs = [];
  dSel = null;
  dConnPicks = [];
  dUndo = [];
  dRedo = [];
  syncDesignUndoUI();
  setSnapHit(null);
  refreshSnapCandidates();
  markToolButtons();
  refreshDesignHistory();
  updateDesignStatus();
}

function setDesignMode(m){
  dMode = m;
  markModeButton();
  if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); }
  if (dT){
    dT.setMode(m);
    if (dSel) dT.attach(dSel); else dT.detach();
  }
}

function markModeButton(){
  const box = document.getElementById('designTools');
  if (!box) return;
  Array.prototype.forEach.call(box.querySelectorAll('button[data-mode]'), b => {
    b.classList.toggle('on', b.dataset.mode === dMode);
  });
}
function markToolButtons(){
  const box = document.getElementById('designTools');
  if (!box) return;
  Array.prototype.forEach.call(box.querySelectorAll('button[data-tool]'), b => {
    b.classList.toggle('on', b.dataset.tool === dDrawTool);
  });
  const q = document.getElementById('designQuit');
  if (q) q.classList.toggle('is-on', !!dDrawTool);
}

function designHistoryLabel(o){
  const i = dObjs.indexOf(o);
  const kind = o.userData.kind === 'point' ? '点' : o.userData.kind === 'circle' ? '圆' : '线段';
  return (i >= 0 ? (i + 1) + '. ' : '') + kind;
}
function designAnchorOf(o, hitPt){
  if (!o) return null;
  if (o.userData.kind === 'point' || o.userData.kind === 'circle'){
    return new THREE.Vector3(0,0,0).applyMatrix4(o.matrixWorld);
  }
  if (o.userData.kind === 'line'){
    const pos = o.geometry.attributes.position;
    const e0 = new THREE.Vector3().fromBufferAttribute(pos, 0).applyMatrix4(o.matrixWorld);
    const e1 = new THREE.Vector3().fromBufferAttribute(pos, 1).applyMatrix4(o.matrixWorld);
    if (hitPt) return hitPt.distanceTo(e0) < hitPt.distanceTo(e1) ? e0 : e1;
    return e0;
  }
  return null;
}
function connectSelected(){
  if (dConnPicks.length < 2){
    alert('请在「选择与连线」中先后点选两个端点/点，再点“连接两端点”。');
    return;
  }
  const a = dConnPicks[dConnPicks.length - 2], b = dConnPicks[dConnPicks.length - 1];
  const l = makeDesignLine(a, b);
  dS.add(l); dObjs.push(l); pushDesignUndo({ type:'add', obj:l });
  selectDesignObj(l); refreshDesignHistory(); refreshSnapCandidates();
  dConnPicks = [];
}

function refreshDesignHistory(){
  const hist = document.getElementById('designHistory');
  if (!hist) return;
  hist.innerHTML = '';
  dObjs.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = designHistoryLabel(o);
    b.style.textAlign = 'left';
    b.addEventListener('click', () => selectDesignObj(o));
    hist.appendChild(b);
  });
}
function updateDesignStatus(){
  if (!dWrapEl) return;
  const badge = dWrapEl.querySelector('.design-badge');
  if (!badge) return;
  const def = DRAW_PLANES[drawPlaneKey];
  const pname = auxActive ? '活动面' : (def ? def.name : '水平面');
  let s = '三维空间 · ' + pname + ' · 物体 ' + dObjs.length;
  if (dDrawTool === 'line') s += dDrawStart ? ' · 线段：点终点' : ' · 线段：点起点';
  else if (dDrawTool === 'circle') s += dDrawStart ? ' · 圆：点半径' : ' · 圆：点圆心';
  else if (dDrawTool === 'point') s += ' · 点：点在线/圆/点附近';
  if (auxActive && viewLocked) s += ' · 视角已固定';
  if (snapEnabled) s += ' · 自动捕捉' + (dSnapLabel ? '〔' + dSnapLabel + '〕' : '');
  if (dSel) s += ' · 已选 ' + designHistoryLabel(dSel);
  badge.textContent = s;
}
function resizeDesign(){
  if (!dR || !dWrapEl) return;
  const w = dWrapEl.clientWidth;
  const h = dWrapEl.clientHeight;
  if (w > 0 && h > 0){
    dR.setSize(w, h, false);
    dC.aspect = w / h;
    dC.updateProjectionMatrix();
  }
}
function renderDesign(){
  if (!dR) return;
  if (dO) dO.update();
  updateSnapCrossVisual();
  dR.render(dS, dC);
}

function seedDesignFromSketch(){
  if (!dS || dObjs.length) return;
  if (!sketchSegments.length && !sketchPoints.length) return;
  const toWorld = p => {
    const v = new THREE.Vector3(p[0], p[1], p[2]);
    if (solidGroup){
      solidGroup.updateMatrixWorld(true);
      solidGroup.localToWorld(v);
    }
    return v;
  };
  for (let i = 0; i + 5 < sketchSegments.length; i += 6){
    const a = toWorld([sketchSegments[i], sketchSegments[i+1], sketchSegments[i+2]]);
    const b = toWorld([sketchSegments[i+3], sketchSegments[i+4], sketchSegments[i+5]]);
    const l = makeDesignLine(a, b);
    dS.add(l); dObjs.push(l);
  }
  for (let i = 0; i + 2 < sketchPoints.length; i += 3){
    const p = toWorld([sketchPoints[i], sketchPoints[i+1], sketchPoints[i+2]]);
    const pt = makeDesignPoint(p);
    dS.add(pt); dObjs.push(pt);
  }
  refreshSnapCandidates();
  refreshDesignHistory();
}

function openDesign(){
  if (sheetOpen) closeSheet();
  if (placementActive) stopPlacement();
  if (colorMode || colorPanelOpen) exitColorMode();
  if (!dOverlay) dOverlay = buildDesignUI();
  dOverlay.classList.add('on');
  setDesignOpen(true);
  initDesignEngine();
  seedDesignFromSketch();
  refreshSnapCandidates();
  if (dMode) dT.setMode(dMode);
  if (dPlaneActive) updateDrawPlaneVisual();
  applyViewLock();
  requestAnimationFrame(() => { resizeDesign(); renderDesign(); });
  setTimeout(() => { resizeDesign(); renderDesign(); }, 60);
  designOpenBtn.setAttribute('aria-expanded', 'true');
  const close = dOverlay.querySelector('#designClose');
  if (close) close.focus({ preventScroll:true });
}
function closeDesign(){
  if (!dOverlay) return;
  cancelDraw();
  setSnapHit(null);
  dOverlay.classList.remove('on');
  setDesignOpen(false);
  if (dT) dT.detach();
  designOpenBtn.setAttribute('aria-expanded', 'false');
  designOpenBtn.focus({ preventScroll: true });
}

function applyDesign(){
  if (!dObjs.length){
    alert('还没有画出任何图形。先用“线段 / 圆 / 点”画图，再点“完成并应用”。');
    return;
  }
  const worldSegs = [], worldPts = [];
  dObjs.forEach(o => {
    o.updateMatrixWorld(true);
    if (o.userData.kind === 'point'){
      worldPts.push(new THREE.Vector3(0,0,0).applyMatrix4(o.matrixWorld));
      return;
    }
    const pos = o.geometry.attributes.position;
    for (let i = 0; i + 1 < pos.count; i += 2){
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(o.matrixWorld);
      worldSegs.push(a, b);
    }
  });

  if (solidGroup){
    solidGroup.updateMatrixWorld(true);
    worldSegs.forEach(v => solidGroup.worldToLocal(v));
    worldPts.forEach(v => solidGroup.worldToLocal(v));
  }
  const finite = v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  sketchSegments = [];
  for (let i = 0; i + 1 < worldSegs.length; i += 2){      /* 成对写入，严格保持 6 步长 */
    const a = worldSegs[i], b = worldSegs[i + 1];
    if (!finite(a) || !finite(b)) continue;
    sketchSegments.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  sketchPoints = [];
  worldPts.forEach(v => { if (finite(v)) sketchPoints.push(v.x, v.y, v.z); });   /* 3 步长 */

  buildShape(currentShape, { keepView:true, keepTransform:true });
  pushHistory();
  closeDesign();
  updatePaletteActive();
  syncPlacementUI();
}

designOpenBtn.addEventListener('click', openDesign);
window.addEventListener('resize', () => { if (dOpen){ resizeDesign(); renderDesign(); } });
/* ========== 设计窗 W / E / R / Delete / Escape 已并入统一键盘分发（DV_KEYMAP order 10） ========== */

/* ========== 视图操作 ========== */
function findView(key){ return VIEWS.find(v => v.key === key); }

function setView(key){
  if (fixedMode) return;
  const v = findView(key);
  if (!v) return;
  if (is2D) leave2D();
  /* 视向和投影方式是两件事。正等轴测下点标准视向只换方向：
     退回透视，或把 orthoStyle 打回斜二测（剪切会打开），都是替用户改状态。 */
  if (orthoStyle !== 'axonometric') resetOrthoStyle();
  const dir = new THREE.Vector3(v.dir[0], v.dir[1], v.dir[2]).normalize();
  camera.up.set(v.up[0], v.up[1], v.up[2]);
  camera.position.copy(dir.multiplyScalar(fitDistance()));
  camera.lookAt(0, 0, 0);
  controls.target.set(0, 0, 0);
  controls.update();
  if (projectionMode === 'oblique') camera.updateProjectionMatrix();
  /* 从二维/透视态回来时重新断言网格与坐标轴的遮挡关系，否则地面网格会透过实体 */
  applyDashedState();
  renderLive();
  updateReadout();
}

function setIso(){
  if (fixedMode) return;
  if (is2D) leave2D();
  resetOrthoStyle();
  applyDashedState();
  camera.up.set(0, 1, 0);
  const iso = new THREE.Vector3(1, 0.85, 1.35).normalize();
  camera.position.copy(iso.multiplyScalar(fitDistance()));
  camera.lookAt(0, 0, 0);
  controls.target.set(0, 0, 0);
  controls.update();
  renderLive();
  updateReadout();
}

/* ========== 正等轴测 ========== */


/* 离开等轴测：正交投影回到斜二测的剪切模式 */
function resetOrthoStyle(){
  orthoStyle = 'oblique';
}

function setIsometric(){
  if (fixedMode) return;
  if (is2D) leave2D();

  /* 正等轴测 = 平行投影 + (1,1,1) 视向。
     直接借用斜二测那台正交相机，只把 45° 剪切关掉：orthoStyle 一改，
     updateProjectionMatrix 里就跳过 applyObliqueShear，视锥仍由 getFitRadius 定。 */
  /* 顺序是硬约束，别整理成“先设 orthoStyle 再切相机”：
     1) setProjectionMode('oblique') 内部第一步就是 resetOrthoStyle()，会把 orthoStyle 打回 'oblique'，
        所以必须先切相机、后改 orthoStyle；
     2) 切相机那次 updateProjectionMatrix 是在“带剪切”的 orthoStyle 下算的，
        下面必须再自己重建一次（第 3848 行），否则矩阵还留着 45° 斜边；
     3) 末尾 syncProjectionUI() 要在 orthoStyle = 'axonometric' 之后跑，三态高亮才认得正等轴测 */
  setProjectionMode('oblique', false);
  orthoStyle = 'axonometric';

  obliqueCamera.up.set(0, 1, 0);
  const dir = new THREE.Vector3(1, 1, 1).normalize();
  obliqueCamera.position.copy(dir.multiplyScalar(Math.max(getFitRadius() * 4, 6)));
  obliqueCamera.lookAt(0, 0, 0);
  obliqueControls.target.set(0, 0, 0);
  obliqueCamera.updateProjectionMatrix();     /* 重建矩阵：这次不加剪切 */
  obliqueControls.update();

  applyDashedState();
  renderLive();
  updateReadout();
  syncProjectionUI();
  requestFrame();     /* 投影矩阵变了，签名对比不一定捕捉得到，显式唤醒 */
}

function detectViewKey(){
  const p = camera.position.clone().normalize();
  let best = null, bestDot = -2;
  VIEWS.forEach(v => {
    const d = new THREE.Vector3(v.dir[0], v.dir[1], v.dir[2]).normalize();
    const dot = d.dot(p);
    if (dot > bestDot){ bestDot = dot; best = v; }
  });
  return bestDot > 0.985 ? best.key : null;
}

/* ========== 小窗格渲染 ========== */
function renderPlate(p){
  if (!p.renderer) return;
  const w = p.canvasWrap.clientWidth;
  const h = p.canvasWrap.clientHeight;
  if (w <= 0 || h <= 0) return;

  /* 尺寸/像素比没变就不要重设：setSize 会重写 canvas.width/height 并清空绘制缓冲，
     拖动时每帧重设会造成小窗闪烁与多余缓冲重建；顺带让 DPR 变化能被跟上 */
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (p.cssW !== w || p.cssH !== h || p.dpr !== dpr){
    p.cssW = w;
    p.cssH = h;
    p.dpr = dpr;
    p.renderer.setPixelRatio(dpr);
    p.renderer.setSize(w, h, false);
  }

  let posDir, up;
  if (p.type === 'fixed'){
    posDir = new THREE.Vector3(p.dir[0], p.dir[1], p.dir[2]).normalize();
    up = new THREE.Vector3(p.up[0], p.up[1], p.up[2]);
  } else {
    posDir = camera.position.clone().sub(controls.target).normalize();
    up = new THREE.Vector3(0, 1, 0);
    if (Math.abs(posDir.dot(new THREE.Vector3(0, 1, 0))) > 0.985){
      up.set(0, 0, posDir.y > 0 ? -1 : 1);
    }
  }

  const fitR = getFitRadius();
  const D = fitR * 4 + 6;
  const aspect = w / h;
  const half = fitR * (p.type === 'live' && projectionMode === 'oblique' ? 1.45 : 1.14);
  const hV = aspect >= 1 ? half : half / aspect;

  p.cam.up.copy(up);
  p.cam.position.copy(posDir).multiplyScalar(D);
  p.cam.lookAt(0, 0, 0);
  p.cam.left   = -hV * aspect;
  p.cam.right  =  hV * aspect;
  p.cam.top    =  hV;
  p.cam.bottom = -hV;
  p.cam.near = 0.1;
  p.cam.far  = D * 3;
  p.cam.updateProjectionMatrix();
  if (p.type === 'live' && projectionMode === 'oblique') applyObliqueShear(p.cam, D);

  p.renderer.render(pScene, p.cam);
}

/* 小窗只在需要时出图：这两个函数现在只打脏标记并唤醒，
   真正渲染统一交给 loop 里的 paintPlates()——一帧最多一次，
   不会再出现“拖动时四个窗各画一遍、主视口再画一遍” */
function renderPlates(){
  platesAllDirty = true;
  requestFrame();
}

function renderLive(){
  liveDirty = true;
  requestFrame();
}

/* ========== 读数与高亮 ========== */
function updateReadout(){
  if (is2D && view2D){
    const v = findView(view2D);
    currentTag = '二维 · ' + (v ? v.name : '标准视图');
    viewTag.textContent = currentTag;

    const live = PLATES.find(p => p.id === 'live');
    if (live && live.label) live.label.textContent = '返回三维 · 自由视角';

    vecTxt.textContent = '正交 · 二维标准视图';
    projFoot.textContent = '正交 · 二维视图';
    Array.prototype.forEach.call(stdBtnsEl.children, btn => {
      btn.classList.toggle('on', false);
    });
    return;
  }

  const key = detectViewKey();
  const dirName = key ? findView(key).name : '自由视角';
  const projName = projectionMode === 'oblique'
    ? (orthoStyle === 'axonometric' ? '正等轴测' : '斜二测')
    : '透视';
  currentTag = projName + ' · ' + dirName;
  viewTag.textContent = currentTag;
  projFoot.textContent = projectionMode === 'oblique'
    ? (orthoStyle === 'axonometric' ? '正等轴测 · 平行投影' : '斜二测 · 无灭点')
    : '灭点透视 · 有灭点';

  const live = PLATES.find(p => p.id === 'live');
  if (live && live.label) live.label.textContent = '当前方向 · ' + dirName;

  const viewDir = new THREE.Vector3().copy(controls.target).sub(camera.position).normalize();
  const f = n => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2);
  vecTxt.textContent = '视向 ' + f(viewDir.x) + ' ' + f(viewDir.y) + ' ' + f(viewDir.z);

  Array.prototype.forEach.call(stdBtnsEl.children, btn => {
    btn.classList.toggle('on', btn.dataset.key === key);
  });
}

/* 拖动即刷新“当前视向”小窗 */
function bindOrbitReadout(ctrl){
  ctrl.addEventListener('change', () => {
    if (controls !== ctrl) return;
    renderLive();
    updateReadout();
  });
}
bindOrbitReadout(perspectiveControls);
bindOrbitReadout(obliqueControls);

/* ========== 尺寸自适应 ========== */
function resize(){
  invalidateViewportBox();      /* 先作废缓存，后面所有取景都读新几何 */
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  /* 跨屏拖窗/浏览器缩放都会改 devicePixelRatio：只在构造时取一次像素比，
     之后一直按旧倍率出图，高分屏上就发虚 */
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
    /* 宽高比只由 viewportBox 一处算：两台相机的 updateProjectionMatrix 包装会自己取，
       这里再写一次 aspect 就会出现两个真相 */
    perspectiveCamera.updateProjectionMatrix();
    obliqueCamera.updateProjectionMatrix();
    if (is2D) fit2DCamera();
  }
  renderPlates();
  if (gizmoVisible) updateGizmoPosition();
  if (sheetOpen) renderSheet();
}

let resizeTimer = null;
function scheduleResize(){
  if (resizeTimer) cancelAnimationFrame(resizeTimer);
  resizeTimer = requestAnimationFrame(resize);
}
window.addEventListener('resize', scheduleResize);
if (window.ResizeObserver){
  new ResizeObserver(scheduleResize).observe(wrap3d);
  PLATES.forEach(p => new ResizeObserver(scheduleResize).observe(p.canvasWrap));
}

/* ========== 渲染循环：脏标记驱动，静止即停 ========== */
/* 三层唤醒取并集：
   ① 输入网（本段末尾统一挂的捕获监听）——用户碰了什么就排一帧；
   ② 显式 requestFrame()/renderLive()/renderPlates()——材质、可见性、清屏色、
      尺寸比例这些矩阵看不出来的状态；
   ③ 循环里的矩阵签名比对——相机/投影/物体世界矩阵动过就画。
   多醒几次只多一次比对；漏醒就是画面不动，所以宁可多醒。 */
var running = true;                 /* 标签页可见 */
var rafId = 0;                      /* 已排队的 rAF；0 = 没排 */
var frameDirty = true;              /* 这一帧必须重绘主视口 */
var platesAllDirty = true;          /* 四个小窗全部要重绘 */
var liveDirty = true;               /* 只要重绘“当前视向”小窗 */
var idleDeadline = 0;               /* 超过此刻仍无新输入就彻底停掉 rAF */
var IDLE_STOP_MS = 2000;            /* 静止 2 秒后连 rAF 都不排 */
var _sig = null;                    /* 相机/投影/物体矩阵快照，80 个数 */
var _sigReady = false;
var SIG_CAM = 0, SIG_CAM_PROJ = 16, SIG_OBJ = 32, SIG_CAM2 = 48, SIG_CAM2_PROJ = 64, SIG_LEN = 80;

/* 小窗统一在这里出图：一帧最多画一次，不会被各个事件各画一遍 */
function paintPlates(){
  const all = platesAllDirty;
  platesAllDirty = false;
  liveDirty = false;
  PLATES.forEach(p => {
    if (all || p.type === 'live') renderPlate(p);
  });
}

function sigWrite(m, off){
  /* 必须用 Float64Array：matrix.elements 是 double，存进 Float32Array 会被截断，
     0.30000001192092896 !== 0.3 永远成立，签名就变成“每帧都变了” */
  if (!_sig) _sig = new Float64Array(SIG_LEN);
  const e = m.elements;
  let diff = false;
  for (let i = 0; i < 16; i++){
    if (_sig[off + i] !== e[i]){ _sig[off + i] = e[i]; diff = true; }
  }
  return diff;
}

/* 画面依赖的矩阵动过没有。对比前先刷矩阵，比的就是“这一帧要画的东西” */
function viewSignalChanged(){
  if (!camera) return false;
  let diff = false;
  camera.updateMatrixWorld();
  if (sigWrite(camera.matrixWorld, SIG_CAM)) diff = true;
  if (sigWrite(camera.projectionMatrix, SIG_CAM_PROJ)) diff = true;
  if (solidGroup){
    solidGroup.updateMatrixWorld();
    if (sigWrite(solidGroup.matrixWorld, SIG_OBJ)) diff = true;
  }
  if (is2D && camera2D){
    camera2D.updateMatrixWorld();
    if (sigWrite(camera2D.matrixWorld, SIG_CAM2)) diff = true;
    if (sigWrite(camera2D.projectionMatrix, SIG_CAM2_PROJ)) diff = true;
  }
  if (!_sigReady){ _sigReady = true; diff = true; }
  return diff;
}

/* 硬唤醒：确定要重绘（状态变了，但可能不体现在矩阵上） */
function requestFrame(){
  frameDirty = true;
  syncModeBadge();
  if (!running) return;             /* 隐藏页只记脏，切回来由 visibilitychange 重排 */
  idleDeadline = performance.now() + IDLE_STOP_MS;
  if (!rafId) rafId = requestAnimationFrame(loop);
}

/* 当前模式提示：只在真的进了特殊状态时出现，文字不变就不碰 DOM。
   用 var + 惰性取元素，避免在模块初始化早期调用时踩 TDZ。 */
var modeBadgeEl = null;
var modeBadgeText = '';

function syncModeBadge(){
  if (!modeBadgeEl) modeBadgeEl = document.getElementById('modeBadge');
  if (!modeBadgeEl) return;
  const parts = [];
  if (is2D && view2D){
    const v = findView(view2D);
    parts.push('二维 · ' + (v ? v.name : view2D));
  }
  if (fixedMode) parts.push('相机已固定（再按「固定」解锁）');
  if (orthoStyle === 'axonometric') parts.push('正等轴测 · 平行投影');
  if (placementActive) parts.push('放置中：点画布落位，Esc 结束');
  if (colorMode) parts.push('涂色中：点表面着色，U 退出');
  if (xrayOn) parts.push('透视看内部');

  const text = parts.join(' · ');
  if (text === modeBadgeText) return;
  modeBadgeText = text;
  modeBadgeEl.textContent = text;
  modeBadgeEl.hidden = !text;
}

/* 软唤醒：不确定要不要画，排一帧让循环自己比签名（鼠标滑过就是这种） */
function wakeFrame(){
  if (!running) return;
  idleDeadline = performance.now() + IDLE_STOP_MS;
  if (!rafId) rafId = requestAnimationFrame(loop);
}

function loop(){
  /* 自愈：万一出现第二条 rAF 链（手动调 loop、重复排队），
     让当前这条把别的那条撤掉，永远只留一条 */
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  if (!running) return;             /* 隐藏页：不排下一帧，等 visibilitychange 重启 */

  /* ① 阻尼/惯性：update() 返回 true 就是“相机还在动”，直接当继续跑的信号 */
  let moving = false;
  if (is2D) moving = controls2D.update() === true;
  else if (!fixedMode) moving = controls.update() === true;

  /* ② 矩阵兜底：绕过唤醒网直接改 position/quaternion/投影矩阵的路径在这里被抓 */
  const moved = viewSignalChanged();

  /* ③ xray 淡入淡出链自己在跑，主循环得陪着画，否则过渡期间画面冻住 */
  const xrayBusy = !!xrayFadeRAF;

  const mainNeed = frameDirty || moving || moved || xrayBusy;
  const designNeed = dOpen;
  frameDirty = false;

  if (mainNeed){
    drawMainDimensions();           /* 自带签名去重，静止不会重建那一堆 SVG 节点 */
    renderer.render(scene, is2D ? camera2D : camera);
    if (moving || moved) liveDirty = true;   /* “当前视向”小窗跟着主相机走 */
  }
  if (designNeed) renderDesign();

  if (platesAllDirty || liveDirty) paintPlates();

  /* 有持续帧就接着排；静止满 2 秒彻底停，下一次 requestFrame/wakeFrame 再起 */
  if (moving || xrayBusy || designNeed || performance.now() < idleDeadline){
    if (!rafId) rafId = requestAnimationFrame(loop);
  }
}

/* ========== 唤醒网 ========== */
/* 捕获阶段挂在 window：不管事件最后被谁 stopPropagation，我们先排一帧。
   pointermove 只做软唤醒（否则鼠标一动就强行重绘整个场景），
   其余交互都会真改状态，直接硬唤醒。passive 保证不影响 OrbitControls 自己的 preventDefault */
(function bindWakeNet(){
  const hard = ['pointerdown', 'pointerup', 'pointercancel', 'click', 'wheel',
                'keydown', 'input', 'change', 'resize', 'drop', 'paste'];
  const soft = ['pointermove', 'touchmove', 'scroll'];
  hard.forEach(name => window.addEventListener(name, requestFrame, { capture:true, passive:true }));
  soft.forEach(name => window.addEventListener(name, wakeFrame, { capture:true, passive:true }));
})();

document.addEventListener('visibilitychange', () => {
  if (document.hidden){
    running = false;
    if (rafId){ cancelAnimationFrame(rafId); rafId = 0; }
    return;
  }
  running = true;
  requestFrame();                   /* 切回来先补一帧，再把链接上 */
});
/* 不在解析阶段自启动：等 buildShape + resize 之后再起循环，首帧比例就是对的 */

/* ========== 标准视图按钮 ========== */
/* 六个视向的小图标：一个立方体，高亮"你正对着哪个面" */
const VIEW_ICONS = {
  front:  '<rect x="2.6" y="2.6" width="6.8" height="6.8"/><path d="M5.6 1.2 L8.4 2.6 M5.6 1.2 L2.8 2.6" opacity=".55"/>',
  back:   '<rect x="2.6" y="2.6" width="6.8" height="6.8" stroke-dasharray="2 1.5"/>',
  top:    '<path d="M2.6 4.4 L5.5 1.6 L8.4 4.4 L5.5 7.2 Z"/><path d="M2.6 4.4 L2.6 7.4 L5.5 10.2 L8.4 7.4 L8.4 4.4" opacity=".45"/>',
  bottom: '<path d="M2.6 6.6 L5.5 3.8 L8.4 6.6 L5.5 9.4 Z"/><path d="M2.6 6.6 L2.6 3.6 L5.5 .8 L8.4 3.6 L8.4 6.6" opacity=".45"/>',
  left:   '<path d="M2.6 2.4 L5.4 3.8 L5.4 9.2 L2.6 7.8 Z"/><path d="M5.4 3.8 L8.2 2.4 L8.2 7.8 L5.4 9.2" opacity=".45"/>',
  right:  '<path d="M8.4 2.4 L5.6 3.8 L5.6 9.2 L8.4 7.8 Z"/><path d="M5.6 3.8 L2.8 2.4 L2.8 7.8 L5.6 9.2" opacity=".45"/>'
};

VIEWS.forEach(v => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn';
  btn.dataset.key = v.key;
  btn.innerHTML =
    '<svg class="ico" viewBox="0 0 11 11" aria-hidden="true">' + (VIEW_ICONS[v.key] || '') + '</svg>' +
    '<span>' + v.name + '</span><span class="k">' + v.sub + '</span>';
  btn.addEventListener('click', () => { setView(v.key); pushHistory(); });
  stdBtnsEl.appendChild(btn);
});

/* ========== 几何体按钮 ========== */
SHAPE_DEFS.forEach(s => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn' + (s.id === 'box' ? ' on' : '');
  btn.dataset.id = s.id;
  btn.textContent = s.name;
  btn.addEventListener('click', () => {
    if (fixedMode) return;
    if (placementActive) stopPlacement();
    Array.prototype.forEach.call(shapeBtnsEl.children, b => b.classList.toggle('on', b === btn));
    extraItems = [];
    sketchSegments = [];
    sketchPoints = [];
    resetDesignContent();
    buildShape(s.id);
    pushHistory();
  });
  shapeBtnsEl.appendChild(btn);

  const pbtn = document.createElement('button');
  pbtn.type = 'button';
  pbtn.dataset.id = s.id;
  pbtn.textContent = s.name;
  pbtn.addEventListener('click', () => {
    if (placementActive && placingId === s.id){
      stopPlacement();
    } else {
      startPlacement(s.id);
    }
  });
  primGrid.appendChild(pbtn);
});

primReplace.addEventListener('change', () => { placementReplace = primReplace.checked; });
primDoneBtn.addEventListener('click', stopPlacement);
primClearBtn.addEventListener('click', clearComposition);
syncPlacementUI();

/* ========== 导出（导出“当前视向”小窗） ========== */
const exportBtn = document.getElementById('exportBtn');

/* 导出当前主视口所见：与屏幕同一相机、同一缩放（含斜二测/二维），
   二维时把 SVG 尺寸层一起合成进去。主渲染器没有 preserveDrawingBuffer，
   所以必须在同一次任务里先 render 再 toDataURL。 */
function exportPNG(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w <= 0 || h <= 0) return;

  const cam = is2D ? camera2D : camera;
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');

  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#f0f0ea';
  ctx.fillRect(0, 0, out.width, out.height);

  const base = new Image();
  base.onload = () => {
    ctx.drawImage(base, 0, 0, out.width, out.height);

    const finish = () => {
      const a = document.createElement('a');
      a.download = '投影视图_' + currentTag + '.png';
      a.href = out.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    /* 二维视图下把 SVG 尺寸层一起合成进去；不在二维或没有标注就直接交卷 */
    const dims = (is2D && dimensionsOn && dimLayer && dimLayer.childElementCount) ? dimLayer : null;
    if (!dims){ finish(); return; }

    const clone = dims.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', out.width);
    clone.setAttribute('height', out.height);
    const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const dimImg = new Image();
    dimImg.onload = () => {
      const k = out.width / Math.max(1, w);
      ctx.save();
      ctx.scale(k, k);
      ctx.drawImage(dimImg, 0, 0, w, h);
      ctx.restore();
      finish();
    };
    dimImg.onerror = finish;
    dimImg.src = svgUrl;
  };
  base.onerror = () => { /* 极端情况下也不留一个永远不响应的按钮 */ };
  base.src = baseUrl;
}

exportBtn.addEventListener('click', () => {
  exportPNG();
  const old = exportBtn.textContent;
  exportBtn.textContent = '已导出 · ' + currentTag;
  setTimeout(() => { exportBtn.textContent = old; }, 1400);
});

/* ========== 面板收起 / 展开 ========== */
const dock = document.getElementById('dock');
const dockTab = document.getElementById('dockTab');
const dockClose = document.getElementById('dockClose');

function setDock(open){
  dock.classList.toggle('is-closed', !open);
  dockTab.classList.toggle('is-on', !open);
  dock.setAttribute('aria-hidden', open ? 'false' : 'true');
  /* 收起也要重算：inset 从 464 → 0，模型要回到整幅画布中心 */
  invalidateViewportBox();
  requestAnimationFrame(() => { resize(); });
}

dockTab.addEventListener('click', () => { setDock(true); dockClose.focus({ preventScroll:true }); });
dockClose.addEventListener('click', () => { setDock(false); dockTab.focus({ preventScroll:true }); });

function setDockGroup(name){
  if (placementActive && name !== 'build') stopPlacement();
  Array.prototype.forEach.call(dockTabBtns, b => {
    const on = b.dataset.group === name;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  Array.prototype.forEach.call(dockGroups, g => {
    g.hidden = g.dataset.group !== name;
  });
  invalidateViewportBox();      /* ≤899px 时切换分组会改抽屉高度 */
  requestAnimationFrame(() => resize());
}
Array.prototype.forEach.call(dockTabBtns, b => {
  b.addEventListener('click', () => setDockGroup(b.dataset.group));
});
colorOpenBtn.addEventListener('click', () => colorTab.click());
fixedOpenBtn.addEventListener('click', () => fixedBtn.click());
/* ========== Escape 分级关闭已并入统一键盘分发（DV_KEYMAP order 20） ========== */

/* ========== 撤销 / 项目保存 ========== */
const PROJECT_VERSION = 1;
const PROJECT_KEY = 'orthographicLab.project.v1';
const PROJECTION_BOOT_KEY = 'orthographicLab.projectionPrimary.v1';
const HISTORY_MAX = 60;
const IDENTITY_TRANSFORM = { pos:[0,0,0], quat:[0,0,0,1], scale:[1,1,1] };

function syncShapeButtons(){
  Array.prototype.forEach.call(shapeBtnsEl.children, b => {
    b.classList.toggle('on', b.dataset.id === currentShape);
  });
}

function currentModelName(){
  const base = (SHAPE_DEFS.find(s => s.id === currentShape) || {}).name || '—';
  const hasExtra = extraItems.length > 0;
  const hasSketch = sketchSegments.length > 0 || sketchPoints.length > 0;
  if (hasExtra && hasSketch) return '组合体 + 草图';
  if (hasExtra) return '组合体';
  if (hasSketch) return base + ' + 草图';
  return base;
}

function cameraSnapshot(cam, ctrl){
  return {
    pos: cam.position.toArray(),
    quat: cam.quaternion.toArray(),
    up: cam.up.toArray(),
    zoom: cam.zoom,
    target: ctrl.target.toArray()
  };
}

function isVec3(v){ return Array.isArray(v) && v.length === 3 && v.every(n => Number.isFinite(n)); }
function isVec4(v){ return Array.isArray(v) && v.length === 4 && v.every(n => Number.isFinite(n)); }
function isUnitQuat(q){ return isVec4(q) && Math.hypot(q[0], q[1], q[2], q[3]) > 1e-6; }

function applyCameraSnapshot(cam, ctrl, s){
  if (!s) return;
  /* 工程 JSON 可能被手改坏：非有限值一旦进 position/quaternion，矩阵立刻变 NaN，
     画面只剩清屏色，且 resize/取景都恢复不回来 */
  if (isVec3(s.pos) && s.pos.some(n => Math.abs(n) > 1e-9)) cam.position.fromArray(s.pos);
  if (isUnitQuat(s.quat)) cam.quaternion.fromArray(s.quat);
  if (isVec3(s.up) && s.up.some(n => Math.abs(n) > 1e-9)) cam.up.fromArray(s.up);
  if (Number.isFinite(s.zoom) && s.zoom > 0) cam.zoom = s.zoom;
  if (isVec3(s.target)) ctrl.target.fromArray(s.target);
  cam.updateProjectionMatrix();
  ctrl.update();
}

function captureColors(){
  const out = {};
  shapeFaceColors.forEach((arr, id) => {
    out[id] = Array.isArray(arr) ? arr.slice() : [];
  });
  return out;
}

function cloneExtraItems(){
  return extraItems.map(it => ({
    id: it.id,
    pos: Array.isArray(it.pos) ? it.pos.slice() : [0, 0, 0],
    colors: Array.isArray(it.colors) ? it.colors.slice() : []
  }));
}

function captureState(){
  const transform = solidGroup ? {
    pos: solidGroup.position.toArray(),
    quat: solidGroup.quaternion.toArray(),
    scale: solidGroup.scale.toArray()
  } : null;

  return {
    shape: currentShape,
    transform,
    colors: captureColors(),
    extras: cloneExtraItems(),
    sketch: { segments: sketchSegments.slice(), points: sketchPoints.slice() },
    projection: projectionMode,
    orthoStyle: orthoStyle === 'axonometric' ? 'axonometric' : 'oblique',
    is2D: !!is2D,
    view2D: view2D || null,
    cam3: cameraSnapshot(camera, controls),
    cam2: cameraSnapshot(camera2D, controls2D)
  };
}

function captureProjectState(){
  return Object.assign({}, captureState(), {
    version: PROJECT_VERSION,
    xray: { on: xrayOn, dashed: dashedOn, opacity: xrayTransparency },
    dimensions: { on: dimensionsOn, mmPerUnit },
    savedAt: new Date().toISOString()
  });
}

const PROJECT_LIMITS = { extras:128, colorsPerShape:512, sketchCoords:120000 };

function pjNumber(v){
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== ''){
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function pjBound(v, limit){
  const n = pjNumber(v);
  return n !== null && Math.abs(n) <= limit ? n : null;
}

function pjVec(v, len){
  if (!Array.isArray(v) || v.length !== len) return null;
  const out = [];
  for (let i = 0; i < len; i++){
    const n = pjBound(v[i], 1e6);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

function pjCoordArray(v, stride, maxLen){
  if (v == null) return [];
  if (!Array.isArray(v) || v.length % stride !== 0) return null;
  const end = Math.min(v.length, Math.floor(maxLen / stride) * stride);
  const out = [];
  for (let i = 0; i < end; i++){
    const n = pjBound(v[i], 1e6);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

function pjColors(v){
  if (v == null) return [];
  if (!Array.isArray(v)) return null;
  const out = [];
  const end = Math.min(v.length, PROJECT_LIMITS.colorsPerShape);
  for (let i = 0; i < end; i++){
    const s = v[i];
    out.push(typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? s : null);
  }
  return out;
}

function pjCamera(v){
  if (v == null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) return undefined;
  const pos = pjVec(v.pos, 3);
  const quat = pjVec(v.quat, 4);
  const up = pjVec(v.up, 3);
  const target = pjVec(v.target, 3);
  const zoom = pjNumber(v.zoom);
  if (!pos || !quat || !up || !target || zoom === null || zoom <= 0 || zoom > 1000) return undefined;
  if (Math.hypot(up[0], up[1], up[2]) < 1e-6) return undefined;
  const ql = Math.hypot(quat[0], quat[1], quat[2], quat[3]);
  if (!(ql > 1e-6)) return undefined;
  return { pos, quat: quat.map(x => x / ql), up, zoom, target };
}

function normalizeProjectData(raw){
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  /* 0/缺省按 v1 迁移；比当前新的版本直接判为不兼容，避免用旧代码猜字段含义 */
  const version = raw.version == null ? 1 : pjNumber(raw.version);
  if (version === null || !Number.isInteger(version) || version < 0 || version > PROJECT_VERSION) return null;
  if (!SHAPE_DEFS.some(s => s.id === raw.shape)) return null;

  let transform = null;
  if (raw.transform != null){
    if (typeof raw.transform !== 'object' || Array.isArray(raw.transform)) return null;
    const pos = pjVec(raw.transform.pos, 3);
    const quat = pjVec(raw.transform.quat, 4);
    const scale = pjVec(raw.transform.scale, 3);
    if (!pos || !quat || !scale) return null;
    const ql = Math.hypot(quat[0], quat[1], quat[2], quat[3]);
    if (!(ql > 1e-6)) return null;
    transform = {
      pos,
      quat: quat.map(x => x / ql),
      scale: scale.map(x => Math.abs(x) < 1e-3 ? (x < 0 ? -0.001 : 0.001) : x)
    };
  }

  let colors = {};
  if (raw.colors != null){
    if (typeof raw.colors !== 'object' || Array.isArray(raw.colors)) return null;
    const out = {};
    Object.keys(raw.colors).forEach(id => {
      if (!SHAPE_DEFS.some(s => s.id === id)) return;
      const list = pjColors(raw.colors[id]);
      if (list) out[id] = list;
    });
    colors = out;
  }

  const extras = [];
  if (raw.extras != null){
    if (!Array.isArray(raw.extras)) return null;
    const end = Math.min(raw.extras.length, PROJECT_LIMITS.extras);
    for (let i = 0; i < end; i++){
      const it = raw.extras[i];
      if (!it || typeof it !== 'object') continue;
      const id = SHAPE_DEFS.some(s => s.id === it.id) ? it.id : 'box';
      let pos = [0, 0, 0];
      if (it.pos != null){
        const p = pjVec(it.pos, 3);
        if (!p) return null;
        pos = p;
      }
      const itemColors = pjColors(it.colors);
      if (!itemColors) return null;
      extras.push({ id, pos, colors: itemColors });
    }
  }

  if (raw.sketch != null && (typeof raw.sketch !== 'object' || Array.isArray(raw.sketch))) return null;
  const sk = raw.sketch || {};
  const segments = pjCoordArray(sk.segments, 6, PROJECT_LIMITS.sketchCoords);
  const points = pjCoordArray(sk.points, 3, PROJECT_LIMITS.sketchCoords);
  if (!segments || !points) return null;

  const cam3 = pjCamera(raw.cam3);
  const cam2 = pjCamera(raw.cam2);
  if (cam3 === undefined || cam2 === undefined) return null;

  const wants2D = raw.is2D === true || raw.is2D === 1;
  const view2D = wants2D && findView(raw.view2D) ? raw.view2D : null;

  const xIn = (raw.xray && typeof raw.xray === 'object' && !Array.isArray(raw.xray)) ? raw.xray : {};
  const dIn = (raw.dimensions && typeof raw.dimensions === 'object' && !Array.isArray(raw.dimensions)) ? raw.dimensions : {};
  const opacity = pjNumber(xIn.opacity);
  const mm = pjNumber(dIn.mmPerUnit);
  const dimOn = dIn.on == null ? true : (dIn.on === true || dIn.on === 1 || dIn.on === '1');

  return {
    version: PROJECT_VERSION,
    shape: raw.shape,
    transform,
    colors,
    extras,
    sketch: { segments, points },
    projection: raw.projection === 'oblique' ? 'oblique' : 'perspective',
    /* 旧档没有这个字段：按当时的行为当成斜二测（正等轴测不会被猜出来） */
    orthoStyle: raw.orthoStyle === 'axonometric' ? 'axonometric' : 'oblique',
    is2D: !!view2D,
    view2D,
    cam3,
    cam2,
    xray: {
      on: xIn.on === true,
      dashed: xIn.dashed === true,
      opacity: opacity === null ? 85 : Math.max(40, Math.min(95, opacity))
    },
    dimensions: {
      on: dimOn,
      mmPerUnit: mm === null ? 100 : Math.max(0.01, Math.min(100000, mm))
    },
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : ''
  };
}

function validateProjectData(data){
  const normalized = normalizeProjectData(data);
  if (!normalized) return false;
  Object.keys(data).forEach(k => {
    if (!Object.prototype.hasOwnProperty.call(normalized, k)) delete data[k];
  });
  Object.assign(data, normalized);
  return true;
}

function applyTransformSnapshot(t){
  if (!solidGroup) return;
  const v = t || IDENTITY_TRANSFORM;
  const fin3 = a => Array.isArray(a) && a.length === 3 && a.every(n => Number.isFinite(n));
  const quatOk = Array.isArray(v.quat) && v.quat.length === 4 &&
                 v.quat.every(n => Number.isFinite(n)) &&
                 Math.hypot(v.quat[0], v.quat[1], v.quat[2], v.quat[3]) > 1e-6;
  const scaleOk = fin3(v.scale) && v.scale.every(n => Math.abs(n) > 1e-6);
  solidGroup.position.fromArray(fin3(v.pos) ? v.pos : IDENTITY_TRANSFORM.pos);
  solidGroup.quaternion.fromArray(quatOk ? v.quat : IDENTITY_TRANSFORM.quat);
  /* 缩放 0 会让 worldToLocal 除零、包围球算成 NaN，之后的取景/标注全线崩 */
  solidGroup.scale.fromArray(scaleOk ? v.scale : IDENTITY_TRANSFORM.scale);
  solidGroup.updateMatrixWorld(true);
  invalidateFitRadius();
  syncProjections();
}

function viewModeSignature(state){
  const want2D = !!(state && state.is2D && findView(state.view2D));
  return {
    projection: state && state.projection === 'oblique' ? 'oblique' : 'perspective',
    orthoStyle: state && state.orthoStyle === 'axonometric' ? 'axonometric' : 'oblique',
    is2D: want2D,
    view2D: want2D ? state.view2D : null
  };
}

function sameViewMode(state){
  const a = viewModeSignature(state);
  const b = viewModeSignature({
    projection: projectionMode,
    orthoStyle: orthoStyle,
    is2D: is2D,
    view2D: view2D
  });
  return a.projection === b.projection && a.orthoStyle === b.orthoStyle
    && a.is2D === b.is2D && a.view2D === b.view2D;
}

/* setProjectionMode 会把正等轴测打回斜二测。快照里若是轴测，切完相机后再补回去。 */
function applySavedOrthoStyle(state){
  if (!state || state.orthoStyle !== 'axonometric' || projectionMode !== 'oblique') return;
  orthoStyle = 'axonometric';
  obliqueCamera.updateProjectionMatrix();
  syncProjectionUI();
}

function restoreState(state, opts){
  if (!state || !SHAPE_DEFS.some(s => s.id === state.shape)) return false;
  const keepCamera = !!(opts && opts.keepCamera);
  const viewSame = keepCamera && sameViewMode(state);
  /* buildShape 在二维里会把 camera2D 的缩放打回 1。视角模式没变就先记下，重建后再放回。 */
  const held2D = (keepCamera && is2D) ? cameraSnapshot(camera2D, controls2D) : null;
  const wasRestoring = isRestoring;
  isRestoring = true;
  try {
    if (fixedMode) setFixedMode(false);
    if (!viewSame && is2D) leave2D();

    if (!viewSame) setProjectionMode(state.projection === 'oblique' ? 'oblique' : 'perspective', false);

    shapeFaceColors.clear();
    const colors = state.colors || {};
    Object.keys(colors).forEach(id => {
      /* 只收真实形状键：导入文件里的任意键不再堆进 Map */
      if (!SHAPE_DEFS.some(s => s.id === id)) return;
      if (Array.isArray(colors[id])) shapeFaceColors.set(id, colors[id].slice());
    });

    extraItems = Array.isArray(state.extras) ? state.extras.map(it => ({
      id: it && SHAPE_DEFS.some(s => s.id === it.id) ? it.id : 'box',
      pos: it && Array.isArray(it.pos) && it.pos.length === 3 ? it.pos.slice() : [0,0,0],
      colors: it && Array.isArray(it.colors) ? it.colors.slice() : []
    })) : [];
    const sketch = state.sketch || {};
    sketchSegments = Array.isArray(sketch.segments) ? sketch.segments.slice() : [];
    sketchPoints = Array.isArray(sketch.points) ? sketch.points.slice() : [];

    /* dObjs 是独立设计工作区，不属于几何快照：撤销/重做保留现场；
       导入流程在 restore 成功后由 importProjectFile 显式 resetDesignContent() */
    buildShape(state.shape, keepCamera ? { keepView: true } : undefined);

    syncShapeButtons();
    applyTransformSnapshot(state.transform || IDENTITY_TRANSFORM);

    if (!keepCamera && state.cam3) applyCameraSnapshot(camera, controls, state.cam3);

    if (!viewSame) applySavedOrthoStyle(state);

    if (!viewSame && state.is2D && findView(state.view2D)){
      enter2D(state.view2D);
      if (!keepCamera && state.cam2) applyCameraSnapshot(camera2D, controls2D, state.cam2);
    } else if (held2D && is2D){
      applyCameraSnapshot(camera2D, controls2D, held2D);
    }

    updateReadout();
    renderLive();
    return true;
  } finally {
    isRestoring = wasRestoring;
  }
}

function restoreDisplay(data){
  const d = data && data.xray;
  if (!d) return;

  if (xrayFadeRAF) cancelAnimationFrame(xrayFadeRAF);
  xrayFadeRAF = 0;
  xrayFadeToken++;

  xrayOn = !!d.on;
  dashedOn = !!d.dashed && xrayOn;
  setXrayTransparency(Number.isFinite(d.opacity) ? d.opacity : 85);
  syncXrayUI();
  syncDashUI();
  syncXrayRows();
  applyDashedState();

  if (is2D){
    solidMat.transparent = false;
    solidMat.depthWrite = true;
    solidMat.opacity = 1;
  } else {
    solidMat.transparent = xrayOn;
    solidMat.depthWrite = !xrayOn;
    solidMat.opacity = xrayOn ? xrayOpacity : 1;
  }
  solidMat.needsUpdate = true;
}

function restoreProjectState(data){
  const wasRestoring = isRestoring;
  isRestoring = true;
  try {
    restoreState(data);
    restoreDisplay(data);
    applyDashedState();
    if (data.dimensions){
      if (typeof data.dimensions.on === 'boolean') setDimensionsOn(data.dimensions.on, false);
      if (Number.isFinite(data.dimensions.mmPerUnit)) setMmPerUnit(data.dimensions.mmPerUnit, false);
    }
    updateReadout();
  } finally {
    isRestoring = wasRestoring;
  }
}

function setProjectStatus(text, isError){
  projectStatus.textContent = text;
  projectStatus.classList.toggle('is-error', !!isError);
}

const AUTOSAVE_MAX_CHARS = 4 * 1024 * 1024;

function autoSaveProject(){
  if (!projectReady || isRestoring) return;

  let json = '';
  try {
    json = JSON.stringify(captureProjectState());
  } catch (err) {
    setProjectStatus('自动保存失败：状态序列化失败', true);
    return;
  }
  if (json.length > AUTOSAVE_MAX_CHARS){
    setProjectStatus('工程过大（' + (json.length / 1048576).toFixed(1) + ' MB），已跳过自动保存，请导出项目', true);
    return;
  }

  try {
    localStorage.setItem(PROJECT_KEY, json);
    setProjectStatus('已自动保存', false);
  } catch (err) {
    const quota = err && (err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014);
    setProjectStatus(quota ? '自动保存空间不足，请导出项目后清理浏览器数据'
      : '自动保存不可用（浏览器禁止本地存储）', true);
  }
}

function updateHistoryUI(){
  undoBtn.disabled = historyIndex <= 0;
  redoBtn.disabled = historyIndex < 0 || historyIndex >= history.length - 1;
}

const HISTORY_MAX_BYTES = 4 * 1024 * 1024;
const historySignatures = new WeakMap();

function historyByteSize(state){
  const sig = historySignatures.get(state);
  if (typeof sig === 'string') return sig.length;
  try { return JSON.stringify(state).length; } catch (err) { return 0; }
}

function pushHistory(){
  if (!projectReady || isRestoring) return;
  const state = captureState();
  const prev = historyIndex >= 0 ? history[historyIndex] : null;

  /* 只动了相机（转视角、滚轮、点标准视向）：不新开一格。
     相机写回当前条目，刷新后仍能回到这个视角；撤销本身不把视角拽回去。 */
  if (prev && historyEditKey(prev) === historyEditKey(state)){
    prev.cam3 = state.cam3;
    prev.cam2 = state.cam2;
    historySignatures.delete(prev);
    autoSaveProject();
    return;
  }

  let serialized = '';
  try { serialized = JSON.stringify(state); } catch (err) { return; }

  history = history.slice(0, historyIndex + 1);
  history.push(state);
  historySignatures.set(state, serialized);
  if (history.length > HISTORY_MAX) history.shift();

  let total = 0;
  for (let i = 0; i < history.length; i++) total += historyByteSize(history[i]);
  while (history.length > 1 && total > HISTORY_MAX_BYTES){
    const dropped = history.shift();
    total -= historyByteSize(dropped);
  }

  historyIndex = history.length - 1;
  updateHistoryUI();
  autoSaveProject();
}

function undo(){
  if (historyIndex <= 0) return;
  historyIndex--;
  restoreState(history[historyIndex], { keepCamera: true });
  updateHistoryUI();
  autoSaveProject();
  if (sheetOpen) requestAnimationFrame(renderSheet);
}

function redo(){
  if (historyIndex < 0 || historyIndex >= history.length - 1) return;
  historyIndex++;
  restoreState(history[historyIndex], { keepCamera: true });
  updateHistoryUI();
  autoSaveProject();
  if (sheetOpen) requestAnimationFrame(renderSheet);
}

function resetObjectTransform(){
  if (!solidGroup) return;
  solidGroup.position.set(0, 0, 0);
  solidGroup.quaternion.identity();
  solidGroup.scale.set(1, 1, 1);
  solidGroup.updateMatrixWorld(true);
  invalidateFitRadius();
  syncProjections();

  if (is2D && view2D) update2DCamera(view2D);
  if (pivotMode === 'center') pivotLocal.copy(objectCenterLocal);
  if (gizmoVisible) updateGizmoPosition();
  pushHistory();
}

function clearCurrentColors(){
  shapeFaceColors.set(currentShape, []);
  extraItems.forEach(it => { it.colors = []; });
  buildShape(currentShape, { keepView:true, keepTransform:true });
  pushHistory();
}

function exportProject(){
  let data;
  try {
    data = captureProjectState();
    data.app = 'orthographicLab';
    data.version = PROJECT_VERSION;
    data.savedAt = new Date().toISOString();
    data.workspace = {
      designCount: (typeof dObjs !== 'undefined' ? dObjs.length : 0),
      designSaved: false
    };
  } catch (err) {
    setProjectStatus('项目导出失败：状态序列化失败', true);
    return;
  }

  let blob = null;
  try {
    blob = new Blob([JSON.stringify(data, null, 2)], { type:'application/json' });
  } catch (err) {
    setProjectStatus('项目导出失败：JSON 编码失败', true);
    return;
  }

  const url = URL.createObjectURL(blob);
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes());
  const a = document.createElement('a');
  a.href = url;
  a.download = '正投影视图台_项目_' + stamp + '.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  setProjectStatus(data.workspace.designCount > 0
    ? '项目已导出（设计工作区不在 JSON 内）' : '项目已导出', false);
}

const MAX_PROJECT_BYTES = 32 * 1024 * 1024;
let importToken = 0;

function decodeProjectBuffer(buffer){
  const bytes = new Uint8Array(buffer);
  let encoding = 'utf-8';
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) encoding = 'utf-16le';
  else if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) encoding = 'utf-16be';
  let text = new TextDecoder(encoding).decode(bytes);
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  return text;
}

function importProjectFile(file){
  if (!file) return;
  if (file.size > MAX_PROJECT_BYTES){
    setProjectStatus('项目文件过大（上限 32 MB）', true);
    return;
  }

  const token = ++importToken;
  const rollback = captureProjectState();
  setProjectStatus('正在读取项目…', false);

  const reader = new FileReader();
  reader.onload = () => {
    if (token !== importToken) return;

    let data = null;
    try {
      data = JSON.parse(decodeProjectBuffer(reader.result));
    } catch (err) {
      setProjectStatus('项目不是有效 JSON（编码不支持请另存为 UTF-8）', true);
      return;
    }
    if (!validateProjectData(data)){
      setProjectStatus('项目版本或字段不兼容，已停止导入', true);
      return;
    }
    if (!window.confirm('导入项目会覆盖当前工程（含设计工作区），继续吗？')){
      setProjectStatus('已取消导入', false);
      return;
    }

    try {
      restoreProjectState(data);
      resetDesignContent();
      history = [captureState()];
      historyIndex = 0;
      projectReady = true;
      updateHistoryUI();
      autoSaveProject();
      if (sheetOpen) requestAnimationFrame(renderSheet);
      setProjectStatus('项目已导入', false);
    } catch (err) {
      /* 恢复中途失败：回到导入前快照，避免半套工程被下一次 autosave 固化 */
      try {
        restoreProjectState(rollback);
        history = [captureState()];
        historyIndex = 0;
        updateHistoryUI();
      } catch (err2) { /* 回滚也失败时保持现状，至少不写存档 */ }
      setProjectStatus('项目导入失败，已回滚', true);
    }
  };
  reader.onerror = () => { if (token === importToken) setProjectStatus('项目读取失败', true); };
  reader.onabort = () => { if (token === importToken) setProjectStatus('已取消读取', false); };
  reader.readAsArrayBuffer(file);
}

let lastRestoreFailed = false;

function loadAutoSave(){
  let raw = null;
  try {
    raw = localStorage.getItem(PROJECT_KEY);
  } catch (err) {
    setProjectStatus('自动保存不可用', true);
    return false;
  }
  if (!raw) return false;
  try {
    const data = JSON.parse(raw);
    if (!validateProjectData(data)) throw new Error('工程数据校验未通过（version=' + (data && data.version) + '）');
    restoreProjectState(data);
    return true;
  } catch (err) {
    /* 存档存在但读坏了：先原样留一份，再给红字提示；绝不静默覆盖 */
    lastRestoreFailed = true;
    try { localStorage.setItem(PROJECT_KEY + '.broken.' + Date.now(), raw); } catch (e) { /* 备份失败不阻断提示 */ }
    console.warn('[project] 还原失败：', err);
    return false;
  }
}

function initProjectHistory(){
  const restored = loadAutoSave();

  /* 首次进入双投影版本时，默认回到灭点透视的自由视角；之后尊重保存的投影方式 */
  let projectionBooted = false;
  try { projectionBooted = !!localStorage.getItem(PROJECTION_BOOT_KEY); } catch (err) { /* ignore */ }
  /* 已经有存档被恢复时，布局偏好不该再把用户视角推回默认 */
  if (!projectionBooted && !restored){
    setProjectionMode('perspective', false);
    const iso = new THREE.Vector3(1, 0.85, 1.35).normalize();
    perspectiveCamera.up.set(0, 1, 0);
    perspectiveCamera.position.copy(iso.multiplyScalar(fitDistance()));
    perspectiveCamera.lookAt(0, 0, 0);
    perspectiveControls.target.set(0, 0, 0);
    perspectiveControls.update();
    perspectiveCamera.updateProjectionMatrix();
    renderLive();
    updateReadout();
    try { localStorage.setItem(PROJECTION_BOOT_KEY, '1'); } catch (err) { /* ignore */ }
  }

  projectReady = true;
  history = [captureState()];
  historyIndex = 0;
  updateHistoryUI();
  if (!lastRestoreFailed) autoSaveProject();
  setProjectStatus(
    restored ? '已恢复上次工程'
             : (lastRestoreFailed ? '上次工程读取失败，已另存损坏副本' : '自动保存已开启'),
    lastRestoreFailed
  );
  updateReadout();
}

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);
resetObjectBtn.addEventListener('click', resetObjectTransform);
clearColorsBtn.addEventListener('click', clearCurrentColors);
exportProjectBtn.addEventListener('click', exportProject);
importProjectBtn.addEventListener('click', () => projectFile.click());
projectFile.addEventListener('change', () => {
  const file = projectFile.files && projectFile.files[0];
  projectFile.value = '';
  importProjectFile(file);
});

function bindOrbitHistory(ctrl){
  ctrl.addEventListener('end', () => {
    if (controls !== ctrl) return;
    pushHistory();
  });
}
bindOrbitHistory(perspectiveControls);
bindOrbitHistory(obliqueControls);
controls2D.addEventListener('end', () => pushHistory());

/* ========== Ctrl+Z / Ctrl+Y 已并入统一键盘分发（DV_KEYMAP order 40） ========== */

/* ========== 三视图标准图纸 ========== */
let sheetOpen = false;
let sheetRenderer = null;
const sheetCams = {
  front: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200),
  top:   new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200),
  left:  new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
};

function placeSheetLabel(el, rect){
  el.style.left = (rect.x + 4) + 'px';
  el.style.top = (rect.y + 3) + 'px';
}

function ensureSheetRenderer(){
  if (sheetRenderer) return true;
  try {
    sheetRenderer = new THREE.WebGLRenderer({
      canvas: sheetCanvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true
    });
    sheetRenderer.setClearColor(0x000000, 0);
    sheetRenderer.autoClear = false;
    return true;
  } catch (err) {
    sheetRenderer = null;
    return false;
  }
}

function openSheet(){
  if (!solidGroup || sheetOpen) return;
  if (placementActive) stopPlacement();
  if (!ensureSheetRenderer()){
    disposeSheetRenderer();                    /* 半建成也丢掉，不占上下文 */
    sheetOpen = false;
    sheetOverlay.hidden = true;
    stageEl.classList.remove('sheet-active');
    setProjectStatus('打开图纸失败：WebGL 上下文不足', true);
    return;
  }
  sheetOpen = true;
  sheetOverlay.hidden = false;
  stageEl.classList.add('sheet-active');
  requestAnimationFrame(() => {
    if (!sheetOpen) return;                    /* 期间被关掉：不渲染、不抢焦点 */
    let ok = true;
    try { renderSheet(); } catch (err) { ok = false; }
    if (!ok || !sheetRenderer){                /* 渲染失败：不留「可见但空白」的半开态 */
      closeSheet();
      setProjectStatus('打开图纸失败：渲染异常', true);
      return;
    }
    sheetClose.focus({ preventScroll: true });
  });
}

function closeSheet(){
  if (!sheetOpen) return;
  sheetOpen = false;
  sheetOverlay.hidden = true;
  stageEl.classList.remove('sheet-active');
  /* 关掉就把绘图缓冲压到 1×1：2× DPR 的整屏缓冲不再常驻显存；
     下次 openSheet → renderSheet 会重新 setPixelRatio + setSize，画面与关闭前一致 */
  if (sheetRenderer){
    try {
      sheetRenderer.setPixelRatio(1);
      sheetRenderer.setSize(1, 1, false);      /* false：不动 canvas 的 CSS 尺寸 */
    } catch (err) { /* 上下文已丢：忽略 */ }
  }
  sheetBtn.focus({ preventScroll: true });
}

function disposeSheetRenderer(){
  if (!sheetRenderer) return;
  sheetRenderer.dispose();
  if (sheetRenderer.forceContextLoss) sheetRenderer.forceContextLoss();
  sheetRenderer = null;
}
window.addEventListener('pagehide', e => { if (!e.persisted) disposeSheetRenderer(); });

function renderSheet(){
  if (!sheetOpen || !sheetRenderer || !solidGroup) return;
  const W = sheetInner.clientWidth;
  const H = sheetInner.clientHeight;
  if (W <= 0 || H <= 0) return;

  sheetRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  sheetRenderer.setSize(W, H, false);

  const source = projGroup || solidGroup;
  const box = new THREE.Box3().setFromObject(source);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const wX = Math.max(0.15, size.x);
  const hY = Math.max(0.15, size.y);
  const dZ = Math.max(0.15, size.z);
  const maxExtent = Math.max(wX, hY, dZ);

  const padWorld = Math.max(0.09 * maxExtent, 0.06);
  const gapWorld = Math.max(0.14 * maxExtent, 0.10);
  const frontWorldW = wX + padWorld * 2;
  const frontWorldH = hY + padWorld * 2;
  const topWorldH = dZ + padWorld * 2;
  const leftWorldW = dZ + padWorld * 2;
  const totalWorldW = frontWorldW + gapWorld + leftWorldW;
  const totalWorldH = frontWorldH + gapWorld + topWorldH;

  const margin = Math.max(16, Math.min(W, H) * 0.035);
  const titleW = Math.min(330, Math.max(220, W * 0.34));
  const titleH = Math.max(104, Math.min(132, H * 0.17));
  const availW = Math.max(40, W - margin * 2);
  const availH = Math.max(40, H - margin * 2 - titleH - 16);
  const scale = Math.max(0.001, Math.min(availW / totalWorldW, availH / totalWorldH));

  const frontW = frontWorldW * scale;
  const frontH = frontWorldH * scale;
  const topH = topWorldH * scale;
  const leftW = leftWorldW * scale;
  const gap = gapWorld * scale;
  const layoutW = frontW + gap + leftW;
  const layoutH = frontH + gap + topH;
  const x0 = margin + Math.max(0, (availW - layoutW) / 2);
  const y0 = margin + Math.max(0, (availH - layoutH) / 2);

  const front = { x:x0, y:y0, w:frontW, h:frontH };
  const top = { x:x0, y:y0 + frontH + gap, w:frontW, h:topH };
  const left = { x:x0 + frontW + gap, y:y0, w:leftW, h:frontH };

  sheetTitleblock.style.width = titleW + 'px';
  sheetTitleblock.style.height = titleH + 'px';
  sheetShapeName.textContent = currentModelName();

  placeSheetLabel(sheetLabelFront, front);
  placeSheetLabel(sheetLabelTop, top);
  placeSheetLabel(sheetLabelLeft, left);

  const D = Math.max(8, maxExtent * 4 + 12);
  const views = [
    { cam:sheetCams.front, dir:new THREE.Vector3(0,0,1),  up:new THREE.Vector3(0,1,0),  w:frontWorldW, h:frontWorldH, rect:front },
    { cam:sheetCams.top,   dir:new THREE.Vector3(0,1,0),  up:new THREE.Vector3(0,0,-1), w:frontWorldW, h:topWorldH,   rect:top },
    { cam:sheetCams.left,  dir:new THREE.Vector3(-1,0,0), up:new THREE.Vector3(0,1,0),  w:leftWorldW,  h:frontWorldH, rect:left }
  ];

  views.forEach(v => {
    v.cam.up.copy(v.up);
    v.cam.position.copy(center).add(v.dir.clone().multiplyScalar(D));
    v.cam.lookAt(center);
    v.cam.left = -v.w / 2;
    v.cam.right = v.w / 2;
    v.cam.top = v.h / 2;
    v.cam.bottom = -v.h / 2;
    v.cam.near = 0.1;
    v.cam.far = D * 3;
    v.cam.updateProjectionMatrix();
  });

  drawSheetDimensions(W, H, box, front, top, left);

  sheetRenderer.setScissorTest(false);
  sheetRenderer.setViewport(0, 0, W, H);
  sheetRenderer.setClearColor(0x000000, 0);
  sheetRenderer.clear(true, true, true);
  sheetRenderer.setScissorTest(true);

  views.forEach(v => {
    const vx = Math.max(0, v.rect.x);
    const vy = Math.max(0, H - v.rect.y - v.rect.h);
    const vw = Math.min(W - vx, v.rect.w);
    const vh = Math.min(H - vy, v.rect.h);
    if (vw <= 0 || vh <= 0) return;
    sheetRenderer.setViewport(vx, vy, vw, vh);
    sheetRenderer.setScissor(vx, vy, vw, vh);
    sheetRenderer.render(pScene, v.cam);
  });
  sheetRenderer.setScissorTest(false);
}

/* 把当前图纸连尺寸层一起导出：图纸本来就是排好的第一角布局，
   直接取图纸画布比截屏清晰，也不受窗口遮挡影响 */
const sheetExportBtn = document.getElementById('sheetExport');

function exportSheet(){
  if (!sheetOpen || !sheetRenderer) return;
  const W = sheetCanvas.width;
  const H = sheetCanvas.height;
  if (W <= 0 || H <= 0) return;

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(sheetCanvas, 0, 0);

  const finish = () => {
    const a = document.createElement('a');
    a.download = '三视图_' + currentModelName() + '.png';
    a.href = out.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  /* 尺寸层是 SVG 覆盖层，坐标按 CSS 像素给；画布按 DPR 放大，合成时要按比例缩 */
  const cssW = sheetInner.clientWidth || 1;
  const cssH = sheetInner.clientHeight || 1;
  if (!sheetDims.childElementCount){ finish(); return; }

  const clone = sheetDims.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', W);
  clone.setAttribute('height', H);
  clone.setAttribute('viewBox', '0 0 ' + cssW + ' ' + cssH);
  const img = new Image();
  img.onload = () => {
    ctx.save();
    ctx.scale(W / cssW, H / cssH);
    ctx.drawImage(img, 0, 0, cssW, cssH);
    ctx.restore();
    finish();
  };
  img.onerror = finish;
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
}

sheetBtn.addEventListener('click', openSheet);
sheetExportBtn.addEventListener('click', exportSheet);
sheetClose.addEventListener('click', closeSheet);
sheetOverlay.addEventListener('pointerdown', e => {
  if (e.target === sheetOverlay) closeSheet();
});

/* ========== 启动 ========== */
buildShape('box');

perspectiveCamera.up.set(0, 1, 0);
perspectiveCamera.position.copy(new THREE.Vector3(1, 0.85, 1.35).normalize().multiplyScalar(fitDistance()));
perspectiveCamera.lookAt(0, 0, 0);
perspectiveControls.target.set(0, 0, 0);
perspectiveControls.update();

obliqueCamera.up.set(0, 1, 0);
obliqueCamera.position.set(0, 0, fitDistance());
obliqueCamera.lookAt(0, 0, 0);
obliqueControls.target.set(0, 0, 0);
obliqueControls.update();
obliqueCamera.updateProjectionMatrix();

setProjectionMode('perspective', false);

requestAnimationFrame(() => {
  resize();
  requestFrame();        /* 首帧交给 rAF 出。手动调 loop() 会和 renderPlates 排的那帧打架，造出两条链 */
  initProjectHistory();
  updateReadout();
});
