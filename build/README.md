# build 目录约定

这里只放**活跃的构建脚本**。一次性脚本和历史产物不许再往这扔。

| 文件 | 用途 |
|---|---|
| `build2.mjs` | 唯一构建入口：`src/template.html` + `src/app.js`(含 lib/core/features) → `dist/DeskVersion.html` |
| `serve.mjs` | 本地预览服务器（测试用，不进交付物） |
| `deploy.ps1` | 一键部署：构建 → 铺 D 盘 → 重编 exe → 刷图标 |
| `pack-ico.mjs` | 多尺寸 PNG 打包成 .ico |
| `check-size.mjs` | 看 bundle 里谁在撑体积 |
| `package.json` | `npm run build` / `build:min` / `serve` |

## 目录去哪了

- `../src/` 源码（唯一真源，不要再手改生成物）
- `../tools/` 一次性脚本：拆文件、抽函数、套补丁。用完不改，留作追溯
- `../archive/` 历史产物：旧单文件构建、实验 demo、探针页
- `../docs/` 架构、路线、审计报告归档
- `../dist/` 构建产物
- `../test/` 冒烟测试

## 铁律

1. 改代码只改 `src/`。`dist/*.html` 是产物，手改会在下次构建时被覆盖。
2. 新增构建脚本先问一句“是不是一次性的”，一次性的放 `tools/`。
3. 每次改完跑 `npm run build` + 打开 `../test/smoke.html`，全绿再 `deploy.ps1`。
