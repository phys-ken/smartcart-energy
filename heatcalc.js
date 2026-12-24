'use strict';
/* No.5（ボールを落として温度を測る）の計算。生徒用（index.html・heat5.js）と教員用（yobi.html・yobi.js）で共通に使う。
 * 1 回の測定 d ＝ { t: [s], T: [℃ か null], ms: センサーを抜いた時刻, me: 落とし終わって差した時刻, fr: [始め, 終わり]（手で決めた直線の範囲。なければ自動）}
 * 抜いている間（ms〜me）の T は空気や手の温度なので null にしておく */
function heatLine(t, T, a, b) {          // a〜b の最小二乗の直線。{ a: 傾き, b: 切片, at(x) }
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < t.length; i++) if (T[i] != null && t[i] >= a && t[i] <= b) { const x = t[i] - a, y = T[i]; n++; sx += x; sy += y; sxx += x * x; sxy += x * y; }
  const q = n * sxx - sx * sx; if (n < 3 || !(q > 0)) return null;
  const k = (n * sxy - sx * sy) / q, c = (sy - k * sx) / n;
  return { a: k, b: c - k * a, at: x => c + k * (x - a) };
}
// 直線に使う範囲（自動）：前半と後半の傾きがそろう所から終わりまで。
// 差してすぐは、温度計が粒の温度に追いつく途中（手で温まった温度計なら下がりながら追いつく）なので使わない
function autoRange(me, tEnd, fitOf) {
  // 4 分以上測ってあれば 120 秒より後だけを見る（ナリカの記録例は最高温度まで約 50 秒、直線は 150〜300 秒）
  for (let a = me + (tEnd - me >= 240 ? 120 : 60); a <= tEnd - 60; a += 5) {
    const m = (a + tEnd) / 2, f1 = fitOf(a, m), f2 = fitOf(m, tEnd), f = fitOf(a, tEnd);
    if (f && f1 && f2 && f.a < 0 && f1.a < 0 && f2.a < 0 && Math.abs(f1.a - f2.a) < Math.max(0.35 * Math.abs(f.a), 0.03 / 60)) return [a, tEnd];
  }
  return [Math.max(me + (tEnd - me) / 2, Math.min(me + 150, tEnd - 60)), tEnd];
}
// t1＝抜く前 10 秒の平均、t2＝直線を差した時刻まで延ばした値。読めないときは { err }
function heatRead(d) {
  const { t, T, ms, me } = d;
  if (ms == null || me == null) return { err: 'marks' };
  const pre = [], post = []; for (let i = 0; i < t.length; i++) if (T[i] != null) { if (t[i] < ms && t[i] >= ms - 10) pre.push(i); else if (t[i] >= me) post.push(i); }
  if (pre.length < 3) return { err: 'pre' };
  if (post.length < 20) return { err: 'post' };
  const t1 = pre.reduce((s, i) => s + T[i], 0) / pre.length, tEnd = t[post[post.length - 1]];
  const range = d.fr || autoRange(me, tEnd, (a, b) => heatLine(t, T, a, b)), line = heatLine(t, T, range[0], range[1]);
  return { t1, t2: line ? line.at(me) : null, line, range, tEnd, pre0: t[pre[0]] };
}
