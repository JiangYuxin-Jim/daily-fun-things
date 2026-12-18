#!/usr/bin/env bash
# 交卷后自检唯一入口：直接调用 verify.sh，并强制 cwd 为仓库根
# 用法: bash /home/admin/code/daily-fun-things/.tools/check.sh 2026-12-17-json-keysort
# 恒返回 0，看最后一行 VERIFY_RESULT=PASS|FAIL
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || { echo "VERIFY_RESULT=FAIL"; exit 0; }
bash "$ROOT/.tools/verify.sh" "$1"
