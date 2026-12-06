# DeskVersion 一键构建 + 部署
# 用法：在 orthotable\build 下执行  powershell -ExecutionPolicy Bypass -File .\deploy.ps1
# 流程：构建单文件 → 铺 D 盘 → 编译 WebView2 宿主 → 放桌面快捷方式 → 刷新图标

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot          # orthotable
$dest = 'D:\080821'
$app  = Join-Path $dest 'DeskVersion'
$desk = [Environment]::GetFolderPath('Desktop')
$exe  = Join-Path $app 'DeskVersion.exe'
$csc  = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$wv2  = Join-Path $root 'launcher\webview2\build'

Write-Host '== 1/5 构建单文件 ==' -ForegroundColor Cyan
Push-Location $PSScriptRoot
node build2.mjs (Join-Path $root 'dist\DeskVersion.html')
Pop-Location

Write-Host '== 2/5 铺到 D 盘 ==' -ForegroundColor Cyan
New-Item -ItemType Directory -Force $app | Out-Null
Copy-Item (Join-Path $root 'dist\DeskVersion.html') (Join-Path $app 'DeskVersion.html') -Force
Copy-Item (Join-Path $root 'dist\DeskVersion.html') (Join-Path $dest 'DeskVersion.html') -Force
Copy-Item (Join-Path $root 'out\DeskVersion.ico') (Join-Path $app 'DeskVersion.ico') -Force

Write-Host '== 3/5 编译 WebView2 宿主 ==' -ForegroundColor Cyan
# 宿主依赖这三个文件，必须和 exe 同目录
Copy-Item (Join-Path $wv2 'Microsoft.Web.WebView2.Core.dll') $app -Force
Copy-Item (Join-Path $wv2 'Microsoft.Web.WebView2.WinForms.dll') $app -Force
Copy-Item (Join-Path $wv2 'WebView2Loader.dll') $app -Force

& $csc /nologo /target:winexe /platform:x64 /optimize+ /langversion:5 `
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  "/r:$app\Microsoft.Web.WebView2.Core.dll" "/r:$app\Microsoft.Web.WebView2.WinForms.dll" `
  "/win32icon:$root\out\DeskVersion.ico" "/out:$exe" "$root\launcher\DeskVersionHost.cs"
if (-not (Test-Path $exe)) { throw '宿主编译失败' }

Write-Host '== 4/5 桌面快捷方式 ==' -ForegroundColor Cyan
# 桌面只放快捷方式：exe 依赖同目录的 DLL，不能单独拷出去
$deskLnk = Join-Path $desk 'DeskVersion.lnk'
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($deskLnk)
$lnk.TargetPath = $exe
$lnk.WorkingDirectory = $app
$lnk.IconLocation = "$exe,0"
$lnk.Description = 'DeskVersion · 机械制图视图工具'
$lnk.Save()
Remove-Item (Join-Path $desk 'DeskVersion.exe') -Force -ErrorAction SilentlyContinue

Write-Host '== 5/5 刷新图标 ==' -ForegroundColor Cyan
if (Test-Path "$env:SystemRoot\System32\ie4uinit.exe") {
  Start-Process "$env:SystemRoot\System32\ie4uinit.exe" -ArgumentList '-show' -Wait -ErrorAction SilentlyContinue
}
Add-Type -Namespace Shell32 -Name Notify -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, IntPtr a, IntPtr b);' -ErrorAction SilentlyContinue
[Shell32.Notify]::SHChangeNotify(0x8000000, 0x1000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "`n完成：" -ForegroundColor Green
Get-ChildItem $app -File | Select-Object Name, @{n='KB'; e={[math]::Round($_.Length/1KB,1)}} | Format-Table -AutoSize
Write-Host "桌面快捷方式: $deskLnk"
