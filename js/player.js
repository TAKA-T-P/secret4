/* =========================================================
 * SECRET 4 - player.js
 * プレイヤーデータの生成と参照ヘルパー。DOMに依存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function createStats() {
    // knockouts：攻撃成功で脱落させた相手の数 / turnsPlayed：本人が開始したターン数
    return { attacks: 0, hits: 0, maxCombo: 0, pairs: 0, guardSuccesses: 0, knockouts: 0, turnsPlayed: 0 };
  }

  /**
   * @param {{id:number,name:string,type?:string,suit:object,seat:object}} o
   */
  function createPlayer(o) {
    return {
      id: o.id,
      name: o.name,
      type: o.type === 'cpu' ? 'cpu' : 'human',
      level: o.type === 'cpu' ? String(o.level || S4.CPU_DEFAULT_LEVEL || '3') : null, // CPUのレベル（人間は null）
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
      eliminatedTurn: null, // 脱落したターン番号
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
