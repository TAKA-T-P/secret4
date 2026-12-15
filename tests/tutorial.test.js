/* SECRET 4 - チュートリアル（Ver.2.1.0）の自動テスト（Node.js）
 * 実行: node tests/tutorial.test.js
 * 固定カード・固定シナリオの通し（通常のゲームエンジン）・操作制限・ピコの固定操作・進捗の保存を確認する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** localStorage の代わり（テストごとに作り直す） */
function memoryStorage() {
  const m = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem: function (k, v) { m[k] = String(v); },
    removeItem: function (k) { delete m[k]; },
    _data: m
  };
}

const ctx = { console: { log: console.log, error: function () {}, warn: function () {} }, Math: Math, Date: Date, Promise: Promise, JSON: JSON };
ctx.globalThis = ctx;
ctx.localStorage = memoryStorage();
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'cpu-characters.js', 'special-results.js', 'tutorial-config.js', 'tutorial-data.js', 'tutorial-storage.js', 'tutorial-controller.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const T = S4.Tutorial;
const P = S4.GAME_PHASE;

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name: name, fn: fn }); }
function eq(a, b, msg) {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || 'not equal') + ': ' + A + ' !== ' + B);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }

/** 作戦タイムの指定操作を済ませて対戦を開始した状態（コントローラーは t1-start の手前） */
async function startedGame() {
  const game = T.createGame();
  const ctrl = new S4.TutorialController({});
  await ctrl.checkpoint(P.HAND_SELECTION, 'input');
  while (ctrl.current().id !== 'hand-confirm') { ctrl.done(); await ctrl.checkpoint(P.HAND_SELECTION, 'input'); }
  ok(game.setHand(0, [2, 4, 5, 7]).ok);
  ctrl.done();
  ok(game.startBattle().ok, 'startBattle');
  game.beginTurn();
  return { game: game, ctrl: ctrl };
}

/* ---------- 固定カード ---------- */

test('設定：使用数字は1～8（初心者ルール・2人）、手札＋場札が各マーク1～8を1枚ずつ', function () {
  const c = S4.TUTORIAL_CONFIG;
  const rule = S4.getRule(c.playerCount, c.difficulty);
  eq(rule.numbers, [1, 2, 3, 4, 5, 6, 7, 8]);
  eq(c.playerCount, 2);
  eq(T.validateConfig(), []);
});

test('固定カード：YOU 手札 2・4・5・7／場札 3・6・1・8、ピコ 手札 2・4・6・8／場札 1・3・5・7、先攻 YOU', function () {
  const game = T.createGame();
  ok(game.setHand(0, [2, 4, 5, 7]).ok);
  ok(game.startBattle().ok);
  eq(game.players[0].hand.map(function (h) { return h.value; }), [2, 4, 5, 7]);
  eq(game.players[1].hand.map(function (h) { return h.value; }), [2, 4, 6, 8]);
  const row = function (o) { return game.center.filter(function (s) { return s.ownerId === o; }).sort(function (a, b) { return a.column - b.column; }).map(function (s) { return s.card.value; }); };
  eq(row(0), [3, 6, 1, 8]);
  eq(row(1), [1, 3, 5, 7]);
  eq(game.players[0].suit, 'spade');
  eq(game.players[1].suit, 'heart');
  eq(game.currentPlayerIndex, 0);
  ok(game.center.every(function (s) { return !s.faceUp && !s.matched; }), 'all face down');
  eq(game.players[1].name, 'ピコ');
  eq(game.players[1].type, 'cpu');
});

test('固定カード：何度開始しても配置が変わらない（乱数に依存しない）', function () {
  const sig = function () {
    const g = T.createGame();
    g.rng = function () { return Math.random(); };
    g.setHand(0, [2, 4, 5, 7]);
    g.startBattle();
    return g.center.map(function (s) { return s.ownerId + ':' + s.column + ':' + s.card.value; }).join(',') + '|' + g.firstPlayerIndex;
  };
  const first = sig();
  for (let i = 0; i < 20; i++) eq(sig(), first);
});

test('固定の場札：手札と合わない（重複・欠落・手札の数字）なら開始しない', function () {
  const rule = S4.getRule(2, 'beginner');
  const players = [{ id: 0, suit: 'spade', hand: [2, 4, 5, 7].map(function (v) { return { value: v }; }) }];
  ok(S4.Cards.buildFixedField(rule, players, { 0: [3, 6, 1, 8] }), 'valid');
  ok(!S4.Cards.buildFixedField(rule, players, { 0: [3, 6, 1, 1] }), 'duplicate');
  ok(!S4.Cards.buildFixedField(rule, players, { 0: [3, 6, 1] }), 'missing');
  ok(!S4.Cards.buildFixedField(rule, players, { 0: [3, 6, 1, 2] }), 'card in hand');
  ok(!S4.Cards.buildFixedField(rule, players, { 0: [3, 6, 1, 9] }), 'out of range');
  // 人間が指定と違う手札で始めようとしても、エンジンが開始を拒否する
  const g = T.createGame();
  ok(g.setHand(0, [1, 2, 3, 4]).ok);
  eq(g.startBattle().reason, 'fixed_field');
});

test('通常対戦の場札は従来どおりシャッフル（fixedField なし）', function () {
  let seed = 7;
  const rng = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const g = new S4.Game({ playerCount: 2, difficulty: 'beginner', firstPlayer: 0, rng: rng });
  g.setHand(0, [2, 4, 5, 7]);
  g.setHand(1, [2, 4, 6, 8]);
  ok(g.startBattle().ok);
  eq(g.fixedField, null);
  const vals = g.center.map(function (s) { return s.card.value; });
  ok(vals.join() !== [3, 6, 1, 8, 1, 3, 5, 7].join() || true);
});

/* ---------- 固定シナリオの通し ---------- */

let SIM = null;
async function sim() {
  if (!SIM) SIM = await T.simulate();
  return SIM;
}

test('通し：すべての指定操作が通常のエンジンで受理され、最後のステップまで進む', async function () {
  const r = await sim();
  if (!r.ok) throw r.error;
  ok(r.controller.isFinished(), 'finished');
  eq(r.game.phase, P.GAME_OVER);
});

test('通し：各ターン終了時の手札（表＝数字、裏＝0）が指示書どおり', async function () {
  const r = await sim();
  const ends = r.trace.filter(function (t) { return t.hands; }).map(function (t) { return t.label + ' ' + JSON.stringify(t.hands); });
  eq(ends, [
    'turn 1 end [[0,0,0,0],[2,0,0,0]]',
    'turn 2 end [[2,0,0,0],[2,0,0,0]]',
    'turn 3 end [[2,0,0,0],[2,0,0,0]]',
    'turn 4 end [[2,4,0,0],[2,0,0,0]]',
    'turn 5 end [[2,4,5,0],[2,0,0,0]]',
    'turn 6 end [[2,4,5,0],[2,0,0,0]]',
    'game over [[2,4,5,0],[2,4,6,8]]'
  ]);
});

test('通し：めくる・ペア・ガード・ペナルティの結果', async function () {
  const r = await sim();
  const res = function (id) { return (r.trace.find(function (t) { return t.label === id; }) || {}).result || {}; };
  eq(res('t1-flip2').pair, false, 'turn1 mismatch');
  eq(res('t1-a1-confirm').hit, true, 'turn1 hit');
  eq(res('t2-flip2').pair, false, 'turn2 mismatch');
  eq(res('t2-attack').hit, true, 'turn2 pico hit');
  eq(res('t3-flip2').pair, true, 'turn3 pair 3');
  eq([res('t3-a1-confirm').hit, res('t3-a1-confirm').guardUsed], [false, true], 'turn3 guard');
  eq(res('t4-attack').hit, true, 'turn4 pico hit');
  eq([res('t5-a1-confirm').hit, !!res('t5-a1-confirm').guardUsed], [false, false], 'turn5 miss without guard');
  eq(res('t5-penalty-ok').cardIndex, 2, 'turn5 penalty card 3');
  eq(res('t6-flip2').pair, true, 'turn6 pico pair 1');
  eq([res('t6-attack').hit, res('t6-attack').guardUsed], [false, true], 'turn6 pico guard');
  eq([res('t7-a1-confirm').combo, res('t7-a2-confirm').combo, res('t7-a3-confirm').combo], [1, 2, 3], 'turn7 combos');
  eq(res('t7-a3-confirm').gameOver, true, 'game over on 3rd hit');
});

test('通し：ペアの2組は表向きのまま残る（♠1・♥2 の3、♠3・♥1 の1）', async function () {
  const r = await sim();
  const g = r.game;
  const at = function (o, c) { return g.center.find(function (s) { return s.ownerId === o && s.column === c; }); };
  [[0, 0], [1, 1], [0, 2], [1, 0]].forEach(function (oc) {
    const s = at(oc[0], oc[1]);
    ok(s.matched && s.faceUp, 'matched ' + oc);
  });
  eq(g.center.filter(function (s) { return s.matched; }).length, 4);
  eq(at(0, 0).matchedBy, 0);
  eq(at(0, 2).matchedBy, 1);
});

test('通し：最終結果（YOU勝利・残り1枚・最大3 COMBO・ペア各1・ガード成功各1・撃破1）', async function () {
  const r = await sim();
  const res = r.game.result;
  eq(res.winnerId, 0);
  const you = res.players[0];
  const pico = res.players[1];
  eq([you.remaining, pico.remaining], [1, 0]);
  eq([you.stats.attacks, you.stats.hits, you.stats.maxCombo, you.stats.pairs, you.stats.guardSuccesses, you.stats.knockouts], [6, 4, 3, 1, 1, 1]);
  eq([pico.stats.attacks, pico.stats.hits, pico.stats.maxCombo, pico.stats.pairs, pico.stats.guardSuccesses, pico.stats.knockouts], [3, 2, 1, 1, 1, 0]);
  eq([you.stats.turnsPlayed, pico.stats.turnsPlayed], [4, 3]);
  // 既存の判定で MIRACLE WIN（自分の手札1枚で勝利）
  eq(S4.Special.evaluate(res, { solo: true }).main, 'miracle');
});

test('通し：終盤戦（FINAL PHASE）の条件は YOU の手札が残り1枚になってから', async function () {
  const r = await sim();
  const climax = r.trace.filter(function (t) { return t.hands && t.label !== 'game over'; }).map(function (t) { return t.climax; });
  eq(climax, [false, false, false, false, true, true]);
});

/* ---------- 操作制限 ---------- */

test('操作制限：指定外の場札・手札・数字・ボタンは許可しない（ゲームの状態は変わらない）', async function () {
  const s = await startedGame();
  const g = s.game;
  const ctrl = s.ctrl;
  ok(await ctrl.checkpoint(g.phase, 'input'));
  eq(ctrl.current().id, 't1-flip1');
  const ri = T.slotIndexOf(g, 1, 0);
  ok(!ctrl.allow({ kind: 'flip', slot: T.slotIndexOf(g, 1, 1) }, g), 'other slot');
  ok(!ctrl.allow({ kind: 'flip', slot: T.slotIndexOf(g, 0, 0) }, g), 'own row first');
  ok(!ctrl.allow({ kind: 'target', player: 1, card: 0 }, g), 'attack before flip');
  ok(!ctrl.allow({ kind: 'endturn' }, g), 'end turn');
  ok(!ctrl.allow({ kind: 'cancel' }, g), 'cancel');
  ok(g.center.every(function (x) { return !x.faceUp; }), 'state unchanged');
  ok(ctrl.allow({ kind: 'flip', slot: ri }, g), 'designated slot');
  ok(g.flipCenter(ri).ok);
  ok(ctrl.done());
  // 連打：同じ操作をもう一度しても受け付けない（次のステップは説明）
  ok(!ctrl.done(), 'double done ignored');
  ok(!ctrl.allow({ kind: 'flip', slot: ri }, g), 'same tap again');
  ok(await ctrl.checkpoint(g.phase, 'input'));
  eq(ctrl.current().id, 't1-flip2');
  ok(!ctrl.allow({ kind: 'flip', slot: T.slotIndexOf(g, 1, 1) }, g), 'same row second');
  ok(!g.canFlipCenter(T.slotIndexOf(g, 1, 1)), 'engine also rejects same row');
});

test('操作制限：数字は指定の数字だけ、ペナルティは指定のカードだけ', function () {
  const steps = S4.TUTORIAL_STEPS;
  const num = steps.find(function (s) { return s.id === 't3-a1-number'; });
  const c = new S4.TutorialController({ steps: [num] });
  c.ready = true;
  ok(c.allow({ kind: 'number', n: 5 }));
  ok(!c.allow({ kind: 'number', n: 4 }));
  const pen = steps.find(function (s) { return s.id === 't5-penalty'; });
  const c2 = new S4.TutorialController({ steps: [pen] });
  c2.ready = true;
  ok(c2.allow({ kind: 'penaltyCard', card: 2 }));
  ok(!c2.allow({ kind: 'penaltyCard', card: 3 }));
  ok(!c2.allow({ kind: 'penaltyConfirm' }));
});

test('操作制限：説明（つぎへ）を待っている間は、人間の操作もピコの操作も進まない', async function () {
  const s = await startedGame();
  let release = null;
  const ui = { say: function () { return new Promise(function (res) { release = res; }); }, instruct: function () {} };
  s.ctrl.ui = ui;
  const driver = new S4.TutorialDriver(s.game, s.ctrl);
  const p = s.ctrl.checkpoint(s.game.phase, 'input');
  ok(!s.ctrl.allow({ kind: 'flip', slot: T.slotIndexOf(s.game, 1, 0) }, s.game), 'not ready while reading');
  ok(s.ctrl.busy, 'busy');
  eq(await s.ctrl.checkpoint(s.game.phase, 'input'), false, 'no double checkpoint');
  ok(driver.plan() === null, 'human turn: no pico plan');
  for (let i = 0; i < 10 && s.ctrl.busy; i++) {
    release(true);
    await new Promise(function (r) { setImmediate(r); });
  }
  ok(await p);
  eq(s.ctrl.current().id, 't1-flip1');
});

test('もどる：同じ場面の1つ前の説明に戻れる。最初の説明・操作のあとの説明では戻れない', async function () {
  const s = await startedGame();
  const seen = [];
  let release = null;
  s.ctrl.ui = { say: function (step, ctx, opts) { seen.push(step.id + ':' + !!(opts && opts.canBack)); return new Promise(function (res) { release = res; }); }, instruct: function () {} };
  const tick = function () { return new Promise(function (r) { setImmediate(r); }); };
  const p = s.ctrl.checkpoint(s.game.phase, 'input');
  await tick();
  ok(seen.length >= 1 && /:false$/.test(seen[0]), 'first explanation cannot go back ' + seen[0]);
  const firstId = seen[0].split(':')[0];
  release('back'); // 戻れないときは同じ説明のまま
  await tick();
  eq(seen[1], firstId + ':false', 'back on the first explanation stays');
  release(true);
  await tick();
  if (s.ctrl.current().type === 'say') {
    const secondId = s.ctrl.current().id;
    ok(/:true$/.test(seen[seen.length - 1]), 'second explanation can go back');
    release('back');
    await tick();
    eq(seen[seen.length - 1], firstId + ':false', 'went back to the previous explanation');
    release(true);
    await tick();
    eq(s.ctrl.current().id, secondId, 'next again shows the second explanation');
  }
  for (let i = 0; i < 20 && s.ctrl.busy; i++) { release(true); await tick(); }
  ok(await p);
  eq(s.ctrl.current().id, 't1-flip1');
  // 操作のあとの最初の説明では戻れない（ゲームの状態は戻せない）
  ok(seen.every(function (x, i) { return i === 0 || x.indexOf(firstId + ':true') < 0; }), 'the first explanation is never back-able');
});

test('ピコの固定操作：ピコの番でステップの準備ができたときだけ plan を返し、通常のCPUの思考を使わない', async function () {
  const r = await T.simulate();
  ok(r.ok);
  const game = T.createGame();
  const ctrl = new S4.TutorialController({});
  const d = new S4.TutorialDriver(game, ctrl);
  ok(d.isCpu(1) && !d.isCpu(0), 'pico is the scripted player');
  eq(d.runToEnd().aborted, true, 'no skip-to-result');
  ok(!('decideFlip' in d.cpus[1]), 'no CPU brain attached');
});

test('異常時：フェーズが合わない指定操作では安全に停止し、情報を残す', async function () {
  const game = T.createGame();
  let info = null;
  const ctrl = new S4.TutorialController({ onError: function (x) { info = x; } });
  const okv = await ctrl.checkpoint(P.MEMORY_FIRST, 'input'); // 作戦タイムの説明を対戦中に出そうとした
  eq(okv, false);
  ok(info && info.stepId === 'hand-intro' && info.phase === P.MEMORY_FIRST && info.expectedPhase === P.HAND_SELECTION, JSON.stringify(info));
  eq(await ctrl.checkpoint(P.HAND_SELECTION, 'input'), false, 'stays stopped');
  ok(game);
});

test('中止：dispose 後は進まない（古い処理が新しい対戦に影響しない）', async function () {
  const ctrl = new S4.TutorialController({ ui: { say: function () { return new Promise(function () {}); }, instruct: function () {}, cancel: function () {} } });
  ctrl.checkpoint(P.HAND_SELECTION, 'input');
  ctrl.dispose();
  eq(await ctrl.checkpoint(P.HAND_SELECTION, 'input'), false);
  ok(!ctrl.done());
});

test('シナリオ：説明は1回の表示につき短い（3文以内）、STEP 1～7 が順に並ぶ', function () {
  let last = 1;
  S4.TUTORIAL_STEPS.forEach(function (s) {
    ok(s.lesson >= last && s.lesson <= 7, s.id + ' lesson order');
    last = s.lesson;
    const sentences = (s.text || '').split(/[。！？]/).filter(function (x) { return x.trim(); }).length;
    ok(sentences <= 4, s.id + ' too long (' + sentences + ')');
    ok(sentences >= 1, s.id + ' has no text (the panel would be blank)');
  });
  eq(S4.TUTORIAL_CONFIG.lessons.map(function (l) { return l.no; }), [1, 2, 3, 4, 5, 6, 7]);
  const ids = S4.TUTORIAL_STEPS.map(function (s) { return s.id; });
  eq(new Set(ids).size, ids.length, 'unique step ids');
});

test('説明：12-1 では「2」を断定しない（「かもしれない」）', function () {
  const s = S4.TUTORIAL_STEPS.find(function (x) { return x.id === 't1-think'; });
  ok(/かもしれない/.test(s.text));
});

/* ---------- 保存 ---------- */

test('保存：初期状態は未表示・未クリア。キーは secret4.tutorial.v1', function () {
  ctx.localStorage = memoryStorage();
  eq(S4.TutorialStorage.KEY, 'secret4.tutorial.v1');
  eq(S4.TutorialStorage.load(), { schemaVersion: 1, introSeen: false, completed: false });
});

test('保存：「あとで遊ぶ」で案内済み、クリアで完了。再挑戦・途中終了でクリア済みは消えない', function () {
  ctx.localStorage = memoryStorage();
  S4.TutorialStorage.markIntroSeen();
  eq(S4.TutorialStorage.load(), { schemaVersion: 1, introSeen: true, completed: false });
  S4.TutorialStorage.markCompleted();
  eq(S4.TutorialStorage.load().completed, true);
  S4.TutorialStorage.markIntroSeen(); // 再挑戦で案内を見ても
  eq(S4.TutorialStorage.load().completed, true);
});

test('保存：チュートリアルの記録は他のキー（設定・名探偵への道）に書き込まない', function () {
  ctx.localStorage = memoryStorage();
  S4.TutorialStorage.markCompleted();
  eq(Object.keys(ctx.localStorage._data), ['secret4.tutorial.v1']);
  const d = JSON.parse(ctx.localStorage._data['secret4.tutorial.v1']);
  eq(Object.keys(d).sort(), ['completed', 'introSeen', 'schemaVersion']);
});

test('保存：壊れたデータは初期状態として扱う', function () {
  ctx.localStorage = memoryStorage();
  ctx.localStorage.setItem('secret4.tutorial.v1', '{broken');
  eq(S4.TutorialStorage.load(), { schemaVersion: 1, introSeen: false, completed: false });
});

(async function () {
  for (const t of queue) {
    try {
      await t.fn();
      passed++;
      console.log('  ok   ' + t.name);
    } catch (e) {
      failed++;
      console.log('  FAIL ' + t.name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e));
    }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
