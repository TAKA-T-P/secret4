/* SECRET 4 - 名探偵への道：ステージごとの難しさの確認（Node.js・シミュレーション）
 * 実行: node tests/mission-balance.js [対戦数（既定100）] [シード（既定20261213）] [--json]
 *
 * 各ステージ（STAGE 1～18・EX）を、プレイヤー（1P）の代わりに CPU Lv.1／Lv.3／Lv.5／Lv.MAX を座らせて
 * 指定回数ずつ対戦させ、S4.Mission.evaluate で3つのミッションを判定する。
 * 相手のCPU・人数・ルール・先攻は本番と同じ（STAGE 1 は1P先攻、それ以外は毎回ランダム）。
 * シードを固定しているので、同じ版のコードなら何度実行しても同じ結果になる。
 *
 * 出力：勝率、勝利時の防御ミッション達成率、勝利時の特別ミッション達成率、1回で★3つの割合、平均・最大ターン数。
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
  const levels = [humanLevel].concat(stage.cpuLevels);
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
  d.runToEnd({ maxTurns: Infinity, maxSteps: 100000 });
  if (g.phase !== P.GAME_OVER) throw new Error('対戦が終わらない: stage ' + stage.id + ' seed ' + seed);
  return M.evaluate(stage, g.result, 0);
}

function pct(n, d) {
  return d ? Math.round((n * 1000) / d) / 10 : null;
}

const stages = M.normalStages().concat([M.exStage()]);
const rows = [];
const t0 = Date.now();
stages.forEach(function (st, si) {
  HUMAN_LEVELS.forEach(function (lv, li) {
    let wins = 0, defense = 0, special = 0, three = 0, turnSum = 0, turnMax = 0;
    for (let k = 0; k < GAMES; k++) {
      const seed = SEED + si * 100003 + li * 10007 + k * 7919;
      const ev = runOne(st, lv, seed);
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
      cpu: st.cpuLevels.join('/'), special: M.specialText(st.specialMission),
      as: lv, games: GAMES,
      winRate: pct(wins, GAMES),
      defenseOnWin: pct(defense, wins),
      specialOnWin: pct(special, wins),
      threeStars: pct(three, GAMES),
      avgTurns: Math.round((turnSum / GAMES) * 10) / 10,
      maxTurns: turnMax
    });
  });
});

if (asJson) {
  console.log(JSON.stringify({ games: GAMES, seed: SEED, rows: rows }, null, 2));
} else {
  const f = (v) => (v == null ? '  -  ' : (v.toFixed(1) + '%').padStart(6));
  console.log('名探偵への道 バランス確認（1Pの代わりにCPUが対戦）  対戦数: ' + GAMES + ' ／ シード: ' + SEED);
  console.log('勝率＝勝った割合、防御・特別＝勝った対戦のうち達成した割合、★3＝全対戦のうち1回で★3つの割合\n');
  console.log('STAGE  1P役   勝率    防御    特別    ★3    平均T  最大T  （人数・ルール・相手 ／ 特別ミッション）');
  let last = null;
  rows.forEach(function (r) {
    if (r.stage !== last) {
      console.log('------ ' + r.stage + ' ' + r.name + '（' + r.players + '人・' + (r.rule === 'beginner' ? '初心者' : '基本') + '・CPU ' + r.cpu + '）／ ' + r.special);
      last = r.stage;
    }
    console.log('  ' + r.stage.padEnd(4) + ' Lv.' + r.as.padEnd(4) + f(r.winRate) + '  ' + f(r.defenseOnWin) + '  ' + f(r.specialOnWin) + '  ' + f(r.threeStars) + '  ' +
      String(r.avgTurns).padStart(5) + '  ' + String(r.maxTurns).padStart(5));
  });
  console.log('\n所要時間: ' + Math.round((Date.now() - t0) / 100) / 10 + '秒');
}
