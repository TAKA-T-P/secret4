/* =========================================================
 * SECRET 4 - transfer-validator.js（Ver.2.3.0）
 * 引き継ぎコードの中身の厳格な検証。DOM・保存領域には触れない。
 *
 * 通常の読み込み（各 storage の sanitize）は、不正な値を0にする・知らないIDを取り除くなどして「直して使う」。
 * 引き継ぎでは直さない。sanitize を通した結果と元のデータが1か所でも違えば、正しくない記録として断る
 * （項目の不足・余分な項目・型・負の数・小数・知らないID・重複・獲得していないNEW などがすべて見つかる）。
 * そのうえで、集計のしかたから必ず成り立つ関係（勝利数の合計など）を確かめる。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const APP_ID = 'SECRET4';
  const error = S4.TransferCodec.error;

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /** 項目の順序を除いて同じ内容か。a（正しい形にしたデータ）の構造だけをたどる */
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ks = Object.keys(a);
    return ks.length === Object.keys(b).length && ks.every(function (k) {
      return Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]);
    });
  }

  function isVersion(v) { return typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v); }
  /** '2.10.0' と '2.9.9' → 正の数 */
  function compareVersion(a, b) {
    const x = a.split('.').map(Number);
    const y = b.split('.').map(Number);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }

  function need(cond, what) {
    if (!cond) throw error('invalid', what);
  }
  /** 対応していない版の記録は、正しくない記録とは区別して案内する */
  function supported(diff, what) {
    if (diff > 0) throw error('tooNew', what);
    if (diff < 0) throw error('tooOld', what);
  }
  function schema(value, ours, what) {
    need(Number.isSafeInteger(value), what);
    supported(value - ours, what);
  }
  function revision(value, ours, what) {
    need(isVersion(value), what);
    supported(compareVersion(value, ours), what);
  }

  /* ---------- 累積プレイ記録・実績 ---------- */

  function checkRecords(d) {
    need(isObj(d), 'records');
    schema(d.schemaVersion, S4.RecordsStorage.SCHEMA_VERSION, 'records.schemaVersion');
    need(same(S4.RecordsStorage.sanitize(d).state, d), 'records の形');
    const r = d.records;
    const sp = r.specials;
    const ch = r.challenges;
    const f = r.winsByFormat;
    const sum = function (o) { return Object.keys(o).reduce(function (n, k) { return n + o[k]; }, 0); };
    need(r.wins === sum(f), '勝利数の合計');
    need(sum(r.duelWinsByCpu) === f.duel, 'CPU別の勝利数の合計');
    // 特別勝利は1つの対戦で複数が成り立つので、合計ではなく1つずつ、起こりうる対戦の数と比べる
    need(sp.perfectWin <= f.duel + f.triple && sp.miracleWin <= f.duel + f.triple, '個人戦の特別勝利');
    need(sp.teamPerfectWin <= f.tag && sp.teamMiracleWin <= f.tag && sp.teamComeback <= f.tag, 'タッグ戦の特別勝利');
    need(sp.giantKilling <= r.wins, 'GIANT KILLING');
    need(ch.tripleMaxWins <= f.triple && ch.tagVsDoubleMaxWins <= f.tag, 'Lv.MAX×2 への勝利');
    need(ch.perfectVsMaxWins <= r.duelWinsByCpu.MAX && ch.perfectVsMaxWins <= sp.perfectWin, 'Lv.MAX への PERFECT WIN');
    // 最高コンボ：初心者・基本ルールと Secret5（2.4.1）。2.4.0 は Secret5 のコンボを記録しなかったので、
    // 攻撃成功があっても最高コンボが0の記録はありうる（コンボがあれば攻撃成功がある、だけを確かめる）
    const s5 = r.maxComboSecret5 || 0;
    need(r.maxCombo <= r.totalHits && s5 <= r.totalHits, '最高コンボ');
    need(r.totalKnockouts <= r.totalHits && sp.doubleKnockout * 2 <= r.totalKnockouts, '撃破');
    need(r.totalGuardBlocks <= r.totalPairs, 'ガード');
    // 獲得済みの実績は、攻略記録をリセットした後も残る仕様。今の記録から条件を確かめられなくても断らない
  }

  /* ---------- 名探偵への道 ---------- */

  function checkBest(b, won, what) {
    need(b.maxCombo <= S4.Records.MAX_COMBO, what + ' の最大コンボ');
    need(b.minTurnsOnWin == null || Number.isSafeInteger(b.minTurnsOnWin), what + ' のターン');
    need(!b.bestAccuracyOnWin || Number.isSafeInteger(b.bestAccuracyOnWin.attacks), what + ' の攻撃回数');
    need(won || (b.minTurnsOnWin == null && b.maxRemainingOnWin == null && b.bestAccuracyOnWin == null), what + ' の勝利時の記録');
  }

  function checkMission(d) {
    const MS = S4.MissionStorage;
    need(isObj(d), 'mission');
    schema(d.schemaVersion, MS.SCHEMA_VERSION, 'mission.schemaVersion');
    revision(d.ruleVersion, MS.RULE_VERSION, 'mission.ruleVersion');
    revision(d.missionRevision, MS.missionRevision(), 'mission.missionRevision');
    need(same(MS.sanitize(d), d), 'mission の形');
    const pr = S4.Mission.progress(d);
    Object.keys(d.stages).forEach(function (id) {
      const r = d.stages[id];
      const what = 'STAGE ' + id;
      need([r.attempts, r.completedBattles, r.wins, r.losses].every(Number.isSafeInteger), what + ' の回数');
      need(r.wins + r.losses === r.completedBattles && r.completedBattles <= r.attempts, what + ' の回数の関係');
      need(r.missions.win === (r.wins > 0), what + ' の勝利');
      need(r.attempts === 0 || pr.unlocked[id], what + ' は解放されていない');
      checkBest(r.bestRecords, r.missions.win, what);
      if (r.legacyTagBest) {
        need(id === String(S4.MISSION_EX_ID), what + ' の旧記録');
        checkBest(r.legacyTagBest, r.missions.win, what + ' の旧記録');
      }
    });
    need(!d.skippedStoryIds.some(function (x) { return d.readStoryIds.indexOf(x) >= 0; }), 'ストーリーの既読とスキップ');
    const ids = d.attemptLog.map(function (a) { return a.id; });
    need(ids.every(function (x, i) { return /^[\w-]{1,64}$/.test(x) && ids.indexOf(x) === i; }), '挑戦ID');
  }

  /* ---------- チュートリアル ---------- */

  function checkTutorial(d) {
    need(isObj(d), 'tutorial');
    schema(d.schemaVersion, S4.TutorialStorage.SCHEMA_VERSION, 'tutorial.schemaVersion');
    need(same(S4.TutorialStorage.sanitize(d), d), 'tutorial の形');
  }

  /** 引き継ぎ用のオブジェクト全体を検証する。正しくなければ code 付きの例外 */
  function check(p) {
    if (!isObj(p) || p.app !== APP_ID) throw error('notSecret4');
    schema(p.formatVersion, S4.TransferCodec.FORMAT_VERSION, 'formatVersion');
    need(isVersion(p.appVersion), 'appVersion');
    const t = typeof p.exportedAt === 'string' ? new Date(p.exportedAt) : new Date(NaN);
    need(!isNaN(t) && t.toISOString() === p.exportedAt, 'exportedAt');
    try {
      need(isObj(p.data) && Object.keys(p.data).sort().join() === 'mission,records,tutorial', 'data');
      checkRecords(p.data.records);
      checkMission(p.data.mission);
      checkTutorial(p.data.tutorial);
    } catch (e) {
      // 新しい版で増えた実績などを含むコード：壊れているのではなく、アプリの更新が必要
      if (e.code === 'invalid' && compareVersion(p.appVersion, S4.APP.version) > 0) throw error('tooNew', e.message);
      throw e;
    }
    return p;
  }

  S4.TransferValidator = { APP_ID: APP_ID, same: same, check: check };
})(typeof globalThis !== 'undefined' ? globalThis : window);
