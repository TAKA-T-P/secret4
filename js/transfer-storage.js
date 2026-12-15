/* =========================================================
 * SECRET 4 - transfer-storage.js（Ver.2.3.0）
 * 引き継ぎで3つの記録をまとめて置き換える処理。DOMに依存しない。
 *
 * localStorage には複数のキーを一度に書き換える機能がないため、次の順に行い、途中で止まっても元に戻せるようにする。
 *   1. 処理中のデータ（pending）を保存：元の3つの記録と、それまでのバックアップを含む。ここで失敗すれば何も変わらない
 *   2. バックアップ（backup）を保存：「直前の記録に戻す」で使う（1回分だけ）
 *   3. 3つの記録を書き込み、読み直して確かめる
 *   4. pending を phase:'done' に書き換える ← ここで完了が確定する
 *   5. pending を消す（「戻す」の場合は、使ったバックアップも消す）
 * 4 までに失敗すれば元の記録に戻す。ページが閉じられた場合は、次に起動したときの recover が
 * 'writing' なら元に戻し、'done' なら置き換えた記録を残す。
 * 通常の設定（settings.v1）・旧ルールの攻略記録（mission.v1）・corrupt-backup には触れない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const BACKUP_KEY = 'secret4.transfer-backup.v1';
  const PENDING_KEY = 'secret4.transfer-pending.v1';
  const SCHEMA_VERSION = 1;
  /** 引き継ぎの対象（これ以外のキーは読まない・書かない） */
  const KEYS = { records: S4.RecordsStorage.KEY, mission: S4.MissionStorage.KEY, tutorial: S4.TutorialStorage.KEY };
  const NAMES = Object.keys(KEYS);

  function readRaws(ls) {
    const out = {};
    NAMES.forEach(function (n) { out[n] = ls.getItem(KEYS[n]); });
    return out;
  }
  function sameRaws(a, b) {
    return NAMES.every(function (n) { return a[n] === b[n]; });
  }
  /** 保存値と、キーがあったかどうかを分けて残す */
  function wrap(raws) {
    const out = {};
    NAMES.forEach(function (n) { out[n] = { exists: raws[n] != null, raw: raws[n] }; });
    return out;
  }
  function unwrap(prev) {
    const out = {};
    const ok = !!prev && NAMES.every(function (n) {
      const x = prev[n];
      if (!x || typeof x.exists !== 'boolean' || (x.exists && typeof x.raw !== 'string')) return false;
      out[n] = x.exists ? x.raw : null;
      return true;
    });
    return ok ? out : null;
  }
  function parse(raw) {
    try {
      const d = JSON.parse(raw);
      return d && d.schemaVersion === SCHEMA_VERSION ? d : null;
    } catch (e) {
      return null;
    }
  }
  /** 1つのキーを書き（null なら消し）、読み直して確かめる。違っていれば例外 */
  function put(ls, key, raw) {
    if (ls.getItem(key) === raw) return;
    if (raw == null) ls.removeItem(key);
    else ls.setItem(key, raw);
    if (ls.getItem(key) !== raw) throw new Error('verify');
  }

  /** pending の内容へ戻す。@returns 元の3つの記録に戻ったことを確かめられたか（失敗なら pending を残す） */
  function rollback(ls, pend) {
    const raws = unwrap(pend.previousData);
    const restore = function () { NAMES.forEach(function (n) { put(ls, KEYS[n], raws[n]); }); };
    try {
      try {
        restore();
      } catch (e) {
        // 容量が足りない場合：同じ内容が pending にあるものを先に消して、場所を空けてから書き直す
        if (ls.getItem(PENDING_KEY) == null) return false;
        ls.removeItem(BACKUP_KEY);
        NAMES.forEach(function (n) { if (ls.getItem(KEYS[n]) !== raws[n]) ls.removeItem(KEYS[n]); });
        restore();
      }
      if (!sameRaws(readRaws(ls), raws)) return false;
    } catch (e) {
      return false;
    }
    const backup = pend.previousBackup == null ? null : pend.previousBackup;
    let backupBack = false;
    try { put(ls, BACKUP_KEY, backup); backupBack = true; } catch (e) { /* pending を消した後にもう一度 */ }
    try { ls.removeItem(PENDING_KEY); } catch (e) { /* 次の起動時に、同じ内容へ戻すだけなので害はない */ }
    if (!backupBack) { try { put(ls, BACKUP_KEY, backup); } catch (e) { /* 3つの記録は戻っている */ } }
    return true;
  }

  /** 完了が確定した後の片付け。途中で止まっても、次の起動時に続きから行う */
  function finish(ls, kind) {
    try {
      if (kind === 'undo') ls.removeItem(BACKUP_KEY);
      ls.removeItem(PENDING_KEY);
    } catch (e) { /* 次の起動時に片付ける */ }
  }

  /** @param {function():Storage|null} getStorage テストでは偽の localStorage を渡す */
  function createStore(getStorage) {
    function storage() {
      let ls = null;
      try { ls = getStorage(); } catch (e) { ls = null; }
      if (!ls) throw S4.TransferCodec.error('unavailable');
      return ls;
    }

    return {
      /** 3つの記録の保存値（文字列のまま。ないキーは null） */
      readRaws: function () {
        const ls = storage();
        try { return readRaws(ls); } catch (e) { throw S4.TransferCodec.error('unavailable'); }
      },

      /**
       * 3つの記録を next に置き換える。
       * @param {object} next { records, mission, tutorial }（文字列。null ならキーを消す）
       * @param {object} base 確認画面を出したときの保存値。今の値と違えば何もしない
       * @param {'import'|'undo'} kind undo：バックアップから戻す（バックアップを作らず、成功したら消す）
       * @returns {null|string} 成功なら null。'unavailable'｜'changed'｜'backup'｜'write'（元に戻した）｜'rollback'（戻せていない）
       */
      apply: function (next, base, kind) {
        let ls;
        let before;
        let oldBackup;
        try {
          ls = storage();
          before = readRaws(ls);
          oldBackup = ls.getItem(BACKUP_KEY);
        } catch (e) {
          return 'unavailable';
        }
        if (!sameRaws(before, base)) return 'changed';
        const at = new Date().toISOString();
        const pend = { schemaVersion: SCHEMA_VERSION, phase: 'writing', kind: kind, createdAt: at, previousData: wrap(before), previousBackup: oldBackup };
        try {
          put(ls, PENDING_KEY, JSON.stringify(pend));
          if (kind !== 'undo') put(ls, BACKUP_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, createdAt: at, previousData: pend.previousData }));
        } catch (e) {
          return rollback(ls, pend) ? 'backup' : 'rollback';
        }
        try {
          NAMES.forEach(function (n) { put(ls, KEYS[n], next[n]); });
          if (!sameRaws(readRaws(ls), next)) throw new Error('verify');
          put(ls, PENDING_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, phase: 'done', kind: kind, createdAt: at }));
        } catch (e) {
          return rollback(ls, pend) ? 'write' : 'rollback';
        }
        finish(ls, kind);
        return null;
      },

      hasPending: function () {
        try { return storage().getItem(PENDING_KEY) != null; } catch (e) { return false; }
      },

      /**
       * 途中で止まった引き継ぎの後始末（起動時、ほかの保存データを読む前に行う）。
       * @returns {'none'|'done'|'restored'|'failed'}
       */
      recover: function () {
        let ls;
        let raw;
        try { ls = storage(); raw = ls.getItem(PENDING_KEY); } catch (e) { return 'none'; }
        if (raw == null) return 'none';
        const p = parse(raw);
        if (p && p.phase === 'done') {
          finish(ls, p.kind);
          return 'done';
        }
        if (!p || p.phase !== 'writing' || !unwrap(p.previousData)) {
          // 読めない処理中データからは戻せない。記録には触れず、バックアップは残す
          finish(ls);
          return 'none';
        }
        return rollback(ls, p) ? 'restored' : 'failed';
      },

      /** 直前の引き継ぎの前の記録。@returns {null|{createdAt:string, raws:object}} */
      backup: function () {
        let p = null;
        try { p = parse(storage().getItem(BACKUP_KEY)); } catch (e) { return null; }
        const raws = p && unwrap(p.previousData);
        return raws && !isNaN(new Date(p.createdAt)) ? { createdAt: p.createdAt, raws: raws } : null;
      },

      /** 記録をリセットしたとき：古いバックアップから記録が復活しないようにする */
      dropBackup: function () {
        try { storage().removeItem(BACKUP_KEY); } catch (e) { /* 保存領域が使えない */ }
      }
    };
  }

  S4.TransferStorage = { BACKUP_KEY: BACKUP_KEY, PENDING_KEY: PENDING_KEY, KEYS: KEYS, createStore: createStore };
  S4.TransferStore = createStore(function () { return root.localStorage || null; });
})(typeof globalThis !== 'undefined' ? globalThis : window);
