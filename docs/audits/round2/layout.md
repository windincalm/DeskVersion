# 相机视图偏移 · 让出右侧 dock（round2 / layout）

目标文件：`orthotable/build/integrated.html`（6181 行，Three.js 0.160，importmap 走 CDN）
本文所有行号都指**未打补丁的原文件**。补丁只读该文件，套用请落到副本上。

结论：不缩小画布、不动 dock 的 HTML/CSS，把「相机的取景框」从整幅画布改成一块不含 dock 的**虚拟视口**，并把 NDC 仿射映射进这块矩形。三台主视图相机（PerspectiveCamera / 斜二测 OrthographicCamera / camera2D）统一走同一套换算；小窗 `renderPlate` 的 `p.cam`、图纸 `v.cam` 走原生实现，一行不碰。

---

### [必修] 1. 建立 viewportBox + applyViewportClip，包装透视与二维相机

#### 现状

`integrated.html:1407-1409`（相机已建好，`camera2D` 在 1396 行）：

```js
let is2D = false;
let placementActive = false;
let view2D = null;
```

`integrated.html:5061-5068` 的 resize 里，透视相机直接按整幅画布定 aspect：

```js
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
    const aspect = w / h;
    perspectiveCamera.aspect = aspect;
    perspectiveCamera.updateProjectionMatrix();
    obliqueCamera.updateProjectionMatrix();
    if (is2D) fit2DCamera();
  }
```

dock 是 `.dock{position:absolute;right:12px;bottom:12px;width:452px}`（CSS 71-78 行），画布始终是整幅，所以模型中心落在 `W/2`，右侧 464px 常年压在面板下面。

#### 改法（数学）

设画布 CSS 尺寸 `cw×ch`，要保留的可见矩形是 `[l, l+w] × [t, t+h]`（本例只有右向或下向 inset，`l=0`）。
GPU 把 NDC 映射到画布像素的公式是 `x_px = (p.x + 1)/2 · cw`。要让「可见矩形正好铺满 NDC [-1,1]」，解出：

```
p.x' = kx · p.x + tx ,  kx = w/cw ,  tx = (2l + w - cw)/cw
p.y' = ky · p.y + ty ,  ky = h/ch ,  ty = (ch - 2t - h)/ch      // y 向上，符号与 x 相反
```

这不是 `setViewOffset`：`setViewOffset` 是「渲染一张更大的图、裁一块」，**只平移不缩放**；模型原本占满画布宽度的 89%，平移 232px 一定从左沿被切。上面的式子是**先按可见区宽高比建视锥、再把 NDC 压进可见矩形**：横向世界范围变窄、像素仍是正方形，模型完整落进左侧。

实现上把 `kx/ky/tx/ty` 作为 clip 空间的仿射后乘到 `projectionMatrix`。three 是列主序 + 列向量（`p_clip = P·p_view`），所以只动第 0、1 两行：

```
row0' = kx·row0 + tx·row3
row1' = ky·row1 + ty·row3
```

再 `projectionMatrixInverse.copy(projectionMatrix).invert()`。拾取（`raycaster.setFromCamera`）、标注（`Vector3.project`）、gizmo 定位（`updateGizmoPosition`，2481 行 `world.project(camera)`）读的都是这两个矩阵，一次改完全都跟着走。

透视相机这边还要把 `aspect` 改成 `w/h`（可见区比例），否则 NDC 压缩会让横向像素和纵向像素不等长（拉扁）；包在 `updateProjectionMatrix` 里每次重建，调用点不用逐个改。

#### 补丁

```html
let is2D = false;
let placementActive = false;
let view2D = null;
```
```html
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
```

---

### [必修] 2. fitDistance / fit2DCamera 按可见区取景

#### 现状

`integrated.html:3237-3244`，取景距离按整幅画布的水平视角算：

```js
function fitDistance(){
  const vFov = ((perspectiveCamera && perspectiveCamera.fov) || 34) * Math.PI / 180;
  const w = (wrap3d && wrap3d.clientWidth) || 1;
  const h = (wrap3d && wrap3d.clientHeight) || 1;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, w / h));
  const half = Math.min(vFov, hFov) / 2;
  return Math.max(R * 3.0, (R / Math.max(0.12, Math.sin(half))) * 1.12);
}
```

`integrated.html:2946-2962`，二维视锥同理：

```js
function fit2DCamera(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w <= 0 || h <= 0) return;

  const aspect = w / h;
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
```

#### 改法

取景只需要把「分母」从 `cw/ch` 换成 `w/h`：

- 透视：`hFov = 2·atan(tan(vFov/2) · w/h)`。1024 宽时 `w/h = 542/696 ≈ 0.78`，水平视角从 53° 收到 26.8°，`fitDistance` 自动从 `3.83R` 拉到 `4.84R`，模型完整落进 542px 的可见条。
- 二维：`aspect = w/h`，正交视锥铺进可见矩形后，可见区为竖条时（1024 的 `542/696 < 1`）模型占可见宽的 `1/1.4 = 71%`，两侧各留 14.5%（≈ 78px），比 `drawDimensionSet` 的 28px 标注边距 + 11px 文字还宽，标注不会被画布左沿吃掉。宽屏时纵向主导，模型按高度取景，只会更窄。

#### 补丁

```html
  const w = (wrap3d && wrap3d.clientWidth) || 1;
  const h = (wrap3d && wrap3d.clientHeight) || 1;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, w / h));
```
```html
  /* 用可见区宽高比而不是整幅画布：dock 展开时水平视角更窄，
     仍按 W/H 算距离，模型会顶到可见区两边 */
  const vp = viewportBox();
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, vp.w / vp.h));
```

```html
  const aspect = w / h;
  const fitR = getFitRadius();
  const half = fitR * 1.4;
```
```html
  /* 按可见区取景：视锥铺进左侧可见矩形，模型正好落在 dock 左边，
     标注的 28px 边距也不会被画布左沿吃掉 */
  const vp = viewportBox();
  const aspect = vp.w / vp.h;
  const fitR = getFitRadius();
  const half = fitR * 1.4;
```

---

### [必修] 3. 斜二测：猴补丁的兼容处理

#### 现状

`integrated.html:3250-3259`，剪切直接改投影矩阵的 `m[8]/m[12]`：

```js
function applyObliqueShear(cam, dist){
  const m = cam.projectionMatrix.elements;
  const mx = m[0];
  const my = m[5];
  m[8] += mx * OBLIQUE_K;
  m[9] += my * OBLIQUE_K;
  m[12] += mx * OBLIQUE_K * dist;
  m[13] += my * OBLIQUE_K * dist;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}
```

`integrated.html:3268-3288`，`updateProjectionMatrix` 被整个换成这个函数：

```js
function updateObliqueProjection(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  const aspect = (w > 0 && h > 0) ? w / h : 1;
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
}

obliqueCamera.updateProjectionMatrix = updateObliqueProjection;
```

#### 改法（为什么不叠加 setViewOffset、顺序为什么是 shear → clip）

1. **不用 `setViewOffset`。** three 的 ortho view-offset 会在 `updateProjectionMatrix` 里重写 `left/right`，`applyObliqueShear` 随后读 `m[0] = 2/(right-left)` 当剪切系数；视口一变，`mx` 跟着变，`m[12] += mx·K·dist` 的屏幕斜率就会随 dock 宽度漂。45° 斜边会变成「dock 越宽越斜」。
2. **视锥按可见区比例建**：把 `aspect` 从整幅的 `w/h` 换成可见区的 `w/h`。当可见区为竖条（`aspect<1`）时 `halfW = halfBase`，模型半径 `fitR` 仍有 45% 横向余量；`aspect>=1` 时余量更大。不会裁切。
3. **顺序：native update → shear → clip。** `applyObliqueShear` 改的是 row0 的 `m[8]/m[12]`（x 对 z、w 的系数）；`applyViewportClip` 随后整行乘 `kx` 并加 `tx·row3`。剪切项和 x 项被同一个 `kx` 缩放，屏幕斜率 `K` 保持不变。反过来的话等于「先压缩 x 再剪切」，斜率会随可见区宽度变化。
4. 剪切里用的 `dist` 是相机到 target 的距离，本补丁从不移动相机，所以 `dist` 不变；`applyObliqueShear` 末尾重算过一次 inverse，`applyViewportClip` 再重算一次，最终 inverse 与最终矩阵一致，`setMainRayFromNDC`（3262 行）的 `raycaster.setFromCamera` 仍然按正确的逆矩阵取射线原点。

#### 补丁

```html
function updateObliqueProjection(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  const aspect = (w > 0 && h > 0) ? w / h : 1;
```
```html
function updateObliqueProjection(){
  /* 视锥按可见区宽高比建：offset 只把 NDC 映射进可见矩形，
     不换 aspect 的话斜二测会被横向压扁 */
  const vp = viewportBox();
  const aspect = vp.w / vp.h;
```

```html
  const dist = Math.max(0.001, obliqueCamera.position.distanceTo(obliqueControls.target));
  applyObliqueShear(obliqueCamera, dist);
}
```
```html
  const dist = Math.max(0.001, obliqueCamera.position.distanceTo(obliqueControls.target));
  applyObliqueShear(obliqueCamera, dist);
  /* 顺序不能反：先剪切（改 m[8]/m[12]，保留 45° 斜边），再 clip（x 行整体乘 k）。
     反过来的话等于先缩放再剪切，斜边的屏幕斜率会跟着 dock 宽度变 */
  applyViewportClip(obliqueCamera);
}
```

---

### [必修] 4. 触发点：resize / setDock / setDockGroup

#### 现状

`integrated.html:5054-5072` 的 `resize()` 用的是整幅 `w/h`；`integrated.html:5222-5229` 的 `setDock()` 只在**展开**时 resize，收起时不重算（画布尺寸没变，但 inset 要从 464 回到 0）；`integrated.html:5234-5245` 的 `setDockGroup()` 切组会改 dock 高度，底部抽屉模式下 inset 会变。

```js
function resize(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
```

```js
function setDock(open){
  dock.classList.toggle('is-closed', !open);
  dockTab.classList.toggle('is-on', !open);
  dock.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (open){
    requestAnimationFrame(() => { resize(); });
  }
}
```

#### 改法

- `resize()` 开头 `invalidateViewportBox()`，然后把 `perspectiveCamera.aspect = w/h` 删掉——aspect 只由 `updateProjectionMatrix` 包装里那一处决定，避免两个真相。
- `setDock()` 开/关都 `invalidateViewportBox()` + 一帧后 `resize()`。收起时 `is-closed` 已置位，`readViewportInset` 直接返回 0。
- `setDockGroup()` 在 rAF resize 前作废缓存（桌面侧栏宽度不变，但 ≤899px 的底部抽屉高度会变）。

#### 补丁

```html
function resize(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
```
```html
function resize(){
  invalidateViewportBox();      /* 先作废缓存，后面所有取景都读新几何 */
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
```

```html
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
    const aspect = w / h;
    perspectiveCamera.aspect = aspect;
    perspectiveCamera.updateProjectionMatrix();
    obliqueCamera.updateProjectionMatrix();
    if (is2D) fit2DCamera();
  }
```
```html
  if (w > 0 && h > 0){
    renderer.setSize(w, h, false);
    /* 宽高比只由 viewportBox 一处算：两台相机的 updateProjectionMatrix 包装会自己取，
       这里再写一次 aspect 就会出现两个真相 */
    perspectiveCamera.updateProjectionMatrix();
    obliqueCamera.updateProjectionMatrix();
    if (is2D) fit2DCamera();
  }
```

```html
function setDock(open){
  dock.classList.toggle('is-closed', !open);
  dockTab.classList.toggle('is-on', !open);
  dock.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (open){
    requestAnimationFrame(() => { resize(); });
  }
}
```
```html
function setDock(open){
  dock.classList.toggle('is-closed', !open);
  dockTab.classList.toggle('is-on', !open);
  dock.setAttribute('aria-hidden', open ? 'false' : 'true');
  /* 收起也要重算：inset 从 464 → 0，模型要回到整幅画布中心 */
  invalidateViewportBox();
  requestAnimationFrame(() => { resize(); });
}
```

```html
  Array.prototype.forEach.call(dockGroups, g => {
    g.hidden = g.dataset.group !== name;
  });
  requestAnimationFrame(() => resize());
```
```html
  Array.prototype.forEach.call(dockGroups, g => {
    g.hidden = g.dataset.group !== name;
  });
  invalidateViewportBox();      /* ≤899px 时切换分组会改抽屉高度 */
  requestAnimationFrame(() => resize());
```

---

### [验证] `#dimLayer` 会自动跟着走——成立，且不需要改

`integrated.html:1561-1589` 的 `projectBoxBoundsToScreen` 用的是 `p.project(cam)`：

```js
    ).project(cam);
```

`Vector3.project()` 的内部是 `applyMatrix4(matrixWorldInverse)` 再 `applyMatrix4(projectionMatrix)`，透视除法也在 `applyMatrix4` 里完成。我们改的正是 `projectionMatrix`（`matrixWorldInverse` 没动），所以标注拿到的像素坐标和 GPU 光栅化出来的位置是同一套 NDC。

三处配套也都是现成的：

1. `dimLayer.setAttribute('viewBox', '0 0 ' + width + ' ' + height)`（1710 行）用的是整幅 `wrap3d`，CSS `.dim-layer{position:absolute;inset:0;width:100%;height:100%}`（165-168 行）⇒ 1 个 viewBox 单位 = 1 个 CSS px，和我们算出的像素坐标同尺度。
2. 重绘签名 `dimLayerSignature`（1678-1687 行）里带了 `camera2D.projectionMatrix.elements`，dock 一开一合矩阵就变，静止画面也会重画一次。
3. 二维取景留了 40% 余量（`fitR*1.4`），1024 宽下模型只占可见宽的 71%，左侧仍有约 78px，`drawDimensionSet` 的 `margin: 28` + 竖排文字 11px 不会被裁。

反过来说：如果偏移是用 `renderer.setViewport`、CSS `transform` 或改 `canvas.width` 做的，`project()` 不会知道，标注就会错位。本方案把偏移压进投影矩阵，正是为了这条链路不断。

---

### [说明] 1024 宽、900 临界、<900 的表现

以 1024×768 为例（`main` padding 8、stage 边框 1、header 约 54px）：

| 量 | 值 |
|---|---|
| `wrap3d` | 约 1006 × 696 |
| dock 实际左沿到画布右沿 | 452 + 12 = **464** |
| 可见区 `w×h` | **542 × 696**（53.9% 宽） |
| 透视 aspect | 0.779 |
| 水平视角 | 47.7° → 26.8°（整幅 → 可见区） |
| `fitDistance` | 3.83R → **4.84R** |
| 模型包围球投影直径 | 0.893 × 542 ≈ **484px**（上界；包围盒 AABB 实测更小），完整落在 0…542 |

补充：`resize()` 里只改投影，不调 `renderer.setSize`，画布缓冲尺寸不变，dock 开合不会触发 WebGL buffer 重建或首帧闪烁。

- **窄屏收缩**：`readViewportInset` 读的是**实测矩形**，不是写死的 452；`.dock{max-width:calc(100% - 24px)}` 在极窄时会把 dock 压窄，inset 跟着变小。另有 `w ≥ 300px` 下限兜底，任何情况下不会把可见区算成负数。
- **900 临界**：`@media (max-width:899px)` 把 `.dock` 改成 `left:8;right:8;width:auto;max-height:62%`（813 行），右侧不再被占。`readViewportInset` 用「dock 宽度 ≥ 画布宽 60%」识别这个切换：899px 及以下走**底部让位**（`b = 画布底 − dock 顶`，同样带 200px 下限），900px 起走右侧 464。这不是把 inset「按比例缩小」，而是按真实的遮挡边让位——在 899px 继续让右侧 464px 只会让可见区只剩 400px 左右，且模型仍被底部抽屉压住一半。
- **<900 的具体数**：880×700（`wrap` 862×628）时 dock 高取 `max-height:62%` ≈ 388，`b ≈ 396`，可见区 862×232；透视按 232 高取景，模型高约 207px，完整在抽屉上方。抽屉收起（`is-closed`）时 inset 归零，回到整幅居中。
- **dock 展开/收起的过渡**：`setDock` 里先改 class 再作废缓存，相机在同一帧切过去；CSS 的 `.18s` 位移只是面板自己在动。想更柔和可以在 `.18s` 后再算，但会出现「模型被面板压着滑出来」的中间帧，这里选了即时切换。

---

### [建议] 导出 PNG 时按整幅取景（可单独取舍，不影响上面四条验收）

`exportPNG` 导出的是**不含 dock** 的整幅画布。打了偏移后，导出的图会变成「模型偏左 + 右侧一条空背景」。建议在导出期间临时把 `viewportBoxCache` 设为整幅，导完还原；`dimLayer` 的克隆要在还原**之前**取，否则拿到的是偏移后的坐标。

#### 现状

`integrated.html:5160-5164`：

```js
  const cam = is2D ? camera2D : camera;
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');
```

`integrated.html:5186-5189`：

```js
    const dims = is2D && dimensionsOn ? dimLayer : null;
    if (!dims || !dims.childElementCount){ finish(); return; }

    const clone = dims.cloneNode(true);
```

#### 补丁

```html
  const cam = is2D ? camera2D : camera;
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');
```
```html
  const cam = is2D ? camera2D : camera;
  /* 导出的是没有 dock 的整幅画布：临时按整幅取景，导完立刻还原屏幕上的可见区。
     dimLayer 的克隆必须在还原之前拿，否则拿到的是偏移后的坐标 */
  const savedBox = viewportBoxCache;
  viewportBoxCache = { cw:w, ch:h, w, h, l:0, t:0 };
  cam.updateProjectionMatrix();
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');
  const dimsClone = (is2D && dimensionsOn && dimLayer.childElementCount)
    ? dimLayer.cloneNode(true) : null;
  viewportBoxCache = savedBox;
  cam.updateProjectionMatrix();
  drawMainDimensions();
```

```html
    const dims = is2D && dimensionsOn ? dimLayer : null;
    if (!dims || !dims.childElementCount){ finish(); return; }

    const clone = dims.cloneNode(true);
```
```html
    if (!dimsClone){ finish(); return; }

    const clone = dimsClone;
```

---

## 补丁清单（按文件顺序套用）

| # | 锚点起始行（原文件） | 内容 |
|---|---|---|
| 1 | 1407 | viewportBox / applyViewportClip / 两台相机包装 |
| 2 | 3239 | fitDistance 用可见区比例 |
| 3 | 2951 | fit2DCamera 用可见区比例 |
| 4 | 3268 | updateObliqueProjection 的 aspect |
| 5 | 3284 | updateObliqueProjection 末尾接 clip |
| 6 | 5054 | resize 开头作废缓存 |
| 7 | 5061 | resize 去掉重复的 aspect 赋值 |
| 8 | 5222 | setDock 开关都重算 |
| 9 | 5241 | setDockGroup 作废缓存 |
| 10 | 5160 | （建议）导出按整幅取景 |
| 11 | 5186 | （建议）导出用预克隆的标注 |

锚点互不重叠，按上表顺序套用即可；每个锚点在原文中唯一（校验脚本逐条断言）。

## 验收对照

| 验收项 | 机制 |
|---|---|
| dock 展开时模型完整可见、重心在左侧可见区 | 透视 aspect=可见区比例 + `fitDistance` 按可见区重算；模型中心落在 `(W−464)/2` |
| 二维标注箭头仍贴合模型边缘 | 偏移压进 `projectionMatrix`，`project()` 与 GPU 同源；`dimLayerSignature` 带矩阵，自动重绘 |
| 斜二测不拉伸 / 不裁切 | 视锥按可见区比例建（像素方形）+ shear 在 clip 之前；45° 斜率 `K` 不随 dock 宽度变 |
| 小窗画面不变 | `p.cam`、`v.cam`、`dC` 都是独立实例，没挂包装；`renderPlate` 只读主相机的位置方向 |

## 自检

- 套用副本：`patches/round2/_verify/layout/`，原文件只读（`apply.mjs` 断言原文件仍是 6181 行，11 组锚点各命中 1 次）。
- 每条锚点 `count === 1` 断言；套用后 esbuild（`--bundle --format=esm --platform=neutral --external:three --external:three/addons/*`）exit 0，无 error/warning。
- 数值自检（`math.mjs`）：从补丁后的 HTML 里用花括号配对抽出 `applyViewportClip` / `applyObliqueShear` **原文**，配 `three@0.160` 的相机投影 8 个角点，全部通过：
  - 透视 1006×696 / inset 464：中心 (271, 348)，视锥四沿精确落在 0 / 542 / 0 / 696；x、y 每 0.1 世界单位像素数相等（1e-9）。
  - 斜二测：四沿 0/542/0/696 精确；`Δpx(z=1) / pxPerUnit === K`（-0.353553），与无 offset 的全幅对照逐位相等 ⇒ 只有等比缩放，没有改 45°。
  - 二维：模型中心 271，宽 71%，左边距 77.4px（> 28+11）。
  - 底部抽屉 862×628 / b=396：上沿 0、下沿 232（抽屉顶）精确。
  - dock 收起：投影矩阵与原生逐元素 diff = 0。
- 浏览器实测（probe 页由补丁副本生成，只多注入 `window.__DV` 读取口，不改逻辑；1369×729，DPR 1.25）：
  - dock 展开：`viewportBox = {cw:1369, w:905.0}`（inset 464.0），透视模型投影中心 **452.5 = 905/2**，maxX 744.1 < 905；`camera.aspect = 1.2414`。
  - dock 收起：`viewportBox = {w:1369}`，模型中心 **684.5 = 1369/2**；再展开回到 452.5。
  - 斜二测：模型中心 452.5，投影框 226.7…678.3，未越界。
  - 二维主视图：模型投影框 267.0806…637.9194，`#dimLayer` 水平尺寸线的两个端点 **267.08059398828567 / 637.9193936139482**，与模型边界逐位相同 ⇒ 第 4 条假设成立。
  - 模拟 ≤899px 的底部抽屉（probe 页把 dock 改成 `left/right:8;width:auto;max-height:62%`）：`vp.h = 269.24`，二维模型中心 y = 134.6 = `vp.h/2`，maxY 179.3 在抽屉上方；dim 层同步重画。
- 未改 `.dock` 的任何 HTML/CSS（`width:452px` 仍 1 处），未新增 import/export，仍是单文件（importmap 仍指向原来的 CDN）。
