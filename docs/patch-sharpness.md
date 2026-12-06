# 窗口清晰度测量：measure-sharpness.ps1 / compare-sharpness.ps1

用来客观回答一个问题：**DeskVersion 的窗口画面到底糊不糊，修完有没有变清楚。**

不靠眼睛，靠三个像素级指标 + 一行 JSON。修复前后各截一张图，比数字。

- 脚本：[measure-sharpness.ps1](../tools/measure-sharpness.ps1)、[compare-sharpness.ps1](../tools/compare-sharpness.ps1)
- 环境：Windows PowerShell 5.1 + .NET `System.Drawing`，不装任何包
- 被测应用：`D:\080821\DeskVersion\DeskVersion.exe`（WinForms + WebView2 宿主）
- 本机：1920×1200，125% 缩放，工作区 1920×1140

脚本只读屏幕：不注入、不改文件、不启动也不关闭应用。应用的生命周期由调用方负责。

---

## 1. 快速开始

```powershell
cd C:\Users\Administrator\Documents\deepseek-harness\default-workspace\orthotable

# 修复前，测 3 次（看抖动）
1..3 | ForEach-Object { .\tools\measure-sharpness.ps1 -ExpectWidth 1440 }

# 修好、重启应用、等页面渲染完，再测 3 次
1..3 | ForEach-Object { .\tools\measure-sharpness.ps1 -ExpectWidth 1440 }

# 挑两张代表图对比
.\tools\compare-sharpness.ps1 .\out\sharp-before.png .\out\sharp-after.png
```

`measure-sharpness.ps1` 每次运行向 stdout 打**一行** JSON（可 `ConvertFrom-Json` 直接吃），
窗口宽度异常等提示走 stderr（`WARN: ...`），不污染 stdout。结果图落在 `out\sharp-<时间戳>.png`，
另外每次结果会追加到 `out\sharp-log.jsonl`，方便事后拿整段历史比较。

---

## 2. 采集前提（不满足的话数字没意义）

1. **窗口必须可见、没被最小化**。最小化时 `GetWindowRect` 返回 `-32000,-32000`，脚本会直接报错退出（exit 2）。
2. **窗口要在最前面、不要被别的窗口压住**。`CopyFromScreen` 截的是屏幕像素，不是窗口自己的渲染结果，被遮挡就截到别人的画面。
3. **修复前后窗口尺寸要一致**。`laplacianVar`、`highFreqRatio` 是整图统计量，尺寸变了不可直接比。
4. **等渲染稳定再测**。WebView2 刚启动会有一两帧白屏/布局抖动。跑 3 次，取中位数。
5. **别在 RDP 断连或锁屏时跑**，会截到全黑（脚本会警告 `截图接近全黑`）。

---

## 3. 参数

### measure-sharpness.ps1

| 参数 | 默认 | 说明 |
|---|---|---|
| `-Title` | `DeskVersion` | 目标窗口标题。先找完全相等的；没有才退化成包含匹配，并在 JSON 里把 `match.mode` 标成 `fuzzy` |
| `-ExpectWidth` | `0`（不校验） | 期望的窗口**物理**像素宽。实际值差超过容差就打 WARN |
| `-ExpectTolerance` | `0` = 自动 | 容差像素，自动取 `max(8, ExpectWidth*2%)` |
| `-OutDir` | `<脚本目录>\..\out` | 截图与日志目录 |
| `-ScanLines` | `48` | 边缘扫描线条数。改了两张图要一致，否则 `edgeWidthPx` 不可比 |
| `-EdgeInsetPx` | `0` = 自动 | 扫描区左右内缩，自动取 `max(6, 宽/100)`。用来排除窗框/阴影 |
| `-Region` | `window` | `window` 整窗（含标题栏），`client` 只测客户区 |
| `-ProcessName` | 空 | 额外按进程名过滤，例如 `-ProcessName DeskVersion`，可防截错窗口 |
| `-ExactTitle` | 关 | 要求标题完全相等，否则直接报错。自动化脚本里建议加上 |
| `-EdgeDebug` | 关 | 把逐扫描线的明细打到 stderr（`y / peak / grad / width / allEdges`），排查指标异常时用 |
| `-NoLog` | 关 | 不写 `out\sharp-log.jsonl` |
| `-AsText` | 关 | 额外向 stderr 打一份人能读的摘要（stdout 仍只有一行 JSON） |

### compare-sharpness.ps1

| 参数 | 默认 | 说明 |
|---|---|---|
| `-Before` / `-After` | 必填 | 两张 PNG 路径 |
| `-ScanLines` | `48` | 与采集时保持一致 |
| `-EdgeInsetPx` | `0` = 自动 | 同上 |
| `-Json` | 关 | 只输出一行 JSON，不打印表格 |
| `-FailOnRegression` | 关 | 判定「变糊」时以退出码 3 结束，可接进回归流程 |

---

## 4. 三个指标怎么算的

先看 JSON 顶层字段都在说什么：

| 字段 | 含义 |
|---|---|
| `ok` | 是否真的测到了（截图为空、窗口最小化时是 `false`，此时 `error` 里有原因） |
| `imagePath` | 本次截图的绝对路径 |
| `elapsedMs` / `computeMs` | 整个脚本耗时 / 纯算子耗时（本机 1750×1126 窗口：约 750ms / 75ms） |
| `match` | `mode` = `exact`（标题完全相等）或 `fuzzy`（退化成包含匹配）；`candidateCount` = 候选窗口数 |
| `window` | `title / hwnd / pid / processName / left / top / right / bottom / width / height / minimized / maximized` |
| `client` | 客户区在屏幕上的 `left / top / width / height` |
| `capture` | 实际截取的区域（窗口超出屏幕时会被裁，`clipped=true`） |
| `screen` | 屏幕尺寸、所在显示器矩形、工作区矩形（都是物理像素） |
| `dpi` | 见第 6 节 |
| `expect` | `-ExpectWidth` 的校验结果，不给就是 `null` |
| `metrics` | 三个指标 + 附带统计，见下 |
| `warnings` | 所有告警文本（同时也打到 stderr） |

设截图灰度图为 `g(x,y)`，取值 0–255（Rec.601：`0.299R + 0.587G + 0.114B`）。

### 4.1 `laplacianVar` —— 主判据

3×3 四邻域拉普拉斯核：

```
     0  1  0
L =  1 -4  1      ⇒  L(x,y) = g(x,y-1) + g(x,y+1) + g(x-1,y) + g(x+1,y) - 4·g(x,y)
     0  1  0
```

取全图（去掉 1 像素边框）`L` 的**方差**。

- 平坦区域 `L≈0`，边缘处 `L` 很大 → 方差由边缘贡献。
- 画面一旦被拉伸/插值，1 像素宽的边缘被摊成 2–3 像素的斜坡 → `L` 幅值掉一半以上 → 方差掉得更多（平方关系）。
- 对整窗位图被 DPI 虚拟化放大的场景，这个指标最敏感：本机实测合成样本掉 80–99%。

### 4.2 `edgeWidthPx` —— 边缘 10%–90% 过渡宽度（中位数，像素）

1. 均匀取 `ScanLines` 条水平扫描线（跳过 1% 宽的左右边界，避开窗框）。
2. 每条线上用中心差分 `|g(x+1) - g(x-1)|` 找最强边缘位置 `peak`。
3. 以 `peak` 为锚，在 ±8 px 窗口内取局部 min/max 当两端电平，把剖面归一化成 0→1
   （明→暗、暗→明都归一，方向用梯度符号定）。
4. 从 `peak` 向外找 10% 和 90% 的穿越点，线性插值得到 `x10`、`x90`，`宽度 = x90 - x10`。
5. 对所有可测扫描线取**中位数**，同时给 `P25` / `P75`。

参考量级（本机 125% 缩放实测）：

| 状态 | edgeWidthPx |
|---|---|
| 正常抗锯齿的文字/分割线 | 1.2 – 1.8 px |
| 被 1.25 倍重采样过 | ~1.6 px（只涨一点点） |
| 明显模糊（3×3 均值 3 次） | 3.0 – 3.5 px |
| 更狠（6 次） | 4 px 以上 |

> 它比 `laplacianVar` 钝得多：轻度重采样对「大块边缘的 10–90 宽度」影响很小，
> 但对「1 像素细节的能量」杀伤很大。所以判「有没有变清晰」以 `laplacianVar` 为主。

窗口里全是纯色块、找不到合格边缘时，该字段输出 `null`，并在 `warnings` 里说明。

### 4.3 `highFreqRatio` —— 高通能量占比

```
box(x,y) = 3×3 均值
hp       = g - box                    （高通分量）
ratio    = Σ hp²  /  Σ (g - μ)²        （μ = 全图平均灰度，分母是总交流能量）
```

- 范围 0–1，越大说明细节能量占比越高，越清晰。
- 分母用总能量而不是 Σg²，是为了让指标不受整体亮度影响：换个深色主题也不会假装变糊。
- 实测：清晰 UI ≈ 0.18–0.20；轻度重采样 ≈ 0.03；明显模糊 ≈ 0.002。

### 附带字段

| 字段 | 用途 |
|---|---|
| `laplacianStd` / `laplacianMean` | 拉普拉斯响应的一阶统计。`mean` 接近 0 说明没有系统性偏置（正常） |
| `contrastP5P95` | 灰度 P95-P5。两张图这个值差很多 → 画面内容变了，指标差异不一定是清晰度差异 |
| `meanLuma` | 平均亮度，同上，做内容一致性检查 |
| `edgeWidthAllPx` | 该线上**所有**显著边缘的宽度中位数（不只最强的一条），辅助观察。它受「哪些边缘能测出来」影响，**不参与判定** |
| `edgeAllCount` | 参与 `edgeWidthAllPx` 的边缘样本数 |

---

## 5. 判读标准

单个指标的变化率 = `(after - before) / |before|`。

| 指标 | 方向 | 明显改善 | 有改善 | 无显著变化 | 变差 |
|---|---|---|---|---|---|
| `laplacianVar` | 越大越好 | **≥ +30%** | +10% ~ +30% | -10% ~ +10% | ≤ -10% |
| `highFreqRatio` | 越大越好 | ≥ +15% | +8% ~ +15% | -8% ~ +8% | ≤ -8% |
| `edgeWidthPx` | 越小越好 | ≤ -20% | -20% ~ -10% | -10% ~ +10% | ≥ +10% |

**总判定**用三票制：每个指标按 ±10% 投 +1 / -1 / 0，票数 ≥ +2 判「变清晰」，≤ -2 判「变糊」，
其余为「无明显变化」或「指标互相矛盾，以 laplacianVar 为准」。

`laplacianVar` 提 **30% 以上算明显变清晰**——这是本次修复的验收线。低于 10% 的波动当噪声，
因为窗口内容本身会抖（光标闪烁、动画、hover 态），实测同一窗口连续两次 `laplacianVar` 就有 ~0.1–1% 的差。

### 判读组合速查

| laplacianVar | edgeWidthPx | 结论 |
|---|---|---|
| 大涨（>+30%） | 减小或持平 | 真的变清楚了（细节回来了，边缘没变软） |
| 大涨 | 明显增大 | 可疑：可能只是内容变了（比如多了一堆文字），用 `contrastP5P95` / `meanLuma` 复核 |
| 小涨 | 持平 | 幅度在噪声里，多测几次 |
| 下跌 | 增大 | 变糊了，或者窗口被拉伸得更厉害 |

---

## 6. DPI 那点事（这个工具的关键前提）

脚本在**取窗口矩形之前**就把自己提升为 Per-Monitor V2 DPI 感知
（`SetProcessDpiAwarenessContext(-4)`，退回 `SetProcessDpiAwareness(2)`，再退回 `SetProcessDPIAware()`）。

不这么做的话：125% 缩放下，DPI 无感知的进程看到的是一张 1536×960 的虚拟桌面，
`CopyFromScreen` 拿到的是**被系统缩过一次**的位图——测量脚本自己先把画面弄糊了，
测出来的数只会告诉你"系统缩放会把图弄糊"，跟你修没修没关系。

JSON 里 `dpi` 段就是这件事的证据：

```json
"dpi": {
  "scale": 1.25,                      // 窗口所在显示器的缩放比（GetDpiForWindow / 96）
  "windowDpi": 120,                   // 窗口的 DPI
  "processAwareness": "PerMonitorAware",       // 本脚本现在的状态
  "processAwarenessBefore": "Unaware",         // 提升之前（PowerShell 5.1 默认是无感知）
  "applied": "PerMonitorAwareV2",              // 实际调成了哪一档
  "targetProcessAwareness": "PerMonitorAware"  // 被测应用自己的 DPI 感知状态
}
```

`targetProcessAwareness` 值得单独看：应用如果是 `Unaware`，它的整个窗口位图会被 DWM
按 125% 拉伸显示，画面必然发糊——那就是根因方向，而不是渲染管线的问题。
拿不到时（权限不足/老系统）该字段为 `"unknown"`，不影响其余测量。

### `-ExpectWidth` 怎么读

`-ExpectWidth` 填的是**逻辑宽度**（设计稿上的像素宽），不是物理像素。脚本会算出：

```
expectPhysical  = ExpectWidth × scale          // 1280 逻辑 × 1.25 = 1600 物理
ratioToLogical  = 实际宽 / ExpectWidth
ratioToPhysical = 实际宽 / expectPhysical
```

判定：

- `|实际 - ExpectWidth| ≤ 容差` → `status: ok`
- 超出容差 → `status: warn`，并区分两种情况：
  - **实际 ≈ ExpectWidth × scale**：差值完全由 DPI 缩放解释。属于「系统按缩放比例放大窗口」，位图跟着拉伸。
  - **实际对不上任何整数缩放比**：比如实测 1680 / 1440 = 1.1667（既不是 1.0 也不是 1.25），
    说明窗口尺寸来自别的地方（硬编码的 Form.Size、`AutoScaleMode` 与 DPI 的相互作用），像素被非整数比例缩放——这种最好看。

本机历史实测：

| 逻辑期望 | 实测物理宽 | 比值 | 解读 |
|---|---|---|---|
| 1440 | 1680 | 1.1667 | 不是纯 DPI 拉伸，另有尺寸来源 |
| 1440 | 1700 | 1.1806 | 同上 |
| 1440 | 1600 | 1.1111 | 同上 |
| 1440 | 1280 | 0.8889 | 窗口比设计稿还窄，同样不是 DPI 拉伸 |

---

## 7. `compare-sharpness.ps1` 的输出

下面是把一张清晰截图按 1/1.25 缩小再放大（模拟 DPI 虚拟化拉伸）后，拿「虚化图」当 before、
「清晰图」当 after 跑出来的**真实输出**，可以直接当格式参照：

```
修复前 : after-dpi-stretch.png
修复后 : before.png
尺寸   : 1600x1000 -> 1600x1000    扫描线 48 条    边缘内缩 16px    有效边缘 423->268

indicator               before         after         delta      delta%  read
--------------------------------------------------------------------------------
laplacianVar          385.0964    2,911.0468    2,525.9505     655.93%  明显变清晰 (+655.9%)
edgeWidthPx             1.6000        1.4789       -0.1211      -7.57%  无显著变化 (-7.6%)
highFreqRatio           0.0308        0.1776        0.1468     476.63%  明显变锐 (+476.6%)
contrastP5P95               78            47           -31           —  参考：内容/对比度是否变了
meanLuma                230.75        230.83          0.08           —  参考：整体亮度是否一致

结论   : 变清晰（票数 2：laplacianVar / edgeWidthPx / highFreqRatio 三票）
```

同一张图自比时三个指标准确输出 `0.0000 / 0.00%`（已实测）。

注意这个例子里的三个特征，真实场景会一模一样地出现：

- `laplacianVar` / `highFreqRatio` 幅度巨大（几百个百分点）——缩放在平方意义上抹掉细节；
- `edgeWidthPx` 只动 -7.6%，落在「无显著变化」——大块边缘的 10–90 宽度对轻度重采样不敏感；
- `contrastP5P95` 从 78 变成 47：重采样把极值抹平了，这是**同一个现象的另一面**，不是内容变了。

最后一行是压缩 JSON（`-Json` 时只输出它），字段：`delta.<指标>.{before,after,delta,pct}`、`votes`、`verdict`、`warnings`。

`meanLuma` 差超过 12、或两图尺寸不同时，会额外打 `注意:` 提示——先解决内容/尺寸一致性，再信指标。

---

## 8. 已踩过的坑（改脚本时别踩回去）

1. **`Graphics.DrawImageUnscaled` 会按图片 DPI 元数据缩放。**
   截图 PNG 带 120 DPI 元数据，`DrawImageUnscaled` 把它当成 1.25 倍尺寸，
   结果只画了 1280×800 到 1600×1000 的画布上，剩下 576000 个像素是空的，`meanLuma` 从 230 掉到 147。
   现在统一用 `Kernel.ToArgb32()` 逐行 `Marshal.Copy` 直拷（非 32bpp 时用 1:1 像素矩形 + `SourceCopy`）。
2. **10%–90% 的基准不能用「±R 窗口内的全局 min/max」。**
   窗口里混进一个近黑像素当最小值，阈值就被拽走，1.5 像素的边能量成 10.8 像素。
   现在窗口收到 ±8 px，跨越点从峰值往外找。
3. **「每条线取最强边缘」有选择偏差。**
   模糊会改变哪条边缘最强，等于两张图测的不是同一个东西。所以另外统计 `edgeWidthAllPx`
   （一条线上所有显著边缘），但它仍不参与判定，判清晰度靠 `laplacianVar`。
4. **标题包含匹配会抓错窗口。** 浏览器标签页标题里出现 `DeskVersion.html` 就中招过。
   现在先要完全相等，退化成包含匹配时 `match.mode` 会写 `fuzzy` 并打 WARN；自动化场景建议加 `-ExactTitle`。
5. **PowerShell 脚本要存 UTF-8 BOM。** 5.1 读无 BOM 的 UTF-8 会按 GBK 解码，中文注释变乱码、直接语法错。
   两个脚本都带 BOM；用编辑器改完记得检查。
6. **别用 `$pid` 当变量名**，它是只读自动变量。脚本里用 `$targetPid` / `$procId`。

---

## 9. 排错

| 现象 | 原因 / 处理 |
|---|---|
| `找不到标题为 'DeskVersion' 的可见窗口` | 应用没起，或窗口标题变了（`-Title` 改成实际标题），或窗口在另一个虚拟桌面 |
| `窗口已最小化（rect -32000,-32000 ...）` | 还原窗口再跑 |
| `可捕获区域太小` | 窗口被裁到屏幕外，或尺寸异常（0 宽），挪回屏幕内 |
| `截图接近全黑` | 锁屏 / RDP 断开 / 全屏遮挡 |
| `laplacianVar=... 极低，画面几乎是纯色` | 截到了纯白加载页，等页面渲染完 |
| `edgeWidthPx` 是 `null` | 画面里没有合格边缘（纯色块/纯文字流），或窗口太窄（`-EdgeInsetPx` 手动调小） |
| 两次测量差得多 | 光标闪烁/动画/内容滚动。多测几次取中位数；或把鼠标移开窗口 |
| `窗口处于最大化状态，宽度由屏幕决定` | 最大化窗口的宽度来自屏幕，跟设计稿宽度没有可比性。要量宽度就先还原窗口 |
| `退化为包含匹配...很可能截错窗口` | 没有标题完全等于 `DeskVersion` 的窗口。确认应用是否起着，或加 `-ExactTitle` 直接报错 |
| `-ExpectWidth` 一直告警但宽度看着正常 | 检查 `expect.note`：是不是「期望×缩放」那条也匹配不上，说明尺寸另有来源 |

---

## 10. 版本

| 项 | 值 |
|---|---|
| measure-sharpness.ps1 | 1.0.0 |
| compare-sharpness.ps1 | 1.0.0 |
| 内核（两脚本共用同一份代码，`KERNEL BEGIN/END` 标出） | 1.0.0 |
| 状态推进 | `task-discipline` / `task-timebox` |

改内核时两个脚本要一起改：`measure-sharpness.ps1` 里的 C# 块会被整段拷进
`compare-sharpness.ps1` 的 `KERNEL BEGIN / KERNEL END` 之间，两边必须逐字相同，
否则同一张图在两边算出的数会不一样。
