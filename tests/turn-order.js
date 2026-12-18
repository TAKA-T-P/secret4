/* SECRET 4 - Ver.2.3.1 手番順（先攻・後攻）の有利不利の検証（Node.js・開発者用。ゲームのルール・CPUの強さは変更しない）
 *
 * 使い方:
 *   node tests/turn-order.js [--players 2,3,4] [--rule beginner,basic] [--level MAX] [--games 40000] [--seed 1,2] [--json]
 *
 * ・全員を同じレベルのCPUにし、先攻の座席を対戦ごとに順番に回して、手番順（1番目＝先攻）ごとに集計する。
 * ・--games は「1条件・1シードあたり」の対戦数。シードを複数指定すると、合計した結果を出す（--json ではシードごとの勝率も出す）。
 * ・手番順は座席の時計回り（g.turnOrder）で数える。タッグ戦は 1・3番目が先攻チーム、2・4番目が後攻チーム。
 * ・タッグ戦の勝率はチームの勝率（味方どうしは同じ値）。「生存」は決着したときに脱落していなかった割合。
 * 最大ターン数は S4.CPU_MAX_TURNS（400）。上限に達した対戦は未決着として数え、勝敗に含めない。
 * ※ CPUシミュレーションによる目安であり、人間どうしの実測結果とは区別する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js',
  'cpu-strategy.js', 'cpu.js', 'cpu-controller.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;

const argv = process.argv.slice(2);
const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? String(argv[i + 1]) : d; };
const list = (k, d) => val(k, d).split(',').map((x) => x.trim());
const PLAYERS = list('players', '2,3,4').map(Number);
const RULES = list('rule', 'beginner,basic');
const LEVEL = val('level', 'MAX').toUpperCase();
const GAMES = Number(val('games', '40000'));
const SEEDS = list('seed', '1,2').map(Number);
if (PLAYERS.some((n) => [2, 3, 4].indexOf(n) < 0) || RULES.some((r) => r !== 'beginner' && r !== 'basic') ||
  !S4.CPU_PROFILES[LEVEL] || !(GAMES > 0) || SEEDS.some((s) => !Number.isFinite(s))) {
  console.error('引数が正しくありません。使い方はファイルの先頭を参照してください。');
  process.exit(1);
}

const pct = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : null);
const f1 = (v) => (v == null ? '-' : v.toFixed(1) + '%').padStart(7);

/** 1局を対戦する。turns: [{ player, logIdx }] */
function play(n, rule, first, gameSeed, cpuSeed) {
  const levels = Array(n).fill(LEVEL);
  const g = new S4.Game({
    playerCount: n, difficulty: rule, firstPlayer: first,
    types: levels.map(() => 'cpu'), levels: levels, names: levels.map((l, i) => 'CPU' + (i + 1)),
    rng: S4.CPU.seededRng(gameSeed), now: () => 0
  });
  const turns = [];
  const begin = g.beginTurn.bind(g);
  g.beginTurn = function () {
    const idx = g.publicLog.length;
    const r = begin();
    if (r && r.ok) turns.push({ player: g.currentPlayerIndex, logIdx: idx });
    return r;
  };
  const cpus = S4.CPU.setupCpus(g, levels, cpuSeed);
  g.startBattle();
  new S4.CpuDriver(g, cpus).runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  return { g: g, turns: turns, finished: g.phase === S4.GAME_PHASE.GAME_OVER };
}

function runCondition(n, rule) {
  const order = Array.from({ length: n }, () => ({ wins: 0, firstTurnPair: 0, firstAtk: 0, firstHit: 0, firstOut: 0, alive: 0 }));
  const firstBySeat = Array.from({ length: n }, () => ({ games: 0, wins: 0 }));
  const bySeed = [];
  let done = 0, unfinished = 0, turnSum = 0;
  SEEDS.forEach(function (seed) {
    const master = S4.CPU.seededRng(seed * 1000 + n);
    const next = () => Math.floor(master() * 4294967296) >>> 0;
    const before = order.map((x) => x.wins), doneBefore = done;
    for (let k = 0; k < GAMES; k++) {
      const first = k % n;
      const gameSeed = next(), cpuSeed = next();
      const res = play(n, rule, first, gameSeed, cpuSeed);
      if (!res.finished) { unfinished++; continue; }
      done++;
      const g = res.g, log = g.publicLog, seq = g.turnOrder;
      turnSum += g.result.turns;
      const ord = (seat) => (seq.indexOf(seat) - seq.indexOf(first) + n) % n;
      const el = log.find((e) => e.type === 'eliminated');
      if (el) order[ord(el.player)].firstOut++;
      firstBySeat[first].games++;
      g.players.forEach(function (p, s) {
        const x = order[ord(s)];
        const won = g.result.winnerTeamId ? p.teamId === g.result.winnerTeamId : g.result.winnerId === s;
        if (won) { x.wins++; if (s === first) firstBySeat[first].wins++; }
        if (!p.eliminated) x.alive++;
        // 自分の最初のターンでペア（＝ガード）を取ったか
        const ti = res.turns.findIndex((t) => t.player === s);
        if (ti >= 0) {
          const end = ti + 1 < res.turns.length ? res.turns[ti + 1].logIdx : log.length;
          for (let i = res.turns[ti].logIdx; i < end; i++) if (log[i].type === 'pair' && log[i].player === s) { x.firstTurnPair++; break; }
        }
        const atk = log.find((e) => e.type === 'attack' && e.attacker === s);
        if (atk) { x.firstAtk++; if (atk.hit) x.firstHit++; }
      });
    }
    bySeed.push({ seed: seed, winRate: order.map((x, i) => pct(x.wins - before[i], done - doneBefore)) });
  });
  const even = n === 3 ? 1 / 3 : 1 / 2;
  return {
    players: n, rule: rule, level: LEVEL, finished: done, unfinished: unfinished,
    avgTurns: done ? Math.round((turnSum / done) * 100) / 100 : null,
    evenWinRate: Math.round(even * 1000) / 10,
    margin95: done ? Math.round(19600 * Math.sqrt((even * (1 - even)) / done)) / 100 : null, // 勝率の誤差（95%・ポイント）
    byOrder: order.map((x, i) => ({
      order: i + 1, winRate: pct(x.wins, done), alive: pct(x.alive, done), firstEliminated: pct(x.firstOut, done),
      firstTurnPair: pct(x.firstTurnPair, done), firstAttackHit: pct(x.firstHit, x.firstAtk)
    })),
    firstWinRateBySeat: firstBySeat.map((x) => pct(x.wins, x.games)),
    bySeed: bySeed
  };
}

const t0 = Date.now();
const rows = [];
PLAYERS.forEach((n) => RULES.forEach((rule) => rows.push(runCondition(n, rule))));
if (process.argv.indexOf('--json') >= 0) console.log(JSON.stringify({ games: GAMES, seeds: SEEDS, rows: rows }, null, 2));
else {
  console.log('=== 手番順の有利不利（全員 Lv.' + LEVEL + '・先攻の座席を順番に回す） ===');
  rows.forEach(function (r) {
    console.log('\n[' + r.players + '人' + (r.players === 4 ? 'タッグ' : '') + '・' + (r.rule === 'beginner' ? '初心者' : '基本') + '] 決着 ' + r.finished + '・未決着 ' + r.unfinished +
      '  平均 ' + r.avgTurns + 'ターン  差がない場合の勝率 ' + r.evenWinRate + '%（誤差 ±' + r.margin95 + '）');
    console.log('  手番    ' + (r.players === 4 ? 'チーム勝率' : '勝率') + ' ／ 生存 ／ 最初に脱落 ／ 1ターン目ペア ／ 最初の攻撃の成功率');
    r.byOrder.forEach((b) => console.log('  ' + b.order + '番目 ' + [b.winRate, b.alive, b.firstEliminated, b.firstTurnPair, b.firstAttackHit].map(f1).join('  ')));
    console.log('  先攻の勝率（座席別 1P～）：' + r.firstWinRateBySeat.map((x) => x + '%').join('・'));
  });
  console.log('\nシード: ' + SEEDS.join(',') + '（各 ' + GAMES + '局）／ 所要時間: ' + Math.round((Date.now() - t0) / 100) / 10 + '秒');
}
