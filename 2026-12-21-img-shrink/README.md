# 图片减肥台 · img-shrink

> 拖进去就瘦：纯本地批量压缩图片，一眼看清每张省了多少。

## 解决什么问题

发微信、传附件、往网站放图，总卡在「图片太大」。装 Photoshop 太重，在线压缩站又把图传到别人服务器上。
这个工具把压缩留在自己浏览器里：拖进图片 → 选格式/尺寸/质量 → 立刻看到每张「原始 → 压缩后」和节省百分比 → 一键下载。
全程零上传、零依赖、离线可用（双击 `index.html` 即可）。

## 怎么玩

1. 把 JPG/PNG/WebP 拖进虚线框（或点击选择），支持一次多张。
2. 选输出格式：
   - **WebP**（最省，现代浏览器都认）
   - **JPEG**（兼容性最好）
   - **PNG**（无损，质量滑块无效）
3. 选缩放方式：
   - **按比例**：填保留百分比（50 = 缩到一半）
   - **按最长边**：填上限像素（如 1600），长边超出才缩
4. 拖质量滑块（5~100），点「开始压缩」。
5. 表格里逐张显示：缩略图、尺寸（新/原）、原始大小、压缩后大小、节省百分比 + 进度条。
6. 点每行「下载」保存单张（文件名自动换成 `.webp` / `.jpg` / `.png`）。

## 实现要点

- `core.js` 是纯函数层（不碰 DOM/Canvas），node 里可直接测：
  - `fitLongEdge(w,h,maxEdge)` / `scaleByPercent(w,h,pct)` / `targetSize(w,h,{percent,maxEdge})`：等比缩放 + 四舍五入 + 1px 下限 + 顺序收口。
  - `fmtBytes` / `savedPct` / `pctText`：体积格式化（B/KB/MB/GB）、节省百分比、带符号文本。
  - `estimateBytes(w,h,mime,quality)`：无真实编码时的量级预估（PNG 与质量无关，WebP 比 JPEG 小）。
  - `drawToCanvas` / `canvasToBlob` / `compressOnce`：画布缩放 + `toBlob` 编码（支持逐级折半的 `stepwise` 降锯齿）。
  - `summarize(items)`：一批结果的账本（成功/失败/总原始/总压缩后/省下/变化最大的一张）。
  - `findQuality(encode, targetBytes)`：二分找最高 quality 使体积 ≤ 目标（为「目标体积」模式预留）。
  - `parseTargetSize('300k'|'1.5MB'|'800000')` / `outName` / `isUpscale`。
- **EXIF 方向**：`canvas` 缩放时浏览器会按解码方向绘制，所以输出是正的；本版本不做 EXIF 读取。
- 逐张串行处理（共享一块 canvas），避免并发互相覆盖；失败项单独记 `error` 不影响其他图。
- 所有 `<img src>` 都是运行时 blob URL，静态探测脚本的正则不会误抓。

## 已知限制

- **仅图片**（`image/*`），不接受 PDF/SVG（SVG 走 canvas 会栅格化，没做）。
- 不读取也不保留 EXIF（拍摄时间/相机信息会丢）。
- 没有「目标体积」的 UI 入口（`findQuality` 已在 core 里并且有测试，界面暂未接）。
- 超大图（>8000px）可能吃内存，浏览器标签页要留够内存。
- PNG 输出对质量滑块无效（无损编码），只是尺寸缩放能减小体积。
- 批量下载是逐张点，没有打包 zip。

## 实测验证

- `node --check core.js` / `node --check test.js` → 通过。
- `node test.js` → `✓ 图片减肥台自测通过：94 项断言`（覆盖尺寸推算、字节格式化、节省百分比、估算、输出名、账本汇总、quality 二分（异步）、目标体积解析、drawToCanvas 沙箱、编码失败 reject）。
- `.tools/probe.sh` → `index.html -> 200`、`./core.js -> 200`、`PROBE_RESULT=PASS`。

## 文件

- `index.html` — 界面与交互（拖放、控件、结果表、下载）
- `core.js` — 纯函数层
- `test.js` — 无框架自测
- `dir.json` — 索引元数据
