/* =========================================================
 * SECRET 4 - achievement-config.js（Ver.2.2.0）
 * 実績コレクションの定義（全81種類。2.3.1 で H07 グランドチャンピオンを追加）。DOMに依存しない。
 *
 * - ID は保存データに使うため、今後のアップデートでも変更しない（名前・説明は変更してよい）。
 * - 件数（カテゴリー別・レアリティ別・全体）は、すべてこの定義から数える。画面に数を直接書かない。
 * - レアリティは獲得の難しさを表す飾りで、ゲーム内の効果はない。
 * condition.type（判定は achievements.js）
 *   wins／duelWins／tripleWins／tagWins／cpuWins（level）／hits／maxCombo／knockouts／pairs／guardBlocks／
 *   special（key）／challenge（key）：累積プレイ記録（secret4.records.v1）
 *   tutorial／chapter（chapter）／normalStars／exClear／allStars（通常＋EXの★）：既存のチュートリアル・攻略記録を直接参照
 *   rivals（wins）：1対1で wins 勝以上したCPUのレベルの数
 *   gauntlet：勝ち抜きバトルの優勝（優勝した対戦の記録のときだけ ctx.gauntletChampion が true。2.3.1）
 * icon：バッジのモチーフ（achievement-badge.js）。mark：バッジの下のリボンに入れる文字（同じモチーフの段階を区別する）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  S4.ACHIEVEMENT_CATEGORIES = [
    { id: 'wins', prefix: 'A', name: '勝利の記録', icon: '🏆' },
    { id: 'formats', prefix: 'B', name: '対戦形式の攻略', icon: '🃏' },
    { id: 'attack', prefix: 'C', name: '推理・連続攻撃・撃破', icon: '🔍' },
    { id: 'memory', prefix: 'D', name: '記憶・ガード', icon: '🛡️' },
    { id: 'rivals', prefix: 'E', name: 'ライバル攻略', icon: '🐉' },
    { id: 'specials', prefix: 'F', name: '特殊勝利・特殊攻撃', icon: '👑' },
    { id: 'mission', prefix: 'G', name: '名探偵への道', icon: '🗝️' },
    { id: 'ultimate', prefix: 'H', name: '究極の挑戦', icon: '💎' }
  ];

  /** レアリティ（下から順に難しい） */
  S4.ACHIEVEMENT_RARITIES = [
    { id: 'normal', code: 'N', label: 'NORMAL', ja: 'ノーマル' },
    { id: 'rare', code: 'R', label: 'RARE', ja: 'レア' },
    { id: 'super', code: 'SR', label: 'SUPER RARE', ja: 'スーパーレア' },
    { id: 'ultra', code: 'UR', label: 'ULTRA RARE', ja: 'ウルトラレア' },
    { id: 'legend', code: 'L', label: 'LEGEND', ja: 'レジェンド' }
  ];
  const RARITY = {};
  S4.ACHIEVEMENT_RARITIES.forEach(function (r) { RARITY[r.code] = r.id; });
  const CATEGORY = {};
  S4.ACHIEVEMENT_CATEGORIES.forEach(function (c) { CATEGORY[c.prefix] = c.id; });

  /** a(ID, 名前, レアリティ, 説明, 判定条件, モチーフ, リボンの文字, カテゴリー)。カテゴリーは、IDの頭文字と違うところに置くときだけ書く（IDは変えない） */
  function a(id, name, code, description, condition, icon, mark, category) {
    return {
      id: id,
      category: category || CATEGORY[id.charAt(0)],
      name: name,
      description: description,
      rarity: RARITY[code],
      icon: icon,
      mark: mark == null ? '' : String(mark),
      condition: condition
    };
  }
  const c = function (type, target, extra) { return Object.assign({ type: type, target: target }, extra || {}); };
  const cpu = function (level, target) { return c('cpuWins', target, { level: level }); };
  const sp = function (key, target) { return c('special', target, { key: key }); };
  const ch = function (key, target) { return c('challenge', target, { key: key }); };

  S4.ACHIEVEMENTS = [
    /* ---------- A. 勝利の記録 ---------- */
    a('A01', '探偵の第一歩', 'N', '対戦に初めて勝利する', c('wins', 1), 'trophy', 1),
    a('A02', '勝利への道', 'N', '合計3勝する', c('wins', 3), 'trophy', 3),
    a('A03', '勝利を重ねて', 'N', '合計5勝する', c('wins', 5), 'trophy', 5),
    a('A04', '勝利を呼ぶ探偵', 'R', '合計10勝する', c('wins', 10), 'trophy', 10),
    a('A05', '勝利の達人', 'R', '合計20勝する', c('wins', 20), 'trophy', 20),
    a('A06', '百戦錬磨の探偵', 'SR', '合計30勝する', c('wins', 30), 'trophy', 30),
    a('A07', '勝利のマスター', 'UR', '合計50勝する', c('wins', 50), 'trophy', 50),
    a('A08', '伝説の探偵', 'L', '合計100勝する', c('wins', 100), 'trophy', 100),

    /* ---------- B. 対戦形式の攻略 ---------- */
    a('B01', '一騎打ちの勝者', 'N', '2人対戦で1勝する', c('duelWins', 1), 'duel', 1),
    a('B02', '一騎打ちの達人', 'R', '2人対戦で10勝する', c('duelWins', 10), 'duel', 10),
    a('B03', '一騎打ちの覇者', 'SR', '2人対戦で30勝する', c('duelWins', 30), 'duel', 30),
    a('B04', '三つ巴の勝者', 'N', '3人対戦で1勝する', c('tripleWins', 1), 'triple', 1),
    a('B05', '三つ巴の達人', 'R', '3人対戦で5勝する', c('tripleWins', 5), 'triple', 5),
    a('B06', '三つ巴の覇者', 'SR', '3人対戦で20勝する', c('tripleWins', 20), 'triple', 20),
    a('B07', 'はじまりの絆', 'N', 'タッグ戦で1勝する', c('tagWins', 1), 'tag', 1),
    a('B08', '名コンビ', 'R', 'タッグ戦で3勝する', c('tagWins', 3), 'tag', 3),
    a('B09', '最強のタッグ', 'SR', 'タッグ戦で10勝する', c('tagWins', 10), 'tag', 10),

    /* ---------- C. 推理・連続攻撃・撃破 ---------- */
    a('C01', 'はじめての推理', 'N', '攻撃に1回成功する', c('hits', 1), 'magnifier', 1),
    a('C02', '鋭い直感', 'N', '攻撃に合計10回成功する', c('hits', 10), 'magnifier', 10),
    a('C03', '鋭き推理者', 'R', '攻撃に合計30回成功する', c('hits', 30), 'magnifier', 30),
    a('C04', '推理の達人', 'R', '攻撃に合計50回成功する', c('hits', 50), 'magnifier', 50),
    a('C05', '推理マスター', 'SR', '攻撃に合計100回成功する', c('hits', 100), 'magnifier', 100),
    a('C06', '謎を解き続ける者', 'UR', '攻撃に合計300回成功する', c('hits', 300), 'magnifier', 300),
    a('C07', '連続推理', 'N', '2 COMBO以上を達成する', c('maxCombo', 2), 'bolt', 2),
    a('C08', '冴えわたる頭脳', 'R', '3 COMBO以上を達成する', c('maxCombo', 3), 'bolt', 3),
    a('C09', '驚異の推理力', 'SR', '4 COMBO以上を達成する', c('maxCombo', 4), 'bolt', 4),
    a('C10', '究極の完全解読', 'L', '5 COMBO以上を達成する', c('maxCombo', 5), 'bolt', 5),
    a('C11', '秘密を暴く者', 'R', '自分の攻撃で合計10人を倒す', c('knockouts', 10), 'target', 10),
    a('C12', '真実を暴く探偵', 'SR', '自分の攻撃で合計30人を倒す', c('knockouts', 30), 'target', 30),
    a('C13', '完全解読マスター', 'UR', '自分の攻撃で合計100人を倒す', c('knockouts', 100), 'target', 100),

    /* ---------- D. 記憶・ガード ---------- */
    a('D01', '記憶の第一歩', 'N', 'ペアを1組そろえる', c('pairs', 1), 'pair', 1),
    a('D02', 'ペアハンター', 'N', 'ペアを合計5組そろえる', c('pairs', 5), 'pair', 5),
    a('D03', '記憶の名人', 'R', 'ペアを合計10組そろえる', c('pairs', 10), 'pair', 10),
    a('D04', '記憶の達人', 'R', 'ペアを合計20組そろえる', c('pairs', 20), 'pair', 20),
    a('D05', 'メモリーマスター', 'SR', 'ペアを合計30組そろえる', c('pairs', 30), 'pair', 30),
    a('D06', '究極の記憶術', 'UR', 'ペアを合計50組そろえる', c('pairs', 50), 'pair', 50),
    a('D07', '危機一髪！', 'N', 'ガードでペナルティを1回防ぐ', c('guardBlocks', 1), 'shield', 1),
    a('D08', '秘密の守護者', 'R', 'ガードでペナルティを合計5回防ぐ', c('guardBlocks', 5), 'shield', 5),
    a('D09', '鉄壁の守り', 'SR', 'ガードでペナルティを合計10回防ぐ', c('guardBlocks', 10), 'shield', 10),
    a('D10', '絶対防御', 'UR', 'ガードでペナルティを合計30回防ぐ', c('guardBlocks', 30), 'shield', 30),

    /* ---------- E. ライバル攻略 ---------- */
    a('E01', '見習い探偵を超えて', 'N', 'ピコに1対1で勝利する', cpu('1', 1), 'cpu:1', '★'),
    a('E02', '新人探偵を超えて', 'N', 'ミミに1対1で勝利する', cpu('2', 1), 'cpu:2', '★'),
    a('E03', 'ベテランを超えて', 'R', 'フォックスに1対1で勝利する', cpu('3', 1), 'cpu:3', '★'),
    a('E04', '敏腕探偵を超えて', 'R', 'ウルフに1対1で勝利する', cpu('4', 1), 'cpu:4', '★'),
    a('E05', '名探偵を超えて', 'SR', 'アウルに1対1で勝利する', cpu('5', 1), 'cpu:5', '★'),
    a('E06', '最強を超えし者', 'SR', 'ファントムに1対1で勝利する', cpu('MAX', 1), 'cpu:MAX', '★'),
    a('E07', 'ピコの好敵手', 'R', 'ピコに1対1で5勝する', cpu('1', 5), 'cpu:1', '★5'),
    a('E08', 'ミミの好敵手', 'R', 'ミミに1対1で5勝する', cpu('2', 5), 'cpu:2', '★5'),
    a('E09', 'フォックスの好敵手', 'SR', 'フォックスに1対1で5勝する', cpu('3', 5), 'cpu:3', '★5'),
    a('E10', 'ウルフの好敵手', 'SR', 'ウルフに1対1で5勝する', cpu('4', 5), 'cpu:4', '★5'),
    a('E11', 'アウルの好敵手', 'UR', 'アウルに1対1で5勝する', cpu('5', 5), 'cpu:5', '★5'),
    a('E12', 'ファントムの好敵手', 'UR', 'ファントムに1対1で5勝する', cpu('MAX', 5), 'cpu:MAX', '★5'),

    /* ---------- F. 特殊勝利・特殊攻撃 ---------- */
    a('F01', '完全勝利', 'R', 'PERFECT WINを達成する', sp('perfectWin', 1), 'crown', 1),
    a('F02', '完璧なる探偵', 'SR', 'PERFECT WINを5回達成する', sp('perfectWin', 5), 'crown', 5),
    a('F03', 'パーフェクトマスター', 'UR', 'PERFECT WINを10回達成する', sp('perfectWin', 10), 'crown', 10),
    a('F04', '奇跡の逆転', 'N', 'MIRACLE WINを達成する', sp('miracleWin', 1), 'miracle', 1),
    a('F05', '奇跡を起こす者', 'SR', 'MIRACLE WINを10回達成する', sp('miracleWin', 10), 'miracle', 10),
    a('F06', 'ジャイアントキラー', 'SR', 'GIANT KILLINGを達成する', sp('giantKilling', 1), 'sword', 1),
    a('F07', '巨人を倒し続ける者', 'UR', 'GIANT KILLINGを10回達成する', sp('giantKilling', 10), 'sword', 10),
    a('F08', '最強のコンビ', 'L', 'TEAM PERFECT WINを達成する', sp('teamPerfectWin', 1), 'twincrown'),
    a('F09', 'あきらめない心', 'R', 'TEAM MIRACLE WINを達成する', sp('teamMiracleWin', 1), 'lightcard'),
    a('F10', '絆の勝利', 'N', 'TEAM COMEBACKを達成する', sp('teamComeback', 1), 'bond'),
    a('F11', '二重完全解読', 'SR', 'DOUBLE KNOCKOUTを達成する', sp('doubleKnockout', 1), 'double', 1),
    a('F12', 'ダブルノックアウトマスター', 'UR', 'DOUBLE KNOCKOUTを5回達成する', sp('doubleKnockout', 5), 'double', 5),

    /* ---------- G. 名探偵への道 ---------- */
    a('G01', '探偵への招待状', 'N', 'チュートリアルをクリアする', c('tutorial', 1), 'letter'),
    a('G02', '推理のはじまり', 'N', '第1章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 1 }), 'clue:♠', '第1章'),
    a('G03', '小さな手がかり', 'N', '第2章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 2 }), 'clue:♥', '第2章'),
    a('G04', '知恵比べ', 'R', '第3章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 3 }), 'clue:♣', '第3章'),
    a('G05', '冷静なる推理', 'R', '第4章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 4 }), 'clue:♦', '第4章'),
    a('G06', '名探偵の試練', 'SR', '第5章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 5 }), 'key', '第5章'),
    a('G07', '消えた秘宝の真相', 'UR', '第6章の3ステージすべてに勝利する', c('chapter', 3, { chapter: 6 }), 'treasure', '第6章'),
    a('H05', '究極の推理戦', 'UR', 'EXステージをクリアする', c('exClear', 1), 'ex', 'EX', 'mission'),
    a('G08', '星を集める探偵', 'R', '通常ステージの★を18個獲得する', c('normalStars', 18), 'star', 18),
    a('G09', '星を極める探偵', 'SR', '通常ステージの★を36個獲得する', c('normalStars', 36), 'star', 36),
    a('G10', '伝説の完全攻略', 'UR', '通常ステージの★を54個すべて獲得する', c('normalStars', 54), 'star', 54),

    /* ---------- H. 究極の挑戦（H01・H05・H06 は、2.3.0 でほかのカテゴリーに移した。H05 は第6章の次に並べるため、G07 の後に書く） ---------- */
    a('H01', 'ライバル完全制覇', 'UR', '6人のCPUすべてに1対1で5勝する', c('rivals', 6, { wins: 5 }), 'medal', 'ALL', 'rivals'),
    a('H02', '三つ巴の頂点', 'UR', 'ファントム2人との3人対戦で3回勝利する', ch('tripleMaxWins', 3), 'dragons', 'VS 2'),
    a('H03', '最強タッグへの挑戦', 'UR', '相手チームがファントム2人のタッグ戦で3回勝利する', ch('tagVsDoubleMaxWins', 3), 'dragons', 'TAG'),
    a('H04', '真の完全勝利', 'L', '基本ルールでファントムとの1対1でPERFECT WINを達成する', ch('perfectVsMaxWins', 1), 'dragoncrown'),
    a('H06', '究極の名探偵', 'L', '通常ステージ・EXステージ合わせて★を57個すべて獲得する', c('allStars', 57), 'gem', 57, 'mission'),
    a('H07', 'グランドチャンピオン', 'L', '勝ち抜きバトルで4連勝して優勝する', c('gauntlet', 1), 'champion')
  ];
})(typeof globalThis !== 'undefined' ? globalThis : window);
