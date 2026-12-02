# 贴纸工厂 · Paste to Table

## 解决什么问题

调试接口、看日志、扒聊天记录时，手里常有一坨 JSON —— 但外面还裹着一层
`GET /api/xxx`、`trace: ...`、复制时多带的引号或省略号。想把它贴进文档、
粘贴到表格里，就得手动删壳、对齐、补列，尤其是数组中某些对象字段不一致的时候。

这个工具做一件事：**从任意文本里揪出 JSON 片段，整理成 Markdown 表格或 CSV。**

- 整体是合法 JSON → 直接解析
- 不是 → 逐字符扫描，找出顶层 `{...}` / `[...]` 片段逐个解析
- 字段不齐 → 取并集做列，缺失留空；`null` 显示 `—`
- 嵌套数组 → `a, b`；嵌套对象 → 内联 JSON；值里的 `|` 自动转义，表格不会崩
- `{"1": {...}, "2": {...}}` 这种「id → 对象」的 map 自动摊成多行，原 key 进 `_key` 列

## 怎么用

直接用浏览器打开 `index.html`（零依赖、无网络请求）。

1. 把 JSON / 日志 / 接口返回粘进左边
2. 右边切 `Markdown` / `CSV` / `预览` 三种视图
3. 点「复制」拿走

也可在 Node 里用：

```js
const T = require('./tidy.js');
T.tidy(text).out;     // Markdown 表格
T.toCsv(text);        // CSV（带正确的引号转义）
T.tidy(text, { header: false }).out;  // 不要表头
```

## 实现要点

- `tidy.js` 是纯函数 UMD 模块：浏览器挂 `window.TidyGen`，Node 可 `require`
- 扫描器带字符串状态机（处理引号、反斜杠转义），不会把字符串里的 `{` 当结构
- 列顺序保持首次出现顺序；数组行按 `#1`、`#2` 自动编号成列
- 表格单元格转义：`|` → `\|`，换行折叠成空格；CSV 走标准 RFC 4180 引号规则

## 已知限制

- 只处理「平坦 + 一层嵌套」的展示，深层嵌套对象会以内联 JSON 字符串出现，不会展开成多级表头
- 不解析 JSON5 / 带注释 / 单引号的类 JSON
- 超长输入（> 数万行）没有虚拟滚动，浏览器里可能卡顿

## 实测验证

```
$ node --check tidy.js   # 通过
$ node test.js
PASS  cols / rows / pipe escaped / missing -> empty
PASS  fragment count / array kept / array cell text
PASS  map -> rows / _key col / null cell
PASS  csv quote / bad input count / bad input warns
ALL GOOD ✅   （13 项全过，含「文本中夹带 JSON 片段」「坏输入不抛异常」等边界）
```

静态服务探测：`index.html` 与 `tidy.js` 均返回 200。
