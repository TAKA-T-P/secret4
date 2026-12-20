/* SECRET 4 - 実績80種類（achievement-config.js・achievements.js、Ver.2.2.0）の自動テスト（Node.js）
 * 実行: node tests/achievements.test.js
 * 指示書 §14 の一覧（ID・名前・レアリティ・目標値）を、実装とは別にここへ書き写して照合する。
 */
'use strict';
const C = require('./records-common.js');
const { S4, LS, test, eq, ok } = C;
const A = S4.Achievements;
const DEFS = S4.ACHIEVEMENTS;
const R = S4.Records;

/** 指示書 §14：[ID, 名前, レアリティ, 目標値] */
const SPEC = `
A01 探偵の第一歩 N 1|A02 勝利への道 N 3|A03 勝利を重ねて N 5|A04 勝利を呼ぶ探偵 R 10|A05 勝利の達人 R 20|A06 百戦錬磨の探偵 SR 30|A07 勝利のマスター UR 50|A08 伝説の探偵 L 100
B01 一騎打ちの勝者 N 1|B02 一騎打ちの達人 R 10|B03 一騎打ちの覇者 SR 30|B04 三つ巴の勝者 N 1|B05 三つ巴の達人 R 5|B06 三つ巴の覇者 SR 20|B07 はじまりの絆 N 1|B08 名コンビ R 5|B09 最強のタッグ SR 10
C01 はじめての推理 N 1|C02 鋭い直感 N 10|C03 鋭き推理者 R 30|C04 推理の達人 R 50|C05 推理マスター SR 100|C06 謎を解き続ける者 UR 300
C07 連続推理 N 2|C08 冴えわたる頭脳 R 3|C09 驚異の推理力 SR 4|C10 究極の完全解読 L 5|C11 秘密を暴く者 R 10|C12 真実を暴く探偵 SR 30|C13 完全解読マスター UR 100
D01 記憶の第一歩 N 1|D02 ペアハンター N 5|D03 記憶の名人 R 10|D04 記憶の達人 R 20|D05 メモリーマスター SR 30|D06 究極の記憶術 UR 50
D07 危機一髪！ N 1|D08 秘密の守護者 R 5|D09 鉄壁の守り SR 10|D10 絶対防御 UR 30
E01 見習い探偵を超えて N 1|E02 新人探偵を超えて N 1|E03 ベテランを超えて R 1|E04 敏腕探偵を超えて R 1|E05 名探偵を超えて SR 1|E06 最強を超えし者 SR 1
E07 ピコの好敵手 R 5|E08 ミミの好敵手 R 5|E09 フォックスの好敵手 SR 5|E10 ウルフの好敵手 SR 5|E11 アウルの好敵手 UR 5|E12 ファントムの好敵手 UR 5
F01 完全勝利 R 1|F02 完璧なる探偵 SR 5|F03 パーフェクトマスター UR 10|F04 奇跡の逆転 N 1|F05 奇跡を起こす者 SR 10|F06 ジャイアントキラー SR 1|F07 巨人を倒し続ける者 UR 10
F08 最強のコンビ L 1|F09 あきらめない心 R 1|F10 絆の勝利 N 1|F11 二重完全解読 SR 1|F12 ダブルノックアウトマスター UR 5
G01 探偵への招待状 N 1|G02 推理のはじまり N 3|G03 小さな手がかり N 3|G04 知恵比べ R 3|G05 冷静なる推理 R 3|G06 名探偵の試練 SR 3|G07 消えた秘宝の真相 UR 3|H05 究極の推理戦 UR 1|G08 星を集める探偵 R 18|G09 星を極める探偵 SR 36|G10 伝説の完全攻略 UR 54
H01 ライバル完全制覇 UR 6|H02 三つ巴の頂点 UR 3|H03 最強タッグへの挑戦 UR 3|H04 真の完全勝利 L 1|H06 究極の名探偵 L 57|H07 グランドチャンピオン L 1`
  .trim().split(/[|\n]/).map((s) => s.trim().split(' '));

/** 記録・攻略記録の値だけを v にする（実装の判定関数は使わず、保存データの場所を直接書き換える） */
const SETTERS = {
  A: (v) => ({ r: { wins: v } }),
  B: (v, n) => ({ r: { winsByFormat: { duel: n <= 3 ? v : 0, triple: n >= 4 && n <= 6 ? v : 0, tag: n >= 7 ? v : 0 } } }),
  C: (v, n) => ({ r: n <= 6 ? { totalHits: v } : (n <= 10 ? { maxCombo: v } : { totalKnockouts: v }) }),
  D: (v, n) => ({ r: n <= 6 ? { totalPairs: v } : { totalGuardBlocks: v } }),
  E: (v, n) => ({ r: { duelWinsByCpu: { [['1', '2', '3', '4', '5', 'MAX'][(n - 1) % 6]]: v } } }),
  F: (v, n) => ({ r: { specials: { [n <= 3 ? 'perfectWin' : n <= 5 ? 'miracleWin' : n <= 7 ? 'giantKilling' : n === 8 ? 'teamPerfectWin' : n === 9 ? 'teamMiracleWin' : n === 10 ? 'teamComeback' : 'doubleKnockout']: v } } }),
  G: (v, n) => ({ x: n === 1 ? { tutorial: v >= 1 } : (n <= 7 ? { chapterClears: [1, 2, 3, 4, 5, 6].map((c) => (c === n - 1 ? v : 0)) } : { normalStars: v }) }),
  H: (v, n) => [
    { r: { duelWinsByCpu: Object.fromEntries(['1', '2', '3', '4', '5', 'MAX'].map((k, i) => [k, i < v ? 5 : 4])) } },
    { r: { challenges: { tripleMaxWins: v } } }, { r: { challenges: { tagVsDoubleMaxWins: v } } }, { r: { challenges: { perfectVsMaxWins: v } } },
    { x: { exClear: v >= 1 } }, { x: { normalStars: Math.min(54, v), exStars: Math.max(0, v - 54) } }, { x: { gauntletChampion: v >= 1 } }][n - 1]
};
function situation(id, v) {
  const s = SETTERS[id[0]](v, Number(id.slice(1)));
  const r = R.empty();
  Object.keys(s.r || {}).forEach((k) => { if (typeof s.r[k] === 'object') Object.assign(r[k], s.r[k]); else r[k] = s.r[k]; });
  return { r: r, x: Object.assign(A.emptyContext(), s.x || {}) };
}
/** ほかの記録をすべて最大にして、対象の値だけを v にする */
function maxed(id, v) {
  const r = R.empty();
  (function fill(o) { Object.keys(o).forEach((k) => { if (typeof o[k] === 'object') fill(o[k]); else o[k] = k === 'maxCombo' ? 8 : 999; }); })(r);
  const x = { tutorial: true, chapterClears: [3, 3, 3, 3, 3, 3], normalStars: 54, exClear: true, exStars: 3 };
  const s = SETTERS[id[0]](v, Number(id.slice(1)));
  Object.keys(s.r || {}).forEach((k) => { if (typeof s.r[k] === 'object') Object.assign(r[k], s.r[k]); else r[k] = s.r[k]; });
  return { r: r, x: Object.assign(x, s.x || {}) };
}
const metAt = (id, v) => { const s = situation(id, v); return A.newlyMet(s.r, s.x, []); };

/* ---------- 定義 ---------- */

test('実績は81種類（2.3.1 で H07 を追加）。ID・名前・レアリティ・目標値が指示書 §14 と一致する', function () {
  eq(SPEC.length, 81);
  eq(DEFS.length, 81);
  SPEC.forEach(([id, name, code, target], i) => {
    const d = DEFS[i];
    eq([d.id, d.name, S4.ACHIEVEMENT_RARITIES.find((r) => r.id === d.rarity).code, d.condition.target], [id, name, code, Number(target)], id);
  });
  eq(new Set(DEFS.map((d) => d.id)).size, 81);
  eq(new Set(DEFS.map((d) => d.name)).size, 81);
});

test('すべての実績に、名前・説明・カテゴリー・レアリティ・モチーフ・判定条件・ヒントがある', function () {
  DEFS.forEach((d) => {
    ok(d.name && d.description && d.icon && d.condition && d.condition.type, d.id);
    ok(S4.ACHIEVEMENT_CATEGORIES.some((c) => c.id === d.category && c.prefix === ({ H01: 'E', H05: 'G', H06: 'G' }[d.id] || d.id[0])), d.id + ' category');
    ok(A.rarityRank(d.rarity) >= 0, d.id + ' rarity');
    ok(A.progress(d, R.empty(), A.emptyContext(), false).hint, d.id + ' hint');
  });
});

test('カテゴリー別の件数：8・9・13・10・13・12・12・4（H07 は究極の挑戦。H01 はライバル攻略、H05・H06 は名探偵への道）', function () {
  const c = A.counts([]);
  eq(S4.ACHIEVEMENT_CATEGORIES.map((x) => c.categories[x.id].total), [8, 9, 13, 10, 13, 12, 12, 4]);
  eq(c.all, { got: 0, total: 81 });
});

test('レアリティ別の件数：N19・R21・SR19・UR16・L6（2.3.1 で LEGEND の H07 を追加）', function () {
  const c = A.counts([]);
  eq(S4.ACHIEVEMENT_RARITIES.map((x) => c.rarities[x.id].total), [19, 21, 19, 16, 6]);
  eq(S4.ACHIEVEMENT_RARITIES.map((x) => SPEC.filter((s) => s[2] === x.code).length), [19, 21, 19, 16, 6]);
  eq(DEFS.filter((d) => d.rarity === 'legend').map((d) => d.id), ['A08', 'C10', 'F08', 'H04', 'H06', 'H07']);
});

test('最高条件：勝利100・コンボ5（6～8の専用実績なし）・PERFECT 10・MIRACLE 10・CPU別5・形式別20（2人対戦は30）', function () {
  const max = (f) => Math.max(...DEFS.filter(f).map((d) => d.condition.target));
  eq(max((d) => d.condition.type === 'wins'), 100);
  eq(max((d) => d.condition.type === 'maxCombo'), 5);
  eq(max((d) => d.condition.key === 'perfectWin'), 10);
  eq(max((d) => d.condition.key === 'miracleWin'), 10);
  eq(max((d) => d.condition.type === 'cpuWins'), 5);
  eq(max((d) => d.condition.type === 'duelWins'), 30);
  eq(max((d) => /^(triple|tag)Wins$/.test(d.condition.type)), 20);
});

test('説明文と判定条件の数が一致する', function () {
  DEFS.forEach((d) => {
    const c = d.condition;
    if (c.target === 1 || c.type === 'rivals') return;
    ok(d.description.indexOf(String(c.target)) >= 0, d.id + ' ' + d.description);
    if (d.mark && /^\d+$/.test(d.mark)) eq(Number(d.mark), c.target, d.id + ' mark');
  });
  DEFS.filter((d) => d.condition.type === 'cpuWins').forEach((d) => ok(d.description.indexOf(S4.cpuCharacter(d.condition.level).name) === 0, d.id));
  DEFS.filter((d) => d.condition.type === 'chapter').forEach((d) => ok(d.description.indexOf('第' + d.condition.chapter + '章') === 0, d.id));
});

/* ---------- 境界値（全81種類） ---------- */

SPEC.forEach(([id, name, code, t]) => {
  const target = Number(t);
  test('境界値 ' + id + ' ' + name + '：' + (target - 1) + ' では未獲得・' + target + ' で獲得', function () {
    ok(metAt(id, 0).indexOf(id) < 0, '0');
    ok(metAt(id, target - 1).indexOf(id) < 0, 'target - 1');
    ok(metAt(id, target).indexOf(id) >= 0, 'target');
    // その値だけで決まる（ほかの記録がすべて最大でも、対象の値が足りなければ獲得しない）
    const full = maxed(id, target - 1);
    ok(A.newlyMet(full.r, full.x, []).indexOf(id) < 0, 'others maxed');
  });
});

test('8 COMBOでも C10（5 COMBO以上）を獲得し、2～5 COMBO の4種類をまとめて獲得する', function () {
  eq(metAt('C10', 8), ['C07', 'C08', 'C09', 'C10']);
  eq(metAt('C10', 5), ['C07', 'C08', 'C09', 'C10']);
  eq(metAt('C10', 4), ['C07', 'C08', 'C09']);
});

test('途中の条件もまとめて獲得する（攻撃成功 1回 → 10回 など）', function () {
  eq(metAt('C01', 10), ['C01', 'C02']);
  eq(metAt('A08', 100).filter((x) => x[0] === 'A').length, 8);
  eq(metAt('E01', 5), ['E01', 'E07'], 'ピコ5勝');
});

test('H01：6人のうち1人でも5勝に届かなければ獲得しない。好敵手6種類（E07～E12）がそろうと同時に獲得する', function () {
  const r = R.empty();
  Object.assign(r.duelWinsByCpu, { 1: 9, 2: 9, 3: 9, 4: 9, 5: 9 });
  ok(!A.isMet(A.get('H01'), r, A.emptyContext()));
  r.duelWinsByCpu.MAX = 4;
  ok(!A.isMet(A.get('H01'), r, A.emptyContext()));
  const before = A.newlyMet(r, A.emptyContext(), []);
  eq(before.filter((id) => /^E(0[7-9]|1[0-2])$/.test(id)).length, 5);
  r.duelWinsByCpu.MAX = 5;
  eq(A.newlyMet(r, A.emptyContext(), before), ['E12', 'H01']);
});

/* ---------- 獲得の維持・重複・完全制覇 ---------- */

test('一度獲得した実績は失われず、重複して獲得しない', function () {
  const st = C.newStore(C.fakeStorage());
  const ctx = Object.assign(A.emptyContext(), { chapterClears: [3, 0, 0, 0, 0, 0], normalStars: 18 });
  eq(st.syncAchievements(ctx).newIds, ['G02', 'G08']);
  eq(st.syncAchievements(ctx).newIds, []);
  // 攻略記録をリセットしても、獲得済みの実績は残る
  eq(st.syncAchievements(A.emptyContext()).newIds, []);
  eq(st.load().achievements.unlockedIds, ['G02', 'G08']);
});

test('完全制覇：81種類すべて獲得したときだけ complete。演出の表示済みは保存される', function () {
  eq(A.counts(A.ids().slice(1)).complete, false);
  eq(A.counts(A.ids()).complete, true);
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  st.markCompleteSeen();
  eq(C.newStore(ls).load().achievements.completeSeen, true);
});

test('完全制覇のエンディング：見たときだけ印が付き、見る前の記録の形は変わらない。リセットで消える', function () {
  const ls = C.fakeStorage();
  const st = C.newStore(ls);
  const S = require('./records-common.js').S4.RecordsStorage;
  eq(Object.keys(S.emptyState().achievements), ['unlockedIds', 'unseenIds', 'completeSeen']);
  st.markCompleteSeen();
  eq(st.needsEnding(), false, '80種類そろっていない');
  const d = st.load();
  d.achievements.unlockedIds = A.ids();
  ls.setItem(S.KEY, S.serialize(d));
  st.load();
  eq(st.needsEnding(), true, '以前に完全制覇した記録');
  eq(S.sanitize(d).repaired, false);
  st.markEndingSeen();
  eq([st.needsEnding(), C.newStore(ls).load().achievements.endingSeen], [false, true]);
  eq('endingSeen' in S.sanitize({ schemaVersion: 1, records: d.records, achievements: Object.assign({}, d.achievements, { endingSeen: 1 }) }).state.achievements, false);
  st.reset(A.emptyContext());
  eq('endingSeen' in st.load().achievements, false);
});

/* ---------- 進み具合の表示 ---------- */

test('進み具合：累積型は「今の記録：7／10回」「あと3回で獲得！」と割合', function () {
  const s = situation('F03', 7);
  const p = A.progress(A.get('F03'), s.r, s.x, false);
  eq([p.kind, p.now, p.rest, p.ratio], ['count', '今の記録：7／10回', 'あと3回で獲得！', 0.7]);
});

test('進み具合：コンボ型は最高記録と、2人対戦では最大4 COMBO の案内', function () {
  const s = situation('C10', 3);
  const p = A.progress(A.get('C10'), s.r, s.x, false);
  eq([p.kind, p.now, p.rest, p.ratio], ['combo', '今の最高記録：3 COMBO', null, null]);
  ok(/最大4 COMBO/.test(p.hint) && /5 COMBO/.test(p.hint));
});

test('進み具合：1回だけの条件に割合を出さない／獲得済みは未達成のように表示しない', function () {
  const s = situation('F08', 0);
  const p = A.progress(A.get('F08'), s.r, s.x, false);
  eq([p.kind, p.now, p.rest, p.ratio], ['single', null, null, null]);
  const over = situation('A01', 40);
  const q = A.progress(A.get('A03'), over.r, over.x, true);
  eq([q.done, q.now, q.rest, q.ratio], [true, null, null, 1]);
});

/* ---------- 既存の攻略記録との連携 ---------- */

function missionState(wins, stars) {
  const s = S4.MissionStorage.emptyState();
  wins.forEach((id) => {
    const r = S4.Mission.emptyRecord();
    r.attempts = r.completedBattles = r.wins = 50;
    r.missions = { win: true, defense: stars >= 2, special: stars >= 3 };
    s.stages[String(id)] = r;
  });
  return s;
}
function withMission(state, tutorial) {
  LS.data = { 'secret4.mission.v2': JSON.stringify(state), 'secret4.tutorial.v1': JSON.stringify({ schemaVersion: 1, introSeen: true, completed: !!tutorial }) };
  LS.writes.length = 0;
  S4.MissionStore.load();
  const before = JSON.stringify(LS.data);
  const st = C.newStore(C.fakeStorage());
  const ids = st.syncAchievements(A.context()).newIds;
  eq(JSON.stringify(LS.data), before, '既存の保存データを変更しない');
  eq(LS.writes, []);
  return { ids: ids, records: st.state.records };
}
const normal = Array.from({ length: 18 }, (x, i) => i + 1);

test('既存の記録：チュートリアルのクリアで G01、章の3ステージすべての勝利で章の実績', function () {
  eq(withMission(missionState([]), true).ids, ['G01']);
  eq(withMission(missionState([1, 2], 3)).ids, [], '2ステージだけでは章クリアにならない');
  eq(withMission(missionState([1, 2, 3], 1)).ids, ['G02']);
  for (let c = 1; c <= 6; c++) ok(withMission(missionState([c * 3 - 2, c * 3 - 1, c * 3], 1)).ids.indexOf('G0' + (c + 1)) >= 0, 'chapter ' + c);
});

test('既存の記録：通常ステージの★18・36・54。EXの★は含めない', function () {
  eq(withMission(missionState(normal, 1)).ids.filter((x) => /G08|G09|G10/.test(x)), ['G08']);
  eq(withMission(missionState(normal, 2)).ids.filter((x) => /G08|G09|G10/.test(x)), ['G08', 'G09']);
  eq(withMission(missionState(normal, 3)).ids.filter((x) => /G08|G09|G10/.test(x)), ['G08', 'G09', 'G10']);
  const s = missionState([1, 2, 3, 4, 5], 3); // 15個
  s.stages.EX = missionState(['EX'], 3).stages.EX; // ＋EX 3個
  ok(withMission(s).ids.indexOf('G08') < 0);
});

test('既存の記録：EXクリアで H05、通常＋EXの★57個で H06', function () {
  ok(withMission(missionState(normal.concat('EX'), 1)).ids.indexOf('H05') >= 0);
  ok(withMission(missionState(normal.concat('EX'), 2)).ids.indexOf('H06') < 0);
  ok(withMission(missionState(normal.concat('EX'), 3)).ids.indexOf('H06') >= 0);
  // EXの★が3個でも、通常ステージの★が1ステージ分足りなければ獲得しない（合計57個が必要）。合計56個でも獲得しない
  ok(withMission(missionState(normal.slice(1).concat('EX'), 3)).ids.indexOf('H06') < 0);
  eq([A.newlyMet(R.empty(), Object.assign(A.emptyContext(), { normalStars: 54, exStars: 2 }), []).indexOf('H06') >= 0,
    A.newlyMet(R.empty(), Object.assign(A.emptyContext(), { normalStars: 54, exStars: 3 }), []).indexOf('H06') >= 0], [false, true]);
});

test('既存の記録：旧EXタッグ戦（2.0.0）のクリアでは H02 を付けない。過去の勝利数から累積記録を作らない', function () {
  const s = missionState(normal.concat('EX'), 3);
  delete s.missionRevision;
  const r = withMission(s, true);
  eq(r.ids, ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'H05', 'G08', 'G09', 'G10', 'H06'], '対象の12種類だけ');
  eq(r.records, R.empty());
});

C.finish('実績81種類');
