'use strict';
/* PASCO 無線温度センサー（PS-3201）との通信（Web Bluetooth）。予備実験のページ yobi.html が読む。
 * 形は PASCO の pasco_python（datasheets の Interface 1025 "Temperature"、Sensor 2020）による。
 *   名前      "Temperature 123-456>…"
 *   読み方    サービス 1 の特性 2 に [0x05, 2]（1 回読む）→ 返事は 0xC0 0x00 0x05 と 2 バイト（下位が先）
 *   換算      T〔℃〕＝ 0.00268127 × raw − 46.85（UncalTemperature。UserCal は 0,0,100,100 で、そのまま）
 * 温度はゆっくり変わるので、連続送信は使わず 2 Hz で 1 回ずつ読む。
 *
 * window.TEMP
 *   supported / connected / T（いまの温度）/ lastAt
 *   connect(no)   no は 123-456（空なら "Temperature" で始まる機器を全部出す）
 *   disconnect()
 *   onSample      (T, 時刻 ms) を受け取る関数
 *   onLost        切れたときに呼ぶ関数
 */
(() => {
  const U = (s, c) => `4a5c000${s}-000${c}-0000-0000-5c1e741f1c00`;
  const toC = raw => 0.00268127 * raw - 46.85;
  let device = null, chars = {}, timer = null, waiting = null, opChain = Promise.resolve();
  const gattOp = fn => { const p = opChain.then(fn, fn); opChain = p.catch(() => {}); return p; };

  const C = window.TEMP = {
    supported: 'bluetooth' in navigator, connected: false, T: null, lastAt: 0, onSample: null, onLost: null, name: '',
    async connect(no) {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: no ? `Temperature ${no}` : 'Temperature' }],
        optionalServices: [0, 1].map(s => U(s, 0)),
      });
      device.addEventListener('gattserverdisconnected', lost);
      const server = await device.gatt.connect();
      chars = {};
      for (const s of [0, 1]) {
        const svc = await server.getPrimaryService(U(s, 0));
        chars[s] = {};
        for (const k of await svc.getCharacteristics()) {
          const c = parseInt(k.uuid.slice(9, 13), 16);
          chars[s][c] = k;
          if (k.properties.notify || k.properties.indicate) { k.addEventListener('characteristicvaluechanged', e => onData(e.target.value)); await k.startNotifications(); }
        }
      }
      C.connected = true; C.name = device.name; C.lastAt = performance.now();
      timer = setInterval(readOne, 500);
      return device.name;
    },
    async disconnect() {
      clearInterval(timer); timer = null; C.connected = false;
      try { device && device.gatt.connected && device.gatt.disconnect(); } catch (e) {}
    },
  };
  function lost() { const was = C.connected; C.connected = false; clearInterval(timer); timer = null; if (was && C.onLost) C.onLost(); }
  function readOne() {
    if (waiting && performance.now() - waiting < 1500) return;      // 前の返事を待っている（1.5 秒で見切る）
    const k = chars[1] && chars[1][2]; if (!k) return;
    waiting = performance.now();
    const d = new Uint8Array([0x05, 2]);
    gattOp(() => k.properties.write ? k.writeValueWithResponse(d) : k.writeValueWithoutResponse(d)).catch(() => { waiting = null; });
  }
  function onData(dv) {
    const d = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
    if (d.length < 5 || d[0] !== 0xC0 || d[2] !== 0x05) return;
    waiting = null;
    const now = performance.now();
    C.T = toC(d[3] | (d[4] << 8)); C.lastAt = now;
    C.onSample && C.onSample(C.T, now);
  }
})();
