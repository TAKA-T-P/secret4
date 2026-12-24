/* =========================================================
 * SECRET 4 - audio-config.js
 * 音源のパス・音量・再生設定。DOMに依存しない。
 *
 * BGM音源を配置したら、該当する曲の enabled を true にするだけで再生されます。
 *   例）assets/audio/bgm/title.mp3 を置く → S4.AUDIO_CONFIG.bgm.title.enabled = true
 * 音源が無い・読み込めない場合も、ゲームはBGMなしで通常どおり進行します。
 * （BGMは fetch で読み込むため、GitHub Pages など http(s) で公開した状態で再生できます。
 *   index.html をファイルとして直接開いた場合（file://）は読み込まず、BGMなしで進行します。）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function track(id, loop) {
    return {
      src: 'assets/audio/bgm/' + id + '.mp3',
      enabled: true, // 音源を配置済み（assets/audio/bgm/）。外す場合は false にする
      loop: loop !== false,
      loopStart: null, // ループ開始位置（秒）。null なら曲の先頭
      loopEnd: null, // ループ終了位置（秒）。null なら曲の最後
      volumeMultiplier: 1.0
    };
  }

  S4.AUDIO_CONFIG = {
    /** BGM（ending・ending2 以外はループ再生） */
    bgm: {
      title: track('title'), // タイトル・メニュー
      setup: track('setup'), // 手札選択・作戦準備
      battle: track('battle'), // 通常対戦
      climax: track('climax'), // 終盤戦
      result: track('result'), // リザルト
      ending: track('ending', false), // エンディング演出（EXクリア後。1回だけ再生。ending-ui.js）
      ending2: track('ending2', false), // エンディング演出その2（実績の完全制覇後。1回だけ再生。ending-ui.js）
      tournament: track('tournament'), // 勝ち抜きバトルの対戦相手決め・作戦タイム（Ver.2.3.1）
      champion: track('champion') // 勝ち抜きバトルの優勝の画面（Ver.2.3.1。main.js が切り替える）
    },

    /** 画面 → 再生するBGM（null は変更しない） */
    screenBgm: {
      title: 'title',
      setup: 'title',
      howto: 'title',
      settings: 'title',
      transfer: 'title', // データ引き継ぎ（Ver.2.3.0）
      detective: 'title', // 探偵ファイル（Ver.2.2.0）
      pass: 'setup',
      hand: 'setup',
      battle: 'battle',
      result: 'result',
      // チュートリアル（Ver.2.1.0）：導入は setup、クリア画面は result（手札選択・対戦は通常と同じ）
      tutorial: 'setup',
      'tutorial-clear': 'result',
      // 名探偵への道（ストーリー画面の曲は story-data.js の S4.STORY_BGM で指定）
      mission: 'title',
      'mission-detail': 'title',
      casefile: 'title',
      'mission-result': 'result',
      // 勝ち抜きバトル（Ver.2.3.1）：対戦相手の抽選（キャラカード）。優勝の画面は main.js が champion に切り替える
      gauntlet: 'tournament'
    },

    /** モードごとに screenBgm を上書きする画面（Ver.2.3.1：勝ち抜きバトルの作戦タイムは tournament） */
    modeScreenBgm: {
      gauntlet: { hand: 'tournament' }
    },

    /** BGM切り替え時のクロスフェード時間（ms） */
    crossfadeMs: 800,
    /** 停止・一時停止時のフェードアウト時間（ms） */
    fadeOutMs: 500,
    /** 勝利演出の前にBGMをフェードアウトする時間（ms） */
    winFadeMs: 700,

    /**
     * 効果音。基本はプログラムで生成した音（Web Audio API）。
     * src に音源ファイルを指定して enabled を true にすると、その効果音を外部音源に置き換えます。
     * volume は個別の音量倍率（マスター音量に掛ける）。
     */
    se: {
      tap: { volume: 0.8 },
      cardSelect: { volume: 0.8 },
      flip: { volume: 1.0 },
      pair: { volume: 0.9 },
      kingGet: { volume: 0.85 }, // K のペア（2.3.2。2.4.0 から Secret5）
      mismatch: { volume: 0.8 },
      guardGet: { volume: 0.85 },
      attack: { volume: 0.8 },
      hit: { volume: 0.9 },
      miss: { volume: 0.85 },
      guardBlock: { volume: 0.85 },
      combo2: { volume: 0.85 },
      combo3: { volume: 0.85 },
      combo4: { volume: 0.85 },
      combo5: { volume: 0.8 },
      combo6: { volume: 0.8 },
      combo7: { volume: 0.78 },
      combo8: { volume: 0.78 },
      penalty: { volume: 0.85 },
      eliminated: { volume: 0.85 },
      turn: { volume: 0.8 },
      climax: { volume: 0.85 },
      win: { volume: 0.8 },
      perfectWin: { volume: 0.8 },
      lose: { volume: 0.8 },
      start: { volume: 0.8 },
      // 実績の獲得（Ver.2.2.0）
      achievementUnlock: { volume: 0.7 },
      achievementRare: { volume: 0.75 },
      achievementUltra: { volume: 0.78 },
      achievementLegend: { volume: 0.8 },
      achievementComplete: { volume: 0.8 }
    },
    /** 外部音源の効果音（任意）。例：{ hit: { src: 'assets/audio/se/hit.mp3', enabled: true } } */
    seFiles: {},

    /** 同じ効果音をこの時間内に重ねて鳴らさない（ms） */
    seDedupeMs: 70,
    /** 効果音全体のマスター音量の上限（音割れ防止。設定音量に掛ける） */
    seMasterGain: 0.45,

    /** 音量の既定値（0～1） */
    defaults: { bgmEnabled: false, bgmVolume: 0.4, seEnabled: true, seVolume: 0.7 } // 起動時は毎回「効果音のみ」（main.js）
  };

  /** 旧名 → 新しい効果音ID（第3段階までの呼び出し名との互換） */
  S4.AUDIO_CONFIG.aliases = { nomatch: 'mismatch', guard: 'guardGet', combo: 'combo2' };
})(typeof globalThis !== 'undefined' ? globalThis : window);
