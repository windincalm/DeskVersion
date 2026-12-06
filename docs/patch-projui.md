# 三维投影三选一 UI 补丁（DeskVersion / orthotable）

目标文件（本次只读，未改动）：

- `src/template.html`（DOM + CSS）
- `src/app.js`（逻辑，约 5300 行）

补丁基准：`src/` 下这两个源文件。每个锚点在对应文件里都唯一，替换文本直接覆盖锚点即可。

根因一句话：`syncProjectionUI()` 只认 `projectionMode` 一个变量，而正等轴测是「`projectionMode === 'oblique'` + `orthoStyle === 'axonometric'`」这个组合态，所以点完等轴测，`!persp` 成立，灯就落到斜二测上。修法是让高亮读组合态，并把第三个按钮塞进同一个 `role="group"` 里，三选一。

---

### [必修] DOM：三个投影方式并排，删掉独立的正等轴测整行按钮

- 现状（锚点原文即当前代码）：`#stdBtns`（六视向）下面紧跟一个整行 `.iso-btn#isoBtn`，再下面才是 `.projection-row`；`.projection-seg` 里只有 `#projPersp`、`#projOblique` 两个按钮，`aria-label="三维投影方式"` 的 group 是二选一。
- 行为：点 `#isoBtn` 调 `setIsometric()`，渲染切到平行投影，但 group 里两个按钮都没变（`syncProjectionUI()` 用 `!persp` 把 `is-on` 给了 `#projOblique`），于是「亮斜二测、画正等轴测」。
- 改法：整行按钮删除；`#projAxon` 作为第三个 `.projection-btn` 放进同一个 `.projection-seg`，文案「正等轴测」，`data-mode="axonometric"` 保持与两个兄弟的属性风格一致（`data-mode` 只被 `#designTools` 作用域的 `markModeButton()` 读取，投影行不在那个作用域里，不会被抢）。原来 `#isoBtn` 的 title 文案「三个轴向等比，接近平行投影」搬到 `#projAxon`。

- 补丁（`src/template.html`）：

```html
          <button class="iso-btn" id="isoBtn" type="button"
                  title="标准正等轴测：三个轴向等比，接近平行投影">正等轴测视角</button>

          <div class="projection-row" id="projectionRow">
            <span class="cap">三维投影</span>
            <div class="projection-seg" role="group" aria-label="三维投影方式">
              <button class="projection-btn is-on" id="projPersp" type="button" data-mode="perspective"
                      aria-pressed="true" title="灭点透视（默认）">灭点透视</button>
              <button class="projection-btn" id="projOblique" type="button" data-mode="oblique"
                      aria-pressed="false" title="斜二测：正面真形，深度 45° 且减半">斜二测</button>
            </div>
          </div>
```

```html
          <div class="projection-row" id="projectionRow">
            <span class="cap">三维投影</span>
            <div class="projection-seg" role="group" aria-label="三维投影方式">
              <button class="projection-btn is-on" id="projPersp" type="button" data-mode="perspective"
                      aria-pressed="true" title="灭点透视（默认）">灭点透视</button>
              <button class="projection-btn" id="projOblique" type="button" data-mode="oblique"
                      aria-pressed="false" title="斜二测：正面真形，深度 45° 且减半">斜二测</button>
              <button class="projection-btn" id="projAxon" type="button" data-mode="axonometric"
                      aria-pressed="false" title="正等轴测：三个轴向等比，接近平行投影（无灭点、无剪切）">正等轴测</button>
            </div>
          </div>
```

---

### [必修] CSS：`.projection-seg` 改三列等宽，窄屏不溢出

- 现状（锚点原文即当前代码）：`.projection-seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;flex:1}`，`.projection-btn` 只有 `min-height:28px;padding:0 4px`，没写 `min-width:0`，也没给文字留截断兜底。
- 行为：两列时每列 190px 上下，按钮文字永远宽裕；直接加第三列会变成三列 `1fr`，而 `grid` 的 `1fr` 默认带 `min-width:auto`，中文长标签在窄屏会顶出 `.projection-row`。
- 改法：`repeat(3,minmax(0,1fr))` + `min-width:0`，让三列严格等比、可压缩；按钮再补 `min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis` 作为兜底。实际宽度：dock 452px 减去左右 border 2、padding 18 得内容宽 432，减去 `三维投影` 的 cap（10px 字号约 41px）与两处 6px/3px gap，`#projAxon` 列约 126px；10px 字号 4 个汉字约 41px，加 8px padding 也只占 49px，余量足够，四字/五字都完整显示。≤899px 时 dock 变 `left/right:8px; width:auto`，320px 小屏算下来每列约 77px，仍大于 49px，且 `minmax(0,1fr)` 保证不再溢出。不需要额外加媒体查询。

- 补丁（`src/template.html`）：

```css
.projection-seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;flex:1}
.projection-btn{
  min-height:28px;padding:0 4px;border:1px solid var(--line);background:#fff;
  color:var(--ink-2);font-family:inherit;font-size:10px;letter-spacing:.02em;
  cursor:pointer;transition:background .14s,border-color .14s,color .14s;
}
```

```css
/* 三选一：灭点透视 / 斜二测 / 正等轴测。452px dock 内容宽 432，扣掉 cap 与 2 个 3px gap
   后每列约 126px；10px 字号四个汉字约 41px，余量充足。
   minmax(0,1fr) + min-width:0 是关键：默认 1fr 的最小尺寸是 auto，窄屏会把行顶破 */
.projection-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;flex:1;min-width:0}
.projection-btn{
  min-width:0;min-height:28px;padding:0 4px;border:1px solid var(--line);background:#fff;
  color:var(--ink-2);font-family:inherit;font-size:10px;letter-spacing:.02em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  cursor:pointer;transition:background .14s,border-color .14s,color .14s;
}
```

---

### [必修] CSS：删掉 `.iso-btn` 死样式

- 现状（锚点原文即当前代码）：`.iso-btn` 独占一段，`width:100%` 的整行外观，配合 `#isoBtn` 使用。
- 行为：`#isoBtn` 删掉后这三条规则无人命中，属于死代码；留着会让后来的人以为还有整行按钮。
- 改法：整段替换成一行说明注释，保留位置标记，不留空行错位。

- 补丁（`src/template.html`）：

```css
.iso-btn{
  width:100%;min-height:30px;border:1px solid var(--line);background:#fff;color:var(--ink-2);
  font-family:inherit;font-size:10.5px;letter-spacing:.03em;cursor:pointer;
  transition:background .14s,border-color .14s,color .14s;
}
.iso-btn:hover{border-color:var(--accent);color:var(--accent)}
.iso-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
```

```css
/* 原「正等轴测视角」整行按钮已并入 .projection-seg 的三选一，.iso-btn 随之下线 */
```

---

### [必修] JS 常量：新增 `projAxonBtn`，删除 `isoBtn` 引用

- 现状（锚点原文即当前代码）：`#projPersp`、`#projOblique` 有常量，`isoBtn` 在第 86 行单独一个常量，中间隔着 `sheetBtn`。
- 行为：`isoBtn` 只在第 3858 行被 `addEventListener` 用一次；DOM 里删掉 `#isoBtn` 后它会变成 `null`，等到那一行执行就 `TypeError`，整脚本挂掉。
- 改法：`projAxonBtn` 紧贴两个兄弟声明；`isoBtn` 常量删除。

- 补丁（`src/app.js`）：

```js
const projObliqueBtn = document.getElementById('projOblique');
const projFoot = document.getElementById('projFoot');
```

```js
const projObliqueBtn = document.getElementById('projOblique');
/* 第三个投影方式：正等轴测。和斜二测共用 obliqueCamera，靠 orthoStyle 区分剪切与否 */
const projAxonBtn = document.getElementById('projAxon');
const projFoot = document.getElementById('projFoot');
```

---

### [必修] JS 常量（二）：删除 `isoBtn` 声明

- 现状（锚点原文即当前代码）：`isoBtn` 夹在 `sheetBtn` 与 `sheetOverlay` 之间。
- 行为：同上，DOM 元素不存在后这个常量恒为 `null`，是唯一还指向已删元素的地方（另有第 3858 行监听器，见后面单独一条）。
- 改法：整行删掉，前后两行保持原样。

- 补丁（`src/app.js`）：

```js
const sheetBtn = document.getElementById('sheetBtn');
const isoBtn = document.getElementById('isoBtn');
const sheetOverlay = document.getElementById('sheetOverlay');
```

```js
const sheetBtn = document.getElementById('sheetBtn');
const sheetOverlay = document.getElementById('sheetOverlay');
```

---

### [必修] `syncProjectionUI()`：三态高亮 + 三个 `aria-pressed`，`projFoot` 文案逐字不动

- 现状（锚点原文即当前代码）：只有 `persp` 一个布尔，`projObliqueBtn` 拿 `!persp`，`projAxonBtn` 根本不存在；`projFoot` 的三元表达式已经正确区分 `axonometric`。
- 行为：这是本次 bug 的现场——正等轴测时 `persp === false`，`#projOblique` 拿到 `is-on` 和 `aria-pressed="true"`，画面对、灯不对。
- 改法：拆成 `persp / axon / oblq` 三个互斥布尔，`axon` 必须是 `!persp && orthoStyle === 'axonometric'`；`oblq` 用 `!persp && !axon` 兜剩余，保证任何时刻有且只有一个按钮 `is-on`、一个 `aria-pressed="true"`。`projFoot` 的三元表达式和 `projFoot.dataset.os` 原样保留——`updateReadout()` 里第 3958 行写的是同一组字符串（`'正交 · 二维视图'` / `'灭点透视 · 有灭点'` / `'正等轴测 · 平行投影'` / `'斜二测 · 无灭点'`），两边必须逐字一致，这里一个字都不改。
- 说明：`is2D` 时 `projectionMode` 不会被改写，所以二维态下会有一个按钮亮着而 `projFoot` 写「正交 · 二维视图」。这是原行为（透视/斜二测两态本来就这样），不在本次范围内，保持不动。

- 补丁（`src/app.js`）：

```js
function syncProjectionUI(){
  const persp = projectionMode === 'perspective';
  projPerspBtn.classList.toggle('is-on', persp);
  projObliqueBtn.classList.toggle('is-on', !persp);
  projPerspBtn.setAttribute('aria-pressed', persp ? 'true' : 'false');
  projObliqueBtn.setAttribute('aria-pressed', !persp ? 'true' : 'false');
  projFoot.textContent = is2D
    ? '正交 · 二维视图'
    : (persp ? '灭点透视 · 有灭点'
             : (orthoStyle === 'axonometric' ? '正等轴测 · 平行投影' : '斜二测 · 无灭点'));
  projFoot.dataset.os = String(orthoStyle);
}
```

```js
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
```

---

### [必修] `setProjectionMode()`：离开正等轴测要判成「变了」，否则不重建矩阵、不记历史

- 现状（锚点原文即当前代码）：`resetOrthoStyle()` 先无条件把 `orthoStyle` 打回 `'oblique'`，然后 `const changed = mode !== projectionMode`。
- 行为：从正等轴测点「斜二测」时 `projectionMode` 本来就是 `'oblique'`，`mode !== projectionMode` 为假 → `changed === false` → 第 395 行 `if (record && changed)` 不成立，既不 `pushHistory()` 也不 `autoSaveProject()`，撤销栈里没有这一步。剪切复位本身能落地（`resetOrthoStyle()` 已经把 `orthoStyle` 改回 `'oblique'`，紧接着第 386 行 `obliqueCamera.updateProjectionMatrix()` 走进 `updateObliqueProjection()` → 重新 `applyObliqueShear()`），但「切过去了」这件事没有被记录，和透视↔斜二测的行为不一致。
- 改法：在 `resetOrthoStyle()` 之前先抓一次 `wasAxon`，`changed` 用 `mode !== projectionMode || wasAxon`。`wasAxon` 为真时，`changed` 必然为真，后面 `mode === 'oblique'` 分支里的 `obliqueCamera.updateProjectionMatrix()` 就会在 `orthoStyle === 'oblique'` 下重算矩阵（带剪切），同时补上历史与自动保存。`changed` 只在第 395 行用到，别处没有分支依赖它，改动是安全的；`setView()`、`restoreState()`、初始化那几处 `record = false` 的调用不受影响，因为 `record && changed` 短路在先。

- 补丁（`src/app.js`）：

```js
function setProjectionMode(mode, record){
  if (mode !== 'perspective' && mode !== 'oblique') return;
  if (placementActive) stopPlacement();
  resetOrthoStyle();
  const changed = mode !== projectionMode;
  projectionMode = mode;
```

```js
function setProjectionMode(mode, record){
  if (mode !== 'perspective' && mode !== 'oblique') return;
  if (placementActive) stopPlacement();
  /* 离开正等轴测也算“变了”：那时 mode 仍是 oblique，只比 mode 会判成没变，
     于是不记历史、不自动保存。先存旧 orthoStyle 再复位 */
  const wasAxon = orthoStyle === 'axonometric';
  resetOrthoStyle();
  const changed = mode !== projectionMode || wasAxon;
  projectionMode = mode;
```

---

### [必修] 事件绑定：三个按钮各就各位，`#isoBtn` 监听器下线

- 现状（锚点原文即当前代码）：第 401-402 行绑透视与斜二测；`#isoBtn` 的监听器在第 3858 行，`setIsometric(); pushHistory();`。
- 行为：`#isoBtn` 没了以后第 3858 行对 `null` 调 `addEventListener`，脚本崩在初始化阶段，整个应用白屏——这比高亮错位严重，必须先删。
- 改法：三个按钮统一风格绑定；`#projAxon` 的 handler 复刻原 `#isoBtn` 的 `setIsometric(); pushHistory();`，加一个 `wasAxon` 守卫，避免在已经是等轴测时重复点把历史栈刷满（`setIsometric()` 会重摆相机，但状态没变，记一条历史没意义）。斜二测那条**不要**自己再写 `resetOrthoStyle()` + `updateProjectionMatrix()`：`setProjectionMode('oblique')` 内部已经做了，外面重复一遍只会让矩阵算两次。

- 补丁（`src/app.js`）：

```js
projPerspBtn.addEventListener('click', () => setProjectionMode('perspective', true));
projObliqueBtn.addEventListener('click', () => setProjectionMode('oblique', true));
```

```js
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
```

---

### [必修] `#isoBtn` 监听器删除（`isoBtn` 的最后一个引用点）

- 现状（锚点原文即当前代码）：`setIsometric()` 收尾的 `requestFrame()` 之后一行就是 `isoBtn.addEventListener(...)`，再往下是 `detectViewKey()`。
- 行为：见上一条——这是 `grep isoBtn` 在 `src/app.js` 里的最后一处。
- 改法：整行删除，`setIsometric()` 的收尾与 `detectViewKey()` 之间不留空行错位。功能不丢：新的 `#projAxon` handler 已经在调 `setIsometric()`。

- 补丁（`src/app.js`）：

```js
  requestFrame();     /* 投影矩阵变了，签名对比不一定捕捉得到，显式唤醒 */
}

isoBtn.addEventListener('click', () => { setIsometric(); pushHistory(); });

function detectViewKey(){
```

```js
  requestFrame();     /* 投影矩阵变了，签名对比不一定捕捉得到，显式唤醒 */
}

function detectViewKey(){
```

---

### [必修] `setIsometric()` 与 `setProjectionMode('oblique')` 的配合：顺序不能调

- 现状（锚点原文即当前代码）：`setProjectionMode('oblique', false);` 紧接着 `orthoStyle = 'axonometric';`，原注释解释了「借正交相机 + 关剪切」，但没写清这四行的顺序是硬约束。
- 行为：`setProjectionMode` 第一件事就是 `resetOrthoStyle()` 把 `orthoStyle` 打回 `'oblique'`。若有人「整理」成先设 `orthoStyle = 'axonometric'` 再调 `setProjectionMode('oblique')`，剪切会被重新打开，等轴测退化成斜二测；若漏掉第 3848 行的 `obliqueCamera.updateProjectionMatrix()`，矩阵还停在带剪切的那一版。三态 UI 上线后 `orthoStyle` 成了高亮的第二个真源，这个顺序更不能再错。
- 改法：只动注释，把约束和「末尾必须自己重建一次矩阵」写死在原位；代码一行不变（渲染行为不动）。同时确认：`setIsometric()` 末尾的 `syncProjectionUI()` 是在 `orthoStyle = 'axonometric'` 之后跑的，所以三态版能正确点亮 `#projAxon`；`requestFrame()` → `syncModeBadge()` 走 `orthoStyle` 判断，徽条照旧显示「正等轴测 · 平行投影」，`syncModeBadge()` 一行不用改。

- 补丁（`src/app.js`）：

```js
  setProjectionMode('oblique', false);
  orthoStyle = 'axonometric';
```

```js
  /* 顺序是硬约束，别整理成“先设 orthoStyle 再切相机”：
     1) setProjectionMode('oblique') 内部第一步就是 resetOrthoStyle()，会把 orthoStyle 打回 'oblique'，
        所以必须先切相机、后改 orthoStyle；
     2) 切相机那次 updateProjectionMatrix 是在“带剪切”的 orthoStyle 下算的，
        下面必须再自己重建一次（第 3848 行），否则矩阵还留着 45° 斜边；
     3) 末尾 syncProjectionUI() 要在 orthoStyle = 'axonometric' 之后跑，三态高亮才认得正等轴测 */
  setProjectionMode('oblique', false);
  orthoStyle = 'axonometric';
```

---

### [自检] 打包、残留、布局实测、真值表

三步，全在副本上做，`src/` 两个目标文件没被写过一个字节（`LastWriteTime` 仍是 2026-11-28 00:23:50 / 00:25:47，早于本次会话）：

1. `src/` 整份复制到 `%TEMP%\projui\check\src\`。
2. 用脚本**解析本文件**的补丁代码块，按出现顺序两两配对（前者=锚点原文，后者=替换文本），在副本上逐条替换；每条断言「锚点在目标文件里恰好出现 1 次」，出现 0 次或 2 次立即抛错中止。所以文档里写错一个空格，这一步就过不去。
3. 用项目自带的 esbuild（`build/node_modules/esbuild`，与 `build/build2.mjs` 同一份、同参数 `bundle / format=iife / target=chrome100 / nodePaths=build/node_modules`）打包副本的 `src/app.js`。

补丁应用结果（10 条，全部唯一命中）：

| # | 文件 | 行数 原→新 |
|---|---|---|
| 1 | template.html | 12 → 11 |
| 2 | template.html | 6 → 10 |
| 3 | template.html | 7 → 1 |
| 4 | app.js | 2 → 4 |
| 5 | app.js | 3 → 2 |
| 6 | app.js | 12 → 22 |
| 7 | app.js | 6 → 9 |
| 8 | app.js | 2 → 11 |
| 9 | app.js | 6 → 4 |
| 10 | app.js | 2 → 8 |

打包：`BUNDLE OK bytes=1228160 warnings=0`，无 error（bundle 约 1.23 MB，体积主要是内联的 three.js）。

残留 grep（在打过补丁的副本上）：

| 符号 | template.html | app.js | 结论 |
|---|---|---|---|
| `isoBtn` | 0 | 0 | 完全清除，无悬空引用 |
| `iso-btn` | 1 | — | 只剩墓碑注释那行，无 CSS 规则 |
| `projAxon` | 1 | 5（4 行） | 1 个按钮 + 常量/`classList`/`setAttribute`/`addEventListener`（`getElementById('projAxon')` 与常量同一行，故计数 5） |
| `projFoot.textContent` | — | 3 | `syncProjectionUI()` 1 处 + `updateReadout()` 2 处（二维分支 + 三维分支），共 4 种字符串，逐字一致 |

布局实测（探针页，`*{box-sizing:border-box}`，只用补丁后的 CSS）：

| 场景 | dock 宽 | 内容宽 | `三维投影`cap | 三列列宽 | 行溢出 | 文字溢出 | 标签实测宽 |
|---|---|---|---|---|---|---|---|
| 常态 452px dock | 452 | 432 | 40.8 | 126.5 / 126.5 / 126.5 | 0 | 0 | 灭点透视 40.8、斜二测 30.6、正等轴测 40.8（占列宽 32%） |
| ≤899px（320 视口 → dock 304） | 304 | 284 | 40.8 | 77.2 / 77.2 / 77.2 | 0 | 0 | 同上，最宽的 40.8 仍只占 53% |

真值表（不是手推的：把副本里**真实的** `syncProjectionUI()`、`setProjectionMode()`、`setIsometric()`、`resetOrthoStyle()` 和整段真实 `addEventListener` 注册代码切出来，在桩 DOM 上跑，点击走的是真实 handler；`hist` = `pushHistory()` 累计次数，`重建` = `obliqueCamera.updateProjectionMatrix()` 调用次数增量）：

| 场景 | projectionMode | orthoStyle | aria-pressed persp/obl/ax | `is-on` | hist | 重建 | projFoot |
|---|---|---|---|---|---|---|---|
| 初始（`syncProjectionUI()` 跑一次） | perspective | oblique | true / false / false | 1/0/0 | 0 | 0 | 灭点透视 · 有灭点 |
| 点「灭点透视」 | perspective | oblique | true / false / false | 1/0/0 | 0（没变，不记） | 0 | 灭点透视 · 有灭点 |
| 点「斜二测」 | oblique | oblique | false / true / false | 0/1/0 | 1 | +1 | 斜二测 · 无灭点 |
| 点「正等轴测」 | oblique | axonometric | false / false / true | 0/0/1 | 2 | +2 | 正等轴测 · 平行投影 |
| 再点「正等轴测」 | oblique | axonometric | false / false / true | 0/0/1 | 2（守卫拦住，不重复记） | +2 | 正等轴测 · 平行投影 |
| 正等轴测 → 点「斜二测」 | oblique | oblique | false / true / false | 0/1/0 | 3（`wasAxon` 判成变了） | +1（带剪切重建） | 斜二测 · 无灭点 |
| 斜二测 → 再点「斜二测」 | oblique | oblique | false / true / false | 0/1/0 | 3（没变，不记） | +1 | 斜二测 · 无灭点 |
| 斜二测 → 点「正等轴测」 | oblique | axonometric | false / false / true | 0/0/1 | 4 | +2 | 正等轴测 · 平行投影 |
| 正等轴测 → 点「灭点透视」 | perspective | oblique | true / false / false | 1/0/0 | 5 | 0（透视相机） | 灭点透视 · 有灭点 |
| 二维视图态（`is2D`，未点击） | oblique | axonometric | false / false / true | 0/0/1 | 6 | — | 正交 · 二维视图 |
| 二维视图 → 点「正等轴测」 | oblique | axonometric | false / false / true | 0/0/1 | 6（已在等轴测） | +2 | 正等轴测 · 平行投影（`setIsometric` 先 `leave2D()`） |
| 正等轴测 → 点六视向 `setView()` | perspective | oblique | true / false / false | 1/0/0 | 不记（`record=false`） | 0 | 灭点透视 · 有灭点 |

不变量（12 行全部逐行断言）：**每行恰好 1 个按钮带 `is-on`、恰好 1 个 `aria-pressed="true"`，且两者是同一个按钮** —— PASS。

已知边界（本次不碰，别当回归）：`captureState()` 只持久化 `projection: projectionMode`，`orthoStyle` 不在快照里，所以正等轴测下刷新/恢复工程会回到斜二测（灯跟着回到斜二测，界面不撒谎，但模式丢了）。要修是另一件事：`orthoStyle` 写进 `captureProjectState()`、`restoreState()` 里在 `setProjectionMode` 之后还原、旧工程缺字段时兜底 `'oblique'`。按要求「不改变三个模式的渲染行为」，这里只记录不动手。

要求逐条核对（16 条，全量列出）：

| # | 要求 | 结论 |
|---|---|---|
| 1 | 三按钮 `#projPersp`/`#projOblique`/`#projAxon` 同排，grid 三列等宽 | 符合（补丁 1 + 2，实测 126.5/126.5/126.5） |
| 2 | 删掉独立 `#isoBtn` | 符合（补丁 1/3/4/5/9，grep `isoBtn` = 0） |
| 3 | 三态高亮（perspective / oblique+oblique / oblique+axonometric） | 符合（补丁 6） |
| 4 | 三个 `aria-pressed` 同步 | 符合（补丁 6，逐行断言 PASS） |
| 5 | `projFoot` 与 `modeBadge` 判断逻辑不动，两处 `projFoot` 写入一致 | 符合（文案逐字保留；`syncModeBadge()` 零改动；`updateReadout()` 零改动） |
| 6 | 正等轴测调 `setIsometric()`；斜二测复位 `orthoStyle` 并重建矩阵 | 符合（补丁 8 + 7；实测「正等轴测 → 斜二测」`orthoStyle` 回到 `oblique`、矩阵 +1 次重建、历史 +1） |
| 7 | 覆盖 DOM / CSS / 事件绑定 / 三态 / `setIsometric` 配合 / `isoBtn` 移除（grep 确认） | 符合（10 条补丁 + 残留表） |
| 8 | 格式：`### [必修]`、现状/改法/补丁、锚点唯一且 ≥2 行、CSS 与 JS 分开 | 符合 |
| 9 | 不加依赖、不加 import/export | 符合（只动 DOM/CSS/既有函数体） |
| 10 | 452px dock 三列放得下，中文 4-5 字可显示 | 符合（列宽 126.5，四字 40.8，占 32%） |
| 11 | ≤899px 不溢出 | 符合（`minmax(0,1fr)` + `min-width:0` + 省略号；304 dock 实测三列 77.2、溢出 0） |
| 12 | 不改变三个模式的渲染行为 | 符合（`applyObliqueShear`、`updateObliqueProjection`、`setIsometric` 的坐标计算全未改，只加注释） |
| 13 | 自检：esbuild 打包通过 + 真值表 | 符合（BUNDLE OK 1228154 字节 / 0 warnings；真值表为实测） |
| 14 | 交付路径 `docs/patch-projui.md` | 符合 |
| 15 | 只读分析，禁止修改目标文件 | 符合（`src/` 两文件 mtime 未变，全部验证在 `%TEMP%` 副本） |
| 16 | 先看技能目录 | 符合（`~/.dsh/skills` 下只有 office/docx/pptx/xlsx、错题、说话风格类，无前端补丁/状态机技能，直说后继续） |

不符合：0；被替代：0。
