/* =========================================================
 * SECRET 4 - cpu-memory.js
 * CPUの記憶。公開ログ（publicLog）の新しい出来事だけを順番に観測し、
 * レベル別の容量で「中央カードの位置」「相手の手札に無い数字」「過去の不正解」を覚える。
 * 容量を超えたら古いものから忘れる。忘れた情報を過去ログから復元しない
 * （ログは一度読んだ位置より前を二度と読まない）。DOMに依存しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  function cap(limit) {
    return limit === Infinity ? Infinity : Math.max(0, Number(limit) || 0);
  }

  class CpuMemory {
    /**
     * @param {number} playerId 記憶の持ち主
     * @param {object} profile S4.cpuProfile(level)
     */
    constructor(playerId, profile) {
      this.playerId = playerId;
      this.limits = {
        center: cap(profile.centerMemoryLimit),
        exclusion: cap(profile.exclusionMemoryLimit),
        failed: cap(profile.failedGuessMemoryLimit)
      };
      this.lastObservedEventIndex = 0; // 次に読む publicLog の位置
      this.seq = 0; // 観測した順番（記憶の新しさ）
      this.centerMemory = []; // { slotId, value, suit, lastSeenTurn, seenAt }
      this.exclusionMemory = []; // { playerId, value, lastSeenTurn, seenAt }
      this.failedGuessMemory = []; // { playerId, handIndex, value, turn, seenAt }
      this.forgotten = { center: 0, exclusion: 0, failed: 0 }; // テスト・検証用
    }

    /**
     * 新しい公開イベントを観測する。
     * @param {object[]} log 公開ログ（getPublicView().log）
     * @param {object} suitOwner マーク → プレイヤーID
     */
    observe(log, suitOwner) {
      for (let i = this.lastObservedEventIndex; i < log.length; i++) this._event(log[i], suitOwner);
      this.lastObservedEventIndex = log.length;
    }

    _event(e, suitOwner) {
      const seenAt = ++this.seq;
      if (e.type === 'center_flip' && e.card) {
        this._rememberCenter(e.slot, e.card, e.turn, seenAt);
        const owner = suitOwner[e.card.suit];
        if (owner != null) this._rememberExclusion(owner, e.card.value, e.turn, seenAt);
      } else if (e.type === 'pair') {
        // 獲得されたカードの位置は選べなくなるので位置記憶から外す（数字は獲得済みペアとして公開されている）
        this.centerMemory = this.centerMemory.filter(function (m) { return e.slots.indexOf(m.slotId) < 0; });
      } else if (e.type === 'attack' && !e.hit) {
        this._rememberFailed(e.defender, e.cardIndex, e.number, e.turn, seenAt);
      }
    }

    _rememberCenter(slotId, card, turn, seenAt) {
      if (this.limits.center <= 0) return;
      this.centerMemory = this.centerMemory.filter(function (m) { return m.slotId !== slotId; });
      this.centerMemory.push({ slotId: slotId, value: card.value, suit: card.suit, lastSeenTurn: turn, seenAt: seenAt });
      while (this.centerMemory.length > this.limits.center) {
        this.centerMemory.shift(); // 最も古い記憶から忘れる
        this.forgotten.center++;
      }
    }

    _rememberExclusion(playerId, value, turn, seenAt) {
      if (this.limits.exclusion <= 0) return;
      this.exclusionMemory = this.exclusionMemory.filter(function (m) { return !(m.playerId === playerId && m.value === value); });
      this.exclusionMemory.push({ playerId: playerId, value: value, lastSeenTurn: turn, seenAt: seenAt });
      while (this.exclusionMemory.length > this.limits.exclusion) {
        this.exclusionMemory.shift();
        this.forgotten.exclusion++;
      }
    }

    _rememberFailed(playerId, handIndex, value, turn, seenAt) {
      if (this.limits.failed <= 0) return;
      this.failedGuessMemory = this.failedGuessMemory.filter(function (m) {
        return !(m.playerId === playerId && m.handIndex === handIndex && m.value === value);
      });
      this.failedGuessMemory.push({ playerId: playerId, handIndex: handIndex, value: value, turn: turn, seenAt: seenAt });
      while (this.failedGuessMemory.length > this.limits.failed) {
        this.failedGuessMemory.shift();
        this.forgotten.failed++;
      }
    }

    /** 覚えている中央カード（まだ中央にあるもののみ） */
    knownCenter(view) {
      return this.centerMemory.filter(function (m) {
        const s = view.center[m.slotId];
        return s && s.present;
      });
    }

    isKnownSlot(slotId) {
      return this.centerMemory.some(function (m) { return m.slotId === slotId; });
    }

    excludedValues(playerId) {
      return this.exclusionMemory.filter(function (m) { return m.playerId === playerId; }).map(function (m) { return m.value; });
    }

    failedGuesses(playerId) {
      return this.failedGuessMemory.filter(function (m) { return m.playerId === playerId; });
    }
  }

  S4.CpuMemory = CpuMemory;
})(typeof globalThis !== 'undefined' ? globalThis : window);
