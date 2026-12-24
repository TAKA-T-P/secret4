/* =========================================================
 * SECRET 4 - special-results.js
 * 演出のための判定（DOMに依存しない純粋な関数）。
 *   - 終盤戦（FINAL PHASE）の判定（個人戦／タッグ戦）
 *   - コンボ演出の段階（1～8 COMBO）
 *   - 特別勝利演出
 *       個人戦：PERFECT WIN / MIRACLE WIN / GIANT KILLING
 *       タッグ戦：TEAM PERFECT WIN / TEAM MIRACLE WIN / GIANT KILLING / TEAM COMEBACK
 *     （Ver.2.0.0 で旧4人個人戦用の SURVIVOR は廃止）
 * ゲームエンジンの状態・勝敗確定時のスナップショット（game.result）を読むだけで、変更はしない。
 * 将来の実績システムでも判定条件を再利用できるよう、条件ごとに関数を分けている。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function faceDown(p) {
    return p.hand.filter(function (c) { return !c.revealed; }).length;
  }
  function isTagGame(game) {
    return !!(game && game.rule && game.rule.battleType === 'tag');
  }
  function isTagResult(result) {
    return !!(result && result.battleType === 'tag');
  }

  /**
   * 終盤戦か。決着後は false。
   *   個人戦：生存者が2人で、そのうち少なくとも1人の裏向きカードが残り1枚
   *          （2人対戦では「どちらかの残りが1枚」と同じ）。
   *   タッグ戦：どちらかのチームの裏向きカードの合計が S4.CLIMAX_RULES.teamRemaining 枚以下
   *          （味方が1人脱落しただけでは発動しない）。
   * @param {S4.Game} game
   */
  function isClimax(game) {
    if (!game || game.phase === S4.GAME_PHASE.GAME_OVER || game.result) return false;
    if (isTagGame(game)) {
      const limit = (S4.CLIMAX_RULES && S4.CLIMAX_RULES.teamRemaining) || 2;
      return S4.TEAMS.some(function (t) {
        const total = game.players.filter(function (p) { return p.teamId === t.id; })
          .reduce(function (s, p) { return s + faceDown(p); }, 0);
        return total <= limit;
      });
    }
    const alive = game.players.filter(function (p) { return !p.eliminated; });
    if (alive.length !== 2) return false;
    return alive.some(function (p) { return faceDown(p) === 1; });
  }

  /**
   * コンボ演出（連続成功数はゲームエンジンの値をそのまま使う）。
   * 演出の段階（tier・効果音・光）は 8 が最大。Secret5 の3人対戦・タッグ戦の 9・10 COMBO（2.4.0）は
   * 8 COMBO と同じ演出で、数字だけ正しく「9 COMBO！」「10 COMBO！」と表示する。
   */
  const MAX_COMBO_FX = 8;
  const COMBO_INFO = {
    1: { title: 'HIT！', sub: '推理成功！', tier: 1 },
    2: { title: '2 COMBO！', sub: '連続推理成功！', tier: 2 },
    3: { title: '3 COMBO！', sub: '鋭い推理力！', tier: 3 },
    4: { title: '4 COMBO！', sub: '驚異の推理力！', tier: 4 },
    5: { title: '5 COMBO！', sub: '見事な読み！', tier: 5 },
    6: { title: '6 COMBO！', sub: '超絶推理！', tier: 6 },
    7: { title: '7 COMBO！', sub: '真実はここにある！', tier: 7 },
    8: { title: '8 COMBO！', sub: '究極の完全解読！', tier: 8 }
  };
  function comboInfo(combo) {
    const real = Math.max(1, Math.floor(combo || 1));
    const n = Math.min(MAX_COMBO_FX, real);
    if (real === n) return COMBO_INFO[n];
    const top = COMBO_INFO[MAX_COMBO_FX];
    return { title: real + ' COMBO！', sub: top.sub, tier: top.tier };
  }

  /* ---------- 特別勝利の条件（勝敗確定時のスナップショットから判定） ---------- */

  function winnerOf(result) {
    return result && result.winnerId != null ? result.players[result.winnerId] : null;
  }
  function winnerTeamOf(result) {
    if (!isTagResult(result) || !result.winnerTeamId || !result.teams) return null;
    return result.teams.filter(function (t) { return t.id === result.winnerTeamId; })[0] || null;
  }
  function membersOf(result, teamId) {
    return result.players.filter(function (p) { return p.teamId === teamId; });
  }
  function hasMaxCpu(players) {
    return players.some(function (p) { return p.type === 'cpu' && String(p.level) === 'MAX'; });
  }

  /** PERFECT WIN（個人戦）：自分の手札（4枚。Secret5 は5枚）をすべて裏向きのまま勝利 */
  function isPerfect(result) {
    return !!(result && !isTagResult(result) && result.perfect && winnerOf(result));
  }
  /** MIRACLE WIN（個人戦）：手札が残り1枚の状態で勝利 */
  function isMiracle(result) {
    const w = winnerOf(result);
    return !isTagResult(result) && !!w && w.remaining === 1;
  }
  /**
   * GIANT KILLING：人間1人のCPU対戦で、Lv.MAXを含む相手に人間（タッグ戦は人間のチーム）が勝利。
   */
  function isGiantKilling(result, opts) {
    if (!(opts && opts.solo) || !result) return false;
    if (isTagResult(result)) {
      const t = winnerTeamOf(result);
      if (!t) return false;
      const winners = membersOf(result, t.id);
      if (!winners.some(function (p) { return p.type === 'human'; })) return false;
      return hasMaxCpu(result.players.filter(function (p) { return p.teamId !== t.id; }));
    }
    const w = winnerOf(result);
    if (!w || w.type !== 'human') return false;
    return hasMaxCpu(result.players);
  }
  /** TEAM PERFECT WIN：勝利チームの2人の手札（合計8枚。Secret5 は10枚）をすべて裏向きのまま勝利 */
  function isTeamPerfect(result) {
    const t = winnerTeamOf(result);
    return !!t && !!result.teamPerfectWin;
  }
  /** TEAM MIRACLE WIN：勝利チームの裏向きカードの合計が1枚 */
  function isTeamMiracle(result) {
    const t = winnerTeamOf(result);
    return !!t && t.remainingCards === 1;
  }
  /** TEAM COMEBACK：味方1人が脱落した状態から勝利 */
  function isTeamComeback(result) {
    const t = winnerTeamOf(result);
    return !!t && t.aliveCount < t.memberIds.length;
  }
  /** 1ターンで4連続以上の攻撃に成功したことがある（個人の成績） */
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
    teamPerfect: { title: 'TEAM PERFECT WIN！', sub: 'チームの秘密をすべて守り抜いた！' },
    teamMiracle: { title: 'TEAM MIRACLE WIN！', sub: '最後の1枚から逆転勝利！' },
    teamComeback: { title: 'TEAM COMEBACK！', sub: '仲間の思いをつないで勝利！' },
    teamWin: { title: 'TEAM WIN！', sub: '' },
    winner: { title: 'WINNER！', sub: '' },
    defeat: { title: 'DEFEAT...', sub: '秘密をすべて見破られた！', sub2: '次の対戦でリベンジしよう！' },
    teamDefeat: { title: 'DEFEAT...', sub: 'チームの秘密をすべて見破られた！', sub2: '次の対戦でリベンジしよう！' }
  };
  const BADGE_LABEL = {
    perfect: 'PERFECT WIN',
    miracle: 'MIRACLE WIN',
    giant: 'GIANT KILLING',
    teamPerfect: 'TEAM PERFECT WIN',
    teamMiracle: 'TEAM MIRACLE WIN',
    teamComeback: 'TEAM COMEBACK',
    complete: 'COMPLETE'
  };
  /** バッジの表示名（comboN は最大コンボ数から作る：combo4～combo10。Secret5 の 9・10 COMBO もそのままの数字） */
  function badgeLabel(key) {
    const m = /^combo(\d+)$/.exec(key);
    if (m) return m[1] + ' COMBO';
    return BADGE_LABEL[key] || key;
  }
  function comboBadge(maxCombo) {
    return maxCombo >= 4 ? 'combo' + Math.floor(maxCombo) : null;
  }

  /**
   * 勝利演出の主表示（1種類）と、同時に成立したその他の条件（バッジ）。
   *   個人戦：PERFECT WIN → MIRACLE WIN → GIANT KILLING → WINNER
   *     人間1人の対戦でCPUが勝った場合は DEFEAT（人間の敗北）。
   *   タッグ戦：TEAM PERFECT WIN → TEAM MIRACLE WIN → GIANT KILLING → TEAM COMEBACK → TEAM WIN
   *     人間1人の対戦で人間のチームが負けた場合は DEFEAT。
   *     人間自身が脱落していても、チームが勝てば勝利。
   * @param {object} result game.result
   * @param {{solo:boolean}} opts
   * @returns {{main:string, badges:string[], winnerId:number|null, winnerTeamId:string|null}}
   */
  function evaluate(result, opts) {
    if (isTagResult(result)) return evaluateTag(result, opts);
    const w = winnerOf(result);
    if (!w) return { main: 'winner', badges: [], winnerId: null, winnerTeamId: null };
    if (opts && opts.solo && w.type === 'cpu') return { main: 'defeat', badges: [], winnerId: w.id, winnerTeamId: null };
    const met = [];
    if (isPerfect(result)) met.push('perfect');
    if (isMiracle(result)) met.push('miracle');
    if (isGiantKilling(result, opts)) met.push('giant');
    const main = met.length ? met[0] : 'winner';
    const badges = met.slice(1);
    const cb = comboBadge(w.stats ? w.stats.maxCombo : 0);
    if (cb) badges.push(cb);
    if (hasComplete(w)) badges.push('complete');
    return { main: main, badges: badges, winnerId: w.id, winnerTeamId: null };
  }

  function evaluateTag(result, opts) {
    const t = winnerTeamOf(result);
    if (!t) return { main: 'teamWin', badges: [], winnerId: null, winnerTeamId: null };
    if (opts && opts.solo) {
      const human = result.players.filter(function (p) { return p.type === 'human'; })[0];
      if (human && human.teamId !== t.id) return { main: 'teamDefeat', badges: [], winnerId: null, winnerTeamId: t.id };
    }
    const met = [];
    if (isTeamPerfect(result)) met.push('teamPerfect');
    if (isTeamMiracle(result)) met.push('teamMiracle');
    if (isGiantKilling(result, opts)) met.push('giant');
    if (isTeamComeback(result)) met.push('teamComeback');
    const main = met.length ? met[0] : 'teamWin';
    const badges = met.slice(1);
    const cb = comboBadge(t.stats ? t.stats.maxCombo : 0);
    if (cb) badges.push(cb);
    if (t.stats && t.stats.knockouts > 0) badges.push('complete');
    return { main: main, badges: badges, winnerId: null, winnerTeamId: t.id };
  }

  /** 主表示がチームの敗北・個人の敗北か */
  function isDefeat(main) {
    return main === 'defeat' || main === 'teamDefeat';
  }

  S4.Special = {
    isClimax: isClimax,
    comboInfo: comboInfo,
    MAX_COMBO_FX: MAX_COMBO_FX,
    isPerfect: isPerfect,
    isMiracle: isMiracle,
    isGiantKilling: isGiantKilling,
    isTeamPerfect: isTeamPerfect,
    isTeamMiracle: isTeamMiracle,
    isTeamComeback: isTeamComeback,
    hasCombo4: hasCombo4,
    hasComplete: hasComplete,
    evaluate: evaluate,
    isDefeat: isDefeat,
    badgeLabel: badgeLabel,
    WIN_INFO: WIN_INFO,
    BADGE_LABEL: BADGE_LABEL
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
