/* SECRET 4 - 名探偵への道のストーリーの自動テスト（Node.js）
 * 実行: node tests/story.test.js
 * ストーリーデータ（全ステージ・背景・話者・アイテム）と解放条件、背景画像の配置を確認する。
 * 画面の操作（次へ・戻る・スキップ・再閲覧）はブラウザテスト tests/e2e-mission.js で確認する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console: console, Math: Math, Date: Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-characters.js', 'mission-config.js', 'mission.js', 'story-data.js', 'mission-storage.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
});
const S4 = ctx.S4;
const M = S4.Mission;
const D = S4.STORY_DATA;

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
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }

function stateWith(n, extra) {
  const st = S4.MissionStorage.emptyState();
  for (let i = 1; i <= n; i++) { const r = M.emptyRecord(); r.missions.win = true; st.stages[String(i)] = r; }
  (extra || []).forEach(function (id) { const r = M.emptyRecord(); r.missions.win = true; st.stages[String(id)] = r; });
  return st;
}
const allText = function (id) { return D[id].pages.map(function (p) { return p.text || ''; }).join('\n'); };

test('ストーリー：プロローグ・全18ステージ・エンディング・エピローグ・EXクリアが存在する（22話）', function () {
  eq(S4.STORY_ORDER.length, 22);
  S4.STORY_ORDER.forEach(function (id) {
    ok(D[id], id);
    ok(D[id].pages.length >= 2, id + ' pages');
    ok(D[id].title && D[id].label && D[id].background, id + ' meta');
  });
  for (let i = 1; i <= 18; i++) eq(M.stage(i).storyId, 'stage' + String(i).padStart(2, '0'));
  eq(M.exStage().storyId, 'exclear');
});

test('ストーリー：本文が指示書の文章を含む（代表的な文）', function () {
  ok(/ある朝、シークレット探偵協会に衝撃が走った。/.test(allText('prologue')));
  ok(/真実は、4つの秘密の中にある。/.test(allText('prologue')));
  ok(/誰かが出てくるのを見たんだ。/.test(allText('stage01')));
  ok(/見たものを、忘れるな。/.test(allText('stage03')));
  ok(/その探偵の名は、ファントム。/.test(allText('stage11')));
  ok(/よくここまでたどり着いた。残る謎は、あと一つだ。/.test(allText('stage15')));
  ok(/実は、秘宝は盗まれてなどいなかったのだ。/.test(allText('ending')));
  ok(/今日から君も、シークレットマスターだ。/.test(allText('ending')));
  ok(/君の物語は、まだ終わらない。/.test(allText('epilogue')));
  ok(/これからも、新たな謎に挑み続けるのだ。/.test(allText('exclear')));
});

test('背景：章と背景画像の対応（プロローグ・エピローグは協会の外観、第1～6章、エンディング・EXは秘密の部屋）', function () {
  eq(D.prologue.background, 'story_prologue.png');
  eq(D.epilogue.background, 'story_prologue.png');
  for (let i = 1; i <= 18; i++) {
    const id = 'stage' + String(i).padStart(2, '0');
    eq(D[id].background, 'story_chapter' + Math.ceil(i / 3) + '.png', id);
  }
  eq(D.ending.background, 'story_chapter6.png');
  eq(D.exclear.background, 'story_chapter6.png');
});

test('背景：STAGE 15 は途中で秘密の部屋（第6章の背景）に切り替わる', function () {
  const p = D.stage15.pages;
  const idx = p.findIndex(function (x) { return x.bg; });
  ok(idx > 0);
  eq(p[idx].bg, 'story_chapter6.png');
  ok(/扉を開けると/.test(p[idx].text));
});

test('背景：使用する7枚の画像が assets/images/story/ に配置されている', function () {
  const files = new Set();
  S4.STORY_ORDER.forEach(function (id) {
    files.add(D[id].background);
    D[id].pages.forEach(function (p) { if (p.bg) files.add(p.bg); });
  });
  eq(Array.from(files).sort(), ['story_chapter1.png', 'story_chapter2.png', 'story_chapter3.png', 'story_chapter4.png', 'story_chapter5.png', 'story_chapter6.png', 'story_prologue.png']);
  files.forEach(function (f) { ok(fs.existsSync(path.join(__dirname, '..', S4.STORY_IMAGE_DIR, f)), f); });
});

test('話者：すべての話者IDが既存のCPUキャラクターに対応し、章の担当キャラクター（タッグ戦は味方CPUも）と一致', function () {
  const byChapter = { 1: 'pico', 2: 'mimi', 3: 'fox', 4: 'wolf', 5: 'owl', 6: 'phantom' };
  S4.STORY_ORDER.forEach(function (id) {
    // タッグ戦のステージ（9・15・18）では味方CPUのキャラクターも話す（指示書 §41）
    const st = D[id].stageId ? S4.Mission.stage(D[id].stageId) : null;
    const ally = st && S4.Mission.allySeat(st) ? S4.cpuCharacter(S4.Mission.allySeat(st).level).id : null;
    D[id].pages.forEach(function (p) {
      if (!p.speaker) return;
      ok(S4.storySpeaker(p.speaker), id + ' speaker ' + p.speaker);
      if (D[id].chapter && p.speaker !== 'phantom' && p.speaker !== ally) eq(p.speaker, byChapter[D[id].chapter], id);
    });
  });
  eq(S4.storySpeaker('fox').name, 'フォックス');
  eq(S4.storySpeaker('phantom').icon, '🐉');
  eq(S4.storySpeaker(null), null);
});

test('タッグ戦（§41）：STAGE 9/15/18 は味方CPUが登場し、EXの旧表現（Lv.MAX×3人の4人対戦）を使わない', function () {
  eq(D.stage09.pages.some(function (p) { return p.speaker === 'pico'; }), true, '9：ピコが味方');
  eq(D.stage15.pages.some(function (p) { return p.speaker === 'fox'; }), true, '15：フォックスが味方');
  eq(D.stage18.pages.some(function (p) { return p.speaker === 'owl'; }), true, '18：アウルが味方');
  const all = JSON.stringify(D);
  ok(all.indexOf('×3人') < 0 && all.indexOf('4人対戦') < 0, '旧表現なし');
  // Ver.2.0.1：EX はタッグ戦ではなく3人個人戦（Lv.MAX×2）
  ok(all.indexOf('最強の探偵とタッグを組み') < 0, 'EX のタッグ戦の表現なし');
  ok(all.indexOf('Lv.MAX ×2人との究極の3人対戦！') >= 0);
  ok(all.indexOf('2人の最強探偵を相手に、究極の推理戦を制することができるかな？') >= 0);
  eq(D.exclear.chapterLabel, 'EXTRA ENDING ― 究極の推理力');
  ok(D.exclear.pages.some(function (p) { return /君は自分自身の力で、最後の試練を乗り越えた/.test(p.text || ''); }));
  eq(S4.MISSION_ITEMS.find(function (i) { return i.id === 'extra_trophy'; }).text, '2人の最強探偵との推理戦を制した証。');
  // 紙切れの文章は変更しない
  ok(all.indexOf('手がかりを、論理でつなげ。') >= 0);
});

test('アイテム獲得の演出：STAGE 3/6/9/12/15・エンディング・EXクリアのストーリーの最後に対応するアイテム', function () {
  const want = { stage03: 'clue_spade', stage06: 'clue_heart', stage09: 'clue_club', stage12: 'clue_diamond', stage15: 'secret_key', ending: 'case_solved', exclear: 'extra_trophy' };
  S4.STORY_ORDER.forEach(function (id) {
    const items = D[id].pages.filter(function (p) { return p.kind === 'item'; }).map(function (p) { return p.item; });
    eq(items, want[id] ? [want[id]] : [], id);
  });
});

test('特別演出：エンディングにシークレットマスター認定と4つの秘宝、エピローグにEX解放', function () {
  ok(D.ending.pages.some(function (p) { return p.kind === 'treasures'; }));
  const cert = D.ending.pages.find(function (p) { return p.kind === 'special'; });
  eq([cert.title, cert.celebration], ['SECRET MASTER', 'rank-7']);
  const ex = D.epilogue.pages.find(function (p) { return p.kind === 'special'; });
  eq([ex.title, ex.celebration], ['EX STAGE UNLOCKED！', 'ex-unlock']);
  eq(S4.MISSION_TREASURES.map(function (t) { return t.name; }), ['蒼の秘宝', '紅の秘宝', '翠の秘宝', '金の秘宝']);
});

test('解放：プロローグは最初から、ステージ別は初回勝利、エンディング・エピローグは全18勝利、EXクリアはEX勝利', function () {
  const p0 = M.progress(S4.MissionStorage.emptyState());
  ok(M.storyUnlocked('prologue', p0));
  ok(!M.storyUnlocked('stage01', p0));
  const p5 = M.progress(stateWith(5));
  ok(M.storyUnlocked('stage05', p5) && !M.storyUnlocked('stage06', p5) && !M.storyUnlocked('ending', p5));
  const p18 = M.progress(stateWith(18));
  ok(M.storyUnlocked('ending', p18) && M.storyUnlocked('epilogue', p18) && !M.storyUnlocked('exclear', p18));
  ok(M.storyUnlocked('exclear', M.progress(stateWith(18, ['EX']))));
});

test('解放：敗北では新しいストーリーが解放されない（勝利フラグのみで判定）', function () {
  const st = stateWith(2);
  const before = M.progress(st);
  const lose = M.evaluate(M.stage(3), { winnerId: 1, players: [{ remaining: 0, stats: {} }, { remaining: 2, stats: {} }, { remaining: 0, stats: {} }] }, 0);
  st.stages['3'] = M.applyBattle(null, lose, 1).record;
  eq(M.diffProgress(before, M.progress(st), S4.STORY_ORDER).newStories, []);
});

test('解放：再挑戦の勝利では同じストーリーを「新しく解放」しない（自動表示しない）', function () {
  const st = stateWith(3);
  const before = M.progress(st);
  const win = M.evaluate(M.stage(3), { winnerId: 0, players: [{ remaining: 2, stats: { hits: 3 } }, { remaining: 0, stats: {} }, { remaining: 0, stats: {} }] }, 0);
  st.stages['3'] = M.applyBattle(st.stages['3'], win, 2).record;
  eq(M.diffProgress(before, M.progress(st), S4.STORY_ORDER).newStories, []);
});

test('ネタバレ防止：未解放のストーリー・未獲得の手がかりの文章は解放判定を通らない', function () {
  const p = M.progress(stateWith(2));
  S4.STORY_ORDER.forEach(function (id) {
    const open = M.storyUnlocked(id, p);
    eq(open, id === 'prologue' || id === 'stage01' || id === 'stage02', id);
  });
  ok(!p.items.clue_spade);
});

test('ストーリーの再閲覧・スキップは攻略記録（★・解放・アイテム・ランク）を変えない', function () {
  const st = stateWith(9);
  const before = JSON.stringify(M.progress(st));
  st.readStoryIds = S4.STORY_ORDER.slice();
  st.skippedStoryIds = ['stage09'];
  eq(JSON.stringify(M.progress(st)), before);
});

test('BGM：ストーリーの曲は既存のBGM ID（プロローグ・ステージは setup、エンディング・エピローグ・EXは result）', function () {
  eq(S4.STORY_BGM, { prologue: 'setup', stage: 'setup', ending: 'result', epilogue: 'result', exclear: 'result' });
  S4.STORY_ORDER.forEach(function (id) { ok(S4.STORY_BGM[D[id].bgm || 'stage'], id); });
});

test('文章：1ページの長さは数行程度（120文字以内・改行3行以内）', function () {
  S4.STORY_ORDER.forEach(function (id) {
    D[id].pages.forEach(function (p, i) {
      if (!p.text) return;
      ok(p.text.length <= 120, id + ' p' + i + ' length ' + p.text.length);
      ok(p.text.split('\n').length <= 3, id + ' p' + i + ' lines');
    });
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
