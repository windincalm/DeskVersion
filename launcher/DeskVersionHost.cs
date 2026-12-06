using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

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

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    private static extern int GetDeviceCaps(IntPtr hdc, int index);

    // 进程已声明 DPI 感知，这里拿到的是真实系统 DPI（125% → 120）
    private static float SystemScale()
    {
        IntPtr dc = GetDC(IntPtr.Zero);
        int dpi = GetDeviceCaps(dc, 88);   // LOGPIXELSX
        ReleaseDC(IntPtr.Zero, dc);
        return dpi > 0 ? dpi / 96f : 1f;
    }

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
    private readonly WebView2 web = new WebView2();

    public DeskForm()
    {
        Text = "DeskVersion";
        StartPosition = FormStartPosition.CenterScreen;

        /* WinForms 默认按字体 DPI 再缩一次窗口（125% 下 1680 会变 1344）。
           WebView2 自己会跟着 DPI 渲染，这里关掉自动缩放，尺寸按物理像素算。 */
        AutoScaleMode = AutoScaleMode.None;

        /* 本机实测：物理窗口 = Form.Width × 0.8（125% 缩放下 WinForms 又除了一次），
           想要 1600×1000 物理，就得设 2000×1250。换机器要重测这个比例。 */
        Width = 1840;
        Height = 1120;
        MinimumSize = new Size(900, 600);
        BackColor = Color.FromArgb(0xF0, 0xF0, 0xEA);
        DoubleBuffered = true;

        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = Color.FromArgb(0xF0, 0xF0, 0xEA);
        Controls.Add(web);

        Load += async (s, e) => await Boot();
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
            await web.EnsureCoreWebView2Async(env);

            CoreWebView2Settings st = web.CoreWebView2.Settings;
            st.AreDefaultContextMenusEnabled = false;
            st.IsStatusBarEnabled = false;
            st.AreDevToolsEnabled = false;
            st.IsZoomControlEnabled = true;

            /* PrintWindow 实测：CSS 视口 1809 / 窗口物理 1554 = 1.164。
               这个差值来自 WebView2 的 RasterizationScale 与 WinForms 客户区不一致，
               按比例反向缩放，视口才等于窗口宽度，右侧面板不会被裁。 */
            web.ZoomFactor = 1.282;
            web.CoreWebView2.Navigate(new Uri(html).AbsoluteUri);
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
