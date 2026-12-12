/* =========================================================
 * SECRET 4 - storage.js
 * localStorage による設定保存。
 * 保存するもの：
 *   効果音ON/OFF・CPUの速さ
 *   みんなで対戦：最後の難易度・先攻設定・人数・各プレイヤーの種類（人間/CPU）・各CPUのレベル
 *   CPU対戦　　：最後の難易度・先攻設定・人数・最後に選んだCPUレベル・各CPUのレベル
 * （古い保存データに無い項目は既定値を使う。CPU対戦と「みんなで対戦」の設定は別々に保存する）
 * 対戦中の手札・中央カードの配置・CPUの記憶は保存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.settings.v1';
  const LV = function () { return S4.CPU_DEFAULT_LEVEL || '3'; };

  const DEFAULTS = {
    soundEnabled: true,
    cpuSpeed: 'normal',
    // みんなで対戦
    lastDifficulty: S4.DEFAULT_SETTINGS.difficulty,
    lastFirstPlayer: S4.DEFAULT_SETTINGS.firstPlayer,
    lastPlayerCount: 2,
    lastVersusTypes: ['human', 'human', 'human', 'human'],
    lastVersusLevels: [null, LV(), LV(), LV()],
    // CPU対戦
    lastCpuPlayerCount: 2,
    lastCpuDifficulty: S4.DEFAULT_SETTINGS.difficulty,
    lastCpuFirstPlayer: S4.DEFAULT_SETTINGS.firstPlayer,
    lastCpuLevel: LV(),
    lastCpuLevels: [null, LV(), LV(), LV()]
  };

  function validLevel(v) {
    return (S4.CPU_LEVELS || []).indexOf(String(v)) >= 0;
  }
  function validFirst(v, count) {
    return v === 'random' || (Number.isInteger(v) && v >= 0 && v < count);
  }
  function levelsOf(arr) {
    const out = DEFAULTS.lastCpuLevels.slice();
    if (Array.isArray(arr)) for (let i = 1; i < 4; i++) if (validLevel(arr[i])) out[i] = String(arr[i]);
    return out;
  }

  function load() {
    let data = {};
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (raw) data = JSON.parse(raw) || {};
    } catch (e) {
      data = {};
    }
    const out = JSON.parse(JSON.stringify(DEFAULTS));
    if (typeof data.soundEnabled === 'boolean') out.soundEnabled = data.soundEnabled;
    if (S4.CPU_SPEEDS && S4.CPU_SPEEDS[data.cpuSpeed]) out.cpuSpeed = data.cpuSpeed;

    if (data.lastDifficulty === 'beginner' || data.lastDifficulty === 'basic') out.lastDifficulty = data.lastDifficulty;
    if (S4.SUPPORTED_PLAYER_COUNTS.indexOf(data.lastPlayerCount) >= 0) out.lastPlayerCount = data.lastPlayerCount;
    if (validFirst(data.lastFirstPlayer, out.lastPlayerCount)) out.lastFirstPlayer = data.lastFirstPlayer;
    if (Array.isArray(data.lastVersusTypes)) {
      for (let i = 1; i < 4; i++) if (data.lastVersusTypes[i] === 'cpu' || data.lastVersusTypes[i] === 'human') out.lastVersusTypes[i] = data.lastVersusTypes[i];
    }
    out.lastVersusTypes[0] = 'human'; // 1Pは常に人間
    out.lastVersusLevels = levelsOf(data.lastVersusLevels);

    if (S4.SUPPORTED_PLAYER_COUNTS.indexOf(data.lastCpuPlayerCount) >= 0) out.lastCpuPlayerCount = data.lastCpuPlayerCount;
    if (data.lastCpuDifficulty === 'beginner' || data.lastCpuDifficulty === 'basic') out.lastCpuDifficulty = data.lastCpuDifficulty;
    if (validFirst(data.lastCpuFirstPlayer, out.lastCpuPlayerCount)) out.lastCpuFirstPlayer = data.lastCpuFirstPlayer;
    if (validLevel(data.lastCpuLevel)) out.lastCpuLevel = String(data.lastCpuLevel);
    out.lastCpuLevels = levelsOf(data.lastCpuLevels);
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

  S4.Storage = { load: load, save: save, KEY: KEY, DEFAULTS: DEFAULTS };
})(typeof globalThis !== 'undefined' ? globalThis : window);
