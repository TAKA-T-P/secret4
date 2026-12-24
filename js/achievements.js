/* =========================================================
 * SECRET 4 - achievements.js（Ver.2.2.0）
 * 実績の判定・進み具合・集計（DOMに依存しない純粋な関数）。定義は achievement-config.js。
 * 判定に使うのは、累積プレイ記録（records）と、既存の攻略記録・チュートリアルのクリア記録（ctx）だけ。
 * ゲーム中の能力・カード・CPUの思考とは関係しない。一度獲得した実績は取り消さない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  const byId = {};
  S4.ACHIEVEMENTS.forEach(function (d) { byId[d.id] = d; });
  function get(id) { return byId[id] || null; }
  function ids() { return S4.ACHIEVEMENTS.map(function (d) { return d.id; }); }
  function rarityRank(id) {
    return S4.ACHIEVEMENT_RARITIES.findIndex(function (r) { return r.id === id; });
  }
  function rarity(id) { return S4.ACHIEVEMENT_RARITIES[rarityRank(id)]; }

  /** 既存の攻略記録（secret4.mission.v2・secret4.tutorial.v1）から、判定に使う値だけを読む（書き込みはしない） */
  function context() {
    const pr = S4.MissionStore.progress();
    return {
      tutorial: S4.TutorialStorage.load().completed === true,
      chapterClears: pr.chapters.map(function (c) { return c.cleared; }),
      normalStars: pr.starTotal,
      exClear: !!pr.cleared[S4.MISSION_EX_ID],
      exStars: pr.exStars,
      gauntletChampion: false // 勝ち抜きバトルの優勝（優勝した対戦の記録のときだけ main.js が true にする）
    };
  }
  function emptyContext() {
    return { tutorial: false, chapterClears: [0, 0, 0, 0, 0, 0], normalStars: 0, exClear: false, exStars: 0, gauntletChampion: false };
  }

  const VALUE = {
    wins: function (c, r) { return r.wins; },
    duelWins: function (c, r) { return r.winsByFormat.duel; },
    tripleWins: function (c, r) { return r.winsByFormat.triple; },
    tagWins: function (c, r) { return r.winsByFormat.tag; },
    cpuWins: function (c, r) { return r.duelWinsByCpu[c.level]; },
    hits: function (c, r) { return r.totalHits; },
    maxCombo: function (c, r) { return r.maxCombo; },
    knockouts: function (c, r) { return r.totalKnockouts; },
    pairs: function (c, r) { return r.totalPairs; },
    guardBlocks: function (c, r) { return r.totalGuardBlocks; },
    special: function (c, r) { return r.specials[c.key]; },
    challenge: function (c, r) { return r.challenges[c.key]; },
    rivals: function (c, r) {
      return Object.keys(r.duelWinsByCpu).filter(function (k) { return r.duelWinsByCpu[k] >= c.wins; }).length;
    },
    tutorial: function (c, r, x) { return x.tutorial ? 1 : 0; },
    chapter: function (c, r, x) { return x.chapterClears[c.chapter - 1] || 0; },
    normalStars: function (c, r, x) { return x.normalStars; },
    exClear: function (c, r, x) { return x.exClear ? 1 : 0; },
    allStars: function (c, r, x) { return x.normalStars + x.exStars; },
    gauntlet: function (c, r, x) { return x.gauntletChampion ? 1 : 0; }
  };
  const UNIT = {
    wins: '勝', duelWins: '勝', tripleWins: '勝', tagWins: '勝', cpuWins: '勝', hits: '回', knockouts: '人',
    pairs: '組', guardBlocks: '回', special: '回', challenge: '勝', rivals: '人', chapter: 'ステージ', normalStars: '個', allStars: '個'
  };

  function valueOf(def, records, ctx) {
    return VALUE[def.condition.type](def.condition, records, ctx || emptyContext());
  }
  function isMet(def, records, ctx) {
    return valueOf(def, records, ctx) >= def.condition.target;
  }

  /** 新しく条件を満たした実績のID（定義の順）。獲得済みは含めない */
  function newlyMet(records, ctx, unlockedIds) {
    return S4.ACHIEVEMENTS.filter(function (d) {
      return unlockedIds.indexOf(d.id) < 0 && isMet(d, records, ctx);
    }).map(function (d) { return d.id; });
  }

  /* ---------- 獲得のヒント（未獲得の実績の詳細に表示） ---------- */

  const SPECIAL_HINT = {
    perfectWin: '個人戦で、自分の手札を1枚も表にせずに勝利しよう！',
    miracleWin: '個人戦で、残り1枚になってもあきらめずに勝利しよう！',
    giantKilling: 'ファントム（Lv.MAX）のいる相手に勝利しよう！',
    teamPerfectWin: '味方と力を合わせ、チームの手札を1枚も表にせずに勝利しよう！',
    teamMiracleWin: 'チームの残りが1枚だけでも、最後まであきらめずに勝利しよう！',
    teamComeback: 'チームの1人が脱落したところから、逆転勝利をつかもう！',
    doubleKnockout: '3人対戦やタッグ戦で、1ターンの連続攻撃で相手を2人倒そう！',
    tripleMaxWins: '3人対戦で、相手を2人ともファントムにして挑戦しよう！',
    tagVsDoubleMaxWins: 'タッグ戦で、相手チームを2人ともファントムにして挑戦しよう！（味方はだれでもOK）',
    perfectVsMaxWins: '「基本ルール」でファントムと対戦し、4枚の秘密をすべて守りきろう！（初心者ルールとSecret5は数えないよ）'
  };
  function hint(c) {
    switch (c.type) {
      case 'wins': return 'どの対戦形式で勝っても、1勝として数えるよ。';
      case 'duelWins': return 'CPU対戦や「名探偵への道」の2人対戦に挑戦しよう！';
      case 'tripleWins': return '3人対戦で、最後の1人になるまで勝ち残ろう！';
      case 'tagWins': return '自分が途中で脱落しても、味方が勝てばチームの勝利だよ！';
      case 'cpuWins': return '2人対戦で「' + S4.cpuCharacter(c.level).name + '」に挑戦してみよう！';
      case 'hits': return '勝てなかった対戦での攻撃成功も、ちゃんと数えるよ。';
      case 'maxCombo': return c.target >= 5
        ? '2人対戦では最大4 COMBO。3人対戦やタッグ戦で、' + c.target + ' COMBOに挑戦してみよう！'
        : '推理に成功したら「連続攻撃する」をえらんで、続けて当ててみよう！';
      case 'knockouts': return '自分の攻撃で相手の最後の1枚を当てると、倒した人数が増えるよ。';
      case 'pairs': return '場札の数字を覚えて、同じ数字のペアをそろえよう！';
      case 'guardBlocks': return 'ペアをそろえたターンは、最初の推理がはずれてもガードが守ってくれる！';
      case 'rivals': return '2人対戦で、ピコからファントムまで全員に5勝ずつしよう！';
      case 'tutorial': return '「あそびかた」のチュートリアルで、ピコと練習してみよう！';
      case 'chapter': return '「名探偵への道」の第' + c.chapter + '章に挑戦しよう！';
      case 'normalStars': return '「名探偵への道」のミッションを達成すると★がもらえるよ。';
      case 'exClear': return '通常の18ステージすべてに勝利すると、EXステージが現れるよ。';
      case 'allStars': return '通常の18ステージとEXステージで、すべてのミッションを達成しよう！';
      case 'gauntlet': return 'STAGE EXをクリアすると、CPU対戦の設定画面に「⚔」が現れるよ。勝ち抜きバトルで6人の探偵に勝ち抜こう！';
      default: return SPECIAL_HINT[c.key];
    }
  }

  /**
   * 詳細画面に表示する進み具合。
   *   kind 'count'：「現在：7／10回」「あと3回で獲得！」＋割合／'combo'：現在の最高記録／'single'：1回だけの条件（割合は出さない）
   */
  function progress(def, records, ctx, unlocked) {
    const c = def.condition;
    const v = valueOf(def, records, ctx);
    const unit = UNIT[c.type] || '回';
    const kind = c.type === 'maxCombo' ? 'combo' : (c.target > 1 ? 'count' : 'single');
    const out = {
      kind: kind,
      value: v,
      target: c.target,
      done: !!unlocked,
      ratio: kind === 'count' ? (unlocked ? 1 : Math.min(1, v / c.target)) : null,
      now: null,
      rest: null,
      hint: hint(c)
    };
    if (unlocked) return out;
    if (kind === 'combo') {
      out.now = '今の最高記録：' + v + ' COMBO';
    } else if (kind === 'count') {
      out.now = '今の記録：' + Math.min(v, c.target) + '／' + c.target + unit;
      if (v < c.target) out.rest = 'あと' + (c.target - v) + unit + 'で獲得！';
    }
    return out;
  }

  /** STAGE EX が出現しているか（通常の18ステージすべてに勝利） */
  function exAppeared() {
    try {
      return !!(S4.MissionStore && S4.MissionStore.progress().exUnlocked);
    } catch (e) {
      return false;
    }
  }

  /**
   * 条件を「？？？」で隠すか（2.3.1）。獲得済みなら隠さない。
   *   - H07「グランドチャンピオン」（勝ち抜きバトル）：モードが解放される（STAGE EX をクリアする）まで
   *   - H06「究極の名探偵」（★57個）：STAGE EX が出現する（通常の18ステージすべてに勝利する）まで
   */
  function isSecret(def, unlocked) {
    if (unlocked || !def) return false;
    if (def.condition.type === 'gauntlet') return !(S4.Gauntlet && S4.Gauntlet.unlocked());
    if (def.id === 'H06') return !exAppeared();
    return false;
  }

  /** 獲得数の集計（全体・カテゴリー別・レアリティ別）。分母は定義から数える */
  function counts(unlockedIds) {
    const group = function (defs) {
      return { got: defs.filter(function (d) { return unlockedIds.indexOf(d.id) >= 0; }).length, total: defs.length };
    };
    const out = { all: group(S4.ACHIEVEMENTS), categories: {}, rarities: {} };
    S4.ACHIEVEMENT_CATEGORIES.forEach(function (c) {
      out.categories[c.id] = group(S4.ACHIEVEMENTS.filter(function (d) { return d.category === c.id; }));
    });
    S4.ACHIEVEMENT_RARITIES.forEach(function (r) {
      out.rarities[r.id] = group(S4.ACHIEVEMENTS.filter(function (d) { return d.rarity === r.id; }));
    });
    out.complete = out.all.got === out.all.total;
    return out;
  }

  /** レアリティの高い順（同じなら定義の順）に並べたID */
  function sortByRarity(list) {
    const order = ids();
    return list.slice().sort(function (x, y) {
      return rarityRank(get(y).rarity) - rarityRank(get(x).rarity) || order.indexOf(x) - order.indexOf(y);
    });
  }

  /** 実績の詳細に添える注意書き（コンボの実績は Secret5 での達成を数えない。2.4.0） */
  function note(def) {
    return def && def.condition && def.condition.type === 'maxCombo' ? 'Secret5での達成は対象外' : null;
  }

  S4.Achievements = {
    get: get,
    note: note,
    ids: ids,
    rarity: rarity,
    rarityRank: rarityRank,
    context: context,
    emptyContext: emptyContext,
    valueOf: valueOf,
    isMet: isMet,
    newlyMet: newlyMet,
    progress: progress,
    isSecret: isSecret,
    SECRET_TEXT: '？？？',
    SECRET_HINT: '「名探偵への道」を最後まで進めると、条件が分かるよ。',
    counts: counts,
    sortByRarity: sortByRarity
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
