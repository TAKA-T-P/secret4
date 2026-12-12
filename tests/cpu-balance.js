/* SECRET 4 - CPU同士の自動対戦（開発者用のバランス検証ツール, Node.js）
 *
 * 使い方:
 *   node tests/cpu-balance.js --players 2 --levels 1,5 --rule basic --games 1000 --seed 12345
 *   node tests/cpu-balance.js --players 4 --levels 1,3,5,MAX --rule basic --games 1000 --seed 12345
 *   node tests/cpu-balance.js --matrix --rule basic --games 1000 --seed 1     （2人対戦の総当たり）
 *   node tests/cpu-balance.js --suite --games 500 --seed 1                    （3～4人の代表的な構成）
 *   オプション: --rule beginner|basic（normal は basic と同じ） --first random|rotate|0..3  --json
 *
 * アニメーション・効果音・思考待ち時間は使わず、通常のゲームエンジンとCPU思考アルゴリズムで対戦する。
 * 先攻と座席の偏りを避けるため、既定では対戦ごとに先攻を順番に回し、座席（マーク）もローテーションする。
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

function parseArgs(argv) {
  const o = { players: 2, levels: null, rule: 'basic', games: 200, seed: 12345, first: 'rotate', matrix: false, suite: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = function () { return argv[++i]; };
    if (a === '--players') o.players = Number(next());
    else if (a === '--levels') o.levels = next().split(',').map(function (s) { return s.trim().toUpperCase() === 'MAX' ? 'MAX' : s.trim(); });
    else if (a === '--rule') { const r = next(); o.rule = r === 'normal' ? 'basic' : r; }
    else if (a === '--games') o.games = Number(next());
    else if (a === '--seed') o.seed = Number(next());
    else if (a === '--first') o.first = next();
    else if (a === '--matrix') o.matrix = true;
    else if (a === '--suite') o.suite = true;
    else if (a === '--json') o.json = true;
  }
  return o;
}

/**
 * 対戦を1回行う。
 * @param {string[]} seatLevels 座席（プレイヤー番号）ごとのレベル
 */
function playGame(S4, opt) {
  const P = S4.GAME_PHASE;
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
  const cpus = S4.CPU.setupCpus(game, opt.seatLevels, opt.seed ^ 0x5bd1e995);
  game.startBattle();
  const driver = new S4.CpuDriver(game, cpus);
  // ガード獲得・ペア成立の集計（めくるフェーズの回数）
  const r = driver.runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  const memoryTurns = {};
  const pairs = {};
  game.publicLog.forEach(function (e) {
    if (e.type === 'center_flip' && game.center.length) {
      memoryTurns[e.player] = (memoryTurns[e.player] || 0) + 0.5;
    }
    if (e.type === 'pair') pairs[e.player] = (pairs[e.player] || 0) + 1;
  });
  return { game: game, finished: r.finished, aborted: r.aborted, memoryTurns: memoryTurns, pairs: pairs, first: game.firstPlayerIndex };
}

function emptyStat() {
  return { games: 0, wins: 0, rankSum: 0, ranks: {}, firstGames: 0, firstWins: 0, secondGames: 0, secondWins: 0, attacks: 0, hits: 0,
    pairs: 0, memoryTurns: 0, guardSuccesses: 0, maxComboSum: 0, perfect: 0, selfElim: 0, knockouts: 0 };
}

/**
 * レベルの組み合わせで games 回対戦する。座席（マーク・プレイヤー番号）と先攻をローテーションする。
 * 集計はレベルごと（同じレベルが複数いる場合は「そのレベルの1人あたり」）。
 */
function runSeries(S4, levels, o) {
  const n = levels.length;
  const byLevel = {};
  levels.forEach(function (l) { if (!byLevel[l]) byLevel[l] = emptyStat(); });
  const pairKey = {};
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
    turnsSum += game.result.turns;
    if (game.result.turns > maxTurns) maxTurns = game.result.turns;
    game.result.players.forEach(function (p, i) {
      const lv = seatLevels[i];
      const s = byLevel[lv];
      s.games++;
      if (p.rank === 1) s.wins++;
      s.rankSum += p.rank;
      s.ranks[p.rank] = (s.ranks[p.rank] || 0) + 1;
      if (i === res.first) { s.firstGames++; if (p.rank === 1) s.firstWins++; } else { s.secondGames++; if (p.rank === 1) s.secondWins++; }
      s.attacks += p.stats.attacks;
      s.hits += p.stats.hits;
      s.pairs += p.stats.pairs;
      s.memoryTurns += res.memoryTurns[i] || 0;
      s.guardSuccesses += p.stats.guardSuccesses;
      s.maxComboSum += p.stats.maxCombo;
      if (p.rank === 1 && game.result.perfect) s.perfect++;
      s.knockouts += p.stats.knockouts;
      const e = game.result.eliminationOrder.find(function (x) { return x.playerId === i; });
      if (e && e.cause === 'penalty') s.selfElim++;
    });
    void pairKey;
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
    byLevel: byLevel
  };
}

/** 分母が0の場合は null（表示は「－」） */
function ratio(a, b) {
  return b ? a / b : null;
}
function pct(x) {
  return x == null ? '－' : (x * 100).toFixed(1) + '%';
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

function printSeries(r) {
  const sm = summarize(r);
  console.log(`\n[${r.levels.length}人・${r.rule}] レベル ${r.levels.join(' / ')}  ${r.games}局（決着 ${r.finished}・未決着 ${r.unfinished}）` +
    `  平均 ${r.avgTurns.toFixed(1)}ターン・最大 ${r.maxTurns}ターン  処理 ${r.ms}ms`);
  console.log('  Lv     勝率    平均順位  先攻勝率  後攻勝率  攻撃成功率  ペア成立率  ペア/局  ガード成功/局  平均最大コンボ  PERFECT率  自己脱落率  撃破/局');
  Object.keys(sm).forEach(function (lv) {
    const s = sm[lv];
    console.log('  ' + (lv + '    ').slice(0, 4) + ' ' + [pct(s.winRate), s.avgRank.toFixed(2), pct(s.firstWinRate), pct(s.secondWinRate),
      pct(s.hitRate), pct(s.pairRate), s.pairsPerGame.toFixed(2), s.guardSuccessPerGame.toFixed(2), s.avgMaxCombo.toFixed(2),
      pct(s.perfectRate), pct(s.selfElimRate), s.knockoutsPerGame.toFixed(2)].map(function (x) { return (x + '        ').slice(0, 9); }).join(' '));
  });
  return sm;
}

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
    if (o.json) console.log(JSON.stringify({ matrix: table, series: results.map(function (r) { return { levels: r.levels, summary: summarize(r), avgTurns: r.avgTurns, maxTurns: r.maxTurns, unfinished: r.unfinished }; }) }));
    return;
  }
  if (o.suite) {
    const suite = [
      ['1', '1', '1'], ['3', '3', '3'], ['MAX', 'MAX', 'MAX'], ['1', '3', '5'],
      ['1', '1', '1', '1'], ['3', '3', '3', '3'], ['MAX', 'MAX', 'MAX', 'MAX'], ['1', '3', '5', 'MAX'],
      ['MAX', '1', '1'], ['MAX', '1', '1', '1'], ['1', 'MAX', 'MAX'], ['1', 'MAX', 'MAX', 'MAX']
    ];
    suite.forEach(function (lv) {
      const r = runSeries(S4, lv, o);
      results.push(r);
      printSeries(r);
    });
    return;
  }
  const levels = o.levels || ['3', '3'];
  const r = runSeries(S4, levels, Object.assign({}, o, { players: levels.length }));
  const sm = printSeries(r);
  if (o.json) console.log(JSON.stringify({ result: r, summary: sm }));
}

if (require.main === module) main();
module.exports = { loadS4: loadS4, runSeries: runSeries, summarize: summarize, playGame: playGame };
