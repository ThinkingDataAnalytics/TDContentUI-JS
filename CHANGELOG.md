# Content UI SDK 更新日志

## v1.0.2 (2026-12-28)

- 修复通过 jsDelivr 或 UNPKG 的包名地址加载 SDK 时报 `exports is not defined`、无法使用 `window.TDContentUI` 的问题。两个 CDN 默认加载 `td-content-ui.umd.min.js`，`main` 继续指向 CommonJS 入口。

## v1.0.1 (2026-12-25)

- 支持通过 npm 安装 `thinkingdata-content-ui`，可单独调用或配合 Web Strategy 展示弹窗。

## v1.0.0 (2026-12-16)

- Web / WebView 支持居中和底部的图片、图文弹窗，以及可配置底部业务按钮的 HTML 弹窗。
- 支持单条展示（默认）、排队和叠放，队列最多等待 10 条，叠放最多 5 层。
- 支持加载提示和图片加载失败时的占位图，并提供展示、点击、关闭和错误回调。
- 提供 UMD、CommonJS、AMD、ESM 构建及 TypeScript 类型声明。接入方式见 [README](README.md)。
