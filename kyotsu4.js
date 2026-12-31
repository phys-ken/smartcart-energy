'use strict';
/* No.4 の共通実験の画面。班で 1 回、おもりで引いて測り、糸が引く力 F と、床に着いたあとの加速度を読む。
 * F–x：横線を上下に動かすと、その高さ（N）が出る。
 * v–t：横にドラッグして区間を選ぶと、その区間の回帰直線と傾きが出る。タップで解除。
 *   （生徒が使い慣れている video-motion-tracker の「範囲の傾きを測る」と同じ操作・同じ見た目）
 * 平らな所や、どの区間を選ぶかは生徒が決める。
 * 記録・通信・キャリブレーションは app.js のものを使う。記録は S.trials.k4。読む位置は回ごとに t.kF（N）・t.kR（[始め, 終わり] 秒）に残す。 */
const K4AX = { fx: { ...BASE.fx, x0: -0.02, x1: 0.6 }, vt: { ...BASE.vt, x1: 2.0, dx: 0.2, y1: 1.0, dy: 0.2 } };
const K4GRAB = 44;   // 横線をつかめる幅（px）
// 止まったあとの記録で横軸が 2 倍に広がらないように、軸は動いている間（＋0.1 秒）の点で決める
function k4End(t) { let e = t.V.length - 1; while (e > 0 && Math.abs(t.V[e]) < 0.03) e--; return Math.min(t.V.length, e + Math.round(0.1 * RATE)); }
// 選んだ区間の点に直線を当てる（最小二乗）。点が 3 つより少なければ null
function k4Fit(t) {
  if (!t.kR) return null;
  const lo = Math.min(...t.kR), hi = Math.max(...t.kR), I = []; t.T.forEach((q, i) => { if (q >= lo && q <= hi) I.push(i); });
  if (I.length < 3) return null;
  const mt = I.reduce((s, i) => s + t.T[i], 0) / I.length, mv = I.reduce((s, i) => s + t.V[i], 0) / I.length;
  let a = 0, b = 0; for (const i of I) { a += (t.T[i] - mt) * (t.V[i] - mv); b += (t.T[i] - mt) ** 2; }
  return { a: a / b, at: q => mv + a / b * (q - mt) };
}

function redrawK4() {
  const t = trial() || { T: [], X: [], F: [], V: [] }, a = fitCanvas($('cvK1')), b = fitCanvas($('cvK2')), ok = t.T.length > 2 && !recording;
  const e = k4End(t), afx = zoomed('k1', axes(K4AX.fx, t.X.slice(0, e), forceForAxis(t))), avt = zoomed('k2', axes(K4AX.vt, t.T.slice(0, e), t.V));
  mapK1 = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, t.X, t.F, { ...SCREEN, ...afx, color: COLORS.F, dots: true });
  mapK2 = drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, t.T, t.V, { ...SCREEN, ...avt, color: COLORS.v, lw: 2.4, dots: true });
  $('tabs4').querySelectorAll('button').forEach(x => { x.disabled = !!recording; });
  let fit = null;
  if (ok) {
    if (t.kF == null) t.kF = 0;
    const g1 = a.g, m1 = mapK1, y = m1.Y(t.kF);
    if (y >= m1.T - 1 && y <= m1.B + 1) {
      g1.strokeStyle = SCREEN.ink; g1.lineWidth = 1.8; g1.setLineDash([7, 5]); g1.beginPath(); g1.moveTo(m1.L, y); g1.lineTo(m1.R, y); g1.stroke(); g1.setLineDash([]);
      g1.save(); g1.shadowColor = 'rgba(0,0,0,.3)'; g1.shadowBlur = 5; g1.shadowOffsetY = 1; g1.fillStyle = '#fff'; g1.beginPath(); g1.arc(m1.R - 20, y, 14, 0, 7); g1.fill(); g1.restore();
      g1.strokeStyle = SCREEN.ink; g1.lineWidth = 2; g1.beginPath(); g1.arc(m1.R - 20, y, 14, 0, 7); g1.stroke();
    }
    if (t.kR) {
      const g = b.g, m = mapK2, lo = Math.min(...t.kR), hi = Math.max(...t.kR); fit = k4Fit(t);
      g.save(); g.beginPath(); g.rect(m.L, m.T, m.R - m.L, m.B - m.T); g.clip();
      g.fillStyle = 'rgba(30,91,198,.12)'; g.fillRect(m.X(lo), m.T, m.X(hi) - m.X(lo), m.B - m.T);
      g.strokeStyle = COLORS.v; g.lineWidth = 1.2; g.setLineDash([4, 3]);
      for (const q of [lo, hi]) { g.beginPath(); g.moveTo(m.X(q), m.T); g.lineTo(m.X(q), m.B); g.stroke(); }
      if (fit) { g.strokeStyle = SCREEN.ink; g.lineWidth = 2.6; g.setLineDash([8, 5]); g.beginPath(); g.moveTo(m.X(lo), m.Y(fit.at(lo))); g.lineTo(m.X(hi), m.Y(fit.at(hi))); g.stroke(); }
      g.restore();
    }
  } else if (waiting()) waitNote(a);
  else if (!t.T.length && !recording && !connected) { a.g.fillStyle = '#5e6670'; a.g.font = '700 20px "BIZ UDPGothic","Hiragino Sans",sans-serif'; a.g.textAlign = 'center'; a.g.fillText('未接続', a.w / 2, a.h * 0.45); a.g.textAlign = 'left'; }
  $('k4F').textContent = ok ? f2z(t.kF) : '—';
  $('k4a').textContent = fit ? f2z(fit.a).replace('-', '−') : '—';
}

(() => {
  const at = (cv, e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // grab(押した所) は、動かす関数を返す（つかめなければ null）。離したときは drop。2 本目の指が触れたら（拡大）、元に戻す
  function draggable(cv, grab, drop) {
    let move = null, id = null, p0 = null;
    cv.addEventListener('pointerdown', e => {
      const t = trial(); if (move || !t || recording || t.T.length < 3) return;
      const p = at(cv, e), keep = { kF: t.kF, kR: t.kR }; move = grab(t, p); if (!move) return;
      p0 = p; id = e.pointerId; try { cv.setPointerCapture(id); } catch (_) {}
      cancelDrag = () => { if (!move) return; Object.assign(t, keep); move = null; redraw(); };
    });
    cv.addEventListener('pointermove', e => { if (move && e.pointerId === id) { move(at(cv, e)); redraw(); } });
    const end = e => { if (move && e.pointerId === id) { move = null; if (drop) drop(trial(), p0, at(cv, e)); save(); redraw(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  draggable($('cvK1'), (t, p) => {
    const dy = mapK1.Y(t.kF) - p.y; if (Math.abs(dy) > K4GRAB) return null;   // 押した所と線のずれを保ったまま動かす（つかんだ瞬間に跳ばない）
    return q => { t.kF = +Math.min(mapK1.iy(mapK1.T), Math.max(mapK1.iy(mapK1.B), mapK1.iy(q.y + dy))).toFixed(3); };
  });
  draggable($('cvK2'), (t, p) => {
    const sec = q => +Math.min(t.T[t.T.length - 1], Math.max(0, mapK2.ix(Math.min(mapK2.R, Math.max(mapK2.L, q.x))))).toFixed(3), s = sec(p);
    return q => { if (Math.abs(q.x - p.x) >= 6) t.kR = [s, sec(q)]; };
  }, (t, p, q) => { if (Math.abs(q.x - p.x) < 6) t.kR = null; });   // ほとんど動かさずに離したら（タップ）、選択を解除
  const tabs = $('tabs4').querySelectorAll('button');
  const mark = () => tabs.forEach(b => b.setAttribute('aria-selected', b.dataset.t === (S.tab4 || 'k')));
  tabs.forEach(b => b.onclick = () => { if (recording || S.tab4 === b.dataset.t) return; S.tab4 = b.dataset.t; save(); openPrint(4); mark(); updateTool(); });
  new MutationObserver(mark).observe(document.body, { attributes: true, attributeFilter: ['data-p', 'class'] }); mark();
})();
