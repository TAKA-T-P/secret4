/* =========================================================
 * SECRET 4 - tutorial-controller.js（Ver.2.1.0）
 * チュートリアルの進行管理。DOMに依存しない（表示は ui オブジェクトに任せる）。
 *
 *   TutorialController  固定シナリオ（S4.TUTORIAL_STEPS）の現在位置を管理し、
 *                       説明（say）・人間の指定操作（do）・ピコの固定操作（pico）を順に進める。
 *     checkpoint(phase, kind) 画面が「次の操作を待つ」ときに呼ぶ。説明を「つぎへ」で1つずつ表示し、
 *                       指定操作のステップで止まる（そのフェーズと一致しなければ安全に停止）。
 *     allow(op, game)   人間の操作がチュートリアルで許可されたものか（1段階目の判定）。
 *                       2段階目は通常どおりゲームエンジンが合法性を判定する（チュートリアルのために無効化しない）。
 *     done()            指定操作がエンジンに受理された後に呼ぶ（次のステップへ）。
 *   TutorialDriver      CpuDriver と同じ形。ピコの番では固定操作だけを返す（通常のCPUの思考は使わない）。
 *   simulate()          演出なしでシナリオを最後まで実行する（自動テスト用）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const P = S4.GAME_PHASE;

  function cfg() { return S4.TUTORIAL_CONFIG; }

  /** 列（owner）の左から col 番目の場札のスロット番号 */
  function slotIndexOf(game, owner, col) {
    const s = game.center.find(function (x) { return x.ownerId === owner && x.column === col; });
    return s ? s.index : -1;
  }

  /** チュートリアルの対戦を作る（手札・場札・先攻はすべて固定。ピコの手札もここで確定する） */
  function createGame() {
    const c = cfg();
    const fixedField = {};
    c.players.forEach(function (p) { fixedField[p.id] = p.field.slice(); });
    const game = new S4.Game({
      playerCount: c.playerCount,
      difficulty: c.difficulty,
      firstPlayer: c.firstPlayerId,
      names: c.players.map(function (p) { return p.name; }),
      types: c.players.map(function (p) { return p.type === 'human' ? 'human' : 'cpu'; }),
      levels: c.players.map(function (p) { return p.type === 'human' ? null : c.partnerLevel; }),
      fixedField: fixedField
    });
    c.players.forEach(function (p) {
      if (p.type !== 'human') {
        const r = game.setHand(p.id, p.hand.slice());
        if (!r.ok) throw new Error('tutorial: partner hand rejected ' + r.reason);
      }
    });
    return game;
  }

  /** 設定の検証：各マークの手札＋場札が 1～最大数字 を1枚ずつ含むこと。問題の一覧を返す（空なら正常） */
  function validateConfig() {
    const c = cfg();
    const rule = S4.getRule(c.playerCount, c.difficulty);
    const errors = [];
    c.players.forEach(function (p) {
      const all = p.hand.concat(p.field).slice().sort(function (a, b) { return a - b; });
      if (all.join() !== rule.numbers.join()) errors.push('player ' + p.id + ': hand+field != 1..' + rule.maxNumber);
      if (p.hand.length !== rule.handSize) errors.push('player ' + p.id + ': hand size');
      if (p.hand.slice().sort(function (a, b) { return a - b; }).join() !== p.hand.join()) errors.push('player ' + p.id + ': hand not ascending');
    });
    return errors;
  }

  /** 人間の指定操作をエンジンに反映する（headless 実行・テスト用。画面は battle.js の通常の処理で行う） */
  function applyOp(game, op) {
    switch (op.kind) {
      case 'flip': return game.flipCenter(slotIndexOf(game, op.owner, op.col));
      case 'target': return game.selectTarget(op.player, op.card);
      case 'number': return game.selectNumber(op.n);
      case 'attack': return game.confirmAttack();
      case 'continue': return game.continueAttack();
      case 'endturn': return game.endTurn();
      case 'penaltyCard': return game.selectPenaltyCard(op.card);
      case 'penaltyConfirm': return game.confirmPenalty();
    }
    return { ok: false, reason: 'unknown_op' };
  }

  class TutorialController {
    /**
     * @param {object} o
     *   steps：シナリオ（既定は S4.TUTORIAL_STEPS）
     *   ui：{ say(step, ctx) → Promise<boolean>（「つぎへ」で true）, instruct(step, ctx) }（省略時は表示なし）
     *   onError(info)：シナリオどおりに進められないとき
     */
    constructor(o) {
      o = o || {};
      this.steps = o.steps || S4.TUTORIAL_STEPS;
      this.ui = o.ui || null;
      this.onError = o.onError || null;
      this.index = 0;
      this.ready = false; // 現在のステップ（do／pico）の操作を受け付けられる状態
      this.disposed = false;
      this.failed = null;
      this.busy = false; // checkpoint の実行中（二重実行しない）
    }

    current() {
      return this.steps[this.index] || null;
    }

    /** 画面に表示する学習STEP（1～7） */
    lesson() {
      const s = this.current() || this.steps[this.steps.length - 1];
      return s ? s.lesson : 1;
    }

    isFinished() {
      return this.index >= this.steps.length;
    }

    /**
     * 次の操作を待つ前に呼ぶ。
     * @param {string} phase 現在のゲームのフェーズ（作戦タイムは 'hand_selection'）
     * @param {'input'|'turnEnd'|'over'} kind
     *   input：操作待ち。説明を表示し、次のステップ（do／pico）のフェーズが一致することを確かめる。
     *   turnEnd：ターンの切り替え前。そのフェーズ（turn_end）の説明だけを表示する。
     *   over：決着後。残りの説明を表示する。
     * @returns {Promise<boolean>} 続けてよければ true（中止・停止なら false）
     */
    async checkpoint(phase, kind, ctx) {
      if (this.disposed || this.failed) return false;
      if (this.busy) return false;
      this.busy = true;
      try {
        this.ready = false;
        // 「もどる」で戻れるのは、この呼び出しの中で表示した説明（操作をはさまずに続く説明）だけ。
        // 操作したあとの説明には戻らない（ゲームの状態は戻せないため）
        const first = this.index;
        for (;;) {
          const s = this.current();
          if (!s) {
            if (this.ui && this.ui.finish) this.ui.finish();
            return true;
          }
          if (s.type === 'say') {
            if (s.at !== phase) {
              if (kind === 'turnEnd') return true; // 次のターンの説明は、そのフェーズになってから
              return this._fail(s, phase, 'say_phase_mismatch');
            }
            const canBack = this.index > first;
            const ok = this.ui ? await this.ui.say(s, ctx, { canBack: canBack }) : true;
            if (this.disposed || !ok) return false;
            if (ok === 'back') {
              if (canBack) this.index--; // 1つ前の説明をもう一度表示する
              continue;
            }
            this.index++;
            continue;
          }
          if (kind === 'turnEnd') return true;
          if (s.phase !== phase) return this._fail(s, phase, 'phase_mismatch');
          this.ready = true;
          if (this.ui) this.ui.instruct(s, ctx);
          return true;
        }
      } finally {
        this.busy = false;
      }
    }

    /** 人間の操作が現在の指定操作と一致するか（ゲームの状態は変えない） */
    allow(op, game) {
      const s = this.current();
      if (this.disposed || !this.ready || !s || s.type !== 'do' || !op) return false;
      const e = s.op;
      if (e.kind !== op.kind) return false;
      switch (e.kind) {
        case 'flip': return op.slot === slotIndexOf(game, e.owner, e.col);
        case 'target': return op.player === e.player && op.card === e.card;
        case 'number': return op.n === e.n;
        case 'pickHand': return op.n === e.n;
        case 'penaltyCard': return op.card === e.card;
      }
      return true;
    }

    /** 現在の指定操作（人間）・固定操作（ピコ）が受理された。次のステップへ */
    done() {
      if (this.disposed || !this.ready) return false;
      this.ready = false;
      this.index++;
      return true;
    }

    /** 人間の操作を待っている指定操作（強調表示用）。待っていなければ null */
    activeAction() {
      const s = this.current();
      return this.ready && s && s.type === 'do' ? s : null;
    }

    /** ピコの番の固定操作（準備できていなければ null） */
    activePico(phase) {
      const s = this.current();
      return this.ready && s && s.type === 'pico' && s.phase === phase ? s : null;
    }

    _fail(step, phase, reason, extra) {
      this.ready = false;
      this.failed = {
        stepId: step ? step.id : null,
        phase: phase,
        expectedPhase: step ? (step.type === 'say' ? step.at : step.phase) : null,
        action: step ? (step.op || step.plan || null) : null,
        reason: reason,
        engine: extra || null
      };
      if (root.console) console.error('[tutorial] stopped', this.failed);
      if (this.onError) this.onError(this.failed);
      return false;
    }

    /** エンジンが固定操作を拒否したとき（画面から通知する） */
    reject(reason) {
      return this._fail(this.current(), null, 'engine_rejected', reason);
    }

    dispose() {
      this.disposed = true;
      this.ready = false;
      if (this.ui && this.ui.cancel) this.ui.cancel();
    }
  }

  /**
   * ピコの操作：CpuDriver と同じ plan()／apply() の形。ピコの番では、チュートリアルの現在のステップが
   * ピコの固定操作で、フェーズが一致するときだけ操作を返す（それ以外は待つ）。通常のCPUの思考は使わない。
   */
  class TutorialDriver extends S4.CpuDriver {
    constructor(game, controller) {
      const cpus = {};
      cfg().players.forEach(function (p) { if (p.type !== 'human') cpus[p.id] = { scripted: true }; });
      super(game, cpus);
      this.ctrl = controller;
    }

    plan() {
      const g = this.game;
      const ph = g.phase;
      const cur = g.currentPlayer;
      if (!cur || ph === P.GAME_OVER) return null;
      const actor = cur.id;
      switch (ph) {
        case P.TURN_START: return { kind: 'begin', actor: actor };
        case P.MEMORY_RESULT: return { kind: 'resolve', actor: actor };
        case P.ATTACK_RESULT: return { kind: 'proceedAttack', actor: actor };
        case P.PENALTY_RESULT: return { kind: 'proceedPenalty', actor: actor };
        case P.TURN_END: return { kind: 'next', actor: actor };
      }
      if (!this.cpus[actor]) return null;
      const s = this.ctrl && this.ctrl.activePico(ph);
      if (!s) return null;
      const pl = s.plan;
      if (pl.kind === 'flip') return { kind: 'flip', actor: actor, slot: slotIndexOf(g, pl.owner, pl.col) };
      if (pl.kind === 'attack') return { kind: 'attack', actor: actor, target: pl.target, cardIndex: pl.cardIndex, number: pl.number };
      if (pl.kind === 'combo') return { kind: 'combo', actor: actor, cont: !!pl.cont };
      return null;
    }

    /** 結果までスキップ・自動対戦は使わない（チュートリアルでは観戦にならない） */
    runToEnd() {
      return { finished: false, aborted: true, steps: 0 };
    }
  }

  /**
   * 演出なしで、シナリオどおりに最初から最後まで実行する（自動テスト用）。
   * 画面と同じ順序で checkpoint を呼ぶ。
   * @returns {Promise<{game, controller, ok:boolean, error?:any, trace:Array}>}
   */
  async function simulate(o) {
    o = o || {};
    const game = createGame();
    const ctrl = new TutorialController({ steps: o.steps, ui: o.ui || null });
    const driver = new TutorialDriver(game, ctrl);
    const trace = [];
    const human = cfg().players.find(function (p) { return p.type === 'human'; });
    const snapshot = function (label) {
      trace.push({
        label: label,
        turn: game.turnCount,
        climax: !!(S4.Special && S4.Special.isClimax && game.phase !== P.GAME_OVER && S4.Special.isClimax(game)),
        hands: game.players.map(function (p) { return p.hand.map(function (c) { return c.revealed ? c.value : 0; }); })
      });
    };
    try {
      // 作戦タイム
      if (!await ctrl.checkpoint(P.HAND_SELECTION, 'input')) throw new Error('checkpoint hand');
      const picked = [];
      while (ctrl.current() && ctrl.current().phase === P.HAND_SELECTION) {
        const s = ctrl.current();
        if (s.op.kind === 'pickHand') {
          if (!ctrl.allow({ kind: 'pickHand', n: s.op.n }, game)) throw new Error('pick not allowed');
          picked.push(s.op.n);
        } else if (s.op.kind === 'confirmHand') {
          if (!ctrl.allow({ kind: 'confirmHand' }, game)) throw new Error('confirm not allowed');
          const r = game.setHand(human.id, picked.slice());
          if (!r.ok) throw new Error('setHand ' + r.reason);
        }
        ctrl.done();
        if (game.players[human.id].handLocked) break; // 手札確定の後の説明は対戦画面で表示する
        if (!await ctrl.checkpoint(P.HAND_SELECTION, 'input')) throw new Error('checkpoint hand');
      }
      const sb = game.startBattle();
      if (!sb.ok) throw new Error('startBattle ' + sb.reason);
      let guard = 0;
      while (game.phase !== P.GAME_OVER) {
        if (++guard > 500) throw new Error('too many steps');
        const ph = game.phase;
        if (ph === P.TURN_START) { game.beginTurn(); continue; }
        if (ph === P.MEMORY_RESULT) { game.resolveMemory(); continue; }
        if (ph === P.ATTACK_RESULT) { game.proceedAfterAttack(); continue; }
        if (ph === P.PENALTY_RESULT) { game.proceedAfterPenalty(); continue; }
        if (ph === P.TURN_END) {
          snapshot('turn ' + game.turnCount + ' end');
          if (!await ctrl.checkpoint(ph, 'turnEnd')) throw new Error('checkpoint turnEnd');
          game.nextTurn();
          continue;
        }
        if (!await ctrl.checkpoint(ph, 'input')) throw new Error('checkpoint ' + ph + ' ' + JSON.stringify(ctrl.failed));
        const s = ctrl.current();
        let r;
        if (s.type === 'do') {
          const op = Object.assign({}, s.op);
          if (op.kind === 'flip') op.slot = slotIndexOf(game, op.owner, op.col);
          if (!ctrl.allow(op, game)) throw new Error('not allowed ' + s.id);
          r = applyOp(game, s.op);
        } else {
          const plan = driver.plan();
          if (!plan) throw new Error('no pico plan ' + s.id);
          r = driver.apply(plan);
        }
        if (!r || !r.ok) throw new Error('engine rejected ' + s.id + ' ' + (r && r.reason));
        trace.push({ label: s.id, result: r });
        ctrl.done();
      }
      snapshot('game over');
      if (!await ctrl.checkpoint(P.GAME_OVER, 'over')) throw new Error('checkpoint over');
      if (!ctrl.isFinished()) throw new Error('steps left ' + ctrl.current().id);
      return { game: game, controller: ctrl, ok: true, trace: trace };
    } catch (e) {
      return { game: game, controller: ctrl, ok: false, error: e, trace: trace };
    }
  }

  S4.TutorialController = TutorialController;
  S4.TutorialDriver = TutorialDriver;
  S4.Tutorial = {
    createGame: createGame,
    validateConfig: validateConfig,
    applyOp: applyOp,
    slotIndexOf: slotIndexOf,
    simulate: simulate
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
