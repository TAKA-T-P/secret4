/* =========================================================
 * SECRET 4 - card-view.js
 * カード要素の生成。
 *
 * 構造（回転とフリップを分離）:
 *   .card            … レイアウト上の枠（タップ判定はここ）
 *     .card-orient   … 表示方向（0° / 90°）を担当
 *       .card-flip   … フリップアニメーションを担当
 *         .card-back / .card-front
 *
 * 3～4人対戦の場札は .square（正方形）。表面は同じ数字とマークを
 * 4方向（0°/90°/180°/270°）から読めるように配置し、裏面は回転対称の模様にする。
 *
 * Ver.2.0.2：3～4人対戦の場札（simple を指定）の表面は、向きに配慮しない「小さいマーク＋大きい数字」だけの
 *   シンプルな表示にする（4方向の小さな数字は読みにくいため）。
 *
 * Ver.2.0.0：場札（backSuit を指定）は、裏向きでも所属プレイヤーのマークと色が分かる裏面にする。
 *   通常・横向きのカード：プレイヤーの色の裏面＋中央にマーク
 *   正方形カード：プレイヤーの色の裏面＋中央のマーク＋4辺に外向きのマーク（4方向から読める）
 * 数字は表示しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function displayValue(v) {
    return String(v); // A相当は「1」と表示
  }

  function frontContent(front, suitKey, value, square, simple) {
    const suit = S4.getSuit(suitKey);
    front.innerHTML = '';
    const v = displayValue(value);
    // K のカード（2.3.2。2.4.0 から Secret5）は金色の縁取り（face-king）
    const king = S4.isKing && S4.isKing(value) ? ' face-king' : '';
    if (simple) {
      front.className = 'card-face card-front suit-' + suit.key + ' color-' + suit.color + ' front-simple' + king;
      front.appendChild(h('span', { class: 's-mark', text: suit.symbol }));
      front.appendChild(h('span', { class: 's-num', text: v }));
      return;
    }
    front.className = 'card-face card-front suit-' + suit.key + ' color-' + suit.color + (square ? ' front-square' : '') + king;
    if (square) {
      // 4方向から読める数字＋マーク。中央に大きなマーク。
      [0, 90, 180, 270].forEach(function (deg) {
        front.appendChild(h('span', { class: 'q-idx q-' + deg }, [h('b', { text: v }), h('i', { text: suit.symbol })]));
      });
      front.appendChild(h('span', { class: 'q-pip', text: suit.symbol }));
      return;
    }
    front.appendChild(h('span', { class: 'corner tl' }, [h('b', { text: v }), h('i', { text: suit.symbol })]));
    front.appendChild(h('span', { class: 'center-mark' }, [h('span', { class: 'big', text: v }), h('span', { class: 'pip', text: suit.symbol })]));
    front.appendChild(h('span', { class: 'corner br' }, [h('b', { text: v }), h('i', { text: suit.symbol })]));
  }

  /**
   * @param {{suit?:string, value?:number, faceUp?:boolean, landscape?:boolean, square?:boolean, simple?:boolean, backColor?:string, backSuit?:string, extraClass?:string, tag?:string}} o
   */
  function fieldBack(suitKey, square, landscape) {
    const suit = S4.getSuit(suitKey);
    if (square) {
      const kids = [0, 90, 180, 270].map(function (deg) {
        return h('span', { class: 'bf-idx q-' + deg, text: suit.symbol });
      });
      kids.push(h('span', { class: 'bf-pip', text: suit.symbol }));
      return h('div', { class: 'card-face card-back back-square back-field back-' + suit.color, dataset: { suit: suit.key } }, kids);
    }
    if (landscape) {
      // 2人対人戦（横向き）：向かい合う2人のそれぞれから正しい向きに見えるマークを2つ置く
      // （上下が逆のスペードはハートに見えやすいため）
      return h('div', { class: 'card-face card-back back-field back-dual back-' + suit.color, dataset: { suit: suit.key } }, [
        h('span', { class: 'back-suit bs-a', text: suit.symbol }),
        h('span', { class: 'back-suit bs-b', text: suit.symbol })
      ]);
    }
    return h('div', { class: 'card-face card-back back-field back-' + suit.color, dataset: { suit: suit.key } }, [
      h('span', { class: 'back-emblem back-suit', text: suit.symbol })
    ]);
  }

  function create(o) {
    o = o || {};
    const front = h('div', { class: 'card-face card-front' });
    const back = o.backSuit
      ? fieldBack(o.backSuit, o.square, o.landscape)
      : o.square
        ? h('div', { class: 'card-face card-back back-square' }, [h('span', { class: 'back-emblem-sq' })])
        : h('div', { class: 'card-face card-back' + (o.backColor ? ' back-' + o.backColor : '') }, [
          h('span', { class: 'back-emblem', text: '4' })
        ]);
    const flip = h('div', { class: 'card-flip' }, [back, front]);
    const orient = h('div', { class: 'card-orient' }, flip);
    const el = h(o.tag || 'div', {
      class: 'card' + (o.landscape ? ' landscape' : '') + (o.square ? ' square' : '') + (o.faceUp ? ' is-up' : '') + (o.extraClass ? ' ' + o.extraClass : '')
    }, orient);
    el._square = !!o.square;
    el._simple = !!o.simple;
    if (o.suit && o.value != null) frontContent(front, o.suit, o.value, el._square, el._simple);
    el._front = front;
    return el;
  }

  function setFront(el, suit, value) {
    if (el._frontKey === suit + value) return;
    el._frontKey = suit + value;
    frontContent(el._front, suit, value, el._square, el._simple);
  }

  function clearFront(el) {
    el._frontKey = null;
    el._front.innerHTML = '';
    el._front.className = 'card-face card-front';
  }

  S4.CardView = { create: create, setFront: setFront, clearFront: clearFront };
})(typeof globalThis !== 'undefined' ? globalThis : window);
