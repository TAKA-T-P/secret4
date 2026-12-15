/* =========================================================
 * SECRET 4 - mission-storage.js
 * ミッションモードの攻略記録の保存（localStorage）。DOMに依存しない。
 *
 * 通常の設定（secret4.settings.v1）とは別のキー（secret4.mission.v2）に保存する。
 * Ver.2.0.0：ルール改定に伴い、新ルール専用のキー secret4.mission.v2（schemaVersion 2・ruleVersion '2.0.0'）で
 *   攻略記録を新しく始める。Ver.1.4.0 の記録（secret4.mission.v1）は読み取って存在を確認するだけで、
 *   削除・変換・上書きはしない（★・勝利数・自己ベストも移行しない）。旧記録があれば一度だけ案内を表示する。
 * Ver.2.0.1：同じキー・schemaVersion 2・ruleVersion '2.0.0' のまま記録を引き継ぐ（ゲームの根本ルールは変わらないため）。
 *   ミッション条件の改定は missionRevision（S4.MISSION_REVISION）で区別する。2.0.1 より前の記録を読み込んだときは：
 *   - ★（ミッション達成フラグ）・挑戦／勝敗回数・解放・ストーリー・アイテムはそのまま維持する（取り消し・自動付与・再判定はしない）
 *   - EXステージ（タッグ戦 → 3人個人戦に変更）の自己ベストは、旧形式の記録として legacyTagBest に分けて保持し、
 *     新しい3人個人戦の自己ベスト（bestRecords）には使わない
 *   - 攻略記録がある（いずれかのステージに挑戦した）場合だけ、アップデートの案内を一度表示する
 * 保存するもの：ステージごとの記録（挑戦・完了・勝敗の回数、ミッション達成フラグ、最高記録、日時）、
 *   プロローグ表示済み、エンディング演出を見た（endingSeen。Ver.2.1.0）、ストーリーの既読・スキップ、特別演出の表示済み、処理済みの挑戦ID（重複防止）。
 * 解放状態・★数・ランク・アイテムは保存せず、達成フラグから導出する（S4.Mission.progress）。
 *
 * 安全対策：
 *   - 読み込み時に検証し、不正な値・未定義のステージIDは無視する
 *   - JSON が壊れている場合は元のデータを別キー（…corrupt-backup）に退避してから初期状態で始める（無断で削除しない）
 *   - localStorage が使えない・容量不足の場合もメモリ上の記録で動作を続け、lastError で失敗を知らせる
 *   - 挑戦ID（attemptId）ごとに「開始」「結果」を1回だけ反映する（再描画・観戦・スキップでの二重加算を防ぐ）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.mission.v2';
  const BACKUP_KEY = 'secret4.mission.v2.corrupt-backup';
  /** Ver.1.4.0 の攻略記録（存在の確認だけに使う。書き込み・削除はしない） */
  const LEGACY_KEY = 'secret4.mission.v1';
  const SCHEMA_VERSION = 2;
  const RULE_VERSION = '2.0.0';
  /** ミッション条件の改定番号（mission-config.js。ruleVersion とは別） */
  function missionRevision() { return S4.MISSION_REVISION || '2.0.1'; }
  const ATTEMPT_LOG_MAX = 40;

  function emptyState() {
    return {
      schemaVersion: SCHEMA_VERSION,
      ruleVersion: RULE_VERSION,
      missionRevision: missionRevision(), // ミッション条件の改定番号（新しい記録は最新の条件で始まる）
      prologueSeen: false,
      endingSeen: false, // EXクリア後のエンディング演出を見た（スキップを含む）
      legacyNoticeSeen: false, // 旧ルールの記録についての案内を表示した
      updateNoticePending: false, // ミッション条件の改定についての案内が未表示（2.0.0 の記録を引き継いだ場合だけ true）
      stages: {},
      readStoryIds: [],
      skippedStoryIds: [],
      seenCelebrationIds: [],
      attemptLog: [] // [{ id, stageId, status:'started'|'done' }] 新しいものが後ろ
    };
  }

  function nonNegInt(v, def) {
    return Number.isInteger(v) && v >= 0 ? v : def;
  }
  function dateOrNull(v) {
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : null;
  }
  function stringList(v, allowed) {
    if (!Array.isArray(v)) return [];
    const out = [];
    v.forEach(function (x) {
      if (typeof x !== 'string' || out.indexOf(x) >= 0) return;
      if (allowed && allowed.indexOf(x) < 0) return;
      out.push(x);
    });
    return out;
  }

  /** 自己ベスト（bestRecords と同じ形）の検証 */
  function sanitizeBest(b, maxRemaining) {
    b = b || {};
    const a = b.bestAccuracyOnWin;
    return {
      minTurnsOnWin: Number.isInteger(b.minTurnsOnWin) && b.minTurnsOnWin > 0 ? b.minTurnsOnWin : null,
      maxRemainingOnWin: Number.isInteger(b.maxRemainingOnWin) && b.maxRemainingOnWin >= 1 && b.maxRemainingOnWin <= maxRemaining ? b.maxRemainingOnWin : null,
      bestAccuracyOnWin: a && Number.isInteger(a.hits) && Number.isInteger(a.attacks) && a.attacks > 0 && a.hits >= 0 && a.hits <= a.attacks ? { hits: a.hits, attacks: a.attacks } : null,
      maxCombo: nonNegInt(b.maxCombo, 0)
    };
  }

  function sanitizeRecord(r, maxRemaining) {
    const out = S4.Mission.emptyRecord();
    if (!r || typeof r !== 'object') return out;
    out.attempts = nonNegInt(r.attempts, 0);
    out.completedBattles = nonNegInt(r.completedBattles, 0);
    out.wins = nonNegInt(r.wins, 0);
    out.losses = nonNegInt(r.losses, 0);
    const m = r.missions || {};
    out.missions.win = m.win === true;
    // 勝利していないのに他のミッションだけ達成している記録は不正（勝利が条件のため）
    out.missions.defense = out.missions.win && m.defense === true;
    out.missions.special = out.missions.win && m.special === true;
    out.bestRecords = sanitizeBest(r.bestRecords, maxRemaining);
    // EX の旧形式（Ver.2.0.0 のタッグ戦）の自己ベスト：表示・比較には使わず、保持だけする（チーム合計8枚まで）
    if (r.legacyTagBest && typeof r.legacyTagBest === 'object') out.legacyTagBest = sanitizeBest(r.legacyTagBest, S4.HAND_SIZE * 2);
    out.firstClearedAt = out.missions.win ? dateOrNull(r.firstClearedAt) : null;
    out.lastPlayedAt = dateOrNull(r.lastPlayedAt);
    return out;
  }

  /** 最大残り手札：個人戦は自分の手札（4枚）、タッグ戦はチームの合計（8枚）まで */
  function maxRemainingOf(stageId) {
    return S4.HAND_SIZE * (S4.Mission.isTag(S4.Mission.stage(stageId)) ? 2 : 1);
  }

  /** 保存データを検証して正しい形にする（未定義のステージID・不正な値は無視） */
  function sanitize(data) {
    const out = emptyState();
    if (!data || typeof data !== 'object') return out;
    out.prologueSeen = data.prologueSeen === true;
    out.endingSeen = data.endingSeen === true;
    out.legacyNoticeSeen = data.legacyNoticeSeen === true;
    // 2.0.1 より前の記録（missionRevision がない）は、ミッション条件の改定前の記録として引き継ぐ
    const before201 = typeof data.missionRevision !== 'string';
    out.updateNoticePending = before201 ? false : data.updateNoticePending === true;
    const validIds = S4.MISSION_STAGES.map(function (s) { return String(s.id); });
    if (data.stages && typeof data.stages === 'object') {
      Object.keys(data.stages).forEach(function (k) {
        if (validIds.indexOf(k) < 0) return;
        const src = data.stages[k];
        if (before201 && k === String(S4.MISSION_EX_ID) && src && typeof src === 'object' && !src.legacyTagBest) {
          // EX：旧タッグ戦の自己ベストを legacyTagBest に分け、新しい3人個人戦の自己ベストは空から始める
          // （★・回数・初回クリア日時はそのまま）
          const moved = Object.assign({}, src, { legacyTagBest: src.bestRecords || null, bestRecords: null });
          out.stages[k] = sanitizeRecord(moved, maxRemainingOf(k));
          return;
        }
        out.stages[k] = sanitizeRecord(src, maxRemainingOf(k));
      });
    }
    // 2.0.0 の攻略記録（いずれかのステージに挑戦した記録）があれば、改定の案内を一度表示する
    if (before201) {
      out.updateNoticePending = Object.keys(out.stages).some(function (k) { return out.stages[k].attempts > 0 || out.stages[k].completedBattles > 0; });
    }
    const storyIds = S4.STORY_ORDER || null;
    out.readStoryIds = stringList(data.readStoryIds, storyIds);
    out.skippedStoryIds = stringList(data.skippedStoryIds, storyIds);
    out.seenCelebrationIds = stringList(data.seenCelebrationIds, S4.Mission.CELEBRATION_ORDER);
    if (Array.isArray(data.attemptLog)) {
      data.attemptLog.forEach(function (a) {
        if (a && typeof a.id === 'string' && validIds.indexOf(String(a.stageId)) >= 0 && (a.status === 'started' || a.status === 'done')) {
          out.attemptLog.push({ id: a.id, stageId: String(a.stageId), status: a.status });
        }
      });
      out.attemptLog = out.attemptLog.slice(-ATTEMPT_LOG_MAX);
    }
    return out;
  }

  /**
   * 保存領域を指定して記録を管理するオブジェクトを作る（テストでは偽の localStorage を渡す）。
   * @param {function():Storage|null} getStorage
   */
  function createStore(getStorage, nowFn) {
    const now = nowFn || function () { return Date.now(); };
    const store = {
      KEY: KEY,
      state: emptyState(),
      loaded: false,
      lastError: null, // 'unavailable' | 'write' | null
      recovered: false, // 壊れたデータを退避して初期状態から始めた
      legacyExists: false, // Ver.1.4.0 の攻略記録（secret4.mission.v1）が端末内にある

      storage: function () {
        try { return getStorage ? getStorage() : null; } catch (e) { return null; }
      },

      load: function () {
        const ls = this.storage();
        this.recovered = false;
        let data = null;
        if (ls) {
          let raw = null;
          try { raw = ls.getItem(KEY); } catch (e) { raw = null; this.lastError = 'unavailable'; }
          if (raw) {
            try {
              data = JSON.parse(raw);
            } catch (e) {
              // 壊れたデータは削除せず退避する
              try { ls.setItem(BACKUP_KEY, raw); } catch (e2) { /* 退避できなくても続行 */ }
              this.recovered = true;
              data = null;
            }
          }
        }
        this.state = sanitize(data);
        this.loaded = true;
        this.legacyExists = false;
        if (ls) {
          // 旧記録は存在の確認だけ（読み込んだ内容は使わず、削除・変換もしない）
          try { this.legacyExists = ls.getItem(LEGACY_KEY) != null; } catch (e) { this.legacyExists = false; }
        }
        return this.state;
      },

      /** 旧ルールの記録についての案内を表示するか（旧記録があり、まだ表示していない） */
      needsLegacyNotice: function () {
        this.ensure();
        return this.legacyExists && !this.state.legacyNoticeSeen;
      },
      markLegacyNoticeSeen: function () {
        const s = this.ensure();
        if (s.legacyNoticeSeen) return;
        s.legacyNoticeSeen = true;
        this.save();
      },

      /** ミッション条件の改定（Ver.2.0.1）についての案内を表示するか（2.0.0 の攻略記録があり、まだ表示していない） */
      needsUpdateNotice: function () {
        return this.ensure().updateNoticePending === true;
      },
      markUpdateNoticeSeen: function () {
        const s = this.ensure();
        if (!s.updateNoticePending) return;
        s.updateNoticePending = false;
        this.save();
      },

      ensure: function () {
        if (!this.loaded) this.load();
        return this.state;
      },

      /** 現在の記録を保存する。失敗しても記録はメモリ上に残る。成功なら true */
      save: function () {
        const ls = this.storage();
        if (!ls) { this.lastError = 'unavailable'; return false; }
        try {
          ls.setItem(KEY, JSON.stringify(this.state));
          this.lastError = null;
          return true;
        } catch (e) {
          this.lastError = 'write';
          return false;
        }
      },

      /** 保存できていない記録があれば保存し直す（Ver.2.3.0：引き継ぎの前）。読み込めなかったときは、空の記録で上書きしないよう何もしない */
      flush: function () {
        if (!this.lastError) return true;
        return this.lastError === 'write' && this.save();
      },

      progress: function () {
        return S4.Mission.progress(this.ensure());
      },

      record: function (stageId) {
        return this.ensure().stages[String(stageId)] || S4.Mission.emptyRecord();
      },

      _attempt: function (id) {
        return this.ensure().attemptLog.find(function (a) { return a.id === id; }) || null;
      },

      /**
       * 対戦開始（手札選択が終わって対戦が始まった時点）：挑戦回数を1加算する。同じ挑戦IDは1回だけ。
       * @returns {boolean} 反映した
       */
      recordStart: function (attemptId, stageId) {
        const s = this.ensure();
        if (!attemptId || !S4.Mission.stage(stageId) || this._attempt(attemptId)) return false;
        const k = String(stageId);
        const rec = s.stages[k] ? s.stages[k] : S4.Mission.emptyRecord();
        rec.attempts++;
        rec.lastPlayedAt = now();
        s.stages[k] = rec;
        s.attemptLog.push({ id: attemptId, stageId: k, status: 'started' });
        s.attemptLog = s.attemptLog.slice(-ATTEMPT_LOG_MAX);
        this.save();
        return true;
      },

      /**
       * 対戦の結果（勝利・敗北）を反映する。同じ挑戦IDは1回だけ（2回目以降は null）。
       * 達成フラグは論理和で累積し、一度獲得した★は失われない。
       * @param {object} ev S4.Mission.evaluate() の結果
       * @returns {null|{ev, before, after, newMissions, newStars, bestUpdated, diff, saved}}
       */
      recordEnd: function (attemptId, stageId, ev) {
        const s = this.ensure();
        if (!attemptId || !S4.Mission.stage(stageId)) return null;
        let a = this._attempt(attemptId);
        if (a && a.status === 'done') return null;
        const k = String(stageId);
        if (!a) {
          // 開始の記録が無い場合（通常は起こらない）も、挑戦として数えてから結果を反映する
          this.recordStart(attemptId, stageId);
          a = this._attempt(attemptId);
        }
        const before = S4.Mission.progress(s);
        const r = S4.Mission.applyBattle(s.stages[k], ev, now());
        s.stages[k] = r.record;
        a.status = 'done';
        const after = S4.Mission.progress(s);
        const saved = this.save();
        return {
          ev: ev,
          stageId: k,
          before: before,
          after: after,
          record: r.record,
          newMissions: r.newMissions,
          newStars: r.newStars,
          bestUpdated: r.bestUpdated,
          diff: S4.Mission.diffProgress(before, after, S4.STORY_ORDER),
          saved: saved
        };
      },

      isFinalized: function (attemptId) {
        const a = this._attempt(attemptId);
        return !!(a && a.status === 'done');
      },

      markPrologueSeen: function () {
        const s = this.ensure();
        if (s.prologueSeen) return;
        s.prologueSeen = true;
        this.save();
      },

      /** エンディング演出がまだ（EXをクリア済みで、一度も見ていない） */
      needsEnding: function () {
        return !this.ensure().endingSeen && !!this.progress().cleared[S4.MISSION_EX_ID];
      },
      markEndingSeen: function () {
        const s = this.ensure();
        if (s.endingSeen) return;
        s.endingSeen = true;
        this.save();
      },

      /** ストーリーを最後まで読んだ（既読）。以前スキップした記録は外す */
      markStoryRead: function (id) {
        const s = this.ensure();
        if (s.readStoryIds.indexOf(id) < 0) s.readStoryIds.push(id);
        s.skippedStoryIds = s.skippedStoryIds.filter(function (x) { return x !== id; });
        this.save();
      },

      /** ストーリーをスキップした（既読でなければ「スキップ済み・未読」） */
      markStorySkipped: function (id) {
        const s = this.ensure();
        if (s.readStoryIds.indexOf(id) >= 0 || s.skippedStoryIds.indexOf(id) >= 0) return;
        s.skippedStoryIds.push(id);
        this.save();
      },

      markCelebrations: function (ids) {
        const s = this.ensure();
        let changed = false;
        (ids || []).forEach(function (id) {
          if (s.seenCelebrationIds.indexOf(id) < 0) { s.seenCelebrationIds.push(id); changed = true; }
        });
        if (changed) this.save();
      },

      /** ミッションモードの攻略記録だけを削除する（通常の設定は変更しない） */
      reset: function () {
        // 旧記録（secret4.mission.v1）には触れない。旧記録の案内を表示済みであることは引き継ぐ
        const noticeSeen = this.state.legacyNoticeSeen;
        this.state = emptyState();
        this.state.legacyNoticeSeen = noticeSeen;
        this.loaded = true;
        const ls = this.storage();
        if (!ls) { this.lastError = 'unavailable'; return false; }
        try {
          ls.removeItem(KEY);
          this.lastError = null;
          return true;
        } catch (e) {
          this.lastError = 'write';
          return false;
        }
      }
    };
    return store;
  }

  /** 新しい挑戦ID（対戦ごとに一意） */
  let seq = 0;
  function newAttemptId() {
    seq++;
    return 'a' + Date.now().toString(36) + '-' + seq.toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
  }

  S4.MissionStorage = {
    KEY: KEY,
    BACKUP_KEY: BACKUP_KEY,
    LEGACY_KEY: LEGACY_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    RULE_VERSION: RULE_VERSION,
    missionRevision: missionRevision,
    emptyState: emptyState,
    sanitize: sanitize,
    createStore: createStore,
    newAttemptId: newAttemptId
  };
  S4.MissionStore = createStore(function () { return root.localStorage || null; });
})(typeof globalThis !== 'undefined' ? globalThis : window);
