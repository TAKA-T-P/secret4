/* SECRET 4 - データ引き継ぎ（Ver.2.3.0）のテストの共通部品（Node.js）。このファイル単体ではテストを実行しない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** 偽の localStorage。failOn：書き込みを失敗させる条件／crashAt：n回目の書き込みの直前でページが閉じたことにする */
function fakeStorage(data) {
  return {
    data: Object.assign({}, data),
    writes: 0,
    failOn: null,
    crashAt: 0,
    dead: false,
    _write(k, fn) {
      if (this.dead) throw new Error('page closed');
      this.writes++;
      if (this.crashAt && this.writes === this.crashAt) { this.dead = true; throw new Error('page closed'); }
      if (this.failOn && this.failOn(k, this.writes)) throw new Error('QuotaExceededError');
      fn();
    },
    getItem(k) { if (this.dead) throw new Error('page closed'); return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { this._write(k, () => { this.data[k] = String(v); }); },
    removeItem(k) { this._write(k, () => { delete this.data[k]; }); }
  };
}

const FILES = ['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-characters.js', 'special-results.js', 'mission-config.js', 'mission.js',
  'story-data.js', 'mission-storage.js', 'tutorial-storage.js', 'records.js', 'achievement-config.js', 'achievements.js', 'records-storage.js',
  'transfer-codec.js', 'transfer-validator.js', 'transfer-storage.js', 'transfer.js'];

/** 1台の端末（保存領域とページ）。compress:false で、圧縮APIのないブラウザにする */
function device(data, opts) {
  const o = opts || {};
  const ls = o.ls || fakeStorage(data);
  const ctx = { console, Math, Date, localStorage: ls, TextEncoder, TextDecoder, atob, btoa, Uint8Array, Promise, navigator: o.navigator || {} };
  if (o.compress !== false) Object.assign(ctx, { CompressionStream, Blob, Response });
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  FILES.forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f }));
  return { ls, S4: ctx.S4 };
}

const K = { records: 'secret4.records.v1', mission: 'secret4.mission.v2', tutorial: 'secret4.tutorial.v1', settings: 'secret4.settings.v1', legacy: 'secret4.mission.v1',
  backup: 'secret4.transfer-backup.v1', pending: 'secret4.transfer-pending.v1' };
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ---------------- 見本の記録（実際の集計・保存の処理で作る） ---------------- */

const { S4 } = device();

/** 擬似乱数（毎回同じ見本にする） */
function rng(seed) {
  let a = seed;
  return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
}

/**
 * @param {object} o { wins, stages:[ID], allStars, ids:[獲得済み実績], unseen, completeSeen, log, ending, tag（旧EX） }
 */
function sample(o) {
  const r = rng(7);
  const pick = (n) => Math.floor(r() * n);
  const ls = fakeStorage();
  const recs = S4.RecordsStorage.createStore(() => ls);
  const none = S4.Achievements.emptyContext();
  for (let i = 0; i < (o.wins || 0); i++) {
    const format = ['duel', 'duel', 'triple', 'tag'][i % 4];
    const cpu = S4.Records.CPU_LEVELS[pick(6)];
    const zero = (ks) => ks.reduce((a, k) => { a[k] = 0; return a; }, {});
    const d = { won: true, format, duelCpu: format === 'duel' ? cpu : null, hits: 4 + pick(4), maxCombo: 1 + pick(format === 'duel' ? 4 : (o.combo || 5)), pairs: 1 + pick(3), guardBlocks: pick(2), knockouts: 1,
      specials: zero(S4.Records.SPECIAL_KEYS), challenges: zero(S4.Records.CHALLENGE_KEYS) };
    if (format === 'tag') d.specials.teamComeback = pick(2);
    else d.specials[pick(2) ? 'perfectWin' : 'miracleWin'] = 1;
    if (d.duelCpu === 'MAX') { d.specials.giantKilling = 1; d.challenges.perfectVsMaxWins = d.specials.perfectWin; }
    recs.commitBattle(d, none);
  }
  const rs = clone(recs.load());
  if (o.ids) rs.achievements.unlockedIds = o.ids.slice();
  rs.achievements.unseenIds = (o.unseen || []).slice();
  rs.achievements.completeSeen = !!o.completeSeen;
  if (o.ending && o.completeSeen) rs.achievements.endingSeen = true;
  let t = 1780000000000;
  let n = 0;
  const ms = S4.MissionStorage.createStore(() => ls, () => (t += 1 + pick(9e7)));
  ms.load();
  if ((o.stages || []).length) ms.markPrologueSeen();
  (o.stages || []).forEach((id) => {
    const tries = 1 + pick(o.tries || 3);
    for (let i = 0; i < tries; i++) {
      const won = i === tries - 1;
      const attempt = 'a' + t.toString(36) + '-' + (++n).toString(36) + '-' + Math.floor(r() * 1e9).toString(36);
      ms.recordStart(attempt, id);
      const all = won && (o.allStars || pick(2) === 1);
      const attacks = 4 + pick(6);
      ms.recordEnd(attempt, id, { won, turns: 4 + pick(6), remainingCards: won ? 1 + pick(4) : 0, missions: { win: won, defense: all, special: all }, stats: { attacks, hits: 4, maxCombo: 1 + pick(4) } });
    }
    const sid = id === 'EX' ? 'exclear' : 'stage' + String(id).padStart(2, '0');
    if (pick(4)) ms.markStoryRead(sid); else ms.markStorySkipped(sid);
  });
  ms.markCelebrations(S4.Mission.celebrationsMet(ms.progress()));
  if (o.ending) ms.markEndingSeen();
  const mission = clone(ms.state);
  if (o.tag) mission.stages.EX.legacyTagBest = { minTurnsOnWin: 8, maxRemainingOnWin: 7, bestAccuracyOnWin: { hits: 9, attacks: 12 }, maxCombo: 5 };
  return { records: rs, mission, tutorial: { schemaVersion: 1, introSeen: true, completed: o.tutorial !== false } };
}
const ALL_IDS = S4.ACHIEVEMENTS.map((d) => d.id);
const STAGES = [...Array(18).keys()].map((i) => i + 1);
const SAMPLES = {
  初期状態: () => ({ records: clone(S4.RecordsStorage.emptyState()), mission: clone(S4.MissionStorage.emptyState()), tutorial: { schemaVersion: 1, introSeen: true, completed: false } }),
  序盤: () => sample({ wins: 5, stages: STAGES.slice(0, 2), ids: ALL_IDS.filter((x, i) => i % 8 === 0), unseen: ['A01'] }),
  中盤: () => sample({ wins: 40, stages: STAGES.slice(0, 9), ids: ALL_IDS.filter((x, i) => i % 2 === 0), unseen: ['A01', 'A03'] }),
  完全攻略: () => sample({ wins: 400, combo: 8, stages: STAGES.concat('EX'), allStars: true, ids: ALL_IDS, completeSeen: true, ending: true, tag: true }),
  /** 正しい記録として成り立つ範囲で、数値・件数・ID の長さをできるだけ大きくする */
  上限付近: () => {
    const s = sample({ wins: 400, combo: 8, stages: STAGES.concat('EX'), allStars: true, ids: ALL_IDS, unseen: ALL_IDS, ending: true, tag: true });
    const M = Number.MAX_SAFE_INTEGER;
    const big = (x) => Math.floor(M / x);
    const r = s.records.records;
    r.winsByFormat = { duel: big(3), triple: big(3), tag: big(3) };
    r.wins = big(3) * 3;
    Object.keys(r.duelWinsByCpu).forEach((k) => { r.duelWinsByCpu[k] = big(18); });
    r.duelWinsByCpu.MAX += big(3) - big(18) * 6;
    Object.assign(r, { totalHits: M, maxCombo: 8, totalPairs: M - 1, totalGuardBlocks: M - 2, totalKnockouts: M - 3 });
    Object.keys(r.specials).forEach((k, i) => { r.specials[k] = big(3) - i; });
    Object.keys(r.challenges).forEach((k, i) => { r.challenges[k] = big(19) - i; });
    const rand = rng(3);
    Object.keys(s.mission.stages).forEach((id) => {
      const x = s.mission.stages[id];
      x.wins = 1 + Math.floor(rand() * big(4));
      x.losses = Math.floor(rand() * big(4));
      x.completedBattles = x.wins + x.losses;
      x.attempts = x.completedBattles + Math.floor(rand() * big(4));
      x.bestRecords.bestAccuracyOnWin = { hits: Math.floor(rand() * big(4)), attacks: big(4) + Math.floor(rand() * big(4)) };
      x.bestRecords.minTurnsOnWin = 1 + Math.floor(rand() * big(4));
      x.bestRecords.maxCombo = 8;
    });
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    s.mission.attemptLog = [...Array(40)].map((_, i) => ({ id: [...Array(64)].map(() => abc[Math.floor(rand() * 64)]).join(''), stageId: String(i % 18 + 1), status: 'done' }));
    return s;
  }
};

const raws = (s) => ({ [K.records]: JSON.stringify(s.records), [K.mission]: JSON.stringify(s.mission), [K.tutorial]: JSON.stringify(s.tutorial) });
const read = (ls) => ({ records: JSON.parse(ls.data[K.records]), mission: JSON.parse(ls.data[K.mission]), tutorial: JSON.parse(ls.data[K.tutorial]) });
/** 3つの記録に改変を加えた引き継ぎ用オブジェクト */
function payload(data, edit) {
  const p = { app: 'SECRET4', formatVersion: 1, appVersion: S4.APP.version, exportedAt: '2026-12-15T00:00:00.000Z', data: clone(data) };
  if (edit) edit(p);
  return p;
}
/** 検証をせずにコードにする（チェックサムは正しい） */
const codeOf = (p) => S4.TransferCodec.build('N', new TextEncoder().encode(typeof p === 'string' ? p : JSON.stringify(p)));

/* ---------------- 実行 ---------------- */

const tests = [];
function test(name, fn) { tests.push([name, fn]); }
function eq(a, b, msg) {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || 'not equal') + ': ' + String(A).slice(0, 300) + ' !== ' + String(B).slice(0, 300));
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
/** 例外の code。例外が出なければ null */
function codeOfError(fn) {
  try { fn(); } catch (e) { return e.code || 'unexpected: ' + e.message; }
  return null;
}
async function rejectCode(p) {
  try { await p; } catch (e) { return e.code || 'unexpected: ' + e.message; }
  return null;
}
async function run(title) {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log('  ok   ' + name);
    } catch (e) {
      failed++;
      console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n       ') : e));
    }
  }
  console.log('\n' + title + '：' + (tests.length - failed) + ' 成功 / ' + failed + ' 失敗');
  process.exit(failed ? 1 : 0);
}

module.exports = { S4, K, fakeStorage, device, clone, sample, SAMPLES, ALL_IDS, STAGES, raws, read, payload, codeOf, test, eq, ok, codeOfError, rejectCode, run };
