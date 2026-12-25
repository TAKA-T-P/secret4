/* SECRET 4 - 累積記録・実績のテスト（records／records-storage／achievements）の共通部品（Node.js）
 * このファイル単体ではテストを実行しない。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** 偽の localStorage（読み書きの失敗・書き込んだキーの記録つき） */
function fakeStorage() {
  return {
    data: {},
    failWrite: false,
    failRead: false,
    writes: [],
    getItem(k) { if (this.failRead) throw new Error('SecurityError'); return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { if (this.failWrite) throw new Error('QuotaExceededError'); this.writes.push(k); this.data[k] = String(v); },
    removeItem(k) { this.writes.push(k); delete this.data[k]; }
  };
}

const LS = fakeStorage();
const ctx = { console, Math, Date, localStorage: LS };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'tutorial-config.js', 'tutorial-data.js', 'tutorial-controller.js', 'cpu-characters.js', 'special-results.js', 'mission-config.js', 'mission.js',
  'story-data.js', 'mission-storage.js', 'tutorial-storage.js', 'records.js', 'achievement-config.js', 'achievements.js', 'records-storage.js'].forEach((f) => {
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
    console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n       ') : e));
  }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || 'not equal') + ': ' + A + ' !== ' + B);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
function finish(title) {
  console.log('\n' + title + '：' + passed + ' 成功 / ' + failed + ' 失敗');
  process.exit(failed ? 1 : 0);
}

const HANDS = [[1, 3, 5, 7], [2, 4, 6, 8], [1, 2, 7, 8], [3, 4, 5, 6]];
const HANDS5 = [[1, 3, 5, 7, 9], [2, 4, 6, 8, 9], [1, 2, 7, 8, 9], [3, 4, 5, 6, 7]]; // Secret5（2.4.0）

/** 人間は 1P（id 0）、残りはCPU。levels：2P以降のレベル */
function newGame(levels, difficulty) {
  const n = levels.length + 1;
  const g = new S4.Game({
    playerCount: n, difficulty: difficulty || 'basic', firstPlayer: 0, rng: S4.CPU.seededRng(7), now: () => 0,
    types: ['human'].concat(levels.map(() => 'cpu')), levels: [null].concat(levels), names: ['YOU', 'a', 'b', 'c'].slice(0, n)
  });
  for (let i = 0; i < n; i++) eq(g.setHand(i, (g.rule.handSize === 5 ? HANDS5 : HANDS)[i]).ok, true);
  // 記録の数え方を見るテストなので、3人対戦の「先攻は最初のターンだけ連続攻撃なし」（2.4.1）は外す
  g.rule = Object.assign({}, g.rule, { firstTurnNoCombo: false });
  g.startBattle();
  g.beginTurn();
  return g;
}

/** 決めた人の番の攻撃フェーズにする（場札をめくる操作は省く。記録に関係する統計は動かさない） */
function turnOf(g, id) {
  if (g.phase === P.ATTACK_TARGET && g.currentPlayerIndex === id) return;
  if (!(g.currentPlayerIndex === id && g.phase === P.MEMORY_FIRST)) {
    g.phase = P.TURN_END;
    let guard = 0;
    do { g.phase = P.TURN_END; g.nextTurn(); if (++guard > 8) throw new Error('turn'); } while (g.currentPlayerIndex !== id);
  }
  g.phase = P.ATTACK_TARGET;
}
/** 攻撃。hit=false なら外す。決着していなければ続けて攻撃できる状態にする */
function attack(g, by, target, hit) {
  turnOf(g, by);
  const i = g.players[target].hand.findIndex((c) => !c.revealed);
  const v = g.players[target].hand[i].value;
  eq(g.selectTarget(target, i).ok, true, 'target');
  eq(g.selectNumber(hit === false ? (v === 1 ? 2 : v - 1) : v).ok, true);
  const r = g.confirmAttack();
  eq(r.hit, hit !== false);
  if (g.phase === P.GAME_OVER) return r;
  g.proceedAfterAttack();
  if (g.phase === P.COMBO_CHOICE) g.continueAttack();
  return r;
}
/** 相手の残りをすべて当てる */
function finishOff(g, by, target) {
  while (!g.players[target].eliminated) attack(g, by, target);
}
function reveal(g, id, n) {
  g.players[id].hand.slice(0, n).forEach((c) => { c.revealed = true; });
}
/** 外してペナルティで自分のカードを公開する */
function penalty(g, id, target) {
  attack(g, id, target, false);
  eq(g.phase, P.PENALTY_SELECT);
  g.selectPenaltyCard(g.players[id].hand.findIndex((c) => !c.revealed));
  const r = g.confirmPenalty();
  if (g.phase !== P.GAME_OVER) g.proceedAfterPenalty();
  return r;
}

function newStore(ls) {
  return S4.RecordsStorage.createStore(() => ls);
}

module.exports = { S4, P, LS, fakeStorage, test, eq, ok, finish, newGame, turnOf, attack, finishOff, reveal, penalty, newStore };
