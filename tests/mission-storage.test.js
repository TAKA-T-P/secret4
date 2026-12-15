/* SECRET 4 - 名探偵への道の攻略記録の保存の自動テスト（Node.js）
 * 実行: node tests/mission-storage.test.js
 * 偽の localStorage を使い、保存・再読み込み・重複防止・破損データ・保存失敗・リセットを確認する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** 偽の localStorage（失敗させる設定つき） */
function fakeStorage() {
  const data = {};
  return {
    data: data,
    failWrite: false,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) {
      if (this.failWrite) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      data[k] = String(v);
    },
    removeItem: function (k) { delete data[k]; }
  };
}

const LS = fakeStorage();
const ctx = { console: console, Math: Math, Date: Date, localStorage: LS };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'audio-config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'cpu-characters.js', 'special-results.js', 'mission-config.js', 'mission.js', 'story-data.js', 'mission-storage.js', 'storage.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const M = S4.Mission;
const KEY = S4.MissionStorage.KEY;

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

let clock = 1000;
function newStore(ls) {
  return S4.MissionStorage.createStore(function () { return ls; }, function () { return ++clock; });
}
function res(winner, rem, stats, n) {
  const players = [];
  for (let i = 0; i < (n || 2); i++) {
    const s = Object.assign({ attacks: 0, hits: 0, maxCombo: 0, pairs: 0, knockouts: 0 }, i === 0 ? stats || {} : {});
    players.push({ id: i, type: i ? 'cpu' : 'human', remaining: i === 0 ? rem : (i === winner ? 2 : 0), pairs: s.pairs, stats: s });
  }
  return { winnerId: winner, perfect: winner === 0 && rem === 4, turns: 9, players: players };
}
function play(store, stageId, winner, rem, stats) {
  const id = S4.MissionStorage.newAttemptId();
  store.recordStart(id, stageId);
  const st = M.stage(stageId);
  return { id: id, out: store.recordEnd(id, stageId, M.evaluate(st, res(winner, rem, stats, st.playerCount), 0)) };
}

/* =================== 33-5 記録保存 =================== */

test('保存：再読み込み（新しいストアで読み込み）しても攻略状況が維持される', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  play(a, 1, 0, 3, { hits: 2 });
  play(a, 2, 0, 1, {});
  const b = newStore(ls);
  b.load();
  const pr = b.progress();
  eq(pr.clearedCount, 2);
  eq(pr.stars[1], 3);
  eq(pr.stars[2], 1);
  ok(pr.unlocked[3]);
});

test('保存：ミッションごとの達成フラグを保存する（★の数だけではない）', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  play(a, 8, 0, 1, { maxCombo: 3 }); // ★☆★
  const saved = JSON.parse(ls.getItem(KEY));
  eq(saved.stages['8'].missions, { win: true, defense: false, special: true });
  eq(saved.schemaVersion, 2);
  eq(saved.ruleVersion, '2.0.0');
});

/* ---------- Ver.2.0.0：新ルール専用の保存キーと旧記録（§42） ---------- */

const V1_DATA = JSON.stringify({ schemaVersion: 1, prologueSeen: true, stages: { 1: { attempts: 3, wins: 2, losses: 1, completedBattles: 3, missions: { win: true, defense: true, special: true } } } });

test('保存（v2）：新ルールの記録は secret4.mission.v2 に保存し、旧記録 secret4.mission.v1 を変更・削除しない', function () {
  eq(KEY, 'secret4.mission.v2');
  eq(S4.MissionStorage.LEGACY_KEY, 'secret4.mission.v1');
  const ls = fakeStorage();
  ls.setItem('secret4.mission.v1', V1_DATA);
  const a = newStore(ls);
  a.load();
  // 旧ルールの★・勝利数・プロローグ既読を自動移行しない
  eq(a.progress().starTotal, 0);
  eq(a.record(1).wins, 0);
  eq(a.state.prologueSeen, false);
  play(a, 1, 0, 3, {});
  a.markPrologueSeen();
  ok(ls.getItem(KEY), 'v2 に保存');
  eq(ls.getItem('secret4.mission.v1'), V1_DATA, '旧記録はそのまま');
  ok(a.reset());
  eq(ls.getItem('secret4.mission.v1'), V1_DATA, 'リセットしても旧記録は削除しない');
});

test('保存（v2）：旧記録があれば一度だけ案内を表示する（旧記録がなければ表示しない）', function () {
  const ls = fakeStorage();
  ls.setItem('secret4.mission.v1', V1_DATA);
  const a = newStore(ls);
  a.load();
  eq(a.needsLegacyNotice(), true);
  a.markLegacyNoticeSeen();
  eq(a.needsLegacyNotice(), false);
  const b = newStore(ls);
  b.load();
  eq(b.needsLegacyNotice(), false, '表示済みは保存される');
  eq(ls.getItem('secret4.mission.v1'), V1_DATA);
  const c = newStore(fakeStorage());
  c.load();
  eq(c.needsLegacyNotice(), false, '旧記録なし');
});

test('保存：挑戦回数・勝利回数・敗北回数・完了回数が正しい', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  play(a, 1, 0, 2, {});
  play(a, 1, 1, 0, {});
  play(a, 1, 1, 0, {});
  // 途中終了（開始だけ記録）
  a.recordStart(S4.MissionStorage.newAttemptId(), 1);
  const r = a.record(1);
  eq([r.attempts, r.completedBattles, r.wins, r.losses], [4, 3, 1, 2]);
});

test('保存：途中終了（結果を記録しない挑戦）は敗北に数えない', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  const id = S4.MissionStorage.newAttemptId();
  a.recordStart(id, 2);
  const r = a.record(2);
  eq([r.attempts, r.losses, r.completedBattles], [1, 0, 0]);
  ok(!a.isFinalized(id));
});

test('保存：人間の脱落後に観戦を打ち切った場合、敗北を1回だけ記録する', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 0, types: ['human', 'cpu', 'cpu'], levels: [null, '1', '1'] });
  g.setHand(0, [1, 2, 3, 4]); g.setHand(1, [1, 2, 3, 4]); g.setHand(2, [1, 2, 3, 4]);
  g.startBattle();
  g.players[0].hand.forEach(function (c) { c.revealed = true; });
  g._checkEliminations('attack', 1);
  ok(g.players[0].eliminated && g.phase !== S4.GAME_PHASE.GAME_OVER);
  const id = S4.MissionStorage.newAttemptId();
  a.recordStart(id, 3);
  const ev = M.evaluateElimination(M.stage(3), g, 0);
  ok(a.recordEnd(id, 3, ev));
  // 観戦を打ち切る・決着後にもう一度呼ばれる・再描画で呼ばれる
  eq(a.recordEnd(id, 3, ev), null);
  eq(a.recordEnd(id, 3, M.evaluate(M.stage(3), res(1, 0, {}, 3), 0)), null);
  const r = a.record(3);
  eq([r.attempts, r.completedBattles, r.losses, r.wins], [1, 1, 1, 0]);
});

test('保存：同じ対戦結果の再処理（再描画・スキップ・リサイズ）で記録が重複しない', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  const id = S4.MissionStorage.newAttemptId();
  ok(a.recordStart(id, 1));
  ok(!a.recordStart(id, 1), '開始の二重記録なし');
  const ev = M.evaluate(M.stage(1), res(0, 3, { hits: 2 }), 0);
  const first = a.recordEnd(id, 1, ev);
  ok(first && first.newStars === 3);
  for (let i = 0; i < 5; i++) eq(a.recordEnd(id, 1, ev), null);
  const r = a.record(1);
  eq([r.attempts, r.completedBattles, r.wins], [1, 1, 1]);
  // 新しいストア（ページの再読み込み）でも同じ挑戦IDは再処理されない
  const b = newStore(ls);
  b.load();
  eq(b.recordEnd(id, 1, ev), null);
  eq(b.record(1).wins, 1);
});

test('保存：結果までスキップした対戦も1回だけ記録される（記録は挑戦IDで管理）', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 'random', types: ['cpu', 'cpu', 'cpu'], levels: ['1', 'MAX', 'MAX'], rng: S4.CPU.seededRng(5) });
  const cpus = S4.CPU.setupCpus(g, ['1', 'MAX', 'MAX'], 5);
  g.startBattle();
  const id = S4.MissionStorage.newAttemptId();
  a.recordStart(id, 3);
  const d = new S4.CpuDriver(g, cpus);
  while (g.phase !== S4.GAME_PHASE.GAME_OVER) d.runToEnd({ maxTurns: Infinity, maxSteps: 150 });
  a.recordEnd(id, 3, M.evaluate(M.stage(3), g.result, 0));
  a.recordEnd(id, 3, M.evaluate(M.stage(3), g.result, 0));
  eq(a.record(3).completedBattles, 1);
});

test('保存：通常対戦の設定（secret4.settings.v1）を上書きしない', function () {
  const before = LS.getItem('secret4.settings.v1');
  S4.Storage.save({ cpuSpeed: 'fast', lastCpuPlayerCount: 3, lastDifficulty: 'beginner' });
  const settings = LS.getItem('secret4.settings.v1');
  const store = newStore(LS);
  store.load();
  play(store, 1, 0, 4, { hits: 3 });
  store.markStoryRead('prologue');
  eq(LS.getItem('secret4.settings.v1'), settings);
  ok(!JSON.parse(settings).stages, '設定にミッションの記録を含まない');
  ok(before === null || typeof before === 'string');
  ok(LS.getItem(KEY));
});

test('保存：破損したデータでも起動でき、元のデータは削除せず退避する', function () {
  const ls = fakeStorage();
  ls.setItem(KEY, '{"stages":{"1":{"missions":');
  const a = newStore(ls);
  const st = a.load();
  ok(a.recovered);
  eq(st.stages, {});
  eq(ls.getItem(S4.MissionStorage.BACKUP_KEY), '{"stages":{"1":{"missions":', '元のデータを退避');
  play(a, 1, 0, 2, {});
  ok(a.progress().cleared[1]);
});

test('保存：不正な値・未定義のステージIDを検証して無視する', function () {
  const ls = fakeStorage();
  ls.setItem(KEY, JSON.stringify({
    schemaVersion: 1,
    prologueSeen: 'yes',
    stages: {
      1: { attempts: -3, wins: 2.5, missions: { win: true, defense: 'true', special: true }, bestRecords: { minTurnsOnWin: 'x', maxRemainingOnWin: 9, bestAccuracyOnWin: { hits: 5, attacks: 3 }, maxCombo: 2 } },
      2: { missions: { win: false, defense: true, special: true } },
      99: { missions: { win: true } },
      foo: {}
    },
    readStoryIds: ['prologue', 'nope', 3, 'prologue'],
    seenCelebrationIds: ['rank-2', 'hack'],
    attemptLog: [{ id: 'a1', stageId: 1, status: 'done' }, { id: 'a2', stageId: 77, status: 'done' }, 'x']
  }));
  const a = newStore(ls);
  const st = a.load();
  eq(Object.keys(st.stages).sort(), ['1', '2']);
  eq(st.stages['1'].missions, { win: true, defense: false, special: true });
  eq(st.stages['2'].missions, { win: false, defense: false, special: false }, '勝利していない記録の★は無効');
  eq([st.stages['1'].attempts, st.stages['1'].wins], [0, 0]);
  eq(st.stages['1'].bestRecords, { minTurnsOnWin: null, maxRemainingOnWin: null, bestAccuracyOnWin: null, maxCombo: 2 });
  eq(st.prologueSeen, false);
  eq(st.readStoryIds, ['prologue']);
  eq(st.seenCelebrationIds, ['rank-2']);
  eq(st.attemptLog.map(function (x) { return x.id; }), ['a1']);
});

test('保存：保存できない（容量不足・使用不可）場合もメモリ上の記録で動作し、失敗を知らせる', function () {
  const ls = fakeStorage();
  ls.failWrite = true;
  const a = newStore(ls);
  a.load();
  const r = play(a, 1, 0, 3, { hits: 2 });
  ok(r.out && r.out.saved === false);
  eq(a.lastError, 'write');
  ok(a.progress().cleared[1], 'メモリ上には記録が残る');
  const none = S4.MissionStorage.createStore(function () { return null; });
  none.load();
  const id = S4.MissionStorage.newAttemptId();
  none.recordStart(id, 1);
  eq(none.lastError, 'unavailable');
  ok(none.recordEnd(id, 1, M.evaluate(M.stage(1), res(0, 2, {}), 0)).saved === false);
  // 保存できるようになれば通知は消える
  ls.failWrite = false;
  play(a, 2, 0, 3, {});
  eq(a.lastError, null);
});

test('保存：ミッション記録のリセットは通常の設定データに影響しない', function () {
  const ls = fakeStorage();
  ls.setItem('secret4.settings.v1', JSON.stringify({ bgmVolume: 0.3, cpuSpeed: 'slow' }));
  const a = newStore(ls);
  a.load();
  play(a, 1, 0, 3, {});
  a.markPrologueSeen();
  ok(a.reset());
  eq(ls.getItem(KEY), null);
  eq(JSON.parse(ls.getItem('secret4.settings.v1')), { bgmVolume: 0.3, cpuSpeed: 'slow' });
  eq(a.progress().clearedCount, 0);
  eq(a.state.prologueSeen, false);
});

test('保存：ストーリーの既読・スキップ・特別演出の表示済みを保存する（スキップ後に読めば既読）', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  a.markStorySkipped('stage01');
  eq(a.state.skippedStoryIds, ['stage01']);
  a.markStoryRead('stage01');
  eq([a.state.readStoryIds, a.state.skippedStoryIds], [['stage01'], []]);
  a.markStorySkipped('stage01');
  eq(a.state.skippedStoryIds, [], '既読のストーリーはスキップ扱いにしない');
  a.markCelebrations(['rank-2', 'rank-2']);
  const b = newStore(ls);
  b.load();
  eq(b.state.seenCelebrationIds, ['rank-2']);
  eq(b.state.readStoryIds, ['stage01']);
});

test('保存：記録の更新結果（新しい★・解放・ストーリー・アイテム）を返す', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  play(a, 1, 0, 2, {});
  play(a, 2, 0, 2, {});
  const r = play(a, 3, 0, 3, { hits: 3 }).out;
  eq(r.newStars, 3);
  eq(r.diff.newStages, ['4']);
  eq(r.diff.newItems, ['clue_spade']);
  eq(r.diff.newStories, ['stage03']);
  eq(r.diff.rankUp, { from: 1, to: 2 });
});

test('保存：存在しないステージIDの記録はしない（未解放の開始は画面と開始処理の canStart で拒否）', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  ok(!a.recordStart('x1', 99));
  eq(a.recordEnd('x2', 'nope', {}), null);
});


/* =================== Ver.2.0.1：2.0.0 の攻略記録の引き継ぎ（§5・§20-2・追加修正 §10） =================== */

/** Ver.2.0.0 の形式の保存データ（missionRevision なし）：全18ステージ勝利、一部の★、EX（旧タッグ戦）の記録 */
function v200Data() {
  const stages = {};
  for (let i = 1; i <= 18; i++) {
    stages[i] = { attempts: 2, completedBattles: 2, wins: 1, losses: 1, missions: { win: true, defense: i % 2 === 0, special: i % 3 === 0 && i !== 8 },
      bestRecords: { minTurnsOnWin: 6, maxRemainingOnWin: i === 9 ? 6 : 2, bestAccuracyOnWin: { hits: 3, attacks: 4 }, maxCombo: 2 }, firstClearedAt: 5000, lastPlayedAt: 6000 };
  }
  // STAGE 8：旧条件（3 COMBO）の特別ミッションは未達成。新条件（2 COMBO）を満たす自己ベストがあっても自動付与しない
  stages[8].bestRecords.maxCombo = 2;
  // EX：旧条件（チーム6枚）の特別ミッションを達成済み。自己ベストはタッグ戦（チーム合計）
  stages.EX = { attempts: 5, completedBattles: 5, wins: 2, losses: 3, missions: { win: true, defense: true, special: true },
    bestRecords: { minTurnsOnWin: 9, maxRemainingOnWin: 7, bestAccuracyOnWin: { hits: 9, attacks: 10 }, maxCombo: 3 }, firstClearedAt: 7000, lastPlayedAt: 8000 };
  return { schemaVersion: 2, ruleVersion: '2.0.0', prologueSeen: true, legacyNoticeSeen: true, stages: stages,
    readStoryIds: ['prologue', 'stage01', 'stage09'], skippedStoryIds: ['stage02'], seenCelebrationIds: ['rank-2', 'ex-unlock'], attemptLog: [{ id: 'old1', stageId: 'EX', status: 'done' }] };
}

test('2.0.1 引き継ぎ：2.0.0 の記録を同じキーで読み込み、★・解放・ランク・アイテム・ストーリー・回数を維持する', function () {
  const ls = fakeStorage();
  const raw = JSON.stringify(v200Data());
  ls.setItem(KEY, raw);
  ls.setItem(S4.MissionStorage.LEGACY_KEY, '{"old":true}');
  ls.setItem('secret4.settings.v1', '{"bgmVolume":0.3}');
  const before = M.progress(S4.MissionStorage.sanitize(JSON.parse(raw)));
  const a = newStore(ls);
  a.load();
  eq(KEY, 'secret4.mission.v2');
  eq([a.state.schemaVersion, a.state.ruleVersion, a.state.missionRevision], [2, '2.0.0', '2.0.1']);
  const pr = a.progress();
  eq(pr.stars, before.stars, '★は減らない・増えない');
  eq(pr.unlocked, before.unlocked);
  eq(pr.rank, before.rank);
  eq(pr.items, before.items);
  ok(pr.unlocked.EX, 'EX の解放を維持');
  eq(a.record('EX').missions, { win: true, defense: true, special: true }, 'EX の旧条件で獲得した★を維持');
  eq(a.record(8).missions.special, false, '未獲得の★を自動付与しない（新条件を満たしそうな自己ベストがあっても）');
  eq([a.record('EX').attempts, a.record('EX').wins, a.record('EX').losses, a.record(3).attempts], [5, 2, 3, 2], '回数は変化しない');
  eq(a.state.readStoryIds, ['prologue', 'stage01', 'stage09']);
  eq(a.state.skippedStoryIds, ['stage02']);
  eq(a.state.seenCelebrationIds, ['rank-2', 'ex-unlock']);
  eq(a.record(9).bestRecords.maxRemainingOnWin, 6, 'タッグ戦（9）の自己ベストは維持');
  // 旧記録・通常設定は変更しない
  eq(ls.getItem(S4.MissionStorage.LEGACY_KEY), '{"old":true}');
  eq(ls.getItem('secret4.settings.v1'), '{"bgmVolume":0.3}');
});

test('2.0.1 引き継ぎ：EX の旧タッグ戦の自己ベストは legacyTagBest に分け、新しい3人個人戦の自己ベストに使わない', function () {
  const ls = fakeStorage();
  ls.setItem(KEY, JSON.stringify(v200Data()));
  const a = newStore(ls);
  a.load();
  const ex = a.record('EX');
  eq(ex.legacyTagBest, { minTurnsOnWin: 9, maxRemainingOnWin: 7, bestAccuracyOnWin: { hits: 9, attacks: 10 }, maxCombo: 3 }, '旧形式の記録として保持（チーム合計7枚もそのまま）');
  eq(ex.bestRecords, { minTurnsOnWin: null, maxRemainingOnWin: null, bestAccuracyOnWin: null, maxCombo: 0 }, '新形式の自己ベストは空から');
  eq(ex.firstClearedAt, 7000);
  // 新しい EX（3人個人戦）で勝利 → 新しい自己ベストとして記録。旧形式の記録は変わらない
  const out = play(a, 'EX', 0, 2, { attacks: 4, hits: 4, maxCombo: 4 }).out;
  ok(out);
  const ex2 = a.record('EX');
  eq([ex2.bestRecords.maxRemainingOnWin, ex2.bestRecords.maxCombo, ex2.bestRecords.minTurnsOnWin], [2, 4, 9]);
  eq(ex2.legacyTagBest.maxRemainingOnWin, 7);
  eq(ex2.wins, 3);
  // 保存・再読み込み後も分離が維持され、二重に移動しない
  const b = newStore(ls);
  b.load();
  eq(b.record('EX').legacyTagBest.maxRemainingOnWin, 7);
  eq(b.record('EX').bestRecords.maxRemainingOnWin, 2);
});

test('2.0.1 引き継ぎ：改定の案内は 2.0.0 の攻略記録があるときだけ一度表示する（新規プレイヤーには表示しない）', function () {
  const ls = fakeStorage();
  ls.setItem(KEY, JSON.stringify(v200Data()));
  const a = newStore(ls);
  a.load();
  ok(a.needsUpdateNotice(), '2.0.0 の記録あり → 表示');
  a.markUpdateNoticeSeen();
  ok(!a.needsUpdateNotice());
  const b = newStore(ls);
  b.load();
  ok(!b.needsUpdateNotice(), '再読み込み後も表示しない');
  // 新規プレイヤー（記録なし）
  const c = newStore(fakeStorage());
  c.load();
  ok(!c.needsUpdateNotice(), '新規プレイヤーには表示しない');
  play(c, 1, 0, 2, {});
  const d = newStore(c.storage());
  d.load();
  ok(!d.needsUpdateNotice(), '2.0.1 で始めた記録には表示しない');
  // 2.0.0 の保存データでも挑戦記録がなければ（プロローグだけ見た等）表示しない
  const ls2 = fakeStorage();
  ls2.setItem(KEY, JSON.stringify({ schemaVersion: 2, ruleVersion: '2.0.0', prologueSeen: true, stages: {} }));
  const e = newStore(ls2);
  e.load();
  ok(!e.needsUpdateNotice());
});

test('2.0.1 引き継ぎ：リセット後は改定の案内を表示しない。最大★数は通常54＋EX3のまま', function () {
  const ls = fakeStorage();
  ls.setItem(KEY, JSON.stringify(v200Data()));
  const a = newStore(ls);
  a.load();
  a.reset();
  ok(!a.needsUpdateNotice());
  eq(a.state.missionRevision, '2.0.1');
  eq(S4.MISSION_STAGES.filter(function (s) { return s.id !== S4.MISSION_EX_ID; }).length * 3, 54);
  eq(S4.MISSION_STAGES.length * 3 - 54, 3);
});

test('2.1.0 エンディング演出：EXクリア済みで未視聴のときだけ必要。見た記録は保存され、リセットで消える', function () {
  const ls = fakeStorage();
  const a = newStore(ls);
  a.load();
  ok(!a.needsEnding(), 'EX未クリアでは不要');
  const r = S4.Mission.emptyRecord();
  r.missions.win = true;
  a.state.stages[S4.MISSION_EX_ID] = r;
  ok(a.needsEnding());
  a.markEndingSeen();
  ok(!a.needsEnding());
  const b = newStore(ls);
  b.load();
  eq([b.state.endingSeen, b.needsEnding()], [true, false]);
  b.reset();
  eq(b.state.endingSeen, false);
  // 2.1.0 より前の記録（endingSeen がない）・不正な値は未視聴
  eq(S4.MissionStorage.sanitize({ endingSeen: 'yes' }).endingSeen, false);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
