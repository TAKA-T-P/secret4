/* =========================================================
 * SECRET 4 - audio.js
 * 効果音（Web Audio API で生成。外部音源は使用しない）と、BGMと共有する AudioContext の管理。
 *   - 効果音全体のマスター音量・個別の音量倍率（S4.AUDIO_CONFIG.se）
 *   - 同じ効果音の短時間での重複再生を防ぐ（seDedupeMs）
 *   - コンプレッサーで、同時に鳴ったときの過大な音量・音割れを防ぐ
 *   - S4.AUDIO_CONFIG.seFiles に音源を指定すると、その効果音だけ外部音源に置き換えられる
 * 効果音は描画処理ではなく、ゲームのイベント・演出の開始時に呼び出す。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const CFG = function () { return S4.AUDIO_CONFIG || { se: {}, seFiles: {}, aliases: {}, seDedupeMs: 70, seMasterGain: 0.45, defaults: { seVolume: 0.7 } }; };

  let ctx = null;
  let seBus = null; // 効果音の音量
  let comp = null;
  let enabled = true;
  let volume = CFG().defaults.seVolume;
  let suppressed = false; // 結果スキップ中など
  const lastPlayed = {};
  const history = []; // 再生の記録（テスト・確認用。直近200件）
  const unlockListeners = [];
  const fileBuffers = {}; // 外部音源の効果音 id → { status, buffer }

  function now() {
    return root.performance && root.performance.now ? root.performance.now() : Date.now();
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      seBus = ctx.createGain();
      seBus.gain.value = volume * CFG().seMasterGain;
      seBus.connect(comp);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  /**
   * iOS Safari などではユーザー操作中に AudioContext を開始（resume）する必要がある。
   * 最初のタップ・キー操作で呼ぶ。許可されなくてもゲームは続行する。
   */
  function unlock() {
    const c = ensureContext();
    if (!c) return;
    const fire = function () { unlockListeners.slice().forEach(function (f) { try { f(c); } catch (e) { /* 無視 */ } }); };
    if (c.state === 'suspended') {
      let p;
      try { p = c.resume(); } catch (e) { p = null; }
      if (p && p.then) p.then(fire, function () { /* 再生が許可されなかった */ });
      else fire();
    } else {
      fire();
    }
  }

  function tone(freq, start, dur, opts) {
    const o = opts || {};
    const c = ctx;
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    const vol = (o.vol == null ? 0.6 : o.vol) * (o.mul || 1);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.015, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(o.bus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  let noiseSeed = 0x2545f491;
  function noiseRng() {
    noiseSeed ^= noiseSeed << 13;
    noiseSeed ^= noiseSeed >>> 17;
    noiseSeed ^= noiseSeed << 5;
    return (noiseSeed >>> 0) / 4294967296;
  }
  function noise(start, dur, vol, filterFreq, bus, type) {
    const c = ctx;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    // 効果音の質感用の乱数（演出専用。ゲーム・CPUの乱数や Math.random は使わない）
    const rnd = S4.FxRandom ? S4.FxRandom.next : noiseRng;
    for (let i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.value = filterFreq || 2500;
    const g = c.createGain();
    g.gain.value = vol || 0.4;
    src.connect(f);
    f.connect(g);
    g.connect(bus);
    src.start(c.currentTime + start);
  }

  /** 音のレシピ。b = この効果音用の出力（個別音量を掛けたもの） */
  function T(b) {
    return function (freq, start, dur, o) { tone(freq, start, dur, Object.assign({ bus: b }, o || {})); };
  }
  function arp(t, freqs, step, dur, o) {
    freqs.forEach(function (f, i) { t(f, i * step, dur, o); });
  }

  const SOUNDS = {
    tap: function (b) { T(b)(880, 0, 0.06, { type: 'triangle', vol: 0.35 }); },
    cardSelect: function (b) {
      noise(0, 0.05, 0.25, 4200, b);
      T(b)(1180, 0, 0.05, { type: 'triangle', vol: 0.18 });
    },
    flip: function (b) {
      noise(0, 0.09, 0.5, 3200, b);
      T(b)(520, 0, 0.08, { type: 'triangle', vol: 0.2, slideTo: 760 });
    },
    pair: function (b) { arp(T(b), [523, 659, 784, 1047], 0.07, 0.22, { type: 'triangle', vol: 0.45 }); },
    /* K のペア（2.3.2。2.4.0 から Secret5）。PAIR GET より1段高い上昇音に、低音・和音・きらめきを重ねる（約0.8秒） */
    kingGet: function (b) {
      const t = T(b);
      t(262, 0, 0.5, { type: 'triangle', vol: 0.22 });
      arp(t, [523, 659, 784, 1047, 1319], 0.06, 0.2, { type: 'square', vol: 0.14 });
      t(1568, 0.3, 0.5, { type: 'triangle', vol: 0.34 });
      t(1319, 0.3, 0.5, { type: 'sine', vol: 0.22 });
      t(1047, 0.3, 0.5, { type: 'sine', vol: 0.18 });
      noise(0.3, 0.3, 0.16, 8000, b, 'highpass');
    },
    mismatch: function (b) {
      const t = T(b);
      t(392, 0, 0.14, { type: 'sine', vol: 0.3 });
      t(311, 0.12, 0.22, { type: 'sine', vol: 0.3 });
    },
    guardGet: function (b) {
      const t = T(b);
      t(880, 0, 0.12, { type: 'square', vol: 0.1 });
      t(1320, 0.06, 0.35, { type: 'triangle', vol: 0.32, slideTo: 1760 });
      noise(0.02, 0.1, 0.22, 6500, b);
    },
    attack: function (b) {
      const t = T(b);
      t(330, 0, 0.22, { type: 'sawtooth', vol: 0.12, slideTo: 660 });
      t(660, 0.16, 0.12, { type: 'triangle', vol: 0.25 });
      noise(0, 0.2, 0.12, 1800, b);
    },
    hit: function (b) {
      const t = T(b);
      t(660, 0, 0.12, { type: 'square', vol: 0.2 });
      t(990, 0.08, 0.3, { type: 'triangle', vol: 0.48 });
      t(1320, 0.08, 0.3, { type: 'sine', vol: 0.28 });
    },
    miss: function (b) {
      T(b)(200, 0, 0.35, { type: 'sawtooth', vol: 0.22, slideTo: 110 });
      noise(0, 0.15, 0.28, 400, b);
    },
    guardBlock: function (b) {
      const t = T(b);
      t(1568, 0, 0.5, { type: 'triangle', vol: 0.32, slideTo: 2093 });
      t(2349, 0.01, 0.35, { type: 'sine', vol: 0.18 });
      t(523, 0, 0.18, { type: 'square', vol: 0.1 });
      noise(0, 0.08, 0.35, 7000, b, 'highpass');
    },
    combo2: function (b) {
      arp(T(b), [784, 988, 1175], 0.06, 0.16, { type: 'square', vol: 0.16 });
      T(b)(1568, 0.18, 0.3, { type: 'triangle', vol: 0.3 });
    },
    combo3: function (b) {
      arp(T(b), [784, 988, 1175, 1568], 0.055, 0.16, { type: 'square', vol: 0.16 });
      T(b)(1976, 0.22, 0.36, { type: 'triangle', vol: 0.32 });
      T(b)(1318, 0.22, 0.36, { type: 'sine', vol: 0.2 });
    },
    combo4: function (b) {
      arp(T(b), [659, 784, 988, 1175, 1568, 1976], 0.05, 0.16, { type: 'square', vol: 0.15 });
      T(b)(2637, 0.3, 0.5, { type: 'triangle', vol: 0.28 });
      T(b)(1318, 0.3, 0.6, { type: 'sine', vol: 0.24 });
      noise(0.3, 0.25, 0.12, 8000, b, 'highpass');
    },
    /* 5～8 COMBO（Ver.2.0.0）。combo4 と同じ長さ（約0.8秒）に収め、対戦テンポを遅くしない。
       音量は段階ごとに少しずつ上げるのではなく、音の厚み（和音・きらめき）で盛り上げる。 */
    combo5: function (b) {
      arp(T(b), [698, 880, 1047, 1319, 1760, 2093], 0.045, 0.15, { type: 'square', vol: 0.14 });
      T(b)(2794, 0.28, 0.5, { type: 'triangle', vol: 0.26 });
      T(b)(1397, 0.28, 0.6, { type: 'sine', vol: 0.22 });
      T(b)(1760, 0.28, 0.6, { type: 'sine', vol: 0.14 });
      noise(0.28, 0.25, 0.12, 8500, b, 'highpass');
    },
    combo6: function (b) {
      arp(T(b), [784, 988, 1175, 1568, 1976, 2349], 0.042, 0.15, { type: 'square', vol: 0.14 });
      T(b)(3136, 0.26, 0.5, { type: 'triangle', vol: 0.24 });
      T(b)(1568, 0.26, 0.6, { type: 'sine', vol: 0.22 });
      T(b)(1976, 0.26, 0.6, { type: 'sine', vol: 0.14 });
      T(b)(392, 0.26, 0.5, { type: 'triangle', vol: 0.16 });
      noise(0.26, 0.3, 0.12, 9000, b, 'highpass');
    },
    combo7: function (b) {
      arp(T(b), [880, 1109, 1319, 1760, 2217, 2637], 0.04, 0.15, { type: 'square', vol: 0.13 });
      T(b)(3520, 0.25, 0.55, { type: 'triangle', vol: 0.22 });
      T(b)(1760, 0.25, 0.65, { type: 'sine', vol: 0.22 });
      T(b)(2217, 0.25, 0.65, { type: 'sine', vol: 0.14 });
      T(b)(440, 0.25, 0.55, { type: 'triangle', vol: 0.18 });
      noise(0.25, 0.32, 0.13, 9500, b, 'highpass');
    },
    combo8: function (b) {
      arp(T(b), [988, 1245, 1480, 1976, 2489, 2960], 0.038, 0.15, { type: 'square', vol: 0.13 });
      T(b)(3951, 0.24, 0.6, { type: 'triangle', vol: 0.2 });
      T(b)(1976, 0.24, 0.7, { type: 'sine', vol: 0.22 });
      T(b)(2489, 0.24, 0.7, { type: 'sine', vol: 0.15 });
      T(b)(2960, 0.24, 0.7, { type: 'sine', vol: 0.1 });
      T(b)(494, 0.24, 0.6, { type: 'triangle', vol: 0.18 });
      noise(0.24, 0.36, 0.14, 10000, b, 'highpass');
    },
    penalty: function (b) {
      const t = T(b);
      t(147, 0, 0.45, { type: 'sawtooth', vol: 0.2, slideTo: 98 });
      t(220, 0, 0.3, { type: 'triangle', vol: 0.2 });
      noise(0, 0.25, 0.25, 300, b, 'lowpass');
    },
    eliminated: function (b) {
      const t = T(b);
      arp(t, [587, 494, 392, 294], 0.1, 0.2, { type: 'triangle', vol: 0.32 });
      t(147, 0.4, 0.6, { type: 'sine', vol: 0.3 });
    },
    turn: function (b) {
      const t = T(b);
      t(587, 0, 0.12, { type: 'sine', vol: 0.35 });
      t(880, 0.1, 0.2, { type: 'sine', vol: 0.35 });
    },
    climax: function (b) {
      const t = T(b);
      t(220, 0, 0.6, { type: 'sawtooth', vol: 0.12 });
      t(233, 0, 0.6, { type: 'sawtooth', vol: 0.1 });
      arp(t, [440, 523, 622, 880], 0.08, 0.2, { type: 'triangle', vol: 0.3 });
      noise(0, 0.5, 0.1, 900, b);
    },
    win: function (b) {
      const t = T(b);
      const seq = [523, 659, 784, 1047, 784, 1047];
      const times = [0, 0.12, 0.24, 0.36, 0.56, 0.68];
      seq.forEach(function (f, i) { t(f, times[i], i === seq.length - 1 ? 0.6 : 0.16, { type: 'triangle', vol: 0.5 }); });
      t(262, 0.36, 0.9, { type: 'sine', vol: 0.3 });
    },
    perfectWin: function (b) {
      const t = T(b);
      const seq = [523, 659, 784, 1047, 1319, 1568, 1319, 1568, 2093];
      const times = [0, 0.1, 0.2, 0.3, 0.42, 0.54, 0.74, 0.86, 1.0];
      seq.forEach(function (f, i) { t(f, times[i], i === seq.length - 1 ? 0.9 : 0.15, { type: 'triangle', vol: 0.45 }); });
      t(262, 0.3, 1.4, { type: 'sine', vol: 0.26 });
      t(392, 1.0, 1.0, { type: 'sine', vol: 0.2 });
      noise(1.0, 0.4, 0.1, 9000, b, 'highpass');
    },
    lose: function (b) {
      const t = T(b);
      arp(t, [523, 466, 392], 0.16, 0.24, { type: 'triangle', vol: 0.32 });
      t(330, 0.5, 0.7, { type: 'sine', vol: 0.3 });
    },
    start: function (b) { arp(T(b), [392, 523, 659], 0.09, 0.2, { type: 'triangle', vol: 0.4 }); },
    /* 実績の獲得（Ver.2.2.0）。レアリティが高いほど長く華やかに。同時に獲得しても鳴らすのは1つだけ */
    achievementUnlock: function (b) { arp(T(b), [784, 1175, 1568], 0.08, 0.24, { type: 'triangle', vol: 0.34 }); },
    achievementRare: function (b) {
      arp(T(b), [659, 880, 1109, 1319], 0.08, 0.22, { type: 'triangle', vol: 0.38 });
      T(b)(1760, 0.34, 0.6, { type: 'sine', vol: 0.26 });
      noise(0.34, 0.25, 0.08, 9000, b, 'highpass');
    },
    achievementUltra: function (b) {
      const t = T(b);
      [[523, 0], [523, 0.14], [698, 0.28], [880, 0.42], [1047, 0.6]].forEach(function (x, i) { t(x[0], x[1], i === 4 ? 0.9 : 0.16, { type: 'triangle', vol: 0.44 }); });
      t(349, 0.6, 1.0, { type: 'sine', vol: 0.24 });
      t(1397, 0.6, 0.9, { type: 'sine', vol: 0.2 });
      noise(0.6, 0.4, 0.1, 9000, b, 'highpass');
    },
    achievementLegend: function (b) {
      const t = T(b);
      [[392, 0], [523, 0.13], [659, 0.26], [784, 0.39], [1047, 0.58], [988, 0.8], [1047, 0.95], [1319, 1.15]].forEach(function (x, i) { t(x[0], x[1], i === 7 ? 1.3 : 0.2, { type: 'triangle', vol: 0.44 }); });
      t(262, 0.58, 0.5, { type: 'sine', vol: 0.26 });
      [523, 784, 1568].forEach(function (f) { t(f, 1.15, 1.4, { type: 'sine', vol: 0.17 }); });
      noise(1.15, 0.6, 0.1, 9500, b, 'highpass');
    },
    achievementComplete: function (b) {
      const t = T(b);
      [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36], [880, 0.62], [1109, 0.74], [1319, 0.86], [1760, 1.0], [1568, 1.3], [2093, 1.5]].forEach(function (x, i) { t(x[0], x[1], i === 9 ? 1.6 : 0.2, { type: 'triangle', vol: 0.42 }); });
      t(262, 0.36, 0.6, { type: 'sine', vol: 0.26 });
      t(440, 1.0, 0.5, { type: 'sine', vol: 0.22 });
      [523, 1047, 1319].forEach(function (f) { t(f, 1.5, 1.7, { type: 'sine', vol: 0.16 }); });
      noise(1.5, 0.8, 0.1, 9500, b, 'highpass');
    }
  };

  function resolveId(name) {
    const a = CFG().aliases || {};
    return a[name] || name;
  }

  /** 外部音源の効果音（seFiles）を読み込む。失敗した音源は再読み込みしない */
  function loadFile(id, spec) {
    const st = fileBuffers[id];
    if (st) return;
    fileBuffers[id] = { status: 'loading', buffer: null };
    const loader = S4.AudioLoader && S4.AudioLoader.load;
    if (!loader) { fileBuffers[id].status = 'failed'; return; }
    loader(spec.src, ctx).then(function (buf) {
      fileBuffers[id] = { status: 'ready', buffer: buf };
    }, function () {
      fileBuffers[id] = { status: 'failed', buffer: null };
    });
  }

  /**
   * 効果音を再生する。OFF・スキップ中・短時間の重複は鳴らさない。
   * @returns {boolean} 再生した（再生を指示した）か
   */
  function play(name) {
    if (!enabled || suppressed) return false;
    const id = resolveId(name);
    if (!SOUNDS[id]) return false;
    const cfg = CFG();
    const t = now();
    if (lastPlayed[id] != null && t - lastPlayed[id] < cfg.seDedupeMs) return false;
    lastPlayed[id] = t;
    history.push({ id: id, t: t });
    if (history.length > 200) history.shift();
    const c = ensureContext();
    if (!c) return true;
    if (c.state === 'suspended') {
      try { const p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* 無視 */ }
    }
    try {
      const spec = (cfg.se && cfg.se[id]) || {};
      const bus = c.createGain();
      bus.gain.value = spec.volume == null ? 1 : spec.volume;
      bus.connect(seBus);
      const file = cfg.seFiles && cfg.seFiles[id];
      if (file && file.enabled && file.src) {
        loadFile(id, file);
        const fb = fileBuffers[id];
        if (fb && fb.status === 'ready') {
          const src = c.createBufferSource();
          src.buffer = fb.buffer;
          src.connect(bus);
          src.start();
          return true;
        }
      }
      SOUNDS[id](bus);
    } catch (e) {
      /* 音が鳴らなくてもゲームは続行 */
    }
    return true;
  }

  function setVolume(v) {
    v = Number(v);
    if (!isFinite(v)) return;
    volume = Math.max(0, Math.min(1, v));
    if (seBus && ctx) seBus.gain.setTargetAtTime(volume * CFG().seMasterGain, ctx.currentTime, 0.02);
  }

  /** コンボ数に応じた効果音（1回目：hit／2～8連続：combo2～combo8。Secret5 の 9・10連続も combo8） */
  function comboSound(combo) {
    const n = Math.min(8, Math.floor(Number(combo) || 0));
    return n >= 2 ? 'combo' + n : 'hit';
  }

  /**
   * 勝敗確定時の効果音。
   *   人間1人の対戦：人間が勝ち → win（PERFECTなら perfectWin）／CPUが勝ち → lose
   *     タッグ戦は人間自身の生存ではなく、人間の所属チームの勝敗で選ぶ
   *     （人間が脱落していても、味方CPUが勝てば勝利ファンファーレ）。
   *   人間が2人以上：勝者に対するファンファーレ（特定の人間を基準にした敗北音は使わない）
   */
  function endSound(result, opts) {
    const o = opts || {};
    if (result && result.battleType === 'tag') {
      if (o.solo) {
        const human = result.players.filter(function (p) { return p.type === 'human'; })[0];
        if (human && human.teamId !== result.winnerTeamId) return 'lose';
      }
      return result.teamPerfectWin ? 'perfectWin' : 'win';
    }
    const w = result && result.winnerId != null ? result.players[result.winnerId] : null;
    if (o.solo && w && w.type === 'cpu') return 'lose';
    return result && result.perfect ? 'perfectWin' : 'win';
  }

  S4.Audio = {
    unlock: unlock,
    play: play,
    getContext: function () { return ctx; },
    ensureContext: ensureContext,
    onUnlock: function (f) { unlockListeners.push(f); },
    setEnabled: function (v) { enabled = !!v; },
    isEnabled: function () { return enabled; },
    setVolume: setVolume,
    getVolume: function () { return volume; },
    setSuppressed: function (v) { suppressed = !!v; },
    isSuppressed: function () { return suppressed; },
    comboSound: comboSound,
    endSound: endSound,
    ids: function () { return Object.keys(SOUNDS); },
    history: function () { return history.slice(); },
    clearHistory: function () { history.length = 0; Object.keys(lastPlayed).forEach(function (k) { delete lastPlayed[k]; }); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
