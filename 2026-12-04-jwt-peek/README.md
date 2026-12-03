# JWT 窥探镜 · Peek

把一串 JWT 摊在桌上，看清它到底是什么。

## 解决什么问题

调试接口时手边总有一坨 `eyJhbGciOi...` —— 想知道它什么时候过期、谁签的、带没带 admin 权限、
是不是最危险的 `alg: none`，但不想把 token 粘到某台服务器上去解码。
这个工具在浏览器里本地解开，一眼看清。

## 怎么用

1. 双击打开 `index.html`（或 `python3 -m http.server` 后访问，端口随意）
2. 把 token 粘进输入框（带 `Bearer ` 前缀、带引号都行）→ 点「解析」或 `Ctrl/⌘ + Enter`
3. 点「来一份示例」会当场签一个 HS256 token（密钥 `demo-secret`），可以拿它试「验签」

**小惊喜**

- 时间类 claim（`exp` / `iat` / `nbf`）自动翻译成本地时间 + 「还有 1 小时 30 分后过期」这种人话，并根据当前时间染色
- `alg: none`、空签名、`typ` 不是 JWT、`iat` 在未来（时钟偏了）都会亮黄牌
- 签名段如果是 HS256，可以直接输入密钥做**本地 HMAC 校验**，确认「是不是这个密钥签的 / 有没有被改过」
- token 三段用 红 / 蓝 / 紫 上色，和下方 header/payload JSON 颜色对应
- 支持 `index.html?t=<token>` 直接把 token 放进 URL 打开
- 「复制 claim 清单」一键导出 CSV

## 实现要点

- `core.js`：纯函数核心，不依赖 DOM。base64url 解码走 `atob` + `TextDecoder('utf-8')`，中文/emoji payload 不乱码
- 标准 claim 排序：`iss sub aud iat nbf exp jti` 优先，其余按原顺序
- 验签用 WebCrypto `HMAC-SHA256`，用 `crypto.subtle.sign` 重算再对比 base64url 字符串
- `core.js` 同时兼容 CommonJS，所以 `test.js` 可以在 node 里直接跑

## 已知限制

- **解码 ≠ 验签**。工具只解码不验证（HS256 除外），解出来的内容不代表可信
- 只支持 HS256 本地验签；RS256/ES256 需要公钥，暂未实现
- 判断过期用的是**本机时间**，本机时钟不准时判断也会跟着不准
- 不处理 JWE（5 段加密 token）

## 实测验证

```
$ node --check core.js
$ node test.js
✓ parse 三段 token
✓ UTF-8 中文 payload 解码正确
✓ summarize 未过期
✓ summarize 已过期判定
✓ describeClaims 时间注释 + 排序
✓ alg=none 安全告警
✓ 非法输入正确抛错
✓ HS256 本地验签：正确 secret → true，错误 → false
ALL PASS
```

`python3 -m http.server 8937` 后 `index.html` 返回 200。

## 文件

- `index.html` — 界面
- `core.js` — 解析/概览/claim 描述/HS256 验签
- `test.js` — 自检
