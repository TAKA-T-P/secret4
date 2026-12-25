/* SECRET 4 - 勝ち抜きバトル（gauntlet.js、Ver.2.3.1）の自動テスト（Node.js）
 * 実行: node tests/gauntlet.test.js
 * キャラカードの抽選・各回戦の対戦設定・勝敗による進行・解放条件・実績「グランドチャンピオン」を確かめる。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./records-common.js');
const { S4, test, eq, ok } = C;
// records-common.js が読み込んだ S4 に gauntlet.js を追加する
const G = (function () {
  new Function('globalThis', fs.readFileSync(path.join(__dirname, '..', 'js', 'gauntlet.js'), 'utf8'))({ S4: S4 });
  return S4.Gauntlet;
})();

/** 決まった順に値を返す乱数（シャッフルの確認用） */
function seq(seed) {
  let s = seed >>> 0;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** 左から順にめくって、最後まで勝ち進める */
function playAll(run, results) {
  const log = [];
  for (let i = 0; i < 4; i++) {
    while (G.drawsLeft(run) > 0) {
      const pos = run.cards.findIndex((_, k) => run.opened.indexOf(k) < 0);
      ok(G.draw(run, pos).ok);
    }
    log.push(G.settings(run, 'YOU'));
    const out = G.finish(run, results ? results[i] : true);
    if (out !== 'next') return { log: log, out: out };
  }
  return { log: log, out: null };
}

test('4回戦の形式（2.4.1）：2人基本 → 4人タッグ基本 → 3人基本 → 2人 Secret5（決勝）。めくる枚数は 1・2・2・1 で合計6枚', function () {
  eq(G.ROUNDS.map((r) => [r.playerCount, r.difficulty, r.draws]), [[2, 'basic', 1], [4, 'basic', 2], [3, 'basic', 2], [2, 'secret5', 1]]);
  eq(G.ROUNDS.map((r) => r.rule), ['基本ルール', '基本ルール', '基本ルール', 'Secret5']);
  eq(G.ROUNDS.reduce((n, r) => n + r.draws, 0), 6);
  ok(G.ROUNDS[3].final && G.ROUNDS[1].ally);
  // ルールの定義が存在する
  G.ROUNDS.forEach((r) => ok(S4.getRule(r.playerCount, r.difficulty)));
});

test('キャラカードは6人のCPUを1枚ずつ。挑戦ごとにシャッフルされる', function () {
  const a = G.create(seq(1));
  eq(a.cards.slice().sort(), ['1', '2', '3', '4', '5', 'MAX'].sort());
  const orders = new Set();
  for (let i = 0; i < 30; i++) orders.add(G.create(seq(i + 1)).cards.join(','));
  ok(orders.size > 10, '並びが変わる');
});

test('一度めくったカードはめくれない。決められた枚数をめくると対戦の準備ができ、それ以上めくれない', function () {
  const run = G.create(seq(3));
  eq([run.status, G.drawsLeft(run)], ['draw', 1]);
  const r1 = G.draw(run, 2);
  ok(r1.ok && r1.done);
  eq(r1.level, run.cards[2]);
  eq(run.status, 'ready');
  eq(G.draw(run, 3).ok, false, '準備後はめくれない');
  G.finish(run, true);
  eq(G.draw(run, 2).ok, false, '同じカード');
  eq(G.draw(run, 9).ok, false, '範囲外');
  eq(G.drawsLeft(run), 2);
  ok(G.draw(run, 0).ok);
  eq(run.status, 'draw');
  ok(G.draw(run, 1).ok);
  eq(run.status, 'ready');
});

test('4連勝で6人全員と1回ずつ戦い、優勝する。同じ相手と2回は戦わない', function () {
  for (let s = 1; s <= 50; s++) {
    const run = G.create(seq(s));
    const r = playAll(run);
    eq(r.out, 'champion');
    eq(run.status, 'cleared');
    eq(run.wins, 4);
    const foes = run.opponents.reduce((a, o) => a.concat(o), []);
    eq(foes.slice().sort(), ['1', '2', '3', '4', '5', 'MAX'].sort());
  }
});

test('対戦設定：1回戦の相手が2回戦の味方（3P♣）。敵は2P♥・4P♦。3人対戦は2P・3P、決勝は2Pが相手', function () {
  const run = G.create(seq(7));
  const { log } = playAll(run);
  const o = run.opponents;
  eq([log[0].playerCount, log[0].difficulty, log[0].levels], [2, 'basic', [null, o[0][0]]]);
  eq([log[1].playerCount, log[1].difficulty, log[1].levels], [4, 'basic', [null, o[1][0], o[0][0], o[1][1]]]);
  eq([log[2].playerCount, log[2].difficulty, log[2].levels], [3, 'basic', [null, o[2][0], o[2][1]]]);
  eq([log[3].playerCount, log[3].difficulty, log[3].levels], [2, 'secret5', [null, o[3][0]]]);
  log.forEach((s) => eq([s.mode, s.firstPlayer, s.names[0]], ['cpu', 'random', 'YOU']));
  // 実際の対戦の並び：味方は人間と同じチーム、相手は敵チーム
  const lineup = S4.buildLineup(log[1]);
  const game = new S4.Game({ playerCount: 4, difficulty: 'basic', firstPlayer: 'random', names: lineup.map((p) => p.name), types: lineup.map((p) => p.type), levels: lineup.map((p) => p.level) });
  eq(game.players[2].teamId, game.players[0].teamId);
  eq(game.players[2].level, o[0][0]);
  ok(game.players[1].teamId !== game.players[0].teamId && game.players[3].teamId !== game.players[0].teamId);
});

test('1回でも負けたら終わり（コンティニューなし）。負けた後はめくれず、結果も変えられない', function () {
  [0, 1, 2, 3].forEach((lose) => {
    const run = G.create(seq(lose + 11));
    const res = [true, true, true, true];
    res[lose] = false;
    const r = playAll(run, res);
    eq(r.out, 'lost');
    eq([run.status, run.wins, run.round], ['lost', lose, lose]);
    eq(G.draw(run, run.cards.findIndex((_, k) => run.opened.indexOf(k) < 0)).ok, false);
    eq(G.finish(run, true), null);
  });
});

test('人間の勝敗：個人戦は1Pの勝利、タッグ戦はチームの勝利（1Pが脱落していても勝ち）', function () {
  eq(G.humanWon({ result: { players: [{ won: true }] } }), true);
  eq(G.humanWon({ result: { players: [{ won: false }] } }), false);
  eq(G.humanWon({ result: null }), false);
  const g = C.newGame(['1']);
  C.finishOff(g, 0, 1);
  eq(G.humanWon(g), true);
});

test('解放条件：STAGE EX をクリアしたときだけ', function () {
  const orig = S4.MissionStore.progress;
  S4.MissionStore.progress = () => ({ cleared: {} });
  eq(G.unlocked(), false);
  S4.MissionStore.progress = () => ({ cleared: { [S4.MISSION_EX_ID]: 1 } });
  eq(G.unlocked(), true);
  S4.MissionStore.progress = () => { throw new Error('broken'); };
  eq(G.unlocked(), false);
  S4.MissionStore.progress = orig;
});

test('実績「グランドチャンピオン」（H07）：究極の挑戦・LEGEND。優勝したときだけ獲得し、ほかの記録では獲得しない', function () {
  const A = S4.Achievements;
  const d = A.get('H07');
  eq([d.category, d.rarity, d.name], ['ultimate', 'legend', 'グランドチャンピオン']);
  const R = S4.Records;
  ok(R.ELIGIBLE_MODES.indexOf('gauntlet') >= 0, '勝ち抜きバトルの対戦も累積記録の対象');
  ok(A.newlyMet(R.empty(), A.emptyContext(), []).indexOf('H07') < 0);
  ok(A.newlyMet(R.empty(), Object.assign(A.emptyContext(), { gauntletChampion: true }), []).indexOf('H07') >= 0);
  // 一度獲得したら、ほかの対戦の記録（gauntletChampion: false）で取り消されない
  const st = C.newStore(C.fakeStorage());
  eq(st.syncAchievements(Object.assign(A.emptyContext(), { gauntletChampion: true })).newIds, ['H07']);
  eq(st.syncAchievements(A.emptyContext()).newIds, []);
  eq(st.load().achievements.unlockedIds, ['H07']);
  eq(st.syncAchievements(Object.assign(A.emptyContext(), { gauntletChampion: true })).newIds, [], '2回目の優勝では獲得しない');
});

test('実績コレクション：H07 は勝ち抜きバトルの開放前、H06 は STAGE EX の出現前に条件を隠す（獲得済み・開放後は見せる。ほかの実績は隠さない）', function () {
  const A = S4.Achievements;
  const d = A.get('H07');
  const d6 = A.get('H06');
  const orig = S4.MissionStore.progress;
  S4.MissionStore.progress = () => ({ cleared: {}, exUnlocked: false });
  eq(A.isSecret(d, false), true);
  eq(A.isSecret(d, true), false, '獲得済みなら隠さない');
  eq(A.isSecret(d6, false), true, 'STAGE EX の出現前は H06 も隠す');
  eq(A.isSecret(d6, true), false, 'H06 も獲得済みなら隠さない');
  eq(S4.ACHIEVEMENTS.filter(x => A.isSecret(x, false)).map(x => x.id).sort(), ['H06', 'H07'], '隠すのは H06・H07 だけ');
  eq(A.SECRET_TEXT, '？？？');
  ok(A.SECRET_HINT.indexOf('勝ち抜き') < 0 && A.SECRET_HINT.indexOf('⚔') < 0 && A.SECRET_HINT.indexOf('EX') < 0, 'ヒントでモードやステージを明かさない');
  S4.MissionStore.progress = () => ({ cleared: {}, exUnlocked: true });
  eq(A.isSecret(d6, false), false, 'STAGE EX が出現したら H06 は見せる');
  eq(A.isSecret(d, false), true, 'EX が出ただけでは H07 は隠したまま');
  S4.MissionStore.progress = () => ({ cleared: { [S4.MISSION_EX_ID]: 1 }, exUnlocked: true });
  eq(A.isSecret(d, false), false, '開放後は見せる');
  S4.MissionStore.progress = () => { throw new Error('broken'); };
  eq(A.isSecret(d6, false), true, '攻略記録が読めなくても止まらない');
  S4.MissionStore.progress = orig;
});

/* ---------- サウンドテスト（sound-test.js、2.3.1）：勝ち抜きバトルの優勝で解放 ---------- */
const loadJs = (f) => new Function('globalThis', fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'))({ S4: S4 });
if (!S4.AUDIO_CONFIG) loadJs('audio-config.js');
if (!S4.Audio) loadJs('audio.js');
loadJs('sound-test.js');
const ST = S4.SoundTest;

test('サウンドテストの解放：実績 H07（勝ち抜きバトルの優勝）を持っているときだけ。記録が読めなくても止まらない', function () {
  const orig = S4.RecordsStore;
  S4.RecordsStore = { state: { achievements: { unlockedIds: ['A01', 'H05', 'H06'] } } };
  eq(ST.unlocked(), false, 'STAGE EX クリアだけでは解放しない');
  S4.RecordsStore.state.achievements.unlockedIds.push('H07');
  eq(ST.unlocked(), true);
  S4.RecordsStore = { get state() { throw new Error('broken'); } };
  eq(ST.unlocked(), false);
  S4.RecordsStore = undefined;
  eq(ST.unlocked(), false);
  S4.RecordsStore = orig;
  eq(ST.UNLOCK_ID, 'H07');
  eq(ST.UNLOCK_MESSAGE, 'サウンドテストがオープン！設定画面からゲーム中の好きな曲を聴けるようになりました。');
});

test('サウンドテストの一覧：BGM（08 champion・09 ending2）と、すべての効果音を名前つきで1回ずつ。ending2 は実績の完全制覇の後だけ', function () {
  const orig = S4.RecordsStore;
  const all = S4.ACHIEVEMENTS.map((d) => d.id);
  S4.RecordsStore = { state: { achievements: { unlockedIds: all.filter((id) => id !== 'A08') } } };
  let bgm = ST.bgmList();
  eq(bgm.map((b) => b.id), ['title', 'setup', 'battle', 'climax', 'result', 'tournament', 'ending', 'champion'], '完全制覇の前は8曲（ending2 は出さない）');
  eq(bgm.map((b) => b.no), [1, 2, 3, 4, 5, 6, 7, 8], '曲の番号');
  S4.RecordsStore = { state: { achievements: { unlockedIds: all } } };
  bgm = ST.bgmList();
  eq(bgm.map((b) => b.id).sort(), Object.keys(S4.AUDIO_CONFIG.bgm).sort(), '完全制覇の後は BGM をすべて聴ける');
  eq(bgm.map((b) => b.id + ':' + b.no).slice(-2), ['champion:8', 'ending2:9'], 'champion は 08・ending2 は 09');
  ok(bgm.length === 9 && bgm.every((b) => b.name && b.note), '曲名と使う場面');
  eq(bgm.filter((b) => !b.loop).map((b) => b.id), ['ending', 'ending2'], 'ループしない曲');
  S4.RecordsStore = { get state() { throw new Error('broken'); } };
  eq(ST.bgmList().length, 8, '記録が読めなくても止まらない');
  S4.RecordsStore = orig;
  const groups = ST.seGroups();
  const ids = [].concat.apply([], groups.map((g) => g.items.map((x) => x.id)));
  eq(ids.slice().sort(), S4.Audio.ids().slice().sort(), '効果音はすべて聴ける');
  eq(new Set(ids).size, ids.length, '同じ音を2回並べない');
  ok(groups.every((g) => g.name !== 'そのほか'), 'すべての効果音に名前がある');
  ok(groups.every((g) => g.items.every((x) => x.name && x.name !== x.id)), '名前は日本語・表示用');
});

C.finish('勝ち抜きバトル');
