/* SECRET 4 - Ver.2.0.1 追加の検証（Node.js・開発者用。ゲームのルール・CPUの強さは変更しない）
 *
 * 使い方:
 *   node tests/balance-study.js --first-player [--games 3000] [--seed 1]   §15 3人対戦の手番順（先攻・2番手・3番手）の有利不利
 *   node tests/balance-study.js --layout [--hands 20] [--layouts 50] [--seed 1]   §16-1 場札の並びによる結果のばらつき
 *   node tests/balance-study.js --flip [--games 1000] [--seed 1]         §16-2 場札の選び方 RANDOM と STRATEGY の比較
 *   どれも指定しないと3つすべてを実行する。--json で JSON 出力。
 *
 * ・§15：初心者／基本ルール × Lv.1～Lv.MAX の同じレベル3人。先攻を対戦ごとに順番に回し（座席は固定）、
 *   手番順（1番目＝先攻／2番目／3番目）ごとに、勝率・最初の攻撃の成功率・最初の攻撃の失敗でのペナルティ率・
 *   最初のターンでのガード獲得率・最初に脱落した割合・平均ターン数を出す。原因はこの結果だけでは断定しない。
 * ・§16-1：手札（CPUの乱数の種）・レベル・先攻を固定し、場札の並び（ゲームの乱数の種）だけを変える。
 *   「20通りの手札 × 50通りの並び」。手札の組ごとの勝率のばらつきと、並びによるターン数のばらつきを比べる。
 *   制限：並びが変わるとその後の展開が変わるため、CPUの乱数を使う場面・回数も変わる（並びだけの影響を完全には分離できない）。
 * ・§16-2：場札の選び方だけを差し替える（RANDOM＝合法な場札から一様に選ぶ。記憶の更新・攻撃・手札の決め方は同じ）。
 *   同じ配り（手札・場札・先攻）で、RANDOM になる座席を入れ替えた2局を1組として対戦する。
 *   「候補の確定」は、そのCPUが自分のターンの最初の攻撃判断で、生きている相手の手札候補を1通りに絞れていた割合
 *   （CPUが持つ公開情報だけによる推理）。確定した候補が実際の手札と一致したかは「正解」として別に数える。
 *   CPU_PROFILES は変更しない（CpuPlayer のインスタンスの decideFlip だけをこのスクリプトの中で差し替える）。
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
const P = S4.GAME_PHASE;
const LEVELS = ['1', '2', '3', '4', '5', 'MAX'];

const argv = process.argv.slice(2);
const has = (k) => argv.indexOf('--' + k) >= 0;
const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? Number(argv[i + 1]) : d; };
const asJson = has('json');
const runAll = !has('first-player') && !has('layout') && !has('flip');
const SEED = val('seed', 1);

const pct = (n, d) => (d ? Math.round((n * 1000) / d) / 10 : null);
const f1 = (v) => (v == null ? '   -  ' : (v.toFixed(1) + '%').padStart(6));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)) : 0; };
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * 1局を対戦する。
 * o: { levels, rule, first, gameSeed（場札の並び・ランダム先攻）, cpuSeed（手札・CPUの判断）, flipRandom: [座席ごとに true/false], track }
 */
function play(o) {
  const n = o.levels.length;
  const g = new S4.Game({
    playerCount: n, difficulty: o.rule, firstPlayer: o.first,
    types: o.levels.map(() => 'cpu'), levels: o.levels, names: o.levels.map((l, i) => 'CPU' + (i + 1)),
    rng: S4.CPU.seededRng(o.gameSeed), now: () => 0
  });
  const turns = []; // { player, logIdx }
  const begin = g.beginTurn.bind(g);
  g.beginTurn = function () {
    const idx = g.publicLog.length;
    const r = begin();
    if (r && r.ok) turns.push({ player: g.currentPlayerIndex, logIdx: idx });
    return r;
  };
  const cpus = S4.CPU.setupCpus(g, o.levels, o.cpuSeed);
  const det = o.levels.map(() => ({ checks: 0, determined: 0, correct: 0, targets: 0 }));
  Object.keys(cpus).forEach(function (k) {
    const i = Number(k), cpu = cpus[k];
    if (o.flipRandom && o.flipRandom[i]) {
      const rr = S4.CPU.seededRng((o.cpuSeed ^ 0x2545f491) + i * 104729);
      cpu.decideFlip = function (c) {
        this.observe(c); // 記憶の更新は STRATEGY と同じ
        const all = (c.view.legalMemorySlots || []).slice();
        return all.length ? all[Math.floor(rr() * all.length)] : null;
      };
    }
    if (o.track) {
      let lastTurn = -1;
      const decide = cpu.decideAttack.bind(cpu);
      cpu.decideAttack = function (c) {
        if (turns.length !== lastTurn) { // そのターンの最初の攻撃判断で1回だけ数える
          lastTurn = turns.length;
          this.observe(c);
          S4.CpuStrategy.legalTargets(c).forEach(function (t) {
            const k2 = S4.CpuStrategy.knowledgeOf(cpu, c, t);
            det[i].targets++;
            if (k2.cands.length === 1) {
              det[i].determined++;
              const truth = g.players[t].hand.map((h) => h.value).sort((a, b) => a - b).join(',');
              if (k2.cands[0].slice().sort((a, b) => a - b).join(',') === truth) det[i].correct++;
            }
          });
          det[i].checks++;
        }
        return decide(c);
      };
    }
  });
  const hands = g.players.map((p) => p.hand.map((h) => h.value).join(','));
  g.startBattle();
  const d = new S4.CpuDriver(g, cpus);
  d.runToEnd({ maxTurns: S4.CPU_MAX_TURNS });
  return { g: g, turns: turns, det: det, hands: hands, finished: g.phase === P.GAME_OVER };
}

function isEnemy(g, a, b) {
  if (a === b) return false;
  const pa = g.players[a], pb = g.players[b];
  return !(pa.teamId && pa.teamId === pb.teamId);
}

/** 公開ログから座席ごとの集計 */
function seatStats(res) {
  const g = res.g, n = g.players.length;
  const s = g.players.map(() => ({ turns: 0, flips: 0, pairs: 0, attacks: 0, hits: 0, newEnemyInfo: 0, pairTurns: 0 }));
  const seen = {};
  res.turns.forEach((t) => { s[t.player].turns++; });
  // ターンごとのペア（ガード獲得）
  res.turns.forEach(function (t, ti) {
    const end = ti + 1 < res.turns.length ? res.turns[ti + 1].logIdx : g.publicLog.length;
    for (let i = t.logIdx; i < end; i++) if (g.publicLog[i].type === 'pair' && g.publicLog[i].player === t.player) { s[t.player].pairTurns++; break; }
  });
  g.publicLog.forEach(function (e) {
    if (e.type === 'center_flip') {
      s[e.player].flips++;
      if (!seen[e.slot] && isEnemy(g, e.player, e.owner)) s[e.player].newEnemyInfo++;
      seen[e.slot] = true;
    } else if (e.type === 'pair') s[e.player].pairs++;
    else if (e.type === 'attack') { s[e.attacker].attacks++; if (e.hit) s[e.attacker].hits++; }
  });
  for (let i = 0; i < n; i++) s[i].maxCombo = g.result ? g.result.players[i].stats.maxCombo : 0;
  return s;
}

function winnerSeats(g) {
  if (!g.result) return [];
  if (g.result.winnerTeamId) return g.players.filter((p) => p.teamId === g.result.winnerTeamId).map((p) => p.id);
  return g.result.winnerId != null ? [g.result.winnerId] : [];
}

/* ================= §15 3人対戦：手番順 ================= */
function firstPlayerStudy() {
  const GAMES = val('games', 3000);
  const out = [];
  ['beginner', 'basic'].forEach(function (rule, ri) {
    LEVELS.forEach(function (lv, li) {
      const levels = [lv, lv, lv];
      const o = [0, 1, 2].map(() => ({ games: 0, wins: 0, firstAtk: 0, firstHit: 0, firstMiss: 0, firstPenalty: 0, firstTurnGuard: 0, firstOut: 0 }));
      let done = 0, unfinished = 0, turnSum = 0, noElim = 0;
      for (let k = 0; k < GAMES; k++) {
        const first = k % 3;
        const seed = SEED * 1000003 + ri * 500009 + li * 70001 + k * 7919;
        const res = play({ levels: levels, rule: rule, first: first, gameSeed: seed, cpuSeed: seed ^ 0x5bd1e995 });
        if (!res.finished) { unfinished++; continue; }
        done++;
        const g = res.g, log = g.publicLog;
        turnSum += g.result.turns;
        const ord = (seat) => (seat - first + 3) % 3;
        [0, 1, 2].forEach((s) => { o[ord(s)].games++; });
        winnerSeats(g).forEach((s) => { o[ord(s)].wins++; });
        // 最初のターン：その座席の最初のターンでペア（＝ガード）を取ったか
        [0, 1, 2].forEach(function (s) {
          const ti = res.turns.findIndex((t) => t.player === s);
          if (ti < 0) return;
          const end = ti + 1 < res.turns.length ? res.turns[ti + 1].logIdx : log.length;
          for (let i = res.turns[ti].logIdx; i < end; i++) if (log[i].type === 'pair' && log[i].player === s) { o[ord(s)].firstTurnGuard++; break; }
          // 最初の攻撃とその結果（失敗した場合、ペナルティが続いたか）
          const ai = log.findIndex((e) => e.type === 'attack' && e.attacker === s);
          if (ai < 0) return;
          o[ord(s)].firstAtk++;
          if (log[ai].hit) { o[ord(s)].firstHit++; return; }
          o[ord(s)].firstMiss++;
          for (let i = ai + 1; i < log.length; i++) {
            const e = log[i];
            if (e.type === 'penalty' && e.player === s) { o[ord(s)].firstPenalty++; break; }
            if (e.type === 'attack' || e.type === 'center_flip') break;
          }
        });
        const el = log.find((e) => e.type === 'eliminated');
        if (el) o[ord(el.player)].firstOut++; else noElim++;
      }
      out.push({
        rule: rule, level: lv, games: GAMES, finished: done, unfinished: unfinished, avgTurns: done ? r2(turnSum / done) : null,
        byOrder: o.map((x, i) => ({
          order: i + 1, games: x.games, winRate: pct(x.wins, x.games),
          firstAttackHit: pct(x.firstHit, x.firstAtk), firstMissPenalty: pct(x.firstPenalty, x.firstMiss),
          firstAttackPenalty: pct(x.firstPenalty, x.firstAtk), firstTurnGuard: pct(x.firstTurnGuard, x.games),
          firstEliminated: pct(x.firstOut, done)
        }))
      });
    });
  });
  return out;
}

function printFirstPlayer(rows) {
  console.log('=== §15 3人対戦の手番順（同じレベル3人・先攻を順番に回す・座席固定） ===');
  console.log('勝率＝その手番順の座席が勝った割合、最初の攻撃＝その座席の対戦で最初の攻撃、ペナ＝最初の攻撃のうちペナルティになった割合');
  console.log('ガード＝最初のターンでペアを取った（ガードを得た）割合、最初の脱落＝その手番順が最初に脱落した割合（全対戦が分母）\n');
  console.log('ルール  Lv    対戦  未決着 平均T  | 手番  勝率   最初の攻撃成功  失敗→ペナ  攻撃→ペナ  1ターン目ガード  最初の脱落');
  rows.forEach(function (r) {
    r.byOrder.forEach(function (b, i) {
      const head = i === 0 ? (r.rule === 'beginner' ? '初心者' : '基本  ') + '  ' + ('Lv.' + r.level).padEnd(6) + String(r.finished).padStart(5) + ' ' + String(r.unfinished).padStart(5) + '  ' + String(r.avgTurns).padStart(5) : ' '.repeat(33);
      console.log(head + ' |  ' + b.order + '番目 ' + f1(b.winRate) + '     ' + f1(b.firstAttackHit) + '     ' + f1(b.firstMissPenalty) + '   ' + f1(b.firstAttackPenalty) + '      ' + f1(b.firstTurnGuard) + '        ' + f1(b.firstEliminated));
    });
  });
}

/* ================= §16-1 場札の並びによるばらつき ================= */
const LAYOUT_CONFIGS = [
  { key: '2p 基本 Lv.1 vs Lv.1', levels: ['1', '1'] },
  { key: '2p 基本 Lv.3 vs Lv.3', levels: ['3', '3'] },
  { key: '2p 基本 Lv.3 vs Lv.5', levels: ['3', '5'] },
  { key: '2p 基本 Lv.MAX vs Lv.MAX', levels: ['MAX', 'MAX'] },
  { key: '3p 基本 Lv.3 ×3', levels: ['3', '3', '3'] },
  { key: 'タッグ 基本 Lv.3・3 vs Lv.3・3', levels: ['3', '3', '3', '3'] }
];
function layoutStudy() {
  const H = val('hands', 20), L = val('layouts', 50);
  return LAYOUT_CONFIGS.map(function (c, ci) {
    const n = c.levels.length;
    const perHand = [];
    let mismatch = 0, unfinished = 0, allWins = 0, allDone = 0, fpPair = 0;
    const allTurns = [];
    for (let h = 0; h < H; h++) {
      const cpuSeed = (SEED * 7777 + ci * 99991 + h * 15485863) >>> 0;
      const first = h % n;
      let wins = 0, done = 0, pairFirst = 0, ref = null;
      const turns = [];
      for (let l = 0; l < L; l++) {
        const res = play({ levels: c.levels, rule: 'basic', first: first, gameSeed: (cpuSeed * 31 + l * 2654435761) >>> 0, cpuSeed: cpuSeed });
        const key = res.hands.join('|');
        if (ref == null) ref = key; else if (ref !== key) mismatch++;
        if (!res.finished) { unfinished++; continue; }
        done++;
        turns.push(res.g.result.turns);
        allTurns.push(res.g.result.turns);
        if (winnerSeats(res.g).indexOf(0) >= 0) wins++; // 座席0（2p・3pは1P、タッグはBLACK TEAM）の勝ち
        const t0 = res.turns[0];
        const end = res.turns[1] ? res.turns[1].logIdx : res.g.publicLog.length;
        for (let i = t0.logIdx; i < end; i++) if (res.g.publicLog[i].type === 'pair') { pairFirst++; break; }
      }
      allWins += wins; allDone += done; fpPair += pairFirst;
      perHand.push({ hand: h, first: first, games: done, winRate: done ? wins / done : 0, turnMean: mean(turns), turnSd: sd(turns), firstTurnPair: done ? pairFirst / done : 0 });
    }
    const p = allDone ? allWins / allDone : 0;
    const wr = perHand.map((x) => x.winRate);
    return {
      config: c.key, hands: H, layouts: L, finished: allDone, unfinished: unfinished, handMismatch: mismatch,
      seat0WinRate: r2(p * 100),
      perHandWinRate: { min: r2(Math.min.apply(null, wr) * 100), max: r2(Math.max.apply(null, wr) * 100), sd: r2(sd(wr) * 100), binomialSd: r2(Math.sqrt(p * (1 - p) / L) * 100) },
      turns: { mean: r2(mean(allTurns)), withinHandSd: r2(mean(perHand.map((x) => x.turnSd))), betweenHandSd: r2(sd(perHand.map((x) => x.turnMean))) },
      firstTurnPair: { overall: pct(fpPair, allDone), min: r2(Math.min.apply(null, perHand.map((x) => x.firstTurnPair)) * 100), max: r2(Math.max.apply(null, perHand.map((x) => x.firstTurnPair)) * 100) },
      perHand: perHand.map((x) => ({ hand: x.hand, first: x.first, games: x.games, winRate: r2(x.winRate * 100), turnMean: r2(x.turnMean), turnSd: r2(x.turnSd) }))
    };
  });
}
function printLayout(rows) {
  console.log('\n=== §16-1 場札の並びによる結果のばらつき（手札・レベル・先攻・CPUの乱数の種を固定し、場札の並びだけを変える） ===');
  console.log('勝率＝座席0（2人・3人は1P、タッグは BLACK TEAM）の勝率。手札組ごとの勝率SD と「全組が同じ勝率なら出るSD（二項）」を比べる。');
  console.log('ターン数：組の中（並びだけ違う）のSD の平均 と 組ごとの平均ターン数のSD。1ターン目ペア＝先攻が最初のターンでペアを取った割合。\n');
  console.log('構成                          対戦   未決着  座席0勝率  組ごとの勝率 最小～最大  SD（二項のSD）  平均T  組内SD  組間SD  1ターン目ペア（組の最小～最大）');
  rows.forEach(function (r) {
    console.log(r.config.padEnd(28) + String(r.finished).padStart(6) + String(r.unfinished).padStart(6) + '   ' + (r.seat0WinRate + '%').padStart(7) + '    ' +
      (r.perHandWinRate.min + '～' + r.perHandWinRate.max + '%').padStart(14) + '   ' + (r.perHandWinRate.sd + '（' + r.perHandWinRate.binomialSd + '）').padStart(14) + '  ' +
      String(r.turns.mean).padStart(5) + '  ' + String(r.turns.withinHandSd).padStart(5) + '  ' + String(r.turns.betweenHandSd).padStart(5) + '   ' + f1(r.firstTurnPair.overall) + '（' + r.firstTurnPair.min + '～' + r.firstTurnPair.max + '%）' +
      (r.handMismatch ? '  ※手札不一致 ' + r.handMismatch : ''));
  });
}

/* ================= §16-2 RANDOM と STRATEGY ================= */
const FLIP_CONFIGS = [
  { key: '2p 基本 Lv.3', levels: ['3', '3'] },
  { key: '2p 基本 Lv.5', levels: ['5', '5'] },
  { key: '2p 基本 Lv.MAX', levels: ['MAX', 'MAX'] },
  { key: '3p 基本 Lv.3（RANDOM 1人）', levels: ['3', '3', '3'] },
  { key: 'タッグ 基本 Lv.5（RANDOM チーム）', levels: ['5', '5', '5', '5'], tag: true }
];
function flipStudy() {
  const GAMES = val('games', 1000);
  return FLIP_CONFIGS.map(function (c, ci) {
    const n = c.levels.length;
    const side = { random: emptySide(), strategy: emptySide() };
    let unfinished = 0, deals = 0, sameModeBoth = 0, split = 0;
    for (let k = 0; k < GAMES / 2; k++) {
      const seed = (SEED * 424243 + ci * 1299709 + k * 7919) >>> 0;
      const first = k % n;
      // 同じ配りで RANDOM の座席（タッグはチーム）を入れ替えて2局
      const variants = n === 2 ? [[true, false], [false, true]]
        : c.tag ? [[true, false, true, false], [false, true, false, true]]
          : [[0, 1, 2].map((i) => i === k % 3), [0, 1, 2].map((i) => i === (k + 1) % 3)];
      const winnersMode = [];
      variants.forEach(function (fr) {
        const res = play({ levels: c.levels, rule: 'basic', first: first, gameSeed: seed, cpuSeed: seed ^ 0x5bd1e995, flipRandom: fr, track: true });
        if (!res.finished) { unfinished++; winnersMode.push(null); return; }
        const ss = seatStats(res), win = winnerSeats(res.g);
        for (let i = 0; i < n; i++) {
          const sd2 = fr[i] ? side.random : side.strategy;
          sd2.games++;
          if (win.indexOf(i) >= 0) sd2.wins++;
          ['turns', 'flips', 'pairs', 'attacks', 'hits', 'newEnemyInfo', 'pairTurns'].forEach((key) => { sd2[key] += ss[i][key]; });
          sd2.maxCombo += ss[i].maxCombo;
          sd2.checks += res.det[i].targets; sd2.determined += res.det[i].determined; sd2.correct += res.det[i].correct;
          sd2.turnsTotal += res.g.result.turns;
        }
        winnersMode.push(win.length ? (fr[win[0]] ? 'R' : 'S') : null);
      });
      if (winnersMode[0] && winnersMode[1]) { deals++; if (winnersMode[0] === winnersMode[1]) sameModeBoth++; else split++; }
    }
    const sum = (s) => ({
      seatGames: s.games, winRate: pct(s.wins, s.games),
      pairPerTurn: r2(s.pairs / (s.turns || 1)), guardTurnRate: pct(s.pairTurns, s.turns),
      hitRate: pct(s.hits, s.attacks), newEnemyInfoPerTurn: r2(s.newEnemyInfo / (s.turns || 1)),
      determinedRate: pct(s.determined, s.checks), determinedCorrect: pct(s.correct, s.determined),
      avgMaxCombo: r2(s.maxCombo / (s.games || 1)), avgGameTurns: r2(s.turnsTotal / (s.games || 1))
    });
    return { config: c.key, games: GAMES, unfinished: unfinished, deals: deals, sameModeWonBoth: pct(sameModeBoth, deals), split: pct(split, deals), random: sum(side.random), strategy: sum(side.strategy) };
  });
}
function emptySide() { return { games: 0, wins: 0, turns: 0, flips: 0, pairs: 0, attacks: 0, hits: 0, newEnemyInfo: 0, pairTurns: 0, maxCombo: 0, checks: 0, determined: 0, correct: 0, turnsTotal: 0 }; }
function printFlip(rows) {
  console.log('\n=== §16-2 場札の選び方：RANDOM（合法な場札から一様に選ぶ）と STRATEGY（現在のCPU）の比較 ===');
  console.log('同じ配りで RANDOM の座席を入れ替えた2局を1組にする。勝率は座席単位（3人戦の STRATEGY は2座席分）。');
  console.log('ペア/T＝1ターンあたりのペア数、ガードT＝ペアを取ったターンの割合、新情報/T＝相手の列の初めて表になった場札の数（1ターンあたり）');
  console.log('候補確定＝自分のターンの最初の攻撃判断で、攻撃できる相手の手札候補を1通りに絞れていた割合（CPUの推理）。正解＝確定した候補が実際の手札と一致した割合\n');
  console.log('構成                               方式       勝率   ペア/T  ガードT  攻撃成功  新情報/T  候補確定  正解    平均最大コンボ  平均T  | 同じ方式が2局とも勝った組');
  rows.forEach(function (r) {
    ['strategy', 'random'].forEach(function (m, i) {
      const s = r[m];
      console.log((i === 0 ? r.config : '').padEnd(34) + (m === 'random' ? 'RANDOM  ' : 'STRATEGY') + ' ' + f1(s.winRate) + '   ' + String(s.pairPerTurn).padStart(5) + '  ' + f1(s.guardTurnRate) + '  ' + f1(s.hitRate) + '    ' +
        String(s.newEnemyInfoPerTurn).padStart(5) + '   ' + f1(s.determinedRate) + ' ' + f1(s.determinedCorrect) + '      ' + String(s.avgMaxCombo).padStart(5) + '      ' + String(s.avgGameTurns).padStart(5) +
        (i === 0 ? '  | ' + f1(r.sameModeWonBoth) + '（' + r.deals + '組・未決着 ' + r.unfinished + '局）' : ''));
    });
  });
}

const t0 = Date.now();
const out = { seed: SEED };
if (runAll || has('first-player')) out.firstPlayer = firstPlayerStudy();
if (runAll || has('layout')) out.layout = layoutStudy();
if (runAll || has('flip')) out.flip = flipStudy();
if (asJson) console.log(JSON.stringify(out, null, 2));
else {
  if (out.firstPlayer) printFirstPlayer(out.firstPlayer);
  if (out.layout) printLayout(out.layout);
  if (out.flip) printFlip(out.flip);
  console.log('\nシード: ' + SEED + ' ／ 所要時間: ' + Math.round((Date.now() - t0) / 100) / 10 + '秒');
}
