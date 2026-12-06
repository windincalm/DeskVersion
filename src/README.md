# DeskVersion 源码结构

单文件交付，模块化开发。改完跑一遍 `npm run build` 就出成品。

```
src/
  template.html     DOM + 全部 CSS，`<!--APP_SCRIPT-->` 是脚本占位
  app.js            应用主逻辑（状态、场景、交互、持久化）
  lib/
    util.js         纯工具：clamp01 / hexToRgb / rgbToHsv / hsvToRgb / hsvToHex /
                    svgMake / clearSvg / easeInOutCubic
    geometry.js     几何工厂：prism / makeGeometries / buildSurfaceGroups /
                    buildColorGeometry（含 BASE_FACE_COLOR 等常量）
    dim.js          标注绘制：projectBoxBoundsToScreen / addDimArrow /
                    addDimText / drawDimensionSet
build/
  build2.mjs        构建：template + app.js → 内联单文件（可 --minify）
  package.json      npm scripts: build / build:min / serve
  extract-lib.mjs   一次性脚本：把 app.js 里的纯函数抽到 lib（已跑过，留作参考）
  split.mjs         一次性脚本：把老的单文件 HTML 拆成 template + app.js
```

## 改东西时去哪

| 想改什么 | 改哪 |
|---|---|
| 布局、颜色、字号 | `src/template.html` 的 `<style>` |
| 面板结构、按钮 | `src/template.html` 的 `<body>` |
| 新增一种形体 | `src/lib/geometry.js` 的 `makeGeometries` + `SHAPE_DEFS`（app.js 里） |
| 改标注算法 | `src/lib/dim.js` |
| 相机、视图切换、渲染 | `src/app.js` 对应用 `/* ===== */` 分节 |
| 存档、导入导出 | `src/app.js` 的「撤销 / 项目保存」节 |

## 约束

- `lib/*` 里不许碰 DOM、不许读全局状态。要状态就传参。这条守住，模块才不会重新长成屎山。
- 新增依赖先想清楚会不会破坏「单文件、零网络」。
- 构建产物必须过 `build2.mjs` 的残留检查：`type=module 0 / importmap 0 / script 1`。

## 构建

```powershell
cd build
npm run build        # → ../dist/DeskVersion.html
npm run serve        # 本地预览 http://127.0.0.1:8766/DeskVersion.html
```
