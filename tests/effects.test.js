/* SECRET 4 - 演出・CPUキャラクター・セリフ・特別勝利の判定・乱数の独立性の自動テスト（Node.js）
 * 実行: node tests/effects.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
const FILES = ['config.js', 'audio-config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'cpu-characters.js', 'cpu-dialogue.js', 'special-results.js', 'battle-effects.js'];
FILES.forEach(function (f) {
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
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }

/* ---------- 勝敗スナップショットを作る補助 ---------- */
function res(o) {
  // o.players: [{type, level, remaining, maxCombo, knockouts}], o.winner
  const players = o.players.map(function (p, i) {
    return { id: i, type: p.type || 'human', level: p.level || null, remaining: p.remaining == null ? 0 : p.remaining, stats: { maxCombo: p.maxCombo || 0, knockouts: p.knockouts || 0 } };
  });
  const w = o.winner == null ? null : players[o.winner];
  return { winnerId: o.winner, perfect: !!w && w.remaining === 4, players: players };
}

/* =================== 特別勝利 =================== */

test('特別勝利: PERFECT WIN（4枚すべて裏向きのまま勝利）', function () {
  const r = res({ winner: 0, players: [{ remaining: 4 }, { remaining: 0 }] });
  ok(S4.Special.isPerfect(r));
  eq(S4.Special.evaluate(r, { solo: false }).main, 'perfect');
});

test('特別勝利: MIRACLE WIN（残り1枚で勝利）', function () {
  const r = res({ winner: 1, players: [{ remaining: 0 }, { remaining: 1 }] });
  ok(S4.Special.isMiracle(r) && !S4.Special.isPerfect(r));
  eq(S4.Special.evaluate(r, {}).main, 'miracle');
});

test('特別勝利: GIANT KILLING（人間1人の対戦で Lv.MAX を含むCPUに勝利。人間2人以上・Lv.MAXなし・CPUの勝利では不成立）', function () {
  const base = { winner: 0, players: [{ remaining: 2 }, { type: 'cpu', level: 'MAX' }, { type: 'cpu', level: '3' }] };
  ok(S4.Special.isGiantKilling(res(base), { solo: true }));
  eq(S4.Special.evaluate(res(base), { solo: true }).main, 'giant');
  ok(!S4.Special.isGiantKilling(res(base), { solo: false }), 'not solo');
  ok(!S4.Special.isGiantKilling(res({ winner: 0, players: [{ remaining: 2 }, { type: 'cpu', level: '5' }] }), { solo: true }), 'no MAX');
  ok(!S4.Special.isGiantKilling(res({ winner: 1, players: [{}, { type: 'cpu', level: 'MAX', remaining: 2 }] }), { solo: true }), 'cpu won');
});

test('特別勝利: SURVIVOR（旧4人個人戦用）は Ver.2.0.0 で廃止', function () {
  ok(S4.Special.isSurvivor === undefined, 'isSurvivor removed');
  ok(!S4.Special.WIN_INFO.survivor && !S4.Special.BADGE_LABEL.survivor, 'no survivor title/badge');
  const r = res({ winner: 2, players: [{}, {}, { remaining: 2 }] });
  eq(S4.Special.evaluate(r, {}).main, 'winner');
});

test('特別勝利: 優先順位 PERFECT > MIRACLE > GIANT KILLING > WINNER、主表示は1つで残りはバッジ', function () {
  const lv = [{ remaining: 4, maxCombo: 4, knockouts: 1 }, { type: 'cpu', level: 'MAX' }, { type: 'cpu', level: '2' }];
  const a = S4.Special.evaluate(res({ winner: 0, players: lv }), { solo: true });
  eq(a, { main: 'perfect', badges: ['giant', 'combo4', 'complete'], winnerId: 0, winnerTeamId: null });
  lv[0].remaining = 1;
  eq(S4.Special.evaluate(res({ winner: 0, players: lv }), { solo: true }).main, 'miracle');
  eq(S4.Special.evaluate(res({ winner: 0, players: lv }), { solo: true }).badges, ['giant', 'combo4', 'complete']);
  lv[0].remaining = 2;
  eq(S4.Special.evaluate(res({ winner: 0, players: lv }), { solo: true }).main, 'giant');
  eq(S4.Special.evaluate(res({ winner: 0, players: lv }), { solo: false }).main, 'winner');
  eq(S4.Special.evaluate(res({ winner: 0, players: [{ remaining: 2 }, {}] }), {}), { main: 'winner', badges: [], winnerId: 0, winnerTeamId: null });
});

test('特別勝利: 最大コンボのバッジは実際の最大コンボ数（4～8 COMBO）。3以下はなし', function () {
  [[3, null], [4, '4 COMBO'], [5, '5 COMBO'], [7, '7 COMBO'], [8, '8 COMBO']].forEach(function (c) {
    const e = S4.Special.evaluate(res({ winner: 0, players: [{ remaining: 2, maxCombo: c[0] }, {}, {}] }), {});
    const labels = e.badges.map(S4.Special.badgeLabel);
    eq(labels.filter(function (l) { return /COMBO/.test(l); })[0] || null, c[1], 'maxCombo ' + c[0]);
  });
});

/* ---------- タッグ戦の勝敗スナップショット ---------- */
function tagRes(o) {
  // o.players: [{type, level, remaining, eliminated, maxCombo, knockouts, hits}]（0・2：BLACK、1・3：RED）, o.win: 'black'|'red'
  const players = o.players.map(function (p, i) {
    return {
      id: i, type: p.type || 'cpu', level: p.level || '3', teamId: i % 2 === 0 ? 'black' : 'red',
      remaining: p.remaining == null ? 0 : p.remaining, eliminated: p.eliminated != null ? p.eliminated : (p.remaining || 0) === 0,
      stats: { maxCombo: p.maxCombo || 0, knockouts: p.knockouts || 0, hits: p.hits || 0 }
    };
  });
  const teams = ['black', 'red'].map(function (id) {
    const ms = players.filter(function (p) { return p.teamId === id; });
    return {
      id: id, won: id === o.win, memberIds: ms.map(function (p) { return p.id; }),
      remainingCards: ms.reduce(function (s, p) { return s + p.remaining; }, 0),
      aliveCount: ms.filter(function (p) { return !p.eliminated; }).length,
      stats: {
        maxCombo: Math.max.apply(null, ms.map(function (p) { return p.stats.maxCombo; })),
        knockouts: ms.reduce(function (s, p) { return s + p.stats.knockouts; }, 0),
        hits: ms.reduce(function (s, p) { return s + p.stats.hits; }, 0)
      }
    };
  });
  const wt = teams.filter(function (t) { return t.won; })[0];
  return { battleType: 'tag', winnerId: null, winnerTeamId: o.win, teamPerfectWin: wt.remainingCards === 8, perfect: wt.remainingCards === 8, players: players, teams: teams };
}

test('特別勝利（タッグ戦）: TEAM PERFECT WIN は勝利チームの合計8枚が裏向きのとき（一方だけ4枚では不成立）', function () {
  const a = tagRes({ win: 'black', players: [{ remaining: 4, type: 'human' }, {}, { remaining: 4 }, {}] });
  ok(S4.Special.isTeamPerfect(a));
  eq(S4.Special.evaluate(a, { solo: true }).main, 'teamPerfect');
  ok(!S4.Special.isPerfect(a), 'individual PERFECT is separate');
  const b = tagRes({ win: 'black', players: [{ remaining: 4, type: 'human' }, {}, { remaining: 2 }, {}] });
  ok(!S4.Special.isTeamPerfect(b), 'only one member at 4');
  eq(S4.Special.evaluate(b, { solo: true }).main, 'teamWin');
});

test('特別勝利（タッグ戦）: TEAM MIRACLE WIN（勝利チームの裏向きの合計が1枚）・TEAM COMEBACK（味方1人が脱落した状態から勝利）', function () {
  const m = tagRes({ win: 'red', players: [{ type: 'human' }, { remaining: 1 }, {}, { remaining: 0 }] });
  ok(S4.Special.isTeamMiracle(m));
  ok(S4.Special.isTeamComeback(m));
  const e = S4.Special.evaluate(m, { solo: false });
  eq(e.main, 'teamMiracle');
  eq(e.badges, ['teamComeback']);
  eq(e.winnerTeamId, 'red');
  const c = tagRes({ win: 'red', players: [{ type: 'human' }, { remaining: 3 }, {}, { remaining: 0 }] });
  eq(S4.Special.evaluate(c, { solo: false }).main, 'teamComeback');
  const n = tagRes({ win: 'red', players: [{ type: 'human' }, { remaining: 2 }, {}, { remaining: 1 }] });
  ok(!S4.Special.isTeamComeback(n), 'both alive');
  eq(S4.Special.evaluate(n, { solo: false }).main, 'teamWin');
});

test('特別勝利（タッグ戦）: 優先順位 TEAM PERFECT > TEAM MIRACLE > GIANT KILLING > TEAM COMEBACK > チーム勝利', function () {
  // GIANT KILLING：人間1人の対戦で、敵チームに Lv.MAX がいる対戦に人間のチームが勝利
  const p = function (rem0, rem2) {
    return tagRes({ win: 'black', players: [{ type: 'human', remaining: rem0 }, { level: 'MAX' }, { remaining: rem2, maxCombo: 5, knockouts: 1 }, {}] });
  };
  eq(S4.Special.evaluate(p(4, 4), { solo: true }), { main: 'teamPerfect', badges: ['giant', 'combo5', 'complete'], winnerId: null, winnerTeamId: 'black' });
  eq(S4.Special.evaluate(p(1, 0), { solo: true }).main, 'teamMiracle');
  eq(S4.Special.evaluate(p(1, 0), { solo: true }).badges, ['giant', 'teamComeback', 'combo5', 'complete']);
  eq(S4.Special.evaluate(p(2, 0), { solo: true }).main, 'giant');
  eq(S4.Special.evaluate(p(2, 0), { solo: false }).main, 'teamComeback', 'no GIANT KILLING with 2+ humans');
  eq(S4.Special.evaluate(p(2, 1), { solo: false }).main, 'teamWin');
  // 味方チームに Lv.MAX がいても GIANT KILLING ではない
  const ally = tagRes({ win: 'black', players: [{ type: 'human', remaining: 2 }, {}, { level: 'MAX', remaining: 2 }, {}] });
  ok(!S4.Special.isGiantKilling(ally, { solo: true }), 'MAX is an ally');
});

test('特別勝利（タッグ戦）: 人間1人の対戦は人間のチームの勝敗で判定（人間が脱落しても味方が勝てば勝利／負ければ DEFEAT）', function () {
  const won = tagRes({ win: 'black', players: [{ type: 'human', remaining: 0 }, {}, { remaining: 2 }, {}] });
  ok(won.players[0].eliminated);
  eq(S4.Special.evaluate(won, { solo: true }).main, 'teamComeback');
  const lost = tagRes({ win: 'red', players: [{ type: 'human', remaining: 0 }, { remaining: 4 }, {}, { remaining: 4 }] });
  eq(S4.Special.evaluate(lost, { solo: true }).main, 'teamDefeat');
  ok(S4.Special.isDefeat('teamDefeat') && S4.Special.isDefeat('defeat') && !S4.Special.isDefeat('teamWin'));
  eq(S4.Special.evaluate(lost, { solo: false }).main, 'teamPerfect', 'with 2+ humans the winning team gets the normal title');
});

test('特別勝利: 人間1人の対戦でCPUが勝ったら DEFEAT（特別勝利の演出は出さない）', function () {
  const r = res({ winner: 1, players: [{}, { type: 'cpu', level: 'MAX', remaining: 4 }] });
  eq(S4.Special.evaluate(r, { solo: true }).main, 'defeat');
  eq(S4.Special.evaluate(r, { solo: false }).main, 'perfect', 'with 2+ humans the CPU winner gets the normal title');
});

test('特別勝利: 判定は結果を変更しない（読み取りのみ）', function () {
  const r = res({ winner: 0, players: [{ remaining: 4, maxCombo: 4 }, { type: 'cpu', level: 'MAX' }, {}, {}] });
  const before = JSON.stringify(r);
  S4.Special.evaluate(r, { solo: true });
  eq(JSON.stringify(r), before);
});

test('コンボ演出: 1～10 のタイトルと文言（4 COMBO は「完全解読」ではない。9・10 は数字だけ正しく、演出は 8 と同じ）', function () {
  eq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return S4.Special.comboInfo(n).title; }),
    ['HIT！', '2 COMBO！', '3 COMBO！', '4 COMBO！', '5 COMBO！', '6 COMBO！', '7 COMBO！', '8 COMBO！', '9 COMBO！', '10 COMBO！']);
  eq([9, 10].map(function (n) { return S4.Special.comboInfo(n).sub; }), ['究極の完全解読！', '究極の完全解読！']);
  eq([9, 10].map(function (n) { return S4.Special.comboInfo(n).tier; }), [8, 8], '演出の段階は 8 が最大');
  eq(S4.Special.comboInfo(8), { title: '8 COMBO！', sub: '究極の完全解読！', tier: 8 });
  // 勝利演出のバッジも正しい数字（Secret5 の 10 COMBO）
  eq(['combo4', 'combo8', 'combo9', 'combo10'].map(S4.Special.badgeLabel), ['4 COMBO', '8 COMBO', '9 COMBO', '10 COMBO']);
  const res = { battleType: 'free', winnerId: 0, players: [{ id: 0, type: 'human', won: true, remaining: 3, stats: { maxCombo: 10, knockouts: 2 } }, { id: 1 }, { id: 2 }], perfect: false };
  ok(S4.Special.evaluate(res, {}).badges.indexOf('combo10') >= 0, 'combo10 badge');
  eq([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return S4.Special.comboInfo(n).sub; }),
    ['推理成功！', '連続推理成功！', '鋭い推理力！', '驚異の推理力！', '見事な読み！', '超絶推理！', '真実はここにある！', '究極の完全解読！']);
  eq([1, 4, 5, 8].map(function (n) { return S4.Special.comboInfo(n).tier; }), [1, 4, 5, 8]);
});

test('コンボ演出: 5～8 COMBO の色（バナー・連続攻撃の表示・粒）と盤面の光が CSS に用意されている', function () {
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'effects.css'), 'utf8');
  [5, 6, 7, 8].forEach(function (n) {
    ok(css.indexOf('.fx-hit.tier-' + n + ' ') >= 0, 'banner tier ' + n);
    ok(css.indexOf('.co-combo-title.tier-' + n + ' ') >= 0, 'combo title tier ' + n);
    ok(css.indexOf('.fx-p-tier' + n + ' ') >= 0, 'particles tier ' + n);
  });
  ok(css.indexOf('.battle.fx-combo5::after') >= 0 && css.indexOf('.battle.fx-combo8::after') >= 0, 'board glow');
  ok(css.indexOf('.fx-double-ko') >= 0, 'DOUBLE KNOCKOUT');
});

test('特別勝利: 実際の対戦の結果（3人個人戦・CPUのみ・30局）でも判定が定義どおり', function () {
  for (let s = 1; s <= 30; s++) {
    const lv = ['5', 'MAX', '3'];
    const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 0, types: ['cpu', 'cpu', 'cpu'], levels: lv, rng: S4.CPU.seededRng(s) });
    const d = new S4.CpuDriver(g, S4.CPU.setupCpus(g, lv, s * 7));
    g.startBattle();
    d.runToEnd();
    const r = g.result;
    const e = S4.Special.evaluate(r, { solo: false });
    const w = r.players[r.winnerId];
    const exp = w.remaining === 4 ? 'perfect' : w.remaining === 1 ? 'miracle' : 'winner';
    eq(e.main, exp, 'seed ' + s);
    eq(e.badges.indexOf('complete') >= 0, w.stats.knockouts > 0);
    eq(e.badges.some(function (b) { return /^combo\d$/.test(b); }), w.stats.maxCombo >= 4);
  }
});

test('特別勝利: 実際のタッグ戦の結果（CPUのみ・30局）でも判定が定義どおり', function () {
  const seen = {};
  for (let s = 1; s <= 30; s++) {
    const lv = ['5', 'MAX', '3', '1'];
    const g = new S4.Game({ playerCount: 4, difficulty: 'basic', firstPlayer: s % 4, types: ['cpu', 'cpu', 'cpu', 'cpu'], levels: lv, rng: S4.CPU.seededRng(s) });
    const d = new S4.CpuDriver(g, S4.CPU.setupCpus(g, lv, s * 7));
    g.startBattle();
    d.runToEnd();
    const r = g.result;
    eq(r.battleType, 'tag');
    const e = S4.Special.evaluate(r, { solo: false });
    const t = r.teams.filter(function (x) { return x.id === r.winnerTeamId; })[0];
    const exp = t.remainingCards === 8 ? 'teamPerfect' : t.remainingCards === 1 ? 'teamMiracle' : t.aliveCount < 2 ? 'teamComeback' : 'teamWin';
    eq(e.main, exp, 'seed ' + s);
    eq(e.winnerTeamId, r.winnerTeamId);
    eq(e.badges.indexOf('complete') >= 0, t.stats.knockouts > 0);
    seen[e.main] = true;
  }
  ok(Object.keys(seen).length >= 2, 'several outcomes: ' + Object.keys(seen).join(','));
});

/* =================== CPUキャラクター =================== */

test('キャラクター: レベルごとのキャラクター（指示書どおり）', function () {
  const exp = { 1: ['pico', 'ピコ', '🐣', '見習い探偵'], 2: ['mimi', 'ミミ', '🐰', '新人探偵'], 3: ['fox', 'フォックス', '🦊', 'ベテラン探偵'], 4: ['wolf', 'ウルフ', '🐺', '敏腕探偵'], 5: ['owl', 'アウル', '🦉', '名探偵'], MAX: ['phantom', 'ファントム', '🐉', 'マスターディテクティブ'] };
  Object.keys(exp).forEach(function (lv) {
    const c = S4.cpuCharacter(lv);
    eq([c.id, c.name, c.icon, c.title], exp[lv], 'Lv' + lv);
    ok(c.profile && c.description && c.themeColor && 'portrait' in c, 'fields ' + lv);
  });
  eq(Object.keys(S4.CPU_CHARACTERS).sort(), Object.keys(S4.CPU_PROFILES).sort(), 'one character per CPU level');
});

test('キャラクター: CPUの名前はキャラクター名。同じキャラクターが複数なら①②③', function () {
  const a = S4.buildLineup({ mode: 'cpu', playerCount: 4, levels: [null, '3', '3', '3'] });
  eq(a.map(function (p) { return p.name; }).slice(1), ['フォックス①', 'フォックス②', 'フォックス③']);
  eq(a.map(function (p) { return p.cpuNo; }), [null, 1, 2, 3], 'cpu numbers kept separately');
  const b = S4.buildLineup({ mode: 'cpu', playerCount: 4, levels: [null, '1', 'MAX', '1'] });
  eq(b.map(function (p) { return p.name; }).slice(1), ['ピコ①', 'ファントム', 'ピコ②']);
  eq(b.map(function (p) { return p.charId; }).slice(1), ['pico', 'phantom', 'pico']);
  const c = S4.buildLineup({ mode: 'versus', playerCount: 3, types: ['human', 'cpu', 'human'], levels: [null, '5', null], names: ['A', '', 'C'] });
  eq(c.map(function (p) { return p.name; }), ['A', 'アウル', 'C']);
});

test('キャラクター: キャラクターはCPUの強さに影響しない（レベルの設定値は変わらず、名前が違っても同じ行動）', function () {
  const run = function (rename) {
    const lv = [null, '3', '3'];
    const g = new S4.Game({ playerCount: 3, difficulty: 'basic', firstPlayer: 1, types: ['cpu', 'cpu', 'cpu'], levels: ['3', '3', '3'], rng: S4.CPU.seededRng(77) });
    if (rename) g.players.forEach(function (p, i) { p.name = 'X' + i; });
    const d = new S4.CpuDriver(g, S4.CPU.setupCpus(g, ['3', '3', '3'], 5));
    g.startBattle();
    d.runToEnd();
    return JSON.stringify({ log: g.publicLog, w: g.result.winnerId });
  };
  eq(run(false), run(true));
  ok(!JSON.stringify(S4.CPU_CHARACTERS).match(/memory|forget|inference|aggress/i), 'no strength parameters');
});

/* =================== セリフ =================== */

test('セリフ: 全キャラクター・全イベントのセリフがある', function () {
  const ev = ['start', 'thinking', 'pair', 'attack', 'hit', 'miss', 'combo', 'guard', 'turnEnd', 'lose', 'win'];
  ['pico', 'mimi', 'fox', 'wolf', 'owl', 'phantom'].forEach(function (id) {
    ev.forEach(function (e) { ok(S4.CPU_DIALOGUE[id][e] && S4.CPU_DIALOGUE[id][e].length >= 2, id + '.' + e); });
  });
  eq(S4.CPU_SPEECH_RATE, { start: 1, thinking: 0.35, pair: 0.75, attack: 0.6, hit: 0.55, miss: 0.55, combo: 0.7, guard: 0.8, turnEnd: 0.25, lose: 1, win: 1 });
});

test('セリフ: 表示時間（通常0.8～1.5秒、開始・勝敗は1.5～2.5秒）', function () {
  ['thinking', 'pair', 'attack', 'hit', 'miss', 'combo', 'guard', 'turnEnd'].forEach(function (e) {
    const t = S4.Dialogue.durationOf(e);
    ok(t >= 800 && t <= 1500, e + ' ' + t);
  });
  ['start', 'win', 'lose'].forEach(function (e) {
    const t = S4.Dialogue.durationOf(e);
    ok(t >= 1500 && t <= 2500, e + ' ' + t);
  });
});

test('セリフ: 非公開情報（手札・中央カード・記憶・推理の内容）を含まない（決まった文言のみで、ゲームの状態を受け取らない）', function () {
  const all = [];
  Object.keys(S4.CPU_DIALOGUE).forEach(function (id) {
    Object.keys(S4.CPU_DIALOGUE[id]).forEach(function (e) { S4.CPU_DIALOGUE[id][e].forEach(function (l) { all.push(l); }); });
  });
  all.forEach(function (l) {
    ok(!/[{}$%<>]/.test(l), 'no template: ' + l);
    ok(!/[0-9０-９]/.test(l.replace('もう1回', '')), 'no card value: ' + l);
    ok(!/(枚目|番目|左から|右から|位置|残り|持って|手札は|中央の)/.test(l), 'no location hint: ' + l);
  });
  // pick は キャラクターID・イベント・区別用の番号だけを受け取る
  eq(S4.Dialogue.pick.length, 4);
  S4.FxRandom.seed(3);
  for (let i = 0; i < 300; i++) {
    const l = S4.Dialogue.pick('phantom', 'attack', 1, true);
    ok(all.indexOf(l) >= 0, 'fixed line');
  }
});

test('セリフ: 表示確率（各イベント約±5%）・同じセリフの連続を避ける', function () {
  S4.FxRandom.seed(12345);
  S4.Dialogue.reset();
  Object.keys(S4.CPU_SPEECH_RATE).forEach(function (e) {
    let shown = 0;
    let prev = null;
    let repeats = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const l = S4.Dialogue.pick('fox', e, 2);
      if (l) {
        shown++;
        if (l === prev) repeats++;
        prev = l;
      }
    }
    ok(Math.abs(shown / N - S4.CPU_SPEECH_RATE[e]) < 0.05, e + ' rate ' + shown / N);
    eq(repeats, 0, e + ' repeated line');
  });
});

test('セリフ: 演出専用の乱数を使い、Math.random・ゲームの乱数・CPUの乱数を使わない', function () {
  const orig = ctx.Math.random;
  let used = 0;
  ctx.Math.random = function () { used++; return orig(); };
  try {
    for (let i = 0; i < 200; i++) S4.Dialogue.pick('owl', 'hit', i % 3);
  } finally {
    ctx.Math.random = orig;
  }
  eq(used, 0, 'Math.random calls');
  ['cpu-dialogue.js', 'battle-effects.js', 'special-results.js', 'cpu-characters.js', 'audio.js', 'bgm.js'].forEach(function (f) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const calls = src.match(/Math\.random\s*\(/g) || [];
    eq(calls.length, 0, f + ' calls Math.random');
    ok(!/(game|cpu|this|g)\.rng\b|seededRng/.test(src), f + ' uses game/CPU rng');
  });
});

/* =================== 乱数の独立性（演出の設定を変えても対戦結果が同じ） =================== */

function playHeadless(seed, n, levels, fx) {
  const g = new S4.Game({ playerCount: n, difficulty: n === 3 ? 'beginner' : 'basic', firstPlayer: seed % n, types: new Array(n).fill('cpu'), levels: levels, rng: S4.CPU.seededRng(seed) });
  const d = new S4.CpuDriver(g, S4.CPU.setupCpus(g, levels, seed * 31));
  const startHands = JSON.stringify(g.players.map(function (p) { return p.hand.map(function (h) { return h.value; }); }));
  g.startBattle();
  const center = JSON.stringify(g.center.map(function (s) { return s.card ? s.card.value : null; }));
  S4.FxPrefs.set({ mode: fx.mode, speech: fx.speech });
  S4.FxRandom.seed(fx.fxSeed);
  S4.Dialogue.reset();
  let lastLog = 0;
  for (let k = 0; k < 6000 && g.phase !== P.GAME_OVER; k++) {
    if (!d.stepHeadless()) break;
    // 実際の画面と同じように、操作のたびに演出用の乱数を（設定によって異なる回数）消費する
    const fresh = g.publicLog.slice(lastLog);
    lastLog = g.publicLog.length;
    fresh.forEach(function (e) {
      const pid = e.player != null ? e.player : e.attacker != null ? e.attacker : 0;
      const ch = S4.cpuCharacter(levels[pid] || '3').id;
      if (fx.speech) ['thinking', 'attack', 'hit', 'miss', 'pair', 'guard', 'combo', 'turnEnd'].forEach(function (ev) { S4.Dialogue.pick(ch, ev, pid); });
      const particles = S4.FxPrefs.isSimple() ? 4 : 26;
      for (let i = 0; i < particles * 3; i++) S4.FxRandom.next();
    });
  }
  const r = g.result;
  return JSON.stringify({
    startHands: startHands,
    center: center,
    log: g.publicLog,
    winner: r && (r.winnerId != null ? r.winnerId : r.winnerTeamId),
    winnerTeam: r && r.winnerTeamId,
    teams: r && r.teams,
    elim: r && r.eliminationOrder,
    turns: r && r.turns,
    stats: r && r.players.map(function (p) { return p.stats; }),
    hands: r && r.players.map(function (p) { return p.hand; })
  });
}

test('乱数の独立性: 同じシードなら、演出モード・セリフ・演出用の乱数に関係なく、手札・中央・行動・勝者・脱落順・ターン数・統計・公開ログが同じ（2～4人×各12局×5設定）', function () {
  const combos = [
    { mode: 'standard', speech: true, fxSeed: 1 },
    { mode: 'standard', speech: false, fxSeed: 99 },
    { mode: 'simple', speech: true, fxSeed: 4242 },
    { mode: 'simple', speech: false, fxSeed: 7 },
    { mode: 'standard', speech: true, fxSeed: 123456789 }
  ];
  const lvSets = { 2: ['3', 'MAX'], 3: ['1', '5', '3'], 4: ['2', '4', 'MAX', '1'] };
  let games = 0;
  [2, 3, 4].forEach(function (n) {
    for (let s = 1; s <= 12; s++) {
      const seed = 1000 * n + s;
      const ref = playHeadless(seed, n, lvSets[n], combos[0]);
      ok(JSON.parse(ref).winner != null, 'finished');
      combos.slice(1).forEach(function (fx, i) {
        const got = playHeadless(seed, n, lvSets[n], fx);
        if (got !== ref) throw new Error('differs: n=' + n + ' seed=' + seed + ' combo=' + (i + 1));
      });
      games++;
    }
  });
  ok(games === 36);
  S4.FxPrefs.set({ mode: 'standard', speech: true });
});

test('乱数の独立性: 演出用の乱数を進めてもゲーム・CPUの乱数の列は変わらない', function () {
  const a = S4.CPU.seededRng(5);
  const b = S4.CPU.seededRng(5);
  const xs = [];
  const ys = [];
  for (let i = 0; i < 50; i++) {
    xs.push(a());
    for (let k = 0; k < 7; k++) { S4.FxRandom.next(); S4.Dialogue.pick('mimi', 'hit', 0); }
    ys.push(b());
  }
  eq(xs, ys);
});

test('演出の設定: シンプル演出・視差効果を減らす設定の判定', function () {
  S4.FxPrefs.set({ mode: 'simple' });
  ok(S4.FxPrefs.isSimple());
  S4.FxPrefs.set({ mode: 'bogus' });
  eq(S4.FxPrefs.mode, 'simple', 'invalid ignored');
  S4.FxPrefs.set({ mode: 'standard' });
  ok(!S4.FxPrefs.isSimple());
  S4.FxPrefs.reduced = true;
  ok(S4.FxPrefs.isSimple(), 'prefers-reduced-motion');
  S4.FxPrefs.reduced = false;
  S4.FxPrefs.set({ speech: false });
  eq(S4.FxPrefs.speech, false);
  S4.FxPrefs.set({ speech: 'x' });
  eq(S4.FxPrefs.speech, false, 'non-boolean ignored');
  S4.FxPrefs.set({ speech: true });
});

test('演出の時間: 情報を見せる時間はシンプル演出でも短くならない（タイミング定数は1つ）', function () {
  const T = S4.TIMING;
  ok(T.BATTLE_START_MS >= 1200 && T.BATTLE_START_MS <= 1800, 'battle start ' + T.BATTLE_START_MS);
  ok(T.ATTACK_FX_MS >= 300 && T.ATTACK_FX_MS <= 500, 'attack fx');
  ok(T.CLIMAX_MS >= 800 && T.CLIMAX_MS <= 1200, 'climax');
  ok(T.WIN_BUTTON_DELAY_MS >= 2000 && T.WIN_BUTTON_DELAY_MS <= 3000, 'win 2-3s');
  ok(T.WIN_BUTTON_DELAY_MS + T.PERFECT_EXTRA_MS >= 3000 && T.WIN_BUTTON_DELAY_MS + T.PERFECT_EXTRA_MS <= 4000, 'perfect 3-4s');
  ok(T.MISMATCH_SHOW_MS >= 2000, 'mismatch kept at 2s ' + T.MISMATCH_SHOW_MS);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
