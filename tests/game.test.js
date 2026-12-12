/* SECRET 4 - ゲームエンジンの自動テスト（Node.js）
 * 実行: node tests/game.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const P = S4.GAME_PHASE;

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (e) {
    failed++;
    console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e));
  }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || 'not equal') + ': ' + A + ' !== ' + B);
}
function ok(v, msg) {
  if (!v) throw new Error(msg || 'expected truthy');
}

function seededRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function newGame(opts) {
  return new S4.Game(Object.assign({ difficulty: 'basic', firstPlayer: 0, rng: seededRng(42) }, opts || {}));
}

/** 手札確定～ターン開始まで進める */
function started(opts, h0, h1) {
  const g = newGame(opts);
  g.setHand(0, h0 || [2, 4, 7, 9]);
  g.setHand(1, h1 || [1, 3, 5, 8]);
  g.startBattle();
  g.beginTurn();
  return g;
}

/** 中央でペア/非ペアになる2スロットを探す */
function findSlots(g, pair) {
  for (let i = 0; i < g.center.length; i++) {
    for (let j = i + 1; j < g.center.length; j++) {
      const a = g.center[i].card;
      const b = g.center[j].card;
      if (a && b && (a.value === b.value) === pair) return [i, j];
    }
  }
  return null;
}

/** めくるフェーズを非ペアで終える */
function skipMemory(g) {
  if (g.phase !== P.MEMORY_FIRST) return;
  const s = findSlots(g, false) || findSlots(g, true);
  g.flipCenter(s[0]);
  g.flipCenter(s[1]);
  g.resolveMemory();
}

function attack(g, pi, ci, n) {
  eq(g.selectTarget(pi, ci).ok, true, 'selectTarget');
  eq(g.selectNumber(n).ok, true, 'selectNumber');
  return g.confirmAttack();
}

console.log('SECRET 4 engine tests');

/* ---- ルール設定 ---- */
test('基本ルール: 1～10・中央12枚・4×3', function () {
  const r = S4.getRule(2, 'basic');
  eq(r.maxNumber, 10);
  eq(r.centerCount, 12);
  eq(r.centerLayout, { cols: 4, rows: 3 });
});
test('初心者ルール: 1～9・中央10枚・5×2', function () {
  const r = S4.getRule(2, 'beginner');
  eq(r.maxNumber, 9);
  eq(r.centerCount, 10);
  eq(r.centerLayout, { cols: 5, rows: 2 });
});
test('将来の人数別設定: 3人/4人基本ルールは中央12枚', function () {
  eq(S4.getRule(3, 'basic').centerCount, 12);
  eq(S4.getRule(4, 'basic').centerCount, 12);
});

/* ---- 手札選択 ---- */
test('4枚未満/5枚/重複/範囲外の手札は確定できない', function () {
  const g = newGame();
  eq(g.setHand(0, [1, 2, 3]).ok, false);
  eq(g.setHand(0, [1, 2, 3, 4, 5]).ok, false);
  eq(g.setHand(0, [1, 1, 3, 4]).ok, false);
  eq(g.setHand(0, [0, 2, 3, 4]).ok, false);
  eq(g.setHand(0, [2, 3, 4, 11]).ok, false);
  const b = newGame({ difficulty: 'beginner' });
  eq(b.setHand(0, [2, 3, 4, 10]).ok, false, '初心者で10は不可');
});
test('手札は昇順で保存され、確定後は変更不可', function () {
  const g = newGame();
  eq(g.setHand(0, [9, 2, 7, 4]).ok, true);
  eq(g.players[0].hand.map(function (h) { return h.value; }), [2, 4, 7, 9]);
  eq(g.setHand(0, [1, 2, 3, 4]).ok, false);
});
test('ランダム手札は異なる4枚・昇順（1000回）', function () {
  const r = S4.getRule(2, 'basic');
  const rng = seededRng(7);
  for (let i = 0; i < 1000; i++) {
    const h = S4.Cards.randomHand(r, rng);
    ok(S4.Cards.validateHand(h, r), 'valid');
    eq(h, h.slice().sort(function (a, b) { return a - b; }));
  }
});
test('両者の手札が揃う前は開始できない', function () {
  const g = newGame();
  g.setHand(0, [1, 2, 3, 4]);
  eq(g.startBattle().ok, false);
});

/* ---- カード管理 ---- */
[['basic', 12, 20], ['beginner', 10, 18]].forEach(function (c) {
  test(c[0] + ': 中央' + c[1] + '枚・重複なし・欠落なし', function () {
    const g = started({ difficulty: c[0] }, [2, 4, 7, 9], [1, 3, 5, 8]);
    eq(g.center.length, c[1]);
    const ids = {};
    g.players.forEach(function (p) {
      p.hand.forEach(function (h) { ids[p.suit + '-' + h.value] = (ids[p.suit + '-' + h.value] || 0) + 1; });
    });
    g.center.forEach(function (s) { ids[s.card.id] = (ids[s.card.id] || 0) + 1; });
    eq(Object.keys(ids).length, c[2], '全カード数');
    Object.keys(ids).forEach(function (k) { eq(ids[k], 1, '重複 ' + k); });
  });
});
test('中央カードはランダムに配置される', function () {
  const a = started({ rng: seededRng(1) }).center.map(function (s) { return s.card.id; }).join();
  const b = started({ rng: seededRng(2) }).center.map(function (s) { return s.card.id; }).join();
  ok(a !== b);
});

/* ---- 神経衰弱 ---- */
test('1ターンに2枚だけ・同じカードは2回選べない', function () {
  const g = started();
  eq(g.phase, P.MEMORY_FIRST);
  const s = findSlots(g, false);
  eq(g.flipCenter(s[0]).ok, true);
  eq(g.flipCenter(s[0]).ok, false, '同じカード');
  eq(g.flipCenter(s[1]).ok, true);
  const third = g.center.findIndex(function (x, i) { return i !== s[0] && i !== s[1]; });
  eq(g.flipCenter(third).ok, false, '3枚目');
  eq(g.phase, P.MEMORY_RESULT);
});
test('ペア不成立: 裏向きに戻り、ガードなし', function () {
  const g = started();
  const s = findSlots(g, false);
  g.flipCenter(s[0]);
  const r = g.flipCenter(s[1]);
  eq(r.pair, false);
  g.resolveMemory();
  eq(g.center[s[0]].faceUp, false);
  eq(g.center[s[1]].faceUp, false);
  ok(g.center[s[0]].card && g.center[s[1]].card);
  eq(g.players[0].guardActive, false);
  eq(g.phase, P.ATTACK_TARGET);
});
test('ペア成立: 獲得・空欄化・他の位置は不変・ガード付与', function () {
  const g = started();
  const before = g.center.map(function (s) { return s.card.id; });
  const s = findSlots(g, true);
  ok(s, 'pair exists');
  g.flipCenter(s[0]);
  eq(g.flipCenter(s[1]).pair, true);
  g.resolveMemory();
  eq(g.center[s[0]].card, null);
  eq(g.center[s[1]].card, null);
  eq(g.center.length, 12);
  g.center.forEach(function (slot, i) {
    if (i !== s[0] && i !== s[1]) eq(slot.card.id, before[i], '位置 ' + i);
  });
  eq(g.players[0].capturedPairs.length, 1);
  eq(g.players[0].stats.pairs, 1);
  eq(g.players[0].guardActive, true);
  eq(g.phase, P.ATTACK_TARGET);
});
test('中央が1枚以下ならめくるフェーズを省略 / 2枚なら通常', function () {
  const g = started();
  g.center.forEach(function (s, i) { if (i > 1) s.card = null; });
  g.phase = P.TURN_END;
  g.nextTurn();
  eq(g.beginTurn().memorySkipped, false);
  eq(g.phase, P.MEMORY_FIRST);
  g.center[1].card = null;
  g.phase = P.TURN_END;
  g.nextTurn();
  eq(g.beginTurn().memorySkipped, true);
  eq(g.phase, P.ATTACK_TARGET);
});
test('めくるフェーズでは攻撃できない', function () {
  const g = started();
  eq(g.selectTarget(1, 0).ok, false);
});

/* ---- 攻撃 ---- */
test('攻撃成功: 公開・コンボ選択へ', function () {
  const g = started();
  skipMemory(g);
  const r = attack(g, 1, 0, 1);
  eq(r.hit, true);
  eq(g.players[1].hand[0].revealed, true);
  eq(g.phase, P.ATTACK_RESULT);
  g.proceedAfterAttack();
  eq(g.phase, P.COMBO_CHOICE);
});
test('自分のカード・公開済みカードには攻撃できない', function () {
  const g = started();
  skipMemory(g);
  eq(g.selectTarget(0, 0).ok, false, '自分');
  attack(g, 1, 0, 1);
  g.proceedAfterAttack();
  g.continueAttack();
  eq(g.selectTarget(1, 0).ok, false, '公開済み');
});
test('数字選択だけでは確定しない・キャンセル/変更可能', function () {
  const g = started();
  skipMemory(g);
  g.selectTarget(1, 0);
  g.selectNumber(5);
  eq(g.players[1].hand[0].revealed, false);
  eq(g.turn.attackCount, 0);
  eq(g.selectTarget(1, 2).ok, true, '対象変更');
  eq(g.turn.selectedNumber, null);
  g.selectNumber(5);
  g.selectNumber(6);
  eq(g.turn.selectedNumber, 6);
  eq(g.cancelAttack().ok, true);
  eq(g.phase, P.ATTACK_TARGET);
  eq(g.confirmAttack().ok, false);
});
test('攻撃失敗: ペナルティ選択（正解の数字は返さない）', function () {
  const g = started();
  skipMemory(g);
  const r = attack(g, 1, 0, 2);
  eq(r.hit, false);
  ok(r.value === undefined, '正解を含まない');
  eq(g.players[1].hand[0].revealed, false);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
  eq(g.confirmPenalty().ok, false, '未選択では確定不可');
  eq(g.selectPenaltyCard(2).ok, true);
  eq(g.selectPenaltyCard(1).ok, true, '選び直し可');
  eq(g.players[0].hand[1].revealed, false, '選択だけでは公開しない');
  const pr = g.confirmPenalty();
  eq(pr.ok, true);
  eq(g.players[0].hand[1].revealed, true);
  g.proceedAfterPenalty();
  eq(g.phase, P.TURN_END);
  g.nextTurn();
  eq(g.currentPlayerIndex, 1);
  eq(g.turnCount, 2);
  eq(g.selectPenaltyCard(0).ok, false, 'ペナルティ以外では選べない');
});
test('公開済みの自分のカードはペナルティで選べない', function () {
  const g = started();
  skipMemory(g);
  attack(g, 1, 0, 2);
  g.proceedAfterAttack();
  g.selectPenaltyCard(0);
  g.confirmPenalty();
  g.proceedAfterPenalty();
  g.nextTurn();
  g.beginTurn();
  skipMemory(g);
  attack(g, 0, 1, 1);
  g.proceedAfterAttack();
  // 1P(index1)… 2Pのターンで2Pがミス→2Pが自分のカードを選ぶ
  eq(g.canSelectPenaltyCard(0), true);
  g.selectPenaltyCard(0);
  g.confirmPenalty();
  g.proceedAfterPenalty();
  g.nextTurn();
  g.beginTurn();
  skipMemory(g);
  attack(g, 1, 1, 1);
  g.proceedAfterAttack();
  eq(g.selectPenaltyCard(0).ok, false, '公開済み');
});
test('連続攻撃: 上限なし・コンボ計測・失敗でペナルティ', function () {
  const g = started();
  skipMemory(g);
  attack(g, 1, 0, 1);
  g.proceedAfterAttack();
  g.continueAttack();
  const r2 = attack(g, 1, 1, 3);
  eq(r2.combo, 2);
  g.proceedAfterAttack();
  g.continueAttack();
  const r3 = attack(g, 1, 2, 9);
  eq(r3.hit, false);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
  eq(g.players[0].stats.maxCombo, 2);
  eq(g.players[0].stats.attacks, 3);
  eq(g.players[0].stats.hits, 2);
});
test('コンボ選択中は中央をめくれない・ターン終了できる', function () {
  const g = started();
  skipMemory(g);
  attack(g, 1, 0, 1);
  g.proceedAfterAttack();
  const idx = g.center.findIndex(function (s) { return s.card; });
  eq(g.flipCenter(idx).ok, false);
  eq(g.endTurn().ok, true);
  eq(g.phase, P.TURN_END);
});
test('最初の攻撃前にターン終了はできない', function () {
  const g = started();
  skipMemory(g);
  eq(g.endTurn().ok, false);
  eq(g.nextTurn().ok, false);
});

/* ---- ガード ---- */
function withGuard() {
  const g = started();
  const s = findSlots(g, true);
  g.flipCenter(s[0]);
  g.flipCenter(s[1]);
  g.resolveMemory();
  return g;
}
test('ガード: 最初の攻撃失敗はノーダメージでターン終了', function () {
  const g = withGuard();
  const r = attack(g, 1, 0, 2);
  eq(r.hit, false);
  eq(r.guardUsed, true);
  eq(g.players[0].guardActive, false);
  g.proceedAfterAttack();
  eq(g.phase, P.TURN_END);
  eq(g.players[0].hand.every(function (h) { return !h.revealed; }), true);
  eq(g.players[0].stats.guardSuccesses, 1);
});
test('ガード: 最初の攻撃成功でも消滅し、連続攻撃には適用されない', function () {
  const g = withGuard();
  attack(g, 1, 0, 1);
  eq(g.players[0].guardActive, false);
  g.proceedAfterAttack();
  g.continueAttack();
  const r = attack(g, 1, 1, 9);
  eq(r.guardUsed, false);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
  eq(g.players[0].stats.guardSuccesses, 0);
});
test('ガードは次ターンへ持ち越さない', function () {
  const g = withGuard();
  attack(g, 1, 0, 1);
  g.proceedAfterAttack();
  g.endTurn();
  g.players[0].guardActive = true; // 仮に残っていても
  g.nextTurn();
  eq(g.players[0].guardActive, false);
});

/* ---- 勝敗 ---- */
test('相手の4枚を公開すると勝利・COMPLETE・PERFECT・操作不可', function () {
  const g = started();
  skipMemory(g);
  const vals = [1, 3, 5, 8];
  let r;
  for (let i = 0; i < 4; i++) {
    r = attack(g, 1, i, vals[i]);
    if (i < 3) {
      g.proceedAfterAttack();
      g.continueAttack();
    }
  }
  eq(r.gameOver, true);
  eq(r.complete, true);
  eq(r.combo, 4);
  eq(g.phase, P.GAME_OVER);
  eq(g.winnerId, 0);
  eq(g.result.perfect, true);
  eq(g.result.players[1].remaining, 0);
  eq(g.result.players[0].remaining, 4);
  eq(g.result.players[0].stats.maxCombo, 4);
  eq(g.proceedAfterAttack().ok, false);
  eq(g.selectTarget(1, 0).ok, false);
  eq(g.nextTurn().ok, false);
});
test('ペナルティで自分の4枚が公開されると敗北', function () {
  const g = started();
  g.players[0].hand[0].revealed = true;
  g.players[0].hand[1].revealed = true;
  g.players[0].hand[2].revealed = true;
  skipMemory(g);
  attack(g, 1, 0, 9);
  g.proceedAfterAttack();
  g.selectPenaltyCard(3);
  const r = g.confirmPenalty();
  eq(r.gameOver, true);
  eq(g.winnerId, 1);
  eq(g.result.perfect, true);
  eq(g.result.players[0].remaining, 0);
});
test('PERFECTでない勝利', function () {
  const g = started();
  g.players[0].hand[0].revealed = true;
  g.players[1].hand[0].revealed = true;
  g.players[1].hand[1].revealed = true;
  g.players[1].hand[2].revealed = true;
  skipMemory(g);
  const r = attack(g, 1, 3, 8);
  eq(r.gameOver, true);
  eq(g.result.perfect, false);
  eq(g.result.players[0].remaining, 3);
});
test('リザルト: 対戦時間・ターン数・統計', function () {
  let t = 1000;
  const g = started({ now: function () { return t; } });
  skipMemory(g);
  attack(g, 1, 0, 2); // miss
  g.proceedAfterAttack();
  g.selectPenaltyCard(0);
  g.confirmPenalty();
  g.proceedAfterPenalty();
  g.nextTurn();
  g.beginTurn();
  skipMemory(g);
  [2, 4, 7, 9].forEach(function (v, i) {
    if (i === 0) return; // index0 は公開済み
    attack(g, 0, i, v);
    if (g.phase !== P.GAME_OVER) {
      g.proceedAfterAttack();
      g.continueAttack();
    }
  });
  t = 61000;
  // 終了時刻は _finish 時点で確定済み
  eq(g.phase, P.GAME_OVER);
  eq(g.winnerId, 1);
  eq(g.result.turns, 2);
  eq(g.result.durationMs, 0);
  eq(g.result.players[0].stats, { attacks: 1, hits: 0, maxCombo: 0, pairs: 0, guardSuccesses: 0, knockouts: 0, turnsPlayed: 1 });
  eq(g.result.players[1].stats.knockouts, 1, '2人戦: 撃破1');
  eq(g.result.players[0].rank, 2);
  eq(g.result.players[1].rank, 1);
  eq(g.result.players[1].stats.attacks, 3);
  eq(g.result.players[1].stats.hits, 3);
  eq(g.result.players[1].stats.maxCombo, 3);
  eq(g.result.perfect, true);
});
test('再対戦（新しいGame）は前回データを持たない', function () {
  const g1 = started();
  skipMemory(g1);
  attack(g1, 1, 0, 1);
  const g2 = newGame();
  eq(g2.players[0].hand.length, 0);
  eq(g2.players[0].stats.attacks, 0);
  eq(g2.center.length, 0);
  eq(g2.publicLog.length, 0);
});
test('先攻設定: 2P指定・ランダム', function () {
  eq(newGame({ firstPlayer: 1 }).firstPlayerIndex, 1);
  const seen = {};
  for (let i = 0; i < 50; i++) seen[new S4.Game({ firstPlayer: 'random' }).firstPlayerIndex] = true;
  ok(seen[0] && seen[1], 'both');
});

/* ---- 公開情報 ---- */
test('getPublicView は非公開の数字を含まない', function () {
  const g = started();
  const v = g.getPublicView(0);
  v.players.forEach(function (p) { p.hand.forEach(function (h) { ok(h.value === undefined); }); });
  v.center.forEach(function (c) { ok(c.card === null); });
});

/* ---- ランダム通しプレイ（状態遷移の健全性） ---- */
test('ランダム通しプレイ 300局: 不正な状態にならず必ず決着', function () {
  const rng = seededRng(99);
  for (let gi = 0; gi < 300; gi++) {
    const diff = gi % 2 ? 'basic' : 'beginner';
    const g = new S4.Game({ difficulty: diff, firstPlayer: 'random', rng: rng });
    g.setHand(0, S4.Cards.randomHand(g.rule, rng));
    g.setHand(1, S4.Cards.randomHand(g.rule, rng));
    g.startBattle();
    let steps = 0;
    while (g.phase !== P.GAME_OVER) {
      if (++steps > 5000) throw new Error('no termination');
      const cur = g.currentPlayerIndex;
      switch (g.phase) {
        case P.TURN_START: g.beginTurn(); break;
        case P.MEMORY_FIRST:
        case P.MEMORY_SECOND: {
          const c = g.center.map(function (s, i) { return i; }).filter(function (i) { return g.canFlipCenter(i); });
          ok(c.length > 0, 'flippable');
          g.flipCenter(c[Math.floor(rng() * c.length)]);
          break;
        }
        case P.MEMORY_RESULT: g.resolveMemory(); break;
        case P.ATTACK_TARGET: {
          const opp = 1 - cur;
          const c = [0, 1, 2, 3].filter(function (i) { return g.canTarget(opp, i); });
          g.selectTarget(opp, c[Math.floor(rng() * c.length)]);
          break;
        }
        case P.ATTACK_NUMBER: {
          const opp = g.players[g.turn.target.playerIndex];
          const truth = opp.hand[g.turn.target.cardIndex].value;
          g.selectNumber(rng() < 0.45 ? truth : g.rule.numbers[Math.floor(rng() * g.rule.maxNumber)]);
          g.confirmAttack();
          break;
        }
        case P.ATTACK_RESULT: g.proceedAfterAttack(); break;
        case P.COMBO_CHOICE: if (rng() < 0.5) g.continueAttack(); else g.endTurn(); break;
        case P.PENALTY_SELECT: {
          const c = [0, 1, 2, 3].filter(function (i) { return g.canSelectPenaltyCard(i); });
          g.selectPenaltyCard(c[Math.floor(rng() * c.length)]);
          g.confirmPenalty();
          break;
        }
        case P.PENALTY_RESULT: g.proceedAfterPenalty(); break;
        case P.TURN_END: g.nextTurn(); break;
        default: throw new Error('unexpected phase ' + g.phase);
      }
      // 不変条件
      g.players.forEach(function (p) {
        if (p.guardActive) ok(p.id === g.currentPlayerIndex, 'guard only for current');
      });
      ok(g.center.filter(function (s) { return s.faceUp; }).length <= 2, 'at most 2 face up');
    }
    ok(g.result && g.winnerId !== null, 'winner');
    const loser = g.result.players[1 - g.winnerId];
    eq(loser.remaining, 0, 'loser has no hidden cards');
    ok(g.result.players[g.winnerId].remaining > 0, 'winner has hidden cards');
    const s = g.result.players[0].stats;
    ok(s.hits <= s.attacks && s.maxCombo <= s.hits);
  }
});


/* =========================================================
 * 第2段階：3～4人対戦
 * ========================================================= */
console.log('\n-- 3～4人対戦 --');

function gameN(n, diff, first, seed) {
  return new S4.Game({ playerCount: n, difficulty: diff || 'basic', firstPlayer: first == null ? 0 : first, rng: seededRng(seed || 5) });
}
/** n人分の手札を設定して開始（hands 省略時は各自 1,2,3,4） */
function startedN(n, diff, hands, first, seed) {
  const g = gameN(n, diff, first, seed);
  for (let i = 0; i < n; i++) eq(g.setHand(i, (hands && hands[i]) || [1, 2, 3, 4]).ok, true, 'setHand ' + i);
  eq(g.startBattle().ok, true, 'startBattle');
  g.beginTurn();
  return g;
}
/** 中央カードを差し替えて特定の配置にする（テスト用） */
function setCenter(g, cards) {
  g.center = cards.map(function (c, i) {
    return { index: i, card: c ? S4.Cards.createCard(c[0], c[1]) : null, faceUp: false };
  });
}
/** 現在のプレイヤーのターンを「ガードなし・めくりなし」で攻撃フェーズへ */
function toAttack(g) {
  if (g.phase === P.TURN_START) g.beginTurn();
  if (g.phase === P.MEMORY_FIRST) skipMemory(g);
}
function revealAll(g, pi, except) {
  g.players[pi].hand.forEach(function (h, i) { if (i !== except) h.revealed = true; });
}

/* ---- 19-1 人数・カード生成 ---- */
[[2, 'beginner', 9, 10], [2, 'basic', 10, 12], [3, 'beginner', 7, 9], [3, 'basic', 8, 12], [4, 'beginner', 6, 8], [4, 'basic', 7, 12]].forEach(function (c) {
  test(c[0] + '人・' + c[1] + ': 1～' + c[2] + '・中央' + c[3] + '枚・重複/欠落なし・マーク別', function () {
    const r = S4.getRule(c[0], c[1]);
    eq(r.maxNumber, c[2]);
    eq(r.centerCount, c[3]);
    eq(r.handSize, 4);
    const g = startedN(c[0], c[1]);
    eq(g.center.length, c[3]);
    const suits = g.players.map(function (p) { return p.suit; });
    eq(new Set(suits).size, c[0], '異なるマーク');
    eq(suits, S4.SUITS.slice(0, c[0]).map(function (x) { return x.key; }));
    const ids = {};
    g.players.forEach(function (p) {
      eq(p.hand.length, 4);
      eq(p.hand.map(function (h) { return h.value; }), [1, 2, 3, 4], '昇順');
      p.hand.forEach(function (h) { ids[p.suit + '-' + h.value] = (ids[p.suit + '-' + h.value] || 0) + 1; });
    });
    g.center.forEach(function (sl) { ids[sl.card.id] = (ids[sl.card.id] || 0) + 1; });
    eq(Object.keys(ids).length, c[0] * c[2], '総カード数');
    Object.keys(ids).forEach(function (k) { eq(ids[k], 1, '重複 ' + k); });
  });
});
test('中央カードの基本配置（人数別）', function () {
  eq(S4.getRule(3, 'beginner').centerLayout, { cols: 3, rows: 3 });
  eq(S4.getRule(3, 'basic').centerLayout, { cols: 4, rows: 3 });
  eq(S4.getRule(4, 'beginner').centerLayout, { cols: 4, rows: 2 });
  eq(S4.getRule(4, 'basic').centerLayout, { cols: 4, rows: 3 });
});
test('座席と回転角度', function () {
  const r = function (n) { return S4.SEATS[n].map(function (x) { return x.position + ':' + x.rotation; }).join(); };
  eq(r(2), 'bottom:0,top:180');
  eq(r(3), 'bottom:0,top:180,left:90');
  eq(r(4), 'bottom:0,left:90,top:180,right:270');
  const g = gameN(4);
  eq(g.players.map(function (p) { return p.rotation; }), [0, 90, 180, 270]);
});
test('全員の手札が揃うまで開始できない（4人）', function () {
  const g = gameN(4);
  g.setHand(0, [1, 2, 3, 4]);
  g.setHand(1, [1, 2, 3, 4]);
  g.setHand(2, [1, 2, 3, 4]);
  eq(g.startBattle().ok, false);
  eq(g.setHand(3, [1, 2, 3, 8]).ok, false, '4人基本は1～7');
  g.setHand(3, [4, 5, 6, 7]);
  eq(g.startBattle().ok, true);
});

/* ---- 19-6 ターン管理 ---- */
function turnSeq(g, k) {
  const seq = [g.currentPlayerIndex];
  for (let i = 0; i < k; i++) { g.phase = P.TURN_END; g.nextTurn(); seq.push(g.currentPlayerIndex); }
  return seq;
}
test('ターン順: 2人 1P→2P / 3人 1P→3P→2P / 4人 1P→2P→3P→4P', function () {
  eq(S4.getTurnOrder(2), [0, 1]);
  eq(S4.getTurnOrder(3), [0, 2, 1]);
  eq(S4.getTurnOrder(4), [0, 1, 2, 3]);
  eq(turnSeq(startedN(3), 4), [0, 2, 1, 0, 2]);
  eq(turnSeq(startedN(4), 4), [0, 1, 2, 3, 0]);
});
test('任意のプレイヤーを先攻にできる（3人で2P先攻 → 2P→1P→3P）', function () {
  const g = startedN(3, 'basic', null, 1);
  eq(turnSeq(g, 3), [1, 0, 2, 1]);
  const g4 = startedN(4, 'basic', null, 3);
  eq(turnSeq(g4, 2), [3, 0, 1]);
});
test('脱落者を1人・2人連続で飛ばす', function () {
  const g = startedN(4);
  g.players[1].eliminated = true;
  eq(turnSeq(g, 3), [0, 2, 3, 0]);
  const g2 = startedN(4);
  g2.players[1].eliminated = true;
  g2.players[2].eliminated = true;
  eq(turnSeq(g2, 2), [0, 3, 0]);
});

/* ---- 19-2 神経衰弱 ---- */
test('同じ数字が3枚: 任意の2枚でペア、残り1枚は元の場所に残る', function () {
  const g = startedN(3);
  setCenter(g, [['spade', 5], ['heart', 6], ['heart', 5], ['club', 7], ['club', 5], ['spade', 6]]);
  g.phase = P.MEMORY_FIRST;
  g.flipCenter(0);
  eq(g.flipCenter(4).pair, true, '♠5と♣5');
  g.resolveMemory();
  eq(g.center[0].card, null);
  eq(g.center[4].card, null);
  eq(g.center[2].card.id, 'heart-5', '♥5は残る');
  eq(g.center.map(function (c) { return c.card && c.card.id; }), [null, 'heart-6', 'heart-5', 'club-7', null, 'spade-6'], '位置不変');
  eq(g.players[0].capturedPairs[0].map(function (c) { return c.id; }), ['spade-5', 'club-5']);
});
test('同じ数字が4枚: 2組のペアとして獲得できる（一度に4枚は取らない）', function () {
  const g = startedN(4);
  setCenter(g, [['spade', 6], ['heart', 6], ['club', 6], ['diamond', 6]]);
  g.phase = P.MEMORY_FIRST;
  g.flipCenter(1);
  g.flipCenter(3);
  g.resolveMemory();
  eq(g.remainingCenterCount(), 2);
  eq(g.players[0].capturedPairs.length, 1);
  g.phase = P.TURN_END;
  g.nextTurn();
  g.beginTurn();
  eq(g.phase, P.MEMORY_FIRST);
  g.flipCenter(0);
  eq(g.flipCenter(2).pair, true);
  g.resolveMemory();
  eq(g.players[1].capturedPairs.length, 1);
  eq(g.remainingCenterCount(), 0);
});
test('3人初心者: 中央が1枚だけ残ると攻撃フェーズへ', function () {
  const g = startedN(3, 'beginner');
  eq(g.center.length, 9);
  g.center.forEach(function (c, i) { if (i > 0) c.card = null; });
  g.phase = P.TURN_END;
  g.nextTurn();
  eq(g.beginTurn().memorySkipped, true);
  eq(g.phase, P.ATTACK_TARGET);
});
test('脱落者のマークのカードも中央に残り、ペアに使える', function () {
  const g = startedN(3);
  revealAll(g, 1, 0);
  g.players[1].hand[0].revealed = false;
  // 2P(heart) を脱落させる
  toAttack(g);
  const r = attack(g, 1, 0, 1);
  eq(r.eliminated, [1]);
  eq(g.players[1].eliminated, true);
  const heartsLeft = g.center.filter(function (c) { return c.card && c.card.suit === 'heart'; }).length;
  ok(heartsLeft > 0, '♥カードが中央に残る');
  setCenter(g, [['heart', 7], ['spade', 7], ['club', 8]]);
  g.proceedAfterAttack();
  g.nextTurn();
  g.beginTurn();
  g.flipCenter(0);
  eq(g.flipCenter(1).pair, true, '脱落者の♥7とペア');
});

/* ---- 19-3 攻撃対象 ---- */
test('生存している任意の相手を攻撃できる・確定前は相手を変更できる', function () {
  const g = startedN(4);
  toAttack(g);
  [1, 2, 3].forEach(function (pi) { ok(g.canTarget(pi, 0), 'target ' + pi); });
  eq(g.selectTarget(2, 1).ok, true);
  eq(g.selectTarget(3, 0).ok, true, '相手変更');
  eq(g.turn.turnTargetPlayerId, null, '確定前は未固定');
  eq(g.cancelAttack().ok, true);
  eq(g.selectTarget(1, 3).ok, true);
});
test('最初の攻撃確定で相手が固定され、連続攻撃で別の相手は不可', function () {
  const g = startedN(4);
  toAttack(g);
  attack(g, 2, 0, 1); // 3Pに命中
  eq(g.turn.turnTargetPlayerId, 2);
  g.proceedAfterAttack();
  g.continueAttack();
  eq(g.canTarget(1, 0), false, '2P不可');
  eq(g.canTarget(3, 0), false, '4P不可');
  eq(g.selectTarget(3, 0).ok, false);
  eq(g.canTarget(2, 1), true, '3Pは可');
  eq(g.getPublicView(0).targetLocked, true);
  g.selectTarget(2, 1);
  g.selectNumber(2);
  eq(g.confirmAttack().hit, true);
  g.proceedAfterAttack();
  g.endTurn();
  g.nextTurn();
  eq(g.turn.turnTargetPlayerId, null, 'ターン終了で解除');
  g.beginTurn();
  toAttack(g);
  ok(g.canTarget(0, 0) && g.canTarget(2, 2) && g.canTarget(3, 0), '新しいターンは自由');
});
test('ミスした最初の攻撃でも相手は固定（ガードなしはペナルティへ）', function () {
  const g = startedN(4);
  toAttack(g);
  const r = attack(g, 3, 0, 6);
  eq(r.hit, false);
  eq(g.turn.turnTargetPlayerId, 3);
});
test('自分・脱落者・表向きのカードは攻撃できない', function () {
  const g = startedN(4);
  toAttack(g);
  eq(g.canTarget(0, 0), false, '自分');
  g.players[1].eliminated = true;
  revealAll(g, 1);
  eq(g.canTarget(1, 0), false, '脱落者');
  g.players[2].hand[0].revealed = true;
  eq(g.canTarget(2, 0), false, '表向き');
});
test('操作者の検証: 現在のプレイヤー以外の操作は拒否', function () {
  const g = startedN(3);
  const slot = g.center.findIndex(function (c) { return c.card; });
  eq(g.flipCenter(slot, 2).ok, false, '3Pの操作は不可');
  eq(g.flipCenter(slot, 0).ok, true, '1Pの操作は可');
  skipMemoryFrom(g);
  eq(g.selectTarget(1, 0, 1).ok, false, '2Pが自分を狙う操作');
  eq(g.selectTarget(1, 0, 0).ok, true);
  eq(g.selectNumber(1, 2).ok, false);
  eq(g.selectNumber(1, 0).ok, true);
  eq(g.confirmAttack(1).ok, false);
  eq(g.confirmAttack(0).ok, true);
});
function skipMemoryFrom(g) {
  // 1枚目をめくり済みの状態から2枚目をめくって攻撃フェーズへ
  const i = g.center.findIndex(function (c, k) { return c.card && !c.faceUp && k !== g.turn.firstSlot; });
  g.flipCenter(i);
  g.resolveMemory();
}

/* ---- 19-4 ガード ---- */
test('4人戦のガード: 最初の攻撃ミスはノーダメージでターン終了・持ち越しなし', function () {
  const g = startedN(4);
  setCenter(g, [['heart', 5], ['club', 5], ['spade', 6]]);
  g.phase = P.MEMORY_FIRST;
  g.flipCenter(0);
  g.flipCenter(1);
  g.resolveMemory();
  eq(g.players[0].guardActive, true);
  const r = attack(g, 2, 0, 6);
  eq(r.guardUsed, true);
  g.proceedAfterAttack();
  eq(g.phase, P.TURN_END);
  eq(g.players[0].hand.every(function (h) { return !h.revealed; }), true);
  g.nextTurn();
  eq(g.currentPlayerIndex, 1);
  eq(g.players.every(function (p) { return !p.guardActive; }), true, '持ち越しなし');
});
test('4人戦のガード: 最初の攻撃成功で消滅し、連続攻撃のミスはペナルティ', function () {
  const g = startedN(4);
  setCenter(g, [['heart', 5], ['club', 5], ['spade', 6]]);
  g.phase = P.MEMORY_FIRST;
  g.flipCenter(0);
  g.flipCenter(1);
  g.resolveMemory();
  attack(g, 1, 0, 1);
  eq(g.players[0].guardActive, false);
  g.proceedAfterAttack();
  g.continueAttack();
  eq(attack(g, 1, 1, 6).guardUsed, false);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
});

/* ---- 19-5 脱落処理 ---- */
test('攻撃による脱落: 撃破数・脱落記録・ターン終了（連続攻撃不可）・手札は公開のまま', function () {
  const g = startedN(4);
  revealAll(g, 2, 3);
  toAttack(g);
  const r = attack(g, 2, 3, 4);
  eq(r.hit, true);
  eq(r.eliminated, [2]);
  eq(r.turnEnds, true);
  eq(r.gameOver, false);
  eq(g.players[2].eliminated, true);
  eq(g.players[2].eliminatedTurn, 1);
  eq(g.players[0].stats.knockouts, 1);
  eq(g.eliminationOrder, [{ playerId: 2, turn: 1, cause: 'attack', by: 0 }]);
  ok(g.publicLog.some(function (e) { return e.type === 'eliminated' && e.player === 2 && e.by === 0; }), 'log');
  g.proceedAfterAttack();
  eq(g.phase, P.TURN_END, 'コンボ選択ではなくターン終了');
  eq(g.continueAttack().ok, false);
  eq(g.players[2].hand.every(function (h) { return h.revealed; }), true);
  g.nextTurn();
  eq(turnSeq(g, 3), [1, 3, 0, 1], '脱落者(3P)をスキップ');
});
test('ペナルティによる自己脱落: 撃破数に加算されない・次の生存者へ', function () {
  const g = startedN(4, 'basic', null, 3); // 4P先攻
  revealAll(g, 3, 0);
  toAttack(g);
  attack(g, 0, 0, 6); // ミス
  g.proceedAfterAttack();
  g.selectPenaltyCard(0);
  const r = g.confirmPenalty();
  eq(r.eliminated, [3]);
  eq(r.gameOver, false);
  eq(g.players.reduce(function (a, p) { return a + p.stats.knockouts; }, 0), 0, '撃破0');
  eq(g.eliminationOrder[0].cause, 'penalty');
  g.proceedAfterPenalty();
  g.nextTurn();
  eq(g.currentPlayerIndex, 0, '4P→1P');
  eq(g.alivePlayers().length, 3);
});
test('生存者2人以上なら続行・1人になると即決着（ターン切り替えなし）', function () {
  const g = startedN(3);
  revealAll(g, 1, 0);
  revealAll(g, 2, 0);
  toAttack(g);
  const r1 = attack(g, 1, 0, 1);
  eq(r1.gameOver, false);
  eq(g.alivePlayers().length, 2);
  g.proceedAfterAttack();
  g.nextTurn(); // 3P
  eq(g.currentPlayerIndex, 2);
  g.beginTurn();
  toAttack(g);
  eq(g.canTarget(1, 0), false, '脱落した2Pは不可');
  attack(g, 0, 0, 6); // 3Pミス
  g.proceedAfterAttack();
  g.selectPenaltyCard(0);
  const r2 = g.confirmPenalty();
  eq(r2.gameOver, true);
  eq(g.phase, P.GAME_OVER);
  eq(g.winnerId, 0);
  eq(g.nextTurn().ok, false);
});

/* ---- 19-7 順位・リザルト ---- */
test('4人戦の順位: 脱落順（最初が4位）・撃破数・生存ターン数・PERFECT', function () {
  const g = startedN(4);
  // T1 1P: 3Pを脱落させる
  revealAll(g, 2, 0);
  toAttack(g);
  attack(g, 2, 0, 1);
  g.proceedAfterAttack();
  g.nextTurn(); // 2P
  g.beginTurn();
  // T2 2P: ミス→ペナルティ（まだ脱落しない）
  toAttack(g);
  attack(g, 3, 0, 6);
  g.proceedAfterAttack();
  g.selectPenaltyCard(0);
  g.confirmPenalty();
  g.proceedAfterPenalty();
  g.nextTurn(); // 3Pは脱落済み → 4P
  eq(g.currentPlayerIndex, 3);
  g.beginTurn();
  // T3 4P: 2Pの残り3枚を全部当てる→脱落
  toAttack(g);
  [1, 2, 3].forEach(function (ci, k) {
    const r = attack(g, 1, ci, ci + 1);
    if (k < 2) { g.proceedAfterAttack(); g.continueAttack(); } else eq(r.eliminated, [1]);
  });
  g.proceedAfterAttack();
  g.nextTurn(); // 1P
  eq(g.currentPlayerIndex, 0);
  g.beginTurn();
  // T4 1P: 4Pを4枚連続で当てて勝利
  toAttack(g);
  let r;
  [0, 1, 2, 3].forEach(function (ci, k) {
    r = attack(g, 3, ci, ci + 1);
    if (k < 3) { g.proceedAfterAttack(); g.continueAttack(); }
  });
  eq(r.gameOver, true);
  eq(r.combo, 4);
  const res = g.result;
  eq(res.winnerId, 0);
  eq(res.perfect, true);
  eq(res.players.map(function (p) { return p.rank; }), [1, 3, 4, 2]);
  eq(res.players.map(function (p) { return p.stats.knockouts; }), [2, 0, 0, 1]);
  eq(res.players.map(function (p) { return p.stats.turnsPlayed; }), [2, 1, 0, 1]);
  eq(res.players.map(function (p) { return p.remaining; }), [4, 0, 0, 0]);
  eq(res.eliminationOrder.map(function (e) { return e.playerId; }), [2, 1, 3]);
  eq(res.turns, 4);
  // スナップショットは手札公開で変化しない
  g.players[0].hand.forEach(function (h) { h.revealed = true; });
  eq(res.players[0].remaining, 4);
  eq(res.perfect, true);
});
test('3人戦の順位（最初の脱落者3位）と生存ターン数（脱落まで）', function () {
  const g = startedN(3);
  revealAll(g, 2, 0);
  toAttack(g);
  attack(g, 2, 0, 1); // 1Pが3Pを撃破（3Pはまだターンなし）
  g.proceedAfterAttack();
  g.nextTurn(); // 3P脱落済み → 2P
  eq(g.currentPlayerIndex, 1);
  g.beginTurn();
  revealAll(g, 0, 0);
  toAttack(g);
  attack(g, 0, 0, 1); // 2Pが1Pを撃破 → 2P勝利
  eq(g.phase, P.GAME_OVER);
  eq(g.result.players.map(function (p) { return p.rank; }), [2, 1, 3]);
  eq(g.result.players.map(function (p) { return p.stats.turnsPlayed; }), [1, 1, 0]);
  eq(g.result.perfect, true);
});
test('再戦: 新しいGameは脱落・順位・固定・統計を持たない', function () {
  const g = startedN(4);
  revealAll(g, 2, 0);
  toAttack(g);
  attack(g, 2, 0, 1);
  const g2 = gameN(4);
  eq(g2.eliminationOrder.length, 0);
  eq(g2.players.every(function (p) { return !p.eliminated && p.eliminatedTurn === null && p.stats.knockouts === 0 && p.hand.length === 0; }), true);
  eq(g2.turn.turnTargetPlayerId, null);
  eq(g2.result, null);
});

/* ---- 19-8 公開情報 ---- */
test('公開ビュー（4人）: 非公開の数字なし・生存者/脱落/固定/勝者を含む', function () {
  const g = startedN(4);
  revealAll(g, 2, 0);
  toAttack(g);
  attack(g, 2, 0, 1);
  const v = g.getPublicView(1);
  eq(v.alivePlayerIds, [0, 1, 3]);
  eq(v.eliminationOrder[0].playerId, 2);
  eq(v.turnTargetPlayerId, 2);
  eq(v.turnOrder, [0, 1, 2, 3]);
  eq(v.winnerId, null);
  v.players.forEach(function (p) {
    p.hand.forEach(function (h) { ok(h.revealed ? typeof h.value === 'number' : h.value === undefined, 'hidden value leak'); });
  });
  v.center.forEach(function (c) { ok(c.faceUp || c.card === null); });
  const types = g.publicLog.map(function (e) { return e.type; });
  ok(types.indexOf('attack') >= 0 && types.indexOf('eliminated') >= 0, 'attack/eliminated logged');
});

/* ---- 19-9 ランダム通しプレイ（全6設定 × 150局、乱数固定） ---- */
function randomPlay(n, diff, seed) {
  const rng = seededRng(seed);
  const g = new S4.Game({ playerCount: n, difficulty: diff, firstPlayer: 'random', rng: rng });
  for (let i = 0; i < n; i++) g.setHand(i, S4.Cards.randomHand(g.rule, rng));
  g.startBattle();
  const MAX_TURNS = 400;
  let steps = 0;
  while (g.phase !== P.GAME_OVER) {
    if (++steps > 20000 || g.turnCount > MAX_TURNS) throw new Error('no termination seed=' + seed);
    const cur = g.currentPlayerIndex;
    if (g.players[cur].eliminated && g.phase !== P.PENALTY_RESULT && g.phase !== P.TURN_END) throw new Error('eliminated player has turn seed=' + seed);
    switch (g.phase) {
      case P.TURN_START: g.beginTurn(); break;
      case P.MEMORY_FIRST:
      case P.MEMORY_SECOND: {
        const c = g.center.map(function (s, i) { return i; }).filter(function (i) { return g.canFlipCenter(i); });
        g.flipCenter(c[Math.floor(rng() * c.length)]);
        break;
      }
      case P.MEMORY_RESULT: g.resolveMemory(); break;
      case P.ATTACK_TARGET: {
        const opts = [];
        g.players.forEach(function (p, pi) { p.hand.forEach(function (h, ci) { if (g.canTarget(pi, ci)) opts.push([pi, ci]); }); });
        ok(opts.length > 0, 'has target seed=' + seed);
        const lock = g.turn.turnTargetPlayerId;
        if (lock != null) opts.forEach(function (o) { ok(o[0] === lock, 'lock respected'); });
        const o = opts[Math.floor(rng() * opts.length)];
        g.selectTarget(o[0], o[1]);
        break;
      }
      case P.ATTACK_NUMBER: {
        const t = g.turn.target;
        const truth = g.players[t.playerIndex].hand[t.cardIndex].value;
        g.selectNumber(rng() < 0.4 ? truth : g.rule.numbers[Math.floor(rng() * g.rule.maxNumber)]);
        const r = g.confirmAttack();
        ok(r.ok, 'attack ok');
        break;
      }
      case P.ATTACK_RESULT: g.proceedAfterAttack(); break;
      case P.COMBO_CHOICE: if (rng() < 0.6) g.continueAttack(); else g.endTurn(); break;
      case P.PENALTY_SELECT: {
        const c = [0, 1, 2, 3].filter(function (i) { return g.canSelectPenaltyCard(i); });
        g.selectPenaltyCard(c[Math.floor(rng() * c.length)]);
        g.confirmPenalty();
        break;
      }
      case P.PENALTY_RESULT: g.proceedAfterPenalty(); break;
      case P.TURN_END: {
        g.nextTurn();
        ok(!g.players[g.currentPlayerIndex].eliminated || g.phase === P.GAME_OVER, 'no turn for eliminated');
        break;
      }
      default: throw new Error('unexpected phase ' + g.phase);
    }
    g.players.forEach(function (p) {
      ok(p.eliminated === (S4.Player.faceDownCount(p) === 0) || g.phase === P.GAME_OVER, 'eliminated flag consistent');
      if (p.guardActive) ok(p.id === g.currentPlayerIndex, 'guard only current');
    });
    ok(g.center.filter(function (s) { return s.faceUp; }).length <= 2, '<=2 face up');
  }
  const res = g.result;
  ok(res.winnerId != null, 'winner');
  eq(res.players.filter(function (p) { return p.remaining > 0; }).length, 1, 'only winner has cards');
  eq(res.players.map(function (p) { return p.rank; }).sort().join(), Array.from({ length: n }, function (_, i) { return i + 1; }).join(), 'ranks 1..n');
  eq(res.eliminationOrder.length, n - 1);
  const ko = res.players.reduce(function (a, p) { return a + p.stats.knockouts; }, 0);
  eq(ko, res.eliminationOrder.filter(function (e) { return e.cause === 'attack'; }).length, 'knockouts match');
  return g;
}
[[2, 'beginner'], [2, 'basic'], [3, 'beginner'], [3, 'basic'], [4, 'beginner'], [4, 'basic']].forEach(function (c) {
  test('ランダム通しプレイ ' + c[0] + '人・' + c[1] + ' × 150局（seed固定）', function () {
    for (let i = 0; i < 150; i++) randomPlay(c[0], c[1], 1000 * c[0] + i + (c[1] === 'basic' ? 500 : 0));
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
