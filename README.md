# DeskVersion

机械制图视图工具：把三维形体投影成第一角三视图，也能把三视图拿去核对实物。单文件离线运行，不联网、不起服务。

![界面](docs/images/ui.png)

## 能做什么

- **六种基本形体** + 基本体叠加组合，实时看三维
- **六个标准视向**（主/俯/左/右/仰/后），一键对齐
- **三种投影**：灭点透视 / 斜二测 / 正等轴测（后两者是正交平行投影）
- **内嵌四小窗**：主视图、俯视图、左视图、当前视向，点一下切到主画面
- **二维标准视图** + 总体尺寸标注（长/高/宽，单位可调）
- **标准工程图纸**：第一角布局，主/俯/左三视图 + 标题栏，可导出 PNG
- **透视看内部**：半透明 + 虚线轮廓，能看见背面棱线
- **测量**：点模型上两点，直接读毫米距离
- **逐面涂色**、**固定与变换**、**撤销/重做**、**工程导入导出**

![正等轴测](docs/images/isometric.png)
![三视图图纸](docs/images/three-views.png)

## 运行

### 方式一：直接下载单文件

仓库里的 `dist/DeskVersion.html` 就是完整程序，三维引擎、控件、样式、图标全部内联在里面。
双击用 Chrome / Edge 打开即可，不需要安装任何东西，也不需要网络。

### 方式二：桌面版（Windows）

`launcher/` 下是 WebView2 宿主的源码。编译后在本地跑成独立窗口，任务栏图标是程序自己的立方体。

## 从源码构建

前置：Node.js 18+、.NET Framework 4.8（Windows 自带 `csc.exe`）。

```powershell
cd build
npm install
npm run build          # → ../dist/DeskVersion.html
npm run serve          # 本地预览 http://127.0.0.1:8766/dist/DeskVersion.html
```

桌面版宿主：

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy.ps1
```

`deploy.ps1` 会依次：构建单文件 → 铺到 `D:\080821\DeskVersion` → 编译 WebView2 宿主 → 建桌面快捷方式。路径写在脚本顶部，改一行就行。

## 目录

```
src/
  template.html      DOM + 全部 CSS
  app.js             应用装配：场景、相机、渲染循环、存档
  core/extend.js     扩展内核：功能注册 / 工具路由 / 服务注入
  features/          功能模块，一个文件一个
  lib/               纯逻辑：几何、工具函数、标注绘制
build/               构建脚本（build2.mjs / deploy.ps1 / serve.mjs）
launcher/            WebView2 宿主源码 + 依赖 DLL
dist/                构建产物
test/                冒烟测试（22 项）
docs/                架构、路线图、审计报告
tools/               一次性脚本与测量工具
```

## 加一个功能

新建 `src/features/xxx.js`，调 `registerFeature()` 注册，再在 `features/index.js` 加一行 import。
按钮、快捷键、指针事件、Esc 退出都由内核接管，`app.js` 一行不用改。

`src/features/measure.js` 是现成的样板，156 行，包含自己的图层和提示文案。

细节见 [src/ARCHITECTURE.md](src/ARCHITECTURE.md)。

## 路线

现在能看三视图，目标是**图纸 ↔ 模型双向**：

1. 草图 → 拉伸成实体（让"自己画三维"成立）
2. 离线投影 + SVG/DXF 导出（让"出标准图纸"成立）
3. 导入矢量图纸 → 重建三维
4. 导入位图图纸 → 重建三维

每阶段的零件、风险、验收标准在 [docs/ROADMAP.md](docs/ROADMAP.md)。

其中最难的一条已经写在那儿了：三视图到三维是**不适定问题**，同样的三视图可能对应多个实体，虚线缺失时歧义更多。那一步不该承诺全自动。

## 已知问题

- WebView2 宿主在 125% 缩放下，窗口物理宽度与 CSS 视口存在固定比例差，右侧面板会被裁掉约 60px。临时办法是把窗口拉宽。彻底解决要换 WPF 宿主或自己承载 `CoreWebView2Controller`
- 尺寸标注只有总体长/高/宽，缺单段尺寸、直径、半径、角度
- 没有布尔运算，挖孔开槽这一类做不了

## 技术栈

Three.js 0.160（构建时内联）、原生 ES Module、esbuild 打包、WinForms + WebView2 桌面外壳。
没有框架，没有运行时依赖，产物是一个 HTML 文件。

## 许可证

MIT，见 [LICENSE](LICENSE)。
