/* SECRET 4 - 累積プレイ記録の集計（records.js、Ver.2.2.0）の自動テスト（Node.js）
 * 実行: node tests/records.test.js
 * 実際のゲームエンジンで局面を作り、本人・チームの成果が正しく集計されること、二重に加算されないことを確認する。
 */
'use strict';
const C = require('./records-common.js');
const { S4, P, test, eq, ok, newGame, attack, finishOff, reveal, penalty } = C;
const R = S4.Records;
const X = S4.Achievements.emptyContext();
const total = (...ds) => ds.reduce((r, d) => R.apply(r, d), R.empty());

/* ---------- 基本の加算 ---------- */

test('初期状態の累積記録はすべて0', function () {
  const flat = [];
  (function walk(o) { Object.keys(o).forEach((k) => (typeof o[k] === 'object' ? walk(o[k]) : flat.push(o[k]))); })(R.empty());
  eq(flat.length, 25);
  ok(flat.every((v) => v === 0));
});

test('保存する項目に、総対戦数・敗北数・勝率・失敗数などがない', function () {
  const text = JSON.stringify(S4.RecordsStorage.emptyState());
  ['loss', 'games', 'battles', 'rate', 'accuracy', 'attacks', 'miss', 'streak', 'history', 'time', 'name', 'hand'].forEach((w) => ok(!new RegExp(w, 'i').test(text), w));
});

test('2人対戦の勝利：勝利数・形式別・CPU別・攻撃成功・コンボ・撃破', function () {
  const g = newGame(['3']);
  finishOff(g, 0, 1);
  const d = R.evaluate(g, 0);
  eq([d.won, d.format, d.duelCpu, d.hits, d.maxCombo, d.knockouts], [true, 'duel', '3', 4, 4, 1]);
  const r = total(d, d);
  eq(r.wins, 2);
  eq(r.winsByFormat, { duel: 2, triple: 0, tag: 0 });
  eq(r.duelWinsByCpu, { 1: 0, 2: 0, 3: 2, 4: 0, 5: 0, MAX: 0 });
  eq([r.totalHits, r.maxCombo, r.totalKnockouts], [8, 4, 2]);
});

test('CPUレベル別の勝利数：6レベルすべて', function () {
  R.CPU_LEVELS.forEach((lv) => {
    const g = newGame([lv]);
    finishOff(g, 0, 1);
    const r = total(R.evaluate(g, 0));
    R.CPU_LEVELS.forEach((k) => eq(r.duelWinsByCpu[k], k === lv ? 1 : 0, lv + '/' + k));
  });
});

test('3人対戦の勝利：3人の勝利数に加算し、CPU別（1対1）には加算しない', function () {
  const g = newGame(['MAX', '2']);
  finishOff(g, 0, 1);
  eq(R.evaluate(g, 0), null, '決着前');
  finishOff(g, 0, 2);
  const r = total(R.evaluate(g, 0));
  eq([r.wins, r.winsByFormat.triple, r.winsByFormat.duel], [1, 1, 0]);
  ok(Object.values(r.duelWinsByCpu).every((v) => v === 0));
  eq(r.maxCombo, 8, '最高コンボは8まで');
});

test('タッグ戦の勝利：1勝として加算し、CPU別には加算しない', function () {
  const g = newGame(['2', '1', '3']);
  finishOff(g, 0, 1);
  finishOff(g, 0, 3);
  const r = total(R.evaluate(g, 0));
  eq([r.wins, r.winsByFormat.tag], [1, 1]);
  ok(Object.values(r.duelWinsByCpu).every((v) => v === 0));
});

test('最高コンボ：過去の最高値を下回らない・8を超えない', function () {
  const d = (n) => Object.assign(R.evaluate((() => { const g = newGame(['1']); finishOff(g, 0, 1); return g; })(), 0), { maxCombo: n });
  eq(total(d(5), d(2)).maxCombo, 5);
  eq(total(d(5), d(8)).maxCombo, 8);
  eq(total(d(99)).maxCombo, 8);
});

test('ペア・ガード：エンジンの統計どおり。ガードの獲得だけではガード成功に数えない', function () {
  const g = newGame(['1']);
  eq(g.phase, P.MEMORY_FIRST);
  const a = g.center.find((s) => g.center.some((t) => t.ownerId !== s.ownerId && t.card.value === s.card.value));
  const b = g.center.find((t) => t.ownerId !== a.ownerId && t.card.value === a.card.value);
  g.flipCenter(a.index); g.flipCenter(b.index); g.resolveMemory();
  ok(g.players[0].guardActive, 'ガードを獲得');
  reveal(g, 1, 3);
  const before = total(Object.assign(R.evaluate((() => { const h = newGame(['1']); finishOff(h, 0, 1); return h; })(), 0)));
  eq(before.totalGuardBlocks, 0);
  // ガードで防ぐ
  attack(g, 0, 1, false);
  eq(g.phase, P.TURN_END, 'ガードで防いでターン終了');
  eq(g.players[0].stats.guardSuccesses, 1);
  finishOff(g, 0, 1);
  const d = R.evaluate(g, 0);
  eq([d.pairs, d.guardBlocks, d.hits], [1, 1, 1]);
});

test('ガードを得て最初の攻撃に成功した場合、ガード成功は0回', function () {
  const g = newGame(['1']);
  g.players[0].guardActive = true;
  finishOff(g, 0, 1);
  eq(R.evaluate(g, 0).guardBlocks, 0);
});

test('相手が自分のペナルティで脱落しても、撃破人数には含めない', function () {
  const g = newGame(['1']);
  reveal(g, 1, 3);
  penalty(g, 1, 0);
  eq(g.phase, P.GAME_OVER);
  const d = R.evaluate(g, 0);
  eq([d.won, d.knockouts, d.hits], [true, 0, 0]);
});

/* ---------- 勝利できなかった対戦 ---------- */

test('2人対戦で勝てなかった場合も、成功だけを加算する（勝利数・特別勝利は変わらない）', function () {
  const g = newGame(['MAX']);
  attack(g, 0, 1);
  attack(g, 0, 1);
  g.players[0].stats.pairs = 2;
  g.players[0].stats.guardSuccesses = 1;
  finishOff(g, 1, 0);
  const d = R.evaluate(g, 0);
  eq(d.won, false);
  const base = total((() => { const h = newGame(['1']); finishOff(h, 0, 1); return R.evaluate(h, 0); })());
  const r = R.apply(JSON.parse(JSON.stringify(base)), d);
  eq(r.wins, base.wins);
  eq(r.winsByFormat, base.winsByFormat);
  eq(r.duelWinsByCpu, base.duelWinsByCpu);
  eq(r.specials, base.specials);
  eq(r.challenges, base.challenges);
  eq([r.totalHits, r.totalPairs, r.totalGuardBlocks, r.maxCombo], [base.totalHits + 2, base.totalPairs + 2, base.totalGuardBlocks + 1, 4]);
});

test('3人対戦：本人が脱落した時点で確定し、その後のCPUどうしの結果は影響しない', function () {
  const g = newGame(['1', '2']);
  attack(g, 0, 1);
  finishOff(g, 2, 0);
  ok(!g.result);
  const d1 = R.evaluate(g, 0);
  eq([d1.won, d1.hits, d1.maxCombo], [false, 1, 1]);
  finishOff(g, 2, 1);
  eq(g.phase, P.GAME_OVER);
  eq(R.evaluate(g, 0), d1, '決着後も同じ内容');
});

test('3人対戦：本人のペナルティで脱落した場合も、その時点で確定する', function () {
  const g = newGame(['1', '2']);
  reveal(g, 0, 3);
  penalty(g, 0, 1);
  ok(g.players[0].eliminated && !g.result);
  eq(R.evaluate(g, 0).won, false);
});

/* ---------- タッグ戦 ---------- */

test('タッグ戦：人間が脱落しても味方が生存していれば確定しない。チームが勝てば勝利・TEAM COMEBACK', function () {
  const g = newGame(['2', '1', '3']);
  finishOff(g, 1, 0);
  ok(g.players[0].eliminated);
  eq(R.evaluate(g, 0), null);
  finishOff(g, 2, 1);
  eq(R.evaluate(g, 0), null);
  finishOff(g, 2, 3);
  const d = R.evaluate(g, 0);
  eq([d.won, d.specials.teamComeback], [true, 1]);
  eq([d.hits, d.maxCombo, d.knockouts, d.specials.doubleKnockout], [0, 0, 0, 0], '味方CPUの成果は本人の記録に入れない');
});

test('タッグ戦：味方CPUの攻撃・コンボ・ペア・ガード・撃破を本人の記録に加算しない', function () {
  const g = newGame(['2', '1', '3']);
  attack(g, 0, 1);
  attack(g, 0, 1); // 本人は2 COMBO
  g.players[2].stats.pairs = 3;
  g.players[2].stats.guardSuccesses = 2;
  finishOff(g, 2, 3); // 味方が4 COMBO
  finishOff(g, 2, 1);
  const d = R.evaluate(g, 0);
  eq([d.won, d.hits, d.maxCombo, d.pairs, d.guardBlocks, d.knockouts], [true, 2, 2, 0, 0, 0]);
});

test('タッグ戦：敗北したときも本人の成功は加算し、勝利数は変わらない', function () {
  const g = newGame(['2', '1', '3']);
  attack(g, 0, 1);
  finishOff(g, 1, 0);
  finishOff(g, 1, 2);
  const r = total(R.evaluate(g, 0));
  eq([r.wins, r.winsByFormat.tag, r.totalHits, r.specials.teamComeback], [0, 0, 1, 0]);
});

/* ---------- 特別勝利 ---------- */

test('PERFECT WIN・GIANT KILLING・MAXへのPERFECT WIN を同時に満たせば、それぞれ加算する', function () {
  const g = newGame(['MAX']);
  finishOff(g, 0, 1);
  eq(S4.Special.evaluate(g.result, { solo: true }).main, 'perfect', '主演出は1種類');
  const r = total(R.evaluate(g, 0));
  eq([r.wins, r.winsByFormat.duel, r.duelWinsByCpu.MAX], [1, 1, 1]);
  eq([r.specials.perfectWin, r.specials.giantKilling, r.specials.miracleWin, r.challenges.perfectVsMaxWins], [1, 1, 0, 1]);
});

test('MAXへのPERFECT WIN（真の完全勝利）：基本ルールだけ。初心者ルールでも、ほかの記録は数える', function () {
  [['basic', 1], ['beginner', 0]].forEach(([rule, n]) => {
    const g = newGame(['MAX'], rule);
    finishOff(g, 0, 1);
    const r = total(R.evaluate(g, 0));
    eq([r.duelWinsByCpu.MAX, r.specials.perfectWin, r.challenges.perfectVsMaxWins], [1, 1, n], rule);
    eq(S4.Achievements.newlyMet(r, undefined, []).indexOf('H04') >= 0, n === 1, rule + ' H04');
  });
});

test('PERFECT WIN：1枚でも公開されていれば数えない／MIRACLE WIN：残り1枚だけ', function () {
  [[0, 1, 0], [1, 0, 0], [2, 0, 0], [3, 0, 1]].forEach(([opened, perfect, miracle]) => {
    const g = newGame(['1']);
    reveal(g, 0, opened);
    finishOff(g, 0, 1);
    const s = R.evaluate(g, 0).specials;
    eq([s.perfectWin, s.miracleWin, s.giantKilling], [perfect, miracle, 0], 'opened ' + opened);
  });
});

test('GIANT KILLING：3人対戦・タッグ戦（敵チームにMAX）で成立。味方だけがMAXなら成立しない', function () {
  let g = newGame(['1', 'MAX']);
  finishOff(g, 0, 1); finishOff(g, 0, 2);
  eq(R.evaluate(g, 0).specials.giantKilling, 1);
  g = newGame(['MAX', '1', '2']);
  finishOff(g, 0, 1); finishOff(g, 0, 3);
  eq(R.evaluate(g, 0).specials.giantKilling, 1);
  g = newGame(['1', 'MAX', '2']);
  finishOff(g, 0, 1); finishOff(g, 0, 3);
  eq(R.evaluate(g, 0).specials.giantKilling, 0);
});

test('TEAM PERFECT WIN：チーム8枚すべて裏向き。本人だけ4枚残っていても成立しない', function () {
  let g = newGame(['1', '1', '1']);
  finishOff(g, 0, 1); finishOff(g, 0, 3);
  let s = R.evaluate(g, 0).specials;
  eq([s.teamPerfectWin, s.perfectWin], [1, 0]);
  g = newGame(['1', '1', '1']);
  reveal(g, 2, 1);
  finishOff(g, 0, 1); finishOff(g, 0, 3);
  s = R.evaluate(g, 0).specials;
  eq([s.teamPerfectWin, s.perfectWin], [0, 0]);
});

test('TEAM MIRACLE WIN と TEAM COMEBACK を同時に満たせば、それぞれ加算する', function () {
  const g = newGame(['MAX', '1', 'MAX']);
  finishOff(g, 1, 0);
  reveal(g, 2, 3);
  finishOff(g, 2, 1); finishOff(g, 2, 3);
  const d = R.evaluate(g, 0);
  eq([d.specials.teamMiracleWin, d.specials.teamComeback, d.specials.giantKilling, d.specials.miracleWin], [1, 1, 1, 0]);
  eq(d.challenges.tagVsDoubleMaxWins, 1);
});

test('MAX×2 の記録：3人はCPU2人ともMAX、タッグは敵2人ともMAX（味方のMAXとは区別する）', function () {
  const tri = (lv) => { const g = newGame(lv); finishOff(g, 0, 1); finishOff(g, 0, 2); return R.evaluate(g, 0).challenges; };
  eq(tri(['MAX', 'MAX']).tripleMaxWins, 1);
  eq(tri(['MAX', '5']).tripleMaxWins, 0);
  const tag = (lv) => { const g = newGame(lv); finishOff(g, 0, 1); finishOff(g, 0, 3); return R.evaluate(g, 0).challenges; };
  eq(tag(['MAX', '1', 'MAX']), { tripleMaxWins: 0, tagVsDoubleMaxWins: 1, perfectVsMaxWins: 0 });
  eq(tag(['MAX', 'MAX', '5']).tagVsDoubleMaxWins, 0);
});

/* ---------- DOUBLE KNOCKOUT ---------- */

test('DOUBLE KNOCKOUT：同じターンに自分の攻撃で2人撃破したときだけ数える', function () {
  let g = newGame(['1', '2']);
  finishOff(g, 0, 1); finishOff(g, 0, 2);
  eq(R.evaluate(g, 0).specials.doubleKnockout, 1, '同じターン');

  g = newGame(['1', '2']);
  finishOff(g, 0, 1);
  C.turnOf(g, 2);
  finishOff(g, 0, 2);
  eq(R.evaluate(g, 0).specials.doubleKnockout, 0, '別のターン');

  g = newGame(['1', '2']);
  finishOff(g, 0, 1);
  reveal(g, 2, 3);
  penalty(g, 2, 0);
  eq(R.evaluate(g, 0).specials.doubleKnockout, 0, 'ペナルティでの脱落');

  g = newGame(['1', '2', '1']);
  finishOff(g, 0, 1);
  finishOff(g, 2, 3);
  eq(R.evaluate(g, 0).specials.doubleKnockout, 0, '味方との合計');

  g = newGame(['1', '2', '1']);
  finishOff(g, 2, 1); finishOff(g, 2, 3);
  eq(R.evaluate(g, 0).specials.doubleKnockout, 0, '味方CPUの DOUBLE KNOCKOUT');
});

/* ---------- 記録の対象・二重記録の防止 ---------- */

/* ---------- Secret5：最高コンボは別に記録し、コンボの実績にも数える（2.4.1。2.4.0 は対象外だった） ---------- */

test('Secret5：勝利数・形式別・CPU別・攻撃成功・撃破・PERFECT WIN は記録し、最高コンボは Secret5 の欄に記録する', function () {
  const g = newGame(['3'], 'secret5');
  finishOff(g, 0, 1);
  eq([g.result.players[0].stats.maxCombo, g.result.perfect], [5, true], '実際は5 COMBO・PERFECT');
  const d = R.evaluate(g, 0);
  eq([d.won, d.format, d.duelCpu, d.hits, d.maxCombo, d.maxComboSecret5, d.knockouts, d.specials.perfectWin], [true, 'duel', '3', 5, 0, 5, 1, 1]);
  const before = Object.assign(R.empty(), { maxCombo: 2 });
  const r = R.apply(before, d);
  eq([r.wins, r.winsByFormat.duel, r.duelWinsByCpu['3'], r.totalHits, r.totalKnockouts, r.specials.perfectWin], [1, 1, 1, 5, 1, 1]);
  eq([r.maxCombo, r.maxComboSecret5], [2, 5], '初心者・基本ルールの最高コンボはそのまま・Secret5 は5');
  // Secret5 の欄は下がらない。初心者・基本ルールの対戦では Secret5 の欄は変わらない
  eq(R.apply(r, Object.assign({}, d, { maxComboSecret5: 3 })).maxComboSecret5, 5);
  const b = newGame(['3']);
  finishOff(b, 0, 1);
  const rb = R.apply(r, R.evaluate(b, 0));
  eq([rb.maxCombo, rb.maxComboSecret5], [4, 5]);
  // 1回も記録していなければ項目はない（これまでの記録・引き継ぎコードの形のまま）
  const rb0 = R.apply(R.empty(), R.evaluate(b, 0));
  ok(!('maxComboSecret5' in rb0), '基本ルールだけなら項目なし');
  eq(Object.keys(R.empty()).indexOf('maxComboSecret5'), -1);
});

test('Secret5：3人対戦・タッグ戦の 9・10 COMBO は Secret5 の欄に入る（初心者・基本ルールの欄は変わらない）。TEAM PERFECT は10枚', function () {
  const g = newGame(['1', '1'], 'secret5');
  finishOff(g, 0, 1);
  finishOff(g, 0, 2);
  eq(g.result.players[0].stats.maxCombo, 10, '10 COMBO');
  const r = total(R.evaluate(g, 0));
  eq([r.wins, r.winsByFormat.triple, r.totalHits, r.totalKnockouts, r.maxCombo, r.maxComboSecret5, r.specials.perfectWin, r.specials.doubleKnockout], [1, 1, 10, 2, 0, 10, 1, 1]);
  const t = newGame(['1', '1', '1'], 'secret5');
  finishOff(t, 0, 1);
  finishOff(t, 0, 3);
  const rt = total(R.evaluate(t, 0));
  eq([rt.wins, rt.winsByFormat.tag, rt.maxCombo, rt.maxComboSecret5, rt.specials.teamPerfectWin], [1, 1, 0, 10, 1]);
  eq(t.result.teams.find((x) => x.won).remainingCards, 10);
});

test('Secret5：コンボの実績（C07～C10）も獲得できる。ほかの実績も獲得できる。H04（真の完全勝利）は基本ルールだけ', function () {
  const g = newGame(['MAX', 'MAX'], 'secret5');
  finishOff(g, 0, 1);
  finishOff(g, 0, 2);
  const ids = S4.Achievements.newlyMet(total(R.evaluate(g, 0)), undefined, []);
  ['C07', 'C08', 'C09', 'C10'].forEach((id) => ok(ids.indexOf(id) >= 0, id + ' ' + ids));
  // 境界：Secret5 の最高コンボで判定（初心者・基本ルールの欄が0でも）
  const at = (n) => S4.Achievements.newlyMet(Object.assign(R.empty(), { totalHits: n, maxComboSecret5: n }), undefined, []).filter((id) => /^C(07|08|09|10)$/.test(id)).sort();
  eq([at(1), at(2), at(4), at(5)], [[], ['C07'], ['C07', 'C08', 'C09'], ['C07', 'C08', 'C09', 'C10']]);
  // 高いほうで判定する（基本ルール3・Secret5 2 → C08 まで）
  const mix = S4.Achievements.newlyMet(Object.assign(R.empty(), { totalHits: 9, maxCombo: 3, maxComboSecret5: 2 }), undefined, []);
  ok(mix.indexOf('C08') >= 0 && mix.indexOf('C09') < 0, 'mix ' + mix);
  ok(ids.length > 0, '勝利などの実績は獲得 ' + ids);
  ok(ids.indexOf('F01') >= 0, 'PERFECT WIN の実績 ' + ids);
  const d = newGame(['MAX'], 'secret5');
  finishOff(d, 0, 1);
  const rd = total(R.evaluate(d, 0));
  eq([rd.specials.perfectWin, rd.challenges.perfectVsMaxWins], [1, 0], 'Secret5 は真の完全勝利に数えない');
  ok(S4.Achievements.newlyMet(rd, undefined, []).indexOf('H04') < 0);
  // 基本ルールなら同じ対戦でコンボの実績を獲得する（比較）
  const b = newGame(['1', '1']);
  finishOff(b, 0, 1);
  finishOff(b, 0, 2);
  const bi = S4.Achievements.newlyMet(total(R.evaluate(b, 0)), undefined, []);
  ['C07', 'C08', 'C09', 'C10'].forEach((id) => ok(bi.indexOf(id) >= 0, 'basic ' + id));
});

test('Secret5：保存・二重記録の防止。Secret5 の 10 COMBO で C10 を獲得し、初心者・基本ルールの最高コンボは変わらない', function () {
  const st = C.newStore(C.fakeStorage());
  const b = newGame(['1']);
  finishOff(b, 0, 1);
  R.finalize(R.createSession('cpu', b), b, st, X);
  eq(st.state.records.maxCombo, 4);
  const got = st.state.achievements.unlockedIds.filter((id) => /^C(07|08|09)$/.test(id)).sort();
  eq(got, ['C07', 'C08', 'C09']);
  const g = newGame(['1', '1'], 'secret5');
  finishOff(g, 0, 1);
  const s = R.createSession('cpu', g);
  finishOff(g, 0, 2);
  ok(R.finalize(s, g, st, X));
  for (let i = 0; i < 3; i++) eq(R.finalize(s, g, st, X), null, '二重に記録しない');
  eq([st.state.records.maxCombo, st.state.records.maxComboSecret5, st.state.records.wins, st.state.records.totalHits], [4, 10, 2, 14]);
  eq(st.state.achievements.unlockedIds.filter((id) => /^C(07|08|09)$/.test(id)).sort(), got, '獲得済みは残る');
  ok(st.state.achievements.unlockedIds.indexOf('C10') >= 0, 'C10 を獲得');
  // 保存して読み直しても同じ（直した箇所なし）
  eq(S4.RecordsStorage.sanitize(JSON.parse(JSON.stringify(st.state))).repaired, false);
});

test('Secret5：対戦の途中で設定が変わっても、対戦を作ったときのルールで記録する', function () {
  const g = newGame(['1'], 'secret5');
  const s = R.createSession('cpu', g);
  finishOff(g, 0, 1);
  const st = C.newStore(C.fakeStorage());
  ok(R.finalize(s, g, st, X));
  eq([st.state.records.maxCombo, st.state.records.maxComboSecret5], [0, 5]);
  eq([R.evaluate(g, 0).maxCombo, R.evaluate(g, 0).maxComboSecret5], [0, 5]);
});

test('記録の対象：CPU対戦・名探偵への道だけ。みんなで対戦（人間1人＋CPU）・チュートリアルは対象外', function () {
  const run = (mode) => {
    const ls = C.fakeStorage();
    const g = newGame(['1']);
    finishOff(g, 0, 1);
    const r = R.finalize(R.createSession(mode, g), g, C.newStore(ls), X);
    return [!!r, Object.keys(ls.data).length];
  };
  eq(run('cpu'), [true, 1]);
  eq(run('mission'), [true, 1]);
  eq(run('versus'), [false, 0]);
  eq(run('tutorial'), [false, 0]);
  eq(run(undefined), [false, 0], 'モードのない自動対戦');
});

test('チュートリアル（固定シナリオの勝利・3 COMBO・MIRACLE WIN）は記録せず、クリアの実績だけを付ける', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  const r = st.syncAchievements(Object.assign({}, X, { tutorial: true }));
  eq(r.newIds, ['G01']);
  eq(st.state.records, R.empty());
});

test('二重記録の防止：同じ対戦は何度呼んでも1回だけ。3人対戦の脱落後の決着でも加算しない', function () {
  const st = C.newStore(C.fakeStorage());
  const g = newGame(['1', '2']);
  attack(g, 0, 1);
  const s = R.createSession('cpu', g);
  eq(R.finalize(s, g, st, X), null, '勝敗が決まる前は記録しない');
  finishOff(g, 2, 0);
  ok(R.finalize(s, g, st, X));
  for (let i = 0; i < 5; i++) eq(R.finalize(s, g, st, X), null);
  finishOff(g, 2, 1);
  eq(R.finalize(s, g, st, X), null, 'CPUどうしの決着');
  eq(st.state.records.totalHits, 1);
});

test('中断：勝敗が決まる前にやめた対戦は記録しない。次の対戦は正常に記録する', function () {
  const st = C.newStore(C.fakeStorage());
  const g1 = newGame(['1']);
  attack(g1, 0, 1);
  eq(R.finalize(R.createSession('cpu', g1), g1, st, X), null);
  const g2 = newGame(['1', '1', '1']);
  finishOff(g2, 1, 0); // タッグ戦で本人が脱落した後の中断
  eq(R.finalize(R.createSession('cpu', g2), g2, st, X), null);
  eq(st.load().records, R.empty());
  [1, 2].forEach((n) => {
    const g = newGame(['1']);
    finishOff(g, 0, 1);
    ok(R.finalize(R.createSession('cpu', g), g, st, X));
    eq(st.state.records.wins, n);
  });
});

test('別の対戦の結果を誤って記録しない', function () {
  const st = C.newStore(C.fakeStorage());
  const g1 = newGame(['1']);
  const g2 = newGame(['1']);
  finishOff(g2, 0, 1);
  eq(R.finalize(R.createSession('cpu', g1), g2, st, X), null);
});

/* ---------- 実際のCPU対戦での照合 ---------- */

test('実際の対戦（6構成×各40局・3人対戦は各160局）：公開ログから数え直した値と一致し、確定のタイミングも正しい', function () {
  let early = 0;
  let dko = 0;
  [['1'], ['MAX'], ['1', '1'], ['MAX', 'MAX'], ['1', '2', '3'], ['MAX', 'MAX', 'MAX']].forEach((levels, k) => {
    // 3人対戦は DOUBLE KNOCKOUT の確認のため多めに（2.4.1：先攻の最初のターンは連続攻撃なしで、成立が少し減った）
    const games = levels.length === 2 ? 160 : 40;
    for (let n = 0; n < games; n++) {
      const all = ['3'].concat(levels);
      const g = new S4.Game({ playerCount: all.length, difficulty: 'basic', firstPlayer: n % all.length, types: all.map(() => 'cpu'), levels: all, names: all.map((x, i) => 'P' + i), rng: S4.CPU.seededRng(100 * k + n), now: () => 0 });
      const cpus = S4.CPU.setupCpus(g, all, 900 * k + n);
      g.players[0].type = 'human'; // 1P役のCPUを人間として扱う
      g.startBattle();
      const drv = new S4.CpuDriver(g, cpus);
      let first = null;
      while (g.phase !== P.GAME_OVER) {
        drv.stepHeadless();
        const d = R.evaluate(g, 0);
        if (d && !first) {
          first = JSON.stringify(d);
          if (g.phase !== P.GAME_OVER) { early++; eq(all.length, 3, '決着前に確定するのは3人対戦だけ'); }
        }
      }
      const d = R.evaluate(g, 0);
      eq(JSON.stringify(d), first, '確定後に内容が変わらない');
      const log = g.publicLog;
      const mine = log.filter((e) => e.type === 'attack' && e.attacker === 0 && e.hit);
      eq(d.hits, mine.length);
      const kos = log.filter((e) => e.type === 'eliminated' && e.cause === 'attack' && e.by === 0);
      eq(d.knockouts, kos.length);
      const perTurn = {};
      kos.forEach((e) => { perTurn[e.turn] = (perTurn[e.turn] || 0) + 1; });
      const expectDko = Object.values(perTurn).filter((v) => v >= 2).length;
      dko += expectDko;
      eq(d.specials.doubleKnockout, expectDko);
      const combo = {};
      mine.forEach((e) => { combo[e.turn] = (combo[e.turn] || 0) + 1; });
      eq(d.maxCombo, Math.max(0, ...Object.values(combo)));
      eq(d.pairs, g.players[0].capturedPairs.length);
      eq(d.won, g.result.players[0].won);
    }
  });
  ok(early > 10, 'early=' + early);
  ok(dko > 0, 'dko=' + dko);
  console.log('    （参考）DOUBLE KNOCKOUT ' + dko + '回・決着前に確定 ' + early + '回');
});

C.finish('累積プレイ記録');
