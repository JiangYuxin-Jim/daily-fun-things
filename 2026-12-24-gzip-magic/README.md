# 压缩包解剖台 · gzip-magic

把任意 `.gz` 文件拖进浏览器，逐字节拆开给你看：
gzip 头（魔数 / FLG / MTIME / OS / FNAME）、DEFLATE 比特流分几块（stored / fixed / dynamic）、
每块用了多少字面量和多少次回溯、CRC32 与 ISIZE 是否吻合，以及解压出来的原文。

**解压部分不用 `DecompressionStream`、不用 zlib** —— 全是自己写的纯 JS DEFLATE 解码器（含规范霍夫曼码、LZ77 回溯）。

## 解决什么问题

「这个 .gz 到底怎么压的」「为什么 3MB 文件解压在浏览器里就卡死」「FNAME 里居然还藏着原始文件名（泄露信息）」——
平时只能靠 `gzip -l` / `file` 看个大概。这里把容器和比特流摊开：每一块、每个字段都能对上十六进制里的字节。

## 怎么用

直接双击 `index.html`（全程本地，不上传）：
- 点虚线框选文件，或把 `.gz` / `.tgz` 拖进来
- 或者点「载入演示文件」：把本页 HTML 压成 gz 再解剖
- 页面给出：体积对比条（头 / 可选段 / DEFLATE / 尾部）、彩色十六进制（每段颜色对应 RFC 1952 的结构位置）、
  头部字段表、逐块明细、解压结果（文本 / 十六进制两种视图）、「保存解压结果」下载

## 实现要点

- `core.js`：Node 和浏览器通用（UMD 风格）。
  - `parse(bytes)`：RFC 1952 容器解析，按 FLG 位读 FEXTRA / FNAME / FCOMMENT / FHCRC。
  - `inflate(bytes, from, to)`：DEFLATE 解码。`BitReader` 按 LSB 优先读比特；
    规范霍夫曼码用「码长计数 + 首次码 + 逐符号递增」建表，查表时把码字**按位反转**后比对（比特流低位先来）；
    支持 stored(LEN/NLEN 校验) / fixed / dynamic 三种块，LZ77 回溯逐字节复制（支持距离小于长度，即自重叠复制）。
  - `walk(bytes, from, to)`：只走结构不解内容，几 MB 文件也能秒出块列表。
  - `crc32`：自写查表实现（原来写错了掩码 `& 0x1ff` → 必须 `& 0xff`，已由测试抓出）。
- `index.html`：零依赖、无构建。十六进制高亮按 `dataStart / dataEnd` 切段上色；演示文件用原生 `CompressionStream` 现场压（只用于造数据，解压仍是自己写的）。
- `test.js`：拿 Node 自带 `zlib.gzipSync` 造数据对拍 16 项（含全零 50KB、空文件、尾部损坏、手工插入 FNAME）。

## 已知限制

- 不支持多成员（concatenated）gzip 与 FHCRC 校验（FHCRC 只跳过 2 字节，不验）。
- DEFLATE 只解标准 RFC 1951；bzip2/zstd/xz 不解析。
- 结果视图只显示前 200KB 文本 / 前 4KB 十六进制；十六进制只预览前 256 字节。
- 超大文件（> 10MB）在浏览器里会慢（解压是把字节推入普通数组）；`walk` 只是结构预演。
- 解压出错时不会给部分结果（原子的）。

## 实测验证

- `node --check core.js && node --check test.js` 通过
- `node test.js` → `ALL PASS pass=16 fail=0`
  - 与 zlib 对拍：小文本 / 大文本 / 全零 50KB / 空文件 输出逐字节一致
  - 头部 FNAME 解析、非 gzip 抛错、尾部损坏 CRC 告警、blocks 字节加总 = 输出长度
- `.tools/probe.sh` → `PROBE_RESULT=PASS`（index.html 200、core.js 200）

## 来源

自写，无第三方库。RFC 1952 (gzip) / RFC 1951 (DEFLATE) 为规范依据。
