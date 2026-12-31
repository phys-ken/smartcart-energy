'use strict';
/* No.4 の共通実験の画面。班で 1 回、おもりで引いて測り、糸が引く力 F と、床に着いたあとの v–t の傾きを読む。
 * F–x：横線を上下に動かすと、その高さ（N）が出る。v–t：点 A・B を左右に動かすと、その時刻と速さが出る。
 * 平らな所や下り坂がどこかは生徒が決める。傾きは計算して出さない。
 * 記録・通信・キャリブレーションは app.js のものを使う。記録は S.trials.k4。読む位置は回ごとに t.kF（N）・t.kA・t.kB（点の番号）に残す。 */
const K4AX = { fx: { ...BASE.fx, x0: -0.02, x1: 0.6 }, vt: { ...BASE.vt, x1: 2.0, dx: 0.2, y1: 1.0, dy: 0.2 } };
const K4GRAB = 44;   // つかめる幅（px）
// 止まったあとの記録で横軸が 2 倍に広がらないように、軸は動いている間（＋0.1 秒）の点で決める
function k4End(t) { let e = t.V.length - 1; while (e > 0 && Math.abs(t.V[e]) < 0.03) e--; return Math.min(t.V.length, e + Math.round(0.1 * RATE)); }
function k4Init(t) { if (t.kF == null) t.kF = 0; const n = t.T.length - 1; if (t.kA == null) t.kA = 0; if (t.kB == null) t.kB = Math.min(n, Math.round(0.2 * RATE)); t.kA = Math.min(t.kA, n); t.kB = Math.min(t.kB, n); }

function redrawK4() {
  const t = trial() || { T: [], X: [], F: [], V: [] }, a = fitCanvas($('cvK1')), b = fitCanvas($('cvK2')), ok = t.T.length > 2 && !recording;
  const e = k4End(t), afx = zoomed('k1', axes(K4AX.fx, t.X.slice(0, e), forceForAxis(t))), avt = zoomed('k2', axes(K4AX.vt, t.T.slice(0, e), t.V));
  mapK1 = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, t.X, t.F, { ...SCREEN, ...afx, color: COLORS.F, dots: true });
  mapK2 = drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, t.T, t.V, { ...SCREEN, ...avt, color: COLORS.v, lw: 2.8 });
  $('tabs4').querySelectorAll('button').forEach(x => { x.disabled = !!recording; });
  if (ok) {
    k4Init(t);
    const knob = (g, x, y, r) => { g.save(); g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 5; g.shadowOffsetY = 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.restore(); g.strokeStyle = SCREEN.ink; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); };
    const g1 = a.g, m1 = mapK1, y = m1.Y(t.kF);
    if (y >= m1.T - 1 && y <= m1.B + 1) {
      g1.strokeStyle = SCREEN.ink; g1.lineWidth = 1.8; g1.setLineDash([7, 5]); g1.beginPath(); g1.moveTo(m1.L, y); g1.lineTo(m1.R, y); g1.stroke(); g1.setLineDash([]);
      knob(g1, m1.R - 20, y, 14);
    }
    const g = b.g, m = mapK2;
    g.save(); g.beginPath(); g.rect(m.L, 0, m.R - m.L + 12, m.B + 12); g.clip();
    for (const [n, i] of [['A', t.kA], ['B', t.kB]]) {
      const x = m.X(t.T[i]), yy = m.Y(t.V[i]);
      g.strokeStyle = SCREEN.ink; g.lineWidth = 1.2; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(m.L, yy); g.lineTo(x, yy); g.lineTo(x, m.B); g.stroke(); g.setLineDash([]);
      knob(g, x, yy, 10);
      g.fillStyle = SCREEN.ink; g.font = '700 19px "BIZ UDPGothic","Hiragino Sans",sans-serif'; g.textAlign = 'left'; g.fillText(n, Math.min(x + 13, m.R - 16), yy - 12);
    }
    g.restore();
  } else if (waiting()) waitNote(a);
  else if (!t.T.length && !recording && !connected) { a.g.fillStyle = '#5e6670'; a.g.font = '700 20px "BIZ UDPGothic","Hiragino Sans",sans-serif'; a.g.textAlign = 'center'; a.g.fillText('未接続', a.w / 2, a.h * 0.45); a.g.textAlign = 'left'; }
  $('k4F').textContent = ok ? f2z(t.kF) : '—';
  for (const [n, i] of [['A', t.kA], ['B', t.kB]]) { $(`k4${n}t`).textContent = ok ? t.T[i].toFixed(2) : '—'; $(`k4${n}v`).textContent = ok ? f2z(t.V[i]) : '—'; }
}

(() => {
  const at = (cv, e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // grab(押した所) は、つかんだものを動かす関数を返す（つかめなければ null）。2 本目の指が触れたら（拡大）、元の位置に戻す
  function draggable(cv, grab) {
    let move = null, back = null, id = null;
    cv.addEventListener('pointerdown', e => {
      const t = trial(); if (move || !t || recording || t.T.length < 3) return;
      const p = at(cv, e); move = grab(t, p); if (!move) return;
      id = e.pointerId; try { cv.setPointerCapture(id); } catch (_) {}
      const keep = { kF: t.kF, kA: t.kA, kB: t.kB }; back = () => Object.assign(t, keep);
      cancelDrag = () => { if (!move) return; back(); move = null; redraw(); };
    });
    cv.addEventListener('pointermove', e => { if (move && e.pointerId === id) { move(at(cv, e)); redraw(); } });
    const end = e => { if (move && e.pointerId === id) { move = null; save(); redraw(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  draggable($('cvK1'), (t, p) => {
    const dy = mapK1.Y(t.kF) - p.y; if (Math.abs(dy) > K4GRAB) return null;   // 押した所と線のずれを保ったまま動かす（つかんだ瞬間に跳ばない）
    return q => { t.kF = +Math.min(mapK1.iy(mapK1.T), Math.max(mapK1.iy(mapK1.B), mapK1.iy(q.y + dy))).toFixed(3); };
  });
  draggable($('cvK2'), (t, p) => {
    const d = k => { const x = mapK2.X(t.T[t[k]]), y = mapK2.Y(t.V[t[k]]); return { k, dx: x - p.x, far: Math.hypot(x - p.x, y - p.y) }; };
    const near = [d('kA'), d('kB')].filter(o => o.far <= K4GRAB).sort((u, v) => u.far - v.far)[0]; if (!near) return null;
    return q => { const tv = mapK2.ix(q.x + near.dx); let b = 0; for (let i = 1; i < t.T.length; i++) if (Math.abs(t.T[i] - tv) < Math.abs(t.T[b] - tv)) b = i; t[near.k] = b; };
  });
  const tabs = $('tabs4').querySelectorAll('button');
  const mark = () => tabs.forEach(b => b.setAttribute('aria-selected', b.dataset.t === (S.tab4 || 'k')));
  tabs.forEach(b => b.onclick = () => { if (recording || S.tab4 === b.dataset.t) return; S.tab4 = b.dataset.t; save(); openPrint(4); mark(); updateTool(); });
  new MutationObserver(mark).observe(document.body, { attributes: true, attributeFilter: ['data-p', 'class'] }); mark();
})();
