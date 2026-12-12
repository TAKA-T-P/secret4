/* =========================================================
 * SECRET 4 - special-results.js
 * 演出のための判定（DOMに依存しない純粋な関数）。
 *   - 終盤戦（FINAL PHASE）の判定
 *   - コンボ演出の段階
 *   - 特別勝利演出（PERFECT WIN / MIRACLE WIN / GIANT KILLING / SURVIVOR）
 * ゲームエンジンの状態・勝敗確定時のスナップショット（game.result）を読むだけで、変更はしない。
 * 将来の実績システムでも判定条件を再利用できるよう、条件ごとに関数を分けている。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function faceDown(p) {
    return p.hand.filter(function (c) { return !c.revealed; }).length;
  }

  /**
   * 終盤戦か。生存者が2人で、そのうち少なくとも1人の裏向きカードが残り1枚。
   * （2人対戦では「どちらかの残りが1枚」と同じ）。決着後は false。
   * @param {S4.Game} game
   */
  function isClimax(game) {
    if (!game || game.phase === S4.GAME_PHASE.GAME_OVER || game.result) return false;
    const alive = game.players.filter(function (p) { return !p.eliminated; });
    if (alive.length !== 2) return false;
    return alive.some(function (p) { return faceDown(p) === 1; });
  }

  /** コンボ演出（連続成功数はゲームエンジンの値をそのまま使う） */
  const COMBO_INFO = {
    1: { title: 'HIT！', sub: '推理成功！', tier: 1 },
    2: { title: '2 COMBO！', sub: '連続推理成功！', tier: 2 },
    3: { title: '3 COMBO！', sub: '鋭い推理力！', tier: 3 },
    4: { title: '4 COMBO！', sub: '完全解読！', tier: 4 }
  };
  function comboInfo(combo) {
    const n = Math.max(1, Math.min(4, combo || 1));
    return COMBO_INFO[n];
  }

  /* ---------- 特別勝利の条件（勝敗確定時のスナップショットから判定） ---------- */

  function winnerOf(result) {
    return result && result.winnerId != null ? result.players[result.winnerId] : null;
  }
  /** PERFECT WIN：自分の手札4枚をすべて裏向きのまま勝利 */
  function isPerfect(result) {
    return !!(result && result.perfect && winnerOf(result));
  }
  /** MIRACLE WIN：手札が残り1枚の状態で勝利 */
  function isMiracle(result) {
    const w = winnerOf(result);
    return !!w && w.remaining === 1;
  }
  /** GIANT KILLING：人間1人のCPU対戦で、Lv.MAXを含む対戦に人間が勝利 */
  function isGiantKilling(result, opts) {
    const w = winnerOf(result);
    if (!w || w.type !== 'human' || !(opts && opts.solo)) return false;
    return result.players.some(function (p) { return p.type === 'cpu' && String(p.level) === 'MAX'; });
  }
  /** SURVIVOR：4人対戦で勝利 */
  function isSurvivor(result) {
    return !!winnerOf(result) && result.players.length === 4;
  }
  /** 1ターンで4連続攻撃に成功したことがある */
  function hasCombo4(p) {
    return !!p && p.stats && p.stats.maxCombo >= 4;
  }
  /** 攻撃で相手の残り手札をすべて当てた（相手を脱落させた）ことがある */
  function hasComplete(p) {
    return !!p && p.stats && p.stats.knockouts > 0;
  }

  const WIN_INFO = {
    perfect: { title: 'PERFECT WIN！', sub: 'すべての秘密を守り抜いた！' },
    miracle: { title: 'MIRACLE WIN！', sub: '最後の1枚から逆転勝利！' },
    giant: { title: 'GIANT KILLING！', sub: '最強の探偵を打ち破った！' },
    survivor: { title: 'SURVIVOR！', sub: '4人の頭脳戦を勝ち抜いた！' },
    winner: { title: 'WINNER！', sub: '' },
    defeat: { title: 'DEFEAT...', sub: '秘密をすべて見破られた！', sub2: '次の対戦でリベンジしよう！' }
  };
  const BADGE_LABEL = {
    perfect: 'PERFECT WIN',
    miracle: 'MIRACLE WIN',
    giant: 'GIANT KILLING',
    survivor: 'SURVIVOR',
    combo4: '4 COMBO',
    complete: 'COMPLETE'
  };

  /**
   * 勝利演出の主表示（1種類）と、同時に成立したその他の条件（バッジ）。
   * 優先順位：PERFECT WIN → MIRACLE WIN → GIANT KILLING → SURVIVOR → WINNER
   * 人間1人の対戦でCPUが勝った場合は DEFEAT（人間の敗北）。
   * @param {object} result game.result
   * @param {{solo:boolean}} opts
   * @returns {{main:string, badges:string[], winnerId:number|null}}
   */
  function evaluate(result, opts) {
    const w = winnerOf(result);
    if (!w) return { main: 'winner', badges: [], winnerId: null };
    if (opts && opts.solo && w.type === 'cpu') return { main: 'defeat', badges: [], winnerId: w.id };
    const met = [];
    if (isPerfect(result)) met.push('perfect');
    if (isMiracle(result)) met.push('miracle');
    if (isGiantKilling(result, opts)) met.push('giant');
    if (isSurvivor(result)) met.push('survivor');
    const main = met.length ? met[0] : 'winner';
    const badges = met.slice(1);
    if (hasCombo4(w)) badges.push('combo4');
    if (hasComplete(w)) badges.push('complete');
    return { main: main, badges: badges, winnerId: w.id };
  }

  S4.Special = {
    isClimax: isClimax,
    comboInfo: comboInfo,
    isPerfect: isPerfect,
    isMiracle: isMiracle,
    isGiantKilling: isGiantKilling,
    isSurvivor: isSurvivor,
    hasCombo4: hasCombo4,
    hasComplete: hasComplete,
    evaluate: evaluate,
    WIN_INFO: WIN_INFO,
    BADGE_LABEL: BADGE_LABEL
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
