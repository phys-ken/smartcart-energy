'use strict';
/* エネルギー実験 測定ページ。本物の Smart Cart とは cart.js（Web Bluetooth）でつなぐ。
 * ?demo を付けたとき、または Web Bluetooth が使えずに「見本データで試す」を選んだときは、カートの代わりに見本データを流す。 */
const $ = id => document.getElementById(id);
const RATE = +(new URLSearchParams(location.search).get('rate') || 50);
let DEMO = new URLSearchParams(location.search).has('demo');
const REAL = () => !DEMO && !window.LAB && !!window.CART;   // 本物のカートにつなぐか（半オンライン実験 lab.html は cart.js を読まない）
// 範囲のつまみの形（比べるため）：track＝グラフの下の帯のつまみ / tab＝グラフの上の札 / grip＝線の上の持ち手
const HS = new URLSearchParams(location.search).get('hs') || 'track';
// つまみに数値を出すか（比べるため）：1＝出す / 0＝出さない（白い丸だけ。値は読み取り欄）
const TV = (new URLSearchParams(location.search).get('tv') || '0') === '1'; // 決定：白い丸だけ（値は読み取り欄）
const PRINTS = [
  { no: 1, title: '仕事と運動エネルギー', desc: '手で引いたカートの F–x グラフの面積と ½mv² を比べる', graphs: [['F–x', 'F'], ['v–t', 'v']], ready: true },
  { no: 2, title: '力学的エネルギー保存の法則', desc: '斜面を下るカートの最高速度を √(2gh) と比べる', graphs: [['v–t', 'v']], ready: true },
  { no: 3, title: '系と力学的エネルギー', desc: 'おもりに引かれるカートの最高速度から ΔE を求める', graphs: [['v–t', 'v']], ready: true },
  { no: 4, title: '摩擦力の仕事', desc: '後輪を止めたカートの F–x と v–t から摩擦力の仕事を求める', graphs: [['F–x', 'F'], ['v–t', 'v']], ready: true },
  // No.5 は温度センサー（temp.js・heat5.js）。半オンライン実験 lab.html には無い
  { no: 5, title: window.TEMP ? '熱と比熱容量' : '熱と比熱容量（準備中）', desc: '落としたボールの温度の上がり方（温度センサー）', graphs: [['温度', 'T']], ready: !!window.TEMP },
];
const COLORS = { F: '#c2410c', v: '#1e5bc6', x: '#2e7d4f', T: '#7a3fb0' };

/* ---------------- 保存 ---------------- */
// 先生用（?teacher）は、生徒用と別の所に保存する（同じ端末で生徒用を開いても、先生の記録や「教員 999」が出ない）
const TEACH = (q => q.has('teacher') || q.get('mode') === 'teacher')(new URLSearchParams(location.search));
// 確認用のサイト（smartcart-web-test/no4/）は本番と同じ住所なので、記録が混ざらないように分け、上に帯を出す
const TESTSITE = location.pathname.includes('/smartcart-web-test/');
const KEY = 'energy-lab.v1' + (TEACH ? '.teacher' : '') + (TESTSITE ? '.test' : '');
if (TESTSITE) { const b = document.createElement('div'); b.id = 'testBar'; b.textContent = '確認用のページ（授業では使いません）'; document.getElementById('banner').after(b); }
const S = Object.assign({ cls: '', no: '', grp: '', cart: '', trials: {}, seen: {} }, JSON.parse(localStorage.getItem(KEY) || '{}'));
S.seen = S.seen || {}; // 一度見た案内（プリントをまたいで覚える）。「次から表示しない」にした確認も skip.〇〇 で覚える
if (TEACH && !S.cls && !S.no) { S.cls = '教員'; S.no = '999'; } // 先生用は、入れなくても画像を保存できるように
S.opt = Object.assign({ moveStart: false }, S.opt); // 設定（右上の歯車）
// 操作ごとの回数（プリントをまたいで数える）。2 回やったら、その操作の案内は出さない
const learned = op => ((S.seen.ops || {})[op] || 0) >= 2;
const bump = op => { S.seen.ops = S.seen.ops || {}; S.seen.ops[op] = (S.seen.ops[op] || 0) + 1; save(); };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
let printNo = 1, cur = -1, connected = false, recording = null;
// No.4 は「共通実験」（S.tab4 が 'k'）と「自分の回」に分ける。共通実験の記録は S.trials.k4 に入れる（画像・QR には使わない）
const kyotsu = () => printNo === 4 && S.tab4 === 'k' && !window.LAB && !!document.getElementById('m4k');
const tk = () => kyotsu() ? 'k4' : printNo;   // 記録の入れ物の名前

/* ---------------- 入力のそろえ方 ---------------- */
const toHalf = s => s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ');
function bindInput(el, key, norm) {
  el.value = S[key];
  el.addEventListener('input', () => { const v = norm(el.value); if (v !== el.value) el.value = v; S[key] = v.trim(); save(); refreshConnect(); });
}
const WHO = [['inClass', 'wClass', 'cls', 'クラス', 6, '', v => toHalf(v).replace(/\s+/g, '').toUpperCase()],
  ['inNo', 'wNo', 'no', '出席番号', 3, '', v => toHalf(v).replace(/\D/g, '')],
  ['inGroup', 'wGroup', 'grp', '班', 3, '任意', v => toHalf(v).replace(/\s+/g, '')]];
WHO.forEach(([id, , key, , , , norm]) => bindInput($(id), key, norm));
// 測定画面の上の「クラス・出席番号」を押すと、その場で入れ直せる（ホームの入力欄と同じ値）
const ovWho = document.createElement('div'); ovWho.className = 'ov'; ovWho.setAttribute('role', 'dialog'); ovWho.setAttribute('aria-modal', 'true');
ovWho.innerHTML = `<div class="pop wpop"><h3>クラス・出席番号</h3>${WHO.map(([, w, , lab, max, ph]) =>
  `<label class="field"><span class="lab">${lab}</span><input id="${w}" maxlength="${max}" autocomplete="off"${w === 'wNo' ? ' inputmode="numeric"' : ''}${ph ? ` placeholder="${ph}"` : ''}></label>`).join('')}
  <div class="pop-foot"><button class="save" id="wOk">閉じる</button></div></div>`;
document.body.appendChild(ovWho);
WHO.forEach(([id, w, key, , , , norm]) => $(w).addEventListener('input', () => {
  const el = $(w), v = norm(el.value); if (v !== el.value) el.value = v; S[key] = v.trim(); $(id).value = S[key]; save(); refreshConnect();
}));
$('who').setAttribute('role', 'button'); $('who').tabIndex = 0;
$('who').onclick = () => {
  WHO.forEach(([, w, key]) => { $(w).value = S[key]; }); ovWho.classList.add('show');
  const first = WHO.find(([, , key]) => key !== 'grp' && !S[key]); $(first ? first[1] : 'wClass').focus();
};
$('wOk').onclick = () => ovWho.classList.remove('show');
ovWho.addEventListener('keydown', e => { if (e.key === 'Enter') ovWho.classList.remove('show'); });
bindInput($('inCart'), 'cart', v => { const d = toHalf(v).replace(/\D/g, '').slice(0, 6); return d.length > 3 ? d.slice(0, 3) + '-' + d.slice(3) : d; });
// No.1：カートに載せたおもりの質量（g）。はじめの画面（?no=1）と測定画面のどちらからでも入れられる。測定した回ごとに覚え、画像と QR に入れる
const normG = v => toHalf(v).replace(/\D/g, '').slice(0, 4);
S.load = S.load == null ? '' : S.load;
if ($('inLoad0')) bindInput($('inLoad0'), 'load', normG);   // 半オンライン実験（lab.html）には無い
const loadNow = () => [1, 3, 4].includes(printNo) && !window.LAB && S.load !== '' ? { load: S.load } : {};
const cartOk = () => /^\d{3}-\d{3}$/.test(S.cart);
function refreshConnect() {
  const b = $('btnConnect');
  if (connected) { b.disabled = false; $('btnConnectText').textContent = `${S.cart} を切断`; $('connWarn').hidden = true; }
  else { b.disabled = !cartOk(); $('btnConnectText').textContent = cartOk() ? `${S.cart} に接続` : '接続'; }
  $('pillHome').innerHTML = connected ? `<span class="dot"></span>${S.cart} ・ ${RATE} Hz` : '<span class="dot off"></span>未接続';
  $('pillText').textContent = connected ? `${S.cart} ・ ${RATE} Hz` : '未接続';
  $('pillMeas').querySelector('.dot').className = connected ? 'dot' : 'dot off';
  const who = [['クラス', S.cls], ['出席番号', S.no], ['班', S.grp]].filter(([, v]) => v).map(([k, v]) => `${k}<b>${esc(v)}</b>`).join('');
  const miss = [!S.cls && 'クラス', !S.no && '出席番号'].filter(Boolean);
  $('who').innerHTML = who + (miss.length ? `<span class="wmiss">${miss.join('・')}未入力</span>` : '');
  $('who').classList.toggle('miss', miss.length > 0);
  updateTool();
  if (typeof mapFX !== 'undefined') redraw(); // 空のグラフの案内（接続の有無）を更新
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------- ホーム ---------------- */
function buildToc() {
  // No.5（温度センサー）は一覧に出さない（実施しない見込み。本物の機器では未確認）。リンク ?no=5 からは今までどおり開ける
  $('toc').innerHTML = PRINTS.filter(p => p.no !== 5).map(p => `<button class="row" data-no="${p.no}" ${p.ready ? '' : 'disabled'}>
    <div class="no">No.<b>${p.no}</b></div><div><h3>${p.title}</h3></div>
    <div class="graphs">${p.graphs.map(([g, k]) => `<span class="gchip" style="color:${COLORS[k]}">${g}</span>`).join('')}</div></button>`).join('')
    + `<button class="row" disabled style="background:var(--wash)"><div class="no" style="font-size:15px;color:var(--ink);font-weight:700">フリー</div><div><h3>自由に測る</h3></div><div class="graphs"><span class="gchip" style="color:var(--sub)">自由</span></div></button>`;
  $('toc').querySelectorAll('.row[data-no]').forEach(r => r.onclick = () => openPrint(+r.dataset.no));
}
function openPrint(no) {
  printNo = no; const p = PRINTS[no - 1];
  document.body.dataset.p = no; // プリントごとの画面の切り替え（CSS）
  $('mSeries').textContent = `物理基礎　エネルギー　No.${no}`; $('mTitle').textContent = p.title;
  if (no === 4 && !S.tab4) S.tab4 = (S.trials[4] || []).length ? 'o' : 'k';
  document.body.classList.toggle('k4', kyotsu());
  const list = S.trials[tk()] || [];
  cur = list.length ? list.length - 1 : -1; resetZoom();
  document.body.dataset.v = 'meas'; refreshConnect(); renderTrials(); redraw();
}
$('btnBack').onclick = () => { if (recording) return; document.body.dataset.v = 'home'; };

/* ---------------- 授業回ごとのリンク（index.html?no=1 〜 ?no=5） ----------------
 * ホームの一覧を隠して、クラス・出席番号・班と機器の番号だけの画面から始める。つながったら、その回の測定画面へ進む。
 * 半オンライン実験（lab.html）には無い（cart.js を読まないので CART が無い）。 */
let direct = 0;
function setDirect(no) {
  direct = no;
  if (no) document.body.dataset.direct = no; else delete document.body.dataset.direct;
  $('hSeries').textContent = '物理基礎　エネルギー' + (no ? `　No.${no}` : '');
  $('hTitle').textContent = no ? PRINTS[no - 1].title : '実験の測定';
}
// クラスと出席番号が空なら、知らせて最初の空欄へ移る（班は任意）
function directMissing() {
  if (!direct) return false;
  const miss = WHO.filter(([, , key]) => key !== 'grp' && !S[key]);
  if ([1, 3, 4].includes(direct) && S.load === '') miss.push(['inLoad0', '', 'load', '載せたおもりの質量']);
  if (miss.length) { toast(`${miss.map(w => w[3]).join('・')}が入力されていません。`); $(miss[0][0]).focus(); }
  return miss.length > 0;
}
function directDone() { if (direct) { const no = direct; setDirect(0); openPrint(no); } }

/* ---------------- 接続 ---------------- */
$('btnConnect').onclick = () => { if (connected) disconnect('切断しました'); else if (!directMissing()) startConnect(); };
$('pillMeas').onclick = () => { if (printNo === 5) { if (window.H5 && !H5.on && !recording) H5.connect(); return; } if (!connected && !recording) { if (cartOk()) startConnect(); else toast('カート番号が入力されていません。'); } };
function startConnect() {
  if (REAL() && !CART.supported) {
    return popup('このブラウザでは接続できません', 'iPad・iPhone は Bluefy で、パソコン・Chromebook は Chrome か Edge で開いてください。',
      () => {}, { ok: '閉じる', alt: ['見本データで試す', () => { DEMO = true; setDemoBanner(); startConnect(); }] });
  }
  if (REAL()) return connectReal();
  $('chName').textContent = `Smart Cart ${S.cart}`; $('ovChooser').classList.add('show');   // 見本：ブラウザの一覧のまね
}
// 本物：ブラウザの一覧（Bluefy・Chrome が出す）で「Smart Cart 番号」を選ぶ → 連続送信が始まる → 接続の確認（番号と、動かして値が変わるか）
let connecting = false;
async function connectReal() {
  if (connecting) return; connecting = true;
  $('btnConnectText').textContent = '接続中…';
  try {
    CART.onLost = () => { if (recording && recording !== 'heat') stopRec(); disconnect('接続が切れました。もう一度「接続」を押してください。'); };
    const name = await CART.connect(S.cart, RATE);
    connected = true; refreshConnect();
    $('bigNo').textContent = (name.match(/\d{3}-\d{3}/) || [S.cart])[0];
    $('stepMove').className = 'step wait'; $('stepMove').querySelector('b').textContent = '2';
    $('liveText').textContent = ''; $('meterBar').style.left = '39%';
    $('ovCheck').classList.add('show');
    watchMove();
  } catch (e) {
    CART.disconnect(); connected = false; refreshConnect();
    if (e && e.name === 'NotFoundError') $('connWarn').hidden = false;          // 一覧を閉じた・見つからなかった
    else toast('接続できませんでした。カートの電源を入れ直してから、もう一度「接続」を押してください。');
  } finally { connecting = false; refreshConnect(); }
}
// 接続の確認の 2：カートを手で動かすと、メーターが動く。10 cm 以上動いたら確認できたことにする
//  つないだ直後の 0.8 秒は基準の位置を取り直し続ける（カートに触っていないのに進んでしまわないように）
const MOVE_OK = 0.10;
function watchMove() {
  let x0 = CART.x; const tSet = performance.now() + 800;
  const t = setInterval(() => {
    if (performance.now() < tSet) { x0 = CART.x; return; }
    if (!connected || !$('ovCheck').classList.contains('show')) return clearInterval(t);
    const d = CART.x - x0;
    $('meterBar').style.left = Math.max(5, Math.min(73, 39 + d / MOVE_OK * 34)) + '%';
    if (Math.abs(d) >= MOVE_OK) {
      clearInterval(t);
      $('stepMove').className = 'step'; $('stepMove').querySelector('b').textContent = '✓';
      $('liveText').textContent = 'カートの動きを確認しました。';
      setTimeout(() => { $('meterBar').style.left = '39%'; $('ovCheck').classList.remove('show'); if (connected) directDone(); }, 900);
    }
  }, 50);
}
function setDemoBanner() {
  const real = REAL();
  $('banner').hidden = real;            // 本物のカートで測るときは何も出さない。見本データのときだけ、実際の測定でないことを示す
  $('btnShake').hidden = real;
  $('btnQR').hidden = !(DEMO || TEACH);  // QR の中身を見るボタンは、教師モード（?teacher）と ?demo のときだけ
}
$('chCancel').onclick = () => { $('ovChooser').classList.remove('show'); $('connWarn').hidden = false; }; // 見つからずに閉じたとき
$('btnHelp').onclick = () => popup('使い方', direct === 5 ? '1. クラス・出席番号・温度センサーの番号を入れて「接続」\n2. 測定開始 → 画面の手順のとおりに測る\n3. 画像を保存'
  : direct ? '1. クラス・出席番号・カート番号を入れて「接続」\n2. カートを少し動かして、接続を確認する\n3. 測定開始 → カートを放す → 停止\n4. 「終わり」のバーを動かす\n5. 画像を保存'
  : '1. クラス・出席番号・カート番号を入れて「接続」\n2. プリントを選ぶ\n3. キャリブレーション\n4. 測定開始 → カートを放す → 停止\n5. 「終わり」のバーを動かす\n6. 画像を保存', () => { S.seen = {}; save(); });
$('chItem').onclick = () => {
  $('ovChooser').classList.remove('show');
  connected = true; refreshConnect();
  $('bigNo').textContent = S.cart; $('stepMove').className = 'step wait'; $('stepMove').querySelector('b').textContent = '2';
  $('liveText').textContent = ''; $('meterBar').style.left = '39%';
  $('ovCheck').classList.add('show');
};
$('btnWrong').onclick = () => { $('ovCheck').classList.remove('show'); disconnect('切断しました'); };
$('btnShake').onclick = () => { // カートを手で動かしたつもり
  let k = 0; const t = setInterval(() => {
    $('meterBar').style.left = (39 + 30 * Math.sin(k / 3)) + '%';
    if (++k > 22) {
      clearInterval(t); $('meterBar').style.left = '39%';
      $('stepMove').className = 'step'; $('stepMove').querySelector('b').textContent = '✓';
      $('liveText').textContent = 'カートの動きを確認しました。';
      setTimeout(() => { $('ovCheck').classList.remove('show'); if (connected) directDone(); }, 900);
    }
  }, 40);
};
function disconnect(msg) {
  if (REAL()) CART.disconnect();
  connected = false; zeroedAt = null; zeroSkipped = false; fOff = 0; window.LAB && LAB.zero(false); refreshConnect(); if (msg) toast(msg);
}

/* ---------------- 力のゼロ合わせ（接続ごとに 1 回。記録開始時には力を 0 にしない） ---------------- */
let zeroedAt = null, zeroSkipped = false, fOff = 0;   // fOff：本物のカートのキャリブレーションで差し引く力（N）
function updateZero() {
  const p2 = n => String(n).padStart(2, '0');
  $('zeroNote').textContent = zeroedAt ? '✓' : '';
  $('btnZero').classList.toggle('done', !!zeroedAt);
  $('btnZero').disabled = !connected || !!recording;
}
// キャリブレーション：確認のポップアップ → 「キャリブレーション実行」（本番：その時の力を 0.3 秒平均して差し引く）
const ZERO_CHECK = '力センサーに何もついていないことを確認してください。\nスマートカートを平らな面に置いてください。';
function calibrate(after) {
  popup('キャリブレーション', ZERO_CHECK, () => runZero(after), { ok: 'キャリブレーションを実施する', alt: ['キャンセル', () => {}], skip: 'zeroCheck' });
}
// 0 に合わせるようす：力センサーの今の値を少しの間測り（バー）、その値を引いて 0.00 N になるところを見せる
const ovZero = document.createElement('div'); ovZero.className = 'ov'; ovZero.setAttribute('role', 'dialog'); ovZero.setAttribute('aria-modal', 'true');
ovZero.innerHTML = '<div class="pop zpop"><h3>キャリブレーション</h3><div class="zread"><span id="zVal">0.00</span> N</div><div class="zbar"><i id="zBar"></i></div><p id="zMsg"></p></div>';
document.body.appendChild(ovZero);
function runZero(after) {
  // 半オンライン実験は実験台の力センサーの値、本物のカートは直近 0.2 秒の平均、見本は仮の値
  const off = 0.03 + Math.random() * 0.05, jit = () => 0.004 * (Math.random() - 0.5), real = REAL();
  let zeroed = false;
  const read = () => window.LAB ? LAB.reading() : real ? CART.avgF(200) - fOff : (zeroed ? 0 : off) + jit();
  const f2 = v => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);   // −0.00 と出さない
  const val = $('zVal'), bar = $('zBar'), msg = $('zMsg'), T1 = 900, T2 = 1300, T3 = 2100;
  msg.textContent = '力センサーの値を測っています'; msg.classList.remove('ok'); bar.style.width = '0%';
  ovZero.classList.add('show');
  let t0 = null, from = 0, done = false;
  const tick = now => {
    if (t0 == null) t0 = now; const t = now - t0;
    if (t < T1) { bar.style.width = (100 * t / T1).toFixed(1) + '%'; from = read(); val.textContent = f2(from); }
    else {
      if (!done) { done = true; bar.style.width = '100%'; zeroed = true; zeroedAt = new Date(); if (real) fOff = CART.avgF(T1 - 100); window.LAB && LAB.zero(true); updateZero(); msg.textContent = '0 に合わせています'; }
      if (t < T2) { const k = (t - T1) / (T2 - T1), e = 1 - (1 - k) ** 3; val.textContent = f2(from * (1 - e) + read() * e); }
      else { val.textContent = f2(read()); msg.textContent = 'キャリブレーションを実施しました'; msg.classList.add('ok'); }
    }
    if (t < T3) requestAnimationFrame(tick); else { ovZero.classList.remove('show'); after && after(); }
  };
  requestAnimationFrame(tick);
}
$('btnZero').onclick = () => calibrate();

/* ---------------- 見本データ（手で引いたカート） ---------------- */
const usesForce = () => printNo === 1 || printNo === 4; // 力センサーを使うプリント
const vOnly = () => printNo === 2 || printNo === 3;    // v–t だけの画面
// No.2 の形：斜面（約 10°）の上で支える → 放す → 下の印で手で受け止める。k 回目ほど高い所から放す（見本）
function simulateSlope(k) {
  const g = 9.8, th = 10 * Math.PI / 180, m = 0.251, fr = 0.008 + Math.random() * 0.006, dt = 1 / RATE;
  const h = [0.10, 0.15, 0.20, 0.25, 0.30][(k - 1) % 5] + (Math.random() - 0.5) * 0.004, d = h / Math.sin(th);
  const tRel = 0.4 + Math.random() * 0.4, a = g * Math.sin(th) - fr / m;
  let x = 0, v = 0, phase = 'hold', tStop = 0; const T = [], X = [], F = [], V = [];
  for (let t = 0; t <= 3.0; t += dt) {
    if (phase === 'hold' && t >= tRel) phase = 'down';
    if (phase === 'down') { v += a * dt; x += v * dt; if (x >= d) phase = 'catch'; }
    else if (phase === 'catch') { v = Math.max(0, v - 18 * dt); x += v * dt; if (v === 0) { phase = 'stop'; tStop = t; } }
    else if (phase === 'stop' && t - tStop > 0.3) break;
    T.push(+t.toFixed(4)); X.push(x); F.push(0); V.push(Math.max(0, v + (Math.random() - 0.5) * 0.006));
  }
  return { T, X, F, V };
}
// No.4 の形：後輪を止めたカート（動摩擦力 f≒1 N）をおもりで引く → x＝h で床に着く（F＝0）→ すべって止まる
// 実際にありそうな乱れを入れる：摩擦のゆらぎ（よれ・汚れ・横ぶれ）、引かれている間は摩擦が少し違う、
// 床でおもりがはねて糸が一瞬張る、止まる直前の速さのぎざぎざ
// h：おもりの高さ（1 回目は全員 0.30 m、確かめる 2 回目は班員ごとに 0.20〜0.40 m）
function simulateFriction(h = 0.30) {
  const m = 0.652, M = 0.200, g = 9.8, dt = 1 / RATE, f0 = 0.95 + Math.random() * 0.12;
  const fPull = f0 * (1.03 + Math.random() * 0.05); // 引かれている間は糸がやや斜めで垂直抗力が変わる
  const tHold = 0.4 + Math.random() * 0.5, sw = 0.02 + Math.random() * 0.02, ph = Math.random() * 6;
  let x = 0, v = 0, phase = 'hold', tRel = 0, tFloor = 0, tStop = 0; const T = [], X = [], F = [], V = [];
  const nz = s => s * (Math.random() - 0.5);
  const fric = (base, x) => base * (1 + 0.12 * Math.sin(17 * x + ph) + 0.06 * Math.sin(41 * x)) + nz(0.08); // 位置によってゆらぐ
  for (let t = 0; t <= 3.2; t += dt) {
    let fs;
    if (phase === 'hold') { fs = M * g + sw * Math.sin(2 * Math.PI * 1.1 * t) + nz(0.01); if (t >= tHold) { phase = 'pull'; tRel = t; } }
    if (phase === 'pull') {
      const a = (M * g - fric(fPull, x)) / (m + M);
      fs = M * (g - a) + 0.1 * Math.exp(-(t - tRel) / 0.08) * Math.cos(2 * Math.PI * 9 * (t - tRel)) + nz(0.05);
      v = Math.max(0, v + a * dt); x += v * dt; if (x >= h) { phase = 'slide'; tFloor = t; }
    } else if (phase === 'slide') {
      const tb = t - tFloor; // 床ではねて糸が一瞬張る（0.10〜0.16 s 後）
      const bounce = tb > 0.10 && tb < 0.16 ? 0.35 * Math.sin(Math.PI * (tb - 0.10) / 0.06) : 0;
      fs = Math.abs(nz(0.01)) + Math.max(0, bounce);
      v = Math.max(0, v + (bounce * 0.6 - fric(f0, x)) / m * dt); x += v * dt;
      if (v === 0) { phase = 'stop'; tStop = t; }
    } else if (phase === 'stop') { fs = Math.abs(nz(0.01)); if (t - tStop > 0.4) break; }
    const vNoise = v < 0.15 && v > 0 ? nz(0.03) : nz(0.008); // 遅いと読みが粗い
    T.push(+t.toFixed(4)); X.push(x); F.push(fs); V.push(Math.max(0, v + vNoise));
  }
  return { T, X, F, V };
}
// No.1 の本物の形：手で支える（F＝Mg、x＝0）→ 放す（F≒M(g−a)）→ おもりが床に着く（F＝0）→ 惰性で進む → 手で受け止める
function simulatePull(h = 0.30) {
  const m = 0.652, M = 0.200, g = 9.8, dt = 1 / RATE, fr = 0.02 + Math.random() * 0.02;
  const tHold = 0.4 + Math.random() * 0.6, xCatch = 0.85 + Math.random() * 0.15, sw = 0.02 + Math.random() * 0.03;
  let x = 0, v = 0, phase = 'hold', tRel = 0, tCatch = 0; const T = [], X = [], F = [], V = [];
  const nz = s => s * (Math.random() - 0.5);
  for (let t = 0; t <= 3.0; t += dt) {
    let f;
    if (phase === 'hold') { f = M * g + sw * Math.sin(2 * Math.PI * 1.1 * t) + nz(0.01); if (t >= tHold) { phase = 'pull'; tRel = t; } }
    if (phase === 'pull') {
      const a = (M * g - fr) / (m + M);
      f = M * (g - a) + 0.12 * Math.exp(-(t - tRel) / 0.08) * Math.cos(2 * Math.PI * 9 * (t - tRel)) + nz(0.02);
      v += a * dt; x += v * dt;
      if (x >= h) phase = 'coast';
    } else if (phase === 'coast') {
      f = Math.abs(nz(0.008)); v = Math.max(0, v - fr / m * dt); x += v * dt;
      if (x >= xCatch) { phase = 'catch'; tCatch = t; }
    } else if (phase === 'catch') {
      f = Math.abs(nz(0.008)); v = Math.max(0, v - 12 * dt); x += v * dt;
      if (v === 0 && t - tCatch > 0.35) break;
    }
    T.push(+t.toFixed(4)); X.push(x); F.push(f); V.push(Math.max(0, v + nz(0.006)));
  }
  return { T, X, F, V };
}

/* ---------------- 記録 ---------------- */
$('btnRec').onclick = () => {
  if (printNo === 5) return H5.toggle();   // 温度センサー（heat5.js）
  if (recording) return stopRec();
  if (!connected) { if (cartOk()) startConnect(); else toast('カート番号が入力されていません。'); return; }
  if (usesForce() && !zeroedAt && !zeroSkipped) { // 力センサーを使うプリントで、接続してから一度もキャリブレーションしていないときだけ聞く
    // 確認はこの 1 回だけ（続けて同じ形の確認を出すと、2 回目を読まずに押してしまう）
    return popup('キャリブレーション', '力センサーのキャリブレーションが実施されていません。\n' + ZERO_CHECK, () => runZero(),
      { ok: 'キャリブレーションを実施する', alt: ['このまま測定する', () => { zeroSkipped = true; startRec(); }] });
  }
  startRec();
};
function startRec() {
  resetZoom();
  const nextNo = ((S.seq && S.seq[tk()]) || 0) + 1;
  // 半オンライン実験（lab.js があるとき）：実験台のカートから、その場で測定値を受け取る
  if (window.LAB) {
    S.seq = S.seq || {}; S.seq[printNo] = nextNo;
    const tr = { no: nextNo, at: new Date().toISOString(), rate: RATE, T: [], X: [], F: [], V: [], sel: null, pick: null };
    (S.trials[printNo] = S.trials[printNo] || []).push(tr); cur = S.trials[printNo].length - 1;
    recording = 'lab';
    LAB.begin(tr, () => { redraw(); updateTool(); });
    $('btnRec').classList.add('on'); renderTrials(); updateTool();
    return;
  }
  if (REAL()) return startRecReal(nextNo);
  // 見本：No.4 は、共通実験を 0.30 m、自分の回を 0.35 m にする
  const full = trimHold(printNo === 2 ? simulateSlope(nextNo) : printNo === 4 ? simulateFriction(kyotsu() ? 0.30 : 0.35) : simulatePull());
  // 測定の番号は削除してもつけ直さない（画像・QR の「何回目」とずらさない）
  S.seq = S.seq || {}; const no = (S.seq[tk()] || 0) + 1; S.seq[tk()] = no;
  const tr = { ...loadNow(), no, at: new Date().toISOString(), rate: RATE, T: [], X: [], F: [], V: [], sel: null, pick: null };
  (S.trials[tk()] = S.trials[tk()] || []).push(tr); cur = S.trials[tk()].length - 1;
  let i = 0; recording = 'demo-wait';
  demoWait = setTimeout(() => { recording = setInterval(() => {
    for (let k = 0; k < 2 && i < full.T.length; k++, i++) { tr.T.push(full.T[i]); tr.X.push(full.X[i]); tr.F.push(full.F[i]); tr.V.push(full.V[i]); }
    redraw(); updateTool(); // 経過時間を更新
    if (i >= full.T.length) stopRec();
  }, 2000 / RATE); updateTool(); }, 1800);
  $('btnRec').classList.add('on'); renderTrials(); updateTool(); redraw();
};
let demoWait = null;
function trimHold(d) { // 見本も本物と同じく、動き始めの 0.3 秒前から
  let i = 0; while (i < d.X.length - 1 && d.X[i + 1] <= 0.0005) i++;
  const a = Math.max(0, i - Math.round(T_PRE * RATE)), t0 = d.T[a], o = {}; for (const k of ['T', 'X', 'F', 'V']) o[k] = d[k].slice(a);
  o.T = o.T.map(t => +(t - t0).toFixed(4)); return o;
}
/* 本物のカートの記録
 * 力と位置は同じ周期で別々に届くので、届いた順に番号でそろえて 1 組にする（時刻は 番号 ÷ RATE）。
 * 向き：カートをどちら向きに置いても、x は動いた向きを正、F は糸で引く向きを正にする（グラフは正の側に描くため）。
 *   x は 1 cm 動いたところで向きを決める。F は記録全体の合計の符号で決める（No.1・4 は糸で引く力が大半）。向きが決まったら、それまでの点も直す。
 * 測定開始を押しても、カートが動き出すまでは記録しない（wait）。速さが 0.2 m/s を超えたら、動き始めの 0.3 秒前までさかのぼって記録にする。
 *   10 cm も動かずに止まったとき（手が当たった、持ち直した）は、記録を捨てて待つところへ戻る。
 * v は前後 0.02 s の位置の差（記録中は後ろ側の差、止めたあとに前後の差で計算し直す）。30 秒たったら自動で止める。 */
const REC_MAX = 30, V_GO = 0.2, V_REST = 0.02, T_PRE = 0.3, X_MIN = 0.10;
let realRec = null;   // 本物のカートの記録中の状態（rr は角の丸い四角を描く関数の名前なので使わない）
function startRecReal(no) {
  S.seq = S.seq || {}; S.seq[tk()] = no;
  const tr = { ...loadNow(), no, at: new Date().toISOString(), rate: RATE, T: [], X: [], F: [], V: [], sel: null, pick: null };
  (S.trials[tk()] = S.trials[tk()] || []).push(tr); cur = S.trials[tk()].length - 1;
  const R = realRec = { tr, fq: [], xq: [], k: Math.max(1, Math.round(0.02 * RATE)) };
  resetReal(R); R.wait = true; R.raw = []; R.brk = R.px = R.lf = R.lx = null;
  CART.onSample = (ch, v) => {
    if (realRec !== R) return;
    (ch === 'F' ? R.fq : R.xq).push(v);
    while (R.fq.length && R.xq.length) {
      const f = R.fq.shift(), x = R.xq.shift();                 // null＝抜けたデータ（直前の値で埋める。抜けた時間は gap に足す）
      if (f == null || x == null) R.hole++; R.lf = f == null ? R.lf : f - fOff; R.lx = x == null ? R.lx : x;
      if (R.lf != null && R.lx != null) gotPair(R, R.lf, R.lx);
      if (realRec !== R) return;
    }
  };
  CART.onLoss = (ch, n) => { if (realRec !== R) return; if (R.wait) { R.fq.length = R.xq.length = 0; CART.restart(); return; } for (let i = 0; i < Math.min(n, 100); i++) (ch === 'F' ? R.fq : R.xq).push(null); };
  // 送り直しのときは、力と位置の組をそろえ直す。途切れた時刻を覚えておき、次のデータが来たときに抜けた時間を数える
  CART.onStart = auto => { R.fq.length = R.xq.length = 0; if ((auto || R.wait) && R.brk == null) R.brk = CART.lastAt; };
  CART.restart();   // 測定の直前に送信を始め直す（長くつないだままの送信は途切れやすい）
  recording = setInterval(() => {
    redraw(); updateTool();
    if (!CART.connected) return;
    if (tr.T.length && tr.T[tr.T.length - 1] >= REC_MAX) { stopRec(); toast(`${REC_MAX} 秒たったので止めました。`); }
  }, 100);
  $('btnRec').classList.add('on'); renderTrials(); updateTool();
}
function resetReal(R) { Object.assign(R, { x0: 0, dS: 0, fS: 1, fSum: 0, off: 0, hole: 0 }); delete R.tr.gap; for (const k of ['T', 'X', 'F', 'V']) R.tr[k] = []; }
function gotPair(R, f, x) {
  if (R.brk != null) {   // 途切れたあとの最初のデータ
    const sec = (performance.now() - R.brk) / 1000, jump = R.px == null ? 0 : Math.abs(x - R.px); R.brk = null;
    if (R.wait) {
      if (jump > 0.002) R.raw = [];
      R.px = x;
      if (jump > 0.005) { stopRec(); popup('もう一度測ってください', '手を放したところのデータが、カートから届きませんでした。\nカートを元の位置に戻して、もう一度測定してください。', () => {}); return; }
    } else { R.off += sec; R.tr.gap = +((R.tr.gap || 0) + sec).toFixed(2); }
  }
  R.px = x;
  if (R.wait) {
    const w = R.raw; w.push([f, x]); if (w.length > 5 * RATE) w.shift();
    const n = w.length, v = i => Math.abs(w[i][1] - w[i - 1][1]) * RATE;
    if (n < 3 || v(n - 1) < V_GO || v(n - 2) < V_GO) return;
    let i0 = n - 2; while (i0 > 1 && v(i0) > V_REST) i0--;        // 動き始め
    resetReal(R); R.x0 = w[i0][1]; R.wait = false; R.raw = []; CART.busy = true;
    for (const [a, b] of w.slice(Math.max(0, i0 - Math.round(T_PRE * RATE)))) addPair(R, a, b - R.x0);
    updateTool(); return;
  }
  addPair(R, f, x - R.x0);
  const X = R.tr.X, n = X.length, m = Math.round(0.5 * RATE);       // 少し動いただけで 0.5 秒止まっていたら、待つところへ戻る
  if (n > T_PRE * RATE + m + 5 && Math.abs(X[n - 1]) < X_MIN && Math.abs(X[n - 1] - X[n - 1 - m]) < 0.003) { resetReal(R); R.wait = true; R.raw = []; CART.busy = false; updateTool(); }
}
const waiting = () => recording === 'demo-wait' || !!(realRec && realRec.wait);
function addPair(R, f, x) {
  const tr = R.tr, n = tr.T.length;
  if (!R.dS && Math.abs(x) >= 0.01) { R.dS = Math.sign(x); if (R.dS < 0) { tr.X = tr.X.map(v => -v); tr.V = tr.V.map(v => -v); } }
  R.fSum += f;
  const fs = R.fSum < 0 ? -1 : 1;
  if (fs !== R.fS) { R.fS = fs; tr.F = tr.F.map(v => -v); }
  const X = x * (R.dS || 1);
  tr.T.push(+(n / RATE + R.off).toFixed(4)); tr.X.push(X); tr.F.push(f * R.fS);   // off：途切れていた時間
  tr.V.push(n >= R.k ? (X - tr.X[n - R.k]) / (tr.T[n] - tr.T[n - R.k]) : 0);
}
function finishRecReal() {
  CART.onSample = null; CART.onStart = null; CART.onLoss = null;
  const R = realRec, tr = R.tr, k = R.k, n = tr.X.length; realRec = null;
  if (R.brk != null) tr.gap = +((tr.gap || 0) + (performance.now() - R.brk) / 1000).toFixed(2);   // 途切れたまま止めた
  if (R.hole) tr.gap = +((tr.gap || 0) + R.hole / RATE).toFixed(2);
  const s = CART.stat; CART.busy = false; if (s) tr.cm = [s.re, s.lost, s.ackErr, s.gap, s.spp, ...s.life.map(v => v.toFixed(0)), s.renew ? 'R' : ''].join('/');   // 通信の調子（QR に入れて、あとで調べる）
  tr.V = tr.X.map((_, i) => { const a = Math.max(0, i - k), b = Math.min(n - 1, i + k); return b > a ? (tr.X[b] - tr.X[a]) / (tr.T[b] - tr.T[a]) : 0; });
}
// おもりに引かれた距離の見積もり（m）：v–t の「速くなる直線」と「床に着いたあとの直線」が交わる時刻の位置。
//  50 Hz だと 1 点の間に 2 cm ほど進むので、点を拾わずに直線の交点で求める。生徒が入れた高さ h と比べるのに使う（QR の dx）。求められないときは null
function pulledX(t) {
  const { T, X, V } = t; if (T.length < 15 || broken(t)) return null;
  let b = 0; V.forEach((v, i) => { if (v > V[b]) b = i; }); const vm = V[b]; if (vm < V_GO) return null;
  let i0 = b; while (i0 > 0 && V[i0 - 1] > 0.3 * vm) i0--;
  let i1 = b; while (i1 > i0 && V[i1] > 0.85 * vm) i1--;
  const j0 = b + 2; let j1 = j0; while (j1 + 1 < V.length && T[j1 + 1] - T[b] < 0.2 && V[j1 + 1] > 0.65 * vm) j1++;
  if (i1 - i0 < 3 || j1 - j0 < 3) return null;
  const fit = (p, q) => { let n = 0, st = 0, sv = 0, stt = 0, stv = 0; for (let i = p; i <= q; i++) { const u = T[i] - T[b]; n++; st += u; sv += V[i]; stt += u * u; stv += u * V[i]; } const a = (n * stv - st * sv) / (n * stt - st * st); return [a, (sv - a * st) / n]; };
  // 床に着いた直後に手で受け止めた分は使わない（直線から外れる・摩擦では出ない急な減速の間は、後ろの点から外していく）
  const bad = ([a, c]) => { if (a < -2.5) return true; for (let i = j0; i <= j1; i++) if (Math.abs(a * (T[i] - T[b]) + c - V[i]) > Math.max(0.012, 0.012 * vm)) return true; return false; };
  while (j1 - j0 >= 3 && bad(fit(j0, j1))) j1--;
  if (j1 - j0 < 4) return null; j1--;
  const [a1, c1] = fit(i0, i1), [a2, c2] = fit(j0, j1); if (a1 - a2 < 0.2) return null;
  const ts = T[b] + (c2 - c1) / (a1 - a2); if (ts < T[i1] - 0.02 || ts > T[j0] + 0.04) return null;
  let i = 1; while (i < T.length - 1 && T[i] < ts) i++;
  return X[i - 1] + (X[i] - X[i - 1]) * (ts - T[i - 1]) / (T[i] - T[i - 1]);
}
const f3 = v => v == null ? '' : v.toFixed(3);
// 移動距離：v–t グラフの面積（記録全体）
function vtArea(t) { let s = 0; for (let i = 1; i < t.T.length; i++) s += (t.V[i] + t.V[i - 1]) / 2 * (t.T[i] - t.T[i - 1]); return s; }
// データが抜けた回か（0.1 秒以上の抜け、またはカートでは出ない速さ）
const broken = t => (t.gap || 0) >= 0.1 || t.V.some(v => Math.abs(v) > 5);
function stopRec() {
  // カートが動き出す前に止めたとき：この回はなかったことにする（番号も戻す）
  if (waiting()) {
    clearInterval(recording); clearTimeout(demoWait); if (realRec) { CART.onSample = null; CART.onStart = null; CART.onLoss = null; realRec = null; }
    recording = null; S.trials[tk()].pop(); S.seq[tk()]--; cur = S.trials[tk()].length - 1;
    $('btnRec').classList.remove('on'); save(); renderTrials(); updateTool(); redraw(); return;
  }
  if (realRec) finishRecReal();
  if (window.LAB && recording === 'lab') LAB.end();
  clearInterval(recording); recording = null; $('btnRec').classList.remove('on');
  // 「始め」は左端、「終わり」はそのすぐ隣から始める。生徒が「終わり」を引っぱって範囲を決める
  const t = trial(); if (t && !t.sel && t.X.length > 2) { t.sel = [0, 1]; t.decided = false; }
  if (t) for (const k of ['X', 'F', 'V']) t[k] = t[k].map(v => +v.toFixed(4)); // 保存するデータは小数 4 桁に丸める（1 回約 4 KB）
  save(); renderTrials(); updateTool(); redraw();
  const n = (S.trials[tk()] || []).length;
  if (t && usesForce() && !window.LAB && t.T.length && !broken(t) && Math.max(...t.F) < 0.2) {   // 力が 0 のまま：糸が外れている、力のデータが合っていない
    const i = cur; popup('力が測れていません', '力がずっと 0 のままでした。\n糸がカートのフックに付いているかを確認して、もう一度測定してください。',
      () => { S.trials[tk()].splice(i, 1); cur = S.trials[tk()].length - 1; save(); renderTrials(); updateTool(); redraw(); }, { ok: 'この回を削除する', alt: ['残しておく', () => {}] });
  } else if (t && broken(t)) {
    const i = cur; popup('データが抜けています', `カートからのデータが、測定の途中で${t.gap ? `約 ${t.gap.toFixed(1)} 秒` : ''}届きませんでした。\nこの回の速さや面積は正しくありません。もう一度測定してください。`,
      () => { S.trials[tk()].splice(i, 1); cur = S.trials[tk()].length - 1; save(); renderTrials(); updateTool(); redraw(); }, { ok: 'この回を削除する', alt: ['残しておく', () => {}] });
  } else if (kyotsu()) {
    if (!S.seen.coachK4) coach($('k4read'), '値の読み取り', 'F–x グラフは、横線を上下に動かすと、その高さが出ます。\nv–t グラフは、横にドラッグして区間を選ぶと、傾きが出ます。タップすると選び直せます。', () => { S.seen.coachK4 = true; save(); });
  } else if (n === 1 && !S.seen.rec1) {
    popup('1 回目の測定', 'もう一度測定しても、このデータは消えません。', () => { S.seen.rec1 = true; save(); });
  } else if (n === 2 && !S.seen.coachTrials) {
    coach($('trials'), '測定の切り替え', 'ここで 1 回目・2 回目を切り替えます。画像にする回を選んでから保存します。', () => { S.seen.coachTrials = true; save(); });
  }
}

/* ---------------- 自作のポップアップと注目（コーチマーク） ---------------- */
// popup(題, 本文, OK のとき, { ok: 'ボタン名', alt: ['もう一つのボタン名', 押したとき] })
//  opt.skip：「次から表示しない」を付ける（同じ確認がくり返し出るものだけ）。チェックして OK を押すと、次からは出さずに OK と同じことをする
const popSkip = document.createElement('label'); popSkip.className = 'skipchk'; popSkip.hidden = true;
popSkip.innerHTML = '<input type="checkbox" id="popSkip">次から表示しない'; $('popOk').parentElement.prepend(popSkip);
function popup(title, body, done, opt = {}) {
  if (opt.skip && S.seen['skip.' + opt.skip]) { done && done(); return; }
  popSkip.hidden = !opt.skip; $('popSkip').checked = false;
  const ov = $('ovPop'); $('popTitle').textContent = title; $('popBody').textContent = body;
  $('popOk').textContent = opt.ok || 'わかりました';
  $('popOk').classList.toggle('danger', !!opt.danger); // 削除など、元に戻せない操作は赤
  const alt = $('popAlt'); alt.hidden = !opt.alt;
  if (opt.alt) { alt.textContent = opt.alt[0]; alt.onclick = () => { ov.classList.remove('show'); opt.alt[1](); }; }
  ov.classList.add('show'); (opt.danger ? alt : $('popOk')).focus(); // 元に戻せない操作では「キャンセル」を選んだ状態で開く
  $('popOk').onclick = () => { ov.classList.remove('show'); if (opt.skip && $('popSkip').checked) { S.seen['skip.' + opt.skip] = true; save(); } done && done(); };
}
// 指す所が今の画面に出ていない（別の画面・別のタブにある）ときや、ほかの確認・案内が出ているときは、出せるようになるまで待つ
//  例：2 回目の測定のあと実験台にいるとき、「測定の切り替え」は「分析」を開いたときに出す
//  valid：待っている間に意味がなくなったら出さない（例：「手を放す」は測定中で、まだ手で持っているときだけ）
const coachWait = [];
const coachVisible = el => el && el.isConnected && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
const coachBusy = () => !!document.querySelector('.ov.show, #ask.show') ||$('coach').classList.contains('show');
let coachNow = null;
function coach(target, title, body, done, valid) {
  if (!coachVisible(target) || coachBusy()) {
    if (!coachWait.some(w => w.title === title)) coachWait.push({ target, title, body, done, valid });
    return;
  }
  $('coachTitle').textContent = title; $('coachBody').textContent = body;
  $('coach').classList.add('show');
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });   // 画面の外（スクロールの先）にあるとき
  coachNow = { target, done };
  requestAnimationFrame(() => placeCoach(target, done));
}
setInterval(() => {
  if (!coachWait.length || coachBusy()) return;
  for (let i = 0; i < coachWait.length; i++) {
    const w = coachWait[i];
    if (w.valid && !w.valid()) { coachWait.splice(i--, 1); continue; }
    if (coachVisible(w.target)) { coachWait.splice(i, 1); coach(w.target, w.title, w.body, w.done, w.valid); return; }
  }
}, 300);
// iPad を回したときなど、画面の大きさが変わったら、穴とカードを置き直す
addEventListener('resize', () => { if (coachNow && $('coach').classList.contains('show')) placeCoach(coachNow.target, coachNow.done); });
function placeCoach(target, done) {
  $('toast').classList.remove('show');
  const de = document.documentElement, r = target.getBoundingClientRect(), pad = 8, card = $('coachCard');
  const W = Math.max(innerWidth, de.scrollWidth), H = Math.max(innerHeight, de.scrollHeight);
  const x = r.left - pad, y = r.top - pad, w = r.width + pad * 2, h = r.height + pad * 2;
  // 画面全体を暗くし、注目させる所だけ穴をあける（SVG の evenodd）
  $('coachHole').innerHTML = `<svg width="${W}" height="${H}" style="position:fixed;inset:0"><path fill="rgba(22,25,29,.62)" fill-rule="evenodd"
    d="M0 0H${W}V${H}H0Z M${x + 12} ${y}H${x + w - 12}Q${x + w} ${y} ${x + w} ${y + 12}V${y + h - 12}Q${x + w} ${y + h} ${x + w - 12} ${y + h}H${x + 12}Q${x} ${y + h} ${x} ${y + h - 12}V${y + 12}Q${x} ${y} ${x + 12} ${y}Z"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="none" stroke="#fff" stroke-width="3"/></svg>`;
  const cw = 380, arrow = card.querySelector('.coach-arrow'); card.style.width = cw + 'px'; arrow.style.display = '';
  card.style.left = Math.max(12, Math.min(innerWidth - cw - 12, r.left)) + 'px'; card.style.top = ''; card.style.bottom = (innerHeight - r.top + pad + 14) + 'px';
  // 上に入りきらない（縦に長い所・画面の上の端の所）ときは、右か下に出す（半オンライン実験の道具箱・実験台）
  if (r.top < 220) {
    arrow.style.display = 'none'; card.style.bottom = '';
    if (innerWidth - r.right > cw + 30) { card.style.left = (r.right + pad + 14) + 'px'; card.style.top = Math.max(12, Math.min(innerHeight - 240, r.top + 40)) + 'px'; }
    else card.style.top = Math.min(innerHeight - 240, r.bottom + pad + 14) + 'px';
  }
  $('coachOk').focus();
  $('coachOk').onclick = () => { $('coach').classList.remove('show'); done && done(); };
}
function updateTool() {
  updateZero();
  const tr = trial();
  const tr0 = trial();
  $('recTitle').textContent = waiting() ? '取り消す' : recording ? '停止' : '測定開始';
  $('recStatus').textContent = '';
  const ready = vOnly() ? !recording && (S.trials[printNo] || []).length > 0 : !recording && !kyotsu() && tr && tr.sel && tr.decided !== false;
  $('btnSave').disabled = !ready;
  $('btnBack').disabled = !!recording;
}
const f2z = v => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);   // −0.00 と出さない
const trial = () => (S.trials[tk()] || [])[cur];
function renderTrials() {
  const list = S.trials[tk()] || [];
  $('trialBox').style.display = list.length ? '' : 'none'; $('trialSep').style.display = list.length ? '' : 'none'; // 記録がないときは出さない
  // ブラウザのタブのような札。選んでいる回の札にだけ「×」（iPad の Safari と同じ。幅を取りすぎない）
  $('trials').innerHTML = list.map((t, i) => {
    const on = i === cur, n = noOf(t, i);
    return `<div class="trial ${on ? 'on' : ''}"><button class="tabsel" data-i="${i}" ${recording ? 'disabled' : ''}>${n} 回目</button>`
      + (on && !recording ? `<button class="tabx" data-del="${i}" aria-label="${n} 回目の測定を削除">×</button>` : '') + '</div>';
  }).join('');
  $('trials').querySelectorAll('.tabsel').forEach(b => b.onclick = () => { cur = +b.dataset.i; resetZoom(); renderTrials(); updateTool(); redraw(); });
  $('trials').querySelectorAll('.tabx').forEach(b => b.onclick = () => deleteTrial(+b.dataset.del));
  const on = $('trials').querySelector('.trial.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // 入りきらないときは選んだ回が見えるように
}
const noOf = (t, i) => t.no || i + 1;
// 削除（確認のダイアログあり。元に戻せない）
function deleteTrial(i) {
  const list = S.trials[tk()] || [], t = list[i]; if (!t) return;
  popup('測定の削除', `${noOf(t, i)} 回目の測定を削除します。\n削除したデータは元に戻せません。`, () => {
    list.splice(i, 1); cur = list.length - 1; save(); renderTrials(); updateTool(); redraw();
  }, { ok: '削除する', alt: ['キャンセル', () => {}], danger: true });
}

/* ---------------- グラフ ---------------- */
// No.1 の目盛り：支えている間の Mg（約 1.96 N）が入るよう F は 0〜2.4 N（はみ出したら 2 倍）
// yneg：これより下の値があれば、軸を負の側へ広げる（力は −0.05 N から。手で引く実験で、押し返した力に気づけるように）
const BASE = { fx: { x0: -0.03, x1: 1.2, dx: 0.1, y0: 0, y1: 2.4, dy: 0.4, yneg: -0.05, xl: 'x〔m〕', yl: 'F〔N〕' }, vt: { x0: 0, x1: 3.0, dx: 0.5, y0: 0, y1: 2.0, dy: 0.4, xl: 't〔s〕', yl: 'v〔m/s〕' } };
// F の軸を決めるのに使う力：カートを手で受け止めるまで（速さが最大の 8 割を下回るまで）の値だけ。
//  受け止めたとき・ぶつかったときの一瞬のとがりは、軸の外へはみ出させる（それで全体が縮んで見づらくならないように）。データは残る
function forceForAxis(tr) {
  if (!tr.V.length) return tr.F;
  let b = 0; tr.V.forEach((v, i) => { if (v > tr.V[b]) b = i; });
  if (tr.V[b] < V_GO) return tr.F;
  let e = b; while (e < tr.V.length && tr.V[e] >= 0.8 * tr.V[b]) e++;
  return tr.F.slice(0, Math.max(1, e - 1));
}
function axes(base, xs, ys) { // はみ出したら上限を 2 倍（刻みは同じ）
  const a = { ...base };
  let mx = 0, my = 0, nx = 0, ny = 0; // 点が多いので Math.max(...xs) は使わない（引数の数の上限）
  for (const v of xs) { if (v > mx) mx = v; if (v < nx) nx = v; }
  for (const v of ys) { if (v > my) my = v; if (v < ny) ny = v; }
  while (mx > a.x1) a.x1 *= 2; while (my > a.y1) a.y1 *= 2;
  if (a.x1 / a.dx > 12) a.dx *= 2; if (a.y1 / a.dy > 10) a.dy *= 2;
  // 負の値（カートの向きが逆、キャリブレーションのずれ、ぶつかったとき等）が目に見えて出るときは、軸を負の側へ広げる
  if (nx < -0.1 * a.x1) a.x0 = -Math.ceil(-nx / a.dx - 1e-9) * a.dx;
  if (ny < (a.yneg || -0.1 * a.y1)) a.y0 = -Math.ceil(-ny / a.dy - 1e-9) * a.dy;
  return a;
}
function drawChart(ctx, box, xs, ys, o) {
  const hs = o.handles ? HS : '';
  const s = o.scale || 1, L = box.x + 52 * s, R = box.x + box.w - 12 * s;
  const T = box.y + (hs === 'tab' ? 64 : 26) * s, B = box.y + box.h - (hs === 'track' ? 98 : 36) * s; // つまみの帯の分だけ余白を取る
  const X = q => L + (q - o.x0) / (o.x1 - o.x0) * (R - L), Y = q => B - (q - o.y0) / (o.y1 - o.y0) * (B - T);
  const g = ctx; g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  // 方眼（細線 5 本ごとに太線）
  // 横軸の方眼は 0 を基準にそろえる（x0 を少し負にして、x＝0 の縦の線が縦軸に重ならないようにしている）
  // noGrid：重ね描きの 2 本目以降は方眼を描かない
  if (!o.noGrid) for (let k = Math.ceil(o.x0 / (o.dx / 5) - 1e-9); k * o.dx / 5 <= o.x1 + 1e-9; k++) { const q = X(k * o.dx / 5); g.strokeStyle = k % 5 ? o.g1 : o.g5; g.lineWidth = k % 5 ? 1 : 1.3 * s; g.beginPath(); g.moveTo(q, T); g.lineTo(q, B); g.stroke(); }
  if (!o.noGrid) for (let k = Math.ceil(o.y0 / (o.dy / 5) - 1e-9); k * o.dy / 5 <= o.y1 + 1e-9; k++) { const q = Y(k * o.dy / 5); g.strokeStyle = k % 5 ? o.g1 : o.g5; g.lineWidth = k % 5 ? 1 : 1.3 * s; g.beginPath(); g.moveTo(L, q); g.lineTo(R, q); g.stroke(); }
  // 選んだ範囲
  if (o.sel) {
    g.save(); g.beginPath(); g.rect(L, T, R - L, B - T); g.clip();   // 拡大しているとき、範囲が枠の外へ出ないように
    const [i0, i1] = o.sel, xa = X(xs[i0]), xb = X(xs[i1]);
    g.fillStyle = o.band; g.fillRect(xa, T, xb - xa, B - T);
    if (o.selFill) { g.fillStyle = o.selFill; g.beginPath(); g.moveTo(X(xs[i0]), Y(0)); for (let i = i0; i <= i1; i++) g.lineTo(X(xs[i]), Y(ys[i])); g.lineTo(X(xs[i1]), Y(0)); g.closePath(); g.fill(); }
    g.strokeStyle = o.ink;
    if (o.endOnly) { // 始めは 0 に固定なので、終わりの線だけ引く
      g.lineWidth = (o.endSolid ? 2.4 : 1.6) * s; g.setLineDash(o.endSolid ? [] : [5 * s, 4 * s]);
      g.beginPath(); g.moveTo(xb, T); g.lineTo(xb, B); g.stroke();
    } else {
      g.lineWidth = 1.6 * s; g.setLineDash([5 * s, 4 * s]);
      for (const xx of [xa, xb]) { g.beginPath(); g.moveTo(xx, T); g.lineTo(xx, B); g.stroke(); }
    }
    g.setLineDash([]);
    if (o.handles && hs === 'grip') { // つかめるバー：太い縦線＋線の真ん中に横長の持ち手（◀ ▶ を横に並べる＝左右に動かす）
      const ym = (T + B) / 2, both = !o.lockStart, close = both && Math.abs(xb - xa) < 60;
      [[xa, '始め', -1], [xb, '終わり', 1]].filter(([, lab]) => lab === '終わり' || both).forEach(([xx, lab, side]) => {
        g.strokeStyle = o.ink; g.lineWidth = 3; g.beginPath(); g.moveTo(xx, T); g.lineTo(xx, B); g.stroke();
        const gx = xx + (close ? side * 30 : 0); // 2 本が近いときだけ持ち手を外へずらす
        const w = 56, h = 34;
        g.fillStyle = o.ink; rr(g, gx - w / 2, ym - h / 2, w, h, h / 2); g.fill();
        g.fillStyle = '#fff'; // 左右の三角
        g.beginPath(); g.moveTo(gx - 19, ym); g.lineTo(gx - 8, ym - 8); g.lineTo(gx - 8, ym + 8); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(gx + 19, ym); g.lineTo(gx + 8, ym - 8); g.lineTo(gx + 8, ym + 8); g.closePath(); g.fill();
        // 名前は持ち手の真上に、白い背景つきで（線や方眼と重ならない）
        g.font = '700 14px "BIZ UDPGothic","Hiragino Sans",sans-serif';
        const tw = g.measureText(lab).width;
        g.fillStyle = '#fff'; g.strokeStyle = o.ink; g.lineWidth = 1.2; rr(g, gx - tw / 2 - 8, ym - h / 2 - 30, tw + 16, 24, 6); g.fill(); g.stroke();
        g.fillStyle = o.ink; g.textAlign = 'center'; g.fillText(lab, gx, ym - h / 2 - 13); g.textAlign = 'left';
      });
    }
    g.restore();
  }
  // 目盛り
  const fs = 12.5 * s; g.font = `${fs}px "BIZ UDPGothic","Hiragino Sans",sans-serif`; g.fillStyle = o.tc;
  g.textAlign = 'center'; for (let k = Math.ceil(o.x0 / o.dx - 1e-9); k * o.dx <= o.x1 + 1e-9; k++) g.fillText(+(k * o.dx).toFixed(3), X(k * o.dx), B + 17 * s);
  g.textAlign = 'right'; for (let k = Math.ceil(o.y0 / o.dy - 1e-9); k * o.dy <= o.y1 + 1e-9; k++) g.fillText(+(k * o.dy).toFixed(3), L - 7 * s, Y(k * o.dy) + 4.5 * s);
  g.fillStyle = o.ink; g.font = `${fs * 1.05}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  g.textAlign = 'right'; g.fillText(o.xl, R, B + 33 * s); g.textAlign = 'left'; g.fillText(o.yl, L + 6 * s, T - 9 * s);
  g.strokeStyle = o.ink; g.lineWidth = 1.4 * s; g.beginPath(); if (o.y0 <= 1e-9 && o.y1 >= 0) { g.moveTo(L, Y(0)); g.lineTo(R, Y(0)); } g.moveTo(L, T); g.lineTo(L, B); g.stroke();
  // 線
  if (xs.length) {
    g.save(); g.beginPath(); g.rect(L, T - 2, R - L, B - T + 4); g.clip();
    g.strokeStyle = o.color; g.lineWidth = (o.lw || 2.2) * (o.scale ? 1 : 1); g.beginPath();
    xs.forEach((q, i) => i ? g.lineTo(X(q), Y(ys[i])) : g.moveTo(X(q), Y(ys[i]))); g.stroke();
    if (o.dots && xs.length < 260) { g.fillStyle = o.color; xs.forEach((q, i) => { g.beginPath(); g.arc(X(q), Y(ys[i]), 1.8, 0, 7); g.fill(); }); }
    g.restore();
  }
  // 範囲のつまみ（track / tab）：グラフの中には細い線だけを引き、つまみはグラフの外に置く（データを隠さない）
  if (o.handles && o.sel && (hs === 'track' || hs === 'tab')) {
    const xb = Math.min(R, Math.max(L, X(xs[o.sel[1]]))), x0p = Math.min(R, X(Math.max(o.x0, 0))), val = `${xs[o.sel[1]].toFixed(2)} m`;
    g.font = `700 15px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
    const tw = TV ? Math.max(64, g.measureText(val).width + 26) : 30, th = TV ? 32 : 30;
    const cx = Math.min(Math.max(xb, L + tw / 2), R - tw / 2) ; // 端ではつまみが外にはみ出さないよう寄せる
    const ty = hs === 'track' ? B + 58 * s : T - 38 * s; // 帯の中心の高さ
    // 帯：0 から終わりまでを F の色で塗る（範囲が 0 から始まることを示す）
    g.fillStyle = '#e3e7ec'; rr(g, x0p, ty - 3, R - x0p, 6, 3); g.fill();
    g.fillStyle = o.color; rr(g, x0p, ty - 3, Math.max(0, xb - x0p), 6, 3); g.fill();
    // 終わりの線：グラフの中は細く、帯までつなげる
    g.strokeStyle = o.ink; g.lineWidth = 2; g.setLineDash([]);
    g.beginPath(); g.moveTo(xb, T); g.lineTo(xb, B); g.stroke();
    g.lineWidth = 1.5; g.setLineDash([3, 3]); g.beginPath();
    if (hs === 'track') { g.moveTo(xb, B + 40 * s); g.lineTo(xb, ty - th / 2); } else { g.moveTo(xb, ty + th / 2); g.lineTo(xb, T); } // 目盛りの数字の上は通らない
    g.stroke(); g.setLineDash([]);
    if (TV) { // つまみ：白地に黒の縁、中に終わりの x の値、左右に小さな三角
      g.fillStyle = '#fff'; g.strokeStyle = o.ink; g.lineWidth = 2; rr(g, cx - tw / 2, ty - th / 2, tw, th, th / 2); g.fill(); g.stroke();
      g.fillStyle = o.ink; g.textAlign = 'center'; g.fillText(val, cx, ty + 5.5); g.textAlign = 'left';
      // 三角はつまみの縁から離して置く（縁に食い込ませない）
      g.beginPath(); g.moveTo(cx - tw / 2 - 15, ty); g.lineTo(cx - tw / 2 - 7, ty - 6); g.lineTo(cx - tw / 2 - 7, ty + 6); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(cx + tw / 2 + 15, ty); g.lineTo(cx + tw / 2 + 7, ty - 6); g.lineTo(cx + tw / 2 + 7, ty + 6); g.closePath(); g.fill();
    } else { // iPad の標準のスライダーと同じ、影のついた白い丸
      g.save(); g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(xb, ty, 15, 0, 7); g.fill(); g.restore();
      g.strokeStyle = 'rgba(22,25,29,.25)'; g.lineWidth = 1; g.beginPath(); g.arc(xb, ty, 15, 0, 7); g.stroke();
    }
    // 帯の左端の名前
    g.font = `13px "BIZ UDPGothic","Hiragino Sans",sans-serif`; g.fillStyle = o.tc; g.textAlign = 'right'; g.fillText('終わり', L - 7, ty + 4.5); g.textAlign = 'left';
  }
  if (o.mark != null && xs.length && xs[o.mark] >= o.x0 && xs[o.mark] <= o.x1 && ys[o.mark] >= o.y0 && ys[o.mark] <= o.y1) {
    const i = o.mark, px = X(xs[i]), py = Y(ys[i]);
    g.strokeStyle = o.ink; g.lineWidth = 2 * s; g.beginPath(); g.arc(px, py, 7 * s, 0, 7); g.stroke();
    g.fillStyle = o.ink; g.font = `700 ${fs * 1.1}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
    // 文字は、グラフの線・範囲の終わりの線・枠と重ならない所に置く（右上 → 左上 → 真上 → 右下 の順に試し、だめなら少しずつ上へ）
    const lw = g.measureText(o.markLabel).width, th = fs * 1.1, xe = o.sel ? X(xs[o.sel[1]]) : null;
    const spots = []; for (const up of [0, 18, 36, 54]) for (const x of [px + 11 * s, px - 11 * s - lw, px - lw / 2]) spots.push([x, py - (14 + up) * s]);
    spots.push([px + 11 * s, py + 26 * s], [px - 11 * s - lw, py + 26 * s]);
    const cost = ([x, y]) => {
      const x0 = x - 3 * s, x1 = x + lw + 3 * s, y0 = y - th - 2 * s, y1 = y + 5 * s; let c = 0;
      if (x0 < L || x1 > R || y0 < T || y1 > B) c += 1000;
      for (let k = 1; k < xs.length; k++) for (const f of [0.5, 1]) {
        const qx = X(xs[k - 1] + (xs[k] - xs[k - 1]) * f), qy = Y(ys[k - 1] + (ys[k] - ys[k - 1]) * f);
        if (qx > x0 && qx < x1 && qy > y0 && qy < y1) c += 10;
      }
      if (xe != null && xe > x0 && xe < x1) c += 5;
      return c;
    };
    let best = spots[0], bc = cost(best); for (const q of spots) { if (!bc) break; const c = cost(q); if (c < bc) { best = q; bc = c; } }
    g.textAlign = 'left'; g.fillText(o.markLabel, best[0], best[1]);
  }
  g.restore();
  return { X, Y, L, R, T, B, ix: px => o.x0 + (px - L) / (R - L) * (o.x1 - o.x0), iy: py => o.y0 + (B - py) / (B - T) * (o.y1 - o.y0) };
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const SCREEN = { g1: '#e8ecf1', g5: '#d3d9e1', tc: '#5e6670', ink: '#16191d' };
const PRINT = { g1: '#e6e6e6', g5: '#bdbdbd', tc: '#444', ink: '#111' };

function fitCanvas(cv) {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
  const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
  return { g, w: r.width, h: r.height };
}
let mapFX = null, mapVT = null, mapK1 = null, mapK2 = null;   // K1・K2：No.4 の共通実験の F–x・v–t
function vChoice(tr) { // 表示する v：選んだ点があればそれ、なければ範囲の時間内の最大
  if (!tr || !tr.T.length) return null;
  if (tr.pick != null) return { i: tr.pick, how: 'pick' };
  if (!spanOk(tr)) return null; // まだ範囲を広げていない
  let b = tr.sel[0]; for (let i = tr.sel[0]; i <= tr.sel[1]; i++) if (tr.V[i] > tr.V[b]) b = i;
  return { i: b, how: 'max' };
}
// 範囲が位置で 2 cm 以上あれば「範囲を決めた」とみなす（支えている間の点はすべて x＝0 なので、点の数では数えない）
function spanOk(tr) { return !!(tr && tr.sel && tr.X[tr.sel[1]] - tr.X[tr.sel[0]] >= 0.02); }
function areaOf(tr) { if (!spanOk(tr)) return null; let W = 0; for (let i = tr.sel[0]; i < tr.sel[1]; i++) W += (tr.F[i] + tr.F[i + 1]) / 2 * (tr.X[i + 1] - tr.X[i]); return W; }
/* ---------- No.2：v–t を全回重ね、選んだ回を太線。右に h₁・h₂ の入力と一覧 ---------- */
const BASE2 = { x0: 0, x1: 3.0, dx: 0.5, y0: 0, y1: 3.0, dy: 0.5, xl: 't〔s〕', yl: 'v〔m/s〕' };
// 読む点：押して選んだ点があればそれ、なければ記録全体の最大
const vmaxOf = t => { if (t.pick != null) return t.pick; let b = 0; t.V.forEach((v, i) => { if (v > t.V[b]) b = i; }); return b; };
const fmtH = v => (v == null || v === '' || isNaN(v)) ? '—' : (+v).toFixed(3);
function redraw2() {
  const list = S.trials[printNo] || [], tr = list[cur];
  const a = fitCanvas($('cvV2')), ax = zoomed('v2', { ...BASE2 });
  // ほかの回：灰色の細線（比べるため）
  let map = null;
  list.forEach((t, i) => { if (i !== cur) map = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, t.T, t.V, { ...SCREEN, ...ax, color: '#b8c0ca', lw: 1.4, noGrid: map != null }); });
  if (tr && tr.T.length) {
    const im = vmaxOf(tr);
    map = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, tr.T, tr.V, { ...SCREEN, ...ax, color: COLORS.v, lw: 2.6, noGrid: map != null, mark: recording ? null : im, markLabel: `${tr.pick != null ? '' : '最大 '}${tr.V[im].toFixed(2)} m/s` });
  } else if (!map) map = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, [], [], { ...SCREEN, ...ax, color: COLORS.v });
  map2 = map; if (waiting()) waitNote(a);
  // 押して選んだ点のとき：見出しに時刻、「最大に戻す」を出す
  const picked = tr && tr.pick != null;
  $('r2vLab').textContent = picked ? `v（t ＝ ${tr.T[tr.pick].toFixed(2)} s）` : 'v 最大（v–t）'; // No.2 は v–t だけなので短く
  $('r2Unpick').hidden = !picked;
  showLoad('inLoad3'); showHh('inHh3');
  // 右の欄
  const no = tr ? noOf(tr, cur) : null;
  $('r2Title').textContent = tr ? `${no} 回目` : '—';
  $('inH1').disabled = !tr || !!recording; if (document.activeElement !== $('inH1')) $('inH1').value = tr && tr.h1 != null ? tr.h1 : '';
  if (document.activeElement !== $('inH2')) $('inH2').value = S.h2 != null ? S.h2 : '';
  $('r2v').textContent = tr && tr.T.length && !recording ? tr.V[vmaxOf(tr)].toFixed(2) : '—';
  $('t2body').innerHTML = list.map((t, i) => `<tr class="${i === cur ? 'on' : ''}"><td>${noOf(t, i)}</td><td class="honly ${t.h1 == null || t.h1 === '' ? 'miss' : ''}">${fmtH(t.h1)}</td><td>${t.T.length ? t.V[vmaxOf(t)].toFixed(2) + (t.pick != null ? ' *' : '') : '—'}</td></tr>`).join('');
}
// 高さの入力（m、小数）。全角も半角にそろえる
const normNum = v => toHalf(v).replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 6);
$('inH1').addEventListener('input', e => { const v = normNum(e.target.value); e.target.value = v; const t = trial(); if (t) { t.h1 = v === '' ? null : v; save(); redraw2(); } });
$('inH2').addEventListener('input', e => { const v = normNum(e.target.value); e.target.value = v; S.h2 = v === '' ? null : v; save(); redraw2(); });

function showLoad(id) { const el = $(id), t = trial(); if (!el) return; if (document.activeElement !== el) el.value = t && t.load != null ? t.load : S.load; el.disabled = !!recording; }
// おもりの高さ h（m、回ごと）。半オンライン実験（lab.html）には欄がない
function showHh(id) { const el = $(id), t = trial(); if (!el) return; if (document.activeElement !== el) el.value = t && t.hh != null ? t.hh : ''; el.disabled = !t || !!recording; }
function redraw() {
  if (document.body.dataset.v !== 'meas') return;
  if (printNo === 5) return window.H5 && H5.refresh(); // No.5：温度の画面（接続の表示・読み取りも直す）
  if (vOnly()) return redraw2(); // No.2・No.3：v–t だけの画面
  if (kyotsu()) return redrawK4(); // No.4 の共通実験（kyotsu4.js）
  const tr = trial() || { T: [], X: [], F: [], V: [], sel: null, pick: null };
  showLoad('inLoad'); showHh('inHh');
  if (printNo === 4 && document.activeElement !== $('inS')) { $('inS').value = trial() && trial().s != null ? trial().s : ''; $('inS').disabled = !trial() || !!recording; }
  const a = fitCanvas($('cvFX')), b = fitCanvas($('cvVT'));
  const afx = zoomed('fx', axes(BASE.fx, tr.X, forceForAxis(tr))), avt = zoomed('vt', axes(BASE.vt, tr.T, tr.V));
  mapFX = drawChart(a.g, { x: 0, y: 0, w: a.w, h: a.h }, tr.X, tr.F, { ...SCREEN, ...afx, color: COLORS.F, sel: tr.sel, band: 'rgba(22,25,29,.05)', selFill: 'rgba(194,65,12,.20)', handles: true, lockStart: !S.opt.moveStart, dots: true });
  const vc = vChoice(tr);
  mapVT = drawChart(b.g, { x: 0, y: 0, w: b.w, h: b.h }, tr.T, tr.V, { ...SCREEN, ...avt, color: COLORS.v, sel: tr.sel, endOnly: true, band: 'rgba(22,25,29,.06)', mark: vc ? vc.i : null, markLabel: vc ? `${vc.how === 'max' ? '最大 ' : ''}${tr.V[vc.i].toFixed(2)} m/s` : '' });
  // 読み取り
  const W = areaOf(tr);
  $('rR').textContent = W != null ? `x ＝ ${f2z(tr.X[tr.sel[0]])} 〜 ${f2z(tr.X[tr.sel[1]])} m` : '—';
  $('rW').textContent = W == null ? '—' : W.toFixed(3);   // プリントの表と同じ桁（0.684 J）。2 桁だと W と K の差（数 %）が丸めで隠れる
  $('rv').textContent = vc ? tr.V[vc.i].toFixed(2) : '—';
  $('rvLab').textContent = vc && vc.how === 'pick' ? `v（v–t の t ＝ ${tr.T[vc.i].toFixed(2)} s）` : 'v 最大（v–t）';
  const hint = !tr.T.length || recording ? ''
    : vc && vc.how === 'pick' ? '<button class="btn" id="btnUnpick" style="min-height:36px;font-size:14px">最大に戻す</button>' : '';
  if (waiting()) waitNote(a);
  // まだ記録がないとき：空のグラフに次の操作を出す
  if (!tr.T.length && !recording) {
    const g = a.g, cx = a.w / 2, cy = a.h * 0.45;
    g.fillStyle = '#5e6670'; g.font = '700 20px "BIZ UDPGothic","Hiragino Sans",sans-serif'; g.textAlign = 'center';
    // 半オンライン実験は接続の操作がない（実験台にカートを置けば接続済み）
    g.fillText(connected ? '' : window.LAB ? 'カートが置かれていません' : '未接続', cx, cy); g.textAlign = 'left';
  }
  // 範囲の決め方の案内（バーを 2 回動かすまではグラフの上に大きく出す）
  if (tr.T.length && !recording && tr.sel && tr.decided === false && !learned('range')) {
    const g = a.g, cx = a.w / 2, cy = a.h * 0.30, txt = '「終わり」のバーを右へ動かして、範囲を決めてください。 ▶';
    g.font = '700 20px "BIZ UDPGothic","Hiragino Sans",sans-serif'; const tw = g.measureText(txt).width;
    g.fillStyle = 'rgba(22,25,29,.82)'; rr(g, cx - tw / 2 - 22, cy - 26, tw + 44, 52, 26); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(txt, cx, cy + 7); g.textAlign = 'left';
  }
  $('readHint').innerHTML = hint; $('readRow').style.display = hint ? '' : 'none';
  const up = $('btnUnpick'); if (up) up.onclick = () => { tr.pick = null; save(); redraw(); };
}
addEventListener('resize', redraw);
// 測定開始を押してから、カートが動き出すまでの案内（グラフの上）
function waitNote(a) {
  const g = a.g, cx = a.w / 2, cy = a.h * 0.42, F = (sz, wt) => `${wt} ${sz}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  const sz = Math.min(26, a.w / 17), go = !realRec || (CART.fresh() && realRec.px != null);   // データが届いていることを確かめてから、放してよいと知らせる
  const t1 = go ? '手を放すと、測定が始まります' : '準備中です', t2 = go ? 'それまでは、カートを支えたまま動かさないでください。' : 'まだ手を放さないでください。';
  g.font = F(sz, 700); const tw = Math.max(g.measureText(t1).width, 0); g.font = F(sz * 0.6, 400); const w = Math.max(tw, g.measureText(t2).width) + 44;
  g.fillStyle = 'rgba(22,25,29,.86)'; rr(g, cx - w / 2, cy - sz * 1.9, w, sz * 3.6, 16); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = F(sz, 700); g.fillText(t1, cx, cy - sz * 0.35); g.font = F(sz * 0.6, 400); g.fillText(t2, cx, cy + sz * 0.95); g.textAlign = 'left';
}

/* ---------------- 指 2 本で拡大・縮小 ----------------
 * 横に広げると横だけ、縦に広げると縦だけ拡大する。2 本のまま動かすと、見える所がずれる。「元の大きさ」で戻る。
 * 見え方だけを変える（測定値・範囲・保存する画像は変わらない）。回やプリントを切り替えると元に戻る。 */
const view = { fx: null, vt: null, v2: null, k1: null, k2: null };
const nice = r => { const p = 10 ** Math.floor(Math.log10(r / 6)), m = r / 6 / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
function zoomed(key, ax) {
  const z = view[key]; if (!z) return ax;
  return { ...ax, x0: z.x0, x1: z.x1, y0: z.y0, y1: z.y1, dx: nice(z.x1 - z.x0), dy: nice(z.y1 - z.y0) };
}
function resetZoom(key) { for (const k of key ? [key] : ['fx', 'vt', 'v2', 'k1', 'k2']) { view[k] = null; const b = $('zoom_' + k); if (b) b.hidden = true; } }
let cancelDrag = null;   // F–x の範囲のバーを動かしている途中で 2 本目の指が触れたとき、バーを元に戻す
[['cvFX', 'fx', () => mapFX], ['cvVT', 'vt', () => mapVT], ['cvV2', 'v2', () => map2], ['cvK1', 'k1', () => mapK1], ['cvK2', 'k2', () => mapK2]].filter(([id]) => $(id)).forEach(([id, key, map]) => {
  const cv = $(id), pts = new Map(); let st = null, busy = false;
  const btn = document.createElement('button'); btn.className = 'btn zoomback'; btn.id = 'zoom_' + key; btn.textContent = '元の大きさ'; btn.hidden = true;
  btn.onclick = () => { resetZoom(key); redraw(); }; cv.parentElement.appendChild(btn);
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, pos(e)); if (pts.size < 2) return;
    e.stopImmediatePropagation(); busy = true; cancelDrag && cancelDrag();
    if (pts.size > 2 || recording || !map()) return; try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    const [p, q] = [...pts.values()], m = map();
    st = { sx: Math.abs(p.x - q.x), sy: Math.abs(p.y - q.y), cx: m.ix((p.x + q.x) / 2), cy: m.iy((p.y + q.y) / 2), wx: m.ix(m.R) - m.ix(m.L), wy: m.iy(m.T) - m.iy(m.B), W: m.R - m.L, H: m.B - m.T, L: m.L, B: m.B };
    st.full = view[key] ? view[key].full : { x0: m.ix(m.L), x1: m.ix(m.R), y0: m.iy(m.B), y1: m.iy(m.T) };
  }, true);
  cv.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, pos(e));
    if (!busy) return; e.stopImmediatePropagation(); if (!st || pts.size !== 2) return;
    const [p, q] = [...pts.values()], F = st.full, fw = F.x1 - F.x0, fh = F.y1 - F.y0;
    const kx = st.sx > 50 ? Math.max(20, Math.abs(p.x - q.x)) / st.sx : 1, ky = st.sy > 50 ? Math.max(20, Math.abs(p.y - q.y)) / st.sy : 1;
    const wx = Math.min(fw * 2, Math.max(fw / 20, st.wx / kx)), wy = Math.min(fh * 2, Math.max(fh / 20, st.wy / ky));
    const x0 = st.cx - ((p.x + q.x) / 2 - st.L) / st.W * wx, y0 = st.cy - (st.B - (p.y + q.y) / 2) / st.H * wy;
    view[key] = { x0, x1: x0 + wx, y0, y1: y0 + wy, full: F }; btn.hidden = false; redraw();
  }, true);
  const up = e => { pts.delete(e.pointerId); if (!busy) return; e.stopImmediatePropagation(); st = null; if (!pts.size) busy = false; };
  cv.addEventListener('pointerup', up, true); cv.addEventListener('pointercancel', up, true);
});

/* ---------------- 指の操作 ---------------- */
function idxAtX(tr, xv) { let best = 0; for (let i = 0; i < tr.X.length; i++) if (Math.abs(tr.X[i] - xv) < Math.abs(tr.X[best] - xv)) best = i; return best; }
(() => {
  const cv = $('cvFX'); let drag = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // 範囲は 2 本のバーで決める。バーをつかんで動かす。バー以外を押したら、近いほうのバーがそこへ来る
  const moveBar = (tr, which, i) => {
    if (which === 'a') tr.sel = [Math.min(i, tr.sel[1] - 1), tr.sel[1]];
    else tr.sel = [tr.sel[0], Math.max(i, tr.sel[0] + 1)];
    tr.pick = null;
  };
  cv.addEventListener('pointerdown', e => {
    const tr = trial(); if (!tr || recording || !tr.X.length || !tr.sel) return;
    cv.setPointerCapture(e.pointerId); const p = pos(e);
    const xa = mapFX.X(tr.X[tr.sel[0]]), xb = mapFX.X(tr.X[tr.sel[1]]);
    // 2 本が近いときは、始めの線より右を押せば「終わり」をつかむ
    // 始めは x＝0（放した位置）に固定。設定で「始めのバーも動かす」を有効にしたときだけつかめる
    const which = !S.opt.moveStart ? 'b'
      : Math.abs(xa - xb) < 60 ? (p.x < (xa + xb) / 2 ? 'a' : 'b') : (Math.abs(p.x - xa) < Math.abs(p.x - xb) ? 'a' : 'b');
    drag = { which, moved: false, sel: [...tr.sel], pick: tr.pick };
    cancelDrag = () => { if (!drag) return; const t = trial(); t.sel = drag.sel; t.pick = drag.pick; drag = null; redraw(); };
    if (Math.min(Math.abs(p.x - xa), Math.abs(p.x - xb)) > 36) { moveBar(tr, drag.which, idxAtX(tr, mapFX.ix(p.x))); drag.moved = true; redraw(); }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const tr = trial();
    moveBar(tr, drag.which, idxAtX(tr, mapFX.ix(pos(e).x))); drag.moved = true; redraw();
  });
  cv.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.moved) { bump('range'); const tr = trial(); tr.decided = spanOk(tr); }
    drag = null; save(); updateTool(); redraw();
  });
})();
(() => { // v–t：押した時刻にいちばん近い点の速さを表示する（案内は出さない。「最大に戻す」で戻る）
  const cv = $('cvVT');
  cv.addEventListener('pointerup', e => {
    const tr = trial(); if (!tr || recording || !tr.T.length) return;
    const r = cv.getBoundingClientRect(), tv = mapVT.ix(e.clientX - r.left);
    if (tv < tr.T[0] - 0.05 || tv > tr.T[tr.T.length - 1] + 0.05) return; // グラフの線のない所は無視
    let best = 0;
    for (let i = 1; i < tr.T.length; i++) if (Math.abs(tr.T[i] - tv) < Math.abs(tr.T[best] - tv)) best = i;
    tr.pick = best; save(); redraw();
  });
})();

/* ---------------- 画像と QR ---------------- */
function sha256hex(str) { // 小さな SHA-256（http でも動くように自前）
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const b = [...new TextEncoder().encode(str)], l = b.length * 8; b.push(0x80); while (b.length % 64 !== 56) b.push(0);
  for (let i = 7; i >= 0; i--) b.push(i >= 4 ? 0 : (l >>> (i * 8)) & 255);
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const ro = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < b.length; o += 64) {
    const w = []; for (let i = 0; i < 16; i++) w[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) { const s0 = ro(w[i - 15], 7) ^ ro(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = ro(w[i - 2], 17) ^ ro(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) { const t1 = (h + (ro(e, 6) ^ ro(e, 11) ^ ro(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((ro(a, 2) ^ ro(a, 13) ^ ro(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0; h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0; }
    H = H.map((v, i) => (v + [a, bb, c, d, e, f, g, h][i]) | 0);
  }
  return H.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
const b64url = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function deflate(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function features(tr, idx) { // QR に入れる特徴量（LLM で一括採点するとき用）
  const vc = vChoice(tr), W = areaOf(tr), [i0, i1] = tr.sel;
  const d = new Date(tr.at), p2 = n => String(n).padStart(2, '0');
  const fx = []; for (let k = 0; k <= 12; k++) { const xv = tr.X[i0] + (tr.X[i1] - tr.X[i0]) * k / 12; fx.push(Math.round(tr.F[idxAtX(tr, xv)] * 100)); }
  const vt = []; const tEnd = tr.T[tr.T.length - 1]; for (let k = 0; k <= 15; k++) { const tv = tEnd * k / 15; let j = 0; while (j < tr.T.length - 1 && tr.T[j] < tv) j++; vt.push(Math.round(tr.V[j] * 100)); }
  const raw = tr.T.map((t, i) => `${t},${tr.X[i].toFixed(5)},${tr.F[i].toFixed(4)},${tr.V[i].toFixed(4)}`).join(';');
  return {
    k: 'SK1', p: printNo, c: S.cls, n: S.no, g: S.grp, t: `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`,
    cart: S.cart.replace('-', ''), r: tr.rate, tr: noOf(tr, idx), ntr: (S.trials[printNo] || []).length,
    xr: [+tr.X[i0].toFixed(3), +tr.X[i1].toFixed(3)], tr0: +tr.T[i0].toFixed(2), tr1: +tr.T[i1].toFixed(2),
    W: +W.toFixed(4), v: +tr.V[vc.i].toFixed(3), vt0: +tr.T[vc.i].toFixed(2), vk: vc.how === 'max' ? 'm' : 'p', vmax: +Math.max(...tr.V).toFixed(3),
    Fp: +Math.max(...tr.F).toFixed(3), xmax: +Math.max(...tr.X).toFixed(3), N: tr.T.length, fx, vt, h: sha256hex(raw).slice(0, 16), ml: tr.load == null ? '' : tr.load, a: +vtArea(tr).toFixed(3), gp: tr.gap || 0, cm: tr.cm || '',
    hh: tr.hh == null ? '' : tr.hh, dx: f3(pulledX(tr)), all: allRuns(),
  };
}
// 教師モードで QR に入れる回：消していない回のうち、直近の 10 回（これより多いと QR が細かくなって読めない）
const recentRuns = () => (S.trials[printNo] || []).filter(t => t.T.length).slice(-10);
const allRuns = () => TEACH ? recentRuns().map(t => runLine(t, noOf(t, S.trials[printNo].indexOf(t)))).join(';') : '';
// 1 回分の要点（No.4 の QR と、教師モードの「直近の 10 回」で使う）：
// 「番号,終わりの x（床に着いた位置）,その時刻,面積（F–x）,読んだ v,その時刻,読み方（m／p）,L,v–t の面積＝移動距離,載せたおもり g,抜けた時間 s,通信の調子,高さ h（入力）,引かれた距離（アプリの見積もり）」
function runLine(t, no) {
  const ok = !vOnly() && spanOk(t), vc = vOnly() ? { i: vmaxOf(t), how: t.pick != null ? 'pick' : 'max' } : vChoice(t);
  return [no, ok ? t.X[t.sel[1]].toFixed(3) : '', ok ? t.T[t.sel[1]].toFixed(2) : '', ok ? areaOf(t).toFixed(4) : '',
    vc ? t.V[vc.i].toFixed(3) : '', vc ? t.T[vc.i].toFixed(2) : '', vc ? (vc.how === 'max' ? 'm' : 'p') : '', t.s == null ? '' : t.s, vtArea(t).toFixed(3), t.load == null ? '' : t.load, t.gap || 0, t.cm || '', t.hh == null ? '' : t.hh, f3(pulledX(t))].join(',');
}
// QR の中身：決まった順に「|」で並べ → deflate → base64url。先頭の SK2. が形式の目印。
// 採点スクリプトは同じ順の名前（QR_FIELDS）を付け直して LLM に渡す。人がスマホで読んでも記号の列にしか見えない。
const QR_FIELDS = ['p', 'c', 'n', 'g', 't', 'cart', 'r', 'tr', 'ntr', 'xr', 'tr0', 'tr1', 'W', 'v', 'vk', 'vt0', 'vmax', 'Fp', 'xmax', 'N', 'fx', 'vt', 'h', 'ml', 'a', 'gp', 'cm', 'hh', 'dx', 'all'];   // all：直近の 10 回（教師モードだけ。生徒は空） ml：載せたおもり（g）　a：v–t の面積＝移動距離（m）　gp：抜けた時間（s）　cm：通信の調子　hh：おもりの高さ（入力、m）　dx：引かれた距離（アプリの見積もり、m）
const short = v => Array.isArray(v) ? v.map(short).join(',') : typeof v === 'number' ? String(v).replace(/^0\./, '.').replace(/^-0\./, '-.') : String(v).replace(/[|]/g, '');
async function qrPayload(obj, fields = QR_FIELDS) {
  const text = new TextEncoder().encode(fields.map(k => short(obj[k])).join('|')), z = await deflate(text);
  // 半オンライン実験の画像は形式の目印に V を付ける（SK2V.）。採点のときに実機の測定と区別できる
  // 先生用の「装置を組む」で組んだ装置で測った回があれば、さらに T（SK2VT.）
  const v = window.LAB ? (LAB.teacherBuilt() ? 'VT' : 'V') : '';
  return z ? `SK2${v}.` + b64url(z) : `SK2${v}R.` + b64url(text);
}
// 半オンライン実験の画像：題の右に「半オンライン実験（シミュレーション）」と枠付きで入れる（実機の測定と見分ける）
function simStamp(g, W0) {
  if (!window.LAB) return;
  const t = '半オンライン実験（シミュレーション）';
  g.save(); g.font = '700 22px "BIZ UDPGothic","Hiragino Sans",sans-serif';
  const w = g.measureText(t).width + 28, x = W0 - 64 - w;
  g.strokeStyle = '#111'; g.lineWidth = 2; g.strokeRect(x, 84, w, 40);
  g.fillStyle = '#111'; g.fillText(t, x + 14, 112);
  // 先生用の「装置を組む」で組んだ装置で測った回があるときは、枠の下に小さく書く（組み立てを飛ばしたことがわかる）
  if (LAB.teacherBuilt()) { g.font = '700 16px "BIZ UDPGothic","Hiragino Sans",sans-serif'; g.textAlign = 'right'; g.fillText('先生用で組んだ装置', x + w, 146); }
  g.restore();
}
// No.2 の QR：先頭の p＝2 で形式を区別。ru＝各回の「番号,h₁,読んだ v,その時刻,読み方（m＝全体の最大／p＝押して選んだ点）」を ; でつなぐ
const QR_FIELDS_2 = ['p', 'c', 'n', 'g', 't', 'cart', 'r', 'h2', 'nr', 'ru', 'h'];
function features2() {
  const list = S.trials[2] || [], last = list[list.length - 1], d = new Date(last.at), p2 = n => String(n).padStart(2, '0');
  const ru = list.map((t, i) => { const im = vmaxOf(t); return [noOf(t, i), t.h1 == null ? '' : t.h1, t.V[im].toFixed(3), t.T[im].toFixed(2), t.pick != null ? 'p' : 'm', vtArea(t).toFixed(3), t.gap || 0, t.cm || ''].join(','); }).join(';');
  const raw = list.map(t => t.T.map((x, i) => `${x},${t.V[i]}`).join(';')).join('/');
  return { p: 2, c: S.cls, n: S.no, g: S.grp, t: `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`,
    cart: S.cart.replace('-', ''), r: last.rate, h2: S.h2 == null ? '' : S.h2, nr: list.length, ru, h: sha256hex(raw).slice(0, 16) };
}
// No.2 の画像：全回の v–t を重ねたグラフ（各回の最大に番号）と「回・h₁・h₂・v 最大」の表
async function makeImage2() {
  const list = S.trials[2] || [];
  const W0 = 1600, H0 = 1131, cv = document.createElement('canvas'); cv.width = W0; cv.height = H0;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W0, H0);
  const F = (sz, wt = 400) => `${wt} ${sz}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  g.fillStyle = '#555'; g.font = F(19); g.fillText('物理基礎　エネルギー　No.2', 64, 72);
  g.fillStyle = '#111'; g.font = F(38, 700); g.fillText('力学的エネルギー保存の法則　測定結果', 64, 116); simStamp(g, W0);
  g.fillRect(64, 128, W0 - 128, 2.5);
  const d = new Date(list[list.length - 1].at), p2 = n => String(n).padStart(2, '0');
  const meta = [['クラス', S.cls || '—'], ['番号', S.no || '—'], ['班', S.grp || '—'], ['日時', `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`], ['カート', S.cart], ['サンプリング', `${list[0].rate} Hz`]];
  let mx = 64; for (const [k, v] of meta) { g.font = F(21); g.fillStyle = '#333'; g.fillText(k, mx, 170); mx += g.measureText(k).width + 6; g.font = F(24, 700); g.fillStyle = '#111'; g.fillText(v, mx, 170); mx += g.measureText(v).width + 30; }
  g.font = F(21, 700); g.fillText('v–t グラフ（全回を重ねて表示。数字は回）', 64, 214);
  let map = null;
  list.forEach((t, i) => { map = drawChart(g, { x: 40, y: 222, w: 920, h: 860 }, t.T, t.V, { ...PRINT, ...BASE2, scale: 1.55, color: '#111', lw: 2.6, noGrid: map != null }); });
  g.font = F(22, 700); g.fillStyle = '#111'; g.textAlign = 'center';
  list.forEach((t, i) => { const im = vmaxOf(t); g.fillText(noOf(t, i), map.X(t.T[im]), map.Y(t.V[im]) - 14); }); g.textAlign = 'left';
  // 表
  const cw = [80, 140, 140, 170], tx = W0 - 64 - cw.reduce((a, b) => a + b, 0), ty = 230, rh = 50; // 右の余白 64 に収める
  const head = ['回', 'h₁〔m〕', 'h₂〔m〕', 'v 最大〔m/s〕'];
  g.strokeStyle = '#222'; g.lineWidth = 1.5;
  let cx = tx; head.forEach((h, j) => { g.fillStyle = '#eee'; g.fillRect(cx, ty, cw[j], rh); g.strokeRect(cx, ty, cw[j], rh); g.fillStyle = '#111'; g.font = F(20, 700); g.textAlign = 'center'; g.fillText(h, cx + cw[j] / 2, ty + 33); cx += cw[j]; });
  list.forEach((t, i) => {
    const row = [noOf(t, i), fmtH(t.h1), fmtH(S.h2), t.V[vmaxOf(t)].toFixed(2) + (t.pick != null ? ' *' : '')]; let x = tx; const y = ty + rh * (i + 1);
    row.forEach((v, j) => { g.strokeRect(x, y, cw[j], rh); g.fillStyle = '#111'; g.font = F(22); g.fillText(String(v), x + cw[j] / 2, y + 33); x += cw[j]; });
  });
  g.textAlign = 'left';
  if (list.some(t => t.pick != null)) { g.font = F(17); g.fillStyle = '#333'; g.fillText('* は v–t の点を選んで読んだ値', tx, ty + rh * (list.length + 1) + 30); }
  const feat = features2(), payload = await qrPayload(feat, QR_FIELDS_2), q = QR.encode([...new TextEncoder().encode(payload)], 'M');
  QR.draw(g, q, W0 - 34 - 262, 838, 262);
  return { url: cv.toDataURL('image/png'), payload, feat, version: q.version };
}
// No.1・3 の画像の上の行に、載せたおもりと高さを足す。高さも入れると 1 行に収まらないので、サンプリング（QR に入っている）と入れ替える
function metaCond(meta, tr) {
  if (tr.load != null && tr.load !== '') meta.push(['載せたおもり', `${tr.load} g`]);
  if (tr.hh != null) { meta.splice(meta.findIndex(m => m[0] === 'サンプリング'), 1); meta.push(['高さ h', `${tr.hh} m`]); }
}
// No.3 の QR と画像：1 回分の v–t と、読んだ v
const QR_FIELDS_3 = ['p', 'c', 'n', 'g', 't', 'cart', 'r', 'tr', 'ntr', 'v', 'tv', 'vk', 'vt', 'N', 'h', 'ml', 'a', 'gp', 'cm', 'hh', 'dx', 'all'];
function features3(tr, idx) {
  const im = vmaxOf(tr), d = new Date(tr.at), p2 = n => String(n).padStart(2, '0');
  const vt = []; const tEnd = tr.T[tr.T.length - 1]; for (let k = 0; k <= 15; k++) { const tv = tEnd * k / 15; let j = 0; while (j < tr.T.length - 1 && tr.T[j] < tv) j++; vt.push(Math.round(tr.V[j] * 100)); }
  return { p: 3, c: S.cls, n: S.no, g: S.grp, t: `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`,
    cart: S.cart.replace('-', ''), r: tr.rate, tr: noOf(tr, idx), ntr: (S.trials[3] || []).length, v: +tr.V[im].toFixed(3), tv: +tr.T[im].toFixed(2), vk: tr.pick != null ? 'p' : 'm',
    vt, N: tr.T.length, h: sha256hex(tr.T.map((t, i) => `${t},${tr.V[i]}`).join(';')).slice(0, 16),
    ml: tr.load == null ? '' : tr.load, a: +vtArea(tr).toFixed(3), gp: tr.gap || 0, cm: tr.cm || '', hh: tr.hh == null ? '' : tr.hh, dx: f3(pulledX(tr)), all: allRuns() };
}
async function makeImage3() {
  const tr = trial(), idx = cur, im = vmaxOf(tr);
  const W0 = 1600, H0 = 1131, cv = document.createElement('canvas'); cv.width = W0; cv.height = H0;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W0, H0);
  const F = (sz, wt = 400) => `${wt} ${sz}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  g.fillStyle = '#555'; g.font = F(19); g.fillText('物理基礎　エネルギー　No.3', 64, 72);
  g.fillStyle = '#111'; g.font = F(38, 700); g.fillText('系と力学的エネルギー　測定結果', 64, 116); simStamp(g, W0);
  g.fillRect(64, 128, W0 - 128, 2.5);
  const d = new Date(tr.at), p2 = n => String(n).padStart(2, '0');
  const meta = [['クラス', S.cls || '—'], ['番号', S.no || '—'], ['班', S.grp || '—'], ['日時', `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`], ['カート', S.cart], ['測定', `${noOf(tr, idx)} 回目`], ['サンプリング', `${tr.rate} Hz`]];
  metaCond(meta, tr);
  let mx = 64; for (const [k, v] of meta) { g.font = F(21); g.fillStyle = '#333'; g.fillText(k, mx, 170); mx += g.measureText(k).width + 6; g.font = F(24, 700); g.fillStyle = '#111'; g.fillText(v, mx, 170); mx += g.measureText(v).width + 30; }
  if (broken(tr)) { g.font = F(21, 700); g.fillText('※ カートからのデータが途中で抜けている', 260, 214); }
  g.font = F(21, 700); g.fillText('v–t グラフ', 64, 214);
  drawChart(g, { x: 40, y: 222, w: 1000, h: 860 }, tr.T, tr.V, { ...PRINT, ...BASE2, scale: 1.55, color: '#111', lw: 3, mark: im, markLabel: `${tr.pick != null ? '' : '最大 '}${tr.V[im].toFixed(2)} m/s` });
  // 表（1 行）
  const lab = tr.pick != null ? `v（t ＝ ${tr.T[im].toFixed(2)} s）` : 'v 最大（v–t）', cw = 420, tx = W0 - 64 - cw, ty = 230;
  g.strokeStyle = '#222'; g.lineWidth = 1.5; g.fillStyle = '#eee'; g.fillRect(tx, ty, cw, 50); g.strokeRect(tx, ty, cw, 50); g.strokeRect(tx, ty + 50, cw, 56);
  g.fillStyle = '#111'; g.textAlign = 'center'; g.font = F(21, 700); g.fillText(lab, tx + cw / 2, ty + 33); g.font = F(28); g.fillText(`${tr.V[im].toFixed(2)} m/s`, tx + cw / 2, ty + 90); g.textAlign = 'left';
  const feat = features3(tr, idx), payload = await qrPayload(feat, QR_FIELDS_3), q = QR.encode([...new TextEncoder().encode(payload)], 'M');
  QR.draw(g, q, W0 - 34 - 262, 838, 262);
  return { url: cv.toDataURL('image/png'), payload, feat, version: q.version };
}
// No.4 の画像に入れる回：生徒は、No.1・3 と同じく選んでいる回だけ（1 回目と 2 回目で 2 枚）。教師モードは直近の 10 回（選んでいる回は必ず入れる）
const imgRuns4 = () => { if (!TEACH) return [trial()]; const r = recentRuns(); return r.includes(trial()) ? r : [trial(), ...r.slice(1)]; };
const no4 = t => noOf(t, S.trials[4].indexOf(t));
// No.4 の QR：先頭の p＝4 で形式を区別。ru＝画像に入れた回の要点（runLine）を ; でつなぐ。nr＝アプリに残っている回の数
const QR_FIELDS_4 = ['p', 'c', 'n', 'g', 't', 'cart', 'r', 'nr', 'ru', 'h'];
function features4() {
  const list = imgRuns4(), last = list[list.length - 1], d = new Date(last.at), p2 = n => String(n).padStart(2, '0');
  const ru = list.map(t => runLine(t, no4(t))).join(';');
  const raw = list.map(t => t.T.map((x, i) => `${x},${t.X[i]},${t.F[i]},${t.V[i]}`).join(';')).join('/');
  return { p: 4, c: S.cls, n: S.no, g: S.grp, t: `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`,
    cart: S.cart.replace('-', ''), r: last.rate, nr: S.trials[4].length, ru, h: sha256hex(raw).slice(0, 16) };
}
// No.4 の画像：F–x と v–t、下に「回・範囲・面積・v 最大・h・L」の表。
// 教師モードで複数の回があるときは重ねて描く（選んでいる回は太線、ほかは灰色）
async function makeImage4() {
  const list = imgRuns4(), sel = trial(), ci = list.indexOf(sel), one = list.length === 1;
  const W0 = 1600, H0 = 1131, cv = document.createElement('canvas'); cv.width = W0; cv.height = H0;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W0, H0);
  const F = (sz, wt = 400) => `${wt} ${sz}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  g.fillStyle = '#555'; g.font = F(19); g.fillText('物理基礎　エネルギー　No.4', 64, 72);
  g.fillStyle = '#111'; g.font = F(38, 700); g.fillText(`${PRINTS[3].title}　測定結果`, 64, 116); simStamp(g, W0);
  g.fillRect(64, 128, W0 - 128, 2.5);
  const d = new Date(list[list.length - 1].at), p2 = n => String(n).padStart(2, '0');
  const meta = [['クラス', S.cls || '—'], ['番号', S.no || '—'], ['班', S.grp || '—'], ['日時', `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`], ['カート', S.cart], ...(one ? [['測定', `${no4(sel)} 回目`]] : []), ['サンプリング', `${list[0].rate} Hz`]];
  let mx = 64; for (const [k, v] of meta) { g.font = F(21); g.fillStyle = '#333'; g.fillText(k, mx, 170); mx += g.measureText(k).width + 6; g.font = F(24, 700); g.fillStyle = '#111'; g.fillText(v, mx, 170); mx += g.measureText(v).width + 30; }
  g.font = F(21, 700); g.fillText(one ? 'F–x グラフ' : `F–x グラフ（全回を重ねて表示。太線は ${no4(sel)} 回目）`, 64, 214); g.fillText(one ? 'v–t グラフ' : 'v–t グラフ（数字は回）', 816, 214);
  // 軸は全回が入る大きさにそろえる
  const all = k => list.flatMap(t => t[k]);
  const afx = axes(BASE.fx, all('X'), list.flatMap(forceForAxis)), avt = axes(BASE.vt, all('T'), all('V'));
  const bFX = { x: 40, y: 222, w: 740, h: 500 }, bVT = { x: 792, y: 222, w: 740, h: 500 };
  const gray = { color: '#a8a8a8', lw: 1.6, ink: '#a8a8a8', band: 'rgba(0,0,0,0)' };
  let mF = null, mV = null;
  list.forEach((t, i) => {
    if (i === ci) return;
    mF = drawChart(g, bFX, t.X, t.F, { ...PRINT, ...afx, scale: 1.4, ...gray, noGrid: mF != null, sel: spanOk(t) ? t.sel : null, endOnly: true });
    mV = drawChart(g, bVT, t.T, t.V, { ...PRINT, ...avt, scale: 1.4, ...gray, noGrid: mV != null });
  });
  const vcs = vChoice(sel);
  mF = drawChart(g, bFX, sel.X, sel.F, { ...PRINT, ...afx, scale: 1.4, color: '#111', lw: 3, noGrid: mF != null, sel: spanOk(sel) ? sel.sel : null, endOnly: true, endSolid: true, band: 'rgba(0,0,0,.035)', selFill: 'rgba(0,0,0,.20)' });
  mV = drawChart(g, bVT, sel.T, sel.V, { ...PRINT, ...avt, scale: 1.4, color: '#111', lw: 3, noGrid: mV != null, sel: spanOk(sel) ? sel.sel : null, endOnly: true, band: 'rgba(0,0,0,.05)', mark: vcs ? vcs.i : null, markLabel: vcs ? `${vcs.how === 'max' ? '最大 ' : ''}${sel.V[vcs.i].toFixed(2)} m/s` : '' });
  // 回の番号：F–x は終わりの線の上（同じ位置の回は「1・3」とまとめる）、v–t は読んだ v の点の上
  g.font = F(20, 700); g.fillStyle = '#111'; g.textAlign = 'center';
  const ends = [];
  list.forEach((t, i) => {
    if (one || !spanOk(t)) return; const x = mF.X(t.X[t.sel[1]]), near = ends.find(e => Math.abs(e.x - x) < 30);
    if (near) near.n.push(no4(t)); else ends.push({ x, n: [no4(t)] });
  });
  ends.forEach(e => g.fillText(e.n.join('・'), e.x, mF.T - 6));
  // v–t の番号も、近くに重なる回は「1・2」とまとめる（選んでいる回は「最大 …」の印があるので付けない）
  const tops = [];
  list.forEach((t, i) => {
    if (i === ci) return; const vc = vChoice(t); if (!vc) return;
    const x = mV.X(t.T[vc.i]), y = mV.Y(t.V[vc.i]) - 12, near = tops.find(q => Math.abs(q.x - x) < 30 && Math.abs(q.y - y) < 22);
    if (near) near.n.push(no4(t)); else tops.push({ x, y, n: [no4(t)] });
  });
  tops.forEach(q => g.fillText(q.n.join('・'), q.x, q.y));
  g.textAlign = 'left';
  // 表（画面の読み取り欄と同じ言葉）
  const head = ['回', '範囲〔m〕', '面積（F–x）〔N·m〕', 'v 最大（v–t）〔m/s〕', 'h〔m〕', 'L〔m〕', 'おもり〔g〕'], cw = [70, 210, 220, 240, 110, 110, 130];
  const tx = 64, ty = 748, rh = Math.min(46, Math.floor((H0 - 84 - ty) / (list.length + 1))); // 下に注記 2 行分を残す
  g.strokeStyle = '#222'; g.lineWidth = 1.5;
  let cx = tx; head.forEach((h, j) => { g.fillStyle = '#eee'; g.fillRect(cx, ty, cw[j], rh); g.strokeRect(cx, ty, cw[j], rh); g.fillStyle = '#111'; g.font = F(19, 700); g.textAlign = 'center'; g.fillText(h, cx + cw[j] / 2, ty + rh / 2 + 7); cx += cw[j]; });
  list.forEach((t, i) => {
    const ok = spanOk(t), vc = vChoice(t), y = ty + rh * (i + 1);
    const row = [no4(t), ok ? `${f2z(t.X[t.sel[0]])} 〜 ${t.X[t.sel[1]].toFixed(2)}` : '—', ok ? areaOf(t).toFixed(3) : '—',
      vc ? t.V[vc.i].toFixed(2) + (vc.how === 'pick' ? ' *' : '') : '—', t.hh != null ? t.hh : '—', t.s != null ? t.s : '—', t.load != null && t.load !== '' ? t.load : '—'];
    let x = tx;
    row.forEach((v, j) => { if (i === ci && !one) { g.fillStyle = '#f2f2f2'; g.fillRect(x, y, cw[j], rh); } g.strokeRect(x, y, cw[j], rh); g.fillStyle = '#111'; g.font = F(21, i === ci ? 700 : 400); g.fillText(String(v), x + cw[j] / 2, y + rh / 2 + 7); x += cw[j]; });
  });
  g.textAlign = 'left';
  const notes = ['h はおもりの高さ、L は放した位置から止まった位置までの距離'], bad = list.map(t => broken(t) ? no4(t) : 0).filter(Boolean);
  if (bad.length) notes.unshift(`${bad.join('・')} 回目は、カートからのデータが途中で抜けている`);
  if (list.some(t => t.pick != null)) notes.push('* は v–t の点を選んで読んだ値');
  g.font = F(17); g.fillStyle = '#333'; notes.forEach((s, k) => g.fillText(s, tx, ty + rh * (list.length + 1) + 26 + k * 24));
  const feat = features4(), payload = await qrPayload(feat, QR_FIELDS_4), q = QR.encode([...new TextEncoder().encode(payload)], 'M');
  QR.draw(g, q, W0 - 34 - 262, 838, 262);
  return { url: cv.toDataURL('image/png'), payload, feat, version: q.version };
}
async function makeImage() {
  if (printNo === 2) return makeImage2();
  if (printNo === 3) return makeImage3();
  if (printNo === 4) return makeImage4();
  if (printNo === 5) return H5.makeImage();
  const tr = trial(); const idx = cur;
  const W0 = 1600, H0 = 1131, cv = document.createElement('canvas'); cv.width = W0; cv.height = H0;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W0, H0);
  const F = (sz, wt = 400) => `${wt} ${sz}px "BIZ UDPGothic","Hiragino Sans",sans-serif`;
  const p = PRINTS[printNo - 1];
  g.fillStyle = '#555'; g.font = F(19); g.fillText(`物理基礎　エネルギー　No.${printNo}`, 64, 72);
  g.fillStyle = '#111'; g.font = F(38, 700); g.fillText(`${p.title}　測定結果`, 64, 116); simStamp(g, W0);
  g.fillRect(64, 128, W0 - 128, 2.5);
  const d = new Date(tr.at), p2 = n => String(n).padStart(2, '0');
  const meta = [['クラス', S.cls || '—'], ['番号', S.no || '—'], ['班', S.grp || '—'], ['日時', `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`], ['カート', S.cart], ['測定', `${noOf(tr, idx)} 回目`], ['サンプリング', `${tr.rate} Hz`]];
  metaCond(meta, tr);
  let mx = 64; for (const [k, v] of meta) { g.font = F(21); g.fillStyle = '#333'; g.fillText(k, mx, 170); mx += g.measureText(k).width + 6; g.font = F(24, 700); g.fillStyle = '#111'; g.fillText(v, mx, 170); mx += g.measureText(v).width + 30; }
  g.font = F(21, 700); g.fillText('F–x グラフ', 64, 214); g.fillText('v–t グラフ' + (broken(tr) ? '　※ データが途中で抜けている' : ''), 816, 214);
  const afx = axes(BASE.fx, tr.X, forceForAxis(tr)), avt = axes(BASE.vt, tr.T, tr.V), vc = vChoice(tr);
  // 画面と同じ形：始めは 0 に固定。F–x は終わりを実線 1 本、v–t は範囲の時間の終わりを点線 1 本
  drawChart(g, { x: 40, y: 222, w: 740, h: 640 }, tr.X, tr.F, { ...PRINT, ...afx, scale: 1.55, color: '#111', lw: 3, sel: tr.sel, endOnly: true, endSolid: true, band: 'rgba(0,0,0,.035)', selFill: 'rgba(0,0,0,.20)' });
  drawChart(g, { x: 792, y: 222, w: 740, h: 640 }, tr.T, tr.V, { ...PRINT, ...avt, scale: 1.55, color: '#111', lw: 3, sel: tr.sel, endOnly: true, band: 'rgba(0,0,0,.05)', mark: vc.i, markLabel: `${vc.how === 'max' ? '最大 ' : ''}${tr.V[vc.i].toFixed(2)} m/s` });
  // 表
  const cols = [['範囲', `x ＝ ${f2z(tr.X[tr.sel[0]])} 〜 ${tr.X[tr.sel[1]].toFixed(2)} m`], ['面積（F–x）', `${areaOf(tr).toFixed(3)} N·m`], [vc.how === 'max' ? 'v 最大（v–t）' : `v（v–t の t ＝ ${tr.T[vc.i].toFixed(2)} s）`, `${tr.V[vc.i].toFixed(2)} m/s`]]; // 画面の読み取り欄と同じ言葉
  // 表を描く（見出しの行と値の行）
  const table = (rows, ty, cw) => {
    let cx = 64; g.strokeStyle = '#222'; g.lineWidth = 1.5;
    rows.forEach(([h, v], i) => {
      g.fillStyle = '#eee'; g.fillRect(cx, ty, cw[i], 40); g.strokeRect(cx, ty, cw[i], 40); g.strokeRect(cx, ty + 40, cw[i], 40);
      g.fillStyle = '#111'; g.textAlign = 'center'; g.font = F(19, 700); g.fillText(h, cx + cw[i] / 2, ty + 27); g.font = F(22); g.fillText(v, cx + cw[i] / 2, ty + 69); cx += cw[i];
    });
    g.textAlign = 'left';
  };
  table(cols, 905, [460, 360, 420]);
  // QR
  const feat = features(tr, idx), payload = await qrPayload(feat, QR_FIELDS), q = QR.encode([...new TextEncoder().encode(payload)], 'M');
  QR.draw(g, q, W0 - 34 - 262, 838, 262);
  return { url: cv.toDataURL('image/png'), payload, feat, version: q.version };
}
let lastImg = null;
// v–t に触れて最大以外の点を選んだままのとき：保存する前に聞く（選んでいる回。No.2 は画像に全部の回が入るので全部の回）
function pickedRuns() {
  if (printNo === 5) return [];
  const list = S.trials[printNo] || [], maxV = t => { const u = { ...t, pick: null }; if (vOnly()) return t.V[vmaxOf(u)]; const c = vChoice(u); return c ? t.V[c.i] : null; };
  return list.map((t, i) => ({ t, i, no: noOf(t, i), max: maxV(t) }))
    .filter(r => (r.i === cur || printNo === 2) && r.t.pick != null && r.max != null && r.t.V[r.t.pick].toFixed(2) !== r.max.toFixed(2));
}
$('btnSave').onclick = () => {
  if ([1, 3, 4].includes(printNo) && !window.LAB) { const t = trial(); if ((t.load == null || t.load === '') && S.load !== '') { t.load = S.load; save(); } }
  askBeforeSave(showImage);   // 未入力の欄と、最大ではない速さを 1 つずつ確認してから書き出す（ask.js）
};
const showImage = async () => {
  lastImg = await makeImage();
  $('imgOut').src = lastImg.url; $('qrText').hidden = true; $('ovImage').classList.add('show');
};
$('btnCloseImg').onclick = () => $('ovImage').classList.remove('show');
$('btnQR').onclick = () => {
  const el = $('qrText'); el.hidden = !el.hidden;
  el.textContent = `QR の文字列（型番 ${lastImg.version}、${lastImg.payload.length} 文字）：\n${lastImg.payload}\n\n採点スクリプトで戻した中身（LLM に渡すもの）：\n${JSON.stringify(lastImg.feat, null, 1)}`;
};
$('btnDownload').onclick = async () => {
  const name = `No${printNo}_${S.cls || 'X'}${S.no || ''}_${cur + 1}.png`;
  const blob = await (await fetch(lastImg.url)).blob(), file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { return; } }
  else { const a = document.createElement('a'); a.href = lastImg.url; a.download = name; a.click(); }
  $('ovImage').classList.remove('show');
  // 半オンライン実験は接続を扱わないので切らない（切ると、実験台のカートですぐつながり直し、キャリブレーションだけが消える）
  if (window.LAB) return popup('保存しました', '写真アプリに保存しました。', null, { skip: 'saved' });
  // 接続は自動では切らない（測り直したい人がいる）。次の人に渡すときだけ切ってもらう
  const t5 = printNo === 5; if (t5 ? !H5.on : !connected) return popup('保存しました', '画像を保存しました。', null, { skip: 'saved' });
  const dev = t5 ? '温度センサー' : 'スマートカート';
  popup(`${dev}を切断しますか`, `画像を保存しました。\n実験を終えて次の人に交換するときは、${dev}を切断する必要があります。`, () => {},
    { ok: 'このまま続ける', alt: ['切断する', () => t5 ? H5.disconnect() : disconnect('切断しました')] });
};

/* ---------------- 小さな知らせ（元に戻す付き） ---------------- */
let toastTimer = null;
function toast(msg, act, fn) {
  const t = $('toast'); t.innerHTML = esc(msg) + (act ? ` <button>${act}</button>` : '');
  if (act) t.querySelector('button').onclick = () => { fn(); t.classList.remove('show'); };
  t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), act ? 6000 : 3200);
}

/* ---------------- はじめ ---------------- */
buildToc(); document.body.dataset.v = 'home'; refreshConnect(); setDemoBanner();
if (window.CART) {
  const no = +new URLSearchParams(location.search).get('no');
  if (PRINTS.some(p => p.no === no && p.ready)) setDirect(no);
  $('btnList').onclick = () => setDirect(0);
}
/* ---------------- 教師モード（?teacher） ----------------
 * はじめの画面で、クラス・出席番号・班をすべて 99 にすると入る。上の帯に出し、「生徒用に戻る」で抜ける。
 * 半オンライン実験（lab.html）は、先生用のリンクが別にあるので対象にしない（CART が無い） */
if (window.CART) {
  const go = on => { const u = new URL(location.href); if (on) u.searchParams.set('teacher', '1'); else { u.searchParams.delete('teacher'); u.searchParams.delete('mode'); } location.href = u.href; };
  if (TEACH) {
    const bar = document.createElement('div'); bar.id = 'teachBar';
    bar.innerHTML = '教師モード（QR に、消していない回のうち直近の 10 回が入ります）　<button class="linkbtn" id="btnStudent">生徒用に戻る</button>';
    $('banner').after(bar); $('btnStudent').onclick = () => { if (!recording) go(false); };
  } else WHO.forEach(([id]) => $(id).addEventListener('input', () => {
    if (!WHO.every(([, , key]) => S[key] === '99')) return;
    WHO.forEach(([i, , key]) => { S[key] = ''; $(i).value = ''; }); save(); go(true);   // 99 は生徒用の記録に残さない
  }));
}
$('btnReset').onclick = () => { S.trials = {}; S.seen = {}; save(); cur = -1; renderTrials(); updateTool(); redraw(); toast('初めの状態に戻しました'); };
/* ---------------- 設定（右上の歯車） ---------------- */
$('btnSet').onclick = () => { $('optMoveStart').checked = S.opt.moveStart; $('ovSet').classList.add('show'); };
$('optMoveStart').onchange = e => { S.opt.moveStart = e.target.checked; save(); redraw(); };
$('setOk').onclick = () => $('ovSet').classList.remove('show');
$('btnDelAll').onclick = () => {
  const n = (S.trials[tk()] || []).length; $('ovSet').classList.remove('show');
  if (!n) return toast('この画面に測定データはありません。');
  popup('測定データの削除', `この画面の測定データ（${n} 回分）をすべて削除します。\n削除したデータは元に戻せません。`, () => {
    S.trials[tk()] = []; cur = -1; save(); renderTrials(); updateTool(); redraw();
  }, { ok: 'すべて削除する', alt: ['キャンセル', () => {}], danger: true });
};
/* No.2：v–t を押すと、その時刻にいちばん近い点の速さを読む（「最大に戻す」で戻る） */
let map2 = null;
$('cvV2').addEventListener('pointerup', e => {
  const tr = trial(); if (!tr || recording || !tr.T.length || !map2) return;
  const r = $('cvV2').getBoundingClientRect(), tv = map2.ix(e.clientX - r.left);
  if (tv < tr.T[0] - 0.05 || tv > tr.T[tr.T.length - 1] + 0.05) return;
  let best = 0; for (let i = 1; i < tr.T.length; i++) if (Math.abs(tr.T[i] - tv) < Math.abs(tr.T[best] - tv)) best = i;
  tr.pick = best; save(); redraw2();
});
$('r2Unpick').onclick = () => { const tr = trial(); if (tr) { tr.pick = null; save(); redraw2(); } };
for (const id of ['inHh', 'inHh3']) if ($(id)) $(id).addEventListener('input', e => { const v = normNum(e.target.value); e.target.value = v; const t = trial(); if (t) { t.hh = v === '' ? null : v; save(); } });
/* No.4：放した位置から止まった位置までの距離 L（レールの目盛りで測った値、m）を回ごとに入力 */
for (const id of ['inLoad', 'inLoad3']) if ($(id)) $(id).addEventListener('input', e => { const v = normG(e.target.value); e.target.value = v; S.load = v; $('inLoad0').value = v; const t = trial(); if (t) t.load = v; save(); });
$('inS').addEventListener('input', e => { const v = normNum(e.target.value); e.target.value = v; const t = trial(); if (t) { t.s = v === '' ? null : v; save(); } });
