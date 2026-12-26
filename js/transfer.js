/* =========================================================
 * SECRET 4 - transfer.js（Ver.2.3.0）
 * データ引き継ぎの全体の流れ：発行／読み取りと比較／置き換え／直前の記録に戻す。DOMに依存しない（画面は transfer-ui.js）。
 *
 * - 対象は3つの記録だけ（累積プレイ記録と実績・名探偵への道・チュートリアル）。足し合わせず、コードの記録に置き換える。
 * - 失敗は code 付きの例外で知らせる（案内文は transfer-ui.js）。記録やコードの中身はログに出さない。
 * - ほかのタブ：開いている間ずっと共有ロックを持ち、2つ以上のタブが持っていれば置き換えを断る（Web Locks があるブラウザ）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const V = S4.TransferValidator;
  const error = S4.TransferCodec.error;
  const OPEN_LOCK = 'secret4-open';
  const WORK_LOCK = 'secret4-transfer';

  function store() { return S4.TransferStore; }
  function locks() {
    try { return (root.navigator && root.navigator.locks) || null; } catch (e) { return null; }
  }

  /* ---------- 記録の読み取り ---------- */

  function parseRaw(raw) {
    try { return raw == null ? null : JSON.parse(raw); } catch (e) { return null; }
  }
  /** 保存値 → アプリが使っている形の記録（通常の読み込みと同じ処理。古い版の記録の移行も含む） */
  function dataOf(raws) {
    return {
      records: raws.records == null ? S4.RecordsStorage.emptyState() : S4.RecordsStorage.parse(raws.records).state,
      mission: S4.MissionStorage.sanitize(parseRaw(raws.mission)),
      tutorial: S4.TutorialStorage.sanitize(parseRaw(raws.tutorial))
    };
  }

  /** 表示用の概要。件数・ランクは、記録から既存の処理で計算する */
  function summary(data) {
    const pr = S4.Mission.progress(data.mission);
    const a = S4.Achievements.counts(data.records.achievements.unlockedIds).all;
    return {
      wins: data.records.records.wins,
      achievements: a.got,
      achievementTotal: a.total,
      stages: pr.clearedCount,
      stageTotal: pr.normalCount,
      stars: pr.starTotal,
      starTotal: pr.maxNormalStars,
      exStars: pr.exStars,
      exStarTotal: 3,
      maxCombo: data.records.records.maxCombo,
      maxComboSecret5: data.records.records.maxComboSecret5 || 0,
      rank: pr.rank,
      exCleared: pr.exCleared,
      tutorial: data.tutorial.completed
    };
  }

  function current() {
    const raws = store().readRaws();
    const data = dataOf(raws);
    return { raws: raws, data: data, summary: summary(data) };
  }

  /** 保存できていない成果があれば保存し直す。できなければ先へ進まない */
  function ensureSaved() {
    if (!S4.RecordsStore.flush() || !S4.MissionStore.flush()) throw error('unsaved');
  }

  /* ---------- 発行 ---------- */

  /** 今の記録のコードを作る。@returns {Promise<{code, method, jsonBytes, packedBytes, exportedAt, summary}>} */
  function issue() {
    return Promise.resolve().then(function () {
      ensureSaved();
      const cur = current();
      const payload = {
        app: V.APP_ID,
        formatVersion: S4.TransferCodec.FORMAT_VERSION,
        appVersion: S4.APP.version,
        exportedAt: new Date().toISOString(),
        data: cur.data
      };
      try { V.check(payload); } catch (e) { throw error('localInvalid', e.message); }
      return S4.TransferCodec.encode(payload).then(function (r) {
        return Object.assign({ exportedAt: payload.exportedAt, summary: cur.summary }, r);
      });
    });
  }

  /* ---------- 比較 ---------- */

  /** next に置き換えると失われるもの（表示用の文の配列）。合計ではなく、実績ID・ステージごとの★で比べる */
  function losses(cur, next) {
    const out = [];
    const r = cur.records.records;
    const q = next.records.records;
    const less = function (label, a, b, unit) { if (b < a) out.push(label + '：' + a + unit + ' → ' + b + unit); };
    const anyLess = function (a, b) { return Object.keys(a).some(function (k) { return b[k] < a[k]; }); };
    const missing = function (a, b) { return a.filter(function (x) { return b.indexOf(x) < 0; }).length; };
    const flags = function (d, keys) {
      const list = [];
      Object.keys(d.mission.stages).forEach(function (id) {
        keys.forEach(function (k) { if (d.mission.stages[id].missions[k]) list.push(id + k); });
      });
      return list;
    };
    const lost = function (n, text) { if (n) out.push(text.replace('#', n)); };
    less('勝利数', r.wins, q.wins, '勝');
    lost(anyLess(r.winsByFormat, q.winsByFormat), '対戦形式別の勝利数');
    lost(anyLess(r.duelWinsByCpu, q.duelWinsByCpu), 'ライバル別の勝利数');
    less('攻撃成功', r.totalHits, q.totalHits, '回');
    less('最高コンボ', r.maxCombo, q.maxCombo, ' COMBO');
    less('最高コンボ（Secret5）', r.maxComboSecret5 || 0, q.maxComboSecret5 || 0, ' COMBO');
    less('そろえたペア', r.totalPairs, q.totalPairs, '組');
    less('ガード成功', r.totalGuardBlocks, q.totalGuardBlocks, '回');
    less('倒した相手', r.totalKnockouts, q.totalKnockouts, '人');
    lost(anyLess(r.specials, q.specials) || anyLess(r.challenges, q.challenges), '特別な勝利の回数');
    lost(missing(cur.records.achievements.unlockedIds, next.records.achievements.unlockedIds), '獲得した実績のうち#種類');
    lost(missing(flags(cur, ['win']), flags(next, ['win'])), 'クリアしたステージのうち#つ（手がかり・アイテムも）');
    const stars = ['win', 'defense', 'special'];
    lost(missing(flags(cur, stars), flags(next, stars)), '獲得した★のうち#個');
    lost(missing(cur.mission.readStoryIds, next.mission.readStoryIds), '読んだストーリーのうち#話');
    lost((cur.mission.prologueSeen && !next.mission.prologueSeen) || (cur.mission.endingSeen && !next.mission.endingSeen) ||
      (cur.records.achievements.endingSeen && !next.records.achievements.endingSeen), 'プロローグやエンディングを見た記録');
    lost(cur.tutorial.completed && !next.tutorial.completed, 'チュートリアルのクリア');
    return out;
  }

  function plan(kind, next, nextData, at) {
    const cur = current();
    return {
      kind: kind, // 'import'｜'undo'
      at: at, // コードの発行日時／バックアップの日時
      base: cur.raws,
      next: next,
      nextData: nextData,
      before: cur.summary,
      after: summary(nextData),
      losses: losses(cur.data, nextData)
    };
  }

  /** コードを読み取って検証し、今の記録と比べる。記録は書き換えない */
  function check(text) {
    const p = V.check(S4.TransferCodec.decode(text));
    ensureSaved();
    // 検証済みなので sanitize しても内容は変わらない（項目の順序だけをそろえる）
    const data = {
      records: S4.RecordsStorage.sanitize(p.data.records).state,
      mission: S4.MissionStorage.sanitize(p.data.mission),
      tutorial: S4.TutorialStorage.sanitize(p.data.tutorial)
    };
    const raws = { records: S4.RecordsStorage.serialize(data.records), mission: JSON.stringify(data.mission), tutorial: JSON.stringify(data.tutorial) };
    return plan('import', raws, data, p.exportedAt);
  }

  /** バックアップの内容を、今の記録と比べる（保存されていた文字列のまま戻す） */
  function checkBackup() {
    const b = store().backup();
    if (!b) throw error('noBackup');
    if (Object.keys(b.raws).some(function (k) { return b.raws[k] != null && parseRaw(b.raws[k]) == null; })) throw error('invalid', 'backup');
    ensureSaved();
    return plan('undo', b.raws, dataOf(b.raws), b.createdAt);
  }

  /** 確認画面を出した後に記録が変わったとき、今の記録と比べ直す */
  function recheck(p) {
    ensureSaved();
    return plan(p.kind, p.next, p.nextData, p.at);
  }

  /* ---------- 置き換え ---------- */

  /** 保存した記録を読み直し、メモリ上の古い記録・保存待ちの成果を捨てる（置き換えた記録に足されないように） */
  function reload() {
    S4.RecordsStore.discardPending();
    S4.RecordsStore.load();
    S4.MissionStore.lastError = null;
    S4.MissionStore.load();
  }

  /** ほかのタブでも開いているか。調べられないブラウザでは false */
  function otherTabs() {
    const lk = locks();
    if (!lk || !lk.query) return Promise.resolve(false);
    return Promise.resolve().then(function () { return lk.query(); }).then(function (q) {
      return (q.held || []).filter(function (x) { return x.name === OPEN_LOCK; }).length > 1;
    }).catch(function () { return false; });
  }

  /** 同時に1つのタブだけで行う。ロックが使えないブラウザではそのまま行う */
  function exclusive(options, fn) {
    const lk = locks();
    if (!lk) return Promise.resolve().then(fn);
    let started = false;
    return Promise.resolve().then(function () {
      return lk.request(WORK_LOCK, options, function (lock) {
        started = true;
        if (!lock) throw error('conflict');
        return fn();
      });
    }).catch(function (e) {
      if (started) throw e;
      return fn();
    });
  }

  let busy = false;
  /** 確認画面の内容（check／checkBackup の結果）で置き換える。失敗は code 付きの例外 */
  function apply(p) {
    if (busy) return Promise.reject(error('busy'));
    busy = true;
    return otherTabs().then(function (others) {
      if (others) throw error('conflict');
      return exclusive({ ifAvailable: true }, function () {
        ensureSaved();
        const e = store().apply(p.next, p.base, p.kind);
        if (e) throw error(e);
        reload();
      });
    }).then(function () { busy = false; }, function (e) { busy = false; throw e; });
  }

  /** 途中で止まった引き継ぎの後始末。@returns {Promise<'none'|'done'|'restored'|'failed'>} */
  function recover() {
    return exclusive({}, function () { return store().recover(); });
  }

  /** このタブが開いていることを、ほかのタブから分かるようにする */
  function holdTab() {
    const lk = locks();
    if (!lk) return;
    try {
      const p = lk.request(OPEN_LOCK, { mode: 'shared' }, function () { return new Promise(function () {}); });
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* 使えないブラウザ */ }
  }

  S4.Transfer = {
    current: current,
    issue: issue,
    check: check,
    checkBackup: checkBackup,
    recheck: recheck,
    apply: apply,
    reload: reload,
    recover: recover,
    holdTab: holdTab
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
