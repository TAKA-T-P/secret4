/* =========================================================
 * SECRET 4 - cpu.js
 * CPUプレイヤー（記憶・推理・戦略の統合）と、CPUに渡す情報（コンテキスト）の作成。
 * DOMに依存しない。
 *
 * 公平性：CPUが受け取るのは makeContext() が作る
 *   { view: game.getPublicView(id), own: game.getOwnHand(id), teammateSetupHand: game.getSetupShare(id), self: id }
 * だけ。Gameインスタンス・相手の手札・未確認の場札・他のCPUの記憶は渡さない。
 * teammateSetupHand は作戦タイムに正式に共有された味方の初期手札のコピー（タッグ戦のCPUどうしのみ。対戦開始時に確定）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 乱数（シード指定で再現可能） mulberry32 */
  function seededRng(seed) {
    let a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** CPUに渡してよい情報だけを集める */
  function makeContext(game, playerId) {
    return {
      self: playerId,
      view: game.getPublicView(playerId),
      own: game.getOwnHand(playerId),
      teammateSetupHand: game.getSetupShare ? game.getSetupShare(playerId) : []
    };
  }

  function suitOwners(view) {
    const m = {};
    view.players.forEach(function (p) { m[p.suit] = p.id; });
    return m;
  }

  class CpuPlayer {
    /**
     * @param {{playerId:number, level:string|number, rng?:function, seed?:number}} o
     */
    constructor(o) {
      this.playerId = o.playerId;
      this.level = String(o.level || S4.CPU_DEFAULT_LEVEL);
      this.profile = S4.cpuProfile(this.level);
      this.rng = o.rng || seededRng(o.seed != null ? o.seed : Math.floor(Math.random() * 4294967296));
      this.memory = new S4.CpuMemory(this.playerId, this.profile);
      this.handChosen = null;
    }

    /** 初期手札（自分のマーク・使用数字・レベル・乱数だけで決める） */
    chooseHand(rule) {
      if (!this.handChosen) this.handChosen = S4.CpuStrategy.chooseHand(rule, this.profile, this.rng);
      return this.handChosen.slice();
    }

    /** 新しい公開イベントを観測（自分のターン以外の出来事も含む） */
    observe(ctx) {
      this.memory.observe(ctx.view.log, suitOwners(ctx.view));
    }

    decideFlip(ctx, step) {
      this.observe(ctx);
      return S4.CpuStrategy.chooseFlip(this, ctx, step);
    }

    decideAttack(ctx) {
      this.observe(ctx);
      return S4.CpuStrategy.chooseAttack(this, ctx);
    }

    decideCombo(ctx) {
      this.observe(ctx);
      return S4.CpuStrategy.chooseCombo(this, ctx);
    }

    decidePenalty(ctx) {
      this.observe(ctx);
      return S4.CpuStrategy.choosePenalty(this, ctx);
    }
  }

  S4.CPU = {
    CpuPlayer: CpuPlayer,
    makeContext: makeContext,
    seededRng: seededRng,
    /** 表示名・説明 */
    levelName: function (level) { return (S4.CPU_PROFILES[level] || {}).name || ''; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
