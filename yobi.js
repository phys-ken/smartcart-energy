'use strict';
/* 予備実験（教員用）。条件の定数を入れる → 理論値を見る → 測る → その場で理論値とのずれを見る → 回を重ねて平均とばらつき。
 * Smart Cart は cart.js（50 Hz の連続送信）、温度センサー PS-3201 は temp.js（2 Hz）。
 * 「見本データで 1 回」は、入れた条件で摩擦やゆれのあるデータを作る（カートがなくても流れを試せる）。
 * 記録は端末の中（localStorage）だけ。外へは送らない。 */
const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const RATE = +(Q.get('rate') || 50);
const G = 9.8;
const KEY = 'yobi.v1';
const S = Object.assign({ sit: 'pull', consts: {}, runs: [], cartNo: '', tempNo: '' }, JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('端末の保存の容量がいっぱいです。古い回を削除してください。'); } };
const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—' : (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => a.length < 2 ? null : Math.sqrt(a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1));
const median = a => { if (!a.length) return null; const b = [...a].sort((p, q) => p - q), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
function linfit(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = mean(xs), my = mean(ys); let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  if (!sxx) return null; const a = sxy / sxx; return { a, b: my - a * mx, at: x => a * x + my - a * mx };
}
const trapz = (F, X, i0, i1) => { let W = 0; for (let i = i0; i < i1; i++) W += (F[i] + F[i + 1]) / 2 * (X[i + 1] - X[i]); return W; };
const firstIdx = (a, pred, from = 0) => { for (let i = from; i < a.length; i++) if (pred(a[i], i)) return i; return -1; };
const rnd = (s = 1) => s * (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
let toastTimer = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3500); }

/* ================= 場面 =================
 * consts: [キー, 名前, 初期値（kg・m・N）, 補足]   画面の単位は UNIT（質量は g、長さは cm）。計算と保存は kg・m のまま
 * theory(c): [[名前, 値, 単位, 桁, 注意なら true]]
 * analyze(d, c): { rows: [{k, label, unit, th, me, d}], marks, fill }   th があると「ずれ」を出す
 * cols: 記録した回の表に出す行のキー */
const SIT = {
  pull: {
    tab: 'No.1・3 おもりで引く', dev: 'cart', graphs: ['fx', 'vt'],
    consts: [['m', '載せたおもりの合計', 0.75, 'カート本体の質量は含めない'], ['M', 'つるすおもり', 0.20], ['h', 'おもりの高さ h', 0.40, 'おもりの底からクッションまで']],
    note: 'おもりを手で支えてから記録開始 → 放す → 床に着いたあと手で受け止める。止まると記録も止まる。W は「放してから、F が下がった所（着地）まで」の F–x の面積。',
    theory(c) {
      const a = c.M * G / (c.m + c.M), T = c.m * a, v = Math.sqrt(2 * a * c.h);
      return [['加速度 a', a, 'm/s²', 2], ['糸の張力 T', T, 'N', 2, T < 1.0], ['支えているときの力 Mg', c.M * G, 'N', 2],
        ['仕事 W ＝ Th', T * c.h, 'J', 3], ['着地の速さ v', v, 'm/s', 2, v > 2.5], ['K ＝ ½mv²', 0.5 * c.m * v * v, 'J', 3],
        ['No.3：Mgh', c.M * G * c.h, 'J', 3], ['No.3：おもりの ½Mv²', 0.5 * c.M * v * v, 'J', 3], ['引かれる時間', Math.sqrt(2 * c.h / a), 's', 2]];
    },
    thNote: c => SIT.pull.theory(c)[1][1] < 1.0 ? '。張力が 1 N より小さいと、力センサーの 0.1 N の目盛りに対して粗い' : '',
    analyze(d, c) {
      const p = pullCommon(d, c); if (p.err) return p;
      const { i0, iS, iE, iL, W, vmax, Fhold, Fpull, xL } = p;
      const a = c.M * G / (c.m + c.M), T = c.m * a, v = Math.sqrt(2 * a * c.h);
      const K = 0.5 * c.m * vmax * vmax, KM = 0.5 * c.M * vmax * vmax, U = c.M * G * c.h;
      return {
        rows: [
          { k: 'Fhold', label: '支えているときの F（Mg）', unit: 'N', th: c.M * G, me: Fhold, d: 2 },
          { k: 'Fpull', label: '引かれている間の F（平均）', unit: 'N', th: T, me: Fpull, d: 2 },
          { k: 'xL', label: '着地の位置（F が下がった所）', unit: 'm', th: c.h, me: xL, d: 3 },
          { k: 'W', label: '仕事 W（F–x の面積）', unit: 'J', th: T * c.h, me: W, d: 3 },
          { k: 'v', label: '最高速度 v', unit: 'm/s', th: v, me: vmax, d: 3 },
          { k: 'K', label: 'K ＝ ½mv²', unit: 'J', th: 0.5 * c.m * v * v, me: K, d: 3, sep: true },
          { k: 'KW', label: 'No.1：(K − W) ÷ W', unit: '%', me: (K - W) / W * 100, d: 1, raw: true },
          { k: 'f0', label: '転がり摩擦の見積もり (W − K) ÷ h', unit: 'N', me: (W - K) / c.h, d: 3, sep: true },
          { k: 'E3', label: 'No.3：K ＋ ½Mv²（Mgh と比べる）', unit: 'J', th: U, me: K + KM, d: 3 },
          { k: 'U3', label: 'No.3：(Mgh − K − ½Mv²) ÷ Mgh', unit: '%', me: (U - K - KM) / U * 100, d: 1, raw: true },
        ],
        marks: [{ i: i0, label: '放す' }, { i: iL, x: xL, label: '着地' }], fill: [iS, iE],
      };
    },
    cols: ['Fpull', 'W', 'v', 'K', 'KW', 'E3', 'U3'],
    sim(c) { return simPull(c, 0.025 + Math.random() * 0.02, 1.0); },
  },
  slope: {
    tab: 'No.2 斜面を下る', dev: 'cart', graphs: ['vt'],
    consts: [['h1', '最高点の高さ h₁', 0.15, '放す所で、机からシールまで'], ['h2', '最下点の高さ h₂', 0.05, '止まる直前の所で、机から同じシールまで'], ['L', '下る距離', 0.60, '斜面に沿ってカートが動く長さ']],
    note: '上でカートを止めてから記録開始 → 放す → エンドストップ（磁石かバネ）で止まる。下がった高さ h ＝ h₁ − h₂。v は止まる直前の最大。',
    theory(c) {
      const h = c.h1 - c.h2, s = h / c.L, v = Math.sqrt(2 * G * h), a = G * s;
      if (h <= 0) return [['下がる高さ h ＝ h₁ − h₂', h, 'm', 3, true]];
      return [['角度 θ', Math.asin(Math.min(1, s)) * 180 / Math.PI, '°', 1, s < 0.05], ['下がる高さ h ＝ h₁ − h₂', h, 'm', 3], ['最高速度 √(2gh)', v, 'm/s', 2, v > 2.5],
        ['加速度 g sinθ', a, 'm/s²', 2], ['下る時間', Math.sqrt(2 * c.L / a), 's', 2]];
    },
    thNote: c => c.h1 > c.h2 && (c.h1 - c.h2) / c.L < 0.05 ? '。3° より小さいと、転がり摩擦で失う割合が大きくなる' : '',
    analyze(d, c) {
      const X = d.X, V = d.V, T = d.T, R = RATE;
      if (c.h1 <= c.h2) return { err: '最高点の高さが、最下点の高さより低くなっています。' };
      const i0 = firstIdx(X, x => x > 0.003); if (i0 < 0) return { err: 'カートが動いていません。' };
      let im = i0; for (let i = i0; i < V.length; i++) if (V[i] > V[im]) im = i;
      const hIn = c.h1 - c.h2, s = hIn / c.L, dist = X[im] - X[Math.max(0, i0 - 1)];
      const fi = []; for (let i = i0 + Math.round(0.15 * R); i < im - Math.round(0.1 * R); i++) fi.push(i);
      const fit = linfit(fi.map(i => T[i]), fi.map(i => V[i]));
      const a = fit ? fit.a : null;
      return {
        rows: [
          { k: 'dist', label: '下った距離（最大の速さまで）', unit: 'm', th: c.L, me: dist, d: 3 },
          { k: 'v', label: '最高速度 v（√(2gh) と比べる）', unit: 'm/s', th: Math.sqrt(2 * G * hIn), me: V[im], d: 3 },
          { k: 'vd', label: '同じ（h を下った距離から出す）', unit: 'm/s', th: Math.sqrt(2 * G * dist * s), me: V[im], d: 3, sep: true },
          { k: 'a', label: '加速度（v–t の傾き）', unit: 'm/s²', th: G * s, me: a, d: 3 },
          { k: 'mu', label: '転がり摩擦の係数の見積もり (g sinθ − a) ÷ g', unit: '', me: a == null ? null : (G * s - a) / G, d: 4, raw: true },
          { k: 'loss', label: '失った割合 1 − v² ÷ 2gh', unit: '%', me: (1 - V[im] ** 2 / (2 * G * hIn)) * 100, d: 1, raw: true },
        ],
        marks: [{ i: i0, label: '放す' }, { i: im, label: '最大' }], fit: fit && fi.length ? { fit, t0: T[fi[0]], t1: T[fi[fi.length - 1]] } : null,
      };
    },
    cols: ['dist', 'v', 'a', 'mu', 'loss'],
    sim(c) { return simSlope(c, 0.003 + Math.random() * 0.003); },
  },
  fric: {
    tab: 'No.4 後輪を止めて引く', dev: 'cart', graphs: ['fx', 'vt'],
    consts: [['m', '載せたおもりの合計', 0.75, 'カート本体の質量は含めない'], ['M', 'つるすおもり', 0.20], ['h', 'おもりの高さ h', 0.40, 'おもりの底からクッションまで'], ['f', '摩擦力の予想', 1.0, 'わからなければ、このままでよい。測定値の計算には使わない']],
    note: 'エンコーダのない側の車輪をテープで止める。おもりを支えてから記録開始 → 放す → 着地後にすべって止まる（止まると記録も止まる）。f ＝ (W − K) ÷ h、s の理論値 ＝ K ÷ f。',
    theory(c) {
      const a = (c.M * G - c.f) / (c.m + c.M);
      if (a <= 0) return [['動き出さない（Mg ≦ f）', c.M * G, 'N', 2, true]];
      const v = Math.sqrt(2 * a * c.h), K = 0.5 * c.m * v * v, s = K / c.f;
      return [['加速度 a', a, 'm/s²', 2], ['糸の張力 T', c.M * (G - a), 'N', 2], ['仕事 W ＝ Th', c.M * (G - a) * c.h, 'J', 3], ['着地の速さ v', v, 'm/s', 2],
        ['K ＝ ½mv²', K, 'J', 3], ['すべる距離 s ＝ K ÷ f', s, 'm', 3], ['h ＋ s（レールに収まるか）', c.h + s, 'm', 2, c.h + s > 1.1]];
    },
    thHead: '摩擦力を予想の値としたとき',
    analyze(d, c) {
      const p = pullCommon(d, c); if (p.err) return p;
      const { i0, iS, iE, iL, W, Fpull, xL } = p, X = d.X, V = d.V, T = d.T, R = RATE;
      let iv = i0; for (let i = i0; i <= Math.min(V.length - 1, iL + Math.round(0.1 * R)); i++) if (V[i] > V[iv]) iv = i;
      const vL = V[iv], K = 0.5 * c.m * vL * vL, f = (W - K) / c.h;
      let xs = X[iL]; for (let i = iL; i < X.length; i++) xs = Math.max(xs, X[i]);
      const s = xs - xL;
      const fi = []; for (let i = iv + Math.round(0.08 * R); i < V.length && V[i] > 0.25 * vL; i++) fi.push(i);
      const fit = linfit(fi.map(i => T[i]), fi.map(i => V[i]));
      const f2 = fit ? -c.m * fit.a : null;
      return {
        rows: [
          { k: 'Fpull', label: '引かれている間の F（平均）', unit: 'N', me: Fpull, d: 2, raw: true },
          { k: 'xL', label: '着地の位置（F が下がった所）', unit: 'm', th: c.h, me: xL, d: 3 },
          { k: 'W', label: '仕事 W（F–x の面積）', unit: 'J', me: W, d: 3, raw: true },
          { k: 'v', label: '着地の速さ v', unit: 'm/s', me: vL, d: 3, raw: true },
          { k: 'K', label: 'K ＝ ½mv²', unit: 'J', me: K, d: 3, raw: true, sep: true },
          { k: 'f', label: '動摩擦力 f ＝ (W − K) ÷ h', unit: 'N', me: f, d: 3, raw: true },   // 予想の値とは比べない（当て推量とのずれを赤く出しても意味がない）
          { k: 'f2', label: '着地後の f ＝ m × 減速の加速度（f と比べる）', unit: 'N', th: f, me: f2, d: 3, sep: true },
          { k: 's', label: 'すべった距離 s（理論値は K ÷ f）', unit: 'm', th: K / f, me: s, d: 3 },
          { k: 's2', label: '同じ（理論値は K ÷ 着地後の f）', unit: 'm', th: f2 ? K / f2 : null, me: s, d: 3 },
        ],
        marks: [{ i: i0, label: '放す' }, { i: iL, x: xL, label: '着地' }, { i: firstIdx(X, x => x >= xs - 1e-4, iL), label: '止まる' }], fill: [iS, iE],
        fit: fit && fi.length ? { fit, t0: T[fi[0]], t1: T[fi[fi.length - 1]] } : null,
      };
    },
    cols: ['W', 'v', 'f', 'f2', 's'],
    sim(c) { return simFric(c, 0.9 + Math.random() * 0.25); },
  },
  heat: {
    tab: 'No.5 ボールを落とす（温度）', dev: 'temp', graphs: ['Tt'],
    consts: [['h', '落とす高さ', 1.00, 'ボールの底から床まで'], ['N', '落とす回数', 50], ['c', 'スズの比熱', 0.227, '教科書などの値。測った比熱と比べるために使う']],
    note: '温度センサーを差してから記録開始 → 30 秒ほど待つ → 「落とし始め」→ 落とす →「落とし終わり」→ 2 分ほどそのまま → 停止。温度の上がりは、最高温度と、冷えていく直線を「落とし終わり」まで延ばした値の 2 通りで出す。',
    theory(c) {
      const dT = c.N * G * c.h / (c.c * 1000);
      return [['1 回で上がる温度', G * c.h / (c.c * 1000), 'K', 4], ['温度の上がり ΔT ＝ Ngh ÷ c', dT, 'K', 2, dT < 1.0], ['1 回の重力による位置エネルギー（粒 200 g）', 0.2 * G * c.h, 'J', 2],
        ['全部の回の合計（粒 200 g）', c.N * 0.2 * G * c.h, 'J', 1]];
    },
    thNote: c => c.N * G * c.h / (c.c * 1000) < 1.0 ? '。1 K より小さいと、センサーの目盛り（0.1 ℃ほど）に対して粗い' : '',
    analyze(d, c) {
      const { t, T, ms, me } = d;
      if (ms == null || me == null) return { err: '「落とし始め」と「落とし終わり」を押していません。' };
      const pre = t.map((x, i) => i).filter(i => t[i] < ms && t[i] >= ms - 30);
      if (pre.length < 3) return { err: '「落とし始め」の前のデータが足りません（記録開始から 10 秒以上待ってから落とす）。' };
      const T0 = mean(pre.map(i => T[i]));
      const post = t.map((x, i) => i).filter(i => t[i] >= me);
      if (post.length < 3) return { err: '「落とし終わり」のあとのデータが足りません。' };
      let iM = post[0]; for (const i of post) if (T[i] > T[iM]) iM = i;
      const tEnd = t[t.length - 1], from = Math.max(t[iM], me + (tEnd - me >= 40 ? 10 : 5));
      const fi = post.filter(i => t[i] >= from);
      const fit = linfit(fi.map(i => t[i]), fi.map(i => T[i]));
      const dTth = c.N * G * c.h / (c.c * 1000), dTm = T[iM] - T0, dTe = fit ? fit.at(me) - T0 : null;
      const cOf = dT => dT > 0 ? c.N * G * c.h / dT / 1000 : null;
      return {
        rows: [
          { k: 'T0', label: '落とす前の温度（平均）', unit: '℃', me: T0, d: 2, raw: true },
          { k: 'dTm', label: 'ΔT（最高温度で読む）', unit: 'K', th: dTth, me: dTm, d: 2 },
          { k: 'dTe', label: 'ΔT（直線を延ばして読む）', unit: 'K', th: dTth, me: dTe, d: 2, sep: true },
          { k: 'cm', label: '比熱（最高温度から）', unit: 'J/(g·K)', th: c.c, me: cOf(dTm), d: 3 },
          { k: 'ce', label: '比熱（延ばした直線から）', unit: 'J/(g·K)', th: c.c, me: cOf(dTe), d: 3 },
          { k: 'cool', label: '冷える速さ（直線の傾き）', unit: 'K/分', me: fit ? fit.a * 60 : null, d: 3, raw: true },
        ],
        marksT: [{ t: ms, label: '始め' }, { t: me, label: '終わり' }], base: { t0: Math.max(t[0], ms - 30), t1: ms, T: T0 },
        fit: fit ? { fit, t0: me, t1: tEnd } : null, peak: { t: t[iM], T: T[iM] },
      };
    },
    cols: ['T0', 'dTm', 'dTe', 'cm', 'ce'],
    sim(c) { return simHeat(c); },
  },
};
// No.1・3・4 共通：放した所・着地（F が下がった所）・面積
function pullCommon(d, c) {
  const { X, F, V } = d, R = RATE;
  const i0 = firstIdx(X, x => x > 0.003); if (i0 < 0) return { err: 'カートが動いていません。' };
  const hold = F.slice(0, Math.max(0, i0 - 2));
  const mid = []; for (let i = i0; i < X.length; i++) if (X[i] > 0.05 && X[i] < 0.8 * c.h) mid.push(F[i]);
  const Fp = median(mid);
  if (Fp == null || Fp <= 0.05) return { err: '引かれている間の力が測れていません（糸・力センサーを確かめる）。' };
  let iL = firstIdx(F, (f, i) => X[i] > 0.05 && f < 0.3 * Fp, i0 + Math.round(0.1 * R));
  if (iL < 0) iL = firstIdx(X, x => x >= c.h, i0);
  if (iL < 0) return { err: '着地が見つかりません（h より手前で止めた？）。' };
  const pull = []; for (let i = i0 + Math.round(0.1 * R); i < iL - Math.round(0.05 * R); i++) pull.push(F[i]);
  let vmax = 0; for (let i = i0; i < V.length; i++) vmax = Math.max(vmax, V[i]);
  // 面積は、動き始め iS（止まっていた最後の点）から、F がほぼ 0 になる iE まで、全部を台形で足す（2026-12-24 実機のデータで直した）。
  // 前は x＝3 mm から足し、着地の前後も F の半分の所で切っていたので、W が 1〜2 % 小さかった。
  // 着地の瞬間は 2 つの点の間のどこか（50 Hz・1.2 m/s で 2.4 cm おき）。台形なら、平均すると多くも少なくもならない。
  let iS = i0; while (iS > 0 && V[iS] > 0.02) iS--;
  let iE = iL; while (iE < Math.min(F.length - 1, iL + 3) && F[iE] > 0.05 * Fp) iE++;
  const W = trapz(F, X, iS, iE);
  // 着地の位置：下がっていく所の面積を、高さ Fp の長方形に直したときの右はし
  let iA = iL; while (iA > i0 && F[iA] < 0.8 * Fp) iA--;
  const xL = F[iL] < 0.3 * Fp ? X[iA] + trapz(F, X, iA, iE) / Fp : X[iL];
  return { i0, iS, iE, iL, xL, W, vmax, Fhold: hold.length >= 5 ? median(hold) : null, Fpull: pull.length ? mean(pull) : Fp };
}

/* ================= 見本データ ================= */
function finishCart(T, X, F) {   // 位置を 0.12 mm の目盛りにそろえ、速さを前後 0.02 s の差で出す（本物と同じ）
  const q = 0.09895 / 816; X = X.map(x => Math.round(x / q) * q);
  return { T, X, F: F.map(f => Math.round(f * 1000) / 1000), V: velocity(X) };
}
function simPull(c, fr, kFric) {
  const dt = 1 / RATE, tHold = 0.5 + Math.random() * 0.4, catchX = c.h + 0.35;
  let x = 0, v = 0, ph = 'hold'; const T = [], X = [], F = [];
  for (let t = 0; t < 6; t += dt) {
    let f; const x0 = x;   // 記録するのは、この時刻の位置（進める前）と、この時刻の力
    if (ph === 'hold') { f = c.M * G + rnd(0.02); if (t >= tHold) ph = 'pull'; }
    if (ph === 'pull' && x >= c.h) ph = 'coast';
    if (ph === 'pull') { const a = (c.M * G - fr) / (c.m + c.M); f = c.M * (G - a) + 0.1 * Math.cos(55 * (t - tHold)) * Math.exp(-(t - tHold) / 0.1) + rnd(0.04); v += a * dt; x += v * dt; if (x >= c.h) ph = 'coast'; }
    else if (ph === 'coast') { f = Math.abs(rnd(0.01)); v -= fr * kFric / c.m * dt; x += v * dt; if (x >= catchX) ph = 'catch'; }
    else if (ph === 'catch') { f = Math.abs(rnd(0.01)); v = Math.max(0, v - 10 * dt); x += v * dt; if (!v) ph = 'stop'; }
    else if (ph === 'stop') { f = Math.abs(rnd(0.01)); if (X.length > 30 && x === X[X.length - 30]) break; }
    T.push(+t.toFixed(4)); X.push(x0); F.push(f);
  }
  return finishCart(T, X, F);
}
function simFric(c, f0) {
  const dt = 1 / RATE, tHold = 0.5 + Math.random() * 0.4, fPull = f0 * 1.05;
  let x = 0, v = 0, ph = 'hold', tL = 0, tS = 0; const T = [], X = [], F = [];
  const fr = (b, x) => b * (1 + 0.1 * Math.sin(17 * x)) + rnd(0.06);
  for (let t = 0; t < 6; t += dt) {
    let f; const x0 = x;
    if (ph === 'hold') { f = c.M * G + rnd(0.02); if (t >= tHold) ph = 'pull'; }
    if (ph === 'pull' && x >= c.h) { ph = 'slide'; tL = t; }
    if (ph === 'pull') { const a = (c.M * G - fr(fPull, x)) / (c.m + c.M); f = c.M * (G - a) + rnd(0.05); v = Math.max(0, v + a * dt); x += v * dt; if (x >= c.h) { ph = 'slide'; tL = t; } if (!v && t - tHold > 0.5) break; }
    else if (ph === 'slide') { f = Math.abs(rnd(0.01)); v = Math.max(0, v - fr(f0, x) / c.m * dt); x += v * dt; if (!v) { ph = 'stop'; tS = t; } }
    else if (ph === 'stop') { f = Math.abs(rnd(0.01)); if (t - tS > 0.6) break; }
    T.push(+t.toFixed(4)); X.push(x0); F.push(f);
  }
  return finishCart(T, X, F);
}
function simSlope(c, mu) {
  const dt = 1 / RATE, s = (c.h1 - c.h2) / c.L, a = G * (s - mu), tHold = 0.4 + Math.random() * 0.4;
  let x = 0, v = 0, ph = 'hold', tS = 0; const T = [], X = [], F = [];
  for (let t = 0; t < 6; t += dt) {
    if (ph === 'hold' && t >= tHold) ph = 'down';
    if (ph === 'down') { v += a * dt; x += v * dt; if (x >= c.L) { ph = 'stop'; tS = t; } }
    else if (ph === 'stop') { v = Math.max(0, v - 25 * dt); x += v * dt; if (!v && t - tS > 0.6) break; }
    T.push(+t.toFixed(4)); X.push(x); F.push(rnd(0.01));
  }
  return finishCart(T, X, F);
}
function simHeat(c) {
  const room = 20 + Math.random() * 3, k = 0.0025, per = c.N * G * c.h / (c.c * 1000) * (0.8 + Math.random() * 0.1) / c.N;
  const ms = 40, dur = c.N * 1.6, me = ms + dur, t = [], T = [];
  let Tc = room - 0.3;
  for (let s = 0; s < me + 150; s += 0.5) {
    if (s >= ms && s < me && Math.floor((s - ms) / 1.6) !== Math.floor((s - 0.5 - ms) / 1.6)) Tc += per;
    Tc += -k * (Tc - room) * 0.5;
    t.push(s); T.push(Math.round((Tc + rnd(0.02)) * 100) / 100);
  }
  return { t, T, ms, me };
}
function velocity(X) {
  const k = Math.max(1, Math.round(0.02 * RATE)), n = X.length;
  return X.map((_, i) => { const a = Math.max(0, i - k), b = Math.min(n - 1, i + k); return b > a ? (X[b] - X[a]) / ((b - a) / RATE) : 0; });
}

/* ================= 画面 ================= */
const sit = () => SIT[S.sit];
const consts = () => { const c = {}; for (const [k, , v0] of sit().consts) c[k] = (S.consts[S.sit] || {})[k] ?? v0; return c; };
let curRun = null;   // 今見ている回（S.runs の要素）
function buildTabs() {
  $('tabs').innerHTML = Object.entries(SIT).map(([k, s]) => `<button role="tab" data-k="${k}" aria-selected="${k === S.sit}">${s.tab}</button>`).join('');
  $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => { if (recording) return; S.sit = b.dataset.k; save(); curRun = lastRun(); render(); });
}
function buildConsts() {
  const c = consts();
  $('consts').innerHTML = sit().consts.map(([k, n, , h]) => `<label class="fld" data-f="${k}"><span class="lab">${n}${h ? `<small>${h}</small>` : ''}</span><input data-k="${k}" inputmode="decimal" value="${disp(k, c[k])}"><span class="u">${UNIT[k].u}</span><span class="si" data-si="${k}"></span><span class="fw" data-w="${k}" role="alert"></span></label>`).join('');
  $('consts').querySelectorAll('input').forEach(inp => {
    const k = inp.dataset.k;
    inp.oninput = () => {
      const v = parseFloat(inp.value.replace(/[０-９．]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)));
      if (!isFinite(v) || v < 0 || (v === 0 && !UNIT[k].zero)) { showWarn(k, `数値を入れてください（今は ${withUnit(k, consts()[k])} のまま計算しています）`); return; }
      (S.consts[S.sit] = S.consts[S.sit] || {})[k] = toSI(k, v); save(); renderTheory(); renderWarns(); renderFig();
    };
    inp.onfocus = () => { figOn = k; markFig(); inp.select(); };
    inp.onblur = () => { figOn = null; markFig(); };
  });
  $('sitNote').textContent = sit().note;
  renderWarns(); renderFig();
}
/* 画面の単位（2026-12-24：kg で入れさせていて、650 g のつもりの 650 が 650 kg になった）。画面の値 ＝ (SI − base) × f
 * m は「載せたおもり」だけを入れてもらい、カート本体（公称 0.25 kg）はここで足す。zero：0 を入れてよい */
const CART_KG = 0.25;
const UNIT = {
  m: { u: 'g', f: 1000, base: CART_KG, zero: true, s: '載せた' }, M: { u: 'g', f: 1000, s: 'つるす' },
  h: { u: 'cm', f: 100, s: '高さ' }, h1: { u: 'cm', f: 100, s: 'h₁' }, h2: { u: 'cm', f: 100, zero: true, s: 'h₂' }, L: { u: 'cm', f: 100, s: '下る距離' },
  f: { u: 'N', f: 1, s: '摩擦力の予想' }, N: { u: '回', f: 1, s: '回数' }, c: { u: 'J/(g·K)', f: 1, s: '比熱' },
};
const disp = (k, si) => +((si - (UNIT[k].base || 0)) * UNIT[k].f).toPrecision(8);
const toSI = (k, v) => +(v / UNIT[k].f + (UNIT[k].base || 0)).toPrecision(10);
const withUnit = (k, si) => `${disp(k, si)} ${UNIT[k].u}`;
/* 装置図：欄を選ぶと図の同じ所に色が付き、図の値を押すとその欄に移る */
let figOn = null;
function renderFig() {
  const c = consts();
  $('fig').innerHTML = FIGS[S.sit](Object.fromEntries(sit().consts.map(([k]) => [k, withUnit(k, c[k])])));
  $('fig').querySelectorAll('.pill, .part').forEach(g => g.onclick = () => $('consts').querySelector(`input[data-k="${g.dataset.f}"]`).focus());
  for (const [k] of sit().consts) $('consts').querySelector(`[data-si="${k}"]`).textContent = k === 'm' ? `カート本体 ${CART_KG * 1000} g を足して m ＝ ${+c.m.toPrecision(6)} kg` : '';
  markFig();
}
function markFig() { document.querySelectorAll('.cond [data-f]').forEach(e => e.classList.toggle('on', e.dataset.f === figOn)); }
/* 条件の値の警告：ふつうの実験の範囲（画面の単位）を外れていたら知らせる。止めはしない */
const RANGE = { m: [10, 3000], M: [10, 1000], h: [5, 300], h1: [0.5, 150], h2: [0.5, 150], L: [5, 300], f: [0.02, 10], N: [1, 1000], c: [0.05, 5] };
function warnOf(k, c) {
  const [lo, hi] = RANGE[k], { u, zero } = UNIT[k], v = disp(k, c[k]);
  if ((v >= lo && v <= hi) || (zero && v === 0)) {
    if (k === 'h1' && c.h1 <= c.h2) return '最下点の高さより低くなっています';
    if (k === 'L' && c.L < c.h1 - c.h2) return '下がる高さより短くなっています';
    return '';
  }
  if (v < 0) return 'この回の質量は、カート本体（250 g）より小さくなっています';
  const alt = u === 'g' ? [1000, 'kg'] : u === 'cm' ? [100, 'm'] : null, w = alt && +(v * alt[0]).toPrecision(8);
  if (alt && v < lo && w >= lo && w <= hi) return `${v} ${u} になっています。${v} ${alt[1]} なら ${w} と入れてください`;
  return `${v} ${u} は${v > hi ? '大き' : '小さ'}すぎませんか`;
}
function showWarn(k, msg) {
  $('consts').querySelector(`[data-w="${k}"]`).textContent = msg;
  $('consts').querySelector(`input[data-k="${k}"]`).classList.toggle('bad', !!msg);
}
function renderWarns() { const c = consts(); for (const [k] of sit().consts) showWarn(k, warnOf(k, c)); }
/* 記録した回の条件を、左の条件に直して計算し直す（測ったデータはそのまま） */
function renderRecalc() {
  const r = curRun, box = $('recalc'); box.innerHTML = '';
  if (!r || r.sit !== S.sit) return;
  const c = consts(), diff = sit().consts.filter(([k]) => Math.abs(c[k] - r.c[k]) > 1e-9);
  if (!diff.length) return;
  box.innerHTML = `<button class="ghost" id="btnRecalc">左の条件で計算し直す（${diff.map(([k]) => `${UNIT[k].s} ${disp(k, r.c[k])} → ${withUnit(k, c[k])}`).join('、')}）</button><button class="ghost" id="btnLoadC">この回の条件を左に入れる</button>`;
  $('btnRecalc').onclick = () => {
    if (recording) return toast('記録を止めてから使います。');
    r.c = consts(); r.res = SIT[r.sit].analyze(r.d, r.c); save(); renderResult(); renderRuns(); draw(); toast(`${r.no} 回目を計算し直しました。`);
  };
  $('btnLoadC').onclick = () => { if (recording) return toast('記録を止めてから使います。'); S.consts[S.sit] = { ...r.c }; save(); buildConsts(); renderTheory(); };
}
function renderTheory() {
  const c = consts();
  $('theory').innerHTML = sit().theory(c).map(([n, v, u, d, w]) => `<tr class="${w ? 'warn' : ''}"><td>${n}</td><td>${fmt(v, d)}</td><td>${u}</td></tr>`).join('');
  $('thNote').textContent = sit().thNote ? sit().thNote(c) : '';
  $('thHead').textContent = sit().thHead || (sit().dev === 'temp' ? '熱が逃げないとき' : '摩擦がないとき');
  renderRecalc();
}
const devCls = p => p == null ? '' : Math.abs(p) <= 3 ? 'dev-good' : Math.abs(p) <= 10 ? 'dev-mid' : 'dev-bad';
const pctOf = r => r.th != null && r.me != null && r.th ? (r.me - r.th) / Math.abs(r.th) * 100 : null;
function renderResult() {
  const r = curRun; renderRecalc();
  if (!r || r.sit !== S.sit) { $('result').innerHTML = '<tr><td class="empty">記録するとここに出ます。</td></tr>'; $('runTitle').textContent = ''; return; }
  $('runTitle').textContent = `　${r.no} 回目${r.demo ? '（見本データ）' : ''}　${constStr(r)}`;
  const a = r.res;
  if (a.err) { $('result').innerHTML = `<tr><td class="empty">${a.err}</td></tr>`; return; }
  $('result').innerHTML = '<tr><th></th><th>測定</th><th>理論値</th><th>ずれ</th><th></th></tr>' + a.rows.map(x => {
    const p = pctOf(x);
    return `<tr class="${x.sep ? 'sep' : ''}"><td>${x.label}</td><td class="me">${fmt(x.me, x.d)}</td><td>${x.th != null ? fmt(x.th, x.d) : ''}</td>`
      + `<td class="pct ${devCls(p)}">${p != null ? (p > 0 ? '+' : '') + p.toFixed(1) + ' %' : ''}</td><td class="sub">${x.unit}</td></tr>`;
  }).join('');
}
const constStr = r => SIT[r.sit].consts.map(([k]) => `${UNIT[k].s} ${withUnit(k, r.c[k])}`).join('　');
const lastRun = () => { const l = S.runs.filter(r => r.sit === S.sit); return l[l.length - 1] || null; };
function renderRuns() {
  const s = sit(), list = S.runs.map((r, i) => [r, i]).filter(([r]) => r.sit === S.sit);
  $('runCount').textContent = list.length ? `${list.length} 回（平均とばらつきは「使う」に印のある回で出す）` : '';
  if (!list.length) { $('runs').innerHTML = '<tr><td class="sub">まだありません。</td></tr>'; return; }
  const first = list.find(([r]) => !r.res.err);
  const rowsOf = r => Object.fromEntries((r.res.rows || []).map(x => [x.k, x]));
  const head = first ? s.cols.map(k => rowsOf(first[0])[k]).filter(Boolean) : [];
  let h = '<tr><th>回</th><th>使う</th><th>条件</th>' + head.map(x => `<th>${x.label}<br>〔${x.unit}〕</th>` + (x.th != null ? '<th>ずれ</th>' : '')).join('') + '<th></th></tr>';
  for (const [r, i] of list) {
    const m = rowsOf(r);
    h += `<tr data-i="${i}" class="${r === curRun ? 'cur' : ''}"><td>${r.no}${r.demo ? '<span class="demo">見本</span>' : ''}</td><td><input type="checkbox" data-use="${i}" ${r.use !== false ? 'checked' : ''} aria-label="${r.no} 回目を平均に使う"></td><td class="sub">${constStr(r)}</td>`
      + (r.res.err ? `<td colspan="${head.reduce((n, x) => n + (x.th != null ? 2 : 1), 0)}" class="sub" style="text-align:left">${r.res.err}</td>`
        : head.map(x => { const y = m[x.k] || {}, p = pctOf(y); return `<td>${fmt(y.me, x.d)}</td>` + (x.th != null ? `<td class="pct ${devCls(p)}">${p != null ? p.toFixed(1) : ''}</td>` : ''); }).join(''))
      + `<td><button data-del="${i}">削除</button></td></tr>`;
  }
  const used = list.filter(([r]) => r.use !== false && !r.res.err).map(([r]) => rowsOf(r));
  if (used.length >= 2) {
    h += `<tr class="stat"><td colspan="3">平均（${used.length} 回）</td>` + head.map(x => { const v = used.map(m => m[x.k] && m[x.k].me).filter(v => v != null); const ps = used.map(m => pctOf(m[x.k] || {})).filter(v => v != null); const p = ps.length ? mean(ps) : null; return `<td>${v.length ? fmt(mean(v), x.d) : ''}</td>` + (x.th != null ? `<td class="pct ${devCls(p)}">${p != null ? p.toFixed(1) : ''}</td>` : ''); }).join('') + '<td></td></tr>';
    h += `<tr class="stat"><td colspan="3">ばらつき（標準偏差）</td>` + head.map(x => { const v = used.map(m => m[x.k] && m[x.k].me).filter(v => v != null); const e = sd(v); return `<td>${e != null ? fmt(e, x.d) : ''}</td>` + (x.th != null ? '<td></td>' : ''); }).join('') + '<td></td></tr>';
  }
  $('runs').innerHTML = h;
  $('runs').querySelectorAll('tr[data-i]').forEach(tr => tr.onclick = e => { if (e.target.closest('button,input')) return; curRun = S.runs[+tr.dataset.i]; renderResult(); renderRuns(); draw(); });
  $('runs').querySelectorAll('input[data-use]').forEach(cb => cb.onchange = () => { S.runs[+cb.dataset.use].use = cb.checked; save(); renderRuns(); });
  $('runs').querySelectorAll('button[data-del]').forEach(b => b.onclick = () => {
    const i = +b.dataset.del, r = S.runs[i];
    if (!confirmDel(r)) return;
    S.runs.splice(i, 1); if (curRun === r) curRun = lastRun(); save(); render();
  });
}
// 削除の確認（ブラウザの確認の窓は使わない：Bluefy で止まることがあるので、2 回押しで消す）
let delArm = null;
function confirmDel(r) { if (delArm === r) { delArm = null; return true; } delArm = r; toast(`${r.no} 回目を削除します。もう一度「削除」を押してください（元に戻せません）。`); setTimeout(() => { if (delArm === r) delArm = null; }, 4000); return false; }
function render() {
  buildTabs(); buildConsts(); renderTheory(); renderResult(); renderRuns();
  const s = sit(), heat = s.dev === 'temp';
  $('btnMarkS').hidden = $('btnMarkE').hidden = !heat;
  $('charts').classList.toggle('one', s.graphs.length === 1);
  refreshDev(); draw();
}

/* ================= グラフ ================= */
function niceStep(range, n) { const raw = range / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; }
function plot(cv, xs, ys, o) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pts = []; for (let i = 0; i < xs.length; i++) if (ys[i] != null && isFinite(ys[i]) && isFinite(xs[i])) pts.push([xs[i], ys[i]]);
  const L = 52, R = 12, T = 22, B = 34;
  let x0 = o.x0 ?? 0, x1 = 1, y0 = o.y0 ?? 0, y1 = 1;
  if (pts.length) {
    x0 = Math.min(x0, ...pts.map(p => p[0])); x1 = Math.max(...pts.map(p => p[0]));
    y0 = o.y0 != null ? Math.min(o.y0, ...pts.map(p => p[1])) : Math.min(...pts.map(p => p[1])); y1 = Math.max(...pts.map(p => p[1]));
    if (x1 - x0 < 1e-6) x1 = x0 + 1; if (y1 - y0 < 1e-6) { y1 += 0.5; y0 -= 0.5; }
    const py = (y1 - y0) * 0.1; y1 += py; if (o.y0 == null || y0 < 0) y0 -= py;
  }
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => H - B - (y - y0) / (y1 - y0) * (H - T - B);
  g.font = '12px system-ui, sans-serif'; g.fillStyle = '#5e6670'; g.strokeStyle = '#e8ecf1'; g.lineWidth = 1;
  const sx = niceStep(x1 - x0, 6), sy = niceStep(y1 - y0, 5);
  g.textAlign = 'center';
  for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + 1e-9; v += sx) { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), H - B); g.stroke(); g.fillText(+v.toPrecision(6) + '', X(v), H - B + 15); }
  g.textAlign = 'right';
  for (let v = Math.ceil(y0 / sy) * sy; v <= y1 + 1e-9; v += sy) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(W - R, Y(v)); g.stroke(); g.fillText(+v.toPrecision(6) + '', L - 6, Y(v) + 4); }
  g.strokeStyle = '#16191d'; g.beginPath(); if (y0 <= 0 && y1 >= 0) { g.moveTo(L, Y(0)); g.lineTo(W - R, Y(0)); } g.moveTo(L, T); g.lineTo(L, H - B); g.stroke();
  g.fillStyle = '#16191d'; g.textAlign = 'right'; g.fillText(o.xl, W - R, H - 4); g.textAlign = 'left'; g.fillText(o.yl, 6, 14);
  if (!pts.length) { g.fillStyle = '#5e6670'; g.textAlign = 'center'; g.fillText(o.empty || '', W / 2, H / 2); return; }
  if (o.fill) {
    const [a, b] = o.fill; g.fillStyle = o.color + '26'; g.beginPath(); g.moveTo(X(xs[a]), Y(0));
    for (let i = a; i <= b; i++) g.lineTo(X(xs[i]), Y(ys[i]));
    g.lineTo(X(xs[b]), Y(0)); g.closePath(); g.fill();
  }
  if (o.extra) o.extra(g, X, Y);
  g.strokeStyle = o.color; g.lineWidth = 1.8; g.beginPath();
  pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke();
  for (const m of o.marks || []) {
    if (m.x == null || !isFinite(m.x)) continue;
    g.strokeStyle = '#16191d'; g.setLineDash([4, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(X(m.x), T); g.lineTo(X(m.x), H - B); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#16191d'; g.textAlign = 'center'; g.fillText(m.label, X(m.x), T - 6);
  }
}
function draw() {
  const s = sit(), r = recording ? recRun : (curRun && curRun.sit === S.sit ? curRun : null), a = r && !recording ? r.res : null;
  const empty = s.dev === 'temp' ? (TEMP.connected ? '記録開始を押す' : '温度センサーを接続するか、見本データで試す') : (CART.connected ? '記録開始を押す' : 'カートを接続するか、見本データで試す');
  if (s.dev === 'temp') {
    const d = r ? r.d : { t: [], T: [] };
    const marks = [{ x: d.ms, label: '始め' }, { x: d.me, label: '終わり' }];
    plot($('cv1'), d.t, d.T, { xl: 't〔s〕', yl: 'T〔℃〕', color: '#7a3fb0', y0: null, marks, empty, extra: a && !a.err ? (g, X, Y) => {
      g.lineWidth = 1.5; g.strokeStyle = '#5e6670'; g.setLineDash([6, 4]);
      if (a.fit) { g.beginPath(); g.moveTo(X(a.fit.t0), Y(a.fit.fit.at(a.fit.t0))); g.lineTo(X(a.fit.t1), Y(a.fit.fit.at(a.fit.t1))); g.stroke(); }
      g.beginPath(); g.moveTo(X(a.base.t0), Y(a.base.T)); g.lineTo(X(d.me), Y(a.base.T)); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#7a3fb0'; g.beginPath(); g.arc(X(a.peak.t), Y(a.peak.T), 4, 0, 7); g.fill();
    } : null });
    return;
  }
  const d = r ? r.d : { T: [], X: [], F: [], V: [] };
  const mk = (a && !a.err && a.marks) || [];
  if (s.graphs[0] === 'fx') {
    plot($('cv1'), d.X, d.F, { xl: 'x〔m〕', yl: 'F〔N〕', color: '#c2410c', fill: a && !a.err ? a.fill : null, marks: mk.map(m => ({ x: m.x ?? d.X[m.i], label: m.label })), empty });
    plot($('cv2'), d.T, d.V, { xl: 't〔s〕', yl: 'v〔m/s〕', color: '#1e5bc6', marks: mk.map(m => ({ x: d.T[m.i], label: m.label })), empty, extra: fitLine(a) });
  } else {
    plot($('cv1'), d.T, d.V, { xl: 't〔s〕', yl: 'v〔m/s〕', color: '#1e5bc6', marks: mk.map(m => ({ x: d.T[m.i], label: m.label })), empty, extra: fitLine(a) });
  }
}
const fitLine = a => a && !a.err && a.fit ? (g, X, Y) => { g.strokeStyle = '#5e6670'; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(X(a.fit.t0), Y(a.fit.fit.at(a.fit.t0))); g.lineTo(X(a.fit.t1), Y(a.fit.fit.at(a.fit.t1))); g.stroke(); g.setLineDash([]); } : null;
window.addEventListener('resize', () => draw());

/* ================= 機器 ================= */
function refreshDev() {
  const c = $('devCart'), t = $('devTemp');
  c.querySelector('.dot').className = 'dot' + (CART.connected ? '' : ' off');
  t.querySelector('.dot').className = 'dot' + (TEMP.connected ? '' : ' off');
  $('btnCart').textContent = CART.connected ? '切断' : '接続';
  $('btnTemp').textContent = TEMP.connected ? '切断' : '接続';
  $('btnZero').disabled = !CART.connected || !!recording;
  $('btnZero').textContent = fOff ? '力のゼロ合わせ ✓' : '力のゼロ合わせ';
  $('cartNo').disabled = CART.connected; $('tempNo').disabled = TEMP.connected;
  const need = sit().dev, ok = need === 'cart' ? CART.connected : TEMP.connected;
  $('btnRec').disabled = !ok && !recording;
  $('btnDemo').disabled = !!recording;
  if (!recording) $('tNow').textContent = TEMP.connected && TEMP.T != null ? `${TEMP.T.toFixed(2)} ℃` : '';
}
const normNo = v => { const d = v.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/\D/g, '').slice(0, 6); return d.length > 3 ? d.slice(0, 3) + '-' + d.slice(3) : d; };
for (const [id, key] of [['cartNo', 'cartNo'], ['tempNo', 'tempNo']]) { $(id).value = S[key]; $(id).oninput = () => { $(id).value = normNo($(id).value); S[key] = $(id).value; save(); }; }
let fOff = 0;
$('btnCart').onclick = async () => {
  if (CART.connected) { if (recording) stopRec(); await CART.disconnect(); fOff = 0; refreshDev(); draw(); return; }
  if (!CART.supported) return toast('このブラウザは Web Bluetooth に対応していません。');
  $('btnCart').textContent = '接続中…';
  try {
    CART.onLost = () => { if (recording && sit().dev === 'cart') stopRec(); fOff = 0; refreshDev(); draw(); toast('カートとの接続が切れました。'); };
    const name = await CART.connect(/^\d{3}-\d{3}$/.test(S.cartNo) ? S.cartNo : '', RATE);
    toast(`${name} に接続しました。糸をたるませて「力のゼロ合わせ」を押してください。`);
  } catch (e) { CART.disconnect(); if (e.name !== 'NotFoundError') toast('接続できませんでした。カートの電源を入れ直してください。'); }
  refreshDev(); draw();
};
$('btnZero').onclick = () => {
  $('btnZero').disabled = true; $('btnZero').textContent = '測っています…';
  setTimeout(() => { fOff = CART.avgF(500); refreshDev(); toast(`ゼロ合わせをしました（差し引く値 ${fOff.toFixed(2)} N）。`); }, 600);
};
$('btnTemp').onclick = async () => {
  if (TEMP.connected) { if (recording) stopRec(); await TEMP.disconnect(); refreshDev(); draw(); return; }
  if (!TEMP.supported) return toast('このブラウザは Web Bluetooth に対応していません。');
  $('btnTemp').textContent = '接続中…';
  try {
    TEMP.onLost = () => { if (recording && sit().dev === 'temp') stopRec(); refreshDev(); draw(); toast('温度センサーとの接続が切れました。'); };
    const name = await TEMP.connect(/^\d{3}-\d{3}$/.test(S.tempNo) ? S.tempNo : '');
    toast(`${name} に接続しました。`);
  } catch (e) { TEMP.disconnect(); if (e.name !== 'NotFoundError') toast('接続できませんでした。センサーの電源を入れ直してください。'); }
  refreshDev(); draw();
};
setInterval(() => { if (TEMP.connected && !recording) refreshDev(); }, 1000);

/* ================= 記録 ================= */
let recording = null, recRun = null;
function newRun(d, demo) {
  const no = (S.runs.filter(r => r.sit === S.sit).reduce((m, r) => Math.max(m, r.no), 0)) + 1;
  return { sit: S.sit, no, at: new Date().toISOString(), c: consts(), demo: !!demo, d };
}
function finish(run) {
  run.res = SIT[run.sit].analyze(run.d, run.c);   // 保存はするが、読み込むときに作り直す（下の「はじめ」）
  S.runs.push(run); curRun = run; save(); renderResult(); renderRuns(); draw();
}
$('btnDemo').onclick = () => {
  const run = newRun(sit().sim(consts()), true);
  finish(run); toast('見本データで 1 回分を作りました（摩擦やゆれを含む作りもの）。');
};
$('btnRec').onclick = () => recording ? stopRec() : startRec();
function startRec() {
  const s = sit();
  if (s.dev === 'cart') {
    const R = { fq: [], xq: [], x0: CART.x, dS: 0, fS: 1, fSum: 0, moved: false, still: 0 };
    recRun = newRun({ T: [], X: [], F: [], V: [] });
    const d = recRun.d, k = Math.max(1, Math.round(0.02 * RATE));
    CART.onSample = (ch, v) => {
      (ch === 'F' ? R.fq : R.xq).push(v);
      while (R.fq.length && R.xq.length) {
        const f = R.fq.shift() - fOff, x = R.xq.shift() - R.x0, n = d.T.length;
        // 向き：x は 1 cm 動いた向きを正、F は合計の符号を正（引く向き）。決まったらそれまでの点も直す
        if (!R.dS && Math.abs(x) >= 0.01) { R.dS = Math.sign(x); if (R.dS < 0) d.X = d.X.map(v => -v); }
        R.fSum += f; const fs = R.fSum < 0 ? -1 : 1; if (fs !== R.fS) { R.fS = fs; d.F = d.F.map(v => -v); }
        const X = x * (R.dS || 1);
        d.T.push(+(n / RATE).toFixed(4)); d.X.push(X); d.F.push(f * R.fS);
        d.V.push(n >= k ? (X - d.X[n - k]) / (k / RATE) : 0);
        // 自動で止める：5 cm 以上動いたあと、0.6 秒止まっていたら
        if (X > 0.05) R.moved = true;
        R.still = R.moved && n >= k && Math.abs(X - d.X[n - k]) < 0.0005 ? R.still + 1 : 0;
        if (R.still >= 0.6 * RATE && recording) setTimeout(stopRec, 0);
      }
    };
    recording = setInterval(() => {
      draw(); const n = d.T.length;
      $('live').textContent = n ? `${d.T[n - 1].toFixed(1)} s　x ${d.X[n - 1].toFixed(3)} m　F ${d.F[n - 1].toFixed(2)} N` : '';
      if (performance.now() - CART.lastAt > 2000) $('live').textContent = 'カートからデータが届いていません';
      if (n && d.T[n - 1] > 20) stopRec();
    }, 100);
  } else {
    recRun = newRun({ t: [], T: [], ms: null, me: null });
    const d = recRun.d, t0 = performance.now();
    TEMP.onSample = (T, now) => { d.t.push(+((now - t0) / 1000).toFixed(2)); d.T.push(T); };
    $('btnMarkS').classList.remove('done'); $('btnMarkE').classList.remove('done');
    recording = setInterval(() => {
      draw(); const n = d.t.length;
      $('live').textContent = n ? `${d.t[n - 1].toFixed(0)} s　${d.T[n - 1].toFixed(2)} ℃` : '';
      $('tNow').textContent = TEMP.T != null ? `${TEMP.T.toFixed(2)} ℃` : '';
      if (n && d.t[n - 1] > 1200) stopRec();
    }, 500);
    recRun.t0 = t0;
  }
  $('btnRec').textContent = '停止'; $('btnRec').classList.add('on'); refreshDev(); draw();
}
function stopRec() {
  if (!recording) return;
  clearInterval(recording); recording = null;
  CART.onSample = null; TEMP.onSample = null;
  $('btnRec').textContent = '記録開始'; $('btnRec').classList.remove('on'); $('live').textContent = '';
  const run = recRun; recRun = null;
  if (run.d.V) run.d.V = velocity(run.d.X);                   // 速さは前後の差で計算し直す
  if (run.d.X) for (const k of ['X', 'F', 'V']) run.d[k] = run.d[k].map(v => +v.toFixed(5));
  if ((run.d.T || run.d.t).length < 5) { toast('データがほとんどありません。'); refreshDev(); draw(); return; }
  finish(run); refreshDev();
}
for (const [id, key, lab] of [['btnMarkS', 'ms', '落とし始め'], ['btnMarkE', 'me', '落とし終わり']]) {
  $(id).onclick = () => {
    if (!recording || !recRun || recRun.sit !== 'heat') return toast('記録開始を押してから使います。');
    recRun.d[key] = +((performance.now() - recRun.t0) / 1000).toFixed(1); $(id).classList.add('done');
    toast(`${lab}：${recRun.d[key]} s`);
  };
}

/* ================= CSV ================= */
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
$('btnCsv').onclick = () => {
  const list = S.runs.filter(r => r.sit === S.sit && !r.res.err); if (!list.length) return toast('記録した回がありません。');
  const s = sit(), rows0 = list[0].res.rows;
  const lines = [['回', '見本', ...s.consts.map(([k, n]) => `${n}〔${UNIT[k].u}〕`), ...rows0.flatMap(x => x.th != null ? [`${x.label}〔${x.unit}〕`, '理論値', 'ずれ〔%〕'] : [`${x.label}〔${x.unit}〕`])].join(',')];
  for (const r of list) {
    const m = Object.fromEntries(r.res.rows.map(x => [x.k, x]));
    lines.push([r.no, r.demo ? '見本' : '', ...s.consts.map(([k]) => disp(k, r.c[k])), ...rows0.flatMap(x => { const y = m[x.k] || {}; const p = pctOf(y); return x.th != null ? [fmt(y.me, x.d + 1), fmt(y.th, x.d + 1), p != null ? p.toFixed(2) : ''] : [fmt(y.me, x.d + 1)]; })].join(','));
  }
  download(`予備実験_${s.tab.split(' ')[0]}.csv`, lines.join('\n'));
};
$('btnRaw').onclick = () => {
  const r = curRun; if (!r) return toast('回を選んでください。');
  const d = r.d, lines = d.X ? ['t_s,x_m,v_mps,F_N', ...d.T.map((t, i) => [t, d.X[i], d.V[i], d.F[i]].join(','))]
    : ['t_s,T_C', ...d.t.map((t, i) => [t, d.T[i]].join(',')), `落とし始め_s,${d.ms ?? ''}`, `落とし終わり_s,${d.me ?? ''}`];
  download(`予備実験_${SIT[r.sit].tab.split(' ')[0]}_${r.no}回目.csv`, lines.join('\n'));
};

/* ================= はじめ ================= */
// 2026-12-24 No.2 の条件を「本の高さ H・レールの長さ Lr」から「h₁・h₂」に変えた。前の形の回は、同じ高さの差（h₂＝0）に直す
for (const r of S.runs) if (r.sit === 'slope' && r.c.h1 == null) r.c = { h1: +(r.c.L * r.c.H / r.c.Lr).toFixed(4), h2: 0, L: r.c.L, m: r.c.m };
if (S.consts.slope) { delete S.consts.slope.H; delete S.consts.slope.Lr; }
// 保存してある回は、解析の結果を作り直す（解析の直しが古い回にも効くように）
for (const r of S.runs) { try { r.res = SIT[r.sit].analyze(r.d, r.c); } catch (e) { r.res = { err: '解析できませんでした。' }; } }
if (!CART.supported) $('nobt').hidden = false;
curRun = lastRun();
render();
