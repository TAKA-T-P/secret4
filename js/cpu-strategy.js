/* =========================================================
 * SECRET 4 - cpu-strategy.js
 * CPUの意思決定（初期手札・中央カード・攻撃・連続攻撃・ペナルティ）。DOMに依存しない。
 *
 * どの関数も「公開情報（getPublicView）」「自分の手札（getOwnHand）」「CPU自身の記憶」
 * 「CPU自身の乱数」だけを使う。ゲームエンジン（正解データ）には触れない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const INF = function () { return S4.CpuInference; };

  /* ---------------- 乱数ヘルパー ---------------- */

  function pick(arr, rng) {
    return arr[Math.floor(rng() * arr.length)];
  }
  function weightedPick(items, weights, rng) {
    let sum = 0;
    weights.forEach(function (w) { sum += w; });
    if (!(sum > 0)) return pick(items, rng);
    let r = rng() * sum;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r < 0) return items[i];
    }
    return items[items.length - 1];
  }
  /** 並びを乱数で混ぜてから安定ソート（同点の順番を偏らせない） */
  function shuffled(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------------- 推理（知識の組み立て） ---------------- */

  /**
   * あるプレイヤーの手札についての知識（候補・確率）。
   * 使う情報：公開済みの手札、記憶している「無い数字」、獲得済みペア（公開）、記憶している不正解。
   */
  function knowledgeOf(cpu, ctx, targetId) {
    const view = ctx.view;
    const vp = view.players[targetId];
    const excluded = cpu.memory.excludedValues(targetId).slice();
    if (cpu.profile.usePairsInference) {
      view.players.forEach(function (p) {
        p.capturedPairs.forEach(function (pair) {
          pair.forEach(function (c) { if (c && c.suit === vp.suit) excluded.push(c.value); });
        });
      });
    }
    const failed = cpu.memory.failedGuesses(targetId);
    const c = INF().constraintsFor(vp, excluded, failed);
    const s = INF().solve(view.rule.maxNumber, c, view.rule.handSize);
    s.constraints = c;
    s.remaining = vp.hand.filter(function (h) { return !h.revealed; }).length;
    return s;
  }

  /** 攻撃できる相手（生存・自分以外・連続攻撃中は固定された相手のみ） */
  function legalTargets(ctx) {
    const v = ctx.view;
    return v.players.filter(function (p) {
      if (p.id === ctx.self || p.eliminated) return false;
      if (v.turnTargetPlayerId != null && p.id !== v.turnTargetPlayerId) return false;
      return p.hand.some(function (h) { return !h.revealed; });
    }).map(function (p) { return p.id; });
  }

  /** 攻撃候補の一覧 { targetPlayerId, handIndex, guess, probability, candidateCount, matchingCount } */
  function attackOptions(cpu, ctx) {
    const out = [];
    const know = {};
    legalTargets(ctx).forEach(function (q) {
      const k = knowledgeOf(cpu, ctx, q);
      know[q] = k;
      ctx.view.players[q].hand.forEach(function (h, i) {
        if (h.revealed) return;
        const m = k.analysis.counts[i];
        Object.keys(m).forEach(function (val) {
          out.push({
            targetPlayerId: q,
            handIndex: i,
            guess: Number(val),
            probability: m[val] / k.analysis.total,
            candidateCount: k.analysis.total,
            matchingCount: m[val]
          });
        });
      });
    });
    return { options: out, knowledge: know };
  }

  /* ---------------- Lv.MAX の評価 ---------------- */

  function attackRates(view) {
    const r = {};
    view.players.forEach(function (p) { r[p.id] = { a: 0, h: 0 }; });
    view.log.forEach(function (e) {
      if (e.type === 'attack') { r[e.attacker].a++; if (e.hit) r[e.attacker].h++; }
    });
    return r;
  }

  function strategicScore(o, ctx, extra) {
    const t = S4.CPU_MAX_TUNING;
    const view = ctx.view;
    const p = o.probability;
    const target = view.players[o.targetPlayerId];
    const left = target.hand.filter(function (h) { return !h.revealed; }).length;
    let s = p;
    if (left === 1) s += t.finishBonus * p;
    const rate = extra.rates[o.targetPlayerId];
    if (rate && rate.a) s += t.threatWeight * (rate.h / rate.a);
    s += t.infoWeight * 2 * Math.min(p, 1 - p) * (o.candidateCount > 1 ? 1 : 0);
    if (extra.nextId === o.targetPlayerId) s += t.nextPlayerWeight;
    return s;
  }

  function nextAlive(view, fromId) {
    const order = view.turnOrder;
    const pos = order.indexOf(fromId);
    for (let i = 1; i <= order.length; i++) {
      const id = order[(pos + i) % order.length];
      if (!view.players[id].eliminated) return id;
    }
    return fromId;
  }

  /* ---------------- 攻撃 ---------------- */

  function chooseAttack(cpu, ctx) {
    const prof = cpu.profile;
    const rng = cpu.rng;
    const all = attackOptions(cpu, ctx).options;
    if (!all.length) return null;
    const opts = shuffled(all, rng);
    const certain = opts.filter(function (o) { return o.probability >= 0.9999; });

    if (prof.attackSelection === 'strategic') {
      const extra = { rates: attackRates(ctx.view), nextId: nextAlive(ctx.view, ctx.self) };
      const pool = certain.length ? certain : opts;
      let best = null;
      let bestScore = -Infinity;
      pool.forEach(function (o) {
        const sc = strategicScore(o, ctx, extra);
        if (sc > bestScore) { best = o; bestScore = sc; }
      });
      return best;
    }

    if (prof.preferCertain && certain.length && rng() >= prof.certainMissRate) return pick(certain, rng);

    const sorted = opts.slice().sort(function (a, b) { return b.probability - a.probability; });
    let pool = sorted;
    if (prof.attackTopK > 0) {
      // 上位K件（K件目と同じ確率の候補も含める）
      const kth = sorted[Math.min(prof.attackTopK, sorted.length) - 1].probability;
      pool = sorted.filter(function (o, i) { return i < prof.attackTopK || o.probability >= kth; });
      if (prof.attackTopK === 1) pool = sorted.filter(function (o) { return o.probability >= sorted[0].probability; });
    }
    return weightedPick(pool, pool.map(function (o) { return Math.pow(o.probability, prof.attackWeightPower); }), rng);
  }

  /* ---------------- 連続攻撃 ---------------- */

  function chooseCombo(cpu, ctx) {
    const prof = cpu.profile;
    const rng = cpu.rng;
    const opts = attackOptions(cpu, ctx).options;
    if (!opts.length) return false;
    let best = 0;
    opts.forEach(function (o) { if (o.probability > best) best = o.probability; });
    if (best >= 0.9999 && prof.alwaysComboIfCertain) return true;

    let threshold = prof.comboThreshold;
    if (prof.comboStrategy === 'adaptive') {
      const t = S4.CPU_MAX_TUNING;
      const me = ctx.view.players[ctx.self];
      const mine = me.hand.filter(function (h) { return !h.revealed; }).length;
      const target = ctx.view.players[ctx.view.turnTargetPlayerId != null ? ctx.view.turnTargetPlayerId : opts[0].targetPlayerId];
      const left = target.hand.filter(function (h) { return !h.revealed; }).length;
      const aliveOpp = ctx.view.players.filter(function (p) { return !p.eliminated && p.id !== ctx.self; }).length;
      const row = t.comboTable[Math.max(1, Math.min(4, mine))];
      if (left === 1 && aliveOpp === 1) threshold = row[1];
      else if (left === 1) threshold = (row[0] + row[1]) / 2;
      else threshold = row[0];
    }
    if (prof.comboJitter) threshold += (rng() * 2 - 1) * prof.comboJitter;
    return best >= threshold;
  }

  /* ---------------- 中央カード ---------------- */

  function selectableSlots(view, exceptSlot) {
    return view.center.filter(function (s) { return s.present && !s.faceUp && s.index !== exceptSlot; }).map(function (s) { return s.index; });
  }

  /** 記憶している中で、同じ数字が2枚以上ある組 */
  function knownPairs(cpu, view) {
    const byVal = {};
    cpu.memory.knownCenter(view).forEach(function (m) {
      if (view.center[m.slotId].faceUp) return;
      (byVal[m.value] = byVal[m.value] || []).push(m.slotId);
    });
    return Object.keys(byVal).filter(function (v) { return byVal[v].length >= 2; }).map(function (v) { return byVal[v]; });
  }

  function shouldExplore(cpu, ctx) {
    const t = S4.CPU_MAX_TUNING;
    const me = ctx.view.players[ctx.self];
    const mine = me.hand.filter(function (h) { return !h.revealed; }).length;
    if (mine < t.explorePairMinRemaining || me.guardActive) return false;
    const unknown = selectableSlots(ctx.view).filter(function (s) { return !cpu.memory.isKnownSlot(s); });
    if (unknown.length < 2) return false;
    // 相手の候補が少なく、新しい情報で確定に近づけそうなら情報収集を優先
    return ctx.view.players.some(function (p) {
      if (p.id === ctx.self || p.eliminated) return false;
      const k = knowledgeOf(cpu, ctx, p.id);
      return k.analysis.total > 1 && k.analysis.total <= t.exploreCandidateMax;
    });
  }

  function chooseFlip(cpu, ctx, step, firstCard) {
    const view = ctx.view;
    const rng = cpu.rng;
    if (step === 1) {
      const all = selectableSlots(view);
      const pairs = knownPairs(cpu, view);
      if (pairs.length && !(cpu.profile.flipStrategy === 'strategic' && shouldExplore(cpu, ctx))) {
        return pick(pick(pairs, rng), rng);
      }
      const unknown = all.filter(function (s) { return !cpu.memory.isKnownSlot(s); });
      return pick(unknown.length ? unknown : all, rng);
    }
    const first = view.center.find(function (s) { return s.faceUp; });
    const firstSlot = first ? first.index : -1;
    const all = selectableSlots(view, firstSlot);
    const v = firstCard ? firstCard.value : (first && first.card ? first.card.value : null);
    const match = cpu.memory.knownCenter(view).filter(function (m) {
      return m.value === v && m.slotId !== firstSlot && all.indexOf(m.slotId) >= 0;
    });
    if (match.length) return pick(match, rng).slotId;
    const unknown = all.filter(function (s) { return !cpu.memory.isKnownSlot(s); });
    return pick(unknown.length ? unknown : all, rng);
  }

  /* ---------------- ペナルティ ---------------- */

  /** 相手から見た自分の手札の候補（相手が知り得る公開情報＋自分が覚えている範囲で推定） */
  function selfExposure(cpu, ctx) {
    return knowledgeOf(cpu, Object.assign({}, ctx), ctx.self);
  }

  function choosePenalty(cpu, ctx) {
    const prof = cpu.profile;
    const rng = cpu.rng;
    const own = ctx.own;
    const idx = own.map(function (h, i) { return h.revealed ? -1 : i; }).filter(function (i) { return i >= 0; });
    if (idx.length <= 1) return idx[0];
    const strat = prof.penaltyStrategy;
    if (strat === 'random') return pick(idx, rng);
    if (strat === 'edges') {
      return weightedPick(idx, idx.map(function (i) { return i === 0 || i === own.length - 1 ? 2 : 1; }), rng);
    }
    const k = selfExposure(cpu, ctx);
    const scores = idx.map(function (i) {
      const val = own[i].value;
      const exposedP = INF().probability(k.analysis, i, val); // 今その位置が当てられる確率
      const rest = k.cands.filter(function (h) { return h[i] === val; });
      const an = INF().analyze(rest, own.length);
      let maxP = 0;
      let certainCount = 0;
      idx.forEach(function (j) {
        if (j === i) return;
        const pj = INF().probability(an, j, own[j].value);
        if (pj > maxP) maxP = pj;
        if (pj >= 0.9999) certainCount++;
      });
      let s;
      if (strat === 'guessable') s = exposedP; // すでに推理されやすいカードを公開
      else if (strat === 'candidates') s = rest.length;
      else if (strat === 'minInfo') s = rest.length - maxP * 0.5;
      else s = Math.log(rest.length + 1) - 2 * maxP - certainCount + exposedP; // strategic
      return s;
    });
    let best = -Infinity;
    let bestIdx = [];
    scores.forEach(function (s, n) {
      if (s > best + 1e-9) { best = s; bestIdx = [idx[n]]; } else if (Math.abs(s - best) <= 1e-9) bestIdx.push(idx[n]);
    });
    return pick(bestIdx, rng);
  }

  /* ---------------- 初期手札 ---------------- */

  function handStyles(max, rng) {
    const C = INF().combinations(max, 4);
    const mid = (max + 1) / 2;
    const span = function (h) { return h[3] - h[0]; };
    const runs = function (h) { let r = 0; for (let i = 1; i < 4; i++) if (h[i] === h[i - 1] + 1) r++; return r; };
    const styles = {
      random: C,
      center: C.filter(function (h) { return h.every(function (v) { return Math.abs(v - mid) <= max / 3; }); }),
      sequence: C.filter(function (h) { return runs(h) >= 2; }),
      spread: C.filter(function (h) { return span(h) >= max - 2 && runs(h) === 0; }),
      irregular: C.filter(function (h) { return runs(h) === 1 && span(h) >= 4; })
    };
    const names = Object.keys(styles).filter(function (k) { return styles[k].length; });
    return styles[pick(names, rng)];
  }

  /** 1枚公開されたときに残る候補数の最小値（大きいほど崩れにくい） */
  function resilience(h, max) {
    const C = INF().combinations(max, 4);
    let worst = Infinity;
    for (let i = 0; i < 4; i++) {
      let n = 0;
      for (let c = 0; c < C.length; c++) if (C[c][i] === h[i]) n++;
      if (n < worst) worst = n;
    }
    return worst;
  }

  function chooseHand(rule, profile, rng) {
    const max = rule.maxNumber;
    const C = INF().combinations(max, rule.handSize);
    const s = profile.handStrategy;
    if (s === 'avoidEdges') {
      return weightedPick(C, C.map(function (h) {
        return (h.indexOf(1) >= 0 ? 0.6 : 1) * (h.indexOf(max) >= 0 ? 0.6 : 1);
      }), rng).slice();
    }
    if (s === 'styles') return pick(handStyles(max, rng), rng).slice();
    if (s === 'strategic') {
      if (rng() < 0.2) return pick(C, rng).slice();
      const scored = C.map(function (h) {
        const runs = (h[1] === h[0] + 1) + (h[2] === h[1] + 1) + (h[3] === h[2] + 1);
        const edge = (h[0] === 1 ? 1 : 0) + (h[3] === max ? 1 : 0);
        return { h: h, s: resilience(h, max) - runs * 1.5 - edge * 2 };
      }).sort(function (a, b) { return b.s - a.s; });
      const top = scored.slice(0, Math.max(5, Math.ceil(scored.length * 0.3)));
      return weightedPick(top, top.map(function (x, i) { return top.length - i; }), rng).h.slice();
    }
    return pick(C, rng).slice();
  }

  S4.CpuStrategy = {
    knowledgeOf: knowledgeOf,
    legalTargets: legalTargets,
    attackOptions: attackOptions,
    chooseAttack: chooseAttack,
    chooseCombo: chooseCombo,
    chooseFlip: chooseFlip,
    choosePenalty: choosePenalty,
    chooseHand: chooseHand,
    resilience: resilience,
    _util: { pick: pick, weightedPick: weightedPick }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
