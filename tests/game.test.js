/* SECRET 4 - ゲームエンジンの自動テスト（Node.js） Ver.2.0.0
 * 実行: node tests/game.test.js
 *
 * Ver.2.0.0 でルールが変わった項目（場札のマーク別の列・神経衰弱の選択制限・攻撃相手の固定の廃止・
 * 脱落させても連続攻撃・4人タッグ戦）は新しい仕様で確認し、変わっていない仕様（手札の検証・ガード・
 * ペナルティ・勝敗・公開情報・統計など）は引き続き同じ条件で確認する。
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

const DEFAULT_HANDS = {
  2: [[2, 4, 7, 9], [1, 3, 5, 8]],
  3: [[1, 3, 5, 7], [2, 4, 6, 8], [1, 2, 8, 9]],
  4: [[1, 3, 5, 7], [2, 4, 6, 8], [1, 2, 8, 9], [3, 4, 5, 6]]
};

function newGame(opts) {
  return new S4.Game(Object.assign({ playerCount: 2, difficulty: 'basic', firstPlayer: 0, rng: seededRng(42) }, opts || {}));
}

/** 手札確定～ターン開始まで進める */
function startedN(n, opts, hands) {
  const g = newGame(Object.assign({ playerCount: n }, opts || {}));
  const hs = hands || DEFAULT_HANDS[n];
  for (let i = 0; i < n; i++) eq(g.setHand(i, hs[i]).ok, true, 'setHand ' + i);
  eq(g.startBattle().ok, true, 'startBattle');
  g.beginTurn();
  return g;
}
/** 連続攻撃の一般的な動きを見るテスト用：3人対戦の「先攻は最初のターンだけ連続攻撃なし」（2.4.1）を外す */
function startedN3Combo() {
  const g = startedN(3);
  g.rule = Object.assign({}, g.rule, { firstTurnNoCombo: false });
  return g;
}
function started(opts, h0, h1) {
  return startedN(2, opts, [h0 || [2, 4, 7, 9], h1 || [1, 3, 5, 8]]);
}

function slotsOf(g, owner) {
  return g.center.filter(function (s) { return s.ownerId === owner; });
}
function slotOf(g, owner, value) {
  return g.center.find(function (s) { return s.ownerId === owner && s.card && s.card.value === value; });
}

/** 合法な2枚の組（pair=true ならペア、false なら非ペア）を探す */
function findLegal(g, pair) {
  for (let i = 0; i < g.center.length; i++) {
    for (let j = 0; j < g.center.length; j++) {
      const a = g.center[i];
      const b = g.center[j];
      if (i === j || !a.card || !b.card || a.matched || b.matched || g.slotGroup(a) === g.slotGroup(b)) continue;
      if ((a.card.value === b.card.value) === pair) return [i, j];
    }
  }
  return null;
}

/** めくるフェーズを（できれば非ペアで）終える */
function skipMemory(g) {
  if (g.phase !== P.MEMORY_FIRST) return;
  if (g.turn.memorySingle) { eq(g.flipCenter(g.getLegalMemorySlots()[0]).single, true); g.resolveMemory(); return; }
  const s = findLegal(g, false) || findLegal(g, true);
  eq(g.flipCenter(s[0]).ok, true, 'flip1');
  eq(g.flipCenter(s[1]).ok, true, 'flip2');
  g.resolveMemory();
}
function toAttack(g) {
  if (g.phase === P.TURN_START) g.beginTurn();
  skipMemory(g);
}

function attack(g, pi, ci, n) {
  eq(g.selectTarget(pi, ci).ok, true, 'selectTarget');
  eq(g.selectNumber(n).ok, true, 'selectNumber');
  return g.confirmAttack();
}
/** 正解で攻撃し、決着していなければ連続攻撃を選ぶ */
function hitAndContinue(g, pi, ci) {
  const r = attack(g, pi, ci, g.players[pi].hand[ci].value);
  eq(r.hit, true, 'hit');
  if (g.phase !== P.GAME_OVER) {
    g.proceedAfterAttack();
    eq(g.phase, P.COMBO_CHOICE, 'combo choice');
    g.continueAttack();
  }
  return r;
}
function revealAll(g, pi, except) {
  g.players[pi].hand.forEach(function (h, i) { if (i !== except) h.revealed = true; });
}
/** ターンを強制的に終えて次へ（ターン順の確認用） */
function forceNext(g) {
  g.phase = P.TURN_END;
  g.nextTurn();
}
/** 列の場札をすべてペア済み（表向きのまま残る）にする（スキップ条件の確認用。位置は残す） */
function clearRow(g, owner, keep) {
  let k = keep || 0;
  slotsOf(g, owner).forEach(function (s) {
    if (k > 0 && !s.matched) { k--; return; }
    s.matched = true;
    s.faceUp = true;
  });
}

console.log('SECRET 4 engine tests (Ver.2.0.0)');

/* ======================= ルール設定 ======================= */

test('人数・難易度別ルール（使用数字・場札・形式・マーク・最大コンボ）', function () {
  const expect = [
    [2, 'beginner', 8, 4, 8, 'duel', 'spade,heart', 'differentRow', 4],
    [2, 'basic', 10, 6, 12, 'duel', 'spade,heart', 'differentRow', 4],
    [3, 'beginner', 8, 4, 12, 'free', 'spade,heart,diamond', 'differentRow', 8],
    [3, 'basic', 9, 5, 15, 'free', 'spade,heart,diamond', 'differentRow', 8],
    [4, 'beginner', 8, 4, 16, 'tag', 'spade,heart,club,diamond', 'differentTeam', 8],
    [4, 'basic', 9, 5, 20, 'tag', 'spade,heart,club,diamond', 'differentTeam', 8]
  ];
  expect.forEach(function (e) {
    const r = S4.getRule(e[0], e[1]);
    const label = e[0] + '人' + e[1];
    eq(r.maxNumber, e[2], label + ' max');
    eq(r.numbers.length, e[2], label + ' numbers');
    eq(r.handSize, 4, label + ' hand');
    eq(r.fieldCardsPerPlayer, e[3], label + ' per');
    eq(r.fieldCardCount, e[4], label + ' total');
    eq(r.centerCount, e[4], label + ' centerCount alias');
    eq(r.playerCount * r.maxNumber, r.fieldCardCount + r.playerCount * 4, label + ' total cards');
    eq(r.battleType, e[5], label + ' type');
    eq(r.suits.join(), e[6], label + ' suits');
    eq(r.memoryRule, e[7], label + ' memoryRule');
    eq(r.maxCombo, e[8], label + ' maxCombo');
  });
});
test('初心者ルールはすべての人数で1～8', function () {
  [2, 3, 4].forEach(function (n) { eq(S4.getRule(n, 'beginner').maxNumber, 8); });
});
test('3人対戦は♠♥♦（♣を使わない）・4人は♠♥♣♦・色はマーク別のまま', function () {
  const g3 = newGame({ playerCount: 3 });
  eq(g3.players.map(function (p) { return p.suit; }), ['spade', 'heart', 'diamond']);
  eq(g3.players[2].color, 'gold');
  const g4 = newGame({ playerCount: 4 });
  eq(g4.players.map(function (p) { return p.suit; }), ['spade', 'heart', 'club', 'diamond']);
  eq(g4.players.map(function (p) { return p.color; }), ['blue', 'red', 'green', 'gold']);
});
test('タッグ戦のチーム構成と座席（BLACK=1P♠下・3P♣上／RED=2P♥左・4P♦右）', function () {
  const g = newGame({ playerCount: 4 });
  eq(g.isTeamBattle(), true);
  eq(g.players.map(function (p) { return p.teamId; }), ['black', 'red', 'black', 'red']);
  eq(g.players.map(function (p) { return p.seat + p.rotation; }), ['bottom0', 'left90', 'top180', 'right270']);
  eq(g.isTeammate(0, 2), true);
  eq(g.isTeammate(1, 3), true);
  eq(g.isEnemy(0, 1), true);
  eq(g.isEnemy(0, 2), false);
  eq(g.getTeamMembers('black').map(function (p) { return p.id; }), [0, 2]);
  eq(newGame({ playerCount: 3 }).isTeamBattle(), false);
  eq(newGame({ playerCount: 3 }).players.every(function (p) { return p.teamId === null; }), true);
});
test('座席と回転角度（2人・3人）', function () {
  eq(newGame({ playerCount: 2 }).players.map(function (p) { return p.seat + p.rotation; }), ['bottom0', 'top180']);
  eq(newGame({ playerCount: 3 }).players.map(function (p) { return p.seat + p.rotation; }), ['bottom0', 'top180', 'left90']);
});

/* ======================= 手札 ======================= */

test('4枚未満/5枚/重複/範囲外の手札は確定できない', function () {
  const g = newGame();
  eq(g.setHand(0, [1, 2, 3]).ok, false);
  eq(g.setHand(0, [1, 2, 3, 4, 5]).ok, false);
  eq(g.setHand(0, [1, 1, 2, 3]).ok, false);
  eq(g.setHand(0, [0, 2, 3, 4]).ok, false);
  eq(g.setHand(0, [2, 3, 4, 11]).ok, false);
  const b = newGame({ difficulty: 'beginner' });
  eq(b.setHand(0, [2, 3, 4, 9]).ok, false, '初心者は1～8');
  eq(b.setHand(0, [2, 3, 4, 8]).ok, true);
});
test('手札は昇順で保存され、確定後は変更不可', function () {
  const g = newGame();
  g.setHand(0, [9, 2, 7, 4]);
  eq(g.players[0].hand.map(function (h) { return h.value; }), [2, 4, 7, 9]);
  eq(g.setHand(0, [1, 2, 3, 4]).ok, false);
});
test('ランダム手札は異なる4枚・昇順（全6設定×300回）', function () {
  const rng = seededRng(7);
  [2, 3, 4].forEach(function (n) {
    ['beginner', 'basic'].forEach(function (d) {
      const rule = S4.getRule(n, d);
      for (let i = 0; i < 300; i++) {
        const h = S4.Cards.randomHand(rule, rng);
        ok(S4.Cards.validateHand(h, rule), 'valid');
        for (let k = 1; k < 4; k++) ok(h[k] > h[k - 1], 'asc');
      }
    });
  });
});
test('全員の手札が揃うまで開始できない（2人・4人）', function () {
  const g = newGame();
  g.setHand(0, [1, 2, 3, 4]);
  eq(g.startBattle().ok, false);
  const g4 = newGame({ playerCount: 4 });
  g4.setHand(0, [1, 2, 3, 4]); g4.setHand(1, [1, 2, 3, 4]); g4.setHand(2, [1, 2, 3, 4]);
  eq(g4.startBattle().ok, false);
  eq(g4.setHand(3, [1, 2, 3, 10]).ok, false, '4人基本は1～9');
  g4.setHand(3, [5, 6, 7, 9]);
  eq(g4.startBattle().ok, true);
});

/* ======================= 場札の生成 ======================= */

[[2, 'beginner'], [2, 'basic'], [3, 'beginner'], [3, 'basic'], [4, 'beginner'], [4, 'basic']].forEach(function (c) {
  test(c[0] + '人・' + c[1] + '：場札はマーク別の列・重複/欠落なし・所属が一致', function () {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const g = new S4.Game({ playerCount: c[0], difficulty: c[1], firstPlayer: 0, rng: rng });
      for (let i = 0; i < c[0]; i++) g.setHand(i, S4.Cards.randomHand(g.rule, rng));
      g.startBattle();
      eq(g.center.length, g.rule.fieldCardCount, 'total');
      const ids = {};
      g.center.forEach(function (s, i) {
        eq(s.index, i, 'index');
        ok(!ids[s.slotId], 'slotId unique');
        ids[s.slotId] = true;
        const owner = g.players[s.ownerId];
        eq(s.suit, owner.suit, 'slot suit');
        eq(s.card.suit, owner.suit, 'card suit');
        eq(s.teamId, owner.teamId, 'team');
        eq(s.faceUp, false);
      });
      g.players.forEach(function (p) {
        const row = slotsOf(g, p.id);
        eq(row.length, g.rule.fieldCardsPerPlayer, 'row length');
        eq(row.map(function (s) { return s.column; }), row.map(function (_, i) { return i; }), 'columns');
        const all = p.hand.map(function (h) { return h.value; }).concat(row.map(function (s) { return s.card.value; })).sort(function (a, b) { return a - b; });
        eq(all, g.rule.numbers, 'hand + row = 1..max');
      });
      // 列はプレイヤー番号順に連続して並ぶ（異なるプレイヤーの列を混ぜない）
      for (let i = 1; i < g.center.length; i++) ok(g.center[i].ownerId >= g.center[i - 1].ownerId, 'rows contiguous');
    }
  });
});
test('3人対戦の場札に♣が使われない', function () {
  const g = startedN(3);
  ok(g.center.every(function (s) { return s.card.suit !== 'club'; }));
  eq(Object.keys(g.center.reduce(function (m, s) { m[s.suit] = 1; return m; }, {})).sort(), ['diamond', 'heart', 'spade']);
});
test('それぞれの列は独立してシャッフルされる（列ごとに並びが変わる）', function () {
  const seenRow0 = {};
  const seenRow1 = {};
  let sameOrder = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const g = started({ rng: seededRng(seed) }, [1, 2, 3, 4], [1, 2, 3, 4]); // 同じ手札 → 同じ数字の集合
    const r0 = slotsOf(g, 0).map(function (s) { return s.card.value; }).join();
    const r1 = slotsOf(g, 1).map(function (s) { return s.card.value; }).join();
    seenRow0[r0] = 1;
    seenRow1[r1] = 1;
    if (r0 === r1) sameOrder++;
  }
  ok(Object.keys(seenRow0).length > 20 && Object.keys(seenRow1).length > 20, 'shuffled');
  ok(sameOrder < 5, 'rows independent');
});
test('ペアの2枚は取り除かず、表向きのまま同じ位置に残る（Ver.2.0.2）', function () {
  const g = started();
  const before = g.center.map(function (s) { return s.slotId + ':' + s.card.id; });
  const pr = findLegal(g, true);
  g.flipCenter(pr[0]); g.flipCenter(pr[1]);
  eq(g.resolveMemory().pair, true);
  g.center.forEach(function (s, i) {
    eq(s.slotId + ':' + s.card.id, before[i], 'card & slot kept');
    if (i === pr[0] || i === pr[1]) {
      eq(s.matched, true, 'matched');
      eq(s.faceUp, true, 'stays face-up');
    } else {
      eq(!!s.matched, false);
      eq(s.faceUp, false);
    }
  });
  eq(g.center.length, g.rule.fieldCardCount);
  eq(g.remainingCenterCount(), g.rule.fieldCardCount - 2);
  // 次のターン：ペア済みの場札はめくれない・公開情報では数字が見える
  g.phase = P.TURN_END; g.nextTurn(); g.beginTurn();
  eq(g.canFlipCenter(pr[0]), false, 'matched not flippable');
  eq(g.getLegalMemorySlots().indexOf(pr[1]), -1);
  const v = g.getPublicView(1);
  eq(v.center[pr[0]].matched, true);
  eq(v.center[pr[0]].present, false);
  eq(v.center[pr[0]].card.value, g.center[pr[0]].card.value, 'matched card visible');
});
test('ペア不成立の2枚は裏向きに戻る', function () {
  const g = started();
  const pr = findLegal(g, false);
  g.flipCenter(pr[0]); g.flipCenter(pr[1]);
  eq(g.resolveMemory().pair, false);
  eq(g.center[pr[0]].faceUp, false);
  eq(g.center[pr[1]].faceUp, false);
  eq(!!g.center[pr[0]].matched, false);
});

/* ======================= 神経衰弱：2人 ======================= */

test('2人：自分の列と相手の列から1枚ずつ（順番は自由）・同じ列は不可', function () {
  let g = started();
  const own = slotsOf(g, 0);
  const opp = slotsOf(g, 1);
  eq(g.canFlipCenter(own[0].index), true);
  eq(g.canFlipCenter(opp[0].index), true);
  g.flipCenter(own[0].index);
  eq(g.canFlipCenter(own[1].index), false, '同じ列の2枚目は不可');
  eq(g.flipCenter(own[1].index).ok, false);
  eq(g.canFlipCenter(own[0].index), false, '同じカードは不可');
  eq(g.flipCenter(opp[2].index).ok, true, '相手の列は可');
  // 相手の列を先にめくる
  g = started();
  g.flipCenter(slotsOf(g, 1)[3].index);
  eq(g.canFlipCenter(slotsOf(g, 1)[0].index), false);
  eq(g.flipCenter(slotsOf(g, 0)[5].index).ok, true);
});
test('1ターンに2枚だけ（3枚目は不可）', function () {
  const g = started();
  const s = findLegal(g, false);
  g.flipCenter(s[0]); g.flipCenter(s[1]);
  eq(g.phase, P.MEMORY_RESULT);
  g.center.forEach(function (x) { eq(g.canFlipCenter(x.index), false); });
  g.resolveMemory();
  g.center.forEach(function (x) { eq(g.canFlipCenter(x.index), false, 'attack phase'); });
});
test('ペア不成立: 元の位置で裏向きに戻り、ガードなし', function () {
  const g = started();
  const s = findLegal(g, false);
  g.flipCenter(s[0]);
  const r = g.flipCenter(s[1]);
  eq(r.pair, false);
  eq(g.phase, P.MEMORY_RESULT);
  const res = g.resolveMemory();
  eq(res.pair, false);
  eq(g.center[s[0]].faceUp, false);
  ok(g.center[s[0]].card && g.center[s[1]].card, 'still there');
  eq(g.players[0].guardActive, false);
  eq(g.phase, P.ATTACK_TARGET);
});
test('ペア成立: 獲得・空欄化・ガード付与（ペアは公開情報）', function () {
  const g = started();
  const pr = findLegal(g, true);
  const v = g.center[pr[0]].card.value;
  g.flipCenter(pr[0]);
  eq(g.flipCenter(pr[1]).pair, true);
  g.resolveMemory();
  eq(g.players[0].capturedPairs.length, 1);
  eq(g.players[0].capturedPairs[0].map(function (c) { return c.value; }), [v, v]);
  eq(g.players[0].guardActive, true);
  eq(g.players[0].stats.pairs, 1);
  eq(g.players[1].guardActive, false);
  eq(g.getPublicView(1).players[0].capturedPairs[0][0].value, v);
});
test('空きスロットは選べない', function () {
  const g = started();
  const pr = findLegal(g, true);
  g.flipCenter(pr[0]); g.flipCenter(pr[1]); g.resolveMemory();
  attack(g, 1, 0, 2); g.proceedAfterAttack(); // ガードで終了
  g.nextTurn(); g.beginTurn();
  eq(g.canFlipCenter(pr[0]), false);
  eq(g.canFlipCenter(pr[1]), false);
});
test('2人：片方の列だけに場札が残っていれば、その列から1枚だけめくる（Ver.2.2.0）', function () {
  let g = started();
  g.phase = P.TURN_START;
  clearRow(g, 1);
  eq(g.remainingCenterCount(), 6);
  const r = g.beginTurn();
  eq([r.memorySkipped, r.memorySingle, g.phase], [false, true, P.MEMORY_FIRST]);
  const row = slotsOf(g, 0).filter(function (s) { return !s.matched; }).map(function (s) { return s.index; });
  eq(g.getLegalMemorySlots(), row, '残っている列の6枚すべて');
  eq(slotsOf(g, 1).some(function (s) { return g.canFlipCenter(s.index); }), false, 'ペア済みの列は不可');
  eq(g.getPublicView(0).memorySingle, true);
  const pairs = g.currentPlayer.stats.pairs;
  const f = g.flipCenter(row[2]);
  eq([f.ok, f.single, f.pair, f.cards.length, g.phase], [true, true, false, 1, P.MEMORY_RESULT]);
  eq(g.center[row[2]].faceUp, true);
  eq(g.publicLog[g.publicLog.length - 1].type, 'center_flip', '公開情報として記録');
  eq(g.flipCenter(row[0]).ok, false, '2枚目はめくれない');
  eq(g.selectTarget(1, 0).ok, false, '結果の確定前は攻撃できない');
  eq(g.resolveMemory().slots, [row[2]]);
  eq([g.phase, g.center[row[2]].faceUp, !!g.center[row[2]].matched], [P.ATTACK_TARGET, false, false], '裏向きに戻して攻撃へ');
  eq([g.currentPlayer.stats.pairs, g.currentPlayer.guardActive], [pairs, false], 'ペア・ガードはつかない');
  eq(g.resolveMemory().ok, false);
  // 最後の1枚でもめくる
  g = started();
  g.phase = P.TURN_START;
  clearRow(g, 0); clearRow(g, 1, 1);
  eq(g.beginTurn().memorySingle, true);
  eq(g.getLegalMemorySlots().length, 1);
  g = started();
  g.phase = P.TURN_START;
  clearRow(g, 0, 1); clearRow(g, 1, 1);
  eq(g.beginTurn().memorySingle, false, '1枚ずつ残れば2枚めくる');
  eq(g.phase, P.MEMORY_FIRST);
});
test('場札が1枚も残っていないときだけ、めくるフェーズを省略する（2～4人）', function () {
  [2, 3, 4].forEach(function (n) {
    const g = startedN(n);
    g.phase = P.TURN_START;
    for (let i = 0; i < n; i++) clearRow(g, i);
    const r = g.beginTurn();
    eq([r.memorySkipped, r.memorySingle, g.phase], [true, false, P.ATTACK_TARGET]);
  });
});
test('ペアが存在しなくても合法手があればめくるフェーズを行う', function () {
  const g = started({}, [1, 2, 3, 4], [5, 6, 7, 8]); // ♠列 5～10、♥列 1～4,9,10
  g.phase = P.TURN_START;
  // 共通の数字（9,10）を取り除く → ペアは存在しない
  g.center.forEach(function (s) { if (s.card.value >= 9) { s.matched = true; s.faceUp = true; } });
  eq(findLegal(g, true), null, 'no pair exists');
  eq(g.beginTurn().memorySkipped, false);
  eq(g.getLegalMemorySlots().length, 8);
});
test('最初の攻撃前のめくるフェーズでは攻撃できない', function () {
  const g = started();
  eq(g.selectTarget(1, 0).ok, false);
});

/* ======================= 神経衰弱：3人 ======================= */

test('3人：異なるマークの列から1枚ずつ（相手2人の列どうしも可）・同じマークは不可', function () {
  const g = startedN(3);
  const s = slotsOf(g, 0); const h = slotsOf(g, 1); const d = slotsOf(g, 2);
  g.flipCenter(h[0].index);
  eq(g.canFlipCenter(h[1].index), false, '♥+♥');
  eq(g.canFlipCenter(s[0].index), true, '♥+♠');
  eq(g.canFlipCenter(d[0].index), true, '♥+♦');
  eq(g.flipCenter(d[4].index).ok, true);
});
test('3人：場札が残っている列が1つだけなら1枚だけ・2列に1枚ずつなら2枚めくる', function () {
  let g = startedN(3);
  g.phase = P.TURN_START;
  clearRow(g, 1); clearRow(g, 2);
  eq(g.beginTurn().memorySingle, true);
  eq(g.getLegalMemorySlots().length, 5);
  g = startedN(3);
  g.phase = P.TURN_START;
  clearRow(g, 0); clearRow(g, 1, 1); clearRow(g, 2, 1);
  eq(g.beginTurn().memorySingle, false);
  eq(g.getLegalMemorySlots().length, 2);
});
test('3人：合法な2枚目が1つしかない組み合わせ', function () {
  const g = startedN(3);
  g.phase = P.TURN_START;
  clearRow(g, 0); clearRow(g, 2, 1); // ♥列5枚・♦列1枚
  g.beginTurn();
  const d = slotsOf(g, 2).find(function (s) { return s.card; });
  eq(g.getLegalMemorySlots().length, 6);
  g.flipCenter(slotsOf(g, 1)[0].index);
  eq(g.getLegalMemorySlots(), [d.index], '2枚目は♦の1枚だけ');
});
test('脱落者の場札も選べる（3人）', function () {
  const g = startedN(3);
  revealAll(g, 1, -1);
  g.players[1].eliminated = true;
  g.phase = P.TURN_START;
  g.beginTurn();
  const h = slotsOf(g, 1);
  eq(g.canFlipCenter(h[0].index), true);
  g.flipCenter(h[0].index);
  eq(g.canFlipCenter(slotsOf(g, 0)[0].index), true);
});

/* ======================= 神経衰弱：タッグ戦 ======================= */

test('タッグ戦：BLACK（♠♣）とRED（♥♦）から1枚ずつ・同じチームの異なるマークは不可', function () {
  const g = startedN(4);
  const sp = slotsOf(g, 0); const ht = slotsOf(g, 1); const cl = slotsOf(g, 2); const di = slotsOf(g, 3);
  g.flipCenter(sp[0].index);
  eq(g.canFlipCenter(cl[0].index), false, '♠+♣');
  eq(g.canFlipCenter(sp[1].index), false, '♠+♠');
  eq(g.canFlipCenter(ht[0].index), true, '♠+♥');
  eq(g.canFlipCenter(di[0].index), true, '♠+♦');
  const g2 = startedN(4);
  g2.flipCenter(slotsOf(g2, 1)[0].index);
  eq(g2.canFlipCenter(slotsOf(g2, 3)[0].index), false, '♥+♦');
  eq(g2.canFlipCenter(slotsOf(g2, 2)[0].index), true, '♥+♣');
  // ♠のターンに味方の♣を先にめくり、敵の♦を次にめくる
  const g3 = startedN(4);
  eq(g3.currentPlayerIndex, 0);
  eq(g3.flipCenter(slotsOf(g3, 2)[1].index).ok, true);
  eq(g3.flipCenter(slotsOf(g3, 3)[1].index).ok, true);
});
test('タッグ戦：片方のチームの場札だけが残っていれば、そのチームの列から1枚だけ（2列あっても1枚）', function () {
  let g = startedN(4);
  g.phase = P.TURN_START;
  clearRow(g, 1); clearRow(g, 3);
  eq(g.remainingCenterCount(), 10);
  eq(g.beginTurn().memorySingle, true);
  eq(g.getLegalMemorySlots().length, 10, '♠・♣どちらの列からでもよい');
  eq(g.flipCenter(slotsOf(g, 2)[0].index).single, true);
  eq(g.phase, P.MEMORY_RESULT);
  g = startedN(4);
  g.phase = P.TURN_START;
  clearRow(g, 0); clearRow(g, 2, 1); clearRow(g, 1); clearRow(g, 3, 1);
  eq(g.beginTurn().memorySingle, false);
});
test('タッグ戦：脱落者の場札は元のチームに所属したまま選べる', function () {
  const g = startedN(4);
  revealAll(g, 3, -1);
  g.players[3].eliminated = true;
  const di = slotsOf(g, 3);
  eq(di[0].teamId, 'red');
  eq(g.canFlipCenter(di[0].index), true);
  g.flipCenter(di[0].index);
  eq(g.canFlipCenter(slotsOf(g, 1)[0].index), false, '♦+♥（同じRED）');
  eq(g.canFlipCenter(slotsOf(g, 2)[0].index), true);
});
test('合法性は裏向きの数字に依存しない（同じ列内で数字を入れ替えても同じ）', function () {
  [2, 3, 4].forEach(function (n) {
    const g = startedN(n);
    const a = g.getLegalMemorySlots();
    slotsOf(g, 1).reverse().forEach(function (s, i, arr) { void arr; });
    const row = slotsOf(g, 1);
    const vals = row.map(function (s) { return s.card; }).reverse();
    row.forEach(function (s, i) { s.card = vals[i]; });
    eq(g.getLegalMemorySlots(), a);
    g.flipCenter(row[0].index);
    const b = g.getLegalMemorySlots();
    ok(b.every(function (i) { return g.slotGroup(g.center[i]) !== g.slotGroup(row[0]); }));
  });
});
test('getLegalMemorySlots と canFlipCenter は一致し、手番以外は空', function () {
  const g = startedN(4);
  const legal = g.getLegalMemorySlots();
  g.center.forEach(function (s) { eq(legal.indexOf(s.index) >= 0, g.canFlipCenter(s.index)); });
  eq(g.getLegalMemorySlots(1), []);
  eq(g.flipCenter(legal[0], 1).ok, false, '手番以外の操作');
});

/* ======================= 攻撃 ======================= */

test('攻撃成功: 公開・コンボ選択へ', function () {
  const g = started();
  skipMemory(g);
  const r = attack(g, 1, 0, 1);
  eq(r.hit, true);
  eq(r.combo, 1);
  eq(g.players[1].hand[0].revealed, true);
  eq(g.phase, P.ATTACK_RESULT);
  g.proceedAfterAttack();
  eq(g.phase, P.COMBO_CHOICE);
});
test('自分のカード・公開済みのカードには攻撃できない', function () {
  const g = started();
  skipMemory(g);
  eq(g.selectTarget(0, 0).ok, false);
  attack(g, 1, 0, 1);
  g.proceedAfterAttack(); g.continueAttack();
  eq(g.selectTarget(1, 0).ok, false);
});
test('数字選択だけでは確定しない・キャンセル/変更可能', function () {
  const g = started();
  skipMemory(g);
  eq(g.selectTarget(1, 1).ok, true);
  eq(g.selectNumber(3).ok, true);
  eq(g.players[1].hand[1].revealed, false);
  eq(g.selectNumber(4).ok, true);
  eq(g.selectTarget(1, 2).ok, true, '対象変更');
  eq(g.turn.selectedNumber, null);
  eq(g.cancelAttack().ok, true);
  eq(g.phase, P.ATTACK_TARGET);
  eq(g.selectNumber(11).ok, false);
});
test('攻撃失敗: ペナルティ選択（正解の数字は返さない）', function () {
  const g = started();
  skipMemory(g);
  const r = attack(g, 1, 0, 2);
  eq(r.hit, false);
  ok(r.value === undefined, 'no value on miss');
  eq(JSON.stringify(r).indexOf('"value"'), -1);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
  eq(g.confirmPenalty().ok, false, '選択前は確定不可');
  g.selectPenaltyCard(2);
  const pr = g.confirmPenalty();
  eq(pr.value, 7);
  eq(g.players[0].hand[2].revealed, true);
  g.proceedAfterPenalty();
  eq(g.phase, P.TURN_END);
});
test('公開済みの自分のカードはペナルティで選べない', function () {
  const g = started();
  g.players[0].hand[1].revealed = true;
  skipMemory(g);
  attack(g, 1, 0, 2);
  g.proceedAfterAttack();
  eq(g.selectPenaltyCard(1).ok, false);
  eq(g.selectPenaltyCard(0).ok, true);
});
test('最初の攻撃前にターン終了はできない・コンボ選択中は場札をめくれない', function () {
  const g = started();
  skipMemory(g);
  eq(g.endTurn().ok, false);
  attack(g, 1, 0, 1);
  g.proceedAfterAttack();
  g.center.forEach(function (s) { eq(g.canFlipCenter(s.index), false); });
  eq(g.endTurn().ok, true);
  eq(g.phase, P.TURN_END);
});
test('連続攻撃: 上限なし・コンボ計測・失敗でペナルティ', function () {
  const g = started();
  skipMemory(g);
  hitAndContinue(g, 1, 0);
  hitAndContinue(g, 1, 1);
  const r = attack(g, 1, 2, 9);
  eq(r.hit, false);
  eq(g.players[0].stats.maxCombo, 2);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
});
test('攻撃相手の固定は廃止：連続攻撃で別の相手に切り替えられ、コンボは継続（3人：A→B→A）', function () {
  const g = startedN3Combo();
  toAttack(g);
  hitAndContinue(g, 1, 0);
  eq(g.canTarget(2, 0), true, '別の相手も選べる');
  hitAndContinue(g, 2, 0);
  const r = hitAndContinue(g, 1, 1);
  eq(r.combo, 3);
  eq(g.players[0].stats.maxCombo, 3);
  ok(g.getPublicView(0).turnTargetPlayerId === undefined, '固定の状態は公開情報にない');
});
test('ミスした最初の攻撃の後も相手は固定されない（ガードなしはペナルティへ）', function () {
  const g = startedN(3);
  toAttack(g);
  attack(g, 1, 0, 9); // ♥ [2,4,6,8] の0番は2
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
});
test('相手を脱落させても未決着なら連続攻撃できる（3人）', function () {
  const g = startedN3Combo();
  revealAll(g, 1, 3);
  toAttack(g);
  const r = attack(g, 1, 3, 8);
  eq(r.eliminated, [1]);
  eq(r.turnEnds, false);
  eq(r.gameOver, false);
  eq(g.players[0].stats.knockouts, 1);
  g.proceedAfterAttack();
  eq(g.phase, P.COMBO_CHOICE, '連続攻撃の選択へ');
  g.continueAttack();
  eq(g.canTarget(1, 0), false, '脱落者は不可');
  eq(g.canTarget(2, 0), true);
});
test('勝敗確定後は連続攻撃・ターン切り替えができない', function () {
  const g = started();
  revealAll(g, 1, 3);
  skipMemory(g);
  const r = attack(g, 1, 3, 8);
  eq(r.gameOver, true);
  eq(g.phase, P.GAME_OVER);
  eq(g.proceedAfterAttack().ok, false);
  eq(g.continueAttack().ok, false);
  eq(g.endTurn().ok, false);
  eq(g.nextTurn().ok, false);
  eq(g.selectTarget(1, 0).ok, false);
});
test('5～8 COMBO を記録できる（3人：8連続成功で決着）', function () {
  const g = startedN3Combo();
  toAttack(g);
  let r;
  const order = [[1, 0], [2, 0], [1, 1], [2, 1], [1, 2], [2, 2], [1, 3], [2, 3]];
  order.forEach(function (o) { r = hitAndContinue(g, o[0], o[1]); });
  eq(r.combo, 8);
  eq(r.gameOver, true);
  eq(g.players[0].stats.maxCombo, 8);
  eq(r.turnKnockouts, 2, 'このターンに2人撃破');
  eq(g.result.players[0].stats.knockouts, 2);
});
test('自分・脱落者・表向きのカードは攻撃できない／手番以外の操作は拒否', function () {
  const g = startedN(3);
  revealAll(g, 2, -1);
  g.players[2].eliminated = true;
  toAttack(g);
  eq(g.canTarget(0, 0), false);
  eq(g.canTarget(2, 0), false);
  eq(g.selectTarget(1, 0, 1).ok, false, '2Pによる操作');
  eq(g.selectTarget(1, 0, 0).ok, true);
  eq(g.selectNumber(2, 2).ok, false);
});

/* ======================= タッグ戦の攻撃 ======================= */

test('タッグ戦：敵チームの2人だけを攻撃でき、味方は攻撃できない', function () {
  const g = startedN(4);
  toAttack(g);
  eq(g.getLegalAttackTargets(0), [1, 3]);
  eq(g.canTarget(2, 0), false, '味方');
  eq(g.selectTarget(2, 0).ok, false);
  eq(g.canTarget(1, 0), true);
  eq(g.canTarget(3, 0), true);
  eq(g.getPublicView(0).legalAttackTargets, [1, 3]);
});
test('タッグ戦：敵チーム内の2人を自由に切り替えて連続攻撃できる', function () {
  const g = startedN(4);
  toAttack(g);
  hitAndContinue(g, 1, 0);
  hitAndContinue(g, 3, 0);
  const r = hitAndContinue(g, 1, 1);
  eq(r.combo, 3);
});
test('タッグ戦：1ターンで敵2人を撃破（DOUBLE KNOCKOUT 判定値）して勝利', function () {
  const g = startedN(4);
  revealAll(g, 1, 0);
  revealAll(g, 3, 0);
  toAttack(g);
  const r1 = hitAndContinue(g, 1, 0);
  eq(r1.eliminated, [1]);
  eq(r1.gameOver, false);
  const r2 = attack(g, 3, 0, 3);
  eq(r2.turnKnockouts, 2);
  eq(r2.gameOver, true);
  eq(r2.winnerTeamId, 'black');
  eq(r2.winnerId, null);
});

/* ======================= DOUBLE KNOCKOUT（Ver.2.0.1 §7・§20-3） ======================= */

test('DOUBLE KNOCKOUT：同じターンの連続攻撃で相手を変えて2人撃破すると、2人目の撃破の攻撃でだけ成立', function () {
  const g = startedN3Combo();
  revealAll(g, 1, 0);
  revealAll(g, 2, 3);
  toAttack(g);
  const r1 = hitAndContinue(g, 1, 0);
  eq([r1.eliminated, r1.turnKnockouts, r1.doubleKnockout], [[1], 1, false], '1人目では不成立');
  eq(g.turn.knockoutPlayerIds, [1]);
  const r2 = attack(g, 2, 3, g.players[2].hand[3].value);
  eq([r2.turnKnockouts, r2.doubleKnockout, r2.gameOver], [2, true, true]);
  eq(g.result.players[0].stats.knockouts, 2, '対戦全体の撃破数');
});
test('DOUBLE KNOCKOUT：脱落させた相手の後に別の相手へ複数回攻撃してから2人目を撃破しても成立', function () {
  const g = startedN3Combo();
  revealAll(g, 1, 0);
  toAttack(g);
  hitAndContinue(g, 1, 0);
  hitAndContinue(g, 2, 0);
  hitAndContinue(g, 2, 1);
  hitAndContinue(g, 2, 2);
  const r = attack(g, 2, 3, g.players[2].hand[3].value);
  eq([r.combo, r.turnKnockouts, r.doubleKnockout], [5, 2, true]);
});
test('DOUBLE KNOCKOUT：1ターンに1人の撃破・別々のターンの撃破では成立しない。ターン終了で初期化', function () {
  const g = startedN3Combo();
  revealAll(g, 1, 0);
  revealAll(g, 2, 0);
  toAttack(g);
  const r1 = attack(g, 1, 0, g.players[1].hand[0].value);
  eq([r1.turnKnockouts, r1.doubleKnockout], [1, false]);
  g.proceedAfterAttack();
  eq(g.endTurn().ok, true);
  g.nextTurn();
  eq(g.turn.knockoutPlayerIds, [], 'ターン終了で初期化');
  eq(g.turn.knockouts, 0);
  while (g.currentPlayerIndex !== 0) forceNext(g);
  toAttack(g);
  const r2 = attack(g, 2, 0, g.players[2].hand[0].value);
  eq([r2.gameOver, r2.turnKnockouts, r2.doubleKnockout], [true, 1, false], '前のターンの撃破は数えない');
  eq(g.result.players[0].stats.knockouts, 2);
});
test('DOUBLE KNOCKOUT：相手のペナルティでの脱落は数えない', function () {
  const g = startedN(3);
  revealAll(g, 1, -1);
  g._checkEliminations('penalty', 1);
  revealAll(g, 2, 0);
  toAttack(g);
  const r = attack(g, 2, 0, g.players[2].hand[0].value);
  eq([r.gameOver, r.turnKnockouts, r.doubleKnockout], [true, 1, false]);
  eq(g.result.players[0].stats.knockouts, 1);
});
test('DOUBLE KNOCKOUT：タッグ戦で自分と味方が1人ずつ撃破しても成立しない', function () {
  const g = startedN(4);
  revealAll(g, 1, 0);
  revealAll(g, 3, 0);
  toAttack(g);
  const r1 = attack(g, 1, 0, g.players[1].hand[0].value);
  eq(r1.doubleKnockout, false);
  g.proceedAfterAttack();
  g.endTurn();
  g.nextTurn();
  while (g.currentPlayerIndex !== 2) forceNext(g);
  toAttack(g);
  const r2 = attack(g, 3, 0, g.players[3].hand[0].value);
  eq([r2.gameOver, r2.winnerTeamId, r2.turnKnockouts, r2.doubleKnockout], [true, 'black', 1, false]);
});
test('DOUBLE KNOCKOUT：2人対戦では成立しない／2人に攻撃成功しても脱落がなければ成立しない', function () {
  const g = started();
  revealAll(g, 1, 3);
  toAttack(g);
  const r = attack(g, 1, 3, 8);
  eq([r.gameOver, r.turnKnockouts, r.doubleKnockout], [true, 1, false]);
  const g3 = startedN3Combo();
  toAttack(g3);
  hitAndContinue(g3, 1, 0);
  hitAndContinue(g3, 2, 0);
  hitAndContinue(g3, 1, 1);
  const r3 = hitAndContinue(g3, 2, 1);
  eq([r3.combo, r3.turnKnockouts, r3.doubleKnockout, r3.complete], [4, 0, false, false], '4 COMBO でも撃破なし・COMPLETE なし');
});

/* ======================= ガード ======================= */

function pairTurn(g) {
  const pr = findLegal(g, true);
  g.flipCenter(pr[0]); g.flipCenter(pr[1]); g.resolveMemory();
  eq(g.currentPlayer.guardActive, true, 'guard');
}
/* ---------- 3人対戦：先攻は最初のターンだけ連続攻撃なし（2.4.1） ---------- */
test('3人対戦（2.4.1）：全ルールで firstTurnNoCombo。2人・4人・タッグ戦にはない', function () {
  ['beginner', 'basic', 'secret5'].forEach(function (d) {
    eq(S4.getRule(3, d).firstTurnNoCombo, true, '3人 ' + d);
    eq(S4.getRule(2, d).firstTurnNoCombo, false, '2人 ' + d);
    eq(S4.getRule(4, d).firstTurnNoCombo, false, '4人 ' + d);
  });
});
test('3人対戦（2.4.1）：先攻の最初のターンは当ててもターン終了（連続攻撃の選択なし）。はずれは従来どおり', function () {
  [0, 1, 2].forEach(function (fp) {
    const g = startedN(3, { firstPlayer: fp });
    eq(g.currentPlayerIndex, fp);
    toAttack(g);
    eq(g.isFirstTurnComboLocked(), true, '先攻の最初のターン');
    const t = (fp + 1) % 3;
    const r = attack(g, t, 0, g.players[t].hand[0].value);
    eq([r.hit, r.combo, r.comboLocked], [true, 1, true]);
    g.proceedAfterAttack();
    eq(g.phase, P.TURN_END, '連続攻撃の選択に進まない');
    eq(g.continueAttack().ok, false, '連続攻撃はできない');
    eq(g.nextTurn().ok, true);
    // 2番手（席の順で 1P→3P→2P）の最初のターンは連続攻撃できる
    g.beginTurn();
    eq(g.isFirstTurnComboLocked(), false, '2番手はロックなし');
    toAttack(g);
    const me = g.currentPlayerIndex;
    const u = g.players.findIndex(function (p, i) { return i !== me && !p.eliminated; });
    const ci = g.players[u].hand.findIndex(function (c) { return !c.revealed; });
    const r2 = attack(g, u, ci, g.players[u].hand[ci].value);
    eq([r2.hit, !!r2.comboLocked], [true, false]);
    g.proceedAfterAttack();
    eq(g.phase, P.COMBO_CHOICE, '2番手は連続攻撃を選べる');
  });
});
test('3人対戦（2.4.1）：先攻も2回目のターンからは連続攻撃できる。はずれたときのガード・ペナルティは変わらない', function () {
  const g = startedN(3);
  toAttack(g);
  const r0 = attack(g, 1, 0, g.players[1].hand[0].value === 1 ? 2 : 1);
  eq(r0.hit, false);
  g.proceedAfterAttack();
  ok(g.phase === P.TURN_END || g.phase === P.PENALTY_SELECT, 'はずれは従来どおり');
  while (g.currentPlayerIndex !== 0 || g.turnCount === 1) forceNext(g);
  g.beginTurn();
  eq(g.isFirstTurnComboLocked(), false);
  toAttack(g);
  const ci = g.players[1].hand.findIndex(function (c) { return !c.revealed; });
  const r = attack(g, 1, ci, g.players[1].hand[ci].value);
  eq([r.hit, !!r.comboLocked], [true, false]);
  g.proceedAfterAttack();
  eq(g.phase, P.COMBO_CHOICE);
});
test('3人対戦（2.4.1）：2人・4人対戦の先攻は最初のターンも連続攻撃できる', function () {
  const g2 = started();
  toAttack(g2);
  eq(g2.isFirstTurnComboLocked(), false);
  const r2 = attack(g2, 1, 0, g2.players[1].hand[0].value);
  g2.proceedAfterAttack();
  eq([r2.hit, g2.phase], [true, P.COMBO_CHOICE]);
  const g4 = startedN(4);
  toAttack(g4);
  eq(g4.isFirstTurnComboLocked(), false);
  const r4 = attack(g4, 1, 0, g4.players[1].hand[0].value);
  g4.proceedAfterAttack();
  eq([r4.hit, g4.phase], [true, P.COMBO_CHOICE]);
});
test('ガード: 最初の攻撃失敗はノーダメージでターン終了', function () {
  const g = started();
  pairTurn(g);
  const r = attack(g, 1, 0, 9);
  eq(r.guardUsed, true);
  eq(g.players[0].guardActive, false);
  g.proceedAfterAttack();
  eq(g.phase, P.TURN_END);
  eq(g.players[0].hand.every(function (h) { return !h.revealed; }), true);
  eq(g.players[0].stats.guardSuccesses, 1);
});
test('ガード: 最初の攻撃成功でも消滅し、連続攻撃には適用されない', function () {
  const g = started();
  pairTurn(g);
  hitAndContinue(g, 1, 0);
  eq(g.players[0].guardActive, false);
  const r = attack(g, 1, 1, 9);
  eq(r.guardUsed, false);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT);
});
test('ガードは次ターンへ持ち越さない', function () {
  const g = started();
  pairTurn(g);
  attack(g, 1, 0, 1);
  g.proceedAfterAttack(); g.endTurn(); g.nextTurn();
  eq(g.players[0].guardActive, false);
});
test('タッグ戦のガード：ペア獲得者だけ・味方へ引き継がない', function () {
  const g = startedN(4);
  pairTurn(g);
  eq(g.players[2].guardActive, false, '味方には付かない');
  attack(g, 1, 0, 2); // hit
  g.proceedAfterAttack(); g.endTurn(); g.nextTurn(); // ♥
  eq(g.currentPlayerIndex, 1);
  g.beginTurn(); skipMemory(g);
  attack(g, 0, 0, 9); g.proceedAfterAttack();
  if (g.phase === P.PENALTY_SELECT) { g.selectPenaltyCard(1); g.confirmPenalty(); g.proceedAfterPenalty(); }
  g.nextTurn(); // ♣
  eq(g.currentPlayerIndex, 2);
  eq(g.players[2].guardActive, false);
  eq(g.players[0].guardActive, false);
});

/* ======================= 勝敗（個人戦） ======================= */

test('2人：相手の4枚を公開すると勝利・COMPLETE・PERFECT・4 COMBO', function () {
  const g = started();
  skipMemory(g);
  let r;
  [1, 3, 5, 8].forEach(function (v, i) { r = hitAndContinue(g, 1, i); });
  eq(r.gameOver, true);
  eq(r.complete, true);
  eq(r.combo, 4);
  eq(g.winnerId, 0);
  eq(g.result.perfect, true);
  eq(g.result.battleType, 'duel');
  eq(g.result.winnerIds, [0]);
  eq(g.result.players[1].remaining, 0);
  eq(g.result.players[0].remaining, 4);
});
test('ペナルティで自分の4枚が公開されると敗北', function () {
  const g = started();
  revealAll(g, 0, 3);
  skipMemory(g);
  attack(g, 1, 0, 9);
  g.proceedAfterAttack();
  g.selectPenaltyCard(3);
  const r = g.confirmPenalty();
  eq(r.gameOver, true);
  eq(g.winnerId, 1);
  eq(g.result.perfect, true);
  eq(g.result.players[0].stats.knockouts, 0);
  eq(g.result.players[1].stats.knockouts, 0, '自滅は撃破に数えない');
});
test('PERFECTでない勝利', function () {
  const g = started();
  g.players[0].hand[0].revealed = true;
  revealAll(g, 1, 3);
  skipMemory(g);
  const r = attack(g, 1, 3, 8);
  eq(r.gameOver, true);
  eq(g.result.perfect, false);
  eq(g.result.players[0].remaining, 3);
});
test('リザルト: 対戦時間・ターン数・統計・順位', function () {
  let t = 1000;
  const g = started({ now: function () { return t; } });
  skipMemory(g);
  attack(g, 1, 0, 2); // miss
  g.proceedAfterAttack(); g.selectPenaltyCard(0); g.confirmPenalty(); g.proceedAfterPenalty();
  g.nextTurn(); g.beginTurn(); skipMemory(g);
  [1, 2, 3].forEach(function (i) { hitAndContinue(g, 0, i); });
  t = 61000;
  eq(g.phase, P.GAME_OVER);
  eq(g.winnerId, 1);
  eq(g.result.turns, 2);
  eq(g.result.durationMs, 0);
  eq(g.result.players[0].stats, { attacks: 1, hits: 0, maxCombo: 0, pairs: 0, guardSuccesses: 0, knockouts: 0, turnsPlayed: 1 });
  eq(g.result.players[1].stats.knockouts, 1);
  eq(g.result.players[0].rank, 2);
  eq(g.result.players[1].rank, 1);
  eq(g.result.players[1].stats.maxCombo, 3);
});
test('3人：順位（最初の脱落者が3位）・生存者2人以上なら続行', function () {
  const g = startedN(3);
  revealAll(g, 2, 3);
  toAttack(g);
  const r = attack(g, 2, 3, 9);
  eq(r.gameOver, false);
  g.proceedAfterAttack(); g.endTurn(); g.nextTurn();
  eq(g.currentPlayerIndex, 1, '3Pは脱落 → 2P');
  g.beginTurn(); skipMemory(g);
  revealAll(g, 0, 0);
  const r2 = attack(g, 0, 0, 1);
  eq(r2.gameOver, true);
  eq(g.result.players.map(function (p) { return p.rank; }), [2, 1, 3]);
});
test('再戦（新しいGame）は前回データを持たない', function () {
  const g1 = started();
  skipMemory(g1);
  attack(g1, 1, 0, 1);
  const g2 = newGame();
  eq(g2.players[0].hand.length, 0);
  eq(g2.players[0].stats.attacks, 0);
  eq(g2.center.length, 0);
  eq(g2.publicLog.length, 0);
  eq(g2.teamLastActor, {});
});
test('先攻設定: 2P指定・ランダム', function () {
  eq(newGame({ firstPlayer: 1 }).firstPlayerIndex, 1);
  const seen = {};
  for (let i = 0; i < 50; i++) seen[new S4.Game({ firstPlayer: 'random' }).firstPlayerIndex] = true;
  ok(seen[0] && seen[1], 'both');
});

/* ======================= ターン順 ======================= */

test('ターン順（個人戦）: 2人 1P→2P / 3人 1P→3P→2P', function () {
  const g2 = startedN(2);
  const s2 = [];
  for (let i = 0; i < 4; i++) { s2.push(g2.currentPlayerIndex); forceNext(g2); }
  eq(s2, [0, 1, 0, 1]);
  const g3 = startedN(3);
  const s3 = [];
  for (let i = 0; i < 6; i++) { s3.push(g3.currentPlayerIndex); forceNext(g3); }
  eq(s3, [0, 2, 1, 0, 2, 1]);
  const g3b = startedN(3, { firstPlayer: 1 });
  const s3b = [];
  for (let i = 0; i < 3; i++) { s3b.push(g3b.currentPlayerIndex); forceNext(g3b); }
  eq(s3b, [1, 0, 2]);
});
function tagSeq(g, k) {
  const out = [];
  for (let i = 0; i < k; i++) { out.push(g.players[g.currentPlayerIndex].symbol); forceNext(g); }
  return out.join('');
}
test('タッグ戦：全員生存時は ♠→♥→♣→♦（チーム交互・チーム内も交互）', function () {
  eq(tagSeq(startedN(4), 8), '♠♥♣♦♠♥♣♦');
});
test('タッグ戦：任意のプレイヤーを先攻にできる（3P♣先攻 → ♣♦♠♥）', function () {
  eq(tagSeq(startedN(4, { firstPlayer: 2 }), 8), '♣♦♠♥♣♦♠♥');
  eq(tagSeq(startedN(4, { firstPlayer: 1 }), 8), '♥♣♦♠♥♣♦♠');
  eq(tagSeq(startedN(4, { firstPlayer: 3 }), 8), '♦♠♥♣♦♠♥♣');
});
test('タッグ戦：♦が脱落すると ♠→♥→♣→♥→♠→♥（チームの行動機会は平等）', function () {
  const g = startedN(4);
  revealAll(g, 3, -1);
  g.players[3].eliminated = true;
  eq(tagSeq(g, 8), '♠♥♣♥♠♥♣♥');
});
test('タッグ戦：途中で脱落しても正しく交互（♦が♥の後に脱落）', function () {
  const g = startedN(4);
  forceNext(g); forceNext(g); // ♠ ♥ → ♣
  revealAll(g, 3, -1);
  g.players[3].eliminated = true;
  eq(tagSeq(g, 6), '♣♥♠♥♣♥');
});
test('タッグ戦：両チーム1人ずつになったら交互（♣→♥→♣→♥）', function () {
  const g = startedN(4, { firstPlayer: 2 });
  revealAll(g, 0, -1); g.players[0].eliminated = true;
  revealAll(g, 3, -1); g.players[3].eliminated = true;
  eq(tagSeq(g, 6), '♣♥♣♥♣♥');
});
test('タッグ戦：ペナルティで自分が脱落しても相手チームへ正しくターンが移る', function () {
  const g = startedN(4);
  revealAll(g, 0, 3);
  toAttack(g);
  attack(g, 1, 0, 9);
  g.proceedAfterAttack();
  g.selectPenaltyCard(3);
  const r = g.confirmPenalty();
  eq(r.eliminated, [0]);
  eq(r.gameOver, false, '味方♣が生存');
  g.proceedAfterPenalty(); g.nextTurn();
  eq(g.currentPlayerIndex, 1, '♥');
  forceNext(g);
  eq(g.currentPlayerIndex, 2, '♣');
  forceNext(g);
  eq(g.currentPlayerIndex, 3, '♦');
  forceNext(g);
  eq(g.currentPlayerIndex, 2, '♣（♠は脱落）');
});

/* ======================= タッグ戦の勝敗 ======================= */

test('タッグ戦：人間（♠）が脱落しても味方が生存していれば対戦が続く', function () {
  const g = startedN(4, { types: ['human', 'cpu', 'cpu', 'cpu'] });
  revealAll(g, 0, 0);
  g.phase = P.TURN_START;
  forceNext(g); // ♥ の番にする
  g.beginTurn(); skipMemory(g);
  const r = attack(g, 0, 0, 1);
  eq(r.eliminated, [0]);
  eq(r.gameOver, false);
  eq(g.phase, P.ATTACK_RESULT);
});
test('タッグ戦：敵チーム全員の脱落で勝利（脱落した味方も勝利チームの一員）', function () {
  const g = startedN(4);
  revealAll(g, 0, -1); g.players[0].eliminated = true; g.players[0].eliminatedTurn = 1;
  g.eliminationOrder.push({ playerId: 0, turn: 1, cause: 'attack', by: 1 });
  forceNext(g); forceNext(g); // ♥ → ♣
  eq(g.currentPlayerIndex, 2);
  revealAll(g, 1, 0); revealAll(g, 3, 0);
  g.beginTurn(); skipMemory(g);
  hitAndContinue(g, 1, 0);
  const r = attack(g, 3, 0, 3);
  eq(r.gameOver, true);
  const res = g.result;
  eq(res.battleType, 'tag');
  eq(res.winnerTeamId, 'black');
  eq(res.loserTeamId, 'red');
  eq(res.winnerId, null, 'タッグ戦では1人の勝者を設定しない');
  eq(res.winnerIds, [0, 2]);
  eq(res.survivingWinnerIds, [2]);
  eq(res.players.map(function (p) { return p.won; }), [true, false, true, false]);
  eq(res.players.map(function (p) { return p.rank; }), [1, 2, 1, 2]);
  eq(res.teams.map(function (t) { return t.id + ':' + t.won + ':' + t.remainingCards; }), ['black:true:4', 'red:false:0']);
  eq(res.teamPerfectWin, false);
  eq(res.perfect, false);
});
test('タッグ戦：自チーム全員の脱落で敗北（ペナルティによる自己脱落を含む）', function () {
  const g = startedN(4);
  revealAll(g, 2, -1); g.players[2].eliminated = true;
  revealAll(g, 0, 3);
  toAttack(g);
  attack(g, 1, 0, 9);
  g.proceedAfterAttack();
  g.selectPenaltyCard(3);
  const r = g.confirmPenalty();
  eq(r.gameOver, true);
  eq(r.winnerTeamId, 'red');
  eq(g.result.winnerIds, [1, 3]);
  eq(g.result.teamPerfectWin, true, 'REDの8枚がすべて裏向き');
  eq(g.result.players[1].stats.knockouts, 0);
});
test('TEAM PERFECT WIN は勝利チームの8枚すべてが裏向きのときだけ', function () {
  const g = startedN(4);
  g.players[2].hand[0].revealed = true; // 味方が1枚公開
  revealAll(g, 1, 0); revealAll(g, 3, 0);
  toAttack(g);
  hitAndContinue(g, 1, 0);
  attack(g, 3, 0, 3);
  eq(g.result.winnerTeamId, 'black');
  eq(g.result.teams[0].remainingCards, 7);
  eq(g.result.teamPerfectWin, false, '♠は4枚残っていても不可');
});
test('チームの統計：成功率は合計から・最大コンボは大きい方（足さない）', function () {
  const players = [
    { id: 0, teamId: 'black', remaining: 2, eliminated: false, stats: { attacks: 10, hits: 9, maxCombo: 3, pairs: 1, guardSuccesses: 1, knockouts: 1 } },
    { id: 2, teamId: 'black', remaining: 1, eliminated: false, stats: { attacks: 2, hits: 0, maxCombo: 2, pairs: 2, guardSuccesses: 0, knockouts: 1 } },
    { id: 1, teamId: 'red', remaining: 0, eliminated: true, stats: { attacks: 1, hits: 1, maxCombo: 1, pairs: 0, guardSuccesses: 0, knockouts: 0 } }
  ];
  const t = S4.teamResult('black', players, true);
  eq(t.stats.attacks, 12);
  eq(t.stats.hits, 9);
  eq(t.stats.accuracy, 0.75, '9/12（単純平均の45%ではない）');
  eq(t.stats.maxCombo, 3);
  eq(t.stats.pairs, 3);
  eq(t.stats.guardSuccesses, 1);
  eq(t.stats.knockouts, 2);
  eq(t.remainingCards, 3);
  eq(t.aliveCount, 2);
});

/* ======================= 公開情報・共有情報 ======================= */

test('getPublicView は非公開の数字を含まない（場札は所属のみ公開）', function () {
  [2, 3, 4].forEach(function (n) {
    const g = startedN(n);
    const s = findLegal(g, false);
    g.flipCenter(s[0]);
    const v = g.getPublicView(0);
    v.players.forEach(function (p) { p.hand.forEach(function (h) { ok(h.revealed ? typeof h.value === 'number' : h.value === undefined, 'hand leak'); }); });
    v.center.forEach(function (c) {
      ok(c.faceUp || c.card === null, 'field leak');
      ok(typeof c.ownerId === 'number' && typeof c.suit === 'string' && typeof c.slotId === 'string', 'ownership public');
    });
    eq(v.center[s[0]].card.value, g.center[s[0]].card.value, 'face-up visible');
    ok(!('turnTargetPlayerId' in v) && !('targetLocked' in v), 'no target lock');
    eq(v.legalMemorySlots, g.getLegalMemorySlots());
  });
});
test('公開ビュー（タッグ戦）：チームの生存人数・残り・現在のチーム・合法な攻撃対象', function () {
  const g = startedN(4);
  g.players[1].hand[0].revealed = true;
  toAttack(g);
  const v = g.getPublicView(0);
  eq(v.battleType, 'tag');
  eq(v.currentTeamId, 'black');
  eq(v.teams.map(function (t) { return t.id + ':' + t.aliveCount + ':' + t.remaining; }), ['black:2:8', 'red:2:7']);
  eq(v.players.map(function (p) { return p.teamId; }), ['black', 'red', 'black', 'red']);
  eq(v.legalAttackTargets, [1, 3]);
});
test('作戦タイムの共有：タッグ戦のCPUどうしだけ・人間の手札はCPUへ共有しない・コピー', function () {
  const g = startedN(4, { types: ['human', 'cpu', 'cpu', 'cpu'] });
  eq(g.getSetupShare(0), [], '人間');
  eq(g.getSetupShare(2), [], '♣の味方は人間 → 共有なし');
  eq(g.getSetupShare(1), [{ playerId: 3, values: DEFAULT_HANDS[4][3] }]);
  eq(g.getSetupShare(3), [{ playerId: 1, values: DEFAULT_HANDS[4][1] }]);
  const sh = g.getSetupShare(1);
  sh[0].values[0] = 99;
  eq(g.getSetupShare(1)[0].values[0], 3, 'copy');
  g.players[3].hand[0].revealed = true;
  eq(JSON.stringify(g.getSetupShare(1)).indexOf('revealed'), -1, '公開状態は含まない');
  eq(startedN(3, { types: ['human', 'cpu', 'cpu'] }).getSetupShare(1), [], '個人戦');
});
test('攻撃・脱落が公開ログに記録される', function () {
  const g = startedN(3);
  revealAll(g, 2, 0);
  toAttack(g);
  attack(g, 2, 0, 1);
  const types = g.publicLog.map(function (e) { return e.type; });
  ok(types.indexOf('attack') >= 0 && types.indexOf('eliminated') >= 0 && types.indexOf('center_flip') >= 0);
  const flip = g.publicLog.find(function (e) { return e.type === 'center_flip'; });
  eq(typeof flip.owner, 'number');
});

/* ======================= ランダム通しプレイ（全6設定 × 500局、乱数固定） ======================= */

function checkCards(g) {
  g.players.forEach(function (p) {
    const vals = p.hand.map(function (h) { return h.value; });
    // ペアになった場札も場に残る（Ver.2.0.2）ので、手札＋場札で全数字がそろう
    g.center.forEach(function (s) {
      if (s.ownerId !== p.id) return;
      eq(s.card.suit, p.suit);
      if (s.matched) ok(s.faceUp, 'matched face-up');
      vals.push(s.card.value);
    });
    // Secret5（2.4.0）：K は各列に1枚（手札には入らない）
    eq(vals.filter(function (v) { return v === 'K'; }).length, g.rule.kingRule ? 1 : 0, 'K per row ' + p.suit);
    eq(vals.filter(function (v) { return v !== 'K'; }).sort(function (a, b) { return a - b; }), g.rule.numbers, 'card conservation ' + p.suit);
  });
}
const stats = {};
/* ---------------- Secret5（2.4.0。2.3.2 のキングルールを置き換え） ---------------- */

const S5_HANDS = {
  2: [[2, 4, 6, 7, 9], [1, 3, 5, 8, 9]],
  3: [[1, 3, 5, 7, 9], [2, 4, 6, 8, 9], [1, 2, 3, 8, 9]],
  4: [[1, 3, 5, 7, 9], [2, 4, 6, 8, 9], [1, 2, 3, 8, 9], [3, 4, 5, 6, 7]]
};
function s5(n) {
  return startedN(n || 2, { difficulty: 'secret5' }, S5_HANDS[n || 2]);
}

/** K のペアを揃えて攻撃フェーズまで進める（2人・1Pの番） */
function kingPaired() {
  const g = s5(2);
  eq(g.flipCenter(slotOf(g, 0, 'K').index).ok, true, 'flip K1');
  const r = g.flipCenter(slotOf(g, 1, 'K').index);
  eq([r.pair, r.king], [true, true], 'K pair');
  const rm = g.resolveMemory();
  eq([rm.pair, rm.king], [true, true], 'resolve K pair');
  return g;
}

test('Secret5：2人は1～10＋K・1列6枚・最大5 COMBO、3人は1～10＋K・1列6枚・最大10 COMBO（2.4.1）、4人は1～9＋K・1列5枚・最大10 COMBO。手札はどれも5枚', function () {
  const exp = { 2: [10, 6, 12, 5], 3: [10, 6, 18, 10], 4: [9, 5, 20, 10] };
  [2, 3, 4].forEach(function (n) {
    const r = S4.getRule(n, 'secret5');
    const b = S4.getRule(n, 'basic');
    eq([r.maxNumber, r.fieldCardsPerPlayer, r.fieldCardCount, r.maxCombo], exp[n], n + '人');
    eq([r.handSize, r.kingRule, r.kingGuessLimit, r.difficulty], [5, true, 2, 'secret5']);
    eq(r.fieldCardsPerPlayer, b.fieldCardsPerPlayer + (n === 3 ? 1 : 0), '場札の枚数は基本ルールと同じ（3人は数字が1つ多いので1枚多い）');
    eq([b.handSize, b.kingRule, b.kingGuessLimit], [4, false, 0], '基本ルールは従来どおり');
    eq([S4.getRule(n, 'beginner').handSize, S4.getRule(n, 'beginner').kingRule], [4, false]);
  });
  eq(S4.DIFFICULTIES, ['beginner', 'basic', 'secret5']);
  // 2.3.2 の kingRule オプションは無視（基本ルールに K は入らない）
  eq(S4.getRule(2, 'basic', { kingRule: true }).kingRule, false);
  eq(newGame({ kingRule: true }).rule.kingRule, false);
});

test('Secret5：各列に K が1枚・残りは「使用数字 − 手札5枚」。K は手札にできず、4枚・6枚の手札も不可', function () {
  [2, 3, 4].forEach(function (n) {
    const g = s5(n);
    const rule = g.rule;
    eq(g.center.length, rule.fieldCardCount);
    for (let i = 0; i < n; i++) {
      const row = slotsOf(g, i);
      eq(row.length, rule.fieldCardsPerPlayer);
      eq(row.filter(function (x) { return x.card.value === 'K'; }).length, 1, 'one K per row');
      eq(row.map(function (x) { return x.card.value; }).filter(function (v) { return v !== 'K'; }).sort(function (a, b) { return a - b; }),
        rule.numbers.filter(function (v) { return S5_HANDS[n][i].indexOf(v) < 0; }));
      eq(g.players[i].hand.length, 5);
    }
  });
  const g = newGame({ difficulty: 'secret5' });
  eq(g.setHand(0, [1, 2, 3, 4, 'K']).ok, false, 'K は手札にできない');
  eq(g.setHand(0, [1, 2, 3, 4]).ok, false, '4枚は不可');
  eq(g.setHand(0, [1, 2, 3, 4, 5, 6]).ok, false, '6枚は不可');
  eq(g.setHand(0, [1, 2, 3, 4, 11]).ok, false, '範囲外');
  eq(g.setHand(0, [10, 2, 6, 4, 8]).ok, true);
  eq(g.players[0].hand.map(function (x) { return x.value; }), [2, 4, 6, 8, 10], '小さい順');
  eq(g.settings.kingRule, true);
  for (let k = 0; k < 50; k++) {
    const h = S4.Cards.randomHand(S4.getRule(4, 'secret5'), seededRng(k));
    eq(h.length, 5);
    ok(h.every(function (v) { return v >= 1 && v <= 9; }) && new Set(h).size === 5, 'random hand ' + h);
    const h3 = S4.Cards.randomHand(S4.getRule(3, 'secret5'), seededRng(k));
    ok(h3.every(function (v) { return v >= 1 && v <= 10; }) && new Set(h3).size === 5, '3人 random hand ' + h3);
  }
});

test('Secret5：K のペアでガードと K の効果（KING GET）。ふつうのペアでは K の効果はない', function () {
  const g = kingPaired();
  const me = g.players[0];
  eq([me.guardActive, me.kingActive, g.isKingAttack()], [true, true, true]);
  const log = g.publicLog.filter(function (e) { return e.type === 'pair'; });
  eq(log[log.length - 1].king, true, '公開ログに K のペア');
  eq(g.getPublicView(1).players[0].kingActive, true, 'K の効果は公開情報');
  eq([g.getPublicView(1).kingRule, g.getPublicView(1).rule.kingGuessLimit], [true, 2]);
  const g2 = s5(2);
  const pairSlots = (function () {
    for (let v = 1; v <= 10; v++) {
      const a = slotOf(g2, 0, v);
      const b = slotOf(g2, 1, v);
      if (a && b) return [a.index, b.index];
    }
    return null;
  })();
  g2.flipCenter(pairSlots[0]);
  const r = g2.flipCenter(pairSlots[1]);
  eq([r.pair, r.king], [true, false]);
  g2.resolveMemory();
  eq([g2.players[0].guardActive, g2.players[0].kingActive, g2.isKingAttack()], [true, false, false]);
});

test('Secret5：K の攻撃は数字を2つまで選べる（押すと選ぶ／外す・3つ目で最初の数字が外れる）', function () {
  const g = kingPaired();
  eq(g.selectTarget(1, 0).ok, true);
  [3, 5].forEach(function (n) { eq(g.selectNumber(n).ok, true); });
  eq(g.declaredNumbers(), [3, 5]);
  eq(g.selectNumber(5).numbers, [3], 'もう一度押すと外れる');
  eq(g.selectNumber(9).numbers, [3, 9]);
  eq(g.selectNumber(2).numbers, [9, 2], '3つ目は最初に選んだ数字と入れ替え');
  eq(g.selectNumber(7).numbers, [2, 7]);
  eq(g.declaredNumbers().length, 2, '3つ以上にはならない');
  eq(g.selectNumber(11).ok, false, '範囲外');
  eq(g.selectNumber('K').ok, false, 'K は宣言できない');
  eq(g.selectTarget(1, 1).ok, true);
  eq(g.declaredNumbers(), [], '相手を選び直すと数字も選び直し');
  eq(g.confirmAttack().ok, false, '数字を選ばないと攻撃できない');
  g.selectNumber(4);
  eq(g.cancelAttack().ok, true);
  eq(g.turn.selectedNumbers, [], 'キャンセルで消える');
});

test('Secret5：どちらかが当たれば成功（攻撃・成功・コンボは1回ずつ）。宣言した数字は公開ログに残る。2回目からは数字1つ', function () {
  const g = kingPaired();
  // 2Pの手札 [1,3,5,8,9]：2枚目は 3
  g.selectTarget(1, 1);
  [2, 3].forEach(function (n) { g.selectNumber(n); });
  const r = g.confirmAttack();
  eq([r.hit, r.number, r.numbers, r.king, r.guardUsed, r.combo], [true, 3, [2, 3], true, false, 1]);
  eq([g.players[0].stats.attacks, g.players[0].stats.hits], [1, 1], '1回の攻撃・1回の成功');
  eq(g.players[1].hand[1].revealed, true);
  const e = g.publicLog[g.publicLog.length - 1];
  eq([e.type, e.hit, e.number, e.numbers, e.king], ['attack', true, 3, [2, 3], true]);
  eq([g.players[0].kingActive, g.players[0].guardActive], [false, false], 'K の効果とガードは最初の攻撃で消える');
  g.proceedAfterAttack();
  g.continueAttack();
  eq(g.isKingAttack(), false);
  g.selectTarget(1, 0);
  g.selectNumber(4);
  eq(g.selectNumber(6).ok, true);
  eq(g.declaredNumbers(), [6], '2回目の攻撃は数字1つ（選び直し）');
  eq(g.setKingNumbers([6, 7]).ok, false, '2回目は setKingNumbers も不可');
  const r2 = g.confirmAttack();
  eq([r2.hit, r2.king, r2.numbers, r2.guardUsed], [false, false, [6], false]);
  g.proceedAfterAttack();
  eq(g.phase, P.PENALTY_SELECT, 'K の効果のない攻撃の失敗はペナルティ');
  // ペナルティは5枚のうち裏向きのカードから
  const can = [0, 1, 2, 3, 4].filter(function (i) { return g.canSelectPenaltyCard(i); });
  eq(can, [0, 1, 2, 3, 4], '5枚目もペナルティにえらべる');
});

test('Secret5：2つともはずれたらガード（ペナルティなし・ターン終了）', function () {
  const g = kingPaired();
  g.selectTarget(1, 0); // 1
  [2, 4].forEach(function (n) { g.selectNumber(n); });
  const r = g.confirmAttack();
  eq([r.hit, r.guardUsed, r.number, r.numbers], [false, true, 2, [2, 4]]);
  g.proceedAfterAttack();
  eq(g.phase, P.TURN_END);
  eq(g.players[0].hand.every(function (x) { return !x.revealed; }), true, 'ペナルティなし');
  eq([g.players[0].stats.attacks, g.players[0].stats.hits], [1, 0]);
  g.nextTurn();
  eq(g.players[0].kingActive, false);
});

test('Secret5：setKingNumbers（CPU用）は K の攻撃だけ・重複／範囲外／3つ以上は不可', function () {
  const g = kingPaired();
  g.selectTarget(1, 2);
  eq(g.setKingNumbers([5, 5]).ok, false, '重複');
  eq(g.setKingNumbers([1, 2, 5]).ok, false, '3つ');
  eq(g.setKingNumbers([0]).ok, false, '範囲外');
  eq(g.setKingNumbers(['K']).ok, false, 'K');
  eq(g.setKingNumbers([]).ok, false, '0個');
  eq(g.setKingNumbers([6, 5]).ok, true);
  eq(g.confirmAttack().hit, true, '5 が当たる');
});

test('Secret5：PERFECT は手札5枚すべて裏向き、TEAM PERFECT はチーム10枚。脱落は5枚すべて表', function () {
  const g = s5(2);
  const opp = g.players[1];
  // 1Pが2Pの5枚をすべて当てる（最大5 COMBO）
  toAttack(g);
  for (let k = 0; k < 5; k++) {
    if (k > 0) { g.proceedAfterAttack(); eq(g.continueAttack().ok, true); }
    const r = (function () { g.selectTarget(1, k); g.selectNumber(opp.hand[k].value); return g.confirmAttack(); })();
    eq([r.hit, r.combo], [true, k + 1]);
    if (k < 4) eq(opp.eliminated, false, '4枚表ではまだ脱落しない');
  }
  eq(opp.eliminated, true);
  eq(g.phase, P.GAME_OVER);
  eq([g.result.perfect, g.result.handSize, g.result.players[0].stats.maxCombo], [true, 5, 5]);
});

test('Secret5：K が手札にないので、相手の手札の推理（推論）は K を候補にしない', function () {
  const g = s5(3);
  const v = g.getPublicView(0);
  eq(v.rule.numbers.indexOf('K'), -1);
  eq(v.rule.numbers.length, 10);
});

test('基本ルール・初心者ルールでは K はなく、数字は1つだけ（従来どおり）', function () {
  ['basic', 'beginner'].forEach(function (d) {
    const g = started({ difficulty: d }, [2, 4, 7, 8], [1, 3, 5, 8]);
    eq(g.center.some(function (x) { return x.card.value === 'K'; }), false);
    skipMemory(g);
    g.selectTarget(1, 0);
    g.selectNumber(3);
    g.selectNumber(5);
    eq(g.declaredNumbers(), [5]);
    eq(g.isKingAttack(), false);
    eq(g.setKingNumbers([3, 5]).ok, false);
  });
});

function randomPlay(n, diff, seed) {
  const rng = seededRng(seed);
  const g = new S4.Game({ playerCount: n, difficulty: diff, firstPlayer: 'random', rng: rng });
  for (let i = 0; i < n; i++) g.setHand(i, S4.Cards.randomHand(g.rule, rng));
  g.startBattle();
  const slotIds = g.center.map(function (s) { return s.slotId + '/' + s.ownerId; }).join();
  const MAX_TURNS = 400;
  const key = n + diff;
  const st = stats[key] = stats[key] || { games: 0, skips: 0, singles: 0, turns: 0, maxCombo: 0 };
  let steps = 0;
  let lastTeam = null;
  let lastTurn = 0;
  while (g.phase !== P.GAME_OVER) {
    if (++steps > 30000 || g.turnCount > MAX_TURNS) throw new Error('no termination seed=' + seed);
    const cur = g.currentPlayerIndex;
    if (g.players[cur].eliminated && g.phase !== P.PENALTY_RESULT && g.phase !== P.TURN_END) throw new Error('eliminated player has turn seed=' + seed);
    if (g.isTeamBattle() && g.turnCount !== lastTurn) {
      if (lastTeam) ok(g.players[cur].teamId !== lastTeam, 'teams alternate seed=' + seed);
      lastTeam = g.players[cur].teamId;
      lastTurn = g.turnCount;
    }
    switch (g.phase) {
      case P.TURN_START: {
        const legal = g.hasLegalMemoryPair();
        const r = g.beginTurn();
        const rest = g.remainingCenterCount();
        eq(r.memorySkipped, rest === 0, 'skip iff no card');
        eq(r.memorySingle, !legal && rest > 0, 'single iff no legal pair');
        if (r.memorySkipped) st.skips++;
        if (r.memorySingle) st.singles++;
        break;
      }
      case P.MEMORY_FIRST:
      case P.MEMORY_SECOND: {
        const c = g.getLegalMemorySlots();
        ok(c.length > 0, 'legal slot exists seed=' + seed);
        g.center.forEach(function (s) { eq(c.indexOf(s.index) >= 0, g.canFlipCenter(s.index)); });
        const pick = c[Math.floor(rng() * c.length)];
        if (g.phase === P.MEMORY_SECOND) ok(g.slotGroup(g.center[pick]) !== g.slotGroup(g.center[g.turn.firstSlot]), 'different group');
        eq(g.flipCenter(pick).ok, true);
        break;
      }
      case P.MEMORY_RESULT: g.resolveMemory(); break;
      case P.ATTACK_TARGET: {
        const opts = [];
        g.players.forEach(function (p, pi) { p.hand.forEach(function (h, ci) { if (g.canTarget(pi, ci)) opts.push([pi, ci]); }); });
        ok(opts.length > 0, 'has target seed=' + seed);
        const legalT = g.getLegalAttackTargets(cur);
        opts.forEach(function (o) {
          ok(o[0] !== cur && !g.players[o[0]].eliminated && !g.isTeammate(cur, o[0]), 'target legal');
          ok(legalT.indexOf(o[0]) >= 0, 'in legal targets');
        });
        const o = opts[Math.floor(rng() * opts.length)];
        g.selectTarget(o[0], o[1]);
        break;
      }
      case P.ATTACK_NUMBER: {
        const t = g.turn.target;
        const truth = g.players[t.playerIndex].hand[t.cardIndex].value;
        g.selectNumber(rng() < 0.45 ? truth : g.rule.numbers[Math.floor(rng() * g.rule.maxNumber)]);
        const r = g.confirmAttack();
        ok(r.ok, 'attack ok');
        if (r.combo > st.maxCombo) st.maxCombo = r.combo;
        ok(r.combo <= g.rule.maxCombo, 'combo <= max');
        break;
      }
      case P.ATTACK_RESULT: g.proceedAfterAttack(); break;
      case P.COMBO_CHOICE: if (rng() < 0.7) g.continueAttack(); else g.endTurn(); break;
      case P.PENALTY_SELECT: {
        const c = g.players[cur].hand.map(function (_, i) { return i; }).filter(function (i) { return g.canSelectPenaltyCard(i); });
        g.selectPenaltyCard(c[Math.floor(rng() * c.length)]);
        g.confirmPenalty();
        break;
      }
      case P.PENALTY_RESULT: g.proceedAfterPenalty(); break;
      case P.TURN_END: {
        g.nextTurn();
        ok(!g.players[g.currentPlayerIndex].eliminated, 'no turn for eliminated');
        break;
      }
      default: throw new Error('unexpected phase ' + g.phase);
    }
    g.players.forEach(function (p) {
      ok(p.eliminated === (S4.Player.faceDownCount(p) === 0), 'eliminated flag consistent');
      if (p.guardActive) ok(p.id === g.currentPlayerIndex, 'guard only current');
    });
    ok(g.center.filter(function (s) { return s.faceUp && !s.matched; }).length <= 2, '<=2 face up (ペア済みを除く)');
    checkCards(g);
  }
  eq(g.center.map(function (s) { return s.slotId + '/' + s.ownerId; }).join(), slotIds, 'slots fixed');
  // 決着後は操作できない
  eq(g.nextTurn().ok, false);
  eq(g.continueAttack().ok, false);
  eq(g.beginTurn().ok, false);
  const res = g.result;
  st.games++;
  st.turns += res.turns;
  const ko = res.players.reduce(function (a, p) { return a + p.stats.knockouts; }, 0);
  eq(ko, res.eliminationOrder.filter(function (e) { return e.cause === 'attack'; }).length, 'knockouts match');
  if (g.isTeamBattle()) {
    ok(res.winnerTeamId, 'winner team');
    eq(res.winnerId, null);
    res.players.forEach(function (p) {
      if (p.teamId === res.loserTeamId) eq(p.remaining, 0, 'losers all revealed');
    });
    ok(res.players.some(function (p) { return p.won && p.remaining > 0; }), 'a winner survives');
  } else {
    ok(res.winnerId != null, 'winner');
    eq(res.players.filter(function (p) { return p.remaining > 0; }).length, 1, 'only winner has cards');
    eq(res.players.map(function (p) { return p.rank; }).sort().join(), Array.from({ length: n }, function (_, i) { return i + 1; }).join(), 'ranks 1..n');
    eq(res.eliminationOrder.length, n - 1);
  }
  return g;
}
[[2, 'beginner'], [2, 'basic'], [3, 'beginner'], [3, 'basic'], [4, 'beginner'], [4, 'basic']].forEach(function (c) {
  test('ランダム通しプレイ ' + c[0] + '人・' + c[1] + ' × 500局（seed固定）', function () {
    for (let i = 0; i < 500; i++) randomPlay(c[0], c[1], 1000 * c[0] + i + (c[1] === 'basic' ? 500 : 0));
  });
});

[2, 3, 4].forEach(function (n) {
  test('ランダム通しプレイ（Secret5） ' + n + '人 × 500局（seed固定）', function () {
    for (let i = 0; i < 500; i++) {
      const g = randomPlay(n, 'secret5', 77000 + 1000 * n + i);
      g.players.forEach(function (p) { eq(p.hand.length, 5); });
      // PERFECT／TEAM PERFECT は勝者（チーム）の手札が5枚（10枚）すべて裏向きのときだけ
      const res = g.result;
      if (g.isTeamBattle()) {
        const wt = res.teams.find(function (t) { return t.won; });
        eq(res.teamPerfectWin, wt.remainingCards === 10, 'team perfect');
      } else {
        eq(res.perfect, res.players[res.winnerId].remaining === 5, 'perfect');
      }
    }
  });
});

console.log('\n  ランダム通しプレイの集計（参考）');
Object.keys(stats).forEach(function (k) {
  const s = stats[k];
  console.log('   ' + k + ': ' + s.games + '局・平均' + (s.turns / s.games).toFixed(1) + 'ターン・1枚だけめくる ' + s.singles + '回・めくるフェーズ省略 ' + s.skips + '回・最大コンボ ' + s.maxCombo);
});
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
