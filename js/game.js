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
 *
 * Ver.2.0.0 のルール
 *  - 場札はマーク（プレイヤー）ごとの列。位置は対戦終了まで固定。
 *    ペアになった2枚は取り除かず、表向き（matched）のまま残る（Ver.2.0.2）。
 *  - 神経衰弱の2枚目は「1枚目と異なる列」（タッグ戦は「1枚目と異なるチームの列」）から選ぶ。
 *    合法な2枚の組み合わせがないときは、残っている場札から1枚だけめくる（Ver.2.2.0）。
 *    場札が1枚も残っていないときだけ、めくるフェーズを省略する（裏向きの数字は判定に使わない）。
 *  - 攻撃相手の固定はない。連続攻撃のたびに合法的な相手の誰でも選べる（相手を脱落させても未決着なら続行可）。
 *  - 4人はタッグ戦（BLACK：1P・3P／RED：2P・4P）。チームが交互に行動し、敵チーム全員の脱落で勝利。
 *  - Secret5（2.4.0。2.3.2 のキングルールを置き換え）：手札5枚・各列の場札に K が1枚加わる（手札には入らない）。
 *    K のペアを揃えるとガードに加えて、そのターンの最初の攻撃で1枚のカードに数字を rule.kingGuessLimit（2）個まで
 *    宣言できる（どれか1つが一致すれば成功、すべて外れたらガード）。手札の枚数・最大コンボは rule の値を使う。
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
     *   （K のカードを使うかは difficulty で決まる：'secret5' だけ。2.3.2 の kingRule は 2.4.0 で廃止し、渡されても使わない）
     *   rng(): 0..1 の乱数関数（テスト用）, now(): 現在時刻ms（テスト用）
     */
    constructor(options) {
      const o = Object.assign({}, S4.DEFAULT_SETTINGS, options || {});
      this.rng = o.rng || Math.random;
      this.now = o.now || function () { return Date.now(); };
      this.rule = S4.getRule(o.playerCount, o.difficulty);

      const seats = S4.SEATS[o.playerCount];
      if (!seats) throw new Error('No seat layout for ' + o.playerCount + ' players');

      const rule = this.rule;
      this.players = seats.map(function (seat, i) {
        return S4.Player.createPlayer({
          id: i,
          name: (o.names && o.names[i]) || S4.DEFAULT_SETTINGS.names[i],
          type: (o.types && o.types[i]) || 'human',
          level: o.levels && o.levels[i],
          suit: S4.getSuit(rule.suits[i]),
          teamId: S4.teamOf(rule, i),
          seat: seat
        });
      });

      if (o.firstPlayer === S4.FIRST_PLAYER.RANDOM || o.firstPlayer == null) {
        this.firstPlayerIndex = Math.floor(this.rng() * this.players.length);
      } else {
        const fp = Number(o.firstPlayer);
        this.firstPlayerIndex = fp >= 0 && fp < this.players.length ? fp : 0;
      }

      // ターン順：座席の時計回り（プレイヤー番号順とは限らない）。タッグ戦はチーム交互（nextPlayerIndex 参照）
      this.turnOrder = S4.getTurnOrder(o.playerCount);
      this.teamLastActor = {}; // タッグ戦：チームID → そのチームで最後に行動したプレイヤー
      this.setupShares = {}; // 作戦タイムで共有された味方の手札（対戦開始時に確定）
      // チュートリアル専用（Ver.2.1.0）：固定の場札 { プレイヤーID: [列の左から順の数字] }。通常対戦では null（シャッフル）
      this.fixedField = o.fixedField || null;

      this.settings = {
        playerCount: o.playerCount,
        difficulty: o.difficulty,
        firstPlayer: o.firstPlayer,
        kingRule: !!this.rule.kingRule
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
        memorySkipped: false, // めくれる場札が1枚もなく、めくるフェーズを省略した
        memorySingle: false, // 合法な2枚の組み合わせがなく、1枚だけめくるターン（Ver.2.2.0）
        attackCount: 0,
        combo: 0,
        knockouts: 0, // このターンに攻撃で脱落させた人数（＝ knockoutPlayerIds の人数）
        knockoutPlayerIds: [], // このターンに攻撃で脱落させたプレイヤーID（重複なし。DOUBLE KNOCKOUT の判定用。stats.knockouts は対戦全体）
        target: null, // { playerIndex, cardIndex }（選択中の攻撃対象。ターン全体の固定には使わない）
        selectedNumber: null,
        selectedNumbers: [], // Secret5：K の攻撃で宣言する数字（最大 rule.kingGuessLimit 個。選んだ順）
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

    /** まだペアになっていない（めくれる可能性のある）場札の枚数 */
    remainingCenterCount() {
      return this.center.filter(function (s) { return s.card && !s.matched; }).length;
    }

    /* ---------- チーム ---------- */

    isTeamBattle() {
      return this.rule.battleType === 'tag';
    }

    teamIdOf(playerId) {
      const p = this.players[playerId];
      return p ? p.teamId : null;
    }

    getTeamMembers(teamId) {
      return this.players.filter(function (p) { return p.teamId === teamId; });
    }

    getLivingTeamMembers(teamId) {
      return this.getTeamMembers(teamId).filter(function (p) { return !p.eliminated; });
    }

    isTeammate(a, b) {
      if (a === b || !this.isTeamBattle()) return false;
      return this.teamIdOf(a) === this.teamIdOf(b);
    }

    isEnemy(a, b) {
      return a !== b && !this.isTeammate(a, b);
    }

    /** チームの裏向きカードの合計 */
    teamRemaining(teamId) {
      return this.getTeamMembers(teamId).reduce(function (n, p) { return n + S4.Player.faceDownCount(p); }, 0);
    }

    /** 攻撃できる相手（生存している敵。自分・味方・脱落者を除く） */
    getLegalAttackTargets(actorId) {
      const self = this;
      const me = actorId != null ? actorId : this.currentPlayerIndex;
      return this.players.filter(function (p) {
        return !p.eliminated && self.isEnemy(me, p.id) && S4.Player.faceDownCount(p) > 0;
      }).map(function (p) { return p.id; });
    }

    /* ---------- 神経衰弱の合法性（所属列・所属チーム・公開状態だけで判定。裏向きの数字は見ない） ---------- */

    /** 場札の「グループ」。2枚目は1枚目と異なるグループから選ぶ（個人戦：列、タッグ戦：チーム） */
    slotGroup(slot) {
      return this.rule.memoryRule === 'differentTeam' ? slot.teamId : slot.ownerId;
    }

    /** めくれる場札が残っているグループの数（個人戦：列、タッグ戦：チーム） */
    _memoryGroupCount() {
      const self = this;
      const groups = {};
      this.center.forEach(function (s) { if (s.card && !s.matched) groups[self.slotGroup(s)] = true; });
      return Object.keys(groups).length;
    }

    /** 場札が残っているグループが2つ以上あるか（＝合法的に2枚めくれるか） */
    hasLegalMemoryPair() {
      return this._memoryGroupCount() >= 2;
    }

    _slotSelectable(slot) {
      if (!slot || !slot.card || slot.matched || slot.faceUp) return false;
      const self = this;
      if (this.phase === PHASE.MEMORY_FIRST) {
        if (this.turn.memorySingle) return true; // 1枚だけめくるターン：残っている場札ならどれでもよい
        const g = this.slotGroup(slot);
        // 選んだ後に合法的な2枚目が少なくとも1枚あること
        return this.center.some(function (o) { return o !== slot && o.card && !o.matched && !o.faceUp && self.slotGroup(o) !== g; });
      }
      if (this.phase === PHASE.MEMORY_SECOND) {
        const first = this.center[this.turn.firstSlot];
        return slot.index !== this.turn.firstSlot && this.slotGroup(slot) !== this.slotGroup(first);
      }
      return false;
    }

    /** 現在めくれる場札のスロット番号 */
    getLegalMemorySlots(actorId) {
      if (this.phase !== PHASE.MEMORY_FIRST && this.phase !== PHASE.MEMORY_SECOND) return [];
      if (!this._actorOk(actorId)) return [];
      const self = this;
      return this.center.filter(function (s) { return self._slotSelectable(s); }).map(function (s) { return s.index; });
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

    /** 両者の手札確定後に呼ぶ。場札をマークごとにシャッフルして配置する。 */
    startBattle() {
      if (this.phase !== PHASE.HAND_SELECTION) return fail('phase');
      if (!this.allHandsSet()) return fail('hands');
      if (this.fixedField) {
        // 固定の場札は手札と合わせて検証してから使う（不一致なら開始しない。開始後に正解データを書き換えることはしない）
        const fixed = S4.Cards.buildFixedField(this.rule, this.players, this.fixedField);
        if (!fixed) return fail('fixed_field');
        this.center = fixed;
      } else {
        this.center = S4.Cards.buildField(this.rule, this.players, this.rng);
      }
      this._fixSetupShares();
      this.currentPlayerIndex = this.firstPlayerIndex;
      this.turnCount = 1;
      this.turn = this._freshTurn();
      this.currentPlayer.stats.turnsPlayed++;
      this.startedAt = this.now();
      this.phase = PHASE.TURN_START;
      this._log({ type: 'battle_start', firstPlayer: this.firstPlayerIndex });
      return { ok: true };
    }

    /**
     * 作戦タイムで共有された味方の手札を確定する（対戦開始時）。
     * 共有するのはタッグ戦のCPUどうし（どちらも作戦タイムに手札を確定している）。
     * 人間の味方CPUの手札は画面の作戦タイムで人間に表示する（エンジンの共有情報ではない）。
     * 人間の手札はCPUに共有しない（アプリ上に人間からCPUへ伝える手段がないため）。
     */
    _fixSetupShares() {
      const self = this;
      this.setupShares = {};
      if (!this.isTeamBattle()) return;
      this.players.forEach(function (p) {
        if (p.type !== 'cpu') return;
        self.setupShares[p.id] = self.players
          .filter(function (q) { return q.id !== p.id && q.teamId === p.teamId && q.type === 'cpu'; })
          .map(function (q) { return { playerId: q.id, values: q.hand.map(function (h) { return h.value; }) }; });
      });
    }

    /** 作戦タイムで共有された味方の初期手札（コピー）。対戦中の公開状態は含まない */
    getSetupShare(playerId) {
      return (this.setupShares[playerId] || []).map(function (x) { return { playerId: x.playerId, values: x.values.slice() }; });
    }

    /**
     * ターン開始（演出後に呼ぶ）。
     * 合法な2枚の組み合わせがなければ1枚だけめくる。場札が1枚も残っていなければ、めくるフェーズを省略する。
     */
    beginTurn() {
      if (this.phase !== PHASE.TURN_START) return fail('phase');
      const groups = this._memoryGroupCount();
      this.turn.memorySkipped = groups === 0;
      this.turn.memorySingle = groups === 1;
      this.phase = groups === 0 ? PHASE.ATTACK_TARGET : PHASE.MEMORY_FIRST;
      return { ok: true, memorySkipped: this.turn.memorySkipped, memorySingle: this.turn.memorySingle };
    }

    /* ---------- フェーズ1：めくる ---------- */

    canFlipCenter(slotIndex, actorId) {
      if (this.phase !== PHASE.MEMORY_FIRST && this.phase !== PHASE.MEMORY_SECOND) return false;
      if (!this._actorOk(actorId)) return false;
      return this._slotSelectable(this.center[slotIndex]);
    }

    flipCenter(slotIndex, actorId) {
      if (!this.canFlipCenter(slotIndex, actorId)) return fail('cannot_flip');
      const slot = this.center[slotIndex];
      slot.faceUp = true;
      this._log({ type: 'center_flip', player: this.currentPlayerIndex, slot: slotIndex, owner: slot.ownerId, card: cloneCard(slot.card) });

      if (this.phase === PHASE.MEMORY_FIRST) {
        this.turn.firstSlot = slotIndex;
        if (this.turn.memorySingle) {
          // 1枚だけのターン：ペアは成立しない。表示した後、元の位置で裏向きに戻して攻撃へ進む
          this.turn.memoryPair = false;
          this.phase = PHASE.MEMORY_RESULT;
          return { ok: true, step: 1, single: true, pair: false, card: cloneCard(slot.card), cards: [cloneCard(slot.card)] };
        }
        this.phase = PHASE.MEMORY_SECOND;
        return { ok: true, step: 1, card: cloneCard(slot.card) };
      }

      this.turn.secondSlot = slotIndex;
      const a = this.center[this.turn.firstSlot].card;
      const b = slot.card;
      const pair = a.value === b.value;
      this.turn.memoryPair = pair;
      this.phase = PHASE.MEMORY_RESULT;
      return { ok: true, step: 2, pair: pair, king: pair && S4.isKing(a.value), cards: [cloneCard(a), cloneCard(b)] };
    }

    /** めくった2枚（1枚だけのターンは1枚）の結果を確定する（表示時間の後に呼ぶ）。 */
    resolveMemory() {
      if (this.phase !== PHASE.MEMORY_RESULT) return fail('phase');
      const s1 = this.center[this.turn.firstSlot];
      const s2 = this.turn.secondSlot == null ? null : this.center[this.turn.secondSlot];
      const p = this.currentPlayer;
      const pair = this.turn.memoryPair;
      let cards = null;
      if (pair) {
        cards = [s1.card, s2.card];
        p.capturedPairs.push(cards);
        p.stats.pairs++;
        p.guardActive = true;
        // Secret5：K のペアは、ガードに加えて最初の攻撃で数字を2つ（rule.kingGuessLimit）まで宣言できる
        if (S4.isKing(s1.card.value)) p.kingActive = true;
        // Ver.2.0.2：ペアの2枚は場札から取り除かず、表向きのまま対戦終了まで同じ位置に残す（以後めくれない）
        s1.matched = true;
        s2.matched = true;
        s1.matchedBy = p.id;
        s2.matchedBy = p.id;
        this._log({ type: 'pair', player: p.id, slots: [s1.index, s2.index], cards: cards.map(cloneCard), king: S4.isKing(s1.card.value) });
      } else {
        s1.faceUp = false;
        if (s2) s2.faceUp = false;
      }
      this.phase = PHASE.ATTACK_TARGET;
      return { ok: true, pair: pair, king: !!pair && S4.isKing(s1.card.value), cards: cards, slots: s2 ? [s1.index, s2.index] : [s1.index] };
    }

    /** Secret5：今の攻撃で数字を複数宣言できるか（K のペアを揃えたターンの最初の攻撃） */
    isKingAttack() {
      const cur = this.currentPlayer;
      return !!this.rule.kingRule && !!cur && !!cur.kingActive && this.turn.attackCount === 0;
    }

    /**
     * 3人対戦（2.4.1）：今のターンが「先攻（1番手）の最初のターン」で、連続攻撃できないか。
     * 当たったら連続攻撃の選択を出さずにターン終了する（はずれたときはいつもどおり）。
     */
    isFirstTurnComboLocked() {
      return !!this.rule.firstTurnNoCombo && this.turnCount === 1 && this.currentPlayerIndex === this.firstPlayerIndex;
    }

    /* ---------- フェーズ2：当てる ---------- */

    canTarget(playerIndex, cardIndex, actorId) {
      if (this.phase !== PHASE.ATTACK_TARGET && this.phase !== PHASE.ATTACK_NUMBER) return false;
      if (!this._actorOk(actorId)) return false;
      if (playerIndex === this.currentPlayerIndex) return false;
      if (this.isTeammate(this.currentPlayerIndex, playerIndex)) return false; // 味方は攻撃できない
      const p = this.players[playerIndex];
      if (!p || p.eliminated) return false;
      const c = p.hand[cardIndex];
      return !!c && !c.revealed;
    }

    selectTarget(playerIndex, cardIndex, actorId) {
      if (!this.canTarget(playerIndex, cardIndex, actorId)) return fail('cannot_target');
      this.turn.target = { playerIndex: playerIndex, cardIndex: cardIndex };
      this.turn.selectedNumber = null;
      this.turn.selectedNumbers = [];
      this.phase = PHASE.ATTACK_NUMBER;
      return { ok: true };
    }

    selectNumber(n, actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      if (this.rule.numbers.indexOf(n) < 0) return fail('range');
      if (this.isKingAttack()) {
        // K の攻撃：押すたびに選ぶ／外す。上限を超えたら、いちばん前に選んだ数字を外す
        const list = this.turn.selectedNumbers;
        const at = list.indexOf(n);
        if (at >= 0) list.splice(at, 1);
        else {
          list.push(n);
          if (list.length > this.rule.kingGuessLimit) list.shift();
        }
        this.turn.selectedNumber = list.length ? list[list.length - 1] : null;
        return { ok: true, numbers: list.slice() };
      }
      this.turn.selectedNumber = n;
      return { ok: true };
    }

    /** K の攻撃で宣言する数字をまとめて決める（CPU用。重複・範囲外・上限を超える指定は不可） */
    setKingNumbers(nums, actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      if (!this.isKingAttack()) return fail('not_king');
      const rule = this.rule;
      if (!Array.isArray(nums) || !nums.length || nums.length > rule.kingGuessLimit) return fail('count');
      const seen = {};
      for (let i = 0; i < nums.length; i++) {
        if (rule.numbers.indexOf(nums[i]) < 0 || seen[nums[i]]) return fail('range');
        seen[nums[i]] = true;
      }
      this.turn.selectedNumbers = nums.slice();
      this.turn.selectedNumber = nums[nums.length - 1];
      return { ok: true, numbers: nums.slice() };
    }

    /** 宣言する数字（K の攻撃は選んだ数字すべて、それ以外は1つ） */
    declaredNumbers() {
      if (this.isKingAttack()) return this.turn.selectedNumbers.slice();
      return this.turn.selectedNumber == null ? [] : [this.turn.selectedNumber];
    }

    cancelAttack(actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      this.turn.target = null;
      this.turn.selectedNumber = null;
      this.turn.selectedNumbers = [];
      this.phase = PHASE.ATTACK_TARGET;
      return { ok: true };
    }

    confirmAttack(actorId) {
      if (this.phase !== PHASE.ATTACK_NUMBER) return fail('phase');
      if (!this._actorOk(actorId)) return fail('actor');
      const t = this.turn.target;
      const king = this.isKingAttack();
      const nums = this.declaredNumbers();
      if (!t || !nums.length) return fail('incomplete');
      if (!this.canTarget(t.playerIndex, t.cardIndex)) return fail('cannot_target');

      const attacker = this.currentPlayer;
      const defender = this.players[t.playerIndex];
      const card = defender.hand[t.cardIndex];

      this.turn.attackCount++;
      attacker.stats.attacks++;
      const isFirst = this.turn.attackCount === 1;
      const guardApplies = isFirst && attacker.guardActive;
      attacker.guardActive = false; // ガードは最初の攻撃で必ず消滅
      attacker.kingActive = false; // K の効果も最初の攻撃だけ

      const hit = nums.indexOf(card.value) >= 0;
      // 結果の数字：当たったらその数字、外れたら最初に宣言した数字（K の攻撃で宣言した数字はすべて numbers）
      const n = hit ? card.value : nums[0];
      const result = {
        ok: true,
        hit: hit,
        attacker: attacker.id,
        defender: defender.id,
        cardIndex: t.cardIndex,
        number: n,
        numbers: nums.slice(),
        king: king,
        guardUsed: false,
        combo: 0,
        complete: false,
        eliminated: [], // この攻撃で脱落したプレイヤーID
        turnKnockouts: 0, // このターンに攻撃で脱落させた人数（DOUBLE KNOCKOUT の判定用）
        doubleKnockout: false, // この攻撃で、同じターンの攻撃による撃破が2人目に達した（1ターンに1回だけ true）
        turnEnds: false, // Ver.2.0.0 では常に false（相手を脱落させても連続攻撃できる）
        gameOver: false,
        winnerId: null,
        winnerTeamId: null
      };
      const entry = { type: 'attack', attacker: attacker.id, defender: defender.id, cardIndex: t.cardIndex, number: n, hit: hit };
      if (king) { entry.king = true; entry.numbers = nums.slice(); }
      this._log(entry);

      this.turn.target = null;
      this.turn.selectedNumber = null;
      this.turn.selectedNumbers = [];

      if (hit) {
        card.revealed = true;
        attacker.stats.hits++;
        this.turn.combo++;
        if (this.turn.combo > attacker.stats.maxCombo) attacker.stats.maxCombo = this.turn.combo;
        result.combo = this.turn.combo;
        result.value = card.value;
        result.complete = S4.Player.faceDownCount(defender) === 0;
        // 3人対戦（2.4.1）：先攻は最初のターンだけ連続攻撃できない。当たったらターン終了
        if (this.isFirstTurnComboLocked()) {
          result.comboLocked = true;
          this.turn.afterAttack = 'turn_end';
        } else {
          this.turn.afterAttack = 'combo';
        }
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
        // 同じターンの連続攻撃で相手2人を脱落させたら DOUBLE KNOCKOUT（ペナルティでの脱落・味方の撃破・前のターンの撃破は含めない）
        const ids = this.turn.knockoutPlayerIds;
        const before = ids.length;
        ch.eliminated.forEach(function (id) { if (id !== attacker.id && ids.indexOf(id) < 0) ids.push(id); });
        this.turn.knockouts = ids.length;
        result.turnKnockouts = ids.length;
        result.doubleKnockout = before < 2 && ids.length >= 2;
        if (ch.over) {
          result.gameOver = true;
          result.winnerId = this.winnerId;
          result.winnerTeamId = this.winnerTeamId;
        }
        // 相手を脱落させても、未決着なら連続攻撃の選択へ進む（Ver.2.0.0）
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
      const result = { ok: true, player: p.id, cardIndex: idx, value: p.hand[idx].value, eliminated: [], gameOver: false, winnerId: null, winnerTeamId: null };
      const ch = this._checkEliminations('penalty', p.id);
      result.eliminated = ch.eliminated;
      if (ch.over) {
        result.gameOver = true;
        result.winnerId = this.winnerId;
        result.winnerTeamId = this.winnerTeamId;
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
      cur.kingActive = false;
      if (cur.teamId) this.teamLastActor[cur.teamId] = cur.id;
      this.turn = this._freshTurn();
      const next = this.nextPlayerIndex(this.currentPlayerIndex);
      this.currentPlayerIndex = next;
      this.turnCount++;
      this.players[next].stats.turnsPlayed++;
      this.phase = PHASE.TURN_START;
      return { ok: true, currentPlayerIndex: next };
    }

    /**
     * 次のプレイヤー。
     *  個人戦：座席の時計回りで次の生存プレイヤー（脱落者はスキップ）
     *  タッグ戦：相手チームの番。そのチームで前回行動した人の次の生存メンバー（チーム内でも交互）。
     *           まだ行動していないチームは、座席の時計回りで最初に来るメンバーから。
     */
    nextPlayerIndex(fromIndex) {
      if (this.isTeamBattle()) return this._nextTagPlayer(fromIndex);
      const order = this.turnOrder;
      const pos = order.indexOf(fromIndex);
      for (let i = 1; i <= order.length; i++) {
        const cand = order[(pos + i) % order.length];
        if (!this.players[cand].eliminated) return cand;
      }
      return fromIndex;
    }

    _nextTagPlayer(fromIndex) {
      const self = this;
      const order = this.turnOrder;
      const fromTeam = this.teamIdOf(fromIndex);
      const teamId = S4.otherTeamId(fromTeam);
      const living = this.getLivingTeamMembers(teamId);
      if (!living.length) return fromIndex; // 決着している
      const last = this.teamLastActor[teamId];
      if (last == null) {
        const pos = order.indexOf(fromIndex);
        for (let i = 1; i <= order.length; i++) {
          const cand = order[(pos + i) % order.length];
          if (self.teamIdOf(cand) === teamId && !self.players[cand].eliminated) return cand;
        }
        return living[0].id;
      }
      // チームのメンバーを座席の時計回り順に並べ、前回の行動者の次の生存者
      const members = order.filter(function (id) { return self.teamIdOf(id) === teamId; });
      const pos = members.indexOf(last);
      for (let i = 1; i <= members.length; i++) {
        const cand = members[(pos + i) % members.length];
        if (!self.players[cand].eliminated) return cand;
      }
      return living[0].id;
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
      if (this.isTeamBattle()) {
        // タッグ戦：チーム全員が脱落したら相手チームの勝利
        const lost = this.rule.teams.find(function (t) { return self.getLivingTeamMembers(t.id).length === 0; });
        if (lost) {
          this._finish(null, S4.otherTeamId(lost.id));
          return { eliminated: eliminated, over: true };
        }
        return { eliminated: eliminated, over: false };
      }
      const alive = this.alivePlayers();
      if (alive.length <= 1) {
        this._finish(alive.length === 1 ? alive[0].id : null, null);
        return { eliminated: eliminated, over: true };
      }
      return { eliminated: eliminated, over: false };
    }

    /**
     * 決着。個人戦は winnerId、タッグ戦は winnerTeamId を使う（タッグ戦で便宜的に1人を勝者にしない）。
     */
    _finish(winnerId, winnerTeamId) {
      const tag = this.isTeamBattle();
      this.phase = PHASE.GAME_OVER;
      this.endedAt = this.now();
      this.winnerId = tag ? null : winnerId;
      this.winnerTeamId = tag ? winnerTeamId : null;
      const winner = !tag && winnerId != null ? this.players[winnerId] : null;
      const n = this.players.length;
      const ranks = {};
      if (tag) {
        // タッグ戦：個人の1～4位は付けず、勝利チーム＝1・敗北チーム＝2
        this.players.forEach(function (p) { ranks[p.id] = p.teamId === winnerTeamId ? 1 : 2; });
      } else {
        // 順位：勝者1位、脱落が遅いほど上位（最初の脱落者が最下位）
        if (winnerId != null) ranks[winnerId] = 1;
        this.eliminationOrder.forEach(function (e, i) { ranks[e.playerId] = n - i; });
      }
      const order = this.eliminationOrder;
      const players = this.players.map(function (p) {
        return {
          id: p.id,
          name: p.name,
          type: p.type,
          level: p.level,
          suit: p.suit,
          symbol: p.symbol,
          color: p.color,
          teamId: p.teamId,
          won: tag ? p.teamId === winnerTeamId : p.id === winnerId,
          hand: p.hand.map(function (h) { return { value: h.value, revealed: h.revealed }; }),
          seat: p.seat,
          rotation: p.rotation,
          rank: ranks[p.id] || null,
          eliminated: p.eliminated,
          eliminatedTurn: p.eliminatedTurn,
          remaining: S4.Player.faceDownCount(p),
          pairs: p.capturedPairs.length,
          stats: Object.assign({}, p.stats)
        };
      });
      // 勝敗確定時点の状態を保存（以後の描画はこのスナップショットを使用）
      this.result = {
        battleType: this.rule.battleType,
        winnerId: this.winnerId,
        winnerTeamId: this.winnerTeamId,
        loserTeamId: tag && winnerTeamId ? S4.otherTeamId(winnerTeamId) : null,
        winnerIds: players.filter(function (p) { return p.won; }).map(function (p) { return p.id; }),
        survivingWinnerIds: players.filter(function (p) { return p.won && !p.eliminated; }).map(function (p) { return p.id; }),
        perfect: false,
        teamPerfectWin: false,
        durationMs: this.endedAt - this.startedAt,
        turns: this.turnCount,
        difficulty: this.rule.difficulty,
        handSize: this.rule.handSize, // 1人の手札の枚数（Secret5 は5枚。2.4.0）
        playerCount: n,
        eliminationOrder: order.map(function (e) { return Object.assign({}, e); }),
        teams: null,
        players: players
      };
      if (tag) {
        this.result.teams = this.rule.teams.map(function (t) {
          return S4.teamResult(t.id, players, t.id === winnerTeamId);
        });
        // TEAM PERFECT WIN：勝利チームの2人の手札（合計8枚。Secret5 は10枚）がすべて裏向きのまま勝利
        const wt = this.result.teams.find(function (t) { return t.won; });
        this.result.teamPerfectWin = !!wt && wt.remainingCards === this.rule.handSize * wt.memberIds.length;
        this.result.perfect = this.result.teamPerfectWin;
      } else {
        this.result.perfect = !!winner && S4.Player.faceDownCount(winner) === this.rule.handSize;
      }
      this._log({ type: 'game_over', winner: this.winnerId, winnerTeam: this.winnerTeamId });
    }

    /* ---------- 情報の分離（将来のCPU用） ---------- */

    /** 指定プレイヤーの視点で見える公開情報のみを返す */
    getPublicView(viewerId) {
      const self = this;
      const cur = this.currentPlayer;
      return {
        phase: this.phase,
        rule: this.rule,
        battleType: this.rule.battleType,
        currentPlayerIndex: this.currentPlayerIndex,
        currentTeamId: cur ? cur.teamId : null,
        viewerId: viewerId,
        turnOrder: this.turnOrder.slice(),
        teamLastActor: Object.assign({}, this.teamLastActor),
        alivePlayerIds: this.alivePlayers().map(function (p) { return p.id; }),
        eliminationOrder: this.eliminationOrder.map(function (e) { return Object.assign({}, e); }),
        turnCombo: this.turn.combo,
        turnAttackCount: this.turn.attackCount,
        kingRule: !!this.rule.kingRule,
        winnerId: this.winnerId,
        winnerTeamId: this.winnerTeamId || null,
        teams: this.rule.teams ? this.rule.teams.map(function (t) {
          return {
            id: t.id,
            memberIds: t.members.slice(),
            aliveCount: self.getLivingTeamMembers(t.id).length,
            remaining: self.teamRemaining(t.id)
          };
        }) : null,
        legalMemorySlots: this.getLegalMemorySlots(),
        memorySingle: this.turn.memorySingle,
        legalAttackTargets: cur ? this.getLegalAttackTargets(cur.id) : [],
        players: this.players.map(function (p) {
          return {
            id: p.id,
            name: p.name,
            type: p.type,
            level: p.level,
            teamId: p.teamId,
            suit: p.suit,
            hand: p.hand.map(function (h) { return h.revealed ? { revealed: true, value: h.value } : { revealed: false }; }),
            capturedPairs: p.capturedPairs.map(function (pair) { return pair.map(cloneCard); }),
            guardActive: p.guardActive,
            kingActive: !!p.kingActive,
            eliminated: p.eliminated,
            eliminatedTurn: p.eliminatedTurn,
            seat: p.seat,
            rotation: p.rotation
          };
        }),
        // 場札：所属（列・マーク・チーム）と位置は公開情報。裏向きの数字は含めない
        // present＝まだペアになっていない場札、matched＝ペア成立で表向きのまま残っている場札
        center: this.center.map(function (s) {
          return {
            index: s.index, slotId: s.slotId, ownerId: s.ownerId, suit: s.suit, teamId: s.teamId, column: s.column,
            present: !!s.card && !s.matched, matched: !!s.matched, faceUp: s.faceUp, card: s.faceUp ? cloneCard(s.card) : null
          };
        }),
        log: self.publicLog.slice()
      };
    }

    /** 自分自身の手札（本人のみが知る情報） */
    getOwnHand(playerId) {
      return this.players[playerId].hand.map(function (h) { return { value: h.value, revealed: h.revealed }; });
    }
  }

  /** DOUBLE KNOCKOUT の回数：本人が、同じターンの攻撃で2人以上を脱落させたターンの数（ペナルティでの脱落は含めない）。記録・実績とミッションで共通 */
  function doubleKnockouts(eliminationOrder, playerId) {
    const byTurn = {};
    (eliminationOrder || []).forEach(function (e) {
      if (e.cause === 'attack' && e.by === playerId && e.playerId !== playerId) byTurn[e.turn] = (byTurn[e.turn] || 0) + 1;
    });
    return Object.keys(byTurn).filter(function (t) { return byTurn[t] >= 2; }).length;
  }

  S4.countDoubleKnockouts = doubleKnockouts;
  S4.Game = Game;
})(typeof globalThis !== 'undefined' ? globalThis : window);
