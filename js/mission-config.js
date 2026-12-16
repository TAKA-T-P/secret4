/* =========================================================
 * SECRET 4 - mission-config.js
 * ミッションモード「名探偵への道 ～消えた4つの秘宝～」の定義データ。DOMに依存しない。
 *   章・ステージ（通常18＋EX）・特別ミッション・アイテム（手がかり）・探偵ランク
 *
 * ステージのCPUレベル・人数・ルール・先攻は固定。
 * Ver.2.0.1：STAGE 8 の特別ミッションを 2 COMBO 以上、STAGE 14 を成功率75％以上に緩和。タッグ戦の防御ミッションを
 * チームの手札3枚以上に統一。EXステージを3人個人戦（YOU 対 Lv.MAX×2）に変更。
 * Ver.2.0.0：4人ステージ（9・15・18）は2対2のタッグ戦。人間は1P・♠（BLACK TEAM）で固定し、
 * 味方CPUは3P・♣、敵CPUは2P・♥と4P・♦に置く。座席（プレイヤー番号・チーム・役割・CPUレベル）は
 * seats で明示的に管理し、cpuLevels（2P以降のプレイヤー番号順）は seats から作る。対戦そのものは既存のCPU対戦
 * （S4.Game・S4.buildLineup・CPUの思考）をそのまま使い、CPUの強さは変更しない。
 * 難易度は既存の値（'beginner'／'basic'）、CPUレベルは既存の文字列（'1'～'5'・'MAX'）を使う。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** EXステージのID（通常ステージ 1～18 と重複しない固定値） */
  const EX_ID = 'EX';

  /** 章（担当キャラクターは既存のCPUキャラクター：レベルで参照） */
  S4.MISSION_CHAPTERS = [
    { id: 1, title: '推理のはじまり', level: '1', stages: [1, 2, 3] },
    { id: 2, title: '小さな手がかり', level: '2', stages: [4, 5, 6] },
    { id: 3, title: '知恵比べ', level: '3', stages: [7, 8, 9] },
    { id: 4, title: '冷静なる推理', level: '4', stages: [10, 11, 12] },
    { id: 5, title: '名探偵の試練', level: '5', stages: [13, 14, 15] },
    { id: 6, title: '究極の頭脳戦', level: 'MAX', stages: [16, 17, 18] }
  ];

  function st(id, chapter, name, difficulty, cpuLevels, special, message, extra) {
    return Object.assign({
      id: id,
      chapter: chapter,
      name: name,
      playerCount: cpuLevels.length + 1,
      difficulty: difficulty, // 'beginner'（初心者）／'basic'（基本）
      cpuLevels: cpuLevels, // 2P以降のCPUのレベル（プレイヤー番号順）
      firstPlayer: id === 1 ? 0 : 'random', // STAGE 1 のみ人間（1P）が先攻
      battleType: S4.RULES_BY_PLAYER_COUNT[cpuLevels.length + 1].battleType, // duel／free／tag
      seats: null, // タッグ戦のみ：座席の明示（tagSt を参照）
      specialMission: special,
      message: message, // ステージ詳細に表示する挑戦メッセージ（話者は先頭のCPU。タッグ戦は味方CPU）
      storyId: typeof id === 'number' ? 'stage' + String(id).padStart(2, '0') : 'exclear',
      rewardItemId: null
    }, extra || {});
  }

  /**
   * タッグ戦のステージ。ally：味方CPU（3P・♣）のレベル、enemies：敵CPU（2P・♥、4P・♦）のレベル。
   * seats はプレイヤー番号順（0：1P ♠ 人間／1：2P ♥ 敵／2：3P ♣ 味方／3：4P ♦ 敵）。
   */
  function tagSt(id, chapter, name, ally, enemies, special, message, extra) {
    const seats = [
      { id: 0, type: 'human', level: null, team: 'black', role: 'self' },
      { id: 1, type: 'cpu', level: enemies[0], team: 'red', role: 'enemy' },
      { id: 2, type: 'cpu', level: ally, team: 'black', role: 'ally' },
      { id: 3, type: 'cpu', level: enemies[1], team: 'red', role: 'enemy' }
    ];
    // 座席とチーム定義（config.js の S4.TEAMS）の対応を確認する
    seats.forEach(function (s) {
      const t = S4.getTeam(s.team);
      if (!t || t.members.indexOf(s.id) < 0) throw new Error('mission seat/team mismatch: ' + id);
    });
    const levels = seats.slice(1).map(function (s) { return s.level; });
    return Object.assign(st(id, chapter, name, 'basic', levels, special, message, extra), { seats: seats });
  }

  /**
   * 特別ミッションの種類
   *   hits：攻撃成功数／maxCombo：最大コンボ数／pairs：獲得ペア数／
   *   accuracy：攻撃成功率（％。攻撃3回以上が必要）／knockouts：撃破人数／perfectWin：PERFECT WIN
   *   タッグ戦（チーム合計）：teamHits：攻撃成功数の合計／teamMaxCombo：メンバーの最大コンボの最大値／
   *   teamKnockouts：攻撃で撃破した人数の合計（ペナルティでの脱落は含まない）／teamRemainingCards：勝敗確定時の裏向きカード合計
   */
  S4.MISSION_STAGES = [
    st(1, 1, 'はじめての推理', 'beginner', ['1'], { type: 'hits', target: 2 }, 'よろしくね！ ぼく、がんばって推理するよ！'),
    st(2, 1, '秘密を見破れ', 'basic', ['1'], { type: 'maxCombo', target: 2 }, 'こんどはもっと数字が多いよ。負けないぞ！'),
    st(3, 1, '見習い探偵トリオ', 'basic', ['1', '1'], { type: 'hits', target: 3 }, 'みんなで推理バトルだ！ わくわくするね！', { rewardItemId: 'clue_spade' }),
    st(4, 2, '小さな手がかり', 'beginner', ['2'], { type: 'pairs', target: 1 }, '小さなヒントも見のがさないでね。'),
    st(5, 2, '記憶の勝負', 'basic', ['2'], { type: 'accuracy', target: 50 }, 'めくったカード、ちゃんと覚えてる？'),
    st(6, 2, '三つ巴の推理戦', 'basic', ['1', '2'], { type: 'hits', target: 4 }, '3人の勝負、だれが勝つかな？', { rewardItemId: 'clue_heart' }),
    st(7, 3, '知恵比べ', 'beginner', ['3'], { type: 'accuracy', target: 55 }, 'さて、君の推理力を見せてもらおうか。'),
    st(8, 3, 'ベテランの実力', 'basic', ['3'], { type: 'maxCombo', target: 2 }, '面白い勝負になりそうだ。'),
    tagSt(9, 3, '探偵たちの集い', '1', ['2', '3'], { type: 'teamHits', target: 4 }, 'ぼくもいっしょに戦うよ！ 2人で力を合わせよう！', { rewardItemId: 'clue_club' }),
    st(10, 4, '鋭い観察眼', 'beginner', ['4'], { type: 'pairs', target: 1 }, 'わずかな手がかりも見逃すな。'),
    st(11, 4, '冷静なる判断', 'basic', ['4'], { type: 'accuracy', target: 60 }, 'あせりは推理をくもらせる。冷静にいこう。'),
    st(12, 4, '敏腕探偵バトル', 'basic', ['3', '4'], { type: 'knockouts', target: 1 }, '油断はしない。全力で来い。', { rewardItemId: 'clue_diamond' }),
    st(13, 5, '完全記憶への挑戦', 'beginner', ['5'], { type: 'maxCombo', target: 2 }, '一度見たものは、忘れないよ。'),
    st(14, 5, '名探偵との対決', 'basic', ['5'], { type: 'accuracy', target: 65 }, '君の推理、楽しみにしていたよ。'),
    tagSt(15, 5, '強者たちの推理戦', '3', ['4', '5'], { type: 'teamKnockouts', target: 2 }, '今回は君の味方だ。2人の推理で強者たちを打ち破ろう。', { rewardItemId: 'secret_key' }),
    st(16, 6, '最強のライバル', 'beginner', ['MAX'], { type: 'accuracy', target: 70 }, 'ようこそ。君の力を確かめさせてもらおう。'),
    st(17, 6, '究極の一騎打ち', 'basic', ['MAX'], { type: 'maxCombo', target: 3 }, '手加減はしない。これが最後の一騎打ちだ。'),
    tagSt(18, 6, 'シークレットマスター', '5', ['MAX', 'MAX'], { type: 'teamMaxCombo', target: 3 }, '最後の推理バトルだね。一緒に真実へたどり着こう。', { rewardItemId: 'case_solved' }),
    // EX（Ver.2.0.1）：3人個人戦。1P ♠ YOU、2P ♥ ファントム Lv.MAX、3P ♦ ファントム Lv.MAX（CPUどうしも攻撃し合う）
    // 特別ミッション：Ver.2.1.0 で「自分の攻撃でCPUを2人撃破」から「4 COMBO以上」に変更（自分のコンボだけを数える）
    st(EX_ID, 'EX', '最強探偵決定戦', 'basic', ['MAX', 'MAX'], { type: 'maxCombo', target: 4 }, '2人の最強探偵を相手に、究極の推理バトルに挑め！', { rewardItemId: 'extra_trophy' })
  ];
  S4.MISSION_EX_ID = EX_ID;

  /**
   * 共通の防御ミッションに必要な残り枚数（勝敗確定時の裏向きカード）。表示・判定・検証ツールはすべてこの値を使う。
   *   individual：個人戦（自分の手札）／tag：タッグ戦（チームの合計。Ver.2.0.1 で4枚から3枚に変更）
   */
  S4.MISSION_DEFENSE_TARGETS = { individual: 2, tag: 3 };
  S4.MISSION_DEFENSE_MIN = S4.MISSION_DEFENSE_TARGETS.individual;
  S4.MISSION_TEAM_DEFENSE_MIN = S4.MISSION_DEFENSE_TARGETS.tag;
  /**
   * ミッション条件の改定番号（攻略記録の ruleVersion とは別。アップデート案内の表示判定に使う）。
   * 2.0.1：STAGE 8・14・EX とタッグ戦の防御ミッションを変更。
   */
  S4.MISSION_REVISION = '2.0.1';
  /** 攻撃成功率ミッションに必要な最低攻撃回数 */
  S4.MISSION_ACCURACY_MIN_ATTACKS = 3;

  /**
   * アイテム（手がかり）。clue:true の4枚が「発見した手がかり ○／4」に数えられる。
   * 文章は獲得するまで表示しない。対戦中の特殊能力はない。
   */
  S4.MISSION_ITEMS = [
    { id: 'clue_spade', name: 'スペードの紙切れ', icon: '♠', suit: 'spade', color: 'blue', clue: true, text: '見たものを、忘れるな。', stageId: 3 },
    { id: 'clue_heart', name: 'ハートの紙切れ', icon: '♥', suit: 'heart', color: 'red', clue: true, text: '恐れずに、一歩を踏み出せ。', stageId: 6 },
    { id: 'clue_club', name: 'クラブの紙切れ', icon: '♣', suit: 'club', color: 'green', clue: true, text: '手がかりを、論理でつなげ。', stageId: 9 },
    { id: 'clue_diamond', name: 'ダイヤの紙切れ', icon: '♦', suit: 'diamond', color: 'gold', clue: true, text: '進むべきか、退くべきかを見極めよ。', stageId: 12 },
    { id: 'secret_key', name: '秘密の部屋への鍵', icon: '🔑', clue: false, text: '真実への扉を開く鍵。', stageId: 15 },
    { id: 'case_solved', name: '事件解決の証', icon: '👑', clue: false, text: '4つの秘密を解き明かした名探偵の証。', stageId: 18 },
    { id: 'extra_trophy', name: '究極の推理戦の証', icon: '🏆', clue: false, text: '2人の最強探偵との推理戦を制した証。', stageId: EX_ID },
    // レジェンドマスター（通常ステージの★54個）で獲得。獲得するまでは事件ファイルに枠も出さない（Ver.2.3.0）
    { id: 'legend_diamond', name: 'レジェンドダイヤ', icon: '💎', clue: false, legend: true, text: 'すべてのミッションを達成した伝説の探偵の証。', stageId: null }
  ];

  /** 探偵ランク（ミッションモード内のランク。章の勝利クリアで昇格、全54★でレジェンドマスター） */
  S4.MISSION_RANKS = [
    { rank: 1, icon: '🔰', name: '探偵見習い', cond: '初期ランク' },
    { rank: 2, icon: '🔍', name: '新人探偵', cond: '第1章クリア' },
    { rank: 3, icon: '🎩', name: '一人前探偵', cond: '第2章クリア' },
    { rank: 4, icon: '🔎', name: 'ベテラン探偵', cond: '第3章クリア' },
    { rank: 5, icon: '🛡️', name: '敏腕探偵', cond: '第4章クリア' },
    { rank: 6, icon: '🏅', name: '名探偵', cond: '第5章クリア' },
    { rank: 7, icon: '👑', name: 'シークレットマスター', cond: '第6章クリア' },
    { rank: 8, icon: '💎', name: 'レジェンドマスター', cond: '通常18ステージの★54個' }
  ];

  /** 4つの秘宝（エンディングで表示。色は既存のプレイヤーカラー） */
  S4.MISSION_TREASURES = [
    { suit: 'spade', icon: '♠', color: 'blue', name: '蒼の秘宝', power: '記憶する力', text: '得られた情報を忘れずに覚える。' },
    { suit: 'heart', icon: '♥', color: 'red', name: '紅の秘宝', power: '挑戦する勇気', text: '失敗を恐れず、一歩を踏み出す。' },
    { suit: 'club', icon: '♣', color: 'green', name: '翠の秘宝', power: '論理的な推理力', text: '手がかりをつなぎ、答えを導く。' },
    { suit: 'diamond', icon: '♦', color: 'gold', name: '金の秘宝', power: '判断する知恵', text: '攻めるべきか、守るべきかを見極める。' }
  ];

  /** 完全制覇（レジェンドマスター）で表示するCPUキャラクターのメッセージ（レベル → 文言） */
  S4.MISSION_LEGEND_MESSAGES = {
    1: 'すごい！ ぼくもきみみたいになりたいな！',
    2: 'すべての秘密を見つけたんだね！',
    3: '君の推理力には脱帽だよ。',
    4: '見事な判断力だ。',
    5: 'これまでの努力が実を結んだね。',
    MAX: '君こそ、伝説の名探偵だ。'
  };

  /** ミッションモードの人間プレイヤーの表示名（通常対戦の名前設定は変更しない） */
  S4.MISSION_PLAYER_NAME = 'YOU';
})(typeof globalThis !== 'undefined' ? globalThis : window);
