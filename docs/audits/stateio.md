### [必修] 版本号只做等值判断，存档没有迁移与数值校验
- 症状：`validateProjectData` 只检查 `version === 1` 和几个数组的 `length`，不校验元素类型、范围、数量。老档缺 `version` 直接判废；`"1"`、`null`、`NaN`、字符串坐标却能整段通过：`solidGroup.position.fromArray(["1","abc",null])` 会把 NaN 写进矩阵，包围球/相机随之 NaN，场景消失；脏 `extras[].pos` 会让 `geo.translate(NaN,...)`；脏相机数组会让 `applyCameraSnapshot` 把相机打成 NaN；超长 sketch/extras 没有任何上限。`validateProjectData` 不够，且它不返回规范化后的对象，调用方仍拿原始数据去 restore。
- 定位：5089-5105 `validateProjectData`；5000 `PROJECT_VERSION`；5337-5340 `loadAutoSave`；5307-5308 `importProjectFile`
- 补丁：
```html
function validateProjectData(data){
  if (!data || data.version !== PROJECT_VERSION) return false;
  if (!SHAPE_DEFS.some(s => s.id === data.shape)) return false;
  if (data.transform){
    const t = data.transform;
    if (!Array.isArray(t.pos) || t.pos.length !== 3) return false;
    if (!Array.isArray(t.quat) || t.quat.length !== 4) return false;
    if (!Array.isArray(t.scale) || t.scale.length !== 3) return false;
  }
  if (data.colors && typeof data.colors !== 'object') return false;
  if (data.extras && !Array.isArray(data.extras)) return false;
  if (data.sketch && (typeof data.sketch !== 'object' || !Array.isArray(data.sketch.segments) || !Array.isArray(data.sketch.points))) return false;
  if (data.dimensions && typeof data.dimensions !== 'object') return false;
  if (data.projection && data.projection !== 'perspective' && data.projection !== 'oblique') return false;
  if (data.is2D && !findView(data.view2D)) return false;
  return true;
}
```
```html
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
```

### [必修] 导入没有编码、大小、并发与失败回滚兜底
- 症状：`readAsText(file)` 固定按 UTF-8 读，带 BOM 的 JSON 会在首字符处 `JSON.parse` 失败，Windows 记事本存的 UTF-16 项目也一律报“项目文件无效”；没有大小上限，几十 MB 的 JSON 在主线程同步 parse 会冻结页面；`reader.onerror` 之外没有 `onabort`；连续选两次文件时两个 FileReader 并发，先发后到会把后一次导入覆盖；`restoreProjectState` 正常路径有 `isRestoring` 挡住 `autoSaveProject`，但它一旦在中途抛错，`catch` 只改提示，场景停在半套状态、历史仍是旧的，下一次 autosave 会把半套状态固化；导入成功后也不刷新已打开的三视图图纸。
- 定位：5302-5326 `importProjectFile`；5382-5386 `projectFile` change；5306-5322 读取/确认/恢复
- 补丁：
```html
function importProjectFile(file){
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (!validateProjectData(data)) throw new Error('invalid project');
      if (!window.confirm('导入项目会覆盖当前工程，继续吗？')){
        setProjectStatus('已取消导入', false);
        return;
      }
      restoreProjectState(data);
      history = [captureState()];
      historyIndex = 0;
      projectReady = true;
      updateHistoryUI();
      autoSaveProject();
      setProjectStatus('项目已导入', false);
    } catch (err) {
      setProjectStatus('项目文件无效', true);
    }
  };
  reader.onerror = () => setProjectStatus('项目读取失败', true);
  reader.readAsText(file);
}
```
```html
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
```

### [必修] 损坏存档被启动流程静默覆盖，首次启动还会盖掉恢复出来的视角
- 症状：`loadAutoSave` 在 JSON 解析失败或 `validateProjectData` 失败时直接 `return false`，没有任何备份；`initProjectHistory` 随后立刻 `projectReady = true` 并 `autoSaveProject()`，用默认长方体覆盖用户唯一的那份存档，且状态栏显示“自动保存已开启”，用户不知道旧工程已经没了。另一个独立问题：首次进入双投影版本时只检查 `PROJECTION_BOOT_KEY`，不检查本次是否真的恢复到了存档，于是老用户即使成功读取了 autosave，也会被强制改成灭点透视默认相机，保存的视角当场丢失。
- 定位：5328-5345 `loadAutoSave`；5347-5374 `initProjectHistory`；5352-5365 `projectionBooted` 分支
- 补丁：
```html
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
    if (!validateProjectData(data)) return false;
    restoreProjectState(data);
    return true;
  } catch (err) {
    return false;
  }
}

function initProjectHistory(){
  const restored = loadAutoSave();

  /* 首次进入双投影版本时，默认回到灭点透视的自由视角；之后尊重保存的投影方式 */
  let projectionBooted = false;
  try { projectionBooted = !!localStorage.getItem(PROJECTION_BOOT_KEY); } catch (err) { /* ignore */ }
  if (!projectionBooted){
    setProjectionMode('perspective', false);
    const iso = new THREE.Vector3(1, 0.85, 1.35).normalize();
    perspectiveCamera.up.set(0, 1, 0);
    perspectiveCamera.position.copy(iso.multiplyScalar(R * 3.0));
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
  autoSaveProject();
  setProjectStatus(restored ? '已恢复上次工程' : '自动保存已开启', false);
  updateReadout();
}
```
```html
let autoSaveLoadState = 'empty';   // empty | restored | invalid | unavailable
let autoSaveBackupOK = false;

function loadAutoSave(){
  let raw = null;
  try {
    raw = localStorage.getItem(PROJECT_KEY);
  } catch (err) {
    autoSaveLoadState = 'unavailable';
    setProjectStatus('自动保存不可用（浏览器禁止本地存储）', true);
    return false;
  }
  if (!raw) return false;

  let data = null;
  try {
    data = JSON.parse(raw);
    if (!data || !validateProjectData(data)) data = null;
  } catch (err) {
    data = null;
  }
  if (!data){
    autoSaveLoadState = 'invalid';
    try {
      localStorage.removeItem(PROJECT_KEY + '.unreadable');
      localStorage.setItem(PROJECT_KEY + '.unreadable', raw);
      autoSaveBackupOK = true;
    } catch (err) { /* 配额不足时备份失败，但先不删主键 */ }
    setProjectStatus('上次自动存档读取失败，已备份到 .unreadable 键', true);
    return false;
  }

  const rollback = captureProjectState();
  try {
    restoreProjectState(data);
    autoSaveLoadState = 'restored';
    return true;
  } catch (err) {
    try { restoreProjectState(rollback); } catch (err2) { /* 回滚失败时保持默认场景 */ }
    autoSaveLoadState = 'invalid';
    try {
      localStorage.removeItem(PROJECT_KEY + '.unreadable');
      localStorage.setItem(PROJECT_KEY + '.unreadable', raw);
      autoSaveBackupOK = true;
    } catch (e) { /* ignore */ }
    setProjectStatus('上次自动存档恢复失败，已备份', true);
    return false;
  }
}

function initProjectHistory(){
  const restored = loadAutoSave();

  /* 首次进入双投影版本时默认回到灭点透视；已有可恢复存档时不得覆盖存档里的视角 */
  let projectionBooted = false;
  try { projectionBooted = !!localStorage.getItem(PROJECTION_BOOT_KEY); } catch (err) { /* ignore */ }
  if (!projectionBooted && !restored){
    setProjectionMode('perspective', false);
    const iso = new THREE.Vector3(1, 0.85, 1.35).normalize();
    perspectiveCamera.up.set(0, 1, 0);
    perspectiveCamera.position.copy(iso.multiplyScalar(R * 3.0));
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
  autoSaveProject();

  if (autoSaveLoadState === 'unavailable'){
    setProjectStatus('自动保存不可用（浏览器禁止本地存储）', true);
  } else if (autoSaveLoadState === 'invalid'){
    setProjectStatus(autoSaveBackupOK ? '上次存档已备份；当前以新工程启动'
      : '上次存档读取失败且备份失败，请立即导出当前工程', true);
  } else {
    setProjectStatus(restored ? '已恢复上次工程' : '自动保存已开启', false);
  }
  updateReadout();
}
```

### [必修] 自动保存没有字节上限，配额/禁存失败只给一句笼统提示
- 症状：`autoSaveProject` 先 `JSON.stringify` 全量工程再 `setItem`，没有长度上限；sketch 点数一多，序列化本身就会卡主线程，随后 `setItem` 因 5 MB 配额抛 `QuotaExceededError`，状态栏只有“自动保存不可用”，用户分不清是隐私模式、file:// 禁存还是工程太大。file:// 下各浏览器对存储域划分不一致（Chrome 常把 file:// 视为同一存储域，多副本会共用 `PROJECT_KEY`），部分环境直接抛 `SecurityError`；`setItem` 失败后旧存档仍留在键上，下一次成功写入前用户看到的“已自动保存”不可信。try/catch 包住了 `JSON.stringify` 和 `setItem`，但所有失败都落到同一句“自动保存不可用”，分不清隐私模式、file:// 禁存、配额超限还是序列化失败；也没有长度上限。
- 定位：5213-5221 `autoSaveProject`；5001 `PROJECT_KEY`；2721 `setXrayTransparency` 内的自动保存调用
- 补丁：
```html
function autoSaveProject(){
  if (!projectReady || isRestoring) return;
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(captureProjectState()));
    setProjectStatus('已自动保存', false);
  } catch (err) {
    setProjectStatus('自动保存不可用', true);
  }
}
```
```html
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
```

### [必修] pushHistory 每步全量 stringify 两次，历史只有条数上限没有字节预算
- 症状：每个快照都包含两份相机、全部 shape 的颜色表、extras 和整段 sketch 数组；`pushHistory` 先 `JSON.stringify(state)`，再 `JSON.stringify(history[historyIndex])` 做去重。sketch 有 6 万个坐标时单状态约 0.5-1 MB，60 条就是 30-60 MB 常驻，另外每次 push 还有一份临时字符串。调用点密集：OrbitControls `end`（每次拖动/缩放入场）、`controls2D.end`（二维每次平移缩放结束）、标准视图按钮、小窗按钮、逐面点色、每次放置基本体、TransformControls `pointerup` 都会 push；`HISTORY_MAX=60` 只限条数，不限字节，长草图工程会把内存和主线程都拖死。
- 定位：5228-5242 `pushHistory`；5003 `HISTORY_MAX`；调用点 1764、4849、5391、5396、2033、2485、3480、4636
- 补丁：
```html
function pushHistory(){
  if (!projectReady || isRestoring) return;
  const state = captureState();
  const serialized = JSON.stringify(state);
  if (historyIndex >= 0 && JSON.stringify(history[historyIndex]) === serialized){
    autoSaveProject();
    return;
  }
  history = history.slice(0, historyIndex + 1);
  history.push(state);
  if (history.length > HISTORY_MAX) history.shift();
  historyIndex = history.length - 1;
  updateHistoryUI();
  autoSaveProject();
}
```
```html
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

  let serialized = '';
  try { serialized = JSON.stringify(state); } catch (err) { return; }

  const prev = historyIndex >= 0 ? history[historyIndex] : null;
  let prevSerialized = prev ? historySignatures.get(prev) : null;
  if (prev && typeof prevSerialized !== 'string'){
    try {
      prevSerialized = JSON.stringify(prev);
      historySignatures.set(prev, prevSerialized);
    } catch (err) { prevSerialized = null; }
  }
  if (prev && prevSerialized === serialized){
    autoSaveProject();
    return;
  }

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
```

### [必修] exportPNG 导的是小窗画布，二维四视图还会静默失败且没有尺寸标注
- 症状：导出源固定是 `PLATES` 里的一个小窗 canvas（二维取 `view2D` 对应小窗，否则取 live），尺寸只有小窗大小，构图用的是小窗自己的 `renderPlate` 相机（`fitR` 适配），不是用户当前主视图的缩放/平移；二维的 `right/bottom/back` 在 `PLATES` 里根本没有对应 id，`find` 返回 undefined 后直接 `return`，点导出毫无反应也没有提示。尺寸标注是 `#dimLayer` 的 SVG，`drawImage(src)` 永远拿不到它。另外原实现无条件铺 16 px 网格并填 `#fdfcf6`，三维主视图背景其实是 `#f0f0ea`，导出与所见不一致；网格步长 `16*dpr` 取的是导出瞬间的 `devicePixelRatio`，而 `src.width` 是 renderer 创建时锁定的 `pixelRatio`，换显示器或浏览器缩放后会错位；`toDataURL` 对大画布还会产生超大 base64 字符串。
- 定位：4895-4941 `exportPNG` 及按钮回调；1726-1731 `PLATES`；4702-4740 `renderPlate`；1575-1611 `drawMainDimensions`
- 补丁：
```html
function exportPNG(){
  let src;
  if (is2D && view2D){
    const plate = PLATES.find(p => p.id === view2D);
    if (!plate) return;
    src = plate.renderer.domElement;
  } else {
    const live = PLATES.find(p => p.id === 'live');
    if (!live) return;
    src = live.renderer.domElement;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#fdfcf6';
  ctx.fillRect(0, 0, c.width, c.height);

  const step = 16 * dpr;
  ctx.strokeStyle = 'rgba(23,28,27,.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= c.width; x += step){
    ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, c.height); ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += step){
    ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(c.width, y + .5); ctx.stroke();
  }

  ctx.drawImage(src, 0, 0);

  const a = document.createElement('a');
  a.download = '投影视图_' + currentTag + '.png';
  a.href = c.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

exportBtn.addEventListener('click', () => {
  exportPNG();
  const old = exportBtn.textContent;
  exportBtn.textContent = '已导出 · ' + currentTag;
  setTimeout(() => { exportBtn.textContent = old; }, 1400);
});
```
```html
function svgOverlayToImage(svg, viewW, viewH, outW, outH){
  return new Promise(resolve => {
    let url = '';
    let timer = 0;
    const done = img => {
      if (timer) clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      resolve(img || null);
    };
    try {
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', String(outW));
      clone.setAttribute('height', String(outH));
      clone.setAttribute('viewBox', svg.getAttribute('viewBox') || ('0 0 ' + viewW + ' ' + viewH));
      clone.removeAttribute('style');
      const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type:'image/svg+xml;charset=utf-8' });
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      timer = setTimeout(() => done(null), 2000);
      img.src = url;
    } catch (err) { done(null); }
  });
}

async function exportPNG(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w <= 0 || h <= 0){
    setProjectStatus('导出失败：视图尺寸为 0', true);
    return false;
  }
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const activeCam = is2D ? camera2D : camera;

  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * ratio));
  c.height = Math.max(1, Math.round(h * ratio));
  const ctx = c.getContext('2d');
  if (!ctx){
    setProjectStatus('导出失败：2D 画布创建失败', true);
    return false;
  }

  try {
    /* 主 renderer 没开 preserveDrawingBuffer，必须在同一个任务里立刻取像 */
    renderer.render(scene, activeCam);
    ctx.fillStyle = is2D ? '#fdfcf6' : '#f0f0ea';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(renderer.domElement, 0, 0, c.width, c.height);
  } catch (err) {
    setProjectStatus('导出失败：WebGL 画面读取失败', true);
    return false;
  }

  if (is2D && dimensionsOn && dimLayer && dimLayer.style.display !== 'none'){
    const img = await svgOverlayToImage(dimLayer, w, h, c.width, c.height);
    if (img){
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
  }

  const blob = await new Promise(resolve => {
    try { c.toBlob(resolve, 'image/png'); } catch (err) { resolve(null); }
  });
  if (!blob){
    setProjectStatus('导出失败：PNG 编码失败', true);
    return false;
  }

  const safeTag = String(currentTag || '视图').trim().replace(/[\\/:*?"<>|]+/g, '_') || '视图';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = '投影视图_' + safeTag + '.png';
  a.href = url;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

exportBtn.addEventListener('click', async () => {
  const label = '导出投影图 PNG';
  exportBtn.disabled = true;
  exportBtn.textContent = '导出中…';
  let ok = false;
  try { ok = await exportPNG(); }
  catch (err) { setProjectStatus('导出失败', true); }
  exportBtn.textContent = ok ? ('已导出 · ' + currentTag) : '导出失败';
  setTimeout(() => {
    exportBtn.textContent = label;
    exportBtn.disabled = false;
  }, 1400);
});
```

### [必修] restoreState 调 resetDesignContent，撤销/恢复工程会清空设计工作区
- 症状：`captureState` 已包含 `cam3/cam2`（含 quaternion/zoom/target）、`colors` palette、`extras`、`sketch.segments/points`、`projection`、`is2D/view2D`，快照深度本身没有漏这些字段；尺寸开关和 xray 只放在 `captureProjectState`（自动保存/导出）里，撤销不去动它们，这是分层选择。真正的缺口是独立的 `dObjs` 设计工作区：它既不在快照也不在工程 JSON 里，而 `restoreState` 每次恢复都调 `resetDesignContent()`，把画了一半的线段/圆/点连同 `dUndo` 一起删掉。用户在图纸/草图里画到一半，按一次 Ctrl+Z 或导入项目，全部现场消失且没有提示。
- 定位：5139-5144 `restoreState` 内调用；4428-4444 `resetDesignContent`；5059-5078 `captureState`
- 补丁：
```html
    const sketch = state.sketch || {};
    sketchSegments = Array.isArray(sketch.segments) ? sketch.segments.slice() : [];
    sketchPoints = Array.isArray(sketch.points) ? sketch.points.slice() : [];

    resetDesignContent();
    buildShape(state.shape);
```
```html
    const sketch = state.sketch || {};
    sketchSegments = Array.isArray(sketch.segments) ? sketch.segments.slice() : [];
    sketchPoints = Array.isArray(sketch.points) ? sketch.points.slice() : [];

    /* dObjs 是独立设计工作区，不属于几何快照：撤销/重做保留现场；
       导入流程在 restore 成功后由 importProjectFile 显式 resetDesignContent() */
    buildShape(state.shape);
```

### [优化] exportProject 静默丢弃设计工作区，且工程 JSON 没有来源标记
- 症状：`captureProjectState` 覆盖了几何、颜色、草图、双相机、xray、尺寸，版本号和 `savedAt` 也有，换机器恢复几何是完整的；但 `dObjs` 设计工作区完全不进 JSON，导出时没有任何提示，用户以为“整个现场”都保存了；`fixedMode`/`pivotMode`/`gridOn` 也不在 JSON 里，属于本机编辑偏好，换机器会回默认。JSON 里也没有 app 标识，看不出文件是不是本工具的哪个分支产物。`JSON.stringify`/`Blob` 抛错时也没有兜底，按钮仍显示“项目已导出”。
- 定位：5284-5300 `exportProject`；5080-5087 `captureProjectState`
- 补丁：
```html
function exportProject(){
  const data = captureProjectState();
  data.savedAt = new Date().toISOString();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type:'application/json' });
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
  setProjectStatus('项目已导出', false);
}
```
```html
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
```

### [优化] 灵敏度滑杆每个 input 都同步写 localStorage
- 症状：`applyRotateSpeed` 在 `input` 事件里直接 `localStorage.setItem`，拖一次滑块会触发几十次同步写盘；file:// 或机械盘上可见卡顿，隐私模式每个 input 都走一次异常路径。`clampSpeed` 对空字符串也走 `Number('') === 0`，会把空值夹到最小值 0.15 而不是回默认 0.55。
- 定位：1684-1705 `clampSpeed` / `applyRotateSpeed`；1707 `input` 监听；1216 `ROTATE_SPEED_KEY`
- 补丁：
```html
function clampSpeed(v){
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

  if (persist){
    try { localStorage.setItem(ROTATE_SPEED_KEY, String(speed)); } catch (e) { /* 隐私模式下忽略 */ }
  }
}
```
```html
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
```

### [可选] sheetRenderer 没有卸载释放，创建失败会留下半开的图纸层
- 症状：`sheetRenderer` 是单例，反复开/关图纸不会每次 new WebGLRenderer，所以不存在“每开一次泄漏一个上下文”；但页面关闭/切走时从不 `dispose()`/`forceContextLoss()`，GPU 资源要等 tab 销毁。`openSheet` 先把 `sheetOpen = true`、显示 overlay，再 new renderer；上下文数量到上限时构造函数抛错，图纸层已经可见但永远空白，`sheetOpen` 还是 true。`sheetDims` 不是每帧重建：`drawSheetDimensions` 只由 `renderSheet` 调用（open/resize/undo/redo/尺寸切换），真正的每帧 SVG 重建是主视图 `drawMainDimensions`（loop 4835），不在本区。
- 定位：5431-5459 `openSheet` / `closeSheet`；5437-5446 renderer 创建；5461-5556 `renderSheet`；1613-1637 `drawSheetDimensions`
- 补丁：
```html
function openSheet(){
  if (!solidGroup || sheetOpen) return;
  if (placementActive) stopPlacement();
  sheetOpen = true;
  sheetOverlay.hidden = false;
  stageEl.classList.add('sheet-active');
  if (!sheetRenderer){
    sheetRenderer = new THREE.WebGLRenderer({
      canvas: sheetCanvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true
    });
    sheetRenderer.setClearColor(0x000000, 0);
    sheetRenderer.autoClear = false;
  }
  requestAnimationFrame(() => {
    renderSheet();
    sheetClose.focus({ preventScroll: true });
  });
}

function closeSheet(){
  if (!sheetOpen) return;
  sheetOpen = false;
  sheetOverlay.hidden = true;
  stageEl.classList.remove('sheet-active');
  sheetBtn.focus({ preventScroll: true });
}
```
```html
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
    setProjectStatus('打开图纸失败：WebGL 上下文不足', true);
    return;
  }
  sheetOpen = true;
  sheetOverlay.hidden = false;
  stageEl.classList.add('sheet-active');
  requestAnimationFrame(() => {
    renderSheet();
    sheetClose.focus({ preventScroll: true });
  });
}

function closeSheet(){
  if (!sheetOpen) return;
  sheetOpen = false;
  sheetOverlay.hidden = true;
  stageEl.classList.remove('sheet-active');
  sheetBtn.focus({ preventScroll: true });
}

function disposeSheetRenderer(){
  if (!sheetRenderer) return;
  sheetRenderer.dispose();
  if (sheetRenderer.forceContextLoss) sheetRenderer.forceContextLoss();
  sheetRenderer = null;
}
window.addEventListener('pagehide', e => { if (!e.persisted) disposeSheetRenderer(); });
```
