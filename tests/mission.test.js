/* SECRET 4 - 名探偵への道（ミッションモード）の判定の自動テスト（Node.js）
 * 実行: node tests/mission.test.js
 * ステージ定義・解放・ミッション判定・★の累積・アイテム・探偵ランク・特別演出の条件を確認する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'cpu-characters.js', 'special-results.js', 'mission-config.js', 'mission.js', 'story-data.js', 'mission-storage.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const M = S4.Mission;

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
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }

/* ---------- 補助 ---------- */
/** 勝敗確定時のスナップショット（必要な項目のみ） */
function res(o) {
  const players = o.players.map(function (p, i) {
    const s = Object.assign({ attacks: 0, hits: 0, maxCombo: 0, pairs: 0, knockouts: 0, guardSuccesses: 0, turnsPlayed: 0 }, p.stats || {});
    return { id: i, type: i === 0 ? 'human' : 'cpu', level: i === 0 ? null : '3', remaining: p.remaining == null ? 0 : p.remaining, pairs: s.pairs, stats: s };
  });
  return { winnerId: o.winner, perfect: o.winner != null && players[o.winner].remaining === 4, turns: o.turns || 10, players: players };
}
/** 指定したステージに勝利した状態（ミッションは指定どおり）の保存データ */
function stateWith(map) {
  const st = S4.MissionStorage.emptyState();
  Object.keys(map).forEach(function (id) {
    const r = M.emptyRecord();
    const m = map[id];
    r.missions = { win: m.indexOf('w') >= 0, defense: m.indexOf('d') >= 0, special: m.indexOf('s') >= 0 };
    st.stages[String(id)] = r;
  });
  return st;
}
function winsUpTo(n, missions) {
  const map = {};
  for (let i = 1; i <= n; i++) map[i] = missions || 'w';
  return map;
}
const SP = function (id) { return M.stage(id).specialMission; };

/* =================== 33-1 ステージ定義 =================== */

test('ステージ定義：通常18ステージとEX1ステージが存在する', function () {
  eq(M.normalStages().length, 18);
  ok(M.exStage(), 'EX');
  eq(S4.MISSION_STAGES.length, 19);
});

test('ステージ定義：IDが重複していない（EXは通常と重複しない固定ID）', function () {
  const ids = S4.MISSION_STAGES.map(function (s) { return String(s.id); });
  eq(new Set(ids).size, ids.length);
  eq(M.normalStages().map(function (s) { return s.id; }), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  ok(ids.indexOf(String(S4.MISSION_EX_ID)) >= 0);
});

test('ステージ定義：6章 × 3ステージ、章の番号とステージが一致', function () {
  eq(S4.MISSION_CHAPTERS.length, 6);
  S4.MISSION_CHAPTERS.forEach(function (c) {
    eq(c.stages.length, 3);
    c.stages.forEach(function (id) { eq(M.stage(id).chapter, c.id); });
  });
});

test('ステージ定義：CPUの人数＋1＝総人数、CPUレベル・ルールが指示書どおり', function () {
  const want = {
    1: ['1', 2, 'beginner'], 2: ['1', 2, 'basic'], 3: ['1,1', 3, 'basic'],
    4: ['2', 2, 'beginner'], 5: ['2', 2, 'basic'], 6: ['1,2', 3, 'basic'],
    7: ['3', 2, 'beginner'], 8: ['3', 2, 'basic'], 9: ['1,2,3', 4, 'basic'],
    10: ['4', 2, 'beginner'], 11: ['4', 2, 'basic'], 12: ['3,4', 3, 'basic'],
    13: ['5', 2, 'beginner'], 14: ['5', 2, 'basic'], 15: ['3,4,5', 4, 'basic'],
    16: ['MAX', 2, 'beginner'], 17: ['MAX', 2, 'basic'], 18: ['5,MAX,MAX', 4, 'basic'],
    EX: ['MAX,MAX,MAX', 4, 'basic']
  };
  S4.MISSION_STAGES.forEach(function (s) {
    const w = want[s.id];
    eq(s.cpuLevels.join(','), w[0], 'levels ' + s.id);
    eq(s.playerCount, w[1], 'count ' + s.id);
    eq(s.cpuLevels.length + 1, s.playerCount, 'cpu+1 ' + s.id);
    eq(s.difficulty, w[2], 'rule ' + s.id);
    s.cpuLevels.forEach(function (lv) { ok(S4.CPU_PROFILES[lv], 'level exists ' + lv); });
  });
});

test('ステージ定義：使用する数字と中央カードの枚数（既存の S4.getRule）', function () {
  const want = { 1: [9, 10], 2: [10, 12], 3: [8, 12], 9: [7, 12], 16: [9, 10], EX: [7, 12] };
  Object.keys(want).forEach(function (id) {
    const s = M.stage(id);
    const r = S4.getRule(s.playerCount, s.difficulty);
    eq([r.maxNumber, r.centerCount], want[id], 'rule ' + id);
  });
});

test('ステージ定義：各ステージに特別ミッションが1つ（種類・目標値が指示書どおり）', function () {
  const want = {
    1: 'hits2', 2: 'maxCombo2', 3: 'hits3', 4: 'pairs1', 5: 'accuracy60', 6: 'hits4', 7: 'accuracy75', 8: 'maxCombo3', 9: 'hits5',
    10: 'pairs1', 11: 'accuracy75', 12: 'knockouts1', 13: 'maxCombo3', 14: 'accuracy80', 15: 'knockouts2', 16: 'accuracy80', 17: 'maxCombo3',
    18: 'perfectWin1', EX: 'perfectWin1'
  };
  S4.MISSION_STAGES.forEach(function (s) {
    eq(s.specialMission.type + s.specialMission.target, want[s.id], 'special ' + s.id);
    eq(M.missionList(s).length, 3);
    ok(M.specialText(s.specialMission).length > 0);
  });
  ok(/3回以上/.test(M.specialText(SP(7))) && /75％以上/.test(M.specialText(SP(7))), 'accuracy text');
});

test('ステージ定義：STAGE 1 のみ人間（1P）が先攻、ほかはランダム', function () {
  S4.MISSION_STAGES.forEach(function (s) { eq(s.firstPlayer, s.id === 1 ? 0 : 'random', 'first ' + s.id); });
});

test('ステージ定義：初期状態では STAGE 1 のみ解放', function () {
  const pr = M.progress(S4.MissionStorage.emptyState());
  S4.MISSION_STAGES.forEach(function (s) { eq(!!pr.unlocked[s.id], s.id === 1, 'unlocked ' + s.id); });
  eq(pr.clearedCount, 0);
  eq(pr.starTotal, 0);
});

test('ステージ定義：ステージのCPU構成（キャラクター名・同名の番号付け）は既存の処理で作られる', function () {
  const lu = S4.buildLineup({ mode: 'cpu', playerCount: 4, names: ['YOU'], levels: [null, 'MAX', 'MAX', 'MAX'] });
  eq(lu.map(function (p) { return p.name; }), ['YOU', 'ファントム①', 'ファントム②', 'ファントム③']);
});

/* =================== 33-2 ステージ解放 =================== */

test('解放：勝利で次のステージが解放される', function () {
  const pr = M.progress(stateWith({ 1: 'w' }));
  ok(pr.unlocked[2] && !pr.unlocked[3]);
});

test('解放：敗北（勝利フラグなし）では次のステージが解放されない', function () {
  const st = stateWith({});
  st.stages['1'] = Object.assign(M.emptyRecord(), { attempts: 3, completedBattles: 3, losses: 3 });
  const pr = M.progress(st);
  ok(!pr.unlocked[2]);
  const r = M.applyBattle(st.stages['1'], M.evaluate(M.stage(1), res({ winner: 1, players: [{ remaining: 0, stats: { hits: 5 } }, { remaining: 3 }] }), 0), 1);
  st.stages['1'] = r.record;
  ok(!M.progress(st).unlocked[2]);
});

test('解放：★1個（勝利のみ）でも次のステージへ進める', function () {
  const pr = M.progress(stateWith({ 1: 'w', 2: 'w', 3: 'w' }));
  ok(pr.unlocked[4]);
  eq(pr.starTotal, 3);
});

test('解放：未解放のステージは開始できない（canStart）', function () {
  const st = stateWith({ 1: 'w' });
  ok(M.canStart(st, 1) && M.canStart(st, 2));
  ok(!M.canStart(st, 3) && !M.canStart(st, 18) && !M.canStart(st, 'EX'));
  ok(!M.canStart(st, 99), 'unknown id');
});

test('解放：クリア済みのステージに再挑戦できる', function () {
  const st = stateWith({ 1: 'wds', 2: 'w' });
  ok(M.canStart(st, 1) && M.canStart(st, 2) && M.canStart(st, 3));
});

test('解放：全18ステージ勝利でEX解放。EXの解放に54個の★は不要', function () {
  const st = stateWith(winsUpTo(17));
  ok(!M.progress(st).unlocked.EX);
  const st2 = stateWith(winsUpTo(18));
  const pr = M.progress(st2);
  ok(pr.unlocked.EX && pr.exUnlocked && pr.allCleared);
  eq(pr.starTotal, 18);
});

test('解放：★が18個以上でも、全ステージの勝利がなければEXは解放されない', function () {
  // 17ステージを★★★（51個）にしても STAGE 18 に勝っていなければ未解放
  const st = stateWith(winsUpTo(17, 'wds'));
  const pr = M.progress(st);
  ok(pr.starTotal >= 18 && !pr.allCleared && !pr.unlocked.EX);
});

/* =================== 33-3 ミッション判定 =================== */

test('判定：勝利で勝利ミッション達成', function () {
  const ev = M.evaluate(M.stage(1), res({ winner: 0, players: [{ remaining: 1 }, { remaining: 0 }] }), 0);
  eq(ev.missions, { win: true, defense: false, special: false });
  eq(ev.stars, 1);
});

test('判定：残り手札2枚以上で防御ミッション達成、1枚では未達成', function () {
  const two = M.evaluate(M.stage(1), res({ winner: 0, players: [{ remaining: 2 }, { remaining: 0 }] }), 0);
  ok(two.missions.defense);
  const one = M.evaluate(M.stage(1), res({ winner: 0, players: [{ remaining: 1 }, { remaining: 0 }] }), 0);
  ok(!one.missions.defense);
});

test('判定：敗北時は条件を満たしていても★を獲得しない', function () {
  const ev = M.evaluate(M.stage(1), res({ winner: 1, players: [{ remaining: 3, stats: { hits: 9, attacks: 9 } }, { remaining: 1 }] }), 0);
  eq(ev.missions, { win: false, defense: false, special: false });
  eq(ev.stars, 0);
  ok(ev.conditions.defense && ev.conditions.special, '条件そのもの（参考表示）は満たしている');
});

test('判定：攻撃成功回数（hits）', function () {
  const r = function (hits) { return M.evaluate(M.stage(3), res({ winner: 0, players: [{ remaining: 1, stats: { hits: hits, attacks: 9 } }, { remaining: 0 }, { remaining: 0 }] }), 0); };
  ok(!r(2).missions.special);
  ok(r(3).missions.special);
  ok(r(4).missions.special);
});

test('判定：最大コンボ数（maxCombo）', function () {
  const r = function (c) { return M.evaluate(M.stage(8), res({ winner: 0, players: [{ remaining: 1, stats: { maxCombo: c } }, { remaining: 0 }] }), 0); };
  ok(!r(2).missions.special && r(3).missions.special && r(4).missions.special);
});

test('判定：獲得ペア数（pairs。スナップショットの pairs を使う）', function () {
  const r = function (n) { return M.evaluate(M.stage(4), res({ winner: 0, players: [{ remaining: 1, stats: { pairs: n } }, { remaining: 0 }] }), 0); };
  ok(!r(0).missions.special && r(1).missions.special);
});

test('判定：攻撃成功率（回数で比較し、丸めた表示値は使わない）', function () {
  const r = function (hits, attacks, id) { return M.evaluate(M.stage(id || 7), res({ winner: 0, players: [{ remaining: 1, stats: { hits: hits, attacks: attacks } }, { remaining: 0 }] }), 0).missions.special; };
  ok(r(3, 4), '75% ちょうど');
  ok(!r(5, 7), '71.4%');
  ok(r(4, 5, 14), '80% ちょうど');
  ok(!r(7, 9, 14), '77.8%（丸めると78%）');
  ok(r(3, 5, 5), '60% ちょうど');
  ok(!r(59, 100, 5), '59%');
  ok(M.accuracyMet(2, 3, 60) && !M.accuracyMet(1, 2, 50));
});

test('判定：攻撃回数3回未満では成功率ミッションを達成しない（攻撃0回も未達成）', function () {
  const r = function (hits, attacks) { return M.evaluate(M.stage(5), res({ winner: 0, players: [{ remaining: 1, stats: { hits: hits, attacks: attacks } }, { remaining: 0 }] }), 0).missions.special; };
  ok(!r(2, 2), '100% だが2回');
  ok(!r(0, 0), '0回');
  ok(r(3, 3));
});

test('判定：撃破人数（knockouts）', function () {
  const r = function (k) { return M.evaluate(M.stage(15), res({ winner: 0, players: [{ remaining: 1, stats: { knockouts: k } }, { remaining: 0 }, { remaining: 0 }, { remaining: 0 }] }), 0).missions.special; };
  ok(!r(1) && r(2) && r(3));
});

test('判定：CPUの自己脱落（ペナルティ）は撃破数に加算しない（エンジンの stats.knockouts を使う）', function () {
  const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 1, types: ['human', 'cpu', 'cpu'], levels: [null, '1', '1'], rng: S4.CPU.seededRng(3) });
  g.setHand(0, [1, 2, 3, 4]); g.setHand(1, [1, 2, 3, 4]); g.setHand(2, [1, 2, 3, 4]);
  g.startBattle();
  // 2P（CPU）の手札がすべて公開され、2P自身のペナルティで脱落した場合
  g.players[1].hand.forEach(function (c) { c.revealed = true; });
  g._checkEliminations('penalty', 1);
  ok(g.players[1].eliminated);
  eq(g.eliminationOrder[0].cause, 'penalty');
  eq(g.players[0].stats.knockouts, 0, '人間の撃破数は増えない');
  // 人間の攻撃で3Pの最後のカードを公開した場合だけ撃破数に加算される
  g.players[2].hand.forEach(function (c) { c.revealed = true; });
  g._checkEliminations('attack', 0);
  eq(g.players[0].stats.knockouts, 1);
});

test('判定：PERFECT WIN（勝敗確定時に4枚とも裏向き）', function () {
  const r = function (rem, win) { return M.evaluate(M.stage(18), res({ winner: win == null ? 0 : win, players: [{ remaining: rem }, { remaining: 0 }, { remaining: 0 }, { remaining: rem === 4 && win ? 1 : 0 }] }), 0); };
  const p = r(4);
  eq(p.missions, { win: true, defense: true, special: true }, 'PERFECT なら防御も必ず達成（意図した仕様）');
  ok(!r(3).missions.special);
});

test('判定：勝利時の手札枚数は勝敗確定時のスナップショットの値（全公開後の枚数ではない）', function () {
  const r = res({ winner: 0, players: [{ remaining: 3 }, { remaining: 0 }] });
  const snapshot = JSON.parse(JSON.stringify(r));
  const ev = M.evaluate(M.stage(1), r, 0);
  eq(ev.remainingCards, 3);
  eq(r, snapshot, '判定は結果を書き換えない');
});

test('判定：CPUの統計を人間のミッションに使用しない', function () {
  const base = { winner: 0, players: [{ remaining: 1, stats: { hits: 1, maxCombo: 1, attacks: 1 } }, { remaining: 0, stats: { hits: 9, maxCombo: 4, attacks: 9, knockouts: 3, pairs: 5 } }, { remaining: 0, stats: { hits: 9, knockouts: 2 } }] };
  [1, 2, 3, 4, 5, 8, 12].forEach(function (id) {
    const s = M.stage(id);
    if (s.playerCount !== 3 && s.id !== 1 && s.id !== 2 && s.id !== 4 && s.id !== 5 && s.id !== 8) return;
    eq(M.evaluate(s, res(base), 0).missions.special, false, 'stage ' + id);
  });
});

test('判定：実際の対戦（全ステージ×10局、人間役もCPU）でエンジンの統計と判定が一致し、状態を変更しない', function () {
  S4.MISSION_STAGES.forEach(function (st, si) {
    for (let k = 0; k < 10; k++) {
      const seed = 1000 + si * 37 + k;
      const levels = ['3'].concat(st.cpuLevels);
      const g = new S4.Game({ playerCount: st.playerCount, difficulty: st.difficulty, firstPlayer: st.firstPlayer, types: levels.map(function () { return 'cpu'; }), levels: levels, rng: S4.CPU.seededRng(seed), now: function () { return 0; } });
      const cpus = S4.CPU.setupCpus(g, levels, seed);
      g.startBattle();
      new S4.CpuDriver(g, cpus).runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
      ok(g.result, 'finished');
      const before = JSON.stringify(g.result);
      const ev = M.evaluate(st, g.result, 0);
      eq(JSON.stringify(g.result), before);
      const me = g.result.players[0];
      eq(ev.won, g.result.winnerId === 0);
      eq(ev.missions.defense, ev.won && me.remaining >= 2);
      eq(ev.missions.special, ev.won && M.specialMet(st.specialMission, me));
      if (ev.won && st.specialMission.type === 'perfectWin') eq(ev.missions.special, g.result.perfect);
    }
  });
});

/* =================== 33-4 ★の累積 =================== */

function evWin(st, rem, statsObj) {
  const players = [{ remaining: rem, stats: statsObj || {} }];
  for (let i = 1; i < st.playerCount; i++) players.push({ remaining: 0 });
  return M.evaluate(st, res({ winner: 0, players: players }), 0);
}
function evLose(st) {
  const players = [{ remaining: 0, stats: { hits: 9 } }];
  for (let i = 1; i < st.playerCount; i++) players.push({ remaining: 2 });
  return M.evaluate(st, res({ winner: 1, players: players }), 0);
}

test('累積：1回目で勝利・防御 → ★★☆', function () {
  const r = M.applyBattle(null, evWin(M.stage(8), 3, { maxCombo: 1 }), 1);
  eq(r.record.missions, { win: true, defense: true, special: false });
  eq(M.countStars(r.record.missions), 2);
  eq(r.newStars, 2);
});

test('累積：別の勝利対戦で特別ミッション達成 → ★★★（新しい★は1個）', function () {
  const r1 = M.applyBattle(null, evWin(M.stage(8), 3, { maxCombo: 1 }), 1);
  const r2 = M.applyBattle(r1.record, evWin(M.stage(8), 1, { maxCombo: 3 }), 2);
  eq(r2.record.missions, { win: true, defense: true, special: true });
  eq(r2.newMissions, { win: false, defense: false, special: true });
  eq(r2.newStars, 1);
  eq(r2.record.wins, 2);
});

test('累積：防御未達成でも勝利・特別達成なら ★☆★', function () {
  const r = M.applyBattle(null, evWin(M.stage(8), 1, { maxCombo: 3 }), 1);
  eq(M.countStars(r.record.missions), 2);
  eq(r.record.missions, { win: true, defense: false, special: true });
});

test('累積：再挑戦の敗北で既存の★が減らない（敗北回数は増える）', function () {
  const r1 = M.applyBattle(null, evWin(M.stage(8), 3, { maxCombo: 3 }), 1);
  const r2 = M.applyBattle(r1.record, evLose(M.stage(8)), 2);
  eq(r2.record.missions, { win: true, defense: true, special: true });
  eq([r2.record.wins, r2.record.losses, r2.record.completedBattles], [1, 1, 2]);
  eq(r2.newStars, 0);
});

test('累積：同じミッションを再達成しても重複加算しない', function () {
  const r1 = M.applyBattle(null, evWin(M.stage(1), 4, { hits: 4, attacks: 4 }), 1);
  const r2 = M.applyBattle(r1.record, evWin(M.stage(1), 4, { hits: 4, attacks: 4 }), 2);
  eq(M.countStars(r2.record.missions), 3);
  eq(r2.newStars, 0);
});

test('累積：最高記録（最少ターン・最大残り手札・最高成功率・最大コンボ）と BEST RECORD の判定', function () {
  const st = M.stage(7);
  const mk = function (turns, rem, hits, attacks, combo) {
    const e = evWin(st, rem, { hits: hits, attacks: attacks, maxCombo: combo });
    e.turns = turns;
    return e;
  };
  const r1 = M.applyBattle(null, mk(10, 2, 3, 5, 2), 1);
  eq(r1.bestUpdated, [], '初回は「更新」ではない');
  eq(r1.record.bestRecords, { minTurnsOnWin: 10, maxRemainingOnWin: 2, bestAccuracyOnWin: { hits: 3, attacks: 5 }, maxCombo: 2 });
  const r2 = M.applyBattle(r1.record, mk(8, 1, 4, 5, 1), 2);
  eq(r2.bestUpdated.sort(), ['bestAccuracyOnWin', 'minTurnsOnWin']);
  eq(r2.record.bestRecords.maxRemainingOnWin, 2);
  const r3 = M.applyBattle(r2.record, mk(9, 2, 3, 5, 2), 3);
  eq(r3.bestUpdated, []);
  ok(r1.record.firstClearedAt === 1 && r3.record.firstClearedAt === 1 && r3.record.lastPlayedAt === 3);
});

test('累積：通常ステージの最大★は54個、EXは3個、合計57個', function () {
  const all = {};
  S4.MISSION_STAGES.forEach(function (s) { all[s.id] = 'wds'; });
  const pr = M.progress(stateWith(all));
  eq([pr.starTotal, pr.maxNormalStars, pr.exStars, pr.allStars], [54, 54, 3, 57]);
});

test('累積：EXの★は通常の54個に含まれない', function () {
  const pr = M.progress(stateWith(Object.assign(winsUpTo(18), { EX: 'wds' })));
  eq(pr.starTotal, 18);
  eq(pr.exStars, 3);
});

/* =================== 33-7 アイテム =================== */

test('アイテム：STAGE 3/6/9/12/15/18/EX の勝利でそれぞれのアイテムを獲得', function () {
  const map = [[3, 'clue_spade'], [6, 'clue_heart'], [9, 'clue_club'], [12, 'clue_diamond'], [15, 'secret_key'], [18, 'case_solved']];
  map.forEach(function (m) {
    const before = M.progress(stateWith(winsUpTo(m[0] - 1)));
    const after = M.progress(stateWith(winsUpTo(m[0])));
    ok(!before.items[m[1]] && after.items[m[1]], m[1]);
    eq(M.diffProgress(before, after, S4.STORY_ORDER).newItems, [m[1]]);
    eq(M.stage(m[0]).rewardItemId, m[1]);
  });
  const ex = M.progress(stateWith(Object.assign(winsUpTo(18), { EX: 'w' })));
  ok(ex.items.extra_trophy);
});

test('アイテム：重複獲得しない（同じステージに何度勝っても1つ）', function () {
  const s1 = stateWith(winsUpTo(3));
  const before = M.progress(s1);
  s1.stages['3'] = M.applyBattle(s1.stages['3'], evWin(M.stage(3), 2, { hits: 3 }), 5).record;
  const after = M.progress(s1);
  eq(M.diffProgress(before, after, S4.STORY_ORDER).newItems, []);
  eq(after.clues, 1);
});

test('アイテム：手がかりの進捗は4枚の紙切れだけを数える（鍵・証は含めない）', function () {
  const pr = M.progress(stateWith(Object.assign(winsUpTo(18), { EX: 'w' })));
  eq([pr.clues, pr.clueTotal], [4, 4]);
  eq(S4.MISSION_ITEMS.filter(function (i) { return i.clue; }).map(function (i) { return i.id; }), ['clue_spade', 'clue_heart', 'clue_club', 'clue_diamond']);
});

test('アイテム：ストーリーを読まなくても（勝利だけで）獲得する', function () {
  const st = stateWith(winsUpTo(3));
  st.skippedStoryIds = ['stage03'];
  ok(M.progress(st).items.clue_spade);
});

/* =================== 33-8 探偵ランク・完全制覇 =================== */

test('ランク：初期は探偵見習い', function () {
  const pr = M.progress(S4.MissionStorage.emptyState());
  eq(pr.rank, 1);
  eq(M.rankInfo(pr.rank).name, '探偵見習い');
  eq(S4.MISSION_RANKS.length, 8);
});

test('ランク：各章のクリア（3ステージすべてに勝利）で昇格', function () {
  const names = ['新人探偵', '一人前探偵', 'ベテラン探偵', '敏腕探偵', '名探偵', 'シークレットマスター'];
  for (let c = 1; c <= 6; c++) {
    eq(M.progress(stateWith(winsUpTo(c * 3 - 1))).rank, c, 'before chapter ' + c);
    const pr = M.progress(stateWith(winsUpTo(c * 3)));
    eq(pr.rank, c + 1);
    eq(M.rankInfo(pr.rank).name, names[c - 1]);
  }
});

test('ランク：全18ステージ勝利でシークレットマスター（★の数は問わない）', function () {
  const pr = M.progress(stateWith(winsUpTo(18)));
  eq(pr.rank, 7);
  ok(pr.allCleared && !pr.legend);
});

test('ランク：全54個の★でレジェンドマスター。EXの★は含めない（EX未クリアでもなれる）', function () {
  const pr = M.progress(stateWith(winsUpTo(18, 'wds')));
  ok(pr.legend && !pr.exCleared);
  eq(pr.rank, 8);
  const pr2 = M.progress(stateWith(Object.assign(winsUpTo(18, 'wds'), { 5: 'wd', EX: 'wds' })));
  ok(!pr2.legend, 'EX★3でも通常が53個なら未達成');
  eq(pr2.rank, 7);
});

test('ランク：再挑戦の敗北でランクが下がらない', function () {
  const st = stateWith(winsUpTo(3));
  const rank = M.progress(st).rank;
  st.stages['2'] = M.applyBattle(st.stages['2'], evLose(M.stage(2)), 9).record;
  eq(M.progress(st).rank, rank);
});

test('特別演出：成立条件と未表示の管理（表示済みは再表示しない）', function () {
  const pr = M.progress(stateWith(winsUpTo(6)));
  eq(M.celebrationsMet(pr), ['rank-2', 'rank-3']);
  eq(M.pendingCelebrations(pr, ['rank-2']), ['rank-3']);
  eq(M.pendingCelebrations(pr, ['rank-2', 'rank-3']), []);
});

test('特別演出：STAGE 18 の初勝利と全54★が同時に成立しても、記録はすべて確定する', function () {
  const map = winsUpTo(17, 'wds');
  const st = stateWith(map);
  const before = M.progress(st);
  st.stages['18'] = M.applyBattle(null, M.evaluate(M.stage(18), res({ winner: 0, players: [{ remaining: 4 }, { remaining: 0 }, { remaining: 0 }, { remaining: 0 }] }), 0), 7).record;
  const after = M.progress(st);
  const d = M.diffProgress(before, after, S4.STORY_ORDER);
  ok(d.allClearedNow && d.legendNow && d.exUnlockedNow);
  eq(d.rankUp, { from: 6, to: 8 });
  eq(d.newStories, ['stage18', 'ending', 'epilogue']);
  eq(d.newItems, ['case_solved']);
  eq(d.newStages, ['EX']);
  eq(M.pendingCelebrations(after, []), ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock', 'legend']);
});

test('特別演出：EX完全クリアは EX の3ミッション達成で成立', function () {
  const pr = M.progress(stateWith(Object.assign(winsUpTo(18), { EX: 'wd' })));
  ok(!pr.exPerfect);
  ok(M.progress(stateWith(Object.assign(winsUpTo(18), { EX: 'wds' }))).exPerfect);
});

/* =================== 対戦中の途中経過 =================== */

test('途中経過：人間本人の統計と公開済みの手札だけで表示し、勝利前は「達成確定」にしない', function () {
  const g = new S4.Game({ playerCount: 2, difficulty: 'basic', firstPlayer: 0, types: ['human', 'cpu'], levels: [null, '1'] });
  g.setHand(0, [1, 2, 3, 4]); g.setHand(1, [5, 6, 7, 8]);
  g.startBattle();
  g.players[0].stats.maxCombo = 3;
  g.players[0].stats.hits = 3; g.players[0].stats.attacks = 3;
  const live = M.liveStatus(M.stage(8), g, 0);
  eq(live.remaining, 4);
  eq(live.items.map(function (i) { return i.state; }), ['pending', 'holding', 'met']);
  ok(/勝利待ち/.test(live.items[2].note));
  const acc = M.liveStatus(M.stage(7), g, 0);
  ok(/途中経過/.test(acc.items[2].note) && /対戦終了まで/.test(acc.items[2].note));
  g.players[0].hand[0].revealed = true; g.players[0].hand[1].revealed = true; g.players[0].hand[2].revealed = true;
  const l2 = M.liveStatus(M.stage(18), g, 0);
  eq(l2.items[1].state, 'failed');
  eq(l2.items[2].state, 'failed');
  ok(JSON.stringify(live).indexOf('"value"') < 0, '手札の数字を含まない');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
