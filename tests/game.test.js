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
  eq(g.result.players[0].stats, { attacks: 1, hits: 0, maxCombo: 0, pairs: 0, guardSuccesses: 0 });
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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
