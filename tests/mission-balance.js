/* SECRET 4 - 名探偵への道：ステージごとの難しさの確認（Node.js・シミュレーション・開発用）
 * 実行: node tests/mission-balance.js [対戦数（既定300）] [シード（既定20261213）] [--changed=変更ステージの対戦数（既定1000）]
 *        [--only=8,14,EX] [--levels=1,3,5,MAX] [--no-old-ex] [--json]
 *
 * 各ステージ（STAGE 1～18・EX）を、プレイヤー（1P）の代わりに CPU Lv.1／Lv.3／Lv.5／Lv.MAX を座らせて
 * 指定回数ずつ対戦させ、S4.Mission.evaluate で3つのミッションを判定する。
 * 相手のCPU・人数・ルール・先攻は本番と同じ（STAGE 1 は1P先攻、それ以外は毎回ランダム）。
 * シードを固定しているので、同じ版のコードなら何度実行しても同じ結果になる。
 *
 * Ver.2.0.1：同じ対戦結果に「旧条件（Ver.2.0.0）」と「新条件（Ver.2.0.1）」の両方を当てはめて比較する。
 *   旧条件：STAGE 8 特別＝3 COMBO、STAGE 14 特別＝成功率80%、タッグ戦の防御＝チームの手札4枚以上。
 *   新条件：STAGE 8 特別＝2 COMBO、STAGE 14 特別＝成功率75%、タッグ戦の防御＝チームの手札3枚以上（mission-config.js の値）。
 *   条件を変えたステージ（8・9・14・15・18・EX）は既定で1000局ずつ。
 *   EX は Ver.2.0.1 で3人個人戦（1P vs Lv.MAX ×2）に変わったため、旧条件は同じ対戦に当てはめられない。
 *   旧形式（タッグ戦：味方 Lv.MAX・敵 Lv.MAX ×2）は「旧形式EX」として別に対戦させ、別の表に出す。
 *   新EXでは、勝利時のコンボ3/4/5以上の割合・PERFECT WIN・DOUBLE KNOCKOUT・先攻順ごとの勝率も出す。
 *
 * 出力：勝率、勝利時の防御・特別ミッション達成率（新／旧）、1回で★3つの割合（新／旧。全対戦が分母）、平均・最大ターン数。
 *   最大ターン数は S4.CPU_MAX_TURNS（400）。上限に達した対戦は未決着として数え、勝敗に含めない。
 * ※ 人間の代わりにCPUの思考を使った目安です（実際のプレイヤーは記憶の正確さ・攻め方が異なります）。
 *   ミッションの条件や CPU の強さはこのスクリプトでは変更しません（旧条件は判定の比較にだけ使う）。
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

const argv = process.argv.slice(2);
const opt = (name) => { const a = argv.find((x) => x.indexOf('--' + name + '=') === 0); return a ? a.slice(name.length + 3) : null; };
const pos = argv.filter((a) => a.indexOf('--') !== 0);
const asJson = argv.indexOf('--json') >= 0;
const GAMES = Number(pos[0]) || 300;
const SEED = Number(pos[1]) || 20261213;
const CHANGED_GAMES = Number(opt('changed')) || 1000;
const ONLY = opt('only') ? opt('only').split(',') : null;
const HUMAN_LEVELS = opt('levels') ? opt('levels').split(',') : ['1', '3', '5', 'MAX'];
const OLD_EX = argv.indexOf('--no-old-ex') < 0;

/* ---------- 旧条件（Ver.2.0.0）：判定の比較用。本番の設定は変更しない ---------- */
const OLD_SPECIAL = { 8: { type: 'maxCombo', target: 3 }, 14: { type: 'accuracy', target: 80 } };
const OLD_TEAM_DEFENSE = 4;
const CHANGED = ['8', '9', '14', '15', '18', 'EX'];

/** 旧条件で判定（同じ result を使う）。EX は形式が違うため null */
function evaluateOld(st, result) {
  if (st.id === S4.MISSION_EX_ID) return null;
  const old = Object.assign({}, st, { specialMission: OLD_SPECIAL[st.id] || st.specialMission });
  const keep = S4.MISSION_TEAM_DEFENSE_MIN;
  S4.MISSION_TEAM_DEFENSE_MIN = OLD_TEAM_DEFENSE;
  try { return M.evaluate(old, result, 0); } finally { S4.MISSION_TEAM_DEFENSE_MIN = keep; }
}

/** 旧形式のEX（Ver.2.0.0：タッグ戦 味方 Lv.MAX・敵 Lv.MAX ×2、特別＝チームの手札6枚以上、防御＝チーム4枚以上） */
function oldExStage() {
  const base = S4.MISSION_STAGES.find((s) => s.id === 18);
  const seats = base.seats.map((s) => Object.assign({}, s, { level: s.type === 'cpu' ? 'MAX' : null }));
  return Object.assign({}, base, {
    id: 'EX-old', name: '最強探偵決定戦（旧形式：タッグ戦）', seats: seats,
    cpuLevels: seats.slice(1).map((s) => s.level),
    specialMission: { type: 'teamRemainingCards', target: 6 }
  });
}
function evaluateOldEx(st, result) {
  const keep = S4.MISSION_TEAM_DEFENSE_MIN;
  S4.MISSION_TEAM_DEFENSE_MIN = OLD_TEAM_DEFENSE;
  try { return M.evaluate(st, result, 0); } finally { S4.MISSION_TEAM_DEFENSE_MIN = keep; }
}

function runOne(stage, humanLevel, seed, judgeOld) {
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
  // 1P役の DOUBLE KNOCKOUT を数える（エンジンの攻撃結果をそのまま見るだけ）
  let doubleKo = false;
  const confirm = g.confirmAttack.bind(g);
  g.confirmAttack = function (a) {
    const r = confirm(a);
    if (r && r.ok && r.doubleKnockout && r.attacker === 0) doubleKo = true;
    return r;
  };
  g.startBattle();
  const d = new S4.CpuDriver(g, cpus);
  d.runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  if (g.phase !== P.GAME_OVER) return null; // 未決着（勝者を決めない）
  const ev = M.evaluate(stage, g.result, 0);
  ev.old = judgeOld(stage, g.result);
  ev.humanOut = !!g.result.players[0].eliminated;
  ev.doubleKo = doubleKo;
  ev.selfMaxCombo = (ev.selfStats || ev.stats).maxCombo;
  ev.order = (0 - g.firstPlayerIndex + g.players.length) % g.players.length; // 1P役の手番の順（0＝先攻）
  ev.perfect = ev.won && !ev.tag && ev.remainingCards === S4.HAND_SIZE;
  return ev;
}

function pct(n, d) {
  return d ? Math.round((n * 1000) / d) / 10 : null;
}

function study(st, lv, games, seedBase, judgeOld) {
  const n = st.playerCount;
  let wins = 0, defense = 0, special = 0, three = 0, oDef = 0, oSpec = 0, oThree = 0, turnSum = 0, turnMax = 0, unfinished = 0, out = 0, outWins = 0, done = 0;
  let c3 = 0, c4 = 0, c5 = 0, perfect = 0, dko = 0, dkoWin = 0;
  const ordGames = new Array(n).fill(0), ordWins = new Array(n).fill(0);
  for (let k = 0; k < games; k++) {
    const ev = runOne(st, lv, seedBase + k * 7919, judgeOld);
    if (!ev) { unfinished++; continue; }
    done++;
    ordGames[ev.order]++;
    if (ev.humanOut) { out++; if (ev.won) outWins++; }
    if (ev.doubleKo) { dko++; if (ev.won) dkoWin++; }
    turnSum += ev.turns;
    if (ev.turns > turnMax) turnMax = ev.turns;
    if (ev.won) {
      wins++;
      ordWins[ev.order]++;
      if (ev.missions.defense) defense++;
      if (ev.missions.special) special++;
      if (ev.stars === 3) three++;
      if (ev.selfMaxCombo >= 3) c3++;
      if (ev.selfMaxCombo >= 4) c4++;
      if (ev.selfMaxCombo >= 5) c5++;
      if (ev.perfect) perfect++;
    }
    if (ev.old && ev.old.won) {
      if (ev.old.missions.defense) oDef++;
      if (ev.old.missions.special) oSpec++;
      if (ev.old.stars === 3) oThree++;
    }
  }
  const hasOld = st.id !== S4.MISSION_EX_ID && judgeOld === evaluateOld;
  return {
    stage: st.id === 'EX-old' ? 'EX旧' : M.stageLabel(st.id), id: st.id, name: st.name, players: n, rule: st.difficulty,
    tag: M.isTag(st), changed: CHANGED.indexOf(String(st.id)) >= 0,
    cpu: M.isTag(st) ? '味方 ' + st.seats[2].level + '／敵 ' + st.seats[1].level + '・' + st.seats[3].level : st.cpuLevels.join('/'),
    special: M.specialText(st.specialMission), specialOld: hasOld && OLD_SPECIAL[st.id] ? M.specialText(OLD_SPECIAL[st.id]) : null,
    as: lv, games: games, finished: done, unfinished: unfinished,
    winRate: pct(wins, done),
    defenseOnWin: pct(defense, wins), specialOnWin: pct(special, wins), threeStars: pct(three, done),
    defenseOnWinOld: hasOld ? pct(oDef, wins) : null, specialOnWinOld: hasOld ? pct(oSpec, wins) : null, threeStarsOld: hasOld ? pct(oThree, done) : null,
    per1000: { wins: Math.round(wins * 1000 / (done || 1)), threeNew: Math.round(three * 1000 / (done || 1)), threeOld: hasOld ? Math.round(oThree * 1000 / (done || 1)) : null },
    avgTurns: done ? Math.round((turnSum / done) * 10) / 10 : null,
    maxTurns: turnMax,
    humanOutRate: M.isTag(st) ? pct(out, done) : null,
    outButTeamWon: M.isTag(st) ? pct(outWins, done) : null,
    combo3OnWin: pct(c3, wins), combo4OnWin: pct(c4, wins), combo5OnWin: pct(c5, wins),
    perfectOnWin: M.isTag(st) ? null : pct(perfect, wins),
    doubleKoRate: n >= 3 ? pct(dko, done) : null, doubleKoWins: dkoWin,
    byOrder: ordGames.map((g, i) => ({ order: i + 1, games: g, wins: ordWins[i], winRate: pct(ordWins[i], g) })),
    wins: wins, specials: special
  };
}

let stages = M.normalStages().concat([M.exStage()]);
if (ONLY) stages = stages.filter((st) => ONLY.indexOf(String(st.id)) >= 0);
const rows = [];
const t0 = Date.now();
stages.forEach(function (st) {
  const si = st.id === S4.MISSION_EX_ID ? 19 : Number(st.id);
  const games = CHANGED.indexOf(String(st.id)) >= 0 ? Math.max(GAMES, CHANGED_GAMES) : GAMES;
  HUMAN_LEVELS.forEach(function (lv, li) {
    rows.push(study(st, lv, games, SEED + si * 100003 + li * 10007, evaluateOld));
  });
});
const oldExRows = [];
if (OLD_EX && (!ONLY || ONLY.indexOf('EX') >= 0)) {
  const ox = oldExStage();
  HUMAN_LEVELS.forEach(function (lv, li) {
    oldExRows.push(study(ox, lv, Math.max(GAMES, CHANGED_GAMES), SEED + 19 * 100003 + li * 10007, evaluateOldEx));
  });
}

if (asJson) {
  console.log(JSON.stringify({ games: GAMES, changedGames: CHANGED_GAMES, seed: SEED, rows: rows, oldExRows: oldExRows }, null, 2));
} else {
  const f = (v) => (v == null ? '   -  ' : (v.toFixed(1) + '%').padStart(6));
  console.log('名探偵への道 バランス確認（1Pの代わりにCPUが対戦）  対戦数: ' + GAMES + '（変更ステージ ' + Math.max(GAMES, CHANGED_GAMES) + '）／ シード: ' + SEED);
  console.log('勝率＝勝った割合、防御・特別＝勝った対戦のうち達成した割合、★3＝全対戦のうち1回で★3つの割合');
  console.log('「新」＝Ver.2.0.1の条件、「旧」＝同じ対戦にVer.2.0.0の条件を当てはめた値（条件が同じステージは同じ値）\n');
  console.log('STAGE  1P役   勝率   防御新  防御旧  特別新  特別旧   ★3新   ★3旧  平均T 最大T 未決着');
  let last = null;
  rows.forEach(function (r) {
    if (r.stage !== last) {
      console.log('------ ' + r.stage + ' ' + r.name + '（' + (r.tag ? 'タッグ戦' : r.players + '人') + '・' + (r.rule === 'beginner' ? '初心者' : '基本') + '・CPU ' + r.cpu + '）／ 新：' + r.special +
        (r.specialOld ? ' ／ 旧：' + r.specialOld : '') + (r.changed ? '  ［条件変更・' + r.games + '局］' : '  ［' + r.games + '局］'));
      last = r.stage;
    }
    console.log('  ' + r.stage.padEnd(4) + ' Lv.' + r.as.padEnd(4) + f(r.winRate) + '  ' + f(r.defenseOnWin) + '  ' + f(r.defenseOnWinOld) + '  ' + f(r.specialOnWin) + '  ' + f(r.specialOnWinOld) + '  ' +
      f(r.threeStars) + '  ' + f(r.threeStarsOld) + '  ' + String(r.avgTurns).padStart(5) + ' ' + String(r.maxTurns).padStart(5) + ' ' + String(r.unfinished).padStart(5) +
      (r.tag ? '   1P役脱落 ' + f(r.humanOutRate) + '・脱落→チーム勝利 ' + f(r.outButTeamWon) : ''));
  });

  const exRows = rows.filter((r) => r.id === S4.MISSION_EX_ID);
  if (exRows.length) {
    console.log('\n===== 新EX（3人個人戦：1P vs Lv.MAX ×2）の詳細 =====');
    console.log('1P役   勝率   防御(2枚)  特別(3COMBO)  勝利時コンボ3+ 4+ 5+        PERFECT  DOUBLE KO(全対戦)  ★3    平均T 未決着  手番順の勝率（1番目／2番目／3番目）');
    exRows.forEach(function (r) {
      console.log('Lv.' + r.as.padEnd(4) + f(r.winRate) + '   ' + f(r.defenseOnWin) + '    ' + f(r.specialOnWin) + '      ' + f(r.combo3OnWin) + ' ' + f(r.combo4OnWin) + ' ' + f(r.combo5OnWin) +
        '   ' + f(r.perfectOnWin) + '   ' + f(r.doubleKoRate) + '（勝利 ' + r.doubleKoWins + '回）  ' + f(r.threeStars) + '  ' + String(r.avgTurns).padStart(5) + ' ' + String(r.unfinished).padStart(4) + '   ' +
        r.byOrder.map((o) => f(o.winRate) + '(' + o.games + '局)').join(' ／ '));
    });
    console.log('※ PERFECT・コンボは勝利した対戦が分母、DOUBLE KNOCKOUT は全対戦が分母。Lv.MAX の行は Lv.MAX ×3 の対戦（1P役の手番順ごとの勝率を含む）。');
  }
  if (oldExRows.length) {
    console.log('\n===== 旧形式EX（Ver.2.0.0：タッグ戦 味方 Lv.MAX／敵 Lv.MAX ×2・旧条件）※ 現在の本番では使われない比較用 =====');
    console.log('1P役   勝率   防御(チーム4枚)  特別(チーム6枚)  ★3    平均T 未決着  1P役脱落');
    oldExRows.forEach(function (r) {
      console.log('Lv.' + r.as.padEnd(4) + f(r.winRate) + '      ' + f(r.defenseOnWin) + '         ' + f(r.specialOnWin) + '    ' + f(r.threeStars) + '  ' + String(r.avgTurns).padStart(5) + ' ' + String(r.unfinished).padStart(4) + '   ' + f(r.humanOutRate));
    });
  }
  const zero = rows.filter((r) => r.wins > 0 && r.specials === 0);
  console.log('\n特別ミッションを達成した勝利が0回の条件：' + (zero.length ? zero.map((r) => 'STAGE ' + r.stage + '（1P役 Lv.' + r.as + '・勝利 ' + r.wins + '回）').join('、') : 'なし'));
  console.log('\n所要時間: ' + Math.round((Date.now() - t0) / 100) / 10 + '秒');
}
