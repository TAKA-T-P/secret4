/* =========================================================
 * SECRET 4 - mission.js
 * ミッションモードの判定（DOMに依存しない純粋な関数）。
 *   - ミッション判定（勝利／防御／特別）と★の数
 *   - ミッション累積型の記録更新（達成フラグの論理和・最高記録）
 *   - 攻略状況の導出（解放・クリア数・★数・章・探偵ランク・アイテム・ストーリー・EX）
 *   - 特別演出（ランク昇格・EX解放・完全制覇など）の成立条件
 *
 * 判定には勝敗確定時のスナップショット（game.result）だけを使う。ゲームエンジンの状態は変更しない。
 * 対戦中の途中経過（liveStatus）は、人間プレイヤー本人（タッグ戦は自チーム）の統計と公開済みの手札の状態だけを使う
 * （CPUの手札・場札の内容は参照しない）。
 * タッグ戦（Ver.2.0.0）：勝敗は自チームの勝敗（result.winnerTeamId）で判定する。人間が脱落していても
 * 味方が勝てば勝利。防御・特別ミッションはチームの合計（result.teams）で判定する。
 * 解放状態・★数・ランクなどは保存せず、ミッション達成フラグから毎回導出する（矛盾を防ぐため）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  const MISSION_KEYS = ['win', 'defense', 'special'];

  function key(id) {
    return String(id);
  }
  function stage(id) {
    return S4.MISSION_STAGES.find(function (s) { return key(s.id) === key(id); }) || null;
  }
  function normalStages() {
    return S4.MISSION_STAGES.filter(function (s) { return s.id !== S4.MISSION_EX_ID; });
  }
  function exStage() {
    return stage(S4.MISSION_EX_ID);
  }
  function isEx(id) {
    return key(id) === key(S4.MISSION_EX_ID);
  }
  /** 表示用のステージ番号（STAGE 08 / STAGE EX） */
  function stageLabel(id) {
    return isEx(id) ? 'EX' : String(id).padStart(2, '0');
  }
  /** 次の通常ステージ（STAGE 18・EX には無い） */
  function nextStage(id) {
    if (isEx(id)) return null;
    const n = Number(id) + 1;
    return n <= 18 ? stage(n) : null;
  }
  function chapterOf(id) {
    const s = stage(id);
    if (!s || isEx(id)) return null;
    return S4.MISSION_CHAPTERS.find(function (c) { return c.id === s.chapter; }) || null;
  }
  function chapterCharacter(chapter) {
    return S4.cpuCharacter ? S4.cpuCharacter(chapter.level) : null;
  }
  /** タッグ戦のステージか */
  function isTag(st) {
    return !!st && st.battleType === 'tag';
  }
  /** プレイヤー番号順のCPUレベル（0 は人間なので null）。S4.buildLineup の levels に渡す */
  function levelsOf(st) {
    if (st.seats) return st.seats.map(function (s) { return s.type === 'cpu' ? s.level : null; });
    return [null].concat(st.cpuLevels);
  }
  /** 人間のチーム・味方の座席（タッグ戦以外は null） */
  function teamIdOf(st, humanId) {
    if (!isTag(st)) return null;
    const seat = st.seats.find(function (s) { return s.id === (humanId || 0); });
    return seat ? seat.team : null;
  }
  function allySeat(st) {
    return isTag(st) ? st.seats.find(function (s) { return s.role === 'ally'; }) || null : null;
  }
  /** 防御ミッションに必要な残り枚数（個人戦：自分の手札／タッグ戦：チームの合計） */
  function defenseMin(st) {
    return isTag(st) ? S4.MISSION_TEAM_DEFENSE_MIN : S4.MISSION_DEFENSE_MIN;
  }

  /* ---------- ミッションの文言 ---------- */

  function specialText(sm) {
    switch (sm.type) {
      case 'hits': return '攻撃に' + sm.target + '回以上成功して勝利する';
      case 'maxCombo': return sm.target + ' COMBO以上を達成して勝利する';
      case 'pairs': return 'ペアを' + sm.target + '組以上獲得して勝利する';
      case 'accuracy': return '攻撃を' + S4.MISSION_ACCURACY_MIN_ATTACKS + '回以上行い、成功率' + sm.target + '％以上で勝利する';
      // 2人以上は「2人撃破」（EX：3人対戦の相手2人をどちらも自分で撃破）。1人は「1人以上」
      case 'knockouts': return '自分の攻撃でCPUを' + sm.target + (sm.target >= 2 ? '人撃破して勝利する' : '人以上撃破して勝利する');
      // 3人対戦では、達成した時点で相手が残っていないので必ず勝利になる
      case 'doubleKnockout': return 'DOUBLE KNOCKOUTを達成する';
      case 'perfectWin': return 'PERFECT WIN（手札を1枚も公開されずに勝利）';
      case 'teamHits': return 'チームで攻撃に' + sm.target + '回以上成功して勝利する';
      case 'teamMaxCombo': return 'チームで' + sm.target + ' COMBO以上を達成して勝利する';
      case 'teamKnockouts': return 'チームで敵を' + sm.target + '人撃破して勝利する';
      case 'teamRemainingCards': return 'チームの手札を' + sm.target + '枚以上残して勝利する';
    }
    return '';
  }
  /** 3つのミッション（表示順：勝利 → 防御 → 特別） */
  function missionList(st) {
    if (isTag(st)) {
      return [
        { key: 'win', kind: '勝利ミッション', text: 'チームで勝利する' },
        { key: 'defense', kind: '防御ミッション', text: 'チームの手札を' + S4.MISSION_TEAM_DEFENSE_MIN + '枚以上残して勝利する' },
        { key: 'special', kind: '特別ミッション', text: specialText(st.specialMission) }
      ];
    }
    return [
      { key: 'win', kind: '勝利ミッション', text: '勝利する' },
      { key: 'defense', kind: '防御ミッション', text: '手札を' + S4.MISSION_DEFENSE_MIN + '枚以上残して勝利する' },
      { key: 'special', kind: '特別ミッション', text: specialText(st.specialMission) }
    ];
  }

  /* ---------- 判定 ---------- */

  function statOf(p) {
    const s = (p && p.stats) || {};
    return {
      attacks: s.attacks || 0,
      hits: s.hits || 0,
      maxCombo: s.maxCombo || 0,
      pairs: p && p.pairs != null ? p.pairs : (s.pairs || 0),
      knockouts: s.knockouts || 0
    };
  }

  /** 攻撃成功率の比較（表示用に丸めた値ではなく回数で比較する）。攻撃0回・最低回数未満は未達成 */
  function accuracyMet(hits, attacks, target) {
    return attacks >= S4.MISSION_ACCURACY_MIN_ATTACKS && attacks > 0 && hits * 100 >= attacks * target;
  }

  /**
   * 特別ミッションの条件を満たしているか（勝敗は問わない。★には勝利が必要）
   * @param {object} sm specialMission
   * @param {{remaining:number, stats:object, pairs?:number}} p 勝敗確定時のプレイヤー（スナップショット）
   * @param {{remainingCards:number, stats:object}} [team] タッグ戦：勝敗確定時の自チーム（S4.teamResult の形）
   * @param {number} [doubleKnockouts] 本人の DOUBLE KNOCKOUT の回数（S4.countDoubleKnockouts）
   */
  function specialMet(sm, p, team, doubleKnockouts) {
    const s = statOf(p);
    const ts = (team && team.stats) || {};
    switch (sm.type) {
      case 'teamHits': return !!team && (ts.hits || 0) >= sm.target;
      case 'teamMaxCombo': return !!team && (ts.maxCombo || 0) >= sm.target;
      // 撃破数は攻撃による撃破だけを数える（ペナルティでの脱落は stats.knockouts に入らない：game.js）
      case 'teamKnockouts': return !!team && (ts.knockouts || 0) >= sm.target;
      case 'teamRemainingCards': return !!team && team.remainingCards >= sm.target;
      case 'hits': return s.hits >= sm.target;
      case 'maxCombo': return s.maxCombo >= sm.target;
      case 'pairs': return s.pairs >= sm.target;
      case 'accuracy': return accuracyMet(s.hits, s.attacks, sm.target);
      case 'knockouts': return s.knockouts >= sm.target;
      case 'doubleKnockout': return (doubleKnockouts || 0) >= sm.target;
      case 'perfectWin': return p.remaining === S4.HAND_SIZE;
    }
    return false;
  }

  /**
   * 対戦結果からミッションを判定する（game.result のスナップショットを使用。状態は変更しない）。
   * @param {object} st ステージ定義
   * @param {object} result game.result
   * @param {number} humanId 人間プレイヤーの番号（ミッションモードでは 0）
   * @returns {{won:boolean, missions:{win,defense,special}, conditions:{defense,special}, stars:number, remainingCards:number, stats:object}}
   */
  function evaluate(st, result, humanId) {
    const p = result && result.players ? result.players[humanId] : null;
    if (p && isTag(st)) return evaluateTag(st, result, humanId, p);
    if (!p) return { won: false, missions: { win: false, defense: false, special: false }, conditions: { defense: false, special: false }, stars: 0, remainingCards: 0, stats: statOf(null) };
    const won = result.winnerId === humanId;
    const remaining = p.remaining;
    const cond = {
      defense: remaining >= S4.MISSION_DEFENSE_MIN,
      special: specialMet(st.specialMission, p, null, S4.countDoubleKnockouts(result.eliminationOrder, humanId))
    };
    const missions = { win: won, defense: won && cond.defense, special: won && cond.special };
    return {
      won: won,
      missions: missions,
      conditions: cond, // 条件そのものの達成（敗北時の参考表示用。★には使わない）
      stars: countStars(missions),
      remainingCards: remaining,
      turns: result.turns,
      stats: statOf(p)
    };
  }

  /** タッグ戦の判定：自チームの勝敗・チームの残り手札合計・チームの統計 */
  function evaluateTag(st, result, humanId, p) {
    const teamId = p.teamId || teamIdOf(st, humanId);
    const team = (result.teams || []).find(function (t) { return t.id === teamId; }) || null;
    const won = !!team && result.winnerTeamId === teamId;
    const remaining = team ? team.remainingCards : 0;
    const cond = {
      defense: remaining >= S4.MISSION_TEAM_DEFENSE_MIN,
      special: specialMet(st.specialMission, p, team)
    };
    const missions = { win: won, defense: won && cond.defense, special: won && cond.special };
    const ts = (team && team.stats) || {};
    const allyIds = team ? team.memberIds.filter(function (id) { return id !== humanId; }) : [];
    return {
      won: won,
      tag: true,
      teamId: teamId,
      missions: missions,
      conditions: cond,
      stars: countStars(missions),
      remainingCards: remaining, // チームの残り手札合計（記録の「勝利時の最大残り手札」もチーム合計）
      selfRemaining: p.remaining,
      allyRemaining: allyIds.reduce(function (n, id) { return n + (result.players[id] ? result.players[id].remaining : 0); }, 0),
      selfEliminated: !!p.eliminated,
      turns: result.turns,
      // 記録（成功率・最大コンボ）はチームの合計で扱う
      stats: { attacks: ts.attacks || 0, hits: ts.hits || 0, maxCombo: ts.maxCombo || 0, pairs: ts.pairs || 0, knockouts: ts.knockouts || 0 },
      selfStats: statOf(p)
    };
  }

  /**
   * 人間が勝敗確定前に脱落した（敗北が確定した）ときの判定。
   * タッグ戦では味方が生存していれば敗北は確定しないため null を返す（チームの勝敗確定時に evaluate で判定）。
   */
  function evaluateElimination(st, game, humanId) {
    if (isTag(st)) return null;
    const p = game.players[humanId];
    const s = statOf({ stats: p.stats, pairs: p.capturedPairs ? p.capturedPairs.length : 0 });
    return {
      won: false,
      missions: { win: false, defense: false, special: false },
      conditions: { defense: false, special: specialMet(st.specialMission, { remaining: 0, stats: p.stats, pairs: s.pairs }, null, S4.countDoubleKnockouts(game.eliminationOrder, humanId)) },
      stars: 0,
      remainingCards: 0,
      turns: game.turnCount,
      stats: s,
      eliminated: true
    };
  }

  function countStars(m) {
    return MISSION_KEYS.filter(function (k) { return m && m[k]; }).length;
  }

  /**
   * 対戦中の途中経過（ミッション確認用）。人間本人の統計と、公開済みの自分の手札の状態だけを使う。
   * 対戦中は「達成確定」ではなく「条件達成中」「勝利待ち」として扱う。
   * @returns {{eliminated:boolean, remaining:number, stats:object, items:{key,text,state,note}[]}}
   */
  function liveStatus(st, game, humanId) {
    if (isTag(st)) return liveStatusTag(st, game, humanId);
    const view = game.getPublicView(humanId);
    const me = view.players[humanId];
    const remaining = me.hand.filter(function (c) { return !c.revealed; }).length;
    const raw = game.players[humanId].stats; // 人間本人の統計（画面のリザルトにも出る公開情報）
    const s = statOf({ stats: raw, pairs: me.capturedPairs.length });
    const out = me.eliminated;
    const sm = st.specialMission;
    const items = [];
    items.push({ key: 'win', text: '勝利する', state: out ? 'failed' : 'pending', note: out ? '脱落したため達成できません' : '勝利で達成' });
    const defOk = remaining >= S4.MISSION_DEFENSE_MIN;
    items.push({
      key: 'defense',
      text: missionList(st)[1].text,
      state: out ? 'failed' : (defOk ? 'holding' : 'failed'),
      note: out ? '脱落したため達成できません' : '現在：' + remaining + '枚 / 必要：' + S4.MISSION_DEFENSE_MIN + '枚' + (defOk ? '（勝利待ち）' : '（今回は達成できません）')
    });
    let state = 'pending';
    let note = '';
    switch (sm.type) {
      case 'hits':
        state = s.hits >= sm.target ? 'met' : 'pending';
        note = '攻撃成功：' + s.hits + '／' + sm.target + '回';
        break;
      case 'maxCombo':
        state = s.maxCombo >= sm.target ? 'met' : 'pending';
        note = '現在の最大コンボ：' + s.maxCombo + ' / ' + sm.target;
        break;
      case 'pairs':
        state = s.pairs >= sm.target ? 'met' : 'pending';
        note = '獲得ペア：' + s.pairs + '／' + sm.target + '組';
        break;
      case 'knockouts':
        state = s.knockouts >= sm.target ? 'met' : 'pending';
        note = '撃破：' + s.knockouts + '／' + sm.target + '人';
        break;
      case 'doubleKnockout': {
        // 別のターンで相手が脱落していたら、残りの1人を倒しても2人にならない
        const now = game.eliminationOrder.filter(function (e) { return e.cause === 'attack' && e.by === humanId && e.turn === game.turnCount; }).length;
        if (S4.countDoubleKnockouts(game.eliminationOrder, humanId) >= sm.target) { state = 'met'; note = 'DOUBLE KNOCKOUT 達成'; }
        else if (game.eliminationOrder.length > now) { state = 'failed'; note = '相手の1人がすでに脱落したため、今回は達成できません'; }
        else note = 'このターンの撃破：' + now + '／2人（1ターンに相手を2人脱落させると達成）';
        break;
      }
      case 'accuracy': {
        const pct = s.attacks ? Math.round(s.hits * 100 / s.attacks) : 0;
        state = accuracyMet(s.hits, s.attacks, sm.target) ? 'holding' : 'pending';
        note = '途中経過：' + s.hits + '／' + s.attacks + '回成功' + (s.attacks ? '（' + pct + '％）' : '') +
          (s.attacks < S4.MISSION_ACCURACY_MIN_ATTACKS ? '・あと' + (S4.MISSION_ACCURACY_MIN_ATTACKS - s.attacks) + '回以上の攻撃が必要' : '') +
          '。成功率は対戦終了まで変わります';
        break;
      }
      case 'perfectWin':
        state = remaining === S4.HAND_SIZE ? 'holding' : 'failed';
        note = remaining === S4.HAND_SIZE ? '条件達成中（1枚も公開されていない）' : '手札が公開されたため、今回は達成できません';
        break;
    }
    if (out) { state = 'failed'; note = '脱落したため達成できません'; }
    else if (state === 'met') note += '（勝利待ち）';
    items.push({ key: 'special', text: specialText(sm), state: state, note: note });
    return { eliminated: out, remaining: remaining, stats: s, items: items };
  }

  /**
   * タッグ戦の途中経過。公開情報（公開ビューの裏向き枚数・脱落・画面に出る統計）だけを使う。
   * 人間が脱落していても、味方が生存していれば勝敗は未確定。
   */
  function liveStatusTag(st, game, humanId) {
    const view = game.getPublicView(humanId);
    const teamId = teamIdOf(st, humanId);
    const team = S4.getTeam(teamId);
    const down = function (vp) { return vp.hand.filter(function (c) { return !c.revealed; }).length; };
    const me = view.players[humanId];
    const allyIds = team.members.filter(function (id) { return id !== humanId; });
    const remaining = down(me);
    const allyRemaining = allyIds.reduce(function (n, id) { return n + down(view.players[id]); }, 0);
    const teamRemaining = remaining + allyRemaining;
    const sum = function (k) { return team.members.reduce(function (n, id) { return n + (game.players[id].stats[k] || 0); }, 0); };
    const ts = {
      attacks: sum('attacks'),
      hits: sum('hits'),
      maxCombo: team.members.reduce(function (n, id) { return Math.max(n, game.players[id].stats.maxCombo || 0); }, 0),
      knockouts: sum('knockouts')
    };
    const lost = team.members.every(function (id) { return view.players[id].eliminated; });
    const selfOut = me.eliminated;
    const sm = st.specialMission;
    const items = [];
    items.push({ key: 'win', text: missionList(st)[0].text, state: lost ? 'failed' : 'pending', note: lost ? 'チームが敗れたため達成できません' : (selfOut ? 'あなたは脱落しましたが、味方が戦っています' : 'チームの勝利で達成') });
    const defOk = teamRemaining >= S4.MISSION_TEAM_DEFENSE_MIN;
    items.push({
      key: 'defense',
      text: missionList(st)[1].text,
      state: lost || !defOk ? 'failed' : 'holding',
      note: lost ? 'チームが敗れたため達成できません' : '現在：' + teamRemaining + '枚 / 必要：' + S4.MISSION_TEAM_DEFENSE_MIN + '枚' + (defOk ? '（勝利待ち）' : '（今回は達成できません）')
    });
    let state = 'pending';
    let note = '';
    switch (sm.type) {
      case 'teamHits':
        state = ts.hits >= sm.target ? 'met' : 'pending';
        note = 'チームの攻撃成功：' + ts.hits + '／' + sm.target + '回';
        break;
      case 'teamMaxCombo':
        state = ts.maxCombo >= sm.target ? 'met' : 'pending';
        note = '現在のチーム最大コンボ：' + ts.maxCombo + ' / ' + sm.target;
        break;
      case 'teamKnockouts':
        state = ts.knockouts >= sm.target ? 'met' : 'pending';
        note = 'チームの撃破：' + ts.knockouts + '／' + sm.target + '人';
        break;
      case 'teamRemainingCards':
        state = teamRemaining >= sm.target ? 'holding' : 'failed';
        note = teamRemaining >= sm.target ? 'チームの残り手札：' + teamRemaining + '枚（勝利待ち）' : 'チームの残り手札が' + teamRemaining + '枚のため、今回は達成できません';
        break;
    }
    if (lost) { state = 'failed'; note = 'チームが敗れたため達成できません'; }
    else if (state === 'met') note += '（勝利待ち）';
    items.push({ key: 'special', text: specialText(sm), state: state, note: note });
    return {
      tag: true,
      eliminated: selfOut,
      teamLost: lost,
      remaining: remaining,
      allyRemaining: allyRemaining,
      teamRemaining: teamRemaining,
      stats: statOf({ stats: game.players[humanId].stats, pairs: me.capturedPairs.length }),
      teamStats: ts,
      items: items
    };
  }

  /* ---------- 記録（ミッション累積型） ---------- */

  function emptyRecord() {
    return {
      attempts: 0,
      completedBattles: 0,
      wins: 0,
      losses: 0,
      missions: { win: false, defense: false, special: false },
      bestRecords: { minTurnsOnWin: null, maxRemainingOnWin: null, bestAccuracyOnWin: null, maxCombo: 0 },
      firstClearedAt: null,
      lastPlayedAt: null
    };
  }

  function betterAccuracy(a, b) {
    // a が b より高い成功率か（攻撃0回は比較対象外）
    if (!a || !a.attacks) return false;
    if (!b || !b.attacks) return true;
    return a.hits * b.attacks > b.hits * a.attacks;
  }

  /**
   * 1回の対戦結果を記録に反映する（元の記録は変更せず、新しい記録を返す）。
   * 達成フラグは論理和（一度達成したミッションは失われない）。★数はフラグから数える。
   * @param {object} rec 現在の記録（無ければ空の記録）
   * @param {object} ev evaluate() の結果
   * @param {number} now 日時（ms）
   * @returns {{record:object, newMissions:{win,defense,special}, newStars:number, bestUpdated:string[]}}
   */
  function applyBattle(rec, ev, now) {
    const r = JSON.parse(JSON.stringify(rec || emptyRecord()));
    const before = Object.assign({}, r.missions);
    r.completedBattles++;
    if (ev.won) r.wins++; else r.losses++;
    const newMissions = {};
    MISSION_KEYS.forEach(function (k) {
      newMissions[k] = !before[k] && !!ev.missions[k];
      r.missions[k] = !!before[k] || !!ev.missions[k];
    });
    const best = r.bestRecords;
    const updated = [];
    if (ev.won) {
      if (best.minTurnsOnWin == null || ev.turns < best.minTurnsOnWin) {
        if (best.minTurnsOnWin != null) updated.push('minTurnsOnWin');
        best.minTurnsOnWin = ev.turns;
      }
      if (best.maxRemainingOnWin == null || ev.remainingCards > best.maxRemainingOnWin) {
        if (best.maxRemainingOnWin != null) updated.push('maxRemainingOnWin');
        best.maxRemainingOnWin = ev.remainingCards;
      }
      const acc = { hits: ev.stats.hits, attacks: ev.stats.attacks };
      if (betterAccuracy(acc, best.bestAccuracyOnWin)) {
        if (best.bestAccuracyOnWin) updated.push('bestAccuracyOnWin');
        best.bestAccuracyOnWin = acc;
      }
      if (r.firstClearedAt == null) r.firstClearedAt = now;
    }
    if (ev.stats.maxCombo > (best.maxCombo || 0)) {
      if (best.maxCombo) updated.push('maxCombo');
      best.maxCombo = ev.stats.maxCombo;
    }
    r.lastPlayedAt = now;
    return { record: r, newMissions: newMissions, newStars: countStars(newMissions), bestUpdated: updated };
  }

  /* ---------- 攻略状況の導出（保存データの達成フラグから毎回計算する） ---------- */

  function recOf(state, id) {
    return (state && state.stages && state.stages[key(id)]) || null;
  }
  function clearedIn(state, id) {
    const r = recOf(state, id);
    return !!(r && r.missions && r.missions.win);
  }

  /**
   * @param {object} state 保存データ（stages の達成フラグだけを使う）
   */
  function progress(state) {
    const normal = normalStages();
    const cleared = {};
    const unlocked = {};
    const stars = {};
    let starTotal = 0;
    let clearedCount = 0;
    normal.forEach(function (s, i) {
      const r = recOf(state, s.id);
      cleared[s.id] = clearedIn(state, s.id);
      stars[s.id] = r ? countStars(r.missions) : 0;
      starTotal += stars[s.id];
      if (cleared[s.id]) clearedCount++;
      // STAGE 1 は最初から解放。それ以外は前のステージに勝利すると解放（★の数は問わない）
      unlocked[s.id] = i === 0 || cleared[normal[i - 1].id];
    });
    const allCleared = clearedCount === normal.length; // ★の合計ではなく、全ステージの勝利フラグで判定
    const ex = exStage();
    const exRec = recOf(state, ex.id);
    cleared[ex.id] = clearedIn(state, ex.id);
    unlocked[ex.id] = allCleared;
    stars[ex.id] = exRec ? countStars(exRec.missions) : 0;
    const exStars = stars[ex.id];
    const chapters = S4.MISSION_CHAPTERS.map(function (c) {
      const n = c.stages.filter(function (id) { return cleared[id]; }).length;
      const st = c.stages.reduce(function (a, id) { return a + stars[id]; }, 0);
      return { id: c.id, cleared: n, total: c.stages.length, stars: st, maxStars: c.stages.length * 3, complete: n === c.stages.length, unlocked: unlocked[c.stages[0]] };
    });
    const maxNormalStars = normal.length * 3;
    const legend = starTotal === maxNormalStars;
    // 探偵ランク：章の勝利クリア（章内の3ステージすべてに勝利）で昇格。全54★でレジェンドマスター
    let rank = 1;
    for (let i = 0; i < chapters.length; i++) {
      if (!chapters[i].complete) break;
      rank = i + 2;
    }
    if (legend) rank = 8;
    const items = {};
    S4.MISSION_ITEMS.forEach(function (it) { items[it.id] = it.legend ? legend : !!cleared[it.stageId]; });
    const clues = S4.MISSION_ITEMS.filter(function (it) { return it.clue && items[it.id]; }).length;
    return {
      cleared: cleared,
      unlocked: unlocked,
      stars: stars,
      starTotal: starTotal,
      maxNormalStars: maxNormalStars,
      exStars: exStars,
      allStars: starTotal + exStars,
      clearedCount: clearedCount,
      normalCount: normal.length,
      chapters: chapters,
      allCleared: allCleared,
      legend: legend,
      exUnlocked: allCleared,
      exCleared: cleared[ex.id],
      exPerfect: exStars === 3,
      rank: rank,
      items: items,
      clues: clues,
      clueTotal: S4.MISSION_ITEMS.filter(function (it) { return it.clue; }).length
    };
  }

  function rankInfo(rank) {
    return S4.MISSION_RANKS[Math.max(1, Math.min(8, rank)) - 1];
  }

  /** ステージを開始できるか（画面だけでなく開始処理でも確認する） */
  function canStart(state, id) {
    const s = stage(id);
    if (!s) return false;
    return !!progress(state).unlocked[s.id];
  }

  /** ストーリーが解放されているか（プロローグは最初から。ステージ別は初回勝利、エンディング・エピローグは全18ステージ勝利） */
  function storyUnlocked(storyId, prog) {
    if (storyId === 'prologue') return true;
    if (storyId === 'ending' || storyId === 'epilogue') return prog.allCleared;
    if (storyId === 'exclear') return prog.exCleared;
    const m = /^stage(\d\d)$/.exec(storyId);
    if (m) return !!prog.cleared[Number(m[1])];
    return false;
  }

  /**
   * 特別演出の成立条件（表示済みかどうかは保存データの seenCelebrationIds で別に管理する）
   *   rank-2～rank-7：ランク昇格／ex-unlock：EXステージ解放／legend：完全制覇（rank-8）／ex-perfect：EX完全クリア
   */
  const CELEBRATION_ORDER = ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock', 'legend', 'ex-perfect'];
  function celebrationsMet(prog) {
    const met = [];
    for (let r = 2; r <= 7; r++) if (prog.rank >= r) met.push('rank-' + r);
    if (prog.exUnlocked) met.push('ex-unlock');
    if (prog.legend) met.push('legend');
    if (prog.exPerfect) met.push('ex-perfect');
    return met;
  }
  function pendingCelebrations(prog, seen) {
    const s = seen || [];
    return celebrationsMet(prog).filter(function (id) { return s.indexOf(id) < 0; });
  }

  /**
   * 記録を更新する前後の攻略状況を比べ、新しく解放されたもの（リザルトの表示用）を求める
   */
  function diffProgress(before, after, storyIds) {
    const newStages = Object.keys(after.unlocked).filter(function (id) { return after.unlocked[id] && !before.unlocked[id]; });
    const newItems = S4.MISSION_ITEMS.filter(function (it) { return after.items[it.id] && !before.items[it.id]; }).map(function (it) { return it.id; });
    const newStories = (storyIds || []).filter(function (id) { return storyUnlocked(id, after) && !storyUnlocked(id, before); });
    return {
      newStages: newStages,
      newItems: newItems,
      newStories: newStories,
      rankUp: after.rank > before.rank ? { from: before.rank, to: after.rank } : null,
      allClearedNow: after.allCleared && !before.allCleared,
      legendNow: after.legend && !before.legend,
      exUnlockedNow: after.exUnlocked && !before.exUnlocked,
      exPerfectNow: after.exPerfect && !before.exPerfect
    };
  }

  S4.Mission = {
    MISSION_KEYS: MISSION_KEYS,
    CELEBRATION_ORDER: CELEBRATION_ORDER,
    stage: stage,
    normalStages: normalStages,
    exStage: exStage,
    isEx: isEx,
    stageLabel: stageLabel,
    nextStage: nextStage,
    chapterOf: chapterOf,
    chapterCharacter: chapterCharacter,
    isTag: isTag,
    levelsOf: levelsOf,
    teamIdOf: teamIdOf,
    allySeat: allySeat,
    defenseMin: defenseMin,
    specialText: specialText,
    missionList: missionList,
    specialMet: specialMet,
    accuracyMet: accuracyMet,
    evaluate: evaluate,
    evaluateElimination: evaluateElimination,
    countStars: countStars,
    liveStatus: liveStatus,
    emptyRecord: emptyRecord,
    applyBattle: applyBattle,
    betterAccuracy: betterAccuracy,
    progress: progress,
    rankInfo: rankInfo,
    canStart: canStart,
    storyUnlocked: storyUnlocked,
    celebrationsMet: celebrationsMet,
    pendingCelebrations: pendingCelebrations,
    diffProgress: diffProgress
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
