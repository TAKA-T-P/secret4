/* SECRET 4 - 実績の難しさの確認（Node.js・シミュレーション・開発者用。Ver.2.2.0）
 * 実行: node tests/achievement-balance.js [対戦数（既定1000）] [シード（既定20261214）]
 *
 * 1P（人間の席）に CPU Lv.1／Lv.3／Lv.5／Lv.MAX を座らせて対戦し、本番と同じ S4.Records.evaluate で判定する。
 *   表1：難しい実績の条件が1回の対戦で起きた割合と、1回達成するまでの対戦数の目安（平均＝1÷割合、90%＝9割の人が達成する対戦数）
 *   表2：いろいろな相手と続けて遊んだときの獲得数の増え方（名探偵への道・チュートリアルの実績は含めない）
 * ルールの条件・CPUの強さ・保存データは変更しない。未決着（400ターン）は数えない。
 * ※ CPUを人間の代わりにした目安で、人間の難しさと同じではない（記憶の正確さ・攻め方が異なる）。
 */
'use strict';
const { S4 } = require('./records-common.js');
const GAMES = Number(process.argv[2]) || 1000;
const SEED = Number(process.argv[3]) || 20261214;
const ROLES = ['1', '3', '5', 'MAX'];
/** 対戦の成果で獲得する実績（攻略記録・チュートリアルだけで判定する G と H05・H06 を除く） */
const BATTLE = (d) => d.category !== 'mission' && d.id !== 'H05' && d.id !== 'H06';

/** @returns 累積記録に加える成果（未決着は null） */
function runOne(role, rivals, seed) {
  const levels = [role].concat(rivals);
  const g = new S4.Game({
    playerCount: levels.length, difficulty: 'basic', firstPlayer: seed % levels.length,
    types: levels.map(() => 'cpu'), levels: levels, rng: S4.CPU.seededRng(seed)
  });
  const cpus = S4.CPU.setupCpus(g, levels, seed * 31 + 7);
  g.startBattle();
  new S4.CpuDriver(g, cpus).runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  if (g.phase !== S4.GAME_PHASE.GAME_OVER) return null;
  [g.players[0], g.result.players[0]].forEach((p) => { p.type = 'human'; p.level = null; }); // 1P役を人間として判定する
  return S4.Records.evaluate(g, 0);
}

const sp = (k) => (d) => d.specials[k] > 0;
const ch = (k) => (d) => d.challenges[k] > 0;
// 座席は 1P・2P・3P・4P。タッグ戦は 1P と 3P が味方
const TABLE = [
  ['2人 vs Lv.1', ['1'], [['勝利', (d) => d.won], ['5 COMBO以上', (d) => d.maxCombo >= 5], ['PERFECT WIN', sp('perfectWin')], ['MIRACLE WIN', sp('miracleWin')]]],
  ['2人 vs Lv.3', ['3'], [['勝利', (d) => d.won], ['PERFECT WIN', sp('perfectWin')], ['MIRACLE WIN', sp('miracleWin')]]],
  ['2人 vs Lv.MAX', ['MAX'], [['勝利', (d) => d.won], ['MAXへのPERFECT WIN', ch('perfectVsMaxWins')]]],
  ['3人 vs Lv.1×2', ['1', '1'], [['勝利', (d) => d.won], ['5 COMBO以上', (d) => d.maxCombo >= 5], ['PERFECT WIN', sp('perfectWin')], ['DOUBLE KNOCKOUT', sp('doubleKnockout')]]],
  ['3人 vs Lv.3×2', ['3', '3'], [['勝利', (d) => d.won], ['5 COMBO以上', (d) => d.maxCombo >= 5], ['GIANT KILLING', sp('giantKilling')], ['DOUBLE KNOCKOUT', sp('doubleKnockout')]]],
  ['3人 vs Lv.MAX×2', ['MAX', 'MAX'], [['MAX×2に勝利', ch('tripleMaxWins')], ['5 COMBO以上', (d) => d.maxCombo >= 5], ['GIANT KILLING', sp('giantKilling')], ['DOUBLE KNOCKOUT', sp('doubleKnockout')]]],
  ['タッグ 味方MAX・敵Lv.1×2', ['1', 'MAX', '1'], [['勝利', (d) => d.won], ['TEAM PERFECT WIN', sp('teamPerfectWin')], ['TEAM MIRACLE WIN', sp('teamMiracleWin')], ['TEAM COMEBACK', sp('teamComeback')], ['DOUBLE KNOCKOUT', sp('doubleKnockout')]]],
  ['タッグ 味方3・敵Lv.3×2', ['3', '3', '3'], [['勝利', (d) => d.won], ['TEAM PERFECT WIN', sp('teamPerfectWin')], ['TEAM MIRACLE WIN', sp('teamMiracleWin')], ['TEAM COMEBACK', sp('teamComeback')]]],
  ['タッグ 味方MAX・敵Lv.MAX×2', ['MAX', 'MAX', 'MAX'], [['敵MAX×2に勝利', ch('tagVsDoubleMaxWins')], ['TEAM PERFECT WIN', sp('teamPerfectWin')], ['5 COMBO以上', (d) => d.maxCombo >= 5]]]
];

function estimate(n, total) {
  if (!n) return '0%（' + total + '局で0回）';
  const p = n / total;
  return (p * 100).toFixed(1) + '%（平均' + Math.round(1 / p) + '・90% ' + (p >= 1 ? 1 : Math.ceil(Math.log(0.1) / Math.log(1 - p))) + '戦）';
}

console.log('実績の難しさ（1PをCPUが担当した目安）  各' + GAMES + '局・基本ルール・シード ' + SEED + '\n');
console.log('| 対戦 | 条件 | ' + ROLES.map((r) => '1P役 Lv.' + r).join(' | ') + ' |\n|---|---|' + ROLES.map(() => '---').join('|') + '|');
TABLE.forEach((row, ti) => {
  const data = ROLES.map((role, ri) => {
    const out = [];
    for (let k = 0; k < GAMES; k++) {
      const d = runOne(role, row[1], SEED + ti * 1000003 + ri * 100003 + k);
      if (d) out.push(d);
    }
    return out;
  });
  row[2].forEach((c) => console.log('| ' + row[0] + ' | ' + c[0] + ' | ' + data.map((ds) => estimate(ds.filter(c[1]).length, ds.length)).join(' | ') + ' |'));
});

// 表2：2人・3人・タッグを順番に、相手のレベルも順番に変えながら続けて遊ぶ
const MARKS = [1, 5, 10, 30, 50, 100, 200, 300, 500, 1000];
const RUNS = 20;
console.log('\n続けて遊んだときの獲得数（' + RUNS + '人分の平均。対戦で獲得する ' + S4.ACHIEVEMENTS.filter((d) => BATTLE(d)).length + ' 種類のうち）\n');
console.log('| 1P役 | ' + MARKS.map((m) => m + '戦').join(' | ') + ' | 1000戦で未獲得が多い実績 |\n|---|' + MARKS.map(() => '---').join('|') + '|---|');
ROLES.forEach((role, ri) => {
  const sum = MARKS.map(() => 0);
  const miss = {};
  for (let r = 0; r < RUNS; r++) {
    const rec = S4.Records.empty();
    const none = S4.Achievements.emptyContext();
    let ids = [];
    for (let k = 0; k < MARKS[MARKS.length - 1]; k++) {
      const lv = S4.Records.CPU_LEVELS[Math.floor(k / 3) % 6];
      const d = runOne(role, [[lv], [lv, lv], [lv, lv, lv]][k % 3], SEED + 9e7 + ri * 1e6 + r * 10007 + k);
      if (d) S4.Records.apply(rec, d);
      ids = ids.concat(S4.Achievements.newlyMet(rec, none, ids));
      const m = MARKS.indexOf(k + 1);
      if (m >= 0) sum[m] += ids.length;
    }
    S4.ACHIEVEMENTS.forEach((d) => { if (BATTLE(d) && ids.indexOf(d.id) < 0) miss[d.id] = (miss[d.id] || 0) + 1; });
  }
  const top = Object.keys(miss).sort((a, b) => miss[b] - miss[a]).slice(0, 8).map((id) => S4.Achievements.get(id).name + ' ' + miss[id] + '/' + RUNS);
  console.log('| Lv.' + role + ' | ' + sum.map((s) => (s / RUNS).toFixed(1)).join(' | ') + ' | ' + (top.join('、') || 'なし') + ' |');
});
