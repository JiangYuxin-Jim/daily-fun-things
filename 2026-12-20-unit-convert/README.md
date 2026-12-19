# 量纲换算台 · unit-convert

> 一个输入框，所有单位。10 大类 · 90+ 单位 · 手写算术求值 · 点击即复制。

## 解决什么问题

查换算要么开网页被广告埋、要么用手机计算器一个个敲。这个小工具干三件事：

1. **一个框往上写**：输入 `2*(1+3)`、`1e3`、`2^10` 这样的算式，直接参与换算（内置手写求值器，不用 `eval`）。
2. **全部等值一眼看完**：选好类别，右侧把同类别所有单位一次列出来，**点任意卡片即复制**。
3. **整段文本蒙着来**：把 `10km 到英里等于多少` / `室温 25°C 是华氏几度` / `3.5斤 多少克` 直接粘进去，自动认出「数字+单位」并猜你要换到哪儿。

## 怎么用

**方式一（推荐）：直接打开**

双击 `index.html`，或起个静态服务：
```bash
cd 2026-12-20-unit-convert && python3 -m http.server 8000
# 打开 http://127.0.0.1:8000/
```

**方式二：命令行跑自测 / 当库用**

```bash
node --check core.js
node test.js            # 161 项断言

node -e "const C=require('./core.js');
  console.log(C.convert(C.getCategory('length'), 1, 'km', 'mi'));
  console.log(C.evalExpr('2*(3+4)'));
  console.log(C.parseLoose('100°F'));"
```

### 支持的 10 大类

| 类别 | 代表单位 |
|---|---|
| 📏 长度 | mm cm m km in ft mi 海里 市里 丈 尺 天文单位 光年 |
| ⬛ 面积 | mm² cm² m² 亩 公顷 km² in² ft² |
| 🧊 体积 | mL L m³ 美制加仑 夸脱 品脱 液盎司 英制加仑 |
| ⚖️ 重量 | mg g kg t 斤 两 钱 oz lb 英石 克拉 |
| 🌡️ 温度 | °C °F K（用 zero 偏移表达非线性） |
| 🚀 速度 | m/s km/h mph 节 马赫 |
| 💾 数据 | bit B KB MB GB TB PB（1024 进制） |
| ⏱️ 时间 | ms s min h d 周 月 年 |
| 🎈 压强 | Pa kPa MPa bar atm mmHg psi |
| ⚡ 能量 | J kJ cal kcal kWh eV BTU |

> 温度用「每单位相对 0 点的偏移」`zero` 来统一：`value → base = (v - zero) * factor`。
> 所以 0°C→32°F、-40 摄氏=华氏 这样的非线性也能一套公式走完。

### 别名解析

`resolve('公里')` → 长度/km；`resolve('斤')` → 重量/jin；`resolve('mb')` → 数据/MB；
`resolve('℃')`、`resolve('华氏')`、`resolve('节')` 都认。未知单位返回 `null`。

## 实现要点

- **零依赖纯前端**：`core.js` 一个 UMD 模块，浏览器与 Node 共用同一份引擎（Node 里 `require` 跑 test，浏览器里 `window.UnitCore`）。
- **换算模型**：每个单位是 `{factor, offset}`，`base = (value + offset) * factor`，逆运算 `value = base/factor - offset`。温度类改写为 `zero` 偏移，统一处理。
- **手写表达式求值器**（`evalExpr`）：递归下降解析，支持 `+ - * / ^`、括号、科学计数法、一元正负号；**幂是右结合**（`2^3^2 = 512`，Windows 计算器是左结合，我们按数学惯例选右结合）。不 `eval`、不 `Function`，杜绝任意代码执行。
- **宽松解析** `parseLoose`：正则抓「数字 + 单位串」→ 去掉 `°` 后查别名表 → 猜类别。整段文本逐行处理。
- **自由文本的目标单位猜测**：同行里找另一个能识别的单位；找不到就用各类别的「常用目标」兜底（长度→m、重量→kg、温度→C……）。
- **`☆ 已知限制`**：数据单位走 1024 进制（日常/系统多数如此），未提供 1000 进制的 SI 变体（如 KiB 与 KB 的差异）；时间「月/年」按 30/365 天固定估算。

## 实测验证

- `node --check core.js` / `node --check test.js` 通过
- `node test.js` → **161 项断言全绿**（基本换算、温度、往返一致性、convertAll、别名、表达式求值、parseLoose、格式化、类别完整性）
- `bash .tools/probe.sh <目录>` → `index.html -> 200`、`core.js -> 200`、`PROBE_RESULT=PASS`
- 幂右结合修正记录：初版 `parseFactor` 用 `while` 循环导致 `2^3^2` 算成 64，已改为右递归 `parseFactor()`，`2^3^2=512` 断言通过。

## 文件

```
2026-12-20-unit-convert/
├── index.html   # 界面（类目 chips / 输入框 / 等值卡片网格 / 自由文本区 / 历史）
├── core.js      # 换算引擎 + 表达式求值器（浏览器/Node 共用）
├── test.js      # 161 项断言自测
├── dir.json
└── README.md
```
