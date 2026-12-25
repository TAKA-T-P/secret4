/* =========================================================
 * SECRET 4 - gauntlet.js（Ver.2.3.1）
 * 勝ち抜きバトルの進行（DOMに依存しない）。
 *
 * - 解放条件：STAGE EX をクリア（名探偵への道の攻略記録 secret4.mission.v2 を読むだけ。書き込みはしない）。
 * - 全4回戦。1回でも負けたら終わり（コンティニューなし）。
 *     1回戦：2人対戦・初心者ルール（相手1人）
 *     2回戦：4人タッグ戦・基本ルール（相手2人。味方は1回戦で戦ったCPU）
 *     3回戦：3人対戦・基本ルール（相手2人）
 *     決勝戦：2人対戦・基本ルール（相手1人）
 * - 6枚のキャラカード（6人のCPU）を挑戦の最初にシャッフルして裏向きに並べ、対戦の前にめくって相手を決める。
 *   一度めくったカードは表向きのまま残り、同じ相手と2回は戦わない（4回戦で6人と1回ずつ戦う）。
 * - 挑戦の状態は保存しない（ページを開き直したら終わり）。優勝の記録は実績「グランドチャンピオン」（H07）だけ。
 * - 抽選の乱数はゲーム・CPUの乱数とは別（対戦の展開には影響しない）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 各回戦。draws：めくるキャラカードの枚数。ally：1回戦の相手を味方にする */
  const ROUNDS = [
    { id: 1, label: '1回戦', playerCount: 2, difficulty: 'basic', draws: 1, format: '2人対戦', rule: '基本ルール' }, // 2.4.1：初心者ルール→基本ルール
    { id: 2, label: '2回戦', playerCount: 4, difficulty: 'basic', draws: 2, ally: true, format: '4人対戦（タッグ戦）', rule: '基本ルール' },
    { id: 3, label: '3回戦', playerCount: 3, difficulty: 'basic', draws: 2, format: '3人対戦', rule: '基本ルール' },
    { id: 4, label: '決勝戦', playerCount: 2, difficulty: 'secret5', draws: 1, final: true, format: '2人対戦', rule: 'Secret5' } // 2.4.1：基本ルール→Secret5
  ];
  const LEVELS = ['1', '2', '3', '4', '5', 'MAX'];

  /** 解放されているか（STAGE EX をクリア済み） */
  function unlocked() {
    if (!S4.MissionStore || S4.MISSION_EX_ID == null) return false;
    try {
      return !!S4.MissionStore.progress().cleared[S4.MISSION_EX_ID];
    } catch (e) {
      return false;
    }
  }

  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /**
   * 新しい挑戦。
   * cards：6枚のキャラカードの並び（各要素はCPUのレベル）。opened：めくったカードの位置（めくった順）。
   * opponents[r]：r 回戦の相手のレベル（めくった順）。status：'draw'（相手を決める）／'ready'（対戦前）／'cleared'／'lost'
   */
  function create(rng) {
    return {
      cards: shuffle(LEVELS, rng || Math.random),
      opened: [],
      round: 0,
      opponents: [[]],
      status: 'draw',
      wins: 0
    };
  }

  function round(run) { return ROUNDS[run.round]; }

  /** 今の回戦であと何枚めくるか */
  function drawsLeft(run) {
    if (run.status !== 'draw') return 0;
    return round(run).draws - run.opponents[run.round].length;
  }

  /** キャラカードをめくる（pos は並びの位置）。めくれないときは { ok:false } */
  function draw(run, pos) {
    if (run.status !== 'draw' || drawsLeft(run) <= 0) return { ok: false, reason: 'not-drawing' };
    if (!(pos >= 0 && pos < run.cards.length) || run.opened.indexOf(pos) >= 0) return { ok: false, reason: 'already-open' };
    run.opened.push(pos);
    const level = run.cards[pos];
    run.opponents[run.round].push(level);
    if (drawsLeft(run) === 0) run.status = 'ready';
    return { ok: true, level: level, done: run.status === 'ready' };
  }

  /** 今の回戦の味方（2回戦だけ。1回戦の相手） */
  function allyOf(run) {
    return round(run).ally ? run.opponents[0][0] : null;
  }

  /** そのカードが今の回戦でめくったものか（表示用） */
  function isCurrent(run, pos) {
    const n = run.opponents[run.round].length;
    const k = run.opened.indexOf(pos);
    return k >= 0 && k >= run.opened.length - n;
  }

  /**
   * 今の回戦の対戦設定（main.js の createGame に渡す形）。人間は 1P（♠）。
   *   タッグ戦：1P♠・3P♣が BLACK TEAM（3P＝味方）、2P♥・4P♦が RED TEAM（相手2人）
   *   3人対戦：2P♥・3P♦が相手。2人対戦：2P♥が相手
   */
  function settings(run, playerName) {
    const r = round(run);
    const opp = run.opponents[run.round];
    let levels;
    if (r.playerCount === 4) levels = [null, opp[0], allyOf(run), opp[1]];
    else levels = [null].concat(opp);
    return {
      mode: 'cpu',
      playerCount: r.playerCount,
      difficulty: r.difficulty,
      firstPlayer: 'random',
      names: [playerName || 'YOU', '', '', ''],
      levels: levels
    };
  }

  /** 対戦の結果を反映する。人間（タッグ戦は人間のチーム）が勝てば次の回戦へ。'next'／'champion'／'lost' */
  function finish(run, won) {
    if (run.status !== 'ready') return null;
    if (!won) {
      run.status = 'lost';
      return 'lost';
    }
    run.wins++;
    if (round(run).final) {
      run.status = 'cleared';
      return 'champion';
    }
    run.round++;
    run.opponents.push([]);
    run.status = 'draw';
    return 'next';
  }

  /** 勝敗確定時のスナップショットで、人間（1P）が勝ったか（タッグ戦はチームの勝利） */
  function humanWon(game) {
    const res = game && game.result;
    return !!(res && res.players[0] && res.players[0].won);
  }

  S4.Gauntlet = {
    ROUNDS: ROUNDS,
    LEVELS: LEVELS,
    unlocked: unlocked,
    create: create,
    round: round,
    drawsLeft: drawsLeft,
    draw: draw,
    allyOf: allyOf,
    isCurrent: isCurrent,
    settings: settings,
    finish: finish,
    humanWon: humanWon
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
