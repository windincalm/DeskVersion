# dispose 审计 — 设计窗 / 图纸 / 小窗的 WebGL 资源释放

- 审计对象：`C:\Users\Administrator\Documents\deepseek-harness\default-workspace\orthotable\build\integrated.html`（6181 行，228469 字节，**只读，未改动一个字节**）
- 行号基线：本次实际文件。你给的行号对得上的是 4 个删除调用点 4616 / 4630 / 4655 / 4668；偏差的是「创建处」与另外两处：材质常量在 3741-3746，设计对象工厂在 4494-4531，小窗 renderer 在 1873-1912（不是 1790-1810），图纸渲染器整段在 5988-6147（不是 5650-5700）。
- 结论：3 条必修 + 2 条优化，13 对补丁。全部是既有函数内改动，不加 import/export、不加依赖、不动渲染顺序与视觉结果（pagehide 清理只在 `e.persisted === false` 时执行）。
- 幂等：`disposeDesignObject` 用 `WeakSet` 挡第二次调用，`geometry.dispose()` / `material.dispose()` 本身也幂等；共享材质 `dMat / dMatSel / dEdgeMat / dLineMat / dLineMatSel / dLineMatHover` 与共享贴图 `pointTex` 全部跳过，`material` 是数组时逐个过。
- 校验：见文末「自检」，13/13 锚点命中且各只出现 1 次，esbuild 打包通过，node 脚本对同一对象连调两次 `disposeDesignObject` 不抛错。

---

### [必修] 1. 设计窗删除对象后独占 geometry / 材质 / 贴图全泄漏；dUndo 还握着已删对象

- 现状：三条删除路径都只 `dS.remove()`，从不 dispose；而每个对象都是自己的 geometry，端点/圆点还各 new 了一份 `PointsMaterial`（贴图共用 `pointTex`）。

调用点 4613-4623（⌫ / 删除按钮都走这里）：

```js
function deleteSelectedDesign(){
  if (!dSel) return;
  dT.detach();
  dS.remove(dSel);
  dUndo.push({ type:'del', obj:dSel });
  dObjs = dObjs.filter(o => o !== dSel);
  dSel = null;
```

撤销分支 4629-4639，把对象原样塞回场景（所以「删了直接 dispose」会把已释放几何重新 add 回去，画面直接空掉）：

```js
  if (act.type === 'add'){
    dS.remove(act.obj);
    dObjs = dObjs.filter(o => o !== act.obj);
    if (dSel === act.obj) selectDesignObj(null);
    else if (dT && dT.object === act.obj) dT.detach();
  } else if (act.type === 'del'){
    dS.add(act.obj);
    if (dObjs.indexOf(act.obj) < 0) dObjs.push(act.obj);
  } else if (act.type === 'clear'){
    act.objs.forEach(o => { if (o.parent !== dS) dS.add(o); });
    dObjs = act.objs.slice();                          /* 不与历史项共享数组 */
  }
```

清空两条路径 4654-4656 / 4667-4669 同样只摘不释放：

```js
  if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
  dObjs.forEach(o => dS.remove(o));
  dObjs = [];
```

对象侧的独占资源（4494-4520 与 4522-4531）：`new THREE.BufferGeometry()` × 每个线/圆/点，`new THREE.PointsMaterial({ map:pointTex ... })` × 每个端点组与点对象；材质本体是共享常量（3741-3746）。

- 改法：
  1. 在材质常量块下面加释放层：`disposeDesignMaterial`（跳过共享材质/共享贴图，`:array` 材质逐个过）、`disposeDesignObject`（WeakSet 幂等、traverse 全树、顺手清 `dSel` / `dHover` / `dT.object` 引用并从父节点摘掉）、`designTrsOf` / `applyDesignTrs` / `rebuildDesignObject`。
  2. 工厂函数把「重建参数」写进 `o.userData.dSrc`（line 存两端点、circle 存圆心半径与当时的 u/v 基向量、point 存位置）。`makeDesignCircle` 加两个可选参数 `u, v`，不传时行为与现在完全一致。
  3. 三条删除路径改成：先把 `{obj, src, trs}` 压入 dUndo，再 `disposeDesignObject`。撤销时按参数原地重建（含变换），重建出的是新对象，所以再用 `designRetarget` 把历史里还指着旧对象的记录改指新对象 —— 不然「add A → 清空 → 撤销清空 → 再撤销」会留下一个重建出来的 A。`obj` 字段只服务于这个重定向，GPU 资源已经不在它身上。
  4. `applyDesign` 之后的重建入口是 `openDesign → seedDesignFromSketch`（4808-4819，`dObjs` 非空即早退，不产生新对象）与 `resetDesignContent`（复位后重新 seed）。工厂函数已经写好 `dSrc`，所以任何重建出来的对象同样可撤销；`resetDesignContent` 走同一条 dispose 路径（补丁 8）。

- 补丁：

补丁 1/13：材质常量块之后插入释放层 + 重建参数工具

```html
const dMat = new THREE.MeshStandardMaterial({ color:0xbcc2be, metalness:0.18, roughness:0.44 });
const dMatSel = new THREE.MeshStandardMaterial({ color:0x9fb8c9, metalness:0.22, roughness:0.34, emissive:0x1f4e79, emissiveIntensity:0.22 });
const dEdgeMat = new THREE.LineBasicMaterial({ color:INK, transparent:true, opacity:0.72 });
const dLineMat = new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.95 });
const dLineMatSel = new THREE.LineBasicMaterial({ color:0x1f4e79 });
const dLineMatHover = new THREE.LineBasicMaterial({ color:0xe07b3a });
```

```html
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
  dUndo.forEach(r => {
    if (!r) return;
    if (r.obj === oldObj) r.obj = newObj;
    if (Array.isArray(r.recs)) r.recs.forEach(x => { if (x && x.obj === oldObj) x.obj = newObj; });
  });
}
/* ---- 设计窗资源释放 end ---- */
```

补丁 2/13：`makeDesignLine` 记下重建参数

```html
function makeDesignLine(a, b){
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const line = new THREE.LineSegments(geo, dLineMat);
  line.userData.kind = 'line';
```

```html
function makeDesignLine(a, b){
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const line = new THREE.LineSegments(geo, dLineMat);
  line.userData.kind = 'line';
  line.userData.dSrc = { kind:'line', a:a.clone(), b:b.clone() };
```

补丁 3/13：`makeDesignCircle` 加可选基向量参数 + 重建参数

```html
function makeDesignCircle(center, r){
  const pairs = [];
  const N = 64;
  const pts = [];
  for (let i = 0; i < N; i++){
    const a = i / N * Math.PI * 2;
    pts.push(new THREE.Vector3().copy(center)
      .addScaledVector(drawU, Math.cos(a) * r)
      .addScaledVector(drawV, Math.sin(a) * r));
  }
  for (let i = 0; i < N; i++) pairs.push(pts[i], pts[(i + 1) % N]);
  const ring = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs), dLineMat);
  ring.userData.kind = 'circle';
  return ring;
}
```

```html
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
```

补丁 4/13：`makeDesignPoint` 记下重建参数

```html
function makeDesignPoint(pos){
  const g = new THREE.Group();
  g.userData.kind = 'point';
  const dot = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints([pos]),
    new THREE.PointsMaterial({ map:pointTex, color:0xffffff, size:11, sizeAttenuation:false, transparent:true, depthTest:false })
  );
  g.add(dot);
  return g;
}
```

```html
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
```

补丁 5/13：`deleteSelectedDesign` 删除即释放

```html
function deleteSelectedDesign(){
  if (!dSel) return;
  dT.detach();
  dS.remove(dSel);
  dUndo.push({ type:'del', obj:dSel });
  dObjs = dObjs.filter(o => o !== dSel);
  dSel = null;
  refreshSnapCandidates();
  refreshDesignHistory();
  updateDesignStatus();
}
```

```html
function deleteSelectedDesign(){
  if (!dSel) return;
  const target = dSel;
  if (dT) dT.detach();
  dSel = null;
  dS.remove(target);
  const rec = designUndoRecord(target);          /* 重建参数 + 重定向用的旧引用 */
  dUndo.push({ type:'del', obj:rec.obj, src:rec.src, trs:rec.trs });
  dObjs = dObjs.filter(o => o !== target);
  disposeDesignObject(target);                   /* 独占 geometry/材质/贴图在这里回收 */
  refreshSnapCandidates();
  refreshDesignHistory();
  updateDesignStatus();
}
```

补丁 6/13：`undoDesign` 改成按参数重建

```html
function undoDesign(){
  if (!dUndo.length) return;
  if (dDrawStart || dDrawPreview) cancelDraw();        /* 撤销打断进行中的绘制 */
  const act = dUndo.pop();
  if (act.type === 'add'){
    dS.remove(act.obj);
    dObjs = dObjs.filter(o => o !== act.obj);
    if (dSel === act.obj) selectDesignObj(null);
    else if (dT && dT.object === act.obj) dT.detach();
  } else if (act.type === 'del'){
    dS.add(act.obj);
    if (dObjs.indexOf(act.obj) < 0) dObjs.push(act.obj);
  } else if (act.type === 'clear'){
    act.objs.forEach(o => { if (o.parent !== dS) dS.add(o); });
    dObjs = act.objs.slice();                          /* 不与历史项共享数组 */
  }
```

```html
function undoDesign(){
  if (!dUndo.length) return;
  if (dDrawStart || dDrawPreview) cancelDraw();        /* 撤销打断进行中的绘制 */
  const act = dUndo.pop();
  if (act.type === 'add'){
    dS.remove(act.obj);
    dObjs = dObjs.filter(o => o !== act.obj);
    if (dT && dT.object === act.obj) dT.detach();
    disposeDesignObject(act.obj);                      /* 选中/悬停引用在函数内一并清掉 */
  } else if (act.type === 'del'){
    const o = rebuildDesignObject(act);                /* 已释放的对象按参数原地重建 */
    if (o){
      designRetarget(act.obj, o);
      dS.add(o);
      if (dObjs.indexOf(o) < 0) dObjs.push(o);
    }
  } else if (act.type === 'clear'){
    const back = [];
    (act.recs || []).forEach(rec => {
      const o = rebuildDesignObject(rec);
      if (o){ designRetarget(rec.obj, o); dS.add(o); back.push(o); }
    });
    dObjs = back;                                      /* 不与历史项共享数组 */
  }
```

补丁 7/13：`clearDesign` 清空即释放

```html
  if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
  dObjs.forEach(o => dS.remove(o));
  dObjs = []; dSel = null; dConnPicks = [];     /* 连线拾取点跟着清，避免连到已删对象 */
```

```html
  if (dObjs.length) dUndo.push({ type:'clear', recs:dObjs.map(o => designUndoRecord(o)) });
  dObjs.forEach(o => { dS.remove(o); disposeDesignObject(o); });
  dObjs = []; dSel = null; dConnPicks = [];     /* 连线拾取点跟着清，避免连到已删对象 */
```

补丁 8/13：`resetDesignContent` 清空即释放（shape 切换 / 导入 / 清空组合都走这里）

```html
  if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
  dObjs.forEach(o => dS.remove(o));
  dObjs = [];
```

```html
  if (dObjs.length) dUndo.push({ type:'clear', recs:dObjs.map(o => designUndoRecord(o)) });
  dObjs.forEach(o => { dS.remove(o); disposeDesignObject(o); });
  dObjs = [];
```

---

### [必修] 2. 图纸渲染器：closeSheet 不缩缓冲，openSheet 失败/异常会留在半开态

- 现状 6036-6042，关掉只隐藏 overlay，2× DPR 的整屏 buffer 一直挂在显存里：

```js
function closeSheet(){
  if (!sheetOpen) return;
  sheetOpen = false;
  sheetOverlay.hidden = true;
  stageEl.classList.remove('sheet-active');
  sheetBtn.focus({ preventScroll: true });
}
```

6020-6034，本版本已经把 `ensureSheetRenderer()` 提到 `sheetOpen = true` **前面**（这一点比你给的描述要好），剩下的洞在两处：失败分支只写状态条、没有收尾；rAF 回调里 `renderSheet()` 一旦抛错或 `sheetRenderer` 变 null，overlay 就停在「可见但永远空白」。

```js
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
```

- 改法：`closeSheet` 里 `setPixelRatio(1)` + `setSize(1, 1, false)`（`updateStyle=false`，canvas 的 CSS 仍是 100%，布局不动；下次 `renderSheet` 会重新 setPixelRatio/setSize，画面与关闭前一致）。`openSheet` 失败分支补 `disposeSheetRenderer()` + 复位 `sheetOpen/sheetOverlay/stageEl`；rAF 里 try/catch，失败或渲染器丢失就 `closeSheet()` 回滚并报错，不再留半开态。

- 补丁：

补丁 9/13：

```html
function closeSheet(){
  if (!sheetOpen) return;
  sheetOpen = false;
  sheetOverlay.hidden = true;
  stageEl.classList.remove('sheet-active');
  sheetBtn.focus({ preventScroll: true });
}
```

```html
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
```

补丁 10/13：

```html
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
```

```html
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
```

---

### [必修] 3. 小窗 renderer（4 个 WebGL 上下文）永不释放

- 现状 1873-1912，`PLATES.forEach` 里每个小窗 new 一个 `WebGLRenderer`，只挂在 `p.renderer` 上；全文件只有 6050 行给图纸 renderer 注册了 pagehide，小窗从来没有释放：

```js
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
```

- 改法：`PLATES.forEach` 之后加 `disposePlateRenderers()`：遍历 PLATES，`dispose()` + `forceContextLoss()`，并把 `p.renderer` 置 null（`renderPlate` 开头的 `if (!p.renderer) return;` 是天然守卫，`renderPlates`/`renderLive` 都走它）。pagehide 里只在 `!e.persisted` 时执行，进 bfcache 不销毁。**创建时机一个字没动**：小窗仍在 1873-1912 原地 new，设计窗仍由首次 `openDesign → initDesignEngine` 懒建，这里只加释放。

- 补丁：

补丁 11/13：

```html
  box.addEventListener('click', () => {
    if (p.type === 'live') setIso();
    else enter2D(p.id);
    pushHistory();
  });
});
```

```html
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
```

---

### [优化] 4. 设计窗 renderer 同样不释放（第 5 个常驻上下文）

- 现状 3990-3996：`initDesignEngine` 建 `dR`，`closeDesign` 只摘 overlay 类名，`dR` 终身存活；pagehide 也没人管它。

```js
function initDesignEngine(){
  if (dR) return;
  dWrapEl = document.getElementById('designCanvas');
  dR = new THREE.WebGLRenderer({ antialias:true });
```

- 改法：在 `initDesignEngine` 前加 `disposeDesignRenderer()` + 独立 pagehide（同样 `e.persisted` 守卫）。置 `dR = null` 后 `initDesignEngine` 的 `if (dR) return;` 会允许重建（只有页面卸载时才会走到这个状态）。**不动 overlay 的创建时机与关闭语义**：关闭设计窗仍然保留上下文，不做反复创建。

- 补丁：

补丁 12/13：

```html
function initDesignEngine(){
  if (dR) return;
  dWrapEl = document.getElementById('designCanvas');
```

```html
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
```

---

### [优化] 5. 导入路径给 shapeFaceColors 塞任意键

- 现状 5573-5577（`restoreState`）：`Object.keys(colors)` 不设白名单，工程文件里写多少键就进多少，`Map` 没有上限，`captureColors()` 每存一次历史再把整张表复制一遍。

```js
    shapeFaceColors.clear();
    const colors = state.colors || {};
    Object.keys(colors).forEach(id => {
      if (Array.isArray(colors[id])) shapeFaceColors.set(id, colors[id].slice());
    });
```

- 改法：只接受 `SHAPE_DEFS` 里真实存在的 id（不存在的 id 本来也没有几何可上色，属于纯垃圾键）。数组长度不额外裁剪：它按面组长度写入，天然受几何面数约束。

- 补丁：

补丁 13/13：

```html
    shapeFaceColors.clear();
    const colors = state.colors || {};
    Object.keys(colors).forEach(id => {
      if (Array.isArray(colors[id])) shapeFaceColors.set(id, colors[id].slice());
    });
```

```html
    shapeFaceColors.clear();
    const colors = state.colors || {};
    Object.keys(colors).forEach(id => {
      /* 只收真实形状键：导入文件里的任意键不再堆进 Map */
      if (!SHAPE_DEFS.some(s => s.id === id)) return;
      if (Array.isArray(colors[id])) shapeFaceColors.set(id, colors[id].slice());
    });
```

---

## 另外三项检查（不配补丁）

### A. clearGroups 释放后 solidMeshes / dashGroups / dashOccluders 没有悬垂引用

3320-3340 的顺序是对的：先 `solidGroup.traverse` 释放几何（同一份 geo 被颜色网格、depthOnly 遮挡体、小窗平涂、棱线共用，`dispose()` 重复调用无害），再 `scene.remove` / `pScene.remove`，最后 `dashGroups.length = 0` / `dashOccluders.length = 0` / `solidMeshes.length = 0` / `vertexPoints = null`。

- `dashGroups` 里的隐藏线组、`dashOccluders` 里的 depthMesh 都是 `solidGroup` 的子节点（3412/3417 行的 `solidGroup.add`），随组离开场景，数组清空后 `setMainHiddenLineMaterial`（2731）与 `applyDashedState`（2832-2833）不会再摸到旧对象。
- `solidMeshes` 只在 2158/2170/2581/2981/3005/3392 被遍历或填充，没有别的持久引用；`mesh.userData.colorGeometry` 是挂在已丢弃 mesh 上的指针，随 mesh 一起被 GC。
- `vertexPoints` 是 `solidGroup` 的子节点（3470），traverse 已释放其几何。
- `placementGhost` 不在 clearGroups 范围内，但它在 `startPlacement`（3564-3568）和 `stopPlacement`（3621-3625）里各自 `remove + geometry.dispose + material.dispose`，没有泄漏点。
- 结论：无悬垂引用。唯一的近似遗漏是 `projGroup` 里 `EdgesGeometry` 与 solidGroup 的那份不是同一实例（3404 vs 3428 各 new 一次），但两侧都在各自 traverse 里，不漏。

### B. shapeFaceColors 是否有界

- 正常路径有界：键只有 `currentShape` 与历史 shape id（3363-3364、5773），上限是 `SHAPE_DEFS` 的形状数；每个值是按面组写入的颜色数组，长度受该形状面组数约束（`applyFaceColorToMesh` 用 `groupIndex` 下标写，2149-2154）。
- 无界入口只有一个：`restoreState` 的导入路径（见优化 5），键数由工程文件决定。工程文件有 32 MB 上限（5834），所以是「受文件大小约束」而不是硬上限。补丁 13 加上白名单后与正常路径一致。
- 没有清理路径：`shapeFaceColors` 从不清除单键，切换形状会累积历史形状的调色板 —— 这是特性（切回去要保留颜色），不是泄漏。

### C. dUndo 快照是否持有已释放对象

- **原实现会**：`{type:'add', obj}`、`{type:'del', obj}`、`{type:'clear', objs:[...]}` 三种记录都直接存对象引用。所以「删除时直接 dispose」会把已释放的几何在撤销时 `dS.add()` 回场景 —— 画面显示空对象、`collectSnapCandidates` 读到 `geometry.attributes.position` 为 undefined（4104 有守卫，不崩，但功能静默失效）。这就是不能只加 dispose、必须同时改 dUndo 结构的原因。
- 补丁 1/5/6/7/8 之后：`type:'add'` 记录仍是活对象（它在 `dObjs` 里，本来就该活着），`del` / `clear` 记录只带 `{obj, src, trs}`。这里必须诚实说清楚：`obj` 仍是那条已释放对象的引用，它的唯一用途是让 `designRetarget` 把更早的 `add` 记录改指到重建出来的新对象。
- 那条引用不碰 GPU：`geometry.dispose()` 已经把缓冲交还给渲染器并摘掉 GPU 侧资源，残留的只是 CPU 侧顶点数组（线段 2 几何共 6+6 float，圆 128 个顶点 384 float，点 3 float）。记录上限 500 条（4642 行 `splice`），被弹出或淘汰即随记录消失，所以是「受 dUndo 上限约束的 JS 引用」，不是无界泄漏。
- 真正要命的那种情况（撤销时把已 dispose 的几何重新 `dS.add()` 回场景）在补丁后不会再出现：`del` / `clear` 一律走 `rebuildDesignObject` 新建对象，`add` 走的是活对象。
- 补丁后 `type:'add'` 的 `obj` 也做了一次重定向风险处理：`clear → undo` 之后对象换了实例，靠 `designRetarget` 按 `obj` 身份改写旧记录，否则再撤销一次会留下克隆。
- `dConnPicks` 存的是 `designAnchorOf` 新造的 Vector3 快照，不持有对象；`dSnapCandidates` 同理。

---

## 自检（实测，不是估计）

1. 锚点唯一性：脚本直接解析本文件的 13 对 ```html 围栏，按顺序对 `integrated.html` 副本做字符串替换，逐条断言「原文出现且仅出现 1 次」。目标文件是纯 LF（6181 个 `\n`，无 `\r`），锚点未做任何换行归一化。
2. 打包：把替换后文件的 `<script type="module">` 主体抽出为 `app.mjs`（5137 行），用本地 `build/node_modules/esbuild`（0.25）`--bundle --format=esm --external:three --external:three/addons/*`，再 `node --check` 复核。
3. 幂等：node 脚本用本地 `three@0.160` 真建对象，把本文件补丁 1 里的 `disposeDesignMaterial` / `disposeDesignObject` 原文抽出来执行两次，覆盖共享材质、共享贴图、`material: [m1, m2]` 数组、`null` / `{}` 入参。
4. 撤销重建往返：同一脚本另跑一轮，验证线段/圆/点「建 → 位移缩放 → dispose → 按 dUndo 记录重建」后几何与变换逐点一致，以及 `designRetarget` 把更早的 `add` 记录改指新对象。

实测输出：

```
PAIRS 13  APPLIED 13
APP.MJS 5137 lines
esbuild exit=0   bundle 171692 bytes
node --check exit=0

## 幂等 / 共享材质
PASS 1 首次返回 true
PASS 1 二次返回 false（幂等）
PASS 1 线段 geometry 释放 1 次
PASS 1 端点 geometry 释放 1 次
PASS 1 独占 PointsMaterial 释放 1 次
PASS 1 共享 dLineMat 未被释放  got 0
PASS 1 共享 pointTex 未被释放  got 0
PASS 1 从父节点摘除
PASS 2 数组材质 首次 true / 二次 false
PASS 2 独占材料各释放 1 次
PASS 2 数组里的共享 dMatSel 未释放
PASS 3 null / {} / 数组材料不抛错
PASS 4 六个共享材质全部 0 次 dispose
RESULT ALL PASS (13/13)

## 撤销重建往返
PASS 1 重建对象存在
PASS 1 变换还原 position / scale
PASS 1 几何还原两端点  x0=0 x1=2
PASS 2 圆顶点数一致  384 vs 384
PASS 2 圆顶点逐点一致
PASS 3 点几何还原 / 变换还原
PASS 4 add 记录已改指新对象
PASS 5 重建对象不共享 geometry
RESULT ALL PASS (12/12)
```

补丁后副本：6181 → 6322 行，仍是纯 LF，`\r` 0 个；目标文件全程只读，mtime 未变。
