# DeskVersion 架构

目标只有一个：**加功能不改主干**。

## 分层

```
template.html          DOM。样式在 styles/app.css，构建时内联回 <style>
        │
app.js                 应用装配：场景、相机、渲染循环、存档、把 services 注入内核
        │
core/extend.js         扩展内核：状态袋 / 事件总线 / 工具路由 / 功能注册
        │
features/*.js          功能：每个文件一个功能，自己注册自己
lib/*.js               纯逻辑：几何、工具函数、标注绘制（不碰 DOM、不读全局）
```

依赖方向是单向的：`features → core → (无)`，`app → core + lib + features`。
`lib` 和 `core` 都不 import `app`，也不会反向依赖功能。

## 加一个功能

新建 `src/features/xxx.js`，然后在一个地方加一行 import（`features/index.js`）：

```js
import { registerFeature, services, setState } from '../core/extend.js';

registerFeature({
  id: 'xxx',                 // 唯一 id，同时是工具 id
  label: '面板按钮文字',
  title: '悬停提示',
  order: 20,                 // 按钮顺序
  mount: '#toolBtns',        // 按钮挂到哪个容器；不写就不生成按钮
  hotkey: { key: 'k', order: 35 },   // 可选快捷键

  tool: {                    // 可选：交互工具
    cursor: 'crosshair',
    onEnter(sv, opts){ /* 激活 */ },
    onExit(sv){ /* 退出，清干净自己的状态 */ },
    onDown(ev, sv){ return true; },   // 返回 true = 吃掉事件
    onMove(ev, sv){ return false; },
    onUp(ev, sv){ return false; }
  },

  init(){ /* 可选：挂载时跑一次 */ }
});
```

加完就能用：按钮自动出现在面板、快捷键自动并入键盘表、指针事件在捕获阶段先给工具、
Esc 自动退出当前工具。`app.js` 一行都不用改。

参考实现：`src/features/measure.js`（测量两点距离，包含自己的 SVG 图层、提示文案、状态同步）。

## services：主程序提供给功能的运行期能力

| 字段 | 类型 | 说明 |
|---|---|---|
| `renderer` | WebGLRenderer | 取 `domElement`、尺寸、截图 |
| `getScene()` | `() => Scene` | 主场景。调用时再取，不要缓存；不要改成直接传 `scene` |
| `getSolidGroup()` | `() => Group` | 当前实体组，切换形体会变，别缓存 |
| `getActiveCamera()` | `() => Camera` | 二维/三维自动切换后的相机 |
| `getMmPerUnit()` | `() => number` | 当前比例（1 单位 = N 毫米） |
| `getCanvasRect()` | `() => DOMRect` | 画布视口矩形 |
| `pickAt(x, y)` | `(number, number) => Vector3 \| null` | 屏幕坐标 → 模型表面点 |

`pickAt` 是唯一推荐的拾取方式。功能模块不要自己 `new Raycaster()`——多一份
three 的解析路径容易被 esbuild 判成两个模块，包体直接涨。

## 状态

- 新功能的状态一律放 `appState`（`setState({...})`），不要往 `app.js` 顶层加 `let`。
- 老状态（`is2D` / `xrayOn` / `fixedMode` …）暂时还在 `app.js`，迁移是渐进的；
  但**新增**状态不许再加到那里。

## 工具与指针

`core/extend.js` 在画布上以**捕获阶段**挂了 pointerdown / move / up：

```
捕获阶段：工具（若激活且返回 true）→ stopImmediatePropagation
         ↓ 没被吃掉
原有的放置 / 涂色 / 变换 / OrbitControls
```

所以工具优先，但不会破坏旧交互。Esc 也在捕获阶段先判工具，再走原来的分级关闭。

## 快捷键

`DV_KEYMAP` 是一张 `{ order, key, when, run, prevent }` 表，功能注册时自动追加。
`order` 决定优先级：10 设计窗 → 20 Esc 分级 → 30 全局单键 → 35 功能单键 → 40 撤销重做。
命中即停，后面的不再执行。

## 约束（守住这几条，结构不会重新长成屎山）

1. `lib/*` 不碰 DOM，不读全局变量，要什么传什么。
2. `core/*` 不认识任何业务模块。
3. 功能之间不互相 import，要协作走事件总线（`onEvent` / `emitEvent`）。
4. 不要把 `THREE` 命名空间当值传进 `services` —— 会让 tree-shaking 失效，包体多背 300 KB。
5. 新增面板按钮走 `registerFeature`，不要直接改 `template.html`。

## 构建与验收

```powershell
cd build
npm run build          # → ../dist/DeskVersion.html
npm run serve          # http://127.0.0.1:8766/dist/DeskVersion.html
```

改完打开 `test/smoke.html` 跑一遍：22 项断言覆盖 6 视向 / 6 形体 / 二维 / 图纸 /
设计窗 / 测量 / 撤销 / 存档 / 异常捕获。全绿再部署（`build/deploy.ps1`）。
