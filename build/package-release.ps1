#Requires -Version 5.1
<#
.SYNOPSIS
    DeskVersion 发行包打包脚本：web（单文件版）/ desktop（WebView2 宿主版）。

.DESCRIPTION
    产物写到 dist\release\：
      DeskVersion-vX.Y.Z-web.zip        只有 DeskVersion.html + README.txt
      DeskVersion-vX.Y.Z-desktop.zip    exe + 3 个 WebView2 DLL + html + ico + vbs 退路 + 使用说明

    版本号只从一处来：git describe --tags --abbrev=0。取不到才用 -Version 参数。
    两处都拿不到就报错退出，不猜、不落默认值。

    zip 由 Compress-Archive 现打：先把待打包文件平铺拷进临时目录，再压
    那个目录下的 *。所以解压出来是平铺文件，不会套一层目录。

    本脚本不做 git 提交、不建 tag、不碰 GitHub Release。

.PARAMETER Version
    显式版本号，git 里没有可用 tag 时用。写 1.2.3 或 v1.2.3 都行，脚本统一成 v 开头。

.PARAMETER RepoRoot
    仓库根目录，默认是脚本所在目录的上一级。

.PARAMETER DesktopSource
    桌面版 exe / DLL / ico / vbs / 使用说明 的来源目录，默认 D:\080821\DeskVersion。

.PARAMETER OutputRoot
    产物目录，默认 <RepoRoot>\dist\release。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build\package-release.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\build\package-release.ps1 -Version 1.2.3
#>
[CmdletBinding()]
param(
    [string] $Version,

    [string] $RepoRoot,

    [string] $DesktopSource = 'D:\080821\DeskVersion',

    [string] $OutputRoot
)

$ErrorActionPreference = 'Stop'

# $PSScriptRoot 在 param 默认值里取不到，只能进函数体再补
if (-not $RepoRoot) {
    $RepoRoot = Split-Path -Parent $PSScriptRoot
}
if (-not $RepoRoot) {
    throw '定位不到仓库根，请显式传 -RepoRoot。'
}

if (-not $OutputRoot) {
    $OutputRoot = Join-Path $RepoRoot 'dist\release'
}

# ---------------------------------------------------------------------------
# 包内容清单：以后加文件，只改这两张表
# ---------------------------------------------------------------------------

# web 包：单文件版，谁都能用
$webLayout = @(
    'DeskVersion.html',
    'README.txt'          # 脚本现生成，不是源目录里的文件
)

# desktop 包：整套宿主，解压就能跑
$desktopLayout = @(
    'DeskVersion.exe',
    'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll',
    'DeskVersion.html',
    'DeskVersion.ico',
    'Edge备用.vbs',
    '使用说明.txt'
)

# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------

function Write-Section {
    param([string] $Text)
    Write-Host ''
    Write-Host "== $Text ==" -ForegroundColor Cyan
}

function Format-KB {
    param([double] $Bytes)
    return ('{0:N1} KB' -f ($Bytes / 1KB))
}

function New-Utf8NoBom {
    return New-Object System.Text.UTF8Encoding($false)
}

function Get-ReleaseVersion {
    param(
        [string] $ExplicitVersion,
        [string] $Root
    )

    if ($ExplicitVersion) {
        $v = ConvertTo-TagVersion -Raw $ExplicitVersion -Origin '参数 -Version'
        return [pscustomobject]@{
            Version = $v
            Origin  = '参数 -Version'
        }
    }

    $git = Get-Command git -ErrorAction SilentlyContinue
    if (-not $git) {
        throw '找不到 git 命令，也没有传 -Version。版本号拒绝猜，先装 git 或者显式给 -Version。'
    }

    # 原生命令的 stderr 不要因为 $ErrorActionPreference='Stop' 直接炸掉
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $rawTag = $null
    $gitExit = 1
    try {
        $rawTag = & git -C $Root describe --tags --abbrev=0 2>$null
        $gitExit = $LASTEXITCODE
    }
    catch {
        $rawTag = $null
    }
    finally {
        $ErrorActionPreference = $prevEap
    }

    if ($gitExit -ne 0 -or -not $rawTag) {
        throw ("git describe --tags --abbrev=0 在 $Root 里读不到 tag。" +
               '先打 tag，或者显式传 -Version，例如 -Version 0.1.0。')
    }

    $tag = ($rawTag | Select-Object -First 1).ToString().Trim()
    $v = ConvertTo-TagVersion -Raw $tag -Origin 'git describe --tags --abbrev=0'
    return [pscustomobject]@{
        Version = $v
        Origin  = 'git describe --tags --abbrev=0'
    }
}

function ConvertTo-TagVersion {
    param(
        [string] $Raw,
        [string] $Origin
    )

    $v = $Raw.Trim()
    if (-not $v) {
        throw "版本号是空的（来源：$Origin）"
    }
    if ($v -notmatch '^v') {
        $v = 'v' + $v
    }
    if ($v -notmatch '^v\d+\.\d+\.\d+(-[0-9A-Za-z\.\-]+)?$') {
        throw "版本号格式不认识：'$v'（来源：$Origin）。期望形如 v1.2.3 或 v1.2.3-rc1。"
    }
    return $v
}

# ---------------------------------------------------------------------------
# 包内容组装 + 缺件预检
# ---------------------------------------------------------------------------

function New-RenderItems {
    param(
        [string] $RepoRoot,
        [string] $DesktopSource,
        [string] $Version
    )

    $htmlSource = Join-Path $RepoRoot 'dist\DeskVersion.html'
    $webReadme = Get-WebReadmeText $Version

    # 按 $webLayout 的顺序和名字来，别在这里另写一份清单
    $webItems = @()
    foreach ($name in $webLayout) {
        if ($name -eq 'README.txt') {
            $webItems += [pscustomobject]@{ Name = $name; Source = $null; Content = $webReadme }
        }
        else {
            $webItems += [pscustomobject]@{ Name = $name; Source = $htmlSource; Content = $null }
        }
    }

    $desktopItems = @()
    foreach ($name in $desktopLayout) {
        if ($name -eq 'DeskVersion.html') {
            $desktopItems += [pscustomobject]@{ Name = $name; Source = $htmlSource; Content = $null }
        }
        else {
            $desktopItems += [pscustomobject]@{ Name = $name; Source = (Join-Path $DesktopSource $name); Content = $null }
        }
    }

    return [pscustomobject]@{
        Web     = $webItems
        Desktop = $desktopItems
    }
}

function Assert-ItemsExist {
    param(
        [pscustomobject] $Items,
        [string] $Label
    )

    $missing = @()
    foreach ($item in $Items) {
        if ($null -ne $item.Content) { continue }
        if (-not (Test-Path -LiteralPath $item.Source -PathType Leaf)) {
            $missing += ('{0}  <-  {1}' -f $item.Name, $item.Source)
        }
    }

    if ($missing.Count -gt 0) {
        $lines = @("$Label 缺 $($missing.Count) 个必需文件，不出半成品包：")
        foreach ($m in $missing) {
            $lines += ('    ' + $m)
        }
        throw ($lines -join [Environment]::NewLine)
    }
}

# ---------------------------------------------------------------------------
# 打包
# ---------------------------------------------------------------------------

function New-ReleaseZip {
    param(
        [string] $ZipPath,
        [string] $StageDir,
        [pscustomobject[]] $Items
    )

    if (Test-Path -LiteralPath $StageDir) {
        Remove-Item -LiteralPath $StageDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path $StageDir -Force | Out-Null

    foreach ($item in $Items) {
        $target = Join-Path $StageDir $item.Name
        if ($null -ne $item.Content) {
            [System.IO.File]::WriteAllText($target, $item.Content, (New-Utf8NoBom))
        }
        else {
            Copy-Item -LiteralPath $item.Source -Destination $target -Force
        }
    }

    if (Test-Path -LiteralPath $ZipPath) {
        Remove-Item -LiteralPath $ZipPath -Force
    }

    # 传 stage\* 而不是 stage 本身：解压出来才是平铺的
    Compress-Archive -Path (Join-Path $StageDir '*') -DestinationPath $ZipPath -CompressionLevel Optimal

    if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
        throw "Compress-Archive 没产出文件：$ZipPath"
    }
}

function Get-ZipEntries {
    param([string] $ZipPath)

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    $rows = @()
    try {
        foreach ($entry in $archive.Entries) {
            $rows += [pscustomobject]@{
                Name = $entry.FullName
                Size = $entry.Length
            }
        }
    }
    finally {
        $archive.Dispose()
    }
    return @($rows | Sort-Object Name)
}

function Write-ZipSummary {
    param(
        [string] $ZipPath,
        [string] $Step,
        [pscustomobject[]] $Rows
    )

    $file = Get-Item -LiteralPath $ZipPath
    $hash = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash

    Write-Host ''
    Write-Host ("[{0}] {1}" -f $Step, $file.Name) -ForegroundColor Green
    Write-Host ("     体积    : {0:N2} MB ({1:N0} 字节)" -f ($file.Length / 1MB), $file.Length)
    Write-Host ("     SHA256  : {0}" -f $hash)
    Write-Host ("     文件数  : {0}（平铺在 zip 根，无顶层目录）" -f $Rows.Count)

    foreach ($row in $Rows) {
        Write-Host ("       - {0,-34} {1,10}" -f $row.Name, (Format-KB $row.Size))
    }
}

# ---------------------------------------------------------------------------
# web 包的 README.txt
# ---------------------------------------------------------------------------

function Get-WebReadmeText {
    param([string] $Version)

    $template = @'
DeskVersion __VERSION__ —— 机械制图视图工具（单文件版）
====================================================

【怎么用】
  1. 解压出 DeskVersion.html。就这一个文件，别拆、别改名——三维引擎、控件、
     样式、图标全内联在里面。
  2. 双击，用默认浏览器打开就能用。
  3. 双击没反应，或者打开是空白：右键 → 打开方式 → Chrome / Edge。

【运行环境】
  - Chrome 90+ 或 Edge 90+（Chromium 内核）。
  - IE、360 兼容模式这类老内核打不开，会白屏。
  - 不联网、不装东西、不起服务，断网也一样用。
  - 放本机盘，别放网络盘 / 同步盘，省得读写被锁。

【数据存在哪】
  - 工程存在浏览器本地（localStorage），关掉浏览器再开还在。
  - 换浏览器、清站点数据、开无痕窗口——数据不会跟过去。先「导出工程」再换环境。
  - 程序有自动保存和坏档保护，重要图纸还是用「导出工程」另存一份。

【快捷键】
  拖动 / 滚轮     旋转 / 缩放
  M               测量
  X               透视看内部
  D               虚线开关
  Y / I / U       调色 / 收起调色 / 退出调色
  Ctrl+Z / Ctrl+Y 撤销 / 重做
  Esc             依次关闭：工具 → 放点 → 图纸 → 调色 → 面板

【想要 exe 桌面版】
  下 DeskVersion-__VERSION__-desktop.zip：带图标、带 WebView2 宿主，
  不依赖浏览器窗口，D 盘解压即用。宿主起不来时用包里的 Edge备用.vbs。

版本：__VERSION__
'@

    return $template.Replace('__VERSION__', $Version)
}

# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------

function Invoke-PackageRelease {
    param(
        [string] $Version,
        [string] $RepoRoot,
        [string] $DesktopSource,
        [string] $OutputRoot
    )

    Write-Host ''
    Write-Host 'DeskVersion 发行包' -ForegroundColor White -BackgroundColor DarkBlue
    Write-Host ''

    if (-not (Test-Path -LiteralPath $RepoRoot -PathType Container)) {
        throw "仓库根不存在：$RepoRoot"
    }
    $RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).ProviderPath

    Write-Section '版本'
    $resolved = Get-ReleaseVersion -ExplicitVersion $Version -Root $RepoRoot
    $ver = $resolved.Version
    Write-Host ("   {0}   来源：{1}" -f $ver, $resolved.Origin)

    Write-Section '源文件检查'

    $htmlSource = Join-Path $RepoRoot 'dist\DeskVersion.html'
    if (-not (Test-Path -LiteralPath $htmlSource -PathType Leaf)) {
        throw "单文件应用不存在：$htmlSource。先跑 npm run build 生成 dist\DeskVersion.html。"
    }

    if (-not (Test-Path -LiteralPath $DesktopSource -PathType Container)) {
        throw ("桌面版源目录不存在：$DesktopSource" + [Environment]::NewLine +
               'exe 和 3 个 WebView2 DLL 只能从那里取，没有就是没有，不生成残缺包。' + [Environment]::NewLine +
               '先把宿主部署到该目录（build\deploy.ps1 会铺过去），或者用 -DesktopSource 指到别处。')
    }
    $DesktopSource = (Resolve-Path -LiteralPath $DesktopSource).ProviderPath

    $items = New-RenderItems -RepoRoot $RepoRoot -DesktopSource $DesktopSource -Version $ver
    Assert-ItemsExist -Items $items.Web -Label 'web 包'
    Assert-ItemsExist -Items $items.Desktop -Label 'desktop 包'
    Write-Host ("   web     : {0} 个文件 OK" -f $items.Web.Count)
    Write-Host ("   desktop : {0} 个文件 OK" -f $items.Desktop.Count)

    $deskHtml = Join-Path $DesktopSource 'DeskVersion.html'
    if (Test-Path -LiteralPath $deskHtml -PathType Leaf) {
        $a = (Get-FileHash -LiteralPath $htmlSource -Algorithm SHA256).Hash
        $b = (Get-FileHash -LiteralPath $deskHtml -Algorithm SHA256).Hash
        if ($a -ne $b) {
            Write-Host '   注意    : D 盘那份 html 和 dist 不一致；桌面包里装的是 dist 版本。' -ForegroundColor Yellow
        }
    }

    if (-not (Test-Path -LiteralPath $OutputRoot)) {
        New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
    }
    $OutputRoot = (Resolve-Path -LiteralPath $OutputRoot).ProviderPath
    Write-Host ("   输出目录: {0}" -f $OutputRoot)

    $webZipName = "DeskVersion-$ver-web.zip"
    $desktopZipName = "DeskVersion-$ver-desktop.zip"
    $webZipPath = Join-Path $OutputRoot $webZipName
    $desktopZipPath = Join-Path $OutputRoot $desktopZipName

    $workRoot = Join-Path $env:TEMP ('DeskVersion-release-' + [guid]::NewGuid().ToString('N').Substring(0, 8))

    try {
        Write-Section '打包'
        New-ReleaseZip -ZipPath $webZipPath -StageDir (Join-Path $workRoot 'web') -Items $items.Web
        New-ReleaseZip -ZipPath $desktopZipPath -StageDir (Join-Path $workRoot 'desktop') -Items $items.Desktop

        Write-Section '产物'
        $webRows = Get-ZipEntries -ZipPath $webZipPath
        $deskRows = Get-ZipEntries -ZipPath $desktopZipPath

        foreach ($rows in @($webRows, $deskRows)) {
            foreach ($row in $rows) {
                if ($row.Name -match '[\\/]') {
                    throw "zip 里出现了目录层级（$($row.Name)），解压不是平铺的，打包逻辑有问题。"
                }
            }
        }

        Write-ZipSummary -ZipPath $webZipPath -Step '1/2' -Rows $webRows
        Write-ZipSummary -ZipPath $desktopZipPath -Step '2/2' -Rows $deskRows

        Write-Section '完成'
        Write-Host '   两个 zip 都在上面列出的目录里，解压即用。' -ForegroundColor Green
        Write-Host '   上传 / 发 Release 是别的环节，本脚本不碰 git。'
    }
    finally {
        if (Test-Path -LiteralPath $workRoot) {
            Remove-Item -LiteralPath $workRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    return [pscustomobject]@{
        Version   = $ver
        WebZip    = $webZipPath
        DesktopZip = $desktopZipPath
    }
}

try {
    $result = Invoke-PackageRelease -Version $Version -RepoRoot $RepoRoot -DesktopSource $DesktopSource -OutputRoot $OutputRoot
    exit 0
}
catch {
    Write-Host ''
    Write-Host '[打包失败] ' -ForegroundColor Red -NoNewline
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
