# UI / 布局审计 · dock 与右下面板

审计对象：`正投影视图台_融合版.html`（5589 行，Three.js 0.160，file:// 单文件）
审计范围：CSS 1–769 / DOM 770–1114 / 面板逻辑 4943–4997 / 网格·灵敏度 UI 同步 1650–1690
约束：只读；本文件只出补丁，不改被审计文件；不引外部字体/图标/CDN，不引依赖，不改 DOM 结构，颜色只用 `:root` 变量。

实测基准（不换行、不外推）：
- dock 内容宽 = 452 − 2（border）− 18（padding 9×2）= **432px**
- `.grid6` 6 列 gap 5 → 列宽 (432−25)/6 = **67.83px**；`.plates` 4 列 gap 6 → 单元格 **103.5px**；`.dock-tabs` 84px、`.history-row` 105px、`.color-swatches` 28px（均为整数）
- 1024×768：stage = 1024−16（main padding）−2 = **1006×693**，dock 452 → 占 stage 宽 **44.9%**，`max-height:calc(100%−24px)`=669 → 占高 **96.5%**
- 1366×768 @125% 缩放：视口 **1093×614** → stage ≈ 883×539，dock 内容高 ≈ 595（视图 tab：head 44 + tabs 30 + plates 104 + grid6 93 + 3 个开关 40/46 + sens 61 + foot 15 + gap）→ **必然滚动**
- 结论：`.grid6` / `.plates` 不横向溢出（67.83px 内文字 ≈ 44px，余量 24px），真正的病灶是**纵向**：dock 到 96% 高时整块 `overflow:auto`，把头部和 `#dockClose` 一起卷出视口。

---

### [必修] dock 整体滚动会把头部、tab 行和关闭按钮一起卷走

- 症状：`.dock` 是 `overflow:auto` 的单一滚动容器，1366×768@125%（stage 高 539，可用 515）时必须滚动约 80px 才能看全；滚到下方后 `.dock-head`（含 44px 的 `#dockClose`）和 5 个 tab 全部离屏，用户只能靠 Esc 退出。`max-height:calc(100% - 24px)` 让 dock 在矮屏上占满 96.5% 的 stage 高，主视图只剩顶部一条 12px 缝。
- 定位：70–76 `.dock`（`max-height` / `overflow:auto`），配合 4952–4954 `setDock()` 打开后 `dockClose.focus({preventScroll:true})` —— 焦点落在离屏按钮上时不会把头部滚回来。
- 补丁：
```css
.dock{
  position:absolute;right:12px;bottom:12px;width:452px;max-width:calc(100% - 24px);
  max-height:calc(100% - 24px);overflow:auto;z-index:5;
  background:var(--card);border:1px solid var(--line);padding:9px;
  display:flex;flex-direction:column;gap:8px;
```
```css
.dock{
  position:absolute;right:12px;bottom:12px;width:452px;max-width:calc(100% - 24px);
  /* 82% 高度上限：矮屏也永远留出 stage 顶部约 1/5 给主视图；滚动交给 .dock-group */
  max-height:min(calc(100% - 24px), 82%);overflow:hidden;z-index:5;
  background:var(--card);border:1px solid var(--line);padding:9px;
  display:flex;flex-direction:column;gap:8px;min-height:0;
```

### [必修] `.dock-group` 不承接滚动，切换分组时整块 dock 跳动

- 症状：滚动容器是 `.dock` 本身，于是 `.dock-head` / `.dock-tabs` / `.dock-foot` 都跟着滚。切到内容更短的「标注」tab 后 `scrollTop` 被夹回，头部又弹回来，视线跳一次（`setDockGroup` 4960–4971 也没有重置 `scrollTop`）。此外 Windows 上默认 15px 滚动条一出现就把内容宽从 432 压到 417，`.grid6` 列宽 67.83→65.33，开关行整体缩一下。
- 定位：411–412 `.dock-group`；滚动改由它承担后，`[hidden]` 规则必须保留在它后面。
- 补丁：
```css
.dock-group{display:flex;flex-direction:column;gap:8px}
.dock-group[hidden]{display:none}
```
```css
.dock-group{
  display:flex;flex-direction:column;gap:8px;
  flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;
  /* thin 滚动条约 8px，只在溢出时出现；不用 scrollbar-gutter:stable，避免常态也吃掉列宽 */
  scrollbar-width:thin;scrollbar-color:var(--line) transparent;
}
.dock-group[hidden]{display:none}
```

### [必修] `--ink-3` 在 `--card` 上只有 3.52:1，且全部用在 9–9.5px 小字上

- 症状：#7a827f on #fafaf5 = **3.52:1**（AA 对正文要求 4.5:1）；而 `--ink-3` 恰好承担了全部说明性小字：`9px` 的 `.project-status`、`9.5px` 的 `.group-hint` / `.xray-sub` / `.dim-scale` / `.color-tip` / `.sens-key` / `.color-bright-row .end`、`10px` 的 `.dock-foot` / `.transform-hint` / `.sens-row .end`。125%/150% 缩放下这批字最先生成次像素灰边，视觉上像"没对齐的浅灰"。（`.plate-name` 用的是 `--ink-2`，`.compose-status` 用的是 `--accent`，不在此列。）
- 定位：12 `:root{--ink-3}`；消费点 40 `.brand p`、125–128 `.project-status`、414 `.group-hint`、445–449 `.sens-key`、456–459 `.sens-row .end`、518–521 `.xray-sub`、643 `.color-bright-row .end`、671 `.color-meta .lbl`、676–679 `.color-tip`、698–700 `.transform-hint`、711–714 `.transform-tip`、744–747 `.dock-foot`。
- 补丁：
```css
  --ink-2:#3f4845;
  --ink-3:#7a827f;
```
```css
  --ink-2:#3f4845;
  /* 5.39:1 on --card / 4.85:1 on --paper，保持同一冷灰偏绿的色相，只是压掉亮度 */
  --ink-3:#616966;
```

### [必修] 8.5px / 9px / 9.5px 三档字号低于可读下限

- 症状：`.transform-hint` 与 `.transform-tip` 是 **8.5px**（在 220px 面板里承载"拖动圆环旋转 · 方块缩放"这类操作提示），`9px` 档有 `.project-status`（版本/保存状态）、`.compose-status`、`.plate-name`；`9.5px` 档有 `.group-hint`、`.xray-sub`、`.dim-scale`、`.dim-unit`、`.color-tip`、`.color-bright-row .end`。同一面板里 10/10.5/11/11.5px 并存，节奏被这些亚 10px 的字切碎，在 Windows 125% 下 8.5px 实际渲染约 10.6 设备像素、字重塌成灰块。
- 定位：518–521 `.xray-sub`、126–127 `.project-status`、282 `.plate-name`、383–386 `.compose-status`、414 `.group-hint`、155 `.dim-scale/.dim-unit`、395 `.prim-replace`、698–700 `.transform-hint`、711–714 `.transform-tip`、643 `.color-bright-row .end`、676–679 `.color-tip`。
- 补丁：
```css
.transform-tip{
  font-family:ui-monospace,"SF Mono",Consolas,monospace;
  font-size:8.5px;line-height:1.35;color:var(--ink-3);letter-spacing:.01em;
}
```
```css
.transform-tip{
  font-family:ui-monospace,"SF Mono",Consolas,monospace;
  font-size:10px;line-height:1.4;color:var(--ink-3);letter-spacing:.01em;
}

/* 面板内字号下限 10px：8.5/9/9.5 三档并到同一档，行高同步放宽，避免小字挤成灰块 */
.project-status,.compose-status,.plate-name{font-size:10px;line-height:1.5}
.group-hint,.xray-sub,.dim-scale,.dim-unit,.prim-replace,
.color-meta .lbl,.color-tip,.color-bright-row .end{font-size:10px;line-height:1.45}
.transform-hint{font-size:10px;line-height:1.35}
```

### [必修] 可点击热区 26 / 28 / 30 / 32 / 44px 五档混用，触屏下 26px 打不中

- 症状：同一面板里 `.dim-btn` 26px、`.model-actions .tool-btn` 30px、`.projection-btn` 28px、`.prim-grid button` 28px、`.dock-tabbtn` 30px、`.transform-mode` 30px、`.sens-reset` 30px、`.tool-btn` 32px、`.btn` 44px。鼠标还能接受，触屏（`pointer:coarse`）下 26–30px 明显低于 44px 常用命中区，`.dim-row` 里「开 / 1 格 = / 100 / mm」还会因为 26px 行高连成一排误触。且 `.dim-input` 的 `height:26px` 是硬高度，抬 min-height 不生效。
- 定位：147–151 `.dim-btn`（26px）、136–138 `.projection-btn`（28px）、388–391 `.prim-grid button`（28px）、398 `.compose-actions .tool-btn`（28px）、403–407 `.dock-tabbtn`（30px）、417 `.model-actions .tool-btn`（30px）、703–707 `.transform-mode`（30px）、493–498 `.sens-reset`（30px）、156–160 `.dim-input`（`height:26px`）。
- 补丁：
```css
.btn:disabled,.plate:disabled{opacity:.45;cursor:not-allowed}

.dock-foot{
```
```css
.btn:disabled,.plate:disabled{opacity:.45;cursor:not-allowed}

/* 触控设备统一到 38px 命中区（鼠标端保持原有紧凑密度）；compound 选择器必须逐条列出，
   否则会被 398 / 417 行更高优先级的 min-height 盖回去 */
@media (pointer:coarse),(hover:none){
  .tool-btn,.model-actions .tool-btn,.compose-actions .tool-btn,
  .projection-btn,.dim-btn,.prim-grid button,
  .dock-tabbtn,.transform-mode,.sens-reset,.sheet-open{min-height:38px}
  .dim-input{height:38px}
  .dock-tabs,.grid6{gap:6px}
}

.dock-foot{
```

### [必修] `:focus-visible` 覆盖不全：组合建模按钮、设计图形窗口、复选框都没焦点环

- 症状：整套 UI 有 22 处 `:focus-visible`，但漏了 `#primGrid` 生成的 3 个按钮、`.design-tools button`、`.design-actions button`、`.design-head .x`、`.d-quit`，以及两个 `input[type=checkbox]`（`#primReplace`、`.d-check`）。这些控件在 700 行后没有任何 outline 规则，键盘用户按 Tab 进入时只能靠背景色微变判断位置；而 `.prim-grid button.is-placing` 会变成实心 accent，与"没有焦点环"叠加后完全看不出当前焦点。
- 定位：387–399 `.prim-grid` 段（无 focus 规则）、207–212 `.design-tools button`、241–245 `.design-actions button`、186–190 `.design-head .x`、254–261 `.d-quit`、224–226 / 395–396 两个 checkbox。
- 补丁：
```css
.prim-grid button.on,
.prim-grid button.is-placing{background:var(--accent);border-color:var(--accent);color:#fff}
```
```css
.prim-grid button.on,
.prim-grid button.is-placing{background:var(--accent);border-color:var(--accent);color:#fff}

/* 补齐焦点环：与既有 22 处同规格（2px accent / offset 2px），不新增视觉语言 */
.prim-grid button:focus-visible,
.design-tools button:focus-visible,
.design-actions button:focus-visible,
.design-head .x:focus-visible,
.d-quit:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.prim-replace input[type=checkbox]:focus-visible,
.design-tools .d-check input[type=checkbox]:focus-visible{
  outline:2px solid var(--accent);outline-offset:2px;
}
```

### [必修] 五个 tab 的 aria 契约只做了一半，键盘无法切组

- 症状：`role="tablist"` / `role="tab"` / `aria-selected` 都在（806–812、4960–4971 双向同步，这部分是干净的），缺的是另一半契约：
  1. 5 个 `role="tab"` 都没有 `id`，也没有 `aria-controls`；5 个 `.dock-group` 都没有 `role="tabpanel"` / `aria-labelledby`，`hidden` 之外没有任何面板语义 —— 读屏只能报"tab，5 个"，报不出对应面板。
  2. 没有 roving tabindex：5 个 tab 全在 Tab 序列里，焦点要按 5 次才能穿过 tab 行；ARIA tablist 约定只有选中项 `tabIndex=0`。
  3. 全文件只有色盘在 2257–2258 处理了 `ArrowLeft/ArrowRight`，tab 行**只监听 click**（4972–4974），`ArrowLeft/ArrowRight/Home/End` 全部无响应，键盘用户切不了组。
  4. 样式挂在 `.is-on` 类上（409），而 `aria-selected` 是 JS 另写一次（4965）—— 两个真源，任何一处漏写就出现"视觉选中但语义未选中"。
  这一条的 JS 部分（4943–4997 区域）必须同步加，纯 CSS 补不了：`b.id='tab-'+b.dataset.group; b.setAttribute('aria-controls','panel-'+b.dataset.group);` + `g.setAttribute('role','tabpanel'); g.setAttribute('aria-labelledby','tab-'+g.dataset.group);` + `b.tabIndex = on ? 0 : -1;` + 在 tablist 上监听 `ArrowLeft/ArrowRight/Home/End` 后 `target.focus(); target.click();`。下面的 CSS 只负责把视觉收敛到唯一真源。
- 定位：402–410 `.dock-tabs` / `.dock-tabbtn.is-on`；DOM 806–812、814/843/923/937/944；逻辑 4960–4974。
- 补丁：
```css
.dock-tabbtn:hover{border-color:var(--accent);color:var(--accent)}
.dock-tabbtn.is-on{background:var(--ink);border-color:var(--ink);color:#fafaf5}
.dock-tabbtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
```
```css
.dock-tabbtn:hover{border-color:var(--accent);color:var(--accent)}
/* 选中态以 aria-selected 为唯一真源；.is-on 保留仅为兼容旧调用 */
.dock-tabbtn[aria-selected="true"]{background:var(--ink);border-color:var(--ink);color:#fafaf5}
.dock-tabbtn.is-on{background:var(--ink);border-color:var(--ink);color:#fafaf5}
.dock-tabbtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
```

### [优化] 桌面档 `#transformPanel` 与 `#colorPanel` 共用 484px 锚点，色板下半截被压住

- 症状：两者都是 `right:484px`、`z-index:4`；色板 `bottom:12px` 且高约 380–420px，支点面板 `bottom:64px`、高约 110px，落点正好压在色板"明度/当前颜色/提示"这三段上。二者同 z-index，`#transformPanel` 在 DOM 里更靠后（1049 > 999），所以支点面板盖住色板，色盘底部无法点。同时色板 240px 宽 + 支点 220px 宽叠在同一竖带，靠 `box-shadow` 区分层级也失效。
- 定位：582–589 `.color-panel`、690–695 `.transform-panel`、DOM 999 / 1049。
- 补丁：
```css
.transform-panel{
  position:absolute;right:484px;bottom:64px;z-index:4;width:220px;
  background:var(--card);border:1px solid var(--line);padding:8px;
  display:flex;flex-direction:column;gap:6px;
  box-shadow:0 8px 20px rgba(23,28,27,.10);
}
```
```css
.transform-panel{
  position:absolute;right:484px;bottom:64px;z-index:4;width:220px;
  background:var(--card);border:1px solid var(--line);padding:8px;
  display:flex;flex-direction:column;gap:6px;
  box-shadow:0 8px 20px rgba(23,28,27,.10);
}
/* 色板展开时占 484→724 竖带，支点面板让到其左侧（732–952），二者不再叠压；
   关闭色板后支点面板回到 484，紧贴 dock 左沿，位置不飘 */
@media (min-width:900px){
  .stage:has(#colorPanel:not([hidden])) #transformPanel{right:732px}
}
/* 900–1099 档舞台只有 ≤1080px，732px 会把 220px 面板推出左边界：这一档改为左列 */
@media (min-width:900px) and (max-width:1099px){
  .stage:has(#colorPanel:not([hidden])) #transformPanel{right:auto;left:8px}
}
```

### [必修] 窄屏断点（≤899）下支点面板压住色盘，同一角落两个 z-index:4

- 症状：899px 断点把 `.color-panel` 放到 `right:8px; bottom:calc(62% + 18px)`，`.transform-panel` 放到 `right:8px; bottom:calc(62% + 70px)` —— 同一右上角、同一横向锚点，支点面板 220px 宽直接压在色板 240px 宽的下半部分（明度条与当前颜色），且两者 z-index 同为 4，谁盖谁取决于 DOM 顺序。此时 `#fixedTab` 已经在 759 行被移到 `left:8px`，支点面板却仍留在右边，与它自己的开关按钮分离。
- 定位：756–760（`@media (max-width:899px)` 内），757 `.color-tab`、758 `.color-panel`、759 `.fixed-tab`、760 `.transform-panel`。
- 补丁：
```css
  .color-panel{right:8px;bottom:calc(62% + 18px);max-height:calc(38% - 26px)}
  .fixed-tab{right:auto;left:8px;bottom:calc(62% + 18px)}
  .transform-panel{right:8px;bottom:calc(62% + 70px);width:220px;max-height:calc(38% - 80px);overflow:auto}
```
```css
  .color-panel{right:8px;bottom:calc(62% + 18px);max-height:calc(38% - 26px)}
  .fixed-tab{right:auto;left:8px;bottom:calc(62% + 18px)}
  /* 支点面板跟随 #fixedTab 移到左列，与色板各占左右，杜绝同角叠压 */
  .transform-panel{right:auto;left:8px;bottom:calc(62% + 70px);width:220px;max-height:calc(38% - 80px);overflow:auto}
```

### [优化] `.plates` 单元格 103.5px：150% 缩放下 1px 边框落在半像素上

- 症状：452 dock 下 `.plates` 4 列 gap 6 → 单元格 103.5px，`aspect-ratio:1/1` 又让它同时是 103.5px 高。Chrome 会把 103.5 的边取整到设备像素，150% 缩放（1 CSS px = 1.5 设备 px）时相邻格线变成 1px/2px 交替，四宫格的底边尤其明显"毛"。同面板里 `.dock-tabs`（84）、`.history-row`（105）、`.color-swatches`（28）都是整数列宽，只有 `.grid6`（67.83）和 `.plates`（103.5）不是 —— 把 gap 调成 6 / 8 后两者分别落到 67 与 102（分组内出现 thin 滚动条时内容 424，二者为 65.67 / 100），列宽量级不变而格线落到整数位。
- 定位：268 `.plates`（gap 6）、374 `.grid6`（gap 5）。
- 补丁：
```css
/* 按钮 */
.grid6{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}
```
```css
/* 按钮 */
/* 452 − 2 border − 18 padding = 432 内容宽：gap 6 → 67px、gap 8 → 102px，列宽取整后
   125%/150% 缩放下 1px 边框不再落在半像素上 */
.grid6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.plates{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
```

### [优化] 开启态悬停被刷成白底：`[aria-checked="true"]` 输给 `.dash-toggle:hover`

- 症状：`.xray[aria-checked="true"]`（538 行，特异性 0-2-0）给整行 `background:var(--accent-2)`；但 `.dash-toggle:hover` / `.grid-toggle:hover`（548 / 551 行，同为 0-2-0 且更靠后）把背景刷成 `#fff`。结果鼠标移上「虚线控制 / 地面网格线」的开启行时，行底色从浅蓝变白、开关轨道仍是 accent —— 一开一关的混合态，正好发生在用户要点它的时候。`#gridState` / `#dashState` 的文字（1654–1657、2661–2663 同步正常）此时也失去对照。
- 定位：538 `.xray[aria-checked="true"]`、547–551 `.dash-toggle` / `.grid-toggle` 及各自 `:hover`。
- 补丁：
```css
.dash-toggle{min-height:42px;background:#f7f6ef;border-color:var(--line-2)}
.dash-toggle:hover{background:#fff;border-color:var(--accent)}
.dash-toggle .xray-sub{white-space:normal;line-height:1.3}
.grid-toggle{min-height:40px;background:#f7f6ef;border-color:var(--line-2)}
```
```css
.dash-toggle{min-height:42px;background:#f7f6ef;border-color:var(--line-2)}
.dash-toggle:hover{background:#fff;border-color:var(--accent)}
.dash-toggle .xray-sub{white-space:normal;line-height:1.3}
.grid-toggle{min-height:40px;background:#f7f6ef;border-color:var(--line-2)}
/* 开启态优先：hover 只改边框，不抢 [aria-checked="true"] 的行底色 */
.xray[aria-checked="true"],
.xray[aria-checked="true"]:hover{background:var(--accent-2);border-color:var(--accent)}
.xray[aria-checked="false"]:hover{background:#fff;border-color:var(--accent)}
```

### [可选] dock 收起后侧挂按钮停在 484px 空位，与「视图面板」按钮之间空出约 370px

- 症状：`setDock(false)` 只给 `.dock` 加 `is-closed`（4949–4951），`#colorTab` / `#fixedBtn` 仍按 `right:484px / 600px` 固定 —— 收起后这两个 44px 高的按钮悬在画布中间偏右，与右下角 `#dockTab`（right 12、宽约 97px）之间留出约 370px（色板按钮）/ 490px（固定按钮）的空档，看起来像没关干净。
- 定位：561–573 `.color-tab` / `.fixed-tab` / `.color-tab:hover`；状态类 77–80 `.dock.is-closed`。
- 补丁：
```css
.color-tab:hover{background:var(--ink);color:#fafaf5}
.fixed-tab{
  right:var(--fixed-right,600px);
  transition:right .18s ease,background .14s,color .14s;
}
.color-tab:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
```
```css
.color-tab:hover{background:var(--ink);color:#fafaf5}
.fixed-tab{
  right:var(--fixed-right,600px);
  transition:right .18s ease,background .14s,color .14s;
}
.color-tab:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
/* dock 收起后：#fixedTab / #colorTab 依次左推，贴着 #dockTab（宽约 97px）排成一行 */
@media (min-width:900px){
  .stage:has(#dock.is-closed) .fixed-tab{right:120px}
  .stage:has(#dock.is-closed) .color-tab{right:228px}
  .stage:has(#dock.is-closed) #colorPanel{right:236px}
}
```

---

## 未立项的检查结论（有据但不改）

- 5 个 `.xray` 开关的状态同步是干净的：`syncGridUI`（1654–1657）、`syncDashUI`（2661–2664）、`syncXrayUI`（2724–2727）都同时写 `aria-checked` 与 `#*State` 文本；2D 进出也成对（2905–2906 设 `disabled` + `aria-disabled`，2976–2979 `removeAttribute` 并还原副标题）。除上面第 11 条的 hover 底色外无需改动。
- `.dock` `z-index:5` vs `.color-tab/.color-panel/.transform-panel` `z-index:4`：色板右沿在 `right:484px`，dock 左沿在 `right:464px`（12 + 452），两者之间始终有 20px 空隙，不存在互相覆盖；只有色板与支点面板之间会叠（第 8、9 条）。`.dock-tab` 无 z-index 但 `display:none` 与 `is-on` 互斥，不会压到 dock。
- Esc 分级关闭顺序（4977–4997）：design → placement → sheet → color → dock，与各层 `hidden` / `is-closed` 一一对应，焦点回填（4990、4995）完整，无需改。
- 899px 断点本身够用：≤899 时 `.dock` 变 `left/right:8px` 全宽、`.grid6` 降 3 列、`.fixed-tab` 移到左侧，没有横向溢出；`.drawing-sheet` 同时收窄（366）。缺的是 900–1023 这一档的**高度**处理，已由第 1、2 条兜住。
- 打印/导出：按要求不评估；`@media print` 不存在，`#exportBtn` 走 `toDataURL`（4895–4934），不受本文件任何改动影响。
