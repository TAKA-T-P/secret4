/* =========================================================
 * SECRET 4 - cpu-config.js
 * CPUのレベル別パラメータ・操作速度・演出時間。DOMに依存しない。
 * 難易度調整の数値はすべてここにまとめる（処理コードに直接書かない）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** レベルの並び（表示順） */
  S4.CPU_LEVELS = ['1', '2', '3', '4', '5', 'MAX'];
  S4.CPU_DEFAULT_LEVEL = '3';

  /**
   * 未指定の項目に使う既定値。
   *   centerMemoryLimit      場札の位置記憶（枚数）
   *   exclusionMemoryLimit   「相手の手札に無い数字」の記憶（件数）。0 = 使用しない
   *   failedGuessMemoryLimit 過去の不正解（位置×数字）の記憶（件数）。0 = 使用しない
   *   usePairsInference      獲得済みペア（公開情報）を推理に使うか
   *   attackTopK             推定成功確率の上位何候補から選ぶか（0 = 全候補）
   *   attackWeightPower      候補の重み = 確率 ^ power（大きいほど確率重視）
   *   preferCertain          確定したカードを優先するか
   *   certainMissRate        確定カードを優先しそびれる確率（下位CPUの「見落とし」。確定カードに別の数字を宣言することはない）
   *   comboThreshold         連続攻撃する推定成功確率の基準
   *   comboJitter            基準のゆらぎ（±）
   *   alwaysComboIfCertain   確定カードがあれば必ず連続攻撃
   *   handStrategy           初期手札：random / avoidEdges / styles / strategic
   *   penaltyStrategy        ペナルティ：random / edges / guessable / candidates / minInfo / strategic
   *   flipStrategy           場札：memory（記憶したペア優先） / strategic（情報の価値の期待値も評価）
   *   attackSelection        weighted / strategic
   *   ―― Ver.2.0.0（マーク別の場札）で追加 ――
   *   flipRandom             場札を記憶・推理を使わずにランダムに選ぶ確率（下位CPU）
   *   flipRowLogic           自分の列（と共有された味方の列）の数字の構成を使って、2枚目の位置を絞る
   *   flipRowMin             2枚目でペアを狙う推定確率の下限（これ未満なら情報収集に切り替え）
   *   flipKnownHalfMin       覚えているカードを1枚目にして2枚目でペアを探す推定確率の下限
   *   flipEnemyFirst         ペアの記憶がないとき、相手の列を先にめくる（情報を集める）確率
   *   flipTargetAware        相手の列のうち、手札候補が少ない（攻撃に近い）相手の列を選ぶ
   *   enemyRowInference      相手の列に数字がある確率を手札候補から推定する
   *   flipProtectOwnRow      自分側の列（タッグ戦は自分のチームの2列）の未公開の場札をなるべくめくらない（手札の手がかりを相手に与えない）。
   *                          3人対戦は相手2人の列を優先、2人対戦・タッグ戦は一度めくった場札を優先する。
   *                          ペアが確実に揃うときと、めくっても手札の情報が増えないときは例外。
   *                          true = すべての対戦、'3players' = 3人対戦だけ（Lv.3・Lv.4）
   *   teamAware              タッグ戦で味方の生存状況に応じて連続攻撃の基準を調整する
   */
  S4.CPU_PROFILE_DEFAULTS = {
    name: 'CPU',
    centerMemoryLimit: 6,
    exclusionMemoryLimit: 6,
    failedGuessMemoryLimit: 3,
    usePairsInference: true,
    attackTopK: 3,
    attackWeightPower: 2,
    preferCertain: true,
    certainMissRate: 0,
    comboThreshold: 0.55,
    comboJitter: 0,
    alwaysComboIfCertain: true,
    handStrategy: 'random',
    penaltyStrategy: 'guessable',
    flipStrategy: 'memory',
    attackSelection: 'weighted',
    flipRandom: 0,
    flipRowLogic: false,
    flipRowMin: 0.2,
    flipKnownHalfMin: 0.34,
    flipEnemyFirst: 0,
    flipTargetAware: false,
    enemyRowInference: false,
    flipProtectOwnRow: false,
    teamAware: false
  };

  /**
   * レベル別の設定。
   * 1.3.1 で全体を1段階弱くした：各レベルに、1.3.0 の1つ下のレベルの値を使う
   * （MAX ← 旧Lv.5、Lv.5 ← 旧Lv.4、Lv.4 ← 旧Lv.3、Lv.3 ← 旧Lv.2、Lv.2 ← 旧Lv.1）。
   * Lv.1 は旧Lv.1 よりさらに弱い新しい値。名前・キャラクターはレベルに対応したまま。
   * どのレベルも「答えが分かっているのにわざと外す」処理はない。README 14-5・14-12 参照。
   */
  S4.CPU_PROFILES = {
    1: {
      name: '見習い探偵',
      centerMemoryLimit: 2,
      exclusionMemoryLimit: 0,
      failedGuessMemoryLimit: 0,
      usePairsInference: false,
      attackTopK: 0,
      attackWeightPower: 0.5,
      preferCertain: false,
      comboThreshold: 0.25,
      comboJitter: 0.2,
      alwaysComboIfCertain: false,
      handStrategy: 'random',
      penaltyStrategy: 'random',
      flipRandom: 0.6 // 合法手の中からランダムに選ぶことが多い
    },
    2: { // 旧Lv.1
      name: '新人探偵',
      centerMemoryLimit: 2,
      exclusionMemoryLimit: 0,
      failedGuessMemoryLimit: 0,
      usePairsInference: true,
      attackTopK: 0,
      attackWeightPower: 1,
      preferCertain: false,
      comboThreshold: 0.30,
      comboJitter: 0.15,
      alwaysComboIfCertain: false,
      handStrategy: 'random',
      penaltyStrategy: 'random'
    },
    3: { // 旧Lv.2
      name: 'ベテラン探偵',
      centerMemoryLimit: 3,
      exclusionMemoryLimit: 2,
      failedGuessMemoryLimit: 0,
      usePairsInference: true,
      attackTopK: 5,
      attackWeightPower: 1,
      preferCertain: true,
      certainMissRate: 0.4,
      comboThreshold: 0.45,
      comboJitter: 0.1,
      alwaysComboIfCertain: false,
      handStrategy: 'random',
      penaltyStrategy: 'edges',
      flipRowLogic: true,
      flipEnemyFirst: 0.5,
      flipProtectOwnRow: '3players'
    },
    4: { // 旧Lv.3
      name: '敏腕探偵',
      centerMemoryLimit: 4,
      exclusionMemoryLimit: 3,
      failedGuessMemoryLimit: 2,
      attackTopK: 3,
      attackWeightPower: 1.5,
      comboThreshold: 0.55,
      handStrategy: 'random',
      penaltyStrategy: 'guessable',
      flipRowLogic: true,
      flipEnemyFirst: 0.8,
      flipTargetAware: true,
      flipProtectOwnRow: '3players',
      teamAware: true
    },
    5: { // 旧Lv.4
      name: '名探偵',
      centerMemoryLimit: 6,
      exclusionMemoryLimit: 6,
      failedGuessMemoryLimit: 4,
      attackTopK: 2,
      attackWeightPower: 3,
      comboThreshold: 0.65,
      handStrategy: 'avoidEdges',
      penaltyStrategy: 'candidates',
      flipRowLogic: true,
      flipEnemyFirst: 1,
      flipTargetAware: true,
      enemyRowInference: true,
      flipProtectOwnRow: true,
      teamAware: true
    },
    MAX: { // 旧Lv.5
      name: 'マスターディテクティブ',
      centerMemoryLimit: Infinity,
      exclusionMemoryLimit: Infinity,
      failedGuessMemoryLimit: Infinity,
      attackTopK: 1,
      comboThreshold: 0.70,
      secret5ComboThreshold: 0.50, // Secret5（2.4.0）：成功の見込みが50％以上なら連続攻撃（初心者・基本ルールは 0.70 のまま）
      handStrategy: 'styles',
      penaltyStrategy: 'minInfo',
      flipStrategy: 'strategic',
      flipRowLogic: true,
      flipEnemyFirst: 1,
      flipTargetAware: true,
      enemyRowInference: true,
      flipProtectOwnRow: true,
      teamAware: true
    }
  };

  /** タッグ戦の連続攻撃の基準の調整（teamAware のレベル） */
  S4.CPU_TEAM_TUNING = {
    lastSurvivorCaution: 0.10, // チーム最後の1人で残り1枚 → 基準を上げる
    teamAggression: 0.05 // 味方が生存し自分の残りが3枚以上 → 基準を下げる
  };

  /**
   * 戦況判断（attackSelection / comboStrategy / flipStrategy / handStrategy / penaltyStrategy が 'strategic'・'adaptive'）の重み。
   * 1.3.0 の Lv.MAX が使っていた。1.3.1 ではどのレベルも使っていない（将来の強いレベル用に残している）。
   *   comboTable[自分の残り枚数] = [相手の残り2枚以上, 最後の1人の相手が残り1枚]
   */
  S4.CPU_MAX_TUNING = {
    comboTable: { 4: [0.55, 0.40], 3: [0.65, 0.45], 2: [0.75, 0.50], 1: [0.90, 0.60] },
    finishBonus: 0.12, // 相手の残りが1枚（攻撃成功で脱落）のときの評価加点
    threatWeight: 0.04, // 自分を脱落させそうな相手（攻撃成功率が高い相手）への加点
    infoWeight: 0.06, // 外れても候補が大きく減る攻撃への加点
    nextPlayerWeight: 0.03, // 次にターンが回る相手への加点（多人数戦）
    guardAggression: 0.10, // ガード中は連続攻撃の基準を下げる
    explorePairMinRemaining: 3, // 自分の残りがこの枚数以上なら既知のペアより情報収集を優先することがある
    exploreCandidateMax: 6 // 相手の候補がこの数以下なら情報収集を検討
  };

  /** 表示用：レベルの文字列 */
  S4.cpuLevelLabel = function (level) {
    return 'Lv.' + level;
  };
  S4.cpuProfile = function (level) {
    const p = S4.CPU_PROFILES[level] || S4.CPU_PROFILES[S4.CPU_DEFAULT_LEVEL];
    return Object.assign({}, S4.CPU_PROFILE_DEFAULTS, p, { level: String(level) });
  };

  /** CPUの操作速度（思考待ち時間の倍率） */
  S4.CPU_SPEEDS = {
    slow: { label: 'ゆっくり', factor: 1.4 },
    normal: { label: 'ふつう', factor: 1.0 },
    fast: { label: 'はやい', factor: 0.6 }
  };
  S4.CPU_DEFAULT_SPEED = 'normal';

  /** CPUの思考待ち時間（ミリ秒、「ふつう」の値）。表示確認に必要な時間は S4.TIMING 側で固定。 */
  S4.CPU_TIMING = {
    FIRST_FLIP_MS: 700,
    SECOND_FLIP_MS: 800,
    PICK_HIGHLIGHT_MS: 450, // めくる前にカードを強調表示する時間
    TARGET_MS: 900,
    DECLARE_MS: 1000, // 「このカードは N だ！」を見せる時間（速度倍率を適用しない）
    COMBO_MS: 600,
    PENALTY_MS: 600
  };

  /** 開発者用自動対戦の打ち切りターン数 */
  S4.CPU_MAX_TURNS = 400;

  /**
   * 対戦設定から各プレイヤーの種類・レベル・表示名を決める（画面とゲーム開始で共通）。
   *   CPU対戦（mode 'cpu'）：1Pが人間、残りはCPU
   *   みんなで対戦：types[i] に従う。1Pは人間か、観戦モード（types[0] === 'cpu'：全員CPU）
   *   CPUの名前は「CPU 1」「CPU 2」… を、CPUだけを数えた順番で付ける（内部のプレイヤー番号とは別）
   * @returns {{type:string, level:string|null, name:string, cpuNo:number|null}[]}
   */
  S4.buildLineup = function (s) {
    const out = [];
    let cpuNo = 0;
    for (let i = 0; i < s.playerCount; i++) {
      const cpu = s.mode === 'cpu' ? i > 0 : !!(s.types && s.types[i] === 'cpu');
      if (cpu) {
        cpuNo++;
        const lv = s.levels && S4.CPU_PROFILES[s.levels[i]] ? String(s.levels[i]) : S4.CPU_DEFAULT_LEVEL;
        out.push({ type: 'cpu', level: lv, name: 'CPU ' + cpuNo, cpuNo: cpuNo });
      } else {
        const t = String((s.names && s.names[i]) || '').trim().slice(0, S4.NAME_MAX_LENGTH || 10);
        out.push({ type: 'human', level: null, name: t || S4.DEFAULT_SETTINGS.names[i], cpuNo: null });
      }
    }
    // 第4段階：CPUの名前はキャラクター名（同じキャラクターが複数なら①②③）。
    // プレイヤー番号・CPU番号（cpuNo）・キャラクターID（charId）は別々に管理する。
    if (S4.cpuCharacterNames) {
      const names = S4.cpuCharacterNames(out);
      out.forEach(function (p, k) {
        if (p.type !== 'cpu') return;
        const ch = S4.cpuCharacter(p.level);
        p.name = names[k];
        p.charId = ch.id;
        p.icon = ch.icon;
      });
    }
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
