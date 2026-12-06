# DeskVersion 问题大全

给接手的人。范围是 v0.1.0 发布后的当前主干，行号按 2026-12-06 的工作区代码核过一遍，跟 `src/` 对得上；代码一改，行号会漂，位置后面的函数名才是锚点。

33 条，分四类。每条都能指到代码；指不到的写"未核实"并说明。

## 总表

| 编号 | 标题 | 类别 | 严重度 | 位置 |
|---|---|---|---|---|
| I-01 | ~~导出当前视图 PNG 点了没文件~~ **已修** | 缺陷 | 高 | `src/app.js:4275` |
| I-02 | 尺寸标注只有整体包围盒的长/高/宽 | 缺陷 | 高 | `src/lib/dim.js:67` |
| I-03 | 桌面版 125% 缩放下右侧面板被裁约 60px | 缺陷 | 高 | `launcher/DeskVersionHost.cs:127` |
| I-04 | 正等轴测下点标准视向会跳回透视 | 缺陷 | 中 | `src/app.js:3818` |
| I-05 | 转一下视角就占掉一格撤销 | 缺陷 | 中 | `src/app.js:4226` |
| I-06 | 撤销是 60 份全量快照，只压在 4 MB 上 | 缺陷 | 中 | `src/app.js:4806` |
| I-07 | 8–9.5px 小字 + 20–30px 点击热区 | 缺陷 | 低 | `src/template.html:386` |
| I-32 | 设计窗里 Ctrl+Z 没反应，也没有重做 | 缺陷 | 中 | `src/app.js:1883` |
| I-33 | 拖透明度滑杆每次都把整份工程写进 localStorage | 缺陷 | 中 | `src/app.js:1566` |
| I-08 | 草图拉不出实体 | 未完成 | 高 | `src/app.js:3764` |
| I-09 | 没有离线投影，也没有 SVG/DXF 导出 | 未完成 | 高 | `src/app.js:5158` |
| I-10 | 图纸只有实线+虚线，没有国标线型/图框/比例 | 未完成 | 中 | `src/app.js:1396` |
| I-11 | 布尔运算、剖视/断面没有 | 未完成 | 中 | `src/lib/geometry.js:15` |
| I-12 | 导入矢量图纸（DXF/SVG）→ 三维：零实现 | 未完成 | 高 | `docs/ROADMAP.md:38` |
| I-13 | 导入位图图纸 → 三维：零实现 | 未完成 | 低 | `docs/ROADMAP.md:51` |
| I-14 | 设计工作区不进工程存档 | 未完成 | 中 | `src/app.js:4890` |
| I-15 | app.js 5334 行，老交互仍是 if 分流 | 技术债 | 高 | `src/app.js:1006` |
| I-16 | 14 个顶层可变全局 | 技术债 | 中 | `src/app.js:252` |
| I-17 | 设计窗 `dObjs` 与模型层是两套数据 | 技术债 | 高 | `src/app.js:3764` |
| I-18 | template.html 1225 行，864 行 CSS 混在 DOM 里 | 技术债 | 中 | `src/template.html:8` |
| I-19 | `window.__designOpen` 当跨模块契约 | 技术债 | 中 | `src/app.js:3739` |
| I-20 | 150+ 监听器，0 处 `removeEventListener` | 技术债 | 低 | `src/app.js:4188` |
| I-21 | 首屏 5 个 WebGL 上下文，主渲染器不释放 | 技术债 | 低 | `src/app.js:130` |
| I-22 | 宿主里三个魔法数 + 开发机硬编码路径 | 技术债 | 中 | `launcher/DeskVersionHost.cs:80` |
| I-23 | dispose 依赖"几何共享 + dispose 幂等"的假设 | 技术债 | 低 | `src/app.js:2128` |
| I-34 | `services.scene` 是 `undefined`，任何功能模块读它都会崩 | 技术债 | 中 | `src/app.js:149` |
| I-24 | CI 没有 tag 自动发 Release | 工程 | 高 | `.github/workflows/ci.yml:3` |
| I-25 | 没有单元测试 | 工程 | 中 | `test/run-smoke.mjs:1` |
| I-26 | 桌面宿主编译不在 CI | 工程 | 中 | `.github/workflows/ci.yml:21` |
| I-27 | 版本号硬编码在页面文案，CI 只 warning | 工程 | 中 | `src/template.html:885` |
| I-28 | 没有 CHANGELOG | 工程 | 低 | `docs/RELEASE-v0.1.0.md:1` |
| I-29 | ROADMAP §五 和仓库对不上（文件不存在） | 工程 | 中 | `docs/ROADMAP.md:154` |
| I-30 | 冒烟执行器收集了 pageerror 却不判 | 工程 | 中 | `test/run-smoke.mjs:146` |
| I-31 | 冒烟条数会随分支静默少 3 条 | 工程 | 低 | `test/smoke.html:120` |

---

## 一、用户可见缺陷

#### I-01 导出当前视图 PNG 点了没文件，按钮还显示"已导出"

- **现象**：点"导出投影图 PNG"，按钮文字变"已导出 · 视图名"，1.4 秒后变回去，但浏览器没有下载任何文件。控制台一条 `ReferenceError: clone is not defined`。
- **位置**：`src/app.js:4275` `exportPNG()`；问题行 `src/app.js:4311`，同一函数内 `4306-4310` 是一段从函数开头复制过来的死代码（`const cam` / `src` / `baseUrl` 重复声明在箭头函数里，语法合法，所以 `node --check` 过得去）。构建产物 `dist/DeskVersion.html:29516-29524` 是同一份代码。
- **根因**：这段被改崩过。原意是把二维尺寸层（`#dimLayer` 那个 SVG）克隆后合成进导出图，`const clone = dimLayer.cloneNode(true)` 那行连带上下文被删了，`clone` 成了未声明引用。死代码留了下来，正好掩盖了本该报语法错的问题。
- **影响**：所有人、每次点导出。v0.1.0 发行包里的单文件同样中招（`dist/DeskVersion.html` mtime 晚于 `src/app.js`，不是旧产物）。冒烟不点这个按钮，CI 发现不了。
- **建议方向**：补回克隆尺寸层那一行，删掉重复渲染的块；导出后确认 blob 已生成再改按钮文案，失败要走错误提示。
- **状态**：**已修**（提交 7f8ac7d 之后，补回 `const clone = dims.cloneNode(true)`，删掉重复的 cam/src/baseUrl 三行）

#### I-02 尺寸标注只有整体包围盒的长/高/宽

- **现象**：二维主视图只有两条尺寸线（每个图纸视图也是两条），标的是整个物体包围盒的长和高，俯视图换成宽。圆柱没有直径，圆角没有半径，台阶没有分段尺寸。
- **位置**：`src/lib/dim.js:67` `drawDimensionSet()`，只接受 `bounds` 和 `labels.h/v` 两个字符串；来源在 `src/app.js:546-559`，用 `box.getSize()` 取包围盒三个分量。
- **根因**：标注层的输入是"投影后的矩形"，不是实体拓扑。没有边、面、孔的位置数据，就没有单段、直径、半径、角度可标。
- **影响**：长方体的总体尺寸还准；圆柱、圆台、台阶这类只给包围盒，分段、直径、半径全缺。图纸只能当示意。`README.md:94` 和 `docs/RELEASE-v0.1.0.md:53` 已把它列为已知限制。
- **建议方向**：先给 dim 层加"标注对象"（两点 / 圆 / 圆弧 / 角度）接口，再由 2D 视图拾取实体边和圆环喂进去；包围盒那条留作默认。
- **状态**：未修（文档已承认）

#### I-03 桌面版 125% 缩放下右侧面板被裁约 60px

- **现象**：Windows 缩放 125% 时打开桌面版，右侧 dock 的右边缘出画，约 60px 看不见；把窗口拉宽能缓解。150% / 175% 未核实。
- **位置**：`launcher/DeskVersionHost.cs:124-127`（`web.ZoomFactor = 1.282`）、`launcher/DeskVersionHost.cs:78-82`（窗口 `1840×1120`）。
- **根因**：三个数互相打架。注释写"PrintWindow 实测：CSS 视口 1809 / 窗口物理 1554 = 1.164"，代码写 1.282；窗口尺寸注释说"想要 1600×1000 物理，就得设 2000×1250"，代码是 1840×1120。1.282 是某台机器上试出来的补偿值，缩放比或 DPI 一变就重新裁。另外 `MinimumSize = 900×600` 在 1.282 下只有约 702 CSS px 宽，直接掉进 `template.html:852` 的 ≤899 窄屏断点，dock 变成 62% 高的抽屉。
- **影响**：125% 是 Windows 笔记本默认档，首次打开就中；用户不知道要拉窗口，只会觉得右侧按钮缺了。
- **建议方向**：别再靠 ZoomFactor 反推。按 `web.RasterizationScale` / `CoreWebView2Controller.BoundsMode` 拿真实比例，窗口尺寸按物理像素和缩放算，别写死。
- **状态**：已绕过（`README.md:93` 教用户拉宽窗口），未修

#### I-04 正等轴测下点标准视向会跳回透视

- **现象**：切到正等轴测，再点主视图/俯视图任意一个，画面回到灭点透视，平行投影的观感没了；要看得再点一次"正等轴测"。
- **位置**：`src/app.js:3813` `setView()`，关键在 `3818-3820`：`if (orthoStyle === 'axonometric') setProjectionMode('perspective', false);`
- **根因**：代码注释自己写了这是有意的——"从等轴测切回标准视向时回到透视，避免留在斜投影里看不清"。问题是"看不清"这个判断替用户做了。
- **影响**：用正等轴测核对三视图的人，每点一次标准视向就被踢回透视一次。
- **建议方向**：换视向不动投影方式；真要纠偏就给一次性提示，别改状态。
- **状态**：未修（有意行为，但反直觉）

#### I-05 转一下视角就占掉一格撤销

- **现象**：建模时按 Ctrl+Z，先撤掉的经常是刚才那一下转视角，不是上一步操作；连续拖几次滚轮，60 格历史被视角吃掉好几格。
- **位置**：`src/app.js:4226`（标准视向按钮点击后 `pushHistory()`）、`src/app.js:5063-5071`（`bindOrbitHistory`，OrbitControls 的 `end` 事件后 `pushHistory()`）、`src/app.js:4457-4458`（`captureState()` 里带 `cam3` / `cam2` 快照）。
- **根因**：视角和模型共用一条快照栈，没有"只记录模型变更"的边界。
- **影响**：误按撤销会跳回旧视角，用户判定"撤销坏了"；历史有效步数比标称的 60 少。
- **建议方向**：相机快照从历史项里拆出去单独存"最后视角"；或者 `pushHistory()` 里比几何签名，视角变了不压栈。
- **状态**：未修

#### I-06 撤销是 60 份全量快照，只压在 4 MB 上

- **现象**：每步撤销存的是整份状态：形状 id、逐面颜色、叠加体、草图坐标、两台相机。草图画到几千段时，每步都要序列化一大坨，撤销一次要把整个 `solidGroup` 重建。
- **位置**：`src/app.js:4379`（`HISTORY_MAX = 60`）、`src/app.js:4806-4841` `pushHistory()`、`src/app.js:4797`（`HISTORY_MAX_BYTES = 4 * 1024 * 1024`）、`src/app.js:4694`（`restoreState()` 里 `buildShape()` 全量重建）。
- **根因**：快照式 undo，没有命令栈或差异记录。审计 stateio.md 和 perfbug.md 都点过这条，后来补了字节预算和序列化缓存（`historySignatures` WeakMap），粒度没动。
- **影响**：4 MB 到了就从最老的步骤往前挤，标称 60 步实际可能只剩十几步；大草图下每步 push 有可感知停顿。
- **建议方向**：短期让 `sketch` 数组做结构共享（每次只 copy 变动的段），长期换命令栈只存 diff。
- **状态**：部分修（字节预算 + 去重已加，全量快照没改）

#### I-07 8–9.5px 小字 + 20–30px 点击热区

- **现象**：面板里 8px、8.5px、9px、9.5px 四档字号混用；可点元素的高度在 20 / 22 / 26 / 28 / 30 / 32 / 34 / 44px 之间跳。
- **位置**：`src/template.html:386`（8.5px）、`src/template.html:392`（8px 图签标签）、`src/template.html:245`（`min-height:20px` 复选行）、`src/template.html:255`（`height:22px` 滑杆）、`src/template.html:162` / `171`（26px）、`src/template.html:424` / `444`（28px）。
- **根因**：尺寸是按 1366×768 挤空间定下来的；后来只在 `@media (pointer:coarse)`（`838-841`）把热区抬到 38px，桌面档没动。
- **影响**：125% 缩放的笔记本上小字基本靠猜；触屏/触控板细点容易打偏。审计 uidock.md 里"字号低于可读下限""热区五档混用"两条只修了一半。
- **建议方向**：定一条下限（正文 ≥10.5px、可点 ≥32px），把 8 / 8.5 / 9 三档一次清掉，热区统一到两档。
- **状态**：部分修

#### I-32 设计窗里 Ctrl+Z 没反应，也没有重做

- **现象**：在设计窗画错一笔，按 Ctrl+Z 什么都不会发生；只能用面板底部的"撤销上一步"按钮。撤错了也没法重做。
- **位置**：`src/app.js:1883` `kbdGateUndo` 要求 `!window.__designOpen`，设计窗开着时全局撤销键被整条挡掉；`src/app.js:3541` `undoDesign()` 只有撤销分支；按钮在 `src/app.js:2661`，绑定在 `src/app.js:2684`。
- **根因**：全局撤销（`history`）和设计窗撤销（`dUndo`）是两套状态，设计窗那套只写了 undo；键盘表图省事把 Ctrl+Z 整个让给了它，却没把按键接过去。
- **影响**：画错退回是设计窗最高频的操作，现在要么摸鼠标、要么关窗再用全局撤销（还会清掉设计现场）；`dUndo` 那 500 步上限基本用不上。
- **建议方向**：设计窗打开时把 Ctrl+Z / Ctrl+Shift+Z 路由到 `undoDesign` / 新增的 `redoDesign`，给 `dUndo` 配一个 redo 栈。
- **状态**：未修

#### I-33 拖透明度滑杆每次都把整份工程写进 localStorage

- **现象**：拖"透视透明度"滑杆时，每动一格就把整份工程序列化一次写进 localStorage；工程越大，写盘越慢。
- **位置**：`src/app.js:1853`（`xrayTrans` 的 `input` 监听）、`src/app.js:1566`（`setXrayTransparency()` 末尾直接 `autoSaveProject()`）、`src/app.js:4766-4789`（整份 `captureProjectState()` + `JSON.stringify`）。
- **根因**：滑杆把"改值"和"持久化"写在同一条路径上。同类的旋转灵敏度已经加了 180ms 防抖（`src/app.js:643-651`），这条没跟着改（审计 perfbug.md 第 11 条只改了一半）。
- **影响**：工程接近 4 MB 自动保存上限时，拖一次滑杆等于连续写几十遍；卡顿幅度本轮没实测，按写入量推断会有可感知的掉帧，也在加速配额消耗。
- **建议方向**：照 `rotateSpeed` 的写法加防抖，`change` 落盘；或者把显示类偏好从工程快照里拆出来单独存。
- **状态**：未修

---

## 二、未完成功能

#### I-08 草图拉不出实体

- **现象**：设计窗里画完闭合轮廓，点"完成并应用"，模型没变成实体，这些线只是变成参考线贴在场景里。三视图和图纸里能看到线，但没有对应的面。
- **位置**：`src/app.js:3764` `applyDesign()`（把 `dObjs` 拍平成 `sketchSegments` 然后 `buildShape`）、`src/app.js:2246-2257`（草图线作为 `LineSegments` 进 `solidGroup` / `projGroup`）、`src/lib/geometry.js:15` `makeGeometries()` 只认 6 个硬编码 id。
- **根因**：缺"闭合环检测 → 带孔三角化 → 拉伸/旋转"三个零件，模型表示还是预设 mesh 数组，没有特征层。
- **影响**：产品第一目标"自己画三维"不成立；`docs/ROADMAP.md:22` 的验收（L 形拉伸 20 mm 出三视图）一条都过不了。
- **建议方向**：按 ROADMAP 的顺序先做特征模型层和拉伸，草图从 `dObjs` 提成独立 `Sketch`（见 I-17）。
- **状态**：未修（未开工）

#### I-09 没有离线投影，也没有 SVG/DXF 导出

- **现象**：图纸是三台正交相机 + `setScissor` 画到一张 canvas 上的像素，不是线段数据。导出只有 PNG（`toDataURL`），没有 SVG、DXF、PDF，也没有 `project(solid, view)` 这种纯函数。
- **位置**：`src/app.js:5158-5251` `renderSheet()`、`src/app.js:5259-5302` `exportSheet()`；目标结构写在 `docs/ROADMAP.md:29` 和 `docs/ROADMAP.md:95-101`。
- **根因**：投影和渲染没分开，图纸只能"看起来像图纸"。
- **影响**：出的图进不了 CAD，线宽、比例、可见性都没法按数据控制；ROADMAP 阶段 3 的闭环比对也无从下手。
- **建议方向**：先写纯函数 `projectSolid(solid, view) → {visible, hidden}`，让 `renderSheet`、SVG 导出、闭环比对共用一份数据；SVG 先于 DXF。
- **状态**：未修（未开工；ROADMAP 把它写成"已打下地基"，见 I-29）

#### I-10 图纸只有实线+虚线，没有国标线型/图框/比例

- **现象**：图纸里就两种线：`EdgesGeometry` 出来的实线轮廓，和 `LineDashedMaterial` 的虚线。没有粗实线/细实线/点划线之分，没有图框，没有比例标注（1:1、1:2），标题栏只有模型名。
- **位置**：`src/app.js:1396-1412`（`hiddenEdgeMat` / `hidden2DMat`，`dashSize: 0.12` 世界单位）、`src/app.js:2228-2242`（`projGroup` 组装）、`src/app.js:5206-5212`（标题栏写名字）。
- **根因**：线型是渲染属性而不是图纸数据；没有"图幅/比例"这层概念。
- **影响**：出的图不能当正式工程图；虚线密度跟着世界单位走，模型一缩放虚线就变，不是屏幕恒定。
- **建议方向**：线型进投影数据（每条线带 type），渲染只负责映射到像素宽度；比例和标题栏字段一起进图纸状态。
- **状态**：未修（未开工）

#### I-11 布尔运算、剖视/断面没有

- **现象**：挖孔、开槽、剖视、断面都做不了。所谓"组合体"是把基本体 `translate` 之后塞进同一个组，几何没有合并。
- **位置**：`src/app.js:2178-2185`（`extraItems` 逐个 `translate` 叠加）、`src/lib/geometry.js:15`；取舍写在 `docs/ROADMAP.md:133`（第一版不引 CSG）。
- **根因**：three 没有原生 CSG，自己写 BSP 容易出退化面，`three-bvh-csg` 又要 +200 KB。
- **影响**：六种基本体之外几乎造不出零件；台阶、孔系这类典型题做不了。
- **建议方向**：按 ROADMAP 用"拉伸 + 挖孔"的参数化特征绕开通用布尔；真需要通用布尔再引库。
- **状态**：未修（未开工，取舍已定）

#### I-12 导入矢量图纸（DXF/SVG）→ 三维：零实现

- **现象**：仓库里没有 DXF/SVG 解析器，也没有视图分割、视图对齐、轮廓重建、求解器。
- **位置**：无对应文件。`src/lib/` 只有 `util.js` / `geometry.js` / `dim.js`；设计稿在 `docs/ROADMAP.md:38-49`。
- **根因**：阶段 3 未开工。三视图到三维是不适定问题，ROADMAP 自己也写了不承诺全自动。
- **影响**："图纸 → 模型"这个方向完全没有入口，导入按钮不存在。
- **建议方向**：先把统一中间表示（`drawing.views[]`，ROADMAP:113-122）定下来，再做 DXF R12 ASCII 解析，求解器最后。
- **状态**：未修（未开工）

#### I-13 导入位图图纸 → 三维：零实现

- **现象**：灰度、二值化、去噪、纠偏、Hough/骨架细化、人工修正 UI，一个都没有。
- **位置**：无对应文件；设计稿在 `docs/ROADMAP.md:51-62`。
- **根因**：ROADMAP 把它排在最后，理由是识别精度是天花板。
- **影响**：扫描件/照片这条输入路径不存在。
- **建议方向**：先做阶段 3 的求解器，位图只负责产候选轮廓；人工修正 UI 必须有，别承诺全自动。
- **状态**：未修（未开工）

#### I-14 设计工作区不进工程存档

- **现象**：导出的工程 JSON 里没有设计窗内容；状态栏会写"项目已导出（设计工作区不在 JSON 内）"。撤销/重做也不动设计窗（`restoreState` 有意保留现场），换台机器打开工程，草图全没了。
- **位置**：`src/app.js:4890-4919` `exportProject()`（只写 `designCount` 和 `designSaved:false`）、`src/app.js:4441-4460` `captureState()`（不含 `dObjs`）、`src/app.js:4692-4693`（注释说明设计现场不在快照里）。
- **根因**：设计窗是独立工作区，没有可序列化的记录格式；`dObjs` 里是 Three 对象，不能直接 JSON。
- **影响**：用户画了半天的草图，导出工程就丢；自动保存也不含，刷新页面同样丢。
- **建议方向**：给 `dObjs` 定一条可序列化记录（类型/基准面/端点/变换/颜色），随工程 v2 一起存；`restoreState` 里按需重建。
- **状态**：未修（未开工；UI 已明说，不是静默丢失）

---

## 三、技术债

#### I-15 app.js 5334 行，老交互仍是 if 分流

- **现象**：放置、涂色、变换、二维、图纸、设计窗这些交互还是靠 `if (placementActive)`、`dMode`、`window.__designOpen` 这类条件在一处处分流；`src/core/extend.js` 建的功能注册/工具路由机制，只有一个用户：`src/features/measure.js`。
- **位置**：`src/app.js:1006` / `1729` / `2486` / `3734` / `4239`（`placementActive` 分流点）、`src/core/extend.js:59-124`（`registerTool` / `routePointer`）、`src/features/index.js:3`（只 import 了 measure）。
- **根因**：内核是后加的，老交互没回迁。键盘表已经统一（`src/app.js:1893-1960` 的 `DV_KEYMAP`），指针和模式没有。
- **影响**：加一个功能要同时改 app.js 的分流、键盘表、DOM 结构；两套路由并存，谁先消费事件取决于监听顺序和捕获相位，很容易踩。
- **建议方向**：按工具粒度迁移，先放置再涂色，每迁一个删一段 if；迁完让 `registerTool` 成为唯一入口。
- **状态**：部分修（键盘已统一，指针/模式未迁）

#### I-16 14 个顶层可变全局

- **现象**：`is2D`、`xrayOn`、`dashedOn`、`colorMode`、`colorPanelOpen`、`fixedMode`、`pivotMode`、`placementActive`、`projectionMode`、`view2D`、`sheetOpen`、`dimensionsOn`、`mmPerUnit`、`gridOn` 全在模块顶层，读写散在 5000 行里。
- **位置**：`src/app.js:196` / `252` / `253` / `254` / `430` / `431` / `601` / `789` / `790` / `791` / `793` / `1423` / `1546` / `5076`。
- **根因**：历史写法。`extend.js:34-37` 自己写了这条："老代码里的 is2D / xrayOn 等仍留在 app.js 自己的作用域里；新功能的状态一律放这里"——只管住了新代码。
- **影响**：状态没有单一来源，存档、测试、调试都得手工挑字段；组合状态（比如 fixed + color + 2D 同时为真）没人能一眼判断。
- **建议方向**：先收进一个 `state` 对象，保留同名 getter/setter 降低改动面，再逐个迁到 `appState`。
- **状态**：未修

#### I-17 设计窗 `dObjs` 与模型层是两套数据

- **现象**：设计窗里存的是 Three 对象数组（`dObjs`），模型层存的是 6 个预设 id + 扁平坐标数组（`sketchSegments` / `sketchPoints`）。两边唯一的桥是 `applyDesign()`：把对象世界矩阵乘出来，圆的 64 段被摊成 64 条线段，写进 6 步长数组。
- **位置**：`src/app.js:2556`（`let dObjs`）、`src/app.js:3706-3730` `seedDesignFromSketch()`（打开设计窗时从扁平数组反向灌入）、`src/app.js:3764-3804` `applyDesign()`（拍平）、`src/lib/geometry.js:15`。
- **根因**：没有共享的 `Sketch` / `Feature` 数据模型，`docs/ROADMAP.md:90-93` 说的正是这件事。
- **影响**：圆变多边形、直径和圆心丢失、约束关系全丢；将来接拉伸必须重写这层，等于现在这份代码只能看不能用。
- **建议方向**：定义带类型的草图记录（line / circle / arc + 参数），`applyDesign` 只做格式转换，不做几何拍平。
- **状态**：未修

#### I-18 template.html 1225 行，864 行 CSS 混在 DOM 里

- **现象**：`<style>` 从第 8 行到第 871 行（864 行 CSS），873 行才开始 `<body>`。改一个按钮要先翻 800 行找样式，改完还得回头找 DOM。
- **位置**：`src/template.html:8-871`（CSS）、`src/template.html:873`（body 起点）。
- **根因**：单文件交付的副产物——模板和样式一起内联最省事。
- **影响**：选择器优先级已经在打架（`src/template.html:837` 的注释专门提醒 `min-height` 会被更高优先级盖回去）；两个人同时改样式，冲突几乎必现。
- **建议方向**：拆成 `src/styles/*.css`，`build2.mjs` 里按顺序内联；DOM 保持一份模板。
- **状态**：未修

#### I-19 `window.__designOpen` 当跨模块契约

- **现象**：设计窗开合时往 `window` 上写布尔值，键盘守卫、状态提示、主循环都读它。
- **位置**：写：`src/app.js:3739`、`src/app.js:3758`；读：`src/app.js:1881-1883`（三条键盘守卫）、`1905`（Esc 分级）、`1942`（功能挂载的 isBlocked）、`4166`（主循环里的 `designNeed`）。
- **根因**：模块作用域里没有共享状态的出口，索性挂 window。
- **影响**：任何一处忘记同步就是键盘失灵或渲染漏帧；测试也只能靠这个全局判断状态（`test/smoke.html:112`）。
- **建议方向**：换成 `core/extend.js` 的 `appState` + 事件，至少收敛成一个 `setDesignOpen(bool)`。
- **状态**：未修

#### I-20 150+ 监听器，0 处 `removeEventListener`

- **现象**：全文件 `addEventListener` 上百处（`docs/audits/perfbug.md` 统计字面量 100 处，算上工厂循环实际绑定 150+），`removeEventListener` 一次都没有。
- **位置**：`src/app.js:4188-4194`（window 级唤醒网）、`src/app.js:4218-4228`（视图按钮工厂）、`src/app.js:4368-4370`（tab 绑定）；`grep removeEventListener src/app.js` 零命中。
- **根因**：单页应用，页面活到关闭，没人回收。
- **影响**：现在不疼。将来做多文档、嵌入式挂载（或者设计窗改成可反复销毁的组件）会成倍叠加。
- **建议方向**：工厂函数返回 `dispose`，页面卸载统一清；至少把动态创建的部分（设计窗、功能按钮）管起来。
- **状态**：未修（低优先）

#### I-21 首屏 5 个 WebGL 上下文，主渲染器不释放

- **现象**：首屏 5 个上下文（主渲染器 1 + 四个小窗 4）；开图纸 +1，开设计窗 +1，最多 7 个。小窗、设计窗、图纸在 `pagehide` 时释放，主渲染器没有任何释放路径。
- **位置**：`src/app.js:130`（主 `WebGLRenderer`）、`src/app.js:720`（小窗工厂）、`src/app.js:2902`（设计窗）、`src/app.js:5092`（图纸）；释放：`754`、`2894`、`5156`。
- **根因**：每个视图一份 renderer，最直接；创建失败只有图纸那条有兜底（`5107-5116`）。
- **影响**：集显/低端机上 7 个上下文接近浏览器上限，`new WebGLRenderer` 失败会让对应视图整块空掉，主画布失败则整页白。
- **建议方向**：小窗共用一个 renderer + scissor（图纸已经是这么干的），或按需创建/销毁；创建失败要有可见提示。
- **状态**：部分修（卸载时释放已补，创建兜底只补了图纸）

#### I-22 宿主里三个魔法数 + 开发机硬编码路径

- **现象**：`ZoomFactor = 1.282`、窗口 `1840×1120`、注释里的"2000×1250 / 1.164"互相对不上；`FindHtml` 里还写死了 `D:\080821\...` 两条路径。
- **位置**：`launcher/DeskVersionHost.cs:78-82`（尺寸与注释）、`124-127`（zoom 与注释）、`140-155`（`FindHtml` 探针）。
- **根因**：补偿值是逐台机器用 PrintWindow 试出来的，没抽象成"按 RasterizationScale 计算"；开发期路径顺手写进了源码。
- **影响**：换机器就复现 I-03；发行包里带着别人的目录名，找不到 HTML 时的提示会把人引到不存在的地方。
- **建议方向**：尺寸与 zoom 都从 `web.RasterizationScale` + 屏幕工作区算；探针只留 exe 同目录和桌面。
- **状态**：未修

#### I-23 dispose 依赖"几何共享 + dispose 幂等"的假设

- **现象**：`clearGroups()` 对整棵 `solidGroup` 做 `traverse` + `geometry.dispose()`，材质是全局单例所以一个都不 dispose。正确性建立在两条注释里的假设上：同一份几何被四处共享、`dispose()` 重复调用幂等。
- **位置**：`src/app.js:2128-2148` `clearGroups()`（注释在 2129-2131、2142-2143）。
- **根因**：几何复用是性能手段（颜色网格、遮挡体、小窗平涂、棱线共用一份），但没有所有权标记。
- **影响**：现在是对的。将来谁把某段几何 `clone()` 一份单独管，或者跨组复用，就会 double-free 或漏 free（WebGL 缓冲泄漏，表现为显存只涨不落）。
- **建议方向**：给几何挂 owner 标记或引用计数，别让"幂等"当唯一保险。
- **状态**：未修（潜在）

---

#### I-34 `services.scene` 是 `undefined`，任何功能模块读它都会崩

- **现象**：`src/features/` 里任何一个模块写 `services.scene.add(...)` 都会抛 `TypeError: Cannot read properties of undefined`。目前没触发，因为唯一的 feature（measure.js）只用 `services.pickAt`。
- **位置**：`src/core/extend.js` 的 `provideServices()` 用 `Object.assign(services, obj)`，是**立即求值**；调用点在 `src/app.js:147-149`，而 `const scene = new THREE.Scene()` 在 `src/app.js:193`。
- **根因**：`scene` 是 `const`，按源码顺序 147 行读取时处于暂时性死区。之所以不抛 `ReferenceError`，是 esbuild 把它降成了 `var`（变量提升），于是读到 `undefined` 而不报错。**这是构建产物与源码语义不一致的典型例子**：`node --check` 和直接跑源码都会报错，只有打包后才"正常"。
- **影响**：现在为零，是颗定时炸弹。谁按 `ARCHITECTURE.md` 的建议新建一个 feature 并注入场景（比如加一个"网格辅助线"功能），第一次调用就炸。`services.getSolidGroup()` 这类**箭头函数延迟求值**的没问题，只有 `renderer` 和 `scene` 两个是立即取值的。
- **建议方向**：把 `provideServices({...})` 整段移到 `scene`/`renderer` 声明之后；或者照 `getSolidGroup` 的写法改成 `getScene: () => scene`，同时在 `docs/MANUAL.md` 第 7 节里同步改掉示例。
- **状态**：未修
## 四、工程与流程

#### I-24 CI 没有 tag 自动发 Release

- **现象**：打 `v*` tag 不会触发任何 workflow；v0.1.0 的三个包（`DeskVersion.html` + 两个 zip）是本地跑 `build/package-release.ps1` 手工传的。
- **位置**：`.github/workflows/ci.yml:3-11`（只监听 main push / PR / dispatch，权限 `contents: read`）、`ci.yml:124-170`（只有 smoke job）；`docs/CI.md:43` 自己把这条列为待办。
- **根因**：没写 release job，也没给 `contents: write`。
- **影响**：每次发版靠人记得跑脚本、手动挂附件；tag 和产物没有强制绑定，容易漏传或传错版本。
- **建议方向**：加 `on: push: tags: ['v*']` 的 job，用 `softprops/action-gh-release` 挂单文件和两个 zip；`permissions` 只在这个 job 上提到 `contents: write`。
- **状态**：未修（未开工）

#### I-25 没有单元测试

- **现象**：`test/` 里只有 `run-smoke.mjs` 和 `smoke.html` 两个文件，没有一行单元测试。`src/lib/` 三个模块全是纯函数。
- **位置**：`test/`（仅 2 个文件）、`src/lib/util.js`、`src/lib/geometry.js`、`src/lib/dim.js`。
- **根因**：先做了端到端冒烟，单测没补。
- **影响**：改 `dim.js` / `geometry.js` 只能靠冒烟里几条间接断言兜；I-01 这种函数级错误（按钮点了才触发）冒烟完全碰不到。
- **建议方向**：用 `node:test` 给 lib 三个文件加最小用例（`svgMake`、`clamp01`、`makeGeometries` 的面数、`drawDimensionSet` 的节点数），CI 加一行 `node --test`。
- **状态**：未修（未开工）

#### I-26 桌面宿主编译不在 CI

- **现象**：CI 只有 build 和 smoke 两个 job，没有编译 `launcher/*.cs` 的步骤；宿主 exe 靠本地 `csc` + 已解压的 WebView2 SDK 编。
- **位置**：`.github/workflows/ci.yml:21-31`（jobs 列表）；原因写在 `docs/CI.md:47`（WebView2 SDK 在本地解压）。
- **根因**：依赖还原麻烦，先绕开了。
- **影响**：宿主代码改坏 CI 也不会红；I-03、I-22 这类问题只能人工发现。
- **建议方向**：workflow 里还原 NuGet（`Microsoft.Web.WebView2`）再 `dotnet build` 或 `msbuild launcher`，先只要求编译通过。
- **状态**：未修（未开工）

#### I-27 版本号硬编码在页面文案，CI 只 warning

- **现象**：页面顶栏的 `v0.1.0` 是手写死的；`build/package.json` 也有一份 `0.1.0`；tag 是 `v0.1.0`。三处各写一遍。CI 只比对 package.json 和 `git describe`，不一致只发 `::warning::`，也从不读页面文案。
- **位置**：`src/template.html:885`（`...第一角画法 · v0.1.0`）、`build/package.json:4`、`.github/workflows/ci.yml:54-70`（读取与 warning）。
- **根因**：构建脚本不注入版本，`build2.mjs` 只替换 `<!--APP_SCRIPT-->` 一个占位（`build/build2.mjs:13`、`37`）。
- **影响**：下次改版本只要漏一处，页面显示的版本、artifact 名、tag 就对不上；用户报 bug 时报的版本可能是旧的。
- **建议方向**：构建时从 `package.json` 注入 `__VERSION__`；CI 把不一致从 warning 升级成失败。
- **状态**：未修

#### I-28 没有 CHANGELOG

- **现象**：仓库根没有 `CHANGELOG.md`；唯一的历史记录是 `docs/RELEASE-v0.1.0.md`（单个版本的发布说明）。
- **位置**：仓库根（无文件）；`docs/RELEASE-v0.1.0.md:1`。
- **根因**：首个版本刚发，没建这个习惯。
- **影响**：下一个人只能翻 commit 和 `docs/audits/` 的 10 份报告去猜这版本改了什么。
- **建议方向**：从 v0.2.0 起用 Keep a Changelog 格式，发版时把 release job 的正文一并写进去。
- **状态**：未修（未开工）

#### I-29 ROADMAP §五 和仓库对不上（文件不存在）

- **现象**：`docs/ROADMAP.md` 的"这一轮已经打下的地基"列了 `core/solid.js`、`model/adapter.js`、`projectSolid(solid, view)`。仓库里没有这两个文件，全仓只有 ROADMAP 自己提到这两个词。另有小的文档漂移：`docs/CI.md` 写 Node 20，`ci.yml` 用 22；`README.md:74` 说 `measure.js` 156 行，实际 159 行。
- **位置**：`docs/ROADMAP.md:154-159`、`docs/CI.md:11-13`、`README.md:74`、`src/README.md:12`；反证：`src/core/` 只有 `extend.js`，`src/lib/` 只有三个文件。
- **根因**：文档写在计划阶段，实现没跟上或改了名，发布前没回头核。
- **影响**：接手的人会去找不存在的文件，按 ROADMAP 误判"投影层已经有了"，重复设计或白等；I-09 的判断会被这份文档带偏。
- **建议方向**：要么补实现，要么把这段改成"计划中"并标日期；行数、Node 版本这类易漂的数字改成不写或由脚本生成。
- **状态**：未修

#### I-30 冒烟执行器收集了 pageerror 却不判

- **现象**：跑冒烟时页面抛的 `pageerror` 和 `console.error` 只打印到日志，不参与判定。页面报错但 `#sum` 全绿，CI 照样通过。
- **位置**：`test/run-smoke.mjs:107-117`（收集）、`143-144`（只打印）、`146`（`ok` 只看 `#sum` 与逐行 PASS）。
- **根因**：早期只按 `#sum` 判，错误收集是后补的日志。
- **影响**：I-01 那种"点了才抛"的运行时错误不会被任何测试拦住；冒烟给人的安全感比实际强。
- **建议方向**：把 `pageErrors.length === 0` 加进 `ok` 条件；冒烟里补一次 `#exportBtn` 点击并断言触发下载。
- **状态**：未修

#### I-31 冒烟条数会随分支静默少 3 条

- **现象**：`#sum` 的分母是实际跑过的条数，不是固定值。测量那 3 条（工具激活 / 量出距离 / Esc 退出）包在 `if (featBtn)` 里，功能按钮没挂上就整块跳过，22 变 19 依然全绿。
- **位置**：`test/smoke.html:118-144`（条件块）、`test/run-smoke.mjs:139-146`（按 `pass === total` 判）。
- **根因**：条件用例没有"预期条数"断言。
- **影响**：功能注册失败、`#toolBtns` 被删这类结构性问题会被吞掉，而这正是扩展内核唯一的端到端验证。
- **建议方向**：断言 `total` 等于期望值（22），或把 setup 失败记成 FAIL 行。
- **状态**：未修

---

## 附一、审计报告里已经修掉的条目（不重复展开）

`docs/audits/` 下 10 份报告（6 份主报告 + `round2/` 4 份）里的必修项，大部分已经在当前代码里落地。列出来省得下一个再挖一遍：

| 报告 | 已修条目 | 代码证据 |
|---|---|---|
| core3d.md | 二维尺寸层每帧重建 SVG | `app.js:506-535` `dimLayerSignature()` 签名去重 |
| core3d.md | 非有限数值进相机矩阵 / NaN 与零缩放进物体矩阵 | `app.js:4412-4423` `applyCameraSnapshot`、`app.js:4648-4659` `applyTransformSnapshot` |
| core3d.md | 小窗每次重设 canvas 尺寸、resize 不跟 DPR | `app.js:3907-3909` dpr 比对 |
| dispose.md | 设计窗删对象不释放、dUndo 握着已删对象 | `app.js:2587-2592` `disposeDesignObject` + WeakSet |
| dispose.md | 图纸渲染器不缩缓冲、异常留半开态 | `app.js:5134-5154` `closeSheet`/`disposeSheetRenderer` |
| dispose.md | 小窗 / 设计窗 renderer 不释放 | `app.js:754`、`app.js:2894` `pagehide` |
| kbd.md | 5 处 keydown 合并成一张 keymap + 一个 handler | `app.js:1893-1960` `DV_KEYMAP` |
| layout.md | 相机取景不让出右侧 dock | `app.js:265-305` `viewportBox()` / `applyViewportClip()` |
| render.md | 主循环无条件 60fps、小窗每帧重画 | `app.js:4174-4194` `requestFrame`/`wakeFrame` 唤醒网 |
| sketch.md | 活动面关闭后 `drawPlaneKey='aux'` 悬空、TypeError | `app.js:3215-3227` |
| sketch.md | `clearDesign` 不清 `dConnPicks`、选中不还原 | `app.js:3572-3580` |
| stateio.md | 版本只做等值判断、无数值校验 | `app.js:4471-4636` `normalizeProjectData()` + `pj*` 系列 |
| stateio.md | 导入无编码/大小/回滚兜底 | `app.js:4922-4990`（32 MB 上限、BOM 探测、rollback 快照） |
| stateio.md | 坏档被启动流程静默覆盖 | `app.js:5008-5013`（另存 `.broken.<ts>` + 红字提示） |
| stateio.md | 自动保存没有字节上限 | `app.js:4764-4778` `AUTOSAVE_MAX_CHARS` |
| stateio.md | `restoreState` 清空设计工作区 | `app.js:4692-4693`（改为保留现场） |
| stateio.md | 灵敏度滑杆每个 input 写 localStorage | `app.js:643-651` 180ms 防抖 |
| uidock.md | dock 整体滚动卷走头部、`.dock-group` 不承接滚动 | `template.html:79-86`、`template.html:459-465` |
| uidock.md | `--ink-3` 对比度不足 | `template.html:13`（`#616966`，注释标了 5.39:1） |
| uidock.md | `:focus-visible` 覆盖不全 | `template.html:432-438`（补到组合建模/设计窗/复选框） |
| perfbug.md | 依赖 CDN importmap，断网即死 | 构建产物已全内联，CI 断言 `importmap` 0 处（`ci.yml:94-100`） |

## 附二、核实方式与未核实项

怎么核的：`read` 逐段读源码（`src/app.js`、`src/template.html`、`src/lib/*`、`src/core/extend.js`、`src/features/*`、`launcher/DeskVersionHost.cs`、`test/*`、`.github/workflows/ci.yml`），`grep` 定位符号与行号，`node --check` 验 `app.js` 语法（通过，所以 I-01 不是语法能拦住的问题），`node -e` 核行数与 `dist` 是否同源（`dist` mtime 晚于 `src`，代码同源）。没有跑桌面宿主，也没有跑浏览器交互。

未核实，写在这里免得被当成已证：

- I-03 的"裁约 60px"来自 `README.md:93` 与 `docs/RELEASE-v0.1.0.md:55` 的记录和代码里的注释，本轮没有在 125% 缩放的 Windows 上实际截图复现。
- 150% / 175% 缩放、双屏不同 DPI 下的表现：没测。
- I-07 的触屏手感：只核了 CSS 数值，没上真机。
- I-11 的 CSG 取舍：只核了代码里没有布尔实现，没评估引入 `three-bvh-csg` 的实际体积。
