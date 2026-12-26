/* SECRET 4 - 累積記録・実績の保存（records-storage.js、Ver.2.2.0）の自動テスト（Node.js）
 * 実行: node tests/records-storage.test.js
 */
'use strict';
const C = require('./records-common.js');
const { S4, LS, test, eq, ok, newGame, finishOff } = C;
const RS = S4.RecordsStorage;
const X = S4.Achievements.emptyContext();
const KEY = 'secret4.records.v1';
const BACKUP = 'secret4.records.v1.corrupt-backup';

function win(level) {
  const g = newGame([level || '1']);
  C.reveal(g, 0, 1);
  finishOff(g, 0, 1);
  return S4.Records.evaluate(g, 0);
}
const disk = (ls) => JSON.parse(ls.data[KEY]);

test('保存キーと構造：secret4.records.v1 だけに、記録と実績を1つにまとめて保存する', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  const r = st.commitBattle(win(), X);
  eq(r.saved, true);
  eq(Object.keys(ls.data), [KEY]);
  eq(ls.writes, [KEY], '1回の対戦で書き込みは1回');
  const d = disk(ls);
  eq(Object.keys(d), ['schemaVersion', 'records', 'achievements']);
  eq(d.records.wins, 1);
  eq(d.achievements.unlockedIds, r.newIds);
  eq(d.achievements.unseenIds, r.newIds);
});

test('再読み込みしても、記録・獲得済み実績・NEW表示が残る', function () {
  const ls = C.fakeStorage();
  const a = C.newStore(ls);
  a.commitBattle(win(), X);
  a.markSeen(['A01']);
  const b = C.newStore(ls);
  eq(b.load(), a.state);
  ok(b.state.achievements.unlockedIds.indexOf('A01') >= 0);
  ok(b.state.achievements.unseenIds.indexOf('A01') < 0);
  ok(b.state.achievements.unseenIds.indexOf('B01') >= 0);
  b.markSeen();
  eq(C.newStore(ls).load().achievements.unseenIds, []);
});

test('初めて開いただけ（実績なし）では何も書き込まない', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  st.load();
  eq(st.syncAchievements(X), { newIds: [], saved: true });
  eq(ls.writes, []);
});

test('複数タブ：別のタブで増えた記録を、古い値で上書きしない', function () {
  const ls = C.fakeStorage();
  const a = C.newStore(ls);
  const b = C.newStore(ls);
  a.load(); b.load();
  a.commitBattle(win('1'), X);
  b.commitBattle(win('2'), X);
  a.markSeen(['A01']);
  const d = disk(ls).records;
  eq([d.wins, d.duelWinsByCpu['1'], d.duelWinsByCpu['2'], d.totalHits], [2, 1, 1, 8]);
});

test('壊れたJSON：元のデータを退避し、初期状態から使える', function () {
  const ls = C.fakeStorage();
  ls.data[KEY] = '{broken';
  const st = C.newStore(ls);
  eq(st.load(), RS.emptyState());
  ok(st.recovered);
  eq(ls.data[BACKUP], '{broken');
  eq(st.commitBattle(win(), X).saved, true);
  eq(disk(ls).records.wins, 1);
  eq(ls.data[BACKUP], '{broken', '退避したデータは残る');
});

test('JSONとしては正しいが形が違うデータ（null・配列・数値・文字列）も安全に扱う', function () {
  ['null', '[]', '5', '"x"', '{}', '{"records":[],"achievements":null}'].forEach((raw) => {
    const ls = C.fakeStorage();
    ls.data[KEY] = raw;
    const st = C.newStore(ls);
    eq(st.load(), RS.emptyState(), raw);
    eq(ls.data[BACKUP], raw);
  });
});

test('不正な値：負の数・小数・文字列・巨大な数は0、最高コンボは8まで。正しい値は残す', function () {
  const d = RS.emptyState();
  Object.assign(d.records, { wins: 12, totalHits: -3, totalPairs: 1.5, totalGuardBlocks: '9', totalKnockouts: 1e300, maxCombo: 50 });
  d.records.specials.perfectWin = null;
  d.records.winsByFormat = { duel: 7 };
  const r = RS.sanitize(JSON.parse(JSON.stringify(d)));
  ok(r.repaired);
  const x = r.state.records;
  eq([x.wins, x.totalHits, x.totalPairs, x.totalGuardBlocks, x.totalKnockouts, x.maxCombo], [12, 0, 0, 0, 0, 8]);
  eq(x.winsByFormat, { duel: 7, triple: 0, tag: 0 });
  eq(x.specials.perfectWin, 0);
});

test('Secret5 の最高コンボ（2.4.1）：ない記録はそのまま正しい形・1～10は残す・10より上は10・0や不正な値は取り除く', function () {
  const base = RS.emptyState();
  eq(RS.sanitize(JSON.parse(JSON.stringify(base))).repaired, false, '項目なし（2.4.0 以前の記録）');
  ok(!('maxComboSecret5' in RS.sanitize(base).state.records));
  [1, 5, 10].forEach((n) => {
    const d = RS.emptyState(); d.records.maxComboSecret5 = n;
    const r = RS.sanitize(d);
    eq([r.repaired, r.state.records.maxComboSecret5], [false, n], n + ' COMBO');
  });
  const big = RS.emptyState(); big.records.maxComboSecret5 = 50;
  eq([RS.sanitize(big).repaired, RS.sanitize(big).state.records.maxComboSecret5], [true, 10]);
  [0, -1, 1.5, '3', null, true].forEach((v) => {
    const d = RS.emptyState(); d.records.maxComboSecret5 = v;
    const r = RS.sanitize(d);
    ok(r.repaired && !('maxComboSecret5' in r.state.records), 'v=' + v);
  });
});

test('実績ID：定義にないID・重複・獲得していないNEWを取り除く', function () {
  const d = RS.emptyState();
  d.achievements.unlockedIds = ['A01', 'A01', 'Z99', 5, 'C10'];
  d.achievements.unseenIds = ['C10', 'B01', 'C10', 'Z99'];
  const r = RS.sanitize(d);
  ok(r.repaired);
  eq(r.state.achievements.unlockedIds, ['A01', 'C10']);
  eq(r.state.achievements.unseenIds, ['C10']);
});

test('正しいデータは直さない（退避もしない）。schemaVersion が違えば退避して使える部分を引き継ぐ', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  st.commitBattle(win(), X);
  eq(RS.parse(ls.data[KEY]).repaired, false);
  ok(!(BACKUP in ls.data));
  const d = disk(ls);
  d.schemaVersion = 99;
  ls.data[KEY] = JSON.stringify(d);
  const s2 = C.newStore(ls);
  eq(s2.load().records.wins, 1);
  ok(BACKUP in ls.data);
});

test('保存できない場合：saved:false を返し、対戦は続けられる。保存できるようになったら失った分も含めて保存する', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  st.commitBattle(win(), X);
  ls.failWrite = true;
  const r = st.commitBattle(win(), X);
  eq([r.saved, st.lastError], [false, 'write']);
  eq(disk(ls).records.wins, 1, '保存済みのデータは壊れない');
  eq(st.state.records.wins, 2, '画面では今回の分も数える');
  eq(st.load().records.wins, 2);
  ls.failWrite = false;
  eq(st.commitBattle(win(), X).saved, true);
  eq(disk(ls).records.wins, 3);
  eq(st.lastError, null);
});

test('保存できない間に獲得した実績は、次に保存できたときに1回だけ新規として扱う', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  ls.failWrite = true;
  const first = st.commitBattle(win(), X);
  ok(first.newIds.indexOf('A01') >= 0 && first.saved === false);
  ls.failWrite = false;
  const second = st.syncAchievements(X);
  eq(second, { newIds: [], saved: true });
  ok(disk(ls).achievements.unlockedIds.indexOf('A01') >= 0);
});

test('localStorage が使えない・例外を出す・読み取れない場合も止まらない。読めないデータを上書きしない', function () {
  [() => null, () => { throw new Error('SecurityError'); }].forEach((get) => {
    const st = RS.createStore(get);
    st.load();
    eq(st.commitBattle(win(), X).saved, false);
    eq(st.commitBattle(win(), X).saved, false);
    eq(st.state.records.wins, 2);
    eq(st.lastError, 'unavailable');
  });
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  st.commitBattle(win(), X);
  ls.failRead = true;
  eq(st.commitBattle(win(), X).saved, false);
  ls.failRead = false;
  eq(disk(ls).records.wins, 1);
  st.syncAchievements(X);
  eq(disk(ls).records.wins, 2);
});

test('リセット：このキーだけを初期化し、ほかの保存キーは変えない', function () {
  const ls = C.fakeStorage();
  const others = { 'secret4.settings.v1': '{"a":1}', 'secret4.mission.v1': '{"b":1}', 'secret4.mission.v2': '{"c":1}', 'secret4.tutorial.v1': '{"d":1}' };
  Object.assign(ls.data, others);
  const st = C.newStore(ls);
  st.commitBattle(win(), X);
  eq(st.reset(X), true);
  eq(st.state, RS.emptyState());
  eq(disk(ls), RS.emptyState());
  Object.keys(others).forEach((k) => eq(ls.data[k], others[k]));
  ok(ls.writes.every((k) => k === KEY));
});

test('リセット後：攻略記録・チュートリアルから判定できる実績は付け直す（NEWにはしない）', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  const ctx = { tutorial: true, chapterClears: [3, 3, 1, 0, 0, 0], normalStars: 20, exClear: false, exStars: 0 };
  st.commitBattle(win(), ctx);
  st.reset(ctx);
  eq(st.state.achievements.unlockedIds, ['G01', 'G02', 'G03', 'G08']);
  eq(st.state.achievements.unseenIds, []);
  eq(st.state.records.wins, 0);
});

test('本番のストア（S4.RecordsStore）は端末の localStorage を使い、ほかのキーへ書き込まない', function () {
  LS.writes.length = 0;
  S4.RecordsStore.commitBattle(win(), S4.Achievements.context());
  eq(LS.writes, [KEY]);
});

C.finish('累積記録・実績の保存');
