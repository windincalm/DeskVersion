using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

// DeskVersion 宿主：WinForms 窗体 + WebView2 渲染单文件 HTML。
// 和之前的 Edge --app 外壳相比，这个进程就是 DeskVersion.exe 本身，
// 所以任务栏图标、Alt+Tab、固定到任务栏，全都走我们自己的图标，不会跟浏览器混在一起。
//
// 清晰度关键：进程必须先声明 Per-Monitor V2 DPI 感知，否则 Windows 会把整窗位图
// 拉伸到 125%/150%，WebView2 渲染得再准也会被二次插值糊掉。
internal static class Program
{
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [STAThread]
    private static void Main()
    {
        // -4 = DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
        // 必须在创建任何窗口之前调用，且只能生效一次
        try
        {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
            {
                SetProcessDPIAware();          // Win7/8.1 回退
            }
        }
        catch
        {
            try { SetProcessDPIAware(); } catch { }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new DeskForm());
    }
}

internal sealed class DeskForm : Form
{
    // 首选 CSS 视口。dock 宽 452，窄屏断点是 899；1440 宽足够并排，960 是最小仍保持右侧栏。
    // 这两个数是布局，真正的窗口像素在 PreferredClient 里乘显示器 DPI。
    private const int PrefCssW = 1440;
    private const int PrefCssH = 900;
    private const int MinCssW = 960;
    private const int MinCssH = 640;

    private CoreWebView2Controller _controller;
    private bool _applyingSize;
    private bool _syncing;

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint flags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr monitor, int dpiType, out uint dpiX, out uint dpiY);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);

    [DllImport("gdi32.dll")]
    private static extern int GetDeviceCaps(IntPtr hdc, int index);

    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr hwnd, out RECT rect);

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public DeskForm()
    {
        Text = "DeskVersion";
        StartPosition = FormStartPosition.CenterScreen;

        /* WinForms 默认按字体 DPI 再缩一次窗口。WebView2 自己按 RasterizationScale
           栅格化，这里关掉自动缩放，下面的客户区就是物理像素。 */
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Color.FromArgb(0xF0, 0xF0, 0xEA);
        DoubleBuffered = true;

        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        Load += async (s, e) => await Boot();
        ApplyWorkAreaSize();
    }

    /* 显示之后外框才一定算进 Width。再量一次，标题栏高出工作区就收回客户区。
       这里改的是 ClientSize，不是 SetWindowPos。 */
    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        ApplyWorkAreaSize();
        SyncControllerBounds(false);
    }

    /* 客户区 = 首选 CSS 视口 × 这块屏的 DPI，再卡进工作区。
       不写死 1840×1120：那是某台 125% 机器上凑出来的物理像素，换缩放就出屏或把 dock 裁掉。 */
    private void ApplyWorkAreaSize()
    {
        if (_applyingSize) return;
        _applyingSize = true;
        try
        {
            double scale = MonitorScale();
            /* 还没显示时窗口落在主屏，CenterScreen 却按光标所在屏居中，所以这时跟光标。
               显示之后窗口已经在目标屏上，改跟窗口自己的屏。 */
            Rectangle wa = Visible
                ? Screen.FromHandle(Handle).WorkingArea
                : Screen.FromPoint(Cursor.Position).WorkingArea;

            int extraW = 0;
            int extraH = 0;
            if (IsHandleCreated)
            {
                extraW = Width - ClientSize.Width;
                extraH = Height - ClientSize.Height;
            }
            if (extraW < 0) extraW = 0;
            if (extraH < 0) extraH = 0;
            /* 句柄还没把标题栏算进去时，先按 32 DIP 留一截，避免底边压进任务栏。 */
            int minChromeH = (int)Math.Round(32.0 * scale);
            if (extraH < minChromeH) extraH = minChromeH;

            Size client = PreferredClient(scale, wa.Width, wa.Height, extraW, extraH);
            ClientSize = client;

            if (!IsHandleCreated) return;

            int frameW = Width - ClientSize.Width;
            int frameH = Height - ClientSize.Height;
            if (frameW < 0) frameW = 0;
            if (frameH < 0) frameH = 0;
            int fitW = wa.Width - frameW;
            int fitH = wa.Height - frameH;
            if (fitW < 1) fitW = 1;
            if (fitH < 1) fitH = 1;
            if (ClientSize.Width > fitW || ClientSize.Height > fitH)
            {
                int cw = ClientSize.Width;
                int ch = ClientSize.Height;
                if (cw > fitW) cw = fitW;
                if (ch > fitH) ch = fitH;
                ClientSize = new Size(cw, ch);
            }

            frameW = Width - ClientSize.Width;
            frameH = Height - ClientSize.Height;
            if (frameW < 0) frameW = 0;
            if (frameH < 0) frameH = 0;
            int minW = (int)Math.Round(MinCssW * scale);
            int minH = (int)Math.Round(MinCssH * scale);
            if (minW > ClientSize.Width) minW = ClientSize.Width;
            if (minH > ClientSize.Height) minH = ClientSize.Height;
            MinimumSize = new Size(minW + frameW, minH + frameH);
        }
        finally
        {
            _applyingSize = false;
        }
    }

    /* scale 是 dpi/96。工作区是物理像素。返回值也是物理像素，调用方直接赋给 ClientSize。 */
    private static Size PreferredClient(double scale, int workW, int workH, int chromeW, int chromeH)
    {
        if (scale < 1.0) scale = 1.0;
        if (scale > 5.0) scale = 5.0;
        if (workW < 1) workW = 1;
        if (workH < 1) workH = 1;
        if (chromeW < 0) chromeW = 0;
        if (chromeH < 0) chromeH = 0;

        int roomW = workW - chromeW;
        int roomH = workH - chromeH;
        if (roomW < 1) roomW = workW;
        if (roomH < 1) roomH = workH;

        int w = (int)Math.Round(PrefCssW * scale);
        int h = (int)Math.Round(PrefCssH * scale);
        if (w > roomW) w = roomW;
        if (h > roomH) h = roomH;

        int floorW = (int)Math.Round(MinCssW * scale);
        int floorH = (int)Math.Round(MinCssH * scale);
        if (w < floorW && floorW <= roomW) w = floorW;
        if (h < floorH && floorH <= roomH) h = floorH;

        if (w > roomW) w = roomW;
        if (h > roomH) h = roomH;
        if (w < 1) w = 1;
        if (h < 1) h = 1;
        return new Size(w, h);
    }

    /* 窗口已经在某块屏上时用这块屏的 DPI；还没显示时跟光标，和 CenterScreen 同一块屏。 */
    private double MonitorScale()
    {
        uint dpi = 0;
        if (Visible && IsHandleCreated)
        {
            try { dpi = GetDpiForWindow(Handle); }
            catch { }
        }
        if (dpi < 96)
        {
            try
            {
                POINT pt;
                pt.X = Cursor.Position.X;
                pt.Y = Cursor.Position.Y;
                IntPtr mon = MonitorFromPoint(pt, 2); // MONITOR_DEFAULTTONEAREST
                if (mon != IntPtr.Zero)
                {
                    uint x;
                    uint y;
                    if (GetDpiForMonitor(mon, 0, out x, out y) == 0)
                        dpi = x;
                }
            }
            catch { }
        }

        if (dpi < 96 && IsHandleCreated)
        {
            try { dpi = GetDpiForWindow(Handle); }
            catch { }
        }
        if (dpi < 96)
        {
            try { dpi = GetDpiForSystem(); }
            catch { }
        }
        if (dpi < 96)
        {
            IntPtr dc = GetDC(IntPtr.Zero);
            int gdi = GetDeviceCaps(dc, 88); // LOGPIXELSX
            ReleaseDC(IntPtr.Zero, dc);
            if (gdi > 0) dpi = (uint)gdi;
        }
        if (dpi < 96) dpi = 96;
        if (dpi > 480) dpi = 480;
        return dpi / 96.0;
    }

    private async Task Boot()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string html = FindHtml(baseDir);
        if (html == null)
        {
            MessageBox.Show(
                "找不到 DeskVersion.html。\r\n\r\n请把本程序和 DeskVersion.html 放在同一个文件夹里。",
                "DeskVersion", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
            return;
        }

        string dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "DeskVersion", "webview");
        try { Directory.CreateDirectory(dataDir); } catch { }

        try
        {
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, dataDir, null);
            _controller = await env.CreateCoreWebView2ControllerAsync(Handle);

            CoreWebView2Settings st = _controller.CoreWebView2.Settings;
            st.AreDefaultContextMenusEnabled = false;
            st.IsStatusBarEnabled = false;
            st.AreDevToolsEnabled = false;
            st.IsZoomControlEnabled = true;

            _controller.DefaultBackgroundColor = BackColor;
            _controller.IsVisible = true;
            SyncControllerBounds(true);
            _controller.CoreWebView2.Navigate(new Uri(html).AbsoluteUri);
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "WebView2 初始化失败：" + ex.Message + "\r\n\r\n" +
                "可以在同目录下运行「Edge备用.vbs」用浏览器外壳打开。",
                "DeskVersion", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
    }

    /* 右侧 dock 是 CSS 的 right:12px。它被裁，只有一种可能：WebView 的表面比窗口客户区宽。
       表面宽 = Bounds（UseRawPixels 时就是这里的宽）。所以 Bounds 必须等于 GetClientRect。
       RasterizationScale 只负责 CSS 像素和物理像素的换算，不能再拿来放大 Bounds。
       ZoomFactor 保持 1。以前写死 1.282，叠在 125% 的 1.25 上，
       1840 × (1.282 − 1.25) ≈ 59px，就是 dock 右缘出画的那一截。
       UseRasterizationScale 会把物理像素再乘一次 scale，同样出画。 */
    private void SyncControllerBounds(bool resetZoom)
    {
        if (_syncing || _controller == null || !IsHandleCreated) return;
        _syncing = true;
        try
        {
            RECT rc;
            if (!GetClientRect(Handle, out rc)) return;
            int w = rc.Right - rc.Left;
            int h = rc.Bottom - rc.Top;
            if (w <= 0 || h <= 0) return;

            if (_controller.BoundsMode != CoreWebView2BoundsMode.UseRawPixels)
                _controller.BoundsMode = CoreWebView2BoundsMode.UseRawPixels;

            Rectangle next = new Rectangle(0, 0, w, h);
            if (resetZoom)
            {
                /* 控制器刚建好时 RasterizationScale 可能还停在 1，而窗口已经按显示器 DPI 建了。
                   只在它明显低于真实 DPI 时补上；高于 DPI 的是文字缩放，不动。
                   ZoomFactor 用 1.0：不再额外缩放，DPI 只走 RasterizationScale。 */
                double dpiScale = MonitorScale();
                double raster = _controller.RasterizationScale;
                if (raster + 0.02 < dpiScale)
                    _controller.RasterizationScale = dpiScale;
                _controller.SetBoundsAndZoomFactor(next, 1.0);
            }
            else
            {
                Rectangle cur = _controller.Bounds;
                if (cur.X != next.X || cur.Y != next.Y || cur.Width != next.Width || cur.Height != next.Height)
                    _controller.Bounds = next;
            }
        }
        catch { }
        finally
        {
            _syncing = false;
        }
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        SyncControllerBounds(false);
    }

    protected override void OnLocationChanged(EventArgs e)
    {
        base.OnLocationChanged(e);
        if (_controller != null)
        {
            try { _controller.NotifyParentWindowPositionChanged(); }
            catch { }
        }
    }

    protected override void OnGotFocus(EventArgs e)
    {
        base.OnGotFocus(e);
        if (_controller == null) return;
        try { _controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); }
        catch { }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        CoreWebView2Controller controller = _controller;
        _controller = null;
        base.OnFormClosed(e);
        if (controller != null)
        {
            try { controller.Close(); } catch { }
        }
    }

    private static string FindHtml(string baseDir)
    {
        string desk = Environment.GetFolderPath(Environment.SpecialFolder.Desktop);
        string[] probes = new string[]
        {
            Path.Combine(baseDir, "DeskVersion.html"),
            Path.Combine(desk, "DeskVersion.html"),
            @"D:\080821\DeskVersion.html",
            @"D:\080821\DeskVersion\DeskVersion.html"
        };
        for (int i = 0; i < probes.Length; i++)
        {
            if (File.Exists(probes[i])) return probes[i];
        }
        return null;
    }
}
