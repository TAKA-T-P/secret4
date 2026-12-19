/* =========================================================
 * SECRET 4 - effects.js
 * DOMヘルパー・タイマー管理・演出（バナー表示など）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 簡易DOM生成: h('div', {class:'a', onclick:fn}, [children...]) */
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'ruby') S4.Furigana.fill(el, v); // ふりがな付きの文章（Ver.2.3.1）
        else if (k === 'style' && typeof v === 'object') {
          Object.keys(v).forEach(function (sk) {
            if (sk.indexOf('--') === 0) el.style.setProperty(sk, v[sk]);
            else el.style[sk] = v[sk];
          });
        }
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      });
    }
    if (children != null) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c == null || c === false) return;
        el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      });
    }
    return el;
  }

  /**
   * タイマー管理。clearAll() で予約済みの処理をすべて取り消す。
   * wait() の Promise は取り消されると解決されない（以降の処理は実行されない）。
   */
  function createScheduler() {
    const timers = new Set();
    let generation = 0;
    return {
      set: function (fn, ms) {
        const gen = generation;
        const id = setTimeout(function () {
          timers.delete(id);
          if (gen === generation) fn();
        }, ms);
        timers.add(id);
        return id;
      },
      wait: function (ms) {
        const self = this;
        return new Promise(function (resolve) { self.set(resolve, ms); });
      },
      clearAll: function () {
        generation++;
        timers.forEach(function (id) { clearTimeout(id); });
        timers.clear();
      }
    };
  }

  /**
   * 1行で表示するバナー（多人数戦）のタイトルが枠で切れないように、画面の幅まで枠を広げ、それでも足りなければ文字を縮める。
   * 画面の端からはみ出すときは、内側へずらす。寸法は回転前の値で測る（90°／270° の座席では画面の縦方向が文字の向き）。
   */
  function fitBanner(layer, el, deg) {
    const EDGE = 6; // 画面の端との間（px）
    const title = el.querySelector('.fx-title');
    const over = function () { return title.scrollWidth > title.clientWidth; };
    const side = deg % 180 !== 0;
    const size = side ? layer.clientHeight : layer.clientWidth;
    if (!size) return;
    if (over()) {
      el.style.maxWidth = (size - EDGE * 2) + 'px';
      if (over()) {
        const font = parseFloat(getComputedStyle(title).fontSize);
        title.style.fontSize = (Math.floor(font * title.clientWidth / title.scrollWidth * 10) / 10 - 0.2) + 'px';
      }
    }
    // left／top はバナーの中心（translate(-50%, -50%) で中央に合わせている）
    const pos = side ? el.offsetTop : el.offsetLeft;
    const half = el.offsetWidth / 2 + EDGE;
    const fixed = Math.max(half, Math.min(size - half, pos));
    if (fixed !== pos) el.style[side ? 'top' : 'left'] = fixed + 'px';
  }

  /**
   * 中央にバナーを表示する。
   * @param {HTMLElement} layer 表示先
   * @param {{title:string, sub?:string, kind?:string, rotation?:number, ms?:number, scheduler}} o
   */
  function banner(layer, o) {
    const deg = ((o.rotation || 0) % 360 + 360) % 360;
    const el = h('div', {
      class: 'fx-banner fx-' + (o.kind || 'info') + ' pos-' + (o.at ? 'at' : (o.position || 'center')) + (o.compact ? ' is-compact' : ''),
      style: { '--rot': deg + 'deg' }
    }, [
      o.icon ? h('div', { class: 'fx-icon', html: o.icon }) : null,
      h('div', { class: 'fx-title', text: o.title }),
      o.sub ? h('div', { class: 'fx-sub', text: o.sub }) : null,
      o.sub2 ? h('div', { class: 'fx-sub2', text: o.sub2 }) : null
    ]);
    if (o.at) {
      // 指定位置（px）に表示。多人数戦で中央エリアや各プレイヤーのエリアに合わせる
      el.style.left = o.at.x + 'px';
      el.style.top = o.at.y + 'px';
    }
    layer.appendChild(el);
    if (o.compact) fitBanner(layer, el, deg);
    const ms = o.ms || S4.TIMING.BANNER_MS;
    const sch = o.scheduler;
    // 取り消された場合も要素が残らないように、レイヤー掃除は呼び出し側の clear でも行う
    return sch.wait(ms).then(function () {
      el.classList.add('fx-out');
      return sch.wait(180);
    }).then(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  }

  /** クラスを一時的に付与する（アニメーション再生用） */
  function pulse(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth; // reflow でアニメーションを再生し直す
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, ms || 700);
  }

  const ICONS = {
    shield:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z" fill="currentColor" opacity=".25"/><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    crown:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M6 40 2 10l16 12L32 2l14 20 16-12-4 30z" fill="currentColor"/><rect x="6" y="40" width="52" height="6" rx="2" fill="currentColor"/><circle cx="32" cy="28" r="4" fill="#0b1530"/></svg>',
    magnifier:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15 15 6 6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'
  };

  S4.h = h;
  S4.Effects = {
    createScheduler: createScheduler,
    banner: banner,
    pulse: pulse,
    ICONS: ICONS
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
