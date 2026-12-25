'use strict';
/* 生徒用 No.5「熱と比熱容量」の画面（index.html だけが読む。app.js のあと）。
 * 手順はプリント No.5 と同じ：差して温度が落ち着くのを待つ → センサーを抜いて 50 回落とす → すぐ差して 5 分 → 停止。
 * 1 回の測定の中で「センサーを抜く」「センサーを差す」を押してもらい、t₁ と、下がる直線を差した時刻まで延ばした t₂ を出す。
 * 比熱容量は出さない（生徒がプリントで計算する）。
 * app.js からは window.H5 の refresh・redraw・toggle・stop・ready・makeImage を呼ぶ。測定中は app.js の recording を 'heat' にする。 */
(() => {
  const N5 = 5, CT = COLORS.T;
  const list = () => S.trials[N5] || [];
  const cur5 = () => (printNo === N5 ? list()[cur] : null);
  let run = null, t0 = 0, timer = null, wake = null, map = null, drag = null, on = false, name = '';
  /* 見本（?demo）：20 倍の速さで進むセンサーのまね */
  const SPEED = () => (DEMO ? 20 : 1);
  const clock = () => (performance.now() - t0) / 1000 * SPEED();
  const sim = { pr: 22.6, ball: 21.8, room: 21.6, last: 0 };
  function simStep() {
    const now = performance.now(), dt = Math.min(20, (now - sim.last) / 1000 * SPEED()); sim.last = now;
    const out = run && run.ms != null && run.me == null;
    for (let s = 0; s < dt; s += 0.5) { sim.ball -= 0.0012 * (sim.ball - sim.room) * 0.5; sim.pr += ((out ? sim.room + 1.5 : sim.ball) - sim.pr) / 12 * 0.5; }
    return sim.pr + (Math.random() - 0.5) * 0.015;
  }
  let Tnow = null, simTimer = null;
  function onT(T) { Tnow = T; if (run) { run.t.push(+clock().toFixed(2)); run.T.push(run.ms != null && run.me == null ? null : +T.toFixed(3)); } if (printNo === N5 && document.body.dataset.v === 'meas') live(); }

  /* ---------- 接続 ---------- */
  const okNo = () => /^\d{3}-\d{3}$/.test(S.temp || '');
  S.temp = S.temp || '';
  // 番号の欄は 2 つ：測定画面（inTemp）と、No.5 のリンク（?no=5）の始めの画面（inTemp0）。同じ値にそろえる
  for (const [id, other] of [['inTemp', 'inTemp0'], ['inTemp0', 'inTemp']]) {
    bindInput($(id), 'temp', v => { const d = toHalf(v).replace(/\D/g, '').slice(0, 6); return d.length > 3 ? d.slice(0, 3) + '-' + d.slice(3) : d; });
    $(id).addEventListener('input', () => { $(other).value = S.temp; refresh(); });
  }
  async function connect() {
    if (on) return disconnect5('温度センサーを切断しました。');
    if (!okNo()) return toast('温度センサーの番号が入力されていません。');
    if (DEMO) { on = true; name = `Temperature ${S.temp}`; sim.pr = 22.6; sim.ball = 21.8; sim.last = performance.now(); simTimer = setInterval(() => onT(simStep()), 100); return refresh(); }
    if (!TEMP.supported) return popup('このブラウザでは接続できません', 'iPad・iPhone は Bluefy で、パソコン・Chromebook は Chrome か Edge で開いてください。', () => {}, { ok: '閉じる', alt: ['見本データで試す', () => { DEMO = true; setDemoBanner(); connect(); }] });
    for (const id of ['btnTemp', 'btnTemp0']) { $(id).disabled = true; $(id).textContent = '接続中…'; }
    try {
      TEMP.onLost = () => { if (recording === 'heat') stop(true); on = false; refresh(); toast('温度センサーとの接続が切れました。もう一度「接続」を押してください。'); };
      TEMP.onSample = T => onT(T);
      name = await TEMP.connect(S.temp); on = true;
    } catch (e) {
      TEMP.disconnect(); on = false;
      toast(e && e.name === 'NotFoundError' ? '温度センサーが見つかりません。電源と番号を確認してください。' : '接続できませんでした。センサーの電源を入れ直してから、もう一度「接続」を押してください。');
    }
    refresh();
  }
  function disconnect5(msg) { on = false; Tnow = null; clearInterval(simTimer); if (!DEMO) TEMP.disconnect(); refresh(); if (msg) toast(msg); }
  $('btnTemp').onclick = connect;
  $('btnTemp0').onclick = () => { if (!directMissing()) connect(); };
  $('btnTemp0').disabled = !okNo();

  /* ---------- 測定 ---------- */
  const step = () => !run ? 0 : run.ms == null ? 1 : run.me == null ? 2 : 3;
  const mmss = s => `${Math.floor(s / 60)} 分 ${String(Math.floor(s % 60)).padStart(2, '0')} 秒`;
  function toggle() {
    if (!run) return start();
    const st = step(), dt = st === 3 ? clock() - run.me : 0;
    if (st < 3 || dt < 180) return popup('測定の停止', st < 3 ? '測定の途中です。停止すると、落としたあとの温度は求められません。' : `センサーを差してから ${mmss(dt)}です。\n5 分間測ると、落とした直後の温度を正しく求められます。`, () => {}, { ok: '測定を続ける', alt: ['停止する', () => stop()] });
    stop();
  }
  function start() {
    if (recording) return;
    if (!on) return okNo() ? connect() : toast('温度センサーの番号が入力されていません。');
    const no = ((S.seq && S.seq[N5]) || 0) + 1; S.seq = S.seq || {}; S.seq[N5] = no;
    run = { no, at: new Date().toISOString(), t: [], T: [], ms: null, me: null, temp: (name.match(/\d{3}-\d{3}/) || [S.temp])[0] };
    if (DEMO) { run.demo = true; sim.pr = 22.6; sim.ball = 21.8; sim.last = performance.now(); }
    (S.trials[N5] = S.trials[N5] || []).push(run); cur = list().length - 1; t0 = performance.now(); recording = 'heat';
    timer = setInterval(() => { live(); redraw5(); if (clock() > 2400) stop(); }, 250);
    // 数分かかるので、画面が消えて接続が切れるのを防ぐ（使えないブラウザでは何もしない）
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { if (run) wake = w; else w.release(); }).catch(() => {});
    $('btnRec').classList.add('on'); renderTrials(); refresh();
  }
  function stop(lost) {
    if (!run) return;
    clearInterval(timer); timer = null; recording = null; const r = run; run = null;
    if (wake) { wake.release().catch(() => {}); wake = null; }
    $('btnRec').classList.remove('on');
    if (r.t.length < 3) { list().splice(list().indexOf(r), 1); cur = list().length - 1; if (!lost) toast('温度のデータが届いていません。'); }
    save(); renderTrials(); refresh();
  }
  function mark() {
    const st = step(); if (st !== 1 && st !== 2) return;
    run[st === 1 ? 'ms' : 'me'] = +clock().toFixed(1);
    if (DEMO && st === 2) sim.ball += 1.7;
    save(); refresh();
  }
  $('btnMark5').onclick = mark;
  $('btnUndo5').onclick = () => { const st = step(); if (st < 2) return; run[st === 3 ? 'me' : 'ms'] = null; if (DEMO && st === 3) sim.ball -= 1.7; refresh(); };

  /* ---------- 画面 ---------- */
  const ERR = { marks: '「センサーを抜く」「センサーを差す」が押されていないため、t₂ を求められません。', pre: '落とす前の温度のデータが足りません。', post: '落としたあとの温度のデータが足りません。' };
  const res = r => (r && !(run && r === run) ? heatRead(r) : null);
  function calm() {      // 直近 20 秒の変わり方が 0.1 K/分 より小さければ、落ち着いたとみなす
    const now = clock(), f = now >= 25 ? heatLine(run.t, run.T, now - 20, now) : null; return !!f && Math.abs(f.a) * 60 < 0.1;
  }
  function live() {
    const st = step(); $('h5now').textContent = on && Tnow != null ? Tnow.toFixed(2) : '—';
    if (!run) return;
    const c = clock();
    $('h5info').textContent = st === 1 ? (calm() ? '温度が落ち着きました。' : '温度が落ち着くのを待っています。') : st === 2 ? `抜いてから ${mmss(c - run.ms)}`
      : `差してから ${mmss(c - run.me)}` + (c - run.me >= 300 ? '。測定を停止してください。' : '（5 分間）');
    if (!DEMO && performance.now() - TEMP.lastAt > 5000) $('h5info').textContent = '温度センサーからデータが届いていません。';
  }
  function refresh() {
    $('btnTemp0').disabled = !okNo(); $('btnTemp0').textContent = '接続';
    if (on && direct === N5) directDone();   // No.5 のリンクから始めたとき：つながったら測定画面へ
    const here = printNo === N5 && document.body.dataset.v === 'meas'; if (!here) return;
    const st = step(), r = cur5(), a = res(r);
    $('pillText').textContent = on ? `センサー ${(name.match(/\d{3}-\d{3}/) || [S.temp])[0]}` : '未接続';
    $('pillMeas').querySelector('.dot').className = on ? 'dot' : 'dot off';
    $('h5conn').hidden = on; $('btnTemp').disabled = !okNo(); $('btnTemp').textContent = '接続';
    $('h5step').hidden = !on;
    $('h5msg').textContent = ['センサーをボールに差して、「測定開始」を押してください。', '温度が落ち着くまで待ちます。落ち着いたら、ボタンを押してからセンサーを抜いてください。',
      'ボールを 50 回落とします。落とし終えたら、ボタンを押してすぐにセンサーを差してください。', 'センサーを差したまま、5 分間待ちます。'][st];
    $('h5info').textContent = ''; $('btnMark5').hidden = st !== 1 && st !== 2; $('btnMark5').textContent = st === 2 ? 'センサーを差す' : 'センサーを抜く'; $('btnUndo5').hidden = st < 2;
    const ok = a && !a.err, two = v => (v == null ? '—' : v.toFixed(2));
    $('h5title').textContent = r ? `${noOf(r, cur)} 回目` : '—';
    $('h5t1').textContent = ok ? two(a.t1) : '—'; $('h5t2').textContent = ok ? two(a.t2) : '—';
    $('h5note').textContent = !a ? '' : a.err ? ERR[a.err] : !a.line || a.line.a >= 0 ? 'この範囲では温度が下がっていません。○ を動かして、ゆっくり下がる部分を選んでください。' : '';
    $('h5auto').hidden = !(ok && r.fr);
    updateTool(); $('btnSave').disabled = !!run || !ok || a.t2 == null; $('btnBack').disabled = !!run;
    live(); redraw5();
  }
  $('h5auto').onclick = () => { const r = cur5(); if (r) { delete r.fr; save(); refresh(); } };

  /* ---------- グラフ（画面と画像で共通） ---------- */
  const tick = (range, n) => { const raw = range / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
  function chart(g, box, r, a, o) {
    const k = o.scale || 1, L = box.x + 62 * k, R = box.x + box.w - 16 * k, Tp = box.y + 46 * k, B = box.y + box.h - 40 * k, F = (s, w = 400) => `${w} ${s * k}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
    const pts = r ? r.T.filter(v => v != null) : []; let y0 = pts.length ? Math.min(...pts) : 20, y1 = pts.length ? Math.max(...pts, a && a.t2 != null ? a.t2 : -Infinity) : 24;
    if (y1 - y0 < 1) { const m = (y0 + y1) / 2; y0 = m - 0.5; y1 = m + 0.5; } const pad = (y1 - y0) * 0.1; y0 -= pad; y1 += pad;
    const x1 = Math.max(300, r && r.t.length ? r.t[r.t.length - 1] : 0), X = t => L + t / x1 * (R - L), Y = v => B - (v - y0) / (y1 - y0) * (B - Tp);
    const dx = tick(x1, 7), dy = tick(y1 - y0, 6), dg = dy < 0.1 ? 2 : 1;
    g.lineWidth = k; g.strokeStyle = o.g5; g.fillStyle = o.tc; g.font = F(13);
    g.textAlign = 'center'; for (let v = 0; v <= x1 + 1e-6; v += dx) { g.beginPath(); g.moveTo(X(v), Tp); g.lineTo(X(v), B); g.stroke(); g.fillText(String(v), X(v), B + 18 * k); }
    g.textAlign = 'right'; for (let v = Math.ceil(y0 / dy) * dy; v <= y1 + 1e-9; v += dy) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(R, Y(v)); g.stroke(); g.fillText(v.toFixed(dg), L - 7 * k, Y(v) + 4.5 * k); }
    g.strokeStyle = o.ink; g.lineWidth = 1.6 * k; g.beginPath(); g.moveTo(L, Tp); g.lineTo(L, B); g.lineTo(R, B); g.stroke();
    g.fillStyle = o.ink; g.font = F(14); g.fillText('時間〔s〕', R, B + 36 * k); g.textAlign = 'left'; g.fillText('温度〔℃〕', box.x + 8 * k, box.y + 20 * k);
    if (!r) return null;
    const ok = a && !a.err, vline = (x, t, al) => { g.setLineDash([5 * k, 4 * k]); g.strokeStyle = o.ink; g.lineWidth = 1.2 * k; g.beginPath(); g.moveTo(X(x), Tp); g.lineTo(X(x), B); g.stroke(); g.setLineDash([]); g.fillStyle = o.ink; g.font = F(13); g.textAlign = al; g.fillText(t, X(x), Tp - 7 * k); };
    if (ok) { g.fillStyle = o.band; g.fillRect(X(a.range[0]), Tp, X(a.range[1]) - X(a.range[0]), B - Tp); }
    if (r.ms != null) vline(r.ms, '抜く', 'center'); if (r.me != null) vline(r.me, '差す', 'center');
    g.strokeStyle = o.line; g.lineWidth = 2.4 * k; g.lineJoin = 'round'; g.beginPath(); let pen = false;
    for (let i = 0; i < r.t.length; i++) { if (r.T[i] == null) { pen = false; continue; } if (pen) g.lineTo(X(r.t[i]), Y(r.T[i])); else g.moveTo(X(r.t[i]), Y(r.T[i])); pen = true; } g.stroke();
    if (ok) {
      g.strokeStyle = o.fit; g.lineWidth = 1.4 * k; g.setLineDash([6 * k, 4 * k]); g.beginPath(); g.moveTo(X(a.pre0), Y(a.t1)); g.lineTo(X(r.me), Y(a.t1)); g.stroke();
      g.font = F(15, 700); g.fillStyle = o.fit; g.textAlign = 'left'; g.fillText(`t₁ ${a.t1.toFixed(2)} ℃`, X(r.ms) + 8 * k, Y(a.t1) - 8 * k);
      if (a.line) {
        g.lineWidth = 2.2 * k; g.beginPath(); g.moveTo(X(r.me), Y(a.t2)); g.lineTo(X(a.range[0]), Y(a.line.at(a.range[0]))); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.moveTo(X(a.range[0]), Y(a.line.at(a.range[0]))); g.lineTo(X(a.range[1]), Y(a.line.at(a.range[1]))); g.stroke();
        g.beginPath(); g.arc(X(r.me), Y(a.t2), 5.5 * k, 0, 7); g.fill(); g.textAlign = 'right'; g.fillText(`t₂ ${a.t2.toFixed(2)} ℃`, X(r.me) - 10 * k, Y(a.t2) + 5 * k);
      }
      g.setLineDash([]);
      if (o.handles) for (const x of a.range) { g.strokeStyle = o.fit; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X(x), Tp); g.lineTo(X(x), B); g.stroke(); g.beginPath(); g.arc(X(x), B - 20, 13, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.stroke(); }
    }
    g.textAlign = 'left'; g.setLineDash([]);
    return { X, ix: px => (px - L) / (R - L) * x1 };
  }
  const SCR = { g5: SCREEN.g5, tc: SCREEN.tc, ink: SCREEN.ink, line: CT, fit: '#c2410c', band: 'rgba(194,65,12,.08)', handles: true }, PRT = { g5: '#cfcfcf', tc: '#444', ink: '#111', line: '#111', fit: '#111', band: 'rgba(0,0,0,.06)' };
  function redraw5() { if (printNo !== N5 || document.body.dataset.v !== 'meas') return; const c = fitCanvas($('cvT5')), r = cur5(); map = chart(c.g, { x: 0, y: 0, w: c.w, h: c.h }, r, res(r), SCR); }
  const cv = $('cvT5'), pxOf = e => e.clientX - cv.getBoundingClientRect().left;
  cv.addEventListener('pointerdown', e => {
    const r = cur5(), a = res(r); if (run || !map || !a || a.err) return;
    const d = a.range.map(x => Math.abs(map.X(x) - pxOf(e))), k = d[0] <= d[1] ? 0 : 1; if (d[k] > 36) return;
    drag = { r, k }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault();
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || !map) return; const { r, k } = drag, a = heatRead(r), x = map.ix(pxOf(e)), f = [...a.range];
    f[k] = Math.round(k ? Math.min(a.tEnd, Math.max(f[0] + 20, x)) : Math.max(r.me, Math.min(f[1] - 20, x))); r.fr = f; refresh();   // 20 秒より狭くしない
  });
  for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, () => { if (drag) { drag = null; save(); } });

  /* ---------- 画像と QR ---------- */
  // QR：先頭の p＝5。s＝センサー番号、t1・t2〔℃〕、sl＝直線の傾き〔K/分〕、ra・rb＝直線の範囲（差してからの秒）、rk＝範囲の決め方（a＝自動／h＝手で）、
  //     dr＝抜いていた秒数、tt＝差してから終わりまでを 15 等分した温度（×100）、N＝点の数
  const FIELDS5 = ['p', 'c', 'n', 'g', 't', 's', 'tr', 'ntr', 't1', 't2', 'sl', 'ra', 'rb', 'rk', 'dr', 'tt', 'N', 'h'];
  async function makeImage5() {
    const r = cur5(), a = heatRead(r), W0 = 1600, H0 = 1131, c = document.createElement('canvas'); c.width = W0; c.height = H0;
    const g = c.getContext('2d'), F = (s, w = 400) => `${w} ${s}px "BIZ UDPGothic","Hiragino Sans",sans-serif`, d = new Date(r.at), p2 = n => String(n).padStart(2, '0');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W0, H0); g.fillStyle = '#555'; g.font = F(19); g.fillText('物理基礎　エネルギー　No.5', 64, 72);
    g.fillStyle = '#111'; g.font = F(38, 700); g.fillText('熱と比熱容量　測定結果', 64, 116); g.fillRect(64, 128, W0 - 128, 2.5);
    const meta = [['クラス', S.cls || '—'], ['番号', S.no || '—'], ['班', S.grp || '—'], ['日時', `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`], ['センサー', r.temp], ['測定', `${noOf(r, cur)} 回目`]]; if (r.demo) meta.push(['', '見本データ']);
    let mx = 64; for (const [k, v] of meta) { g.font = F(21); g.fillStyle = '#333'; g.fillText(k, mx, 170); mx += g.measureText(k).width + 6; g.font = F(24, 700); g.fillStyle = '#111'; g.fillText(v, mx, 170); mx += g.measureText(v).width + 30; }
    chart(g, { x: 40, y: 190, w: W0 - 104, h: 640 }, r, a, { ...PRT, scale: 1.5 });
    const rows = [['落とす前の温度 t₁', `${a.t1.toFixed(2)} ℃`], ['落とした直後の温度 t₂', `${a.t2.toFixed(2)} ℃`], ['直線の範囲（差してから）', `${Math.round(a.range[0] - r.me)} 〜 ${Math.round(a.range[1] - r.me)} s`]];
    rows.forEach(([h, v], i) => { const w = 380, x = 64 + i * w, y = 905; g.strokeStyle = '#222'; g.lineWidth = 1.5; g.fillStyle = '#eee'; g.fillRect(x, y, w, 44); g.strokeRect(x, y, w, 44); g.strokeRect(x, y + 44, w, 52); g.fillStyle = '#111'; g.textAlign = 'center'; g.font = F(20, 700); g.fillText(h, x + w / 2, y + 30); g.font = F(27); g.fillText(v, x + w / 2, y + 80); }); g.textAlign = 'left';
    const tt = []; for (let k = 0; k <= 15; k++) { const x = r.me + (a.tEnd - r.me) * k / 15; let j = 0; while (j < r.t.length - 1 && (r.t[j] < x || r.T[j] == null)) j++; tt.push(Math.round(r.T[j] * 100)); }
    const feat = { p: 5, c: S.cls, n: S.no, g: S.grp, t: `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`, s: r.temp.replace('-', ''), tr: noOf(r, cur), ntr: list().length,
      t1: +a.t1.toFixed(3), t2: +a.t2.toFixed(3), sl: +(a.line.a * 60).toFixed(4), ra: Math.round(a.range[0] - r.me), rb: Math.round(a.range[1] - r.me), rk: r.fr ? 'h' : 'a', dr: Math.round(r.me - r.ms), tt, N: r.t.length, h: sha256hex(r.t.map((x, i) => `${x},${r.T[i]}`).join(';')).slice(0, 16) };
    const payload = await qrPayload(feat, FIELDS5), q = QR.encode([...new TextEncoder().encode(payload)], 'M'); QR.draw(g, q, W0 - 34 - 262, 838, 262);
    return { url: c.toDataURL('image/png'), payload, feat, version: q.version };
  }
  window.H5 = { refresh, redraw: redraw5, toggle, stop, connect, disconnect: disconnect5, makeImage: makeImage5, get on() { return on; }, _sim: sim };
})();
