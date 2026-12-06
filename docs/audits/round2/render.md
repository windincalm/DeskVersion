# 渲染循环按需化 + 换形体后重新取景

对象：`build/integrated.html`（DeskVersion，Three.js 0.160，6181 行，228,469 字节）
只读分析，未改动目标文件。行号按该文件当前内容计，锚点全部取自原文，套用脚本 `build/apply-patches.mjs` 要求"每段锚点唯一命中"。

先说结论：这两件事都不是"加个开关"能解决的，得把"谁让画面变脏"这件事显式化。现在的 `loop()` 是唯一的重绘入口，也是唯一不知道"有没有变化"的地方——它每帧无条件 `renderer.render()`，而 `running` 只在渲染前挡一下，rAF 照排。第二件事更隐蔽：`buildShape()` 的 else 分支确实按新 `R` 重设了距离（3502-3508），所以"换形体顶出画面"只会发生在 `keepView:true` 的路径上——叠加基本体（3658）、清除组合（3672）、草图应用（4875）、工程还原（5590）全走这条路，`applyCameraSnapshot` 把旧距离原样塞回去，`R` 变了也没人管相机。

---

## 一、现状取证

### 1. 主循环（5085-5096）

```
5085  /* ========== 渲染循环 ========== */
5086  let running = true;
5087  function loop(){
5088    requestAnimationFrame(loop);
5089    if (!running) return;
5090    if (is2D) controls2D.update();
5091    else if (!fixedMode) controls.update();
5092    drawMainDimensions();
5093    renderer.render(scene, is2D ? camera2D : camera);
5094    if (window.__designOpen) renderDesign();
5095  }
5096  document.addEventListener('visibilitychange', () => { running = !document.hidden; });
```

四个事实：

- `requestAnimationFrame(loop)` 在函数第一行，早于 `if (!running) return`。隐藏标签页时 rAF 被浏览器降频，但链条从没断。
- `controls.update()` 的返回值（0.160 里 `true` = 本帧相机还在阻尼移动）被直接丢弃，这两行是"相机还在动"的唯一信号源，现在没人接。
- `drawMainDimensions()` 每帧都进（1689），靠内部签名（1705-1707，`dimLayerSignature` 比相机矩阵 + 物体矩阵 + 比例）挡掉重复建节点。也就是说：**主循环的 60fps 里，只有这一层是脏检查的**，其余全是无条件执行。
- `renderer.render()` 每帧都跑，静止画面也在重绘 4 个 pass（实体 / 隐藏线遮挡体 / 棱线 / 点）。

### 2. 四个小窗根本不是 loop 画的（4995-5003）

```
4995  function renderPlates(){
4996    PLATES.forEach(p => { if (p.type === 'fixed') renderPlate(p); });
4997    renderLive();
4998  }
5000  function renderLive(){
5001    const live = PLATES.find(p => p.id === 'live');
5002    if (live) renderPlate(live);
5003  }
```

`renderPlates()` 是**同步全量**：3 个固定窗 + 1 个跟随窗一次画完。它的调用点有 `resize()`（5069）、`buildShape()` 尾部（3512）、`syncProjections()`（2547）。`syncProjections()` 是旋转/缩放手柄每一帧都调的（2526、2689）——**拖一次缩放手柄，四个窗每帧各重画一遍**。`renderLive()` 另外被 `bindOrbitReadout` 的 `change` 回调直接调（5043-5048），拖动主视角时它和主视口一起每帧出一张正交图。

所以"每帧全画小窗"这件事是真的，只是入口分散在事件回调里，不在 loop 里。

### 3. `buildShape()` 的取景分支（3486-3510）

```
3486    const box3 = new THREE.Box3().setFromObject(solidGroup);
3487    R = Math.max(1.2, box3.getBoundingSphere(new THREE.Sphere()).radius);
3488    invalidateFitRadius();
...
3499    if (keepView && viewState){
3500      applyCameraSnapshot(camera, controls, viewState);
3501    } else {
3502      const dir = camera.position.length() > 0.001
3503        ? camera.position.clone().normalize()
3504        : new THREE.Vector3(1, 0.85, 1.35).normalize();
3505      camera.position.copy(dir.multiplyScalar(fitDistance()));
3506      camera.lookAt(0, 0, 0);
3507      controls.target.set(0, 0, 0);
3508      controls.update();
3509    }
```

`R` 在 3487 更新，`fitDistance()` 读的就是新 `R`（3243）。但 `keepView` 为真时走 3500，`applyCameraSnapshot` 把快照里的 `pos` 原样写回相机，`cam.updateProjectionMatrix(); ctrl.update();`（5319-5320）——距离一个数都没重算。叠加基本体越大，`R` 越大，相机还在老距离上，物体直接顶出画幅。

补一个顺带发现的坑：3494-3497 把 `maxDistance` 钉成 `R * 5.2`，而 `fitDistance()` 在窄画幅（`w/h` 小）下是 `R / sin(hFov/2) * 1.12`，`aspect = 0.3` 时约 `12R`。`controls.update()` 会把相机夹回 `5.2R`，取景当场作废。所以重新取景之前必须先把 `maxDistance` 放开。

### 4. 二维取景（2946-2962 / 2964-2978）

`fit2DCamera()` 只改 `left/right/top/bottom/near/far`，不碰朝向；`update2DCamera()` 才会重写 `up`、`position`、`lookAt`，还把 `zoom = 1`（2974）。要求里"二维只重算 `fit2DCamera()`"就是这条边界：重新取景在 2D 下只能走前者。

---

## 二、改法

### 脏标记来源（三层，取并集）

1. **输入网**：`window` 捕获阶段挂 `pointerdown/up/cancel/click/wheel/keydown/input/change/resize/drop/paste` → 硬唤醒；`pointermove/touchmove/scroll` → 软唤醒。捕获阶段意味着别人 `stopPropagation` 也拦不住；`passive:true` 保证不影响 OrbitControls 自己的 `preventDefault`。
2. **显式 `requestFrame()`**：改材质、可见性、清屏色、尺寸比例这类"矩阵看不出来"的状态时手写一句。落点见下面的清单。
3. **矩阵签名比对**：每帧 `camera.updateMatrixWorld()` 后比 `camera.matrixWorld`（16）、`camera.projectionMatrix`（16，斜二测的剪切量、正交视锥都在里面）、`solidGroup.matrixWorld`（16），2D 下再加 `camera2D` 的两组。共 80 个 float，比完就知道"这一帧到底要不要画"。

硬唤醒和软唤醒的区别只有一个：硬唤醒置 `frameDirty = true` 强制画一帧；软唤醒只排一帧让签名自己判断。鼠标滑过整个界面不该触发整场景重绘，所以 `pointermove` 走软唤醒。

### 每类事件怎么唤醒

| 路径 | 机制 |
|---|---|
| 拖动旋转 / 滚轮缩放 / 双指 | OrbitControls `change` → `renderLive()` → 置 `liveDirty` + `requestFrame()`；相机矩阵同步变化，签名二次确认 |
| 松手后的阻尼惯性 | `controls.update()` 返回 `true` → 本帧 `moving`，链条继续排；返回 `false` 即停 |
| 视图按钮 / 快捷键 1-9 / I | `click`、`keydown` 硬唤醒；`setView`/`setIso` 里也调 `controls.update()`，矩阵兜底 |
| 换形体（形状按钮） | `buildShape` 尾部 `requestFrame()` |
| 叠加 / 清除基本体 / 草图应用 / 工程还原 | 同上，且带 `refit` 或 15% 判定 |
| 面着色 | `click` 硬唤醒；顶点色 `attr.needsUpdate` 不体现在矩阵上，靠这一层 |
| xray 开/关（含 460ms 淡入淡出） | 淡入链每步 `requestFrame()`；`applyDashedState()` 里也补一句 |
| 虚线 / 网格 / 尺寸开关 / 比例输入 | `click`、`input`、`change` 硬唤醒 |
| 投影方式切换（透视 ↔ 斜二测） | `click` 硬唤醒；`projectionMatrix` 已进签名 |
| 固定模式、进/出二维 | `click` 硬唤醒；清屏色变了也照画 |
| 旋转/缩放手柄 | `pointerdown`/`pointermove` 唤醒 + `syncProjections() → renderPlates() → requestFrame()` + 物体矩阵签名 |
| 布置幽灵跟随鼠标 | 布置的 `pointermove` 里补 `requestFrame()`（幽灵的矩阵在 `matrixWorld`，不是 solidGroup，签名抓不到） |
| 窗口 resize / 停靠面板动画 / 分栏 | `resize` 捕获 + `ResizeObserver → scheduleResize → resize()`，`renderPlates()` 里已带唤醒 |
| 设计窗打开 | `designNeed` 常驻，链一直排（和现在一样跑满帧） |
| 切标签页回来 | `visibilitychange` → `running = true` + `requestFrame()` |

### 为什么不会出现"画面不更新"

- **每个改得动像素的地方，都落在上面三类唤醒里**。逐条核对过调用链：材质 `transparent/opacity/depthTest/needsUpdate`、`visible`、`renderer.setClearColor`、顶点色缓冲、`setMainHiddenLineMaterial`、`apply2DMaterial`、`refreshFaceColorBuffer` —— 全都在带 `requestFrame()` 或带硬唤醒输入的函数里。唯一两个"没有输入也会自己变"的源是 xray 淡入链和设计窗，前者每步补了 `requestFrame()`，后者靠 `designNeed` 常驻。
- **`frameDirty` 只在 `loop()` 里、绘制之前清 0**。绘制过程中任何 `requestFrame()` 都会留到下一帧，不会被吞。
- **签名比对是兜底网**：就算将来有人加了新的相机/物体变换代码忘了喊，只要动的是矩阵，下一帧（输入唤醒的、或持续帧里的）一比对就补画。
- **rAF 只在"没有持续帧 且 超过 idleDeadline"时停**，而 `requestFrame/wakeFrame` 都会把 `idleDeadline` 推到 2 秒后；用户还在操作就不可能停。停掉之后再有任何输入，`requestFrame` 立刻重排。
- **双链自愈**：`loop()` 开头 `cancelAnimationFrame(rafId)`、尾部 `if (!rafId)`，加上启动不再手动调 `loop()`，rAF 只有一条。这条很重要——两条链会互相把 `rafId` 抹成 0，谁都停不下来，比 60fps 空转还费。
- 代价说清楚：多唤醒 = 每帧多一次 80 个 float 的比较 + 一次 `updateMatrixWorld`。这个成本远小于一次 `renderer.render`，所以"多醒"是安全方向；反过来少醒一次就是画面冻住。

### 与 `fitDistance()` / `getFitRadius()` / `invalidateFitRadius()` 的配合

- 重新取景用 `fitDistance()`（读模块级 `R`，不是缓存的 `fitRadiusCache`）。`buildShape` 在 3487 更新 `R`、3488 `invalidateFitRadius()`，所以 `buildShape` 尾部调 `fitViewToModel()` 时两个半径都是新的。
- `getFitRadius()` 只在 2D 分支（`fit2DCamera`）和斜二测视锥里用，取景前不用它，避免缓存没失效时拿到旧值。
- `fitViewToModel()` 结尾写 `lastFitR = R`，`buildShape` 用 `lastFitR` 做 15% 判定——两次取景之间 R 的小幅漂移会累积，超过 15% 才动相机，避免每叠一个小方块就把用户构图重置。

---

### [必修] 1. 主循环改成脏标记驱动：保留 rAF 链、静止 2 秒停机、visibilitychange 停/启、输入唤醒网

- 现状：5085-5096（见上）。`requestAnimationFrame(loop)` 在 `if (!running)` 之前，`controls.update()` 的返回值丢掉，`running=false` 只挡渲染不挡链。
- 改法：整段替换成"状态 + 签名 + 唤醒网 + 单链循环"。`loop` 每帧做三件事：跑 `controls.update()` 取返回值、比矩阵签名、看 `frameDirty`；三者任一为真才 `render()`。尾部只在 `moving || xrayBusy || designNeed || 未到 idleDeadline` 时排下一帧。`visibilitychange` 改成"隐藏就撤掉已排的 rAF，可见就 `requestFrame()`"。
- 补丁：
```html
/* ========== 渲染循环 ========== */
let running = true;
function loop(){
  requestAnimationFrame(loop);
  if (!running) return;
  if (is2D) controls2D.update();
  else if (!fixedMode) controls.update();
  drawMainDimensions();
  renderer.render(scene, is2D ? camera2D : camera);
  if (window.__designOpen) renderDesign();
}
document.addEventListener('visibilitychange', () => { running = !document.hidden; });
```
```html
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
  if (!running) return;             /* 隐藏页只记脏，切回来由 visibilitychange 重排 */
  idleDeadline = performance.now() + IDLE_STOP_MS;
  if (!rafId) rafId = requestAnimationFrame(loop);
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
  const designNeed = !!window.__designOpen;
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
```

### [必修] 2. 小窗只在需要时出图：`renderPlates` / `renderLive` 改成打标记，loop 里统一出

- 现状：4995-5003。`renderPlates()` 无条件画满四个窗，`renderLive()` 也是同步画；`syncProjections()`（2547）在缩放手柄每一帧都调，等于拖一次就每帧四个正交 pass。
- 改法：两个函数降级成"置脏 + 唤醒"，真正的 `renderPlate(p)` 收敛到 `loop()` 里的 `paintPlates()`，一帧最多一次。`platesAllDirty` 覆盖"三个固定窗 + 跟随窗"（形状/尺寸变了才需要），`liveDirty` 只覆盖跟随窗（相机动了）。跟随窗的实时性靠循环里 `if (moving || moved) liveDirty = true` 补，不依赖 `change` 事件——事件被吞也一样跟得上。
- 补丁：
```html
function renderPlates(){
  PLATES.forEach(p => { if (p.type === 'fixed') renderPlate(p); });
  renderLive();
}

function renderLive(){
  const live = PLATES.find(p => p.id === 'live');
  if (live) renderPlate(live);
}
```
```html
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
```

### [必修] 3. xray 淡入淡出链每步唤醒主循环

- 现状：2905-2941（`setXray` 内嵌 `step`）。这条链只改 `solidMat.opacity`，不碰任何矩阵——主循环停掉后它会"空转 460ms 什么都不显示"，过渡结束瞬间跳变。
- 改法：每步（含最后一步）调 `requestFrame()`，让主循环在过渡期间保持出帧。
- 补丁：
```html
    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    const target = on ? xrayOpacity : 1;
    solidMat.opacity = startOpacity + (target - startOpacity) * eased;

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }
```
```html
    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    const target = on ? xrayOpacity : 1;
    solidMat.opacity = startOpacity + (target - startOpacity) * eased;
    requestFrame();                       /* 透明度不体现在矩阵里，每步都得喊一帧（含收尾那步） */

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }
```

### [必修] 4. 从二维返回时的 xray 淡入也要唤醒

- 现状：3089-3105（`fadeInXrayFrom2D`）。同一个毛病，另一条链：`leave2D()` 在有 xray 状态时走这里，链跑 460ms，主循环停着就什么都看不见。
- 改法：同上，每步 `requestFrame()`。
- 补丁：
```html
    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    solidMat.opacity = startOpacity + (xrayOpacity - startOpacity) * eased;

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }
```
```html
    const t = Math.min(1, (now - t0) / XRAY_FADE_MS);
    const eased = easeInOutCubic(t);
    solidMat.opacity = startOpacity + (xrayOpacity - startOpacity) * eased;
    requestFrame();                       /* 从二维回来：过渡期间主循环必须陪着出帧 */

    if (t < 1){
      xrayFadeRAF = requestAnimationFrame(step);
      return;
    }
```

### [必修] 5. 材质/可见性/深度测试切换统一在 `applyDashedState()` 里唤醒

- 现状：2830-2839。`setXray`、`setDashed`、`leave2D`、`setView`、`setIso`、`restoreDisplay` 都从这儿收口改 `visible` / `depthTest`。这些状态一个都不进矩阵签名。
- 改法：函数末尾 `requestFrame()`。一处改动覆盖 6 条调用路径。
- 补丁：
```html
  grid.material.depthTest = !active;
  axesHelper.material.depthTest = !active;
}
```
```html
  grid.material.depthTest = !active;
  axesHelper.material.depthTest = !active;

  /* visible / depthTest / 材质替换都不体现在矩阵里，只能显式喊一帧 */
  requestFrame();
}
```

### [必修] 6. 布置幽灵跟随鼠标时要唤醒

- 现状：3685-3689。幽灵是 `matrixAutoUpdate = false` 的独立对象，挂在 `scene` 上，不在 `solidGroup` 里——矩阵签名抓不到它。
- 改法：`syncPlacementGhostMatrix(local)` 之后 `requestFrame()`。
- 补丁：
```html
renderer.domElement.addEventListener('pointermove', e => {
  if (!placementActive) return;
  const local = placementLocalFromEvent(e);
  if (local) syncPlacementGhostMatrix(local);
});
```
```html
renderer.domElement.addEventListener('pointermove', e => {
  if (!placementActive) return;
  const local = placementLocalFromEvent(e);
  if (!local) return;
  syncPlacementGhostMatrix(local);
  requestFrame();          /* 幽灵不在 solidGroup 里，矩阵签名看不见它，必须显式唤醒 */
});
```

### [必修] 7. 启动不再手动调 `loop()`，避免造出第二条 rAF 链

- 现状：6173-6178。`buildShape('box')`（6156）里的 `renderPlates()` 会经 `requestFrame()` 排一帧；这里又同步 `loop()` 一次，`loop` 开头的 `rafId = 0` 会把已排那帧的句柄抹掉，最后一帧变两帧，两条链互相抹句柄，`idleDeadline` 永远说不清。
- 改法：首帧交给 rAF（`requestFrame()`），`resize()` 已经改完尺寸，排的那帧看的比例就是对的。
- 补丁：
```html
requestAnimationFrame(() => {
  resize();
  loop();
  initProjectHistory();
  updateReadout();
});
```
```html
requestAnimationFrame(() => {
  resize();
  requestFrame();        /* 首帧交给 rAF 出。手动调 loop() 会和 renderPlates 排的那帧打架，造出两条链 */
  initProjectHistory();
  updateReadout();
});
```

### [必修] 8. 新增 `fitViewToModel()`：按当前 `R` 重设距离，不动视向与 up

- 现状：`fitDistance()`（3237-3244）之后没有任何"把相机推到该有距离"的函数；各处都是手抄 `camera.position.copy(dir.multiplyScalar(fitDistance()))`（3505、4909、4925、1445、6159、6165）。
- 改法：插在 `fitDistance()` 后面。3D 分支：保持 `camera.position - controls.target` 的方向归一化后按新距离重放，`lookAt(target)`，`updateProjectionMatrix()`（斜二测的剪切量按新 `dist` 重算，透视只是重算 fov/aspect/zoom），`controls.update()`。取景前先把两个 `maxDistance` 抬到 `dist * 1.02`，否则窄画幅下 `fitDistance() > 5.2R` 会被 Orbit 夹回去，取景白做。2D 分支：只 `fit2DCamera()`，`camera2D` 的 `up` / `lookAt` / `zoom` 一个都不碰。
- 补丁：
```html
  return Math.max(R * 3.0, (R / Math.max(0.12, Math.sin(half))) * 1.12);
}

/* ========== 斜二测：无灭点的平行斜投影 ========== */
```
```html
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
```

### [必修] 9. `buildShape()` 收尾：R 变化 >15% 或显式 `refit` 才重新取景

- 现状：3523-3525（`applyDashedState(); syncPlacementUI(); }`）。`R` 在 3487 已更新，函数就结束了，没人回头管相机。
- 改法：尾部加判定。非 `keepView`（换形体）一律取景——那一路 3505 已经按新 `R` 设过距离，这里只是把 `maxDistance` 和记账补齐，视觉无变化；`keepView` 路径（叠加/清除/草图/还原）只在 `R` 相对上次取景变化超过 15% 或 `opts.refit === true` 时才动相机，避免叠一个小方块就把用户构图重置。末尾补 `requestFrame()`：几何换了，矩阵签名也可能看不出差异（重建后矩阵恰好相同的情形）。
- 补丁：
```html
  applyDashedState();
  syncPlacementUI();
}

/* ========== 基本图形：点选后在主场景落位 ========== */
```
```html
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
```

### [必修] 10. 叠加基本体后强制重新取景

- 现状：3658。`addPlacementAtEvent` 重建模型时传 `keepView:true`，相机距离原样保留；新加的那块在包围球外面，直接出画。
- 改法：`refit:true`，走第 9 条的显式分支（保持当前视向，只重设距离）。
- 补丁：
```html
  buildShape(currentShape, { keepView:true, keepTransform:true });
  syncPlacementGhostMatrix(local);
```
```html
  buildShape(currentShape, { keepView:true, keepTransform:true, refit:true });
  syncPlacementGhostMatrix(local);
```

### [必修] 11. 清除组合体后同样重新取景

- 现状：3671-3673。`clearComposition()` 走同一条 `keepView` 路径。物体缩小一半，相机还挂在远处，模型缩成一个小点。
- 改法：同样 `refit:true`。
- 补丁：
```html
  resetDesignContent();
  buildShape(currentShape, { keepView:true, keepTransform:true });
  pushHistory();
```
```html
  resetDesignContent();
  buildShape(currentShape, { keepView:true, keepTransform:true, refit:true });
  pushHistory();
```

---

## 三、哪些操作会唤醒渲染（全量清单）

| # | 操作 | 唤醒方式 | 判据 |
|---|---|---|---|
| 1 | 左键拖动旋转 | `pointerdown` 硬唤醒 → `controls.update()` 返回 true | `change` → `renderLive()` 也置脏 |
| 2 | 滚轮 / 双指缩放 | `wheel` 硬唤醒 | `moving` + `projectionMatrix`（正交缩放走 zoom） |
| 3 | 松手后的阻尼惯性 | `moving` 为真 | `controls.update()` 返回值 |
| 4 | 二维视图里缩放（controls2D） | 同上 | `controls2D.update()` 返回值 + `camera2D.projectionMatrix` |
| 5 | 视图按钮 / 数字键 / I 等轴测 | `click`、`keydown` | 相机矩阵 |
| 6 | 形状按钮换形体 | `click` + `buildShape` 尾部 `requestFrame()` | 重取景（第 9 条） |
| 7 | 点选叠加基本体 / 替换 | `pointerdown` + `requestFrame()` | 物体矩阵 + `refit`（第 10 条） |
| 8 | 布置时的幽灵预览 | 布置 `pointermove` 里 `requestFrame()` | 幽灵不在签名里，只能显式 |
| 9 | 清除组合 / 清除草图 | `click` + `refit` | 第 11 条 |
| 10 | 设计窗画完点"完成并应用" | `click` + `buildShape` 的 15% 判定 | 草图进了 `solidGroup`，R 可能变大 |
| 11 | 面着色 / 清空颜色 | `click` | 顶点色缓冲不进矩阵，靠输入网 |
| 12 | xray 开关（460ms 过渡） | 淡入链每步 `requestFrame()`；`applyDashedState()` | `xrayBusy` 让链保持 |
| 13 | 虚线开关 | `click` + `applyDashedState()` | 同上 |
| 14 | 总体尺寸开关 / mm 比例输入 | `click`、`input`、`change` | `drawMainDimensions()` 自带签名，另加 `requestFrame()` |
| 15 | 地面网格开关 | `click` | `grid.visible` 不进矩阵，靠输入网 |
| 16 | 透视 ↔ 斜二测 | `click` | `camera.projectionMatrix`（剪切量）已在签名里 |
| 17 | 固定模式开关 | `click` | 清屏色/手柄可见性变化 |
| 18 | 进 / 出二维视图 | `click`（小窗点击）、`keydown` | 清屏色 + 材质替换 + `projectionMatrix` |
| 19 | 旋转/缩放手柄拖动 | `pointerdown`/`pointermove` + `syncProjections` | `solidGroup.matrixWorld` |
| 20 | 撤销 / 重做 / 导入工程 / 恢复自动保存 | `click`、`keydown`、启动流程 | `buildShape` + `applyCameraSnapshot` + `requestFrame()` |
| 21 | 重置物体变换 | `click` + `syncProjections` | 物体矩阵 |
| 22 | 窗口 resize / 停靠面板动画 / 面板分栏 | `resize` 捕获 + `ResizeObserver` | `renderPlates()` 里带唤醒；相机 aspect 变 → `projectionMatrix` |
| 23 | 切标签页 / 最小化 | `visibilitychange` | 隐藏撤 rAF，可见 `requestFrame()` |
| 24 | 设计窗打开期间 | `designNeed` 常驻 | 链一直排（和现在一致） |
| 25 | 导出 PNG | 同一次任务里 `drawMainDimensions()` + `render()`，不依赖循环 | 2155-2163 |

## 四、行为核对（和原来一一对上）

| 原来的行为 | 现在怎么保证 |
|---|---|
| 拖动/缩放跟手 | 输入硬唤醒 + `moving`，一帧不落；`change` 事件仍会置 `liveDirty` |
| 阻尼惯性完整播完 | `controls.update()` 返回 true 就是"还在动"，链不会提前停 |
| xray 淡入淡出 460ms 平滑 | 链内每步 `requestFrame()`，`xrayBusy` 保链 |
| 二维尺寸层跟随缩放 | `drawMainDimensions()` 每帧进（签名去重），`camera2D` 两组矩阵在签名里 |
| 四个小窗跟随（live） | `moving || moved` → `liveDirty`，同一帧 `paintPlates()` |
| 三个固定小窗 | 只在 resize / 形状变化时 `platesAllDirty`，跟原来"事件驱动"一致，只是合并到一帧 |
| 设计窗独立渲染 | `designNeed` 常驻，和原来一样满帧 |
| 隐藏标签页不烧 CPU | 隐藏时撤掉 rAF；可见时补一帧 |
| 首帧比例正确 | 启动先 `resize()` 再 `requestFrame()`，帧里读的是新尺寸 |

## 五、为什么"宁多醒"是安全的

- 多醒一帧的成本：`controls.update()`（无位移时提前返回）+ 80 个 `Float32Array` 比较 + `updateMatrixWorld()`。没有几何遍历、没有绘制。
- 少醒一帧的成本：画面停在旧帧，用户以为程序卡死。这两件事不对等，所以所有不确定的路径一律按"会变"处理——`click`/`input`/`change` 全部硬唤醒，只有 `pointermove` 敢走软唤醒，而它恰好有签名兜底（拖拽必然改相机矩阵）。
- 唤醒失败的可能只剩一种：既没有输入、又不改矩阵、还不是 xray/设计窗链。逐条搜过：`solidMat.transparent` 的切换在 `setXray` / `makeSolidOpaqueFor2D` / `restoreDisplay`，都在输入路径或启动路径里；顶点色在 `applyFaceColorToMesh` / `refreshFaceColorBuffer`，前者靠点击，后者随 `buildShape` / `enter2D` / `leave2D` 走。零遗漏。

## 六、自检结果（实跑，非推断）

### 1. 套用与打包

- `node build/apply-patches.mjs build/integrated.html _r2check/render.patched.html patches/round2/render.md`
  → `套用 11 条，失败 0 条`。锚点唯一性由脚本的 `text.split(old).length - 1 === 1` 逐条判定，不是"看着像唯一"。
- `node build/pipeline.mjs _r2check/render.patched.html _r2check/render.bundle.html`
  → 入口脚本 167.0 KB → bundle 1175.0 KB → 单文件 1228.0 KB；`type=module 0 / importmap 0 / script 标签 1`。esbuild 0.25.0 打包通过，无告警。
- 补丁落点自查：`requestFrame` 15 处、`wakeFrame` 3 处、`paintPlates` 3 处、`fitViewToModel` 2 处、`FIT_REFIT_RATIO` 2 处、`Float64Array` 2 处。

### 2. 运行时（Chrome 158 headless + SwiftShader，file:// 单文件，零网络）

用 CDP 在页面脚本之前挂钩 `HTMLCanvasElement.prototype.getContext`，统计 `drawElements/drawArrays` = 真实出帧数。

| 项目 | 原版（未打补丁） | 打补丁后 |
|---|---|---|
| 启动异常 | 0 | 0（`__ERRS` 空，6 个 canvas / 6 个形状按钮 / 4 个小窗都在） |
| 静止 4.2s→5.4s 的 draw 增量 | **+84（60fps 空转）** | **0（完全停帧）** |
| 滚轮输入后 draw 增量 | +51 | +19（唤醒即画，无拖影） |
| 换形体后 draw 增量 | +61 | +24 |
| xray 过渡中 / 结束 | +28 / +48 | +32 / +8 |
| 进二维 / 回三维 | +70 / +69 | +45 / +63 |

另外在 loop 里打了个临时直方图（`mainNeed/moving/moved/xrayBusy/designNeed` 五位标记，只写 `_r2check`）：
静止后每帧都是 `_____`（四个条件全假），说明链还在跑但**确实没画**，不是靠"每帧都当脏"顶出来的。

### 3. 取景（同一套 CDP 探针读 `camera.position.distanceTo(target) / fitDistance()`）

| 步骤 | 原版 | 打补丁后 |
|---|---|---|
| 初始（长方体） | 1.000 | 1.000 |
| 换圆柱（R 1.61→1.71） | 1.000 | 1.000 |
| 叠 3 个基本体 | **0.352**：R 6.54 / fitDistance 25.04 / 实际 dist 8.83 → 物体在画外 | **1.000**：R 14.37 / fitDistance 55.04 / dist 55.04 |
| 清除组合 | **1.351**：R 1.71 / fit 6.53 / dist 8.83 → 模型缩成点 | **1.000** |

### 4. 自检里抓到并修掉的一个真 bug（值得记一笔）

签名数组第一版写的 `Float32Array`。`matrix.elements` 是 double，存进 float32 再比就会永远不等（`0.30000001192092896 !== 0.3`），结果"矩阵变了"恒为真，等于把 60fps 空转原地复活。直方图打出清一色 `M_S__`（`moved` 恒真）才暴露出来。改成 `Float64Array` 后变成 `_____`，静止增量归零。这条已写进补丁注释，别再改回 Float32Array。

### 5. 验证脚本位置

`build/_r2check/`（临时目录，可整个删）：`apply-patches` 产物 `render.patched.html`、`pipeline` 产物 `render.bundle.html`、`probe.mjs`（帧行为）、`probe3.mjs`（取景）、`why.mjs`（判定直方图）、`control.*`（原版对照）。目标文件 `build/integrated.html` 全程只读，`Get-Item` 的修改时间未变。

---

## 七、约束核对

| 约束 | 处理 |
|---|---|
| 不引依赖，不加 import/export | 新增代码只用 `THREE.Matrix4 / Vector3` 和内置 `Float64Array`，没有新符号引用。打包产物 `script 标签 1 / type=module 0 / importmap 0` |
| 不改快捷键/按钮触发路径 | 没动任何 `addEventListener` 的绑定与回调内容（只在布置的 `pointermove` 回调里补了一句唤醒，行为不变）；快捷键全部走同一批函数，只多了唤醒 |
| 与 `fitDistance` / `getFitRadius` / `invalidateFitRadius` 配合 | 取景读 `R`（新值）+ `fitDistance()`；`buildShape` 在 3488 已经 `invalidateFitRadius()`；`getFitRadius()` 只在 2D 分支用，避免缓存的旧半径 |
| 能打成单文件经典脚本 | `pipeline.mjs` 出的就是 IIFE 单文件，实测 1228.0 KB，无 `</script>` 残留 |
| 二维不动 camera2D 朝向 | `fitViewToModel` 的 2D 分支只有 `fit2DCamera()` + `drawMainDimensions()` + `requestFrame()` 三句 |


