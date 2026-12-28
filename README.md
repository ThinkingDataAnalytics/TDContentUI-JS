# thinkingdata-content-ui

Web 和 WebView 使用的模板 UI SDK，提供图片、图文和 HTML 弹窗。无运行时依赖，内置 TypeScript 类型声明。

```sh
npm install thinkingdata-content-ui
```

## 展示弹窗

在浏览器中等待 `document.body` 可用后调用 `show`。

```js
import { contentUI } from 'thinkingdata-content-ui';

const handle = contentUI.show({
  template: { id: 'modal_image_text', version: 1 },
  data: {
    title: '欢迎回来',
    body: '查看今天的新内容',
    buttons: [{ id: 'close', text: '知道了', action: { type: 'DISMISS' } }],
  },
});

// 也可以主动调用 handle.close() 关闭弹窗。
```

CommonJS 可通过 `const { contentUI } = require('thinkingdata-content-ui')` 使用同一接口。
使用脚本标签时加载包内的 `td-content-ui.umd.min.js`，通过 `window.TDContentUI.contentUI` 调用。从 v1.0.2 起，jsDelivr 和 UNPKG 在省略文件路径时默认加载此文件。
AMD 加载器使用 `td-content-ui.amd.min.js`。

## 与 Web Strategy 配合

Strategy 从浏览器全局对象读取展示接口。在初始化 Strategy 之前注册模块。

```js
import * as TDContentUI from 'thinkingdata-content-ui';

window.TDContentUI = TDContentUI;
```

只调用 Content UI 时无需注册全局对象。服务端渲染项目请在浏览器中注册和展示。

## ????

?? Node.js 20 ??????????????????????

```sh
npm ci --include=dev
npm test
npm run build:release
```
