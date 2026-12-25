/* SECRET 4 - CPU（記憶・推理・戦略・自動進行）の自動テスト（Node.js）
 * 実行: node tests/cpu.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const P = S4.GAME_PHASE;
const INF = S4.CpuInference;
const STR = S4.CpuStrategy;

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
function ok(v, msg) {
  if (!v) throw new Error(msg || 'expected truthy');
}
const rng = S4.CPU.seededRng;

/** CPU同士（または一部人間）の対戦を作る */
function makeGame(o) {
  o = o || {};
  const n = o.players || 2;
  const types = o.types || new Array(n).fill('cpu');
  const levels = o.levels || types.map(function (t) { return t === 'cpu' ? '3' : null; });
  const g = new S4.Game({
    playerCount: n,
    difficulty: o.king ? 'secret5' : (o.rule || 'basic'),
    firstPlayer: o.first != null ? o.first : 0,
    types: types,
    levels: levels,
    rng: rng(o.seed || 1)
  });
  const cpus = S4.CPU.setupCpus(g, levels, (o.seed || 1) * 31);
  return { g: g, cpus: cpus };
}
function startAll(m, humanHands) {
  m.g.players.forEach(function (p, i) {
    if (!p.handLocked) m.g.setHand(i, (humanHands && humanHands[i]) || m.g.rule.numbers.slice(0, m.g.rule.handSize));
  });
  m.g.startBattle();
  return new S4.CpuDriver(m.g, m.cpus);
}
function isAscendingDistinct(h, max, size) {
  if (h.length !== (size || 4)) return false;
  for (let i = 0; i < h.length; i++) {
    if (h[i] < 1 || h[i] > max) return false;
    if (i && h[i] <= h[i - 1]) return false;
  }
  return true;
}

console.log('\n[CPU 手札]');

test('全レベル・全ルールでCPUの手札は異なる4枚（Secret5 は5枚）・昇順・範囲内', function () {
  S4.CPU_LEVELS.forEach(function (lv) {
    [2, 3, 4].forEach(function (n) {
      ['beginner', 'basic', 'secret5'].forEach(function (d) {
        const rule = S4.getRule(n, d);
        const prof = S4.cpuProfile(lv);
        const r = rng(n * 100 + lv.length);
        for (let k = 0; k < 200; k++) {
          const h = STR.chooseHand(rule, prof, r);
          ok(isAscendingDistinct(h, rule.maxNumber, rule.handSize), 'Lv' + lv + ' ' + n + 'p ' + d + ' ' + h);
        }
      });
    });
  });
});

test('CPUの手札は人間の手札選択より前に確定している（setupCpus）', function () {
  const m = makeGame({ players: 3, types: ['human', 'cpu', 'cpu'] });
  ok(!m.g.players[0].handLocked, '人間は未確定');
  ok(m.g.players[1].handLocked && m.g.players[2].handLocked, 'CPUは確定済み');
  eq(m.g.setHand(1, [1, 2, 3, 4]).reason, 'locked', 'CPUの手札は変更できない');
});

test('CPUの手札は他のプレイヤーの手札に依存しない（同じシードなら人間の手札が違っても同じ）', function () {
  const a = makeGame({ players: 2, types: ['human', 'cpu'], seed: 9 });
  const b = makeGame({ players: 2, types: ['human', 'cpu'], seed: 9 });
  a.g.setHand(0, [1, 2, 3, 4]);
  b.g.setHand(0, [5, 6, 7, 8]);
  eq(a.g.getOwnHand(1), b.g.getOwnHand(1));
});

test('同じレベルでもCPUの手札は毎回同じではない', function () {
  const seen = {};
  for (let s = 1; s <= 30; s++) {
    const m = makeGame({ players: 2, seed: s });
    seen[JSON.stringify(m.g.getOwnHand(0).map(function (h) { return h.value; }))] = 1;
  }
  ok(Object.keys(seen).length > 10, 'バリエーション ' + Object.keys(seen).length);
});

console.log('\n[CPU 記憶]');

function flipEvent(slot, suit, value, turn) {
  return { type: 'center_flip', player: 0, slot: slot, card: { id: suit + value, suit: suit, value: value }, turn: turn || 1 };
}

test('記憶容量：Lv.1 は中央2枚・除外0・不正解0', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('1'));
  const log = [];
  for (let i = 0; i < 6; i++) log.push(flipEvent(i, 'heart', i + 1, i + 1));
  log.push({ type: 'attack', attacker: 1, defender: 0, cardIndex: 0, number: 3, hit: false, turn: 7 });
  mem.observe(log, { heart: 1 });
  eq(mem.centerMemory.map(function (m) { return m.slotId; }), [4, 5], '古いものから忘れる');
  eq(mem.exclusionMemory.length, 0);
  eq(mem.failedGuessMemory.length, 0);
  eq(mem.forgotten.center, 4);
});

test('記憶容量：各レベルの上限を超えない（Lv.5 / MAX は無制限）', function () {
  S4.CPU_LEVELS.forEach(function (lv) {
    const prof = S4.cpuProfile(lv);
    const mem = new S4.CpuMemory(0, prof);
    const log = [];
    for (let i = 0; i < 30; i++) log.push(flipEvent(i, i % 2 ? 'heart' : 'spade', (i % 10) + 1, i));
    for (let i = 0; i < 30; i++) log.push({ type: 'attack', attacker: 0, defender: 1, cardIndex: i % 4, number: i + 1, hit: false, turn: 40 + i });
    mem.observe(log, { spade: 0, heart: 1 });
    const lim = mem.limits;
    ok(mem.centerMemory.length <= lim.center, 'center ' + lv);
    ok(mem.exclusionMemory.length <= lim.exclusion, 'excl ' + lv);
    ok(mem.failedGuessMemory.length <= lim.failed, 'failed ' + lv);
    if (lim.center === Infinity) eq(mem.centerMemory.length, 30, 'Lv' + lv + ' 全部覚える');
    if (lim.failed === Infinity) eq(mem.failedGuessMemory.length, 30);
  });
});

test('同じカードを再度見ると記憶が新しくなる（忘れにくくなる）', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('4')); // center 4（1.3.1 で Lv.4 が中央4枚）
  mem.observe([flipEvent(0, 'heart', 1), flipEvent(1, 'heart', 2), flipEvent(2, 'heart', 3), flipEvent(3, 'heart', 4)], {});
  const log = [flipEvent(0, 'heart', 1), flipEvent(1, 'heart', 2), flipEvent(2, 'heart', 3), flipEvent(3, 'heart', 4), flipEvent(0, 'heart', 1, 2), flipEvent(5, 'heart', 6, 3)];
  mem.observe(log, {});
  eq(mem.centerMemory.map(function (m) { return m.slotId; }), [2, 3, 0, 5], 'slot1 が忘れられ slot0 は残る');
});

test('忘れた情報を過去のログから復元しない', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('1'));
  const log = [flipEvent(0, 'heart', 1), flipEvent(1, 'heart', 2), flipEvent(2, 'heart', 3)];
  mem.observe(log, {});
  ok(!mem.isKnownSlot(0));
  mem.observe(log, {}); // 同じログを何度渡しても
  mem.observe(log.concat([{ type: 'battle_start' }]), {});
  ok(!mem.isKnownSlot(0), 'slot0 は忘れたまま');
  eq(mem.lastObservedEventIndex, 4);
});

test('ペア成立したカードは位置記憶から外れる', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('5'));
  mem.observe([flipEvent(0, 'heart', 3), flipEvent(4, 'spade', 3), { type: 'pair', player: 1, slots: [0, 4], cards: [], turn: 2 }], {});
  eq(mem.centerMemory.length, 0);
});

test('中央で見えた数字はそのマークの持ち主の「無い数字」として記憶する', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('3'));
  mem.observe([flipEvent(0, 'heart', 7)], { heart: 1, spade: 0 });
  eq(mem.excludedValues(1), [7]);
});

test('CPUごとに記憶は独立している', function () {
  const m = makeGame({ players: 3, levels: ['1', '5', 'MAX'], seed: 4 });
  const d = startAll(m);
  for (let i = 0; i < 40 && m.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
  ok(m.cpus[0].memory !== m.cpus[1].memory && m.cpus[1].memory !== m.cpus[2].memory);
  ok(m.cpus[0].memory.centerMemory.length <= 2, 'Lv1 の容量');
  ok(m.cpus[1].memory.centerMemory.length >= m.cpus[0].memory.centerMemory.length);
});

test('新しい対戦では記憶が引き継がれない（CPUを作り直す）', function () {
  const a = makeGame({ seed: 5 });
  const d = startAll(a);
  for (let i = 0; i < 30 && a.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
  const b = makeGame({ seed: 6 });
  eq(b.cpus[0].memory.centerMemory.length, 0);
  eq(b.cpus[0].memory.lastObservedEventIndex, 0);
});

console.log('\n[CPU 推理]');

test('候補数：10C4=210 / 9C4=126 / 8C4=70 / 7C4=35 / 6C4=15', function () {
  eq(INF.combinations(10, 4).length, 210);
  eq(INF.combinations(9, 4).length, 126);
  eq(INF.combinations(8, 4).length, 70);
  eq(INF.combinations(7, 4).length, 35);
  eq(INF.combinations(6, 4).length, 15);
});

test('全ルールの最大数字で候補数が正しい', function () {
  // Ver.2.0.0：初心者は1～8（70通り）、3人・4人の基本は1～9（126通り）、2人の基本は1～10（210通り）
  const expect = { '2:beginner': 70, '2:basic': 210, '3:beginner': 70, '3:basic': 126, '4:beginner': 70, '4:basic': 126 };
  Object.keys(expect).forEach(function (k) {
    const r = S4.getRule(Number(k.split(':')[0]), k.split(':')[1]);
    eq(INF.combinations(r.maxNumber, 4).length, expect[k], k);
  });
});

test('公開済みの位置で絞り込む', function () {
  const c = INF.filterCandidates(10, { fixed: { 0: 1, 3: 10 } });
  eq(c.length, 28); // 2..9 から2つ
  ok(c.every(function (h) { return h[0] === 1 && h[3] === 10; }));
});

test('除外数字・不正解で絞り込む', function () {
  const c = INF.filterCandidates(6, { excluded: [1], failed: [{ handIndex: 3, value: 6 }] });
  // 2..6 から4つ（5通り）のうち h[3]=6 でないもの = [2,3,4,5]
  eq(c, [[2, 3, 4, 5]]);
});

test('確率 = 一致候補数 / 全候補数、確定位置の判定', function () {
  const s = INF.solve(6, { fixed: { 1: 3 } }, 4);
  // [x,3,y,z]: x∈{1,2}, y<z ∈{4,5,6}: 2×3=6
  eq(s.analysis.total, 6);
  eq(INF.probability(s.analysis, 0, 1), 0.5);
  eq(INF.probability(s.analysis, 1, 3), 1);
  eq(INF.determined(s.analysis), { 1: 3 });
});

test('候補0件 → 公開済みの数字と昇順だけで作り直す（実際の手札は使わない）', function () {
  const s = INF.solve(6, { fixed: { 0: 1 }, excluded: [2, 3, 4] }, 4);
  ok(s.fallback);
  eq(s.analysis.total, INF.filterCandidates(6, { fixed: { 0: 1 } }).length);
});

test('ランダムな対戦の途中で、実際の手札は常に候補に含まれる（記憶が正しい限り）', function () {
  for (let seed = 1; seed <= 60; seed++) {
    const n = 2 + (seed % 3);
    const m = makeGame({ players: n, levels: new Array(n).fill(seed % 2 ? '5' : '3'), seed: seed, rule: seed % 4 ? 'basic' : 'beginner' });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 500) {
      const cur = m.g.currentPlayer.id;
      const cpu = m.cpus[cur];
      const c = S4.CPU.makeContext(m.g, cur);
      cpu.observe(c);
      c.view.players.forEach(function (p) {
        if (p.id === cur || p.eliminated) return;
        const k = STR.knowledgeOf(cpu, c, p.id);
        const truth = m.g.players[p.id].hand.map(function (h) { return h.value; }); // テストでのみ参照
        ok(!k.fallback, 'fallback seed ' + seed);
        ok(k.cands.some(function (h) { return JSON.stringify(h) === JSON.stringify(truth); }), '実際の手札が候補にない seed ' + seed);
      });
      d.stepHeadless();
    }
  }
});

console.log('\n[CPU 行動の合法性]');

test('CPUが選ぶ操作はすべてエンジンに受理される（全レベル・2～4人・多数対戦）', function () {
  let games = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const n = 2 + (seed % 3);
    const levels = [];
    for (let i = 0; i < n; i++) levels.push(S4.CPU_LEVELS[(seed + i) % 6]);
    const m = makeGame({ players: n, levels: levels, seed: seed, rule: seed % 2 ? 'basic' : 'beginner', first: seed % n });
    const d = startAll(m);
    const r = d.runToEnd(); // 拒否された操作があれば例外
    ok(r.finished, 'seed ' + seed + ' 未決着');
    ok(n === 4 ? !!m.g.winnerTeamId : m.g.winnerId != null);
    games++;
  }
  eq(games, 120);
});

test('めくるカード：空き位置・表向き・3枚目は選ばない', function () {
  for (let seed = 1; seed <= 40; seed++) {
    const m = makeGame({ players: 2, levels: ['MAX', '1'], seed: seed });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 400) {
      const plan = d.plan();
      if (plan.kind === 'flip') {
        const s = m.g.center[plan.slot];
        ok(s && s.card && !s.matched && !s.faceUp, '不正なスロット ' + plan.slot);
        ok(m.g.getLegalMemorySlots().indexOf(plan.slot) >= 0, '合法手以外');
        ok(m.g.center.filter(function (x) { return x.faceUp && !x.matched; }).length < 2, '3枚目');
      }
      d.stepHeadless();
    }
  }
});

test('攻撃：自分・味方・脱落者・公開済みの相手を選ばない（タッグ戦）', function () {
  for (let seed = 1; seed <= 60; seed++) {
    const m = makeGame({ players: 4, levels: ['1', '3', '5', 'MAX'], seed: seed });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 600) {
      const plan = d.plan();
      if (plan.kind === 'attack') {
        const t = m.g.players[plan.target];
        ok(plan.target !== plan.actor, '自分を攻撃');
        ok(!t.eliminated, '脱落者を攻撃');
        ok(!t.hand[plan.cardIndex].revealed, '公開済みを攻撃');
        ok(!m.g.isTeammate(plan.actor, plan.target), '味方を攻撃');
        ok(plan.number >= 1 && plan.number <= m.g.rule.maxNumber);
      }
      if (plan.kind === 'penalty') ok(!m.g.players[plan.actor].hand[plan.cardIndex].revealed, '公開済みをペナルティ');
      d.stepHeadless();
    }
  }
});

test('確定しているカードに別の数字を宣言しない（わざと外さない）', function () {
  for (let seed = 1; seed <= 80; seed++) {
    const lv = S4.CPU_LEVELS[seed % 6];
    const m = makeGame({ players: 2 + (seed % 3), levels: new Array(2 + (seed % 3)).fill(lv), seed: seed });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 600) {
      const plan = d.plan();
      if (plan.kind === 'attack') {
        const cpu = m.cpus[plan.actor];
        const k = STR.knowledgeOf(cpu, S4.CPU.makeContext(m.g, plan.actor), plan.target);
        const det = INF.determined(k.analysis);
        if (det[plan.cardIndex] != null) eq(plan.number, det[plan.cardIndex], 'Lv' + lv + ' seed ' + seed);
      }
      d.stepHeadless();
    }
  }
});

console.log('\n[CPU 公平性]');

test('公開情報（getPublicView）に非公開の手札・未公開の中央カードが含まれない', function () {
  const m = makeGame({ players: 4, seed: 3 });
  const d = startAll(m);
  for (let i = 0; i < 25; i++) d.stepHeadless();
  const v = m.g.getPublicView(0);
  v.players.forEach(function (p) {
    p.hand.forEach(function (h) { if (!h.revealed) ok(!('value' in h), '手札の値が漏れている'); });
  });
  v.center.forEach(function (s) { if (!s.faceUp) eq(s.card, null, '中央カードが漏れている'); });
});

test('CPUに渡すコンテキストは公開情報＋自分の手札だけ（Gameインスタンスを含まない）', function () {
  const m = makeGame({ players: 3, seed: 2 });
  startAll(m);
  const c = S4.CPU.makeContext(m.g, 1);
  eq(Object.keys(c).sort(), ['own', 'self', 'teammateSetupHand', 'view']);
  eq(c.teammateSetupHand, [], '個人戦では共有なし');
  ok(!(c.view instanceof S4.Game));
  eq(c.own, m.g.getOwnHand(1));
});

/**
 * 公平性テスト：同じ途中局面まで進めた2つの対戦のうち、片方だけ「他人の非公開手札」と
 * 「裏向きの中央カード（見たことのあるものも含む）」を入れ替える。
 * 公開情報が同一なら、CPUの判断も同一でなければならない。
 */
function scrambleHidden(g, cpuId, r) {
  g.players.forEach(function (p) {
    if (p.id === cpuId) return;
    const hidden = p.hand.map(function (h, i) { return h.revealed ? -1 : i; }).filter(function (i) { return i >= 0; });
    hidden.forEach(function (i) { p.hand[i].value = 1 + Math.floor(r() * g.rule.maxNumber); });
  });
  // 場札の所属（列）は公開情報なので、同じ列の中で裏向きのカードを入れ替える
  g.players.forEach(function (p) {
    const down = g.center.filter(function (s) { return s.ownerId === p.id && s.card && !s.faceUp; });
    for (let i = down.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = down[i].card;
      down[i].card = down[j].card;
      down[j].card = t;
    }
  });
}

test('公開情報が同じなら、非公開の手札や中央の配置が違ってもCPUの判断は同じ', function () {
  let checks = 0;
  let differentHidden = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const n = 2 + (seed % 3);
    const levels = [];
    for (let i = 0; i < n; i++) levels.push(S4.CPU_LEVELS[(seed * 7 + i) % 6]);
    const stop = 3 + (seed * 13) % 40;
    const build = function () {
      const m = makeGame({ players: n, levels: levels, seed: seed, rule: seed % 2 ? 'basic' : 'beginner' });
      const d = startAll(m);
      for (let i = 0; i < stop && m.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
      // 判断が必要なフェーズまで進める
      let guard = 0;
      while (m.g.phase !== P.GAME_OVER && S4.CpuDriver.isAuto(d.plan()) && guard++ < 10) d.stepHeadless();
      return { m: m, d: d };
    };
    const A = build();
    const B = build();
    if (A.m.g.phase === P.GAME_OVER) continue;
    const actor = A.m.g.currentPlayer.id;
    const before = JSON.stringify(B.m.g.players.map(function (p) { return p.hand; })) + JSON.stringify(B.m.g.center);
    scrambleHidden(B.m.g, actor, rng(seed * 101));
    if (before !== JSON.stringify(B.m.g.players.map(function (p) { return p.hand; })) + JSON.stringify(B.m.g.center)) differentHidden++;
    eq(JSON.stringify(A.m.g.getPublicView(actor)), JSON.stringify(B.m.g.getPublicView(actor)), '公開情報が同一であること');
    eq(A.d.plan(), B.d.plan(), 'seed ' + seed + ' Lv' + levels[actor] + ' phase ' + A.m.g.phase);
    checks++;
  }
  ok(checks > 100, 'checks ' + checks);
  ok(differentHidden > 100, '非公開情報を変えた局面 ' + differentHidden);
});

test('人間とCPUを区別して攻撃対象を選ばない（type を入れ替えても判断は同じ）', function () {
  for (let seed = 1; seed <= 60; seed++) {
    const m = makeGame({ players: 4, levels: ['3', '5', 'MAX', '4'], seed: seed });
    const d = startAll(m);
    for (let i = 0; i < 4 + (seed % 20) && m.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
    if (m.g.phase === P.GAME_OVER) continue;
    while (m.g.phase !== P.GAME_OVER && S4.CpuDriver.isAuto(d.plan())) d.stepHeadless();
    if (m.g.phase === P.GAME_OVER) continue;
    const actor = m.g.currentPlayer.id;
    const cpu = m.cpus[actor];
    const c1 = S4.CPU.makeContext(m.g, actor);
    const c2 = JSON.parse(JSON.stringify(c1));
    c2.view.players.forEach(function (p) { if (p.id !== actor) p.type = p.type === 'cpu' ? 'human' : 'cpu'; });
    // 同じ乱数状態で比較するため、同じシードのCPUを2つ用意して同じログを観測させる
    const mk = function () {
      const x = new S4.CPU.CpuPlayer({ playerId: actor, level: cpu.level, seed: 777 });
      return x;
    };
    const x1 = mk();
    const x2 = mk();
    if (m.g.phase === P.ATTACK_TARGET || m.g.phase === P.ATTACK_NUMBER) eq(x1.decideAttack(c1), x2.decideAttack(c2));
    else if (m.g.phase === P.MEMORY_FIRST) eq(x1.decideFlip(c1, 1), x2.decideFlip(c2, 1));
    else if (m.g.phase === P.COMBO_CHOICE) eq(x1.decideCombo(c1), x2.decideCombo(c2));
  }
});

console.log('\n[CPU 自動進行の安全性]');

test('同じ状態では判断は1回だけ（plan はキャッシュされ、乱数を余分に使わない）', function () {
  const m = makeGame({ players: 2, levels: ['MAX', 'MAX'], seed: 8 });
  const d = startAll(m);
  d.stepHeadless(); // begin
  const p1 = d.plan();
  const p2 = d.plan();
  ok(p1 === p2);
});

test('人間の判断が必要なときCPUは操作しない（plan = null）', function () {
  const m = makeGame({ players: 2, types: ['human', 'cpu'], first: 0, seed: 3 });
  const d = startAll(m, { 0: [2, 4, 6, 8] });
  d.stepHeadless(); // begin（自動）
  eq(m.g.phase, P.MEMORY_FIRST);
  eq(d.plan(), null);
  eq(d.stepHeadless(), false);
});

test('CPUの操作は actorId で検証される（手番以外のIDでは拒否）', function () {
  const m = makeGame({ players: 3, seed: 3, first: 0 });
  startAll(m);
  m.g.beginTurn();
  eq(m.g.flipCenter(0, 1).ok, false);
  eq(m.g.flipCenter(0, 0).ok, true);
});

test('同じ計画を2回適用しても二重に実行されない（3枚目・二重攻撃）', function () {
  for (let seed = 1; seed <= 30; seed++) {
    const m = makeGame({ players: 2, levels: ['3', '3'], seed: seed });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 400) {
      const plan = d.plan();
      const r = d.apply(plan);
      ok(r.ok, 'first apply');
      if (plan.kind === 'flip' || plan.kind === 'attack' || plan.kind === 'penalty') {
        const before = m.g.publicLog.length;
        const again = d.apply(plan);
        ok(!again.ok, plan.kind + ' 二重実行が受理された');
        eq(m.g.publicLog.length, before, plan.kind + ' 二重実行でログが増えた');
      }
    }
  }
});

test('決着後はCPUが操作しない', function () {
  const m = makeGame({ players: 3, seed: 12 });
  const d = startAll(m);
  ok(d.runToEnd().finished);
  eq(d.plan(), null);
  eq(d.stepHeadless(), false);
  eq(m.g.flipCenter(0, m.g.winnerId).ok, false);
  eq(m.g.flipCenter(0, 0).ok, false);
});

test('脱落したCPUには手番が回らない', function () {
  for (let seed = 1; seed <= 40; seed++) {
    const m = makeGame({ players: 4, levels: ['1', '1', 'MAX', '5'], seed: seed });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 800) {
      const plan = d.plan();
      // 自動の進行（ペナルティ後の処理・ターン終了）以外の判断は脱落者には発生しない
      if (!S4.CpuDriver.isAuto(plan)) ok(!m.g.players[plan.actor].eliminated, '脱落者の判断');
      if (plan.kind === 'begin') ok(!m.g.players[plan.actor].eliminated, '脱落者のターン開始');
      d.stepHeadless();
    }
  }
});

test('最大ターン数で打ち切る（無限ループ防止）', function () {
  const m = makeGame({ players: 2, seed: 2 });
  const d = startAll(m);
  const r = d.runToEnd({ maxTurns: 1 });
  ok(r.finished || r.aborted);
  ok(m.g.turnCount <= 2);
});

console.log('\n[観戦・結果スキップ]');

/** 「演出あり」と同じ順序：plan() → apply() を1手ずつ（途中で一時停止・再開を挟む） */
function runAnimatedLike(m, d) {
  let steps = 0;
  while (m.g.phase !== P.GAME_OVER && steps < 2000) {
    const plan = d.plan();
    if (steps % 7 === 3) d.plan(); // 一時停止→再開で同じ判断を再取得しても変わらない
    const r = d.apply(plan);
    if (!r.ok) throw new Error('rejected ' + plan.kind);
    steps++;
  }
}

test('結果スキップと通常進行（同じシード）で同じ結果になる', function () {
  for (let seed = 1; seed <= 40; seed++) {
    const n = 2 + (seed % 3);
    const levels = [];
    for (let i = 0; i < n; i++) levels.push(S4.CPU_LEVELS[(seed + 2 * i) % 6]);
    const A = makeGame({ players: n, levels: levels, seed: seed });
    const B = makeGame({ players: n, levels: levels, seed: seed });
    const dA = startAll(A);
    const dB = startAll(B);
    runAnimatedLike(A, dA);
    // B は途中まで1手ずつ、そこから一括スキップ（分割実行）
    for (let i = 0; i < 10 && B.g.phase !== P.GAME_OVER; i++) dB.stepHeadless();
    while (B.g.phase !== P.GAME_OVER) dB.runToEnd({ maxSteps: 25 });
    eq(B.g.winnerId, A.g.winnerId, 'winner seed ' + seed);
    eq(B.g.winnerTeamId, A.g.winnerTeamId, 'winner team seed ' + seed);
    eq(JSON.stringify(B.g.publicLog), JSON.stringify(A.g.publicLog), 'log seed ' + seed);
    eq(JSON.stringify(B.g.result.players), JSON.stringify(A.g.result.players), 'stats seed ' + seed);
    eq(B.g.eliminationOrder, A.g.eliminationOrder, 'order seed ' + seed);
    eq(B.g.turnCount, A.g.turnCount);
    eq(B.g.publicLog.length, A.g.publicLog.length);
  }
});

test('人間が全員脱落したあと、残りのCPUだけで決着まで進められる', function () {
  let found = 0;
  for (let seed = 1; seed <= 200 && found < 10; seed++) {
    const m = makeGame({ players: 3, types: ['cpu', 'cpu', 'cpu'], levels: ['1', 'MAX', 'MAX'], seed: seed });
    // プレイヤー0を「人間」と見なし、その判断もCPU(Lv1)で代行して脱落させる
    const d = startAll(m);
    while (m.g.phase !== P.GAME_OVER && !m.g.players[0].eliminated) d.stepHeadless();
    if (m.g.phase === P.GAME_OVER) continue;
    // 人間（0）を除いたドライバーで続行
    const cpus = { 1: m.cpus[1], 2: m.cpus[2] };
    const d2 = new S4.CpuDriver(m.g, cpus);
    const r = d2.runToEnd();
    ok(r.finished, 'seed ' + seed);
    ok(m.g.winnerId === 1 || m.g.winnerId === 2);
    eq(m.g.result.ranking ? m.g.result.ranking.length : 3, 3);
    found++;
  }
  ok(found >= 5, 'found ' + found);
});

console.log('\n[CPU Ver.2.0.0：場札の列・タッグ戦]');

test('CPUは合法な場札だけを選び、タッグ戦で同じチームの2枚をめくらない（全レベル）', function () {
  let flips = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const n = 2 + (seed % 3);
    const levels = [];
    for (let i = 0; i < n; i++) levels.push(S4.CPU_LEVELS[(seed + i * 5) % 6]);
    const m = makeGame({ players: n, levels: levels, seed: seed, rule: seed % 2 ? 'basic' : 'beginner' });
    const d = startAll(m);
    let first = null;
    while (m.g.phase !== P.GAME_OVER) {
      const plan = d.plan();
      if (plan.kind === 'flip') {
        ok(m.g.getLegalMemorySlots(plan.actor).indexOf(plan.slot) >= 0, 'legal');
        if (m.g.phase === P.MEMORY_SECOND) {
          const a = m.g.center[first];
          const b = m.g.center[plan.slot];
          if (n === 4) ok(a.teamId !== b.teamId, '同じチーム');
          else ok(a.ownerId !== b.ownerId, '同じ列');
        } else first = plan.slot;
        flips++;
      }
      d.stepHeadless();
    }
  }
  ok(flips > 500, 'flips ' + flips);
});

test('1枚だけめくるターン（Ver.2.2.0）：全レベル・全形式で、残っている場札から1枚だけめくって攻撃へ進み、決着する', function () {
  let singles = 0;
  for (let seed = 1; seed <= 72; seed++) {
    const n = 2 + (seed % 3);
    const m = makeGame({ players: n, levels: new Array(n).fill(S4.CPU_LEVELS[seed % 6]), seed: seed });
    const d = startAll(m);
    // 1つのグループ（個人戦は列、タッグ戦はチーム）の場札だけを残す
    const keep = m.g.slotGroup(m.g.center[seed % m.g.center.length]);
    m.g.center.forEach(function (s) { if (m.g.slotGroup(s) !== keep) { s.matched = true; s.faceUp = true; } });
    let flips = 0;
    while (m.g.phase !== P.GAME_OVER) {
      const plan = d.plan();
      if (plan.kind === 'begin') flips = 0;
      if (plan.kind === 'flip') {
        ok(m.g.getLegalMemorySlots(plan.actor).indexOf(plan.slot) >= 0, 'legal');
        eq(++flips, 1, '1ターンに1枚');
        singles++;
      }
      d.stepHeadless();
    }
    ok(m.g.players.every(function (p) { return p.stats.pairs === 0; }), 'ペアにならない');
  }
  ok(singles > 200, 'singles ' + singles);
});

test('CPUは連続攻撃のたびに攻撃相手を選び直し、別の相手に切り替えることがある', function () {
  let switched = 0;
  for (let seed = 1; seed <= 150 && switched < 5; seed++) {
    const n = 3 + (seed % 2);
    const m = makeGame({ players: n, levels: new Array(n).fill('MAX'), seed: seed });
    const d = startAll(m);
    let lastTarget = null;
    let lastTurn = -1;
    while (m.g.phase !== P.GAME_OVER) {
      const plan = d.plan();
      if (plan.kind === 'attack') {
        if (m.g.turnCount === lastTurn && m.g.turn.attackCount > 0 && lastTarget != null && plan.target !== lastTarget) switched++;
        lastTarget = plan.target;
        lastTurn = m.g.turnCount;
      }
      d.stepHeadless();
    }
  }
  ok(switched >= 5, 'switched ' + switched);
});

test('CPUは相手を脱落させても未決着なら連続攻撃を判断する（強制終了しない）', function () {
  let after = 0;
  for (let seed = 1; seed <= 200 && after < 3; seed++) {
    const m = makeGame({ players: 3, levels: ['MAX', 'MAX', 'MAX'], seed: seed });
    const d = startAll(m);
    while (m.g.phase !== P.GAME_OVER) {
      const plan = d.plan();
      const r = d.apply(plan);
      ok(r.ok);
      if (plan.kind === 'attack' && r.eliminated && r.eliminated.length && !r.gameOver) {
        d.stepHeadless(); // proceedAttack
        eq(m.g.phase, P.COMBO_CHOICE);
        eq(d.plan().kind, 'combo');
        after++;
      }
    }
  }
  ok(after >= 3, 'after ' + after);
});

test('タッグ戦：CPUは味方を攻撃せず、敵チームの勝利条件で決着する', function () {
  for (let seed = 1; seed <= 60; seed++) {
    const m = makeGame({ players: 4, levels: [S4.CPU_LEVELS[seed % 6], '3', 'MAX', '1'], seed: seed });
    const d = startAll(m);
    while (m.g.phase !== P.GAME_OVER) {
      const plan = d.plan();
      if (plan.kind === 'attack') ok(m.g.isEnemy(plan.actor, plan.target) && !m.g.isTeammate(plan.actor, plan.target), 'enemy only');
      d.stepHeadless();
    }
    const res = m.g.result;
    ok(res.winnerTeamId === 'black' || res.winnerTeamId === 'red');
    res.players.forEach(function (p) { if (!p.won) eq(p.remaining, 0); });
  }
});

test('タッグ戦：味方の手札は作戦タイムの共有分だけ（CPUどうし）。人間の手札・敵の手札は渡さない', function () {
  const m = makeGame({ players: 4, types: ['human', 'cpu', 'cpu', 'cpu'], levels: [null, '3', '4', '5'], seed: 4 });
  startAll(m, { 0: [2, 4, 6, 8] });
  const c2 = S4.CPU.makeContext(m.g, 2); // ♣（味方は人間）
  eq(c2.teammateSetupHand, []);
  const c1 = S4.CPU.makeContext(m.g, 1); // ♥（味方は♦のCPU）
  eq(c1.teammateSetupHand.length, 1);
  eq(c1.teammateSetupHand[0].playerId, 3);
  eq(c1.teammateSetupHand[0].values, m.g.players[3].hand.map(function (h) { return h.value; }));
  // 敵（♠・♣）の裏向きの手札は含まれない
  ok(c1.view.players[0].hand.every(function (h) { return !('value' in h); }));
  ok(c1.view.players[2].hand.every(function (h) { return !('value' in h); }));
});

test('公平性：味方の現在の手札（公開状態）を書き換えても、共有された初期手札以外は判断に影響しない', function () {
  let checks = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const levels = ['5', 'MAX', '4', 'MAX'];
    const stop = 5 + (seed * 7) % 30;
    const build = function () {
      const m = makeGame({ players: 4, levels: levels, seed: seed });
      const d = startAll(m);
      for (let i = 0; i < stop && m.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
      while (m.g.phase !== P.GAME_OVER && S4.CpuDriver.isAuto(d.plan())) d.stepHeadless();
      return { m: m, d: d };
    };
    const A = build();
    const B = build();
    if (A.m.g.phase === P.GAME_OVER) continue;
    const actor = A.m.g.currentPlayer.id;
    scrambleHidden(B.m.g, actor, rng(seed * 13));
    eq(JSON.stringify(A.m.g.getPublicView(actor)), JSON.stringify(B.m.g.getPublicView(actor)));
    eq(A.d.plan(), B.d.plan(), 'seed ' + seed);
    checks++;
  }
  ok(checks > 50, 'checks ' + checks);
});

test('CPU同士の記憶は統合されない（味方どうしでも別々）', function () {
  const m = makeGame({ players: 4, levels: ['1', '3', 'MAX', '5'], seed: 9 });
  const d = startAll(m);
  for (let i = 0; i < 60 && m.g.phase !== P.GAME_OVER; i++) d.stepHeadless();
  ok(m.cpus[0].memory !== m.cpus[2].memory);
  ok(m.cpus[0].memory.centerMemory.length <= 2, 'Lv.1 は MAX の味方でも2枚まで');
});

test('場札の記憶：所属（持ち主）を記録し、数字だけが容量の制約を受ける', function () {
  const mem = new S4.CpuMemory(0, S4.cpuProfile('3'));
  mem.observe([{ type: 'center_flip', player: 0, slot: 7, owner: 1, card: { id: 'heart5', suit: 'heart', value: 5 }, turn: 1 }], { heart: 1 });
  eq(mem.centerMemory[0].ownerId, 1);
  eq(mem.valueAt(7), 5);
  eq(mem.valueAt(8), null);
});

test('2枚目の推理：自分の列の数字の構成（使用数字−手札）を使う', function () {
  // ♠の手札が [1,2,3,4] → ♠の列は 5～10。相手の列で 3 を見たら、自分の列にはない
  const m = makeGame({ players: 2, types: ['cpu', 'cpu'], levels: ['5', '5'], seed: 3 });
  m.g.players[0].hand = [1, 2, 3, 4].map(function (v) { return { value: v, revealed: false }; });
  startAll(m);
  m.g.beginTurn();
  const cpu = m.cpus[0];
  const heart = m.g.center.find(function (s) { return s.ownerId === 1 && s.card.value === 3; }) ||
    m.g.center.find(function (s) { return s.ownerId === 1; });
  m.g.flipCenter(heart.index, 0);
  const c = S4.CPU.makeContext(m.g, 0);
  cpu.observe(c);
  const own = m.g.center.filter(function (s) { return s.ownerId === 0; });
  const v = heart.card.value;
  own.forEach(function (s) {
    const p = STR.slotValueProb(cpu, c, s.index, v, {});
    eq(p, v <= 4 ? 0 : 1 / own.length, 'slot ' + s.index);
  });
});

test('Lv.3～MAX の3人対戦：自分の列の未公開の場札は、ペアが確実・情報が増えない・ほかに選べないときだけめくる', function () {
  const n = { flips: 0, own: 0, seen: 0, pair: 0, exposed: 0, forced: 0 };
  const byLevel = {};
  for (let seed = 1; seed <= 500; seed++) {
    const m = makeGame({ players: 3, levels: [['MAX', 'MAX', 'MAX'], ['1', '3', 'MAX'], ['5', 'MAX', 'MAX'], ['3', '3', '4'], ['4', '2', '4']][seed % 5], seed: seed, rule: seed % 4 ? 'basic' : 'beginner', first: seed % 3 });
    const d = startAll(m);
    let steps = 0;
    while (m.g.phase !== P.GAME_OVER && steps++ < 600) {
      const plan = d.plan();
      if (plan.kind === 'flip' && m.cpus[plan.actor].profile.flipProtectOwnRow) {
        n.flips++;
        const g = m.g;
        const me = plan.actor;
        const cpu = m.cpus[me];
        const slot = g.center[plan.slot];
        const lv = byLevel[cpu.profile.level] = byLevel[cpu.profile.level] || { flips: 0, own: 0 };
        lv.flips++;
        if (slot.ownerId === me) {
          lv.own++;
          n.own++;
          const first = g.center.find(function (s) { return s.faceUp && !s.matched; });
          const legal = g.getLegalMemorySlots();
          if (g.publicLog.some(function (e) { return e.type === 'center_flip' && e.slot === plan.slot; })) n.seen++;
          else if (first && first.card.value === slot.card.value) n.pair++;
          else if (STR.knowledgeOf(cpu, S4.CPU.makeContext(g, me), me).cands.length <= 1) n.exposed++;
          else {
            ok(legal.every(function (i) { return g.center[i].ownerId === me && !cpu.memory.isKnownSlot(i); }), '自分の列を不要にめくった seed ' + seed);
            n.forced++;
          }
        }
      }
      d.stepHeadless();
    }
  }
  ok(n.flips > 1000 && n.seen > 0 && n.pair > 0, JSON.stringify(n));
  eq(Object.keys(byLevel).sort(), ['3', '4', '5', 'MAX']);
  Object.keys(byLevel).forEach(function (k) { ok(byLevel[k].own < byLevel[k].flips * 0.2, 'Lv.' + k + ' ' + JSON.stringify(byLevel[k])); });
  if (process.env.SHOW) console.log(JSON.stringify(byLevel));
  if (process.env.SHOW) console.log(JSON.stringify(n));
});

test('Lv.5・MAX の2人対戦・タッグ戦：自分側の未公開の場札は、ペアが確実・情報が増えない・既出の場札がないときだけめくる', function () {
  [2, 4].forEach(function (players) {
    const n = { own: 0, seen: 0, pair: 0, exposed: 0, forced: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      const levels = players === 2 ? (seed % 2 ? ['MAX', 'MAX'] : ['5', 'MAX']) : (seed % 2 ? ['MAX', 'MAX', 'MAX', 'MAX'] : ['5', 'MAX', '3', 'MAX']);
      const m = makeGame({ players: players, levels: levels, seed: seed, rule: seed % 4 ? 'basic' : 'beginner', first: seed % players });
      const d = startAll(m);
      const g = m.g;
      const seen = function (i) { return m.cpus[g.currentPlayer.id].memory.isKnownSlot(i); }; // 本人が覚えている場札（Lv.5 は6枚まで）
      let steps = 0;
      while (g.phase !== P.GAME_OVER && steps++ < 800) {
        const plan = d.plan();
        if (plan.kind === 'flip' && m.cpus[plan.actor].profile.flipProtectOwnRow === true) {
          const me = plan.actor;
          const mine = function (s) { return s.ownerId === me || g.isTeammate(me, s.ownerId); };
          const slot = g.center[plan.slot];
          if (mine(slot)) {
            n.own++;
            const c = S4.CPU.makeContext(g, me);
            const open = function (s) { return STR.knowledgeOf(m.cpus[me], c, s.ownerId).cands.length <= 1; };
            const first = g.center.find(function (s) { return s.faceUp && !s.matched; });
            if (seen(slot.index)) n.seen++;
            else if (open(slot)) n.exposed++;
            else if (!g.center.some(function (s) { return mine(s) && s.card && !s.matched && !s.faceUp && (seen(s.index) || open(s)); })) n.forced++;
            else {
              ok(first && first.card.value === slot.card.value, players + '人：自分側の未公開の場札を不要にめくった seed ' + seed);
              n.pair++;
            }
          }
        }
        d.stepHeadless();
      }
    }
    if (process.env.SHOW) console.log(players, JSON.stringify(n));
    ok(n.seen > n.forced && n.pair > 0, players + ' ' + JSON.stringify(n));
  });
});

test('自分の列を守る設定：Lv.5 と Lv.MAX はすべての対戦、Lv.3 と Lv.4 は3人対戦だけ', function () {
  eq(S4.CPU_LEVELS.map(function (lv) { return S4.cpuProfile(lv).flipProtectOwnRow; }), [false, false, '3players', '3players', true, true]);
});

console.log('\n[CPU 設定]');

test('CPUレベルは 1～5・MAX、既定は Lv.3、名前つき', function () {
  eq(S4.CPU_LEVELS, ['1', '2', '3', '4', '5', 'MAX']);
  eq(S4.CPU_DEFAULT_LEVEL, '3');
  eq(S4.CPU.levelName('1'), '見習い探偵');
  eq(S4.CPU.levelName('MAX'), 'マスターディテクティブ');
});

test('レベルが上がるほど記憶容量は減らない', function () {
  let prev = null;
  S4.CPU_LEVELS.forEach(function (lv) {
    const p = S4.cpuProfile(lv);
    if (prev) {
      ok(p.centerMemoryLimit >= prev.centerMemoryLimit, 'center ' + lv);
      ok(p.exclusionMemoryLimit >= prev.exclusionMemoryLimit, 'excl ' + lv);
      ok(p.failedGuessMemoryLimit >= prev.failedGuessMemoryLimit, 'failed ' + lv);
    }
    prev = p;
  });
});

test('CPUの速さ：ゆっくり1.4 / ふつう1.0 / はやい0.6（既定ふつう）', function () {
  eq(S4.CPU_SPEEDS.slow.factor, 1.4);
  eq(S4.CPU_SPEEDS.normal.factor, 1.0);
  eq(S4.CPU_SPEEDS.fast.factor, 0.6);
  eq(S4.CPU_DEFAULT_SPEED, 'normal');
});

test('Player / Game が type・level を保持し、公開情報にも含む', function () {
  const m = makeGame({ players: 3, types: ['human', 'cpu', 'cpu'], levels: [null, '2', 'MAX'] });
  eq(m.g.players.map(function (p) { return p.type; }), ['human', 'cpu', 'cpu']);
  eq(m.g.players.map(function (p) { return p.level; }), [null, '2', 'MAX']);
  eq(m.g.getPublicView(0).players.map(function (p) { return p.level; }), [null, '2', 'MAX']);
});

console.log('\n[CPU Secret5（2.4.0）]');

/** 1P（CPU）が K のペアを揃えた直後の状態を作る（2人・人間の2P） */
function kingReady(level) {
  const m = makeGame({ types: ['cpu', 'human'], levels: [level || 'MAX', null], king: true, seed: 5 });
  const d = startAll(m, { 1: [1, 3, 5, 8, 9] });
  const g = m.g;
  g.beginTurn();
  const k0 = g.center.find(function (x) { return x.ownerId === 0 && x.card.value === 'K'; });
  const k1 = g.center.find(function (x) { return x.ownerId === 1 && x.card.value === 'K'; });
  g.flipCenter(k0.index, 0);
  g.flipCenter(k1.index, 0);
  g.resolveMemory();
  return { m: m, d: d, g: g };
}

test('K のペアがあるとき、CPU（全レベル）は1枚のカードに異なる数字を2つ宣言し、エンジンが受け付ける', function () {
  S4.CPU_LEVELS.forEach(function (lv) {
    const t = kingReady(lv);
    ok(t.g.isKingAttack(), 'king attack ' + lv);
    const plan = t.d.plan();
    eq(plan.kind, 'attack');
    ok(Array.isArray(plan.numbers) && plan.numbers.length === 2, 'numbers ' + lv + ' ' + JSON.stringify(plan.numbers));
    eq(new Set(plan.numbers).size, plan.numbers.length, '重複なし');
    ok(plan.numbers.every(function (v) { return v !== 'K' && v >= 1 && v <= 10; }), 'K・範囲外なし');
    eq(plan.number, plan.numbers[0]);
    const r = t.d.apply(plan);
    ok(r.ok && r.king, 'applied ' + lv);
    eq(r.numbers, plan.numbers);
    eq(r.hit, plan.numbers.indexOf(t.g.players[1].hand[plan.cardIndex].value) >= 0);
  });
});

test('K の攻撃：宣言する2つは、そのカードで推定確率の高い上位2つ（Lv.MAX）', function () {
  const t = kingReady('MAX');
  const ctx2 = S4.CPU.makeContext(t.g, 0);
  const a = STR.chooseAttack(t.m.cpus[0], ctx2);
  eq(a.guesses.length, 2);
  const k = STR.knowledgeOf(t.m.cpus[0], ctx2, a.targetPlayerId);
  const probs = Object.keys(k.analysis.counts[a.handIndex]).map(function (v) { return k.analysis.counts[a.handIndex][v]; }).sort(function (x, y) { return y - x; });
  const mine = a.guesses.map(function (v) { return k.analysis.counts[a.handIndex][v]; });
  eq(mine, probs.slice(0, 2), '上位の数字');
  ok(a.probability <= 1);
});

test('Secret5 の推理：手札5枚の組み合わせで推定し、K は候補にしない', function () {
  const m = makeGame({ types: ['cpu', 'cpu'], levels: ['MAX', 'MAX'], king: true, seed: 11 });
  startAll(m);
  const g = m.g;
  const ctx = S4.CPU.makeContext(g, 0);
  const k = STR.knowledgeOf(m.cpus[0], ctx, 1);
  eq(k.analysis.counts.length, 5, '5枚分');
  k.analysis.counts.forEach(function (c) { ok(!('K' in c), 'K は候補にしない'); });
  eq(k.analysis.total, 252, '1～10から5枚：252通り');
  const m3 = makeGame({ players: 3, types: ['cpu', 'cpu', 'cpu'], levels: ['MAX', 'MAX', 'MAX'], king: true, seed: 12 });
  startAll(m3);
  const k3 = STR.knowledgeOf(m3.cpus[0], S4.CPU.makeContext(m3.g, 0), 1);
  eq(k3.analysis.total, 252, '3人対戦も1～10から5枚：252通り（2.4.1）');
  const m4 = makeGame({ players: 4, types: ['cpu', 'cpu', 'cpu', 'cpu'], levels: ['MAX', 'MAX', 'MAX', 'MAX'], king: true, seed: 12 });
  startAll(m4);
  const k4 = STR.knowledgeOf(m4.cpus[0], S4.CPU.makeContext(m4.g, 0), 1);
  eq(k4.analysis.total, 126, '4人対戦は1～9から5枚：126通り');
});

test('K の攻撃で外れた数字は、見ていたCPUがすべて記憶する', function () {
  const m = makeGame({ players: 3, types: ['human', 'cpu', 'cpu'], levels: [null, 'MAX', 'MAX'], king: true, seed: 9 });
  startAll(m, { 0: [2, 4, 6, 8, 9] });
  const g = m.g;
  g.beginTurn();
  const ks = [0, 1].map(function (o) { return g.center.find(function (x) { return x.ownerId === o && x.card.value === 'K'; }); });
  g.flipCenter(ks[0].index);
  g.flipCenter(ks[1].index);
  g.resolveMemory();
  const v = g.players[1].hand[0].value;
  const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(function (n) { return n !== v; }).slice(0, 2);
  g.selectTarget(1, 0);
  wrong.forEach(function (n) { g.selectNumber(n); });
  const r = g.confirmAttack();
  eq([r.hit, r.guardUsed], [false, true]);
  const cpu = m.cpus[2];
  cpu.observe(S4.CPU.makeContext(g, 2));
  eq(cpu.memory.failedGuesses(1).map(function (f) { return f.value; }).sort(), wrong.slice().sort(), '2つとも外れとして記憶');
});

test('Secret5：分かっている列（自分の列）には K が1枚ある、として2枚目を探す', function () {
  const m = makeGame({ types: ['cpu', 'cpu'], levels: ['MAX', 'MAX'], king: true, seed: 3 });
  startAll(m);
  const g = m.g;
  g.beginTurn();
  const kEnemy = g.center.find(function (x) { return x.ownerId === 1 && x.card.value === 'K'; });
  g.flipCenter(kEnemy.index, 0);
  const ctx2 = S4.CPU.makeContext(g, 0);
  const own = g.center.filter(function (x) { return x.ownerId === 0; });
  const p = STR.slotValueProb(m.cpus[0], ctx2, own[0].index, 'K', {});
  ok(Math.abs(p - 1 / own.length) < 1e-9, '自分の列の K の確率 ' + p);
});

/** 連続攻撃の判断の場面を集める（CPU同士。fn(cpu, ctx, best, cont, g)） */
function eachComboChoice(n, rule, levels, games, fn) {
  for (let k = 0; k < games; k++) {
    const m = makeGame({ players: n, rule: rule, levels: levels, seed: 500 + k, first: k % n });
    const drv = startAll(m);
    const g = m.g;
    let steps = 0;
    while (g.phase !== P.GAME_OVER && steps++ < 20000) {
      if (g.phase === P.COMBO_CHOICE) {
        const cur = g.currentPlayer.id;
        const ctx = S4.CPU.makeContext(g, cur);
        const opts = STR.attackOptions(m.cpus[cur], ctx).options;
        const best = opts.reduce(function (a, o) { return Math.max(a, o.probability); }, 0);
        const plan = drv.plan();
        fn(m.cpus[cur], ctx, best, plan.cont, g);
      }
      drv.stepHeadless();
    }
  }
}

test('Lv.MAX（Secret5）：成功の見込みが50％以上なら連続攻撃、50％未満ならターン終了（2人・3人・タッグ戦）', function () {
  eq(S4.cpuProfile('MAX').secret5ComboThreshold, 0.5);
  ['1', '2', '3', '4', '5'].forEach(function (lv) { eq(S4.cpuProfile(lv).secret5ComboThreshold == null, true, 'Lv.' + lv + ' は従来どおり'); });
  const seen = { cont: 0, stop: 0, mid: 0, half: 0 };
  [2, 3, 4].forEach(function (n) {
    eachComboChoice(n, 'secret5', new Array(n).fill('MAX'), 25, function (cpu, ctx, best, cont) {
      eq(cont, best >= 0.5 - 1e-9, n + '人 best=' + best);
      if (cont) seen.cont++; else seen.stop++;
      if (best >= 0.5 && best < 0.7) seen.mid++;
      if (Math.abs(best - 0.5) < 1e-9) seen.half++;
    });
  });
  ok(seen.cont > 0 && seen.stop > 0 && seen.mid > 0, JSON.stringify(seen));
  if (seen.half) ok(true, 'ちょうど50％で連続攻撃 ' + seen.half);
});

test('Lv.MAX（基本ルール）の連続攻撃は従来どおり（50％～70％未満の場面で必ず続けるわけではない）', function () {
  let midStop = 0;
  eachComboChoice(2, 'basic', ['MAX', 'MAX'], 30, function (cpu, ctx, best, cont) {
    if (best >= 0.5 && best < 0.65 && !cont) midStop++;
  });
  ok(midStop > 0, '50％台でやめる場面がある ' + midStop);
});

test('Secret5：CPU同士の対戦が全レベル・全人数で決着する（結果までスキップと同じ進め方）', function () {
  [2, 3, 4].forEach(function (n) {
    S4.CPU_LEVELS.forEach(function (lv, li) {
      for (let k = 0; k < 6; k++) {
        const m = makeGame({ players: n, levels: new Array(n).fill(lv), king: true, seed: 100 + li * 10 + k, first: k % n });
        const drv = startAll(m);
        const res = drv.runToEnd({});
        ok(res.finished, n + lv + ' finished');
        ok(m.g.result.players.every(function (p) { return p.stats.maxCombo <= m.g.rule.maxCombo; }), 'max combo');
      }
    });
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
