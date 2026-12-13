/* SECRET 4 - CPU同士の自動対戦（開発者用のバランス検証ツール, Node.js）
 *
 * 使い方:
 *   node tests/cpu-balance.js --players 2 --levels 1,5 --rule basic --games 1000 --seed 12345
 *   node tests/cpu-balance.js --players 3 --levels 1,3,MAX --rule basic --games 1000 --seed 12345
 *   node tests/cpu-balance.js --matrix --rule basic --games 1000 --seed 1     （2人対戦の総当たり）
 *   node tests/cpu-balance.js --suite --rule basic --games 1000 --seed 1      （3人対戦の代表的な構成：指示書 §48-2）
 *   node tests/cpu-balance.js --tag 1,1 --vs 3,3 --rule basic --games 1024    （4人タッグ戦：BLACK側 vs RED側の構成）
 *   node tests/cpu-balance.js --tagsuite --rule basic --games 1024 --seed 1   （4人タッグ戦の代表的な構成：指示書 §48-3）
 *   オプション: --rule beginner|basic（normal は basic と同じ） --first random|rotate|0..3  --json
 *
 * アニメーション・効果音・思考待ち時間は使わず、通常のゲームエンジンとCPU思考アルゴリズムで対戦する。
 * 先攻と座席の偏りを避けるため、既定では対戦ごとに先攻を順番に回し、座席（マーク）もローテーションする。
 * タッグ戦は「構成A（--tag）・構成B（--vs）」を、チーム（BLACK／RED）・チーム内の座席・先攻の全32通りで
 * 順番に入れ替えて対戦し、構成ごと・先攻チーム別・座席別の勝率を個別に集計する。
 * 最大ターン数は S4.CPU_MAX_TURNS（400）。上限に達した対戦は未決着として数え、勝者を決めない。
 * ※ CPUシミュレーションによる目安であり、人間どうしの実測結果とは区別する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadS4() {
  const ctx = { console: console, Math: Math, Date: Date };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  ['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js',
    'cpu-strategy.js', 'cpu.js', 'cpu-controller.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
  });
  return ctx.S4;
}

function levelArg(s) {
  return s.split(',').map(function (x) { return x.trim().toUpperCase() === 'MAX' ? 'MAX' : x.trim(); });
}

function parseArgs(argv) {
  const o = { players: 2, levels: null, rule: 'basic', games: 200, seed: 12345, first: 'rotate', matrix: false, suite: false, tag: null, vs: null, tagsuite: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = function () { return argv[++i]; };
    if (a === '--players') o.players = Number(next());
    else if (a === '--levels') o.levels = levelArg(next());
    else if (a === '--rule') { const r = next(); o.rule = r === 'normal' ? 'basic' : r; }
    else if (a === '--games') o.games = Number(next());
    else if (a === '--seed') o.seed = Number(next());
    else if (a === '--first') o.first = next();
    else if (a === '--matrix') o.matrix = true;
    else if (a === '--suite') o.suite = true;
    else if (a === '--tag') o.tag = levelArg(next());
    else if (a === '--vs') o.vs = levelArg(next());
    else if (a === '--tagsuite') o.tagsuite = true;
    else if (a === '--json') o.json = true;
  }
  return o;
}

/**
 * 対戦を1回行う。
 * @param {string[]} seatLevels 座席（プレイヤー番号）ごとのレベル
 */
function playGame(S4, opt) {
  const game = new S4.Game({
    playerCount: opt.seatLevels.length,
    difficulty: opt.rule,
    firstPlayer: opt.first,
    types: opt.seatLevels.map(function () { return 'cpu'; }),
    levels: opt.seatLevels,
    names: opt.seatLevels.map(function (l, i) { return 'CPU' + (i + 1); }),
    rng: S4.CPU.seededRng(opt.seed),
    now: function () { return 0; }
  });
  // めくるフェーズの省略（合法的な2枚がない）の回数を数える（ゲームの処理は変えない）
  let turnStarts = 0;
  let memorySkips = 0;
  const begin = game.beginTurn.bind(game);
  game.beginTurn = function () {
    const r = begin();
    if (r && r.ok) { turnStarts++; if (r.memorySkipped) memorySkips++; }
    return r;
  };
  const cpus = S4.CPU.setupCpus(game, opt.seatLevels, opt.seed ^ 0x5bd1e995);
  game.startBattle();
  const driver = new S4.CpuDriver(game, cpus);
  const r = driver.runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  const memoryTurns = {};
  game.publicLog.forEach(function (e) {
    if (e.type === 'center_flip') memoryTurns[e.player] = (memoryTurns[e.player] || 0) + 0.5;
  });
  return { game: game, finished: r.finished, aborted: r.aborted, memoryTurns: memoryTurns, first: game.firstPlayerIndex, turnStarts: turnStarts, memorySkips: memorySkips };
}

function emptyStat() {
  return { games: 0, wins: 0, rankSum: 0, ranks: {}, firstGames: 0, firstWins: 0, secondGames: 0, secondWins: 0, attacks: 0, hits: 0,
    pairs: 0, memoryTurns: 0, guardSuccesses: 0, maxComboSum: 0, perfect: 0, selfElim: 0, knockouts: 0 };
}

const COMBO_KS = [4, 5, 6, 7, 8];
function emptyGameStat() {
  return { combo: { 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 }, turnStarts: 0, memorySkips: 0 };
}
function addGameStat(gs, res) {
  const mc = res.game.result.players.reduce(function (m, p) { return Math.max(m, p.stats.maxCombo || 0); }, 0);
  COMBO_KS.forEach(function (k) { if (mc >= k) gs.combo[k]++; });
  gs.turnStarts += res.turnStarts;
  gs.memorySkips += res.memorySkips;
}

/**
 * レベルの組み合わせで games 回対戦する（2人・3人の個人戦）。座席（マーク・プレイヤー番号）と先攻をローテーションする。
 * 集計はレベルごと（同じレベルが複数いる場合は「そのレベルの1人あたり」）。
 */
function runSeries(S4, levels, o) {
  const n = levels.length;
  const byLevel = {};
  levels.forEach(function (l) { if (!byLevel[l]) byLevel[l] = emptyStat(); });
  const gs = emptyGameStat();
  let turnsSum = 0;
  let maxTurns = 0;
  let unfinished = 0;
  let finished = 0;
  const t0 = Date.now();
  for (let g = 0; g < o.games; g++) {
    const rot = g % n; // 座席のローテーション
    const seatLevels = levels.map(function (_, i) { return levels[(i + rot) % n]; });
    let first;
    if (o.first === 'rotate') first = Math.floor(g / n) % n;
    else if (o.first === 'random') first = 'random';
    else first = Number(o.first);
    const res = playGame(S4, { seatLevels: seatLevels, rule: o.rule, first: first, seed: (o.seed * 1000003 + g * 7919) >>> 0 });
    const game = res.game;
    if (!res.finished) { unfinished++; continue; }
    finished++;
    addGameStat(gs, res);
    turnsSum += game.result.turns;
    if (game.result.turns > maxTurns) maxTurns = game.result.turns;
    game.result.players.forEach(function (p, i) {
      const lv = seatLevels[i];
      const s = byLevel[lv];
      s.games++;
      if (p.won) s.wins++;
      s.rankSum += p.rank;
      s.ranks[p.rank] = (s.ranks[p.rank] || 0) + 1;
      if (i === res.first) { s.firstGames++; if (p.won) s.firstWins++; } else { s.secondGames++; if (p.won) s.secondWins++; }
      s.attacks += p.stats.attacks;
      s.hits += p.stats.hits;
      s.pairs += p.stats.pairs;
      s.memoryTurns += res.memoryTurns[i] || 0;
      s.guardSuccesses += p.stats.guardSuccesses;
      s.maxComboSum += p.stats.maxCombo;
      if (p.won && game.result.perfect) s.perfect++;
      s.knockouts += p.stats.knockouts;
      const e = game.result.eliminationOrder.find(function (x) { return x.playerId === i; });
      if (e && e.cause === 'penalty') s.selfElim++;
    });
  }
  return {
    levels: levels,
    rule: o.rule,
    games: o.games,
    finished: finished,
    unfinished: unfinished,
    avgTurns: finished ? turnsSum / finished : 0,
    maxTurns: maxTurns,
    ms: Date.now() - t0,
    byLevel: byLevel,
    gameStats: gs
  };
}

/** 分母が0の場合は null（表示は「－」） */
function ratio(a, b) {
  return b ? a / b : null;
}
function pct(x) {
  return x == null ? '－' : (x * 100).toFixed(1) + '%';
}
function num(x, d) {
  return x == null ? '－' : x.toFixed(d == null ? 2 : d);
}

function summarize(r) {
  const out = {};
  Object.keys(r.byLevel).forEach(function (lv) {
    const s = r.byLevel[lv];
    out[lv] = {
      games: s.games,
      winRate: ratio(s.wins, s.games),
      avgRank: ratio(s.rankSum, s.games),
      ranks: s.ranks,
      firstWinRate: ratio(s.firstWins, s.firstGames),
      secondWinRate: ratio(s.secondWins, s.secondGames),
      hitRate: ratio(s.hits, s.attacks),
      pairRate: ratio(s.pairs, s.memoryTurns), // めくるフェーズに対するペア成立の割合
      pairsPerGame: ratio(s.pairs, s.games),
      guardPerGame: ratio(s.pairs, s.games), // ガード獲得 = ペア獲得
      guardSuccessPerGame: ratio(s.guardSuccesses, s.games),
      avgMaxCombo: ratio(s.maxComboSum, s.games),
      perfectRate: ratio(s.perfect, s.wins),
      selfElimRate: ratio(s.selfElim, s.games),
      knockoutsPerGame: ratio(s.knockouts, s.games)
    };
  });
  return out;
}
function summarizeGames(gs, finished) {
  const c = {};
  COMBO_KS.forEach(function (k) { c[k + '+'] = ratio(gs.combo[k], finished); });
  return { comboRate: c, memorySkipRate: ratio(gs.memorySkips, gs.turnStarts) };
}

function printGameLine(gs, finished) {
  const g = summarizeGames(gs, finished);
  console.log('  対戦あたり：最大コンボ ' + COMBO_KS.map(function (k) { return k + '以上 ' + pct(g.comboRate[k + '+']); }).join('・') +
    '  ／ めくるフェーズ省略 ' + pct(g.memorySkipRate) + '（ターン開始に対する割合）');
  return g;
}

function printSeries(r) {
  const sm = summarize(r);
  console.log(`\n[${r.levels.length}人・${r.rule}] レベル ${r.levels.join(' / ')}  ${r.games}局（決着 ${r.finished}・未決着 ${r.unfinished}）` +
    `  平均 ${r.avgTurns.toFixed(1)}ターン・最大 ${r.maxTurns}ターン  処理 ${r.ms}ms`);
  console.log('  Lv     勝率    平均順位  先攻勝率  後攻勝率  攻撃成功率  ペア成立率  ペア/局  ガード成功/局  平均最大コンボ  PERFECT率  自己脱落率  撃破/局');
  Object.keys(sm).forEach(function (lv) {
    const s = sm[lv];
    console.log('  ' + (lv + '    ').slice(0, 4) + ' ' + [pct(s.winRate), num(s.avgRank), pct(s.firstWinRate), pct(s.secondWinRate),
      pct(s.hitRate), pct(s.pairRate), num(s.pairsPerGame), num(s.guardSuccessPerGame), num(s.avgMaxCombo),
      pct(s.perfectRate), pct(s.selfElimRate), num(s.knockoutsPerGame)].map(function (x) { return (x + '        ').slice(0, 9); }).join(' '));
  });
  printGameLine(r.gameStats, r.finished);
  return sm;
}

/* ---------------- 4人タッグ戦 ---------------- */

function emptySide() {
  return { games: 0, wins: 0, firstGames: 0, firstWins: 0, secondGames: 0, secondWins: 0, blackGames: 0, blackWins: 0,
    attacks: 0, hits: 0, pairs: 0, memoryTurns: 0, guardSuccesses: 0,
    maxComboSum: 0, teamPerfect: 0, selfElim: 0, knockouts: 0, remainingOnWin: 0,
    firstOut: 0, firstOutWins: 0 }; // 先に味方が脱落（2対1の1人側になった）回数と、そこからの逆転勝利
}

/**
 * タッグ戦の対戦。構成A（a = [Lv, Lv]）と構成B（b）を、
 *   チーム（Aが BLACK／RED）× チーム内の座席の入れ替え（A・Bそれぞれ）× 先攻（1P～4P）の32通りで順番に回す。
 */
function runTagSeries(S4, a, b, o) {
  const sides = { A: emptySide(), B: emptySide() };
  const gs = emptyGameStat();
  let turnsSum = 0;
  let maxTurns = 0;
  let unfinished = 0;
  let finished = 0;
  let twoVsOne = 0;
  let twoVsOneComeback = 0;
  // 先攻プレイヤーの座席別：先攻プレイヤーのチームが勝った回数
  const firstSeat = { games: [0, 0, 0, 0], teamWins: [0, 0, 0, 0] };
  const t0 = Date.now();
  for (let g = 0; g < o.games; g++) {
    const v = g % 32;
    const aBlack = (v & 1) === 0;
    const aSwap = (v & 2) !== 0;
    const bSwap = (v & 4) !== 0;
    const first = o.first === 'rotate' ? (v >> 3) : (o.first === 'random' ? 'random' : Number(o.first));
    const aL = aSwap ? [a[1], a[0]] : a.slice();
    const bL = bSwap ? [b[1], b[0]] : b.slice();
    const black = aBlack ? aL : bL; // 0（♠）・2（♣）
    const red = aBlack ? bL : aL; // 1（♥）・3（♦）
    const seatLevels = [black[0], red[0], black[1], red[1]];
    const sideOfTeam = { black: aBlack ? 'A' : 'B', red: aBlack ? 'B' : 'A' };
    const res = playGame(S4, { seatLevels: seatLevels, rule: o.rule, first: first, seed: (o.seed * 1000003 + g * 7919) >>> 0 });
    const game = res.game;
    if (!res.finished) { unfinished++; continue; }
    finished++;
    addGameStat(gs, res);
    const result = game.result;
    turnsSum += result.turns;
    if (result.turns > maxTurns) maxTurns = result.turns;
    const firstTeam = game.players[res.first].teamId;
    firstSeat.games[res.first]++;
    if (result.winnerTeamId === firstTeam) firstSeat.teamWins[res.first]++;
    // 最初の脱落（2対2 → 2対1）
    const firstElim = result.eliminationOrder[0];
    const firstOutTeam = firstElim ? game.players[firstElim.playerId].teamId : null;
    // 2対1になった：最初の脱落の後も対戦が続いた（同じターンに同じチームの2人が続けて脱落した場合を除く）
    const second = result.eliminationOrder[1];
    const sameMoment = !!firstElim && !!second && second.turn === firstElim.turn && game.players[second.playerId].teamId === firstOutTeam;
    if (firstElim && !sameMoment) {
      twoVsOne++;
      if (result.winnerTeamId === firstOutTeam) twoVsOneComeback++;
    }
    result.teams.forEach(function (t) {
      const s = sides[sideOfTeam[t.id]];
      s.games++;
      if (t.won) s.wins++;
      if (t.id === firstTeam) { s.firstGames++; if (t.won) s.firstWins++; } else { s.secondGames++; if (t.won) s.secondWins++; }
      if (t.id === 'black') { s.blackGames++; if (t.won) s.blackWins++; }
      s.attacks += t.stats.attacks;
      s.hits += t.stats.hits;
      s.pairs += t.stats.pairs;
      s.guardSuccesses += t.stats.guardSuccesses;
      s.maxComboSum += t.stats.maxCombo;
      s.knockouts += t.stats.knockouts;
      if (t.won && result.teamPerfectWin) s.teamPerfect++;
      if (t.won) s.remainingOnWin += t.remainingCards;
      if (firstElim && firstOutTeam === t.id && !sameMoment) { s.firstOut++; if (t.won) s.firstOutWins++; }
      t.memberIds.forEach(function (id) {
        s.memoryTurns += res.memoryTurns[id] || 0;
        const e = result.eliminationOrder.find(function (x) { return x.playerId === id; });
        if (e && e.cause === 'penalty') s.selfElim++;
      });
    });
  }
  return { tag: true, a: a, b: b, rule: o.rule, games: o.games, finished: finished, unfinished: unfinished,
    avgTurns: finished ? turnsSum / finished : 0, maxTurns: maxTurns, ms: Date.now() - t0, sides: sides, gameStats: gs,
    twoVsOne: twoVsOne, twoVsOneComeback: twoVsOneComeback, firstSeat: firstSeat };
}

function summarizeSide(s) {
  return {
    games: s.games,
    winRate: ratio(s.wins, s.games),
    firstTeamWinRate: ratio(s.firstWins, s.firstGames),
    secondTeamWinRate: ratio(s.secondWins, s.secondGames),
    asBlackWinRate: ratio(s.blackWins, s.blackGames),
    hitRate: ratio(s.hits, s.attacks),
    pairRate: ratio(s.pairs, s.memoryTurns),
    pairsPerGame: ratio(s.pairs, s.games),
    guardSuccessPerGame: ratio(s.guardSuccesses, s.games),
    avgTeamMaxCombo: ratio(s.maxComboSum, s.games),
    teamPerfectRate: ratio(s.teamPerfect, s.wins),
    selfElimRate: ratio(s.selfElim, s.games * 2), // 1人あたり
    knockoutsPerGame: ratio(s.knockouts, s.games),
    avgRemainingOnWin: ratio(s.remainingOnWin, s.wins),
    comebackRate: ratio(s.firstOutWins, s.firstOut) // 味方が先に脱落（2対1の1人側）してからの逆転勝率
  };
}

function printTag(r) {
  console.log(`\n[4人タッグ・${r.rule}] 構成A ${r.a.join('・')} vs 構成B ${r.b.join('・')}  ${r.games}局（決着 ${r.finished}・未決着 ${r.unfinished}）` +
    `  平均 ${r.avgTurns.toFixed(1)}ターン・最大 ${r.maxTurns}ターン  処理 ${r.ms}ms`);
  console.log('  構成  勝率     先攻チーム 後攻チーム BLACK時   攻撃成功率 ペア成立率 ペア/局  ガード成功/局 平均最大コンボ TEAM PERFECT率 自己脱落率 撃破/局  勝利時残り 逆転勝率');
  const out = {};
  ['A', 'B'].forEach(function (k) {
    const s = summarizeSide(r.sides[k]);
    out[k] = s;
    console.log('  ' + k + '     ' + [pct(s.winRate), pct(s.firstTeamWinRate), pct(s.secondTeamWinRate), pct(s.asBlackWinRate)]
      .concat([pct(s.hitRate), pct(s.pairRate), num(s.pairsPerGame), num(s.guardSuccessPerGame), num(s.avgTeamMaxCombo), pct(s.teamPerfectRate),
        pct(s.selfElimRate), num(s.knockoutsPerGame), num(s.avgRemainingOnWin), pct(s.comebackRate)])
      .map(function (x) { return (x + '          ').slice(0, 10); }).join(' '));
  });
  const fs4 = r.firstSeat.games.map(function (n, i) { return ratio(r.firstSeat.teamWins[i], n); });
  console.log('  先攻プレイヤーの座席別・先攻チームの勝率：' + ['1P♠', '2P♥', '3P♣', '4P♦'].map(function (l, i) { return l + ' ' + pct(fs4[i]); }).join('・'));
  console.log('  2対1になった対戦 ' + pct(ratio(r.twoVsOne, r.finished)) + '・そこから1人側の逆転勝利 ' + pct(ratio(r.twoVsOneComeback, r.twoVsOne)) + `（${r.twoVsOneComeback}／${r.twoVsOne}）`);
  const g = printGameLine(r.gameStats, r.finished);
  return { sides: out, games: g, firstSeatTeamWinRate: fs4, twoVsOneRate: ratio(r.twoVsOne, r.finished), comebackFrom2v1: ratio(r.twoVsOneComeback, r.twoVsOne) };
}

/** 指示書 §48-2：3人対戦の構成 */
const SUITE_3P = [
  ['1', '1', '1'], ['3', '3', '3'], ['MAX', 'MAX', 'MAX'], ['1', '3', '5'], ['1', '3', 'MAX'], ['1', '1', 'MAX'], ['1', 'MAX', 'MAX']
];
/** 指示書 §48-3：4人タッグ戦の構成（BLACK側の構成 vs RED側の構成。実際の対戦ではチーム・座席・先攻を入れ替える） */
const SUITE_TAG = [
  [['1', '1'], ['1', '1']], [['3', '3'], ['3', '3']], [['MAX', 'MAX'], ['MAX', 'MAX']],
  [['1', '1'], ['3', '3']], [['3', '3'], ['5', '5']], [['5', '5'], ['MAX', 'MAX']],
  [['1', 'MAX'], ['3', '5']], [['3', 'MAX'], ['3', 'MAX']], [['1', '5'], ['1', '5']]
];

function main() {
  const o = parseArgs(process.argv.slice(2));
  const S4 = loadS4();
  const results = [];
  if (o.matrix) {
    const L = S4.CPU_LEVELS;
    const table = {};
    L.forEach(function (a) {
      table[a] = {};
      L.forEach(function (b) {
        if (a === b) {
          const r = runSeries(S4, [a, a], o);
          table[a][b] = 0.5;
          results.push(r);
          return;
        }
        if (table[b] && table[b][a] != null) { table[a][b] = 1 - table[b][a]; return; }
        const r = runSeries(S4, [a, b], o);
        const sm = summarize(r);
        table[a][b] = sm[a].winRate;
        results.push(r);
        process.stderr.write('.');
      });
    });
    console.log(`\n2人対戦 総当たり（${o.rule}・各${o.games}局）：行のレベルの勝率`);
    console.log('        ' + L.map(function (l) { return ('Lv.' + l + '      ').slice(0, 8); }).join(''));
    L.forEach(function (a) {
      console.log(('Lv.' + a + '      ').slice(0, 8) + L.map(function (b) { return a === b ? '  －    ' : (pct(table[a][b]) + '        ').slice(0, 8); }).join(''));
    });
    // 同レベル対戦の先攻勝率・平均ターン・未決着など
    console.log('\n同レベル対戦：先攻勝率・平均ターン（最大）・平均攻撃成功率・PERFECT率・自己脱落率・5 COMBO以上・めくる省略・未決着');
    results.filter(function (r) { return r.levels[0] === r.levels[1]; }).forEach(function (r) {
      const s = summarize(r)[r.levels[0]];
      const g = summarizeGames(r.gameStats, r.finished);
      console.log('  Lv.' + (r.levels[0] + '   ').slice(0, 4) + [pct(s.firstWinRate), r.avgTurns.toFixed(1) + '(' + r.maxTurns + ')', pct(s.hitRate), pct(s.perfectRate), pct(s.selfElimRate), pct(g.comboRate['5+']), pct(g.memorySkipRate), String(r.unfinished)]
        .map(function (x) { return (x + '          ').slice(0, 10); }).join(' '));
    });
    if (o.json) console.log(JSON.stringify({ matrix: table, series: results.map(function (r) { return { levels: r.levels, summary: summarize(r), games: summarizeGames(r.gameStats, r.finished), avgTurns: r.avgTurns, maxTurns: r.maxTurns, unfinished: r.unfinished }; }) }));
    return;
  }
  if (o.suite) {
    SUITE_3P.forEach(function (lv) {
      const r = runSeries(S4, lv, o);
      results.push(r);
      const sm = printSeries(r);
      if (o.json) console.log(JSON.stringify({ levels: lv, summary: sm, games: summarizeGames(r.gameStats, r.finished), avgTurns: r.avgTurns, maxTurns: r.maxTurns, unfinished: r.unfinished }));
    });
    return;
  }
  if (o.tagsuite || o.tag) {
    const list = o.tag ? [[o.tag, o.vs || o.tag]] : SUITE_TAG;
    list.forEach(function (ab) {
      const r = runTagSeries(S4, ab[0], ab[1], o);
      const sm = printTag(r);
      if (o.json) console.log(JSON.stringify({ a: ab[0], b: ab[1], summary: sm, avgTurns: r.avgTurns, maxTurns: r.maxTurns, unfinished: r.unfinished }));
    });
    return;
  }
  const levels = o.levels || ['3', '3'];
  if (levels.length === 4) {
    // 4人はタッグ戦：1P・3P（BLACK）と 2P・4P（RED）の構成として扱う
    const r = runTagSeries(S4, [levels[0], levels[2]], [levels[1], levels[3]], o);
    const sm = printTag(r);
    if (o.json) console.log(JSON.stringify({ result: r, summary: sm }));
    return;
  }
  const r = runSeries(S4, levels, Object.assign({}, o, { players: levels.length }));
  const sm = printSeries(r);
  if (o.json) console.log(JSON.stringify({ result: r, summary: sm }));
}

if (require.main === module) main();
module.exports = { loadS4: loadS4, runSeries: runSeries, runTagSeries: runTagSeries, summarize: summarize, summarizeSide: summarizeSide, playGame: playGame };
