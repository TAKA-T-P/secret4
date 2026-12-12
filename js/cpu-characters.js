/* =========================================================
 * SECRET 4 - cpu-characters.js
 * CPUキャラクター（表示・演出専用）。DOMに依存しない。
 * CPUの強さ（記憶・推理・戦略。S4.CPU_PROFILES）とは別に管理し、キャラクターは強さに一切影響しない。
 * portrait に画像パスを設定すると、絵文字の代わりに画像を表示する（読み込めない場合は絵文字）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  S4.CPU_CHARACTERS = {
    1: {
      id: 'pico',
      name: 'ピコ',
      icon: '🐣',
      title: '見習い探偵',
      description: 'まだまだ修行中の見習い探偵。',
      profile: 'まだまだ修行中の見習い探偵。ちょっぴり忘れっぽいけれど、勇気を出して秘密を推理する。',
      themeColor: '#D0A54D',
      portrait: null
    },
    2: {
      id: 'mimi',
      name: 'ミミ',
      icon: '🐰',
      title: '新人探偵',
      description: '小さなヒントを見つけるのが得意。',
      profile: '小さなヒントを見つけるのが得意な新人探偵。少しずつ推理の腕を磨いている。',
      themeColor: '#C57F9A',
      portrait: null
    },
    3: {
      id: 'fox',
      name: 'フォックス',
      icon: '🦊',
      title: 'ベテラン探偵',
      description: '記憶と推理をバランスよく使いこなす。',
      profile: '記憶と推理をバランスよく使いこなすベテラン探偵。油断できない実力者。',
      themeColor: '#C07C4C',
      portrait: null
    },
    4: {
      id: 'wolf',
      name: 'ウルフ',
      icon: '🐺',
      title: '敏腕探偵',
      description: '鋭い観察力と冷静な判断力を持つ。',
      profile: '鋭い観察力と冷静な判断力を持つ敏腕探偵。わずかな手がかりも見逃さない。',
      themeColor: '#6C89B1',
      portrait: null
    },
    5: {
      id: 'owl',
      name: 'アウル',
      icon: '🦉',
      title: '名探偵',
      description: '一度見た情報を忘れない名探偵。',
      profile: '一度見た情報を忘れない名探偵。あらゆる手がかりを組み合わせて秘密を見破る。',
      themeColor: '#718C78',
      portrait: null
    },
    MAX: {
      id: 'phantom',
      name: 'ファントム',
      icon: '🐉',
      title: 'マスターディテクティブ',
      description: '記憶・推理・戦略を極めた探偵。',
      profile: '記憶・推理・戦略を極めた最強クラスの探偵。状況を見極め、勝利への道を切り開く。',
      themeColor: '#9978BA',
      portrait: null
    }
  };

  /** 同じキャラクターが複数参加するときの番号 */
  S4.CIRCLED_NUMBERS = ['①', '②', '③', '④'];

  /** レベル → キャラクター（存在しないレベルは既定のレベル） */
  S4.cpuCharacter = function (level) {
    return S4.CPU_CHARACTERS[String(level)] || S4.CPU_CHARACTERS[S4.CPU_DEFAULT_LEVEL || '3'];
  };

  /**
   * CPUの表示名を付ける。同じキャラクターが複数いる場合は番号（①②③）を付けて区別する。
   * @param {Array<{type:string, level:string}>} lineup プレイヤー番号順
   * @returns {Array<string|null>} 人間は null
   */
  S4.cpuCharacterNames = function (lineup) {
    const total = {};
    lineup.forEach(function (p) {
      if (p.type !== 'cpu') return;
      const id = S4.cpuCharacter(p.level).id;
      total[id] = (total[id] || 0) + 1;
    });
    const seen = {};
    return lineup.map(function (p) {
      if (p.type !== 'cpu') return null;
      const ch = S4.cpuCharacter(p.level);
      seen[ch.id] = (seen[ch.id] || 0) + 1;
      return ch.name + (total[ch.id] > 1 ? S4.CIRCLED_NUMBERS[seen[ch.id] - 1] : '');
    });
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
