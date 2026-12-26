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
    version: '2.4.1'
  };

  /** 手札の枚数（初心者ルール・基本ルール。Secret5 は5枚：ルールの handSize を使う） */
  S4.HAND_SIZE = 4;

  /** プレイヤーごとのマーク・テーマカラー（将来4人まで使用） */
  S4.SUITS = [
    { key: 'spade', symbol: '♠', label: 'スペード', color: 'blue', hex: '#4c8dff' },
    { key: 'heart', symbol: '♥', label: 'ハート', color: 'red', hex: '#ff5470' },
    { key: 'club', symbol: '♣', label: 'クラブ', color: 'green', hex: '#33c482' },
    { key: 'diamond', symbol: '♦', label: 'ダイヤ', color: 'gold', hex: '#f2b830' }
  ];

  S4.DIFFICULTY = { BEGINNER: 'beginner', BASIC: 'basic', SECRET5: 'secret5' };
  /** 対戦設定で選べるルール（Secret5 は CPU対戦・みんなで対戦だけ。2.4.0） */
  S4.DIFFICULTIES = ['beginner', 'basic', 'secret5'];

  S4.DIFFICULTY_INFO = {
    beginner: { label: '初心者ルール', comment: 'はじめて遊ぶ人におすすめ！' },
    basic: { label: '基本ルール', comment: '記憶と推理で真剣勝負！' },
    secret5: { label: 'Secret5', comment: '5枚の秘密を守りながら、キングの力で相手の秘密を見破ろう！' }
  };

  /**
   * 人数別ルール（Ver.2.0.0）。maxNumber = 使用する数字の最大値（1～maxNumber）。
   * 場札はプレイヤーごと（マークごと）の列に分かれる。1列の枚数 = maxNumber − 手札枚数。
   *   battleType  duel（1対1）／free（3人の個人戦）／tag（2対2のタッグ戦）
   *   suits       使用するマーク（配列の順番 = プレイヤー番号）
   * Secret5（2.4.0）：手札5枚（handSize）＋各列に K を1枚（king）。K のペアの最初の攻撃は数字2つまで（kingGuessLimit）。
   *   3人対戦の Secret5 は 1～10（2.4.1。それまでは 1～9）。
   * firstTurnNoCombo（3人対戦。2.4.1）：先攻（1番手）は最初のターンだけ連続攻撃できない（手番順の有利不利をやわらげる）。
   */
  const SECRET5 = function (maxNumber) { return { maxNumber: maxNumber, handSize: 5, king: true, kingGuessLimit: 2 }; };
  S4.RULES_BY_PLAYER_COUNT = {
    2: { battleType: 'duel', suits: ['spade', 'heart'], beginner: { maxNumber: 8 }, basic: { maxNumber: 10 }, secret5: SECRET5(10) },
    3: { battleType: 'free', suits: ['spade', 'heart', 'diamond'], firstTurnNoCombo: true, beginner: { maxNumber: 8 }, basic: { maxNumber: 9 }, secret5: SECRET5(10) },
    4: { battleType: 'tag', suits: ['spade', 'heart', 'club', 'diamond'], beginner: { maxNumber: 8 }, basic: { maxNumber: 9 }, secret5: SECRET5(9) }
  };

  /** 対戦形式の表示名 */
  S4.BATTLE_TYPES = {
    duel: { label: '1対1の推理バトル', short: '個人戦' },
    free: { label: '三つ巴の推理バトル', short: '個人戦' },
    tag: { label: '2対2のタッグバトル', short: 'タッグ戦' }
  };

  /**
   * タッグ戦のチーム。members はプレイヤー番号（1P♠・3P♣ が BLACK、2P♥・4P♦ が RED。味方どうしが向かい合う）。
   * color はチームカラー（プレイヤーのマーク別カラーとは別に管理する）。
   */
  S4.TEAMS = [
    { id: 'black', label: 'BLACK TEAM', labelJa: '黒チーム', color: 'navy', hex: '#5b7cff', members: [0, 2] },
    { id: 'red', label: 'RED TEAM', labelJa: '赤チーム', color: 'crimson', hex: '#ff4d6a', members: [1, 3] }
  ];
  S4.getTeam = function getTeam(id) {
    return S4.TEAMS.find(function (t) { return t.id === id; }) || null;
  };
  S4.otherTeamId = function otherTeamId(id) {
    return id === 'black' ? 'red' : 'black';
  };

  /** 終盤戦（FINAL PHASE）の条件。タッグ戦：どちらかのチームの裏向きの合計がこの枚数以下 */
  S4.CLIMAX_RULES = { teamRemaining: 2 };

  /** 選択可能な人数 */
  S4.SUPPORTED_PLAYER_COUNTS = [2, 3, 4];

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
  // 表示順：CPU対戦・みんなで対戦 → 名探偵への道（横いっぱい）→ 探偵ファイル（2.2.0）・あそびかた・設定。sub がない項目は名前だけ表示
  S4.TITLE_MENU = [
    { id: 'cpu', label: 'CPU対戦', sub: '1人でCPUに挑戦！', enabled: true },
    { id: 'versus', label: 'みんなで対戦', sub: '1台で遊べる2～4人対戦', enabled: true },
    { id: 'mission', label: '名探偵への道', caseTitle: '消えた4つの秘宝', enabled: true },
    { id: 'detective', label: '探偵ファイル', enabled: true },
    { id: 'howto', label: 'あそびかた', enabled: true },
    { id: 'settings', label: '設定', enabled: true }
  ];

  /**
   * 人数・難易度からルールを生成する（ルールの値はすべてここから取得する）。
   *   fieldCardsPerPlayer  1人分（1列）の場札の枚数
   *   fieldCardCount       場札の総枚数（centerCount は旧名の別名）
   *   memoryRule           神経衰弱の2枚目の条件：differentRow（異なる列）／differentTeam（異なるチーム）
   *   maxCombo             理論上の最大コンボ数（相手の裏向きカードの合計）
   *   kingRule             K のカードを使うか（Secret5 だけ。2.4.0）。各列の場札に「K」が1枚加わる
   *   kingGuessLimit       K のペアを揃えたターンの最初の攻撃で、1枚のカードに宣言できる数字の数（K を使わないルールは0）
   *   firstTurnNoCombo     先攻（1番手）は最初のターンだけ連続攻撃できない（3人対戦の全ルール。2.4.1）
   * K を使うかはルール（difficulty）だけで決まる。2.3.2 のキングルールの ON/OFF（options.kingRule）は 2.4.0 で廃止し、渡されても使わない。
   */
  S4.getRule = function getRule(playerCount, difficulty) {
    const byCount = S4.RULES_BY_PLAYER_COUNT[playerCount];
    if (!byCount) throw new Error('Unsupported player count: ' + playerCount);
    const base = byCount[difficulty];
    if (!base) throw new Error('Unknown difficulty: ' + difficulty);
    const maxNumber = base.maxNumber;
    const numbers = [];
    for (let n = 1; n <= maxNumber; n++) numbers.push(n);
    const handSize = base.handSize || S4.HAND_SIZE;
    const king = !!base.king;
    const perPlayer = maxNumber - handSize + (king ? 1 : 0);
    const battleType = byCount.battleType;
    const tag = battleType === 'tag';
    const teams = tag ? S4.TEAMS.map(function (t) { return { id: t.id, members: t.members.slice() }; }) : null;
    const opponents = tag ? 2 : playerCount - 1;
    return {
      playerCount: playerCount,
      battleType: battleType,
      difficulty: difficulty,
      maxNumber: maxNumber,
      numbers: numbers,
      handSize: handSize,
      fieldCardsPerPlayer: perPlayer,
      fieldCardCount: perPlayer * playerCount,
      centerCount: perPlayer * playerCount,
      suits: byCount.suits.slice(),
      teams: teams,
      memoryRule: tag ? 'differentTeam' : 'differentRow',
      maxCombo: opponents * handSize,
      kingRule: king,
      kingGuessLimit: king ? base.kingGuessLimit : 0,
      firstTurnNoCombo: !!byCount.firstTurnNoCombo
    };
  };

  /**
   * K（キング）のカード（Secret5 専用。2.4.0）。
   *   value    K のカードの値（数字ではない。手札には入らない）
   * 宣言できる数字の数はルールの kingGuessLimit（Secret5 は2）。
   */
  S4.KING_RULE = { value: 'K' };
  S4.isKing = function isKing(v) { return v === S4.KING_RULE.value; };

  /** Secret5 の説明（対戦設定の「？」のポップアップ。ふりがなを付けて表示する。2.4.0） */
  S4.SECRET5_HELP = {
    lead: '手札が5枚になり、場札に「K（キング）」が加わる特別なルールです。',
    items: [
      '場札の各列に、Kのカードが1枚ずつ入ります。Kは手札にはえらべません。',
      'Kのペアをそろえると、そのターンの最初の攻撃だけ、1枚のカードに数字を2つまで言えます。両方はずれても、ガードでノーダメージです。'
    ],
    note: '（Secret5は、CPU対戦・みんなで対戦と、勝ち抜きバトルの決勝戦で遊べます。最高コンボは、初心者・基本ルールとは別に記録されます。）'
  };

  /** プレイヤー番号 → チームID（タッグ戦以外は null） */
  S4.teamOf = function teamOf(rule, playerId) {
    if (!rule || !rule.teams) return null;
    const t = rule.teams.find(function (x) { return x.members.indexOf(playerId) >= 0; });
    return t ? t.id : null;
  };

  S4.getSuit = function getSuit(key) {
    return S4.SUITS.find(function (s) { return s.key === key; }) || S4.SUITS[0];
  };

  /** 人数とプレイヤー番号からマーク（3人対戦の3Pは♦） */
  S4.suitFor = function suitFor(playerCount, playerId) {
    const byCount = S4.RULES_BY_PLAYER_COUNT[playerCount];
    return S4.getSuit(byCount ? byCount.suits[playerId] : S4.SUITS[playerId].key);
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
