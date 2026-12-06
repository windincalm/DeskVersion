# 键盘分发收敛 · 5 处 document keydown → 1 张 keymap + 1 个 handler

审计对象：`orthotable/build/integrated.html`（6181 行，228469 字节）
约束：只读审计 + 出补丁；不改被审计文件；不引依赖；不加 import/export；不改任何快捷键语义。

## 先纠正三个事实（实测，不是估计）

1. **不是普通 `<script>`**：脚本在 `<script type="module">`（1184 行）里，开头 3 行是 `import * as THREE from 'three'` 等（1185–1187）。所以这是模块作用域，顶层声明不挂 window —— `window.__designOpen` 是显式写上去的（4815 / 4834）。补丁不依赖模块外可见性，也不需要 `window.DV_KEYS`。
2. **行号和任务描述差 80–100 行**：实际是 3163 / 3180 / 4884 / 5251 / 5969，不是 3070 / 3090 / 4780 / 5115 / 5530。文件总行数 6181 与描述一致，说明描述里的行号是上一轮编辑前的。
3. **`e.repeat` 全程没有判断**（grep `e\.repeat` 零命中）。按住 X 会连续翻转透视、按住 Delete 会连续删、按住 Esc 会连续降级 —— 这是现状，补丁**照原样不加 repeat 闸门**，只在新 handler 里写一行注释钉住这个决定。

## 现有 5 处的守卫差异（这张表决定了 keymap 不能只写 key）

| # | 行 | 监听 | 相位 | defaultPrevented | 修饰键 | 输入框守卫 | 模态守卫 | preventDefault |
|---|----|------|------|------------------|--------|------------|----------|----------------|
| 1 | 3163–3178 | X 透视 / D 虚线 | 冒泡 | 有 | alt/ctrl/meta 一律不响应 | 任何 input/textarea/select/contenteditable 全挡（含 range） | `sheetOpen \|\| is2D \|\| __designOpen \|\| placementActive` | X 是；D 仅当 xrayOn |
| 2 | 3180–3210 | Y 调色 / U 退出 / I 收起 / L 灵敏度 | 冒泡 | 有 | alt/ctrl/meta 一律不响应 | textarea/select/非 range 的 input/contenteditable | `sheetOpen \|\| __designOpen \|\| placementActive`（**没有 is2D**） | 视分支而定 |
| 3 | 4884–4897 | W/E/R/Delete/Escape | **捕获**（`}, true)`） | 无 | 无 | **无** | `dOpen` | 全分支 |
| 4 | 5251–5271 | Escape 分级 | 冒泡 | 无 | 无 | **无** | `!window.__designOpen` | **一处都没有** |
| 5 | 5969–5986 | Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | 冒泡 | 无 | 必须有 ctrl 或 meta，且不能有 alt | contenteditable/textarea/input 除 range、checkbox、radio、button | `!window.__designOpen` | 有 |

关键点：**1 和 2 对 `<input type="range">` 的态度相反**（1 挡住，2 放行），因为灵敏度滑块本身就是 range（`rotSpeedEl`）。合并时不能只留一个输入框守卫，必须按条目挂各自的闸门。

---

### [必修] 新增统一 keymap + dispatch（替换 3163–3178 的第 1 处监听）

- **现状**：第 1 处监听，X 透视 / D 虚线。原样代码（行号在左侧）：
```
3163│ document.addEventListener('keydown', e => {
3164│   if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
3165│   const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
3166│   if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;
3167│   if (sheetOpen || is2D || window.__designOpen || placementActive) return;
3168│   if (e.key === 'x' || e.key === 'X'){
3169│     e.preventDefault();
3170│     setXray(!xrayOn);
3171│     return;
3172│   }
3173│   if (e.key === 'd' || e.key === 'D'){
3174│     if (!xrayOn) return;
3175│     e.preventDefault();
3176│     setDashed(!dashedOn);
3177│   }
3178│ });
```

- **改法**：这一处的位置换成整张表 + 唯一的 handler。执行顺序用 `order` 表达，与要求一致：

  | order | 组 | 原出处 | 闸门 |
  |---|---|---|---|
  | 10 | 设计窗 W/E/R/Delete/Backspace/Escape | 4884（原捕获） | 只判 `dOpen`，无输入框守卫、无修饰键守卫 |
  | 20 | Escape 分级关闭 | 5251 | 只判 `!window.__designOpen` |
  | 30 | 全局单键 X/D、Y/U/I/L | 3163、3180 | 各自的 `kbdGateSingle` / `kbdGateColor` |
  | 40 | Ctrl+Z / Ctrl+Y | 5969 | `kbdGateUndo` |

  三条实现决定，逐条对得上原行为：

  1. **命中即停（`return`）**。这不只是"优先级"，是**必须**：原来 5251 的 Escape 分支靠前一处的 `stopPropagation`（4895）挡住后续监听。合并进同一个 tick 后，设计窗 Escape 里的 `closeDesign()` 会把 `window.__designOpen` 翻成 `false`（4834），如果 dispatch 继续往下跑，order 20 的 `when` 立刻变成真，同一次按键会顺手把 dock 也关掉。所以命中后必须 return。
  2. **输入框守卫按条目挂，不统一加**。第 3、4 处原文没有输入框守卫（设计窗里按 w 会切模式，哪怕焦点在输入框），照原样保留 —— 这是"不擅自加守卫"的硬要求。
  3. **捕获 → 冒泡**。设计窗那一处原本是 `}, true)`，合并后统一走冒泡。可观测差异为零，三条理由：设计窗 overlay 里没有任何元素级 keydown 监听（3777–3791 只有 click/contextmenu）；元素级 keydown 只有两处 —— `colorWheel` 吃方向键（2400–2410）、`dimScaleInput` 吃 Enter（1766–1768），与设计窗的按键集合 {w,e,r,Delete,Backspace,Escape} 完全不相交；document 之上没有 window 级 keydown（全文 grep 只有这 5 处 document 级）。`stopPropagation` 保留在原位，作为冒泡末尾的无害意图标记。

- **补丁**：
```html
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;
  if (sheetOpen || is2D || window.__designOpen || placementActive) return;
  if (e.key === 'x' || e.key === 'X'){
    e.preventDefault();
    setXray(!xrayOn);
    return;
  }
  if (e.key === 'd' || e.key === 'D'){
    if (!xrayOn) return;
    e.preventDefault();
    setDashed(!dashedOn);
  }
});
```
```html
/* ========== 统一键盘分发 ========== */
/* 原 5 处 document keydown 全部收敛到这里：一张表 + 一个 handler。
   order 小者先跑，命中即停 —— 命中即停是必需的：分级 Escape 原来靠前一处监听的
   stopPropagation 挡住后面的监听，合并进同一 tick 后 closeDesign() 会把
   window.__designOpen 翻成 false，不 return 的话同一次按键会继续把 dock 关掉。 */
function kbdTag(el){ return el && el.tagName ? el.tagName.toLowerCase() : ''; }

/* 三个原始监听各自的聚焦守卫，逐字保留：三者对 range / checkbox 的态度本来就不同 */
function kbdInTextLike(e){          /* 原 3163：任何表单控件都吃掉单键，range 也不例外 */
  const t = kbdTag(e.target);
  return t === 'input' || t === 'textarea' || t === 'select' || !!(e.target && e.target.isContentEditable);
}
function kbdInTextField(e){         /* 原 3180：只挡文本类，range 放行（灵敏度滑块） */
  const el = e.target, t = kbdTag(el);
  return t === 'textarea' || t === 'select' || (t === 'input' && el.type !== 'range') || !!(el && el.isContentEditable);
}
function kbdInTextOrControl(e){     /* 原 5969：range / checkbox / radio / button 放行 */
  const el = e.target, t = kbdTag(el);
  if (!el) return false;
  return !!el.isContentEditable || t === 'textarea' ||
         (t === 'input' && ['range', 'checkbox', 'radio', 'button'].indexOf(el.type) === -1);
}

/* 三组前置闸门：defaultPrevented / 修饰键 / 模态状态，与原三处一一对应（第二组没有 is2D） */
function kbdPlain(e){ return !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey; }
function kbdGateSingle(e){ return kbdPlain(e) && !kbdInTextLike(e) && !(sheetOpen || is2D || window.__designOpen || placementActive); }
function kbdGateColor(e){ return kbdPlain(e) && !kbdInTextField(e) && !(sheetOpen || window.__designOpen || placementActive); }
function kbdGateUndo(e){ return (e.ctrlKey || e.metaKey) && !e.altKey && !window.__designOpen && !kbdInTextOrControl(e); }

function kbdKeyIs(e, key){
  const k = (e.key || '').toLowerCase();
  if (typeof key === 'string') return key === k;
  for (let i = 0; i < key.length; i++){ if (key[i] === k) return true; }
  return false;
}

/* order：10 设计窗 > 20 Escape 分级 > 30 全局单键 > 40 撤销重做 */
const DV_KEYMAP = [
  /* 10 设计窗：原捕获阶段监听，dOpen 一开就独占；原实现没有输入框守卫、也不看修饰键，这里照旧不加 */
  { order: 10, key: 'w', when: () => dOpen, run: () => setDesignMode('translate'), prevent: true },
  { order: 10, key: 'e', when: () => dOpen, run: () => setDesignMode('rotate'), prevent: true },
  { order: 10, key: 'r', when: () => dOpen, run: () => setDesignMode('scale'), prevent: true },
  { order: 10, key: ['delete', 'backspace'], when: () => dOpen, run: () => deleteSelectedDesign(), prevent: true },
  { order: 10, key: 'escape', when: () => dOpen, prevent: true, stop: true, run: () => {
      if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); updateDesignStatus(); }
      else { closeDesign(); }
    } },

  /* 20 Escape 分级：原实现不判 defaultPrevented、不判修饰键、不看输入框 */
  { order: 20, key: 'escape', prevent: false, when: () => !window.__designOpen, run: () => {
      if (placementActive){ stopPlacement(); return; }
      if (sheetOpen){ closeSheet(); return; }
      if (colorMode){
        if (colorPanelOpen) hideColorPanel();
        else colorTab.focus({ preventScroll: true });
        return;
      }
      if (dock && !dock.classList.contains('is-closed')){
        setDock(false);
        dockTab.focus({ preventScroll: true });
      }
    } },

  /* 30 全局单键：X/D 与 Y/U/I/L 的闸门不同，靠各自的 when 挂 */
  { order: 30, key: 'x', when: e => kbdGateSingle(e), run: () => setXray(!xrayOn), prevent: true },
  { order: 30, key: 'd', when: e => kbdGateSingle(e) && xrayOn, run: () => setDashed(!dashedOn), prevent: true },
  { order: 30, key: 'y', when: e => kbdGateColor(e), run: () => openColorPanel(), prevent: true },
  { order: 30, key: 'u', when: e => kbdGateColor(e) && (colorMode || colorPanelOpen), run: () => exitColorMode(), prevent: true },
  { order: 30, key: 'i', when: e => kbdGateColor(e) && colorMode, run: () => hideColorPanel(), prevent: true },
  { order: 30, key: 'l', when: e => kbdGateColor(e), run: () => focusSensitivity(), prevent: true },

  /* 40 撤销 / 重做 */
  { order: 40, key: 'z', when: e => kbdGateUndo(e), run: e => { if (e.shiftKey) redo(); else undo(); }, prevent: true },
  { order: 40, key: 'y', when: e => kbdGateUndo(e), run: () => redo(), prevent: true }
];
DV_KEYMAP.sort((a, b) => a.order - b.order);   /* 表按 order 排；同 order 内保持书写顺序 */

function dvDispatch(e){
  /* 原代码全程没有 e.repeat 判断：按住不放会连续触发，这里同样不拦 */
  for (let i = 0; i < DV_KEYMAP.length; i++){
    const it = DV_KEYMAP[i];
    if (!kbdKeyIs(e, it.key)) continue;
    if (it.when && !it.when(e)) continue;
    if (it.prevent) e.preventDefault();
    if (it.run) it.run(e);
    if (it.stop) e.stopPropagation();
    return;   /* 命中即停，等价于原来每个分支里的 return / stopPropagation */
  }
}

document.addEventListener('keydown', dvDispatch);
```

### [必修] 删除 3180–3210（第 2 处：Y / U / I / L）

- **现状**：第 2 处监听。注意它的输入框守卫比第 1 处松（range 放行），模态守卫里**没有 is2D**：
```
3180│ document.addEventListener('keydown', e => {
3181│   if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
3182│   const el = e.target;
3183│   const tag = el && el.tagName ? el.tagName.toLowerCase() : '';
3184│   if (tag === 'textarea' || tag === 'select' || (tag === 'input' && el.type !== 'range') || (el && el.isContentEditable)) return;
3185│   if (sheetOpen || window.__designOpen || placementActive) return;
3186│   const key = e.key.toLowerCase();
3187│   if (key === 'y'){
3188│     e.preventDefault();
3189│     openColorPanel();
3190│     return;
3191│   }
3192│   if (key === 'u'){
3193│     if (colorMode || colorPanelOpen){
3194│       e.preventDefault();
3195│       exitColorMode();
3196│     }
3197│     return;
3198│   }
3199│   if (key === 'i'){
3200│     if (colorMode){
3201│       e.preventDefault();
3202│       hideColorPanel();
3203│     }
3204│     return;
3205│   }
3206│   if (key === 'l'){
3207│     e.preventDefault();
3208│     focusSensitivity();
3209│   }
3210│ });
```

- **改法**：四个按键已由 order 30 的 `y` / `u` / `i` / `l` 条目承接，闸门是 `kbdGateColor`（对应 3181 + 3184 + 3185 三个 if，一字不差），条件分支搬进 `when`：
  - `u` 原来的 `if (colorMode || colorPanelOpen)` 变成 `when: e => kbdGateColor(e) && (colorMode || colorPanelOpen)`，不满足时和原来一样**什么都不做、也不 preventDefault**。
  - `i` 的 `if (colorMode)` 同理。
  - 原来 `return` 之后不会落空到别的分支；新表里后面的条目 key 都不匹配，等价。
  - 这里连带删掉 `const el` / `const tag` 两个局部变量，它们只服务于本条守卫，已由 `kbdTag` / `kbdInTextField` 取代。

- **补丁**：
```html
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const el = e.target;
  const tag = el && el.tagName ? el.tagName.toLowerCase() : '';
  if (tag === 'textarea' || tag === 'select' || (tag === 'input' && el.type !== 'range') || (el && el.isContentEditable)) return;
  if (sheetOpen || window.__designOpen || placementActive) return;
  const key = e.key.toLowerCase();
  if (key === 'y'){
    e.preventDefault();
    openColorPanel();
    return;
  }
  if (key === 'u'){
    if (colorMode || colorPanelOpen){
      e.preventDefault();
      exitColorMode();
    }
    return;
  }
  if (key === 'i'){
    if (colorMode){
      e.preventDefault();
      hideColorPanel();
    }
    return;
  }
  if (key === 'l'){
    e.preventDefault();
    focusSensitivity();
  }
});
```
```html
/* ========== 全局单键 Y / U / I / L 已并入统一键盘分发（DV_KEYMAP order 30） ========== */
```

### [必修] 删除 4884–4897（第 3 处：设计窗，原捕获阶段）

- **现状**：第 3 处，唯一带 `true` 的捕获监听。整个 handler 只有 `dOpen` 一个守卫 —— 没有输入框守卫、没有修饰键守卫、没有 defaultPrevented 守卫：
```
4884│ document.addEventListener('keydown', e => {
4885│   if (!dOpen) return;
4886│   const k = e.key.toLowerCase();
4887│   if (k === 'w'){ setDesignMode('translate'); e.preventDefault(); }
4888│   else if (k === 'e'){ setDesignMode('rotate'); e.preventDefault(); }
4889│   else if (k === 'r'){ setDesignMode('scale'); e.preventDefault(); }
4890│   else if (e.key === 'Delete' || e.key === 'Backspace'){ deleteSelectedDesign(); e.preventDefault(); }
4891│   else if (e.key === 'Escape'){
4892│     if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); updateDesignStatus(); }
4893│     else { closeDesign(); }
4894│     e.preventDefault();
4895│     e.stopPropagation();
4896│   }
4897│ }, true);
```

- **改法**：不保留捕获阶段，整段搬进 order 10。它是 5 处里最该合并的一处 —— 捕获只为一件事：抢在其余 4 处之前跑。现在 `order: 10` + 命中即停给出了同样的先后关系，而且比 `stopPropagation` 更精确（原来的 stopPropagation 只在 Escape 分支调用，w/e/r/Delete 不拦，靠的是另外几处自己的 `__designOpen` 守卫；现在同样由 `when: () => dOpen` 独占，只是不再依赖别人的守卫）。
  - `else if` 链 → 5 个独立条目，key 互不重叠，语义等价。
  - `Delete` / `Backspace` 合并成 `key: ['delete', 'backspace']`（`key` 允许字符串或数组，其余条目一律字符串）。
  - Escape 分支两个副作用（清画笔 / 关窗）原样保留，`prevent` + `stop` 都标上。
  - `deleteSelectedDesign` 不判选中项，照旧（它自己内部处理，4613 行）。
  - **这里不加输入框守卫**，因为原文没有：设计窗里焦点若落在输入框，按 w 依然切模式。

- **补丁**：
```html
document.addEventListener('keydown', e => {
  if (!dOpen) return;
  const k = e.key.toLowerCase();
  if (k === 'w'){ setDesignMode('translate'); e.preventDefault(); }
  else if (k === 'e'){ setDesignMode('rotate'); e.preventDefault(); }
  else if (k === 'r'){ setDesignMode('scale'); e.preventDefault(); }
  else if (e.key === 'Delete' || e.key === 'Backspace'){ deleteSelectedDesign(); e.preventDefault(); }
  else if (e.key === 'Escape'){
    if (dDrawTool){ dDrawTool = null; cancelDraw(); markToolButtons(); updateDesignStatus(); }
    else { closeDesign(); }
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
```
```html
/* ========== 设计窗 W / E / R / Delete / Escape 已并入统一键盘分发（DV_KEYMAP order 10） ========== */
```

### [必修] 删除 5251–5271（第 4 处：Escape 分级关闭）

- **现状**：第 4 处。这处最"裸"：不判 defaultPrevented、不判修饰键、不看输入框，全程**没有一次 preventDefault**：
```
5251│ document.addEventListener('keydown', e => {
5252│   if (e.key !== 'Escape') return;
5253│   if (window.__designOpen) return;
5254│   if (placementActive){
5255│     stopPlacement();
5256│     return;
5257│   }
5258│   if (sheetOpen){
5259│     closeSheet();
5260│     return;
5261│   }
5262│   if (colorMode){
5263│     if (colorPanelOpen) hideColorPanel();
5264│     else colorTab.focus({ preventScroll: true });
5265│     return;
5266│   }
5267│   if (dock && !dock.classList.contains('is-closed')){
5268│     setDock(false);
5269│     dockTab.focus({ preventScroll:true });
5270│   }
5271│ });
```

- **改法**：搬进 order 20，`when: () => !window.__designOpen` 对应 5252 + 5253，四级 if 链原样进 `run`。三处细节保真：
  - `prevent: false`（不写 `prevent`）—— 原来一次 preventDefault 都没有，按 Escape 不吃掉默认行为（比如退出全屏、拖拽取消），保持。
  - 第 4 级 `setDock(false)` 后面**没有 return**（5267–5270），所以它是"链尾"；`run` 里也用同样的缩进层级，不补 return。
  - `dockTab.focus({ preventScroll:true })` 的紧凑写法和 5269 一致，不做格式化改动。
  - 新表里 order 20 命中后 return，等价于原来每一级的 return —— 而且顺带修掉了"设计窗刚关时会不会连带关 dock"这个合并陷阱（见 order 10 的改法第 1 条）。

- **补丁**：
```html
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (window.__designOpen) return;
  if (placementActive){
    stopPlacement();
    return;
  }
  if (sheetOpen){
    closeSheet();
    return;
  }
  if (colorMode){
    if (colorPanelOpen) hideColorPanel();
    else colorTab.focus({ preventScroll: true });
    return;
  }
  if (dock && !dock.classList.contains('is-closed')){
    setDock(false);
    dockTab.focus({ preventScroll:true });
  }
});
```
```html
/* ========== Escape 分级关闭已并入统一键盘分发（DV_KEYMAP order 20） ========== */
```

### [必修] 删除 5969–5986（第 5 处：Ctrl+Z / Ctrl+Y）

- **现状**：第 5 处。修饰键要求是"有 ctrl 或 meta，且不能有 alt"，输入框白名单是 range、checkbox、radio、button：
```
5969│ document.addEventListener('keydown', e => {
5970│   if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
5971│   if (window.__designOpen) return;
5972│   const el = e.target;
5973│   const tag = el && el.tagName ? el.tagName.toLowerCase() : '';
5974│   if (el && (el.isContentEditable || tag === 'textarea' ||
5975│       (tag === 'input' && !['range', 'checkbox', 'radio', 'button'].includes(el.type)))) return;
5976│
5977│   const key = e.key.toLowerCase();
5978│   if (key === 'z'){
5979│     e.preventDefault();
5980│     if (e.shiftKey) redo();
5981│     else undo();
5982│   } else if (key === 'y'){
5983│     e.preventDefault();
5984│     redo();
5985│   }
5986│ });
```

- **改法**：搬进 order 40，闸门 `kbdGateUndo` 逐条对应 5970 / 5971 / 5974–5975。两个细节：
  - `Ctrl+Shift+Z` → `redo()`，用 `e.shiftKey` 在 run 里分叉，和 5980 一致。
  - 这里的 `y` 与 order 30 的 `y`（调色面板）不冲突：order 30 的闸门含 `kbdPlain`（有 ctrl/meta 就 false），order 40 的闸门要求必须有 ctrl/meta。两者互斥，跟原来两个 handler 各自 `return` 的效果一致。
  - 5975 的 `['range','checkbox','radio','button'].includes(...)` 用 `indexOf(...) === -1` 重写。全文 `.includes(` 只有这一处（5975），`.indexOf(` 有两处（4636、4708），统一成 `indexOf` 后 `.includes(` 归零，写法收口。

- **补丁**：
```html
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (window.__designOpen) return;
  const el = e.target;
  const tag = el && el.tagName ? el.tagName.toLowerCase() : '';
  if (el && (el.isContentEditable || tag === 'textarea' ||
      (tag === 'input' && !['range', 'checkbox', 'radio', 'button'].includes(el.type)))) return;

  const key = e.key.toLowerCase();
  if (key === 'z'){
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if (key === 'y'){
    e.preventDefault();
    redo();
  }
});
```
```html
/* ========== Ctrl+Z / Ctrl+Y 已并入统一键盘分发（DV_KEYMAP order 40） ========== */
```

---

## 按键 → 旧行为 → 新行为对照表

`⚑` 表示该分支会 `preventDefault`。所有行都在差分测试里跑过（见下节），矩阵 1024 状态 × 26 键 × 7 修饰键组合 × 8 种焦点目标。

| 按键 | 状态/焦点 | 旧行为 | 新行为 |
|---|---|---|---|
| `x` / `X` | 无弹层、非 2D、非布点、焦点非表单 | ⚑ `setXray(!xrayOn)` | order 30 `x`，同 |
| `x` | `is2D` / `sheetOpen` / `placementActive` / 设计窗 / 焦点在任意 input | 无 | 无（`kbdGateSingle` 挡） |
| `d` / `D` | 同上，且 `xrayOn` | ⚑ `setDashed(!dashedOn)` | order 30 `d`，同 |
| `d` | 同上但 `!xrayOn` | 无（3164 后 `if(!xrayOn) return`） | 无（`when` 含 `xrayOn`） |
| `y` | 无弹层、非布点、焦点非文本类（range 也算放行） | ⚑ `openColorPanel()` | order 30 `y`，同 |
| `y` | 焦点在 textarea / select / 文本 input / contenteditable | 无 | 无（`kbdInTextField` 挡） |
| `y` | 焦点在 `<input type=range>` | ⚑ `openColorPanel()` | 同（`kbdInTextField` 不挡 range） |
| `u` | `colorMode` 或 `colorPanelOpen`，闸门通过 | ⚑ `exitColorMode()` | order 30 `u`，同 |
| `u` | 两个都是 false，闸门通过 | 无（不 prevent） | 无（`when` 为假，落到后面的条目，key 不匹配） |
| `i` | `colorMode` 且闸门通过 | ⚑ `hideColorPanel()` | order 30 `i`，同 |
| `i` | `!colorMode` | 无 | 无 |
| `l` | 闸门通过 | ⚑ `focusSensitivity()`（dock 关着时顺带 `setDock(true)`，2291） | order 30 `l`，同 |
| `Ctrl+Z` | 非设计窗、焦点非文本 | ⚑ `undo()` | order 40 `z`，同 |
| `Ctrl+Shift+Z` | 同上 | ⚑ `redo()` | order 40 `z` + shiftKey，同 |
| `Ctrl+Y` | 同上 | ⚑ `redo()` | order 40 `y`，同 |
| `Ctrl+Alt+Z` | 任意 | 无（5970 `e.altKey` 拦） | 无（`kbdGateUndo` 拦） |
| `Ctrl+Z` | 焦点在 textarea / 文本 input / contenteditable | 无（交给浏览器原生撤销） | 同 |
| `Ctrl+Z` | 焦点在 range / checkbox / radio / button | ⚑ `undo()` | 同 |
| `Ctrl+Z` | 设计窗开着 | 无 | 无 |
| `w` / `W` | 设计窗 `dOpen` | ⚑ `setDesignMode('translate')` | order 10，同 |
| `e` / `E` | 设计窗 | ⚑ `setDesignMode('rotate')` | order 10，同 |
| `r` / `R` | 设计窗 | ⚑ `setDesignMode('scale')` | order 10，同 |
| `Delete` / `Backspace` | 设计窗 | ⚑ `deleteSelectedDesign()` | order 10，同 |
| `Delete` | 焦点在设计窗内输入框 | ⚑ `deleteSelectedDesign()`（原文无输入框守卫） | 同（`when` 只有 `dOpen`） |
| `w` | 设计窗 + 焦点在输入框 | ⚑ 切模式 | 同 |
| `Escape` | 设计窗、画笔激活 | ⚑ 清画笔 + 状态刷新，**不关窗**；`stopPropagation` | order 10，同；`__designOpen` 仍为 true，order 20 不跑 |
| `Escape` | 设计窗、无画笔 | ⚑ `closeDesign()`；`stopPropagation`（原来因此**不会**连带关 dock） | order 10 命中即 return（因此**同样不会**连带关 dock） |
| `Escape` | 无设计窗、`placementActive` | `stopPlacement()`，不 prevent | order 20 第 1 级，同 |
| `Escape` | 无设计窗、`sheetOpen` | `closeSheet()`，不 prevent | order 20 第 2 级，同 |
| `Escape` | 无设计窗、`colorMode` + `colorPanelOpen` | `hideColorPanel()`，不 prevent | order 20 第 3 级，同 |
| `Escape` | 无设计窗、`colorMode` + 面板已收 | `colorTab.focus()`，不 prevent | 同 |
| `Escape` | 无设计窗、dock 开着 | `setDock(false)` + `dockTab.focus()`，不 prevent | order 20 第 4 级，同 |
| `Escape` | 无设计窗、什么都没有 | 无 | 无 |
| `Ctrl+Escape` | 无设计窗、`sheetOpen` | `closeSheet()`（原文不看修饰键） | 同 |
| `Ctrl+W` | 设计窗 | ⚑ 切 translate（原文不看修饰键） | 同 |
| 任意键按住不放 | — | 每次 repeat 都完整触发一次（无 `e.repeat` 判断） | 同，[必修] 1 的 handler 内注释已钉死 |
| 焦点在 colorWheel 按方向键 | — | 调 HSV（元素级，2400） | 同（元素级监听未改动，且在冒泡链上先于 document） |
| 焦点在 dimScale 输入框按 Enter | — | `blur()`（元素级，1766） | 同 |

---

## 自检（补丁已套到副本，结果可复现）

产物与脚本（都不改 `build/integrated.html`）：

- `patches/round2/_verify/integrated.patched.html` —— 把本文件全部 `html` 补丁对按顺序套到原文件后的副本（228469 → 231118 字节，6181 → 6176 行）
- `patches/round2/_verify/apply.mjs` —— 从本 md 里解析补丁对、校验锚点唯一性、生成副本
- `patches/round2/_verify/module.original.mjs` / `module.patched.mjs` —— 从原文件/副本抽出的模块脚本，供 `node --check`
- `patches/round2/_verify/gen.mjs` + `old.mjs` / `new.mjs` + `run-diff.mjs` —— 把**原文那 5 段真实代码**（按 3163/3180/4884/5251/5969 行号原样切出，共 100 行）和**本补丁的新 handler**（91 行，直接取自本文件）分别生成模块，在桩 DOM 上跑同一张事件矩阵做逐字段差分

跑法：

```bash
cd orthotable/patches/round2/_verify
node apply.mjs && node --check module.patched.mjs && node gen.mjs && node run-diff.mjs
```

### 实测结果

```
解析到 5 组补丁对
  补丁 #1: 锚点唯一 @ 行 3163  (16 行)
  补丁 #2: 锚点唯一 @ 行 3255  (31 行)
  补丁 #3: 锚点唯一 @ 行 4929  (14 行)
  补丁 #4: 锚点唯一 @ 行 5283  (21 行)
  补丁 #5: 锚点唯一 @ 行 5981  (18 行)
PASS  document 级 keydown 只剩 1 处: 1
PASS  唯一 handler 是 dvDispatch: 1
PASS  旧 X/D 分支已消失: 0
PASS  旧 Y/U/I/L · Ctrl+Z 的局部变量已消失: 0
PASS  旧 keydown 捕获监听已消失（剩 1 处 webglcontextlost 捕获，与本补丁无关）: 1
PASS  tombstone 注释 4 条: 4
PASS  没有新增 import/export: 0
PASS  没有 window.DV_KEYS: 0
模块脚本：原 4996 行 → 补丁后 4991 行
node --check module.original.mjs  → exit 0
node --check module.patched.mjs   → exit 0

定点：设计窗 Escape（dock 开着）→ 旧 ["closeDesign"] / 新 ["closeDesign"] → PASS 不级联
事件矩阵：1024 状态 × 26 键 × 7 修饰组合 × 8 焦点 = 1490944 次 dispatch
旧实现触发 stopPropagation 的次数：28672（新实现改为命中即 return，属预期差异，不影响结果）
设计窗按键 ∩ 元素级 keydown 按键 = {} → PASS 空集
行为差异：0
非空副作用的事件数：319360（证明矩阵确实打到了各分支，不是空跑）
各键命中次数：Backspace=28672 Delete=28672 E=28672 R=28672 W=28672 Escape=55552
              Y=8192 Z=7680 I=256 L=512 U=384 X=128 D=64 …（大小写同）
```

比对维度：副作用调用序列（`setXray:` 值、`setDashed:` 值、`openColorPanel`/`exitColorMode`/`hideColorPanel`/`focusSensitivity`/`stopPlacement`/`closeSheet`/`setDock:`/`closeDesign`/`setDesignMode:`/`deleteSelectedDesign`/`undo`/`redo`/`focus:colorTab`/`focus:dockTab` 的先后顺序）、`e.defaultPrevented`、以及执行后的 12 个状态字段。149 万次里 0 处不同。

### 唯一的预期差异与其无害证明

旧实现用 `stopPropagation`（28672 次）挡后面的监听，新实现用 `return`。两者在"有没有后续监听"上等价：补丁后 document 上只剩 `dvDispatch` 一个 keydown 监听（断言 `document 级 keydown = 1`），`stopPropagation` 在冒泡末尾没有可挡的对象。设计窗那条 `stop` 字段保留，只作为意图标记。

### 残余风险（有边界的诚实说明）

差分是**逻辑级**的，不是浏览器级。真实 DOM 里还有两处元素级 keydown（`colorWheel` 方向键 2400、`dimScaleInput` 回车 1766），它们在冒泡链上永远先于 document —— 迁移前后都如此。唯一变化是"设计窗的捕获监听原本抢在它们之前"，而设计窗按键集合 {w,e,r,Delete,Backspace,Escape} 与元素级集合 {方向键,Enter} 的交集是空集（自检里已断言），所以没有可观测差异。要浏览器级复核，用 `_verify/integrated.patched.html` 直接开，按上表逐条敲一遍。
