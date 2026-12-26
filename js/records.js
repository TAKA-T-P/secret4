/* =========================================================
 * SECRET 4 - records.js（Ver.2.2.0）
 * 累積プレイ記録の集計（DOMに依存しない）。
 *
 * 記録するのは「成功したこと」だけ。総対戦数・敗北数・勝率・攻撃の失敗数などは集計も保存もしない。
 *   - 勝利数・形式別／CPU別の勝利数・特別勝利：勝利した対戦だけ
 *   - 攻撃成功数・最高コンボ・ペア・ガード成功・撃破・DOUBLE KNOCKOUT：勝敗にかかわらず加算
 * 対象は「CPU対戦」「名探偵への道」「勝ち抜きバトル」（2.3.1）だけ（対戦を始めたときのモードで決める）。
 *   みんなで対戦（人間1人＋CPUを含む）・チュートリアル・開発者用の自動対戦は対象外。
 *
 * 集計はゲームエンジンの統計（player.stats・eliminationOrder・game.result）を読むだけで、
 * ゲームの状態・CPUの思考・乱数には影響しない。特別勝利は special-results.js の条件を1つずつ調べ、
 * 画面に表示される主演出（1種類だけ）には依存しない。
 * 1回の対戦（session）につき、記録の確定は1回だけ。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 記録の対象になるゲームモード（main.js の App.mode） */
  const ELIGIBLE_MODES = ['cpu', 'mission', 'gauntlet'];
  const FORMAT_OF = { duel: 'duel', free: 'triple', tag: 'tag' };
  const CPU_LEVELS = ['1', '2', '3', '4', '5', 'MAX'];
  const SPECIAL_KEYS = ['perfectWin', 'miracleWin', 'giantKilling', 'teamPerfectWin', 'teamMiracleWin', 'teamComeback', 'doubleKnockout'];
  const CHALLENGE_KEYS = ['tripleMaxWins', 'tagVsDoubleMaxWins', 'perfectVsMaxWins'];
  const MAX_COMBO = 8;
  const MAX_COMBO_SECRET5 = 10; // Secret5 の最高コンボ（2.4.1。3人対戦・タッグ戦で最大10 COMBO）

  function zeros(keys) {
    const o = {};
    keys.forEach(function (k) { o[k] = 0; });
    return o;
  }

  /** 空の累積記録（すべて0） */
  function empty() {
    return {
      wins: 0,
      winsByFormat: zeros(['duel', 'triple', 'tag']),
      duelWinsByCpu: zeros(CPU_LEVELS),
      totalHits: 0,
      maxCombo: 0,
      totalPairs: 0,
      totalGuardBlocks: 0,
      totalKnockouts: 0,
      specials: zeros(SPECIAL_KEYS),
      challenges: zeros(CHALLENGE_KEYS)
    };
  }

  function isMaxCpu(p) {
    return p.type === 'cpu' && String(p.level) === 'MAX';
  }

  /**
   * 対戦の成果。本人（タッグ戦はチーム）の勝敗がまだ決まっていなければ null。
   *   2人・3人：決着、または本人が脱落した時点で確定（残りのCPUどうしの結果は影響しない）
   *   タッグ戦：チームの勝敗が決まった時点で確定（本人が脱落しても、味方が生存していれば null）
   */
  function evaluate(game, humanId) {
    const id = humanId || 0;
    if (!game || !game.players || !game.players[id]) return null;
    const over = game.phase === S4.GAME_PHASE.GAME_OVER && !!game.result;
    const tag = game.isTeamBattle();
    if (!over && (tag || !game.players[id].eliminated)) return null;
    const res = over ? game.result : null;
    const me = over ? res.players[id] : game.players[id];
    const st = me.stats; // 本人の統計だけを使う（味方CPUの成果は含めない）
    const won = over && !!me.won;
    const d = {
      won: won,
      format: FORMAT_OF[game.rule.battleType],
      duelCpu: null,
      hits: st.hits,
      // 最高コンボは「初心者・基本ルール」と「Secret5」で別々に記録する（2.4.1。2.4.0 は Secret5 を記録しなかった）。
      // ルールは対戦を作ったときに決まったもの（game.rule）を使う
      maxCombo: game.rule.difficulty === 'secret5' ? 0 : st.maxCombo,
      maxComboSecret5: game.rule.difficulty === 'secret5' ? st.maxCombo : 0,
      pairs: st.pairs,
      guardBlocks: st.guardSuccesses,
      knockouts: st.knockouts,
      specials: zeros(SPECIAL_KEYS),
      challenges: zeros(CHALLENGE_KEYS)
    };
    d.specials.doubleKnockout = S4.countDoubleKnockouts(over ? res.eliminationOrder : game.eliminationOrder, id);
    if (!won) return d;

    const Sp = S4.Special;
    const flag = function (v) { return v ? 1 : 0; };
    d.specials.perfectWin = flag(Sp.isPerfect(res));
    d.specials.miracleWin = flag(Sp.isMiracle(res));
    d.specials.giantKilling = flag(Sp.isGiantKilling(res, { solo: true })); // 対象のモードは必ず人間1人
    d.specials.teamPerfectWin = flag(Sp.isTeamPerfect(res));
    d.specials.teamMiracleWin = flag(Sp.isTeamMiracle(res));
    d.specials.teamComeback = flag(Sp.isTeamComeback(res));

    const foes = res.players.filter(function (p) { return p.id !== id && (!tag || p.teamId !== me.teamId); });
    const allMax = foes.length > 0 && foes.every(isMaxCpu);
    if (d.format === 'duel') {
      if (foes[0].type === 'cpu') d.duelCpu = String(foes[0].level);
      // 実績「真の完全勝利」：基本ルールだけ（初心者ルール・Secret5 は数えない）
      d.challenges.perfectVsMaxWins = flag(allMax && d.specials.perfectWin && game.rule.difficulty === 'basic');
    } else if (d.format === 'triple') {
      d.challenges.tripleMaxWins = flag(allMax);
    } else {
      d.challenges.tagVsDoubleMaxWins = flag(allMax);
    }
    return d;
  }

  function add(o, k, n) {
    o[k] = Math.min(Number.MAX_SAFE_INTEGER, o[k] + n);
  }

  /** 成果を累積記録に加える（r を書き換えて返す） */
  function apply(r, d) {
    if (d.won) {
      add(r, 'wins', 1);
      add(r.winsByFormat, d.format, 1);
      if (d.duelCpu != null && d.duelCpu in r.duelWinsByCpu) add(r.duelWinsByCpu, d.duelCpu, 1);
    }
    add(r, 'totalHits', d.hits);
    add(r, 'totalPairs', d.pairs);
    add(r, 'totalGuardBlocks', d.guardBlocks);
    add(r, 'totalKnockouts', d.knockouts);
    r.maxCombo = Math.min(MAX_COMBO, Math.max(r.maxCombo, d.maxCombo));
    // Secret5 の最高コンボは、1回でも記録したときだけ項目を付ける（これまでの記録・引き継ぎコードの形を変えない。2.4.1）
    const s5 = Math.min(MAX_COMBO_SECRET5, d.maxComboSecret5 || 0);
    if (s5 > (r.maxComboSecret5 || 0)) r.maxComboSecret5 = s5;
    SPECIAL_KEYS.forEach(function (k) { add(r.specials, k, d.specials[k]); });
    CHALLENGE_KEYS.forEach(function (k) { add(r.challenges, k, d.challenges[k]); });
    return r;
  }

  let seq = 0;
  /** 対戦ごとの記録の管理。モードは対戦を作ったときのものを使う（あとで画面が変わっても影響しない） */
  function createSession(mode, game) {
    seq++;
    return { id: 'm' + seq, mode: mode, eligible: ELIGIBLE_MODES.indexOf(mode) >= 0, game: game, done: false };
  }

  /**
   * 勝敗が確定していれば記録する。同じ session では1回だけ（再描画・観戦・スキップ・連打でも二重に加算しない）。
   * @param {object} store S4.RecordsStore
   * @param {object|function():object} ctx 実績の判定に使う攻略記録（S4.Achievements.context）
   * @returns {null|{won, newIds, saved}}
   */
  function finalize(session, game, store, ctx) {
    if (!session || session.done || !session.eligible || session.game !== game) return null;
    const d = evaluate(game, 0);
    if (!d) return null;
    session.done = true;
    const r = store.commitBattle(d, typeof ctx === 'function' ? ctx() : ctx);
    return Object.assign({ won: d.won }, r);
  }

  S4.Records = {
    ELIGIBLE_MODES: ELIGIBLE_MODES,
    CPU_LEVELS: CPU_LEVELS,
    SPECIAL_KEYS: SPECIAL_KEYS,
    CHALLENGE_KEYS: CHALLENGE_KEYS,
    MAX_COMBO: MAX_COMBO,
    MAX_COMBO_SECRET5: MAX_COMBO_SECRET5,
    empty: empty,
    evaluate: evaluate,
    apply: apply,
    createSession: createSession,
    finalize: finalize
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
