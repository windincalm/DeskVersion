# CI

## 这个 workflow 做什么

`.github/workflows/ci.yml` 在 push 到 `main`、任何 pull request、以及手动 `workflow_dispatch` 时跑，两个 job 都在 `windows-latest` 上。

**job `build`（构建 · 产物断言）**

1. `actions/checkout`，`fetch-depth: 0`——`git describe --tags --always` 要能看到 tag。
2. `actions/setup-node` 装 Node 20，npm 缓存键是 `build/package-lock.json`。
3. `cd build && npm ci`，再 `npm run build`，产出 `dist/DeskVersion.html`。
4. 读版本：`build/package.json` 的 `version`（现在 `0.1.0`）当主版本，`git describe --tags --always`（现在 `v0.1.0`）做对照，两者对不上只发一条 `::warning::`。artifact 名形如 `DeskVersion-v0.1.0-187e2a7`，后缀是 commit 前 7 位。
5. 产物断言，任何一条不过就 `throw`，step 非零退出，job 红：
   - 文件存在，且体积 > 1,048,576 字节（现在构建出来 1.23 MB）；
   - 不含 `type="module"`、`importmap`、`fetch(`；
   - 含 `DeskVersion`；
   - 顺手打印体积、`<script` 个数。
6. `actions/upload-artifact` 上传 `dist/DeskVersion.html`，保留 7 天，找不到文件直接报错。

**job `smoke`（冒烟测试 · headless Chromium）**

`needs: build`。checkout 之后把上一步的 artifact 下载回 `dist/`，装 Playwright（`npm install playwright@1.65.2 --no-save --no-package-lock`，浏览器目录做缓存），跑 `node test/run-smoke.mjs`。失败时把截图当 artifact 传上来，保留 7 天。

workflow 只有 `contents: read` 权限，不发 Release、不打 tag、不 push。

## 冒烟为什么这么处理

选了 **a）Playwright**。

`test/smoke.html` 不是在测函数，是在测“页面真的长出来了没有”：它要 iframe 里的 6 个 canvas、真实 `getBoundingClientRect()`、`PointerEvent` 点在画布上量出距离、WebGL 渲染出来的图元、`localStorage` 自动保存。没有真实浏览器这些全是空的——jsdom 不给 WebGL，也不给布局，`测量出距离 — 53.0 mm` 这条永远出不来。所以 b）只跑构建等于把 22 项里最值钱的那半截扔了；c）自己连 CDP 又要处理协议握手、帧生命周期、崩溃重连，收益和 Playwright 一样，代码多三倍。Playwright 装一次 130 MB 左右，缓存命中后 smoke job 40 秒上下，这个代价换 22 条真浏览器断言，划算。

`test/run-smoke.mjs` 干四件事：

1. **起内置静态服务器**，根目录是仓库根，随机端口。必须这样：`smoke.html` 里 iframe 写的是绝对路径 `/dist/DeskVersion.html`，还要 `frame.contentDocument` 同源访问，`file://` 下两条都不成立。服务器顺手挡目录穿越，`/favicon.ico` 返回 204 免得日志里一堆 404。
2. **启动 Chromium**，参数 `--enable-unsafe-swiftshader --use-angle=swiftshader --use-gl=angle`。headless 没有 GPU，新版 Chrome 默认又不让 SwiftShader 顶 WebGL，不加这几个 flag 页面拿不到 WebGL context，`#wrap3d canvas` 加载不出来，冒烟直接卡在“20 秒内没等到画布”。
3. **等 `#sum`**：轮询到出现 `N / N 通过`（或 `应用未加载` / `失败`）才继续，最多 120 秒；然后同时要求 `#sum` 解析出的 `pass === total`、`total > 0`、`#log .row` 每一行都是 PASS。只看 `#sum` 会漏掉“DOM 里有 FAIL 行但脚本提前写了通过”的假绿；只看行数会漏掉页面根本没跑完。
4. **退出码**：全绿 exit 0，否则 exit 1 并把失败截图写到 `SMOKE_ARTIFACT_DIR`（本地默认落在系统临时目录，CI 指到 `test/artifacts`）。

本机验证命令（复用系统 Chrome，不下载浏览器）：`SMOKE_CHANNEL=chrome node test/run-smoke.mjs`。本机实测输出 `22 / 22 通过`，逐条 PASS，退出码 0；用故意失败的自测页跑，退出码 1 并出截图。

## 以后要加什么

- **tag 自动发 Release**：`push: tags: ['v*']` 加一个 job，`softprops/action-gh-release` 挂上 `DeskVersion.html` 和 launcher 的 zip；顺手把 `permissions` 提到 `contents: write`，只在那个 job 上提，其他 job 保持只读。
- **版本一致性改成硬失败**：现在 `git describe` 和 `package.json` 不一致只是 warning，发版前应该直接红，免得 artifact 名字和 tag 对不上。也可以在 release job 里用 tag 覆盖 `package.json` 的 version 再构建。
- **体积回归**：把上次的体积记进 artifact 或 cache，超过 5%（当前 1.23 MB 的 5% 约 63 KB）就报警。three 的内联包很容易悄悄涨。
- **冒烟加覆盖**：22 条断言没碰导入/导出、快捷键、窗口缩放。补到 `smoke.html` 里即可，`run-smoke.mjs` 不用改——它按 `#sum` 的 N/N 判定。
- **launcher 编译**：Windows runner 自带 .NET，`dotnet build launcher/*.csproj` 能进 CI，现在绕开是因为 WebView2 SDK 解压在本地，进 CI 要先还原 NuGet 包。
- **actions 钉 SHA**：第三方 action 现在用 `@v4`，要更严就钉到 commit SHA，配合 Dependabot 升级。
- **paths-ignore**：改 `docs/`、`README.md` 这类不动代码的提交可以跳过构建，省 runner 时间。
