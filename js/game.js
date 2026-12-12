/* =========================================================
 * SECRET 4 - game.js
 * ゲームルール・状態遷移（ゲームエンジン）。DOMに依存しない。
 *
 * 画面側はこのクラスのメソッドを呼び出して状態を進め、
 * 返り値・状態を読んで描画する。不正な状態での呼び出しは
 * { ok:false } を返して何もしない（多重タップ対策）。
 *
 * 情報の区分（将来のCPU対戦用）
 *  - 正解データ ……… players[].hand / center[].card（内部のみ）
 *  - 公開情報 ………… getPublicView(viewerId)
 *  - 観測ログ ………… publicLog（全員が見た出来事の記録）
 *  - 自分の手札 ……… getOwnHand(playerId)
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const PHASE = S4.GAME_PHASE;

  function fail(reason) {
    return { ok: false, reason: reason };
  }

  function cloneCard(c) {
    return c ? { id: c.id, suit: c.suit, value: c.value } : null;
  }

  class Game {
    /**
     * @param {object} options
     *   playerCount, difficulty, firstPlayer('random'|index), names[], types[]（'human'|'cpu'）, levels[]（CPUのレベル）,
     *   rng(): 0..1 の乱数関数（テスト用）, now(): 現在時刻ms（テスト用）
     */
    constructor(options) {
      const o = Object.assign({}, S4.DEFAULT_SETTINGS, options || {});
      this.rng = o.rng || Math.random;
      this.now = o.now || function () { return Date.now(); };
      this.rule = S4.getRule(o.playerCount, o.difficulty);

      const seats = S4.SEATS[o.playerCount];
      if (!seats) throw new Error('No seat layout for ' + o.playerCount + ' players');

      this.players = seats.map(function (seat, i) {
        return S4.Player.createPlayer({
          id: i,
          name: (o.names && o.names[i]) || S4.DEFAULT_SETTINGS.names[i],
          type: (o.types && o.types[i]) || 'human',
          level: o.levels && o.levels[i],
          suit: S4.SUITS[i],
          seat: seat
        });
      });

      if (o.firstPlayer === S4.FIRST_PLAYER.RANDOM || o.firstPlayer == null) {
        this.firstPlayerIndex = Math.floor(this.rng() * this.players.length);
      } else {
        const fp = Number(o.firstPlayer);
        this.firstPlayerIndex = fp >= 0 && fp < this.players.length ? fp : 0;
      }

      // ターン順：座席の時計回り（プレイヤー番号順とは限らない）
      this.turnOrder = S4.getTurnOrder(o.playerCount);

      this.settings = {
        playerCount: o.playerCount,
        difficulty: o.difficulty,
        firstPlayer: o.firstPlayer
      };
      this.center = [];
      this.phase = PHASE.HAND_SELECTION;
      this.currentPlayerIndex = -1;
      this.turnCount = 0;
      this.turn = this._freshTurn();
      this.startedAt = null;
      this.endedAt = null;
      this.winnerId = null;
      this.result = null;
      this.eliminationOrder = []; // [{ playerId, turn, cause:'attack'|'penalty', by }]
      this.publicLog = [];
    }

    _freshTurn() {
      return {
        firstSlot: null,
        secondSlot: null,
        memoryPair: null, // true / false / null
        memorySkipped: false,
        attackCount: 0,
        combo: 0,
        turnTargetPlayerId: null, // 最初の攻撃で固定される攻撃相手
        target: null, // { playerIndex, cardIndex }
        selectedNumber: null,
        lastAttack: null,
        afterAttack: null, // 'combo' | 'penalty' | 'turn_end'
        penaltyCard: null
      };
    }

    _log(entry) {
      entry.turn = this.turnCount;
      this.publicLog.push(entry);
    }

    /* ---------- 参照 ---------- */

    get currentPlayer() {
      return this.players[this.currentPlayerIndex] || null;
    }

    is(phase) {
      return this.phase === phase;
    }

    alivePlayers() {
      return this.players.filter(function (p) { return !p.eliminated; });
    }

    /**
     * 操作者の検証。actorId を省略した場合は「現在のプレイヤーによる操作」とみなす。
     * 現在のプレイヤー以外・脱落者による操作は拒否する。
     */
    _actorOk(actorId) {
      const cur = this.currentPlayer;
      if (!cur || cur.eliminated) return false;
      return actorId == null || actorId === cur.id;
    }

    remainingCenterCount() {
      return this.center.filter(function (s) { return s.card; }).length;
    }

    /* ---------- 準備 ---------- */

    setHand(playerIndex, values) {
      if (this.phase !== PHASE.HAND_SELECTION) return fail('phase');
      const p = this.players[playerIndex];
      if (!p) return fail('player');
      if (p.handLocked) return fail('locked');
      if (!S4.Cards.validateHand(values, this.rule)) return fail('invalid');
      p.hand = values
        .slice()
        .sort(function (a, b) { return a - b; })
        .map(function (v) { return { value: v, revealed: false }; });
      p.handLocked = true;
      return { ok: true };
    }

    allHandsSet() {
      return this.players.every(function (p) { return p.handLocked; });
    }

    /** 両者の手札確定後に呼ぶ。中央カードをシャッフルして配置する。 */
    startBattle() {
      if (this.phase !== PHASE.HAND_SELECTION) return fail('phase');
      if (!this.allHandsSet()) return fail('hands');
      this.center = S4.Cards.buildCenter(this.rule, this.players, this.rng);
      this.currentPlayerIndex = this.firstPlayerIndex;
      this.turnCount = 1;
      this.turn = this._freshTurn();
      this.currentPlayer.stats.turnsPlayed++;
      this.startedAt = this.now();
      this.phase = PHASE.TURN_START;
      this._log({ type: 'battle_start', firstPlayer: this.firstPlayerIndex });
      return { ok: true };
    }

    /** ターン開始（演出後に呼ぶ）。中央が1枚以下ならめくるフェーズを省略。 */
    beginTurn() {
      if (this.phase !== PHASE.TURN_START) return fail('phase');
      if (this.remainingCenterCount() <= 1) {
        this.turn.memorySkipped = true;
        this.phase = PHASE.ATTACK_TARGET;
      } else {
        this.phase = PHASE.MEMORY_FIRST;
      }
      return { ok: true, memorySkipped: this.turn.memorySkipped };
    }

    /* ---------- フェーズ1：めくる ---------- */

    canFlipCenter(slotIndex, actorId) {
      if (this.phase !== PHASE.MEMORY_FIRST && this.phase !== PHASE.MEMORY_SECOND) return false;
      if (!this._actorOk(actorId)) return false;
      const slot = this.center[slotIndex];
      if (!slot || !slot.card || slot.faceUp) return false;
      if (this.phase === PHASE.MEMORY_SECOND && slotIndex === this.turn.firstSlot) return false;
      return true;
    }

    flipCenter(slotIndex, actorId) {
      if (!this.canFlipCenter(slotIndex, actorId)) return fail('cannot_flip');
      const slot = this.center[slotIndex];
      slot.faceUp = true;
      this._log({ type: 'center_flip', player: this.currentPlayerIndex, slot: slotIndex, card: cloneCard(slot.card) });

      if (this.phase === PHASE.MEMORY_FIRST) {
        this.turn.firstSlot = slotIndex;
        this.phase = PHASE.MEMORY_SECOND;
        return { ok: true, step: 1, card: cloneCard(slot.card) };
      }

      this.turn.secondSlot = slotIndex;
      const a = this.center[this.turn.firstSlot].card;
      const b = slot.card;
      const pair = a.value === b.value;
      this.turn.memoryPair = pair;
      this.phase = PHASE.MEMORY_RESULT;
      return { ok: true, step: 2, pair: pair, cards: [cloneCard(a), cloneCard(b)] };
    }

    /** めくった2枚の結果を確定する（表示時間の後に呼ぶ）。 */
    resolveMemory() {
      if (this.phase !== PHASE.MEMORY_RESULT) return fail('phase');
      const s1 = this.center[this.turn.firstSlot];
      const s2 = this.center[this.turn.secondSlot];
      const p = this.currentPlayer;
      const pair = this.turn.memoryPair;
      let cards = null;
      if (pair) {
        cards = [s1.card, s2.card];
        p.capturedPairs.push(cards);
        p.stats.pairs++;
        p.guardActive = true;
        // 位置は詰めずに空欄にする
        s1.card = null;
        s2.card = null;
        this._log({ type: 'pair', player: p.id, slots: [s1.index, s2.index], cards: cards.map(cloneCard) });
      }
      s1.faceUp = false;
      s2.faceUp = false;
      this.phase = PHASE.ATTACK_TARGET;
      return { ok: true, pair: pair, cards: cards, slots: [s1.index, s2.index] };
    }

    /* ---------- フェーズ2：当てる ---------- */

    canTarget(playerIndex, cardIndex, actorId) {
      if (this.phase !== PHASE.ATTACK_TARGET && this.phase !== PHASE.ATTACK_NUMBER) return false;
      if (!this._actorOk(actorId)) return false;
      if (playerIndex === this.currentPlayerIndex) return false;
      // 連続攻撃中は最初に攻撃した相手のみ
      if (this.turn.turnTargetPlayerId != null && playerIndex !== this.turn.turnTargetPlayerId) return false;
      const p = this.players[playerIndex];
      if (!p || p.eliminated) return false;
      const c = p.hand[cardIndex];
      return !!c && !c.revealed;
    }

    selectTarget(playerIndex, cardIndex, actorId) {
      if (!this.canTarget(playerIndex, cardIndex, actorId)) return fail('cannot_target');
      this.turn.target = { playerIndex: playerIndex, cardIndex: cardIndex };
      this.turn.selectedNumber = null;
      this.phase = PHASE.ATTACK_NUMBER;
      return { ok: true };
    }

    selectNumber(n, actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      if (this.rule.numbers.indexOf(n) < 0) return fail('range');
      this.turn.selectedNumber = n;
      return { ok: true };
    }

    cancelAttack(actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      this.turn.target = null;
      this.turn.selectedNumber = null;
      this.phase = PHASE.ATTACK_TARGET;
      return { ok: true };
    }

    confirmAttack(actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      const t = this.turn.target;
      const n = this.turn.selectedNumber;
      if (!t || n == null) return fail('incomplete');
      if (!this.canTarget(t.playerIndex, t.cardIndex)) return fail('cannot_target');

      const attacker = this.currentPlayer;
      const defender = this.players[t.playerIndex];
      const card = defender.hand[t.cardIndex];

      this.turn.attackCount++;
      attacker.stats.attacks++;
      const isFirst = this.turn.attackCount === 1;
      if (isFirst) this.turn.turnTargetPlayerId = defender.id; // 攻撃相手をこのターンの間固定
      const guardApplies = isFirst && attacker.guardActive;
      attacker.guardActive = false; // ガードは最初の攻撃で必ず消滅

      const hit = card.value === n;
      const result = {
        ok: true,
        hit: hit,
        attacker: attacker.id,
        defender: defender.id,
        cardIndex: t.cardIndex,
        number: n,
        guardUsed: false,
        combo: 0,
        complete: false,
        eliminated: [], // この攻撃で脱落したプレイヤーID
        turnEnds: false, // 相手を脱落させたためターン終了
        gameOver: false,
        winnerId: null
      };
      this._log({ type: 'attack', attacker: attacker.id, defender: defender.id, cardIndex: t.cardIndex, number: n, hit: hit });

      this.turn.target = null;
      this.turn.selectedNumber = null;

      if (hit) {
        card.revealed = true;
        attacker.stats.hits++;
        this.turn.combo++;
        if (this.turn.combo > attacker.stats.maxCombo) attacker.stats.maxCombo = this.turn.combo;
        result.combo = this.turn.combo;
        result.value = card.value;
        result.complete = S4.Player.faceDownCount(defender) === 0;
        this.turn.afterAttack = 'combo';
      } else if (guardApplies) {
        attacker.stats.guardSuccesses++;
        result.guardUsed = true;
        this.turn.afterAttack = 'turn_end';
      } else {
        this.turn.afterAttack = 'penalty';
      }

      this.turn.lastAttack = result;
      this.phase = PHASE.ATTACK_RESULT;
      if (hit) {
        const ch = this._checkEliminations('attack', attacker.id);
        result.eliminated = ch.eliminated;
        if (ch.over) {
          result.gameOver = true;
          result.winnerId = this.winnerId;
        } else if (ch.eliminated.length) {
          // 相手を脱落させたら別の相手への連続攻撃は不可。ターン終了。
          this.turn.afterAttack = 'turn_end';
          result.turnEnds = true;
        }
      }
      return result;
    }

    /** 攻撃結果の演出後に呼ぶ。次の状態へ進める。 */
    proceedAfterAttack() {
      if (this.phase !== PHASE.ATTACK_RESULT) return fail('phase');
      const next = this.turn.afterAttack;
      if (next === 'combo') this.phase = PHASE.COMBO_CHOICE;
      else if (next === 'penalty') this.phase = PHASE.PENALTY_SELECT;
      else this.phase = PHASE.TURN_END;
      this.turn.afterAttack = null;
      return { ok: true, phase: this.phase };
    }

    continueAttack(actorId) {
      if (this.phase !== PHASE.COMBO_CHOICE) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      this.phase = PHASE.ATTACK_TARGET;
      return { ok: true };
    }

    endTurn(actorId) {
      if (this.phase !== PHASE.COMBO_CHOICE) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      this.phase = PHASE.TURN_END;
      return { ok: true };
    }

    /* ---------- ペナルティ ---------- */

    canSelectPenaltyCard(cardIndex, actorId) {
      if (this.phase !== PHASE.PENALTY_SELECT) return false;
      if (!this._actorOk(actorId)) return false;
      const c = this.currentPlayer.hand[cardIndex];
      return !!c && !c.revealed;
    }

    selectPenaltyCard(cardIndex, actorId) {
      if (!this.canSelectPenaltyCard(cardIndex, actorId)) return fail('cannot_select');
      this.turn.penaltyCard = cardIndex;
      return { ok: true };
    }

    confirmPenalty(actorId) {
      if (this.phase !== PHASE.PENALTY_SELECT) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      const idx = this.turn.penaltyCard;
      if (idx == null || !this.canSelectPenaltyCard(idx)) return fail('no_selection');
      const p = this.currentPlayer;
      p.hand[idx].revealed = true;
      this.turn.penaltyCard = null;
      this._log({ type: 'penalty', player: p.id, cardIndex: idx, value: p.hand[idx].value });
      this.phase = PHASE.PENALTY_RESULT;
      const result = { ok: true, player: p.id, cardIndex: idx, value: p.hand[idx].value, eliminated: [], gameOver: false, winnerId: null };
      const ch = this._checkEliminations('penalty', p.id);
      result.eliminated = ch.eliminated;
      if (ch.over) {
        result.gameOver = true;
        result.winnerId = this.winnerId;
      }
      return result;
    }

    proceedAfterPenalty() {
      if (this.phase !== PHASE.PENALTY_RESULT) return fail('phase');
      this.phase = PHASE.TURN_END;
      return { ok: true };
    }

    /* ---------- ターン切り替え ---------- */

    nextTurn() {
      if (this.phase !== PHASE.TURN_END) return fail('phase');
      const cur = this.currentPlayer;
      cur.guardActive = false; // 次ターンへの持ち越しなし
      this.turn = this._freshTurn();
      const next = this.nextPlayerIndex(this.currentPlayerIndex);
      this.currentPlayerIndex = next;
      this.turnCount++;
      this.players[next].stats.turnsPlayed++;
      this.phase = PHASE.TURN_START;
      return { ok: true, currentPlayerIndex: next };
    }

    /** 座席の時計回りで次の生存プレイヤー（脱落者はスキップ） */
    nextPlayerIndex(fromIndex) {
      const order = this.turnOrder;
      const pos = order.indexOf(fromIndex);
      for (let i = 1; i <= order.length; i++) {
        const cand = order[(pos + i) % order.length];
        if (!this.players[cand].eliminated) return cand;
      }
      return fromIndex;
    }

    /* ---------- 勝敗 ---------- */

    /**
     * 脱落判定と勝敗判定。裏向きが0枚になったプレイヤーを脱落とし、脱落順を記録する。
     * @param {'attack'|'penalty'} cause
     * @param {number} byId 原因となったプレイヤー（攻撃者／ペナルティなら本人）
     * @returns {{eliminated:number[], over:boolean}}
     */
    _checkEliminations(cause, byId) {
      const self = this;
      const eliminated = [];
      this.players.forEach(function (p) {
        if (p.eliminated || S4.Player.faceDownCount(p) > 0) return;
        p.eliminated = true;
        p.eliminatedTurn = self.turnCount;
        self.eliminationOrder.push({ playerId: p.id, turn: self.turnCount, cause: cause, by: byId });
        // 攻撃成功による脱落のみ撃破数に加算（自分のペナルティは含めない）
        if (cause === 'attack' && byId !== p.id) self.players[byId].stats.knockouts++;
        self._log({ type: 'eliminated', player: p.id, cause: cause, by: byId });
        eliminated.push(p.id);
      });
      const alive = this.alivePlayers();
      if (alive.length <= 1) {
        this._finish(alive.length === 1 ? alive[0].id : null);
        return { eliminated: eliminated, over: true };
      }
      return { eliminated: eliminated, over: false };
    }

    _finish(winnerId) {
      this.phase = PHASE.GAME_OVER;
      this.endedAt = this.now();
      this.winnerId = winnerId;
      const winner = winnerId != null ? this.players[winnerId] : null;
      // 順位：勝者1位、脱落が遅いほど上位（最初の脱落者が最下位）
      const n = this.players.length;
      const ranks = {};
      if (winnerId != null) ranks[winnerId] = 1;
      this.eliminationOrder.forEach(function (e, i) { ranks[e.playerId] = n - i; });
      const order = this.eliminationOrder;
      // 勝敗確定時点の状態を保存（以後の描画はこのスナップショットを使用）
      this.result = {
        winnerId: winnerId,
        perfect: !!winner && S4.Player.faceDownCount(winner) === this.rule.handSize,
        durationMs: this.endedAt - this.startedAt,
        turns: this.turnCount,
        difficulty: this.rule.difficulty,
        playerCount: n,
        eliminationOrder: order.map(function (e) { return Object.assign({}, e); }),
        players: this.players.map(function (p) {
          return {
            id: p.id,
            name: p.name,
            type: p.type,
            level: p.level,
            suit: p.suit,
            symbol: p.symbol,
            color: p.color,
            hand: p.hand.map(function (h) { return { value: h.value, revealed: h.revealed }; }),
            seat: p.seat,
            rotation: p.rotation,
            rank: ranks[p.id] || null,
            eliminatedTurn: p.eliminatedTurn,
            remaining: S4.Player.faceDownCount(p),
            pairs: p.capturedPairs.length,
            stats: Object.assign({}, p.stats)
          };
        })
      };
      this._log({ type: 'game_over', winner: winnerId });
    }

    /* ---------- 情報の分離（将来のCPU用） ---------- */

    /** 指定プレイヤーの視点で見える公開情報のみを返す */
    getPublicView(viewerId) {
      const self = this;
      return {
        phase: this.phase,
        rule: this.rule,
        currentPlayerIndex: this.currentPlayerIndex,
        viewerId: viewerId,
        turnOrder: this.turnOrder.slice(),
        alivePlayerIds: this.alivePlayers().map(function (p) { return p.id; }),
        eliminationOrder: this.eliminationOrder.map(function (e) { return Object.assign({}, e); }),
        turnTargetPlayerId: this.turn.turnTargetPlayerId,
        targetLocked: this.turn.turnTargetPlayerId != null,
        winnerId: this.winnerId,
        players: this.players.map(function (p) {
          return {
            id: p.id,
            name: p.name,
            type: p.type,
            level: p.level,
            suit: p.suit,
            hand: p.hand.map(function (h) { return h.revealed ? { revealed: true, value: h.value } : { revealed: false }; }),
            capturedPairs: p.capturedPairs.map(function (pair) { return pair.map(cloneCard); }),
            guardActive: p.guardActive,
            eliminated: p.eliminated,
            eliminatedTurn: p.eliminatedTurn,
            seat: p.seat,
            rotation: p.rotation
          };
        }),
        center: this.center.map(function (s) {
          return { index: s.index, present: !!s.card, faceUp: s.faceUp, card: s.faceUp ? cloneCard(s.card) : null };
        }),
        log: self.publicLog.slice()
      };
    }

    /** 自分自身の手札（本人のみが知る情報） */
    getOwnHand(playerId) {
      return this.players[playerId].hand.map(function (h) { return { value: h.value, revealed: h.revealed }; });
    }
  }

  S4.Game = Game;
})(typeof globalThis !== 'undefined' ? globalThis : window);
