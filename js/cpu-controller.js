/* =========================================================
 * SECRET 4 - cpu-controller.js
 * CPUの行動計画とゲームエンジンへの反映。DOMに依存しない。
 *
 *   plan()          現在の状態で行う操作を決める（CPUの判断は同じ状態に対して1回だけ行いキャッシュ）
 *   apply(plan)     その操作をゲームエンジンの通常のメソッド（actorId 付き）で実行する
 *   stepHeadless()  演出なしで1操作進める（結果までスキップ・自動対戦・テスト用）
 *
 * 画面（battle.js）も同じ plan() / apply() を使うため、演出ありの進行と結果スキップで
 * CPUの判断が変わらない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const P = S4.GAME_PHASE;

  class CpuDriver {
    /**
     * @param {S4.Game} game
     * @param {Object<number, S4.CPU.CpuPlayer>} cpus プレイヤーID → CPU
     */
    constructor(game, cpus) {
      this.game = game;
      this.cpus = cpus || {};
      this._cache = { key: null, plan: null };
    }

    isCpu(id) {
      return !!this.cpus[id];
    }

    currentCpu() {
      const g = this.game;
      return g.currentPlayer ? this.cpus[g.currentPlayer.id] || null : null;
    }

    /** CPUの判断を同じ状態に対して1回にするためのキー */
    _key() {
      const g = this.game;
      const ph = g.phase;
      const group = ph === P.ATTACK_TARGET || ph === P.ATTACK_NUMBER ? 'attack' : ph;
      return [g.turnCount, g.currentPlayerIndex, group, g.turn.attackCount, g.turn.firstSlot].join('|');
    }

    /**
     * 次に行う操作。CPUの判断が必要なフェーズでは現在のプレイヤーがCPUの場合のみ判断する。
     * @returns {{kind:string, actor:number, slot?:number, target?:number, cardIndex?:number, number?:number, cont?:boolean, probability?:number}|null}
     */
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
      const cpu = this.cpus[actor];
      if (!cpu) return null; // 人間の判断待ち
      const key = this._key();
      if (this._cache.key === key) return this._cache.plan;
      const ctx = S4.CPU.makeContext(g, actor);
      let plan = null;
      if (ph === P.MEMORY_FIRST || ph === P.MEMORY_SECOND) {
        plan = { kind: 'flip', actor: actor, slot: cpu.decideFlip(ctx, ph === P.MEMORY_FIRST ? 1 : 2) };
      } else if (ph === P.ATTACK_TARGET || ph === P.ATTACK_NUMBER) {
        const a = cpu.decideAttack(ctx);
        plan = a && { kind: 'attack', actor: actor, target: a.targetPlayerId, cardIndex: a.handIndex, number: a.guess, probability: a.probability };
        if (plan && a.guesses) plan.numbers = a.guesses.slice(); // Secret5：K の攻撃で宣言する数字
      } else if (ph === P.COMBO_CHOICE) {
        plan = { kind: 'combo', actor: actor, cont: cpu.decideCombo(ctx) };
      } else if (ph === P.PENALTY_SELECT) {
        plan = { kind: 'penalty', actor: actor, cardIndex: cpu.decidePenalty(ctx) };
      }
      this._cache = { key: key, plan: plan };
      return plan;
    }

    /** 自動で進む操作（判断を伴わない） */
    static isAuto(plan) {
      return !!plan && ['begin', 'resolve', 'proceedAttack', 'proceedPenalty', 'next'].indexOf(plan.kind) >= 0;
    }

    /** 操作をゲームエンジンに反映する（すべて通常のメソッド。CPUの操作は actorId で検証される） */
    apply(plan) {
      const g = this.game;
      if (!plan) return { ok: false, reason: 'no_plan' };
      const a = plan.actor;
      switch (plan.kind) {
        case 'begin': return g.beginTurn();
        case 'resolve': return g.resolveMemory();
        case 'proceedAttack': return g.proceedAfterAttack();
        case 'proceedPenalty': return g.proceedAfterPenalty();
        case 'next': return g.nextTurn();
        case 'flip': return g.flipCenter(plan.slot, a);
        case 'attack': {
          if (g.phase === P.ATTACK_TARGET || !g.turn.target ||
            g.turn.target.playerIndex !== plan.target || g.turn.target.cardIndex !== plan.cardIndex) {
            const r1 = g.selectTarget(plan.target, plan.cardIndex, a);
            if (!r1.ok) return r1;
          }
          const r2 = plan.numbers ? g.setKingNumbers(plan.numbers, a) : g.selectNumber(plan.number, a);
          if (!r2.ok) return r2;
          return g.confirmAttack(a);
        }
        case 'combo': return plan.cont ? g.continueAttack(a) : g.endTurn(a);
        case 'penalty': {
          const r = g.selectPenaltyCard(plan.cardIndex, a);
          if (!r.ok) return r;
          return g.confirmPenalty(a);
        }
      }
      return { ok: false, reason: 'unknown_plan' };
    }

    /** 演出なしで1操作進める。人間の判断が必要な場合は false */
    stepHeadless() {
      const plan = this.plan();
      if (!plan) return false;
      const r = this.apply(plan);
      if (!r || !r.ok) throw new Error('CPU action rejected: ' + plan.kind + ' ' + (r && r.reason));
      return true;
    }

    /**
     * 決着まで（または人間の判断が必要になるまで）演出なしで進める。
     * @param {{maxTurns?:number, maxSteps?:number}} o
     * @returns {{finished:boolean, aborted:boolean, steps:number}}
     */
    runToEnd(o) {
      const maxTurns = (o && o.maxTurns) || S4.CPU_MAX_TURNS;
      const maxSteps = (o && o.maxSteps) || Infinity;
      let steps = 0;
      while (this.game.phase !== P.GAME_OVER) {
        if (this.game.turnCount > maxTurns) return { finished: false, aborted: true, steps: steps };
        if (steps >= maxSteps) return { finished: false, aborted: false, steps: steps };
        if (!this.stepHeadless()) return { finished: false, aborted: false, steps: steps };
        steps++;
      }
      return { finished: true, aborted: false, steps: steps };
    }
  }

  /**
   * CPUを含む対戦を作る（手札はCPUのみ決定。人間の手札は画面で選ぶ）。
   * @param {object} o Game のオプション + levels[]（CPUのレベル。人間は null）+ cpuSeed
   */
  function setupCpus(game, levels, seedBase) {
    const cpus = {};
    game.players.forEach(function (p, i) {
      const lv = levels && levels[i];
      if (p.type !== 'cpu' || !lv) return;
      const seed = seedBase != null ? (seedBase + i * 7919) >>> 0 : undefined;
      cpus[i] = new S4.CPU.CpuPlayer({ playerId: i, level: lv, seed: seed });
      // CPUの手札は人間の手札選択より前に決めて確定する（他のプレイヤーの選択に依存しない）
      game.setHand(i, cpus[i].chooseHand(game.rule));
    });
    return cpus;
  }

  S4.CpuDriver = CpuDriver;
  S4.CPU.setupCpus = setupCpus;
})(typeof globalThis !== 'undefined' ? globalThis : window);
