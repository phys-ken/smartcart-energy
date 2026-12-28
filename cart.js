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
 * データが 1.5 秒来なければ、開始の命令を送り直す。
 *
 * window.CART
 *   supported        Web Bluetooth が使えるか
 *   connect(no, hz)  "Smart Cart 123-456…" を選ぶ一覧を出してつなぐ（no は 123-456）。つながったら連続送信を始める
 *   disconnect()
 *   onSample         (ch, value) を受け取る関数を入れる。ch = 'F'（N、台車の向きのまま）/ 'x'（m、つないでからの合計）
 *   onLost           切れたときに呼ぶ関数
 *   onStart          連続送信の開始の命令を（送り直しも含めて）送るときに呼ぶ関数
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
  const gattOp = fn => { const p = opChain.then(fn, fn); opChain = p.catch(() => {}); return p; };
  function write(s, c, bytes, noResp = false) {
    const k = chars[s] && chars[s][c]; if (!k) return Promise.resolve();
    const d = new Uint8Array(bytes), p = k.properties;
    return gattOp(() => (noResp && p.writeWithoutResponse) || !p.write ? k.writeValueWithoutResponse(d) : k.writeValueWithResponse(d));
  }

  const C = window.CART = {
    supported: 'bluetooth' in navigator,
    onSample: null, onLost: null, onStart: null, F: 0, x: 0, lastAt: 0, connected: false,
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
      await start();
      watchdog = setInterval(() => { if (C.connected && performance.now() - Math.max(C.lastAt, lastStart) > 1500) start(); }, 500);
      return device.name;
    },
    async disconnect() {
      clearInterval(watchdog); watchdog = null;
      if (C.connected) { C.connected = false; try { await write(0, 2, [0x07]); } catch (e) {} }   // 先に connected を消す（切れた知らせを出さない）
      try { device && device.gatt.connected && device.gatt.disconnect(); } catch (e) {}
    },
  };
  function lost() {
    const was = C.connected; C.connected = false; clearInterval(watchdog); watchdog = null;
    if (was && C.onLost) C.onLost();
  }
  async function start() {
    C.onStart && C.onStart();
    lastStart = performance.now();                    // 送り直しの間をあける（lastAt はデータが届いた時刻のまま。測定画面の「届いていません」に使う）
    ch = { 1: { buf: [], seq: null, since: 0 }, 3: { buf: [], seq: null, since: 0 } };
    const us = Math.round(1e6 / hz), ms = Math.round(1000 / hz);
    try {
      for (const s of [1, 3]) await write(s, 2, [0x01, ...le32(us), 0, 0]);
      const p = [0x06]; for (let c = 0; c < 4; c++) { const v = c === 0 || c === 2 ? ms : 0; p.push(v & 255, (v >> 8) & 255); }
      await write(0, 2, p);
    } catch (e) { /* 次の見張りで送り直す */ }
  }
  function onData(s, dv) {
    const d = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
    if (!d.length || d[0] >= 0x20 || !ch[s]) return;
    const st = ch[s], now = performance.now();
    C.lastAt = now; st.seq = d[0];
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
    if (++st.since >= 8) { st.since = 0; write(s, 5, [0, 0, 0, 0, st.seq], true).catch(() => {}); }   // 確認信号（8 パケットごと）
  }
})();
