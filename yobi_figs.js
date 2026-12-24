'use strict';
/* 予備実験のページの装置図（2026-12-24 先生「入力項目がよくわからない。図を入れて」）。
 * FIGS[場面](V) が SVG の文字列を返す。V[キー] は画面に出す値（"40 cm" など）。
 * data-f="キー" の付いた部品は、入力欄と対応する（欄を選ぶと色が付く。図の値を押すと欄に移る。yobi.js の linkFig）。
 * 描き方はチェックリスト（yobi/figs の f1・f3）と同じ：レールは線、机は脚つき、シールは赤。長さの比は実際と違う模式図。 */
const FIGS = (() => {
  const INK = '#16191d', SUB = '#5e6670';
  const w = s => [...s].reduce((n, ch) => n + (/[\x20-\x7e₁₂]/.test(ch) ? 8.6 : 15.5), 0);
  // 値の札。押すと入力欄へ
  const pill = (k, x, y, t) => { const W = w(t) + 18; return `<g class="pill" data-f="${k}"><rect x="${x - W / 2}" y="${y - 14}" width="${W}" height="28" rx="6"/><text x="${x}" y="${y + 5.5}" text-anchor="middle">${t}</text></g>`; };
  const txt = (x, y, t, a = 'middle', c = SUB) => `<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-size="13">${t}</text>`;
  const dash = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${SUB}" stroke-width="1" stroke-dasharray="4 3"/>`;
  // 寸法：両はしに矢じりのある線
  const dim = (k, x1, y1, x2, y2) => {
    const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L, h = (x, y, s) => `M${x + s * ux * 8 - uy * 4},${y + s * uy * 8 + ux * 4}L${x},${y}L${x + s * ux * 8 + uy * 4},${y + s * uy * 8 - ux * 4}`;
    return `<path class="dim" data-f="${k}" d="M${x1},${y1}L${x2},${y2}${h(x1, y1, 1)}${h(x2, y2, -1)}"/>`;
  };
  const svg = (W, H, label, body) => `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${label}"><g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
  const wheel = (x, y) => `<circle cx="${x}" cy="${y}" r="6" fill="#fff" stroke="${INK}" stroke-width="2"/>`;

  // おもりで引く装置（No.1・3 と No.4）
  function pulley(V, fric) {
    const cart = `<g><rect x="62" y="82" width="86" height="24" fill="#f3f3f3" stroke="${INK}" stroke-width="2"/>${wheel(78, 108)}${wheel(132, 108)}<text x="105" y="99" text-anchor="middle" font-size="12" fill="${INK}">カート</text></g>`;
    const load = `<g class="part" data-f="m"><rect x="72" y="60" width="30" height="22"/><rect x="108" y="60" width="30" height="22"/></g>`;
    const tape = fric ? `<path d="M78,98V113" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="butt"/><path d="M78,99V112" fill="none" stroke="#f4bf4b" stroke-width="7.5" stroke-linecap="butt"/>` : '';
    return svg(520, 318, '装置の図',
      `<line x1="14" y1="302" x2="506" y2="302" stroke="${INK}" stroke-width="2"/>`
      + `<path d="M34,130V302M322,130V302" stroke="${INK}" stroke-width="3"/><rect x="14" y="121" width="330" height="9" fill="#eee" stroke="${INK}" stroke-width="2"/>`
      + `<rect x="30" y="114" width="312" height="7" fill="#d8d8d8" stroke="${INK}" stroke-width="1.5"/>`
      + cart + tape + load
      + `<circle cx="154" cy="94" r="3.5" fill="${INK}"/><path d="M148,94H356M366,104V178" fill="none" stroke="${INK}" stroke-width="1.6"/>`
      + `<path d="M342,117L356,104" stroke="${INK}" stroke-width="2"/><circle cx="356" cy="104" r="10" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="356" cy="104" r="2" fill="${INK}"/>`
      + `<g class="part" data-f="M"><rect x="352" y="178" width="28" height="34"/></g>`
      + `<rect x="332" y="293" width="68" height="9" rx="4" fill="#dde4ee" stroke="${INK}" stroke-width="1.5"/>` + txt(366, 316, 'クッション')
      + dash(380, 212, 428, 212) + dash(400, 293, 428, 293) + dim('h', 422, 213, 422, 292) + pill('h', 466, 253, `h ${V.h}`)
      + pill('m', 105, 32, `載せたおもり ${V.m}`) + pill('M', 443, 172, `つるす ${V.M}`)
      + (fric
        ? `<path class="dim" data-f="f" d="M68,109H28M36,105L28,109L36,113"/>` + `<path d="M50,111V160" stroke="${SUB}" stroke-width="1" stroke-dasharray="4 3"/>` + pill('f', 112, 176, `摩擦力の予想 ${V.f}`) + txt(112, 208, '後輪をテープで止める')
        : dash(154, 88, 154, 66) + dash(233, 88, 233, 66) + dim('h', 155, 70, 232, 70) + txt(238, 62, 'カートが引かれる距離も h', 'start')));
  }
  function slope(V) {
    const deg = 15.75, sn = Math.sin(deg * Math.PI / 180), cs = Math.cos(deg * Math.PI / 180), Y = x => 95 + (x - 40) * sn / cs, D = 226;
    const xa = 120, xb = 352, seal = x => [x + 21 * sn, Y(x) - 21 * cs], up = ([x, y], d) => [x + d * sn, y - d * cs];
    const cart = (x, ghost) => `<g transform="translate(${x},${Y(x)}) rotate(${deg})"><rect x="-34" y="-34" width="68" height="24" fill="${ghost ? '#fff' : '#f3f3f3'}" stroke="${INK}" stroke-width="2" ${ghost ? 'stroke-dasharray="5 4"' : ''}/>${wheel(-20, -7)}${wheel(20, -7)}</g>`;
    const [ax, ay] = seal(xa), [bx, by] = seal(xb), [ax2, ay2] = up([ax, ay], 40), [bx2, by2] = up([bx, by], 40), dot = (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="#d00000"/>`;
    const rx = 418, ry = Y(rx);
    return svg(540, 262, '斜面の図',
      // 本は、右上の角（x＝100）でレールの裏に触れる高さまで積む
      [[26, 74, 2, 0], [30, 66, 1, 0], [24, 72, 0, 0], [32, 68, 3, 0]].map(([x, W, c], i) => { const h = (D - (Y(100) + 8.4)) / 4; return `<rect x="${x}" y="${D - h * (i + 1)}" width="${W}" height="${h}" fill="${['#e4e4e4', '#d3d3d3', '#ececec', '#dcdcdc'][c]}" stroke="${INK}" stroke-width="1.6"/>`; }).join('')
      + `<path d="M40,95L${rx},${ry}l-2,8L38,103Z" fill="#d8d8d8" stroke="${INK}" stroke-width="1.6"/>`
      + `<g transform="translate(${rx - 14},${Y(rx - 14)}) rotate(${deg})"><rect x="0" y="-32" width="8" height="32" fill="#bbb" stroke="${INK}" stroke-width="1.8"/></g>`
      + `<rect x="10" y="${D}" width="470" height="9" fill="#eee" stroke="${INK}" stroke-width="2"/>` + txt(20, D + 27, '机', 'start')
      + cart(xa) + cart(xb, true)
      + dash(ax, ay, ax2, ay2) + dash(bx, by, bx2, by2) + dim('L', ax2, ay2, bx2, by2) + pill('L', (ax2 + bx2) / 2, (ay2 + by2) / 2, `下る距離 ${V.L}`)
      + dim('h1', ax, ay, ax, D - 1) + pill('h1', ax + 50, (ay + D) / 2 + 22, `h₁ ${V.h1}`)
      + dash(bx, by, 448, by) + dim('h2', 442, by, 442, D - 1) + pill('h2', 493, (by + D) / 2, `h₂ ${V.h2}`)
      + dot(ax, ay) + dot(bx, by)
      + txt(ax - 6, 34, '放す所') + txt(430, 112, '止まる直前', 'middle') + `<path d="M62,${ay - 16}L${ax - 7},${ay - 2}" stroke="#d00000" stroke-width="1"/>` + txt(58, ay - 14, 'シール', 'end', '#d00000'));
  }
  // No.5：差して測る → 抜いて落とす → すぐ差して測る（2026-12-25 先生の手順）
  function heat(V) {
    const grains = (x, y) => [[-13, 6], [-4, 12], [6, 11], [14, 5], [0, 3], [-9, -3], [9, -4]].map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="4.2"/>`).join('');
    const ball = (x, y, gh) => `<circle cx="${x}" cy="${y}" r="24" fill="#fff" stroke="${INK}" stroke-width="2" ${gh ? 'stroke-dasharray="5 4"' : ''}/><g class="part" data-f="c">${grains(x, y)}</g>`;
    const probe = (x, y) => `<path d="M${x},${y - 62}V${y + 4}" stroke="#7a3fb0" stroke-width="4"/><rect x="${x - 9}" y="${y - 98}" width="18" height="38" rx="4" fill="#e9dcf4" stroke="${INK}" stroke-width="1.8"/>`;
    const next = x => `<path d="M${x},120h22m-8,-7l8,7l-8,7" fill="none" stroke="${SUB}" stroke-width="2.4"/>`;
    const cap = (x, t) => `<text x="${x}" y="254" text-anchor="middle" font-size="14" font-weight="700" fill="${INK}">${t}</text>`;
    return svg(540, 262, 'ボールを落とす実験の図',
      ball(56, 146) + probe(56, 146) + txt(56, 40, '温度計') + cap(58, '① 差して測る') + next(94)
      + `<line x1="136" y1="232" x2="356" y2="232" stroke="${INK}" stroke-width="2.4"/>`
      + ball(268, 36) + ball(268, 207, true) + `<path d="M268,70V172M262,163L268,172L274,163" fill="none" stroke="${INK}" stroke-width="2"/>`
      + dash(226, 60, 246, 60) + dim('h', 232, 61, 232, 231) + pill('h', 178, 150, `高さ ${V.h}`) + pill('N', 318, 122, V.N) + cap(246, '② 抜いて落とす') + next(368)
      + ball(446, 146) + probe(446, 146) + cap(446, '③ すぐ差して測る')
      + `<path d="M446,170V192" stroke="${SUB}" stroke-width="1" stroke-dasharray="4 3"/>` + pill('c', 440, 206, `比熱 ${V.c}`));
  }
  return { pull: V => pulley(V, false), fric: V => pulley(V, true), slope, heat };
})();
