// 集成层修正：取景构图、首帧时序、WebGL 兜底、存档损坏保护
import fs from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('用法: node fixups.mjs <目标HTML>');
let text = fs.readFileSync(file, 'utf8');
const done = [];
const fail = [];

function sub(name, oldStr, newStr, all = false) {
  const n = text.split(oldStr).length - 1;
  if (all ? n < 1 : n !== 1) { fail.push(`${name} :: 命中 ${n} 次`); return; }
  text = all ? text.split(oldStr).join(newStr) : text.replace(oldStr, () => newStr);
  done.push(`${name} (${n})`);
}

/* ---------- 1. 取景距离：按视角与画幅算，保证模型完整入画 ---------- */
sub('fitDistance 定义', `  fitRadiusCache = Math.max(1.2, sphere.center.length() + sphere.radius);
  fitRadiusDirty = false;
  return fitRadiusCache;
}`, `  fitRadiusCache = Math.max(1.2, sphere.center.length() + sphere.radius);
  fitRadiusDirty = false;
  return fitRadiusCache;
}

/* 取景距离：34° 垂直视角与当前画幅的水平视角取较窄者，再留 12% 余量。
   原来各处写死 R * 3.0，正好卡在裁切边缘——长方体默认就顶到底边。 */
function fitDistance(){
  const vFov = ((perspectiveCamera && perspectiveCamera.fov) || 34) * Math.PI / 180;
  const w = (wrap3d && wrap3d.clientWidth) || 1;
  const h = (wrap3d && wrap3d.clientHeight) || 1;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, w / h));
  const half = Math.min(vFov, hFov) / 2;
  return Math.max(R * 3.0, (R / Math.max(0.12, Math.sin(half))) * 1.12);
}`);

sub('取景距离替换', 'R * 3.0', 'fitDistance()', true);

/* ---------- 2. WebGL 创建失败要有可见提示，别留一具按钮全死的尸体 ---------- */
sub('主渲染器兜底', `const renderer = new THREE.WebGLRenderer({ antialias:true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0xf0f0ea, 1);
wrap3d.appendChild(renderer.domElement);`,
`let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias:true });
} catch (err) {
  showWebGLFallback('创建主视口 WebGL 上下文失败：' + (err && err.message ? err.message : err));
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0xf0f0ea, 1);
wrap3d.appendChild(renderer.domElement);

/* 3D 不可用时的可见说明（老旧显卡 / 远程桌面 / 关了硬件加速） */
function showWebGLFallback(reason){
  if (document.getElementById('webgl-fail')) return;
  const d = document.createElement('div');
  d.id = 'webgl-fail';
  d.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;'
    + 'background:#fdfcf6;color:#171c1b;font:13px/1.9 "Microsoft YaHei","PingFang SC",system-ui,sans-serif;'
    + 'padding:32px;text-align:center;white-space:pre-line';
  d.textContent = '当前环境无法启用 3D 加速（WebGL 不可用）。\\n' + reason
    + '\\n\\n可以这样试：\\n1. 更新显卡驱动；\\n2. 浏览器设置里开启“使用硬件加速”；\\n'
    + '3. 远程桌面下软件渲染受限，请在本机直接打开；\\n4. 换用最新版 Chrome / Edge。';
  (document.querySelector('.stage') || document.body).appendChild(d);
}
document.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  showWebGLFallback('WebGL 上下文已丢失（显存不足或被系统回收）。工程会自动保存，刷新页面即可恢复。');
}, true);`);

/* ---------- 3. 小窗渲染器也兜底，失败就跳过而不是整页崩 ---------- */
sub('小窗渲染器兜底', `  const r = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  r.setClearColor(0x000000, 0);
  cv.appendChild(r.domElement);`,
`  let r = null;
  try {
    r = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    cv.appendChild(r.domElement);
  } catch (err) {
    showWebGLFallback('创建小视口 WebGL 上下文失败，已改用无小窗模式。');
    r = null;
  }`);

sub('小窗渲染守卫', `function renderPlate(p){
  const w = p.canvasWrap.clientWidth;`, `function renderPlate(p){
  if (!p.renderer) return;
  const w = p.canvasWrap.clientWidth;`);

sub('导出小窗守卫', `    const plate = PLATES.find(p => p.id === view2D);
    if (!plate) return;
    src = plate.renderer.domElement;`, `    const plate = PLATES.find(p => p.id === view2D);
    if (!plate || !plate.renderer) return;
    src = plate.renderer.domElement;`);

sub('导出 live 守卫', `    const live = PLATES.find(p => p.id === 'live');
    if (!live) return;
    src = live.renderer.domElement;`, `    const live = PLATES.find(p => p.id === 'live');
    if (!live || !live.renderer) return;
    src = live.renderer.domElement;`);

/* ---------- 4. 首帧时序：尺寸与模型就绪后再起循环 ---------- */
sub('循环不抢跑', `document.addEventListener('visibilitychange', () => { running = !document.hidden; });
loop();`, `document.addEventListener('visibilitychange', () => { running = !document.hidden; });
/* 不在解析阶段自启动：等 buildShape + resize 之后再起循环，首帧比例就是对的 */`);

sub('启动顺序', `requestAnimationFrame(() => {
  resize();
  initProjectHistory();
  updateReadout();
});`, `requestAnimationFrame(() => {
  resize();
  loop();
  initProjectHistory();
  updateReadout();
});`);

/* ---------- 5. 存档损坏：先备份再提示，绝不静默覆盖 ---------- */
sub('存档保护', `  if (!raw) return false;
  try {
    const data = JSON.parse(raw);
    if (!validateProjectData(data)) return false;
    restoreProjectState(data);
    return true;
  } catch (err) {
    return false;
  }
}`, `  if (!raw) return false;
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
}`);

sub('存档失败标志', `function loadAutoSave(){
  let raw = null;`, `let lastRestoreFailed = false;

function loadAutoSave(){
  let raw = null;`);

sub('存档失败不覆盖', `  autoSaveProject();
  setProjectStatus(restored ? '已恢复上次工程' : '自动保存已开启', false);`,
`  if (!lastRestoreFailed) autoSaveProject();
  setProjectStatus(
    restored ? '已恢复上次工程'
             : (lastRestoreFailed ? '上次工程读取失败，已另存损坏副本' : '自动保存已开启'),
    lastRestoreFailed
  );`);

fs.writeFileSync(file, text, 'utf8');
console.log(done.map(d => 'OK   ' + d).join('\n'));
if (fail.length) console.log('\n未套用:\n' + fail.join('\n'));
console.log(`\n完成 ${done.length}，失败 ${fail.length}`);
process.exitCode = fail.length ? 2 : 0;
