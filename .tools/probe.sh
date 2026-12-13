#!/usr/bin/env bash
# 静态探测脚本：起服务 -> 取端口 -> 逐个 curl -> 关服务
# 恒返回 0（由调用者读输出判断），最后打印 PROBE_RESULT
DIR="$1"
cd "$DIR" || { echo "CD_FAILED"; exit 0; }

nohup python3 -u -m http.server 0 --bind 127.0.0.1 > /tmp/srv.log 2>&1 &
SRVPID=$!
sleep 1.5

PORT=$(grep -o 'port [0-9]*' /tmp/srv.log | grep -o '[0-9]*' | head -1)
echo "SRVPID=$SRVPID PORT=$PORT"

if [ -z "$PORT" ]; then
  echo "PROBE_RESULT=NO_PORT"
  echo "--- srv.log ---"; cat /tmp/srv.log
  kill "$SRVPID" 2>/dev/null || true
  exit 0
fi

FILES="index.html"
EXTRA=$(grep -o 'src="[^"]*"\|href="[^"]*\.css"' index.html | sed 's/.*="//;s/"//' | grep -vE '^(https?:)?//' | grep -v '^#' || true)
[ -n "$EXTRA" ] && FILES="$FILES $EXTRA"

FAIL=0
for f in $FILES; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/$f" || echo 000)
  echo "  $f -> $CODE"
  [ "$CODE" != "200" ] && [ "$CODE" != "301" ] && FAIL=1
done

kill "$SRVPID" 2>/dev/null || true
if [ "$FAIL" = "0" ]; then echo "PROBE_RESULT=PASS"; else echo "PROBE_RESULT=FAIL"; fi
exit 0
