/* =========================================================
 * SECRET 4 - cpu-strategy.js
 * CPUの意思決定（初期手札・場札・攻撃・連続攻撃・ペナルティ）。DOMに依存しない。
 *
 * Ver.2.0.0：場札はマーク別の列。めくれる場札はエンジンが公開情報（view.legalMemorySlots）として示す合法手から選ぶ。
 * 自分の列（と作戦タイムで共有された味方の列）は「使用数字 − 手札」の数字だけでできていることを推理に使う
 * （どのスロットに何があるかは正解データから取得しない）。攻撃相手の固定はなく、攻撃のたびに敵全員から選び直す。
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

  function isTeammate(view, a, b) {
    if (a === b) return false;
    const pa = view.players[a];
    const pb = view.players[b];
    return !!(pa && pb && pa.teamId && pa.teamId === pb.teamId);
  }

  /** 攻撃できる相手（生存している敵。自分・味方・脱落者を除く。攻撃相手の固定はない） */
  function legalTargets(ctx) {
    const v = ctx.view;
    return v.players.filter(function (p) {
      if (p.id === ctx.self || p.eliminated || isTeammate(v, ctx.self, p.id)) return false;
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

  /**
   * Secret5（2.4.0）：K のペアを揃えたターンの最初の攻撃。1枚のカードについて、推定確率の高い数字を
   * 上から rule.kingGuessLimit（2）個まで宣言する。確率の合計（＝成功の見込み）が最も高いカードを選ぶ（全レベル共通）。
   * 下位のレベルは記憶が少ないので、推定確率そのものが粗くなる。
   */
  function chooseKingAttack(cpu, ctx, all) {
    const rng = cpu.rng;
    const limit = (ctx.view.rule && ctx.view.rule.kingGuessLimit) || 1;
    const byCard = {};
    shuffled(all, rng).forEach(function (o) {
      const key = o.targetPlayerId + ':' + o.handIndex;
      (byCard[key] = byCard[key] || []).push(o);
    });
    let best = null;
    let bestP = -1;
    Object.keys(byCard).forEach(function (key) {
      const top = byCard[key].slice().sort(function (a, b) { return b.probability - a.probability; }).slice(0, limit);
      let p = 0;
      top.forEach(function (o) { p += o.probability; });
      if (p > bestP + 1e-9) {
        bestP = p;
        best = { targetPlayerId: top[0].targetPlayerId, handIndex: top[0].handIndex, guess: top[0].guess,
          guesses: top.map(function (o) { return o.guess; }), probability: Math.min(1, p) };
      }
    });
    return best;
  }

  function chooseAttack(cpu, ctx) {
    const prof = cpu.profile;
    const rng = cpu.rng;
    const all = attackOptions(cpu, ctx).options;
    if (!all.length) return null;
    const me = ctx.view.players[ctx.self];
    if (ctx.view.kingRule && me && me.kingActive && !ctx.view.turnAttackCount) return chooseKingAttack(cpu, ctx, all);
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
    // Secret5（2.4.0）：Lv.MAX は成功の見込みが50％以上なら連続攻撃する（2人・3人・タッグ戦のすべて。タッグ戦の補正・ゆらぎは使わない）
    if (prof.secret5ComboThreshold != null && ctx.view.rule && ctx.view.rule.difficulty === 'secret5') {
      return best >= prof.secret5ComboThreshold - 1e-9;
    }

    let threshold = prof.comboThreshold;
    if (prof.comboStrategy === 'adaptive') {
      const t = S4.CPU_MAX_TUNING;
      const me = ctx.view.players[ctx.self];
      const mine = me.hand.filter(function (h) { return !h.revealed; }).length;
      const target = ctx.view.players[opts.slice().sort(function (a, b) { return b.probability - a.probability; })[0].targetPlayerId];
      const left = target.hand.filter(function (h) { return !h.revealed; }).length;
      const aliveOpp = legalTargets(ctx).length;
      const row = t.comboTable[Math.max(1, Math.min(4, mine))];
      if (left === 1 && aliveOpp === 1) threshold = row[1];
      else if (left === 1) threshold = (row[0] + row[1]) / 2;
      else threshold = row[0];
    }
    if (prof.teamAware && ctx.view.battleType === 'tag') {
      // タッグ戦：自分がチーム最後の1人で、失敗の公開で脱落しそうなら慎重に。味方が健在なら少し積極的に
      const me = ctx.view.players[ctx.self];
      const mine = me.hand.filter(function (h) { return !h.revealed; }).length;
      const mateAlive = ctx.view.players.some(function (p) { return isTeammate(ctx.view, ctx.self, p.id) && !p.eliminated; });
      if (!mateAlive && mine <= 1) threshold += S4.CPU_TEAM_TUNING.lastSurvivorCaution;
      else if (mateAlive && mine >= 3) threshold -= S4.CPU_TEAM_TUNING.teamAggression;
    }
    if (prof.comboJitter) threshold += (rng() * 2 - 1) * prof.comboJitter;
    return best >= threshold;
  }

  /* ---------------- 場札（神経衰弱） ---------------- */

  /** めくれる場札（エンジンが示す合法手。人間と同じ判定） */
  function legalSlots(view) {
    return (view.legalMemorySlots || []).slice();
  }

  function groupOf(view, slot) {
    return view.rule.memoryRule === 'differentTeam' ? slot.teamId : slot.ownerId;
  }

  /** 記憶している中で、同じ数字・異なるグループ（合法な組み合わせ）の2枚。今めくれるものだけ */
  function knownPairs(cpu, view) {
    const legal = legalSlots(view);
    const byVal = {};
    cpu.memory.knownCenter(view).forEach(function (m) {
      if (view.center[m.slotId].faceUp || legal.indexOf(m.slotId) < 0) return;
      (byVal[m.value] = byVal[m.value] || []).push(m.slotId);
    });
    const out = [];
    Object.keys(byVal).forEach(function (v) {
      const ids = byVal[v];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          if (groupOf(view, view.center[ids[i]]) !== groupOf(view, view.center[ids[j]])) out.push([ids[i], ids[j]]);
        }
      }
    });
    return out;
  }

  /**
   * 列の数字の構成が分かっている場合（自分の列・共有された味方の列）、その集合を返す。分からなければ null。
   * 自分の手札（own）と作戦タイムの共有（teammateSetupHand）だけを使う。
   */
  function knownRowSet(ctx, ownerId) {
    const rule = ctx.view.rule;
    let hand = null;
    if (ownerId === ctx.self) hand = ctx.own.map(function (h) { return h.value; });
    else {
      const sh = (ctx.teammateSetupHand || []).find(function (x) { return x.playerId === ownerId; });
      if (sh) hand = sh.values;
    }
    if (!hand) return null;
    const set = rule.numbers.filter(function (n) { return hand.indexOf(n) < 0; });
    if (rule.kingRule) set.push(S4.KING_RULE.value); // Secret5：どの列にも K が1枚ある
    return set;
  }

  /**
   * あるスロット（裏向き・数字を覚えていない）が数字 v である推定確率。
   *   分かっている列：残りの数字に v があれば 1 ÷（数字を覚えていない裏向きの枚数）
   *   相手の列：enemyRowInference のときは手札候補から「v が列にある確率」を推定、そうでなければ列の枚数の割合
   * 使うのは公開情報（獲得ペア・表向きのカード）と自分の記憶だけ。
   */
  function slotValueProb(cpu, ctx, slotIdx, v, cache) {
    const view = ctx.view;
    const slot = view.center[slotIdx];
    const owner = slot.ownerId;
    const vp = view.players[owner];
    // その列で位置が分かっている数字（表向き・記憶）と、獲得済みペアの数字は除く
    const seen = {};
    const unknown = [];
    view.center.forEach(function (s) {
      if (s.ownerId !== owner || !s.present) return;
      if (s.faceUp && s.card) seen[s.card.value] = true;
      else {
        const mv = cpu.memory.valueAt(s.index);
        if (mv != null) seen[mv] = true;
        else unknown.push(s.index);
      }
    });
    view.players.forEach(function (p) {
      p.capturedPairs.forEach(function (pr) { pr.forEach(function (c) { if (c && c.suit === vp.suit) seen[c.value] = true; }); });
    });
    if (seen[v] || unknown.indexOf(slotIdx) < 0 || !unknown.length) return 0;
    const set = knownRowSet(ctx, owner);
    if (set) return set.indexOf(v) >= 0 ? 1 / unknown.length : 0;
    if (vp.hand.some(function (h) { return h.revealed && h.value === v; })) return 0;
    let pin;
    if (S4.isKing(v)) {
      pin = 1; // Secret5：K はどの列にも必ず1枚ある（手札には入らない）
    } else if (cpu.profile.enemyRowInference) {
      const key = 'k' + owner;
      const k = cache[key] || (cache[key] = knowledgeOf(cpu, ctx, owner));
      let withV = 0;
      k.cands.forEach(function (h) { if (h.indexOf(v) >= 0) withV++; });
      pin = k.cands.length ? 1 - withV / k.cands.length : 0;
    } else {
      pin = (view.rule.fieldCardsPerPlayer - (view.rule.kingRule ? 1 : 0)) / view.rule.maxNumber;
    }
    return pin / unknown.length;
  }

  /** 相手Xの列の裏向きを1枚見たときに、Xの手札候補がどれだけ減るか（期待値の割合 0～1） */
  function infoGain(cpu, ctx, ownerId, cache) {
    const key = 'k' + ownerId;
    const k = cache[key] || (cache[key] = knowledgeOf(cpu, ctx, ownerId));
    const n = k.cands.length;
    if (n <= 1) return 0;
    const counts = {};
    k.cands.forEach(function (h) { h.forEach(function (x) { counts[x] = (counts[x] || 0) + 1; }); });
    let wsum = 0;
    let esize = 0;
    ctx.view.rule.numbers.forEach(function (v) {
      const without = n - (counts[v] || 0);
      if (!without) return; // 必ず手札にある数字は列にない
      const w = without / n; // v が列にある確率
      wsum += w;
      esize += w * without;
    });
    return wsum ? 1 - esize / wsum / n : 0;
  }

  function isEnemyRow(ctx, slot) {
    const view = ctx.view;
    const p = view.players[slot.ownerId];
    return slot.ownerId !== ctx.self && !isTeammate(view, ctx.self, slot.ownerId) && !p.eliminated;
  }

  /** 自分側の列か（個人戦：自分の列、タッグ戦：自分のチームの2列） */
  function isOwnGroup(ctx, slotIdx) {
    const me = ctx.view.players[ctx.self];
    const mine = ctx.view.rule.memoryRule === 'differentTeam' ? me.teamId : me.id;
    return groupOf(ctx.view, ctx.view.center[slotIdx]) === mine;
  }

  /**
   * 自分側の列を守るとき（flipProtectOwnRow）、「めくると自分側の手札の手がかりを相手に与える場札か」の判定関数を返す。
   * 対象外のレベルと、手がかりを与えずに済む選び方がないときは null（通常の選び方をする）。
   *   与える：自分側の列の、まだ一度も見えていない場札
   *   与えない：相手の列の場札、すでに一度めくられた場札、持ち主の手札がもう公開情報だけで確定している列（脱落者を含む）
   */
  function ownRowLeak(cpu, ctx, all, step) {
    const view = ctx.view;
    const protect = cpu.profile.flipProtectOwnRow;
    if (!protect || (protect === '3players' && view.players.length !== 3)) return null;
    const exposed = {};
    const leak = function (i) {
      if (!isOwnGroup(ctx, i) || cpu.memory.isKnownSlot(i)) return false;
      const o = view.center[i].ownerId;
      if (!(o in exposed)) {
        const k = knowledgeOf(cpu, ctx, o);
        exposed[o] = !k.fallback && k.cands.length <= 1;
      }
      return !exposed[o];
    };
    // 2人対戦・タッグ戦の1枚目：自分側からも必ず1枚めくるので、自分側に安全な場札がなければ避けられない
    const mustUseOwn = step === 1 && view.players.length !== 3;
    const usable = mustUseOwn ? all.filter(function (i) { return isOwnGroup(ctx, i); }) : all;
    return usable.length && usable.every(leak) ? null : leak;
  }

  /** 自分側の列を守るときの「とりあえずめくる」1枚：相手の列の未確認 → 相手の列 → 手がかりを与えない自分側の場札 → どれでも */
  function pickProtected(cpu, ctx, all, leak) {
    const safe = all.filter(function (i) { return !leak(i); });
    const others = safe.filter(function (i) { return !isOwnGroup(ctx, i); });
    const unseen = others.filter(function (i) { return !cpu.memory.isKnownSlot(i); });
    return pick([unseen, others, safe, all].find(function (a) { return a.length; }), cpu.rng);
  }

  function chooseFirstFlip(cpu, ctx) {
    const view = ctx.view;
    const rng = cpu.rng;
    const prof = cpu.profile;
    const all = legalSlots(view);
    if (!all.length) return null;
    if (prof.flipRandom && rng() < prof.flipRandom) return pick(all, rng);
    const pairs = knownPairs(cpu, view);
    if (pairs.length && !(prof.flipStrategy === 'strategic' && shouldExplore(cpu, ctx))) {
      return pick(pick(pairs, rng), rng);
    }
    const unknown = all.filter(function (s) { return !cpu.memory.isKnownSlot(s); });
    const cache = {};
    const leak = ownRowLeak(cpu, ctx, all, 1);
    if (prof.flipRowLogic) {
      // 覚えている場札のうち、同じ数字が分かっている列（自分・味方）にありそうなもの → 先にめくって2枚目で探す
      let bestSlot = null;
      let bestP = 0;
      cpu.memory.knownCenter(view).forEach(function (m) {
        if (all.indexOf(m.slotId) < 0) return;
        const g = groupOf(view, view.center[m.slotId]);
        let p = 0;
        view.center.forEach(function (s) {
          if (!s.present || s.faceUp || groupOf(view, s) === g || cpu.memory.isKnownSlot(s.index)) return;
          if (!knownRowSet(ctx, s.ownerId)) return;
          const q = slotValueProb(cpu, ctx, s.index, m.value, cache);
          if (leak && leak(s.index) && q < 0.9999) return; // 自分側の未公開の場札を見せるのは、ペアが確実に揃うときだけ
          p = Math.max(p, q);
        });
        if (p > bestP) { bestP = p; bestSlot = m.slotId; }
      });
      if (bestSlot != null && bestP >= prof.flipKnownHalfMin) return bestSlot;
    }
    const enemyUnknown = unknown.filter(function (i) { return isEnemyRow(ctx, view.center[i]); });
    if (enemyUnknown.length && prof.flipEnemyFirst && rng() < prof.flipEnemyFirst) {
      if (prof.flipStrategy === 'strategic' || prof.flipTargetAware) {
        // 情報の価値：どの相手の列を見ると手札候補が減るか（target-aware は候補が少ない相手、strategic は期待値）
        const owners = {};
        enemyUnknown.forEach(function (i) { owners[view.center[i].ownerId] = true; });
        let best = null;
        let bestScore = -Infinity;
        Object.keys(owners).map(Number).forEach(function (o) {
          let sc;
          if (prof.flipStrategy === 'strategic') sc = infoGain(cpu, ctx, o, cache);
          else {
            const k = cache['k' + o] || (cache['k' + o] = knowledgeOf(cpu, ctx, o));
            sc = k.cands.length > 1 ? -k.cands.length : -Infinity;
          }
          sc += rng() * 1e-6;
          if (sc > bestScore) { bestScore = sc; best = o; }
        });
        const rowPick = enemyUnknown.filter(function (i) { return view.center[i].ownerId === best; });
        if (rowPick.length) return pick(rowPick, rng);
      }
      return pick(enemyUnknown, rng);
    }
    if (leak) return pickProtected(cpu, ctx, all, leak);
    if (view.memorySingle && prof.flipStrategy === 'strategic' && !enemyUnknown.length) {
      // 1枚だけめくるターンで、相手の情報が増えない：すでに見たカードを選び、新しい情報を与えない
      const known = all.filter(function (i) { return cpu.memory.isKnownSlot(i); });
      if (known.length) return pick(known, rng);
    }
    return pick(unknown.length ? unknown : all, rng);
  }

  function chooseSecondFlip(cpu, ctx, firstCard) {
    const view = ctx.view;
    const rng = cpu.rng;
    const prof = cpu.profile;
    const all = legalSlots(view);
    if (!all.length) return null;
    const first = view.center.find(function (s) { return s.faceUp && !s.matched; });
    const v = firstCard ? firstCard.value : (first && first.card ? first.card.value : null);
    const match = cpu.memory.knownCenter(view).filter(function (m) {
      return m.value === v && all.indexOf(m.slotId) >= 0;
    });
    if (match.length && !(prof.flipRandom && rng() < prof.flipRandom * 0.5)) return pick(match, rng).slotId;
    if (prof.flipRandom && rng() < prof.flipRandom) return pick(all, rng);
    const unknown = all.filter(function (s) { return !cpu.memory.isKnownSlot(s); });
    const leak = ownRowLeak(cpu, ctx, all, 2);
    if (prof.flipRowLogic && v != null) {
      const cache = {};
      let bestP = 0;
      let best = [];
      unknown.forEach(function (i) {
        const p = slotValueProb(cpu, ctx, i, v, cache);
        if (leak && leak(i) && p < 0.9999) return; // 自分側の未公開の場札を見せるのは、ペアが確実に揃うときだけ
        if (p > bestP + 1e-9) { bestP = p; best = [i]; } else if (p > 0 && Math.abs(p - bestP) <= 1e-9) best.push(i);
      });
      if (best.length && bestP >= prof.flipRowMin) return pick(best, rng);
      // ペアが望めない：相手の列の未確認のカードで情報を集める。なければ既に見たカード（新しい情報を与えない）
      const enemyUnknown = unknown.filter(function (i) { return isEnemyRow(ctx, view.center[i]); });
      if (enemyUnknown.length) return pick(enemyUnknown, rng);
      if (leak) return pickProtected(cpu, ctx, all, leak);
      if (prof.flipStrategy === 'strategic') {
        const knownFriendly = all.filter(function (i) { return cpu.memory.isKnownSlot(i) && !isEnemyRow(ctx, view.center[i]); });
        if (knownFriendly.length) return pick(knownFriendly, rng);
      }
    }
    return pick(unknown.length ? unknown : all, rng);
  }

  function shouldExplore(cpu, ctx) {
    const t = S4.CPU_MAX_TUNING;
    const me = ctx.view.players[ctx.self];
    const mine = me.hand.filter(function (h) { return !h.revealed; }).length;
    if (mine < t.explorePairMinRemaining || me.guardActive) return false;
    const unknown = legalSlots(ctx.view).filter(function (s) { return !cpu.memory.isKnownSlot(s) && isEnemyRow(ctx, ctx.view.center[s]); });
    if (unknown.length < 1) return false;
    // 相手の候補が少なく、新しい情報で確定に近づけそうなら情報収集を優先
    return legalTargets(ctx).some(function (id) {
      const k = knowledgeOf(cpu, ctx, id);
      return k.analysis.total > 1 && k.analysis.total <= t.exploreCandidateMax;
    });
  }

  function chooseFlip(cpu, ctx, step, firstCard) {
    return step === 1 ? chooseFirstFlip(cpu, ctx) : chooseSecondFlip(cpu, ctx, firstCard);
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

  /** 手札の型（k＝手札の枚数。初心者・基本ルールは4、Secret5 は5。2.4.0） */
  function handStyles(max, rng, k) {
    k = k || 4;
    const C = INF().combinations(max, k);
    const mid = (max + 1) / 2;
    const span = function (h) { return h[k - 1] - h[0]; };
    const runs = function (h) { let r = 0; for (let i = 1; i < k; i++) if (h[i] === h[i - 1] + 1) r++; return r; };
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
    const k = h.length;
    const C = INF().combinations(max, k);
    let worst = Infinity;
    for (let i = 0; i < k; i++) {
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
    if (s === 'styles') return pick(handStyles(max, rng, rule.handSize), rng).slice();
    if (s === 'strategic') {
      if (rng() < 0.2) return pick(C, rng).slice();
      const scored = C.map(function (h) {
        let runs = 0;
        for (let i = 1; i < h.length; i++) runs += h[i] === h[i - 1] + 1;
        const edge = (h[0] === 1 ? 1 : 0) + (h[h.length - 1] === max ? 1 : 0);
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
    slotValueProb: slotValueProb,
    infoGain: infoGain,
    knownPairs: knownPairs,
    choosePenalty: choosePenalty,
    chooseHand: chooseHand,
    resilience: resilience,
    _util: { pick: pick, weightedPick: weightedPick }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
