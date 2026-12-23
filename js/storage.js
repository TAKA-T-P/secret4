/* =========================================================
 * SECRET 4 - storage.js
 * localStorage による設定保存。
 * 保存するもの：
 *   BGM（ON/OFF・音量）・効果音（ON/OFF・音量）・演出モード・CPUのセリフ ON/OFF・CPUの速さ・ふりがな ON/OFF
 *   みんなで対戦：最後の難易度・先攻設定・人数・各プレイヤーの種類（人間/CPU）・各CPUのレベル
 *   CPU対戦　　：最後の難易度・先攻設定・人数・最後に選んだCPUレベル・各CPUのレベル
 * （古い保存データに無い項目は既定値を使う。CPU対戦と「みんなで対戦」の設定は別々に保存する）
 * 対戦中の手札・場札の配置・CPUの記憶は保存しない（対戦記録・実績なども保存しない）。
 * 第3段階までの効果音の設定（soundEnabled）は seEnabled に引き継ぎ、以後は seEnabled で保存する。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const KEY = 'secret4.settings.v1';
  const LV = function () { return S4.CPU_DEFAULT_LEVEL || '3'; };

  const AD = (S4.AUDIO_CONFIG && S4.AUDIO_CONFIG.defaults) || { bgmEnabled: false, bgmVolume: 0.4, seEnabled: true, seVolume: 0.7 };
  const EFFECT_MODES = ['standard', 'simple'];

  const DEFAULTS = {
    bgmEnabled: AD.bgmEnabled,
    bgmVolume: AD.bgmVolume,
    seEnabled: AD.seEnabled,
    seVolume: AD.seVolume,
    effectMode: 'standard',
    cpuSpeechEnabled: true,
    cpuSpeed: 'normal',
    furiganaEnabled: true, // ふりがな（Ver.2.3.1。保存データに無ければ ON）
    // みんなで対戦
    lastDifficulty: S4.DEFAULT_SETTINGS.difficulty,
    lastFirstPlayer: S4.DEFAULT_SETTINGS.firstPlayer,
    lastPlayerCount: 2,
    lastVersusTypes: ['human', 'human', 'human', 'human'],
    lastVersusLevels: [null, LV(), LV(), LV()],
    lastKingRule: false, // キングルール（2.3.2）：みんなで対戦
    lastCpuKingRule: false, // キングルール（2.3.2）：CPU対戦
    // CPU対戦
    lastCpuPlayerCount: 2,
    lastCpuDifficulty: S4.DEFAULT_SETTINGS.difficulty,
    lastCpuFirstPlayer: S4.DEFAULT_SETTINGS.firstPlayer,
    lastCpuLevel: LV(),
    lastCpuLevels: [null, LV(), LV(), LV()]
  };

  /** 音量（0～1）。範囲外は補正、数値でなければ null */
  function volumeOf(v) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  }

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
    // 効果音：新しい設定（seEnabled）が無ければ旧設定（soundEnabled）を引き継ぐ
    if (typeof data.seEnabled === 'boolean') out.seEnabled = data.seEnabled;
    else if (typeof data.soundEnabled === 'boolean') out.seEnabled = data.soundEnabled;
    if (typeof data.bgmEnabled === 'boolean') out.bgmEnabled = data.bgmEnabled;
    if (volumeOf(data.bgmVolume) != null) out.bgmVolume = volumeOf(data.bgmVolume);
    if (volumeOf(data.seVolume) != null) out.seVolume = volumeOf(data.seVolume);
    if (EFFECT_MODES.indexOf(data.effectMode) >= 0) out.effectMode = data.effectMode;
    if (typeof data.cpuSpeechEnabled === 'boolean') out.cpuSpeechEnabled = data.cpuSpeechEnabled;
    if (typeof data.furiganaEnabled === 'boolean') out.furiganaEnabled = data.furiganaEnabled;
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
    if (typeof data.lastKingRule === 'boolean') out.lastKingRule = data.lastKingRule;
    if (typeof data.lastCpuKingRule === 'boolean') out.lastCpuKingRule = data.lastCpuKingRule;
    return out;
  }

  function save(partial) {
    const p = Object.assign({}, partial || {});
    if (typeof p.soundEnabled === 'boolean' && p.seEnabled == null) p.seEnabled = p.soundEnabled; // 旧名での保存
    delete p.soundEnabled;
    // 保存前にも検証する（不正な値は既定値・範囲内に補正）
    const next = Object.assign(load(), p);
    if (volumeOf(next.bgmVolume) == null) next.bgmVolume = DEFAULTS.bgmVolume; else next.bgmVolume = volumeOf(next.bgmVolume);
    if (volumeOf(next.seVolume) == null) next.seVolume = DEFAULTS.seVolume; else next.seVolume = volumeOf(next.seVolume);
    if (EFFECT_MODES.indexOf(next.effectMode) < 0) next.effectMode = DEFAULTS.effectMode;
    ['bgmEnabled', 'seEnabled', 'cpuSpeechEnabled', 'furiganaEnabled', 'lastKingRule', 'lastCpuKingRule'].forEach(function (k) { next[k] = !!next[k]; });
    try {
      root.localStorage && root.localStorage.setItem(KEY, JSON.stringify(next));
    } catch (e) {
      /* プライベートモード等で保存できない場合は無視 */
    }
    return next;
  }

  S4.Storage = { load: load, save: save, KEY: KEY, DEFAULTS: DEFAULTS, EFFECT_MODES: EFFECT_MODES };
})(typeof globalThis !== 'undefined' ? globalThis : window);
