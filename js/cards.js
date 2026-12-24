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
   * 場札を作成する（Ver.2.0.0）。プレイヤーごとに「使用数字 − 手札（4枚。Secret5 は5枚）」をそのプレイヤーの分だけシャッフルし、
   * マークごとの独立した列にする（異なるプレイヤーのカードは混ぜない）。
   * 配列はプレイヤー番号順・列内の位置順で、index は全体の通し番号（スロット番号）。
   * 位置は以後固定。ペアになった場札は card を残したまま matched=true・faceUp=true になる（Ver.2.0.2）。
   */
  function buildField(rule, players, rng) {
    const slots = [];
    players.forEach(function (p) {
      const inHand = {};
      p.hand.forEach(function (h) { inHand[h.value] = true; });
      const rest = rule.numbers.filter(function (n) { return !inHand[n]; }).map(function (n) { return createCard(p.suit, n); });
      // Secret5（2.4.0）：各列に K を1枚加えてからシャッフルする
      if (rule.kingRule) rest.push(createCard(p.suit, S4.KING_RULE.value));
      shuffle(rest, rng).forEach(function (card, col) {
        slots.push({
          index: slots.length,
          slotId: 'p' + (p.id + 1) + '-slot' + (col + 1),
          ownerId: p.id,
          suit: p.suit,
          teamId: p.teamId || null,
          column: col,
          card: card,
          faceUp: false,
          matched: false
        });
      });
    });
    return slots;
  }

  /**
   * 固定の場札（Ver.2.1.0：チュートリアル専用）。fixed = { プレイヤーID: [列の左から順の数字] }。
   * 各プレイヤーの「使用数字 − 手札（4枚。Secret5 は5枚）」とちょうど一致する（重複・欠落・範囲外がない）場合だけ場札を作り、
   * 一致しなければ null を返す（通常対戦は buildField でシャッフルする）。スロットの形は buildField と同じ。
   */
  function buildFixedField(rule, players, fixed) {
    if (!fixed) return null;
    const slots = [];
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const values = fixed[p.id];
      if (!Array.isArray(values) || !p.hand || p.hand.length !== rule.handSize) return null;
      const inHand = {};
      p.hand.forEach(function (h) { inHand[h.value] = true; });
      const expect = rule.numbers.filter(function (n) { return !inHand[n]; });
      if (values.length !== expect.length) return null;
      const seen = {};
      for (let k = 0; k < values.length; k++) {
        const v = values[k];
        if (!Number.isInteger(v) || v < 1 || v > rule.maxNumber || inHand[v] || seen[v]) return null;
        seen[v] = true;
      }
      values.forEach(function (v, col) {
        slots.push({
          index: slots.length,
          slotId: 'p' + (p.id + 1) + '-slot' + (col + 1),
          ownerId: p.id,
          suit: p.suit,
          teamId: p.teamId || null,
          column: col,
          card: createCard(p.suit, v),
          faceUp: false,
          matched: false
        });
      });
    }
    return slots;
  }

  S4.Cards = {
    buildFixedField: buildFixedField,
    createCard: createCard,
    shuffle: shuffle,
    createFullDeck: createFullDeck,
    validateHand: validateHand,
    randomHand: randomHand,
    buildField: buildField,
    buildCenter: buildField // 旧名（互換）
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
