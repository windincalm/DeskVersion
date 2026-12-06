#Requires -Version 5.1
<#
.SYNOPSIS
    量化 DeskVersion 窗口画面的清晰度，输出一行 JSON，用于修复前后对比。

.DESCRIPTION
    流程：
      1) 用 EnumWindows + GetWindowRect 找到标题为 DeskVersion 的可见窗口并取其矩形；
      2) 把本进程提升为 DPI 感知（否则 125% 缩放下 CopyFromScreen 会先拿到一张
         被系统缩小的位图，测出来的清晰度是假的），再 CopyFromScreen 截该矩形；
      3) 在截图上算三个指标：laplacianVar / edgeWidthPx / highFreqRatio；
      4) 整行 JSON 打到 stdout，结果图存到 <OutDir>\sharp-<timestamp>.png。

    本脚本只读屏幕，不注入、不修改、不启动、不关闭被测应用。

.PARAMETER Title
    目标窗口标题，默认 DeskVersion。先按完全相等匹配，找不到再退化为包含匹配。

.PARAMETER ExpectWidth
    期望的窗口物理宽度（像素）。给了就做校验：实际宽度与它差超过容差时向 stderr
    打 WARN，并在 JSON 的 expect.status 里标 warn。不给（0）则跳过校验。

.PARAMETER ExpectTolerance
    校验容差（像素）。0 = 自动，取 max(8, ExpectWidth*2%)。

.PARAMETER OutDir
    结果目录，默认 <脚本目录>\..\out。

.PARAMETER ScanLines
    edgeWidthPx 用的水平扫描线条数，默认 48。

.PARAMETER Region
    window = 整个窗口（含标题栏，默认）；client = 仅客户区。

.PARAMETER NoLog
    不追加 out\sharp-log.jsonl。

.PARAMETER AsText
    额外向 stderr 打一份人能读的摘要（stdout 仍只有一行 JSON）。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File tools\measure-sharpness.ps1 -ExpectWidth 1440

.EXAMPLE
    1..5 | ForEach-Object { .\measure-sharpness.ps1 | Tee-Object -Append runs.jsonl }
#>
[CmdletBinding()]
param(
    [string] $Title           = 'DeskVersion',
    [int]    $ExpectWidth     = 0,
    [int]    $ExpectTolerance = 0,
    [string] $OutDir          = '',
    [int]    $ScanLines       = 48,
    [int]    $EdgeInsetPx     = 0,
    [string] $ProcessName     = '',
    [switch] $ExactTitle,
    [switch] $EdgeDebug,
    [ValidateSet('window', 'client')]
    [string] $Region          = 'window',
    [switch] $NoLog,
    [switch] $AsText
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$SCRIPT_VERSION = '1.0.0'
$swTotal = [System.Diagnostics.Stopwatch]::StartNew()

# ────────────────────────────────────────────────────────────────
#  C# 内核：Win32 + 指标算法
#  说明：纯 PowerShell 逐像素遍历 170 万像素要几十秒，所以这段用 Add-Type
#  现编译一次（约 0.3-0.6s），指标计算本身只要几十毫秒。
# ────────────────────────────────────────────────────────────────
if (-not ('DvSharp.Kernel' -as [type])) {

Add-Type -AssemblyName System.Drawing

$csSource = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

namespace DvSharp
{
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

    public sealed class WinCandidate
    {
        public IntPtr Hwnd;
        public string Title;
        public uint Pid;
        public int Left, Top, Right, Bottom;
        public bool Iconic;
        public bool Exact;
        public bool Maximized;
        public int Width { get { return Right - Left; } }
        public int Height { get { return Bottom - Top; } }
        public long Area { get { return (long)Width * (long)Height; } }
    }

    public static class Native
    {
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int max);
        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr FindWindowW(string cls, string title);
        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")]
        public static extern bool IsZoomed(IntPtr hWnd);
        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
        [DllImport("user32.dll")]
        public static extern bool GetClientRect(IntPtr hWnd, out RECT r);
        [DllImport("user32.dll")]
        public static extern bool ClientToScreen(IntPtr hWnd, ref POINT p);
        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern bool GetMonitorInfoW(IntPtr hMon, ref MONITORINFO mi);
        [DllImport("user32.dll")]
        public static extern int GetSystemMetrics(int idx);
        [DllImport("user32.dll")]
        public static extern int GetDpiForWindow(IntPtr hWnd);
        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")]
        static extern IntPtr SetProcessDpiAwarenessContext(IntPtr ctx);
        [DllImport("shcore.dll")]
        static extern int SetProcessDpiAwareness(int value);
        [DllImport("shcore.dll")]
        static extern int GetProcessDpiAwareness(IntPtr hProc, out int value);
        [DllImport("kernel32.dll")]
        static extern IntPtr GetCurrentProcess();
        [DllImport("kernel32.dll")]
        static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr h);

        const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        public static string AwarenessName(int v)
        {
            if (v == 0) return "Unaware";
            if (v == 1) return "SystemAware";
            if (v == 2) return "PerMonitorAware";
            return "unknown";
        }

        // 当前进程的 DPI 感知状态；拿不到返回 unknown
        public static string SelfAwareness()
        {
            try
            {
                int v;
                if (GetProcessDpiAwareness(GetCurrentProcess(), out v) != 0) return "unknown";
                return AwarenessName(v);
            }
            catch (Exception) { return "unknown"; }
        }

        // 目标进程的 DPI 感知状态（这是判断"应用自己有没有被 DPI 虚化"的关键证据）
        public static string ProcAwareness(uint pid)
        {
            IntPtr hp = IntPtr.Zero;
            try
            {
                hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (hp == IntPtr.Zero) return "unknown";
                int v;
                if (GetProcessDpiAwareness(hp, out v) != 0) return "unknown";
                return AwarenessName(v);
            }
            catch (Exception) { return "unknown"; }
            finally { if (hp != IntPtr.Zero) CloseHandle(hp); }
        }

        // 把自己提升为 DPI 感知。返回实际生效的等级名；进程已带 manifest 锁定时会失败，
        // 此时坐标与截图都还是被虚拟化过的，必须让调用方知道。
        public static string SetSelfAware()
        {
            try
            {
                // Windows 10 1703+：PER_MONITOR_AWARE_V2 = -4
                if (SetProcessDpiAwarenessContext(new IntPtr(-4)) != IntPtr.Zero) return "PerMonitorAwareV2";
            }
            catch (Exception) { }
            try
            {
                if (SetProcessDpiAwareness(2) == 0) return "PerMonitorAware";
            }
            catch (Exception) { }
            try
            {
                if (SetProcessDPIAware()) return "SystemAware";
            }
            catch (Exception) { }
            return "unknown";
        }

        public static WinCandidate[] FindWindows(string title)
        {
            List<WinCandidate> exact = new List<WinCandidate>();
            List<WinCandidate> fuzzy = new List<WinCandidate>();
            EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (!IsWindowVisible(h)) return true;
                StringBuilder sb = new StringBuilder(512);
                if (GetWindowTextW(h, sb, 512) <= 0) return true;
                string t = sb.ToString();
                if (t.Length == 0) return true;
                bool isExact = string.Equals(t, title, StringComparison.Ordinal);
                bool isFuzzy = t.IndexOf(title, StringComparison.OrdinalIgnoreCase) >= 0;
                if (!isExact && !isFuzzy) return true;

                WinCandidate c = new WinCandidate();
                c.Hwnd = h;
                c.Title = t;
                RECT r;
                if (GetWindowRect(h, out r)) { c.Left = r.Left; c.Top = r.Top; c.Right = r.Right; c.Bottom = r.Bottom; }
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                c.Pid = pid;
                c.Iconic = IsIconic(h);
                c.Exact = isExact;
                c.Maximized = IsZoomed(h);
                if (isExact) exact.Add(c); else fuzzy.Add(c);
                return true;
            };
            EnumWindows(cb, IntPtr.Zero);
            if (exact.Count > 0) return exact.ToArray();
            return fuzzy.ToArray();
        }

        // 窗口所在显示器的 monitor 矩形 + 工作区矩形（物理像素）
        public static int[] MonitorRects(IntPtr h)
        {
            IntPtr mon = MonitorFromWindow(h, 2); // MONITOR_DEFAULTTONEAREST
            MONITORINFO mi = new MONITORINFO();
            mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
            if (!GetMonitorInfoW(mon, ref mi)) return new int[0];
            return new int[] {
                mi.rcMonitor.Left, mi.rcMonitor.Top, mi.rcMonitor.Right, mi.rcMonitor.Bottom,
                mi.rcWork.Left, mi.rcWork.Top, mi.rcWork.Right, mi.rcWork.Bottom
            };
        }

        public static int[] ClientRectOnScreen(IntPtr h)
        {
            RECT cr;
            if (!GetClientRect(h, out cr)) return new int[0];
            POINT p = new POINT();
            p.X = 0; p.Y = 0;
            if (!ClientToScreen(h, ref p)) return new int[0];
            return new int[] { p.X, p.Y, cr.Right - cr.Left, cr.Bottom - cr.Top };
        }

        public static int ScreenWidth() { return GetSystemMetrics(0); }
        public static int ScreenHeight() { return GetSystemMetrics(1); }
    }

    public sealed class Metrics
    {
        public int Width;
        public int Height;
        public double LaplacianVar;
        public double LaplacianMean;
        public double LaplacianStd;
        public double EdgeWidthPx;
        public double EdgeWidthP25;
        public double EdgeWidthP75;
        public int EdgeLinesUsed;
        public int EdgeLinesTotal;
        public int EdgeInset;
        public double EdgeWidthAllPx;
        public double EdgeWidthAllP25;
        public double EdgeWidthAllP75;
        public int EdgeAllCount;
        public double HighFreqRatio;
        public double MeanLuma;
        public double ContrastP5P95;
        public double ComputeMs;
    }

    public static class Kernel
    {
        public const string KernelVersion = "1.0.0";

        // 转成 32bppArgb 的独立副本，绝不做任何缩放。
        // 注意：不能用 Graphics.DrawImageUnscaled —— 它按图片 DPI 元数据缩放
        // （120 DPI 的图会被缩成 0.8 倍，剩下的区域留空），指标会静默失真。
        public static Bitmap ToArgb32(Bitmap src)
        {
            int w = src.Width;
            int h = src.Height;
            Bitmap dst = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            try { dst.SetResolution(src.HorizontalResolution, src.VerticalResolution); } catch (Exception) { }

            if (src.PixelFormat == PixelFormat.Format32bppArgb)
            {
                BitmapData sd = src.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                BitmapData dd = dst.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
                try
                {
                    int rowBytes = w * 4;
                    byte[] row = new byte[rowBytes];
                    for (int y = 0; y < h; y++)
                    {
                        IntPtr sp = new IntPtr(sd.Scan0.ToInt64() + (long)y * sd.Stride);
                        Marshal.Copy(sp, row, 0, rowBytes);
                        IntPtr dp = new IntPtr(dd.Scan0.ToInt64() + (long)y * dd.Stride);
                        Marshal.Copy(row, 0, dp, rowBytes);
                    }
                }
                finally
                {
                    src.UnlockBits(sd);
                    dst.UnlockBits(dd);
                }
                return dst;
            }

            // 其它格式走 GDI+：用 1:1 像素矩形 + SourceCopy，杜绝重采样
            using (Graphics g = Graphics.FromImage(dst))
            {
                g.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy;
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.Half;
                g.DrawImage(src, new Rectangle(0, 0, w, h), new Rectangle(0, 0, w, h), GraphicsUnit.Pixel);
            }
            return dst;
        }

        // 取灰度（Rec.601 luma，0-255 浮点）。输入必须是 32bppArgb。
        public static float[] Gray(Bitmap b32, out int w, out int h)
        {
            w = b32.Width;
            h = b32.Height;
            BitmapData bd = b32.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            try
            {
                int stride = bd.Stride;
                byte[] buf = new byte[stride * h];
                Marshal.Copy(bd.Scan0, buf, 0, buf.Length);
                float[] g = new float[w * h];
                for (int y = 0; y < h; y++)
                {
                    int row = y * stride;
                    int orow = y * w;
                    for (int x = 0; x < w; x++)
                    {
                        int i = row + x * 4;
                        g[orow + x] = 0.114f * buf[i] + 0.587f * buf[i + 1] + 0.299f * buf[i + 2];
                    }
                }
                return g;
            }
            finally { b32.UnlockBits(bd); }
        }

        static double Percentile(double[] sorted, double q)
        {
            if (sorted.Length == 0) return 0.0;
            if (sorted.Length == 1) return sorted[0];
            double pos = q * (sorted.Length - 1);
            int lo = (int)Math.Floor(pos);
            int hi = (int)Math.Ceiling(pos);
            if (lo == hi) return sorted[lo];
            return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
        }

        public static Metrics Compute(Bitmap src, int scanLines, int insetPx)
        {
            System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
            Bitmap b32 = ToArgb32(src);
            try
            {
                int w, h;
                float[] g = Gray(b32, out w, out h);
                Metrics m = ComputeGray(g, w, h, scanLines, insetPx);
                sw.Stop();
                m.ComputeMs = sw.Elapsed.TotalMilliseconds;
                return m;
            }
            finally { b32.Dispose(); }
        }

        public static Metrics ComputeGray(float[] g, int w, int h, int scanLines, int insetPx)
        {
            if (w < 24 || h < 24)
                throw new ArgumentException("图太小，无法测量：" + w + "x" + h);

            Metrics m = new Metrics();
            m.Width = w;
            m.Height = h;

            // ── 1) 拉普拉斯方差：3x3 四邻域核 [0 1 0; 1 -4 1; 0 1 0]
            //    在平坦/模糊区域响应接近 0，边缘处响应大；方差越小说明越糊。
            double sum = 0.0, sumsq = 0.0;
            long n = 0;
            for (int y = 1; y < h - 1; y++)
            {
                int o = y * w;
                for (int x = 1; x < w - 1; x++)
                {
                    int i = o + x;
                    double L = (double)g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4.0 * g[i];
                    sum += L;
                    sumsq += L * L;
                    n++;
                }
            }
            double mean = sum / n;
            double var = sumsq / n - mean * mean;
            if (var < 0.0) var = 0.0;
            m.LaplacianMean = mean;
            m.LaplacianVar = var;
            m.LaplacianStd = Math.Sqrt(var);

            // ── 2) 高通能量占比：hp = g - mean3x3，ratio = Σhp² / Σ(g-μ)²
            double gsum = 0.0;
            for (int i = 0, cnt = w * h; i < cnt; i++) gsum += g[i];
            double mu = gsum / (w * h);
            m.MeanLuma = mu;

            double hpEnergy = 0.0, totalEnergy = 0.0;
            for (int y = 1; y < h - 1; y++)
            {
                int o = y * w;
                for (int x = 1; x < w - 1; x++)
                {
                    int i = o + x;
                    double box = (g[i - w - 1] + g[i - w] + g[i - w + 1]
                                + g[i - 1] + g[i] + g[i + 1]
                                + g[i + w - 1] + g[i + w] + g[i + w + 1]) / 9.0;
                    double d = g[i] - box;
                    hpEnergy += d * d;
                    double t = g[i] - mu;
                    totalEnergy += t * t;
                }
            }
            m.HighFreqRatio = totalEnergy > 1e-9 ? hpEnergy / totalEnergy : 0.0;

            // ── 3) 边缘 10%-90% 过渡宽度
            //    每条扫描线取 |∇| 最大的位置，以它为中心 ±R 内取局部 min/max，
            //    归一化后量 10%→90% 的跨越像素数（线性插值）。理想阶跃边约 1px。
            //    另外把该线上所有"显著边缘"（≥ 线内最大值一半的局部极大）都量一遍：
            //    否则一条纵向分割线会在每条扫描线上重复计票，把中位数带偏。
            int R = 8;
            double minContrast = 12.0;
            int lines = scanLines > 0 ? scanLines : 48;
            int inset = insetPx > 0 ? insetPx : Math.Max(6, w / 100);
            if (inset < 2) inset = 2;
            m.EdgeInset = inset;

            List<double> strongest = new List<double>();
            List<double> allEdges = new List<double>();
            int lineCount = 0;
            for (int s = 0; s < lines; s++)
            {
                int y = (int)Math.Round((s + 0.5) * h / (double)lines);
                if (y < 1 || y > h - 2) continue;
                lineCount++;
                EdgeProbe p = ProbeLine(g, w, h, y, R, minContrast, inset);
                if (p.Found) strongest.Add(p.Width);
                if (p.AllWidths != null)
                {
                    for (int i = 0; i < p.AllWidths.Length; i++) allEdges.Add(p.AllWidths[i]);
                }
            }

            m.EdgeLinesTotal = lineCount;
            m.EdgeLinesUsed = strongest.Count;
            if (strongest.Count > 0)
            {
                double[] arr = strongest.ToArray();
                Array.Sort(arr);
                m.EdgeWidthPx = Percentile(arr, 0.50);
                m.EdgeWidthP25 = Percentile(arr, 0.25);
                m.EdgeWidthP75 = Percentile(arr, 0.75);
            }
            else
            {
                m.EdgeWidthPx = double.NaN;
                m.EdgeWidthP25 = double.NaN;
                m.EdgeWidthP75 = double.NaN;
            }

            m.EdgeAllCount = allEdges.Count;
            if (allEdges.Count > 0)
            {
                double[] arr2 = allEdges.ToArray();
                Array.Sort(arr2);
                m.EdgeWidthAllPx = Percentile(arr2, 0.50);
                m.EdgeWidthAllP25 = Percentile(arr2, 0.25);
                m.EdgeWidthAllP75 = Percentile(arr2, 0.75);
            }
            else
            {
                m.EdgeWidthAllPx = double.NaN;
                m.EdgeWidthAllP25 = double.NaN;
                m.EdgeWidthAllP75 = double.NaN;
            }

            // ── 4) 亮度对比度（P95-P5）：用来确认画面不是空白/全黑
            int[] hist = new int[256];
            for (int i = 0, cnt = w * h; i < cnt; i++)
            {
                int b = (int)(g[i] + 0.5);
                if (b < 0) b = 0;
                if (b > 255) b = 255;
                hist[b]++;
            }
            long total = (long)w * h;
            long acc = 0;
            int p5 = 0, p95 = 255;
            long t5 = (long)(total * 0.05), t95 = (long)(total * 0.95);
            for (int i = 0; i < 256; i++)
            {
                acc += hist[i];
                if (acc >= t5) { p5 = i; break; }
            }
            acc = 0;
            for (int i = 0; i < 256; i++)
            {
                acc += hist[i];
                if (acc >= t95) { p95 = i; break; }
            }
            m.ContrastP5P95 = p95 - p5;

            return m;
        }

        // 归一化到 0..1：沿过渡方向单调递增（明→暗、暗→明都适用）
        static double Vn(double v, double vmin, double span, int sgn)
        {
            if (span < 1e-6) return double.NaN;
            double u = (v - vmin) / span;
            return sgn > 0 ? u : 1.0 - u;
        }

        // 在给定峰值位置量 10%-90% 过渡宽度；测不出来返回 NaN。
        // 基准取峰值 ±R 内的局部 min/max：R 太大会把附近的第三个灰度级
        // （近黑像素、另一条边）拉进来当基准，宽度虚高；R 取得太小学不到完整
        // 过渡。R=8 在 1920 宽度的 UI 上够用，模糊到 4-5px 也还量得到。
        // 跨越点从峰值向外找，只认属于这条边的 0.1 / 0.9 穿越。
        static double MeasureAt(float[] g, int o, int w, int peak, int R, double minContrast)
        {
            if (peak - R < 1 || peak + R > w - 2) return double.NaN;

            double vmin = double.MaxValue, vmax = double.MinValue;
            for (int x = peak - R; x <= peak + R; x++)
            {
                double v = g[o + x];
                if (v < vmin) vmin = v;
                if (v > vmax) vmax = v;
            }
            double span = vmax - vmin;
            if (span < minContrast) return double.NaN;      // 对比不足，不是一条边

            int sgn = (g[o + peak + 1] - g[o + peak - 1]) >= 0 ? 1 : -1;
            // V 沿过渡方向从 0 单调到 1，明→暗、暗→明都归一
            double x10 = double.NaN, x90 = double.NaN;
            for (int x = peak; x > peak - R; x--)
            {
                double a = Vn(g[o + x], vmin, span, sgn);
                double b = Vn(g[o + x - 1], vmin, span, sgn);
                if (double.IsNaN(a) || double.IsNaN(b)) break;
                if (a > 0.1 && b <= 0.1) { x10 = (x - 1) + (0.1 - b) / (a - b); break; }
            }
            for (int x = peak; x < peak + R; x++)
            {
                double a = Vn(g[o + x], vmin, span, sgn);
                double b = Vn(g[o + x + 1], vmin, span, sgn);
                if (double.IsNaN(a) || double.IsNaN(b)) break;
                if (a < 0.9 && b >= 0.9) { x90 = x + (0.9 - a) / (b - a); break; }
            }
            if (double.IsNaN(x10) || double.IsNaN(x90)) return double.NaN;

            double width = x90 - x10;
            if (width <= 0.0 || width > 2.0 * R) return double.NaN;
            return width;
        }

        public static EdgeProbe ProbeLine(float[] g, int w, int h, int y, int R, double minContrast, int inset)
        {
            EdgeProbe p = new EdgeProbe();
            p.Y = y;
            p.Peak = -1;
            p.Width = double.NaN;
            p.X10 = double.NaN;
            p.X90 = double.NaN;
            p.AllWidths = new double[0];
            if (y < 1 || y > h - 2) return p;

            int o = y * w;
            int x0 = inset + 1;
            int x1 = w - inset - 2;
            if (x1 - x0 < 8) return p;
            // 峰值两侧各要 R px 才量得动，收窄一点，省得白跑
            int xa = Math.Max(x0, R + 2);
            int xb = Math.Min(x1, w - R - 3);
            if (xb - xa < 8) return p;

            // |∇| 用中心差分：[x-1, x+1] 的跨度，所以最强台阶的峰值正好落在台阶上
            double[] ad = new double[w];
            double lineMax = 0.0;
            for (int x = x0; x <= x1; x++)
            {
                double d = g[o + x + 1] - g[o + x - 1];
                double a = d < 0 ? -d : d;
                ad[x] = a;
                if (a > lineMax) lineMax = a;
            }
            p.Grad = lineMax;
            if (lineMax < 1e-6) return p;

            int peak = xa;
            for (int x = xa; x <= xb; x++) if (ad[x] >= lineMax) { peak = x; break; }
            p.Peak = peak;
            double wid = MeasureAt(g, o, w, peak, R, minContrast);
            p.Width = wid;
            p.Found = !double.IsNaN(wid);

            // 该线上所有显著局部极大（≥ 线内最大值一半，且至少 6 灰度级）
            double th = lineMax * 0.4;
            if (th < 8.0) th = 8.0;
            List<double> ws = new List<double>();
            int lastX = -1000;
            for (int x = xa + 1; x < xb; x++)
            {
                if (ad[x] < th) continue;
                if (ad[x] < ad[x - 1] || ad[x] < ad[x + 1]) continue;  // 非局部极大
                if (x - lastX < 4) continue;                            // 太近，避免重复计票
                double wd = MeasureAt(g, o, w, x, R, minContrast);
                if (double.IsNaN(wd)) continue;
                ws.Add(wd);
                lastX = x;
            }
            p.AllWidths = ws.ToArray();
            return p;
        }

        // -EdgeDebug 用：逐扫描线明细，方便定位指标为什么偏高/偏低
        public static string[] DumpEdges(Bitmap src, int scanLines, int insetPx)
        {
            int w, h;
            Bitmap b32 = ToArgb32(src);
            float[] g;
            try { g = Gray(b32, out w, out h); }
            finally { b32.Dispose(); }
            int lines = scanLines > 0 ? scanLines : 48;
            int inset = insetPx > 0 ? insetPx : Math.Max(6, w / 100);
            if (inset < 2) inset = 2;
            List<string> outp = new List<string>();
            outp.Add(string.Format("image={0}x{1} lines={2} inset={3} R=8 minContrast=12", w, h, lines, inset));
            for (int s = 0; s < lines; s++)
            {
                int y = (int)Math.Round((s + 0.5) * h / (double)lines);
                if (y < 1 || y > h - 2) continue;
                EdgeProbe p = ProbeLine(g, w, h, y, 8, 12.0, inset);
                string wk = double.IsNaN(p.Width) ? "NaN" : p.Width.ToString("F4");
                outp.Add(string.Format("y={0,-5} peak={1,-6} grad={2,6:F1} width={3,8} allEdges={4}",
                    y, p.Peak, p.Grad, wk, p.AllWidths.Length));
            }
            return outp.ToArray();
        }
    }

    public struct EdgeProbe
    {
        public int Y;
        public int Peak;
        public bool Found;
        public double Grad;
        public double X10;
        public double X90;
        public double Width;
        public double[] AllWidths;
    }
}
'@

    Add-Type -TypeDefinition $csSource -ReferencedAssemblies 'System.Drawing', 'System.Core', 'System' -ErrorAction Stop
}

# ────────────────────────────────────────────────────────────────
#  小工具
# ────────────────────────────────────────────────────────────────
$warnings = New-Object System.Collections.ArrayList
function Add-Warn([string]$msg) {
    [void]$warnings.Add($msg)
    [Console]::Error.WriteLine("WARN: $msg")
}
function R4([double]$v) {
    if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { return $null }
    return [math]::Round($v, 4)
}
function R6([double]$v) {
    if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { return $null }
    return [math]::Round($v, 6)
}

# 输出目录
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = Join-Path $PSScriptRoot '..\out'
}
if (-not [System.IO.Path]::IsPathRooted($OutDir)) {
    $OutDir = Join-Path (Get-Location).Path $OutDir
}
$OutDir = [System.IO.Path]::GetFullPath($OutDir)
if (-not (Test-Path -LiteralPath $OutDir)) {
    [void](New-Item -ItemType Directory -Path $OutDir -Force)
}

$runId    = (Get-Date).ToString('yyyyMMdd-HHmmss-fff')
$tsIso    = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss.fffzzz')
$imgPath  = Join-Path $OutDir ('sharp-' + $runId + '.png')

# ────────────────────────────────────────────────────────────────
#  1) DPI 感知：必须在取窗口矩形和截图之前完成
# ────────────────────────────────────────────────────────────────
$awareBefore = [DvSharp.Native]::SelfAwareness()
$awareSet    = 'skipped'
$awareAfter  = $awareBefore
if ($awareBefore -ne 'PerMonitorAware' -and $awareBefore -ne 'PerMonitorAwareV2') {
    $awareSet   = [DvSharp.Native]::SetSelfAware()
    $awareAfter = [DvSharp.Native]::SelfAwareness()
}
if ($awareAfter -eq 'Unaware' -or $awareAfter -eq 'unknown') {
    Add-Warn ("本进程 DPI 感知={0}，坐标与截图可能已被系统虚拟化，测量值会偏小；建议用 powershell.exe 直接运行本脚本" -f $awareAfter)
}

$screenW = [DvSharp.Native]::ScreenWidth()
$screenH = [DvSharp.Native]::ScreenHeight()

# ────────────────────────────────────────────────────────────────
#  2) 找窗口
#     先要标题完全相等；没有才退化成包含匹配（并按进程名/前缀打分）。
#     这一步必须较真：浏览器标签页里出现 "DeskVersion.html" 也会命中包含匹配，
#     截错窗口的话测出来的数字毫无意义，所以匹配方式要写进 JSON。
# ────────────────────────────────────────────────────────────────
$procNameCache = @{}
function Get-ProcName([int]$procId) {
    if ($procNameCache.ContainsKey($procId)) { return $procNameCache[$procId] }
    $n = 'unknown'
    try { $n = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { }
    $procNameCache[$procId] = $n
    return $n
}

$cands = [DvSharp.Native]::FindWindows($Title)
if ($null -eq $cands -or $cands.Count -eq 0) {
    $err = [ordered]@{
        tool    = 'measure-sharpness'
        version = $SCRIPT_VERSION
        ok      = $false
        error   = ("找不到标题为 '{0}' 的可见窗口" -f $Title)
        timestamp = $tsIso
        elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 1)
    }
    [Console]::Error.WriteLine("ERROR: " + $err.error)
    ($err | ConvertTo-Json -Depth 6 -Compress)
    exit 2
}

if (-not [string]::IsNullOrWhiteSpace($ProcessName)) {
    $cands = @($cands | Where-Object { (Get-ProcName ([int]$_.Pid)) -eq $ProcessName })
    if ($cands.Count -eq 0) {
        $err = [ordered]@{
            tool = 'measure-sharpness'; version = $SCRIPT_VERSION; ok = $false
            error = ("标题匹配到窗口，但进程名不是 '{0}'" -f $ProcessName)
            timestamp = $tsIso
        }
        [Console]::Error.WriteLine("ERROR: " + $err.error)
        ($err | ConvertTo-Json -Depth 6 -Compress)
        exit 2
    }
}

$exactCands = @($cands | Where-Object { $_.Exact })
$matchMode = 'exact'
if ($exactCands.Count -gt 0) {
    $pool = $exactCands
    $win  = $exactCands | Sort-Object -Property Area -Descending | Select-Object -First 1
} else {
    $matchMode = 'fuzzy'
    $pool = $cands
    if ($ExactTitle) {
        $err = [ordered]@{
            tool = 'measure-sharpness'; version = $SCRIPT_VERSION; ok = $false
            error = ("-ExactTitle 已指定，但没有标题完全等于 '{0}' 的可见窗口（找到 {1} 个包含匹配）" -f $Title, $cands.Count)
            candidates = @($cands | ForEach-Object { [ordered]@{ title = $_.Title; pid = [int]$_.Pid; processName = (Get-ProcName ([int]$_.Pid)); width = $_.Width; height = $_.Height } })
            timestamp = $tsIso
        }
        [Console]::Error.WriteLine("ERROR: " + $err.error)
        ($err | ConvertTo-Json -Depth 6 -Compress)
        exit 2
    }
    # 打分：进程名 == 标题 > 标题以它开头 > 只是包含
    $scored = @($cands | ForEach-Object {
        $pn = Get-ProcName ([int]$_.Pid)
        $s = 0
        if ($pn -ieq $Title) { $s += 50 }
        if ($_.Title.StartsWith($Title, [System.StringComparison]::OrdinalIgnoreCase)) { $s += 40 }
        elseif ($_.Title.IndexOf($Title, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $s += 10 }
        [pscustomobject]@{ Cand = $_; Score = $s; Proc = $pn }
    })
    $best = $scored | Sort-Object -Property @{ Expression = { $_.Score }; Descending = $true }, @{ Expression = { $_.Cand.Area }; Descending = $true } | Select-Object -First 1
    $win  = $best.Cand
    Add-Warn ("没有标题完全等于 '{0}' 的窗口，退化为包含匹配（评分 {1}），选中 hwnd={2} 进程={3} 标题='{4}'。如果不确定是不是目标窗口，加 -ExactTitle 让它直接报错" -f `
        $Title, $best.Score, $win.Hwnd, $best.Proc, $win.Title)
    if ($best.Score -le 10) {
        Add-Warn '这个候选只是"标题包含关键词"，很可能截错窗口（比如浏览器页面里出现同名文字）'
    }
}
if ($pool.Count -gt 1) {
    Add-Warn ("匹配到 {0} 个窗口，取面积最大的一个：hwnd={1} 标题='{2}'" -f $pool.Count, $win.Hwnd, $win.Title)
}

# 最小化时 GetWindowRect 返回 -32000,-32000 这类假坐标，截不到任何东西，直接报错退出
if ($win.Iconic) {
    $err = [ordered]@{
        tool = 'measure-sharpness'; version = $SCRIPT_VERSION; ok = $false
        error = ("窗口已最小化（rect {0},{1} {2}x{3}），先把窗口还原再测" -f $win.Left, $win.Top, $win.Width, $win.Height)
        window = [ordered]@{
            title = $win.Title; hwnd = $win.Hwnd.ToString(); pid = [int]$win.Pid
            left = $win.Left; top = $win.Top; width = $win.Width; height = $win.Height; minimized = $true
        }
        dpi = [ordered]@{ scale = 1.0; processAwareness = $awareAfter; applied = $awareSet }
        timestamp = $tsIso
        elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 1)
    }
    [Console]::Error.WriteLine("ERROR: " + $err.error)
    ($err | ConvertTo-Json -Depth 6 -Compress)
    exit 2
}
if ($win.Width -le 0 -or $win.Height -le 0) {
    Add-Warn ("窗口矩形非法：{0}x{1}" -f $win.Width, $win.Height)
}

# 捕获区域
if ($Region -eq 'client') {
    $cr = [DvSharp.Native]::ClientRectOnScreen($win.Hwnd)
    if ($cr.Count -eq 4 -and $cr[2] -gt 0 -and $cr[3] -gt 0) {
        $rx = $cr[0]; $ry = $cr[1]; $rw = $cr[2]; $rh = $cr[3]
    } else {
        Add-Warn '取客户区失败，退回整窗'
        $rx = $win.Left; $ry = $win.Top; $rw = $win.Width; $rh = $win.Height
    }
} else {
    $rx = $win.Left; $ry = $win.Top; $rw = $win.Width; $rh = $win.Height
}

# 夹到主屏内，避免 CopyFromScreen 越界抛异常
$clipNote = $null
if ($rx -lt 0) { $rw += $rx; $rx = 0; $clipNote = 'left' }
if ($ry -lt 0) { $rh += $ry; $ry = 0; $clipNote = 'top' }
if ($rx + $rw -gt $screenW) { $rw = $screenW - $rx; $clipNote = 'right' }
if ($ry + $rh -gt $screenH) { $rh = $screenH - $ry; $clipNote = 'bottom' }
$rw = [int][math]::Max(0, $rw)
$rh = [int][math]::Max(0, $rh)
if ($clipNote) { Add-Warn ("窗口超出屏幕，捕获区被裁：{0}" -f $clipNote) }
if ($rw -le 8 -or $rh -le 8) {
    $err = [ordered]@{
        tool = 'measure-sharpness'; version = $SCRIPT_VERSION; ok = $false
        error = ("可捕获区域太小：{0}x{1}（窗口 {2}x{3} @ {4},{5}）" -f $rw, $rh, $win.Width, $win.Height, $win.Left, $win.Top)
        window = [ordered]@{ title = $win.Title; hwnd = $win.Hwnd.ToString(); pid = $win.Pid }
        timestamp = $tsIso
        elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 1)
    }
    [Console]::Error.WriteLine("ERROR: " + $err.error)
    ($err | ConvertTo-Json -Depth 6 -Compress)
    exit 2
}

# ────────────────────────────────────────────────────────────────
#  3) 截图（CopyFromScreen，GDI 位图块拷贝，不做任何缩放）
# ────────────────────────────────────────────────────────────────
$bmp = $null
try {
    $bmp = New-Object System.Drawing.Bitmap($rw, $rh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $gfx.CopyFromScreen($rx, $ry, 0, 0, (New-Object System.Drawing.Size($rw, $rh)), [System.Drawing.CopyPixelOperation]::SourceCopy)
    } finally {
        $gfx.Dispose()
    }
} catch {
    if ($bmp) { $bmp.Dispose() }
    $err = [ordered]@{
        tool = 'measure-sharpness'; version = $SCRIPT_VERSION; ok = $false
        error = ("CopyFromScreen 失败：{0}" -f $_.Exception.Message)
        capture = [ordered]@{ left = $rx; top = $ry; width = $rw; height = $rh }
        timestamp = $tsIso
        elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 1)
    }
    [Console]::Error.WriteLine("ERROR: " + $err.error)
    ($err | ConvertTo-Json -Depth 6 -Compress)
    exit 2
}

# 存 PNG
$saved = $false
try {
    $bmp.Save($imgPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $saved = $true
} catch {
    Add-Warn ("PNG 保存失败：{0}" -f $_.Exception.Message)
}

# ────────────────────────────────────────────────────────────────
#  4) 算指标
# ────────────────────────────────────────────────────────────────
$m = [DvSharp.Kernel]::Compute($bmp, $ScanLines, $EdgeInsetPx)
if ($EdgeDebug) {
    [Console]::Error.WriteLine('--- EdgeDebug: 逐扫描线 ---')
    foreach ($ln in [DvSharp.Kernel]::DumpEdges($bmp, $ScanLines, $EdgeInsetPx)) {
        [Console]::Error.WriteLine($ln)
    }
}
$bmp.Dispose()

if ($m.MeanLuma -lt 0.5 -and $m.LaplacianVar -lt 0.01) {
    Add-Warn '截图接近全黑：可能屏幕已锁定、处于 RDP 断开状态，或有全屏遮挡窗口'
}
if ($m.LaplacianVar -lt 1.0) {
    Add-Warn ("laplacianVar={0} 极低，画面几乎是纯色，指标不可用" -f [math]::Round($m.LaplacianVar, 2))
}
if ($m.EdgeLinesUsed -lt 8) {
    Add-Warn ("只有 {0}/{1} 条扫描线找到可测边缘，edgeWidthPx 代表性不足" -f $m.EdgeLinesUsed, $m.EdgeLinesTotal)
}

# ────────────────────────────────────────────────────────────────
#  5) DPI / 显示器 / 期望宽度校验
# ────────────────────────────────────────────────────────────────
$mon = [DvSharp.Native]::MonitorRects($win.Hwnd)
$winDpi = 96
try { $v = [DvSharp.Native]::GetDpiForWindow($win.Hwnd); if ($v -gt 0) { $winDpi = $v } } catch { }
$scale = [math]::Round($winDpi / 96.0, 4)

$monitorObj = $null
$workObj = $null
if ($mon.Count -eq 8) {
    $monitorObj = [ordered]@{ left = $mon[0]; top = $mon[1]; right = $mon[2]; bottom = $mon[3]; width = ($mon[2] - $mon[0]); height = ($mon[3] - $mon[1]) }
    $workObj    = [ordered]@{ left = $mon[4]; top = $mon[5]; right = $mon[6]; bottom = $mon[7]; width = ($mon[6] - $mon[4]); height = ($mon[7] - $mon[5]) }
} else {
    Add-Warn '取显示器信息失败'
}

$expectObj = $null
$hadExpect = $ExpectWidth -gt 0
if ($hadExpect) {
    if ($win.Maximized) {
        Add-Warn '窗口处于最大化状态，宽度由屏幕决定，-ExpectWidth 的宽度校验不具诊断意义（只看有没有被裁到屏幕外）'
    }

    $tol = $ExpectTolerance
    if ($tol -le 0) { $tol = [int][math]::Max(8, [math]::Round($ExpectWidth * 0.02)) }
    $deltaPx  = $win.Width - $ExpectWidth
    $deltaPct = [math]::Round(100.0 * $deltaPx / $ExpectWidth, 2)
    $expectPhysical = $ExpectWidth * $scale
    $ratioToLogical = [math]::Round($win.Width / [double]$ExpectWidth, 4)
    $ratioToPhysical = [math]::Round($win.Width / $expectPhysical, 4)
    $status = 'ok'
    $note = ("实际 {0}px 与期望 {1}px 相差 {2}px（{3}%），在容差 {4}px 内" -f $win.Width, $ExpectWidth, $deltaPx, $deltaPct, $tol)
    if ([math]::Abs($deltaPx) -gt $tol) {
        $status = 'warn'
        if ([math]::Abs($win.Width - $expectPhysical) -le $tol) {
            $note = ("实际 {0}px = 期望 {1}px x 缩放 {2}（{3}%），差值 {4}px 完全由 DPI 缩放解释：窗口被系统按缩放比例放大，位图跟着拉伸" -f $win.Width, $ExpectWidth, $scale, $deltaPct, $deltaPx)
        } else {
            $note = ("实际 {0}px 与期望 {1}px 相差 {2}px（{3}%），且不等于 期望x缩放={4}px（实际/期望= {5}）：宽度不符合任何纯 DPI 缩放的预期，像素被非整数比例缩放" -f $win.Width, $ExpectWidth, $deltaPx, $deltaPct, [math]::Round($expectPhysical, 1), $ratioToPhysical)
        }
        Add-Warn ("窗口宽度 {0}px != 期望 {1}px（差 {2}px / {3}%，容差 {4}px）。{5}" -f $win.Width, $ExpectWidth, $deltaPx, $deltaPct, $tol, $note)
    }
    $expectObj = [ordered]@{
        expectWidth    = $ExpectWidth
        actualWidth    = $win.Width
        deltaPx        = $deltaPx
        deltaPct       = $deltaPct
        tolerancePx    = $tol
        dpiScale       = $scale
        expectPhysical = [math]::Round($expectPhysical, 1)
        ratioToLogical = $ratioToLogical
        ratioToPhysical = $ratioToPhysical
        status         = $status
        note           = $note
    }
}

# 窗口是否与工作区一致（信息性）
if ($workObj -and $win.Top -lt $workObj.top) {
    Add-Warn ("窗口顶边 {0} 高于工作区顶边 {1}，可能被标题栏/任务栏裁切" -f $win.Top, $workObj.top)
}

# ────────────────────────────────────────────────────────────────
#  6) 组装 JSON
# ────────────────────────────────────────────────────────────────
$swTotal.Stop()

# PS 5.1 不支持内联 (try {...}) 表达式，先在下面算好
$procName = 'unknown'
try { $procName = (Get-Process -Id $win.Pid -ErrorAction Stop).ProcessName } catch { }
$clientObj = $null
try {
    $c = [DvSharp.Native]::ClientRectOnScreen($win.Hwnd)
    if ($c.Count -eq 4) { $clientObj = [ordered]@{ left = $c[0]; top = $c[1]; width = $c[2]; height = $c[3] } }
} catch { }

$result = [ordered]@{
    tool      = 'measure-sharpness'
    version   = $SCRIPT_VERSION
    kernel    = [DvSharp.Kernel]::KernelVersion
    ok        = $saved
    timestamp = $tsIso
    imagePath = $imgPath
    elapsedMs = [math]::Round($swTotal.Elapsed.TotalMilliseconds, 1)
    computeMs = [math]::Round($m.ComputeMs, 1)
    match     = [ordered]@{ mode = $matchMode; candidateCount = $pool.Count }
    window    = [ordered]@{
        title       = $win.Title
        hwnd        = $win.Hwnd.ToString()
        pid         = [int]$win.Pid
        processName = $procName
        left        = $win.Left
        top         = $win.Top
        right       = $win.Right
        bottom      = $win.Bottom
        width       = $win.Width
        height      = $win.Height
        minimized   = [bool]$win.Iconic
        maximized   = [bool]$win.Maximized
    }
    client    = $clientObj
    capture   = [ordered]@{
        left    = $rx
        top     = $ry
        width   = $rw
        height  = $rh
        region  = $Region
        clipped = [bool]($null -ne $clipNote)
    }
    screen    = [ordered]@{
        width    = $screenW
        height   = $screenH
        monitor  = $monitorObj
        workArea = $workObj
    }
    dpi       = [ordered]@{
        scale                 = $scale
        windowDpi             = $winDpi
        processAwareness      = $awareAfter
        processAwarenessBefore = $awareBefore
        applied               = $awareSet
        targetProcessAwareness = [DvSharp.Native]::ProcAwareness($win.Pid)
    }
    expect    = $expectObj
    metrics   = [ordered]@{
        width          = $m.Width
        height         = $m.Height
        laplacianVar   = R4 $m.LaplacianVar
        laplacianStd   = R4 $m.LaplacianStd
        laplacianMean  = R4 $m.LaplacianMean
        edgeWidthPx    = R4 $m.EdgeWidthPx
        edgeWidthP25   = R4 $m.EdgeWidthP25
        edgeWidthP75   = R4 $m.EdgeWidthP75
        edgeInsetPx    = $m.EdgeInset
        edgeLineCount  = $m.EdgeLinesUsed
        edgeLineTotal  = $m.EdgeLinesTotal
        edgeWidthAllPx   = R4 $m.EdgeWidthAllPx
        edgeWidthAllP25  = R4 $m.EdgeWidthAllP25
        edgeWidthAllP75  = R4 $m.EdgeWidthAllP75
        edgeAllCount     = $m.EdgeAllCount
        highFreqRatio  = R6 $m.HighFreqRatio
        meanLuma       = R4 $m.MeanLuma
        contrastP5P95  = R4 $m.ContrastP5P95
    }
    warnings  = @($warnings)
}

$json = $result | ConvertTo-Json -Depth 8 -Compress

# 追加历史日志，方便直接 diff 多次运行
if (-not $NoLog) {
    try {
        $logPath = Join-Path $OutDir 'sharp-log.jsonl'
        $enc = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::AppendAllText($logPath, $json + "`r`n", $enc)
    } catch {
        [Console]::Error.WriteLine("WARN: 写 sharp-log.jsonl 失败：$($_.Exception.Message)")
    }
}

if ($AsText) {
    [Console]::Error.WriteLine(("窗口      : '{0}' hwnd={1} pid={2} {3}x{4} @ {5},{6}" -f $win.Title, $win.Hwnd, $win.Pid, $win.Width, $win.Height, $win.Left, $win.Top))
    [Console]::Error.WriteLine(("DPI       : window={0} scale={1} 本进程={2}({3}) 目标进程={4}" -f $winDpi, $scale, $awareAfter, $awareSet, $result.dpi.targetProcessAwareness))
    [Console]::Error.WriteLine(("指标      : laplacianVar={0} edgeWidthPx={1} highFreqRatio={2} 有效扫描线={3}/{4}" -f $result.metrics.laplacianVar, $result.metrics.edgeWidthPx, $result.metrics.highFreqRatio, $m.EdgeLinesUsed, $m.EdgeLinesTotal))
    [Console]::Error.WriteLine(("辅助      : edgeWidthAllPx={0}（{1} 条边缘）contrastP5P95={2}" -f $result.metrics.edgeWidthAllPx, $m.EdgeAllCount, $result.metrics.contrastP5P95))
    [Console]::Error.WriteLine(("耗时      : total={0}ms kernel={1}ms" -f $result.elapsedMs, $result.computeMs))
}

$json
exit 0
