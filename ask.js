'use strict';
/* 画像を書き出す前の確認。未入力の欄や、最大ではない速さを 1 つずつ、そこだけ明るくして示す。
 * その場で入力でき、「このまま書き出す」で残りを飛ばせる。app.js の「画像を保存」から askBeforeSave(書き出す関数) で呼ぶ。 */
const askBeforeSave = (() => {
  const box = document.createElement('div'); box.id = 'ask';
  box.innerHTML = `<div id="askHole"></div><div id="askCard" role="dialog" aria-modal="true" aria-labelledby="askTitle">
    <h3 id="askTitle"></h3><p id="askBody"></p>
    <label id="askField"><input id="askIn" autocomplete="off" aria-labelledby="askTitle"><span id="askUnit"></span></label><p id="askErr" role="alert"></p>
    <div class="pop-foot"><button class="btn" id="askBack">戻る</button><button class="btn" id="askSkip">このまま書き出す</button><button class="save" id="askNext"></button></div></div>`;
  document.body.appendChild(box);
  let list = [], k = 0, done = null, cur0 = -1;
  const LEN = 1.2;                                   // レールの長さ（m）。これより大きい値は cm で入れた疑い
  const blank = v => v == null || v === '', tooLong = v => !blank(v) && +v > LEN;
  const row = id => $(id) && $(id).closest('label');

  function items() {
    const out = [], runs = S.trials[printNo] || [], t = runs[cur];
    const len = (id, v, name, more = {}) => { if ($(id) && (blank(v) || tooLong(v))) out.push({ at: row(id), src: $(id), unit: 'm', mode: 'decimal', len: true, title: blank(v) ? `${name} が未入力です` : `${name} を確かめてください`, body: '単位は m です（30 cm なら 0.30）。', ...more }); };
    for (const [, w, key, name] of WHO) if (key !== 'grp' && !S[key]) out.push({ at: $('who'), src: $(w), mode: key === 'no' ? 'numeric' : 'text', title: `${name}が未入力です`, body: '' });
    if (printNo === 2) {
      len('inH2', S.h2, 'あとの高さ h₂');
      runs.forEach((r, i) => len('inH1', r.h1, `${noOf(r, i)} 回目の、はじめの高さ h₁`, { run: i }));
    } else if ([1, 3, 4].includes(printNo) && t) {
      const p3 = printNo === 3, ld = p3 ? 'inLoad3' : 'inLoad';
      if ($(ld) && blank(t.load)) out.push({ at: row(ld), src: $(ld), unit: 'g', mode: 'numeric', title: '載せたおもりの質量が未入力です', body: 'カートの質量は含めません。載せていないときは 0 と入力してください。' });
      len(p3 ? 'inHh3' : 'inHh', t.hh, 'おもりの高さ h');
      if (printNo === 4) len('inS', t.s, '止まるまでの距離 L', blank(t.s) ? { optional: true, body: '放した位置から止まった位置までの距離です。単位は m です（50 cm なら 0.50）。\n摩擦力を求める 1 回目の測定では、入力しなくてかまいません。' } : {});
    }
    for (const r of pickedRuns()) out.push({ at: vOnly() ? $('r2v').closest('.hrow') : $('rv').parentElement, run: r.i, title: '最大ではない速さが選ばれています',
      body: `${r.no} 回目：選ばれている速さ ${r.t.V[r.t.pick].toFixed(2)} m/s、最大の速さ ${r.max.toFixed(2)} m/s`, ok: '最大に戻す', act: () => { r.t.pick = null; save(); redraw(); } });
    return out.filter(i => coachVisible(i.at));
  }
  function select(i) { if (cur !== i) { cur = i; renderTrials(); updateTool(); redraw(); } }
  const empty = () => !$('askIn').value.trim();
  function label() { const it = list[k]; $('askNext').textContent = it.ok || (it.optional && empty() ? '入力しないで次へ' : '次へ'); }

  function place() {
    const it = list[k]; if (!it) return;
    const r = it.at.getBoundingClientRect(), p = 8, W = innerWidth, H = innerHeight, x = r.left - p, y = r.top - p, w = r.width + 2 * p, h = r.height + 2 * p, c = $('askCard');
    const hole = `x="${x}" y="${y}" width="${w}" height="${h}" rx="12"`;
    $('askHole').innerHTML = `<svg width="${W}" height="${H}"><mask id="askMask"><rect width="${W}" height="${H}" fill="#fff"/><rect ${hole} fill="#000"/></mask>
      <rect width="${W}" height="${H}" fill="rgba(22,25,29,.66)" mask="url(#askMask)"/><rect ${hole} class="ring"/><rect ${hole} class="ring wave"/></svg>`;
    const cw = Math.min(430, W - 24), ch = c.offsetHeight; c.style.width = cw + 'px';
    let left = Math.max(12, Math.min(W - cw - 12, r.left)), top = r.top - p - 14 - ch;
    if (top < 12) { top = r.bottom + p + 14; if (top + ch > H - 12) { top = 12; left = Math.max(12, r.left - p - 14 - cw); } }
    if (it.src && top + ch > H * 0.52 && r.top > H * 0.52) top = Math.max(12, H * 0.52 - ch);   // iPad のキーボードに隠れないように、画面の上半分に置く
    c.style.left = left + 'px'; c.style.top = top + 'px';
  }
  function show() {
    if (k >= list.length) return finish(true);
    const it = list[k], inp = $('askIn'); if (it.run != null) select(it.run);
    $('askTitle').textContent = it.title; $('askBody').textContent = it.body; $('askBody').hidden = !it.body; $('askErr').textContent = '';
    $('askField').hidden = !it.src; $('askUnit').textContent = it.unit || '';
    if (it.src) { inp.inputMode = it.mode; inp.value = it.src === $('wClass') || it.src === $('wNo') ? '' : it.src.value; }
    label(); box.classList.add('show'); it.at.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place(); (it.src ? inp : $('askNext')).focus({ preventScroll: true });
  }
  function finish(go) { box.classList.remove('show'); list = []; if (cur !== cur0) select(cur0); else redraw(); if (go) done(); }

  $('askIn').addEventListener('input', () => {        // 元の欄にも同じ値を入れる（そろえ方・保存は元の欄の処理にまかせる）
    const it = list[k]; it.src.value = $('askIn').value; it.src.dispatchEvent(new Event('input', { bubbles: true })); $('askIn').value = it.src.value;
    $('askErr').textContent = ''; label(); requestAnimationFrame(place);
  });
  $('askIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('askNext').click(); } });
  $('askNext').onclick = () => {
    const it = list[k];
    if (it.act) it.act();
    else if (empty() && !it.optional) { $('askErr').textContent = '入力するか、「このまま書き出す」を押してください。'; place(); return $('askIn').focus(); }
    else if (it.len && tooLong($('askIn').value)) { $('askErr').textContent = `値が大きすぎます。単位は m です（30 cm なら 0.30）。`; place(); return $('askIn').focus(); }
    k++; show();
  };
  $('askSkip').onclick = () => finish(true);
  $('askBack').onclick = () => finish(false);
  addEventListener('resize', () => box.classList.contains('show') && place());

  return go => { done = go; cur0 = cur; list = items(); k = 0; if (!list.length) return go(); show(); };
})();
