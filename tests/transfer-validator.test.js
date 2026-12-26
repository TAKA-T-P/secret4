/* SECRET 4 - 引き継ぎコードの中身の検証（transfer-validator.js、Ver.2.3.0）の自動テスト（Node.js）
 * 実行: node tests/transfer-validator.test.js
 */
'use strict';
const C = require('./transfer-common.js');
const R = require('./records-common.js');
const { S4, SAMPLES, sample, STAGES, ALL_IDS, payload, test, eq, ok, codeOfError } = C;
const check = (data, edit) => codeOfError(() => S4.TransferValidator.check(payload(data, edit)));
const base = SAMPLES.完全攻略();
/** edit を加えると expected で断られる */
const reject = (name, edit, expected) => eq(check(base, (p) => edit(p.data, p)), expected || 'invalid', name);

test('正しい記録はすべて通る（初期状態・序盤・中盤・全57★と全81実績・上限付近）', function () {
  Object.keys(SAMPLES).forEach((n) => eq(check(SAMPLES[n]()), null, n));
  const pr = S4.Mission.progress(base.mission);
  eq([pr.starTotal, pr.exStars, base.records.achievements.unlockedIds.length, base.records.records.maxCombo], [54, 3, 81, 8], '見本の内容');
});

test('実際の対戦の集計で作った記録が通る（2人・3人・タッグ、いろいろな勝ち方・負け方）', function () {
  const ls = R.fakeStorage();
  const st = R.newStore(ls);
  const X = R.S4.Achievements.emptyContext();
  let n = 0;
  const commit = (g) => { const d = R.S4.Records.evaluate(g, 0); ok(d, '確定'); st.commitBattle(d, X); n++; };
  ['1', '2', '3', '4', '5', 'MAX'].forEach((lv) => {
    [0, 3].forEach((shown) => { const g = R.newGame([lv]); R.reveal(g, 0, shown); R.finishOff(g, 0, 1); commit(g); });
    const lose = R.newGame([lv]);
    R.attack(lose, 0, 1);
    R.finishOff(lose, 1, 0);
    commit(lose);
  });
  [['1', '3'], ['MAX', 'MAX']].forEach((lv) => { const g = R.newGame(lv); R.finishOff(g, 0, 1); R.finishOff(g, 0, 2); commit(g); });
  [['1', '1', '1'], ['MAX', '2', 'MAX']].forEach((lv) => { const g = R.newGame(lv); R.finishOff(g, 0, 1); R.finishOff(g, 0, 3); commit(g); });
  ok(n === 22);
  const data = SAMPLES.初期状態();
  data.records = JSON.parse(ls.data['secret4.records.v1']);
  eq(check(data), null);
  eq(data.records.records.maxCombo, 8);
  ok(data.records.records.specials.doubleKnockout > 0 && data.records.records.specials.giantKilling > 0);
});

test('アプリ・日時・版の情報', function () {
  eq(codeOfError(() => S4.TransferValidator.check(null)), 'notSecret4');
  eq(codeOfError(() => S4.TransferValidator.check([1])), 'notSecret4');
  reject('別アプリ', (d, p) => { p.app = 'OTHER'; }, 'notSecret4');
  reject('新しい形式', (d, p) => { p.formatVersion = 2; }, 'tooNew');
  reject('形式なし', (d, p) => { delete p.formatVersion; });
  reject('日時', (d, p) => { p.exportedAt = 'きのう'; });
  reject('日時の形', (d, p) => { p.exportedAt = '2026-12-15'; });
  reject('アプリの版', (d, p) => { p.appVersion = '<b>2</b>'; });
  ['records', 'mission', 'tutorial'].forEach((k) => {
    reject(k + ' がない', (d) => { delete d[k]; });
    reject(k + ' が null', (d) => { d[k] = null; });
    reject(k + ' が配列', (d) => { d[k] = []; });
  });
  reject('余分なデータ', (d) => { d.settings = {}; });
  eq(check(base, (p) => { p.appVersion = '2.4.0'; }), null, 'アプリの版が違うだけなら読める');
  eq(check(base, (p) => { p.appVersion = '2.2.9'; }), null);
});

test('保存データの版：新しければ更新を案内、古ければ対応していない形式', function () {
  reject('records 2', (d) => { d.records.schemaVersion = 2; }, 'tooNew');
  reject('records 0', (d) => { d.records.schemaVersion = 0; }, 'tooOld');
  reject('mission 3', (d) => { d.mission.schemaVersion = 3; }, 'tooNew');
  reject('mission 1（旧ルール）', (d) => { d.mission.schemaVersion = 1; }, 'tooOld');
  reject('ruleVersion 新', (d) => { d.mission.ruleVersion = '3.0.0'; }, 'tooNew');
  reject('ruleVersion 旧', (d) => { d.mission.ruleVersion = '1.4.0'; }, 'tooOld');
  reject('missionRevision 新', (d) => { d.mission.missionRevision = '2.10.0'; }, 'tooNew');
  reject('missionRevision なし', (d) => { delete d.mission.missionRevision; });
  reject('tutorial 2', (d) => { d.tutorial.schemaVersion = 2; }, 'tooNew');
  reject('文字列の版', (d) => { d.records.schemaVersion = '1'; });
  reject('新しいアプリで増えた実績', (d, p) => { p.appVersion = '3.0.0'; d.records.achievements.unlockedIds.push('I01'); }, 'tooNew');
});

test('累積記録：負の数・小数・文字列・巨大な数・不足・余分な項目を、直さずに断る', function () {
  const paths = [['wins'], ['totalHits'], ['maxCombo'], ['totalPairs'], ['totalGuardBlocks'], ['totalKnockouts']]
    .concat(['winsByFormat', 'duelWinsByCpu', 'specials', 'challenges'].reduce((a, g) => a.concat(Object.keys(base.records.records[g]).map((k) => [g, k])), []));
  eq(paths.length, 6 + 3 + 6 + 7 + 3);
  paths.forEach((ps) => {
    const at = (d) => (ps.length === 2 ? d.records.records[ps[0]] : d.records.records);
    const k = ps[ps.length - 1];
    [-1, 1.5, '3', null, 1e300, true].forEach((v) => reject(ps + '=' + v, (d) => { at(d)[k] = v; }));
    reject(ps + ' がない', (d) => { delete at(d)[k]; });
  });
  reject('余分', (d) => { d.records.records.losses = 3; });
  reject('余分2', (d) => { d.records.extra = 1; });
  reject('9 COMBO', (d) => { d.records.records.maxCombo = 9; });
  [1, 5, 6, 7, 8].forEach((n) => eq(check(base, (p) => { p.data.records.records.maxCombo = n; }), null, n + ' COMBO'));
  // Secret5 の最高コンボ（2.4.1）：1～10 は通る。0・11・不正な値は断る（項目がないのは 2.4.0 以前の正しい形）
  [1, 5, 10].forEach((n) => eq(check(base, (p) => { p.data.records.records.maxComboSecret5 = n; }), null, 'Secret5 ' + n + ' COMBO'));
  [0, 11, -1, 1.5, '3', null, true].forEach((v) => reject('Secret5 ' + v, (d) => { d.records.records.maxComboSecret5 = v; }));
});

test('累積記録：集計上ありえない関係を断る', function () {
  const r = (fn) => (d) => fn(d.records.records);
  reject('勝利数の合計', r((x) => { x.wins++; }));
  reject('CPU別の合計', r((x) => { x.duelWinsByCpu['1']++; }));
  reject('PERFECT が個人戦より多い', r((x) => { x.specials.perfectWin = x.winsByFormat.duel + x.winsByFormat.triple + 1; }));
  reject('TEAM PERFECT がタッグ戦より多い', r((x) => { x.specials.teamPerfectWin = x.winsByFormat.tag + 1; }));
  reject('MAXへのPERFECT', r((x) => { x.challenges.perfectVsMaxWins = x.duelWinsByCpu.MAX + 1; }));
  reject('MAX×2への勝利', r((x) => { x.challenges.tripleMaxWins = x.winsByFormat.triple + 1; }));
  reject('攻撃成功より撃破が多い', r((x) => { x.totalKnockouts = x.totalHits + 1; }));
  reject('ペアよりガードが多い', r((x) => { x.totalGuardBlocks = x.totalPairs + 1; }));
  reject('攻撃成功0でコンボあり', r((x) => { x.totalHits = x.totalKnockouts = 0; }));
  reject('攻撃成功0で Secret5 のコンボあり', r((x) => { x.maxCombo = x.totalHits = x.totalKnockouts = 0; x.maxComboSecret5 = 3; }));
  reject('攻撃成功より Secret5 のコンボが多い', r((x) => { x.maxComboSecret5 = Math.min(10, x.totalHits + 1); x.totalHits = x.maxComboSecret5 - 1; x.totalKnockouts = Math.min(x.totalKnockouts, x.totalHits); x.maxCombo = Math.min(x.maxCombo, x.totalHits); }));
  // 2.4.0 で Secret5 だけを遊んだ記録：攻撃成功はあるが最高コンボは0（Secret5 のコンボを記録しなかった）。正しい記録として通す
  const s5 = SAMPLES.初期状態();
  Object.assign(s5.records.records, { wins: 0, totalHits: 3, maxCombo: 0 });
  eq(check(s5), null, '攻撃成功ありで最高コンボ0');
  // 特別勝利は同時に成り立つので、合計が勝利数を超えても正しい
  const d = SAMPLES.初期状態();
  Object.assign(d.records.records, { wins: 1, totalHits: 4, maxCombo: 4, totalKnockouts: 1 });
  d.records.records.winsByFormat.duel = d.records.records.duelWinsByCpu.MAX = 1;
  Object.assign(d.records.records.specials, { perfectWin: 1, giantKilling: 1 });
  d.records.records.challenges.perfectVsMaxWins = 1;
  eq(check(d), null);
});

test('実績：知らないID・重複・獲得していないNEW・真偽値でない完全制覇', function () {
  reject('知らないID', (d) => { d.records.achievements.unlockedIds[3] = 'Z99'; });
  reject('重複', (d) => { d.records.achievements.unlockedIds[3] = 'A01'; });
  reject('HTML', (d) => { d.records.achievements.unlockedIds[3] = '<img src=x onerror=alert(1)>'; });
  reject('NEW の重複', (d) => { d.records.achievements.unseenIds = ['A01', 'A01']; });
  reject('completeSeen', (d) => { d.records.achievements.completeSeen = 1; });
  eq(check(SAMPLES.中盤(), (p) => { p.data.records.achievements.unseenIds.push('A02'); }), 'invalid', '獲得していないNEW');
});

test('実績：攻略記録をリセットした後に残った攻略の実績・未視聴の完全制覇は正しい記録', function () {
  const d = SAMPLES.完全攻略();
  d.mission = SAMPLES.初期状態().mission;
  eq(check(d), null);
  d.records.achievements.completeSeen = false;
  eq(check(d), null);
  // 完全制覇のエンディングを見た印：ない記録（以前の版のコード）も正しい。true 以外は断る
  delete d.records.achievements.endingSeen;
  eq(check(d), null);
  d.records.achievements.endingSeen = true;
  eq(check(d), null);
  d.records.achievements.endingSeen = false;
  eq(check(d), 'invalid');
});

test('攻略記録：ステージID・項目・回数・達成フラグの矛盾を断る', function () {
  const s = (id, fn) => (d) => fn(d.mission.stages[id]);
  reject('知らないステージ', (d) => { d.mission.stages[19] = C.clone(d.mission.stages[1]); });
  reject('01 という表記', (d) => { d.mission.stages['01'] = C.clone(d.mission.stages[1]); });
  reject('項目の不足', s(3, (r) => { delete r.lastPlayedAt; }));
  reject('余分な項目', s(3, (r) => { r.memo = 'x'; }));
  reject('勝利なしの★', s(3, (r) => { r.missions.win = false; }));
  reject('文字列のフラグ', s(3, (r) => { r.missions.win = 'true'; }));
  reject('負の回数', s(3, (r) => { r.losses = -1; }));
  reject('勝敗の合計', s(3, (r) => { r.completedBattles++; }));
  reject('挑戦より対戦が多い', s(3, (r) => { r.attempts = r.completedBattles - 1; }));
  reject('巨大な回数', s(3, (r) => { r.attempts = 1e300; }));
  reject('残り枚数（個人戦5枚）', s(1, (r) => { r.bestRecords.maxRemainingOnWin = 5; }));
  reject('成功が攻撃より多い', s(1, (r) => { r.bestRecords.bestAccuracyOnWin = { hits: 5, attacks: 4 }; }));
  reject('9 COMBO', s(9, (r) => { r.bestRecords.maxCombo = 9; }));
  reject('日時', s(3, (r) => { r.firstClearedAt = 'x'; }));
  reject('途中のステージが未クリア', (d) => { d.mission.stages[5] = S4.Mission.emptyRecord(); });
  reject('EX以外の旧タッグ戦の記録', (d) => { d.mission.stages[3].legacyTagBest = C.clone(d.mission.stages.EX.legacyTagBest); });
});

test('攻略記録：ストーリー・演出・挑戦IDの一覧', function () {
  reject('知らないストーリー', (d) => { d.mission.readStoryIds.push('stage99'); });
  reject('既読の重複', (d) => { d.mission.readStoryIds.push(d.mission.readStoryIds[0]); });
  reject('既読とスキップの両方', (d) => { d.mission.skippedStoryIds.push(d.mission.readStoryIds[0]); });
  reject('知らない演出', (d) => { d.mission.seenCelebrationIds.push('x'); });
  reject('endingSeen', (d) => { d.mission.endingSeen = 'yes'; });
  reject('endingSeen がない', (d) => { delete d.mission.endingSeen; });
  reject('挑戦ログの状態', (d) => { d.mission.attemptLog[0].status = 'x'; });
  reject('挑戦ログの重複', (d) => { d.mission.attemptLog[1] = C.clone(d.mission.attemptLog[0]); });
  reject('挑戦IDの文字', (d) => { d.mission.attemptLog[0].id = '<script>'; });
  reject('挑戦ログが多すぎる', (d) => { for (let i = 0; i < 41; i++) d.mission.attemptLog.push({ id: 'x' + i, stageId: '1', status: 'done' }); });
});

test('チュートリアル：項目・型・クリア済みなのに案内を見ていない', function () {
  reject('型', (d) => { d.tutorial.completed = 1; });
  reject('余分', (d) => { d.tutorial.step = 3; });
  reject('矛盾', (d) => { d.tutorial.introSeen = false; });
});

test('プロトタイプを狙った項目名を受け付けない', function () {
  ['"__proto__":{"x":1},', '"constructor":1,'].forEach((s) => {
    const p = JSON.parse(JSON.stringify(payload(base)).replace('"records":{"schemaVersion"', '"records":{' + s + '"schemaVersion"'));
    eq(codeOfError(() => S4.TransferValidator.check(p)), 'invalid');
  });
  eq({}.x, undefined);
});

test('以前の条件で獲得した★（EXの特別ミッション）を取り消さない・未獲得の★を付けない', function () {
  const d = sample({ stages: STAGES.concat('EX'), ids: ALL_IDS.slice(0, 5) });
  d.mission.stages.EX.missions.special = true; // 自己ベストは4 COMBO未満でも、獲得済みなら有効
  d.mission.stages.EX.bestRecords.maxCombo = 2;
  eq(check(d), null);
});

C.run('引き継ぎデータの検証');
