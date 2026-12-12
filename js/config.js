/* =========================================================
 * SECRET 4 - config.js
 * ゲーム全体の定数・ルール設定。DOMに依存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  S4.APP = {
    name: 'シークレット4（フォー）',
    nameEn: 'SECRET 4',
    catchCopy: '記憶×推理×駆け引き ― 相手の秘密を見破れ！',
    version: '1.4.0'
  };

  /** 手札の枚数 */
  S4.HAND_SIZE = 4;

  /** プレイヤーごとのマーク・テーマカラー（将来4人まで使用） */
  S4.SUITS = [
    { key: 'spade', symbol: '♠', label: 'スペード', color: 'blue', hex: '#4c8dff' },
    { key: 'heart', symbol: '♥', label: 'ハート', color: 'red', hex: '#ff5470' },
    { key: 'club', symbol: '♣', label: 'クラブ', color: 'green', hex: '#33c482' },
    { key: 'diamond', symbol: '♦', label: 'ダイヤ', color: 'gold', hex: '#f2b830' }
  ];

  S4.DIFFICULTY = { BEGINNER: 'beginner', BASIC: 'basic' };

  S4.DIFFICULTY_INFO = {
    beginner: { label: '初心者ルール', comment: 'はじめて遊ぶ人におすすめ！' },
    basic: { label: '基本ルール', comment: '記憶力と推理力で真剣勝負！' }
  };

  /**
   * 人数別ルール。maxNumber = 使用する数字の最大値（1～maxNumber）。
   * 中央カード枚数 = 人数 × maxNumber − 人数 × 手札枚数 で自動計算する。
   */
  S4.RULES_BY_PLAYER_COUNT = {
    2: { beginner: { maxNumber: 9 }, basic: { maxNumber: 10 } },
    3: { beginner: { maxNumber: 7 }, basic: { maxNumber: 8 } },
    4: { beginner: { maxNumber: 6 }, basic: { maxNumber: 7 } }
  };

  /** 選択可能な人数 */
  S4.SUPPORTED_PLAYER_COUNTS = [2, 3, 4];

  /**
   * 中央カードの基本配置（人数 → 枚数 → 列×行）。
   * 3～4人対戦では、対戦開始時の画面の縦横比に合わせて列と行を入れ替えることがある。
   */
  S4.CENTER_LAYOUTS = {
    2: { 10: { cols: 5, rows: 2 }, 12: { cols: 4, rows: 3 } },
    3: { 9: { cols: 3, rows: 3 }, 12: { cols: 4, rows: 3 } },
    4: { 8: { cols: 4, rows: 2 }, 12: { cols: 4, rows: 3 } }
  };

  /**
   * 座席。rotation はそのプレイヤーのエリア全体の表示角度（1Pから見た画面の通常方向が基準、時計回り）。
   *   bottom 0° / left 90° / top 180° / right 270°
   * 配列の順番 = プレイヤー番号（0 = 1P）。
   */
  S4.SEATS = {
    2: [
      { position: 'bottom', rotation: 0 },
      { position: 'top', rotation: 180 }
    ],
    3: [
      { position: 'bottom', rotation: 0 },
      { position: 'top', rotation: 180 },
      { position: 'left', rotation: 90 }
    ],
    4: [
      { position: 'bottom', rotation: 0 },
      { position: 'left', rotation: 90 },
      { position: 'top', rotation: 180 },
      { position: 'right', rotation: 270 }
    ]
  };

  /** 物理的な座席の時計回りの順番（ターン順の決定に使用） */
  S4.SEAT_CLOCKWISE = ['bottom', 'left', 'top', 'right'];

  /** 座席の時計回り順に並べたプレイヤー番号の配列（ターン順） */
  S4.getTurnOrder = function getTurnOrder(playerCount) {
    return S4.SEATS[playerCount]
      .map(function (seat, i) { return { i: i, k: S4.SEAT_CLOCKWISE.indexOf(seat.position) }; })
      .sort(function (a, b) { return a.k - b.k; })
      .map(function (x) { return x.i; });
  };

  /** 演出時間（ミリ秒）。調整はここだけで行う。 */
  S4.TIMING = {
    MISMATCH_SHOW_MS: 2000, // ペア不成立時に2枚を見せる時間
    PAIR_SHOW_MS: 900, // ペア成立時にカードを見せる時間
    FLIP_MS: 420, // フリップアニメーション時間（CSSと合わせる）
    BATTLE_START_MS: 1600, // 対戦開始演出（SECRET BATTLE → BATTLE START！）の合計
    TURN_BANNER_MS: 900, // ターン切り替え演出
    BANNER_MS: 1100, // HIT / MISS などの表示時間
    GUARD_BANNER_MS: 1500,
    COMBO_BANNER_MS: 1000,
    PENALTY_RESULT_MS: 900,
    DECLARE_MS: 1000, // 多人数戦：攻撃内容を全員に見せる時間
    ELIMINATED_MS: 1500, // 脱落演出
    WIN_BUTTON_DELAY_MS: 2200, // 通常勝利の演出時間（「リザルトを見る」ボタンが出るまで）
    PERFECT_EXTRA_MS: 1000, // PERFECT WIN は通常勝利より長く表示
    ATTACK_FX_MS: 400, // 攻撃の光が対象カードへ移動する時間（多人数戦は攻撃宣言の時間内に表示）
    CLIMAX_MS: 1000 // 終盤戦突入（FINAL PHASE！）の表示時間
  };

  /** ゲーム進行状態 */
  S4.GAME_PHASE = Object.freeze({
    SETUP: 'setup',
    HAND_SELECTION: 'hand_selection',
    TURN_START: 'turn_start',
    MEMORY_FIRST: 'memory_first',
    MEMORY_SECOND: 'memory_second',
    MEMORY_RESULT: 'memory_result',
    ATTACK_TARGET: 'attack_target',
    ATTACK_NUMBER: 'attack_number',
    ATTACK_RESULT: 'attack_result',
    COMBO_CHOICE: 'combo_choice',
    PENALTY_SELECT: 'penalty_select',
    PENALTY_RESULT: 'penalty_result',
    TURN_END: 'turn_end',
    GAME_OVER: 'game_over'
  });

  S4.FIRST_PLAYER = { RANDOM: 'random' }; // それ以外はプレイヤー番号（0, 1, ...）

  S4.DEFAULT_SETTINGS = {
    playerCount: 2,
    difficulty: 'basic',
    firstPlayer: 'random',
    names: ['PLAYER 1', 'PLAYER 2', 'PLAYER 3', 'PLAYER 4'],
    types: ['human', 'human', 'human', 'human']
  };

  S4.NAME_MAX_LENGTH = 10;

  /** タイトルメニュー。将来の項目は enabled:false で追加していく。 */
  S4.TITLE_MENU = [
    { id: 'mission', label: '名探偵への道', caseTitle: '消えた4つの秘宝', sub: '「推理バトルに勝利し、事件の真相を解き明かせ！」', enabled: true },
    { id: 'cpu', label: 'CPU対戦', sub: '1人でCPUに挑戦！ 記憶力と推理力を試そう！', enabled: true },
    { id: 'versus', label: 'みんなで対戦', sub: '1台の端末で2～4人対戦！ CPUも参加できる！', enabled: true },
    { id: 'howto', label: 'あそびかた', sub: 'ルールを確認', enabled: true },
    { id: 'settings', label: '設定', sub: 'サウンド・演出など', enabled: true }
  ];

  /**
   * 人数・難易度からルールを生成する。
   * @returns {{playerCount:number,difficulty:string,maxNumber:number,numbers:number[],handSize:number,centerCount:number,centerLayout:{cols:number,rows:number}}}
   */
  S4.getRule = function getRule(playerCount, difficulty) {
    const byCount = S4.RULES_BY_PLAYER_COUNT[playerCount];
    if (!byCount) throw new Error('Unsupported player count: ' + playerCount);
    const base = byCount[difficulty];
    if (!base) throw new Error('Unknown difficulty: ' + difficulty);
    const maxNumber = base.maxNumber;
    const numbers = [];
    for (let n = 1; n <= maxNumber; n++) numbers.push(n);
    const handSize = S4.HAND_SIZE;
    const centerCount = playerCount * maxNumber - playerCount * handSize;
    let centerLayout = (S4.CENTER_LAYOUTS[playerCount] || {})[centerCount];
    if (!centerLayout) {
      const cols = Math.ceil(Math.sqrt(centerCount * 1.4));
      centerLayout = { cols: cols, rows: Math.ceil(centerCount / cols) };
    }
    return {
      playerCount: playerCount,
      difficulty: difficulty,
      maxNumber: maxNumber,
      numbers: numbers,
      handSize: handSize,
      centerCount: centerCount,
      centerLayout: { cols: centerLayout.cols, rows: centerLayout.rows }
    };
  };

  S4.getSuit = function getSuit(key) {
    return S4.SUITS.find(function (s) { return s.key === key; }) || S4.SUITS[0];
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
