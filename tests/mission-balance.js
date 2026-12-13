/* SECRET 4 - 名探偵への道：ステージごとの難しさの確認（Node.js・シミュレーション）
 * 実行: node tests/mission-balance.js [対戦数（既定100）] [シード（既定20261213）] [--json]
 *
 * 各ステージ（STAGE 1～18・EX）を、プレイヤー（1P）の代わりに CPU Lv.1／Lv.3／Lv.5／Lv.MAX を座らせて
 * 指定回数ずつ対戦させ、S4.Mission.evaluate で3つのミッションを判定する。
 * 相手のCPU・人数・ルール・先攻は本番と同じ（STAGE 1 は1P先攻、それ以外は毎回ランダム）。
 * シードを固定しているので、同じ版のコードなら何度実行しても同じ結果になる。
 *
 * 出力：勝率、勝利時の防御ミッション達成率、勝利時の特別ミッション達成率、1回で★3つの割合、平均・最大ターン数。
 * Ver.2.0.0：4人ステージ（9・15・18・EX）はタッグ戦。1P（♠）の座席にCPUを座らせ、味方（3P♣）・敵（2P♥・4P♦）は本番と同じ。
 *   タッグ戦では「1P役の脱落率」「1P役が脱落したうえでチームが勝った割合」も出す。
 *   最大ターン数は S4.CPU_MAX_TURNS（400）。上限に達した対戦は未決着として数え、勝敗に含めない。
 * ※ 人間の代わりにCPUの思考を使った目安です（実際のプレイヤーは記憶の正確さ・攻め方が異なります）。
 *   ミッションの条件や CPU の強さはこのスクリプトでは変更しません。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'mission-config.js', 'mission.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const M = S4.Mission;
const P = S4.GAME_PHASE;

const args = process.argv.slice(2).filter((a) => a !== '--json');
const asJson = process.argv.indexOf('--json') >= 0;
const GAMES = Number(args[0]) || 100;
const SEED = Number(args[1]) || 20261213;
const HUMAN_LEVELS = ['1', '3', '5', 'MAX'];

function runOne(stage, humanLevel, seed) {
  const rng = S4.CPU.seededRng(seed);
  const levels = M.levelsOf(stage).slice();
  levels[0] = humanLevel; // 1P（人間の座席）にCPUを座らせる
  const g = new S4.Game({
    playerCount: stage.playerCount,
    difficulty: stage.difficulty,
    firstPlayer: stage.firstPlayer, // 0 または 'random'（本番と同じ）
    types: levels.map(() => 'cpu'),
    levels: levels,
    rng: rng
  });
  const cpus = S4.CPU.setupCpus(g, levels, seed * 31 + 7);
  g.startBattle();
  const d = new S4.CpuDriver(g, cpus);
  d.runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  if (g.phase !== P.GAME_OVER) return null; // 未決着（勝者を決めない）
  const ev = M.evaluate(stage, g.result, 0);
  ev.humanOut = !!g.result.players[0].eliminated;
  return ev;
}

function pct(n, d) {
  return d ? Math.round((n * 1000) / d) / 10 : null;
}

const stages = M.normalStages().concat([M.exStage()]);
const rows = [];
const t0 = Date.now();
stages.forEach(function (st, si) {
  HUMAN_LEVELS.forEach(function (lv, li) {
    let wins = 0, defense = 0, special = 0, three = 0, turnSum = 0, turnMax = 0, unfinished = 0, out = 0, outWins = 0, done = 0;
    for (let k = 0; k < GAMES; k++) {
      const seed = SEED + si * 100003 + li * 10007 + k * 7919;
      const ev = runOne(st, lv, seed);
      if (!ev) { unfinished++; continue; }
      done++;
      if (ev.humanOut) { out++; if (ev.won) outWins++; }
      turnSum += ev.turns;
      if (ev.turns > turnMax) turnMax = ev.turns;
      if (ev.won) {
        wins++;
        if (ev.missions.defense) defense++;
        if (ev.missions.special) special++;
        if (ev.stars === 3) three++;
      }
    }
    rows.push({
      stage: M.stageLabel(st.id), name: st.name, players: st.playerCount, rule: st.difficulty,
      tag: M.isTag(st),
      cpu: M.isTag(st) ? '味方 ' + M.allySeat(st).level + '／敵 ' + st.seats[1].level + '・' + st.seats[3].level : st.cpuLevels.join('/'),
      special: M.specialText(st.specialMission), specialType: st.specialMission.type,
      as: lv, games: GAMES, finished: done, unfinished: unfinished,
      winRate: pct(wins, done),
      defenseOnWin: pct(defense, wins),
      specialOnWin: pct(special, wins),
      specialRate: pct(special, done), // 全対戦のうち特別ミッションを達成して勝利した割合
      threeStars: pct(three, done),
      avgTurns: done ? Math.round((turnSum / done) * 10) / 10 : null,
      maxTurns: turnMax,
      humanOutRate: M.isTag(st) ? pct(out, done) : null,
      outButTeamWon: M.isTag(st) ? pct(outWins, done) : null, // 全対戦のうち「1P役が脱落し、チームが勝利」した割合
      wins: wins, specials: special
    });
  });
});

if (asJson) {
  console.log(JSON.stringify({ games: GAMES, seed: SEED, rows: rows }, null, 2));
} else {
  const f = (v) => (v == null ? '  -  ' : (v.toFixed(1) + '%').padStart(6));
  console.log('名探偵への道 バランス確認（1Pの代わりにCPUが対戦）  対戦数: ' + GAMES + ' ／ シード: ' + SEED);
  console.log('勝率＝勝った割合、防御・特別＝勝った対戦のうち達成した割合、★3＝全対戦のうち1回で★3つの割合\n');
  console.log('タッグ戦：脱落＝1P役が脱落した割合、脱落→勝＝1P役が脱落したうえでチームが勝った割合（全対戦に対して）\n');
  console.log('STAGE  1P役   勝率    防御    特別    ★3    平均T  最大T  未決着  脱落    脱落→勝 （人数・ルール・相手 ／ 特別ミッション）');
  let last = null;
  rows.forEach(function (r) {
    if (r.stage !== last) {
      console.log('------ ' + r.stage + ' ' + r.name + '（' + (r.tag ? 'タッグ戦' : r.players + '人') + '・' + (r.rule === 'beginner' ? '初心者' : '基本') + '・CPU ' + r.cpu + '）／ ' + r.special);
      last = r.stage;
    }
    console.log('  ' + r.stage.padEnd(4) + ' Lv.' + r.as.padEnd(4) + f(r.winRate) + '  ' + f(r.defenseOnWin) + '  ' + f(r.specialOnWin) + '  ' + f(r.threeStars) + '  ' +
      String(r.avgTurns).padStart(5) + '  ' + String(r.maxTurns).padStart(5) + '  ' + String(r.unfinished).padStart(5) + '  ' +
      (r.tag ? f(r.humanOutRate) + '  ' + f(r.outButTeamWon) : ''));
  });
  // 指示書 §50 の重点確認：特別ミッションを達成した勝利が1度もない条件
  const zero = rows.filter((r) => r.wins > 0 && r.specials === 0);
  console.log('\n特別ミッションを達成した勝利が0回の条件：' + (zero.length ? zero.map((r) => 'STAGE ' + r.stage + '（1P役 Lv.' + r.as + '・勝利 ' + r.wins + '回）').join('、') : 'なし'));
  console.log('\n所要時間: ' + Math.round((Date.now() - t0) / 100) / 10 + '秒');
}
