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
/**
 * タッグ戦の勝敗確定時のスナップショット。players は1P～4P（0・2 が BLACK、1・3 が RED）。
 * winnerTeam：勝ったチーム。teams はエンジンと同じ S4.teamResult で作る。
 */
function resTag(o) {
  const team = function (i) { return i % 2 === 0 ? 'black' : 'red'; };
  const players = o.players.map(function (p, i) {
    const s = Object.assign({ attacks: 0, hits: 0, maxCombo: 0, pairs: 0, knockouts: 0, guardSuccesses: 0, turnsPlayed: 0 }, p.stats || {});
    const rem = p.remaining == null ? 0 : p.remaining;
    return { id: i, type: i === 0 ? 'human' : 'cpu', level: i === 0 ? null : '3', teamId: team(i), remaining: rem, eliminated: p.eliminated != null ? p.eliminated : rem === 0, pairs: s.pairs, stats: s };
  });
  return {
    battleType: 'tag',
    winnerId: null,
    winnerTeamId: o.winnerTeam,
    turns: o.turns || 10,
    players: players,
    teams: ['black', 'red'].map(function (t) { return S4.teamResult(t, players, t === o.winnerTeam); })
  };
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
    // タッグ戦（9・15・18）は 2P♥（敵）・3P♣（味方）・4P♦（敵）のプレイヤー番号順。EX は Ver.2.0.1 から3人個人戦
    7: ['3', 2, 'beginner'], 8: ['3', 2, 'basic'], 9: ['2,1,3', 4, 'basic'],
    10: ['4', 2, 'beginner'], 11: ['4', 2, 'basic'], 12: ['3,4', 3, 'basic'],
    13: ['5', 2, 'beginner'], 14: ['5', 2, 'basic'], 15: ['4,3,5', 4, 'basic'],
    16: ['MAX', 2, 'beginner'], 17: ['MAX', 2, 'basic'], 18: ['MAX,5,MAX', 4, 'basic'],
    EX: ['MAX,MAX', 3, 'basic']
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

test('ステージ定義：使用する数字と場札の枚数（Ver.2.0.0 の S4.getRule）', function () {
  // [最大の数字, 場札の合計, 1人あたりの場札]
  const want = { 1: [8, 8, 4], 2: [10, 12, 6], 3: [9, 15, 5], 9: [9, 20, 5], 16: [8, 8, 4], EX: [9, 15, 5] };
  Object.keys(want).forEach(function (id) {
    const s = M.stage(id);
    const r = S4.getRule(s.playerCount, s.difficulty);
    eq([r.maxNumber, r.fieldCardCount, r.fieldCardsPerPlayer], want[id], 'rule ' + id);
  });
});

test('ステージ定義：タッグ戦は 9・15・18。人間1P♠、味方CPU 3P♣、敵CPU 2P♥・4P♦（座席を明示）', function () {
  // 指示書 §36：STAGE → [味方, 敵2P, 敵4P]（Ver.2.0.1：EX はタッグ戦ではない）
  const want = { 9: ['1', '2', '3'], 15: ['3', '4', '5'], 18: ['5', 'MAX', 'MAX'] };
  S4.MISSION_STAGES.forEach(function (s) {
    const tag = Object.prototype.hasOwnProperty.call(want, String(s.id));
    eq(M.isTag(s), tag, 'tag ' + s.id);
    eq(s.battleType, tag ? 'tag' : (s.playerCount === 2 ? 'duel' : 'free'), 'battleType ' + s.id);
    if (!tag) { eq(s.seats, null); return; }
    const w = want[s.id];
    eq(s.seats.map(function (x) { return [x.id, x.type, x.team, x.role]; }),
      [[0, 'human', 'black', 'self'], [1, 'cpu', 'red', 'enemy'], [2, 'cpu', 'black', 'ally'], [3, 'cpu', 'red', 'enemy']], 'seats ' + s.id);
    eq(M.allySeat(s).level, w[0], 'ally ' + s.id);
    eq([s.seats[1].level, s.seats[3].level], [w[1], w[2]], 'enemies ' + s.id);
    eq(M.teamIdOf(s, 0), 'black');
    // 座席とエンジンのチーム定義が一致し、ラインナップのレベルがプレイヤー番号どおり
    s.seats.forEach(function (x) { ok(S4.getTeam(x.team).members.indexOf(x.id) >= 0, 'team member ' + s.id + '/' + x.id); });
    const lu = S4.buildLineup({ mode: 'cpu', playerCount: 4, names: ['YOU'], levels: M.levelsOf(s) });
    eq(lu.map(function (p) { return p.level; }), [null, w[1], w[0], w[2]], 'lineup ' + s.id);
    eq(S4.suitFor(4, 2).key, 'club', '味方は♣');
  });
  // 個人戦は従来どおり [null, 2P, 3P]
  eq(M.levelsOf(M.stage(12)), [null, '3', '4']);
});

test('ステージ定義：各ステージに特別ミッションが1つ（種類・目標値が指示書どおり）', function () {
  const want = {
    // Ver.2.0.2：5＝50％・7＝55％・9＝チーム4回・11＝60％・13＝2 COMBO・14＝65％・16＝70％／Ver.2.1.0：EX＝4 COMBO
    1: 'hits2', 2: 'maxCombo2', 3: 'hits3', 4: 'pairs1', 5: 'accuracy50', 6: 'hits4', 7: 'accuracy55', 8: 'maxCombo2', 9: 'teamHits4',
    10: 'pairs1', 11: 'accuracy60', 12: 'knockouts1', 13: 'maxCombo2', 14: 'accuracy65', 15: 'teamKnockouts2', 16: 'accuracy70', 17: 'maxCombo3',
    18: 'teamMaxCombo3', EX: 'maxCombo4'
  };
  S4.MISSION_STAGES.forEach(function (s) {
    eq(s.specialMission.type + s.specialMission.target, want[s.id], 'special ' + s.id);
    eq(M.missionList(s).length, 3);
    ok(M.specialText(s.specialMission).length > 0);
  });
  ok(/3回以上/.test(M.specialText(SP(7))) && /55％以上/.test(M.specialText(SP(7))), 'accuracy text');
  eq(M.specialText(SP(5)), '3回以上攻撃し、そのうち半分以上を当てて勝利する');
  eq(M.specialText(SP(9)), 'チームで攻撃に4回以上成功して勝利する');
  eq(M.specialText(SP(11)), '3回以上攻撃し、そのうち60％以上を当てて勝利する');
  eq(M.specialText(SP(13)), '2 COMBO以上を出して勝利する');
  eq(M.specialText(SP(14)), '3回以上攻撃し、そのうち65％以上を当てて勝利する');
  eq(M.specialText(SP(16)), '3回以上攻撃し、そのうち70％以上を当てて勝利する');
  eq(M.specialText(SP(12)), '自分の攻撃でCPUを1人以上倒して勝利する');
  eq(M.specialText(SP('EX')), '4 COMBO以上を出して勝利する');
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
  const r = function (c, id) { return M.evaluate(M.stage(id || 8), res({ winner: 0, players: [{ remaining: 1, stats: { maxCombo: c } }, { remaining: 0 }] }), 0); };
  // STAGE 8（2 COMBO 以上）
  ok(!r(0).missions.special && !r(1).missions.special && r(2).missions.special && r(3).missions.special);
  // STAGE 17（3 COMBO 以上・維持）
  ok(!r(2, 17).missions.special && r(3, 17).missions.special);
});

test('判定：獲得ペア数（pairs。スナップショットの pairs を使う）', function () {
  const r = function (n) { return M.evaluate(M.stage(4), res({ winner: 0, players: [{ remaining: 1, stats: { pairs: n } }, { remaining: 0 }] }), 0); };
  ok(!r(0).missions.special && r(1).missions.special);
});

test('判定：攻撃成功率（回数で比較し、丸めた表示値は使わない）', function () {
  const r = function (hits, attacks, id) { return M.evaluate(M.stage(id || 7), res({ winner: 0, players: [{ remaining: 1, stats: { hits: hits, attacks: attacks } }, { remaining: 0 }] }), 0).missions.special; };
  // STAGE 7（Ver.2.0.2：55％以上）
  ok(r(11, 20), '55% ちょうど');
  ok(!r(109, 200), '54.5%（丸めると55%）は未達成');
  ok(!r(1, 3), '33.3%');
  // STAGE 16（70％以上）
  ok(r(7, 10, 16), '70% ちょうど');
  ok(!r(139, 200, 16), '69.5%（丸めると70%）');
  // STAGE 14（Ver.2.0.2：65％以上・最低3回）
  [[2, 2, false], [2, 3, true], [3, 3, true], [3, 4, true], [2, 4, false], [3, 5, false], [4, 6, true]].forEach(function (c) {
    eq(r(c[0], c[1], 14), c[2], 'STAGE 14 ' + c[0] + '/' + c[1]);
  });
  ok(!r(129, 200, 14), '64.5%（丸めると65%）は未達成');
  // STAGE 11（60％）・STAGE 5（50％）
  ok(r(3, 5, 11) && !r(59, 100, 11), 'STAGE 11 60%');
  ok(r(2, 4, 5), '50% ちょうど');
  ok(!r(49, 100, 5), '49%');
  ok(M.accuracyMet(2, 3, 60) && !M.accuracyMet(1, 2, 50));
});

test('判定：攻撃回数3回未満では成功率ミッションを達成しない（攻撃0回も未達成）', function () {
  const r = function (hits, attacks) { return M.evaluate(M.stage(5), res({ winner: 0, players: [{ remaining: 1, stats: { hits: hits, attacks: attacks } }, { remaining: 0 }] }), 0).missions.special; };
  ok(!r(2, 2), '100% だが2回');
  ok(!r(0, 0), '0回');
  ok(r(3, 3));
});

test('判定：撃破人数（knockouts）', function () {
  const r = function (k) { return M.evaluate(M.stage(12), res({ winner: 0, players: [{ remaining: 1, stats: { knockouts: k } }, { remaining: 0 }, { remaining: 0 }] }), 0).missions.special; };
  ok(!r(0) && r(1) && r(2));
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

test('判定：PERFECT WIN（勝敗確定時に4枚とも裏向き。Ver.2.0.0 では使用ステージなし・判定は維持）', function () {
  const pw = Object.assign({}, M.stage(17), { specialMission: { type: 'perfectWin', target: 1 } });
  const r = function (rem, win) { return M.evaluate(pw, res({ winner: win == null ? 0 : win, players: [{ remaining: rem }, { remaining: 0 }] }), 0); };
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
      if (M.isTag(st)) {
        // タッグ戦：自チーム（BLACK）の勝敗・チームの残り手札合計・チームの統計で判定
        const team = g.result.teams.find(function (t) { return t.id === 'black'; });
        eq(ev.won, g.result.winnerTeamId === 'black');
        eq(ev.remainingCards, team.remainingCards);
        eq(team.remainingCards, g.result.players[0].remaining + g.result.players[2].remaining);
        eq(ev.missions.defense, ev.won && team.remainingCards >= S4.MISSION_DEFENSE_TARGETS.tag);
        eq(ev.missions.special, ev.won && M.specialMet(st.specialMission, me, team));
        eq(ev.stats.hits, g.result.players[0].stats.hits + g.result.players[2].stats.hits);
      } else {
        eq(ev.won, g.result.winnerId === 0);
        eq(ev.missions.defense, ev.won && me.remaining >= 2);
        eq(ev.missions.special, ev.won && M.specialMet(st.specialMission, me));
      }
    }
  });
});

/* =================== タッグ戦（Ver.2.0.0 §38・§39） =================== */

test('タッグ戦：ミッション文言はチーム単位（勝利・防御3枚・特別）', function () {
  eq(M.missionList(M.stage(9)).map(function (m) { return m.text; }), ['チームで勝利する', 'チームの手札を3枚以上残して勝利する', 'チームで攻撃に4回以上成功して勝利する']);
  ok(/チームの攻撃で相手を2人倒して勝利する/.test(M.specialText(SP(15))));
  ok(/チームで3 COMBO以上/.test(M.specialText(SP(18))));
  eq(M.missionList(M.stage('EX')).map(function (m) { return m.text; }), ['勝利する', '手札を2枚以上残して勝利する', '4 COMBO以上を出して勝利する'], 'EX は個人戦の文言');
  eq(M.defenseMin(M.stage(9)), 3);
  eq(M.defenseMin(M.stage('EX')), 2);
  eq(S4.MISSION_DEFENSE_TARGETS, { individual: 2, tag: 3 });
  eq(M.defenseMin(M.stage(8)), 2);
  eq(M.missionList(M.stage(8))[0].text, '勝利する', '個人戦は従来どおり');
});

test('タッグ戦：人間が脱落していても味方が勝てば勝利ミッション達成', function () {
  const ev = M.evaluate(M.stage(9), resTag({ winnerTeam: 'black', players: [{ remaining: 0, eliminated: true }, { remaining: 0 }, { remaining: 2 }, { remaining: 0 }] }), 0);
  eq(ev.won, true);
  eq(ev.missions.win, true);
  eq(ev.selfEliminated, true);
  eq(ev.remainingCards, 2);
  eq(ev.missions.defense, false, 'チーム合計2枚 < 3');
});

test('タッグ戦：防御ミッションはチームの残り手札合計（Ver.2.0.1：3枚で達成・2枚で未達成。9・15・18 で共通）', function () {
  [9, 15, 18].forEach(function (id) {
    const d = function (a, b) { return M.evaluate(M.stage(id), resTag({ winnerTeam: 'black', players: [{ remaining: a }, { remaining: 0 }, { remaining: b }, { remaining: 0 }] }), 0).missions.defense; };
    ok(d(2, 1) && d(3, 0) && d(0, 3) && d(4, 4), 'achieved ' + id);
    ok(!d(1, 1) && !d(2, 0) && !d(0, 2), 'not achieved ' + id);
  });
});

test('タッグ戦：チームが敗北すると条件を満たしていても★なし', function () {
  const ev = M.evaluate(M.stage(9), resTag({ winnerTeam: 'red', players: [{ remaining: 0, stats: { hits: 5 } }, { remaining: 3 }, { remaining: 0, stats: { hits: 4 } }, { remaining: 2 }] }), 0);
  eq(ev.won, false);
  eq(ev.missions, { win: false, defense: false, special: false });
  eq(ev.conditions.special, true, '条件そのものは達成（参考表示用）');
  eq(ev.stars, 0);
});

test('タッグ戦：特別ミッションはチームの合計（teamHits・teamMaxCombo・teamKnockouts・teamRemainingCards）', function () {
  const sp = function (id, me, ally, rem) {
    return M.evaluate(typeof id === 'object' ? id : M.stage(id), resTag({ winnerTeam: 'black', players: [Object.assign({ remaining: 1 }, me), { remaining: 0 }, Object.assign({ remaining: rem == null ? 1 : rem }, ally), { remaining: 0 }] }), 0).missions.special;
  };
  // STAGE 9：チームの攻撃成功4回以上（Ver.2.0.2）
  ok(sp(9, { stats: { hits: 3 } }, { stats: { hits: 1 } }) && !sp(9, { stats: { hits: 2 } }, { stats: { hits: 1 } }));
  // STAGE 15：チームで敵を2人撃破
  ok(sp(15, { stats: { knockouts: 1 } }, { stats: { knockouts: 1 } }) && !sp(15, { stats: { knockouts: 1 } }, {}));
  // STAGE 18：メンバーの最大コンボの最大値が3以上（合計ではない）
  ok(sp(18, { stats: { maxCombo: 1 } }, { stats: { maxCombo: 3 } }) && !sp(18, { stats: { maxCombo: 2 } }, { stats: { maxCombo: 2 } }));
  // teamRemainingCards（Ver.2.0.1 で使用ステージはないが判定は維持）：チームの裏向きカード合計6枚以上
  const remSt = Object.assign({}, M.stage(18), { specialMission: { type: 'teamRemainingCards', target: 6 } });
  ok(sp(remSt, { remaining: 4 }, {}, 2) && !sp(remSt, { remaining: 4 }, {}, 1));
  // 敵チームの統計は使わない
  const ev = M.evaluate(M.stage(9), resTag({ winnerTeam: 'black', players: [{ remaining: 1, stats: { hits: 1 } }, { remaining: 0, stats: { hits: 9 } }, { remaining: 1 }, { remaining: 0, stats: { hits: 9 } }] }), 0);
  eq(ev.missions.special, false);
});

test('タッグ戦：敵がペナルティで脱落しても撃破数に含めない（実際のエンジン）', function () {
  const g = new S4.Game({ playerCount: 4, difficulty: 'basic', firstPlayer: 0, types: ['human', 'cpu', 'cpu', 'cpu'], levels: [null, '1', '1', '1'], rng: S4.CPU.seededRng(5) });
  [0, 1, 2, 3].forEach(function (i) { g.setHand(i, [1, 2, 3, 4]); });
  g.startBattle();
  g.players[1].hand.forEach(function (c) { c.revealed = true; });
  g._checkEliminations('penalty', 1);
  ok(g.players[1].eliminated);
  const t = S4.teamResult('black', g.players);
  eq(t.stats.knockouts, 0, 'ペナルティは撃破に数えない');
  g.players[3].hand.forEach(function (c) { c.revealed = true; });
  g._checkEliminations('attack', 2);
  eq(S4.teamResult('black', g.players).stats.knockouts, 1, '味方の攻撃による撃破は数える');
});

test('タッグ戦：人間の脱落だけでは敗北を確定しない（evaluateElimination は null）', function () {
  const g = new S4.Game({ playerCount: 4, difficulty: 'basic', firstPlayer: 0, types: ['human', 'cpu', 'cpu', 'cpu'], levels: [null, '1', '1', '1'] });
  [0, 1, 2, 3].forEach(function (i) { g.setHand(i, [1, 2, 3, 4]); });
  g.startBattle();
  eq(M.evaluateElimination(M.stage(9), g, 0), null);
  ok(M.evaluateElimination(M.stage(12), new S4.Game({ playerCount: 3, difficulty: 'basic', types: ['human', 'cpu', 'cpu'], levels: [null, '3', '4'] }), 0), '個人戦は従来どおり');
});

test('タッグ戦：途中経過はチームの公開情報だけ（自分・味方・チームの残り手札とチーム統計）', function () {
  const g = new S4.Game({ playerCount: 4, difficulty: 'basic', firstPlayer: 0, types: ['human', 'cpu', 'cpu', 'cpu'], levels: [null, '2', '1', '3'] });
  [0, 1, 2, 3].forEach(function (i) { g.setHand(i, [1, 2, 3, 4]); });
  g.startBattle();
  g.players[0].stats.hits = 2; g.players[2].stats.hits = 3; g.players[2].stats.maxCombo = 2;
  g.players[1].stats.hits = 9; // 敵の統計は数えない
  g.players[2].hand[0].revealed = true;
  const live = M.liveStatus(M.stage(9), g, 0);
  eq([live.remaining, live.allyRemaining, live.teamRemaining], [4, 3, 7]);
  eq(live.teamStats.hits, 5);
  eq(live.teamStats.maxCombo, 2);
  eq(live.items.map(function (i) { return i.state; }), ['pending', 'holding', 'met']);
  ok(JSON.stringify(live).indexOf('"value"') < 0, '手札の数字を含まない');
  // 人間が脱落しても味方が生存していれば勝利ミッションは未確定
  g.players[0].hand.forEach(function (c) { c.revealed = true; });
  g.players[0].eliminated = true;
  const l2 = M.liveStatus(M.stage(9), g, 0);
  eq(l2.items[0].state, 'pending');
  ok(/味方が戦っています/.test(l2.items[0].note));
  g.players[2].eliminated = true;
  eq(M.liveStatus(M.stage(9), g, 0).items[0].state, 'failed');
});

test('タッグ戦：記録の最大残り手札はチーム合計（8枚まで保存できる）', function () {
  const ev = M.evaluate(M.stage(18), resTag({ winnerTeam: 'black', players: [{ remaining: 4, stats: { maxCombo: 3 } }, { remaining: 0 }, { remaining: 4 }, { remaining: 0 }] }), 0);
  eq(ev.missions, { win: true, defense: true, special: true });
  const rec = M.applyBattle(null, ev, 1).record;
  eq(rec.bestRecords.maxRemainingOnWin, 8);
  const s = S4.MissionStorage.sanitize({ stages: { 18: rec, 1: Object.assign({}, rec) } });
  eq(s.stages['18'].bestRecords.maxRemainingOnWin, 8);
  eq(s.stages['1'].bestRecords.maxRemainingOnWin, null, '個人戦は4枚まで');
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

test('アイテム：レジェンドダイヤは通常ステージの★54個で獲得（EXの★・EXのクリアは関係しない）', function () {
  const item = S4.MISSION_ITEMS[S4.MISSION_ITEMS.length - 1];
  eq([item.id, item.name, item.icon, item.text], ['legend_diamond', 'レジェンドダイヤ', '💎', 'すべてのミッションを達成した伝説の探偵の証。']);
  eq(S4.MISSION_ITEMS[S4.MISSION_ITEMS.length - 2].id, 'extra_trophy', '「究極の推理戦の証」の次');
  const map = {};
  for (let i = 1; i <= 18; i++) map[i] = 'wds';
  const full = stateWith(map);
  eq([M.progress(full).items.legend_diamond, M.progress(full).items.extra_trophy], [true, false]);
  eq(M.progress(full).clueTotal, 4);
  map[7] = 'wd';
  map.EX = 'wds';
  const less = stateWith(map);
  eq([M.progress(less).items.legend_diamond, M.progress(less).items.extra_trophy], [false, true], '★53個＋EX');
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
  st.stages['18'] = M.applyBattle(null, M.evaluate(M.stage(18), resTag({ winnerTeam: 'black', players: [{ remaining: 4, stats: { maxCombo: 3 } }, { remaining: 0 }, { remaining: 4 }, { remaining: 0 }] }), 0), 7).record;
  eq(st.stages['18'].missions, { win: true, defense: true, special: true });
  const after = M.progress(st);
  const d = M.diffProgress(before, after, S4.STORY_ORDER);
  ok(d.allClearedNow && d.legendNow && d.exUnlockedNow);
  eq(d.rankUp, { from: 6, to: 8 });
  eq(d.newStories, ['stage18', 'ending', 'epilogue']);
  eq(d.newItems, ['case_solved', 'legend_diamond']);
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
  ok(live.items.every(function (i) { return !/達成確定|獲得/.test(i.note); }));
  const acc = M.liveStatus(M.stage(7), g, 0);
  ok(/ここまで/.test(acc.items[2].note) && /対戦が終わるまで/.test(acc.items[2].note));
  g.players[0].hand[0].revealed = true; g.players[0].hand[1].revealed = true; g.players[0].hand[2].revealed = true;
  const pw = Object.assign({}, M.stage(8), { specialMission: { type: 'perfectWin', target: 1 } });
  const l2 = M.liveStatus(pw, g, 0);
  eq(l2.items[1].state, 'failed');
  eq(l2.items[2].state, 'failed');
  ok(JSON.stringify(live).indexOf('"value"') < 0, '手札の数字を含まない');
});

/* ---------- Ver.2.0.1：EX は3人個人戦（追加修正指示 §12） ---------- */
function exGame(seed, types) {
  const st = M.stage('EX');
  return new S4.Game({ playerCount: st.playerCount, difficulty: st.difficulty, firstPlayer: st.firstPlayer, types: types || ['human', 'cpu', 'cpu'], levels: M.levelsOf(st), rng: S4.CPU.seededRng(seed), now: function () { return 0; } });
}
test('EX（2.0.1）：3人個人戦・♠♥♦・1～9・場札15枚・CPU Lv.MAX ×2・先攻ランダム・タッグ戦の処理なし', function () {
  const st = M.stage('EX');
  ok(!M.isTag(st) && !st.seats, 'タッグ戦の座席定義がない');
  eq(st.firstPlayer, 'random');
  const g = exGame(11);
  eq(g.players.map(function (p) { return p.suit; }), ['spade', 'heart', 'diamond']);
  eq(g.players.map(function (p) { return p.level; }), [null, 'MAX', 'MAX']);
  eq(g.rule.numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  eq(g.rule.fieldCardCount, 15);
  ok(g.rule.battleType !== 'tag' && g.players.every(function (p) { return !p.teamId; }), 'チームなし');
  ok(!g.isTeammate(0, 1) && !g.isTeammate(1, 2) && !g.isTeammate(0, 2), '味方関係なし');
  const firsts = {};
  for (let s = 1; s <= 30; s++) firsts[exGame(s).firstPlayerIndex] = true;
  eq(Object.keys(firsts).sort(), ['0', '1', '2'], '先攻はランダム（3人とも先攻になりうる）');
});
test('EX（2.0.1）：CPU同士も互いに攻撃できる（Lv.MAX ×3 の自動対戦で 2P↔3P の攻撃が起きる）', function () {
  let cpuVsCpu = 0;
  for (let s = 1; s <= 20 && !cpuVsCpu; s++) {
    const levels = ['MAX'].concat(M.levelsOf(M.stage('EX')).slice(1));
    const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 'random', types: ['cpu', 'cpu', 'cpu'], levels: levels, rng: S4.CPU.seededRng(s), now: function () { return 0; } });
    const cpus = S4.CPU.setupCpus(g, levels, s * 31 + 7);
    g.startBattle();
    new S4.CpuDriver(g, cpus).runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
    g.publicLog.forEach(function (e) { if (e.type === 'attack' && e.attacker !== 0 && e.defender !== 0) cpuVsCpu++; });
  }
  ok(cpuVsCpu > 0, 'CPU どうしの攻撃 ' + cpuVsCpu);
});
test('EX（2.1.0）：防御は自分の手札2枚以上、特別は自分の4 COMBO以上（CPUのコンボは含めない）', function () {
  const judge = function (winner, remaining, combo) {
    return M.evaluate(M.stage('EX'), res({ winner: winner, players: [{ remaining: remaining, stats: { maxCombo: combo, knockouts: 2 } }, { remaining: winner ? 4 : 0, stats: { maxCombo: 6 } }, { remaining: 0, stats: { maxCombo: 5 } }] }), 0);
  };
  eq([judge(0, 2, 4).missions, judge(0, 2, 4).stars], [{ win: true, defense: true, special: true }, 3]);
  eq(judge(0, 1, 3).missions, { win: true, defense: false, special: false }, '自分は3 COMBO・手札1枚');
  eq(judge(1, 0, 5).missions, { win: false, defense: false, special: false }, '敗北では★なし');
});
/** 特別ミッションの種類 doubleKnockout（今のステージでは使っていない）を、EX の対戦で確かめるための定義 */
const DKO_STAGE = Object.assign({}, M.stage('EX'), { specialMission: { type: 'doubleKnockout', target: 1 } });
test('種類 doubleKnockout：同じターンの攻撃で2人を脱落させたときだけ達成（コンボ・撃破数では達成しない）', function () {
  const st = DKO_STAGE;
  const ko = function (id, turn, by, cause) { return { playerId: id, turn: turn, cause: cause || 'attack', by: by }; };
  const judge = function (order, remaining, winner) {
    const r = res({ winner: winner || 0, players: [{ remaining: winner ? 0 : remaining, stats: { maxCombo: 5, knockouts: 2 } }, { remaining: winner === 1 ? 4 : 0 }, { remaining: 0 }] });
    r.eliminationOrder = order;
    return M.evaluate(st, r, 0);
  };
  const r1 = judge([ko(1, 8, 0), ko(2, 8, 0)], 2);
  eq([r1.missions, r1.stars], [{ win: true, defense: true, special: true }, 3]);
  eq(judge([ko(1, 8, 0), ko(2, 8, 0)], 1).missions, { win: true, defense: false, special: true }, '手札1枚は防御だけ未達成');
  eq(judge([ko(1, 5, 0), ko(2, 8, 0)], 2).missions.special, false, '別のターンの撃破（コンボ・撃破数が足りていても未達成）');
  eq(judge([ko(1, 8, 2), ko(2, 8, 0)], 2).missions.special, false, 'ほかのCPUによる撃破は数えない');
  eq(judge([ko(1, 8, 1, 'penalty'), ko(2, 8, 0)], 2).missions.special, false, 'ペナルティでの脱落は数えない');
  eq(judge([ko(2, 6, 1), ko(0, 8, 1)], 0, 1).missions, { win: false, defense: false, special: false }, '敗北では★なし');
  ok(!r1.tag, 'タッグ戦の判定を使わない');
});
test('種類 doubleKnockout：対戦中のミッション確認（挑戦中 → 1人目を撃破 → 達成／別のターンに脱落したら達成不可）', function () {
  const g = exGame(7);
  g.startBattle();
  const sp = function () { return M.liveStatus(DKO_STAGE, g, 0).items[2]; };
  eq([sp().text, sp().state], ['DOUBLE KNOCKOUTを達成する', 'pending']);
  ok(/0／2人/.test(sp().note));
  g.eliminationOrder.push({ playerId: 1, turn: g.turnCount, cause: 'attack', by: 0 });
  ok(sp().state === 'pending' && /1／2人/.test(sp().note), sp().note);
  g.eliminationOrder.push({ playerId: 2, turn: g.turnCount, cause: 'attack', by: 0 });
  eq(sp().state, 'met');
  g.eliminationOrder.pop();
  g.turnCount++;
  ok(sp().state === 'failed' && /達成できません/.test(sp().note), sp().note);
});
test('種類 doubleKnockout：自動対戦で、エンジンの DOUBLE KNOCKOUT と特別ミッションの判定が一致する', function () {
  let met = 0;
  for (let s = 1; s <= 150; s++) {
    const levels = ['MAX', 'MAX', 'MAX'];
    const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 'random', types: ['cpu', 'cpu', 'cpu'], levels: levels, rng: S4.CPU.seededRng(s), now: function () { return 0; } });
    let dko = false;
    const orig = g.confirmAttack;
    g.confirmAttack = function () { const r = orig.apply(g, arguments); if (r && r.ok && r.doubleKnockout && r.attacker === 0) dko = true; return r; };
    const cpus = S4.CPU.setupCpus(g, levels, s * 31 + 7);
    g.startBattle();
    new S4.CpuDriver(g, cpus).runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
    if (g.phase !== S4.GAME_PHASE.GAME_OVER) continue;
    const ev = M.evaluate(DKO_STAGE, g.result, 0);
    eq(ev.missions.special, dko, 'seed ' + s);
    if (dko) { met++; ok(ev.won, '達成すると必ず勝利'); }
  }
  ok(met > 0, '達成した対戦 ' + met);
});
test('EX（2.0.1）：人間が脱落した時点でミッションの敗北が確定する（個人戦の扱い）', function () {
  const g = exGame(7);
  const ev = M.evaluateElimination(M.stage('EX'), g, 0);
  ok(ev && ev.missions.win === false && ev.stars === 0, '脱落で敗北確定');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
