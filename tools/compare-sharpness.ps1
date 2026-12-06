#Requires -Version 5.1
<#
.SYNOPSIS
    对比两张截图（修复前 / 修复后）的清晰度：laplacianVar、edgeWidthPx、highFreqRatio。

.DESCRIPTION
    直接从 PNG 重算两图的指标，不读日志——截图来自不同时间点也能比。
    指标口径与 measure-sharpness.ps1 完全一致（两边是同一份内核代码，用
    KERNEL 标记圈出，改动时请同步）。

    方向约定：
      laplacianVar  越大越清晰
      edgeWidthPx   越小越锐（10%-90% 过渡宽度，单位像素）
      highFreqRatio 越大越清晰

.PARAMETER Before
    修复前截图路径。

.PARAMETER After
    修复后截图路径。

.PARAMETER ScanLines
    边缘扫描线条数，默认 48，要和采集时一致。

.PARAMETER EdgeInsetPx
    扫描区域左右内缩像素，0 = 自动（图宽的 1%，至少 6px）。

.PARAMETER Json
    只输出一行 JSON，方便脚本消费。

.PARAMETER FailOnRegression
    判定为变糊时以退出码 3 结束，便于接进回归流程。

.EXAMPLE
    .\compare-sharpness.ps1 ..\out\sharp-before.png ..\out\sharp-after.png

.EXAMPLE
    .\compare-sharpness.ps1 before.png after.png -Json
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string] $Before,

    [Parameter(Mandatory = $true, Position = 1)]
    [string] $After,

    [int]    $ScanLines     = 48,
    [int]    $EdgeInsetPx   = 0,
    [switch] $Json,
    [switch] $FailOnRegression
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$SCRIPT_VERSION = '1.0.0'

# ────────────────────────────────────────────────────────────────
#  KERNEL BEGIN —— 与 measure-sharpness.ps1 中的内核逐字相同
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
#  KERNEL END
# ────────────────────────────────────────────────────────────────

$warnings = New-Object System.Collections.ArrayList
function Add-Warn([string]$m) { [void]$warnings.Add($m); [Console]::Error.WriteLine("WARN: $m") }

function Fail([string]$msg) {
    $o = [ordered]@{ tool = 'compare-sharpness'; version = $SCRIPT_VERSION; ok = $false; error = $msg }
    [Console]::Error.WriteLine("ERROR: $msg")
    ($o | ConvertTo-Json -Depth 5 -Compress)
    exit 2
}

foreach ($p in @($Before, $After)) {
    if (-not (Test-Path -LiteralPath $p)) { Fail "找不到文件：$p" }
}

# ── 格式化 ───────────────────────────────────────────────────
function Fmt([double]$v, [string]$fmt) {
    if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { return 'n/a' }
    return [string]::Format('{0:' + $fmt + '}', $v)
}
function Pct([double]$before, [double]$after) {
    if ([double]::IsNaN($before) -or [double]::IsNaN($after)) { return [double]::NaN }
    if ([math]::Abs($before) -lt 1e-9) { return [double]::NaN }
    return 100.0 * ($after - $before) / [math]::Abs($before)
}
function FmtPct([double]$p) {
    if ([double]::IsNaN($p) -or [double]::IsInfinity($p)) { return 'n/a' }
    return ([string]::Format('{0:N2}', $p)) + '%'
}

# ── 判读（阈值见 docs\patch-sharpness.md）───────────────────
function Read-Laplacian([double]$p) {
    if ([double]::IsNaN($p)) { return 'n/a' }
    if ($p -ge 30)  { return ('明显变清晰 (+{0:N1}%)' -f $p) }
    if ($p -ge 10)  { return ('有改善 (+{0:N1}%)' -f $p) }
    if ($p -gt -10) { return ('无显著变化 ({0:N1}%)' -f $p) }
    if ($p -gt -30) { return ('略变糊 ({0:N1}%)' -f $p) }
    return ('明显变糊 ({0:N1}%)' -f $p)
}
function Read-Edge([double]$p) {
    if ([double]::IsNaN($p)) { return 'n/a' }
    if ($p -le -20) { return ('明显变锐 ({0:N1}%)' -f $p) }
    if ($p -le -10) { return ('略变锐 ({0:N1}%)' -f $p) }
    if ($p -lt 10)  { return ('无显著变化 ({0:N1}%)' -f $p) }
    if ($p -lt 20)  { return ('略变糊 ({0:N1}%)' -f $p) }
    return ('明显变糊 ({0:N1}%)' -f $p)
}
function Read-HF([double]$p) {
    if ([double]::IsNaN($p)) { return 'n/a' }
    if ($p -ge 15)  { return ('明显变锐 (+{0:N1}%)' -f $p) }
    if ($p -ge 8)   { return ('略变锐 (+{0:N1}%)' -f $p) }
    if ($p -gt -8)  { return ('无显著变化 ({0:N1}%)' -f $p) }
    if ($p -gt -15) { return ('略变糊 ({0:N1}%)' -f $p) }
    return ('明显变糊 ({0:N1}%)' -f $p)
}

# ── 读图 + 算指标 ────────────────────────────────────────────
# 用内核里的 ToArgb32 做像素直拷：Graphics.DrawImageUnscaled 会按 DPI 元数据
# 缩放图片（120 DPI 的截图会被缩成 0.8 倍），指标会静默失真。
function Load-32([string]$p) {
    $full = [System.IO.Path]::GetFullPath($p)
    $src = [System.Drawing.Bitmap]::FromFile($full)
    try {
        return [DvSharp.Kernel]::ToArgb32($src)
    } finally {
        $src.Dispose()
    }
}

$bB = $null; $bA = $null
try {
    $bB = Load-32 $Before
    $bA = Load-32 $After
    $mB = [DvSharp.Kernel]::Compute($bB, $ScanLines, $EdgeInsetPx)
    $mA = [DvSharp.Kernel]::Compute($bA, $ScanLines, $EdgeInsetPx)
} catch {
    Fail ("读取或计算失败：{0}" -f $_.Exception.Message)
} finally {
    if ($null -ne $bB) { $bB.Dispose() }
    if ($null -ne $bA) { $bA.Dispose() }
}

if ($mB.Width -ne $mA.Width -or $mB.Height -ne $mA.Height) {
    Add-Warn ("两图尺寸不同：{0}x{1} vs {2}x{3}；laplacianVar 与 highFreqRatio 是整图统计量，尺寸不同不能直接比，百分比只能当参考。请保持窗口尺寸一致再测" -f $mB.Width, $mB.Height, $mA.Width, $mA.Height)
}
if ([math]::Abs($mA.MeanLuma - $mB.MeanLuma) -gt 12) {
    Add-Warn ("两图平均亮度差 {0:N2}，画面内容可能变了（换页/滚动/主题），差异不一定是清晰度差异" -f ($mA.MeanLuma - $mB.MeanLuma))
}
if ($mB.LaplacianVar -lt 1 -or $mA.LaplacianVar -lt 1) {
    Add-Warn '某张图 laplacianVar 极低（近纯色），指标不可信'
}
if ($mB.EdgeLinesUsed -lt 8 -or $mA.EdgeLinesUsed -lt 8) {
    Add-Warn ("可测边缘太少（{0} / {1} 条线），edgeWidthPx 代表性不足" -f $mB.EdgeLinesUsed, $mA.EdgeLinesUsed)
}

# ── 逐指标差值与百分比 ───────────────────────────────────────
$dLap = $mA.LaplacianVar - $mB.LaplacianVar
$pLap = Pct $mB.LaplacianVar $mA.LaplacianVar
$dEdge = $mA.EdgeWidthPx - $mB.EdgeWidthPx
$pEdge = Pct $mB.EdgeWidthPx $mA.EdgeWidthPx
$dHF = $mA.HighFreqRatio - $mB.HighFreqRatio
$pHF = Pct $mB.HighFreqRatio $mA.HighFreqRatio

$rows = @(
    [pscustomobject]@{
        Metric = 'laplacianVar'; Before = (Fmt $mB.LaplacianVar 'N4'); After = (Fmt $mA.LaplacianVar 'N4')
        Delta = (Fmt $dLap 'N4'); DeltaPct = (FmtPct $pLap); Read = (Read-Laplacian $pLap)
    }
    [pscustomobject]@{
        Metric = 'edgeWidthPx'; Before = (Fmt $mB.EdgeWidthPx 'N4'); After = (Fmt $mA.EdgeWidthPx 'N4')
        Delta = (Fmt $dEdge 'N4'); DeltaPct = (FmtPct $pEdge); Read = (Read-Edge $pEdge)
    }
    [pscustomobject]@{
        Metric = 'highFreqRatio'; Before = (Fmt $mB.HighFreqRatio 'N4'); After = (Fmt $mA.HighFreqRatio 'N4')
        Delta = (Fmt $dHF 'N4'); DeltaPct = (FmtPct $pHF); Read = (Read-HF $pHF)
    }
    [pscustomobject]@{
        Metric = 'contrastP5P95'; Before = (Fmt $mB.ContrastP5P95 'N0'); After = (Fmt $mA.ContrastP5P95 'N0')
        Delta = (Fmt ($mA.ContrastP5P95 - $mB.ContrastP5P95) 'N0'); DeltaPct = '—'; Read = '参考：内容/对比度是否变了'
    }
    [pscustomobject]@{
        Metric = 'meanLuma'; Before = (Fmt $mB.MeanLuma 'N2'); After = (Fmt $mA.MeanLuma 'N2')
        Delta = (Fmt ($mA.MeanLuma - $mB.MeanLuma) 'N2'); DeltaPct = '—'; Read = '参考：整体亮度是否一致'
    }
)

# ── 总判定：三个指标投票 ─────────────────────────────────────
$votes = 0
if (-not [double]::IsNaN($pLap))  { if ($pLap -ge 10) { $votes++ } elseif ($pLap -le -10) { $votes-- } }
if (-not [double]::IsNaN($pEdge)) { if ($pEdge -le -10) { $votes++ } elseif ($pEdge -ge 10) { $votes-- } }
if (-not [double]::IsNaN($pHF))   { if ($pHF -ge 10) { $votes++ } elseif ($pHF -le -10) { $votes-- } }

$verdict = '指标互相矛盾，以 laplacianVar 为准'
if ($votes -ge 2) { $verdict = '变清晰' }
elseif ($votes -le -2) { $verdict = '变糊' }
elseif ($votes -eq 0) { $verdict = '无明显变化（差异在噪声量级）' }

if (-not $Json) {
    Write-Output ''
    Write-Output ("修复前 : {0}" -f [System.IO.Path]::GetFileName($Before))
    Write-Output ("修复后 : {0}" -f [System.IO.Path]::GetFileName($After))
    Write-Output ("尺寸   : {0}x{1} -> {2}x{3}    扫描线 {4} 条    边缘内缩 {5}px    有效边缘 {6}->{7}" -f `
        $mB.Width, $mB.Height, $mA.Width, $mA.Height, $ScanLines, $mB.EdgeInset, $mB.EdgeAllCount, $mA.EdgeAllCount)
    Write-Output ''
    Write-Output ("{0,-16}{1,14}{2,14}{3,14}{4,12}  {5}" -f 'indicator', 'before', 'after', 'delta', 'delta%', 'read')
    Write-Output ('-' * 104)
    foreach ($r in $rows) {
        Write-Output ("{0,-16}{1,14}{2,14}{3,14}{4,12}  {5}" -f $r.Metric, $r.Before, $r.After, $r.Delta, $r.DeltaPct, $r.Read)
    }
    Write-Output ''
    Write-Output ("结论   : {0}（票数 {1}：laplacianVar / edgeWidthPx / highFreqRatio 三票）" -f $verdict, $votes)
    if ($warnings.Count -gt 0) {
        Write-Output ''
        foreach ($w in $warnings) { Write-Output ("注意   : {0}" -f $w) }
    }
    Write-Output ''
}

$r4 = { param($v) if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { $null } else { [math]::Round($v, 4) } }
$r6 = { param($v) if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { $null } else { [math]::Round($v, 6) } }

$out = [ordered]@{
    tool    = 'compare-sharpness'
    version = $SCRIPT_VERSION
    kernel  = [DvSharp.Kernel]::KernelVersion
    ok      = $true
    before  = $Before
    after   = $After
    size    = [ordered]@{ before = ('{0}x{1}' -f $mB.Width, $mB.Height); after = ('{0}x{1}' -f $mA.Width, $mA.Height) }
    delta   = [ordered]@{
        laplacianVar  = [ordered]@{ before = (& $r4 $mB.LaplacianVar);  after = (& $r4 $mA.LaplacianVar);  delta = (& $r4 $dLap);  pct = (& $r4 $pLap) }
        edgeWidthPx   = [ordered]@{ before = (& $r4 $mB.EdgeWidthPx);   after = (& $r4 $mA.EdgeWidthPx);   delta = (& $r4 $dEdge); pct = (& $r4 $pEdge) }
        highFreqRatio = [ordered]@{ before = (& $r6 $mB.HighFreqRatio); after = (& $r6 $mA.HighFreqRatio); delta = (& $r6 $dHF);   pct = (& $r4 $pHF) }
    }
    votes   = $votes
    verdict = $verdict
    warnings = @($warnings)
}

($out | ConvertTo-Json -Depth 6 -Compress)

if ($FailOnRegression -and $votes -le -2) { exit 3 }
exit 0
