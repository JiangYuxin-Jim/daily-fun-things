# 环境变量体检 · env-lint

> Day 37 · 2026-12-06

## 解决什么问题

`.env` 文件看着简单，坑却不少：`export` 前缀某些库不认、`KEY = value` 里等号前的空格被算进键名、
未加引号的值里带空格被截断、值里的 ` #` 被当注释吞掉、同一个键定义了两次后一个悄悄覆盖前一个、
`changeme` 之类的占位值被带进了生产……

这个工具把一份 `.env` 贴进来，**实时逐行体检**，告诉你哪一行有问题、为什么、怎么改，并且能：

- 一键「修复此行」
- 一键生成规范化的 `.env`（统一 `KEY=VALUE`、去掉 `export`、该加引号的加引号）
- 一键生成 `.env.example`（保留键名，抹掉值，放心提交到仓库）
- 一键导出可 `source` 的 shell 片段

**纯前端，内容不会离开浏览器**——毕竟 .env 里全是密钥。

## 怎么用

双击 `index.html`（零依赖零配置），或：

```bash
python3 -m http.server 8931 --directory 2026-12-06-env-lint
# 打开 http://localhost:8931
```

粘贴 `.env` 内容 → 右边看「体检报告」，点「修复此行」逐个修，或切到「规范化」整份复制走。

## 实现要点

- `core.js` 是无 DOM 依赖的纯函数模块，浏览器挂到 `window.EnvLint`，Node 下 `module.exports`，方便自检
- 检查项（代码）：`EXPORT_PREFIX` / `NO_EQ` / `KEY_SPACE` / `KEY_INVALID` / `KEY_LOWER` / `DUP_KEY` /
  `VAL_LEAD_SPACE` / `VAL_SPACE` / `HASH_COMMENT` / `EMPTY_VAL` / `WEAK_SECRET`
- 问题分 `err / warn / info` 三级，`err` 会导致运行出错，`warn` 是隐患，`info` 是风格提示
- 引号解析：`"..."` 支持 `\n`、`\"` 转义，`'...'` 原样；规范化时只给需要的地方加双引号，保证**幂等**（再贴一次结果不变）
- 变量表里识别到 `*SECRET* / *TOKEN* / *KEY*` 等键名自动脱敏（只露首尾），点眼睛才显示
- 示例数据是刻意写的「典型翻车现场」，14 行里能揪出十来个问题

## 已知限制

- 不支持多行值（YAML 那种 `<<EOF` 风格），`.env` 里本身也少见
- 不检测 `$VAR` 变量插值是否指向了未定义的键（不同库行为差异太大）
- 「弱默认值」检测是关键词 + 常见占位词的启发式，会有漏报
- 键名统一转大写是为了照顾 shell 惯例；如果你的框架强制小写键，生成规范化结果前请留意

## 实测验证

```bash
node --check core.js      # 语法通过
node test.js              # 23 passed, 0 failed
python3 -m http.server 8931 --directory .   # index.html 返回 200
```

自检覆盖：11 类问题识别、变量数统计、引号解析、规范化幂等、`.env.example` 不含明文密钥、shell 单引号转义、脱敏函数。
