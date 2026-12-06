# 正投影视图台 · 离线单文件本地化方案

> 审计对象：`C:\Users\Administrator\Downloads\正投影视图台_融合版.html`
> 源文件未做任何修改。SHA256 `72531A8465AD5076140B64248B1A8B7C626F79E07D1148408531F3C75BE05ADE`，202 897 B / 5 589 行，mtime `2026-11-11 12:54:47`。
> 本机：node v24.21.0（`D:\33910\node.exe`）、npm 11.19.0（`D:\33910\npm.cmd`）、Edge 158.0.4370.33、Chrome 158.0.8127.36。
> 目录约定：本文件为 `orthotable/patches/localize.md`；所有试验产物在 `orthotable/build/` 下；最终产物在 `orthotable/build/dist/`。
> 注意：`orthotable/out/` 有其它 agent 的并发产物（截图、图标、`正投影视图台.lnk`），本方案的产物不写那里，避免互相覆盖。

---

## 0. 交付物一览

| 文件 | 说明 |
| --- | --- |
| `build/build.mjs` | 一键构建流水线（抽 module → esbuild IIFE → 消毒 URL → 内联单文件） |
| `build/check-offline.mjs` | 离线体检脚本（PASS/FAIL 表，退出码 0/1） |
| `build/src/demo.js` | 最小 demo（WebGLRenderer + Box + OrbitControls + TransformControls） |
| `build/src/app-entry.js` | 从源 HTML 抽出的 module 正文（142.0 KiB，构建时自动生成） |
| `build/demo.js` / `build/app*.js` | 打包后的 IIFE 产物（raw 与消毒后各一份） |
| `build/test-inline.html` | 内联 demo 的单文件测试页（含自检回显 `#diag`） |
| `build/probe-file-module.html` | 反证页：file:// 下 `<script type="module">` + 本地 import 必失败 |
| `build/probe-file-apis.html` | 反证页：file:// 下动态 import / fetch / XHR / Worker 的报错原文 |
| `build/test-esm-inline.html` | 反证页：module 内联（无 import）在 file:// 下可运行 |
| `build/cdp-probe.mjs` | CDP 实测：file:// 下 `a[download]`（data:/blob:）、toDataURL、localStorage |
| `build/dist/正投影视图台_离线版[.mid|.min].html` | 交付单文件（三档压缩） |
| `build/dist/正投影视图台-交付/` | 开箱即用目录：HTML + `launcher.vbs` + `launcher.bat` + `orthotable.ico` + `.lnk` |
| `build/shell/` | 启动器、图标生成、快捷方式、打包脚本 |
| `build/shell/orthotable.ico` | 7 尺寸图标（16/24/32/48/64/128/256），11.5 KiB |

---

## 1. 技术结论：为什么 `file://` 下 module + import 一定会挂

### 1.1 机制

`file://` 文档的源是 **不透明源（opaque origin，`location.origin` 实测为 `file://`，派生检查里被当作 `null`）**。浏览器对“脚本模块”的加载走的是 **CORS 校验的 fetch**，而 `file://` 不能作为合法 CORS 源，于是：

- `<script type="module">` 里的 `import 'three'` → 解析 importmap → 去 `fetch` 本地/CDN 模块 → **被 CORS 拒绝**，整个模块脚本不执行；
- 经典脚本 `<script src="...">`、`<img>`、`<link rel=stylesheet>`、CSS `url()` **不走 CORS**，所以“本地两文件（html + 经典 js）”其实是能跑的；
- 现代 API（`fetch` / `XMLHttpRequest` / `Worker` / 动态 `import()`）全部走 CORS/同源检查，`file://` 一律被拒。

### 1.2 实测证据（Chrome 158，`file://` 真加载）

`build/probe-file-module.html`（importmap 指向本地 `./vendor/three.module.js`）：

```
protocol        = file:
origin          = file://
classicRan      = true
moduleRan       = false   <-- 模块脚本被拒绝执行
moduleTagError  = script element error event (module/import failed to load)
fetchOk         = undefined
fetchErr        = Failed to fetch
```

`build/probe-file-apis.html`（经典脚本里分别试四种加载方式）：

```json
{
  "protocol": "file:",
  "dynamicImport": "rejected: Failed to fetch dynamically imported module: file:///…/build/vendor/three.module.js",
  "fetchText": "rejected: Failed to fetch",
  "worker": "throw: SecurityError: Failed to construct 'Worker': Script at 'file:///…/noop-worker.js' cannot be accessed from origin 'null'.",
  "xhr": "throw: NetworkError: Failed to execute 'send' on 'XMLHttpRequest': Failed to load 'file:///…/three.module.js'."
}
```

结论一句话：**只要运行期还需要“去抓一个文件”，`file://` 就会拒绝；把依赖在构建期消化掉，运行期零抓取，才可行。**

### 1.3 对“唯一可靠解法”的纠正

你的判断（esbuild 打成经典 IIFE 内联）**方向正确，但“唯一”说重了**。实测：

`build/test-esm-inline.html` —— 把 esbuild 的 **ESM** 产物内联进 `<script type="module">`（不含任何 import），`file://` 下照样跑：

```json
{"ok":true,"frames":4,"errs":[],"protocol":"file:"}
```

也就是说：

- **挂掉的不是“module 类型”，而是“模块加载要 fetch 本地文件”**；
- 只要 bundle 后没有外部 import，`type="module"` 内联和经典 `<script>` 内联都能跑；
- 仍然推荐 IIFE + 经典 `<script>`，理由是：无模块作用域/顶层 await 的语义差异、兼容老内核与内嵌 WebView、CSP 更好写、某些企业策略会拦 `type=module`。

### 1.4 方案对比（都基于同一份源码）

| 方案 | file:// 可跑 | 单文件 | 改造量 | 结论 |
| --- | --- | --- | --- | --- |
| 原样：importmap + jsDelivr | 需联网 | 否 | 0 | ✗ 不满足“不联网” |
| importmap 改指 `./vendor/three.module.js` | **否**（模块被 CORS 拒，已实测） | 否 | 低 | ✗ |
| 本地两文件：`<script src="app.js">` 经典 | 是 | 否 | 中 | 备选（要发两个文件） |
| esbuild `--format=iife` + 经典 `<script>` 内联 | **是**（已实测） | 是 | 中 | ✅ **采用** |
| esbuild `--format=esm` + `type=module` 内联 | **是**（已实测） | 是 | 中 | 可行，等价 |
| 本地起 HTTP 服务（`--allow-file-access-from-files` 之类同理） | 是 | 否 | 低 | ✗ 不符合“双击即用”，且改启动参数不可交付 |
| Electron / Tauri 打包 | 是 | 是（安装包） | 高 | 只在要“真安装包”时选，见 §4b |

> 顺带否掉两个常见偏方：`--allow-file-access-from-files` 只影响 Chrome 自身策略且必须改启动参数，用户双击 HTML 时无效；把 three 源码手工拼进一个 `<script>` 也能跑，但等于手写 bundler，维护成本高于 esbuild。

---

## 2. 实做验证（命令可重复执行）

### 2.1 初始化与安装

```powershell
$b = 'C:\Users\Administrator\Documents\deepseek-harness\default-workspace\orthotable\build'
cd $b
'{ "name": "orthotable-offline-build", "private": true, "version": "1.0.0", "type": "module" }' |
  Set-Content -LiteralPath (Join-Path $b 'package.json') -Encoding utf8
& D:\33910\npm.cmd install three@0.160.0 esbuild@0.25.0 --no-audit --no-fund --loglevel=error
```

实测：`changed 3 packages in 12s`，`three 0.160.0`、`esbuild 0.25.0`。

### 2.2 最小 demo（`build/src/demo.js`）

要点：从 `'three'` 与 `'three/addons/...'` import，创建 `WebGLRenderer`、画 Box、挂 `OrbitControls`（顺带挂 `TransformControls`，证明两个 addon 都能被解析），并把运行时证据写进 `window.__DEMO`。

### 2.3 打包（IIFE）

```powershell
cd $b
& D:\33910\node.exe node_modules\esbuild\bin\esbuild src\demo.js `
  --bundle --format=iife --target=chrome100 --charset=utf8 --outfile=demo.iife.js
```

实测无 `import.meta` 报错、无 warning；产物 933.0 KiB（未消毒）→ 932.8 KiB（消毒后）。

> 注：PowerShell 里不要写 `--outfile=(Join-Path …)`，会被拆成两个参数而报 `Must use "outdir" when there are multiple input files`；用变量或 `Push-Location` + 相对路径。

### 2.4 内联成单文件并真跑

`build/build.mjs` 做三件事：删 importmap、把 bundle 整段塞进 `<script>`、断言里面没有 `</script` / `<!--` / `<script` 这类会破坏内联的标记。产物 `build/test-inline.html`（934.4 KiB）。

用 **本机 Chrome 以 file:// 直接加载**（等价双击）：

```powershell
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$u = 'file:///C:/Users/Administrator/Documents/deepseek-harness/default-workspace/orthotable/build/test-inline.html'
Start-Process $chrome -ArgumentList @('--headless=new','--enable-unsafe-swiftshader','--use-angle=swiftshader',
  "--user-data-dir=$env:TEMP\ot-c1",'--virtual-time-budget=6000','--dump-dom',$u) -Wait -RedirectStandardOutput $env:TEMP\dom.txt
```

`--dump-dom` 里 `#diag` 的实测值：

```json
{"ok":true,"frames":4,"three":"160","glVersion":"WebGL 2.0 (OpenGL ES 3.0 Chromium)",
 "orbit":true,"transform":true,"drawingBuffer":[982,604],"protocol":"file:","errors":[]}
```

### 2.5 真实应用（4420 行 module 正文）

`build.mjs` 用正则取出 `<script type="module">…</script>` 正文（142.0 KiB）→ esbuild 打包 → 消毒 → 内联，产出三档：

| 产物 | 大小 |
| --- | --- |
| `dist/正投影视图台_离线版.html`（可读） | 1 200.7 KiB |
| `dist/正投影视图台_离线版.mid.html`（去空白/语法压缩，保留标识符） | 886.2 KiB |
| `dist/正投影视图台_离线版.min.html`（全压缩） | 662.5 KiB |

file:// 真加载（Chrome 与 Edge 各跑一次，`build/probe-app.html` 是注入了只读诊断的副本）：

```json
Chrome: {"ok":true,"protocol":"file:","canvases":6,"canvasSize":[1244,652],
         "glVersion":"WebGL 2.0 (OpenGL ES 3.0 Chromium)","errs":[],"domNodes":301,"storageKeys":2}
Edge  : {"ok":true,"protocol":"file:","canvases":6,"canvasSize":[1236,655],
         "glVersion":"WebGL 2.0 (OpenGL ES 3.0 Chromium)","errs":[],"domNodes":301,"storageKeys":2}
```

截图核对：3D 视图、网格、坐标轴、右侧“工作台/视图/标注/图纸/工程”面板全部正常渲染（`build/shot-app-file.png`）。

### 2.6 “无 http(s) / 无 import”检查（两种粒度）

一行版（PowerShell 可直接粘，双层引号已验证；退出码 1 表示不合格）：

```powershell
node -e "const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');const u=[...new Set([...s.matchAll(/https?:\/\/[^\s<>)]+/g)].map(m=>m[0]))].filter(x=>!/\/\/www\.w3\.org\//.test(x));const imp=(s.match(/\bimport\s*\(/g)||[]).length;const mod=/type=.\/?module/.test(s);console.log(JSON.stringify({remoteUrls:u,importCalls:imp,hasTypeModule:mod}));process.exit(u.length||imp||mod?1:0)" "build\dist\正投影视图台_离线版.html"
```

实测输出：

```json
{"remoteUrls":[],"importCalls":0,"hasTypeModule":false}
```

> 为什么要洗 URL：three 源码里有几条注释/警告文案带链接（`www.blackpawn.com`、`discourse.threejs.org`）。它们从不加载，但会让“零 http(s)”的硬断言变红。`build.mjs` 的做法是**确定性剔除已知文档链接、遇到未知 URL 直接构建失败**，不做静默放过：
>
> ```
> sanitize[app]: 命名空间保留 2 种 (http://www.w3.org/1999/xhtml, http://www.w3.org/2000/svg)；
>                文档链接剔除 http://www.blackpawn.com/…×1, https://discourse.threejs.org/…×2
> ```
>
> `http://www.w3.org/…` 是 XML 命名空间常量（`createElementNS` 要用），不是请求，检查器按白名单放行并在报告里单列。

---

## 3. 体积与两种压缩参数

| 对象 | raw | gzip 9 |
| --- | --- | --- |
| `three.module.js`（0.160.0 原始 ESM） | 1 243.1 KiB | 250.9 KiB |
| demo bundle（可读） | 932.8 KiB | 164.5 KiB |
| `app.js`（可读 bundle） | 1 148.6 KiB | 211.6 KiB |
| `dist/…_离线版.html` | **1 200.7 KiB** | **222.7 KiB** |
| `dist/…_离线版.mid.html` | 886.2 KiB | 196.3 KiB |
| `dist/…_离线版.min.html` | 662.5 KiB | 174.1 KiB |

结论：整个应用 0.65–1.2 MiB，离 4 MiB 红线很远；体积主要就是 three 本体（约 1.2 MiB 源码）。

### 参数建议

**A. 保留可读性（推荐作为默认交付，排查问题用这版）**

```powershell
esbuild src/app-entry.js --bundle --format=iife --target=chrome100 --charset=utf8 `
  --legal-comments=inline --outfile=app.js
```

- 保留注释、保留原始标识符 → 报错栈、`console.warn` 都可读；
- `--charset=utf8` 让中文保持原样（esbuild 默认会把非 ASCII 转成 `\uXXXX`，体积反而略大且不可读）；
- 体积 1 148.6 KiB，gzip 后 211.6 KiB。

**B. minify（发布版）**

```powershell
esbuild src/app-entry.js --bundle --format=iife --target=chrome100 --charset=utf8 `
  --minify --legal-comments=none --outfile=app.min.js
```

- 610.3 KiB（-47%），gzip 174.1 KiB；
- 代价：变量名不可读、`Function.name`/构造函数名变化（本应用不依赖这些，实测运行正常）。

**C. 折中（`mid`，本次交付默认）**

```powershell
esbuild src/app-entry.js --bundle --format=iife --target=chrome100 --charset=utf8 `
  --minify-whitespace --minify-syntax --legal-comments=none --outfile=app.mid.js
```

- 834.0 KiB；去掉空白与死代码但**保留标识符**，体积接近 min 的一半收益、栈仍可读。

三档都由 `build/build.mjs` 一次产出，改一行参数即可复现。

---

## 4. Windows 软件外壳

### 4a. Edge `--app` 独立窗口（本方案默认）

**效果**：双击快捷方式 → 无地址栏、无标签栏的独立窗口，任务栏显示自定义图标；无黑窗；数据存在独立 profile 里。

#### 启动器（推荐 `.vbs`，零黑窗）

`build/shell/launcher.vbs`（已验证）：

```vbscript
Option Explicit
Dim fso, sh, here, q, htmlPath, exePath, profileDir, cmd

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")
q = Chr(34)
here = fso.GetParentFolderName(WScript.ScriptFullName)

htmlPath = fso.BuildPath(here, "正投影视图台_离线版.html")
If Not fso.FileExists(htmlPath) Then
  htmlPath = fso.BuildPath(fso.BuildPath(here, ".."), "out\正投影视图台_离线版.html")
End If
If Not fso.FileExists(htmlPath) Then
  htmlPath = fso.BuildPath(fso.BuildPath(fso.BuildPath(here, ".."), ".."), "out\正投影视图台_离线版.html")
End If
If Not fso.FileExists(htmlPath) Then
  MsgBox "找不到 正投影视图台_离线版.html", 16, "正投影视图台"
  WScript.Quit 1
End If

exePath = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(exePath) Then exePath = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe"
If Not fso.FileExists(exePath) Then exePath = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe"
If Not fso.FileExists(exePath) Then
  MsgBox "未找到 Microsoft Edge 或 Google Chrome。", 16, "正投影视图台"
  WScript.Quit 1
End If

' 独立 profile：与日常浏览器隔离，也给本应用一个固定的 localStorage 域
profileDir = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\OrthoTable\edge-profile"

cmd = q & exePath & q & " --app=" & q & htmlPath & q & _
      " --window-size=1440,900 --user-data-dir=" & q & profileDir & q

sh.Run cmd, 0, False   ' 0 = 隐藏窗口，False = 不等待
```

**编码（必须注意，实测踩过）**：`.vbs` 里含中文路径/文案时，存 **UTF-16 LE + BOM**（首字节 `FF FE`）或 ANSI/GBK；存成无 BOM 的 UTF-8 会乱码，甚至因字符串截断报“语句未结束”。

```powershell
[System.IO.File]::WriteAllText($p, $text, [System.Text.Encoding]::Unicode)  # UTF-16 LE + BOM
```

> 真文件 `build/shell/launcher.vbs` 与上文一致，多一级 `..\..\out\` 回退（用于在当前开发树里直接跑）。交付时把启动器与 HTML 放同一目录，第一级命中，不需要回退。

#### `.bat` 备选（会闪一下黑窗）

`build/shell/launcher.bat`：需存 **ANSI/GBK（cp936）**；若坚持 UTF-8，必须加 `chcp 65001 >nul` 且不能带 BOM。

```bat
@echo off
setlocal
set "HERE=%~dp0"
set "HTML=%HERE%正投影视图台_离线版.html"
if not exist "%HTML%" set "HTML=%HERE%..\..\out\正投影视图台_离线版.html"
set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
start "" "%BROWSER%" --app="%HTML%" --window-size=1440,900 --user-data-dir="%LOCALAPPDATA%\OrthoTable\edge-profile"
```

#### 图标 `.ico`

源图标是 HTML 里的内联 SVG（favicon）。做法：**在页面内用 canvas 光栅化**，避开 headless `--window-size` 视口不准的坑。

1. `build/shell/icon-raster.html`：把同一份 SVG 以 `data:image/svg+xml` 载入 `<img>`，`drawImage` 到各尺寸 canvas，输出 PNG dataURL；
2. headless 载入该页，`--dump-dom` 取回 base64 落盘（`icon-16/24/32/48/64/128/256.png`）；
3. `build/shell/make-ico.mjs` 合成为 ICO（Vista+ 支持 PNG 压缩条目，无需第三方库）：

```powershell
node build\shell\make-ico.mjs build\shell\orthotable.ico `
  build\shell\icon-16.png build\shell\icon-24.png build\shell\icon-32.png `
  build\shell\icon-48.png build\shell\icon-64.png build\shell\icon-128.png build\shell\icon-256.png
# -> 7 尺寸, 11.5 KiB
```

#### `.lnk` 快捷方式（PowerShell）

`build/shell/make-shortcut.ps1`（**必须存 UTF-8 带 BOM**，Windows PowerShell 5.1 无 BOM 时按 ANSI 读会把中文当乱码并报语法错）：

```powershell
$wsh = New-Object -ComObject WScript.Shell
$sc  = $wsh.CreateShortcut((Join-Path $OutDir '正投影视图台.lnk'))
$sc.TargetPath       = Join-Path $env:SystemRoot 'System32\wscript.exe'
$sc.Arguments        = '"' + (Resolve-Path $Vbs).Path + '"'   # 路径含空格/中文必须加引号
$sc.WorkingDirectory = Split-Path -Parent (Resolve-Path $Vbs).Path
$sc.IconLocation     = (Resolve-Path $Ico).Path + ',0'
$sc.WindowStyle      = 7      # 7 = 最小化，杜绝闪窗
$sc.Description      = '正投影视图台 · 机械制图视图工具（离线单文件）'
$sc.Save()
```

回读校验（实测）：

```
TargetPath   : C:\Windows\System32\wscript.exe
Arguments    : "…\build\dist\正投影视图台-交付\launcher.vbs"
IconLocation : …\orthotable.ico,0
WindowStyle  : 7
LNK 2371 B
```

#### 打包成一键交付目录

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File build\shell\package.ps1            # 默认 mid 版
powershell -NoProfile -ExecutionPolicy Bypass -File build\shell\package.ps1 -Variant min
```

产出 `build/dist/正投影视图台-交付/`：`正投影视图台_离线版.html`(886.2 KiB) + `launcher.vbs`(3.7) + `launcher.bat`(0.9) + `orthotable.ico`(11.5) + `正投影视图台.lnk`(2.4)。

**运行验证**（实测）：直接跑 `wscript launcher.vbs` → 出现 16 个 `msedge.exe` 进程，主进程命令行为

```
msedge.exe  --app="…\正投影视图台-交付\正投影视图台_离线版.html" --window-size=1440,900
            --user-data-dir="C:\Users\Administrator\AppData\Local\OrthoTable\edge-profile"
```

`.bat` 同样验证通过（9 个进程）。中文原始路径直接传给 `--app=` 即可，Edge/Chrome 都接受（实测 raw 与 percent-encoded 加载结果一致），无需手工百分号编码。

#### 什么时候不适合 `--app`

- 需要“开始菜单/卸载项/文件关联/自动更新” → 走 Electron；
- 目标机没有 Edge/Chrome（Win7 或精简系统）→ 走 Electron/Tauri；
- 企业策略禁用 `msedge.exe --app` → 走 Electron。

### 4b. Electron 路线（要“真安装包”时；此处只给步骤，不在本次安装）

```powershell
cd orthotable\build
npm init -y
npm i -D electron electron-builder
```

`main.js`（核心 5 行，注意用 `loadFile` 而不是 `loadURL`）：

```js
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
function create() {
  const win = new BrowserWindow({
    width: 1440, height: 900,
    backgroundColor: '#efeee7',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '正投影视图台_离线版.html'));
}
app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
```

`package.json` 片段：

```json
{
  "main": "main.js",
  "build": {
    "appId": "com.local.orthotable",
    "productName": "正投影视图台",
    "files": ["main.js", "正投影视图台_离线版.html"],
    "win": { "target": ["nsis", "portable"], "icon": "shell/orthotable.ico" },
    "nsis": { "oneClick": false, "allowToChangeInstallationDirectory": true }
  }
}
```

```powershell
npx electron-builder --win x64
```

**体积代价（务必先讲清）**：

| 形态 | 体积 | 说明 |
| --- | --- | --- |
| `node_modules/electron` 开发依赖 | ≈ 250–320 MiB | 只在构建机 |
| 打包后 `win-unpacked/` | ≈ 200–260 MiB | Chromium + Node 运行时 |
| NSIS 安装包（LZMA） | ≈ 70–95 MiB | 实际发给用户的大小 |
| Portable 单 exe | ≈ 75–100 MiB | 每次启动解压，首启慢 |
| 对比：本方案单 HTML | 0.65–1.2 MiB | 无安装、无运行时 |

若只是要“独立窗口 + 图标 + 双击”，Electron 的体积代价是 60–80 倍，不划算；要安装包/自动更新/离线到没有浏览器的机器时才值得。中间选项是 Tauri（成品 3–8 MiB，但依赖系统 WebView2 运行时，且要 Rust 工具链）。

---

## 5. `file://` 坑清单（标注实测 / 机制）

| # | 行为 | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | `localStorage` | **可用**，但**所有本地 HTML 共用同一个 `file://` 源**：A 文件写的键，B 文件能读到；重启浏览器仍在。多个本地应用会互相串键/互相覆盖 | 实测：`a.html` 写 `OT_LS=from-a` → 新进程加载 `b.html` 读到 `from-a` |
| 2 | 存储隔离方案 | 启动器带 `--user-data-dir=%LOCALAPPDATA%\OrthoTable\edge-profile`，把本应用与其它本地页面隔离；换机器/换目录不丢数据 | 实测：profile 内写入 `Local Storage/leveldb` |
| 3 | `canvas.toDataURL()` | **可用**，2D canvas 正常返回 `data:image/png;base64,…`（file:// 不会污染 canvas，因为没有跨源图片） | 实测（CDP） |
| 4 | `a[download]` + `data:` | **可用**，文件真实落盘 | 实测（CDP，下载目录得到 24 B 文本，内容正确） |
| 5 | `a[download]` + `blob:` | **可用**，blob URL 形如 `blob:null/…`（源为 null 也能下载） | 实测（23 B 文本落盘） |
| 6 | 导出截图的实际风险 | `exportPNG()` 用 `ctx.drawImage(renderer.domElement)`；主渲染器（源文件 L1260）**没开 `preserveDrawingBuffer`**，在 rAF 之外抓帧可能得到空白。与 file:// 无关，是既存缺陷 | 源码 L1260 / L4926；同文件 L1750、L5438 的渲染器是开着的 |
| 7 | WebGL | **正常**，WebGL 2.0 可用；`file://` 不限制 WebGL。无 GPU 环境会退到 SwiftShader，颜色/抗锯齿略有差异 | 实测（Chrome/Edge 均 WebGL 2.0） |
| 8 | 字体 | 只用系统字体（`PingFang SC` / `Microsoft YaHei` / `system-ui`），无 webfont 请求，无差异。若日后加 `@font-face`，单文件交付必须 base64 内联 | 源码 CSS；grep 无 `document.fonts`/字体 URL |
| 9 | 右键菜单 | 应用自己 `preventDefault` 接管 `contextmenu`（L2172、L3598），`file://` 下行为一致；`--app` 模式也没有浏览器右键菜单干扰 | 源码 + 实测 |
| 10 | 拖拽/选择文件导入 | `FileReader` 正常（L5304）；`<input type=file>` 正常。但 `File.path`（Electron 专有）不可用，Web 端本来也没有 | 机制 + 源码 |
| 11 | CSP | 文件本身没有 CSP；`<meta http-equiv="Content-Security-Policy">` 若要加，必须允许 `'unsafe-inline'`（脚本已内联、样式内联），否则直接白屏。`--app` 无法注入响应头 | 机制 |
| 12 | 跨源 | `fetch` / `XHR` / `Worker` / 动态 `import()` / 模块 `import` **全部被拒**（四条实测原文见 §1.2）。这就是不能“拆成多个本地文件”的根本原因 | 实测 |
| 13 | 中文路径 | Edge/Chrome 的 `--app=` 可直接吃未编码的中文路径（实测 raw 与 `%E6%AD%A3…` 结果一致）；但 `.bat`/`.vbs`/`.ps1` **文件本身**的编码必须对（GBK / UTF-16LE / UTF-8 BOM） | 实测（三种脚本都踩过） |
| 14 | 直接双击 HTML | 会交给系统默认浏览器；若默认是 IE 模式或旧内核 → 白屏（WebGL2/ES2020 不支持的组合）。用 `.lnk → wscript → --app` 锁定 Edge 可规避 | 机制 |
| 15 | 打印/另存 | `Ctrl+P` 打印、`Ctrl+S` 另存仍可用；`--app` 窗口没有地址栏但保留了刷新（`F5`/`Ctrl+R`） | 机制 |
| 16 | 下载位置 | 走浏览器默认下载目录，文件名由 `a.download` 决定（`投影视图_*.png`、`正投影视图台_项目_*.json`）；首次可能弹“是否允许下载多个文件” | 机制 + 源码 L4929/L5294 |
| 17 | 隐私/无痕 | 无痕窗口可能禁用或隔离 `localStorage`；源码里相关读写已 `try/catch`，不会崩（L1417、L1703、L5352） | 源码 |
| 18 | 多开 | 同一 `--user-data-dir` 下再启动只会复用同一浏览器进程；要真正多开需不同 profile 或加 `--new-window` | 机制 |
| 19 | 体积红线 | 单文件必须 < 4 MiB；当前 886 KiB，后续加贴图/字体仍要盯住 | `check-offline.mjs` 断言 |

---

## 6. 验证脚本 `build/check-offline.mjs`

```powershell
node build\check-offline.mjs "build\dist\正投影视图台_离线版.html" `
  "build\dist\正投影视图台_离线版.mid.html" "build\dist\正投影视图台_离线版.min.html"
```

断言（任一失败 → 退出码 1）：

| 编号 | 断言 | 说明 |
| --- | --- | --- |
| a | 无 `http://` / `https://` 资源引用 | HTML 注释里的说明文字豁免；JS/CSS/属性里一律不许；`www.w3.org` 命名空间白名单单列，不算违规 |
| b | 无 `type="module"` | 含 `type=module` / `type='module'` 各种写法 |
| c | 无 `import(` 与残留 `import`/`export` 语句 | 同时抓动态 import 和静态语句 |
| d | 体积 < 4 MiB | 4 × 1024 × 1024 字节 |
| e | 无外部子资源 | `src=` / `href=` 只能是 `data:` / `#` / `blob:` / `javascript:` / 空 |

附加：列出 `localStorage` / `toDataURL` / `.download` / `FileReader` 等 file:// 敏感 API 的用量，作为人工复核提示（不计失败）。

实测输出（三档全部 PASS）：

```
== …\build\dist\正投影视图台_离线版.html  (1200.7 KiB) ==
a) 无远程资源引用 http(s)://（注释豁免）    PASS    0 处
b) 无 type="module"                         PASS    0 处
c) 无 import( / import 语句残留             PASS    0 处
d) 体积 < 4 MiB                             PASS    1200.7 KiB / 4096.0 KiB
e) 无外部子资源（src/href 仅 data:/#/blob:）PASS    0 处
备注: 放行 3 处 XML 命名空间 URI（非网络请求）: http://www.w3.org/1999/xhtml, http://www.w3.org/2000/svg
提示: file:// 敏感 API 用量 -> localStorage × 12, toDataURL × 3, a.download × 2, FileReader × 1, createObjectURL × 1
结论: PASS (5/5 通过)
…
总计: PASS
```

反向验证（拿源文件跑，必须红）：源文件 5 项里挂 3 项——`a)` 2 处 jsDelivr URL、`b)` `<script type="module">`、`c)` 3 条 import 语句。说明检查器不是“永远 PASS”的摆设。

---

## 7. 一键复现全流程

```powershell
$root = 'C:\Users\Administrator\Documents\deepseek-harness\default-workspace\orthotable'
cd "$root\build"

# 1) 依赖（已装可跳过）
& D:\33910\npm.cmd install three@0.160.0 esbuild@0.25.0 --no-audit --no-fund

# 2) 构建：demo + 三档应用产物 -> build/dist/
& D:\33910\node.exe build.mjs

# 3) 体检
& D:\33910\node.exe check-offline.mjs `
  "dist\正投影视图台_离线版.html" "dist\正投影视图台_离线版.mid.html" "dist\正投影视图台_离线版.min.html"

# 4) 外壳（图标 -> 快捷方式 -> 交付目录）
& D:\33910\node.exe shell\make-ico.mjs shell\orthotable.ico `
  shell\icon-16.png shell\icon-24.png shell\icon-32.png shell\icon-48.png `
  shell\icon-64.png shell\icon-128.png shell\icon-256.png
powershell -NoProfile -ExecutionPolicy Bypass -File shell\package.ps1 -Variant mid
```

---

## 8. 已知限制 / 后续可做

1. **`build.mjs` 的 URL 消毒策略是白名单制**：已知文档链接剔除，未知 `http(s)` 直接构建失败。若将来 three 升级引入新的文档链接，构建会报错并列出 URL，按需在 `DROP_URL` 里加规则即可——这是有意为之，避免“悄悄带出外链”。
2. **`exportPNG` 的 `preserveDrawingBuffer` 隐患**（§5 #6）属于源文件逻辑问题，本次按要求未改源文件。修法二选一：主渲染器加 `preserveDrawingBuffer:true`，或导出前同步 `renderer.render(scene, camera)` 再 `drawImage`。
3. **`mid` 档作为交付默认**，若用户反馈栈难读，换 `readable` 档（`package.ps1 -Variant readable`），体积 +314 KiB。
4. **按目标机架构**：`--target=chrome100` 覆盖 Win10/11 自带 Edge；若要 Win7 + 旧 Chrome，降到 `--target=chrome87` 并自测（three 0.160 本身要求较新内核，实际下限接近 Chrome 90+）。
5. `launcher.vbs` 会在 Win7 上因找不到 Edge 而提示；那种机器走 Electron (§4b)。
