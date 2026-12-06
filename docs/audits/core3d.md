# core3d 审计报告 — 正投影视图台_融合版.html

- 审计对象：`C:\Users\Administrator\Downloads\正投影视图台_融合版.html`（5589 行，只读，未做任何修改）
- 责任区域：相机/投影 1260-1355、尺寸标注 1379-1650、小窗 1720-1795 与 4701-4760、虚线/透视/2D 2540-2935、斜二测 3077-3120、几何 1228-1257 与 3163-3346、渲染循环 4800-4840
- 结论：6 条必修 + 4 条优化。全部补丁只改本区域内的既有函数，不新增依赖、不新增网络请求、不改 Three.js 版本；锚点均为文件原文连续多行，已用脚本校验在目标文件中出现且仅出现 1 次。
- 校验方式：把 10 对补丁按顺序字符串替换到目标副本上（10/10 命中、无锚点冲突），再抽出 `<script type="module">` 主体交给 `node --check`（v24，ESM 语法）通过，退出码 0；被审计文件全程只读，未写入。

---

### [必修] 二维视图下尺寸层每帧全量重建 SVG
- 症状：进入任一二维标准视图后即使完全静止（不缩放、不拖动），风扇持续转、低端机滚轮缩放明显掉帧；DevTools 里 `#dimLayer` 的 childList 每秒变动 60 次，堆内存每秒刷新一批短命 SVG 节点。
- 定位：1575-1611 `drawMainDimensions`，由 4835 行 `loop()` 每帧无条件调用；每帧 `clearSvg` 后重建 10~16 个 `<line>/<polygon>/<text>`，并对 `solidGroup` 全树做一次 `Box3.setFromObject`。
- 补丁：
```html
function drawMainDimensions(){
  if (!dimLayer) return;
  clearSvg(dimLayer);
  if (!is2D || !dimensionsOn || !view2D || !solidGroup){
    dimLayer.style.display = 'none';
    return;
  }
  const width = wrap3d.clientWidth;
  const height = wrap3d.clientHeight;
  if (width <= 0 || height <= 0){
    dimLayer.style.display = 'none';
    return;
  }
  dimLayer.style.display = 'block';
  dimLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const box = getWorldDimensionBox();
  if (!box) return;
```
```html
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
```

---

### [必修] 斜二测主窗视锥吃死建形时的 R，放大后裁切
- 症状：用变换方块把物体放大（最大 5×）或在"顶点/表面支点"下旋转到偏心位置后，斜二测主窗里物体被视锥边缘切掉一角；同一个小窗和二维视图正常，因为它们用的是 `getFitRadius()`。
- 定位：3099-3115 `updateObliqueProjection`（`const halfBase = Math.max(1.1, R * 1.45)`）；`R` 只在 3307 行 `buildShape` 里赋值一次，变换后不更新。
- 补丁：
```html
function updateObliqueProjection(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  const aspect = (w > 0 && h > 0) ? w / h : 1;
  const halfBase = Math.max(1.1, R * 1.45);
```
```html
function updateObliqueProjection(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  const aspect = (w > 0 && h > 0) ? w / h : 1;
  /* 取景半径必须和二维小窗/二维视图同源：包围球半径 + 中心偏移（getFitRadius）。
     只吃建形时的 R，放大或转到偏心位置后视锥就不够，物体被裁 */
  const halfBase = Math.max(1.1, getFitRadius() * 1.45);
```

---

### [必修] syncProjections 不刷新斜二测视锥与 Orbit 距离限制
- 症状：物体放大后斜二测仍被裁（与上一条配合才完全修好）；同时滚轮拉不远——`minDistance/maxDistance` 始终停在建形时按 R 算出的值，5× 放大的物体在透视下也装不进画面。
- 定位：2383-2390 `syncProjections`（只同步 `projGroup` 变换，不碰相机）；对比 3314-3317 `buildShape` 里按 R 设置的距离限制，只在建形时执行一次。
- 补丁：
```html
function syncProjections(){
  if (!solidGroup || !projGroup) return;
  projGroup.position.copy(solidGroup.position);
  projGroup.quaternion.copy(solidGroup.quaternion);
  projGroup.scale.copy(solidGroup.scale);
  projGroup.updateMatrixWorld(true);
  renderPlates();
}
```
```html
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
```

---

### [必修] 二维视图里切投影，camera/controls 指针换了但渲染相机没换
- 症状：停在二维视图时点"斜二测/透视"，画面不动（仍由 camera2D 渲染），但 `camera`/`controls` 已经指向另一台相机；随后点"返回三维 · 自由视角"，视角直接跳到那台相机上一次留下的陈旧位置（例如从没进过斜二测，就突然变成正视），而不是从当前二维视图平滑回来。
- 定位：1346-1374 `setProjectionMode`（1351-1352 换指针，全函数没有任何 `is2D` 判断）；1376-1377 两个按钮在二维视图下并未被禁用。
- 补丁：
```html
function setProjectionMode(mode, record){
  if (mode !== 'perspective' && mode !== 'oblique') return;
  if (placementActive) stopPlacement();
  const changed = mode !== projectionMode;
  projectionMode = mode;
  camera = mode === 'oblique' ? obliqueCamera : perspectiveCamera;
  controls = mode === 'oblique' ? obliqueControls : perspectiveControls;

  syncOrbitEnabled();
```
```html
function setProjectionMode(mode, record){
  if (mode !== 'perspective' && mode !== 'oblique') return;
  if (placementActive) stopPlacement();
  const changed = mode !== projectionMode;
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
      camera.position.copy(dir.multiplyScalar(R * 3.0));
      camera.lookAt(0, 0, 0);
      controls.target.set(0, 0, 0);
      controls.update();
      camera.updateProjectionMatrix();
    }
  }

  syncOrbitEnabled();
```

---

### [必修] 导入工程时非有限数值直接进相机矩阵（整屏黑）
- 症状：手改过或用脚本生成的工程 JSON（`cam3.pos` 里写成 `1e999`——`JSON.parse` 会解析成 `Infinity`——或字符串 `"NaN"`），导入后主画面只剩清屏底色，点任何视图按钮、拖窗都不会恢复，只能刷新页面重来。
- 定位：5022-5041 `cameraSnapshot` / `applyCameraSnapshot`（5034-5038 只判数组长度，不判数值有限性）；调用点 5149、5153。
- 补丁：
```html
function applyCameraSnapshot(cam, ctrl, s){
  if (!s) return;
  if (Array.isArray(s.pos) && s.pos.length === 3) cam.position.fromArray(s.pos);
  if (Array.isArray(s.quat) && s.quat.length === 4) cam.quaternion.fromArray(s.quat);
  if (Array.isArray(s.up) && s.up.length === 3) cam.up.fromArray(s.up);
  if (Number.isFinite(s.zoom)) cam.zoom = s.zoom;
  if (Array.isArray(s.target) && s.target.length === 3) ctrl.target.fromArray(s.target);
  cam.updateProjectionMatrix();
  ctrl.update();
}
```
```html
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
```

---

### [必修] 导入工程时 NaN / 零缩放进物体矩阵
- 症状：同样的坏工程（`transform.scale` 为 0，或 `pos/scale` 写成 `1e999` 解析成 `Infinity`），导入后物体消失、尺寸标注层不再出现，包围球算成 `Infinity/NaN`，之后新建任何形体都在取景时拿到坏半径，整个视图台等于废掉。
- 定位：5107-5116 `applyTransformSnapshot`（5110-5112 三个 `fromArray` 裸调用）；校验函数 5092-5097 也只判长度不判数值。
- 补丁：
```html
function applyTransformSnapshot(t){
  if (!solidGroup) return;
  const v = t || IDENTITY_TRANSFORM;
  solidGroup.position.fromArray(v.pos);
  solidGroup.quaternion.fromArray(v.quat);
  solidGroup.scale.fromArray(v.scale);
  solidGroup.updateMatrixWorld(true);
  invalidateFitRadius();
  syncProjections();
}
```
```html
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
```

---

### [优化] renderPlate 每次调用都重设 canvas 尺寸
- 症状：拖动旋转时"当前视向"小窗每帧 `setSize`，浏览器要重新分配绘制缓冲，小窗偶尔闪一下白；外接高分屏（DPR 变化）后小窗一直是模糊的，因为 `setPixelRatio` 只在创建时取过一次。
- 定位：4702-4707 `renderPlate` 头部（每帧无条件 `p.renderer.setSize(w, h, false)`）；由 4793 行 `controls` 的 `change` 事件在拖动/阻尼期间每帧触发。
- 补丁：
```html
function renderPlate(p){
  const w = p.canvasWrap.clientWidth;
  const h = p.canvasWrap.clientHeight;
  if (w <= 0 || h <= 0) return;

  p.renderer.setSize(w, h, false);
```
```html
function renderPlate(p){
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
```

---

### [优化] resize 不跟随 devicePixelRatio 变化
- 症状：把窗口从 100% 屏拖到 150%/200% 的屏（或浏览器缩放）后主画面变糊，重开页面才清楚；`setSize` 按旧像素比算绘制缓冲，CSS 再拉伸到 100%。
- 定位：4801-4815 `resize`（只在 1261 行构造时取过一次 `setPixelRatio`）。
- 补丁：
```html
function resize(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
```
```html
function resize(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  /* 跨屏拖窗/浏览器缩放都会改 devicePixelRatio：只在构造时取一次像素比，
     之后一直按旧倍率出图，高分屏上就发虚 */
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
```

---

### [优化] clearGroups 释放 geometry 后仍留着悬垂引用
- 症状：本身不直接可见，但换形体/导入工程后 `dashGroups`、`dashOccluders`、`solidMeshes`、`vertexPoints` 还指着已 `dispose` 的对象；任何在 `buildShape` 之外调用 `clearGroups` 的路径（含后续维护新增的）都会让 `setMainHiddenLineMaterial`、`applyDashedState` 继续对死对象赋值，并让 `renderLive` 少渲染一帧内容。
- 定位：3149-3160 `clearGroups`；数组清空目前只写在 3175-3177 的 `buildShape` 里。
- 补丁：
```html
function clearGroups(){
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
}
```
```html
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
```

---

### [优化] 屏幕包围盒只校验了一半的有限性
- 症状：一旦上游（坏工程/极端缩放）漏进一个 NaN 顶点，`minX/minY` 仍是有限值而 `maxX/maxY` 变成 Infinity 时会通过校验，随后把 `Infinity` 写进 SVG 属性，控制台刷 `attribute points: Expected number` 之类的解析错误，标注层整块错位。
- 定位：1487-1489 `projectBoxBoundsToScreen` 返回前的有限性检查。
- 补丁：
```html
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { minX, maxX, minY, maxY };
}
```
```html
  if (!Number.isFinite(minX) || !Number.isFinite(minY) ||
      !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null;
  if (maxX <= minX || maxY <= minY) return null;
  return { minX, maxX, minY, maxY };
}
```

---

## 附录：逐条排查结论（本区域，无补丁项）

1. **camera/controls 同步**：唯一不同步的路径是"二维视图期间切投影"，见第 4 条必修。`enter2D`(2876)、`leave2D`(2950)、`setView`(4662)、`setIso`(4677)、`setFixedMode`(2452)、`restoreState`(5118) 都会在改状态后调 `syncOrbitEnabled()`；`fixedMode` 下 `enter2D`/`setView` 直接 return，plates 按钮也被 `setViewButtonsDisabled(true)` 禁用，这条链是自洽的。导入工程恢复：`setProjectionMode` → `buildShape` → `applyTransformSnapshot` → `applyCameraSnapshot(camera, controls, cam3)` → `enter2D` + `applyCameraSnapshot(camera2D, controls2D, cam2)` 顺序正确，无指针错位。
2. **斜二测猴补丁**：`obliqueCamera.updateProjectionMatrix = updateObliqueProjection`(3117) 是**实例属性**，没有污染 `THREE.OrthographicCamera.prototype`，其它相机不受影响；`updateObliqueProjection` 内部先调原型方法再剪切，`makeOrthographic` 会整体重写矩阵，重复调用幂等，`m[8]/m[9]/m[12]/m[13]` 不会累积。`focalLength` 只属于透视相机，未被触碰；`zoom` 由 OrbitControls 维护、`near/far` 保持 0.1/200，均无污染。真正的缺陷是取景半径用死 `R`（第 2 条）和距离限制不更新（第 3 条）。
3. **buildHiddenLineGroup 复杂度与阈值**：`walk()` 每轮消耗一条边，`edges` 用完即止；`list.find(id => !used[id])` 只在度恰为 2 的节点上执行、邻接表长度恒为 2，整体 O(E)，不存在 O(n²)，也不存在死循环（`edgeId` 为 undefined 时循环条件先断）。26° 阈值几何上成立：64 段圆柱/圆台相邻侧面法线夹角 ≈5.6° 会被合并（只留上下圆环，正是制图要的），六棱柱/三棱柱/挤出体的转角 >26° 会保留；`EdgesGeometry` 在局部空间计算，物体缩放旋转不影响。`edgeGeo.dispose()`(2644) 每次调用都会释放临时边几何，无泄漏。
4. **xrayFade token 竞态**：快速连点视图按钮**不会**残留透明材质——`makeSolidOpaqueFor2D()`(2850) 先 `cancelAnimationFrame` 再 `xrayFadeToken++`，任何在飞的补间下一帧就被 token 挡掉；`setXray`(2729) 与 `fadeInXrayFrom2D`(2919) 互相 cancel 并各自持有 token。`enter2D`/`leave2D` 也都在改变状态后重设 `solidMat.transparent/depthWrite/opacity`，`restoreDisplay`(5164) 同样先 cancel + 递增 token。此项无缺陷，故不出补丁。
5. **drawSheetDimensions**：只在 `renderSheet()`(5461) 打开图纸/尺寸变更/resize 时调用，`clearSvg(sheetDims)` 先清后建，无每帧开销、无节点泄漏；`sheetCams` 的视锥在 5524-5535 先设好再调标注，顺序正确。
6. **resize/scheduleResize 与 dock**：`.dock` 是 `position:absolute` 覆盖层，收起/展开不会改变 `#wrap3d` 尺寸，所以 dock 收起本身不需要重排；`ResizeObserver` 同时观察 `#wrap3d` 和 4 个 `.plate-canvas`，收起时 plate 的 `clientWidth=0` 由 `renderPlate` 首行挡掉，展开后观察器回调恢复。`scheduleResize` 用 `cancelAnimationFrame` 合并同一帧的多次触发，行为正确；`resizeTimer` 用后不归零只影响一次无害的 cancel。真实缺口是 DPR 不跟随（第 8 条）与 plate 每帧 `setSize`（第 7 条）。
7. **几何 dispose**：`clearGroups` 已覆盖全部 geometry（颜色网格的 `colorGeo`、共用源 `geo`、两处 `EdgesGeometry`、隐藏线折线、草图线/点、顶点云），材质全部是模块级单例（`solidMat/edgeMat/flat2DMat/fillMat/pEdgeMat/depthOnlyMat/hiddenEdgeMat/hidden2DMat/...`）本就不该 dispose，不存在材质泄漏；`EdgesGeometry` 也不泄漏（2644 与 traverse 双重释放，幂等）。唯一问题是释放后不断引用，见第 9 条。
8. **数值边界**：`mmPerUnit` 由 `clampMmPerUnit` 限幅到 [0.01, 1e5]；`drawDimensionSet` 有 `maxX-minX<4` 的退化门槛；`getFitRadius` 用 `Math.max(1.2, …)` 兜住空包围球；`updateObliqueProjection` 有 `Math.max(0.001, dist)`。真正会漏进来的是工程文件里的非有限值（第 5、6 条）与屏幕包围盒只查一半（第 10 条）。物体 scale 由 gizmo 钳到 [0.2, 5]，正常交互不会出现 0。
9. **区域外提醒（不在本审计范围，供打包阶段处理）**：1116-1128 目前是 `<script type="importmap">` + `import … from 'three'`，three 与 OrbitControls/TransformControls 都指向 `https://fastly.jsdelivr.net/...`。这与"单文件 `file://` 双击可用的经典脚本、无任何外部请求"的硬约束直接冲突，必须在合并阶段把 three 内联并把整段改为无 `type="module"` 的经典脚本；本区域的全部补丁都是普通函数体替换，不依赖 ESM 语法，打包后可原样套用。
