/* =========================================================
 * SECRET 4 - battle-effects.js
 * 対戦の追加演出（攻撃の光・粒子・ペアのライン・獲得カードの移動など）と、演出の設定。
 *
 * - 演出はすべて #battle-fx（pointer-events:none の描画専用レイヤー）に一時的な要素を作って表示し、
 *   終わったら削除する。ゲームの状態（手札・中央カード・公開状態・勝敗・統計）は一切変更しない。
 * - 座標は getBoundingClientRect() で実際の表示位置から計算するため、0°/90°/180°/270° の
 *   回転表示・どのレイアウトでも、実際に表示されているカードの位置に演出が表示される。
 * - シンプル演出モード・端末の「視差効果を減らす（prefers-reduced-motion）」では、
 *   光や粒子を減らし、大きな移動・振動を抑える（情報を見せる時間は変えない）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  /** 演出の設定 */
  const FxPrefs = {
    mode: 'standard', // 'standard' | 'simple'
    speech: true, // CPUのセリフ
    reduced: false, // 端末の prefers-reduced-motion
    /** 光・粒子・移動を減らすか */
    isSimple: function () { return FxPrefs.mode === 'simple' || FxPrefs.reduced; },
    set: function (o) {
      if (o.mode === 'standard' || o.mode === 'simple') FxPrefs.mode = o.mode;
      if (typeof o.speech === 'boolean') FxPrefs.speech = o.speech;
      FxPrefs.apply();
    },
    apply: function () {
      const d = root.document && root.document.documentElement;
      if (!d) return;
      d.classList.toggle('fx-simple', FxPrefs.mode === 'simple');
      d.classList.toggle('fx-reduced', FxPrefs.reduced);
    }
  };
  if (root.matchMedia) {
    try {
      const mq = root.matchMedia('(prefers-reduced-motion: reduce)');
      FxPrefs.reduced = !!mq.matches;
      const onChange = function () { FxPrefs.reduced = !!mq.matches; FxPrefs.apply(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    } catch (e) { /* 無視 */ }
  }

  /** 要素の中心（レイヤー基準の座標） */
  function centerOf(layer, el) {
    const lr = layer.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: r.left - lr.left + r.width / 2, y: r.top - lr.top + r.height / 2, w: r.width, h: r.height };
  }

  function clampPoint(layer, p) {
    const w = layer.clientWidth;
    const hh = layer.clientHeight;
    return { x: Math.max(0, Math.min(w, p.x)), y: Math.max(0, Math.min(hh, p.y)) };
  }

  /** 一定時間後に要素を削除する（スケジューラが取り消された場合は、レイヤーの掃除で消える） */
  function removeLater(el, ms, sch) {
    const rm = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    if (sch) sch.set(rm, ms);
    else setTimeout(rm, ms);
  }

  /**
   * 攻撃の光：攻撃者から対象カードへ光が移動する。
   * @returns {HTMLElement} 作成した要素（data-x1..y2 に始点・終点）
   */
  function beam(layer, from, to, o) {
    o = o || {};
    const a = clampPoint(layer, from);
    const b = clampPoint(layer, to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const ms = o.ms || 400;
    const el = h('div', {
      class: 'fx-beam fx-temp' + (o.color ? ' color-' + o.color : ''),
      style: { left: a.x + 'px', top: a.y + 'px', '--len': len + 'px', '--ang': ang + 'deg', '--dx': dx + 'px', '--dy': dy + 'px', '--ms': ms + 'ms' },
      dataset: { x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y) }
    }, [h('span', { class: 'fx-beam-line' }), h('span', { class: 'fx-beam-orb' })]);
    layer.appendChild(el);
    removeLater(el, ms + 250, o.scheduler);
    return el;
  }

  /** 光の粒子が広がる（シンプル演出では数を減らす） */
  function particles(layer, at, o) {
    o = o || {};
    const n = FxPrefs.reduced ? 0 : (FxPrefs.isSimple() ? Math.min(4, o.count || 12) : (o.count || 12));
    if (!n) return null;
    const rnd = S4.FxRandom ? S4.FxRandom.next : Math.random; // 演出専用の乱数
    const p = clampPoint(layer, at);
    const box = h('div', { class: 'fx-particles fx-temp' + (o.kind ? ' fx-p-' + o.kind : ''), style: { left: p.x + 'px', top: p.y + 'px' } });
    const dist = o.dist || 60;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + rnd() * 0.5;
      const d = dist * (0.6 + rnd() * 0.6);
      box.appendChild(h('i', { style: { '--tx': Math.cos(ang) * d + 'px', '--ty': Math.sin(ang) * d + 'px', '--delay': Math.round(rnd() * 80) + 'ms' } }));
    }
    layer.appendChild(box);
    removeLater(box, (o.ms || 750) + 150, o.scheduler);
    return box;
  }

  /** ペア成立：2枚のカードを光のラインでつなぐ */
  function link(layer, a, b, o) {
    o = o || {};
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const el = h('div', {
      class: 'fx-link fx-temp',
      style: { left: a.x + 'px', top: a.y + 'px', '--len': Math.sqrt(dx * dx + dy * dy) + 'px', '--ang': Math.atan2(dy, dx) * 180 / Math.PI + 'deg' }
    });
    layer.appendChild(el);
    removeLater(el, o.ms || 900, o.scheduler);
    return el;
  }

  /**
   * 獲得したカードがプレイヤーエリアへ移動する演出（描画専用のコピーを使う。中央の位置・スロットは変更しない）
   */
  function fly(layer, fromEl, toEl, o) {
    o = o || {};
    if (FxPrefs.reduced || !fromEl || !toEl) return null;
    const a = centerOf(layer, fromEl);
    const b = centerOf(layer, toEl);
    const copy = fromEl.cloneNode(true);
    copy.removeAttribute('data-action');
    copy.removeAttribute('role');
    copy.classList.add('fx-fly-card');
    const wrap = h('div', {
      class: 'fx-fly fx-temp',
      style: { left: a.x + 'px', top: a.y + 'px', width: a.w + 'px', height: a.h + 'px', '--dx': (b.x - a.x) + 'px', '--dy': (b.y - a.y) + 'px', '--ms': (o.ms || 600) + 'ms' }
    }, copy);
    layer.appendChild(wrap);
    removeLater(wrap, (o.ms || 600) + 80, o.scheduler);
    return wrap;
  }

  /** レイヤーから一時的な演出要素をすべて削除する */
  function clear(layer) {
    if (!layer) return;
    layer.querySelectorAll('.fx-temp').forEach(function (el) { el.parentNode.removeChild(el); });
  }

  /**
   * キャラクターのアイコン。portrait（画像パス）があれば画像、読み込めなければ絵文字を表示する。
   */
  function charAvatar(ch, cls) {
    const box = h('span', { class: 'char-avatar ' + (cls || ''), 'aria-hidden': 'true', style: ch.themeColor ? { '--char': ch.themeColor } : null });
    if (ch.portrait) {
      const img = h('img', { src: ch.portrait, alt: '' });
      img.addEventListener('error', function () {
        box.innerHTML = '';
        box.textContent = ch.icon;
      });
      box.appendChild(img);
    } else {
      box.textContent = ch.icon;
    }
    return box;
  }

  S4.charAvatar = charAvatar;
  S4.FxPrefs = FxPrefs;
  S4.BattleFX = {
    centerOf: centerOf,
    beam: beam,
    particles: particles,
    link: link,
    fly: fly,
    clear: clear
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
