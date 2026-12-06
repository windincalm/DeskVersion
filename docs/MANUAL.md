# DeskVersion 改代码手册

写给接手的人。读完应该能做到：拿到一个需求，知道该动哪个文件的哪一段，以及动了之后哪里会跟着坏。

- 版本锚点：`v0.1.0` 打在 `7f8ac7d`；本文的行号按 `1e16c76` 核（这个提交修了 `exportPNG`，见 10.2）
- 行号全部按当前工作树。改动一提交，行号就会漂，看函数名比看数字可靠
- 行号写法：`app.js:1428` 指 `src/app.js` 第 1428 行，其余类推
- 没验证过的判断会标「（未核实）」。本文里出现这个标记的地方，别当结论用

---

## 0. 先说清楚这份东西的形状

代码只有四层，从上往下单向依赖：

```
template.html      DOM + 全部 CSS。1225 行，<style> 占 1-871，body 占 873-1222
     │             <!--APP_SCRIPT--> 是脚本占位（template.html:1223）
app.js             5334 行。场景、相机、交互、渲染循环、存档，全在这一个文件
     │
core/extend.js     227 行。功能注册 / 工具路由 / 服务注入 / 事件总线
     │
features/*.js      一个文件一个功能。目前只有 measure.js（159 行）
lib/*.js           纯逻辑：util.js(66) geometry.js(145) dim.js(118)。不碰 DOM
```

`app.js` 不是"入口薄壳"，它是主体。5334 行里没有第二个入口，`build2.mjs` 直接把它当 entrypoint 打。所以"改 app.js 一行不用动"只对**加功能**成立，改渲染、改相机、改存档都必须进 `app.js`。

`app.js` 用 `/* ========== xxx ========== */` 分节，一共 41 个分节注释。跳转靠这个注释串搜，比记行号稳。

---

## 1. 这是什么

一句话：**把六种基本形体按第一角画法投影成三视图，并且能反过来对着三视图核对模型。**

它不是 CAD，边界得说死，因为新需求十有八九会撞在这几条上：

| 不是 | 原因 | 代码证据 |
|---|---|---|
| 不是参数化建模 | 没有特征树、没有草图约束求解 | 数据只有 `currentShape` + `extraItems`，见第 5 节 |
| 不是实体建模内核 | 没有 B-rep，没有半边结构，布尔运算无从谈起 | 形体来自 `makeGeometries`，硬编码 6 个（`geometry.js:15-27`） |
| 不是绘图软件 | 画不出线条，也没有单段尺寸/直径/半径/角度 | 标注只有总体长/高/宽（`app.js:546-559`） |
| 不是渲染器 | 没有光照编辑、材质库、后期 | 三盏平行光 + 半球光写死（`app.js:200-209`） |
| 不是多文档应用 | 一个页面一个工程 | 存档键单一，`orthographicLab.project.v1`（`app.js:4377`） |

产品形态是两个东西：

```
① 单文件网页
   dist/DeskVersion.html   1,288,276 字节
   里面 100% 内联：three.js、样式、图标（data URI，template.html:7）、脚本
   断网可跑，file:// 双击可跑，起不了服务也能跑

② Windows 桌面外壳
   launcher/DeskVersionHost.cs  WinForms + WebView2
   编译成 DeskVersion.exe，任务栏图标是程序自己的立方体
   它只做三件事：声明 DPI 感知、开一个 WebView2、Navigate 到同目录的 DeskVersion.html
```

外壳的实质是"带自己图标的浏览器窗口"。`Boot()` 建了一个独立 UserData 目录（`%LOCALAPPDATA%\DeskVersion\webview`），关掉了右键菜单、状态栏、DevTools，自己持有 `CoreWebView2Controller`。ZoomFactor 保持 1，DPI 只走 `RasterizationScale`。**没有 IPC，没有原生桥**，网页不知道自己在 WebView2 里。

---

## 2. 用户怎么用

按第一次打开的顺序写。写这段的目的不是教用户，是让你改交互时知道用户手里有什么。

### 2.1 打开：先看见一个长方体

`app.js:5311-5334` 是启动段，顺序是死的：

```
buildShape('box')                    → 先有几何，后面所有取景才有 R 可算
perspectiveCamera 摆到 (1,0.85,1.35)  → 等轴测视角看长方体
setProjectionMode('perspective',false)
rAF → resize(); requestFrame(); initProjectHistory(); updateReadout()
```

`initProjectHistory()` 放在 rAF 里（`app.js:5332`），因为它可能从 localStorage 恢复上一个工程，而恢复要改相机、改材质、可能要进二维视图——这些都得等第一次 `resize()` 把 `viewportBox()` 的缓存算出来之后才准。

首次访问（没有存档、也没写过 `orthographicLab.projectionPrimary.v1`）会再摆一次等轴测视角并写这个键（`app.js:5024-5036`）。所以"第一次打开永远是灭点透视 + 斜 45° 看过去"，不是随机。

![主界面](images/ui.png)

屏幕上能看见的：顶栏（品牌 + `MECHANICAL DRAWING / 01`），左侧大空白是三维视口，右下角一块 452px 宽的面板叫 dock，左上角一行灰字提示，左下角 XYZ 图例。

dock 默认停在**视图**组（`template.html:912` 那个 `is-on`）。这是刻意的：第一次进来最可能干的事是转视角和点小窗，不是建模。

### 2.2 拖动、滚轮、右键

| 动作 | 结果 | 实现 |
|---|---|---|
| 左键按住拖 | 绕原点旋转 | OrbitControls，`configureOrbit`（`app.js:225-233`）：`enablePan=false`、极角限制 0.08~π−0.08、阻尼 0.09 |
| 滚轮 | 拉近拉远 | OrbitControls 的 dolly。距离上下限 `R*1.35 ~ R*5.2`（`app.js:2302-2305`），变大变小时会被 `syncProjections` 重算（`1216-1235`） |
| 右键 | 按层级退出一层 | `contextmenu` 一个监听干完所有事（`app.js:1000-1059`） |
| Esc | 同上，但优先级不同 | 走 `DV_KEYMAP` order 20（`app.js:1905-1917`） |

**没有平移。** `enablePan` 三次都是 false（`app.js:229`、`246`、`2932`）。想加平移要同时改 `controls.target` 和所有依赖 `target` 的取景逻辑（`fitDistance`、`fitViewToModel`、`renderPlate` 的 live 分支），不建议。

右键的退出顺序写在 `app.js:1038-1056`：颜色 → 固定 → 二维 → 透视 → 网格。Esc 的顺序不一样，是 放置 → 图纸 → 颜色 → dock（`1905-1917`）。这两个顺序不一样是历史原因，别顺手统一——用户已经形成了肌肉记忆。

### 2.3 三个投影到底差在哪

这是全项目最容易讲错的地方。三个按钮，两台正交相机，一个共享的 `orthoStyle` 变量。

| 按钮 | `projectionMode` | `orthoStyle` | 相机 | 视觉效果 |
|---|---|---|---|---|
| 灭点透视 | `'perspective'` | 无所谓 | `perspectiveCamera`（fov 34，`app.js:194`） | 有灭点，近大远小 |
| 斜二测 | `'oblique'` | `'oblique'` | `obliqueCamera` + 45° 剪切 | 正面保持真形，深度轴 45° 斜出去、长度减半 |
| 正等轴测 | `'oblique'` | `'axonometric'` | **同一台** `obliqueCamera`，剪切被跳过 | 三个轴向等缩，纯平行投影，无反斜边 |

斜二测的剪切是直接改投影矩阵的四项（`applyObliqueShear`，`app.js:2053-2063`）：

```js
m[8]  += mx * OBLIQUE_K;          // x 方向剪切斜率
m[9]  += my * OBLIQUE_K;
m[12] += mx * OBLIQUE_K * dist;   // 按相机距离补平移，否则物体会斜着漂
m[13] += my * OBLIQUE_K * dist;
```

`OBLIQUE_K = -0.3535533905932738`（`app.js:2049`），就是 `0.5 × cos45°`：深度轴减半、再按 45° 斜出去，在屏幕两轴上的投影分量各是 0.3536，符号为负表示朝左下。

正等轴测真正"关掉剪切"的地方只有一行：`applyObliqueShear` 开头 `if (orthoStyle === 'axonometric') return;`（`app.js:2054`）。视锥、取景、拾取全部复用斜二测那份代码。

**为什么这很重要**：三态高亮的唯一真源是 `projectionMode + orthoStyle` 的组合（`syncProjectionUI`，`app.js:348-363`）。给按钮各记一个 `isOn` 布尔值，三处状态就会打架——`app.js:342-347` 那段注释就是在骂这件事。

![正等轴测](images/isometric.png)

### 2.4 四个小窗

dock 视图组顶部是一排四个小窗（`template.html:950` 的 `#plates`，内容由 `app.js:694-740` 生成）：

| 窗 | 类型 | 点它会怎样 |
|---|---|---|
| 主视图 | `fixed`，视线 +Z | `enter2D('front')` |
| 俯视图 | `fixed`，视线 +Y，up 是 −Z | `enter2D('top')` |
| 左视图 | `fixed`，视线 −X | `enter2D('left')` |
| 当前视向 | `live`，跟着主相机 | `setIso()` 回自由视角 |

四个都有自己的 `WebGLRenderer`（`app.js:720`）和 `OrthographicCamera`（`732`），共用 `pScene` 和 `projGroup`（`689`、`2188`、`2299`）。也就是说小窗里画的是实体的**平涂副本**，不是主场景——主场景的逐面颜色、透视透明、虚线都不影响它。

小窗尺寸/像素比没变就不重设（`renderPlate`，`app.js:3905-3914`）。这段是性能补丁：早期每帧 `setSize` 会重写 `canvas.width` 并清缓冲，拖动时四个窗一起闪。

### 2.5 怎么出二维图

点任意一个 fixed 小窗（或者按顶上的六视向按钮）→ `enter2D(key)`（`app.js:1725`）。它做的事：

1. `makeSolidOpaqueFor2D()` 强制不透明、开 `polygonOffset`（`1699-1717`）
2. `apply2DMaterial()` 换成 `flat2DMat` 平涂（`1671`）
3. `refreshFaceColorBuffer(true)` 用 `PLATE_FILL_COLOR`（`#d5d8cf`）作底色重刷顶点色（`1675`）
4. 隐藏线材质换成更短的虚线 `hidden2DMat`（`1407`）
5. 关网格、关坐标轴、底色换 `#fdfcf6`、禁掉 `xrayBtn`
6. `update2DCamera(key)` 摆正交相机，`controls2D.enabled = true`（只剩缩放）

出来后 `is2D = true`，主渲染走 `camera2D`（`loop` 里 `renderer.render(scene, is2D ? camera2D : camera)`，`app.js:4171`）。**注意 `camera` / `controls` 这两个指针没变**，还是三维那台——所以退出二维后视角不会跳。

退出有三条路：点"当前视向"小窗（先 `leave2D()` 再 `setIso()`）、点任意六视向按钮（`setView` 开头 `if (is2D) leave2D()`，`app.js:3817`）、右键（`contextmenu` 里有 `is2D` 分支，`1031-1035` 和 `1045-1048`）。

**Esc 不管二维。** `DV_KEYMAP` order 20 那一段（`app.js:1905-1917`）只处理放置/图纸/颜色/dock，没有 `is2D`。这是原行为，别以为是漏了。

### 2.6 标注

尺寸标注只在二维视图和标准图纸里有。开关在 dock 的**标注**组（`template.html:1029-1041`），一个"开/关"按钮 + 一个"1 格 = N mm"输入框。

- 开关状态存 `orthographicLab.dimensionsOn.v1`，比例存 `orthographicLab.mmPerUnit.v1`（`app.js:428-429`）
- 比例默认 100，钳在 0.01~100000（`clampMmPerUnit`，`app.js:433-437`）
- 画的时候是 `drawMainDimensions()`（`app.js:517`）：取 `solidGroup` 的世界包围盒 → 八个角投影到屏幕 → 求屏幕 AABB → `drawDimensionSet` 画线/箭头/文字
- 每帧都会被 `loop` 调到，靠 `dimLayerSignature` 挡重绘（`app.js:506-515`、`531-534`）。签名里塞了相机世界矩阵、投影矩阵、物体矩阵、比例、视图名——少一项就会出"模型转了标注不动"的 bug

二维视图里长/高/宽的取名是按视图换的（`app.js:546-551`）：主视图是 XY，俯视图竖着量 Z，左视图横着量 Z。

### 2.7 标准图纸

dock 的**图纸**组只有一个按钮（`template.html:1046`）→ `openSheet()`（`app.js:5107`）。

- 用独立的 `#sheetCanvas` 和独立 renderer（`ensureSheetRenderer`，`5089`），`autoClear = false`
- `renderSheet()`（`5158`）按第一角布局算三块矩形：主视图左上、俯视图主视图正下方、左视图主视图正右方（`5202-5204`）
- 每块用 `setViewport` + `setScissor` 画一次（`5242-5251`），画的是 `pScene` 里的平涂副本
- 标题栏、三个视图名是 HTML 覆盖层，不在 canvas 里（`template.html:1193-1212`）
- 尺寸层是 SVG 覆盖层 `#sheetDims`，`drawSheetDimensions` 每块各画一套（`app.js:562-586`）
- 关图纸时把绘图缓冲压到 1×1（`app.js:5141-5146`），下次打开重设。这是显存优化，别删

![三视图图纸](images/three-views.png)

导出走 `#sheetExport` → `exportSheet()`（`app.js:5259`）。它先把 canvas 拷进离屏 canvas，再把 `#sheetDims` 克隆成 SVG data URI 画上去，最后 `toDataURL`。**这条路径是好的**，可以当 `exportPNG`（见 10.2，坏的）的参考实现。

### 2.8 测量

按 `M`，或者 dock 建模组里"附加工具"那一行（`template.html:945` 的 `#toolBtns`，按钮由扩展内核生成）。

点第一个点 → 提示改字 → 点第二个点 → 屏幕上出现一条线加一个毫米数。再点一次从头开始。Esc 退出。

距离 = `a.distanceTo(b) * services.getMmPerUnit()`（`measure.js:52`）。所以它跟标注用的是同一个"1 格 = N mm"，改比例两处一起变。

测量不落盘、不进历史、不进撤销栈。`measure.js:51` 那句注释写得很清楚。

### 2.9 剩下三块

**组合建模**（建模组）：上面一排六个"整体预设"，点一下替换整个模型并清空组合；下面"基本图形放置"是往当前模型上叠基本体，有落位幽灵、有"替换已放置形体"复选框、有"完成放置"和"清空组合"。

**涂色**（`Y`，或 dock 左边那个浮动的"颜色调节"按钮 `#colorTab`，`template.html:1083`；CSS 定位在 `right:484px`，`template.html:633`）：打开色盘，点模型表面涂色。逐面颜色按 shape id 存在 `shapeFaceColors`（`app.js:787`），换形体再换回来颜色还在。

**固定/变换**（`#fixedBtn`，`template.html:1095`，默认停在 `right:600px`，`template.html:641`；色板展开时由 `--fixed-right` 推到 744px，`app.js:939`）：锁定相机，物体可动。点物体出 gizmo，圆环拖动旋转、方块上下拖动缩放，支点可选中心/顶点/定点。

---

## 3. 界面结构

### 3.1 DOM 树

```
body
└─ .page                             template:874   flex column, height 100%
   ├─ header                         template:876   固定高，border-bottom 1px 墨色
   │  ├─ .brand (svg.mark + h1 + p)  template:877
   │  └─ .tag                        template:888
   └─ main                           template:891   flex:1; padding 8px
      └─ section.stage              template:892   position:relative; overflow:hidden
         ├─ #wrap3d                  template:893   absolute inset:0
         │  ├─ <canvas>              app.js:137     主 WebGL
         │  ├─ svg#dimLayer          template:893   二维尺寸层（绝对定位覆盖）
         │  └─ svg#measureLayer      template:893   测量层
         ├─ .stage-hint              template:895   pointer-events:none
         ├─ #modeBadge               template:896   特殊状态才出现
         ├─ .axes                    template:897   XYZ 图例
         ├─ .dock#dock               template:899   absolute right/bottom 12px, width 452, z-index 5
         │  ├─ .dock-head            template:900   .cap + #viewTag + #dockClose
         │  ├─ .dock-tabs            template:910   5 个 .dock-tabbtn[data-group]
         │  ├─ .dock-group[build]    template:918
         │  ├─ .dock-group[view]     template:948   ← 默认展开
         │  ├─ .dock-group[annotate] template:1029
         │  ├─ .dock-group[drawing]  template:1043
         │  ├─ .dock-group[project]  template:1050
         │  └─ .dock-foot             template:1067  #projFoot + #vecTxt
         ├─ #dockTab                 template:1073  收起后的重开按钮（默认 display:none）
         ├─ #colorTab                template:1083
         ├─ #fixedBtn                template:1095
         ├─ #colorPanel              template:1105
         ├─ #transformPanel          template:1155
         ├─ #gizmo                   template:1168
         ├─ #sheetOverlay            template:1188
         └─ #designOverlay           app.js:2644    ← 运行时 createElement 出来，不在模板里
```

两点容易踩：

1. **dock 不是 `<aside>`，是 stage 里的绝对定位覆盖层。** 画布铺满整个 stage，dock 压在右边 452px 上。这就是"视图偏移"那套东西存在的原因（第 4.8 节）。
2. **`#designOverlay` 模板里没有**，第一次点"设计图形"才 `createElement`（`buildDesignUI`，`app.js:2643-2688`）。`grep template.html designOverlay` 什么也搜不到，别以为丢了。

### 3.2 dock 的五个分组

五个 `data-group`，一个 `setDockGroup(name)` 切换（`app.js:4355-4367`）：把所有 tab 的 `aria-selected` 和高亮刷一遍，再把不属于当前组的 `.dock-group` 设 `hidden`。

| 分组 | `data-group` | 模板行 | 装什么 | 谁在改 |
|---|---|---|---|---|
| 建模 | `build` | 918-946 | 六个整体预设 `#shapeBtns`、基本图形放置 `#primGrid` + 替换勾选 + 完成/清空/设计图形、面涂色 `#colorOpenBtn`、固定/变换 `#fixedOpenBtn`、附加工具槽 `#toolBtns` | `app.js:4231-4267`（生成按钮）、`2417-2495`（放置）、`2643+`（设计窗） |
| 视图 | `view` | 948-1027 | 四小窗 `#plates`、六视向 `#stdBtns`、三投影按钮、网格开关、透视看内部、虚线控制、透视透明度、旋转灵敏度 | `app.js:694-740`、`4218-4228`、`348-425`、`600-686`、`1506-1631` |
| 标注 | `annotate` | 1029-1041 | 尺寸开关 `#dimBtn`、比例 `#dimScale` | `app.js:452-597` |
| 图纸 | `drawing` | 1043-1048 | 打开三视图按钮 `#sheetBtn` | `app.js:5107` |
| 工程 | `project` | 1050-1065 | 撤销/重做/复位物体/清色、导出/导入项目、自动保存状态 `#projectStatus`、导出投影图 PNG `#exportBtn` | `app.js:4806-5061`、`4275`（PNG，坏的） |

分组切换有个副作用：`setDockGroup` 里如果正在放置基本体、且切去的不是 `build`，会先 `stopPlacement()`（`app.js:4356`）。因为放置依赖建模组的 UI 状态。

窄屏（≤899px）时 dock 变成底部整宽抽屉（`template.html:852-867`），`readViewportInset` 会认出这个形态，把让位方向从"右侧"改成"底部"（`app.js:277-287`）。

### 3.3 浮层什么时候出现

| 浮层 | DOM | 出现条件 | 关掉 | 关键函数 |
|---|---|---|---|---|
| 颜色面板 | `#colorPanel` template:1105 | `colorMode=true` 且 `colorPanelOpen=true` | `U` 退出调色 / `I` 只收面板 / 右键 / 关闭按钮 | `openColorPanel` `app.js:944`、`hideColorPanel` `956`、`exitColorMode` `964` |
| 变换支点面板 | `#transformPanel` template:1155 | `fixedMode && gizmoVisible`（`updateGizmoPosition` 里同时切 `hidden`） | 退出固定 / 进二维 / 进涂色 | `app.js:1160-1195` |
| gizmo | `#gizmo` template:1168 | 同上。位置由支点世界坐标投影到屏幕算（`app.js:1179-1180`），投影到相机后面（`z` 超出 −1~1）就整体隐藏 | 同上 | `updateGizmoPosition` `app.js:1160` |
| 图纸 | `#sheetOverlay` template:1188 | `sheetOpen=true`，且 renderer 建得起来 | 关闭按钮 / 点背景 / 右键 / Esc | `openSheet` `app.js:5107`、`closeSheet` `5134` |
| 设计窗 | `#designOverlay` 运行时建 | `dOpen=true` 且 overlay 有 `.on` 类 | ✕ / 点背景 / 右键 / Esc（先退绘图工具再退窗） | `openDesign` `app.js:3732`、`closeDesign` `3752` |
| 模式徽标 | `#modeBadge` template:896 | 有任一特殊状态（二维/固定/正等轴测/放置/涂色/透视）才显示 | 自动 | `syncModeBadge` `app.js:4119-4138` |
| 放置幽灵 | 三维场景里的 LineSegments | `placementActive=true` | 完成放置 / 右键 / Esc | `createPlacementGhost` `app.js:2382` |

浮层之间互斥的规则散在各处，但都遵循同一个模式：**打开 A 之前先把其他都关掉**。比如 `openDesign` 开头三行（`app.js:3733-3735`）依次关图纸、停放置、退涂色；`startPlacement` 开头五行（`2419-2423`）干同样的事。加新浮层时照抄这个顺序，不然会出现两个面板叠在一起。

---

## 4. 渲染管线

这是全文最长的一节。管线不难，难的是"哪份代码归哪台相机"。

### 4.1 三套相机，两个可变指针

```js
// app.js:193-198
const scene = new THREE.Scene();
const perspectiveCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
const obliqueCamera     = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
let projectionMode = 'perspective';
let camera  = perspectiveCamera;   // ← 可变指针
let controls = null;               // ← 可变指针

// app.js:241-242
const camera2D  = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const controls2D = new OrbitControls(camera2D, renderer.domElement);
```

`camera` 和 `controls` 是 `let`，`setProjectionMode` 换的是它们的指向（`app.js:374-375`）：

```js
camera   = mode === 'oblique' ? obliqueCamera   : perspectiveCamera;
controls = mode === 'oblique' ? obliqueControls : perspectiveControls;
```

**所有三维代码都读 `camera` / `controls`，不直接读 `perspectiveCamera`。** 例外只有两类：启动段（`app.js:5314-5325`）和需要同时管两台的地方（`syncProjections` `1216`、`fitViewToModel` `2025-2026`）。

`camera2D` 不进这套指针。二维视图期间 `camera` 还指着三维相机，只是渲染那一步换了参数（`app.js:4171`）。这个设计有代价：二维时点投影按钮，`setProjectionMode` 要专门把新相机对齐到当前二维视向（`app.js:380-391`），不然退出二维会跳到一个陈旧角度。

```
                     setProjectionMode('oblique')
      ┌──────────────────────────────────────────────────┐
      │                                                  ▼
┌────────────────┐                            ┌──────────────────┐
│ perspective    │                            │ oblique          │
│ camera  =persp │◀───────────────────────────│ camera  =oblique │
│ controls=      │  setProjectionMode(        │ controls=        │
│   perspCtl     │    'perspective')          │   obliqueCtl     │
└────────────────┘                            │ orthoStyle=      │
                                              │   'oblique'      │
                                              └────────┬─────────┘
                                                       │ setIsometric()
                                                       │ orthoStyle='axonometric'
                                                       ▼
                                              ┌──────────────────┐
                                              │ axonometric      │
                                              │ 同一台 oblique-  │
                                              │ Camera，剪切跳过 │
                                              └──────────────────┘

is2D=true 不参与这个状态机：它只改渲染用哪台相机
```

`setProjectionMode(mode, record)` 的完整副作用（`app.js:365-413`）：停放置 → 复位 `orthoStyle` → 换指针 → 二维时对齐 → 重算 Orbit 可用性 → 重算投影矩阵 → 挪 gizmo → 刷 UI → 刷提示 → 刷读数 → `renderLive()` → 可选记历史 + 自动保存。改动这个函数要顺着这条链全看一遍。

### 4.2 正等轴测：三步顺序是硬约束

`setIsometric()`（`app.js:3856-3885`）里有一段注释叫"顺序是硬约束"，值得单独讲：

```js
setProjectionMode('oblique', false);   // ① 内部第一步就 resetOrthoStyle()，把 orthoStyle 打回 'oblique'
orthoStyle = 'axonometric';            // ② 切完相机再改，否则被 ① 冲掉
... 摆到 (1,1,1) 方向 ...
obliqueCamera.updateProjectionMatrix();// ③ 必须手动再建一次矩阵
syncProjectionUI();                    // ④ 三态高亮要读到新 orthoStyle
```

①里那次 `updateProjectionMatrix` 是在**带剪切**的 `orthoStyle` 下算的，矩阵里留着 45° 斜边；③再算一次才真正"关掉剪切"。`app.js:3863-3868` 的注释把三条都写了，别整理成"更合理"的顺序。

### 4.3 四小窗：一份几何，四份副本

```
主场景 scene                          小窗场景 pScene
├─ solidGroup                        └─ projGroup
│   ├─ Mesh(colorGeo, solidMat)          ├─ Mesh(geo, fillMat)      平涂 d5d8cf
│   ├─ LineSegments(EdgesGeometry)       ├─ Mesh(geo, depthOnlyMat) 只写深度
│   ├─ Mesh(geo, depthOnlyMat)           ├─ LineSegments(EdgesGeom) 墨色棱线
│   ├─ Group(隐藏虚线链)                  └─ Group(隐藏虚线链)
│   └─ Points(顶点, 默认隐藏)
└─ 地面网格 / 坐标轴 / 灯光              （没有灯：小窗全是 Basic/Lines 材质）
```

`buildShape` 里对每个几何源都同时建两份（`app.js:2190-2243`）。四个小窗各自 `renderer.render(pScene, p.cam)`（`renderPlate` `3946`），几何是共享的，材质是共享的，只有相机各一份。

小窗相机在 `PLATES.forEach` 里建（`app.js:732`），固定窗用 `p.dir`/`p.up` 定向，live 窗用主相机的方向（`3920-3926`）：当主相机快正对 ±Y 时把 up 换成 ±Z，否则 `lookAt` 会退化。

投影模式为 `oblique` 时，**只有 live 窗**会套 45° 剪切（`app.js:3944`）——固定三视图必须没有斜边。

### 4.4 buildShape：一次搭四层

`buildShape(id, opts)`（`app.js:2151-2344`）是整个应用唯一的几何入口。六种形体和叠加体都走它。每个几何源做四件事：

```
makeGeometries(id) ──┬─ geo
                     │
                     ├─① buildColorGeometry(geo, palette)     lib/geometry.js:113
                     │     → colorGeo(带 color 属性) + groups + groupOf
                     │     → Mesh(colorGeo, solidMat)          renderOrder 3
                     │     → mesh.userData: faceGroups / triangleToGroup
                     │                      / colorGeometry / colorPalette
                     │
                     ├─② EdgesGeometry(geo, 26°)              app.js:2212
                     │     → LineSegments(edgeMat)             renderOrder 5
                     │     → 挂在 mesh 下面，跟着 mesh 一起变换
                     │
                     ├─③ Mesh(geo, depthOnlyMat)              app.js:2217
                     │     colorWrite:false, depthWrite:true   renderOrder 2
                     │     默认 visible=false，只在 xray+dashed 时开
                     │
                     └─④ buildHiddenLineGroup(geo, 26)        app.js:2223
                           把棱线接成连续折线再画虚线           renderOrder 4
                           默认 visible=false
```

四层里 ① 是颜色，② 是可见棱线，③ 是遮挡体，④ 是隐藏线。②③④ 用的都是同一份 `geo`（`geometry.dispose()` 幂等，所以 `clearGroups` 敢 traverse 全量释放，`app.js:2128-2148`）。

**材质是全局单例，任何情况下不许在这里 `dispose`**（`app.js:2131` 的注释）。`solidMat`、`edgeMat`、`depthOnlyMat`、`hiddenEdgeMat` 都是模块顶层常量，dispose 了下一个形体就白屏。

叠加体走第二条路（`app.js:2178-2185`）：`makeGeometries(item.id)` 出来后先 `geo.translate(pos)` 把顶点烘进几何，再进同一个四层循环。所以 `extraItems` 的位移**不是** object 变换，是顶点坐标——而整体模型的旋转/缩放是 `solidGroup` 的 TRS。两套变换叠在一起，`getFitRadius` 算的是合并后的世界包围球（`app.js:1977-1984`），这才是对的。

`opts` 三个开关的含义（`app.js:2153-2160`、`2334-2340`）：

| opts | 作用 |
|---|---|
| `keepView` | 保留相机快照，不重新取景 |
| `keepTransform` | 保留 `solidGroup` 的 pos/quat/scale（叠加、清空、还原存档时用） |
| `refit` | 强制重新取景，无视 15% 判定 |

默认（都不传）是"换形体"：清组合、清草图、重取景、把变换归零。六个预设按钮就是这条路径（`app.js:4245`）。

### 4.5 隐藏线怎么来的

`buildHiddenLineGroup(geo, threshold)`（`app.js:1428-1504`）干三件事：

1. `EdgesGeometry(geo, 26)` 拿出一堆**离散线段**（每条 2 个顶点）
2. 用坐标量化到 `1e-4` 做键，建邻接表，把首尾相接的线段串成**连续折线**
3. 每条折线一个 `Line` + `computeLineDistances()`，材质用 `hiddenEdgeMat`

第 3 步的 `computeLineDistances` 省掉就废：`LineDashedMaterial` 靠顶点上的距离属性决定哪一段画、哪一段空。不去算，整条线要么全实要么全虚。

第 2 步的串线也是必需的：不串的话每条棱单独算虚线相位，一条本该连续的棱会变成"虚线虚线虚线"接不上。

虚线之所以只在被挡住的地方出现，靠的是深度测试而不是几何计算（`app.js:1396-1404`）：

```js
const hiddenEdgeMat = new THREE.LineDashedMaterial({
  depthFunc: THREE.GreaterDepth,   // 只在比已有深度更远的地方通过
  depthWrite: false,
  dashSize: 0.12, gapSize: 0.08
});
```

配合 ③ 那个 `colorWrite:false` 的遮挡体先把实体深度写进去，结果就是：看得见的棱线被 ② 画了，被挡住的棱线只有"更远"的像素才被 ④ 画上——正好是虚线该出现的位置。

`applyDashedState()`（`app.js:1517-1529`）决定开不开：`active = is2D || (xrayOn && dashedOn)`。二维视图里永远开（工程制图的虚线是标配），三维里必须透视打开才有意义。同一函数顺手把 `solidMat.depthTest`、网格、坐标轴的深度测试一起翻——挡住棱线的同时还得让地面网格透过来。

### 4.6 透视看内部

`setXray(on)`（`app.js:1574-1631`）不是简单改 `opacity`，它做了一次 460ms 的缓动（`XRAY_FADE_MS`，`1545`），并且顺序有讲究：

```
进入：先 solidMat.transparent = true, depthWrite = false, needsUpdate = true
      → 再逐帧把 opacity 从当前值缓到 (100-透明度)/100
      → 每一帧 requestFrame()（透明度不进矩阵签名，不喊就不画）
      → t=1 停在目标值

退出：先缓回 1
      → 缓完了才 transparent=false / depthWrite=true / opacity=1
      → 否则最后一帧会突然变实
```

`xrayFadeToken` 是中断机制（`app.js:1593`、`1604`）：连续快速点开关时，旧的那条 `step` 链一看到 token 变了就自己退出，不会两条链抢着写 `opacity`。

`xrayFadeRAF` 非 0 时，主循环无条件多跑一帧（`app.js:4163` 的 `xrayBusy`）。少了这个判断，过渡期间画面会冻住。

### 4.7 按需渲染：静止 2 秒真的停

`loop()`（`app.js:4147-4182`）不是无条件 `requestAnimationFrame`。三层唤醒取并集：

```
① 输入网      window 捕获阶段挂 pointerdown/pointerup/click/wheel/keydown/input
              /change/resize/drop/paste → requestFrame()
              pointermove/touchmove/scroll → wakeFrame()（软唤醒，只排队不强制画）
              app.js:4188-4194
② 显式喊帧    requestFrame()   app.js:4106   硬唤醒：置 frameDirty + 重排 rAF
              renderLive()     app.js:3957   只标 liveDirty
              renderPlates()   app.js:3952   只标 platesAllDirty
③ 签名比对    viewSignalChanged()  app.js:4086
              比 camera.matrixWorld / projectionMatrix / solidGroup.matrixWorld
              （二维时再比 camera2D 的两份），共 80 个 double
```

签名用 `Float64Array`（`app.js:4073-4083`），换成 `Float32Array` 就废：`matrix.elements` 本来是 double，存进 float32 会被截断，`0.30000001192092896 !== 0.3` 永远成立，签名就变成"每帧都变了"，等于没有。

`IDLE_STOP_MS = 2000`（`app.js:4058`）。`requestFrame` 每次把 `idleDeadline` 推到"现在 + 2 秒"；`loop` 末尾只有在 `moving || xrayBusy || designOpen || now < idleDeadline` 时才排下一帧（`app.js:4179-4181`）。所以静止两秒后 rAF 链彻底断掉，CPU 归零。

重新起链只有两条路：`requestFrame()` 和 `wakeFrame()`。**加新交互时不喊帧，画面就不动。** 这是本项目最常见的新手 bug。

`paintPlates()`（`4064`）把四个小窗合到一帧里画，避免"拖动时四个窗各画一遍、主视口再画一遍"。

### 4.8 视图偏移：为什么要动投影矩阵

dock 是覆盖层，画布是整幅。不处理的话，模型居中在整幅画布的中心，右半边永远被 dock 压着。

`setViewOffset` 不行（`app.js:257-258` 注释）：它只平移不缩放，模型会从左沿被切掉。

现在的做法是三步，全在 `applyViewportClip`（`app.js:304-318`）：

```
① viewportBox()       算出可见矩形（CSS px）：{cw, ch, w, h, l, t}
                       右栏模式 wi = cw - (dock 左沿到画布右沿)
                       底部抽屉模式 hi = ch - (画布底到 dock 顶)
                       两侧都有下限：宽 ≥300，高 ≥200
                       app.js:269-301

② 视锥按可见区比例建   perspectiveCamera.aspect = vp.w / vp.h   app.js:325
                       oblique 的 halfW/halfH 也按 vp.w/vp.h 算   app.js:2075-2081
                       像素保持正方形，不拉伸

③ NDC 仿射进可见矩形   p' = k·p + t
                       kx = vp.w/vp.cw   tx = (2·l + w - cw)/cw
                       ky = vp.h/vp.ch   ty = (ch - 2·t - h)/ch
                       直接后乘投影矩阵的 x/y 两行（列主序，列向量）
                       然后重算 projectionMatrixInverse
```

最后那句必须做：拾取（`pickAt`）、投影（`dim.js` 里的 `.project()`）、标注全读 `projectionMatrix` 和它的逆。只改一个不改另一个，鼠标点哪都点不中。

三台相机都包在实例方法上（`app.js:322-333`）：

```js
perspectiveCamera.updateProjectionMatrix = function(){ ... base(); applyViewportClip(this); };
camera2D.updateProjectionMatrix          = function(){ base(); applyViewportClip(this); };
obliqueCamera.updateProjectionMatrix     = updateObliqueProjection;   // 2072-2096
```

斜二测那台是"先剪切、后裁剪"，顺序反了斜边的屏幕斜率会跟着 dock 宽度变（`app.js:2091-2093`）。

`obliqueCamera` 的包装里调的是 `THREE.OrthographicCamera.prototype.updateProjectionMatrix.call(obliqueCamera)`（`app.js:2087`），不是 `obliqueCamera.updateProjectionMatrix()`——后者就是它自己，会无限递归。

`viewportBoxCache` 必须在三处失效：`setDock`（`4348`）、`setDockGroup`（`4365`）、`resize`（`4014`）。漏一处，收起 dock 后模型还偏在左边。

### 4.9 一次点击的完整链路

给一个具体的：点"主视图"小窗。

```
pointerdown 捕获
  └─ extend.js:104 工具路由：没激活工具 → 放行
     └─ app.js:1098 涂色/固定判定：都没开 → return
        └─ OrbitControls 开始拖拽（没动鼠标就什么都没发生）

click
  └─ PLATES[i] 的监听（app.js:735）
     ├─ enter2D('front')  1725
     │   ├─ makeSolidOpaqueFor2D / apply2DMaterial / refreshFaceColorBuffer
     │   ├─ setMainHiddenLineMaterial(hidden2DMat)
     │   ├─ 关网格、关坐标轴、换底色、禁 xrayBtn
     │   ├─ updatePlateActive()  → 给 .plate 加 is-2d-active
     │   ├─ controls2D.enabled = true
     │   ├─ update2DCamera('front') → 摆相机 + fit2DCamera
     │   └─ renderLive() → liveDirty = true, requestFrame()
     └─ pushHistory()  4806 → captureState + autoSaveProject

rAF → loop()
  ├─ controls2D.update()
  ├─ viewSignalChanged()  → camera2D 矩阵没变，diff=false
  ├─ frameDirty=true（requestFrame 设的）
  ├─ drawMainDimensions()  → 两轴尺寸画进 #dimLayer
  ├─ renderer.render(scene, camera2D)
  └─ paintPlates()  → 四个小窗各画一次
```

看懂这条链，改任何交互都能自己推一遍。

---

## 5. 数据模型

### 5.1 三个数组 + 一个形状 id

```js
// app.js:2098-2104
let currentShape = 'box';      // SHAPE_DEFS 里的 id 之一（116-123）
let extraItems = [];           // [{ id, pos:[x,y,z], colors:[] }]
let sketchSegments = [];       // 扁平数组 [x1,y1,z1, x2,y2,z2, ...]，步长 6
let sketchPoints = [];         // 扁平数组 [x,y,z, ...]，步长 3
```

配套的还有：

- `shapeFaceColors: Map<shapeId, string[]>`（`app.js:787`）——逐面颜色。键是形状 id，值是"第 n 个面片组的颜色"。**换形体不清空，所以换回来颜色还在。**
- `solidGroup.position/quaternion/scale`——整体变换。几何顶点不动。
- `pivotLocal` / `objectCenterLocal`（`794-795`）——变换支点，局部坐标。

### 5.2 每次改动全量重建

`buildShape()` 有 7 个调用点：

| 行 | 场景 | opts |
|---|---|---|
| `2477` | 放置一个基本体 | keepView + keepTransform + refit |
| `2491` | 清空组合 | 同上 |
| `3799` | 设计窗"完成并应用" | keepView + keepTransform |
| `4245` | 点六个预设之一 | 无（全重建） |
| `4694` | 还原状态（撤销/存档/导入） | 无 |
| `4879` | 清色 | keepView + keepTransform |
| `5312` | 启动 | 无 |

没有增量更新，没有脏区域。改一个面的颜色也会 `applyFaceColorToMesh` 直接改顶点色缓冲（`app.js:816-837`）——这是唯一的例外，因为它不动几何。

全量重建的代价：一个 6 形体 + 200 段草图的组合体，一次 `buildShape` 要建 6×(颜色几何 + 棱线 + 遮挡 + 虚线链) 加上草图的每个线段两个 `BufferGeometry`。换成形体按钮连点时能感觉到卡顿（(未核实) 具体毫秒数，没测过）。

### 5.3 几何从哪来

`makeGeometries(id)`（`lib/geometry.js:15-27`）返回**数组**，虽然现在每个 id 都只返回一个：

| id | 名字 | 实现 |
|---|---|---|
| `box` | 长方体 | `BoxGeometry(2.3, 1.5, 1.7)` |
| `cyl` | 圆柱 | `CylinderGeometry(0.95, 0.95, 2.1, 64)` |
| `cone` | 圆台 | `CylinderGeometry(0.62, 1.14, 1.9, 64)` |
| `hex` | 六棱柱 | `CylinderGeometry(1.2, 1.2, 1.9, 6)` 再 `rotateY(π/6)` |
| `tri` | 三棱柱 | `prism([[−1.1,−0.85],[1.1,−0.85],[0,1.0]], 1.6)` |
| `step` | 台阶体 | `prism([...六点], 1.7)` |

`prism` 是 `ExtrudeGeometry` 包了一层，挤出后 `translate(0,0,-depth/2)` 把深度居中（`geometry.js:8-13`）。加第七种形体就在这里加一个分支，然后在 `SHAPE_DEFS`（`app.js:116`）加一条——两处都要加，否则按钮在但点下去回落到 `box`（`geometry.js:26` 的兜底）。

`buildColorGeometry(geo, palette)`（`geometry.js:113-145`）干两件事：

1. `toNonIndexed()` 拆成独立三角（`vertexColors` 要求逐顶点色，索引几何共享顶点会串色）
2. `buildSurfaceGroups` 把"相邻且法线夹角 < 10°"的三角并成一组（`COLOR_SMOOTH_COS`，`geometry.js:6`、`76-84`）

第 2 步是逐面涂色的基础：圆柱侧面 64 个面片因为法线连续会并成一组，点一下整圈都变色——这符合直觉；而圆柱顶面和侧面法线差 90°，永远分属两组。

代价：`buildSurfaceGroups` 对每个几何做 O(三角形数²) 的边配对。`cyl` 是 64 段、`toNonIndexed` 后 ~384 个三角，几千次比较，可接受。要加高分段几何得先看这里。

### 5.4 没有 B-rep 意味着什么

新需求最容易在这里翻车。当前能做的：

- 换形体、叠基本体、在空间里画线段/圆/点、整体旋转缩放、逐面涂色

做不了的，以及为什么：

| 需求 | 卡在哪 |
|---|---|
| 挖孔、开槽、倒角 | 没有布尔运算，几何只能整体替换 |
| 改尺寸参数（"把这个长方体改成 30mm"） | 几何尺寸是硬编码常量，没有参数层 |
| 选一条棱做圆角 | 棱线是 `EdgesGeometry` 的临时产物，没有拓扑标识，重建成什么都不是原来那条 |
| 拖动一个面 | 同上，没有面标识，`faceGroups` 只是三角索引的集合 |
| 测量两个面之间的角度 | 能做，但没有面的持久标识，只能按点击时的三角反查 |

`faceGroups` / `triangleToGroup` / `colorPalette` 是**唯一**的"面"概念，而且它绑在顶点索引上。任何几何重建都会让旧索引失效——这就是 `applyFaceColorToMesh` 之后必须整份 `pushHistory`、只改颜色缓冲不够的原因。

---

## 6. 状态与存档

### 6.1 captureState 存什么

`captureState()`（`app.js:4441-4460`）返回一个纯对象，八组字段：

| 字段 | 内容 | 来源 |
|---|---|---|
| `shape` | 当前形状 id | `currentShape` |
| `transform` | `{pos, quat, scale}` 或 `null` | `solidGroup` 的 TRS |
| `colors` | `{shapeId: string[]}` | `captureColors()` 把 Map 摊平（`4425`） |
| `extras` | `[{id,pos,colors}]` | `cloneExtraItems()` 深拷（`4433`） |
| `sketch` | `{segments:[...], points:[...]}` | 两个扁平数组各拷一份 |
| `projection` | `'perspective'` / `'oblique'` | `projectionMode` |
| `is2D` / `view2D` | 是否在二维、哪个视图 | `is2D` / `view2D` |
| `cam3` / `cam2` | `{pos,quat,up,zoom,target}` | `cameraSnapshot`（`4398`） |

注意 `projection` 只存了两态。`orthoStyle`（斜二测 vs 正等轴测）**不在快照里**——撤销回到一个斜二测状态时，`restoreState` 会调 `setProjectionMode('oblique')`，而它内部第一件事就是 `resetOrthoStyle()`（`app.js:371`），所以恢复出来的永远是斜二测。这是刻意的简化，也是已知的行为差异。

`cam2` 无论当前是不是二维都存。这样"在三维里撤销到某个二维历史点"也能正确恢复二维视角。

### 6.2 captureProjectState 多存什么

`captureProjectState()`（`app.js:4462-4469`）在 `captureState` 基础上加四样：

```js
version: PROJECT_VERSION,                                  // 1
xray:      { on, dashed, opacity },
dimensions:{ on, mmPerUnit },
savedAt:   ISO 时间串
```

`version` 是硬门槛：`normalizeProjectData` 里 `version > PROJECT_VERSION` 直接判不兼容（`app.js:4543`）。加字段不用改版本号，改字段语义必须加。

### 6.3 localStorage 的七个键

| 键 | 内容 | 写在哪 | 读在哪 |
|---|---|---|---|
| `orthographicLab.project.v1` | 整个工程 JSON | `autoSaveProject` `4782` | `loadAutoSave` `4997` |
| `orthographicLab.project.v1.broken.<时间戳>` | 坏档原样备份 | `loadAutoSave` `5011` | 不读，纯留证 |
| `orthographicLab.projectionPrimary.v1` | `'1'`，标记"投影方式已初始化过" | `5035` | `5022` |
| `orthographicLab.rotateSpeed` | 旋转灵敏度字符串 | `640` | `684` |
| `orthographicLab.showGrid` | `'1'` / `'0'` | `617` | `625` |
| `orthographicLab.dimensionsOn.v1` | `'1'` / `'0'` | `464` | `441` |
| `orthographicLab.mmPerUnit.v1` | 比例字符串 | `475` | `443` |

除 project 主键和它的 `.broken.*` 备份，其余五条都是"布局偏好"，不参与撤销、不参与导入导出。加新偏好照这个模式：单独键、单布尔或单数字、读的时候 try/catch 吞异常（隐私模式下 localStorage 会抛）。

自动保存有个 4MB 上限（`AUTOSAVE_MAX_CHARS`，`app.js:4764`），超了就跳过写盘并红字提示"工程过大"。这个上限跟撤销栈的 `HISTORY_MAX_BYTES`（`4797`，也是 4MB）是两回事——一个是单份快照，一个是整个栈。

### 6.4 坏档保护

`loadAutoSave()`（`app.js:4994-5015`）的逻辑：

```
读 raw → 没有 → return false（首次访问）
      → JSON.parse 失败 / validateProjectData 失败 / restoreProjectState 抛异常
        → lastRestoreFailed = true
        → 把 raw 原样写进  'orthographicLab.project.v1.broken.<Date.now()>'
        → console.warn
        → return false
```

`initProjectHistory` 拿到 `false` 且 `lastRestoreFailed` 为真时，**跳过自动保存**（`app.js:5042` 的 `if (!lastRestoreFailed)`），状态栏写红字"上次工程读取失败，已另存损坏副本"（`5043-5047`）。

这条链路的意思是：**坏档不静默覆盖。** 用户下次改点什么，新的自动保存会覆盖主键，但 `.broken.*` 那份还在，能捞回来。改这块时千万别在 catch 里直接 `setItem` 主键。

### 6.5 导入导出

- 导出：`exportProject()`（`4883`）→ 加 `app: 'orthographicLab'` 和 `workspace: {designCount, designSaved}` → 2 空格缩进 JSON → 下载 `正投影视图台_项目_YYYYMMDD_HHmm.json`
- 导入：`importProjectFile()`（`4935`）→ 32MB 上限 → `FileReader` 读 ArrayBuffer → 认 UTF-8/UTF-16 BOM（`decodeProjectBuffer` `4925`）→ `validateProjectData` → `confirm()` → `restoreProjectState` → 重置设计工作区 → 历史清空成一条 → 自动保存

`validateProjectData`（`4638-4646`）不只是校验，它**原地改写**传进来的对象：先删掉 `normalized` 里没有的键，再把归一化结果覆盖回去。所以导入流程拿到的是干净数据，后面所有代码不用再判字段类型。

失败回滚在 `4976-4985`：恢复中途抛异常就用导入前的 `rollback` 快照再恢复一次，然后清历史。注释写得很直白——"避免半套工程被下一次 autosave 固化"。

### 6.6 撤销栈

```js
const HISTORY_MAX = 60;                    // 4379
const HISTORY_MAX_BYTES = 4 * 1024 * 1024; // 4797
```

`pushHistory()`（`4806-4841`）的顺序：

1. `captureState()` 拿一份全量快照
2. `JSON.stringify` 一次，跟**当前指针那份**比对，一样就只 `autoSaveProject()` 直接返回（去重，防止拖一下相机产生两条一样的记录）
3. `history = history.slice(0, historyIndex + 1)` 砍掉 redo 分支
4. push，超过 60 条从头部 shift
5. 累加字节数，超 4MB 继续从头部 shift（至少留 1 条）
6. `historyIndex` 指向末尾，刷按钮，自动保存

快照是全量的：一份 6 形体 + 500 段草图的工程，单条 JSON 可能上百 KB，60 条会先撞 4MB 上限。也就是说**实际步数不是 60，取决于工程大小**。`HISTORY_MAX_BYTES` 那段就是干这个的（`4831-4836`）。

`historySignatures` 是 `WeakMap`（`4798`），缓存每条的序列化结果，避免每 push 一次把所有历史重新 stringify 一遍。

哪些操作会 push：

| 触发 | 位置 |
|---|---|
| 换形体 | `4246` |
| 放置/清空组合 | `2479`、`2492` |
| 涂一个面 | `861` |
| 变换拖动结束 | `1330` |
| 复位物体 / 清色 | `4873`、`4880` |
| 六视向 / 点小窗 | `4226`、`738` |
| OrbitControls `end` 事件 | `5064`、`5071` |
| 投影模式切换 | `410` / `424` |
| 设计窗应用 | `3800` |

**不 push 的**：进出二维（`enter2D` 自己没 push，靠调用方）、开关透视、开关网格、改比例、改透明度。这些是显示状态，改了不想要撤销——但它们都会 `autoSaveProject`。

---

## 7. 扩展点

`core/extend.js` 只有三样东西，227 行。它的价值在于**加功能不改 app.js**。

### 7.1 三件套

```js
// ① 注册一个功能：按钮 + 快捷键 + 工具 + 初始化
registerFeature({
  id, label, title, order, mount, hotkey,
  tool: { cursor, onEnter(sv), onExit(sv), onDown(ev,sv), onMove(ev,sv), onUp(ev,sv) },
  init()
})

// ② 注册一个工具（registerFeature 里有 tool 时会自动转调这个）
registerTool({ id, onEnter, onExit, onDown, onMove, onUp })

// ③ 运行期能力注入
provideServices({ renderer, getSolidGroup, getActiveCamera, ... })
```

`registerFeature` 只是往 Map 里存（`extend.js:129-134`），**必须在 `mountFeatures` 之前调完**。所以 `features/index.js` 用 import 的副作用：

```js
// src/features/index.js，两行
import './measure.js';
```

ESM 会先执行被 import 的模块，`app.js:13` 那句 `import './features/index.js'` 就把注册跑完了。之后 `app.js:1935` 才 `mountFeatures(...)`，把按钮、快捷键、`init()` 一起落地。

`mountFeatures(host)`（`extend.js:146-202`）按 `order` 排序后逐个处理：

1. 有 `tool` → `registerTool(Object.assign({id: f.id}, f.tool))`
2. 有 `hotkey` → 往 `host.keymap` 里 push 一条，`run: () => toggleTool(f.id)`，然后按 `order` 重排
3. 有 `mount` → `document.querySelector(mount)` 里造一个 `<button class="tool-btn feat-btn">`，点它就是 `toggleTool`
4. `init()`，包了 try/catch

最后挂一个 `onEvent('tool')` 监听（`194-198`），把 `.feat-btn` 的 `is-on` 类跟着工具切换走。**按钮高亮是内核管的，功能自己不用管。**

### 7.2 指针路由：捕获阶段

```js
// extend.js:104-124
el.addEventListener(type, ev => {
  if (!activeId) return;
  if (routePointer(map[type], ev)) ev.stopImmediatePropagation();
}, true);   // ← 捕获阶段
```

`routePointer`（`92-101`）调工具的 `onDown/onMove/onUp`，返回 `true` 就 `preventDefault` + 由调用方 `stopImmediatePropagation`。

结果：

```
pointerdown（画布，捕获阶段）
  ├─ 工具激活且 onDown 返回 true  → 到此为止，后面的都不跑
  └─ 否则 → 放置(2512) / 涂色与固定(1098) / OrbitControls(222)
```

工具优先，但不破坏旧交互。Esc 也在捕获阶段先判（`extend.js:117-123`）：有激活工具就退出工具，没有就放行给 `DV_KEYMAP` order 20 的分级关闭。

### 7.3 快捷键表

`DV_KEYMAP`（`app.js:1893-1930`）是一张 `{order, key, when, run, prevent, stop}` 表，`dvDispatch`（`1946-1957`）线性扫，**命中即停**。

| order | 谁 | 内容 |
|---|---|---|
| 10 | 设计窗独占 | W/E/R 变换模式、Delete/Backspace 删除、Esc 分级（先退绘图工具再关窗） |
| 20 | Esc 分级 | 放置 → 图纸 → 颜色（收面板/还焦点）→ 收起 dock |
| 30 | 全局单键 | X 透视、D 虚线（需 xray）、Y 开色盘、U 退调色、I 收色盘、L 焦点到灵敏度滑块 |
| 35 | 功能单键 | 由 `mountFeatures` 追加，目前是 `M` 测量 |
| 40 | 撤销重做 | Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y |

三组闸门函数（`app.js:1880-1883`）管的是"什么时候不响应"：

- `kbdGateSingle`：任何表单控件都吃掉（range 也不例外），且不在图纸/二维/设计窗/放置中
- `kbdGateColor`：只挡文本类输入（range 放行，因为 L 要跳到灵敏度滑块），二维**不**挡
- `kbdGateUndo`：必须带 Ctrl/Cmd，不挡 range/checkbox/button

这三个不一样是历史原因，`app.js:1863-1877` 的注释逐条写了"原 3163 / 原 3180 / 原 5969"。合并成一张表的时候刻意保留了差异，别"统一"。

`dvDispatch` 没有 `e.repeat` 判断（`1947` 注释），按住不放会连续触发。这也是原行为。

### 7.4 拿 measure.js 当样板

159 行，从零长出一个完整功能。拆开看：

```
measure.js:1-4     文件头注释 + 从 core 拿 registerFeature/services/setState/svgEl/clearNode/onEvent
measure.js:6-9     模块级状态：layer / pts / hover / savedHint
measure.js:11      el() —— 每次现查 #measureLayer，不缓存 DOM 引用
measure.js:13-16   toScreen(p, rect) —— 世界点 → 屏幕 px，用 services.getActiveCamera()
measure.js:18-20   pick(ev) —— 走 services.pickAt，自己没有 Raycaster
measure.js:22-26   fmt(mm) —— 三位有效数字的显示规则
measure.js:28-66   redraw() —— 清空 SVG → 画线 → 画端点 → 画距离标签
measure.js:68-72   drawDot(p, rect)
measure.js:74-85   setHint / restoreHint —— 接管 .stage-hint 并记得原文
measure.js:87-92   reset(keepHint)
measure.js:94-159  registerFeature({...})
```

`registerFeature` 那段是重点：

```js
{
  id: 'measure', label: '测量', title: '量两点之间的距离（M）',
  group: 'build', order: 10, mount: '#toolBtns',
  hotkey: { key: 'm', order: 35 },

  init(){                                    // 挂载时跑一次
    layer = el();
    onEvent('tool', id => { if (id !== 'measure') { reset(true); restoreHint(); } });
    window.addEventListener('resize', () => { if (pts.length) redraw(); });
  },

  tool: {
    cursor: 'crosshair',
    onEnter(){ layer.style.display='block'; reset(); setState({measuring:true}); },
    onExit(){ clearNode(layer); layer.style.display='none'; setState({measuring:false});
              services.refreshHint(); },     // ← 交回主程序的提示同步
    onDown(ev){ ... 返回 true },             // 吃掉事件
    onMove(ev){ ... 返回 false },            // 不吃，光标照常
    onUp(){ return false; }
  }
}
```

几个值得抄的点：

1. **`onDown` 点空也返回 `true`**（`measure.js:134`）。点了空白如果返回 false，事件会落到 OrbitControls，用户想量距离结果转了相机。
2. **`onExit` 必须清干净**。图层隐藏、`pts` 清空、提示还原文案、`setState` 复位。少一样下次进来就是脏的。
3. **`init` 里监听 `onEvent('tool')`**，别的工具激活时自己收摊（`105-107`）。这是工具之间唯一的协作方式，不走 import。
4. **`services.refreshHint()`**（`127`）——主程序把 `syncStageHint` 也注进去了，就是为了让功能退出时能请主程序重算提示。

`group: 'build'` 这个字段内核**不读**（`mountFeatures` 只认 `mount`），是留给将来的分组用。现在写了没坏处。

### 7.5 services 表

`provideServices` 在 `app.js:147-173` 调一次，注入 8 个东西：

| 字段 | 类型 | 实现在哪 | 注意 |
|---|---|---|---|
| `renderer` | WebGLRenderer | `128` | 用它取 `domElement`、尺寸、截图 |
| `scene` | Scene | `193` | **当前是 `undefined`，见 10.1** |
| `getSolidGroup()` | `() => Group` | `150` | 形体切换会换对象，**不要缓存返回值** |
| `getActiveCamera()` | `() => Camera` | `151` | 二维时自动给 `camera2D` |
| `getMmPerUnit()` | `() => number` | `152` | 1 单位 = 多少毫米 |
| `getCanvasRect()` | `() => DOMRect` | `153` | 画布视口矩形 |
| `refreshHint()` | `() => void` | `154` | 重算 `.stage-hint` |
| `pickAt(x,y)` | `(number,number) => Vector3\|null` | `157-172` | 屏幕坐标 → 模型表面点 |

`pickAt` 是唯一推荐的拾取入口。它内部处理了三件事：二维时用 `camera2D`、只返回 `isMesh` 的命中（跳过线框和遮挡体）、返回 `clone()` 过的点。功能模块自己 `new Raycaster()` 会在 bundle 里产生第二份 three 解析路径，包体直接涨。

---

## 8. 构建与发布

### 8.1 build2.mjs：template + app.js → 单文件

```
src/template.html ──┐
                    ├─► esbuild(bundle:true, format:'iife', target:'chrome100',
src/app.js ─────────┘          nodePaths: build/node_modules, legalComments:'none')
                                      │
                                      ▼
                              js 字符串（约 1199 KB）
                                      │
              template.replace('<!--APP_SCRIPT-->', '<script>'+js+'</script>')
                                      │
                                      ▼
                            dist/DeskVersion.html（约 1255 KB）
```

47 行，四个关键点：

1. **`nodePaths` 指向 `build/node_modules`**（`build2.mjs:23`）。three 和 esbuild 装在 `build/` 下，不在仓库根。换机器只 `npm ci` 在 `build/` 里跑。
2. **`format: 'iife'`**（`18`）。产物必须是一个自执行函数，`import`/`export` 一个都留不得——这是"单文件离线"的硬要求。
3. **`</script` 检查**（`28`）。bundle 里出现 `</script` 会提前闭合标签，直接抛错。
4. **残留检查输出**（`45-47`）：`type=module 0 / importmap 0 / script 1`。CI 的产物断言查的是同一组值。

输出路径通过命令行参数给（`process.argv.find(a => a.endsWith('.html'))`，`10`），所以可以构建到任意位置：`node build2.mjs D:\Temp\x.html`。

### 8.2 deploy.ps1：五步到桌面

58 行，五段 `Write-Host`：

| 步骤 | 干什么 | 关键行 |
|---|---|---|
| 1/5 | `node build2.mjs` 到 `dist\DeskVersion.html` | `16` |
| 2/5 | 拷到 `D:\080821\DeskVersion\` 和 `D:\080821\`（两份），拷 ico | `20-23` |
| 3/5 | 拷三个 WebView2 DLL 到 exe 同目录，然后 `csc.exe` 编译宿主 | `27-35` |
| 4/5 | 建桌面快捷方式（指向 exe，工作目录设成 app 目录） | `39-47` |
| 5/5 | `ie4uinit -show` + `SHChangeNotify` 刷图标缓存 | `50-54` |

编译器是 `%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`（`11`），**系统自带，不用装 .NET SDK**。参数 `/target:winexe /platform:x64 /langversion:5`，语言版本 5 是因为老 csc 只认这个。

目标路径写死在 `7` 行的 `$dest = 'D:\080821'`。换机器改这一行。

三个 DLL 必须在 exe 同目录（`26` 的注释），所以桌面只放快捷方式；exe 单独拷出去，双击就是"找不到 WebView2"。

### 8.3 package-release.ps1：两个 zip

474 行，只做打包，**不碰 git、不建 tag、不发 Release**（脚本头注释 `17` 明说）。

版本号**只从 `git describe --tags --abbrev=0` 来**（`11`）。取不到才用 `-Version` 参数，两处都没有就报错退出，"不猜、不落默认值"（`12`）。

两个包的内容是两张表（`67-82`）：

```
web      DeskVersion.html + README.txt（脚本现生成）
desktop  DeskVersion.exe + 3 个 WebView2 DLL + DeskVersion.html + DeskVersion.ico
         + Edge备用.vbs + 使用说明.txt
```

zip 是 `Compress-Archive` 现打的，先把文件**平铺**拷进临时目录再压那个目录（`14-15`），所以解压出来不套一层目录。产物落 `dist\release\DeskVersion-vX.Y.Z-{web,desktop}.zip`。

仓库里现有的两个包：246,513 字节（web）和 507,850 字节（desktop）。

### 8.4 ci.yml：两个 job

170 行，跑在 `windows-latest`、Node 22、`shell: pwsh`。

```
job build（timeout 15min）
  checkout(fetch-depth 0，git describe 要 tag)
  → npm ci（working-directory: build）
  → npm run build
  → 读版本号：package.json 的 version vs git describe
      前缀不匹配只 ::warning::，不失败（ci.yml:68）
  → 产物断言（72-114）：
      文件存在
      体积 > 1,048,576 字节
      不含 'type="module"' / 'importmap' / 'fetch('  ← 各 0 处
      含 'DeskVersion' 至少 1 处
      打印 <script 个数
  → upload-artifact

job smoke（needs: build，timeout 20min）
  checkout → 装 playwright 1.65.2（npm install --no-save，不进 package.json）
  → download-artifact 到 dist/
  → node test/run-smoke.mjs
```

`fetch(` 那一条是隐形约束：**任何新增代码里出现 `fetch(` 都会让 CI 红**，哪怕它永远不会执行。加依赖时先想这条。

`test/run-smoke.mjs` 起一个临时静态服务器（随机端口），用 Playwright 无头 Chromium 打开 `test/smoke.html`，等 `#sum` 里出现"N / N 通过"，再读 `#log .row` 逐条判定。headless 下没有 GPU，靠 `--enable-unsafe-swiftshader` 走软件渲染（`run-smoke.mjs:86-93`）。

### 8.5 本机怎么验

```powershell
cd build
npm ci
npm run build                       # → ../dist/DeskVersion.html
npm run serve                       # → http://127.0.0.1:8766/DeskVersion.html

# 冒烟（需要 playwright，没装就跳过）
node ..\test\run-smoke.mjs
$env:SMOKE_CHANNEL = 'chrome'; node ..\test\run-smoke.mjs   # 复用本机 Chrome

# 看谁把包撑大了
node check-size.mjs
```

`smoke.html` 里 22 条断言覆盖：画布数量（必须是 6）、标题、版本号格式、六视向、六形体、进二维、尺寸出现、退回三维、图纸开关、图纸尺寸层、导出按钮在位、设计窗开关、内核生成的功能按钮、测量激活、测量出数、Esc 退出、自动保存、全程无 JS 异常。

**这 22 条不覆盖渲染正确性。** 它只证明"点下去不报错、DOM 状态对了"。改了像素、改了相机取景，冒烟全绿也可能是错的——那部分只能人眼看三张 `docs/images/*.png` 对比。

---

## 9. 关键约定

五条，每条都有代价，不遵守会出事。

### 9.1 `src/` 是真源，`dist/*.html` 是产物

`dist/DeskVersion.html` 有 1.28MB，在仓库里躺着，很多人会直接改它——改完下次构建就没了。

判断方法：产物的 `<script>` 里全是 esbuild 压过的代码（变量名变 `var`、字符串转 `\uXXXX`），源码里是正常缩进的 ES 模块。

`.gitignore` 有 `.gitignore` 自己的规则，但 `dist/` 是**入库**的（README 明确说"仓库里的 `dist/DeskVersion.html` 就是完整程序"）。所以改完源码必须重新构建并提交产物，否则下载单文件的人拿到的是旧版。这是有意为之：不变成本地构建就能双击用。

### 9.2 不要把 `THREE` 命名空间塞进 `provideServices`

`app.js:142-144` 的注释：

> 一旦它被当成运行期对象引用，esbuild 就没法按属性 tree-shake，单文件会白白多背 300 KB。

原理：`const THREE = await import('three')` 或者把整个 `THREE` 对象当值传出去，esbuild 就认为"这个命名空间的每个属性都可能被访问"，于是把 three 全量打进来。现在只用了 `WebGLRenderer/Camera/Mesh/...` 几十个类，tree-shaking 后 three 那部分约 600KB 变 400KB 左右（(未核实) 具体数字，`check-size.mjs` 能打出来）。

功能模块要用 three 就**自己具名 import**：

```js
import { Vector3 as V3 } from 'three';   // 可以
import * as THREE from 'three';          // 在 features/ 里尽量别这么写
```

### 9.3 不要用 `SetWindowPos` 硬改 WinForms 窗口尺寸

`docs/patch-dpi.md:340` 记录了这段历史：早期宿主在构造函数里写 `Width=1280; Height=820`，然后在 `OnShown` 里 `BeginInvoke` 一个 `SetWindowPos(1600, 1000)` 把它们覆盖掉。

结果：真正生效的是硬编码的 1600×1000 **物理像素**（=1280×800 DIP），构造函数那两行是死值；在 1366×768 的机器上 1600 > 1366，窗口直接出框；而且 `BeginInvoke` 意味着先按 1280×820 显示一帧再跳变，启动闪一下。

现在 `DeskVersionHost.cs` 里没有 `SetWindowPos`。窗口和 WebView 的关系是：

- `SetProcessDpiAwarenessContext(-4)` 声明 Per-Monitor V2，在 `Main` 里、任何窗口之前
- `AutoScaleMode = None`，关掉 WinForms 按字体再缩一次
- `ApplyWorkAreaSize()` / `PreferredClient()`：客户区 = 首选 CSS 视口（1440×900，最小 960×640）× 光标所在显示器的 DPI，再卡进工作区。1440 和 960 是布局（dock 宽 452，窄屏断点 899），不是某台机器的物理像素
- `Boot()` 自己 `CreateCoreWebView2ControllerAsync`，不经过 WinForms 的 `WebView2` 控件
- `SyncControllerBounds()`：`BoundsMode = UseRawPixels`，`Bounds` 等于 `GetClientRect`。ZoomFactor 只在启动时写成 1，DPI 留给 `RasterizationScale`。`UseRasterizationScale` 会把物理像素再乘一次 scale，右侧 dock 会出画

以前写死的 `Width = 1840`、`ZoomFactor = 1.282` 是 125% 机器上凑的。1.282 叠在真实 scale 1.25 上，`1840 × (1.282 − 1.25) ≈ 59px`，就是 dock 右缘被裁的那一截。

真要调窗口尺寸，改 `PreferredClient` 的 CSS 视口，或者让它继续跟工作区走。别写回物理像素常量，也别回到 `SetWindowPos`。

### 9.4 `lib/*` 不许碰 DOM、不许读全局状态

`lib/util.js`、`lib/geometry.js`、`lib/dim.js` 三个文件，全部只 import `three` 和彼此。要什么传什么。

好处是这三个文件能被单独测、能在 node 里跑（`dim.js` 需要 DOM 的 SVG 部分除外，见下）。`geometry.js` 的 `buildSurfaceGroups` 是纯函数，输入几何输出分组，没有副作用。

**唯一的例外**是 `dim.js` 的 `addDimArrow` / `addDimText` / `drawDimensionSet`——它们往传进来的 SVG 节点上 `appendChild`。但节点是参数传的，不是自己 `document.querySelector` 拿的，所以还算守规矩。

守住这条的实际收益：`geometry.js` 和 `util.js` 加起来 211 行，无副作用，改坏了很容易定位；一旦开始读 `localStorage` 或者 `document`，这 211 行就跟 5334 行的 app.js 缠在一起，没法单独验证。

### 9.5 新增面板按钮走 `registerFeature`，不要直接改 `template.html`

`template.html` 里 `#toolBtns`（945 行）就是给功能留的槽。加按钮在那里插一行 HTML，看着简单，代价是：

- 按钮的 `is-on` 高亮要自己写
- 快捷键要自己往 `DV_KEYMAP` 里加
- Esc 退出要自己处理
- 状态要自己管

`registerFeature` 四样全包。`measure.js` 一行 HTML 都没加，按钮照样出现在 `#toolBtns` 里。

---

## 10. 已知缺陷与坑

这几条是读代码时发现的，逐条给了证据和修法。标"（未在浏览器实跑）"的是静态推断——逻辑上必然发生，但没开浏览器点过。

### 10.1 `services.scene` 是 `undefined`

`provideServices({ renderer, scene, ... })` 在 `app.js:147`，`const scene = new THREE.Scene()` 在 `app.js:193`。

按源码看这是 TDZ 错误，整个应用起不来。实际不会报错，因为 esbuild 把模块级 `const` 降成了 `var`（bundle 里是 `var scene = new Scene()`），`var` 提升后 `scene` 在 147 行是 `undefined`，`Object.assign` 就把 `undefined` 抄进了 `services`。

证据：从当前源码构建出的 bundle 里，`provideServices({ renderer, scene, getSolidGroup: ... })` 出现在 `var scene = new Scene()` **之前**。

影响：现在没有功能读 `services.scene`（`measure.js` 用的是 `getSolidGroup`/`getActiveCamera`/`pickAt`），所以没炸。但 `ARCHITECTURE.md` 的服务表里写着 `scene`，下一个人照着写就会 `undefined.xxx` 报错。

修法二选一：

```js
// 甲：改成 getter，跟其他几项保持一致
getScene: () => scene,

// 乙：把 provideServices 整块挪到 scene 声明之后（193 行后面）
```

选甲。改动小，也不依赖声明顺序。

### 10.2 `exportPNG()`：v0.1.0 导出不出文件

**`v0.1.0` 的源码（提交 `aceac5c`）里这段是坏的。** 修复随提交 `1e16c76` 进了主干，`dist/DeskVersion.html` 也一起重建了——仓库里现在这份单文件是好的。

但 `dist/release/DeskVersion-v0.1.0-{web,desktop}.zip` 是 04:58 打的，早于修复（05:33）。从 zip 里解出来的那份**仍然点不出 PNG**，要重打一次发行包才干净。

旧代码如下，`app.js:4306-4310` 是一段重复的残留块，插在 `base.onload` 回调中间——

```js
  const base = new Image();
  base.onload = () => {
    ctx.drawImage(base, 0, 0, out.width, out.height);
    const finish = () => { ...下载... };

  const cam = is2D ? camera2D : camera;       // ← 从这里开始是重复的
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');
    clone.setAttribute('xmlns', ...);         // ← clone 从来没声明过
```

`clone` 在 `exportPNG` 作用域里不存在（`clone` 只出现在 `exportSheet`，`5287`）。执行到那行就 `ReferenceError`。异常发生在 `Image.onload` 里，被浏览器当未捕获错误吞掉，表现是：**点"导出投影图 PNG"，按钮文字闪一下"已导出"，但没有任何文件。**

现在的代码（`app.js:4306-4310`）：

```js
/* 二维视图下把 SVG 尺寸层一起合成进去；不在二维或没有标注就直接交卷 */
const dims = (is2D && dimensionsOn && dimLayer && dimLayer.childElementCount) ? dimLayer : null;
if (!dims){ finish(); return; }

const clone = dims.cloneNode(true);
```

三点值得记：

1. **判空条件变严了**：只有"二维 + 标注开着 + 尺寸层真有节点"三样齐才走合成，否则直接 `finish()` 出图。旧代码不管三七二十一都去合成，三维视图里也走那条路。
2. **`finish()` 现在一定能被调到**：要么 4308 直接交卷，要么 `dimImg.onload`/`onerror` 里交卷。
3. 行数没变（5 行换 5 行），所以全文其余行号不受影响。

`exportSheet`（`5259-5302`）一直是同一套逻辑的正确写法，改这块可以对照它。

（修复本身没在浏览器里点过导出按钮验证；按代码路径推断是通的。）

### 10.3 `setProjectionMode` 里有一行死代码

```js
// app.js:396-398
const w = wrap3d.clientWidth, h = wrap3d.clientHeight;
if (w > 0 && h > 0) perspectiveCamera.aspect = w / h;
perspectiveCamera.updateProjectionMatrix();
```

`updateProjectionMatrix` 的包装函数第一件事就是 `this.aspect = vp.w / vp.h`（`app.js:325`），把上一行覆盖掉。`aspect` 的唯一真源是 `viewportBox()`，`app.js:4023-4024` 的注释专门说了"这里再写一次 aspect 就会出现两个真相"。

这行留着不报错，但会误导：想改窄屏取景的人会以为改它有用。删掉即可。

### 10.4 图纸面板文案双写

`projFoot.textContent` 在**两个函数**里被写，两份字符串必须逐字一致：

- `syncProjectionUI()` `app.js:358-361`
- `updateReadout()` `app.js:3985-3987`

`app.js:346-347` 的注释承认了这件事："改一处必须改两处"。加第四种投影时会炸在这里——两处都忘了改，dock 底部的字就跟按钮对不上。

要根治就把文案抽成一个 `projectionLabel()` 函数，两边都调它。现在没抽，是因为 `updateReadout` 还要拼视向字符串，懒得拆。

### 10.5 `dOpen` 和 `window.__designOpen` 是两份状态

```js
let dOpen = false;              // app.js:2556
dOpen = true;                   // openDesign 3738
window.__designOpen = true;     // openDesign 3739
```

键盘闸门读的是 `window.__designOpen`（`app.js:1881-1883`、`1905`），设计窗自己的逻辑读 `dOpen`（`1895-1902`），主循环读 `window.__designOpen`（`4166`）。

写的时候同步了，但这是两个变量。漏一处，就是"设计窗开着但键盘还在响应全局单键"。加新状态时别学这个模式，往 `appState` 里放（`extend.js:37`）。

### 10.6 冒烟测试的环境假设

`test/smoke.html:137-138` 用固定偏移量点模型：

```js
fire(cx - 180, cy - 25);
fire(cx - 110, cy + 35);
```

`cx/cy` 是画布中心。偏移 180px 是因为"宽屏下 dock 占右侧，模型居中在左侧可见区"（`136` 的注释）。视口尺寸换了（比如 1366×768），这个偏移可能点空，冒烟会在"测量出距离"那条挂掉。

目前 CI 用 1600×1000（`run-smoke.mjs:112`）。改视口尺寸要同步调这两个偏移量。

---

## 11. 改哪里：对照表

| 想改什么 | 改哪 | 会连带影响 |
|---|---|---|
| 布局、颜色、字号 | `template.html` 的 `<style>`（1-871） | 无（除了 `.dock` 宽度会影响视图偏移） |
| 加一个面板按钮 | **不要改 HTML**，写 `features/xxx.js` 调 `registerFeature` | 内核自动处理 |
| 加一种形体 | `geometry.js:15` 加分支 + `app.js:116` 的 `SHAPE_DEFS` 加一条 | 六边形网格 `grid6` 列数（`template.html:408`） |
| 改投影算法 | `app.js:365-425`（模式切换）、`2043-2096`（斜二测/轴测） | 三态高亮、`projFoot` 文案、历史记录 |
| 改取景/裁切 | `app.js:269-333`（viewport）、`1988-2041`（fit） | 标注位置、拾取、四小窗取景 |
| 改隐藏线算法 | `app.js:1428-1504` | 虚线材质 `1396`/`1407`、`applyDashedState` `1517` |
| 改标注绘制 | `lib/dim.js` | 主视图 `app.js:517`、图纸 `562`、导出合成 |
| 改存档格式 | `app.js:4441-4746` 整段 | 版本号、迁移、`smoke` 的自动保存断言 |
| 改键盘 | `app.js:1893-1930` | 三个闸门函数、`mountFeatures` 的 `isBlocked` |
| 改渲染循环 | `app.js:4045-4205` | 所有调用 `requestFrame()` 的地方（14 处） |
| 改桌面壳 | `launcher/DeskVersionHost.cs` + `deploy.ps1` | 走查 `docs/patch-dpi.md` 的 DPI 结论 |
| 改构建 | `build/build2.mjs` | CI 的产物断言、`check-size.mjs` |

---

## 12. 自查：README 承诺的功能都在哪

README 的"能做什么"那七条，逐条落到代码：

| README 说 | 实现位置 |
|---|---|
| 六种基本形体 + 基本体叠加组合 | `geometry.js:15-27`；叠加 `app.js:2178-2185`、`2417-2495` |
| 六个标准视向，一键对齐 | `VIEWS` `app.js:106-113`；按钮 `4218-4228`；`setView` `3813` |
| 三种投影 | `setProjectionMode` `365`；`applyObliqueShear` `2053`；`setIsometric` `3856` |
| 内嵌四小窗，点一下切到主画面 | `PLATES` `694-699`；渲染 `renderPlate` `3899`；点击 `735-739` |
| 二维标准视图 + 总体尺寸标注 | `enter2D` `1725`；`drawMainDimensions` `517`；`dim.js:67` |
| 标准工程图纸，导出 PNG | `openSheet` `5107`；`renderSheet` `5158`；`exportSheet` `5259` |
| 透视看内部 + 虚线轮廓 | `setXray` `1574`；`buildHiddenLineGroup` `1428`；`applyDashedState` `1517` |
| 测量两点距离 | `features/measure.js` 全文；`services.pickAt` `app.js:157` |
| 逐面涂色 | `pickFaceAt` `839`；`applyFaceColorToMesh` `816`；`geometry.js:29` |
| 固定与变换 | `setFixedMode` `1297`；`updateGizmoPosition` `1160`；gizmo 拖拽 `1333-1382` |
| 撤销/重做 | `pushHistory` `4806`；`undo`/`redo` `4843`/`4852` |
| 工程导入导出 | `exportProject` `4883`；`importProjectFile` `4935`；`normalizeProjectData` `4538` |
| 单文件离线运行 | `build2.mjs`；`ci.yml:94-100` 的三条断言 |
| Windows 桌面版 | `launcher/DeskVersionHost.cs`；`deploy.ps1` |

README 和 ARCHITECTURE 没写、但改代码必须知道的：第 10 节那六个坑，以及第 4 节的视图偏移和三套相机。

---

## 附：函数索引

按 `app.js` 出现顺序，只列改了会出事的那种。

| 行 | 函数 | 一句话 |
|---|---|---|
| 176 | `showWebGLFallback` | WebGL 不可用时的兜底层 |
| 225 | `configureOrbit` | 两套三维 Orbit 的共同配置 |
| 269 | `readViewportInset` | dock 占了哪边、占多少 |
| 289 | `viewportBox` | 可见矩形，缓存到下一次 invalidate |
| 304 | `applyViewportClip` | 把 NDC 压进可见矩形 |
| 336 | `syncOrbitEnabled` | 三处布尔决定 Orbit 是否可转 |
| 348 | `syncProjectionUI` | 三态高亮唯一真源 |
| 365 | `setProjectionMode` | 换相机指针 + 一堆副作用 |
| 517 | `drawMainDimensions` | 二维尺寸，带签名去重 |
| 743 | `disposePlateRenderers` | 页面卸载回收四个 WebGL 上下文 |
| 816 | `applyFaceColorToMesh` | 改顶点色缓冲，不重建几何 |
| 839 | `pickFaceAt` | 逐面涂色的拾取 |
| 944 | `openColorPanel` | 涂色浮层开 |
| 1000 | 右键监听 | 分级退出（和 Esc 顺序不同） |
| 1160 | `updateGizmoPosition` | 支点投影到屏幕，越界就藏 |
| 1216 | `syncProjections` | 整体变换同步到小窗副本 + 重算距离范围 |
| 1428 | `buildHiddenLineGroup` | 棱线串成折线再变虚线 |
| 1517 | `applyDashedState` | 虚线/遮挡体/深度测试的总开关 |
| 1574 | `setXray` | 460ms 缓动的透视过渡 |
| 1725 | `enter2D` | 进二维，换材质换底色禁透视 |
| 1801 | `leave2D` | 退出二维，恢复三维材质 |
| 1893 | `DV_KEYMAP` | 一张表管所有键盘 |
| 1977 | `getFitRadius` | 包围球半径 + 中心偏移，带缓存 |
| 1988 | `fitDistance` | 按可见区宽高比算相机距离 |
| 2053 | `applyObliqueShear` | 45° 剪切，轴测时跳过 |
| 2072 | `updateObliqueProjection` | 斜二测/轴测的投影矩阵全在这 |
| 2128 | `clearGroups` | 释放几何但**不**释放材质 |
| 2151 | `buildShape` | 唯一几何入口，四层一次搭完 |
| 2643 | `buildDesignUI` | 设计窗 DOM（运行时创建） |
| 3732 | `openDesign` | 设计窗开，先关别的浮层 |
| 3813 | `setView` | 六视向 |
| 3856 | `setIsometric` | 正等轴测，三步顺序是硬约束 |
| 3899 | `renderPlate` | 单个小窗出图 |
| 4045 | 渲染循环段 | 脏标记 + 签名 + 2 秒停帧 |
| 4086 | `viewSignalChanged` | 80 个 double 的签名比对 |
| 4106 | `requestFrame` | 硬唤醒 |
| 4141 | `wakeFrame` | 软唤醒 |
| 4147 | `loop` | 一帧的全部决策 |
| 4275 | `exportPNG` | 见 10.2：v0.1.0 坏，工作树已修 |
| 4441 | `captureState` | 全量快照 |
| 4538 | `normalizeProjectData` | 导入数据的唯一入口 |
| 4665 | `restoreState` | 从快照还原几何+相机 |
| 4806 | `pushHistory` | 60 条 / 4MB 双上限 |
| 4994 | `loadAutoSave` | 坏档备份在这里 |
| 5107 | `openSheet` | 图纸打开，失败会自己关回去 |
| 5158 | `renderSheet` | 第一角布局 + 三块 scissor |
| 5259 | `exportSheet` | 正确的 PNG 导出样板 |
