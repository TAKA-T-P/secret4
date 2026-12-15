/* =========================================================
 * SECRET 4 - bgm.js
 * BGMの再生管理（Web Audio API の AudioBufferSourceNode を使用）。
 *   S4.BGM.play('title')        指定したBGMへ（同じ曲なら最初から再生し直さない。違う曲ならクロスフェード）
 *   S4.BGM.play('ending', { at }) at()：曲が鳴り始める時点の再生位置（秒）。映像に合わせる曲で使う
 *   S4.BGM.prepare('ending')    先に読み込んでおく（OFF・失敗でもエラーにしない）
 *   S4.BGM.crossfadeTo('climax') play と同じ
 *   S4.BGM.stop(fadeMs)         フェードアウトして停止
 *   S4.BGM.pause() / resume()   一時停止・再開（再開は止めた位置から）
 *   S4.BGM.setVolume(0.4)       音量（再生中の曲にすぐ反映）
 *   S4.BGM.setEnabled(true)     ON/OFF
 *   S4.BGM.getState()           現在の状態（テスト・開発者の確認用）
 *
 * 安全対策：
 *   - 音源が未配置（audio-config.js で enabled:false）なら読み込みもしない
 *   - 読み込み・デコードに失敗した曲は記録し、同じ曲の読み込みを繰り返さない（Promiseのエラーはすべて処理）
 *   - 次の曲の準備ができてから切り替える。失敗したら今の曲を可能な限り続ける
 *   - 再生中の曲は常に1つ（切り替え中にフェードアウト中の曲が1つ残るだけ）
 *   - ページを開いた直後は再生しない。最初のユーザー操作で AudioContext を開始してから再生する
 *   - タブが非表示になったら一時停止し、表示されたら設定と画面に合わせて再開する
 * BGMが鳴らなくても、ゲームと画面遷移には一切影響しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const CFG = function () { return S4.AUDIO_CONFIG; };

  /** 音源の読み込み（fetch → decodeAudioData）。失敗時は reject */
  S4.AudioLoader = {
    load: function (src, ctx) {
      if (!ctx || typeof root.fetch !== 'function') return Promise.reject(new Error('no audio context / fetch'));
      // ファイルとして直接開いた場合（file://）はブラウザの制限で読み込めないため、読み込みを試みない（エラー表示を出さない）
      if (root.location && root.location.protocol === 'file:') return Promise.reject(new Error('file:// では読み込めません（Webサーバー経由で開いてください）'));
      return root.fetch(src).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + src);
        return res.arrayBuffer();
      }).then(function (data) {
        return new Promise(function (resolve, reject) {
          // 古い Safari はコールバック形式のみ
          const p = ctx.decodeAudioData(data, resolve, reject);
          if (p && p.then) p.then(resolve, reject);
        });
      });
    }
  };

  const env = {
    getContext: function () { return S4.Audio && S4.Audio.getContext(); },
    loader: function (src, ctx) { return S4.AudioLoader.load(src, ctx); },
    log: function (msg) { if (root.console && console.info) console.info(msg); }
  };

  const st = {
    enabled: true,
    volume: 0.4,
    desired: null, // 今の画面で鳴らしたい曲
    current: null, // { id, src, gain, startedAt, offset, buffer }
    fading: [], // フェードアウト中 { src, gain, stopAt }
    tracks: {}, // id → { status:'disabled'|'idle'|'loading'|'ready'|'failed', buffer, promise }
    paused: false, // pause() による一時停止
    hidden: false, // タブ非表示
    saved: null, // 一時停止した曲と位置 { id, pos }
    cue: null, // 映像に合わせる曲の再生位置を返す関数（desired の曲だけに使う）
    requests: 0 // 切り替え要求の通し番号（古い読み込み完了を無視するため）
  };

  function trackCfg(id) {
    const c = CFG();
    return c && c.bgm ? c.bgm[id] : null;
  }

  function track(id) {
    if (!st.tracks[id]) {
      const tc = trackCfg(id);
      st.tracks[id] = { status: !tc ? 'unknown' : (tc.enabled ? 'idle' : 'disabled'), buffer: null, promise: null };
    }
    return st.tracks[id];
  }

  function ctxReady() {
    const c = env.getContext();
    return c && c.state === 'running' ? c : null;
  }

  function targetGain(id) {
    const tc = trackCfg(id);
    return st.volume * (tc && tc.volumeMultiplier != null ? tc.volumeMultiplier : 1);
  }

  /** 読み込み（同じ曲は1回だけ。失敗も記録して繰り返さない） */
  function load(id) {
    const t = track(id);
    if (t.status === 'ready') return Promise.resolve(t.buffer);
    if (t.status === 'disabled' || t.status === 'failed' || t.status === 'unknown') return Promise.reject(new Error(t.status));
    if (t.promise) return t.promise;
    const c = env.getContext();
    if (!c) return Promise.reject(new Error('no context'));
    t.status = 'loading';
    let p;
    try {
      p = Promise.resolve(env.loader(trackCfg(id).src, c));
    } catch (e) {
      p = Promise.reject(e);
    }
    t.promise = p.then(function (buf) {
      t.status = 'ready';
      t.buffer = buf;
      t.promise = null;
      return buf;
    }, function (e) {
      t.status = 'failed';
      t.promise = null;
      env.log('[SECRET 4] BGM「' + id + '」を読み込めませんでした（以後この曲は再生しません）: ' + (e && e.message ? e.message : e));
      throw e;
    });
    return t.promise;
  }

  function loopRange(id, buffer) {
    const tc = trackCfg(id) || {};
    const dur = buffer && buffer.duration ? buffer.duration : 0;
    const ls = tc.loopStart != null && tc.loopStart >= 0 && tc.loopStart < dur ? tc.loopStart : 0;
    const le = tc.loopEnd != null && tc.loopEnd > ls && tc.loopEnd <= dur ? tc.loopEnd : dur;
    return { start: ls, end: le, custom: tc.loopStart != null || tc.loopEnd != null };
  }

  /** 再生位置（秒）。ループを考慮して曲の範囲に収める */
  function position(cur, c) {
    const r = loopRange(cur.id, cur.buffer);
    let pos = cur.offset + Math.max(0, c.currentTime - cur.startedAt);
    if ((trackCfg(cur.id) || {}).loop === false) return Math.min(pos, r.end); // ループしない曲は最後で止まったまま
    if (r.end > 0 && pos >= r.end) {
      const len = r.end - r.start;
      pos = len > 0 ? r.start + ((pos - r.start) % len) : 0;
    }
    return pos;
  }

  function fadeOut(c, node, ms) {
    const t = c.currentTime;
    const sec = Math.max(0.02, (ms || 0) / 1000);
    try {
      node.gain.gain.cancelScheduledValues(t);
      node.gain.gain.setValueAtTime(node.gain.gain.value, t);
      node.gain.gain.linearRampToValueAtTime(0, t + sec);
      node.src.stop(t + sec + 0.03);
    } catch (e) { /* 既に停止している */ }
    st.fading.push({ src: node.src, gain: node.gain, stopAt: t + sec + 0.03 });
  }

  function prune(c) {
    const t = c ? c.currentTime : Infinity;
    st.fading = st.fading.filter(function (f) { return f.stopAt > t; });
  }

  /** 現在の曲を止める（keep:true なら一時停止として位置を覚える） */
  function stopCurrent(ms, keep) {
    const c = env.getContext();
    const cur = st.current;
    if (!cur) return;
    st.current = null;
    if (keep && c) st.saved = { id: cur.id, pos: position(cur, c) };
    if (c) fadeOut(c, cur, ms);
  }

  function startSource(id, buffer, c, offset, fadeMs) {
    const tc = trackCfg(id) || {};
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.loop = tc.loop !== false;
    const r = loopRange(id, buffer);
    if (r.custom) {
      src.loopStart = r.start;
      src.loopEnd = r.end;
    }
    const gain = c.createGain();
    const t = c.currentTime;
    const sec = Math.max(0.02, (fadeMs || 0) / 1000);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(targetGain(id), t + sec);
    src.connect(gain);
    gain.connect(c.destination);
    src.start(t, offset || 0);
    return { id: id, src: src, gain: gain, startedAt: t, offset: offset || 0, buffer: buffer };
  }

  /** 状態（ON/OFF・一時停止・非表示・鳴らしたい曲）に合わせて再生を調整する */
  function sync() {
    const cfg = CFG() || {};
    const want = st.enabled && !st.paused && !st.hidden ? st.desired : null;
    if (!want) {
      // 一時停止・非表示なら位置を覚えておく
      if (st.current) stopCurrent(cfg.fadeOutMs, st.paused || st.hidden);
      return;
    }
    if (st.current && st.current.id === want) return; // 同じ曲は最初から再生し直さない
    const c = ctxReady();
    if (!c) return; // ユーザー操作で開始されるまで待つ
    const req = ++st.requests;
    load(want).then(function (buf) {
      // 読み込み中に別の曲に変わった・OFFにされた場合は何もしない
      if (req !== st.requests) return;
      const c2 = ctxReady();
      if (!c2 || !st.enabled || st.paused || st.hidden || st.desired !== want) return;
      if (st.current && st.current.id === want) return;
      const fade = cfg.crossfadeMs || 800;
      let offset = 0;
      if (st.cue) offset = Math.min(Math.max(0, Number(st.cue()) || 0), buf.duration || 0);
      else if (st.saved && st.saved.id === want) offset = st.saved.pos;
      st.saved = null;
      if (st.current) stopCurrent(fade, false);
      st.current = startSource(want, buf, c2, offset, st.current ? fade : (offset ? 300 : fade));
    }).catch(function () {
      // 次の曲を用意できない：今の曲を可能な限り続ける（失敗は記録済み）
    });
  }

  const BGM = {
    play: function (id, opts) {
      if (id == null) return;
      st.desired = id;
      st.cue = (opts && opts.at) || null;
      sync();
    },
    /** 先に読み込む。完了・失敗・BGMがOFF のいずれでも解決する Promise を返す */
    prepare: function (id) {
      if (!st.enabled) return Promise.resolve();
      return load(id).then(function () {}, function () {});
    },
    crossfadeTo: function (id) { BGM.play(id); },
    stop: function (fadeMs) {
      st.desired = null;
      st.cue = null;
      st.saved = null;
      st.requests++;
      stopCurrent(fadeMs == null ? (CFG() || {}).fadeOutMs : fadeMs, false);
    },
    pause: function () {
      st.paused = true;
      sync();
    },
    resume: function () {
      st.paused = false;
      sync();
    },
    setVolume: function (v) {
      v = Number(v);
      if (!isFinite(v)) return;
      st.volume = Math.max(0, Math.min(1, v));
      const c = env.getContext();
      if (st.current && c) {
        try {
          const g = st.current.gain.gain;
          g.cancelScheduledValues(c.currentTime);
          g.setTargetAtTime(targetGain(st.current.id), c.currentTime, 0.03);
        } catch (e) { /* 無視 */ }
      }
    },
    setEnabled: function (v) {
      st.enabled = !!v;
      if (!st.enabled) st.saved = null;
      sync();
    },
    /** ページの表示・非表示（visibilitychange から呼ぶ） */
    setHidden: function (v) {
      st.hidden = !!v;
      sync();
    },
    /** AudioContext が使えるようになったとき（最初のユーザー操作） */
    onUnlocked: function () { sync(); },
    isEnabled: function () { return st.enabled; },
    getVolume: function () { return st.volume; },
    /** 現在の状態（テスト・開発者の確認用） */
    getState: function () {
      const c = env.getContext();
      prune(c);
      const status = {};
      Object.keys((CFG() || {}).bgm || {}).forEach(function (id) { status[id] = track(id).status; });
      return {
        enabled: st.enabled,
        volume: st.volume,
        desired: st.desired,
        current: st.current ? st.current.id : null,
        playing: (st.current ? 1 : 0) + st.fading.length,
        fading: st.fading.length,
        paused: st.paused,
        hidden: st.hidden,
        gain: st.current ? st.current.gain.gain.value : 0,
        status: status
      };
    },
    /** 未配置・無効の音源の一覧（開発者の確認用） */
    unavailable: function () {
      const s = BGM.getState().status;
      return Object.keys(s).filter(function (k) { return s[k] === 'disabled' || s[k] === 'failed'; });
    },
    /** テスト用：環境（AudioContext・読み込み関数）の差し替えと状態の初期化 */
    _setEnv: function (o) {
      Object.assign(env, o || {});
      st.current = null;
      st.fading = [];
      st.tracks = {};
      st.desired = null;
      st.cue = null;
      st.saved = null;
      st.paused = false;
      st.hidden = false;
    },
    /** 設定変更（audio-config.js の enabled を実行時に変えた場合）に合わせて状態を作り直す */
    refreshTracks: function () {
      Object.keys(st.tracks).forEach(function (id) {
        const t = st.tracks[id];
        if (t.status === 'disabled' || t.status === 'unknown') delete st.tracks[id];
      });
      sync();
    }
  };

  S4.BGM = BGM;

  // ブラウザ：最初のユーザー操作で音声を有効化／タブの表示・非表示で一時停止・再開
  if (root.document && root.addEventListener) {
    const first = function () {
      if (S4.Audio) S4.Audio.unlock();
    };
    root.addEventListener('pointerdown', first, true);
    root.addEventListener('keydown', first, true);
    if (S4.Audio && S4.Audio.onUnlock) S4.Audio.onUnlock(function () { BGM.onUnlocked(); });
    root.document.addEventListener('visibilitychange', function () {
      BGM.setHidden(root.document.hidden);
    });
    // 音源が未配置（無効）の曲を開発者向けに1回だけ知らせる
    const off = Object.keys((CFG() || {}).bgm || {}).filter(function (id) { return !trackCfg(id).enabled; });
    if (off.length) env.log('[SECRET 4] BGM音源未配置（audio-config.js で無効）: ' + off.join(', '));
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
