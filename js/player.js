/* =========================================================
 * SECRET 4 - player.js
 * プレイヤーデータの生成と参照ヘルパー。DOMに依存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function createStats() {
    return { attacks: 0, hits: 0, maxCombo: 0, pairs: 0, guardSuccesses: 0 };
  }

  /**
   * @param {{id:number,name:string,type?:string,suit:object,seat:object}} o
   */
  function createPlayer(o) {
    return {
      id: o.id,
      name: o.name,
      type: o.type || 'human', // 将来: 'cpu'
      suit: o.suit.key,
      symbol: o.suit.symbol,
      color: o.suit.color,
      seat: o.seat.position,
      rotation: o.seat.rotation,
      hand: [], // [{ value, revealed }]（常に昇順）
      handLocked: false,
      capturedPairs: [], // [[card, card], ...]
      guardActive: false,
      eliminated: false,
      stats: createStats()
    };
  }

  function faceDownCount(player) {
    return player.hand.filter(function (h) { return !h.revealed; }).length;
  }

  S4.Player = {
    createPlayer: createPlayer,
    createStats: createStats,
    faceDownCount: faceDownCount
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
