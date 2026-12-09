/* cidr-calc 自检脚本：node test.js */
var C = require('./core.js');
var fails = 0, total = 0;
function eq(label, got, want) {
  total++;
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { fails++; console.log('✗ ' + label + '\n   got : ' + g + '\n   want: ' + w); }
  else console.log('✓ ' + label);
}

var r = C.calc('192.168.1.10/24');
eq('network', r.network, '192.168.1.0');
eq('mask', r.mask, '255.255.255.0');
eq('broadcast', r.broadcast, '192.168.1.255');
eq('firstUsable', r.firstUsable, '192.168.1.1');
eq('lastUsable', r.lastUsable, '192.168.1.254');
eq('usable', r.usable, 254);
eq('isHost', r.isHost, true);
eq('reserved', r.reserved, '私有网 (RFC 1918)');

var r2 = C.calc('10.0.0.0/30');
eq('10/30 usable', r2.usable, 2);
eq('10/30 first', r2.firstUsable, '10.0.0.1');
eq('10/30 last', r2.lastUsable, '10.0.0.2');
eq('10/30 isNetworkAddr', r2.isNetworkAddr, true);

var r3 = C.calc('172.16.5.5/255.255.255.0');
eq('dotted mask -> prefix', r3.prefix, 24);
eq('dotted mask network', r3.network, '172.16.5.0');

var r4 = C.calc('1.2.3.4/32');
eq('/32 usable', r4.usable, 1);
eq('/32 first', r4.firstUsable, '1.2.3.4');

var r5 = C.calc('0.0.0.0/0');
eq('/0 total', r5.total, 4294967296);
eq('/0 last', r5.lastUsable, '255.255.255.254');
eq('/0 summarize', C.summarize(0, 0xffffffff >>> 0), ['0.0.0.0/0']);

eq('invalid ip', C.calc('999.1.1.1/24').ok, false);
eq('invalid prefix', C.calc('10.0.0.0/33').ok, false);
eq('non-contiguous mask', C.calc('10.0.0.0/255.0.255.0').ok, false);
eq('leading zero rejected', C.calc('010.0.0.1/8').ok, false);

eq('inRange yes', C.inRange('192.168.1.200', '192.168.1.0/24'), true);
eq('inRange no', C.inRange('192.168.2.1', '192.168.1.0/24'), false);
eq('inRange /31 edge', C.inRange('10.0.0.1', '10.0.0.0/31'), true);

// summarize 往返：完整区间拆分后拼回来应等于原区间
var s = C.summarize(0x0a000001 >>> 0, 0x0a000006 >>> 0);
eq('summarize 10.0.0.1-6 (贪心最优块)', s, ['10.0.0.1/30', '10.0.0.4/31', '10.0.0.6/32']);

var big = C.summarize(0xc0a80000 >>> 0, 0xc0a800ff >>> 0);
eq('summarize whole /24', big, ['192.168.0.0/24']);

console.log('\n' + (fails === 0 ? '全部通过 ' : '失败 ') + (total - fails) + '/' + total);
process.exit(fails === 0 ? 0 : 1);
