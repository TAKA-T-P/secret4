/* =========================================================
 * SECRET 4 - cards.js
 * カードの生成・シャッフル・手札検証。DOMに依存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function createCard(suit, value) {
    return { id: suit + '-' + value, suit: suit, value: value };
  }

  /** Fisher-Yates シャッフル（新しい配列を返す） */
  function shuffle(array, rng) {
    const r = rng || Math.random;
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /** 使用する全カード（各プレイヤーのマーク × 数字） */
  function createFullDeck(rule, suitKeys) {
    const deck = [];
    suitKeys.forEach(function (suit) {
      rule.numbers.forEach(function (n) { deck.push(createCard(suit, n)); });
    });
    return deck;
  }

  /** 手札として正しいか（枚数・重複・範囲） */
  function validateHand(values, rule) {
    if (!Array.isArray(values) || values.length !== rule.handSize) return false;
    const seen = {};
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (!Number.isInteger(v) || v < 1 || v > rule.maxNumber) return false;
      if (seen[v]) return false;
      seen[v] = true;
    }
    return true;
  }

  /** ランダムな手札（昇順） */
  function randomHand(rule, rng) {
    return shuffle(rule.numbers, rng)
      .slice(0, rule.handSize)
      .sort(function (a, b) { return a - b; });
  }

  /**
   * 中央カードを作成する。どのプレイヤーにも選ばれなかったカードをシャッフルして並べる。
   * 位置は以後固定。取り除かれた位置は card=null になる。
   */
  function buildCenter(rule, players, rng) {
    const used = {};
    players.forEach(function (p) {
      p.hand.forEach(function (h) { used[p.suit + '-' + h.value] = true; });
    });
    const rest = createFullDeck(rule, players.map(function (p) { return p.suit; }))
      .filter(function (c) { return !used[c.id]; });
    return shuffle(rest, rng).map(function (card, index) {
      return { index: index, card: card, faceUp: false };
    });
  }

  S4.Cards = {
    createCard: createCard,
    shuffle: shuffle,
    createFullDeck: createFullDeck,
    validateHand: validateHand,
    randomHand: randomHand,
    buildCenter: buildCenter
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
