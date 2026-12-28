'use strict';
/* Smart Cart（PASCO ME-1240）との通信（Web Bluetooth）。測定ページ index.html だけが読む（半オンライン実験 lab.html は使わない）。
 * 通信の形は接続テスト（phys-ken.github.io/smartcart-web-test）と同じ。2026-12 に Win11 の Chrome と iPhone の Bluefy で、
 * 力と位置の連続送信が 50・100 Hz で抜けなく届くことを確かめた（iPhone は 500 Hz まで）。
 *   UUID      4a5c000{サービス}-000{特性}-0000-0000-5c1e741f1c00
 *   サービス  0 = 本体、1 = 力、3 = 位置（2 = 加速度、4 = ジャイロは使わない）
 *   特性      2 = 命令を書く、3 = 返事、4 = 連続データ、5 = 確認信号
 *   命令      0x01 周期設定(µs) / 0x06 連続送信開始(ms/チャンネル) / 0x07 停止
 * 台車は命令に返事を返さない（命令は効く）ので、返事は待たない。
 * 接続している間はずっと連続送信を続ける（接続の確認・キャリブレーション・測定が同じデータで動く）。
 * 確認信号：台車は、受け取ったという返事（確認信号）が来ないと、約 6 秒で送るのをやめるらしい（2026-12-28 の予備実験）。4 パケットごとに返す。
 *   形は 2 通りを用意する。0＝番号 1 バイト（PASCO の pasco_python と同じ）、1＝5 バイト（はじめに使っていた形。効いていなかったらしい）。
 *   途切れたら、もう一方の形に替える。両方で途切れたら、測っていない間は 2 秒ごとに送信を始め直して、止まる前に更新する（renew）。
 * データが途切れたら（力と位置を別々に見る）、まず確認信号を送り直し、それでも来なければ約 1 秒で開始の命令を送り直す。
 *   送り直すと、止まっていた間に動いた分は、次の位置データ 1 個にまとまって届く（距離は合うが、速さはわからない）。
 * パケットの番号（0〜31）がとんだら、その分のデータは抜けている。onLoss(ch, 個数) で知らせる。
 *
 * window.CART
 *   supported        Web Bluetooth が使えるか
 *   connect(no, hz)  "Smart Cart 123-456…" を選ぶ一覧を出してつなぐ（no は 123-456）。つながったら連続送信を始める
 *   disconnect()
 *   onSample         (ch, value) を受け取る関数を入れる。ch = 'F'（N、台車の向きのまま）/ 'x'（m、つないでからの合計）
 *   onLost           切れたときに呼ぶ関数
 *   onStart(auto)    連続送信の開始の命令を送るときに呼ぶ関数（auto＝途切れたための送り直し）
 *   onLoss(ch, n)    パケットが抜けたときに呼ぶ関数（n＝抜けたデータの数）
 *   restart()        連続送信を始め直す（測定の直前に呼ぶ）
 *   fresh()          力と位置の両方が今も届いているか
 *   stat             通信の調子（送り直しの回数・抜けたパケット・確認信号の失敗・いちばん長い途切れ ms・1 パケットのデータ数）
 *   F, x             いまの値
 *   avgF(ms)         直近 ms ミリ秒の力の平均（キャリブレーション用）
 *   lastAt           最後にデータが来た時刻（performance.now）
 */
(() => {
  const U = (s, c) => `4a5c000${s}-000${c}-0000-0000-5c1e741f1c00`;
  const POS_PER_COUNT = 0.09895 / 816;               // datasheet: RotaryPos Params="0.09895,816"
  const forceN = raw => {                            // datasheet: FactoryCal Params="32768,0,1000,100"
    const x1 = 32768, y1 = 0, x2 = 1000, y2 = 100;
    const b = (x1 * y2 - x2 * y1) / (x1 - x2), m = (y2 - b) / x2;
    return m * raw + b;
  };
  const le32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  const CH = { 1: { name: 'F', size: 2 }, 3: { name: 'x', size: 2 } };

  let device = null, chars = {}, hz = 50, ch = {}, watchdog = null, lastStart = 0, opChain = Promise.resolve();
  let settleX = 0;                                    // つないだ直後 0.5 秒の位置は足さない（それまでにたまっていた分が一度に届くことがある）
  const hist = [];                                    // [時刻, 力]（直近 2 秒）
  // 1 つの書き込みが返ってこなくても、後の確認信号がつまらないように、0.5 秒で見切る
  const limit = fn => () => Promise.race([Promise.resolve().then(fn), new Promise((_, ng) => setTimeout(() => ng(new Error('timeout')), 500))]);
  const gattOp = fn0 => { const fn = limit(fn0), p = opChain.then(fn, fn); opChain = p.catch(() => {}); return p; };
  function write(s, c, bytes, noResp = false) {
    const k = chars[s] && chars[s][c]; if (!k) return Promise.resolve();
    const d = new Uint8Array(bytes), p = k.properties;
    return gattOp(() => (noResp && p.writeWithoutResponse) || !p.write ? k.writeValueWithoutResponse(d) : k.writeValueWithResponse(d));
  }

  const C = window.CART = {
    supported: 'bluetooth' in navigator,
    onSample: null, onLost: null, onStart: null, onLoss: null, stat: null, F: 0, x: 0, lastAt: 0, connected: false,
    avgF(ms) {
      const t1 = performance.now() - ms; let s = 0, n = 0;
      for (const [t, f] of hist) if (t >= t1) { s += f; n++; }
      return n ? s / n : C.F;
    },
    async connect(no, rate) {
      hz = rate;
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: no ? `Smart Cart ${no}` : 'Smart Cart' }],   // 番号が空なら全部（予備実験のページ）
        optionalServices: [0, 1, 2, 3, 4].map(s => U(s, 0)),
      });
      device.addEventListener('gattserverdisconnected', lost);
      const server = await device.gatt.connect();
      chars = {};
      for (const s of [0, 1, 3]) {
        const svc = await server.getPrimaryService(U(s, 0));
        chars[s] = {};
        for (const k of await svc.getCharacteristics()) {
          const c = parseInt(k.uuid.slice(9, 13), 16);
          chars[s][c] = k;
          if (s && c === 4) { k.addEventListener('characteristicvaluechanged', e => onData(s, e.target.value)); await k.startNotifications(); }
        }
      }
      C.connected = true; C.x = 0; C.F = 0; C.lastAt = performance.now(); hist.length = 0; settleX = performance.now() + 500;
      C.stat = { re: 0, lost: 0, ackErr: 0, gap: 0, spp: 0, life: [0, 0], bad: [false, false], renew: false }; C.busy = false;
      await start(false);
      watchdog = setInterval(() => {
        if (!C.connected) return; const now = performance.now(), S = C.stat;
        const xRef = xOld; xOld = C.x;                 // 動き出しているときは始め直さない
        if (C.lastAt > lastStart) S.life[mode] = Math.max(S.life[mode], (C.lastAt - lastStart) / 1000);   // 続けて届いた時間のいちばん長いもの
        if (S.renew && !C.busy && now - lastStart > 2000 && Math.abs(C.x - xRef) < 0.0005) return void start(false);
        for (const s of [1, 3]) {
          const st = ch[s], q = now - Math.max(st.last, lastStart); if (q <= tooLong(st)) continue;
          if (q > 1000) {
            S.re++;
            if (C.lastAt - lastStart > 2000) { S.bad[mode] = true; if (!S.bad[1 - mode]) mode = 1 - mode; else S.renew = true; }   // 2 秒以上届いてから止まった＝確認信号が効いていない
            start(true); return;
          }
          if (st.seq != null && now - st.nudge > 250) { st.nudge = now; ack(s); }
        }
      }, 100);
      return device.name;
    },
    async disconnect() {
      clearInterval(watchdog); watchdog = null;
      if (C.connected) { C.connected = false; try { await write(0, 2, [0x07]); } catch (e) {} }   // 先に connected を消す（切れた知らせを出さない）
      try { device && device.gatt.connected && device.gatt.disconnect(); } catch (e) {}
    },
  };
  const tooLong = st => Math.max(450, 3 * st.every);      // これより長く来なければ途切れたとみなす（ふだんの間隔の 3 倍）
  let mode = 0, starting = false, xOld = 0;
  const ack = s => write(s, 5, mode ? [0, 0, 0, 0, ch[s].seq] : [ch[s].seq], true).catch(() => { C.stat && C.stat.ackErr++; });
  C.fresh = () => C.connected && [1, 3].every(s => ch[s] && ch[s].got > 0 && performance.now() - ch[s].last < tooLong(ch[s]));
  C.restart = () => start(false);
  function lost() {
    const was = C.connected; C.connected = false; clearInterval(watchdog); watchdog = null;
    if (was && C.onLost) C.onLost();
  }
  async function start(auto) {
    C.onStart && C.onStart(auto);
    lastStart = performance.now();                    // 送り直しの間をあける（lastAt はデータが届いた時刻のまま。測定画面の「届いていません」に使う）
    const old = ch, one = s => ({ buf: [], seq: null, since: 0, last: auto || !old[s] ? lastStart : old[s].last, got: auto || !old[s] ? 0 : old[s].got, nudge: 0, every: (old[s] && old[s].every) || 60 });
    ch = { 1: one(1), 3: one(3) }; starting = true;   // 命令が届くまでに来るのは前の送信の残り。番号がとんで見えるので、記録には使わない（位置の合計だけ進める）
    const us = Math.round(1e6 / hz), ms = Math.round(1000 / hz);
    try {
      for (const s of [1, 3]) await write(s, 2, [0x01, ...le32(us), 0, 0]);
      const p = [0x06]; for (let c = 0; c < 4; c++) { const v = c === 0 || c === 2 ? ms : 0; p.push(v & 255, (v >> 8) & 255); }
      await write(0, 2, p);
    } catch (e) { /* 次の見張りで送り直す */ }
    starting = false; for (const s of [1, 3]) { ch[s].seq = null; ch[s].buf = []; }
  }
  function onData(s, dv) {
    const d = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
    if (!d.length || d[0] >= 0x20 || !ch[s]) return;
    const st = ch[s], now = performance.now();
    if (starting) {
      if (s === 3 && now > settleX) for (let i = 1; i + 1 < d.length; i += 2) { const u = d[i] | (d[i + 1] << 8); C.x += (u >= 0x8000 ? u - 0x10000 : u) * POS_PER_COUNT; }
      st.last = C.lastAt = now; return;
    }
    if (st.seq === d[0]) return;                      // 同じパケットがもう一度届いた
    if (st.seq != null) {
      const miss = (d[0] - st.seq - 1) & 31, k = (d.length - 1) >> 1;
      if (miss && C.stat) { C.stat.lost += miss; C.onLoss && C.onLoss(s === 1 ? 'F' : 'x', miss * k); }
      if (now - st.last < 1000) st.every += 0.1 * (now - st.last - st.every);
    }
    if (C.stat) { if (st.got) C.stat.gap = Math.max(C.stat.gap, Math.round(now - st.last)); C.stat.spp = (d.length - 1) >> 1; }
    C.lastAt = st.last = now; st.got++; st.seq = d[0];
    for (let i = 1; i < d.length; i++) st.buf.push(d[i]);
    while (st.buf.length >= 2) {
      const [a, b] = st.buf.splice(0, 2), u = a | (b << 8);
      if (s === 1) {
        C.F = forceN(u); hist.push([now, C.F]);
        while (hist.length && hist[0][0] < now - 2000) hist.shift();
        C.onSample && C.onSample('F', C.F);
      } else {
        if (now > settleX) C.x += (u >= 0x8000 ? u - 0x10000 : u) * POS_PER_COUNT;
        C.onSample && C.onSample('x', C.x);
      }
    }
    if (++st.since >= 4) { st.since = 0; ack(s); }   // 確認信号
  }
})();
