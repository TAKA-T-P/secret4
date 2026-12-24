/* SECRET 4 - BGM・効果音・終盤戦判定・設定保存の自動テスト（Node.js）
 * 実行: node tests/audio.test.js
 * AudioContext はテスト用の模擬オブジェクトを使う（実際の音は再生しない）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function makeStorage() {
  const m = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem: function (k, v) { m[k] = String(v); },
    removeItem: function (k) { delete m[k]; },
    _m: m
  };
}
const ctx = { console: console, Math: Math, Date: Date, Promise: Promise, setTimeout: setTimeout, localStorage: makeStorage() };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'audio-config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-memory.js', 'cpu-inference.js', 'cpu-strategy.js', 'cpu.js', 'cpu-controller.js',
  'cpu-characters.js', 'cpu-dialogue.js', 'special-results.js', 'storage.js', 'audio.js', 'bgm.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const P = S4.GAME_PHASE;

let passed = 0;
let failed = 0;
const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }
function eq(a, b, msg) {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || 'not equal') + ': ' + A + ' !== ' + B);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
const flush = function () { return new Promise(function (r) { setImmediate(r); }); };

let unhandled = 0;
process.on('unhandledRejection', function () { unhandled++; });

/* ---------- 模擬 AudioContext ---------- */
function mockParam(v) {
  return {
    value: v,
    setValueAtTime: function (x) { this.value = x; },
    linearRampToValueAtTime: function (x) { this.value = x; },
    exponentialRampToValueAtTime: function (x) { this.value = x; },
    setTargetAtTime: function (x) { this.value = x; },
    cancelScheduledValues: function () {}
  };
}
function MockCtx() {
  const c = this;
  this.state = 'running';
  this.currentTime = 0;
  this.destination = {};
  this.sources = [];
  this.createBufferSource = function () {
    const s = { buffer: null, loop: false, loopStart: 0, loopEnd: 0, connect: function () {}, start: function (t, off) { this.startedAt = t; this.offset = off || 0; }, stop: function (t) { this.stopAt = t; } };
    c.sources.push(s);
    return s;
  };
  this.createGain = function () { return { gain: mockParam(1), connect: function () {} }; };
}
/** 環境を初期化して模擬の AudioContext と読み込み関数を設定する */
function setup(opts) {
  opts = opts || {};
  const c = new MockCtx();
  const calls = [];
  const cfg = S4.AUDIO_CONFIG.bgm;
  Object.keys(cfg).forEach(function (k) { cfg[k].enabled = opts.disabled ? false : true; cfg[k].loopStart = null; cfg[k].loopEnd = null; });
  S4.BGM._setEnv({
    getContext: function () { return c; },
    loader: function (src) {
      calls.push(src);
      if (opts.fail && opts.fail.some(function (f) { return src.indexOf(f) >= 0; })) return Promise.reject(new Error('404 ' + src));
      return Promise.resolve({ duration: 60, src: src });
    },
    log: function () {}
  });
  S4.BGM.setEnabled(true);
  S4.BGM.setVolume(0.4);
  return { c: c, calls: calls };
}
function playingIds(c) {
  return c.sources.filter(function (s) { return s.stopAt == null || s.stopAt > c.currentTime; }).map(function (s) { return s.buffer.src.match(/bgm\/(\w+)\./)[1]; });
}

/* =================== BGM =================== */

test('BGM: 画面とBGMの対応表（タイトル系＝title／手札選択・交代＝setup／対戦＝battle／リザルト＝result）', function () {
  const m = S4.AUDIO_CONFIG.screenBgm;
  eq([m.title, m.setup, m.howto, m.settings], ['title', 'title', 'title', 'title']);
  eq([m.pass, m.hand], ['setup', 'setup']);
  eq(m.battle, 'battle');
  eq(m.result, 'result');
  eq(Object.keys(S4.AUDIO_CONFIG.bgm).sort(), ['battle', 'champion', 'climax', 'ending', 'ending2', 'result', 'setup', 'title', 'tournament']);
  // 勝ち抜きバトル（2.3.1）：キャラカードと作戦タイムは tournament。ほかのモードの作戦タイムは setup のまま
  eq(m.gauntlet, 'tournament');
  eq(S4.AUDIO_CONFIG.modeScreenBgm.gauntlet.hand, 'tournament');
  eq(Object.keys(S4.AUDIO_CONFIG.modeScreenBgm), ['gauntlet']);
  Object.keys(S4.AUDIO_CONFIG.bgm).forEach(function (k) {
    const t = S4.AUDIO_CONFIG.bgm[k];
    ok(t.src === 'assets/audio/bgm/' + k + '.mp3' && t.loop === !/^ending/.test(k) && 'loopStart' in t && 'loopEnd' in t && t.volumeMultiplier === 1, 'track config ' + k);
  });
});

test('BGM: 音源が未配置（enabled:false）なら読み込まず、エラーも出さない', async function () {
  const e = setup({ disabled: true });
  S4.BGM.play('title');
  S4.BGM.play('battle');
  await flush();
  eq(e.calls.length, 0, 'no load');
  eq(S4.BGM.getState().current, null);
  eq(S4.BGM.getState().status.title, 'disabled');
  eq(S4.BGM.unavailable().length, 9, 'developer can see unavailable tracks');
});

test('BGM: 同じBGMの画面間では最初から再生し直さない', async function () {
  const e = setup();
  S4.BGM.play('title');
  await flush();
  eq(e.c.sources.length, 1);
  e.c.currentTime = 5;
  S4.BGM.play('title'); // 設定画面へ
  S4.BGM.play('title'); // タイトルへ戻る
  await flush();
  eq(e.c.sources.length, 1, 'no new source');
  eq(e.c.sources[0].stopAt, undefined, 'not stopped');
  eq(e.calls.length, 1, 'loaded once');
});

test('BGM: 違う曲へはクロスフェード（次の曲の準備後に切り替え、前の曲はフェードアウト後に停止）', async function () {
  const e = setup();
  S4.BGM.play('title');
  await flush();
  S4.BGM.play('setup');
  eq(S4.BGM.getState().current, 'title', 'keeps current until next is ready');
  await flush();
  const st = S4.BGM.getState();
  eq(st.current, 'setup');
  eq(st.fading, 1, 'old track fading');
  const fade = S4.AUDIO_CONFIG.crossfadeMs / 1000;
  ok(Math.abs(e.c.sources[0].stopAt - (fade + 0.03)) < 1e-6, 'old stops after crossfade ' + e.c.sources[0].stopAt);
  e.c.currentTime = 2;
  eq(S4.BGM.getState().playing, 1, 'only one after fade');
  eq(playingIds(e.c), ['setup']);
});

test('BGM: 連続して切り替えても複数の曲が鳴り続けない', async function () {
  const e = setup();
  ['title', 'setup', 'battle', 'climax', 'result', 'title', 'setup', 'battle'].forEach(function (id) { S4.BGM.play(id); });
  await flush();
  await flush();
  ok(S4.BGM.getState().playing <= 2, 'at most current + fading');
  e.c.currentTime = 3;
  eq(playingIds(e.c), ['battle']);
  for (let i = 0; i < 6; i++) {
    S4.BGM.play(i % 2 ? 'climax' : 'battle');
    await flush();
    e.c.currentTime += 0.1;
  }
  e.c.currentTime += 2;
  eq(playingIds(e.c).length, 1, 'one track at a time');
});

test('BGM: ON/OFF（OFFで停止、ONで今の画面の曲を再生）', async function () {
  const e = setup();
  S4.BGM.play('battle');
  await flush();
  S4.BGM.setEnabled(false);
  eq(S4.BGM.getState().current, null);
  e.c.currentTime = 2;
  eq(playingIds(e.c).length, 0, 'silent');
  S4.BGM.play('result'); // OFF中に画面が変わっても鳴らない
  await flush();
  eq(playingIds(e.c).length, 0);
  S4.BGM.setEnabled(true);
  await flush();
  eq(S4.BGM.getState().current, 'result', 'plays current screen');
});

test('BGM: 音量変更は再生中の曲にすぐ反映（曲ごとの倍率も掛ける）', async function () {
  const e = setup();
  S4.BGM.play('battle');
  await flush();
  S4.BGM.setVolume(0.25);
  ok(Math.abs(S4.BGM.getState().gain - 0.25) < 1e-9, 'gain ' + S4.BGM.getState().gain);
  S4.AUDIO_CONFIG.bgm.battle.volumeMultiplier = 0.5;
  S4.BGM.setVolume(0.8);
  ok(Math.abs(S4.BGM.getState().gain - 0.4) < 1e-9, 'multiplier');
  S4.AUDIO_CONFIG.bgm.battle.volumeMultiplier = 1;
  S4.BGM.setVolume(7);
  eq(S4.BGM.getVolume(), 1, 'clamped');
  S4.BGM.setVolume('x');
  eq(S4.BGM.getVolume(), 1, 'invalid ignored');
});

test('BGM: 読み込みに失敗しても未処理のエラーを出さず、今の曲を続け、同じ曲の読み込みを繰り返さない', async function () {
  const before = unhandled;
  const e = setup({ fail: ['climax'] });
  S4.BGM.play('battle');
  await flush();
  S4.BGM.crossfadeTo('climax');
  await flush();
  await flush();
  eq(S4.BGM.getState().status.climax, 'failed');
  eq(S4.BGM.getState().current, 'battle', 'keeps current track');
  S4.BGM.play('battle');
  S4.BGM.crossfadeTo('climax');
  await flush();
  await flush();
  eq(e.calls.filter(function (s) { return s.indexOf('climax') >= 0; }).length, 1, 'no repeated load');
  eq(unhandled, before, 'no unhandled rejection');
});

test('BGM: ページを開いた直後（AudioContext 停止中）は再生せず、ユーザー操作の後に再生する', async function () {
  const e = setup();
  e.c.state = 'suspended';
  S4.BGM.play('title');
  await flush();
  eq(e.c.sources.length, 0, 'no autoplay');
  e.c.state = 'running';
  S4.BGM.onUnlocked();
  await flush();
  eq(S4.BGM.getState().current, 'title');
});

test('BGM: タブが非表示で一時停止し、表示で続きから再開（OFFなら再開しない）', async function () {
  const e = setup();
  S4.BGM.play('battle');
  await flush();
  e.c.currentTime = 12.5;
  S4.BGM.setHidden(true);
  eq(S4.BGM.getState().current, null);
  e.c.currentTime = 14;
  eq(playingIds(e.c).length, 0, 'paused while hidden');
  S4.BGM.setHidden(false);
  await flush();
  const s = e.c.sources[e.c.sources.length - 1];
  eq(S4.BGM.getState().current, 'battle');
  ok(Math.abs(s.offset - 12.5) < 1e-6, 'resumes from position ' + s.offset);
  // OFF のまま表示に戻っても再開しない
  S4.BGM.setHidden(true);
  S4.BGM.setEnabled(false);
  S4.BGM.setHidden(false);
  await flush();
  eq(S4.BGM.getState().current, null);
});

test('BGM: ループ範囲（loopStart / loopEnd）を指定できる', async function () {
  const e = setup();
  S4.AUDIO_CONFIG.bgm.battle.loopStart = 4;
  S4.AUDIO_CONFIG.bgm.battle.loopEnd = 40;
  S4.BGM.play('battle');
  await flush();
  const s = e.c.sources[0];
  eq([s.loop, s.loopStart, s.loopEnd], [true, 4, 40]);
  // 一時停止位置がループ範囲を超えたら範囲内に戻す
  e.c.currentTime = 50; // 再生位置50秒 → 4 + (50-4) % 36 = 14
  S4.BGM.pause();
  S4.BGM.resume();
  await flush();
  ok(Math.abs(e.c.sources[1].offset - 14) < 1e-6, 'wrapped offset ' + e.c.sources[1].offset);
  S4.AUDIO_CONFIG.bgm.battle.loopStart = null;
  S4.AUDIO_CONFIG.bgm.battle.loopEnd = null;
});

test('BGM: ending はループせず、演出の経過時間に合わせた位置から鳴る（読み込みの遅れ・途中でON・曲の終わりの後）', async function () {
  const e = setup();
  let sec = 0.5;
  S4.BGM.play('ending', { at: function () { return sec; } });
  await flush();
  eq([e.c.sources[0].loop, e.c.sources[0].offset], [false, 0.5]);
  // 途中でOFF → ON：OFFの間に進んだ分も合わせる
  S4.BGM.setEnabled(false);
  sec = 12;
  S4.BGM.setEnabled(true);
  await flush();
  eq(e.c.sources[1].offset, 12);
  // 曲が終わった後に一時停止・再開しても、最初から鳴り直さない
  sec = 99;
  e.c.currentTime += 200;
  S4.BGM.pause();
  S4.BGM.resume();
  await flush();
  eq(e.c.sources[2].offset, 60);
  // 別の曲に切り替えたら、位置の指定は残らない
  S4.BGM.play('result');
  await flush();
  eq(e.c.sources[3].offset, 0);
});

test('BGM: prepare は先に読み込むだけ。OFF・読み込み失敗でもエラーにならない', async function () {
  const e = setup({ fail: ['ending'] });
  await S4.BGM.prepare('ending');
  await S4.BGM.prepare('title');
  eq([e.calls.length, e.c.sources.length], [2, 0]);
  S4.BGM.setEnabled(false);
  await S4.BGM.prepare('battle');
  eq(e.calls.length, 2);
});

test('BGM: 再戦（リザルト → 手札選択）で setup に、対戦開始で battle に切り替わる。終盤戦の後でも同じ', async function () {
  const e = setup();
  S4.BGM.play('battle');
  await flush();
  S4.BGM.crossfadeTo('climax');
  await flush();
  S4.BGM.stop(700); // 勝利演出
  S4.BGM.play('result');
  await flush();
  S4.BGM.play(S4.AUDIO_CONFIG.screenBgm.hand); // もう一度対戦
  await flush();
  eq(S4.BGM.getState().current, 'setup');
  S4.BGM.play(S4.AUDIO_CONFIG.screenBgm.battle);
  await flush();
  e.c.currentTime = 10;
  eq(playingIds(e.c), ['battle']);
});

/* =================== 効果音 =================== */

test('効果音: 指示書の20種類（＋対戦開始）と Ver.2.0.0 の combo5～combo8 がすべて用意されている', function () {
  const need = ['tap', 'cardSelect', 'flip', 'pair', 'mismatch', 'guardGet', 'attack', 'hit', 'miss', 'guardBlock', 'combo2', 'combo3', 'combo4', 'combo5', 'combo6', 'combo7', 'combo8', 'penalty', 'eliminated', 'turn', 'climax', 'win', 'perfectWin', 'lose'];
  const ids = S4.Audio.ids();
  need.forEach(function (id) { ok(ids.indexOf(id) >= 0, 'missing ' + id); ok(S4.AUDIO_CONFIG.se[id], 'config ' + id); });
  // 旧名との互換
  S4.Audio.clearHistory();
  S4.Audio.setEnabled(true);
  S4.Audio.play('nomatch');
  S4.Audio.play('guard');
  eq(S4.Audio.history().map(function (x) { return x.id; }), ['mismatch', 'guardGet']);
});

test('効果音: 実績の獲得音（Ver.2.2.0）5種類が用意され、OFF・スキップ中は鳴らない。探偵ファイルの曲はタイトルと同じ', function () {
  const ids = ['achievementUnlock', 'achievementRare', 'achievementUltra', 'achievementLegend', 'achievementComplete'];
  ids.forEach(function (id) {
    ok(S4.Audio.ids().indexOf(id) >= 0, 'missing ' + id);
    ok(S4.AUDIO_CONFIG.se[id].volume <= 0.8, 'volume ' + id);
  });
  S4.Audio.clearHistory();
  S4.Audio.setEnabled(false);
  ids.forEach(function (id) { eq(S4.Audio.play(id), false); });
  S4.Audio.setEnabled(true);
  S4.Audio.setSuppressed(true);
  ids.forEach(function (id) { eq(S4.Audio.play(id), false); });
  S4.Audio.setSuppressed(false);
  ids.forEach(function (id) { eq(S4.Audio.play(id), true); });
  eq(S4.Audio.history().map(function (x) { return x.id; }), ids);
  eq(S4.AUDIO_CONFIG.screenBgm.detective, 'title');
});

test('効果音: OFFなら鳴らない・ONで鳴る', function () {
  S4.Audio.clearHistory();
  S4.Audio.setEnabled(false);
  eq(S4.Audio.play('hit'), false);
  eq(S4.Audio.history().length, 0);
  S4.Audio.setEnabled(true);
  eq(S4.Audio.play('hit'), true);
  eq(S4.Audio.history().length, 1);
});

test('効果音: 音量（0～1に補正）', function () {
  S4.Audio.setVolume(0.3);
  eq(S4.Audio.getVolume(), 0.3);
  S4.Audio.setVolume(3);
  eq(S4.Audio.getVolume(), 1);
  S4.Audio.setVolume(-1);
  eq(S4.Audio.getVolume(), 0);
  S4.Audio.setVolume(NaN);
  eq(S4.Audio.getVolume(), 0);
  S4.Audio.setVolume(0.7);
});

test('効果音: 同じイベントで短時間に重複再生しない（別の音は鳴る）', function () {
  S4.Audio.clearHistory();
  S4.Audio.play('pair');
  S4.Audio.play('pair');
  S4.Audio.play('pair');
  S4.Audio.play('guardGet');
  eq(S4.Audio.history().map(function (x) { return x.id; }), ['pair', 'guardGet']);
});

test('効果音: コンボ数で変化（1回目 hit／2～8連続 combo2～combo8、9以上は combo8）', function () {
  eq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(S4.Audio.comboSound), ['hit', 'combo2', 'combo3', 'combo4', 'combo5', 'combo6', 'combo7', 'combo8', 'combo8', 'combo8']); // Secret5 の 9・10 COMBO も combo8
});

test('効果音: combo5～combo8 は combo4 と同じ程度の長さ（対戦テンポを遅くしない）・音量は combo4 以下', function () {
  ['combo4', 'combo5', 'combo6', 'combo7', 'combo8'].forEach(function (id) {
    ok(S4.AUDIO_CONFIG.se[id].volume <= S4.AUDIO_CONFIG.se.combo4.volume, 'volume ' + id);
  });
  // 音の長さの比較（ソースコードの最後の音の開始＋長さ）：combo4 の 1.25 倍以内
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'audio.js'), 'utf8');
  function dur(id) {
    const m = new RegExp(id + ': function \\(b\\) \\{([\\s\\S]*?)\\n    \\}').exec(src);
    ok(m, 'source of ' + id);
    let end = 0;
    const re = /\)\(\d+, ([\d.]+), ([\d.]+)/g;
    let x;
    while ((x = re.exec(m[1]))) end = Math.max(end, Number(x[1]) + Number(x[2]));
    const nz = /noise\(([\d.]+), ([\d.]+)/g;
    while ((x = nz.exec(m[1]))) end = Math.max(end, Number(x[1]) + Number(x[2]));
    return end;
  }
  const base = dur('combo4');
  ['combo5', 'combo6', 'combo7', 'combo8'].forEach(function (id) {
    ok(dur(id) > 0 && dur(id) <= base * 1.25, id + ' length ' + dur(id) + ' vs combo4 ' + base);
  });
});

test('効果音: 勝敗（人間1人：勝ち win・PERFECT perfectWin・CPUの勝ち lose／人間2人以上：勝者のファンファーレ）', function () {
  const r = function (winnerType, perfect) {
    return { winnerId: 1, perfect: perfect, players: [{ id: 0, type: 'human' }, { id: 1, type: winnerType }] };
  };
  eq(S4.Audio.endSound(r('human', false), { solo: true }), 'win');
  eq(S4.Audio.endSound(r('human', true), { solo: true }), 'perfectWin');
  eq(S4.Audio.endSound(r('cpu', false), { solo: true }), 'lose');
  eq(S4.Audio.endSound(r('cpu', true), { solo: true }), 'lose');
  eq(S4.Audio.endSound(r('cpu', false), { solo: false }), 'win', 'no loser jingle with 2+ humans');
  eq(S4.Audio.endSound(r('human', true), { solo: false }), 'perfectWin');
});

test('効果音: タッグ戦は人間の生存ではなく、人間の所属チームの勝敗で選ぶ', function () {
  const r = function (winTeam, perfect, humanOut) {
    return {
      battleType: 'tag', winnerId: null, winnerTeamId: winTeam, teamPerfectWin: perfect,
      players: [
        { id: 0, type: 'human', teamId: 'black', eliminated: !!humanOut },
        { id: 1, type: 'cpu', teamId: 'red' }, { id: 2, type: 'cpu', teamId: 'black' }, { id: 3, type: 'cpu', teamId: 'red' }
      ]
    };
  };
  eq(S4.Audio.endSound(r('black', false, false), { solo: true }), 'win');
  eq(S4.Audio.endSound(r('black', false, true), { solo: true }), 'win', 'human eliminated but ally CPU won');
  eq(S4.Audio.endSound(r('black', true, false), { solo: true }), 'perfectWin');
  eq(S4.Audio.endSound(r('red', false, false), { solo: true }), 'lose');
  eq(S4.Audio.endSound(r('red', true, false), { solo: true }), 'lose');
  eq(S4.Audio.endSound(r('red', false, false), { solo: false }), 'win', 'no loser jingle with 2+ humans');
});

test('効果音: 結果スキップ中は鳴らさず、終了後にまとめて鳴らすこともしない', function () {
  S4.Audio.clearHistory();
  S4.Audio.setSuppressed(true);
  ['hit', 'miss', 'flip', 'pair', 'turn', 'eliminated'].forEach(function (id) { eq(S4.Audio.play(id), false); });
  S4.Audio.setSuppressed(false);
  eq(S4.Audio.history().length, 0, 'nothing queued');
  S4.Audio.play('win');
  eq(S4.Audio.history().map(function (x) { return x.id; }), ['win']);
});

/* =================== 終盤戦の判定 =================== */

function seeded(seed) { return S4.CPU.seededRng(seed); }
function cpuGame(n, seed, levels) {
  const lv = levels || new Array(n).fill('3');
  const g = new S4.Game({ playerCount: n, difficulty: 'basic', firstPlayer: 0, types: new Array(n).fill('cpu'), levels: lv, rng: seeded(seed) });
  const cpus = S4.CPU.setupCpus(g, lv, seed * 17);
  g.startBattle();
  return { g: g, d: new S4.CpuDriver(g, cpus) };
}
function reveal(p, k) { for (let i = 0; i < k; i++) p.hand[i].revealed = true; }

test('終盤戦: 2人対戦でどちらかの残りが1枚になったら発動', function () {
  const m = cpuGame(2, 1);
  ok(!S4.Special.isClimax(m.g));
  reveal(m.g.players[0], 2);
  ok(!S4.Special.isClimax(m.g), 'remaining 2');
  reveal(m.g.players[1], 3);
  ok(S4.Special.isClimax(m.g), 'remaining 1');
});

test('終盤戦: 3人対戦で生存者が3人なら発動しない／2人で残り1枚がいれば発動', function () {
  const m = cpuGame(3, 2);
  reveal(m.g.players[0], 3);
  reveal(m.g.players[1], 3);
  ok(!S4.Special.isClimax(m.g), '3 alive');
  m.g.players[2].eliminated = true;
  reveal(m.g.players[2], 4);
  ok(S4.Special.isClimax(m.g), '2 alive and one at 1');
  m.g.players[0].hand[3].revealed = false;
  m.g.players[0].hand[2].revealed = false;
  m.g.players[1].hand[2].revealed = false;
  ok(!S4.Special.isClimax(m.g), '2 alive but both have 2');
});

test('終盤戦: タッグ戦はどちらかのチームの裏向きの合計が2枚以下で発動（味方1人の脱落だけでは発動しない）', function () {
  eq(S4.CLIMAX_RULES.teamRemaining, 2, 'configurable initial value');
  const m = cpuGame(4, 2);
  ok(!S4.Special.isClimax(m.g), 'start');
  // BLACK（0・2）：2の脱落だけ → 残り4枚
  m.g.players[2].eliminated = true;
  reveal(m.g.players[2], 4);
  ok(!S4.Special.isClimax(m.g), 'one teammate out (team has 4 left)');
  reveal(m.g.players[0], 1);
  ok(!S4.Special.isClimax(m.g), 'team 3 left');
  reveal(m.g.players[0], 2);
  ok(S4.Special.isClimax(m.g), 'team 2 left');
  // 設定ファイルの値で変わる
  S4.CLIMAX_RULES.teamRemaining = 1;
  ok(!S4.Special.isClimax(m.g), 'threshold 1');
  S4.CLIMAX_RULES.teamRemaining = 2;
  // RED 側：各1枚ずつ公開（合計2枚以下 → 発動）
  const n = cpuGame(4, 3);
  reveal(n.g.players[1], 3);
  reveal(n.g.players[3], 3);
  ok(S4.Special.isClimax(n.g), 'red team 1+1 left');
});

test('終盤戦: 実際の対戦（2～4人・各60局）で、攻撃・ペナルティの公開・脱落の後に正しく判定され、決着時は発動しない', function () {
  let viaPenalty = 0;
  let viaAttack = 0;
  let viaElim = 0;
  [2, 3, 4].forEach(function (n) {
    for (let s = 1; s <= 60; s++) {
      const m = cpuGame(n, s * 13 + n, null);
      let fired = 0;
      let flag = false;
      let lastLog = 0;
      for (let k = 0; k < 4000 && m.g.phase !== P.GAME_OVER; k++) {
        if (!m.d.stepHeadless()) break;
        const log = m.g.publicLog;
        const fresh = log.slice(lastLog);
        lastLog = log.length;
        const reveals = fresh.some(function (e) { return (e.type === 'attack' && e.hit) || e.type === 'penalty' || e.type === 'eliminated'; });
        // Battle と同じ：公開・脱落の処理の後で、決着していなければ判定（1対戦に1回）
        if (reveals && !flag && m.g.phase !== P.GAME_OVER && S4.Special.isClimax(m.g)) {
          flag = true;
          fired++;
          const last = fresh[fresh.length - 1];
          if (fresh.some(function (e) { return e.type === 'eliminated'; })) viaElim++;
          else if (last.type === 'penalty' || fresh.some(function (e) { return e.type === 'penalty'; })) viaPenalty++;
          else viaAttack++;
        }
        // 定義どおり：個人戦は生存2人かつ残り1枚の人がいる／タッグ戦はどちらかのチームの裏向きの合計が2枚以下
        const alive = m.g.players.filter(function (p) { return !p.eliminated; });
        const expect = m.g.phase !== P.GAME_OVER && (n === 4
          ? S4.TEAMS.some(function (t) { return m.g.teamRemaining(t.id) <= S4.CLIMAX_RULES.teamRemaining; })
          : alive.length === 2 && alive.some(function (p) { return S4.Player.faceDownCount(p) === 1; }));
        if (S4.Special.isClimax(m.g) !== expect) throw new Error('definition mismatch');
      }
      eq(m.g.phase, P.GAME_OVER, 'finished');
      ok(fired <= 1, 'once per match');
      ok(!S4.Special.isClimax(m.g), 'never at game over');
    }
  });
  ok(viaAttack > 0 && viaPenalty > 0, 'triggered by attack and by penalty: ' + viaAttack + '/' + viaPenalty + '/' + viaElim);
});

test('終盤戦: 新しい対戦では初期状態（未発動）から始まる', function () {
  const a = cpuGame(2, 9);
  reveal(a.g.players[0], 3);
  ok(S4.Special.isClimax(a.g));
  const b = cpuGame(2, 9);
  ok(!S4.Special.isClimax(b.g), 'new match starts fresh');
});

/* =================== 設定の保存 =================== */

function freshStorage(obj) {
  ctx.localStorage = makeStorage();
  if (obj) ctx.localStorage.setItem(S4.Storage.KEY, JSON.stringify(obj));
}

test('設定: 既定値（BGM OFF 40%・効果音 ON 70%・標準演出・セリフON）', function () {
  freshStorage();
  const p = S4.Storage.load();
  eq([p.bgmEnabled, p.bgmVolume, p.seEnabled, p.seVolume, p.effectMode, p.cpuSpeechEnabled], [false, 0.4, true, 0.7, 'standard', true]);
});

test('設定: BGM・効果音・音量・演出モード・セリフを保存・復元できる', function () {
  freshStorage();
  S4.Storage.save({ bgmEnabled: false, bgmVolume: 0.15, seEnabled: false, seVolume: 0.35, effectMode: 'simple', cpuSpeechEnabled: false });
  const p = S4.Storage.load();
  eq([p.bgmEnabled, p.bgmVolume, p.seEnabled, p.seVolume, p.effectMode, p.cpuSpeechEnabled], [false, 0.15, false, 0.35, 'simple', false]);
  const raw = JSON.parse(ctx.localStorage.getItem(S4.Storage.KEY));
  ok(!('soundEnabled' in raw), 'old key not written');
});

test('設定: 旧バージョンの保存データ（soundEnabled）を引き継ぐ', function () {
  freshStorage({ soundEnabled: false, lastDifficulty: 'beginner', lastPlayerCount: 3, cpuSpeed: 'fast' });
  const p = S4.Storage.load();
  eq([p.seEnabled, p.bgmEnabled, p.bgmVolume, p.effectMode, p.lastDifficulty, p.lastPlayerCount, p.cpuSpeed], [false, false, 0.4, 'standard', 'beginner', 3, 'fast']);
  S4.Storage.save({ bgmVolume: 0.5 });
  const raw = JSON.parse(ctx.localStorage.getItem(S4.Storage.KEY));
  eq([raw.seEnabled, 'soundEnabled' in raw], [false, false], 'migrated to seEnabled');
});

test('設定: 不正な値は補正する（音量の範囲外・数値以外・未定義の演出モード・真偽値以外）', function () {
  freshStorage({ bgmVolume: 5, seVolume: 'loud', effectMode: 'ultra', cpuSpeechEnabled: 'yes', bgmEnabled: 1, seEnabled: null });
  const p = S4.Storage.load();
  eq([p.bgmVolume, p.seVolume, p.effectMode, p.cpuSpeechEnabled, p.bgmEnabled, p.seEnabled], [1, 0.7, 'standard', true, false, true]);
  freshStorage({ bgmVolume: -2 });
  eq(S4.Storage.load().bgmVolume, 0);
  freshStorage();
  S4.Storage.save({ seVolume: 9, effectMode: 'nope' });
  const raw = JSON.parse(ctx.localStorage.getItem(S4.Storage.KEY));
  eq([raw.seVolume, raw.effectMode], [1, 'standard']);
  freshStorage('not json');
  ctx.localStorage.setItem(S4.Storage.KEY, '{broken');
  eq(S4.Storage.load().seVolume, 0.7, 'broken JSON -> defaults');
});

test('設定: 対戦記録・手札・中央カード・CPUの記憶は保存しない（保存するキーは設定のみ）', function () {
  freshStorage();
  S4.Storage.save({ bgmVolume: 0.3 });
  const keys = Object.keys(JSON.parse(ctx.localStorage.getItem(S4.Storage.KEY))).sort().join();
  // 2.3.2 のキングルールの ON/OFF（lastKingRule・lastCpuKingRule）は 2.4.0 で廃止（保存しない）
  eq(keys, 'bgmEnabled,bgmVolume,cpuSpeechEnabled,cpuSpeed,effectMode,furiganaEnabled,lastCpuDifficulty,lastCpuFirstPlayer,lastCpuLevel,lastCpuLevels,lastCpuPlayerCount,' +
    'lastDifficulty,lastFirstPlayer,lastPlayerCount,lastVersusLevels,lastVersusTypes,seEnabled,seVolume');
});

test('設定: ルールは初心者／基本／Secret5 を CPU対戦・みんなで対戦で別々に保存。それ以外は既定（2.4.0）', function () {
  freshStorage();
  eq([S4.Storage.load().lastDifficulty, S4.Storage.load().lastCpuDifficulty], ['basic', 'basic'], '既定は基本ルール');
  S4.Storage.save({ lastCpuDifficulty: 'secret5' });
  eq([S4.Storage.load().lastDifficulty, S4.Storage.load().lastCpuDifficulty], ['basic', 'secret5']);
  S4.Storage.save({ lastDifficulty: 'secret5', lastCpuDifficulty: 'beginner' });
  eq([S4.Storage.load().lastDifficulty, S4.Storage.load().lastCpuDifficulty], ['secret5', 'beginner']);
  freshStorage({ lastDifficulty: 'Secret5', lastCpuDifficulty: 'king' });
  eq([S4.Storage.load().lastDifficulty, S4.Storage.load().lastCpuDifficulty], ['basic', 'basic'], '不正な値');
});

test('設定: 2.3.2 のキングルール ON は Secret5 に移行しない。古いキーは読まず、次の保存で消える（2.4.0）', function () {
  freshStorage({ lastKingRule: true, lastCpuKingRule: true, lastDifficulty: 'beginner', lastCpuDifficulty: 'basic', seVolume: 0.4 });
  const p = S4.Storage.load();
  eq([p.lastDifficulty, p.lastCpuDifficulty, p.seVolume], ['beginner', 'basic', 0.4], 'ルール・ほかの設定はそのまま');
  eq(['lastKingRule' in p, 'lastCpuKingRule' in p], [false, false]);
  S4.Storage.save({ bgmVolume: 0.5 });
  const raw = JSON.parse(ctx.localStorage.getItem(S4.Storage.KEY));
  eq(['lastKingRule' in raw, 'lastCpuKingRule' in raw, raw.lastDifficulty, raw.lastCpuDifficulty], [false, false, 'beginner', 'basic']);
});

(async function run() {
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log('  ok   ' + t.name);
    } catch (e) {
      failed++;
      console.log('  FAIL ' + t.name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e));
    }
  }
  await flush();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
