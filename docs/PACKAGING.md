# 发行包打包

两个 zip 由 `build/package-release.ps1` 现打，产物落在 `dist/release/`。

## 两个包分别给谁

| 包 | 给谁 | 里面装什么 | 到手怎么用 |
|---|---|---|---|
| `DeskVersion-v0.1.0-web.zip` | 只想看图、不想装任何东西的人；适合当附件发出去 | `DeskVersion.html`、`README.txt` | 解压，双击 html |
| `DeskVersion-v0.1.0-desktop.zip` | 要图标、要独立窗口、不希望在浏览器标签堆里找程序的人 | `DeskVersion.exe` + 3 个 WebView2 DLL + `DeskVersion.html` + `DeskVersion.ico` + `Edge备用.vbs` + `使用说明.txt` | 解压到任意目录，双击 exe |

体积（v0.1.0 实测）：web 包 246,513 字节（0.24 MB），desktop 包 507,850 字节（0.48 MB），里面那份 html 都是 1,288,276 字节。

桌面版是 WebView2 宿主：exe 必须和三个 DLL 待在同一个目录里，单独把 exe 拎出去跑不起来。这也是桌面包一次性给齐 8 个文件的原因。

## 怎么重新打

前置三件事，缺一件脚本就报错并退出：

1. `dist/DeskVersion.html` 是最新的 —— `cd build; npm run build`
2. `D:\080821\DeskVersion\` 里有 exe 和 3 个 DLL —— 没有就先跑 `build\deploy.ps1` 铺过去
3. 版本 tag 存在 —— `git tag` 里能看到 `v0.1.0`

命令：

```powershell
powershell -ExecutionPolicy Bypass -File .\build\package-release.ps1
```

Windows 默认执行策略不让跑未签名脚本，`-ExecutionPolicy Bypass` 得带上；或者先 `Set-ExecutionPolicy -Scope Process Bypass`，再 `.\build\package-release.ps1`。

可选参数：

| 参数 | 默认 | 用途 |
|---|---|---|
| `-Version` | 无（优先读 tag） | git 里没有 tag 时手工指定，写 `1.2.3` 或 `v1.2.3` 都行 |
| `-RepoRoot` | 脚本上级目录 | 仓库根 |
| `-DesktopSource` | `D:\080821\DeskVersion` | 桌面版 exe / DLL / ico / vbs / 使用说明 的来源 |
| `-OutputRoot` | `<RepoRoot>\dist\release` | 产物目录 |

跑完会打印每个 zip 的体积、SHA256、文件清单（含单文件大小）。zip 里带文件时间戳，重打一次 SHA256 就会变，发布时以当次输出为准。

## 失败就不出包，不留半成品

- 桌面源目录不存在 → 直接报错退出，不会生成一个只有 html 的"桌面包"
- 任何一个必需文件缺 → 把缺的名字和路径全列出来，退出码 1，`dist/release` 里什么都不写
- 版本号读不到 / 格式不像 `v1.2.3` → 报错退出，不回退到硬编码版本

判断顺序是先查完所有源文件，再建输出目录、再压。所以半成品包不会出现在 `dist/release` 里。

## 版本号从哪来

只有一个来源：`git describe --tags --abbrev=0`。脚本里没有版本常量，`v0.1.0` 这个字符串在脚本里一次都没写死（README 文案里用的是 `__VERSION__` 占位）。

优先级：

1. `git describe --tags --abbrev=0` 的 tag（`v0.1.0`）
2. 读不到才用 `-Version`（手工打包、临时试包）
3. 两个都没有 → 报错

发版本的顺序：

```powershell
git tag -a v0.1.1 -m "v0.1.1"
git push origin v0.1.1          # 发布的人做，打包脚本不碰
.\build\package-release.ps1
```

注意 `--abbrev=0` 拿的是当前提交可达的最近 tag，工作区有没有未提交改动它不管。所以先确认 tag 打在真要发的那个提交上，再打包。tag 打错了，包名跟着错。

## 为什么解压出来是平铺的

`Compress-Archive` 直接传目录，会把目录名当成顶层文件夹一起压进去。脚本的做法是：先把待打包的文件拷进 `%TEMP%\DeskVersion-release-*` 的临时目录，再用 `-Path "$stage\*"` 压那个目录下的内容，所以 zip 根就是文件本身。临时目录在 `finally` 里清掉。

打完脚本会自查：条目名里出现 `/` 或 `\` 就直接报错。这条检查别删，删了以后改布局很容易又压出套层目录的包。

## 以后加文件往哪加

- **web 包**：改脚本顶部 `$webLayout`，顺序就是 zip 里的顺序。`README.txt` 不在源目录里，是脚本里 `Get-WebReadmeText` 现生成的，改文案改那个函数；里面的 `__VERSION__` 占位符别换成写死的版本号。
- **desktop 包**：改 `$desktopLayout`，文件默认从 `$DesktopSource` 取；`DeskVersion.html` 是唯一的例外，固定取 `dist\` 的构建产物，不从 D 盘拿。
- **加第三个包**（比如 portable、msi）：在 `New-RenderItems` 里拼一组 items，在 `Invoke-PackageRelease` 里加一次 `New-ReleaseZip` 调用，命名沿用 `DeskVersion-vX.Y.Z-<类型>.zip`。
- 中间产物、一次性测试脚本别往这两张表里塞。zip 里只放用户真正要的东西。

## 打包之后不做什么

脚本只生成 zip：不 commit、不 push、不打 tag、不碰 GitHub Release，也不改 `dist/DeskVersion.html` 和 `src/`。上传和写 Release note 是发布环节的事。

`dist/release/` 已加进 `.gitignore`，包不进库。

## v0.1.0 实测校验

- `Expand-Archive` 解到临时目录：web 2 个文件、desktop 8 个文件，顶层子目录 0 个
- 资源管理器 zip 视图解压：8 个文件名字正确（`Edge备用.vbs`、`使用说明.txt` 没乱码），html 与 `dist\DeskVersion.html` 哈希一致
- zip 内部中文条目带 UTF-8 标志位（`0x0800`），7-Zip / 资源管理器 / .NET 都能正确读名
- 包里的 html 与 `dist\DeskVersion.html` 逐字节相同，`<title>` 是 `DeskVersion · 机械制图视图工具`
- 桌包里 exe / 3 个 DLL / ico / vbs / 使用说明 与 `D:\080821\DeskVersion\` 对应文件哈希一致
