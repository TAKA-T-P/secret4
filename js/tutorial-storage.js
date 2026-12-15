/* =========================================================
 * SECRET 4 - tutorial-storage.js（Ver.2.1.0）
 * チュートリアルの記録（localStorage：secret4.tutorial.v1）。DOMに依存しない。
 *   保存するのは「初回の案内を見たか（introSeen）」「クリアしたか（completed）」だけ。
 *   途中経過・対戦の成績は保存しない。通常の設定（secret4.settings.v1）や
 *   名探偵への道の記録（secret4.mission.v1／v2）には書き込まない。
 *   一度クリアすると、再挑戦や途中終了でクリア済みが取り消されることはない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.tutorial.v1';
  const SCHEMA = 1;

  function fresh() {
    return { schemaVersion: SCHEMA, introSeen: false, completed: false };
  }

  function store() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }

  /** 正しい形にする（不正な値は初期状態）。クリアしていれば、初回の案内は見たことにする */
  function sanitize(d) {
    const out = fresh();
    if (d && typeof d === 'object') {
      out.completed = d.completed === true;
      out.introSeen = out.completed || d.introSeen === true;
    }
    return out;
  }

  function load() {
    const ls = store();
    try {
      const raw = ls && ls.getItem(KEY);
      return sanitize(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return fresh(); // 壊れたデータは初期状態として扱う（次の保存で上書き）
    }
  }

  function write(data) {
    const ls = store();
    const d = { schemaVersion: SCHEMA, introSeen: !!data.introSeen, completed: !!data.completed };
    try {
      if (ls) ls.setItem(KEY, JSON.stringify(d));
    } catch (e) {
      /* プライベートモード等で保存できない場合は無視 */
    }
    return d;
  }

  /** 初回の案内を表示・確認した（「あとで遊ぶ」でも記録する） */
  function markIntroSeen() {
    const d = load();
    d.introSeen = true;
    return write(d);
  }

  /** クリアした（案内も見たことにする）。クリア済みは取り消さない */
  function markCompleted() {
    const d = load();
    d.introSeen = true;
    d.completed = true;
    return write(d);
  }

  S4.TutorialStorage = { KEY: KEY, SCHEMA_VERSION: SCHEMA, sanitize: sanitize, load: load, markIntroSeen: markIntroSeen, markCompleted: markCompleted };
})(typeof globalThis !== 'undefined' ? globalThis : window);
