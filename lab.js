'use strict';
/* 半オンライン実験（仮想の実験台）
 * 考え方（ベルリン自由大学 tet.folio の「インタラクティブ画面実験（IBE）」の体験の形にならう）
 *  1. 器具は生徒が自分で置く・つなぐ・合わせる（先生用 ?teacher のときだけ「装置を組む」で一度に組める）
 *  2. 測定は実機と同じ測定画面で行う。値は組んだ装置から決まり、ばらつき・センサーのずれも乗る
 *     長さはメジャー、角度は分度器を画面の上で当てて、生徒が目で読む（数値は出さない）
 *  3. 分析（面積・最大の読み取り、計算、考察）は登校した生徒と同じ。理論の線や答えは出さない
 * app.js（測定画面）とは window.LAB の begin / end / zero でつながる。
 */
(() => {
  const Q = new URLSearchParams(location.search);
  const TEACHER = Q.has('teacher') || Q.get('mode') === 'teacher';
  const G = 9.8;
  // ---- 実験台の寸法（m）。机の上面 0.72 m、レール 1.2 m、右端に滑車 ----
  const TABLE = 0.72, TABLE_X0 = 0.0, TABLE_X1 = 1.335, RAIL_L = 1.2, RAIL_T = 0.012, EX = 1.30, BOOK_X = 0.20;
  const CART_L = 0.17, HOOK_H = 0.030, HOOK_OUT = 0.014, WHEEL_R = 0.011;
  const PUL_X = 1.352, PUL_R = 0.024;
  const CUSH_T = 0.04, CUSH_X = 1.376;
  const WEIGHT = { 50: { h: 0.030 }, 100: { h: 0.040 }, 200: { h: 0.056 } }, HANGER = 0.022;
  const COUNT = 0.09895 / 816; // 前輪の回転を数える 1 目盛り（m）

  /* ---------------- 保存（実験台の状態と、器具ごとの「本当の値」） ---------------- */
  const KEY = 'energy-lab.bench.v1' + (TEACHER ? '.teacher' : '');   // 先生用は生徒用と別に保存（app.js の KEY と同じ）
  const rnd = (a, b) => a + Math.random() * (b - a);
  const L0 = JSON.parse(localStorage.getItem(KEY) || 'null') || {};
  // 器具の本当の値は端末ごとに 1 回だけ決める（毎回変わると、班の値と比べられない）
  const KIT = L0.kit || {
    cart: +rnd(0.2470, 0.2540).toFixed(4), bars: [+rnd(0.1990, 0.2012).toFixed(4), +rnd(0.1990, 0.2012).toFixed(4)],
    w: { 50: +rnd(0.0496, 0.0504).toFixed(4), 100: +rnd(0.0994, 0.1006).toFixed(4), 200: +rnd(0.1992, 0.2014).toFixed(4) },
    drift: (Math.random() < 0.5 ? -1 : 1) * rnd(0.12, 0.32),   // 力センサーのずれ（キャリブレーションで消える）
    crr: rnd(0.0035, 0.0055), muk: rnd(0.31, 0.37), mus: 1.15,   // 転がりの抵抗、止めた車輪の動摩擦係数
    books: Array.from({ length: 12 }, () => +rnd(0.022, 0.036).toFixed(3)),
    cartNo: `${Math.floor(rnd(100, 999))}-${Math.floor(rnd(100, 999))}`,
  };
  // つるすおもりは 50・100・200 g が 2 個ずつ。2 個目の本当の値（前の版の保存にはないので、ここで足す）
  if (!KIT.w2) KIT.w2 = { 50: +rnd(0.0496, 0.0504).toFixed(4), 100: +rnd(0.0994, 0.1006).toFixed(4), 200: +rnd(0.1992, 0.2014).toFixed(4) };
  const W_STOCK = 2;
  const ST = L0.st || {};                // プリントごとの実験台
  // 前の版は、つるすおもりが 1 個だけ（weight: { g }）。下へつないで何個でもつるせる形（weights: [g, …]、上から順）に直す
  Object.values(ST).forEach(b => { if (!b.weights) { b.weights = b.weight ? [b.weight.g] : []; } delete b.weight; });
  const blank = () => ({ cart: null, pulley: null, string: null, weights: [], cushion: false, books: 0, marks: [], hand: null });
  const st = () => (ST[printNo] = ST[printNo] || blank());
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ kit: KIT, st: ST })); } catch (e) { /* 保存できない環境 */ } };
  persist();

  /* ---------------- 形（レールの傾き、カートの位置、糸の長さ） ---------------- */
  const theta = () => { const H = KIT.books.slice(0, st().books).reduce((a, b) => a + b, 0); return Math.atan2(H, EX - BOOK_X); };
  const railBottom = s => { const th = theta(); return { x: EX - (RAIL_L - s) * Math.cos(th), y: TABLE + (RAIL_L - s) * Math.sin(th) }; };
  const U = () => { const th = theta(); return { x: Math.cos(th), y: -Math.sin(th) }; };   // レールに沿って +s（右下）
  const N = () => { const th = theta(); return { x: Math.sin(th), y: Math.cos(th) }; };     // レールに垂直（上）
  const railTop = s => { const b = railBottom(s), n = N(); return { x: b.x + n.x * RAIL_T, y: b.y + n.y * RAIL_T }; };
  const local = (s, a, b) => { const p = railTop(s), u = U(), n = N(); return { x: p.x + u.x * a + n.x * b, y: p.y + u.y * a + n.y * b }; };
  const hookDir = () => (st().cart && st().cart.rev ? -1 : 1);                 // フック（力センサー）の向き：+1＝滑車の側
  const hookPt = s => local(s, hookDir() * (CART_L / 2 + HOOK_OUT), HOOK_H);
  const pulleyC = () => ({ x: PUL_X, y: TABLE + RAIL_T + HOOK_H - PUL_R + (st().pulley ? st().pulley.adj : 0) });
  // クッションは床の上を動かせる。おもりの真下（中心から 10 cm 以内）にあるときだけ、おもりはクッションに着く
  const cushX = () => (st().cushionX == null ? CUSH_X : st().cushionX);
  const surface = () => (st().cushion && Math.abs(cushX() - (PUL_X + PUL_R)) < 0.10 ? CUSH_T : 0);
  const sMin = () => CART_L / 2 + (hookDir() < 0 ? HOOK_OUT : 0), sMax = () => RAIL_L - CART_L / 2 - (hookDir() > 0 ? HOOK_OUT : 0);
  // つるしたおもり（上から順）。1 個ずつフックで下へつなぐので、高さは「つり手＋本体」の合計
  const ws = () => st().weights || (st().weights = []);
  const wHeight = () => ws().reduce((a, g) => a + WEIGHT[g].h + HANGER, 0);
  // 受け止める手：レールの右の端の手前で、カートの前の端を待ち構えている。手のひらの位置（s）は指で動かせる
  // 当たったら、手が 8 cm ほど下がりながら、ゆっくり止める
  // 初めの位置：下がりきったとき、カートの前の端がレールの端の止めの 5 mm 手前に来る所
  const HAND_GIVE = 0.08, HAND_DEF = RAIL_L - HAND_GIVE - 0.005;
  const handS = () => (st().hand == null ? HAND_DEF : st().hand);
  const frontOff = () => CART_L / 2 + (hookDir() > 0 ? HOOK_OUT : 0);   // カートの中心から、滑車の側の前の端（フックが前ならフックの先）まで
  const sHand = () => Math.min(sMax(), handS() - frontOff());              // 手に触れずに置ける、いちばん右
  // 糸：フック → 滑車の上（接線）→ 滑車に沿って → 真下へ。向きが逆なら、カートの上を越えて滑車へ
  function stringGeo(s) {
    const c = st(); if (!c.cart || !c.pulley || !c.string) return null;
    const P = pulleyC(), H = hookPt(s);
    let from = H, extra = 0;
    if (c.cart.rev) { const C = local(s, CART_L / 2, 0.05); extra = Math.hypot(C.x - H.x, C.y - H.y); from = C; }
    const tangent = f0 => { const dx = P.x - f0.x, dy = P.y - f0.y, dist = Math.hypot(dx, dy);
      const tl = Math.sqrt(Math.max(1e-9, dist * dist - PUL_R * PUL_R)), beta = Math.atan2(dy, dx) + Math.asin(Math.min(1, PUL_R / dist));
      return { tl, Tp: { x: f0.x + tl * Math.cos(beta), y: f0.y + tl * Math.sin(beta) } }; };
    let { tl, Tp } = tangent(from);
    // 滑車が低すぎると、糸がレールの端の止めの角にこすれる（糸はそこで折れ曲がり、摩擦で張力の一部が失われる）
    const E = local(RAIL_L, -0.004, 0.018), first = from;
    let rub = null;
    if (from.x < E.x && Tp.x > E.x && from.y + (Tp.y - from.y) * (E.x - from.x) / (Tp.x - from.x) < E.y) {
      rub = E; extra += Math.hypot(E.x - from.x, E.y - from.y); from = E; ({ tl, Tp } = tangent(E));
    }
    const gam = Math.atan2(Tp.y - P.y, Tp.x - P.x), wrap = PUL_R * Math.max(0, gam);
    const Lv = c.string.len - extra - tl - wrap;            // 滑車から下へ垂れる長さ
    const wh = wHeight();
    const yb = P.y - Lv - wh;                              // おもりの底の高さ（糸が張っているとき）
    // seg：フックの側の最初の糸の向き（カートを引く向き）。rub：こすれている角（なければ null）
    const segEnd = rub || Tp;
    return { P, H, from, first, Tp, gam, Lv, wh, yb, rub, seg: { x: segEnd.x - first.x, y: segEnd.y - first.y }, taut: ws().length > 0 && yb >= surface() - 1e-6, tooShort: Lv < 0.03 };
  }
  const cartMass = () => KIT.cart + (st().cart ? KIT.bars.slice(0, st().cart.bars).reduce((a, b) => a + b, 0) : 0);
  // 同じ種類の 2 個目は、本当の値が少し違う（KIT.w2）
  const wMassOf = (list, i) => (list.slice(0, i).includes(list[i]) ? KIT.w2[list[i]] : KIT.w[list[i]]);
  const wMass = () => ws().reduce((a, g, i, l) => a + wMassOf(l, i), 0);

  /* ---------------- 運動（1 ms より細かく刻む） ---------------- */
  // catching：受け止める手に当たって止まっていくところ（catchA：そのときの減速の大きさ）。caught：手で受け止めて支えている
  const ph = { v: 0, a: 0, held: true, catching: false, catchA: 0, caught: false, pull: null, pullF: 0, pulses: [], tMove: 0, land: false, t: 0, enc: 0, crash: 0, T: 0, runK: 1 };
  let sensorZero = 0, zeroBad = false;   // キャリブレーションで引く値、何かかかったままキャリブレーションした
  const swayAmp = () => 0.10 * Math.exp(-(ph.t - ph.tMove) / 2.5);   // 動かした直後はおもりがゆれている
  function forceTrue() {           // 力センサーにかかる本当の力（引く向きが＋）
    const c = st(); if (!c.cart) return 0;
    let F = 0; const g = stringGeo(c.cart.s);
    if (g && g.taut) F += hookDir() * ph.T * (ph.cphi ?? 1);         // 糸はいつも滑車の向き（+s）に引く。フックが逆なら押す向き。センサーは軸に沿った分（T cosφ）を測る
    if (ph.pull) F += ph.pullF;
    // 受け止める手は、カートの車体を持つ（フックには触れない）。力センサーには何も加わらない
    for (const p of ph.pulses) if (ph.t >= p.t0 && ph.t < p.t0 + p.dur) F += p.F * Math.sin(Math.PI * (ph.t - p.t0) / p.dur);
    return F;
  }
  const rawForce = () => forceTrue() + KIT.drift + (ph.t / 60) * 0.01;   // ずれは少しずつ動く
  function step(h) {
    const c = st(), cart = c.cart; if (!cart) return;
    ph.t += h;
    // 手で動かす：指の位置へ、手で動かせる速さ（最大 1.5 m/s）でなめらかに追いつく
    //  （指の位置へ一気に飛ばすと、v–t に実物ではありえない速さ（10 m/s 以上）が出る）
    if (ph.dragTo != null) {
      const ds = ph.dragTo - cart.s, mv = Math.sign(ds) * Math.min(Math.abs(ds), Math.min(1.5, Math.abs(ds) / 0.05) * h), s1 = cart.s + mv;
      const g = stringGeo(s1);
      if (g && g.tooShort && s1 < cart.s) ph.dragTo = ph.dragging ? cart.s : null;
      else { if (!cart.tapeF) ph.enc += hookDir() * mv; cart.s = s1; }
      if (Math.abs(ds) < 1e-5 && !ph.dragging) { ph.dragTo = null; persist(); }
    }
    const m = cartMass(), M = wMass(), th = theta(), sin = Math.sin(th), cos = Math.cos(th);
    const g0 = stringGeo(cart.s), taut = !!(g0 && g0.taut);
    // 糸の傾き：フック（向きが逆ならカートの上の角）から滑車までの糸と、レールとの角 φ
    //  cosφ：レールに沿って引く割合（運動と力センサーの読みに効く）。sinφ：レールへ押しつける割合（滑車が低いと＋＝垂直抗力が増える）
    //  rubK：糸がレールの端の止めにこすれているとき、カートの側に伝わる張力の割合
    if (g0) { const dx = g0.seg.x, dy = g0.seg.y, L = Math.hypot(dx, dy) || 1, u = U(), n = N();
      ph.cphi = (dx * u.x + dy * u.y) / L; ph.sphi = -(dx * n.x + dy * n.y) / L;
      // 角で糸が曲がる角度 α に応じて、張力が e^(−μα) 倍に減る（μ＝0.35。角が鋭いと 3 % ほどは必ず減る）
      if (g0.rub) { const a1 = Math.atan2(dy, dx), a2 = Math.atan2(g0.Tp.y - g0.rub.y, g0.Tp.x - g0.rub.x); ph.rubK = 0.97 * Math.exp(-0.35 * Math.abs(a1 - a2)); } else ph.rubK = 1;
    } else { ph.cphi = 1; ph.sphi = 0; ph.rubK = 1; }
    // ph.T：カートの側の張力（力センサーのフックにかかる）
    if (ph.held) { ph.v = 0; ph.T = taut ? ph.rubK * M * G * (1 + swayAmp() * Math.sin(2 * Math.PI * 1.1 * ph.t)) : 0; return; }
    // 前後の車輪にかかる垂直抗力：糸がフックの高さで引く・加速する・坂の向きで、前と後ろに分かれ方が変わる
    // （止めた車輪の摩擦は、その車輪にかかる垂直抗力で決まる。だから引かれている間と床に着いた後で f が少し違う）
    const Nn = m * G * cos, WB = 0.11, hc = 0.03 + cart.bars * 0.012, d = hookDir();
    const Tf = taut ? (ph.T || 0) * ph.cphi * d : 0, af = (ph.a || 0) * d, gf = m * G * sin * d;
    // 0.5：実物の重心の高さ・車軸の間隔は測っていないので、効き方を半分に抑えている（実測で合わせる）
    const dN = 0.5 * (HOOK_H * (Tf + (ph.pull ? ph.pullF : 0)) - hc * m * af + hc * gf) / WB;
    // 糸がフックを下へ引く力（滑車が低いとき）：フックはカートの端の外なので、前輪が強く押され、後輪は少し浮く
    const Fv = taut ? (ph.T || 0) * ph.sphi : 0;
    const Nf = Math.max(0, Nn / 2 + dN + 1.4 * Fv), Nr = Math.max(0, Nn / 2 - dN - 0.4 * Fv);
    const mu = KIT.muk * ph.runK * (1 + 0.06 * Math.sin(17 * cart.s + KIT.drift * 9) + 0.03 * Math.sin(43 * cart.s)); // テープの巻き方・レールの汚れでゆらぐ
    const locked = (cart.tapeF ? 0.5 : 0) + (cart.tapeR ? 0.5 : 0);
    const fk = mu * ((cart.tapeF ? Nf : 0) + (cart.tapeR ? Nr : 0)), roll = KIT.crr * Nn * (1 - locked) + 0.004 * Math.abs(ph.v);
    let drive = m * G * sin, mass = m;
    if (ph.pull) { const ext = (ph.pull.s - hookSAlong(cart.s)) * hookDir(); ph.pullF = 55 * ext - 3 * ph.v * hookDir(); drive += ph.pullF * hookDir(); }
    // カート：m a ＝ k T cosφ − f、おもり：M a ＝ M g − T（k：こすれで伝わる割合）→ (m ＋ k M cosφ) a ＝ k M g cosφ − f
    const kc = ph.rubK * ph.cphi;
    if (taut) { drive += M * G * kc; mass += M * kc; }
    let a;
    // 受け止める手：カートの前の端が手のひらに届いたら、手が HAND_GIVE だけ下がる間に一定の割合で減速して止める
    if (!ph.catching && ph.v > 0.002 && cart.s + frontOff() >= handS()) { ph.catching = true; ph.catchA = Math.max(0.5, ph.v * ph.v / (2 * HAND_GIVE)); }
    if (ph.catching) { a = -ph.catchA; if (ph.v + a * h <= 0.005) { ph.v = 0; a = 0; ph.catching = false; ph.held = true; ph.caught = true; ph.tMove = ph.t; } }
    else if (Math.abs(ph.v) < 1e-4) {
      const fs = KIT.mus * fk + roll;
      a = Math.abs(drive) <= fs ? 0 : (drive - Math.sign(drive) * (fk + roll)) / mass;
      if (a === 0) ph.v = 0;
    } else a = (drive - Math.sign(ph.v) * (fk + roll)) / mass;
    ph.a = a; const vOld = ph.v; ph.v += a * h;
    if (vOld !== 0 && Math.sign(ph.v) !== Math.sign(vOld) && !ph.pull && Math.abs(drive) <= KIT.mus * fk + roll) ph.v = 0; // 摩擦で止まる
    ph.T = taut ? Math.max(0, ph.rubK * M * (G - a)) : 0;   // おもりの側は M(g − a)、カートの側はその k 倍
    const ds = ph.v * h;
    let s = cart.s + ds;
    // 糸が短くて、おもりが滑車に当たる位置より左へは行けない
    const gNew = stringGeo(s);
    if (gNew && gNew.tooShort && ds < 0) { s = cart.s; ph.v = 0; }
    // 前輪が回っていれば、回転を数える（前輪＝フックの側。前輪を止めると数えない）
    if (!cart.tapeF) ph.enc += hookDir() * (s - cart.s);
    cart.s = s;
    // おもりが床（クッション）に着く：糸がゆるむ。クッションがないと強くはねて、糸が一瞬引かれる
    const g1 = stringGeo(s);
    if (taut && g1 && !g1.taut && ph.v > 0) {
      ph.land = true;
      const soft = surface() > 0;
      ph.pulses.push({ t0: ph.t + (soft ? 0.09 : 0.06), dur: soft ? 0.05 : 0.04, F: hookDir() * (soft ? 0.25 : 0.9) * (M / 0.2) });
    }
    // ゆるんだ糸がまた張る（カートが戻った）：おもりを持ち上げる。運動量を分け合い、糸に強い力
    if (!taut && g1 && g1.taut && ph.v < 0) {
      const v2 = m * ph.v / (m + M); ph.pulses.push({ t0: ph.t, dur: 0.02, F: hookDir() * M * Math.abs(v2) / 0.01 }); ph.v = v2;
    }
    // レールの端の止め：はね返る。フックの側でぶつかると、力センサーが強く押される
    const lo = sMin(), hi = sMax();
    if (cart.s > hi) { cart.s = hi; if (ph.v > 0) { if (hookDir() > 0) ph.pulses.push({ t0: ph.t, dur: 0.018, F: -Math.min(40, 6 + 25 * ph.v * m) }); ph.v = -0.3 * ph.v; ph.crash++; } }
    if (cart.s < lo) { cart.s = lo; if (ph.v < 0) { if (hookDir() < 0) ph.pulses.push({ t0: ph.t, dur: 0.018, F: -Math.min(40, 6 + 25 * -ph.v * m) }); ph.v = -0.3 * ph.v; ph.crash++; } }
    if (ph.pulses.length > 20) ph.pulses = ph.pulses.filter(p => ph.t < p.t0 + p.dur);
  }
  const hookSAlong = s => s + hookDir() * (CART_L / 2 + HOOK_OUT);

  /* ---------------- 測定（app.js から呼ばれる） ---------------- */
  let rec = null;
  const nz = s => s * (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  function sample() {
    const cart = st().cart;
    const x = cart && st().cart && cart.power ? Math.round((ph.enc - rec.enc0) / COUNT) * COUNT : 0;
    const dtS = 1 / RATE, v = rec.lastX == null ? 0 : (x - rec.lastX) / dtS;
    rec.lastX = x;
    const F = cart ? Math.round((rawForce() - sensorZero + nz(0.012)) * 1000) / 1000 : 0;
    rec.tr.T.push(+(rec.n * dtS).toFixed(4)); rec.tr.X.push(x); rec.tr.F.push(F); rec.tr.V.push(+v.toFixed(4));
    rec.n++;
    watch();
  }
  // 測定のようすを見ておく（終わってから、準備の忘れ・測れていない所を知らせるため。下の diagnose）
  //  taut：糸が張っていたことがある、land：張っていた糸がゆるんだ（おもりが床に着いた）、rel：放した、move：動いた距離
  //  handT・endT：糸が張ったまま手（レールの端）で止まった、handL・endL：床に着いたあと手（レールの端）に当たった
  function watch() {
    const R = rec.d, cart = st().cart; if (!cart) return;
    const g = stringGeo(cart.s), taut = !!(g && g.taut);
    if (taut) R.taut = true; else if (R.taut && !R.land) { R.land = true; R.crashL = ph.crash; }
    if (!ph.held || ph.catching) R.rel = true;
    R.move = Math.max(R.move, Math.abs(cart.s - R.s0));
    if (ph.catching) { if (taut) R.handT = true; else if (R.land) R.handL = true; }
    if (ph.crash > R.crash0) { if (taut) R.endT = true; else if (R.land && ph.crash > R.crashL) R.endL = true; }
  }
  // 終わってから知らせる失敗。上から順に調べ、最初に当たったものを出す
  //  sym：起きたことと見る所（1 回目）、ans：原因と直し方（同じ失敗が 2 回続いたとき）、at：実験台で光らせる所
  function diagnose(R) {
    const c = st(), cart = c.cart, force = usesForce(), pull = printNo !== 2;
    const flat = '力がほとんど変わりませんでした。実験台で、糸とおもりを確かめてください。';
    const still = 'カートが動きませんでした（速さがずっと 0 m/s）。実験台で、カートのまわりを確かめてください。';
    if (!cart) return null;
    if (R.movingAtStart) return { k: 'early-release', at: 'cart', sym: '測定を始めたとき、カートはもう動いていました。グラフの始めを見てください。', ans: '先に「測定開始」を押し、それから「手を放す」を押してください。カートは、放す位置に戻してから測ります。' };
    if (!R.rel && R.move >= 0.01) return { k: 'byhand', at: 'release', sym: 'カートを手で持ったまま動かしていました。手を放したあとの動きは記録されていません。', ans: 'カートを放す位置に置いて「測定開始」を押し、それから「手を放す」を押してください。測定中は、カートを手で動かさないでください。' };
    if (!R.rel) return { k: 'norelease', at: 'release', sym: still, ans: '「手を放す」を押していません。測定を始めてから、「手を放す」を押してください。' };
    if (pull) {
      const sym = force ? flat : still;
      if (!c.pulley || !c.string) return { k: 'nostring', at: 'string', sym, ans: c.pulley ? '糸が結ばれていません。道具箱の糸を、カートのフックか滑車へ運んでください。' : '滑車と糸がありません。道具箱から滑車を机の右の端へ、糸をカートのフックへ運んでください。' };
      if (!ws().length) return { k: 'noweight', at: 'weight', sym, ans: 'おもりがつるされていません。道具箱のおもりを、糸の端（滑車の下）へ運んでください。' };
      if (!R.taut) return { k: 'slack', at: 'weight', sym, ans: '糸がたるんでいて、おもりが床（クッション）に着いたままです。おもりを指で上へ動かして、糸を短くしてください。' };
      if (cart.rev) return { k: 'rev', at: 'cart', sym: force ? '力がマイナスになりました。実験台で、カートと糸を確かめてください。' : '速さがマイナスになりました。実験台で、カートと糸を確かめてください。', ans: 'カートの向きが逆です。カートを押して「向きを変える」で、フックを滑車の側に向けてください。' };
    }
    if (R.move < 0.01) {
      if (printNo === 2 && !c.books) return { k: 'flat', at: 'books', sym: still, ans: 'レールが傾いていません。道具箱の本を、レールの左の端の下へ運んでください。' };
      if (cart.tapeF) return { k: 'front-tape', at: 'cart', sym: still, ans: '前の車輪をテープで止めています。前の車輪の回転で位置と速さを測るので、止めるのは後ろの車輪です。カートを押して、車輪のテープを直してください。' };
      if (R.caughtAtStart) return { k: 'athand', at: 'hand', sym: still, ans: 'カートが、受け止めた位置（手のところ）のままです。カートを指で放す位置まで戻してから測ってください。' };
      return { k: 'nomove', at: 'cart', sym: still, ans: still };
    }
    if (cart.tapeF && R.move > 0.05) return { k: 'front-tape', at: 'cart', sym: 'カートは動いたのに、位置と速さが 0 のままでした。カートの車輪を確かめてください。', ans: '前の車輪をテープで止めています。前の車輪の回転で位置と速さを測るので、止めるのは後ろの車輪です。カートを押して、車輪のテープを直してください。' };
    if (printNo === 4 && !cart.tapeR && (R.handL || R.endL)) return { k: 'no-tape', at: 'cart', sym: 'おもりが床に着いたあと、カートがあまり遅くならずに、手（レールの端）に当たりました。カートの車輪を確かめてください。', ans: '後ろの車輪がテープで止められていません。カートを押して、後ろの車輪にテープを巻いてください。' };
    if (pull && (R.handT || R.endT)) return { k: 'stop-taut', at: 'hand', sym: 'おもりが床に着く前に、カートが止められました。F–x で、力が 0 に下がる所がありません。', ans: '受け止める手が近すぎます。手をレールの右の端のほうへ動かすか、カートを放す位置を左にしてください。' };
    if (printNo === 4 && (R.handL || R.endL)) return { k: 'stop-short', at: 'hand', sym: 'カートが摩擦で止まる前に、手（レールの端）に当たりました。', ans: '受け止める手を、レールの右の端まで動かしてください。それでも当たるときは、カートを放す位置を左にしてください。' };
    if (R.cut) return { k: 'cut', at: 'rec', sym: 'カートが動いている途中で、測定が止まりました。グラフの終わりを見てください。', ans: 'カートが止まってから「停止」を押してください。' };
    if (force && R.land && (!zeroedAt || R.zeroBad)) return { k: 'zero', at: 'zero', sym: 'おもりが床に着いて糸がゆるんだあとも、力が 0 N になっていません。F–x の終わりのほうを見てください。',
      ans: R.zeroBad ? 'おもりをつるしたまま、キャリブレーションをしました。糸からおもりを外して、もう一度キャリブレーションをしてください。' : 'キャリブレーションをしていません。糸からおもりを外して、キャリブレーションをしてください。' };
    return null;
  }
  // 同じ失敗が続いたら答えを言う（プリントごとに、直前の失敗と回数を覚える）
  const MISS_KEY = 'energy-lab.miss';
  const MISS = JSON.parse(localStorage.getItem(MISS_KEY) || '{}');
  function report(R) {
    const d = diagnose(R), m = MISS[printNo];
    if (!d) { delete MISS[printNo]; } else MISS[printNo] = { k: d.k, n: m && m.k === d.k ? m.n + 1 : 1 };
    try { localStorage.setItem(MISS_KEY, JSON.stringify(MISS)); } catch (e) { /* 保存できない */ }
    if (!d) return coachAnalysis();
    const second = MISS[printNo].n >= 2;
    // 測定のあとの案内（1 回目の測定・測定の切り替え）が出ていれば、閉じてから出す
    const busy = () => document.querySelector('.ov.show') || $('coach').classList.contains('show');
    const show = () => {
      if (busy()) return setTimeout(show, 300);
      popup(second ? 'うまく測れない原因' : '測定の結果', second ? d.ans : d.sym, () => { setPane('bench'); focusOn(d.at); }, { ok: '実験台で確かめる' });
    };
    setTimeout(show, 50);
  }
  window.LAB = {
    begin(tr, onTick) {
      // 測定を始めたら、左の列をグラフにする（組み立ては済んでいるので、道具箱は隠してよい）
      // 「分析」の画面で始めたときは、実験台に戻す（手を放すのは実験台）
      if (document.body.dataset.pane !== 'bench') setPane('bench');
      if (document.body.dataset.lay === 'tab') { const b = document.querySelector('#ltabs button[data-t=graph]'); if (b) b.click(); }
      tr.tb = !!st().built || undefined;   // 先生用で組んだ装置で測った回
      const cart = st().cart;
      const d = { s0: cart ? cart.s : 0, move: 0, crash0: ph.crash, movingAtStart: !ph.held && Math.abs(ph.v) > 0.01, caughtAtStart: ph.caught, zeroBad };
      rec = { tr, onTick, n: 0, acc: 0, enc0: ph.enc, lastX: null, ticks: 0, d }; sample(); setTimeout(coachRelease, 250); },
    end() {   // 停止しても実験台のまま（グラフは実験台の画面でも見える。分析は「分析」の画面で）
      if (rec) { rec.d.cut = !ph.held && Math.abs(ph.v) > 0.02; const R = rec.d; rec = null; report(R); }
      rec = null; gSig = '';
    },
    // キャリブレーション：力センサーに何かかかったまま行うと、その力も 0 にしてしまう（zeroBad）
    reading: () => st().cart ? rawForce() - sensorZero : 0,   // 今の力センサーの値（キャリブレーションのようすを見せる）
    zero(on) { sensorZero = on ? rawForce() : 0; zeroBad = on && Math.abs(forceTrue()) > 0.05; },
    // この画面の回に、先生用の「装置を組む」で組んだ装置で測った回があるか（画像の枠の下と QR の SK2VT.）
    teacherBuilt: () => (S.trials[printNo] || []).some(t => t.tb),
    cartNo: () => KIT.cartNo,
    _dbg: { st, ph, KIT, stringGeo, cartMass, wMass, cartScr: () => { const p = local(st().cart.s, 0, 0.03), r = cv.getBoundingClientRect(); return [r.left + SX(p.x), r.top + SY(p.y)]; } }, // 動作確認用
  };

  /* ---------------- 画面（実験台）を差し込む ---------------- */
  const $ = id => document.getElementById(id);
  document.body.classList.add('labmode'); // 「lab」は style.css の入力欄の見出しの名前と重なるので使わない
  $('banner').innerHTML = `半オンライン実験（シミュレーション）${TEACHER ? '　<b>先生用</b>　<button id="btnStuLink" class="linkbtn">生徒用のリンクをコピー</button>' : ''}　<button id="btnReset" class="linkbtn">記録と実験台を初めの状態に戻す</button>`;
  // 生徒に渡すリンク：今のページから ?teacher を除いたもの（先生用で試したあと、そのまま欠席者に渡せる）
  if (TEACHER) $('btnStuLink').onclick = () => {
    const u = location.origin + location.pathname, done = () => toast('生徒用のリンクをコピーしました。');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(u).then(done, () => popup('生徒用のリンク', u));
    else popup('生徒用のリンク', u);
  };
  $('btnReset').onclick = () => popup('初めの状態に戻す', 'この端末の測定データと実験台をすべて消します。\n消したデータは元に戻せません。', () => {
    localStorage.removeItem(TEACHER ? 'energy-lab.v1.teacher' : 'energy-lab.v1'); localStorage.removeItem(KEY); location.reload();
  }, { ok: '消す', alt: ['キャンセル', () => {}], danger: true });
  // 上の帯に「実験台／グラフ」の切り替え
  const seg = document.createElement('div'); seg.className = 'seg'; seg.id = 'paneSeg';
  // 「分析」：グラフの範囲を決めて値を読み、画像を保存する画面。左の列の「グラフ」（測定中に見るだけの小さいグラフ）と呼び分ける
  seg.innerHTML = '<button data-p="bench">実験台</button><button data-p="graph">分析</button>';
  $('vMeas').querySelector('.bar .spacer').before(seg);
  seg.querySelectorAll('button').forEach(b => b.onclick = () => setPane(b.dataset.p));
  function setPane(p) {
    document.body.dataset.pane = p; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
    if (p === 'graph') { redraw(); } else { fit(); }
  }
  const bench = document.createElement('main'); bench.className = 'bench'; bench.id = 'bench';
  bench.innerHTML = `
    <div class="ltabs" id="ltabs"><button data-t="tray" class="on">道具箱</button><button data-t="graph">グラフ</button></div>
    <aside class="tray" id="tray"></aside>
    <section class="gpanel" id="gpanel">
      <div class="gp-h" id="gpHead"><span id="ipadDot" class="dot off"></span><span id="ipadTxt">未接続</span><span class="spacer"></span><button class="gp-btn" id="gpMin" aria-label="小さくする">－</button><button class="gp-btn gp-go" id="gpGo">分析する</button></div>
      <div class="gp-body"><div class="gp-c gp-f"><span class="gp-t"><i style="background:var(--F)"></i>F–x</span><canvas id="gpA"></canvas></div><div class="gp-c"><span class="gp-t"><i style="background:var(--v)"></i>v–t</span><canvas id="gpB"></canvas></div></div>
      <span class="gp-grip" id="gpGrip" aria-hidden="true"></span>
    </section>
    <div class="stage"><canvas id="cvBench"></canvas>
      <div class="zoomer"><button class="btn" id="btnFit">全体</button><button class="btn" id="btnZin" aria-label="拡大">＋</button><button class="btn" id="btnZout" aria-label="縮小">－</button><button class="btn hintbtn" id="btnHint" aria-pressed="false">ヒント</button></div>
    </div>
    <div class="btool">
      <button class="recbtn" id="bRec"><span class="recdot"></span><span class="rectxt"><b id="bRecT">測定開始</b></span></button>
      <button class="btn zbtn forceonly" id="bZero">キャリブレーション<span class="zcheck" id="bZeroOk"></span></button>
      <span class="sep"></span>
      <button class="btn hand" id="bRelease">手を放す</button>
      <div class="spacer"></div>
      <button class="btn tool-t" id="tRuler">メジャー</button>
      <button class="btn tool-t" id="tProt">分度器</button>
      <button class="btn tool-t" id="tScale">天びん</button>
    </div>`;
  $('vMeas').appendChild(bench);
  // 実験台の画面でグラフを見る配置（試作：?lay=side 右に縦並び／bottom 下に横並び／tab 道具箱と切り替え／float 机の下に小窓）
  // 決定（2026-11-30）：tab（左の列を「道具箱／グラフ」で切り替え、測定開始でグラフへ）。ほかの案は ?lay= で見比べられるよう残す
  const LAY = ['side', 'bottom', 'tab', 'float'].includes(Q.get('lay')) ? Q.get('lay') : 'tab';
  document.body.dataset.lay = LAY;
  if (LAY === 'float') bench.querySelector('.stage').appendChild($('gpanel'));
  $('ltabs').querySelectorAll('button').forEach(b => b.onclick = () => {
    document.body.dataset.lt = b.dataset.t; $('ltabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); requestAnimationFrame(fit); gSig = '';
  });
  document.body.dataset.lt = 'tray';
  const pop = document.createElement('div'); pop.className = 'ov'; pop.id = 'ovLab'; pop.setAttribute('role', 'dialog');
  pop.innerHTML = '<div class="pop labpop"><h3 id="lpT"></h3><div id="lpB"></div><div class="pop-foot" id="lpF"></div></div>';
  document.body.appendChild(pop);

  /* ---------------- 道具箱 ---------------- */
  const PARTS = [
    { id: 'cart', name: 'スマートカート' }, { id: 'bar', name: '載せるおもり 200 g' }, { id: 'pulley', name: '滑車' },
    { id: 'string', name: '糸' }, { id: 'w50', name: 'つるすおもり 50 g' }, { id: 'w100', name: 'つるすおもり 100 g' },
    { id: 'w200', name: 'つるすおもり 200 g' }, { id: 'cushion', name: 'クッション' }, { id: 'book', name: '本' },
    { id: 'tape', name: '養生テープ（印）' }, { id: 'fusen', name: '付箋' }, { id: 'sticker', name: '丸いシール' },
  ];
  // 道具箱の小さな絵：実験台に描くものと同じ色・形（つるすおもりは重さで大きさが変わる）
  const sv = b => `<svg class="pic" viewBox="0 0 36 26" aria-hidden="true" stroke="#1b1d21" stroke-width="1.2">${b}</svg>`;
  const wt = (w, h) => `<line x1="18" y1="2" x2="18" y2="${24 - h}"/><rect x="${18 - w / 2}" y="${24 - h}" width="${w}" height="${h}" rx="1.5" fill="#a9afb8"/>`;
  const ICON = {
    cart: sv('<rect x="3" y="8" width="28" height="11" fill="#eef0f3"/><rect x="25" y="10" width="5" height="7" fill="#d0d5dc"/><line x1="31" y1="13" x2="34" y2="13"/><circle cx="9" cy="21" r="2.6" fill="#2a2d33" stroke="none"/><circle cx="25" cy="21" r="2.6" fill="#2a2d33" stroke="none"/>'),
    bar: sv('<rect x="7" y="10" width="22" height="7" fill="#9aa1ab"/>'),
    pulley: sv('<rect x="19" y="13" width="5" height="11" fill="#c9ced5"/><circle cx="20" cy="10" r="7" fill="#fff"/><circle cx="20" cy="10" r="1.3" fill="#1b1d21"/>'),
    string: sv('<path d="M3 20 C 10 4, 18 24, 24 8 S 33 10, 33 4" fill="none"/>'),
    w50: sv(wt(9, 7)), w100: sv(wt(11, 9)), w200: sv(wt(13, 12)),
    cushion: sv('<rect x="3" y="14" width="30" height="8" rx="3" fill="#dfe7ee"/>'),
    book: sv('<rect x="6" y="15" width="24" height="5" fill="#d7d2c8"/><rect x="7" y="10" width="24" height="5" fill="#cfd6dc"/><rect x="5" y="5" width="24" height="5" fill="#ddd4d0"/>'),
    tape: sv('<rect x="3" y="16" width="30" height="5" fill="#d4d8dd"/><rect x="14" y="14" width="8" height="3" fill="#f2c14e" stroke="#6b5a20"/>'),
    fusen: sv('<rect x="3" y="16" width="30" height="5" fill="#d4d8dd"/><rect x="13" y="6" width="10" height="10" fill="#f7c1cd" stroke="#8a4a5a"/>'),
    sticker: sv('<circle cx="18" cy="13" r="6" fill="#e04f5f" stroke="none"/><circle cx="18" cy="13" r="1.4" fill="#fff" stroke="none"/>'),
  };
  function renderTray() {
    const c = st();
    // 道具箱に残っている数（なくなったら点線の枠）
    const left = { cart: c.cart ? 0 : 1, bar: 2 - (c.cart ? c.cart.bars : 0), pulley: c.pulley ? 0 : 1, string: c.string ? 0 : 1, cushion: c.cushion ? 0 : 1, book: 12 - c.books,
      sticker: c.cart && c.cart.sticker ? 0 : 1, tape: 6, fusen: 6 };
    [50, 100, 200].forEach(g => { left['w' + g] = W_STOCK - ws().filter(x => x === g).length; });
    const many = { bar: 1, book: 1, w50: 1, w100: 1, w200: 1 };   // 数を出す道具
    $('tray').innerHTML = (TEACHER ? '<button class="build" id="bBuild">装置を組む</button>' : '') + '<div class="tray-h">押すか運ぶと、実験台に置けます</div>'
      + PARTS.map(p => `<button class="part ${left[p.id] > 0 ? '' : 'used'}" data-id="${p.id}">${ICON[p.id] || ''}<span>${p.name}</span>${many[p.id] ? `<em class="cnt">×${left[p.id]}</em>` : ''}</button>`).join('')
      + '<button class="part clear" id="bClear"><span>すべて片付ける</span></button>';
    $('tray').querySelectorAll('.part[data-id]').forEach(b => b.addEventListener('pointerdown', e => partDown(e, b)));
    $('bClear').onclick = () => { if (rec) return; ST[printNo] = blank(); resetPh(); persist(); renderTray(); };
    if (TEACHER) $('bBuild').onclick = build;
  }
  const say = t => toast(t);
  // 置ける場所（道具箱から運んだときの判定と、運んでいる間に光らせる所）
  const distRail = (wx, wy) => { const s = sAt(wx, wy), p = railTop(Math.max(0, Math.min(RAIL_L, s))); return { s, d: Math.hypot(wx - p.x, wy - p.y) }; };
  const ZONE = {
    rail: (wx, wy) => { const r = distRail(wx, wy); return r.d < 0.10 && r.s > -0.02 && r.s < RAIL_L + 0.02; },
    cart: (wx, wy) => { const c = st().cart; if (!c) return false; const p = local(c.s, 0, 0.03); return Math.abs((wx - p.x) * U().x + (wy - p.y) * U().y) < CART_L / 2 + 0.06 && Math.abs((wx - p.x) * N().x + (wy - p.y) * N().y) < 0.10; },
    pulley: (wx, wy) => wx > TABLE_X1 - 0.15 && wx < TABLE_X1 + 0.15 && Math.abs(wy - TABLE) < 0.15,
    string: (wx, wy) => { const c = st(); if (!c.cart || !c.pulley) return false; const h = hookPt(c.cart.s), P = pulleyC(); return Math.hypot(wx - h.x, wy - h.y) < 0.10 || Math.hypot(wx - P.x, wy - P.y) < 0.10; },
    weight: (wx, wy) => !!st().string && Math.abs(wx - (PUL_X + PUL_R)) < 0.12 && wy < pulleyC().y,
    floor: (wx, wy) => wy < 0.22 && wy > -0.1 && wx > -0.1 && wx < 1.65,
    books: (wx, wy) => Math.abs(wx - BOOK_X) < 0.16 && wy > TABLE - 0.05 && wy < railBottom(0.1).y + 0.15,
  };
  const ZONE_OF = { cart: 'rail', tape: 'rail', fusen: 'rail', bar: 'cart', sticker: 'cart', pulley: 'pulley', string: 'string', w50: 'weight', w100: 'weight', w200: 'weight', cushion: 'floor', book: 'books' };
  const WHERE = { rail: 'レールの上', cart: 'カートの上', pulley: '机の右の端', string: 'カートのフックか滑車', weight: '糸の端（滑車の下）', floor: '床の上', books: 'レールの左の端の下' };
  // id：道具の名前。at：運んで放した位置（実験台の座標）。at がないのは、道具箱で押しただけのとき（決まった位置に置く）
  function place(id, at) {
    if (rec && id !== 'tape' && id !== 'fusen') return say('測定中は器具を変えられません。');
    const c = st(), z = ZONE_OF[id];
    if (at && !ZONE[z](at.x, at.y)) return say(`${PARTS.find(p => p.id === id).name}は、${WHERE[z]}に置いてください。`);
    const sOn = at ? distRail(at.x, at.y).s : null;
    if (id === 'cart') {
      if (c.cart) { if (!at) return openDetail('cart'); c.cart.s = sOn; }
      // 向きは初めから正しく置く（フック＝力センサーを滑車の側）。先生「フックを糸につけるのは当たり前だから、デフォルトで正しい向きに」
      // 向きを変えることはできる（拡大して「向きを変える」）。逆向きにすると v・x・F の符号が逆になる
      else { c.cart = { s: sOn ?? 0.40, rev: false, bars: 0, tapeF: false, tapeR: false, power: true, sticker: false }; resetPh(); }
    }
    else if (id === 'bar') { if (!c.cart) return say('先にカートをレールに置いてください。'); if (c.cart.bars >= 2) return say('カートに載せられるおもりは 2 個までです。'); c.cart.bars++; }
    else if (id === 'pulley') { if (c.pulley && !at) return openDetail('pulley'); c.pulley = c.pulley || { adj: 0 }; }   // 初めは糸が水平になる高さ（ずらすと、糸が傾く・端の止めにこすれる）
    else if (id === 'string') {
      if (!c.cart || !c.pulley) return say('糸を結ぶには、カートと滑車が必要です。');
      if (c.string && !at) return openDetail('string');
      if (!c.string) { c.string = { len: 1.0 }; fitString(c.cart.s); }
    } else if (id[0] === 'w') {
      if (!c.string) return say('おもりをつるすには、先に糸を結んでください。');
      const g = +id.slice(1);
      if (ws().filter(x => x === g).length >= W_STOCK) return say(`${g} g のおもりは、もうありません。`);
      if (ws().length >= 4) return say('つなげるおもりは 4 個までです。');
      ws().push(g);   // いちばん下のおもりのフックにつなぐ
    } else if (id === 'cushion') { c.cushion = true; c.cushionX = at ? at.x : CUSH_X; }
    else if (id === 'book') { if (c.books >= 12) return; if (c.cart && !ph.held) return say('カートを手で支えてから本を置いてください。'); c.books++; }
    else if (id === 'tape' || id === 'fusen') { if (c.marks.length >= 6) return say('印は 6 個までです。'); c.marks.push({ s: sOn != null ? Math.max(0.01, Math.min(RAIL_L - 0.01, sOn)) : (id === 'tape' ? 1.0 : 0.8), kind: id }); }
    else if (id === 'sticker') { if (!c.cart) return say('先にカートをレールに置いてください。'); c.cart.sticker = true; }
    clampCart(); ph.tMove = ph.t; persist(); renderTray();
  }
  // 道具箱から運ぶ：横（縦向きの画面では上）へ引き出すと運べる。縦に動かすと道具箱が流れる
  window.LAB._dbg.place = place;   // 動作確認用（道具箱から置く）
  let carry = null;
  function partDown(e, b) {
    const id = b.dataset.id; carry = { id, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, over: null };
    b.setPointerCapture(e.pointerId);
    b.onpointermove = ev => {
      if (!carry) return;
      const dx = ev.clientX - carry.x0, dy = ev.clientY - carry.y0;
      if (!carry.moved && Math.hypot(dx, dy) > 8) {
        carry.moved = true; const gh = document.createElement('div'); gh.className = 'ghost'; gh.textContent = b.textContent; document.body.appendChild(gh); carry.ghost = gh;
      }
      if (!carry.moved) return;
      carry.ghost.style.left = ev.clientX + 'px'; carry.ghost.style.top = ev.clientY + 'px';
      const r = cv.getBoundingClientRect(), inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      carry.over = inside ? { x: WX(ev.clientX - r.left), y: WY(ev.clientY - r.top) } : null;
    };
    const end = ev => {
      b.onpointermove = b.onpointerup = b.onpointercancel = null;
      if (!carry) return; const k = carry; carry = null; if (k.ghost) k.ghost.remove();
      if (ev.type === 'pointercancel') return;   // 道具箱が流れた（運んでいない）
      if (!k.moved) place(k.id); else if (k.over) place(k.id, k.over);
    };
    b.onpointerup = end; b.onpointercancel = end;
  }
  // 先生用：プリントの手順どおりの装置を一度に組む（キャリブレーションは測定画面で行う）
  function build(quiet) {
    if (rec) return;
    const c = ST[printNo] = blank();
    if (printNo === 2) {
      let n = 0, H = 0; while (n < 12 && Math.atan2(H, EX - BOOK_X) < 10 * Math.PI / 180) H += KIT.books[n++];
      c.books = n; c.cart = { s: 0.30, rev: false, bars: 0, tapeF: false, tapeR: false, power: true, sticker: true };
      c.marks = [{ s: 1.0, kind: 'tape' }];
    } else {
      c.cart = { s: 0.4, rev: false, bars: 2, tapeF: false, tapeR: printNo === 4, power: true, sticker: false };
      c.pulley = { adj: 0 }; c.cushion = true; c.weights = [200];
      // 放す位置：No.4 は止まるまでの分を空ける。おもりの底からクッションまで 0.50 m になる糸の長さ
      const s0 = printNo === 4 ? 0.12 : 0.40; c.cart.s = s0; c.string = { len: 1.0 }; fitString(s0);
      c.marks = [{ s: s0 + CART_L / 2, kind: 'tape' }];
      // No.4 は摩擦で止まるまで滑らせる（L を測る）ので、受け止める手はレールの端まで下げておく
      if (printNo === 4) c.hand = RAIL_L - 0.005;
    }
    // built：この装置で測った回は、画像と QR に「先生用で組んだ装置」と残す（器具を動かしても、全部片づけるまで消えない）
    c.built = true;
    resetPh(); persist(); renderTray(); if (quiet !== true) say('装置を組みました。');
  }
  // 糸の長さ：カートが今の位置にあるとき、おもりの底からクッション（なければ床）まで 0.50 m（プリントの h）になる長さ
  //  おもりをまだつるしていないときは、200 g を 1 個つるしたときの高さで合わせる
  function fitString(s) {
    const c = st(), whAdd = ws().length ? 0 : WEIGHT[200].h + HANGER;
    for (let k = 0; k < 40; k++) { const g = stringGeo(s); if (!g) return; c.string.len += (g.yb - whAdd - surface()) - 0.50; }
    c.string.len = Math.max(0.40, Math.min(2.0, c.string.len));
  }
  function clampCart() {
    const c = st(); if (!c.cart) return;
    c.cart.s = Math.min(sHand(), Math.max(sMin(), c.cart.s));
    // 糸が短すぎる位置なら、おもりが滑車に当たらない所まで右へ
    for (let k = 0; k < 200; k++) { const g = stringGeo(c.cart.s); if (!g || !g.tooShort) break; c.cart.s += 0.005; if (c.cart.s > sHand()) { c.cart.s = sHand(); break; } }
  }
  function resetPh() { Object.assign(ph, { v: 0, held: true, catching: false, caught: false, pull: null, pulses: [], land: false, tMove: ph.t, T: 0 }); }

  /* ---------------- 拡大して見る・合わせる（器具を押したとき） ---------------- */
  let detail = null;
  function openDetail(kind, arg) {
    if (rec && kind !== 'mark') return;
    detail = { kind, arg }; const c = st();
    const T = $('lpT'), B = $('lpB'), F = $('lpF');
    const btn = (id, t, cls = 'btn') => `<button class="${cls}" id="${id}">${t}</button>`;
    F.innerHTML = btn('lpRemove', '片付ける', 'btn dangerline') + '<span class="spacer"></span>' + btn('lpClose', '閉じる', 'save');
    if (kind === 'cart') {
      T.textContent = 'スマートカート（上から見た図）';
      B.innerHTML = `<canvas id="cvTop" class="topview"></canvas>
        <div class="lprow">${btn('lpTurn', '向きを変える')}${btn('lpBarM', 'おもりを 1 個降ろす')}</div>
        <p class="lpnote">車輪を押すと、養生テープを巻いたり、はがしたりできます。</p>`;
      drawTop(); $('cvTop').onclick = e => tapTop(e);
      $('lpTurn').onclick = () => { c.cart.rev = !c.cart.rev; clampCart(); persist(); drawTop(); };
      $('lpBarM').onclick = () => { if (c.cart.bars > 0) c.cart.bars--; persist(); drawTop(); renderTray(); };
      $('lpRemove').onclick = () => { if (connected) disconnect(''); c.cart = null; c.string = null; c.weights = []; resetPh(); closeDetail(); };
    } else if (kind === 'pulley') {
      T.textContent = '滑車の高さ';
      B.innerHTML = `<canvas id="cvPul" class="pulview"></canvas><div class="lprow">${btn('lpUp', '▲ 上げる')}${btn('lpDn', '▼ 下げる')}</div>`;
      const mv = d => { c.pulley.adj = Math.max(-0.05, Math.min(0.08, c.pulley.adj + d)); clampCart(); persist(); drawPul(); };
      $('lpUp').onclick = () => mv(0.003); $('lpDn').onclick = () => mv(-0.003); drawPul();
      $('lpRemove').onclick = () => { c.pulley = null; c.string = null; c.weights = []; closeDetail(); };
    } else if (kind === 'string') {
      T.textContent = '糸の長さ';
      B.innerHTML = `<p class="lpnote">糸を結び直して、長さを変えます。</p><input type="range" id="lpLen" min="0.40" max="2.00" step="0.005" value="${c.string.len}" class="lprange"><div class="lprow lpends"><span>短い</span><span>長い</span></div>`;
      $('lpLen').oninput = e => { c.string.len = +e.target.value; clampCart(); ph.tMove = ph.t; persist(); };
      $('lpRemove').onclick = () => { c.string = null; c.weights = []; closeDetail(); };
    } else if (kind === 'weight') {
      // つないだ順（上から）。外せるのはいちばん下だけ（実物も下から外す）。足すときは道具箱から運ぶ
      T.textContent = 'つるしたおもり';
      const list = ws();
      B.innerHTML = `<p class="lpnote">上から ${list.map(g => `${g} g`).join('、')}（${list.length} 個）。足すときは、道具箱から運んでつなぎます。</p>
        <div class="lprow">${btn('lpWoff', `いちばん下の ${list[list.length - 1]} g を外す`)}</div>`;
      $('lpWoff').onclick = () => { list.pop(); clampCart(); ph.tMove = ph.t; persist(); renderTray(); if (list.length) openDetail('weight'); else closeDetail(); };
      $('lpRemove').onclick = () => { c.weights = []; closeDetail(); };
    } else if (kind === 'books') {
      T.textContent = '重ねた本';
      B.innerHTML = `<div class="lprow">${btn('lpBp', '1 冊のせる')}${btn('lpBm', '1 冊とる')}</div><p class="lpnote" id="lpBn"></p>`;
      const upd = () => { $('lpBn').textContent = `いま ${c.books} 冊`; };
      $('lpBp').onclick = () => { if (c.books < 12) c.books++; clampCart(); persist(); upd(); };
      $('lpBm').onclick = () => { if (c.books > 0) c.books--; clampCart(); persist(); upd(); };
      upd(); $('lpRemove').onclick = () => { c.books = 0; closeDetail(); };
    } else if (kind === 'cushion') {
      T.textContent = 'クッション'; B.innerHTML = '';
      $('lpRemove').onclick = () => { c.cushion = false; clampCart(); closeDetail(); };
    } else if (kind === 'mark') {
      const mk = c.marks[arg]; T.textContent = mk.kind === 'tape' ? '養生テープの印' : '付箋'; B.innerHTML = '<p class="lpnote">印は指で動かせます。</p>';
      $('lpRemove').onclick = () => { c.marks.splice(arg, 1); closeDetail(); };
    }
    $('lpClose').onclick = closeDetail;
    pop.classList.add('show');
    requestAnimationFrame(() => { drawTop(); drawPul(); }); // 表示されてから大きさが決まるので、そのあとで描く
  }
  function closeDetail() { pop.classList.remove('show'); detail = null; persist(); renderTray(); }
  // カートを上から見た図：車輪 4 つ（押すとテープ）、フック、電源、ラベルの番号、載せたおもり
  let topHit = [];
  function drawTop() {
    const cv = $('cvTop'); if (!cv) return; const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    cv.width = r.width * d; cv.height = r.height * d; const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    const c = st().cart, W = r.width, H = r.height, cx = W / 2, cy = H / 2, bw = 300, bh = 110, dir = c.rev ? -1 : 1;
    g.clearRect(0, 0, W, H); g.lineWidth = 1.6; g.strokeStyle = '#16191d';
    g.fillStyle = '#f3f4f6'; rr(g, cx - bw / 2, cy - bh / 2, bw, bh, 12); g.fill(); g.stroke();
    // 前（フックの側）・後ろ
    const fx = cx + dir * bw / 2;
    g.fillStyle = '#d9dde3'; g.fillRect(fx - (dir > 0 ? 26 : 0), cy - 22, 26, 44); g.strokeRect(fx - (dir > 0 ? 26 : 0), cy - 22, 26, 44);
    g.beginPath(); g.moveTo(fx, cy); g.lineTo(fx + dir * 18, cy); g.stroke(); g.beginPath(); g.arc(fx + dir * 22, cy, 5, 0, 7); g.stroke();
    g.font = '12px "BIZ UDPGothic",sans-serif'; g.fillStyle = '#5e6670'; g.textAlign = 'center'; g.fillText('力センサー', fx - dir * 13, cy + 38);
    topHit = [];
    [[1, 'F'], [-1, 'R']].forEach(([side, key]) => {        // side：+1＝フックの側の車軸
      const ax = cx + dir * side * (bw / 2 - 52);
      [-1, 1].forEach(k => {
        const wy = cy + k * (bh / 2 + 4), x0 = ax - 20, y0 = wy - 9;
        g.fillStyle = '#2a2d33'; rr(g, x0, y0, 40, 18, 4); g.fill();
        if (c['tape' + key]) { g.fillStyle = 'rgba(242,193,78,.95)'; g.fillRect(x0 + 8, y0 - 2, 24, 22); g.strokeStyle = '#8a6a10'; g.lineWidth = 1; g.strokeRect(x0 + 8, y0 - 2, 24, 22); g.lineWidth = 1.6; g.strokeStyle = '#16191d'; }
        topHit.push({ x0: x0 - 10, y0: y0 - 12, x1: x0 + 50, y1: y0 + 30, key });
      });
    });
    // 載せたおもり
    for (let i = 0; i < c.bars; i++) { g.fillStyle = '#9aa1ab'; rr(g, cx - 70 + i * 74, cy - 30, 66, 60, 5); g.fill(); g.fillStyle = '#fff'; g.font = '700 13px sans-serif'; g.fillText('200 g', cx - 37 + i * 74, cy + 5); }
    // ラベルと電源
    g.fillStyle = '#16191d'; g.font = '700 13px "BIZ UDPGothic",sans-serif'; g.fillText(`Smart Cart  ${KIT.cartNo}`, cx - dir * 40, cy - bh / 2 + 18);
    const px = cx - dir * (bw / 2 - 26);
    g.beginPath(); g.arc(px, cy + 30, 9, 0, 7); g.fillStyle = c.power ? '#2e9d57' : '#fff'; g.fill(); g.stroke();
    g.fillStyle = '#5e6670'; g.font = '11px sans-serif'; g.fillText('電源', px, cy + 52);
    if (c.sticker) { g.fillStyle = '#16191d'; g.font = '11px sans-serif'; g.fillText('（側面にシール）', cx, cy + bh / 2 + 34); }
    g.textAlign = 'left';
  }
  function tapTop(e) {
    const r = $('cvTop').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, c = st().cart;
    const h = topHit.find(q => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1);
    if (h) { c['tape' + h.key] = !c['tape' + h.key]; persist(); drawTop(); }
  }
  // 滑車の高さ：フックと滑車の上を拡大して横から見る（糸がレールと平行か、目で見て合わせる）
  function drawPul() {
    const cv = $('cvPul'); if (!cv) return; const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    cv.width = r.width * d; cv.height = r.height * d; const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    const W = r.width, H = r.height, k = 2600, c = st();
    const cx = PUL_X - 0.06, cy = TABLE + 0.03;
    const X = x => W / 2 + (x - cx) * k * 0.25 * 4, Y = y => H / 2 - (y - cy) * k;
    g.clearRect(0, 0, W, H);
    // レールの上面の線と、滑車
    g.strokeStyle = '#16191d'; g.lineWidth = 2; g.fillStyle = '#e5e7eb';
    g.fillRect(0, Y(TABLE + RAIL_T), W, Y(TABLE) - Y(TABLE + RAIL_T)); g.strokeRect(-2, Y(TABLE + RAIL_T), W + 4, Y(TABLE) - Y(TABLE + RAIL_T));
    const P = pulleyC(); g.beginPath(); g.arc(W * 0.78, Y(P.y), PUL_R * k * 0.6, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke();
    // フック（カートがあればその高さ）
    const hy = TABLE + RAIL_T + HOOK_H; g.beginPath(); g.arc(W * 0.16, Y(hy), 6, 0, 7); g.stroke();
    g.fillStyle = '#5e6670'; g.font = '12px sans-serif'; g.fillText('フック', W * 0.16 - 16, Y(hy) + 24);
    // 糸（フック → 滑車の上）
    g.strokeStyle = '#1b1b1b'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(W * 0.16 + 6, Y(hy)); g.lineTo(W * 0.78, Y(P.y) - PUL_R * k * 0.6); g.stroke();
  }

  /* ---------------- 描画 ---------------- */
  // 全体を表示したときに見える範囲：横 0.02〜1.52 m、縦 −0.03〜1.00 m（床から机の上まで）
  const HOME = { z: 1, x: 0.77, y: 0.485 };
  const cv = $('cvBench'); let ctx = null, VW = 0, VH = 0, base = 1, cam = { ...HOME };
  function fit() {
    const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return;
    cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); VW = r.width; VH = r.height;
    ctx = cv.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0);
    base = Math.min(VW / 1.52, VH / 1.04);
    gSig = '';   // 大きさが変わったので、グラフも描き直す
  }
  const SX = x => VW / 2 + (x - cam.x) * base * cam.z, SY = y => VH / 2 - (y - cam.y) * base * cam.z;
  const WX = px => cam.x + (px - VW / 2) / (base * cam.z), WY = py => cam.y - (py - VH / 2) / (base * cam.z);
  const K = () => base * cam.z;   // 1 m の画面上の長さ
  function poly(g, pts, fill, stroke, lw = 1.5) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(SX(p.x), SY(p.y)) : g.moveTo(SX(p.x), SY(p.y))); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } }
  const INK = '#1b1d21';
  function drawScene(g) {
    const c = st();
    g.fillStyle = '#fbfbfa'; g.fillRect(0, 0, VW, VH);
    // 床
    g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); g.moveTo(SX(-0.3), SY(0)); g.lineTo(SX(2), SY(0)); g.stroke();
    g.strokeStyle = '#9aa0a8'; g.lineWidth = 1; for (let x = -0.3; x < 2; x += 0.04) { g.beginPath(); g.moveTo(SX(x), SY(0)); g.lineTo(SX(x - 0.025), SY(-0.025)); g.stroke(); }
    // 机
    poly(g, [{ x: TABLE_X0, y: TABLE }, { x: TABLE_X1, y: TABLE }, { x: TABLE_X1, y: TABLE - 0.03 }, { x: TABLE_X0, y: TABLE - 0.03 }], '#e9e6e1', INK);
    [0.06, TABLE_X1 - 0.08].forEach(x => poly(g, [{ x, y: TABLE - 0.03 }, { x: x + 0.035, y: TABLE - 0.03 }, { x: x + 0.035, y: 0 }, { x, y: 0 }], '#efede9', INK));
    // 本
    let y = TABLE; const bw = 0.20;
    for (let i = 0; i < c.books; i++) {
      const hh = KIT.books[i], off = ((i * 37) % 7 - 3) * 0.004;
      poly(g, [{ x: BOOK_X - bw / 2 + off, y }, { x: BOOK_X + bw / 2 + off, y }, { x: BOOK_X + bw / 2 + off, y: y + hh }, { x: BOOK_X - bw / 2 + off, y: y + hh }], ['#d7d2c8', '#cfd6dc', '#ddd4d0', '#d2d8cc'][i % 4], INK, 1.2);
      y += hh;
    }
    // レール
    const a = railBottom(0), b = railBottom(RAIL_L), n = N();
    poly(g, [a, b, { x: b.x + n.x * RAIL_T, y: b.y + n.y * RAIL_T }, { x: a.x + n.x * RAIL_T, y: a.y + n.y * RAIL_T }], '#d4d8dd', INK);
    [0, RAIL_L].forEach(s => { const p = local(s, s ? -0.004 : 0.004, 0); const q = local(s, s ? -0.004 : 0.004, 0.018); g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(SX(p.x), SY(p.y)); g.lineTo(SX(q.x), SY(q.y)); g.stroke(); }); // 端の止め
    // 印（養生テープ・付箋）
    c.marks.forEach(mk => { const p = railTop(mk.s), u = U(); const w = 0.018; poly(g, [{ x: p.x - u.x * w, y: p.y - u.y * w }, { x: p.x + u.x * w, y: p.y + u.y * w }, { x: p.x + u.x * w + N().x * 0.004, y: p.y + u.y * w + N().y * 0.004 }, { x: p.x - u.x * w + N().x * 0.004, y: p.y - u.y * w + N().y * 0.004 }], mk.kind === 'tape' ? '#f2c14e' : '#f4a6b8', '#6b5a20', 1);
      if (mk.kind === 'fusen') poly(g, [{ x: p.x - 0.015, y: p.y + 0.004 }, { x: p.x + 0.015, y: p.y + 0.004 }, { x: p.x + 0.015, y: p.y + 0.034 }, { x: p.x - 0.015, y: p.y + 0.034 }], '#f7c1cd', '#8a4a5a', 1); });
    // クッション
    if (c.cushion) { g.fillStyle = '#dfe7ee'; g.strokeStyle = INK; g.lineWidth = 1.4; rr(g, SX(cushX() - 0.11), SY(CUSH_T), 0.22 * K(), CUSH_T * K(), 6); g.fill(); g.stroke(); }
    // 滑車
    if (c.pulley) {
      const P = pulleyC();
      poly(g, [{ x: TABLE_X1 - 0.01, y: TABLE + 0.01 }, { x: TABLE_X1 + 0.02, y: TABLE + 0.01 }, { x: TABLE_X1 + 0.02, y: TABLE - 0.06 }, { x: TABLE_X1 - 0.01, y: TABLE - 0.06 }], '#c9ced5', INK, 1.2);
      g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(SX(TABLE_X1 + 0.01), SY(TABLE)); g.lineTo(SX(P.x), SY(P.y)); g.stroke();
      g.beginPath(); g.arc(SX(P.x), SY(P.y), PUL_R * K(), 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.6; g.stroke();
      g.beginPath(); g.arc(SX(P.x), SY(P.y), 2.2, 0, 7); g.fillStyle = INK; g.fill();
    }
    // 糸とおもり
    const sg = c.cart ? stringGeo(c.cart.s) : null;
    if (sg) {
      g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(SX(sg.H.x), SY(sg.H.y));
      if (c.cart.rev) g.lineTo(SX(sg.first.x), SY(sg.first.y));
      if (sg.rub) g.lineTo(SX(sg.rub.x), SY(sg.rub.y));            // レールの端の止めの角にかかって折れている
      g.lineTo(SX(sg.Tp.x), SY(sg.Tp.y)); g.stroke();
      g.beginPath(); g.arc(SX(sg.P.x), SY(sg.P.y), PUL_R * K(), -sg.gam, 0); g.stroke();
      const xh = sg.P.x + PUL_R;
      if (!ws().length) { // おもりがない：糸の端が垂れている
        g.beginPath(); g.moveTo(SX(xh), SY(sg.P.y)); g.lineTo(SX(xh), SY(Math.max(0.005, sg.P.y - sg.Lv))); g.stroke();
      } else {
        const sur = surface(), yb = sg.taut ? sg.yb : sur, top = yb + sg.wh, slack = sg.taut ? 0 : sur - sg.yb;
        const sw = ph.held ? 0.006 * swayAmp() / 0.1 * Math.sin(2 * Math.PI * 1.1 * ph.t) : 0;
        g.beginPath(); g.moveTo(SX(xh), SY(sg.P.y));
        if (slack > 0.002) { // ゆるんだ糸：少したわみ、余った分はおもりの上にたまる
          const mid = (sg.P.y + top) / 2, bow = Math.min(0.025, slack * 0.3);
          g.quadraticCurveTo(SX(xh + bow), SY(mid), SX(xh), SY(top + 0.012));
          for (let k = 0; k < Math.min(4, 1 + slack / 0.08); k++) { const w2 = 0.012 + k * 0.004; g.quadraticCurveTo(SX(xh + (k % 2 ? -w2 : w2)), SY(top + 0.008), SX(xh), SY(top + 0.004)); }
          g.lineTo(SX(xh), SY(top));
        } else g.lineTo(SX(xh + sw), SY(top));
        g.stroke();
        drawWeights(g, xh + sw, top, ws());
      }
    }
    if (c.cart) drawCart(g, c.cart);
    drawHand(g);
    if (tools.ruler) drawRuler(g);
    if (tools.prot) drawProt(g);
  }
  // つるしたおもり：上から順に、つり手（フック）＋本体。下のおもりは、上のおもりの底のフックにかける
  const W_W = { 50: 0.034, 100: 0.042, 200: 0.05 };
  function drawWeights(g, x, top, list) {
    let y = top;
    list.forEach(gr => {
      const bh = WEIGHT[gr].h, w = W_W[gr];
      g.strokeStyle = INK; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(SX(x), SY(y)); g.lineTo(SX(x), SY(y - HANGER + 0.006)); g.stroke();            // つり手
      g.beginPath(); g.arc(SX(x), SY(y - HANGER + 0.006) + 0.003 * K(), 0.003 * K(), -Math.PI / 2, Math.PI, false); g.stroke();
      y -= HANGER;
      g.fillStyle = '#a9afb8'; rr(g, SX(x - w / 2), SY(y), w * K(), bh * K(), 2); g.fill(); g.stroke();
      // 重さの文字：本体に入らない大きさのときは、右に出す
      const fs = Math.max(10, Math.min(14, K() * 0.016));
      g.font = `700 ${fs}px sans-serif`;
      if (K() * w > 30) { g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(`${gr}g`, SX(x), SY(y - bh / 2) + fs * 0.35); }
      else { g.fillStyle = '#3d434b'; g.textAlign = 'left'; g.fillText(`${gr}g`, SX(x + w / 2) + 4, SY(y - bh / 2) + fs * 0.35); }
      g.textAlign = 'left';
      y -= bh;
    });
  }
  // 受け止める手：レールの右の端の手前に、手のひらを左に向けて立てている（横から見た手）。当たると押されて下がる
  function drawHand(g) {
    const c = st();   // カートがなくても、手は初めから構えている
    const hs = c.cart && (ph.catching || ph.caught) ? Math.max(handS(), c.cart.s + frontOff()) : handS();
    const p = railTop(hs);
    g.save(); g.translate(SX(p.x), SY(p.y)); g.rotate(theta()); const k = K() / 1000; g.scale(k, k);   // 1 単位＝1 mm
    g.fillStyle = 'rgba(232,196,170,.92)'; g.strokeStyle = 'rgba(110,70,45,.9)'; g.lineWidth = 1.4 / Math.max(k, 0.3);
    g.beginPath();                          // 手のひら（左の縁が当たる面）→ 指先（上）→ 手の甲 → 手首（右上へ）
    g.moveTo(0, -4); g.lineTo(0, -70); g.quadraticCurveTo(2, -84, 12, -84); g.quadraticCurveTo(22, -84, 24, -70);
    g.lineTo(26, -40); g.quadraticCurveTo(40, -36, 56, -52); g.lineTo(90, -96); g.lineTo(112, -80); g.lineTo(70, -26);
    g.quadraticCurveTo(52, -2, 22, -2); g.quadraticCurveTo(6, -2, 0, -4); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(6, -30); g.quadraticCurveTo(-6, -22, 4, -12); g.stroke();   // 親指
    g.restore();
  }
  function drawCart(g, c) {
    const s = c.s, dir = c.rev ? -1 : 1, L = CART_L;
    // 車輪
    [-1, 1].forEach(k => {
      const wc = local(s, k * (L / 2 - 0.03), WHEEL_R), front = k === dir;
      g.beginPath(); g.arc(SX(wc.x), SY(wc.y), WHEEL_R * K(), 0, 7); g.fillStyle = '#2a2d33'; g.fill();
      if ((front && c.tapeF) || (!front && c.tapeR)) { g.lineWidth = Math.max(2, 0.006 * K()); g.strokeStyle = '#f2c14e'; g.beginPath(); g.arc(SX(wc.x), SY(wc.y), WHEEL_R * K() * 0.7, 0, 7); g.stroke(); }
    });
    // 車体
    const body = [local(s, -L / 2, 0.008), local(s, L / 2, 0.008), local(s, L / 2, 0.045), local(s, -L / 2, 0.045)];
    poly(g, body, '#eef0f3', INK, 1.6);
    // 力センサーとフック
    const fs = [local(s, dir * L / 2, 0.016), local(s, dir * (L / 2 - 0.025), 0.016), local(s, dir * (L / 2 - 0.025), 0.044), local(s, dir * L / 2, 0.044)];
    poly(g, fs, '#d0d5dc', INK, 1.2);
    const h0 = local(s, dir * L / 2, HOOK_H), h1 = hookPt(s);
    g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(SX(h0.x), SY(h0.y)); g.lineTo(SX(h1.x), SY(h1.y)); g.stroke();
    g.beginPath(); g.arc(SX(h1.x), SY(h1.y), Math.max(2.5, 0.004 * K()), 0, 7); g.stroke();
    // 載せたおもり
    for (let i = 0; i < c.bars; i++) poly(g, [local(s, -0.06, 0.045 + i * 0.018), local(s, 0.06, 0.045 + i * 0.018), local(s, 0.06, 0.063 + i * 0.018), local(s, -0.06, 0.063 + i * 0.018)], '#9aa1ab', INK, 1.1);
    // シール（側面のまん中）
    if (c.sticker) { const p = local(s, 0, 0.026); g.beginPath(); g.arc(SX(p.x), SY(p.y), Math.max(3, 0.007 * K()), 0, 7); g.fillStyle = '#e04f5f'; g.fill(); g.beginPath(); g.arc(SX(p.x), SY(p.y), 1.2, 0, 7); g.fillStyle = '#fff'; g.fill(); }
    // 側面の「＋」の矢印（実物のカートの印）
    const a0 = local(s, -dir * 0.02, 0.034), a1 = local(s, dir * 0.03, 0.034);
    if (K() > 500) { g.strokeStyle = '#5e6670'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(SX(a0.x), SY(a0.y)); g.lineTo(SX(a1.x), SY(a1.y)); g.stroke();
      const t = local(s, dir * 0.022, 0.039), t2 = local(s, dir * 0.022, 0.029); g.beginPath(); g.moveTo(SX(a1.x), SY(a1.y)); g.lineTo(SX(t.x), SY(t.y)); g.moveTo(SX(a1.x), SY(a1.y)); g.lineTo(SX(t2.x), SY(t2.y)); g.stroke(); }
    // 手で支えているとき：手
    if (ph.held && !ph.caught) { // 手：カートの後ろの端を指先で押さえている（横から見た手）。受け止めた後は、前の手が支えている
      const top = local(s, -dir * (L / 2 - 0.02), 0.045 + c.bars * 0.018);
      g.save(); g.translate(SX(top.x), SY(top.y)); g.rotate(theta()); const k = Math.max(0.7, K() / 650); g.scale(k * -dir, k);
      g.fillStyle = 'rgba(232,196,170,.92)'; g.strokeStyle = 'rgba(110,70,45,.9)'; g.lineWidth = 1.4 / k;
      g.beginPath();                                   // 指先（カートの上）→ 手の甲 → 手首（後ろ上へ）
      g.moveTo(-2, 0); g.quadraticCurveTo(-4, -8, 4, -12); g.lineTo(26, -20); g.quadraticCurveTo(44, -26, 52, -40);
      g.lineTo(70, -58); g.lineTo(58, -70); g.lineTo(40, -52); g.quadraticCurveTo(30, -44, 18, -40); g.lineTo(2, -32);
      g.quadraticCurveTo(-10, -26, -8, -14); g.quadraticCurveTo(-8, -4, -2, 0); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(6, -24); g.lineTo(22, -30); g.moveTo(4, -17); g.lineTo(20, -24); g.stroke();   // 指の境目
      g.restore();
    }
    if (ph.pull) { const h1p = hookPt(s), f = ph.pull; const fx = SX(railTop(f.s).x), fy = SY(h1p.y); g.strokeStyle = 'rgba(90,60,40,.8)'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(SX(h1p.x), SY(h1p.y)); g.lineTo(fx, fy); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(fx, fy, 12, 0, 7); g.fillStyle = 'rgba(214,170,140,.6)'; g.fill(); }
  }

  /* ---------------- メジャーと分度器（目で読む） ---------------- */
  const tools = { ruler: null, prot: null, scale: false };
  function drawRuler(g) {
    const r = tools.ruler, ax = SX(r.a.x), ay = SY(r.a.y), bx = SX(r.b.x), by = SY(r.b.y);
    const len = Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y), ang = Math.atan2(by - ay, bx - ax), k = K(), w = 0.022 * k;
    g.save(); g.translate(ax, ay); g.rotate(ang);
    g.fillStyle = 'rgba(247,214,72,.92)'; g.strokeStyle = '#6b5a20'; g.lineWidth = 1; g.fillRect(0, -w / 2, len * k, w); g.strokeRect(0, -w / 2, len * k, w);
    const mm = k / 1000, step = mm >= 3 ? 1 : mm >= 0.9 ? 5 : 10;
    g.strokeStyle = '#1b1b1b'; g.fillStyle = '#1b1b1b';
    for (let i = 0; i <= len * 1000 + 1e-6; i += step) {
      const x = i * mm, t = i % 100 === 0 ? 0.6 : i % 10 === 0 ? 0.42 : i % 5 === 0 ? 0.3 : 0.2;
      g.lineWidth = i % 10 === 0 ? 1.1 : 0.7; g.beginPath(); g.moveTo(x, -w / 2); g.lineTo(x, -w / 2 + w * t); g.stroke();
      const showCm = mm * 10 >= 14 ? i % 10 === 0 : i % 100 === 0;
      if (showCm && i > 0) { g.font = `${Math.max(9, Math.min(13, w * 0.42))}px sans-serif`; g.textAlign = 'center'; g.fillText(String(i / 10), x, w / 2 - 3); }
    }
    g.restore();
    // つかむ所（両端）
    [[ax, ay], [bx, by]].forEach(([x, y], i) => { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = i ? '#fff' : '#6b5a20'; g.fill(); g.strokeStyle = '#6b5a20'; g.lineWidth = 2; g.stroke(); });
  }
  function drawProt(g) {
    const p = tools.prot, cx = SX(p.c.x), cy = SY(p.c.y), R = 0.13 * K();
    g.save(); g.fillStyle = 'rgba(210,230,245,.55)'; g.strokeStyle = '#2a5a80'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(cx - R, cy); g.arc(cx, cy, R, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#123'; g.strokeStyle = '#123';
    for (let d = 0; d <= 180; d++) {
      const a = Math.PI + d * Math.PI / 180, t = d % 10 === 0 ? 0.14 : d % 5 === 0 ? 0.09 : 0.05;
      g.lineWidth = d % 10 === 0 ? 1.1 : 0.6; g.beginPath(); g.moveTo(cx + R * Math.cos(a), cy + R * Math.sin(a)); g.lineTo(cx + R * (1 - t) * Math.cos(a), cy + R * (1 - t) * Math.sin(a)); g.stroke();
      if (d % 10 === 0 && R > 90) { g.font = `${Math.min(12, R * 0.07)}px sans-serif`; g.textAlign = 'center'; const rr2 = R * 0.78; g.fillText(String(d), cx + rr2 * Math.cos(a), cy + rr2 * Math.sin(a) + 4); const rr3 = R * 0.64; g.fillStyle = '#7a8a99'; g.fillText(String(180 - d), cx + rr3 * Math.cos(a), cy + rr3 * Math.sin(a) + 4); g.fillStyle = '#123'; }
    }
    g.beginPath(); g.moveTo(cx - 6, cy); g.lineTo(cx + 6, cy); g.moveTo(cx, cy - 6); g.lineTo(cx, cy); g.stroke();
    g.restore();
  }
  // 拡大鏡：指で端を動かしているとき、その近くを 5 倍で見せる（ミリの目盛りを読むため）
  function drawLens(g, wx, wy) {
    const R = 70, z = 5, px = SX(wx), py = SY(wy), lx = Math.min(VW - R - 8, Math.max(R + 8, px)), ly = py - R - 40 < R + 8 ? py + R + 40 : py - R - 40;
    g.save(); g.beginPath(); g.arc(lx, ly, R, 0, 7); g.clip();
    const old = { ...cam }; cam.z *= z; cam.x = wx - (lx - VW / 2) / (base * cam.z); cam.y = wy + (ly - VH / 2) / (base * cam.z);
    drawScene(g); cam.z = old.z; cam.x = old.x; cam.y = old.y;
    g.strokeStyle = 'rgba(200,30,30,.8)'; g.lineWidth = 1; g.beginPath(); g.moveTo(lx - 10, ly); g.lineTo(lx + 10, ly); g.moveTo(lx, ly - 10); g.lineTo(lx, ly + 10); g.stroke();
    g.restore(); g.beginPath(); g.arc(lx, ly, R, 0, 7); g.strokeStyle = '#333'; g.lineWidth = 2; g.stroke();
  }
  function toggleRuler() {
    if (tools.ruler) tools.ruler = null;
    else { const c = st(), hw = ws().length > 0; const x = hw ? CUSH_X + 0.08 : 0.5; tools.ruler = hw ? { a: { x, y: 0 }, b: { x, y: 0.60 } } : { a: { x: 0.2, y: TABLE + 0.08 }, b: { x: 0.9, y: TABLE + 0.08 } }; }
    $('tRuler').classList.toggle('on', !!tools.ruler);
  }
  function toggleProt() { tools.prot = tools.prot ? null : { c: { x: EX - 0.02, y: TABLE } }; $('tProt').classList.toggle('on', !!tools.prot); }
  function openScale() {
    const c = st();
    const items = [];
    if (c.cart) items.push(['カート（載せたおもりを含む）', cartMass()]);
    // つるしたおもりは 1 個ずつ量る（つないだまま全部を量ることもできる）
    ws().forEach((g, i, l) => items.push([`おもり ${g} g（上から ${i + 1} 個目）`, wMassOf(l, i)]));
    if (ws().length > 1) items.push(['つるしたおもり全部', wMass()]);
    $('lpT').textContent = '天びん';
    $('lpB').innerHTML = items.length ? `<div class="lprow">${items.map((it, i) => `<button class="btn" data-i="${i}">${it[0]}を載せる</button>`).join('')}</div><div class="scale"><span id="scVal">0.0</span><small>g</small></div>`
      : '<p class="lpnote">量るものが実験台にありません。</p>';
    $('lpF').innerHTML = '<span class="spacer"></span><button class="save" id="lpClose">閉じる</button>';
    $('lpB').querySelectorAll('button[data-i]').forEach(b => b.onclick = () => { const v = items[+b.dataset.i][1] * 1000 + nz(0.05); $('scVal').textContent = v.toFixed(1); });
    $('lpClose').onclick = closeDetail; detail = { kind: 'scale' }; pop.classList.add('show');
  }

  /* ---------------- 指の操作（押す・動かす・2 本指で拡大） ---------------- */
  const pts = new Map(); let drag = null, pinch = null;
  const near = (px, py, wx, wy, r = 24) => Math.hypot(px - SX(wx), py - SY(wy)) <= r;
  function hit(px, py) {
    const c = st(), wx = WX(px), wy = WY(py);
    if (tools.ruler) { const r = tools.ruler; if (near(px, py, r.b.x, r.b.y)) return { k: 'rulerB' }; if (near(px, py, r.a.x, r.a.y)) return { k: 'rulerA' };
      const t = ((wx - r.a.x) * (r.b.x - r.a.x) + (wy - r.a.y) * (r.b.y - r.a.y)) / Math.max(1e-9, (r.b.x - r.a.x) ** 2 + (r.b.y - r.a.y) ** 2);
      if (t > 0 && t < 1) { const qx = r.a.x + t * (r.b.x - r.a.x), qy = r.a.y + t * (r.b.y - r.a.y); if (Math.hypot(px - SX(qx), py - SY(qy)) < Math.max(14, 0.011 * K())) return { k: 'ruler' }; } }
    if (tools.prot && Math.hypot(px - SX(tools.prot.c.x), py - SY(tools.prot.c.y)) < 0.13 * K() && py <= SY(tools.prot.c.y) + 10) return { k: 'prot' };
    if (c.cart) { const h = hookPt(c.cart.s); if (near(px, py, h.x, h.y, 20) && !rec?.blockHook) return { k: 'hook' }; }
    if (c.cart) { const p = local(c.cart.s, 0, 0.03); if (Math.abs((wx - p.x) * U().x + (wy - p.y) * U().y) < CART_L / 2 + 0.01 && Math.abs((wx - p.x) * N().x + (wy - p.y) * N().y) < 0.06) return { k: 'cart' }; }
    for (let i = c.marks.length - 1; i >= 0; i--) { const p = railTop(c.marks[i].s); if (near(px, py, p.x, p.y + 0.01, 18)) return { k: 'mark', i }; }
    if (c.pulley) { const P = pulleyC(); if (near(px, py, P.x, P.y, Math.max(22, PUL_R * K() + 8))) return { k: 'pulley' }; }
    const sg = c.cart && stringGeo(c.cart.s);
    { const p = railTop(handS()), q = local(handS(), 0.012, 0.045); if (Math.abs(wx - q.x) < 0.03 && wy > p.y - 0.005 && wy < p.y + 0.09 && !(c.cart && (ph.catching || ph.caught))) return { k: 'hand' }; }
    if (sg && ws().length) { const yb = sg.taut ? sg.yb : surface(); if (Math.abs(px - SX(sg.P.x + PUL_R)) < 26 && py > SY(yb + sg.wh + 0.01) && py < SY(yb) + 8) return { k: 'weight' }; }
    if (sg) { const xh = sg.P.x + PUL_R; if (Math.abs(px - SX(xh)) < 14 && py > SY(sg.P.y) && py < SY(Math.max(0, sg.P.y - sg.Lv))) return { k: 'string' }; if (distSeg(px, py, sg.H, sg.Tp) < 12) return { k: 'string' }; }
    if (c.cushion && Math.abs(wx - cushX()) < 0.11 && wy < CUSH_T + 0.02 && wy > -0.02) return { k: 'cushion' };
    if (c.books && Math.abs(wx - BOOK_X) < 0.11 && wy > TABLE && wy < railBottom(0.1).y) return { k: 'books' };
    return null;
  }
  function distSeg(px, py, A, B) { const ax = SX(A.x), ay = SY(A.y), bx = SX(B.x), by = SY(B.y), t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))); return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)); }
  const sAt = (wx, wy) => { const p0 = railTop(0), u = U(); return (wx - p0.x) * u.x + (wy - p0.y) * u.y; };
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    pts.set(e.pointerId, { x: px, y: py });
    if (pts.size === 2) { drag = null; const [p1, p2] = [...pts.values()]; pinch = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y), z: cam.z, wx: WX((p1.x + p2.x) / 2), wy: WY((p1.y + p2.y) / 2) }; ph.pull = null; return; }
    const h = hit(px, py); drag = { h, x0: px, y0: py, moved: false, id: e.pointerId };
    if (h && h.k === 'cart' && !ph.held) { ph.held = true; ph.catching = false; ph.v = 0; ph.tMove = ph.t; }   // 動いているカートをつかむ
    if (h && h.k === 'hook') { ph.held = false; ph.catching = false; ph.pull = { s: hookSAlong(st().cart.s) }; ph.pullF = 0; }
  });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    pts.set(e.pointerId, { x: px, y: py });
    if (pinch && pts.size === 2) { const [p1, p2] = [...pts.values()], d = Math.hypot(p1.x - p2.x, p1.y - p2.y); cam.z = Math.max(1, Math.min(8, pinch.z * d / pinch.d)); const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2; cam.x = pinch.wx - (mx - VW / 2) / (base * cam.z); cam.y = pinch.wy + (my - VH / 2) / (base * cam.z); return; }
    if (!drag || drag.id !== e.pointerId) return;
    if (Math.hypot(px - drag.x0, py - drag.y0) > 6) drag.moved = true;
    if (!drag.moved) return;
    const h = drag.h, wx = WX(px), wy = WY(py), c = st();
    if (!h) { if (cam.z > 1) { cam.x -= (px - drag.lx || 0) / (base * cam.z); cam.y += (py - drag.ly || 0) / (base * cam.z); } drag.lx = px; drag.ly = py; return; }
    if (h.k === 'cart' && c.cart) { // 手で持って動かす（放す位置を決める）。糸が張っていれば、おもりも動く
      ph.caught = false;   // 受け止めた手を離して、後ろから持ちかえる
      const s1 = Math.min(sHand(), Math.max(sMin(), sAt(wx, wy)));
      ph.dragTo = s1; ph.dragging = true; // 実際に動かすのは step（指の位置へ、手の速さで追いつく）
      ph.tMove = ph.t;
    } else if (h.k === 'hook') { ph.pull.s = sAt(wx, wy); }
    else if (h.k === 'pulley' && !rec) { // 滑車を上下に動かして高さを合わせる
      c.pulley.adj = Math.max(-0.05, Math.min(0.08, wy - (TABLE + RAIL_T + HOOK_H - PUL_R))); clampCart(); ph.tMove = ph.t;
    } else if (h.k === 'weight' && !rec) { // おもりを上下に動かす＝糸を結び直して長さを変える
      const g = stringGeo(c.cart.s); if (g) { c.string.len = Math.max(0.40, Math.min(2.0, c.string.len + (g.yb - (wy - g.wh / 2)))); clampCart(); ph.tMove = ph.t; }
    } else if (h.k === 'hand') { // 受け止める手の位置（手のひら）。カートを押しのけない：支えているカートより左へは行かない
      const lo = c.cart ? c.cart.s + frontOff() : 0.3;
      c.hand = Math.max(Math.max(0.3, lo), Math.min(RAIL_L - 0.005, sAt(wx, wy) - 0.012));
    } else if (h.k === 'cushion') { c.cushionX = Math.max(-0.05, Math.min(1.6, wx)); }
    else if (h.k === 'mark') { c.marks[h.i].s = Math.min(RAIL_L - 0.01, Math.max(0.01, sAt(wx, wy))); }
    else if (h.k === 'rulerA' || h.k === 'rulerB') { const e2 = h.k === 'rulerA' ? 'a' : 'b'; tools.ruler[e2] = { x: wx, y: wy }; drag.lens = { x: wx, y: wy }; }
    else if (h.k === 'ruler') { const dx = wx - WX(drag.lx ?? drag.x0), dy = wy - WY(drag.ly ?? drag.y0); ['a', 'b'].forEach(k => { tools.ruler[k].x += dx; tools.ruler[k].y += dy; }); drag.lx = px; drag.ly = py; }
    else if (h.k === 'prot') { const dx = wx - WX(drag.lx ?? drag.x0), dy = wy - WY(drag.ly ?? drag.y0); tools.prot.c.x += dx; tools.prot.c.y += dy; drag.lx = px; drag.ly = py; drag.lens = { x: tools.prot.c.x, y: tools.prot.c.y }; }
  });
  const up = e => {
    pts.delete(e.pointerId); if (pinch) { if (pts.size < 2) pinch = null; return; }
    if (!drag || drag.id !== e.pointerId) return;
    const h = drag.h;
    if (h && h.k === 'hook') ph.pull = null;
    if (h && h.k === 'cart') ph.dragging = false;
    if (!drag.moved && h) {
      if (['cart', 'pulley', 'string', 'weight', 'books', 'cushion'].includes(h.k) && !rec) openDetail(h.k);
      else if (h.k === 'mark') openDetail('mark', h.i);
    }
    if (h && ['cart', 'pulley', 'weight', 'cushion', 'mark', 'hand'].includes(h.k)) persist();
    drag = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  // 拡大・縮小：2 本指（iPad）、ホイール（パソコン）、＋－のボタン。＋は、カートがあればカートのまわりを大きくする
  const zoomAt = (f, wx, wy) => { const z = Math.max(1, Math.min(8, cam.z * f)); if (z === 1) { cam = { ...HOME }; return; } cam.x = wx + (cam.x - wx) * cam.z / z; cam.y = wy + (cam.y - wy) * cam.z / z; cam.z = z; };
  $('btnFit').onclick = () => { cam = { ...HOME }; };
  $('btnZin').onclick = () => { const c = st(); if (cam.z === 1 && c.cart) { const p = local(c.cart.s, 0, 0.03); cam.x = p.x; cam.y = p.y; } zoomAt(1.6, cam.x, cam.y); };
  $('btnZout').onclick = () => zoomAt(1 / 1.6, cam.x, cam.y);
  cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, WX(e.clientX - r.left), WY(e.clientY - r.top)); }, { passive: false });

  /* ---------------- 下の帯のボタン ---------------- */
  $('bRec').onclick = () => $('btnRec').click();   // カートがなければ、知らせて始めない（下の btnRec）
  $('bZero').onclick = () => $('btnZero').click();
  // 手を放す：放すたびに、摩擦の大きさが少し変わる（同じように組んでも、毎回まったく同じにはならない）
  $('bRelease').onclick = () => { if (!st().cart) return; if (ph.dragTo != null) { ph.dragTo = null; ph.dragging = false; persist(); } ph.held = false; ph.caught = false; ph.catching = false; ph.pull = null; ph.a = 0; ph.runK = 1 + nz(0.03); };
  // 受け止める：右の端の手が待ち構えている（手の位置は指で動かす）。走っているカートを押しても、その場でつかむ
  $('tRuler').onclick = toggleRuler; $('tProt').onclick = toggleProt; $('tScale').onclick = openScale;
  // 接続：IBE では電源・接続の操作はしない。実験台にカートを置いた時点で、電源が入って接続できているものとする
  // （先生「スマートカートを置いた時点で、接続は完了しているものとしてください。トップページも同様に」）
  // 片付けると接続も切れる（キャリブレーションもやり直し）。毎フレーム syncConn で合わせる
  function syncConn() {
    if (document.body.dataset.v !== 'meas' || recording) return;
    const cart = st().cart;
    if (cart && !cart.power) { cart.power = true; persist(); }   // 前の版で電源を切ったまま保存したカート
    if (cart && !connected) {
      S.cart = KIT.cartNo; save(); connected = true;
      // 先生用：キャリブレーションは済ませた状態から（何もかかっていないときに行ったのと同じ値を引く。やり直すこともできる）
      if (TEACHER) { sensorZero = rawForce() - forceTrue(); zeroBad = false; zeroedAt = new Date(); updateZero(); }
      refreshConnect();
    }
    else if (!cart && connected) disconnect('');
  }
  window.startConnect = () => {};   // 測定画面の「接続」の流れは使わない
  $('inCart').closest('.panel').classList.add('cartpanel');   // ホームのカート番号と接続の欄（lab.css で隠す）
  // 測定そのものができないとき（カートが実験台にない）は、始めずに知らせる。結果がおかしくなるだけのものは測らせて、終わってから知らせる（下の diagnose）
  const recOrig = $('btnRec').onclick; $('btnRec').onclick = () => {
    syncConn();
    if (!recording && !st().cart) return popup('カートがありません', '実験台にカートが置かれていません。道具箱からカートを置いてください。', () => {});
    recOrig();
  };
  $('pillMeas').onclick = null;
  // 使い方（ホームの「?」）：カート番号と接続の手順を除く
  $('btnHelp').onclick = () => popup('使い方',
    '1. クラス・出席番号を入れる\n2. プリントを選ぶ\n3. 道具箱から器具を置いて、装置を組む\n4. キャリブレーション\n5. 測定開始 → 手を放す → 停止\n6. 「分析」で「終わり」のバーを動かす\n7. 画像を保存', () => { S.seen = {}; save(); });
  // プリントを開いたら実験台から
  const _open = window.openPrint;
  window.openPrint = function (no) {
    _open(no); resetPh();
    // 先生用：そのプリントを初めて開いたときは、装置を組んだ状態から（全部片づけたあとは、開き直しても組み直さない）
    if (TEACHER && !st().cart && !S.seen['tbuilt' + no]) { S.seen['tbuilt' + no] = true; save(); build(true); }
    renderTray(); setPane('bench'); clampCart(); setTimeout(intro, 300);
  };
  // 初めて実験台を開いたときだけ、触る所を順に指す（プリントをまたいで覚える。あとはヒントのボタンで足りる）
  //  道具箱とグラフの切り替えは、あとから足したので別に覚える（前の案内を見た人にも、これだけは出す）
  function intro() {
    if (document.body.dataset.pane !== 'bench' || $('coach').classList.contains('show')) return;
    const tabs = document.body.dataset.lay === 'tab' && document.getElementById('ltabs');
    const steps = [];
    if (!S.seen.labIntro) steps.push([$('tray'), '道具箱', '器具を押すと、実験台に置かれます。実験台へ指で運んで、置く所を選ぶこともできます。', () => { const b = tabs && tabs.querySelector('button[data-t=tray]'); if (b) b.click(); }]);
    if (tabs && !S.seen.labTabs) steps.push([tabs, '道具箱とグラフ', '測定を始めると、ここに測定中のグラフが出ます。器具を置くときは「道具箱」に切り替えてください。', null, 'labTabs']);
    if (!S.seen.labIntro) steps.push([$('cvBench'), '実験台', '置いた器具を押すと、拡大して調整できます。カートと受け止める手は、指で動かせます。'],
      [$('btnHint'), 'ヒント', '押すと、実験台で触れる所が光ります。', null, 'labIntro']);
    const next = k => { if (k >= steps.length) return; const [el, t, b, pre, key] = steps[k]; if (pre) pre();
      coach(el, t, b, () => { if (key) { S.seen[key] = true; save(); } next(k + 1); }); };
    next(0);
  }
  // 初めてうまく測れたときだけ、上の「分析」を指す（左の列の「グラフ」は見るだけ。値を読むのは「分析」と分かるように）
  function coachAnalysis() {
    if (S.seen.coachAnalysis) return;
    const go = () => {
      if (document.querySelector('.ov.show') || $('coach').classList.contains('show')) return setTimeout(go, 300);
      if (document.body.dataset.pane !== 'bench') return;   // もう「分析」を開いている
      coach(seg.querySelector('button[data-p=graph]'), '分析', 'ここで、グラフから値を読み、画像を保存します。', () => { S.seen.coachAnalysis = true; save(); });
    };
    setTimeout(go, 400);
  }
  // 初めて測定を始めたときだけ、「手を放す」を指す（どのプリントが最初でも）
  function coachRelease() {
    // 「分析」の画面から測定を始めたときは、実験台に戻ったときに出す（手を放す前に戻ったときだけ）
    if (S.seen.coachRelease) return;
    coach($('bRelease'), '手を放す', '押すと、カートから手を放します。カートが止まったら「停止」を押してください。', () => { S.seen.coachRelease = true; save(); },
      () => !!rec && ph.held);
  }

  /* ---------------- 動かす（画面の書き換えごと） ---------------- */
  let last = performance.now();
  function loop(now) {
    let dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (document.body.dataset.v === 'meas') {
      syncConn();
      const H = 0.0005; let n = Math.round(dt / H);
      while (n-- > 0) {
        step(H);
        if (rec) { rec.acc += H; if (rec.acc >= 1 / RATE - 1e-9) { rec.acc -= 1 / RATE; sample(); if (++rec.ticks % 3 === 0) rec.onTick(); if (rec && rec.n > 30 * RATE) { stopRec(); } } }
      }
      if (document.body.dataset.pane === 'bench' && ctx) {
        drawScene(ctx);
        if (carry && carry.moved) drawZone(ctx, ZONE_OF[carry.id], now);
        else if (hintOn && !drag) drawHints(ctx, now);
        if (focus && !(carry && carry.moved)) drawFocus(ctx, now);
        if (drag && drag.lens) drawLens(ctx, drag.lens.x, drag.lens.y);
        drawGraphs(); syncButtons();
      }
    }
    requestAnimationFrame(loop);
  }
  /* ---------------- ヒント：触れる所を点滅で示す／運んでいる道具を置ける所を光らせる ---------------- */
  let hintOn = localStorage.getItem('energy-lab.hint') === '1';
  const setHint = on => { hintOn = on; $('btnHint').classList.toggle('on', on); $('btnHint').setAttribute('aria-pressed', on); try { localStorage.setItem('energy-lab.hint', on ? '1' : '0'); } catch (e) { /* 保存できない */ } };
  $('btnHint').onclick = () => setHint(!hintOn); setHint(hintOn);
  const HL = '#e8a400';
  function glow(g, now) { const a = 0.55 + 0.45 * Math.sin(now / 260); g.strokeStyle = `rgba(232,164,0,${a})`; g.fillStyle = `rgba(242,183,5,${0.10 + 0.10 * a})`; g.lineWidth = 3; g.setLineDash([7, 5]); }
  function hlRect(g, now, x0, y0, x1, y1, label) { // 画面の座標の四角
    glow(g, now); rr(g, Math.min(x0, x1) - 6, Math.min(y0, y1) - 6, Math.abs(x1 - x0) + 12, Math.abs(y1 - y0) + 12, 10); g.fill(); g.stroke(); g.setLineDash([]);
    if (label) tag(g, (x0 + x1) / 2, Math.min(y0, y1) - 12, label);
  }
  function hlCircle(g, now, x, y, r, label, below) { glow(g, now); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); g.setLineDash([]); if (label) tag(g, x, below ? y + r + 20 : y - r - 10, label); }
  function tag(g, x, y, t) {
    g.font = '700 13px "BIZ UDPGothic","Hiragino Sans",sans-serif'; const w = g.measureText(t).width + 14;
    const xx = Math.max(4, Math.min(VW - w - 4, x - w / 2)), yy = Math.max(4, y - 22);
    g.fillStyle = '#3a2c00'; rr(g, xx, yy, w, 22, 11); g.fill(); g.fillStyle = '#fff'; g.fillText(t, xx + 7, yy + 15.5);
  }
  const box = pts => { const xs = pts.map(p => SX(p.x)), ys = pts.map(p => SY(p.y)); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  function drawHints(g, now) {
    const c = st();
    if (!c.cart) { const a = railTop(0.2), b = railTop(1.0); hlRect(g, now, SX(a.x), SY(a.y) - 8, SX(b.x), SY(b.y) + 4, '道具箱から器具を運んで置く'); }
    if (c.cart) {
      const s = c.cart.s, [x0, y0, x1, y1] = box([local(s, -CART_L / 2, 0), local(s, CART_L / 2, 0.06)]);
      hlRect(g, now, x0, y0, x1, y1, ph.held ? '↔ 動かす・押すと拡大' : '押さえる');
      const h = hookPt(s); hlCircle(g, now, SX(h.x), SY(h.y), 12, '引く', true);
    }
    if (c.pulley) { const P = pulleyC(); hlCircle(g, now, SX(P.x), SY(P.y), PUL_R * K() + 8, '↕ 高さ'); }
    const sg = c.cart && stringGeo(c.cart.s);
    if (sg && ws().length) { const yb = sg.taut ? sg.yb : surface(), x = SX(sg.P.x + PUL_R); hlRect(g, now, x - 16, SY(yb + sg.wh), x + 16, SY(yb), '↕ 糸の長さ'); }
    if (!(c.cart && (ph.catching || ph.caught))) { const p = railTop(handS()), q = local(handS(), 0.03, 0.09); hlRect(g, now, SX(p.x) - 4, SY(q.y), SX(q.x), SY(p.y), '↔ 受け止める手'); }
    else if (sg) { const x = SX(sg.P.x + PUL_R); hlRect(g, now, x - 8, SY(sg.P.y), x + 8, SY(Math.max(0, sg.P.y - sg.Lv)), '押す'); }
    if (c.cushion) hlRect(g, now, SX(cushX() - 0.11), SY(CUSH_T), SX(cushX() + 0.11), SY(0), '↔ 動かす');
    if (c.books) hlRect(g, now, SX(BOOK_X - 0.1), SY(railBottom(BOOK_X - railBottom(0).x).y), SX(BOOK_X + 0.1), SY(TABLE), '押す');
    c.marks.forEach(mk => { const p = railTop(mk.s); hlCircle(g, now, SX(p.x), SY(p.y), 12, '↔', true); });
    if (tools.ruler) [tools.ruler.a, tools.ruler.b].forEach(p => hlCircle(g, now, SX(p.x), SY(p.y), 16, '動かす'));
    if (tools.prot) hlCircle(g, now, SX(tools.prot.c.x), SY(tools.prot.c.y), 16, '動かす', true);
  }
  // 測定のあとの一言で「実験台で確かめる」を押したとき：見る所を 8 秒だけ光らせる（ボタンなら、ボタンを点滅）
  let focus = null;
  function focusOn(at) {
    const btn = { release: 'bRelease', rec: 'bRec', zero: 'bZero' }[at];
    if (btn) { const b = $(btn); b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); setTimeout(() => b.classList.remove('nudge'), 6000); return; }
    focus = { at, until: performance.now() + 8000 };
    cam = { ...HOME };   // 拡大していると、光らせる所が画面の外になることがある
  }
  function drawFocus(g, now) {
    if (!focus || now > focus.until) { focus = null; return; }
    const c = st(), sg = c.cart && stringGeo(c.cart.s);
    if (focus.at === 'cart' && c.cart) { const [x0, y0, x1, y1] = box([local(c.cart.s, -CART_L / 2, 0), local(c.cart.s, CART_L / 2, 0.06)]); hlRect(g, now, x0, y0, x1, y1, 'カート'); }
    else if (focus.at === 'string') { if (c.cart && c.pulley) { const h = hookPt(c.cart.s), P = pulleyC(); hlRect(g, now, SX(h.x), SY(h.y) - 10, SX(P.x), SY(P.y) + 10, '糸'); } else hlRect(g, now, SX(TABLE_X1 - 0.06), SY(TABLE + 0.06), SX(TABLE_X1 + 0.06), SY(TABLE - 0.06), '机の右の端'); }
    else if (focus.at === 'weight') { const x = SX(PUL_X + PUL_R), top = sg ? SY(sg.P.y) : SY(TABLE); hlRect(g, now, x - 26, top, x + 26, SY(0), 'おもりと糸の端'); }
    else if (focus.at === 'hand') { const p = railTop(handS()), q = local(handS(), 0.03, 0.09); hlRect(g, now, SX(p.x) - 4, SY(q.y), SX(q.x), SY(p.y), '受け止める手'); }
    else if (focus.at === 'books') hlRect(g, now, SX(BOOK_X - 0.1), SY(TABLE + 0.08), SX(BOOK_X + 0.1), SY(TABLE), 'レールの左の端の下');
  }
  function drawZone(g, z, now) { // 運んでいる道具を置ける所
    const c = st();
    if (z === 'rail') { const a = railTop(0), b = railTop(RAIL_L); hlRect(g, now, SX(a.x), SY(a.y) - 14, SX(b.x), SY(b.y) + 4, 'レールの上'); }
    else if (z === 'cart' && c.cart) { const [x0, y0, x1, y1] = box([local(c.cart.s, -CART_L / 2, 0), local(c.cart.s, CART_L / 2, 0.07)]); hlRect(g, now, x0, y0, x1, y1, 'カートの上'); }
    else if (z === 'pulley') hlRect(g, now, SX(TABLE_X1 - 0.06), SY(TABLE + 0.06), SX(TABLE_X1 + 0.06), SY(TABLE - 0.06), '机の右の端');
    else if (z === 'string' && c.cart && c.pulley) { const h = hookPt(c.cart.s), P = pulleyC(); hlCircle(g, now, SX(h.x), SY(h.y), 16, 'フック'); hlCircle(g, now, SX(P.x), SY(P.y), PUL_R * K() + 10, '', true); }
    else if (z === 'weight' && c.string) { const x = SX(PUL_X + PUL_R); hlRect(g, now, x - 24, SY(pulleyC().y - 0.05), x + 24, SY(0.05), '糸の端'); }
    else if (z === 'floor') hlRect(g, now, SX(0.05), SY(0.06), SX(1.6), SY(0), '床の上');
    else if (z === 'books') hlRect(g, now, SX(BOOK_X - 0.1), SY(TABLE + 0.08), SX(BOOK_X + 0.1), SY(TABLE), 'レールの左の端の下');
    else tag(g, VW / 2, 40, z === 'cart' ? '先にカートをレールに置いてください' : z === 'string' ? 'カートと滑車が必要です' : '先に糸を結んでください');
  }
  // 実験台の画面のグラフ（見るだけ）：測定画面と同じ目盛りで、いま選んでいる回（測定中はいま測っている回）を描く
  // 範囲を決める・値を読むのは「分析」の画面（ここを押すと移る）
  let gSig = '';
  function drawGraphs() {
    const p = $('gpanel'); if (!p.offsetWidth || p.classList.contains('min')) return;
    const list = S.trials[printNo] || [], tr = trial() || { T: [], X: [], F: [], V: [], sel: null };
    const sig = [printNo, cur, list.length, tr.T.length, tr.sel && tr.sel.join(), tr.pick, p.offsetWidth, p.offsetHeight].join('|');
    if (sig === gSig) return; gSig = sig;
    p.classList.toggle('vonly', vOnly());
    const b = fitCanvas($('gpB'));
    if (vOnly()) { // No.2・No.3：全部の回を重ねる（選んだ回は太線）
      let map = null;
      list.forEach((t, i) => { if (i !== cur) map = drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, t.T, t.V, { ...SCREEN, ...BASE2, color: '#b8c0ca', lw: 1.2, noGrid: map != null }); });
      drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, tr.T, tr.V, { ...SCREEN, ...BASE2, color: COLORS.v, lw: 2.2, noGrid: map != null });
      return;
    }
    const a = fitCanvas($('gpA'));
    drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, tr.X, tr.F, { ...SCREEN, ...axes(BASE.fx, tr.X, tr.F), color: COLORS.F, sel: recording ? null : tr.sel, band: 'rgba(22,25,29,.05)', selFill: 'rgba(194,65,12,.20)' });
    drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, tr.T, tr.V, { ...SCREEN, ...axes(BASE.vt, tr.T, tr.V), color: COLORS.v, sel: recording ? null : tr.sel, endOnly: true, band: 'rgba(22,25,29,.06)' });
  }
  $('gpGo').onclick = e => { e.stopPropagation(); setPane('graph'); };
  $('gpMin').onclick = e => { e.stopPropagation(); const m = $('gpanel').classList.toggle('min'); $('gpMin').textContent = m ? '＋' : '－'; gSig = ''; };
  let gpDragAt = 0;   // 小窓を動かした直後の「押した」は、接続の画面を出さない
  // 小窓（float）：見出しを持って動かす、右下の角で大きさを変える
  (() => {
    const p = $('gpanel'); let d = null;
    const start = (e, kind) => { if (LAY !== 'float' || e.target.closest('button')) return; e.preventDefault(); const st0 = p.parentElement.getBoundingClientRect(), r = p.getBoundingClientRect();
      d = { kind, x0: e.clientX, y0: e.clientY, l: r.left - st0.left, t: r.top - st0.top, w: r.width, h: r.height, W: st0.width, H: st0.height, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
    const move = e => { if (!d) return; const dx = e.clientX - d.x0, dy = e.clientY - d.y0; if (Math.hypot(dx, dy) > 6) d.moved = true; if (!d.moved) return;
      if (d.kind === 'move') { p.style.left = Math.max(0, Math.min(d.W - 120, d.l + dx)) + 'px'; p.style.top = Math.max(0, Math.min(d.H - 40, d.t + dy)) + 'px'; p.style.right = p.style.bottom = 'auto'; }
      else { p.style.width = Math.max(260, Math.min(d.W - d.l, d.w + dx)) + 'px'; p.style.height = Math.max(160, Math.min(d.H - d.t, d.h + dy)) + 'px'; } };
    const end = () => { if (d && d.moved) { gpDragAt = performance.now(); gSig = ''; } d = null; };
    $('gpHead').addEventListener('pointerdown', e => start(e, 'move')); $('gpHead').addEventListener('pointermove', move); $('gpHead').addEventListener('pointerup', end);
    $('gpGrip').addEventListener('pointerdown', e => start(e, 'size')); $('gpGrip').addEventListener('pointermove', move); $('gpGrip').addEventListener('pointerup', end);
  })();
  function syncButtons() {
    $('bRecT').textContent = recording ? '停止' : '測定開始'; $('bRec').classList.toggle('on', !!recording);
    $('bZeroOk').textContent = zeroedAt ? '✓' : ''; $('bZero').disabled = !connected || !!recording; $('bZero').style.display = usesForce() ? '' : 'none';
    $('bRelease').disabled = !st().cart || !ph.held;
    $('ipadDot').className = connected ? 'dot' : 'dot off'; $('ipadDot').hidden = connected && !recording; $('ipadTxt').textContent = recording ? '測定中' : connected ? '' : 'カートが置かれていません';
  }
  addEventListener('resize', () => { if (document.body.dataset.pane === 'bench') fit(); });

  /* ---------------- 使う前の確かめ（iPad で開けるか） ---------------- */
  (() => {
    const ng = [];
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); } catch (e) { ng.push('この端末では記録を保存できません（プライベートブラウズを切ってください）。'); }
    if (!window.PointerEvent) ng.push('このブラウザは指の操作に対応していません。iPadOS 13 以降の Safari で開いてください。');
    if (Math.min(screen.width, screen.height) < 600) ng.push('画面が小さいため、iPad かパソコンで開いてください。');
    if (ng.length) setTimeout(() => popup('使う前の確認', ng.join('\n'), () => {}), 400);
  })();

  // 測定画面の初めの状態：先生用・生徒用とも、接続とキャリブレーションは自分で行う
  document.body.dataset.pane = 'bench';
  renderTray(); requestAnimationFrame(loop);
})();
