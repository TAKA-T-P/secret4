/* =========================================================
 * SECRET 4 - audio.js
 * Web Audio API で生成する簡易効果音（外部音源は使用しない）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  let ctx = null;
  let master = null;
  let enabled = true;

  function ensureContext() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  /** iOS Safari ではユーザー操作中に resume する必要がある */
  function unlock() {
    const c = ensureContext();
    if (c && c.state === 'suspended') c.resume();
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
    const vol = o.vol == null ? 0.6 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.015, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(start, dur, vol, filterFreq) {
    const c = ctx;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = filterFreq || 2500;
    const g = c.createGain();
    g.gain.value = vol || 0.4;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(c.currentTime + start);
  }

  const SOUNDS = {
    tap: function () { tone(880, 0, 0.06, { type: 'triangle', vol: 0.35 }); },
    flip: function () {
      noise(0, 0.09, 0.5, 3200);
      tone(520, 0, 0.08, { type: 'triangle', vol: 0.2, slideTo: 760 });
    },
    pair: function () {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.07, 0.22, { type: 'triangle', vol: 0.45 }); });
    },
    nomatch: function () {
      tone(440, 0, 0.14, { type: 'sine', vol: 0.35 });
      tone(330, 0.12, 0.2, { type: 'sine', vol: 0.35 });
    },
    hit: function () {
      tone(660, 0, 0.12, { type: 'square', vol: 0.22 });
      tone(990, 0.08, 0.3, { type: 'triangle', vol: 0.5 });
      tone(1320, 0.08, 0.3, { type: 'sine', vol: 0.3 });
    },
    miss: function () {
      tone(200, 0, 0.35, { type: 'sawtooth', vol: 0.25, slideTo: 110 });
      noise(0, 0.15, 0.3, 400);
    },
    guard: function () {
      tone(1200, 0, 0.4, { type: 'triangle', vol: 0.35, slideTo: 1800 });
      tone(600, 0, 0.3, { type: 'square', vol: 0.12 });
      noise(0, 0.12, 0.3, 6000);
    },
    combo: function () {
      [784, 988, 1175].forEach(function (f, i) { tone(f, i * 0.05, 0.15, { type: 'square', vol: 0.18 }); });
    },
    turn: function () {
      tone(587, 0, 0.12, { type: 'sine', vol: 0.35 });
      tone(880, 0.1, 0.2, { type: 'sine', vol: 0.35 });
    },
    win: function () {
      const seq = [523, 659, 784, 1047, 784, 1047];
      const times = [0, 0.12, 0.24, 0.36, 0.56, 0.68];
      seq.forEach(function (f, i) { tone(f, times[i], i === seq.length - 1 ? 0.6 : 0.16, { type: 'triangle', vol: 0.5 }); });
      tone(262, 0.36, 0.9, { type: 'sine', vol: 0.3 });
    },
    start: function () {
      [392, 523, 659].forEach(function (f, i) { tone(f, i * 0.09, 0.2, { type: 'triangle', vol: 0.4 }); });
    }
  };

  function play(name) {
    if (!enabled) return;
    const c = ensureContext();
    if (!c || !SOUNDS[name]) return;
    if (c.state === 'suspended') c.resume();
    try {
      SOUNDS[name]();
    } catch (e) {
      /* 音が鳴らなくてもゲームは続行 */
    }
  }

  S4.Audio = {
    unlock: unlock,
    play: play,
    setEnabled: function (v) { enabled = !!v; },
    isEnabled: function () { return enabled; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
