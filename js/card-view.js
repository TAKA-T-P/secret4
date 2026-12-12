/* =========================================================
 * SECRET 4 - card-view.js
 * カード要素の生成。
 *
 * 構造（回転とフリップを分離）:
 *   .card            … レイアウト上の枠（タップ判定はここ）
 *     .card-orient   … 表示方向（0° / 90°）を担当
 *       .card-flip   … フリップアニメーションを担当
 *         .card-back / .card-front
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function displayValue(v) {
    return String(v); // A相当は「1」と表示
  }

  function frontContent(front, suitKey, value) {
    const suit = S4.getSuit(suitKey);
    front.innerHTML = '';
    front.className = 'card-face card-front suit-' + suit.key + ' color-' + suit.color;
    const v = displayValue(value);
    front.appendChild(h('span', { class: 'corner tl' }, [h('b', { text: v }), h('i', { text: suit.symbol })]));
    front.appendChild(h('span', { class: 'center-mark' }, [h('span', { class: 'big', text: v }), h('span', { class: 'pip', text: suit.symbol })]));
    front.appendChild(h('span', { class: 'corner br' }, [h('b', { text: v }), h('i', { text: suit.symbol })]));
  }

  /**
   * @param {{suit?:string, value?:number, faceUp?:boolean, landscape?:boolean, backColor?:string, extraClass?:string, tag?:string}} o
   */
  function create(o) {
    o = o || {};
    const front = h('div', { class: 'card-face card-front' });
    const back = h('div', { class: 'card-face card-back' + (o.backColor ? ' back-' + o.backColor : '') }, [
      h('span', { class: 'back-emblem', text: '4' })
    ]);
    const flip = h('div', { class: 'card-flip' }, [back, front]);
    const orient = h('div', { class: 'card-orient' }, flip);
    const el = h(o.tag || 'div', {
      class: 'card' + (o.landscape ? ' landscape' : '') + (o.faceUp ? ' is-up' : '') + (o.extraClass ? ' ' + o.extraClass : '')
    }, orient);
    if (o.suit && o.value != null) frontContent(front, o.suit, o.value);
    el._front = front;
    return el;
  }

  function setFront(el, suit, value) {
    if (el._frontKey === suit + value) return;
    el._frontKey = suit + value;
    frontContent(el._front, suit, value);
  }

  function clearFront(el) {
    el._frontKey = null;
    el._front.innerHTML = '';
    el._front.className = 'card-face card-front';
  }

  S4.CardView = { create: create, setFront: setFront, clearFront: clearFront };
})(typeof globalThis !== 'undefined' ? globalThis : window);
