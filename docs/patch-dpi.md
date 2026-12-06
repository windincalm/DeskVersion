# DeskVersion 换壳后变糊：DPI 根因与最小补丁

一句话结论：**宿主进程没有任何 DPI 感知声明，被 Windows 当成 96 DPI 的 UNAWARE 进程，整窗位图由 DWM 按 1.25 倍拉伸；WebView2 继承这个级别，按 RasterizationScale = 1.0 栅格化。于是文字和 1px 线先按 1 倍画、再被整体放大 1.25 倍。** 旧外壳是 msedge.exe（PER_MONITOR_V2），没有这层拉伸，所以清晰。

修法是两处宿主 C# 改动，不需要 manifest、不需要动 WebView2、不需要动 HTML：

| 编号 | 改哪 | 解决什么 |
|---|---|---|
| P1 | `Program.Main` 第一句 `SetProcessDpiAwarenessContext(-4)` | 糊。根因 |
| P2 | `DeskForm` 构造函数里的 `Width/Height/MinimumSize` 改成按工作区算 | 尺寸。1440x900 DIP 在本机比工作区高 24px，会被裁 |

> **版本对齐（重要，先读）**
> 任务描述给的是 103 行版本；磁盘上的 `launcher\DeskVersionHost.cs` 在本次会话期间被**并行改了两轮**：103 → 169 → 173 行，现在还在动。已经有人手工加过 DPI 声明、`AutoScaleMode.None`、`Width=1280/Height=820`、`OnShown` 里 `SetWindowPos(1600x1000)` 的硬编码，以及 `web.ZoomFactor = 1.18;`。
> 所以每个补丁给两套锚点：
> - **A 版** = 103 行原始版（任务描述里的那个状态）；
> - **B 版** = 当前磁盘版（169/173 行都在适用范围内）。
>
> 两套都在本机用 `deploy.ps1` 同款参数（`csc /langversion:5 /platform:x64`）编译验证过，**exit 0**；锚点唯一性逐个验证过（每处 `matches=1`）。
> 行号只是导航，**以锚点原文为准** —— 文件还在被改，行号会漂 1~4 行，锚点不会。改之前先确认自己手上是哪一版，别混用两套。
>
> B 版有三处必须删掉（不是"可选优化"，是错的方向）：`OnShown` 的 1600x1000 硬覆盖、`web.ZoomFactor = 1.18`、以及这两个东西连带引入的错觉"右侧面板被裁"。理由分别在第 3 节和第 4 节。

---

## 0. 根因链（每条都带证据）

**E1｜exe 里没有 DPI 声明。** `launcher\DeskVersion.exe` 内嵌 manifest 全文（csc 自动塞的默认那份，逐字节 dump）：

```xml
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" name="MyApplication.app"/>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v2">
    <security>
      <requestedPrivileges xmlns="urn:schemas-microsoft-com:asm.v3">
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
</assembly>
```

只有 asInvoker，没有 `<application><windowsSettings><dpiAware>`，也没有 `dpiAwareness`。

**E2｜运行时也没调 API。** 对 exe 做 ascii + utf16 双向字符串扫描：`SetProcessDpiAwarenessContext`、`SetProcessDPIAware`、`PerMonitorV2`、`DPI_AWARENESS_CONTEXT` 全部 **0 命中**。manifest 没写、代码没调 → 进程就是 UNAWARE。

> 注意口径：E1/E2 说的是**磁盘上那个 10:25 构建的 exe**，也就是用户现在双击的那个。源码已经被改了但还没重新编译（exe mtime 10:25 < 源码 mtime 11:0x）。重新 build 之后 E1/E2 自动失效，别忘了接着做第 5 节的验证。

**E3｜UNAWARE 长什么样，本机现测。** 同一台机器、同一组 API、只改感知级别：

```
unaware 进程：GetDpiForSystem=96   Screen.Bounds=1536x960   WorkingArea=1536x912
aware   进程：GetDpiForSystem=120  Screen.Bounds=1920x1200  WorkingArea=1920x1140
```

顺带一个反证：PowerShell 自己就是 unaware（`GetProcessDpiAwareness` 返回 0），explorer 返回 2。所以用普通 PowerShell 量出来的窗口坐标都是虚拟坐标 —— 这一点在第 5 节会咬人。

**E4｜位图确实被重采样过。** 同一根黄色坐标轴竖线，横截面（取 B 通道，同一份 HTML）：

```
WebView2 宿主  out\shot-host-window.png (1440x900)   132  111   82   83  123  132   ← 2px 平顶 + 不对称肩
旧 Edge 外壳   out\shot-DV-app.png      (1440x900)   129  113   64  113  129        ← 1px 核心 + 对称肩
旧 Edge 外壳   out\shot-app-window.png  (1554x960)   132  107   82  107  132        ← 1px 核心 + 对称肩
```

宿主那版把满强度值摊成**两个相邻像素**（82/83），左右肩还不相等（111 / 123）；两个旧外壳都是单像素核心、左右对称。Chromium 自己按 1.25 画的时候，抗锯齿覆盖率是算出来的，不会出现平顶 —— 平顶只能是"一个源像素被复制成两个"的产物。

**E5｜全局高频能量差 2.6 倍。** 同尺寸（1440x900）截图拉普拉斯方差：宿主 **118.5**，旧 Edge 外壳 **306.3**（另两张旧外壳截图 358.8 / 417.0）。同一块画布、同一套 UI，高频少一多半。

**E6｜旧外壳为什么清晰。** msedge.exe 的 manifest 里同样**没有** dpiAware（和我们的 exe 一样），但二进制里有 `SetProcessDpiAwarenessContext` 字符串 1 处命中 —— Chromium 是在 `main` 里用 API 设的 PMv2，不靠 manifest。这条顺手回答了"要不要 manifest"：不需要，照 Edge 的做法就行。

链条收口：

```
无声明(E1,E2) → 进程 UNAWARE → 系统给虚拟屏 1536x960(E3)
  → 窗口按 1 倍画进 1440 宽的表面；GetDpiForWindow=96 → WebView2 RasterizationScale=1.0
  → 字形按 96 DPI 栅格化、1px 线画成 1 像素
  → DWM 把整窗表面拉到 1800x1125 物理像素（×1.25，非整数倍）
  → 字形 hinting 失效、线变成 1.25px 灰过渡 = 用户看到的"拉伸后的模糊感"(E4,E5)
```

---

## 1. 口径校准：那条"1152x720"要修正

你的推导是 `1440 / 1.25 = 1152 DIP`。这个算式只在"窗口在物理屏上占 1440 像素"时成立，而 UNAWARE + DWM 位图拉伸下不是这样：

- 应用看到的坐标是**虚拟像素**（E3：Screen 报 1536x960，不是 1920x1200）。
- 代码写 1440 → 落屏 `1440 × 1.25 = 1800` 物理像素 → 折回 DIP 是 `1800 / 1.25 = 1440 DIP`。
- 内容侧：CSS 视口 = 表面像素 / RasterizationScale = `1440 / 1.0 = 1440 CSS px`，铺在 1440 DIP 上 → **CSS px 与 DIP 目前恰好 1:1。尺寸没错，错的是采样。**

也就是说：现在是"尺寸对、采样错"。这决定了一件重要的事 —— **P1 修完之后画面不该有任何位移和重排，只有锐度变化。** 如果修完发现布局动了、字号变了，说明动错了地方（八成是顺手改了 `ZoomFactor`，见第 4 节）。

想当场确认，用第 5 节判据 B：`innerWidth` 修前 1440、修后还是 1440，`devicePixelRatio` 从 1.0 变 1.25。数字对上，这条校准就成立。

那 P2 还要不要做？要，但理由不是"1152 太小"：

- 1440x900 **DIP** 在本机是 `1800x1125` 物理 + 标题栏约 39 = **1164 > 工作区 1140**，底边被裁 24px。现在没露馅，纯粹因为 unaware 把 1440 当成了屏幕像素 —— 巧合。
- 换到 150% 的笔记本（工作区可能只有 1280x720 DIP）直接超框。

---

## 2. [必修] P1 · 进程 DPI 感知：UNAWARE → PER_MONITOR_AWARE_V2

### 根因（带证据）

E1/E2 证明进程没有任何感知声明；E3 证明本机 aware/unaware 的差别就是 1536x960 与 1920x1200；E4/E5 证明落屏前被 1.25 倍重采样；E6 证明旧外壳走的也是同一条 API 路线。少了这一步，WebView2 侧怎么调都是白搭 —— 它在 96 DPI 的窗口里永远只会按 1.0 画。

### 补丁（A 版：103 行原始版）

第 1 步，`using` 区加一行。锚点（第 3–4 行，唯一）：

```csharp
using System.IO;
using System.Threading.Tasks;
```

```csharp
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
```

第 2 步，改 `Main`。锚点（第 14–21 行，唯一）：

```csharp
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new DeskForm());
    }
```

```csharp
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [STAThread]
    private static void Main()
    {
        EnablePerMonitorDpi();   // 必须是本进程的第一条语句：任何 HWND 出现前

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new DeskForm());
    }

    // DPI 感知是进程级属性，第一个窗口创建时就锁死；之后再设返回 FALSE(ERROR_ACCESS_DENIED)。
    private static void EnablePerMonitorDpi()
    {
        try
        {
            // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 == (HANDLE)-4
            if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
        }
        catch (EntryPointNotFoundException) { }   // Win7/8.1 没有这个导出
        catch (DllNotFoundException) { }
        catch (Exception) { }

        try { SetProcessDPIAware(); } catch { }   // Vista+ 的 system-aware 兜底
    }
```

全是 C# 5 语法（`/langversion:5` 下编译通过）：无插值字符串、无 `?.`、无表达式体方法。

### 补丁（B 版：当前磁盘版）—— 已经有等价实现了，只核对

当前文件第 42–62 行已经把 `SetProcessDpiAwarenessContext(new IntPtr(-4))` 放在 `Main` 第一段、失败回退 `SetProcessDPIAware`，而且也在 `Application.Run` 之前。**这一节不用改。**

核对三项即可：

1. 调用出现在 `Main` 里、`new DeskForm()` 之前 —— 是（第 49 行 vs 第 61 行）。
2. 失败/异常有回退 —— 是（`if (!…) { SetProcessDPIAware(); }` + `catch`）。
3. 没有别处再调一次 —— 调两次第二次必然返回 FALSE，容易误导排查。

### 为什么必须放在 `Application.Run` 之前

1. **感知级别是进程级、且在"第一次创建窗口"时锁定。** `Application.Run(new DeskForm())` 内部才 `CreateHandle` + `ShowWindow`。窗口出来之后再调，返回 FALSE、`GetLastError = 5`（拒绝访问），整个进程生命周期都改不了，只能重启进程重来。
2. **WinForms 在你窗体 HWND 创建的那一刻读 DPI**，去算非客户区（标题栏高度、边框、系统菜单）和字体。晚设 = 前半段按 96 算、后半段按 120 画，得到错位的标题栏和贴不准的客户区。
3. **WebView2 的 browser/renderer 进程继承宿主的感知级别**，而 `EnsureCoreWebView2Async` 在 `Load` 事件里（`Boot()`），排在 `Application.Run` 之后。所以只要 `Main` 第一句设好，WebView2 起来时继承到的就是 PMv2；反过来晚设就是错的。
4. `Application.EnableVisualStyles()` 不开窗口（走 activation context），放它后面也行；但 `Main` 第一句最稳、最好读，以后加 splash / 托盘图标也不会漏。**不要**挪进 `DeskForm` 构造函数：那里现在确实还没 HWND、能跑通，但只要哪天构造函数里碰一下 `Handle`、`CreateGraphics`，就永久锁死成 UNAWARE，且没有任何报错。

### 需不需要 app.manifest（`csc /win32manifest`）？—— **不需要，别加**

- API 调用和 manifest 是同一件事的两条路，效果等价：manifest 由加载器在进程启动时设，API 在 `Main` 里设，都发生在"第一个窗口"之前。
- 只有一种情况必须 manifest：进程还没进 `Main` 就要按 DPI 画东西（比如原生启动画面）。这里没有。
- 代价是实打实的：多一个文件、`deploy.ps1` 多一个参数、漏了会**静默**退回 UNAWARE（我们已经吃过一次这种静默），而 manifest 与 API 同时存在时 API 必然返回 FALSE，以后排查更绕。
- 最硬的反证：**Edge 自己就没在 manifest 里写 dpiAware**（E6），它靠 `SetProcessDpiAwarenessContext`。照抄这条路。

### 验证方法

见第 5 节判据 A。`awareness` 还是 0 的话，后面所有像素测试都没意义，先查第 6 节的两个坑。

---

## 3. [必修] P2 · 窗口尺寸：从硬编码改成工作区自适应（DIP 口径）

### 根因（带证据）

`Width = 1440; Height = 900;` 是"数字"，不是"单位"。同样几行，语义随感知级别漂移：

- UNAWARE：1440 是虚拟像素（≈1440 DIP，碰巧对），但整窗被拉 1.25 倍 → 糊（P1 治）。
- PMv2 修好后：1440 是 DIP → 物理 1800x1125 + 标题栏 39 = **1164 > 工作区 1140**（E3 实测），底边被裁 24px。
- 别的机器（150%、1366x768、带缩放的多屏）各错各的。

当前磁盘版更绕：构造函数写 `Width=1280; Height=820;`，然后在 `OnShown` 里 `BeginInvoke` 一个 `SetWindowPos(1600, 1000)` 把它们覆盖掉 —— 结果真正生效的是硬编码的 1600x1000 **物理像素**（=1280x800 DIP），构造函数那两行是死值；在 1366x768 的机器上 1600 > 1366，直接出框。而且 `BeginInvoke` 意味着窗口先按 1280x820 显示一帧再跳变，启动能看见闪一下。

### 补丁（A 版：103 行原始版）

先在 `DeskForm` 里加 DPI 换算工具。锚点（第 23–25 行，唯一）：

```csharp
internal sealed class DeskForm : Form
{
    private readonly WebView2 web = new WebView2();
```

```csharp
internal sealed class DeskForm : Form
{
    private readonly WebView2 web = new WebView2();

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();

    // 当前缩放比：125% → 1.25
    private static float DpiScale()
    {
        float dpi = 0f;
        try { dpi = GetDpiForSystem(); } catch { }        // Win10 1607+，PMv2 下返回真实值 120
        if (dpi < 96f)
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) { dpi = g.DpiX; }
        }
        if (dpi < 96f) dpi = 96f;                          // 兜底
        if (dpi > 480f) dpi = 480f;
        return dpi / 96f;
    }
```

再替换构造函数里的尺寸块。锚点（第 30–33 行，唯一）：

```csharp
        StartPosition = FormStartPosition.CenterScreen;
        Width = 1440;
        Height = 900;
        MinimumSize = new Size(900, 600);
```

```csharp
        StartPosition = FormStartPosition.CenterScreen;

        // 尺寸一律按 DIP 算，最后一步才乘 DPI 换成物理像素。
        // AutoScaleMode.None：不让 WinForms 再按字体缩一次，否则 1.25 会被乘两遍。
        AutoScaleMode = AutoScaleMode.None;

        float sc = DpiScale();
        Rectangle wa = Screen.FromPoint(Cursor.Position).WorkingArea;  // 物理像素（PMv2 下）
        int waW = (int)Math.Round(wa.Width / sc);                      // 换成 DIP
        int waH = (int)Math.Round(wa.Height / sc);

        int wDip = Math.Min(1440, (int)(waW * 0.94f));                 // 设计稿 1440x900 DIP，留边
        int hDip = Math.Min(900, (int)(waH * 0.92f));
        if (wDip < 1024) wDip = Math.Min(1024, waW);
        if (hDip < 640) hDip = Math.Min(640, waH);

        ClientSize = new Size((int)Math.Round(wDip * sc), (int)Math.Round(hDip * sc));
        MinimumSize = new Size(
            (int)Math.Round(Math.Min(960, wDip) * sc),
            (int)Math.Round(Math.Min(640, hDip) * sc));
```

### 补丁（B 版：当前磁盘版）

第 1 步，把 `Program.SystemScale()` 从"死代码"变成真能用的（它现在没人调，且只走 GDI）。锚点（第 33–40 行，唯一）：

```csharp
    // 进程已声明 DPI 感知，这里拿到的是真实系统 DPI（125% → 120）
    private static float SystemScale()
    {
        IntPtr dc = GetDC(IntPtr.Zero);
        int dpi = GetDeviceCaps(dc, 88);   // LOGPIXELSX
        ReleaseDC(IntPtr.Zero, dc);
        return dpi > 0 ? dpi / 96f : 1f;
    }
```

```csharp
    // 进程已声明 DPI 感知，这里拿到的是真实系统 DPI（125% → 120）
    internal static float SystemScale()
    {
        float dpi = 0f;
        try { dpi = GetDpiForSystem(); } catch { }     // Win10 1607+
        if (dpi < 96f)                                  // 老系统退 GDI
        {
            IntPtr dc = GetDC(IntPtr.Zero);
            dpi = GetDeviceCaps(dc, 88);                // LOGPIXELSX
            ReleaseDC(IntPtr.Zero, dc);
        }
        if (dpi < 96f) dpi = 96f;
        if (dpi > 480f) dpi = 480f;
        return dpi / 96f;
    }

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();
```

第 2 步，替换尺寸 + 删掉 `OnShown` 的硬覆盖。锚点（第 78–81 行，唯一）：

```csharp
        /* 固定尺寸，交给 WinForms 的 DPI 换算；自适应留到后续做 */
        Width = 1280;
        Height = 820;
        MinimumSize = new Size(900, 600);
```

```csharp
        // 尺寸按屏幕工作区算，单位 DIP，最后一步才乘 DPI 换成物理像素。
        float sc = Program.SystemScale();
        Rectangle wa = Screen.FromPoint(Cursor.Position).WorkingArea;  // 物理像素（PMv2 下）
        int waW = (int)Math.Round(wa.Width / sc);                      // 换成 DIP
        int waH = (int)Math.Round(wa.Height / sc);

        int wDip = Math.Min(1440, (int)(waW * 0.94f));                 // 设计稿 1440x900 DIP，留边
        int hDip = Math.Min(900, (int)(waH * 0.92f));
        if (wDip < 1024) wDip = Math.Min(1024, waW);
        if (hDip < 640) hDip = Math.Min(640, waH);

        ClientSize = new Size((int)Math.Round(wDip * sc), (int)Math.Round(hDip * sc));
        MinimumSize = new Size(
            (int)Math.Round(Math.Min(960, wDip) * sc),
            (int)Math.Round(Math.Min(640, hDip) * sc));
```

第 3 步，删掉 `OnShown` 那一段（含它专用的 `SetWindowPos` 声明和两个常量）。锚点（第 94–112 行，整段唯一）：

```csharp
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOZORDER = 0x0004;

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        /* 物理像素直接定，绕开 WinForms 的 DIP 换算 */
        BeginInvoke((Action)(() =>
        {
            try
            {
                SetWindowPos(Handle, IntPtr.Zero, 0, 0, 1600, 1000, SWP_NOMOVE | SWP_NOZORDER);
                CenterToScreen();
            }
            catch { }
        }));
    }
```

```csharp

```

（整段删掉，替换为空。构造函数里已有的 `AutoScaleMode = AutoScaleMode.None;` 保留不动 —— 那是 B 版唯一做对的一处，也是这套算法成立的前提。）

第 4 步，删掉 `ZoomFactor` 那段（理由见第 4 节；顺带把挤在一行的两条语句拆开）。锚点（`Boot()` 里，第 143–145 行，唯一）：

```csharp
            /* 实测：WebView2 的 CSS 视口比窗口物理宽度大约 1.18 倍，
               右侧面板会被裁。按比例反向缩放，让视口正好等于窗口宽度。 */
            web.ZoomFactor = 1.18;            web.CoreWebView2.Navigate(new Uri(html).AbsoluteUri);
```

```csharp
            web.CoreWebView2.Navigate(new Uri(html).AbsoluteUri);
```

### 三个要点

- 用 `ClientSize` 不用 `Size`：`Size` 含标题栏，会让 WebView2 的可视高度随 DPI 漂 39px。
- `AutoScaleMode.None` 是前提：WinForms 默认 `AutoScaleMode.Font`，120 DPI 下会自己再乘一次 1.25，窗口变 1.56 倍直接出屏。
- `Screen.FromPoint(Cursor.Position)` 与 `FormStartPosition.CenterScreen` 落在同一块屏（CenterScreen 也是按鼠标所在屏居中），多屏不会算错屏。

本机实算（sc=1.25，工作区 1920x1140 物理 = 1536x912 DIP）：

```
waW=1536 → 1536*0.94=1443 → min(1440,1443)=1440 DIP → 1800 物理
waH=912  → 912*0.92=839   → min(900,839)=839    DIP → 1049 物理
窗口整体 ≈ 1800 x (1049+39) = 1800x1088，落在 1920x1140 内，四周留白，标题栏不被任务栏压
```

### 验证方法

修前（B 版现状）`GetWindowRect` 是 1600x1000 物理固定值；修后应 ≈ `1800x1088`，且随屏幕/DPI 变化。最简单的自证：临时加一行 `MessageBox.Show(ClientSize.ToString());` 看 `1800x1049`，看完删掉。

---

## 4. WebView2 侧要不要额外设置？—— **不用，一行都别加**

默认行为已经是对的，前提只有一个：宿主进程不是 UNAWARE。

**`CoreWebView2Controller.RasterizationScale`**：默认跟随窗口所在显示器的 DPI 缩放（本机 1.25），WebView 用它把 CSS px 换算成物理 px。配套的 `ShouldDetectMonitorScaleChanges` 默认 `true`，会跟着显示器变化自动更新并抛 `RasterizationScaleChanged`（1.0.2903.40 的 `Microsoft.Web.WebView2.Core.xml` L1889–1894 原文如此）。"窗口拖到另一块 150% 的屏"这件事它自己处理，不用写代码。

**`BoundsMode`**：默认 `UseRawPixels` —— `Bounds` 是物理像素，物理尺寸不乘 RasterizationScale（同上 XML L6206–6208）。WinForms 控件 `Dock = Fill` 时自己按控件客户区的物理像素设 Bounds，正好是这个模式。

**`ZoomFactor`**：默认 1.0，保持别动。

两条不能踩的线：

1. **不要拿 `ZoomFactor` / `CoreWebView2.ZoomFactor` 补偿"模糊"或"裁切"。** 那是把 CSS 视口改成 1152（或 1440/1.18），布局、命中测试、canvas/WebGL 尺寸全变，而且字还是画在 1.25 倍位图上 —— 治不了糊，只换了个病。**当前 `DeskVersionHost.cs` 第 143–145 行已经踩进去了**（`web.ZoomFactor = 1.18;` + 一句"CSS 视口比窗口物理宽度大约 1.18 倍"的注释），那段要整段删掉。它想修的"右侧面板被裁"是 UNAWARE + `OnShown` 硬设 1600x1000 共同造成的，P1 + P2 落地后自然消失 —— 用缩放去补，等于把布局 bug 变成缩放 bug，还把判据 B 的 `innerWidth` 一起带偏。
2. **这一层也没有 `Controller` 给你改。** 核对 1.0.2903.40 的 `Microsoft.Web.WebView2.WinForms.xml`：`WebView2` 只公开 `CreationProperties / CreateParams / IsInitialized / CoreWebView2 / ZoomFactor / AllowExternalDrop / Source / CanGoBack / CanGoForward / DefaultBackgroundColor`，**没有 Controller**，`RasterizationScale` 摸不到。这不是缺陷，是设计意图：宿主把进程感知设对，缩放由它自己算。

`DefaultBackgroundColor`、`AreDefaultContextMenusEnabled` 这些和 DPI 无关，别顺手动。

---

## 5. 怎么证明"从糊变清"（可验证，别靠眼看）

三条判据，从硬到软。**判据 A 不过，后面都不用测。**

### 判据 A（运行时，最硬）：感知级别 + 窗口 DPI

另开一个 PowerShell（10 行，本机已验证可用）：

```powershell
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class Q {
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a, bool i, int pid);
  [DllImport("shcore.dll")] public static extern int GetProcessDpiAwareness(IntPtr h, out int v);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  public static string Probe(int pid) {
    IntPtr ph = OpenProcess(0x1000, false, pid);
    int v = -1;
    if (ph != IntPtr.Zero) { GetProcessDpiAwareness(ph, out v); CloseHandle(ph); }
    return "pid=" + pid + " awareness=" + v + " hwndDpi=" + GetDpiForWindow(FindWindow(null, "DeskVersion"));
  }
}
'@
[Q]::Probe((Get-Process DeskVersion).Id)
```

| | 修前 | 修后 |
|---|---|---|
| `awareness` | `0`（UNAWARE） | `2`（PER_MONITOR） |
| `hwndDpi` | `96` | `120` |

### 判据 B（应用内自证，2 行，用完删）：`innerWidth` / `devicePixelRatio`

在 `Boot()` 里 `Navigate` 之前临时插：

```csharp
CoreWebView2NavigationCompleted += async (s2, e2) =>
    MessageBox.Show(await web.CoreWebView2.ExecuteScriptAsync(
        "innerWidth + 'x' + innerHeight + ' dpr=' + devicePixelRatio"));
```

| | 修前 | 修后 |
|---|---|---|
| `dpr` | `1` | `1.25` |
| `innerWidth` | 1440 左右 | 1440 左右（**不该变**） |

`dpr` 从 1 变 1.25 = WebView2 终于按真实缩放栅格化；`innerWidth` 不变 = 布局没挪（第 1 节校准成立）。如果 `innerWidth` 掉到 1152，说明顺手用了 `ZoomFactor`，撤掉。

### 判据 C（像素，给人看的证据）

**第一步，把窗口钉死。** P2 会改变尺寸，A/B 两张图的坐标系必须一致，否则量出来的是错位、不是清晰度。用带 DPI 感知的 PowerShell（本机已验证可编译运行）：

```powershell
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class Cap {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int L, T, R, B; }
  public static string Pin(IntPtr h, int x, int y, int w, int hh) {
    if (h == IntPtr.Zero) return "NO_WINDOW";
    SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0004);      // SWP_NOZORDER
    System.Threading.Thread.Sleep(350);
    RECT r; GetWindowRect(h, out r);
    return (r.R - r.L) + "x" + (r.B - r.T) + " at " + r.L + "," + r.T;
  }
}
'@
[void][Cap]::SetProcessDpiAwarenessContext([IntPtr](-4))          # ← 关键：截图进程自己必须先感知
[Cap]::Pin([Cap]::FindWindow($null, 'DeskVersion'), 40, 40, 1200, 800)
```

钉到 `40,40`、`1200x800`（**物理像素**），两次截图的测量坐标才可比。

然后截图（PNG，**禁止 JPEG**，块效应会把指标毁掉）：

```powershell
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 1200, 800
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(40, 40, 0, 0, $bmp.Size)
$bmp.Save("$env:TEMP\shot-after.png", [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
```

**第二步，量两个数**（`measure.py`，numpy + Pillow，本机跑通）：

```python
import numpy as np
from PIL import Image
from numpy.lib.stride_tricks import sliding_window_view

LAP = np.array([[0, 1, 0], [1, -4, 1], [0, 1, 0]], float)

def gray(png):
    a = np.asarray(Image.open(png).convert('RGB')).astype(float)
    return 0.299*a[..., 0] + 0.587*a[..., 1] + 0.114*a[..., 2]

def crop(png, box):                         # box 用比例 (x0,y0,x1,y1)，0..1
    g = gray(png); h, w = g.shape
    x0, y0, x1, y1 = box
    return g[int(h*y0):int(h*y1), int(w*x0):int(w*x1)]

def lap_var(png, box=(0.03, 0.12, 0.80, 0.92)):   # 去掉标题栏和右侧 20%
    g = crop(png, box)
    return float((sliding_window_view(g, (3, 3)) * LAP).sum(axis=(2, 3)).var())

def line_width(png, y, x0, x1):             # 横穿一根 1px 竖线的横截面
    a = np.asarray(Image.open(png).convert('RGB')).astype(int)
    b = a[y, x0:x1, 2]                      # 黄线的判别通道是 B（蓝色被压下去）
    bg = int(np.median(b))
    dev = np.abs(b - bg)
    return int((dev > 12).sum()), int((dev >= 0.9 * dev.max()).sum())   # (ink, core)

# (文件, y, x0, x1)：x 范围要贴着你那根线，开太宽会被背景稀释
SHOTS = [('before.png', 420, 612, 632), ('after.png', 420, 898, 912)]

for p, y, x0, x1 in SHOTS:
    print(p, 'lapVar=%.1f' % lap_var(p), 'ink/core=%s' % (line_width(p, y, x0, x1),))
```

`line_width` 的 `y/x0/x1` 要换成**你自己那张图里那根线的实际位置**：先在修前图上找到它（比如那个黄色轴线，`y=420` 附近扫一行，看哪个 x 的 B 通道被压得最狠），记下坐标。上面这组坐标是仓库里那两张历史截图的（1440x900 整窗，线落在 x≈619 和 x≈903），换自己的图就换坐标。

正经做 A/B 的时候窗口钉在 1200x800、同一模型、同一相机，线一定落在同一个像素上，两张图用同一组 `y/x0/x1` 就行。

判据（阈值来自本仓库截图的实测基线，不是拍的）：

| 指标 | 修前 | 修后及格线 | 依据 |
|---|---|---|---|
| 拉普拉斯方差（同一比例 box） | 118.5 | **≥ 213（1.8×）**，期望 ~300 | 同尺寸旧外壳实测 306.3 / 358.8 / 417.0 |
| 1px 线 `core`（≥90% 峰值强度的像素数） | 2（82、83 两个像素平顶） | **1** | 两张旧外壳截图实测都是 1（64 / 82 单像素） |
| 1px 线 `ink`（偏离背景 >12 的像素数） | 3 | 3 左右，**只作诊断** | 两版都是 3；突然变大说明抓到了动画帧，重截 |

`core` 是最硬的那一条：**1 个源像素被摊成 2 个**就是重采样留下的指纹，跟渲染质量无关，肉眼看不出来、算法一测就露。`lapVar` 会受内容影响（换模型、换视角都会变），必须同一视图、同一相机角度、同一窗口位置再比，否则这个数没意义。

表里的绝对值取自 1440x900 整窗截图（box 就是上面那个比例）。把窗口钉到 1200x800 之后绝对值会变，但这三个关系不变：`core` 2 → 1、`ink` 4 → 2~3、`lapVar` 翻倍。**先量自己的修前图当基准**，别硬套我的绝对值。

**判据 C 的注意事项（很容易白干）**：截图脚本自己必须是 DPI 感知的（`SetProcessDpiAwarenessContext` 那一行）。不感知的 PowerShell 里，`GetWindowRect` 返回虚拟坐标（1440 而不是 1800），`CopyFromScreen` 抓的是错位的一块 —— 你会得到一张"修完还是糊"的图，然后怀疑补丁没生效。第 0 节 E3 里 PowerShell `awareness=0` 就是这个坑的现场证明。

---

## 6. 已知陷阱（按踩坑概率排序）

1. **改完没重新编译 / 没重启 exe。** 感知级别在进程启动时定死；源码改了不 build，用户跑的还是 10:25 那个 exe。
2. **exe 的兼容性覆盖。** 右键 exe → 属性 → 兼容性 → "替代高 DPI 缩放行为"被打勾时，系统会盖掉 manifest 和 API，进程照样 UNAWARE。查 `HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers` 里有没有 `DeskVersion.exe` 的项，有就删。
3. **用不感知的截图工具对比。** 见判据 C 注意事项。
4. **顺手加了 `ZoomFactor`。** 见第 4 节。
5. **`AutoScaleMode` 忘了设 None。** 表现是窗口变 1.56 倍大、标题栏跑出屏幕 —— 不是"没修好"，是修过头。
6. **manifest 和 API 同时上。** API 返回 FALSE 且不报错，看起来"没反应"。二选一，选 API。
7. **B 版残留的两处硬覆盖**：`OnShown` 里的 `SetWindowPos(1600, 1000)` 和 `Boot()` 里的 `web.ZoomFactor = 1.18;`。前者让构造函数的尺寸失效、并在启动时闪一帧；后者把 CSS px 与 DIP 的 1:1 关系改掉，判据 B 的 `innerWidth` 会直接偏离 1440。两处都按第 3 节 B 版第 3、4 步删掉。

## 7. 明确不动的部分

- 不改 `build\deploy.ps1` 的 csc 命令行：不加 `/win32manifest`，`/langversion:5` 保持不变（两套补丁都是 C# 5 语法，实测编译通过）。
- 不加 NuGet 包，不加新 DLL 引用（P2 只用到 user32 一个导出）。
- 不碰 `DeskVersion.html`、`src\`、`build\`、`tools\`。
- 不处理多显示器 DPI 切换（`WM_DPICHANGED` 重排）：单屏 125% 场景不需要；`AutoScaleMode.None` 下窗口拖到别的屏会保持物理尺寸，WebView2 自己会更新 RasterizationScale，够用。以后真要多屏再加，别现在加。

## 附录：本次测量原始数据

拉普拉斯方差（全部 1440x900，取中部内容区，去掉标题栏和右边 20%）：

```
out\shot-host-window.png    118.50     ← WebView2 宿主（糊）
out\shot-DV-app.png         306.30     ← 旧 Edge --app 外壳（清）
out\shot-exe-app.png        358.82     ← 旧外壳
out\shot-final-app.png      416.99     ← 旧外壳
```

黄色轴线横截面（B 通道，第 420 行）：

```
out\shot-host-window.png   x=612..632 (1440x900) : 132 132 111  82  83 123 132 …
out\shot-DV-app.png        x=898..912 (1440x900) : 129 129 113  64 113 129 129 …
out\shot-app-window.png    x=971..978 (1554x960) : 132 132 107  82 107 132 132 …
```

本机 DPI 环境（两个不同感知级别的进程实测）：

```
unaware:  GetDpiForSystem=96   AllScreens.Bounds=1536x960   WorkingArea=1536x912
aware  :  GetDpiForSystem=120  AllScreens.Bounds=1920x1200  WorkingArea=1920x1140
```

补丁可编译性（临时目录，未写入仓库）：

```
103 行原始版 + P1A + P2A  → csc /langversion:5 /platform:x64 → exit 0
当前磁盘版 + P2B(4 处)    → csc /langversion:5 /platform:x64 → exit 0
四个 A 锚点 + 四个 B 锚点 → 逐一 matches=1（唯一）

验证方式：从本文档里直接抽出 csharp 代码块，按「锚点/替换」成对套回源文件再编译 ——
不是手抄，是本文档本身跑通了两遍（103 行版 4 对、当前磁盘版 4 对）。
```
