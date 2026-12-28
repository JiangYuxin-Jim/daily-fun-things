# 代理规则判官 · pac-rules

贴一份 PAC 简写规则 + 一个网址，**当场判出这条网址走代理还是直连**，
逐行给出「哪条命中 / 为什么没中 / 后面为什么不用看了」的 trace。
纯本地、零依赖、不 eval 任何字符串。

## 解决什么问题

配 SwitchyOmega / Clash / gfwlist 的 PAC 规则，最容易出的错是：

- 规则顺序写反了（宽规则在前把窄规则全挡了，加了白名单没用）
- 白名单 `@@` 忘了放前面
- 正则写错、CIDR 写错、重复写了两条
- 某个网址到底走了哪条，光看规则猜不出来

真实 PAC 是浏览器 exec 一段 JS；这里不跑 JS，而是把常见写法翻译成规则，
**按 PAC 语义从上往下扫**，并且把扫描过程摊开给你看。

## 怎么用

直接双击 `index.html`：

1. 左侧文本框里是规则（已带一份示例），一行一条
2. 填一个网址，点「判定」或按 Enter
3. 右侧出结果：`🔀 走代理` / `➡ 直连 DIRECT` 徽章 + 命中行 + 扫描 trace 表
4. 也可以「批量判定」：在下方文本框贴多个网址（空格/换行分隔），出汇总表
5. 左下「规则体检」实时标出重复规则、无效正则、被父域规则覆盖的子域规则等

### 规则语法

| 写法 | 含义 |
|---|---|
| `\|\|example.com` | 域后缀命中：`example.com` 及其所有子域 |
| `\|http://internal.corp/` | URL 前缀命中 |
| `example.com` | 子串命中（URL 里出现这几个字就算） |
| `/^https?:\/\/ads?\./` | 正则，大小写不敏感 |
| `*.cdn.test` | 通配符（`*` 任意、`?` 单字符），匹配 host 或 URL |
| `10.0.0.0/8` | CIDR，按 IP 字面匹配（不做 DNS） |
| `sub.example.com:8443` | 带端口的域匹配 |
| `@@\|\|safe.com` | 白名单：命中即 **直连并停止扫描** |
| 行尾 `@direct` | 这条命中时指定直连 |
| 行尾 `@proxy=http://127.0.0.1:7890` | 指定代理地址 |
| 行尾 `@socks` | 指定 SOCKS |
| `!` / `#` / `//` 开头 | 注释，忽略 |

### 判定语义（对齐真实 PAC）

1. **从上往下扫**，第一条命中的普通规则说了算，后面的全部标记为「被抢先命中」
2. 白名单 `@@` 一旦命中 → 立刻直连，停止扫描（后面的标记为「白名单已短路」）
3. 都没命中 → 走默认直连
4. 带端口限定的规则，端口不符会自动跳过（并显示理由）

## 实现要点

- **core.js 零依赖**：UMD 包装，`node` 和浏览器都能直接 require/引入
- **parseUrl**：手工拆 `scheme / host / port / path`，剥 userinfo、支持 `[IPv6]`、
  scheme 缺失时 http→80 / https→443 补默认端口
- **parseRule**：先切出行尾 `@动作`，再认 `@@` 白名单，再按 `||` / `|` / `/正则/` / 通配 / CIDR 分类
- **matchRule**：按 kind 分派。suffix 做「等于 或 以 .d 结尾」判断；
  CIDR 用 32 位位运算；通配符/正则走 `RegExp` 缓存（同一 pattern 只编译一次）
- **evaluate**：扫规则 → 命中白名单立刻短路返回 → 命中普通规则记 winner 并把余下规则标 skipped
- **lintRules**：揪无效正则（try/catch 编译）、空规则值、重复规则、被父域 `||` 覆盖的子域规则
- 交互用原生 DOM 拼字符串 + `esc()` 转义，无框架、无 innerHTML 注入风险

## 已知限制

- 只做「简写规则」，**不执行完整 PAC 的 JavaScript**：`dnsDomainIs`、`shExpMatch` 之外的
  自定义函数、`return "PROXY a; PROXY b"` 这种多级回退链、`isInNet` 之外的网络函数都不支持
- **不做 DNS 解析**：规则写域名、网址填 IP（或反过来）不会推断关系；CIDR 只命中字面为 IP 的 host
- 端口为空时按 scheme 补默认（http 80 / https 443）；自签或非常规端口不在默认值内
- 正则不支持 `/pattern/flags` 里的 flags（统一按 `i` 大小写不敏感处理）
- 体检只做「同 kind 同值重复」「被父域覆盖」两类简单遮蔽检测，
  不做通用的「这条规则是否永远不可能命中」的完备判定
- 不校验规则的先后顺序是否最优，只如实呈现扫描顺序

## 实测验证

- `node --check core.js` 通过
- `node test.js`：**42 项断言全过**。涵盖：
  - parseUrl：scheme / host / 默认端口 443 / 显式端口剥离 / path
  - 行号定位：`||example.com` 命中第 3 行、白名单命中第 2 行
  - 白名单 `@@` 命中 → direct 且 trace 带 skipped 标记
  - 前缀 / 正则（命中与不命中）/ 通配符（`*.cdn.test` 命中 `img.cdn.test` 但不中裸域）
  - CIDR `10.0.0.0/8` 命中与不命中
  - 端口限定：单独规则命中 8443、端口不符不命中、端口不符落到父域规则
  - `@direct` 动作、无命中走默认、动作描述解析（direct/socks/proxy=addr/裸地址）
  - 首条命中即停、被抢先的后面规则标 skipped
  - parseCidr 的 base/mask 位运算值
  - 体检：揪出重复 / 无效正则 / 被父域覆盖
  - 批量 evaluateMany 3 条结果
- `bash .tools/probe.sh` → `PROBE_RESULT=PASS`（index.html / core.js 均 200）
