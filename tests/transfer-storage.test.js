/* SECRET 4 - 引き継ぎの保存・バックアップ・復旧（transfer-storage.js／transfer.js、Ver.2.3.0）の自動テスト（Node.js）
 * 実行: node tests/transfer-storage.test.js
 */
'use strict';
const C = require('./transfer-common.js');
const { K, SAMPLES, sample, STAGES, device, fakeStorage, raws, read, clone, payload, codeOf, test, eq, ok, rejectCode, codeOfError } = C;

const SETTINGS = '{"bgmVolume":0.2,"cpuSpeed":"fast"}';
const LEGACY = '{"schemaVersion":1,"stages":{"1":{"wins":9}}}';
/** 設定と旧ルールの記録がある端末 */
const phone = (s, opts) => device(Object.assign({ [K.settings]: SETTINGS, [K.legacy]: LEGACY }, s ? raws(s) : {}), opts);
const three = (ls) => [K.records, K.mission, K.tutorial].map((k) => (k in ls.data ? ls.data[k] : null));
const rest = (ls) => [ls.data[K.settings], ls.data[K.legacy]];
const untouched = (ls) => eq(rest(ls), [SETTINGS, LEGACY], '設定・旧ルールの記録');
const boot = (ls) => { ls.dead = false; ls.crashAt = 0; ls.failOn = null; return device(null, { ls }); };
const small = () => sample({ wins: 12, stages: STAGES.slice(0, 5), ids: ['A01', 'A02', 'B01', 'G01'], unseen: ['A02'] });

/* ---------------- 往復 ---------------- */

Object.keys(SAMPLES).forEach((name) => {
  test('端末A → コード → 端末B：' + name + ' がそのまま復元される（発行元は変わらない）', async function () {
    const src = SAMPLES[name]();
    const a = phone(src);
    const before = clone(a.ls.data);
    const r = await a.S4.Transfer.issue();
    eq(a.ls.data, before, '発行しても元の端末は変わらない');
    ok(r.code.indexOf('cpuSpeed') < 0 && JSON.stringify(a.S4.TransferCodec.decode(r.code)).indexOf('cpuSpeed') < 0, '設定を含まない');
    const b = phone();
    const p = b.S4.Transfer.check('\n ' + r.code.replace(/(.{64})/g, '$1\n'));
    eq(Object.keys(b.ls.data).sort(), [K.legacy, K.settings].sort(), '確認だけでは書き込まない');
    await b.S4.Transfer.apply(p);
    eq(read(b.ls), src);
    untouched(b.ls);
    ok(!(K.pending in b.ls.data) && K.backup in b.ls.data);
    const x = (d) => { const s = d.S4.Transfer.current().summary; return s; };
    eq(x(a), x(b), '概要');
    eq(b.S4.RecordsStore.state, src.records, 'メモリ上の記録も新しい');
    eq(b.S4.MissionStore.state, src.mission);
  });
});

test('復元した内容：★・ランク・旧EXの自己ベスト・エンディング・チュートリアル・NEW・完全制覇', async function () {
  const src = SAMPLES.完全攻略();
  src.records.achievements.unseenIds = ['H06'];
  const b = phone();
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(src))));
  const pr = b.S4.MissionStore.progress();
  eq([pr.starTotal, pr.exStars, pr.rank, pr.exCleared, pr.clues], [54, 3, 8, true, 4]);
  eq(b.S4.MissionStore.state.stages.EX.legacyTagBest, src.mission.stages.EX.legacyTagBest);
  ok(JSON.stringify(b.S4.MissionStore.state.stages.EX.bestRecords) !== JSON.stringify(src.mission.stages.EX.legacyTagBest));
  eq([b.S4.MissionStore.state.endingSeen, b.S4.TutorialStorage.load().completed, b.S4.TutorialStorage.load().introSeen], [true, true, true]);
  eq([b.S4.RecordsStore.state.achievements.unseenIds, b.S4.RecordsStore.state.achievements.completeSeen], [['H06'], true]);
  eq(b.S4.RecordsStore.state.records.maxCombo, 8);
  // 再判定しても、二重に獲得しない・NEW を増やさない
  eq(b.S4.RecordsStore.syncAchievements(b.S4.Achievements.context()).newIds, []);
  eq(b.S4.RecordsStore.state.achievements.unseenIds, ['H06']);
});

test('2.0.0・2.2.0 の保存データ：既存の移行をしてから発行できる', async function () {
  const src = SAMPLES.完全攻略();
  const old = clone(src);
  delete old.mission.missionRevision;
  delete old.mission.endingSeen;
  delete old.mission.updateNoticePending;
  delete old.mission.stages.EX.legacyTagBest;
  old.mission.stages.EX.bestRecords.maxRemainingOnWin = 7;
  const a = phone(old);
  delete a.ls.data[K.tutorial];
  const d = a.S4.TransferCodec.decode((await a.S4.Transfer.issue()).code).data;
  eq([d.mission.missionRevision, d.mission.endingSeen, d.mission.updateNoticePending], ['2.0.1', false, true]);
  eq(d.mission.stages.EX.legacyTagBest.maxRemainingOnWin, 7);
  eq(d.mission.stages.EX.bestRecords.maxRemainingOnWin, null);
  eq(a.S4.Mission.progress(d.mission).exStars, 3);
  eq(d.tutorial, { schemaVersion: 1, introSeen: false, completed: false });
});

test('再判定：攻略記録・チュートリアルから分かる実績だけを付け、勝利数は増やさない', async function () {
  const src = SAMPLES.完全攻略();
  src.records = SAMPLES.初期状態().records;
  const b = phone();
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(src))));
  const r = b.S4.RecordsStore.syncAchievements(b.S4.Achievements.context());
  eq(r.newIds.slice().sort().join(), 'G01,G02,G03,G04,G05,G06,G07,G08,G09,G10,H05,H06'); // 旧EXの記録があっても H02 は付かない
  eq(b.S4.RecordsStore.state.records, src.records.records);
});

/* ---------------- 置き換え（加算しない） ---------------- */

test('同じコードを何度使っても増えない・足し合わせない・復元後の対戦は正しく加算する', async function () {
  const b = phone(small());
  const src = SAMPLES.中盤();
  const code = codeOf(payload(src));
  for (let i = 0; i < 3; i++) {
    await b.S4.Transfer.apply(b.S4.Transfer.check(code));
    eq(read(b.ls), src, i + 1 + '回目');
  }
  const zero = (ks) => ks.reduce((a, k) => { a[k] = 0; return a; }, {});
  b.S4.RecordsStore.commitBattle({ won: true, format: 'duel', duelCpu: '1', hits: 4, maxCombo: 2, pairs: 1, guardBlocks: 0, knockouts: 1, specials: zero(b.S4.Records.SPECIAL_KEYS), challenges: zero(b.S4.Records.CHALLENGE_KEYS) }, b.S4.Achievements.emptyContext());
  const now = read(b.ls).records.records;
  eq([now.wins, now.totalHits], [src.records.records.wins + 1, src.records.records.totalHits + 4]);
  ok((await b.S4.Transfer.issue()).code !== code, '新しい記録でコードを作り直す');
  eq(b.S4.TransferCodec.decode((await b.S4.Transfer.issue()).code).data.records.records.wins, now.wins);
});

test('不正なコードでは何も変わらない', async function () {
  const b = phone(small());
  const before = clone(b.ls.data);
  const bad = payload(SAMPLES.中盤(), (p) => { p.data.records.records.wins = -1; });
  ['', 'あ', 'S4-9.x', codeOf(bad), codeOf(payload(SAMPLES.中盤())).slice(0, -1), codeOf('{"app":"SECRET4"}'), codeOf('[]')].forEach((c) => ok(codeOfError(() => b.S4.Transfer.check(c)), c.slice(0, 20)));
  eq(b.ls.data, before);
  eq(b.ls.writes, 0);
});

test('失われる記録の一覧：合計が増えていても、持っている実績・★が欠けていれば知らせる', function () {
  const cur = small();
  cur.mission.readStoryIds = cur.mission.readStoryIds.filter((x) => SAMPLES.完全攻略().mission.readStoryIds.indexOf(x) >= 0);
  const b = phone(cur);
  const text = (edit) => { const d = SAMPLES.完全攻略(); if (edit) edit(d); return b.S4.Transfer.check(codeOf(payload(d))).losses.join('／'); };
  eq(text(), '', 'すべて上回っていれば警告なし');
  ok(/実績のうち1種類/.test(text((d) => { d.records.achievements.unlockedIds = d.records.achievements.unlockedIds.filter((x) => x !== 'B01'); })));
  const star = Object.keys(cur.mission.stages).find((k) => cur.mission.stages[k].missions.special);
  eq(text((d) => { d.mission.stages[star].missions.special = false; }), '獲得した★のうち1個');
  eq(text((d) => { d.tutorial.completed = false; }), 'チュートリアルのクリア');
  const all = b.S4.Transfer.check(codeOf(payload(SAMPLES.初期状態()))).losses.join('／');
  ['勝利数：12勝 → 0勝', 'ライバル別', '攻撃成功', '最高コンボ', '実績のうち4種類', 'ステージのうち5つ', '★', 'ストーリー', 'プロローグ', 'チュートリアル'].forEach((t) => ok(all.indexOf(t) >= 0, t + ' : ' + all));
  eq(b.S4.Transfer.check(codeOf(payload(cur))).losses, [], '同じ記録なら警告なし');
});

/* ---------------- バックアップ・元に戻す ---------------- */

test('バックアップ：直前の1回分だけ。戻すと元の文字列のまま復元し、使い終わったバックアップは消える', async function () {
  const b = phone(small());
  const first = three(b.ls);
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
  const second = three(b.ls);
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.完全攻略()))));
  const p = b.S4.Transfer.checkBackup();
  eq(p.after.wins, 40);
  ok(p.losses.length > 0, '戻すと失われる記録を知らせる');
  await b.S4.Transfer.apply(p);
  eq(three(b.ls), second);
  ok(JSON.stringify(first) !== JSON.stringify(second));
  ok(!(K.backup in b.ls.data) && !(K.pending in b.ls.data));
  eq(codeOfError(() => b.S4.Transfer.checkBackup()), 'noBackup', '繰り返し使えない');
  untouched(b.ls);
});

test('もともとなかったキーは、戻すと「ない状態」になる', async function () {
  const b = phone();
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
  const bk = JSON.parse(b.ls.data[K.backup]);
  eq(bk.previousData.records, { exists: false, raw: null });
  await b.S4.Transfer.apply(b.S4.Transfer.checkBackup());
  eq(Object.keys(b.ls.data).sort(), [K.legacy, K.settings].sort());
});

test('バックアップ・処理中データを保存できなければ、記録を変えずに中止する', async function () {
  for (const key of [K.pending, K.backup]) {
    const b = phone(small());
    const before = clone(b.ls.data);
    const p = b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤())));
    b.ls.failOn = (k) => k === key;
    eq(await rejectCode(b.S4.Transfer.apply(p)), 'backup', key);
    b.ls.failOn = null;
    eq(b.ls.data, before, key);
  }
});

test('リセットした後は、古いバックアップから戻せない', async function () {
  const b = phone(small());
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
  b.S4.RecordsStore.reset(b.S4.Achievements.emptyContext());
  b.S4.TransferStore.dropBackup();
  eq(b.S4.TransferStore.backup(), null);
});

test('壊れたバックアップは使わない', function () {
  const b = phone(small());
  ['{', '[]', '{"schemaVersion":2}', '{"schemaVersion":1,"createdAt":"x"}', JSON.stringify({ schemaVersion: 1, createdAt: '2026-01-01T00:00:00.000Z', previousData: { records: { exists: true, raw: 5 }, mission: { exists: false }, tutorial: { exists: false } } })].forEach((x) => {
    b.ls.data[K.backup] = x;
    eq(b.S4.TransferStore.backup(), null, x);
  });
});

/* ---------------- 書き込みの失敗・中断 ---------------- */

test('1つ目・2つ目・3つ目の書き込み、完了の記録に失敗しても、元の記録と以前のバックアップに戻る', async function () {
  for (const step of [K.records, K.mission, K.tutorial, 'done']) {
    const b = phone(small());
    await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
    const before = clone(b.ls.data);
    const p = b.S4.Transfer.check(codeOf(payload(SAMPLES.完全攻略(), (x) => { x.data.tutorial.completed = false; })));
    let hit = 0;
    let pend = 0;
    b.ls.failOn = (k) => (step === 'done' ? k === K.pending && ++pend === 2 : k === step && !hit) && !!++hit;
    eq(await rejectCode(b.S4.Transfer.apply(p)), 'write', step);
    eq(hit, 1);
    eq(b.ls.data, before, step);
  }
});

test('容量不足：新しい記録が入りきらなければ元に戻す（場所を空けて書き直す）', async function () {
  const b = phone(small());
  const before = clone(b.ls.data);
  const size = () => Object.keys(b.ls.data).reduce((n, k) => n + b.ls.data[k].length, 0);
  const p = b.S4.Transfer.check(codeOf(payload(SAMPLES.上限付近())));
  const limit = size() * 3 + 3000;
  const set = b.ls.setItem;
  b.ls.setItem = function (k, v) {
    if (size() - (this.data[k] || '').length + v.length > limit) throw new Error('QuotaExceededError');
    set.call(this, k, v);
  };
  eq(await rejectCode(b.S4.Transfer.apply(p)), 'write');
  eq(b.ls.data, before);
});

test('元に戻すことにも失敗したら、成功・復旧済みとは扱わず、次の起動で復旧する', async function () {
  const b = phone(small());
  const before = clone(b.ls.data);
  const p = b.S4.Transfer.check(codeOf(payload(SAMPLES.完全攻略())));
  let on = false;
  b.ls.failOn = (k) => on || (k === K.mission && (on = true));
  eq(await rejectCode(b.S4.Transfer.apply(p)), 'rollback');
  ok(K.pending in b.ls.data && K.backup in b.ls.data, 'バックアップと処理中データが残る');
  eq(await b.S4.Transfer.recover(), 'failed', 'まだ書き込めない');
  const c = boot(b.ls);
  ok(c.S4.TransferStore.hasPending());
  eq(await c.S4.Transfer.recover(), 'restored');
  eq(b.ls.data, before);
});

test('途中でページが閉じても、次の起動で必ず「すべて元のまま」か「すべて新しい記録」になる（すべての書き込み位置）', async function () {
  for (const kind of ['import', 'undo']) {
    let finished = false;
    const seen = { old: 0, next: 0 };
    for (let at = 1; !finished; at++) {
      ok(at < 30, '終わらない');
      const b = phone(small());
      await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
      const before = clone(b.ls.data);
      const p = kind === 'undo' ? b.S4.Transfer.checkBackup() : b.S4.Transfer.check(codeOf(payload(SAMPLES.完全攻略())));
      b.ls.writes = 0;
      b.ls.crashAt = at;
      const err = await rejectCode(b.S4.Transfer.apply(p));
      finished = !b.ls.dead;
      if (finished) eq(err, null);
      const c = boot(b.ls);
      const r = await c.S4.Transfer.recover();
      const now = three(b.ls);
      ok(!(K.pending in b.ls.data), kind + at + ' 処理中データが残らない');
      if (JSON.stringify(now) === JSON.stringify(three({ data: before }))) {
        eq(b.ls.data, before, kind + at + ' バックアップも元のまま');
        ok(r === 'restored' || r === 'none', r);
        seen.old++;
      } else {
        eq(now, [p.next.records, p.next.mission, p.next.tutorial], kind + at + ' 記録が混ざっていない');
        eq(K.backup in b.ls.data, kind === 'import');
        seen.next++;
      }
      untouched(b.ls);
      eq(await c.S4.Transfer.recover(), 'none', '2回目は何もしない');
    }
    ok(seen.old >= 3 && seen.next >= 2, kind + JSON.stringify(seen));
  }
});

test('読めない処理中データ：記録に触れず、バックアップも残す', async function () {
  const b = phone(small());
  b.ls.data[K.pending] = '{こわれた';
  b.ls.data[K.backup] = 'x';
  const t = three(b.ls);
  eq(await b.S4.Transfer.recover(), 'none');
  eq([three(b.ls), b.ls.data[K.backup], K.pending in b.ls.data], [t, 'x', false]);
});

/* ---------------- 未保存の成果・複数のタブ ---------------- */

const delta = (S4) => {
  const zero = (ks) => ks.reduce((a, k) => { a[k] = 0; return a; }, {});
  return { won: false, format: 'duel', duelCpu: null, hits: 1, maxCombo: 1, pairs: 0, guardBlocks: 0, knockouts: 0, specials: zero(S4.Records.SPECIAL_KEYS), challenges: zero(S4.Records.CHALLENGE_KEYS) };
};

test('未保存の成果：発行の前に保存し直す。保存できなければ発行も復元もしない', async function () {
  const b = phone(small());
  const hits = small().records.records.totalHits;
  b.ls.failOn = (k) => k === K.records;
  eq(b.S4.RecordsStore.commitBattle(delta(b.S4), b.S4.Achievements.emptyContext()).saved, false);
  eq(await rejectCode(b.S4.Transfer.issue()), 'unsaved');
  eq(codeOfError(() => b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤())))), 'unsaved');
  b.ls.failOn = null;
  eq(b.S4.TransferCodec.decode((await b.S4.Transfer.issue()).code).data.records.records.totalHits, hits + 1, '未保存だった成果を含む');
  // 攻略記録
  b.ls.failOn = (k) => k === K.mission;
  b.S4.MissionStore.load();
  b.S4.MissionStore.recordStart('zz', 1);
  eq(await rejectCode(b.S4.Transfer.issue()), 'unsaved');
  b.ls.failOn = null;
  ok(await b.S4.Transfer.issue());
  ok(/"zz"/.test(b.ls.data[K.mission]));
});

test('上書き前の成果が、復元した記録に後から足されない', async function () {
  const b = phone(small());
  b.ls.failOn = (k) => k === K.records;
  b.S4.RecordsStore.commitBattle(delta(b.S4), b.S4.Achievements.emptyContext());
  b.ls.failOn = null;
  const src = SAMPLES.中盤();
  await b.S4.Transfer.apply(b.S4.Transfer.check(codeOf(payload(src))));
  b.S4.RecordsStore.markSeen([]);
  b.S4.RecordsStore.syncAchievements(b.S4.Achievements.emptyContext());
  eq(read(b.ls).records.records, src.records.records);
});

test('確認画面の間に記録が変わったら、上書きせずに比べ直す', async function () {
  const b = phone(small());
  const other = device(null, { ls: b.ls }); // 別のタブ
  const p = b.S4.Transfer.check(codeOf(payload(SAMPLES.中盤())));
  other.S4.RecordsStore.commitBattle(delta(other.S4), other.S4.Achievements.emptyContext());
  const now = clone(b.ls.data);
  eq(await rejectCode(b.S4.Transfer.apply(p)), 'changed');
  eq(b.ls.data, now);
  await b.S4.Transfer.apply(b.S4.Transfer.recheck(p));
  eq(read(b.ls), SAMPLES.中盤());
});

/** Web Locks API の簡単な代わり（複数のタブで共有する） */
function fakeLocks() {
  const held = [];
  return {
    query: async () => ({ held: held.slice(), pending: [] }),
    request: async (name, opts, fn) => {
      const shared = opts.mode === 'shared';
      if (held.some((x) => x.name === name && !(shared && x.mode === 'shared'))) return fn(null);
      const l = { name, mode: shared ? 'shared' : 'exclusive' };
      held.push(l);
      try { return await fn(l); } finally { held.splice(held.indexOf(l), 1); }
    }
  };
}

test('ほかのタブが開いていれば中止する（Web Locks）。同時に2回実行できない', async function () {
  const locks = fakeLocks();
  const a = phone(small(), { navigator: { locks } });
  a.S4.Transfer.holdTab();
  const before = clone(a.ls.data);
  const code = codeOf(payload(SAMPLES.中盤()));
  const b = device(null, { ls: a.ls, navigator: { locks } });
  b.S4.Transfer.holdTab();
  await Promise.resolve();
  eq(await rejectCode(a.S4.Transfer.apply(a.S4.Transfer.check(code))), 'conflict');
  eq(a.ls.data, before);
  const c = phone(small(), { navigator: { locks: fakeLocks() } });
  c.S4.Transfer.holdTab();
  const p = c.S4.Transfer.check(code);
  const both = await Promise.all([rejectCode(c.S4.Transfer.apply(p)), rejectCode(c.S4.Transfer.apply(p))]);
  eq(both, [null, 'busy']);
  eq(JSON.parse(c.ls.data[K.backup]).previousData.records.raw, JSON.stringify(small().records), '連打でバックアップが上書きされない');
});

test('ロックの機能があっても使えないブラウザでは、そのまま実行する', async function () {
  const locks = { request: () => Promise.reject(new Error('SecurityError')), query: () => Promise.reject(new Error('SecurityError')) };
  const a = phone(small(), { navigator: { locks } });
  a.S4.Transfer.holdTab();
  await a.S4.Transfer.apply(a.S4.Transfer.check(codeOf(payload(SAMPLES.中盤()))));
  eq(read(a.ls), SAMPLES.中盤());
});

test('保存領域が使えない・読めない端末では、発行も復元もせずに案内する', async function () {
  const b = device(null, { ls: null });
  const none = device({}, {});
  none.S4.TransferStore = none.S4.TransferStorage.createStore(() => null);
  eq(await rejectCode(none.S4.Transfer.issue()), 'unavailable');
  ok(b);
  const ls = fakeStorage(raws(small()));
  const c = device(null, { ls });
  ls.dead = true;
  eq(await rejectCode(c.S4.Transfer.issue()), 'unavailable');
});

C.run('引き継ぎの保存・復旧');
