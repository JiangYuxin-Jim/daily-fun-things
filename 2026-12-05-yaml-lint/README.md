# YAML 摆正镜 · Lint

一个零依赖的**本地 YAML 校验 + 摆正器**。粘贴一段 YAML，立刻得到：

- **真报错**：哪一行结构不对、哪一行 Tab 缩进、哪一行多文档分隔符被忽略
- **类型着色树**：字符串 / 数字 / 布尔 / null / 嵌套一眼分清
- **一键摆正**：规范成 2 空格缩进、统一引号与块标量写法
- 顺手给出 **JSON 视图** 和结构统计（映射 / 序列 / 标量数 / 最大深度）

## 解决什么问题

改 K8s 清单、GitHub Actions、docker-compose 时，YAML 报错经常只说「某处缩进不对」，
不告诉你在哪。这个工具自己写了一个小 YAML 解析器，逐行给出问题位置，
并且能把格式混乱的配置一键整理成统一风格。

## 怎么用

纯前端，零依赖：

```bash
# 方式一：直接双击 index.html
# 方式二：起个静态服务
python3 -m http.server 8931 --directory .
# 打开 http://127.0.0.1:8931
```

- 左侧粘贴 YAML → 右侧实时刷新
- 右侧三个标签：**树** / **规范 YAML** / **JSON**
- 点 **摆正**（或 `Ctrl/⌘ + Enter`）把输入替换成规范化版本
- 点 **示例** 看一份带注释、序列、折叠块标量的演示配置

核心逻辑也能在 Node 里直接用：

```js
const Y = require('./core.js');
const r = Y.parse(src);      // { value, errors:[{line,msg}], warnings }
Y.stringify(r.value);        // 规范化 2 空格缩进 YAML
Y.stats(r.value);            // { maps, seqs, scalars, maxDepth }
```

## 实现要点

- 自写行级分词：去注释（识别引号内 `#`）、算缩进、跳过空行
- 递归下降：`parseBlock` → `parseMap` / `parseSeq`，按缩进决定归属
- 支持流式 `[a, b]` `{k: v}`、块标量 `|`（保留换行）与 `>`（折叠成一行）
- 标量类型推断：number / bool / null / string，并回写时自动加引号防止歧义（如 `"true"`）
- `stringify(parse(x))` 已验证幂等（round-trip 测试）

## 已知限制

- **不支持** YAML 锚点/别名 `&` `*`、标签 `!!str`、多文档（`---` 后续内容会被忽略并提示）
- 复杂键（`? key`）、流式值跨行、合并键 `<<` 暂不支持
- 引号内转义按 JSON 规则处理，YAML 特有的 `\x` `\uFFFF` 等未完整覆盖
- 报错行号基于「去空行去注释」后的物理行，个别边缘情况可能偏差一行

## 实测验证

```
$ node --check core.js          # 语法通过
$ node test.js                  # 11 项全过
  ✓ 基础映射 / 嵌套映射 / 块序列 / 顶层对象序列 / 流式数组与对象
  ✓ 块标量 |  / 折叠标量 >  / 序列项嵌套 / 坏行不崩 / round-trip 幂等 / 结构统计
$ curl http://127.0.0.1:8931/index.html   → 200
$ curl http://127.0.0.1:8931/core.js      → 200
```

## 技术栈

HTML / CSS / 原生 JS，零依赖，离线可跑。
