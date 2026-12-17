/* =========================================================
 * SECRET 4 - achievement-badge.js（Ver.2.2.0）
 * 実績バッジの描画（SVG を文字列で組み立てる）。画像・外部ライブラリは使わない。
 *   外枠：レアリティごとに色と形を変える（色だけで区別しない）
 *     NORMAL＝銀の円／RARE＝青の六角形＋星／SUPER RARE＝紫の八角形＋月桂樹／
 *     ULTRA RARE＝金の歯車形＋王冠／LEGEND＝ローズゴールドと虹色の二重の星形＋宝石
 *   中央：モチーフ（achievement-config.js の icon）／下のリボン：段階（mark）
 * S4.AchievementBadge.create(def, { locked, size, cls, glow }) → 要素
 *   glow：レアリティに応じて光らせる（獲得演出と、獲得済みの実績の詳細。見た目は detective-file.css）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 中心 (50,50) の多角形。r2 を指定すると r と交互（星形・歯車形） */
  function poly(n, r, r2, rot) {
    const pts = [];
    const total = r2 ? n * 2 : n;
    for (let i = 0; i < total; i++) {
      const a = (rot || 0) * Math.PI / 180 - Math.PI / 2 + i * 2 * Math.PI / total;
      const q = r2 && i % 2 ? r2 : r;
      pts.push((50 + q * Math.cos(a)).toFixed(1) + ',' + (50 + q * Math.sin(a)).toFixed(1));
    }
    return pts.join(' ');
  }
  function star(x, y, r, fill) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const q = i % 2 ? r * 0.42 : r;
      pts.push((x + q * Math.cos(a)).toFixed(1) + ',' + (y + q * Math.sin(a)).toFixed(1));
    }
    return '<polygon points="' + pts.join(' ') + '" fill="' + (fill || '#ffe17a') + '" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>';
  }
  function text(s, x, y, size, fill, extra) {
    return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" text-anchor="middle" fill="' + (fill || '#fff') + '" ' + (extra || '') + '>' + s + '</text>';
  }
  const BLUE = '#7fb0ff';
  const RED = '#ff7a90';
  const GREEN = '#5fe0a4';
  const GOLD = '#ffd24d';
  const card = function (x, y, w, h, rot, inner) {
    return '<g transform="rotate(' + rot + ' ' + (x + w / 2) + ' ' + (y + h / 2) + ')"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="#fdfcf5" stroke="#1c2d63" stroke-width="1.5"/>' + (inner || '') + '</g>';
  };
  const crown = function (x, y, s, fill) {
    return '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M-16 11 -19 -8 -9 1 0 -13 9 1 19 -8 16 11z" fill="' + (fill || GOLD) + '" stroke="#7a5200" stroke-width="1.4" stroke-linejoin="round"/>';
  };
  const bolt = function (x, y, s) {
    return '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M4 -20 -12 4h10L-5 20 13 -5H2z" fill="' + GOLD + '" stroke="#7a5200" stroke-width="1.4" stroke-linejoin="round"/>';
  };
  const sword = function (rot) {
    return '<g transform="rotate(' + rot + ' 50 47)"><path d="M48 24h4l1 27h-6z" fill="#eef2ff" stroke="#4a5a8a" stroke-width="1"/><rect x="41" y="51" width="18" height="3.6" rx="1.8" fill="' + GOLD + '"/><rect x="48" y="54" width="4" height="10" rx="2" fill="#a8702a"/></g>';
  };

  /** モチーフ（「:」の後ろは引数） */
  const MOTIFS = {
    trophy: function () {
      return '<path d="M38 28h24v10c0 10-5 16-12 16s-12-6-12-16z" fill="' + GOLD + '" stroke="#7a5200" stroke-width="1.5"/><path d="M38 31h-8c0 9 3 13 10 14M62 31h8c0 9-3 13-10 14" fill="none" stroke="' + GOLD + '" stroke-width="3"/><path d="M47 54h6v6h7v5H40v-5h7z" fill="#d9a520" stroke="#7a5200" stroke-width="1"/>' + star(50, 39, 6, '#fff6d1');
    },
    duel: function () { return text('♠', 38, 55, 27, BLUE) + text('♥', 62, 55, 27, RED) + text('VS', 50, 35, 9, '#fff', 'font-weight="900"'); },
    triple: function () { return text('♠', 50, 43, 22, BLUE) + text('♥', 37, 62, 22, RED) + text('♦', 63, 62, 22, GOLD); },
    tag: function () {
      return text('♠♣', 50, 43, 20, BLUE) + '<path d="M30 48h40" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 2"/>' + text('♥♦', 50, 65, 20, RED);
    },
    magnifier: function () {
      return '<circle cx="46" cy="42" r="14" fill="rgba(160,210,255,.35)" stroke="#eef2ff" stroke-width="4"/><path d="m57 53 11 11" stroke="' + GOLD + '" stroke-width="6" stroke-linecap="round"/><path d="M38 38a9 9 0 0 1 8-6" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
    },
    bolt: function () { return bolt(50, 46, 1.1); },
    target: function () {
      return card(39, 30, 22, 32, 0, text('?', 50, 52, 17, '#1c2d63', 'font-weight="900"')) + '<circle cx="50" cy="46" r="15" fill="none" stroke="#ff5a6e" stroke-width="2.6"/><path d="M50 26v9M50 57v9M30 46h9M61 46h9" stroke="#ff5a6e" stroke-width="2.6" stroke-linecap="round"/>';
    },
    pair: function () {
      return card(33, 31, 21, 30, -10, text('♠', 43.5, 52, 16, '#1f5fd6')) + card(47, 31, 21, 30, 10, text('♥', 57.5, 52, 16, '#d61f45'));
    },
    shield: function () {
      return '<path d="M50 26 32 32v14c0 11 8 18 18 21 10-3 18-10 18-21V32z" fill="#3f7fd6" stroke="#eef2ff" stroke-width="2.6" stroke-linejoin="round"/><path d="m41 46 7 7 12-14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
    },
    cpu: function (lv) { return '<circle cx="50" cy="45" r="20" fill="' + S4.cpuCharacter(lv).themeColor + '" opacity=".55"/>' + text(S4.cpuCharacter(lv).icon, 50, 56, 30); },
    crown: function () { return crown(50, 46, 1.15) + '<circle cx="50" cy="51" r="3.4" fill="#ff5a6e"/>'; },
    miracle: function () {
      return '<path d="M50 24 55 40 72 46 55 52 50 68 45 52 28 46 45 40z" fill="#bff3ff" stroke="#2a8fd6" stroke-width="1.4"/>' + star(66, 31, 5, '#fff6d1') + star(34, 61, 4, '#fff6d1');
    },
    sword: function () { return sword(-38) + sword(38) + crown(50, 32, 0.55); },
    twincrown: function () { return crown(38, 42, 0.72) + crown(62, 42, 0.72, '#ffb3d1') + text('♠♣', 50, 66, 14, '#fff'); },
    lightcard: function () {
      return '<circle cx="50" cy="46" r="20" fill="rgba(255,241,184,.4)"/>' + '<path d="M50 20v7M50 65v7M26 46h7M67 46h7M33 29l5 5M67 29l-5 5M33 63l5-5M67 63l-5-5" stroke="#fff1b8" stroke-width="2.4" stroke-linecap="round"/>' + card(40, 31, 20, 29, 0, star(50, 46, 7, GOLD));
    },
    bond: function () { return text('🤝', 50, 57, 34); },
    double: function () { return card(31, 32, 18, 26, -12, text('♥', 40, 50, 13, '#d61f45')) + card(51, 32, 18, 26, 12, text('♦', 60, 50, 13, '#c98d0a')) + bolt(50, 47, 0.95); },
    letter: function () {
      return '<rect x="30" y="33" width="40" height="27" rx="3" fill="#fdf3d6" stroke="#8a6a2a" stroke-width="1.6"/><path d="m30 35 20 15 20-15" fill="none" stroke="#8a6a2a" stroke-width="1.6"/><circle cx="50" cy="51" r="5.5" fill="#c9283f"/>' + text('4', 50, 54.2, 9, '#fff', 'font-weight="900"');
    },
    clue: function (suit) {
      const red = suit === '♥' || suit === '♦';
      return '<path d="M35 26h24l7 8v32l-5-3-5 3-6-3-5 3-5-3-5 3z" fill="#f6e6bd" stroke="#8a6a2a" stroke-width="1.5" stroke-linejoin="round"/>' + text(suit, 50, 55, 25, suit === '♣' ? '#139a5f' : (suit === '♦' ? '#c98d0a' : (red ? '#d61f45' : '#1f5fd6')));
    },
    key: function () {
      return '<circle cx="40" cy="39" r="10" fill="none" stroke="' + GOLD + '" stroke-width="5"/><path d="m47 46 19 19M58 57l6-6M63 62l5-5" stroke="' + GOLD + '" stroke-width="5" stroke-linecap="round" fill="none"/>';
    },
    treasure: function () {
      return [['♠', 38, 42, BLUE], ['♥', 62, 42, RED], ['♣', 38, 63, GREEN], ['♦', 62, 63, GOLD]].map(function (t) {
        return '<circle cx="' + t[1] + '" cy="' + (t[2] - 6) + '" r="9.6" fill="rgba(255,255,255,.14)" stroke="' + t[3] + '" stroke-width="1.6"/>' + text(t[0], t[1], t[2], 16, t[3]);
      }).join('');
    },
    star: function () { return star(50, 46, 22, GOLD) + star(50, 46, 10, '#fff6d1'); },
    medal: function () {
      return '<path d="M38 24h9l5 14h-9zM62 24h-9l-5 14h9z" fill="#4c8dff"/><circle cx="50" cy="50" r="15" fill="' + GOLD + '" stroke="#7a5200" stroke-width="1.6"/>' + star(50, 50, 9, '#fff6d1');
    },
    dragons: function () { return text('🐉', 38, 52, 25) + text('🐉', 62, 60, 25); },
    // 勝ち抜きバトルの優勝（2.3.1）：交差した剣の前にトロフィー
    champion: function () { return sword(-40) + sword(40) + '<g transform="translate(50 47) scale(.82) translate(-50 -44)">' + MOTIFS.trophy() + '</g>'; },
    dragoncrown: function () { return text('🐉', 50, 66, 32) + crown(50, 32, 0.8); },
    ex: function () { return '<path d="M30 46a20 20 0 1 1 40 0 20 20 0 0 1-40 0z" fill="rgba(156,92,255,.35)" stroke="#d6a8ff" stroke-width="2"/>' + text('🏆', 50, 57, 28); },
    gem: function () {
      return '<path d="M36 30h28l9 12-23 26-23-26z" fill="#8fe9ff" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><path d="M27 42h46M36 30l7 12 7 26 7-26 7-12M43 42l7-12 7 12" fill="none" stroke="#2bb8e0" stroke-width="1.4" stroke-linejoin="round"/>';
    }
  };

  const laurel = function (color) {
    const leaf = [];
    for (let i = 0; i < 6; i++) {
      const a = (112 + i * 22) * Math.PI / 180;
      const x = 50 + 40 * Math.cos(a);
      const y = 50 + 40 * Math.sin(a);
      [[x, 1], [100 - x, -1]].forEach(function (p) {
        leaf.push('<ellipse cx="' + p[0].toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="2.6" ry="5.6" fill="' + color + '" transform="rotate(' + (p[1] * (112 + i * 22 - 150)).toFixed(0) + ' ' + p[0].toFixed(1) + ' ' + y.toFixed(1) + ')"/>');
      });
    }
    return leaf.join('');
  };

  /** 外枠。g(名前) はこのバッジの中のグラデーションを指す */
  const FRAMES = {
    normal: { stops: ['#ffffff', '#b9c3da', '#6f7b99'], draw: function (g) {
      return '<circle cx="50" cy="50" r="42" fill="' + g('rim') + '"/><circle cx="50" cy="50" r="35" fill="' + g('face') + '"/>';
    } },
    rare: { stops: ['#e3f0ff', '#4c8dff', '#1b48ad'], draw: function (g) {
      return '<polygon points="' + poly(6, 46, 0, 0) + '" fill="' + g('rim') + '" stroke="#bcd6ff" stroke-width="1"/><polygon points="' + poly(6, 38.5, 0, 0) + '" fill="' + g('face') + '"/>' + star(50, 9, 6, '#dcebff');
    } },
    super: { stops: ['#f3e2ff', '#a45cff', '#5a1fb0'], draw: function (g) {
      return '<polygon points="' + poly(8, 46, 0, 22.5) + '" fill="' + g('rim') + '" stroke="#e2c4ff" stroke-width="1"/><polygon points="' + poly(8, 35, 0, 22.5) + '" fill="' + g('face') + '"/>' + laurel('#f0dcff') + '<path d="m50 3 6 6-6 7-6-7z" fill="#ff9df0" stroke="#fff" stroke-width="1"/>';
    } },
    ultra: { stops: ['#fff6cf', '#f2c94c', '#a86f06'], draw: function (g) {
      return '<polygon points="' + poly(12, 47, 41, 0) + '" fill="' + g('rim') + '" stroke="#fff1b8" stroke-width="1" stroke-linejoin="round"/><circle cx="50" cy="50" r="35.5" fill="' + g('face') + '" stroke="#fff1b8" stroke-width="1.4"/>' + crown(50, 11, 0.62);
    } },
    legend: { stops: ['#ffe6dc', '#e89a8c', '#9a4a58'], draw: function (g) {
      return '<polygon points="' + poly(16, 49, 41, 0) + '" fill="' + g('rainbow') + '" stroke="#fff" stroke-width=".8" stroke-linejoin="round"/><circle cx="50" cy="50" r="40.5" fill="' + g('rim') + '"/><circle cx="50" cy="50" r="34.5" fill="' + g('face') + '" stroke="' + g('rainbow') + '" stroke-width="2"/>' +
        [[50, 10, '#8fe9ff'], [10, 50, '#ff9df0'], [90, 50, '#b6ff9a']].map(function (p) {
          return '<path d="M' + p[0] + ' ' + (p[1] - 6) + 'l5 6-5 6-5-6z" fill="' + p[2] + '" stroke="#fff" stroke-width="1"/>';
        }).join('');
    } }
  };

  function ribbon(mark, fill) {
    if (!mark) return '';
    const w = Math.max(22, 10 + mark.length * 8);
    return '<path d="M' + (50 - w / 2 - 6) + ' 76h' + (w + 12) + 'l-5 7.5 5 7.5H' + (50 - w / 2 - 6) + 'l5-7.5z" fill="' + fill + '" stroke="#fff" stroke-width="1"/>' +
      text(mark, 50, 88, mark.length > 2 ? 11 : 13, '#fff', 'font-weight="900" class="ab-mark"');
  }

  let seq = 0;
  /** @param {object} def 実績の定義（S4.ACHIEVEMENTS の1つ） */
  function svg(def) {
    const id = 'ab' + (++seq) + '-';
    const f = FRAMES[def.rarity];
    const g = function (n) { return 'url(#' + id + n + ')'; };
    const m = def.icon.split(':');
    return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="' + id + 'rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + f.stops[0] + '"/><stop offset=".5" stop-color="' + f.stops[1] + '"/><stop offset="1" stop-color="' + f.stops[2] + '"/></linearGradient>' +
      '<radialGradient id="' + id + 'face" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="#2c4590"/><stop offset="1" stop-color="#0a1330"/></radialGradient>' +
      (def.rarity === 'legend' ? '<linearGradient id="' + id + 'rainbow" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8fa6"/><stop offset=".25" stop-color="#ffd24d"/><stop offset=".5" stop-color="#8dffb0"/><stop offset=".75" stop-color="#7fd4ff"/><stop offset="1" stop-color="#d09bff"/></linearGradient>' : '') +
      '</defs>' + f.draw(g) + MOTIFS[m[0]](m[1]) + ribbon(def.mark, f.stops[2]) + '</svg>';
  }

  function create(def, o) {
    const opt = o || {};
    return S4.h('span', {
      class: 'ach-badge rar-' + def.rarity + (opt.locked ? ' is-locked' : ' is-got') + (opt.glow ? ' is-glow' : '') + (opt.cls ? ' ' + opt.cls : ''),
      style: opt.size ? { '--badge': opt.size } : null,
      dataset: { rarity: def.rarity },
      html: (opt.glow ? '<i class="ab-rays" aria-hidden="true"></i>' : '') + svg(def)
    });
  }

  S4.AchievementBadge = { create: create, svg: svg, MOTIFS: MOTIFS, FRAMES: FRAMES };
})(typeof globalThis !== 'undefined' ? globalThis : window);
