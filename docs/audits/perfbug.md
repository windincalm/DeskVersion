# 正投影视图台_融合版.html —— 隐藏问题取证报告

审计对象：`C:\Users\Administrator\Downloads\正投影视图台_融合版.html`（实测 5584 行 / 202,897 字节；你说 5589 行，差的几行是 `</script></body></html>` 尾行计数口径）
审计方式：`grep` 全量定位 → 逐处 `read` 上下文核对。**被审计文件未作任何修改**，只写本报告。
下文所有"grep 命中"均为真实命令输出，行号可直接对着文件核。

---

## 一、资源与监听器清单表

| 类别 | 数量 | 证据位置（行号） |
|---|---|---|
| **`new THREE.WebGLRenderer` 字面创建点** | **4 处** | 1260（主）、1750（小窗工厂，在 `PLATES.forEach` 内 → ×4）、3813（设计窗 `dR`）、5438（图纸 `sheetRenderer`） |
| **运行时 WebGL 上下文实例** | **7 个** | 首屏即 **5 个**（主 1 + 小窗 4）；打开设计窗 +1，打开图纸 +1 |
| **`renderer.dispose()`** | **0 处** | `grep "\.dispose\("` 共 10 处：2644、3151、3156、3386、3387、3393、3443、3444、3997、4080、4081、4163 —— 全是 geometry/material，**没有一处针对 renderer** |
| **`preserveDrawingBuffer:true`** | **5 个上下文** | 1750（×4 小窗）、5442（图纸） |
| **`antialias:true`** | **7 个上下文（全部）** | 1260、1750、3813、5440 |
| **`setPixelRatio`** | **4 个调用点 / 7 个上下文** | 1261、1751、3814、5467；上限统一硬编码 `Math.min(dpr,2)` |
| `addEventListener` 字面调用点 | **100 处** | 其中挂在工厂/循环里的会放大：`VIEWS`×6（4849）、`SHAPE_DEFS`×6（4860）+×6（4877）、`PLATES`×4（1761）、`snapKinds`×6（3731）、`transformModes`×3（2477）、色板 ×N（2161）、绘图章节×4（3621）、绘图平面×3（3637）、工具×3（3703）、模式×3（3756）、停靠分组×N（4973）→ **实际绑定约 150+ 个** |
| **`document` 级监听** | **7 个** | `keydown` ×**5**（3005、3022、4644、4977、5398）、`contextmenu` ×1（2172）、`visibilitychange` ×1（4839） |
| **`window` 级监听** | **2 个，全是 `resize`** | 4643、4822 |
| `pointerdown/move/up/cancel` | **21 处字面绑定** | `renderer.domElement` 5（2270、2275、2287、3505、3511）、`gizmoRotate` 4（2488、2495、2535、2536）、`gizmoScale` 4（2511、2523、2537、2538）、`wheelDisc` 4（2233、2241、2251、2252）、`dR.domElement` 3（3861、3862、3863）、`sheetOverlay` 1（5560） |
| `wheel` / `contextmenu`（本文件自己挂的） | `wheel` **0 处**；`contextmenu` **2 处** | `wheel` 全来自 OrbitControls 内部；`contextmenu` 在 2172（document）、3598（overlay） |
| **`removeEventListener`** | **0 处** | 全文件零命中 |
| **`requestAnimationFrame`** | **16 处命中** → **1 个自递归主循环** + **2 条 xray 淡入链** + **13 个一次性回调** | 主循环 4830→4831；淡入链 2758→2767/2783、2932→2940/2947；一次性：2122、2146、3864、4587、4820、4953、4970、5250、5259、5447、5582 |
| **`setInterval`** | **0 处** | 零命中，无长跑定时器残留 |
| **`setTimeout`** | **3 处，全部 ≤1400ms** | 4588（60ms）、4940（1400ms）、5298（1200ms） |
| **`ResizeObserver`** | **5 个实例，0 次 `disconnect()`** | 4824（`wrap3d`）+ 4825（4 个 `p.canvasWrap`），回调同一个 `scheduleResize` |
| OrbitControls / TransformControls | **3 + 1** | 1294、1295、1314 —— **前三个全挂在同一个 `renderer.domElement` 上**；3849（`dT`） |
| `try/catch` | **25 处**，其中**静默吞掉 15 处** | `/* ignore */` 13 处：1401、1417、1428、1668、1678、2148、2238、2249、2483、2492、2520、5352、5364；中文注释式 2 处：1703、1716 |

---

## 二、清单 1–8 逐条结论（哪些干净、哪些有雷）

| # | 检查项 | 结论 | 见条目 |
|---|---|---|---|
| 1 | renderer 数量 / dispose / pDB+AA+DPR 组合 | **7 个上下文，0 释放；5 个带 pDB 且全部开 AA** | 1、13 |
| 2 | 监听器清点 / 重复绑定 / 移除 / 捕获回退 | 100 字面点、0 移除；**无"同一函数重复挂"**（`refreshDesignHistory` 每次重建节点，旧节点随 `innerHTML=''` 丢弃，不泄漏）；**指针捕获失败无回退** | 9、10 |
| 3 | rAF / 定时器 / visibilitychange | 主循环**无重复启动**（`xrayFadeRAF` 有 token + `cancelAnimationFrame`，写得对）；**主循环空转**；`running=false` 只挡住本帧渲染，rAF 链照跑 | 2 |
| 4 | history / dUndo / snap / dObjs / solidMeshes / dashGroups / shapeFaceColors | `history` 有 `HISTORY_MAX=60`（5003、5238）；`solidMeshes`/`dashGroups` 在 `buildShape` 里 `length=0`（3176-3177）并有 `clearGroups()` 兜底（3149-3160，**几何全 dispose、材质全共享，这段是干净的**）；**`dObjs`/`dUndo` 删除路径不 dispose**；**`shapeFaceColors` 只按 6 个 `SHAPE_DEFS.id` 建键（3184、5131）→ 有界，不是泄漏** | 3、12 |
| 5 | 除零 / NaN / number 输入 | `#dimScale` 是唯一 `type=number`（931），`Number.isFinite(v)&&v>0` 不合法就 `syncDimUI()` 回滚（1640-1644），`clampMmPerUnit` 有 `Number.isFinite`（1386-1390）→ **这条干净，不编**；`getFitRadius` 有 `Math.max(1.2,…)` 下限（3072）；`fit2DCamera` 有 `w<=0||h<=0` 早退（2791） | 11 附注 |
| 6 | 兼容性 | `structuredClone` 0、`OffscreenCanvas` 0、`async/await` 0（没有能漏 catch 的 async）；`ResizeObserver` 有特性判断（4823）；**`aspect-ratio` 三处无降级 → 旧内核整块塌陷**；`accent-color`（225、232）/`:focus-visible`（十余处）仅观感降级 | 7 |
| 7 | 静默失败 | 15 处静默吞错；**WebGL 创建失败零兜底**；**工程恢复失败后立刻被空白工程覆盖** | 6、1 |
| 8 | 首次加载 | `buildShape('box')` 在 5565，而 `loop()` 在 4840 就已自启动并**同步渲染了一帧**，此刻 `resize()` 还没跑 | 4 |

> **字体这条是干净的，不上条目**：全文件只用系统字体栈（26 行 `"PingFang SC","Hiragino Sans GB","Microsoft YaHei",…`；55/109/126 行等用 `ui-monospace, Consolas`），**没有 `@font-face`、没有 `document.fonts`**，尺寸文本走 SVG `text`（1504-1520）不测字宽，所以不存在 webfont 迟到导致的尺寸抖动。

---

## 三、条目

### [必修] 1. 首屏就建 5 个 WebGL 上下文、全局 7 个永不释放，创建失败零兜底

- **证据**
  - 主上下文：`1260: const renderer = new THREE.WebGLRenderer({ antialias:true });`
  - 小窗在 `PLATES.forEach` 里**无条件建上下文**，不管用户看不看小窗：
    ```js
    1733: PLATES.forEach(p => {
    ...
    1750:   const r = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
    1751:   r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    1752:   r.setClearColor(0x000000, 0);
    1753:   cv.appendChild(r.domElement);
    ```
    `PLATES`（1726-1731）4 项 → 这一处 `new` 运行时产生 **4 个**上下文。
  - 设计窗 `3813: dR = new THREE.WebGLRenderer({ antialias:true });`
  - 图纸 `5438: sheetRenderer = new THREE.WebGLRenderer({ canvas: sheetCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });`
  - `grep "webglcontextlost|webglcontextrestored|isContextLost|WebGL2|WebGL1"` → **0 命中**；全文件无 `renderer.dispose()`。
  - 1244–1263 之间**没有任何 `try`** 包住 1260；1750、3813、5438 同样裸露。
  - `.plates` 在媒体查询里只改列宽（268、761），**从不 `display:none`** → "窄屏就不建小窗"这个假设不成立。
- **影响**
  - 老集显 / 远程桌面（RDP 走 SwiftShader 软渲染）/ 关了 3D 加速的浏览器：第 2、3 个 `new WebGLRenderer` 就抛 `Error creating WebGL context.`。因为它在 `<script type="module">` 顶层，**异常直接终止整个模块**——页面剩静态骨架，所有按钮全死，**一句提示都没有**。用户看到的是"打开就白屏 / 点哪都没反应"。
  - 即使创建成功：`preserveDrawingBuffer:true` 让每个小窗每帧多保一份完整 RGBA backbuffer，`antialias:true` 再加一份 MSAA 缓冲，5 个上下文 × 2x DPR。RDP/集显上直接吃满显存带宽；一旦浏览器回收上下文，画面永久停在最后一帧。
- **修法**：①创建加兜底并给可见提示；②小窗懒创建（只有 `live` 那个启动即建，导出 PNG 要用它）；③全局挂 `webglcontextlost`（事件不冒泡，必须捕获阶段）。

```html
// 补丁 1a —— 锚点唯一：1260 行这一句，改成 let + try
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias:true });
} catch (err) {
  showWebGLFallback('创建主视口 WebGL 上下文失败。' + (err && err.message ? err.message : ''));
  throw err;                       // 提示已经给出，此处结束启动，不留点了没反应的尸体
}
```

```html
// 补丁 1b —— 锚点唯一：贴在 1263 行 wrap3d.appendChild(renderer.domElement); 之后
function showWebGLFallback(reason){
  if (document.getElementById('webgl-fail')) return;
  const d = document.createElement('div');
  d.id = 'webgl-fail';
  d.style.cssText = 'position:absolute;inset:0;z-index:99;display:flex;align-items:center;'
    + 'justify-content:center;background:#fdfcf6;color:#171c1b;'
    + 'font:13px/1.8 "Microsoft YaHei","PingFang SC",sans-serif;padding:28px;text-align:center;white-space:pre-line';
  d.textContent = '当前浏览器无法启用 3D 加速（WebGL 不可用）。\n' + reason
    + '\n\n可以这样试：\n1. 更新显卡驱动；\n2. 浏览器设置里打开“使用硬件加速/图形加速”；\n'
    + '3. 远程桌面下软件渲染受限，请换本机直接打开；\n4. 换用最新版 Chrome / Edge。';
  (document.querySelector('.stage') || document.body).appendChild(d);
}
/* webglcontextlost 不冒泡，必须捕获阶段才收得到 */
document.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  showWebGLFallback('WebGL 上下文已丢失（显存不足或被系统回收）。刷新页面可恢复。');
}, true);
```

```html
// 补丁 1c —— 锚点唯一：把 1750-1757 这 8 行换成下面 3 行
  p.el = box;
  p.canvasWrap = cv;
  p.renderer = (p.type === 'live') ? makePlateRenderer(cv) : null;   // 只有“当前视向”启动即建
```

```html
// 补丁 1d —— 锚点唯一：贴在 1766 行 PLATES.forEach 收尾 }); 之后、/* ========== 材质 / 状态 ========== */ 之前
function makePlateRenderer(cv){
  try {
    const r = new THREE.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    cv.appendChild(r.domElement);
    return r;
  } catch (err) {
    showWebGLFallback('创建小视口 WebGL 上下文失败。');
    return null;
  }
}
function ensurePlateRenderer(p){
  if (!p.renderer) p.renderer = makePlateRenderer(p.canvasWrap);
  return !!p.renderer;
}
```

```html
// 补丁 1e —— 锚点唯一：4702-4707 的 renderPlate 开头
function renderPlate(p){
  const w = p.canvasWrap.clientWidth;
  const h = p.canvasWrap.clientHeight;
  if (w <= 0 || h <= 0) return;
  if (!p.renderer && !ensurePlateRenderer(p)) return;

  p.renderer.setSize(w, h, false);
```

```html
// 补丁 1f —— 锚点唯一：4898 行这一句（`const plate = PLATES.find(p => p.id === view2D);` 全文件仅此 1 处）
// 原文（4897-4900）：
//   if (is2D && view2D){
//     const plate = PLATES.find(p => p.id === view2D);
//     if (!plate) return;
//     src = plate.renderer.domElement;
  if (is2D && view2D){
    const plate = PLATES.find(p => p.id === view2D);
    if (!plate || !plate.renderer) return;   // 懒创建后可能还没建，直接退出而不是抛错
    src = plate.renderer.domElement;
```
> `makePlateRenderer` 用函数声明写在 `PLATES.forEach` 之后也能用（模块作用域内函数声明提升），不用调整顺序。

---

### [必修] 2. 主循环无条件 60fps，且每帧重建一次 SVG 尺寸标注 DOM

- **证据**
  ```js
  4829: let running = true;
  4830: function loop(){
  4831:   requestAnimationFrame(loop);
  4832:   if (!running) return;
  4833:   if (is2D) controls2D.update();
  4834:   else if (!fixedMode) controls.update();
  4835:   drawMainDimensions();                              // ← 每帧
  4836:   renderer.render(scene, is2D ? camera2D : camera);  // ← 每帧
  4837:   if (window.__designOpen) renderDesign();           // ← 设计窗开着就每帧再整屏渲一次
  4838: }
  4840: loop();
  ```
  `drawMainDimensions` 一进来就清空并重建整棵 SVG（1575-1611）：
  ```js
  1575: function drawMainDimensions(){
  1576:   if (!dimLayer) return;
  1577:   clearSvg(dimLayer);                        // while(firstChild) removeChild —— 每帧
  1578:   if (!is2D || !dimensionsOn || !view2D || !solidGroup){
  1579:     dimLayer.style.display = 'none';         // 每帧写一次 style → 每帧样式重算
  1580:     return;
  1581:   }
  1589:   dimLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
  1604:   drawDimensionSet(dimLayer, bounds, {...}, {...});   // 每帧 appendChild 几十个节点
  ```
  没有脏标记：`grep "dirty|needsRender|invalidat"` 只命中 `fitRadiusDirty`（3061、3063、3073），与渲染循环无关。
- **影响**
  - 三维静止也持续 60fps 全屏 `render()`：笔记本风扇起转、掉电快、RDP 下画面抖。
  - 进二维标准视图后，**每帧**拆掉再重建几十个 SVG 节点 + 每帧写 `viewBox`/`display`：主线程被样式重算和布局吃掉，滚轮缩放明显掉帧。
  - 打开"图形设计"窗后每帧 **两次全屏 draw**（主视口被遮罩盖着照样渲），纯浪费。
- **修法**：用 `OrbitControls.update()` 的返回值（阻尼是否还在动）判断相机变化，加一个全局脏标记兜住几何/材质/标注变化；`drawMainDimensions` 用签名比对，只在真变化时重建。

```html
// 补丁 2a —— 锚点唯一：整体替换 4830-4838 的 loop
let frameDirty = true;
function invalidate(){ frameDirty = true; }

function loop(){
  requestAnimationFrame(loop);
  if (!running) return;

  let camMoved = false;
  if (is2D) camMoved = controls2D.update();
  else if (!fixedMode) camMoved = controls.update();

  const designOpen = !!window.__designOpen;
  if (!frameDirty && !camMoved && !designOpen) return;   // 真·空闲：不画、不碰 DOM

  frameDirty = false;
  drawMainDimensions();
  renderer.render(scene, is2D ? camera2D : camera);
  if (designOpen) renderDesign();
}
```

```html
// 补丁 2b —— 锚点唯一：替换 1575-1577 三行
let dimLastKey = '';
function drawMainDimensions(){
  if (!dimLayer) return;
  const dimKey = [
    is2D, dimensionsOn, view2D, mmPerUnit,
    wrap3d.clientWidth, wrap3d.clientHeight,
    camera2D.position.x.toFixed(4), camera2D.position.y.toFixed(4), camera2D.position.z.toFixed(4),
    camera2D.zoom.toFixed(4),
    controls2D.target.x.toFixed(4), controls2D.target.y.toFixed(4), controls2D.target.z.toFixed(4),
    fitRadiusCache.toFixed(4)
  ].join('|');
  if (dimKey === dimLastKey) return;      // 完全没变：连 clearSvg 都不做
  dimLastKey = dimKey;
  clearSvg(dimLayer);
```
> 落地要点：`invalidate()` 必须加到这些函数末尾（否则画面会停住）——`buildShape` 收尾（3283 之后）、`syncProjections`、`applyDashedState`（2672）、`refreshFaceColorBuffer`（2826）、`setXray`（2729）、`setProjectionMode`（1346）、`applyTransformSnapshot`（5107）、`clearDesign` / `applyDesign`。回归清单：切几何体、拖 gizmo、切投影、调颜色、滚轮缩放、进出二维。

---

### [必修] 3. 设计窗删除/清空/重置对象不 dispose，显存只涨不落

- **证据**
  - 每个线段、每个点都 **new 一份独占材质**：
    ```js
    4267: function makeDesignLine(a, b){
    4268:   const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    4269:   const line = new THREE.LineSegments(geo, dLineMat);
    4271:   const ends = new THREE.Points(
    4272:     new THREE.BufferGeometry().setFromPoints([a, b]),                     // ← 第 2 个几何
    4273:     new THREE.PointsMaterial({ map:pointTex, color:0xffffff, size:9, ... }) // ← 独占材质
    4274:   );
    4275:   line.add(ends);
    ```
    `makeDesignPoint`（4295-4303）同样是 1 几何 + 1 独占 `PointsMaterial`。
  - 删除路径只从场景摘掉，不释放：
    ```js
    4386: function deleteSelectedDesign(){
    4387:   if (!dSel) return;
    4388:   dT.detach();
    4389:   dS.remove(dSel);                        // ← 没有 dispose
    4390:   dUndo.push({ type:'del', obj:dSel });   // ← 引用还被永久钉在 dUndo 里
    ```
    ```js
    4415: function clearDesign(){
    4422:   dObjs.forEach(o => dS.remove(o));       // ← 没有 dispose
    4423:   dObjs = []; dSel = null;
    ```
    ```js
    4428: function resetDesignContent(){
    4433:   if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
    4434:   dObjs.forEach(o => dS.remove(o));       // ← 没有 dispose
    4435:   dObjs = [];
    4438:   dUndo = [];                             // ← 只丢引用，GL 缓冲没删
    ```
  - 全文件 10 处 `.dispose()` 全落在 `solidGroup`/`projGroup`/预览体/`dSnapDots`/`dPlaneMesh` 上，**没有一处**作用于 `dObjs` 里的对象。
- **影响**：用户画一堆线 → 不满意 → 清空 → 再画 → 再清空。每轮上百个 `BufferGeometry` 的 VBO 留在 GPU（three 不会因为 JS 对象被 GC 就 `deleteBuffer`），`dUndo` 的 `clear` 快照还把它们钉在 JS 堆里。连续画十几分钟，显存 + 内存双涨，最终表现为**页面越来越卡，直到上下文被回收 → 白屏**（此时又没有条目 1 的兜底）。
- **修法**：统一释放函数，共享材质别误杀，接到三条删除路径上。

```html
// 补丁 3a —— 锚点唯一：贴在 4304 行 makeDesignPoint 收尾 } 之后
/* 设计场景里只有这 5 个材质是共享的，其余都是 per-object（4273 / 4300 各 new 一份） */
const SHARED_DESIGN_MATS = new Set([dMat, dMatSel, dLineMat, dLineMatSel, dLineMatHover]);
function disposeDesignObject(o){
  if (!o) return;
  o.traverse(n => {
    if (n.geometry) n.geometry.dispose();
    if (n.material && !SHARED_DESIGN_MATS.has(n.material)) n.material.dispose();
  });
}
```

```html
// 补丁 3b —— 锚点唯一：deleteSelectedDesign 里 4389 那一行之后补一句
  dS.remove(dSel);
  dUndo.push({ type:'del', obj:dSel });
  disposeDesignObject(dSel);          // ← 显存在这一刻还回去
```

```html
// 补丁 3c —— 两处（4422、4434）都把这个 forEach 换成带释放的版本
  dObjs.forEach(o => { dS.remove(o); disposeDesignObject(o); });
```
> 取舍：`del` 型 undo 依赖对象还活着。要支持"删了还能撤销"，就把 `dUndo` 的 `del` 条目改存**重建参数**（起止点/圆心半径）；否则按上面"删即释放、不可撤销"。不要保留现在这种"既不释放、也没重建参数"的中间态。

---

### [必修] 4. `loop()` 在解析阶段先自渲染一帧，此刻缓冲还是 300×150，`buildShape` 也还没跑

- **证据**
  - 主渲染器从创建到首次渲染**中间没有任何 `setSize`**：`grep "setSize"` 全量 5 处 —— `dT.setSize(0.85)`（3850，TransformControls 手柄大小，无关）、4535、4707、**4805（在 `resize()` 里）**、5468。主渲染器只靠 4805 拿到真实尺寸。
  - `resize()` 调用点只有：4818 `scheduleResize`、4953、4970、**5583（启动 rAF 里）**。
  - 而 `loop()` 是**直接调用**的：
    ```js
    4839: document.addEventListener('visibilitychange', () => { running = !document.hidden; });
    4840: loop();          // ← 解析到这一行就同步执行：rAF 排一帧，然后立刻 renderer.render()
    ```
    此刻还没执行到 5565 `buildShape('box')`、5582 的启动 rAF：
    ```js
    5565: buildShape('box');
    5582: requestAnimationFrame(() => {
    5583:   resize();
    5584:   initProjectHistory();
    5585:   updateReadout();
    5586: });
    ```
    4840 注册的 rAF 回调排在 5582 注册的**前面**（同帧按注册顺序），且 4840 里那句 `renderer.render` 是同步执行的 → 第一帧渲在 `600×300`（three 默认画布 300×150 × DPR 2）上，紧接着 `resize()` 重分配把缓冲**清空**。
- **影响**
  - 画布 CSS 是 `canvas{width:100%;height:100%}`（51 行），缓冲只有 300×150 → 拉伸成整屏的模糊块；`resize()` 一重设就清空，于是用户看到的第一个画面是**一块空白底色**，然后模型突然出现。
  - 弱机上 `buildShape('box')`（含 12 次 `buildHiddenLineGroup` 边链重建，2632-2656）本身有耗时，这段白屏会被拉长到肉眼可辨。
  - 若上次工程在 `initProjectHistory()` 里恢复：首帧白 → 闪一下默认 box → 再变用户模型，观感是"页面在抽"。
- **修法**：别在解析途中自启动循环，把 `loop()` 挪进启动 rAF，让"有尺寸、有模型"发生在第一帧渲染之前。

```html
// 补丁 4a —— 锚点唯一：4839-4840 两行
document.addEventListener('visibilitychange', () => { running = !document.hidden; });
/* 不在解析阶段自启动：等末尾 buildShape('box') + resize() 之后再起循环 */
```

```html
// 补丁 4b —— 锚点唯一：5582-5586 启动块
requestAnimationFrame(() => {
  resize();        // 先按真实尺寸建缓冲
  loop();          // 尺寸/模型就绪后才起循环 → 首帧比例就是对的
  initProjectHistory();
  updateReadout();
});
```
> `loop()` 放在 `initProjectHistory()` 之前，是为了万一历史恢复抛错，画面也还活着。

---

### [必修] 5. 拖动时自动捕捉被双触发重算：每帧重建 BufferGeometry + 圆按 64 点 + O(n²) 交点

- **证据**
  - 两条路径，同一次拖动每帧**都命中**：
    ```js
    3854: dT.addEventListener('dragging-changed', e => { dO.enabled = !e.value; });
    3855: dT.addEventListener('objectChange', () => { if (snapEnabled) refreshSnapCandidates(); });
    ...
    4247:   if (snapEnabled && dT && dT.dragging) refreshSnapCandidates();
    ```
  - 每次 `refreshSnapCandidates` 全量重算并**销毁重建 GPU 缓冲**：
    ```js
    4003: function refreshSnapCandidates(){
    4004:   dSnapCandidates = (dS && snapEnabled) ? collectSnapCandidates() : [];
    4009:   refreshSnapDotGeometry();
    4010: }
    ...
    3997:   dSnapDots.geometry.dispose();
    3998:   dSnapDots.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    ```
  - 圆按顶点逐个造 `Vector3`（几何是 128 个点：4281 `const N = 64;` + 4289 `pairs.push(pts[i], pts[(i+1)%N])`）：
    ```js
    3927:       for (let i = 0; i < n; i++){
    3928:         const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
    3929:         world.push(v); sum.add(v);
    ```
  - 交点捕捉 **O(n²)**，每条线每次重算：
    ```js
    3944:     for (let i = 0; i < lines.length; i++){
    3945:       for (let j = i + 1; j < lines.length; j++){
    3946:         const p = segSegIntersect(lines[i][0], lines[i][1], lines[j][0], lines[j][1]);
    3947:         if (p) pushSnapPoint(list, p, '交点');
    ```
  - `pushSnapPoint` 自身还是 O(n) 线性去重（3880-3884）；`setSnapHit` 每次吸附目标变化又调一次 `refreshSnapDotGeometry()`（4019）。
- **影响**：在图形设计窗里拖点/拖线，慢机上从"跟手"退化成"拖影"。草图超过二十条线后基本拖不动，而且持续产生短命对象 → GC 频繁 → 周期性一卡一卡（很有辨识度）。
- **修法**：拖动期间捕捉重算节流到 rAF（一帧最多一次），拖动中跳过全量重算，点集复用同一个 `Float32Array` 而不是 dispose/重建。

```html
// 补丁 5a —— 锚点唯一：替换 3855 那行 objectChange 绑定
/* 拖动中不重算捕捉候选（候选集合本身不变），拖动结束再刷一次 */
dT.addEventListener('objectChange', () => {
  if (!snapEnabled) return;
  if (dT && dT.dragging) return;
  refreshSnapCandidates();
});
```

```html
// 补丁 5b —— 锚点唯一：替换 4247 单独那一行
  if (snapEnabled && dT && dT.dragging) requestSnapRefresh();
```

```html
// 补丁 5c —— 锚点唯一：贴在 4010 行 refreshSnapCandidates 收尾 } 之后
let snapRefreshRAF = 0;
function requestSnapRefresh(){
  if (snapRefreshRAF) return;                     // 一帧最多一次
  snapRefreshRAF = requestAnimationFrame(() => { snapRefreshRAF = 0; refreshSnapCandidates(); });
}
```

```html
// 补丁 5d —— 锚点唯一：整体替换 3989-3998 的 refreshSnapDotGeometry
let snapDotsAttr = null;
function refreshSnapDotGeometry(){
  ensureSnapVisuals();
  if (!dSnapDots) return;
  let n = 0;
  for (let i = 0; i < dSnapCandidates.length; i++){
    const c = dSnapCandidates[i];
    if (dSnapHitPoint && c.point.distanceToSquared(dSnapHitPoint) < 1e-8) continue;
    n++;
  }
  if (!snapDotsAttr || snapDotsAttr.count < n){
    if (dSnapDots.geometry) dSnapDots.geometry.dispose();
    snapDotsAttr = new THREE.BufferAttribute(new Float32Array(Math.max(16, n) * 3), 3);
    snapDotsAttr.setUsage(THREE.DynamicDrawUsage);
    dSnapDots.geometry = new THREE.BufferGeometry();
    dSnapDots.geometry.setAttribute('position', snapDotsAttr);
  }
  const arr = snapDotsAttr.array;
  let k = 0;
  for (let i = 0; i < dSnapCandidates.length; i++){
    const c = dSnapCandidates[i];
    if (dSnapHitPoint && c.point.distanceToSquared(dSnapHitPoint) < 1e-8) continue;
    arr[k++] = c.point.x; arr[k++] = c.point.y; arr[k++] = c.point.z;
  }
  dSnapDots.geometry.setDrawRange(0, n);
  snapDotsAttr.needsUpdate = true;
  dSnapDots.visible = snapEnabled && n > 0;
  if (dSnapCross) dSnapCross.visible = snapEnabled && !!dSnapHitPoint;
}
```

---

### [必修] 6. 工程恢复失败被静默吞掉，而且**立刻被空白工程覆盖**——用户数据当场蒸发

- **证据**
  ```js
  5328: function loadAutoSave(){
  5329:   let raw = null;
  5330:   try {
  5331:     raw = localStorage.getItem(PROJECT_KEY);
  5332:   } catch (err) {
  5333:     setProjectStatus('自动保存不可用', true);          // 读失败有提示
  5334:     return false;
  5335:   }
  5336:   if (!raw) return false;
  5337:   try {
  5338:     const data = JSON.parse(raw);
  5339:     if (!validateProjectData(data)) return false;      // ← 静默
  5340:     restoreProjectState(data);
  5341:     return true;
  5342:   } catch (err) {
  5343:     return false;                                      // ← 解析失败/字段不合法全静默吞掉
  5344:   }
  5345: }
  ```
  紧接着调用方做了**最致命的一步**：
  ```js
  5367:   projectReady = true;
  5368:   history = [captureState()];
  5371:   autoSaveProject();                                   // ← 把当前（空白/默认 box）状态写回同一个 key
  5372:   setProjectStatus(restored ? '已恢复上次工程' : '自动保存已开启', false);   // ← 中性色，读起来像一切正常
  ```
  而 `validateProjectData` 用**版本号硬等**（5090：`if (!data || data.version !== PROJECT_VERSION) return false;`）—— 只要下次把 5000 行的 `const PROJECT_VERSION = 1;` 改一改，**所有老用户的工程都会静默作废**。
  同类静默点：1417、1428、1668、5352、5364 五处 `catch { /* ignore */ }` 把"设置存不进去"完全吃掉；1678 吃掉网格开关读取失败。
- **影响**：用户昨天画的组合体，今天打开变成默认长方体，界面上写着**"自动保存已开启"**（中性色，不是错误色），而且 5371 已经把空白工程写回 `PROJECT_KEY` —— **原始数据在同一帧内被销毁，`Ctrl+Z` 也回不去**。这是本报告唯一会**永久毁数据**的条目，触发条件很现实：配额不足导致半截写入、版本号升级、手工改过存档。
- **修法**：区分"没有存档"和"有存档但读坏了"；读坏时**先备份原串**再继续，并把状态改成错误色。

```html
// 补丁 6a —— 锚点唯一：替换 5337-5345（并在函数外先声明 let lastRestoreFailed = false;）
let lastRestoreFailed = false;
...
  try {
    const data = JSON.parse(raw);
    if (!validateProjectData(data)) throw new Error('校验未通过 version=' + (data && data.version));
    restoreProjectState(data);
    return true;
  } catch (err) {
    lastRestoreFailed = true;
    /* 存档存在但不可用：先原样备份，再给红字提示，绝不静默 */
    try { localStorage.setItem(PROJECT_KEY + '.broken.' + Date.now(), raw); } catch (e) { /* 备份失败也不阻断提示 */ }
    console.warn('[project] restore failed:', err);
    return false;
  }
}
```

```html
// 补丁 6b —— 锚点唯一：替换 5371-5372
  if (!lastRestoreFailed) autoSaveProject();   // 存档坏了就别急着覆盖，等用户自己决定
  setProjectStatus(
    restored ? '已恢复上次工程'
             : (lastRestoreFailed ? '上次工程读取失败，已另存损坏副本' : '自动保存已开启'),
    lastRestoreFailed
  );
```
> 另外建议 `validateProjectData` 对 `version < PROJECT_VERSION` 做一次字段补全迁移（缺 `dimensions` 就填默认值），而不是直接判死。

---

### [必修] 7. `aspect-ratio` 无降级：旧内核上图纸 / 小窗 / 色板整块塌成 0 高

- **证据**（三处 `aspect-ratio` 都在承担**尺寸**职责，没有等价 height 兜底）
  ```css
  271:   aspect-ratio:1/1;overflow:hidden;cursor:pointer;                /* .plate 四个小窗的盒子 */
  321:   aspect-ratio:1.414/1;background:#fff;border:1px solid #676d68; /* .drawing-sheet 图纸 */
  623:   width:100%;aspect-ratio:1/1;padding:0;position:relative;        /* .color-swatch 色板格子 */
  ```
  这三个容器的子元素**全是绝对定位**，不撑高：
  ```css
  279: .plate-canvas{position:absolute;inset:0}
  325: .sheet-inner{position:absolute;inset:14px;...overflow:hidden;}
  343: .sheet-titleblock{position:absolute;z-index:4;right:18px;bottom:18px;...}
  338: .sheet-label{position:absolute;...}
  ```
  所以 `aspect-ratio` 不被支持时高度就是 0，而渲染代码正好在 0 尺寸上早退：
  ```js
  4703:   const w = p.canvasWrap.clientWidth;
  4704:   const h = p.canvasWrap.clientHeight;
  4705:   if (w <= 0 || h <= 0) return;        // 小窗永远不画
  ...
  5463:   const W = sheetInner.clientWidth;
  5464:   const H = sheetInner.clientHeight;
  5465:   if (W <= 0 || H <= 0) return;        // 图纸永远不画
  ```
- **影响**：内网还在跑的旧内核（Chromium < 88、Safari < 15、各种"兼容模式"外壳）：点"三视图图纸" → 白色遮罩弹出来，**里面什么都没有**，也不报错；四个小窗全空白；取色板是一片空白格子。用户只会认为"这功能是坏的"。
  同环境下 `accent-color`（225、232）与 `:focus-visible`（92、102、121、141、153、293、303、336、410、425、436、492、500、512、573、599、619、628、666、709、736）只退化观感：勾选框变系统蓝（可接受），**键盘焦点框完全消失**（键盘用户看不到焦点在哪）。
- **修法**：`@supports` 兜底，只加 CSS，不引任何资源。

```html
/* 补丁 7 —— 锚点唯一：贴在 291 行 .plate.is-2d-active 之前 */
@supports not (aspect-ratio: 1 / 1){
  .plate{height:0;padding-bottom:100%}
  .plate-canvas{position:absolute;inset:0}
  .color-swatch{height:22px}
}
@supports not (aspect-ratio: 1.414 / 1){
  .drawing-sheet{
    height:min(calc(94vw / 1.414), 876px, 88vh);
  }
}
/* 旧内核 :focus-visible 失效时的键盘焦点回退 */
@supports not selector(:focus-visible){
  .plate:focus, .btn:focus, .dock-tab:focus, .color-tab:focus, .color-swatch:focus,
  .tool-btn:focus, .dim-btn:focus, .projection-btn:focus, .sheet-close:focus{
    outline:2px solid #2c5c7e;outline-offset:2px;
  }
}
```
> `.drawing-sheet` 的等价高度是为了让 `#sheetInner` 的 `inset:14px` 有参照；1240×1.414≈1754 是宽度上限对应的高度上限，`min()` 里保留 `88vh` 适配矮屏。

---

### [必修] 8. 依赖 CDN importmap：断网 / 内网 / `file://` 双击直接整页死

- **证据**
  ```html
  1116: <script type="importmap">
  1117: {
  1118:   "imports": {
  1119:     "three": "https://fastly.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
  1120:     "three/addons/": "https://fastly.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
  1121:   }
  1122: }
  1123: </script>
  1125: <script type="module">
  1126: import * as THREE from 'three';
  1127: import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
  1128: import { TransformControls } from 'three/addons/controls/TransformControls.js';
  ```
- **影响**
  - 双击本地 HTML（`file://`）首次加载要去 jsdelivr 拉 3 个文件。**断网、公司代理拦外网、内网机器、CDN 抖动** → import 失败 → 整个 module 不执行 → 页面只剩静态骨架，所有按钮无响应，**界面零提示**（只有控制台一行 `Failed to fetch dynamically imported module`）。
  - 和"打成单文件 `file://` 经典脚本"这个交付目标直接冲突：现在的产物**不是单文件**，也没有离线能力。
  - `<script type="importmap">` 本身要求 Chromium ≥ 89 / Safari ≥ 16.4，旧内核连 importmap 都不认；`file://` 下 module 跨源 import 在部分内核还会被直接拦。
- **修法**：改成真正的单文件经典脚本 —— 把 `three.module.js`、`OrbitControls.js`、`TransformControls.js` 的源码内联，去掉 `type="module"`/`import`。业务代码一行都不用改：全文件只用了 `THREE.`、`OrbitControls`、`TransformControls` 三个符号（`grep "import "` 只命中上面的 1126-1128）。

```html
// 补丁 8a —— 锚点唯一：删掉 1116-1123 整块 importmap，并把 1125-1128 换成
// 内联区 1：three@0.160.0 build/three.min.js（UMD）整段
// 内联区 2：examples/js/controls/OrbitControls.js（经典脚本版）整段
// 内联区 3：examples/js/controls/TransformControls.js（经典脚本版）整段
const { OrbitControls, TransformControls } = THREE;
```

```html
// 备选 8b（不想换 UMD 时）—— 把 ESM 原文塞进 Blob URL，同样零外部请求、file:// 可用
(function(){
  const threeSrc = /* three.module.js 原文 */ '';
  const threeURL = URL.createObjectURL(new Blob([threeSrc], { type:'text/javascript' }));
  const addonSrc = {
    OrbitControls: /* … */ '',
    TransformControls: /* … */ ''
  };
  const addonURL = {};
  Object.keys(addonSrc).forEach(k => {
    addonURL[k] = URL.createObjectURL(new Blob([
      'import * as THREE from ' + JSON.stringify(threeURL) + ';\n' + addonSrc[k]
    ], { type:'text/javascript' }));
  });
  const s = document.createElement('script');
  s.type = 'module';
  s.textContent =
    'import * as THREE from ' + JSON.stringify(threeURL) + ';' +
    'import { OrbitControls } from ' + JSON.stringify(addonURL.OrbitControls) + ';' +
    'import { TransformControls } from ' + JSON.stringify(addonURL.TransformControls) + ';' +
    'window.THREE = THREE; window.OrbitControls = OrbitControls; window.TransformControls = TransformControls;' +
    'window.__boot && window.__boot();';
  document.head.appendChild(s);
})();
```
> **首选 8a**：UMD 经典脚本同时绕开 importmap 的内核门槛，和你要求的"经典脚本单文件"完全对齐。

---

### [优化] 9. gizmo 指针捕获失败没有回退：松手在窗外就"粘手"，且这次变换永远进不了撤销栈

- **证据**
  ```js
  2480: function endTransformDrag(e){
  2481:   if (!transformDrag || transformDrag.id !== e.pointerId) return;
  2482:   const el = transformDrag.type === 'rotate' ? gizmoRotate : gizmoScale;
  2483:   try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  2484:   transformDrag = null;
  2485:   pushHistory();          // ← 只有走到这儿，这次旋转/缩放才进历史
  2486: }
  2492:   try { gizmoRotate.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }   // ← 失败被吃掉
  2520:   try { gizmoScale.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  2535: gizmoRotate.addEventListener('pointerup', endTransformDrag);
  2536: gizmoRotate.addEventListener('pointercancel', endTransformDrag);
  2537: gizmoScale.addEventListener('pointerup', endTransformDrag);
  2538: gizmoScale.addEventListener('pointercancel', endTransformDrag);
  ```
  `pointerup` 只挂在 `gizmoRotate`/`gizmoScale` 自己身上，**没有 window/document 兜底**；`grep "window.addEventListener"` 只有两处 `resize`（4643、4822）。
- **影响**：在旋转环上按下、拖到面板外松手 → `pointerup` 没送到 gizmo → `transformDrag` 一直非 null → **鼠标没按键、物体却继续跟着指针转**，必须再点一下才算结束；而那次 `pushHistory()` 被跳过，**这次旋转变成了撤销不到的状态**（`undo` 回到更早状态，用户以为"撤销失灵"）。触摸板、拖到窗口外松手是高频触发姿势。
- **修法**：`endTransformDrag` 无条件挂到 window（`pointerId` 不匹配时它自己 return，成本为零），再加 `blur` 兜底。

```html
// 补丁 9a —— 锚点唯一：替换 2535-2538 四行
/* 兜底：捕获失败或松手在窗口外，也能结束拖拽并补上 pushHistory */
window.addEventListener('pointerup', endTransformDrag, true);
window.addEventListener('pointercancel', endTransformDrag, true);
window.addEventListener('blur', () => { if (transformDrag) endTransformDrag({ pointerId: transformDrag.id }); }, true);
gizmoRotate.addEventListener('pointerup', endTransformDrag);
gizmoRotate.addEventListener('pointercancel', endTransformDrag);
gizmoScale.addEventListener('pointerup', endTransformDrag);
gizmoScale.addEventListener('pointercancel', endTransformDrag);
```

```html
// 补丁 9b —— 2492 与 2520 两处静默 catch 换成带降级标记的版本（两处都要改）
try { gizmoRotate.setPointerCapture(e.pointerId); }
catch (err) { transformDrag.noCapture = true; }      // 靠上面的 window 级 pointerup 收尾
...
try { gizmoScale.setPointerCapture(e.pointerId); }
catch (err) { transformDrag.noCapture = true; }
```

---

### [优化] 10. 三个 OrbitControls 挂在同一块 canvas 上，两个永久 disabled 也从不销毁；resize 走两条并行通道

- **证据**
  ```js
  1294: const perspectiveControls = new OrbitControls(perspectiveCamera, renderer.domElement);
  1295: const obliqueControls = new OrbitControls(obliqueCamera, renderer.domElement);
  1309: obliqueControls.enabled = false;
  1314: const controls2D = new OrbitControls(camera2D, renderer.domElement);
  1321: controls2D.enabled = false;
  ```
  `grep "removeEventListener"` → **0 命中**，也没有任何 `*.dispose()` 作用于这三个 controls。每个 OrbitControls 都在 `domElement` 上挂自己的 `pointerdown/pointermove/pointerup/pointercancel/contextmenu/wheel` → 这块 canvas 上有 **3 套**同类监听（常驻只有 1 套生效，靠 `syncOrbitEnabled()` 1329-1333 切 `enabled` 屏蔽）。
  resize 两条通道：
  ```js
  4643: window.addEventListener('resize', () => { if (dOpen){ resizeDesign(); renderDesign(); } });
  4822: window.addEventListener('resize', scheduleResize);
  4823: if (window.ResizeObserver){
  4824:   new ResizeObserver(scheduleResize).observe(wrap3d);
  4825:   PLATES.forEach(p => new ResizeObserver(scheduleResize).observe(p.canvasWrap));
  4826: }
  ```
  5 个 observer 全指向同一个 `scheduleResize`，而 `resize()` 里还会 `renderPlates()` → 4 次小窗全屏渲染（4812）。
- **影响**：拖窗口 / 开合停靠面板时，`window.resize` 与 5 个 ResizeObserver 竞争，`scheduleResize` 靠 `cancelAnimationFrame`（4819）尚能收敛，但**每帧仍重渲 4 个小窗 + 主视口**（4812 + 4814），拖动窗口时整页发飘。三套 controls 属于纯开销与可读性负担（按下鼠标时三套 handler 全部进场，然后再早退）。
- **修法**：resize 通道收敛成一个 observer。

```html
// 补丁 10a —— 锚点唯一：替换 4822-4826
window.addEventListener('resize', scheduleResize);
if (window.ResizeObserver){
  /* 一个 observer 观察全部目标，比 5 份实例省事也更容易收敛 */
  const ro = new ResizeObserver(() => scheduleResize());
  ro.observe(wrap3d);
  PLATES.forEach(p => ro.observe(p.canvasWrap));
}
```
> 4643 那条保持原样：它管的是设计窗自己的 renderer，不宜由 `scheduleResize` 代劳。

---

### [优化] 11. 滑杆 `input` 每次都同步写整份工程到 localStorage

- **证据**
  ```js
  2708: function setXrayTransparency(value){
  ...
  2721:   if (projectReady && !isRestoring) autoSaveProject();     // ← 每次 input 都存
  3002: xrayTrans.addEventListener('input', () => setXrayTransparency(xrayTrans.value));
  5213: function autoSaveProject(){
  5214:   if (!projectReady || isRestoring) return;
  5215:   try {
  5216:     localStorage.setItem(PROJECT_KEY, JSON.stringify(captureProjectState()));   // ← 同步全量序列化 + 同步写盘
  ```
  `captureProjectState` → `captureState` 里含 `sketch.segments` / `sketch.points` 全量数组（5071）。
- **影响**：把"透视透明度"滑杆从 40 拖到 95 是 55 个 `input` 事件 → **55 次完整 JSON 序列化 + 55 次同步 localStorage 写**。草图长一点每次序列化就是毫秒级，滑杆直接拖不动、画面卡住。同类"一动就整份存"的还有 `setDimensionsOn`（1418）、`setDashed`（2693）、`setXray`（2784）。
- **修法**：节流/防抖到 400ms。

```html
// 补丁 11a —— 锚点唯一：替换 2721 单独那一行
  if (projectReady && !isRestoring) scheduleAutoSave();     // 拖动中不写盘
```

```html
// 补丁 11b —— 锚点唯一：在 5213 行 function autoSaveProject(){ 之前插入调度器
let autoSaveTimer = 0;
function scheduleAutoSave(){
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => { autoSaveTimer = 0; autoSaveProject(); }, 400);
}
```
> `setDimensionsOn`（1418）、`setDashed`（2693）、`setXray`（2784）里的 `autoSaveProject()` 同样换成 `scheduleAutoSave()`；`pushHistory` 里那两处换成 `scheduleAutoSave()` 可与条目 12 一起做。

---

### [优化] 12. `pushHistory` 每次对同一份状态做两遍 `JSON.stringify`，历史里还压着 60 份全量快照

- **证据**
  ```js
  5228: function pushHistory(){
  5229:   if (!projectReady || isRestoring) return;
  5230:   const state = captureState();
  5231:   const serialized = JSON.stringify(state);
  5232:   if (historyIndex >= 0 && JSON.stringify(history[historyIndex]) === serialized){   // ← 第 2 遍
  5233:     autoSaveProject();
  5234:     return;
  5235:   }
  5236:   history = history.slice(0, historyIndex + 1);       // ← 每次全量复制数组
  5237:   history.push(state);
  5238:   if (history.length > HISTORY_MAX) history.shift();
  5239:   historyIndex = history.length - 1;
  5240:   updateHistoryUI();
  5241:   autoSaveProject();                                  // ← 再序列化一遍写盘
  5242: }
  ```
  `HISTORY_MAX = 60`（5003）；`captureState` 含 `sketch.segments.slice()` / `sketch.points.slice()`（5071）。
- **影响**：一次"切几何体"触发 `stringify(state)` + `stringify(上一条)` + `stringify(整份工程)` = **三遍全量序列化**，外加一次同步 localStorage 写和一次数组复制。草图几万个坐标时（画 500 段线 = 3000 个数，乘 60 份快照 ≈ 18 万数常驻），单次操作停顿几十毫秒，连续点几何体按钮就是"一顿一顿"。
- **修法**：缓存当前快照的序列化结果，去掉第二次 stringify。

```html
// 补丁 12a —— 锚点唯一：替换 5228-5242
let historySerCache = '';                     // 当前 history[historyIndex] 的序列化缓存
function pushHistory(){
  if (!projectReady || isRestoring) return;
  const state = captureState();
  const serialized = JSON.stringify(state);
  if (historyIndex >= 0 && historySerCache === serialized){
    scheduleAutoSave();
    return;
  }
  history = history.slice(0, historyIndex + 1);
  history.push(state);
  if (history.length > HISTORY_MAX) history.shift();
  historyIndex = history.length - 1;
  historySerCache = serialized;               // 复用这一遍结果
  updateHistoryUI();
  scheduleAutoSave();
}
```

```html
// 补丁 12b —— 必须在 undo()/redo() 末各补一句（5244-5260），否则去重比较和实际栈不一致
  historySerCache = JSON.stringify(history[historyIndex]);
```

---

### [可选] 13. 图纸渲染每次 `setPixelRatio + setSize` 重分配，2x DPR 下建超大缓冲，关闭也不释放

- **证据**
  ```js
  5461: function renderSheet(){
  5467:   sheetRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  5468:   sheetRenderer.setSize(W, H, false);        // ← 每次渲染都设一次
  5438:   sheetRenderer = new THREE.WebGLRenderer({ canvas: sheetCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  ```
  ```css
  320:   position:relative;width:min(94vw,1240px,calc(88vh * 1.414));
  321:   aspect-ratio:1.414/1;
  324: .sheet-inner{position:absolute;inset:14px;...}
  ```
  → 1240 宽图纸内区约 1212×849 CSS px，DPR 2 时缓冲约 **2424×1698**，带 `preserveDrawingBuffer` + `antialias`。关闭只改可见性：
  ```js
  5453: function closeSheet(){
  5454:   if (!sheetOpen) return;
  5455:   sheetOpen = false;
  5456:   sheetOverlay.hidden = true;
  5457:   stageEl.classList.remove('sheet-active');
  ```
  且它被 `resize()` 反复触发（`4814: if (sheetOpen) renderSheet();`），`undo/redo` 也各 `requestAnimationFrame(renderSheet)`（5250、5259）。
- **影响**：DPR 2 笔记本上一张图纸约占 60–70MB 显存（颜色 + 深度 + MSAA）；开着图纸拖窗口，每帧重复 `setSize`（即使尺寸没变也会重设 canvas 宽高 → 缓冲重置）→ 图纸区域闪烁、掉帧。关掉后这 60MB 和第 7 个上下文继续常驻，压力累积到后面在别处爆（表现为"用一会儿就崩 / 黑一块"）。
- **修法**：只在尺寸真变时 `setSize`；关图纸时把缓冲降到 1×1。

```html
// 补丁 13a —— 锚点唯一：替换 5467-5468
  const __dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (sheetRenderer.getPixelRatio() !== __dpr) sheetRenderer.setPixelRatio(__dpr);
  if (sheetRenderer.domElement.width !== Math.floor(W * __dpr) ||
      sheetRenderer.domElement.height !== Math.floor(H * __dpr)){
    sheetRenderer.setSize(W, H, false);
  }
```

```html
// 补丁 13b —— 锚点唯一：5456 行 sheetOverlay.hidden = true; 之后补一句（该字符串全文件仅 1 处）
  sheetOverlay.hidden = true;
  if (sheetRenderer) sheetRenderer.setSize(1, 1, false);   // 关掉就还掉大缓冲
```

---

## 四、附注（查过但不是问题的，免得下一个人重复挖）

1. **`shapeFaceColors` 不会无界增长**：键只有 `SHAPE_DEFS` 的 6 个 id（1229-1236），写入点仅 3184、5131，`set(currentShape, [])` 在 5278。没有按"额外放置的基本体"建键。
2. **`dimScale` 输入是安全的**：唯一 `type=number`（931），`Number.isFinite(v) && v > 0` 不成立就 `syncDimUI()` 回滚显示值（1640-1644），`clampMmPerUnit` 还有 `[0.01, 100000]` 夹取（1386-1390）。手输 `--`/`e`/超大数都不会产生 NaN 传播。
3. **没有 `async`/`await`**（0 命中）→ 不存在漏 `catch` 的 promise；`structuredClone`、`OffscreenCanvas`、`requestIdleCallback` 全 0 命中；`ResizeObserver` 有特性判断（4823），旧内核只是少一条 resize 通道，`window.resize` 仍在。
4. **`setInterval` 为 0**，3 个 `setTimeout` 都 ≤1.4s，`resizeTimer` 有 `cancelAnimationFrame` 配对（4819）→ 没有切页/关窗后继续占 CPU 的长跑定时器。
5. **`xrayFadeRAF` 的两条淡入链写得很规范**：`token` 自增 + 先 `cancelAnimationFrame`（2748-2749、2923-2924），不会出现两条链同时改 `solidMat.opacity` 打架。
6. **`clearGroups()` 的 dispose 覆盖是够的**：`solidGroup`/`projGroup` 里的几何全部 `traverse` dispose，材质全是共享单例（`solidMat`/`flat2DMat`/`edgeMat`/`fillMat`/`depthOnlyMat`/`hiddenEdgeMat`）→ 不存在"切几何体漏材质"，漏的只有设计窗那份（条目 3）。
7. **`#wrap3d` 下的 canvas 不会引发 ResizeObserver 死循环**：`canvas{display:block;width:100%;height:100%}`（51 行）把 CSS 尺寸钉死，`setSize(w,h,false)` 不写 style，布局不会被撑大。
8. **`normalize()` 零向量**：`renderPlate` 里 `posDir = camera.position.clone().sub(controls.target).normalize()`（4714）在相机与 target 完全重合时会得 NaN 并让该小窗黑掉；`enablePan=false` 且 `controls.target` 恒为原点，实际不可达，故只记录不开条目。

---

## 五、建议修复顺序

1. **条目 6**（会永久毁数据，改动 <10 行）
2. **条目 1 + 8**（白屏 / 整页死，用户第一眼就撞上）
3. **条目 4**（首帧白闪，挪两行）
4. **条目 3 + 5**（显存与 CPU 长期劣化，体感"越用越卡"）
5. **条目 2 + 13**（功耗与拖动流畅度）
6. **条目 7**（旧内核兼容，纯 CSS）
7. **条目 9 + 10 + 11 + 12**（手感与工程卫生）
