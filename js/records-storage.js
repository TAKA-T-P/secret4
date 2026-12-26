/* =========================================================
 * SECRET 4 - records-storage.js（Ver.2.2.0）
 * 累積プレイ記録と獲得済み実績の保存（localStorage：secret4.records.v1）。DOMに依存しない。
 *
 * - 記録と実績は1つのデータにまとめ、「記録の加算 → 実績の判定 → 保存」を1回の処理で行う（片方だけ更新されない）。
 * - 更新のたびに保存済みのデータを読み直してから加算する（別のタブで増えた記録を古い値で上書きしない）。
 * - 保存できなかった更新は pending に残し、次の更新・画面を開いたときに読み直したデータへ加えて保存し直す。
 *   保存できていない間は lastError が入り、saved:false を返す（保存済みとして扱わない）。
 * - 壊れたデータ・不正な値は、元のデータを …corrupt-backup に残してから、使える部分だけで復旧する。
 * - ほかの保存キー（settings.v1・mission.v1／v2・tutorial.v1）には書き込まない。
 * - 検証（sanitize）・文字列化（serialize）・読み取り（parse）を分けてある（将来の引き継ぎコード用）。
 * 対戦の履歴・日時・手札・敗北や失敗の累積は保存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.records.v1';
  const BACKUP_KEY = 'secret4.records.v1.corrupt-backup';
  const SCHEMA_VERSION = 1;

  function emptyState() {
    return {
      schemaVersion: SCHEMA_VERSION,
      records: S4.Records.empty(),
      achievements: {
        unlockedIds: [],
        unseenIds: [], // まだ詳細を見ていない実績（NEW表示）
        completeSeen: false // 全実績コンプリートの演出を表示した
        // endingSeen: true …完全制覇のエンディング演出を見た（Ver.2.3.0）。見たときだけ付ける（これまでの記録・引き継ぎコードの形を変えない）
      }
    };
  }

  /**
   * 検証して正しい形にする。不正な値は0（空）にし、定義にない実績ID・重複は取り除く。
   * @returns {{state:object, repaired:boolean}} repaired：直した箇所がある
   */
  function sanitize(data) {
    const state = emptyState();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { state: state, repaired: true };
    let repaired = data.schemaVersion !== SCHEMA_VERSION;
    const obj = function (v) {
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
      repaired = true;
      return {};
    };
    const copy = function (dst, src) {
      Object.keys(dst).forEach(function (k) {
        if (typeof dst[k] === 'object') copy(dst[k], obj(src[k]));
        else if (Number.isSafeInteger(src[k]) && src[k] >= 0) dst[k] = src[k];
        else repaired = true;
      });
    };
    copy(state.records, obj(data.records));
    if (state.records.maxCombo > S4.Records.MAX_COMBO) {
      state.records.maxCombo = S4.Records.MAX_COMBO;
      repaired = true;
    }
    // Secret5 の最高コンボ（2.4.1）：1以上のときだけある項目。ない記録（2.4.0 以前）はそのまま正しい形
    const src = data.records && typeof data.records === 'object' ? data.records : {};
    if ('maxComboSecret5' in src) {
      const v = src.maxComboSecret5;
      if (Number.isSafeInteger(v) && v >= 1) {
        state.records.maxComboSecret5 = Math.min(v, S4.Records.MAX_COMBO_SECRET5);
        if (v > S4.Records.MAX_COMBO_SECRET5) repaired = true;
      } else repaired = true;
    }
    const list = function (v, allowed) {
      if (!Array.isArray(v)) { repaired = true; return []; }
      const out = v.filter(function (x, i) { return allowed.indexOf(x) >= 0 && v.indexOf(x) === i; });
      if (out.length !== v.length) repaired = true;
      return out;
    };
    const a = obj(data.achievements);
    state.achievements.unlockedIds = list(a.unlockedIds, S4.Achievements.ids());
    state.achievements.unseenIds = list(a.unseenIds, state.achievements.unlockedIds);
    state.achievements.completeSeen = a.completeSeen === true;
    if (a.endingSeen === true) state.achievements.endingSeen = true;
    return { state: state, repaired: repaired };
  }

  function serialize(state) {
    return JSON.stringify(state);
  }
  function parse(raw) {
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    return sanitize(data);
  }

  /** 条件を満たした実績を獲得済みにする。@returns 新しく獲得したID */
  function unlock(state, ctx, quiet) {
    const a = state.achievements;
    const ids = S4.Achievements.newlyMet(state.records, ctx, a.unlockedIds);
    a.unlockedIds = a.unlockedIds.concat(ids);
    if (!quiet) a.unseenIds = a.unseenIds.concat(ids);
    return ids;
  }

  /** @param {function():Storage|null} getStorage テストでは偽の localStorage を渡す */
  function createStore(getStorage) {
    let pending = []; // 保存できていない更新（state を書き換える関数）
    return {
      KEY: KEY,
      state: emptyState(),
      lastError: null, // 'unavailable' | 'write' | null
      recovered: false, // 壊れた・不正なデータを直して読み込んだ

      /** 保存済みのデータ。ls が null なら読み書きできない（読めないのに空のデータで上書きしない） */
      _read: function () {
        const none = { ls: null, state: emptyState(), repaired: false };
        let ls = null;
        let raw = null;
        try {
          ls = getStorage();
          if (!ls) return none;
          raw = ls.getItem(KEY);
        } catch (e) {
          return none;
        }
        if (raw == null) return { ls: ls, state: emptyState(), repaired: false };
        const p = parse(raw);
        if (p.repaired) {
          this.recovered = true;
          try { ls.setItem(BACKUP_KEY, raw); } catch (e) { /* 退避できなくても続行 */ }
        }
        return { ls: ls, state: p.state, repaired: p.repaired };
      },

      /** 保存済みのデータを読み直す（保存できていない更新があれば加えた状態にする） */
      load: function () {
        const d = this._read();
        pending.forEach(function (op) { op(d.state); });
        this.state = d.state;
        return this.state;
      },

      /** 読み直し → 更新 → 保存 を1回の処理で行う。内容が変わらなければ書き込まない */
      _update: function (op) {
        const d = this._read();
        const before = serialize(d.state);
        const ops = pending.concat([op]);
        let ret;
        ops.forEach(function (f) { ret = f(d.state); });
        this.state = d.state;
        const text = serialize(d.state);
        if (text === before && !d.repaired) return { ret: ret, saved: true };
        this.lastError = d.ls ? null : 'unavailable';
        if (d.ls) {
          try { d.ls.setItem(KEY, text); } catch (e) { this.lastError = 'write'; }
        }
        pending = this.lastError ? ops : [];
        return { ret: ret, saved: !this.lastError };
      },

      /** 保存できていない更新があれば保存し直す（Ver.2.3.0：引き継ぎの前）。@returns すべて保存できているか */
      flush: function () {
        if (!pending.length) return true;
        const saved = this._update(function () {}).saved;
        if (saved) pending = []; // 保存済みの内容と同じで、書き込みが不要だった場合も含む
        return saved;
      },
      /** 保存できていない更新を捨てる（Ver.2.3.0：引き継ぎで記録を置き換えた後。古い成果を足さない） */
      discardPending: function () {
        pending = [];
        this.lastError = null;
      },

      /** 1回の対戦の成果を加え、そのまま実績も判定して保存する */
      commitBattle: function (delta, ctx) {
        const r = this._update(function (s) {
          S4.Records.apply(s.records, delta);
          return unlock(s, ctx);
        });
        return { newIds: r.ret, saved: r.saved };
      },

      /** 記録は変えずに実績だけを判定する（起動時・攻略記録やチュートリアルの更新後・探偵ファイルを開いたとき） */
      syncAchievements: function (ctx) {
        const r = this._update(function (s) { return unlock(s, ctx); });
        return { newIds: r.ret, saved: r.saved };
      },

      /** NEW表示を消す。ids を省略するとすべて */
      markSeen: function (ids) {
        return this._update(function (s) {
          s.achievements.unseenIds = ids ? s.achievements.unseenIds.filter(function (x) { return ids.indexOf(x) < 0; }) : [];
        }).saved;
      },

      markCompleteSeen: function () {
        return this._update(function (s) { s.achievements.completeSeen = true; }).saved;
      },

      /** 完全制覇のエンディング演出を見た（スキップを含む）。探偵ファイルに王冠を出す */
      markEndingSeen: function () {
        return this._update(function (s) { s.achievements.endingSeen = true; }).saved;
      },
      /** 完全制覇の画面は表示済みで、エンディング演出をまだ見ていない（この機能が付く前に達成した人・途中で閉じた人） */
      needsEnding: function () {
        const a = this.state.achievements;
        return a.completeSeen && !a.endingSeen && S4.Achievements.counts(a.unlockedIds).complete;
      },

      /**
       * 累積記録と実績を初期化する（このキーだけ）。攻略記録・チュートリアルから判定できる実績は、
       * その場で付け直す（すでに知っている成果なので NEW にはしない）。
       */
      reset: function (ctx) {
        pending = [];
        return this._update(function (s) {
          Object.assign(s, emptyState());
          unlock(s, ctx, true);
        }).saved;
      }
    };
  }

  S4.RecordsStorage = {
    KEY: KEY,
    BACKUP_KEY: BACKUP_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    emptyState: emptyState,
    sanitize: sanitize,
    serialize: serialize,
    parse: parse,
    createStore: createStore
  };
  S4.RecordsStore = createStore(function () { return root.localStorage || null; });
})(typeof globalThis !== 'undefined' ? globalThis : window);
