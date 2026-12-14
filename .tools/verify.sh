#!/usr/bin/env bash
# 一次性交付校验：语法 + 自测 + 静态探测 + git 同步状态
# 用法: bash .tools/verify.sh <项目目录名>   （相对仓库根，如 2026-12-14-markdown-table）
# 恒返回 0 的是 probe.sh；本脚本返回真实结论：PASS / FAIL，并给出退出码
# 恒返回 0（便于观察），最后一行 VERIFY_RESULT=PASS|FAIL

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/$1"
FAIL=0

cd "$ROOT" || { echo "VERIFY_RESULT=FAIL"; exit 0; }

echo "== 1. 目录 =="
if [ ! -d "$DIR" ]; then echo "  MISSING: $DIR"; echo "VERIFY_RESULT=FAIL"; exit 0; fi
ls "$DIR"

echo "== 2. JS 语法 =="
for f in $(find "$DIR" -maxdepth 2 -name '*.js' | sort); do
  if node --check "$f" >/dev/null 2>&1; then
    echo "  OK   $(basename "$f")"
  else
    echo "  FAIL $(basename "$f")"
    node --check "$f" 2>&1 | head -5
    FAIL=1
  fi
done

echo "== 3. 自测 test.js =="
if [ -f "$DIR/test.js" ]; then
  OUT=$(cd "$DIR" && node test.js 2>&1); RC=$?
  echo "$OUT" | tail -6
  if [ "$RC" = "0" ]; then echo "  TEST_EXIT=0"; else echo "  TEST_EXIT=$RC"; FAIL=1; fi
else
  echo "  (无 test.js，跳过)"
fi

echo "== 4. 静态探测 =="
PROBE=$(bash "$ROOT/.tools/probe.sh" "$DIR" 2>&1)
echo "$PROBE" | sed 's/^/  /'
echo "$PROBE" | grep -q 'PROBE_RESULT=PASS' || FAIL=1

echo "== 5. git 同步 =="
cd "$ROOT" || exit 0
ST=$(git status -sb | head -1); echo "  $ST"
LOCAL=$(git rev-parse HEAD 2>/dev/null)
REMOTE=$(git ls-remote origin main 2>/dev/null | awk '{print $1}')
echo "  local=$LOCAL"
echo "  remote=$REMOTE"
if [ "$LOCAL" != "$REMOTE" ]; then echo "  ⚠️ 本地与远端不一致"; FAIL=1; fi

echo "== 6. 索引 =="
S=$(basename "$1" | cut -c1-10)
grep -q "$S" "$ROOT/README.md" && echo "  README 有 $S" || { echo "  README 缺 $S"; FAIL=1; }
grep -q "$S" "$ROOT/ROADMAP.md" 2>/dev/null && echo "  ROADMAP 有 $S" || echo "  (ROADMAP 无 $S，可选)"

if [ "$FAIL" = "0" ]; then echo "VERIFY_RESULT=PASS"; else echo "VERIFY_RESULT=FAIL"; fi
exit 0
