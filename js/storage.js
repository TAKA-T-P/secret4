/* =========================================================
 * SECRET 4 - storage.js
 * localStorage による設定保存。
 * 保存するもの：効果音ON/OFF・最後の難易度・最後の先攻設定のみ。
 * 対戦中の手札や中央カードの配置は保存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.settings.v1';

  const DEFAULTS = {
    soundEnabled: true,
    lastDifficulty: S4.DEFAULT_SETTINGS.difficulty,
    lastFirstPlayer: S4.DEFAULT_SETTINGS.firstPlayer
  };

  function load() {
    let data = {};
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (raw) data = JSON.parse(raw) || {};
    } catch (e) {
      data = {};
    }
    const out = Object.assign({}, DEFAULTS);
    if (typeof data.soundEnabled === 'boolean') out.soundEnabled = data.soundEnabled;
    if (data.lastDifficulty === 'beginner' || data.lastDifficulty === 'basic') out.lastDifficulty = data.lastDifficulty;
    if (data.lastFirstPlayer === 'random' || data.lastFirstPlayer === 0 || data.lastFirstPlayer === 1) {
      out.lastFirstPlayer = data.lastFirstPlayer;
    }
    return out;
  }

  function save(partial) {
    const next = Object.assign(load(), partial || {});
    try {
      root.localStorage && root.localStorage.setItem(KEY, JSON.stringify(next));
    } catch (e) {
      /* プライベートモード等で保存できない場合は無視 */
    }
    return next;
  }

  S4.Storage = { load: load, save: save, KEY: KEY };
})(typeof globalThis !== 'undefined' ? globalThis : window);
