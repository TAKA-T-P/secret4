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
      teamId: o.teamId || null, // タッグ戦のチーム（black / red）。個人戦は null
      seat: o.seat.position,
      rotation: o.seat.rotation,
      hand: [], // [{ value, revealed }]（常に昇順）
      handLocked: false,
      capturedPairs: [], // [[card, card], ...]
      guardActive: false,
      kingActive: false, // Secret5（2.4.0）：K のペアを揃えたターンの最初の攻撃まで true
      eliminated: false,
      eliminatedTurn: null, // 脱落したターン番号
      stats: createStats()
    };
  }

  function faceDownCount(player) {
    return player.hand.filter(function (h) { return !h.revealed; }).length;
  }

  /**
   * チームの成績（結果スナップショットの players から集計）。
   * 成功率は合計の成功数÷合計の攻撃回数、最大コンボは2人のうち大きい方（足さない）。
   */
  function teamResult(teamId, players, won) {
    const m = players.filter(function (p) { return p.teamId === teamId; });
    const sum = function (k) { return m.reduce(function (n, p) { return n + (p.stats[k] || 0); }, 0); };
    const attacks = sum('attacks');
    const hits = sum('hits');
    return {
      id: teamId,
      won: !!won,
      memberIds: m.map(function (p) { return p.id; }),
      remainingCards: m.reduce(function (n, p) { return n + (p.remaining != null ? p.remaining : faceDownCount(p)); }, 0),
      aliveCount: m.filter(function (p) { return !p.eliminated; }).length,
      stats: {
        attacks: attacks,
        hits: hits,
        accuracy: attacks ? hits / attacks : null,
        maxCombo: m.reduce(function (n, p) { return Math.max(n, p.stats.maxCombo || 0); }, 0),
        pairs: sum('pairs'),
        guardSuccesses: sum('guardSuccesses'),
        knockouts: sum('knockouts')
      }
    };
  }
  S4.teamResult = teamResult;

  S4.Player = {
    teamResult: teamResult,
    createPlayer: createPlayer,
    createStats: createStats,
    faceDownCount: faceDownCount
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
