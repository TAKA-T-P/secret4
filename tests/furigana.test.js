/* SECRET 4 - ふりがな（Ver.2.3.1）と設定の保存のテスト
 * 実行: node tests/furigana.test.js
 *       node tests/furigana.test.js --list   ふりがなの付くすべての言葉を、読みと前後の文つきで一覧にする（読みの確認用）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const load = (f) => require(path.join(__dirname, '..', 'js', f));
['config.js', 'audio-config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'tutorial-config.js', 'tutorial-data.js', 'cpu-characters.js', 'special-results.js',
  'mission-config.js', 'mission.js', 'story-data.js', 'storage.js', 'records.js', 'achievement-config.js', 'achievements.js', 'furigana.js', 'sound-test.js', 'howto.js'].forEach(load);
const S4 = global.S4;
const F = S4.Furigana;

let pass = 0;
let fail = 0;
function test(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || 'failed'); }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), (msg || '') + ' 期待 ' + JSON.stringify(b) + ' / 実際 ' + JSON.stringify(a)); }
/** 「漢字(よみ)」の形にする */
const show = (t) => F.segments(t).map((s) => s.text + (s.reading ? '(' + s.reading + ')' : '')).join('');

/* 小学1～3年生で習う漢字（学年別漢字配当表） */
const G1 = '一右雨円王音下火花貝学気九休玉金空月犬見五口校左三山子四糸字耳七車手十出女小上森人水正生青夕石赤千川先早草足村大男竹中虫町天田土二日入年白八百文木本名目立力林六';
const G2 = '引羽雲園遠何科夏家歌画回会海絵外角楽活間丸岩顔汽記帰弓牛魚京強教近兄形計元言原戸古午後語工公広交光考行高黄合谷国黒今才細作算止市矢姉思紙寺自時室社弱首秋週春書少場色食心新親図数西声星晴切雪船線前組走多太体台地池知茶昼長鳥朝直通弟店点電刀冬当東答頭同道読内南肉馬売買麦半番父風分聞米歩母方北毎妹万明鳴毛門夜野友用曜来里理話';
const G3 = '悪安暗医委意育員院飲運泳駅央横屋温化荷界開階寒感漢館岸起期客究急級宮球去橋業曲局銀区苦具君係軽血決研県庫湖向幸港号根祭皿仕死使始指歯詩次事持式実写者主守取酒受州拾終習集住重宿所暑助昭消商章勝乗植申身神真深進世整昔全相送想息速族他打対待代第題炭短談着注柱丁帳調追定庭笛鉄転都度投豆島湯登等動童農波配倍箱畑発反坂板皮悲美鼻筆氷表秒病品負部服福物平返勉放味命面問役薬由油有遊予羊洋葉陽様落流旅両緑礼列練路和';
const EASY = new Set(G1 + G2 + G3 + '枚個々'); // 「枚」「個」は、どの文にも出るので付けない（furigana.js の基準）

/* ---------- ふりがなを付ける文章を集める ---------- */
const texts = [];
const add = (t) => { if (t) texts.push(String(t).replace(/<[^>]+>/g, '\u0000')); };
Object.values(S4.STORY_DATA).forEach((s) => { add(s.title); add(s.chapterLabel); s.pages.forEach((p) => { add(p.text); add(p.sub); (p.lines || []).forEach(add); }); });
S4.TUTORIAL_STEPS.forEach((s) => add(s.text));
S4.TUTORIAL_INTRO.forEach(add);
S4.TUTORIAL_CONFIG.learned.forEach(add);
add(S4.SECRET5_HELP.lead); S4.SECRET5_HELP.items.forEach(add); add(S4.SECRET5_HELP.note); // Secret5 の説明（2.4.0）
S4.DIFFICULTIES.forEach((d) => add(S4.DIFFICULTY_INFO[d].comment)); // ルールのひとこと説明
add('Secret5での対戦も、勝利数や推理の成功などが記録されます。ただし、最高コンボ数とコンボに関する実績は記録の対象になりません。'); // 探偵ファイル（2.4.0）
add('（Secret5は対象外）'); // 探偵ファイルのプレイ記録の最高コンボ（2.4.1）
add('Secret5での達成は対象外');
S4.MISSION_CHAPTERS.forEach((c) => add(c.title));
S4.MISSION_STAGES.forEach((s) => { add(s.name); add('「' + s.message + '」'); S4.Mission.missionList(s).forEach((m) => { add(m.kind); add(m.text); }); });
S4.MISSION_ITEMS.forEach((i) => { add(i.name); add('「' + i.text + '」'); });
S4.MISSION_TREASURES.forEach((t) => { add(t.name); add(t.power); add(t.text); });
Object.values(S4.CPU_CHARACTERS).forEach((c) => { add(c.title); add(c.profile); });
S4.ACHIEVEMENTS.forEach((a) => {
  add(a.name); add(a.description);
  const p = S4.Achievements.progress(a, S4.Records.empty(), { tutorial: false, chapterClears: [0, 0, 0, 0, 0, 0], normalStars: 0, exClear: false, allStars: 0 }, false);
  add(p.now); add(p.rest); add(p.hint);
});
Object.values(S4.DIFFICULTY_INFO).forEach((d) => add(d.comment));
Object.values(S4.BATTLE_TYPES).forEach((d) => add(d.label));
// 画面のコードに直接書いた文章：ruby: '…'・S4.R('…')・確認の文・引き継ぎの案内、あそびかたの本文
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/\r\n/g, '\n');
const literals = (s) => Array.from(s.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)).map((m) => m[1].replace(/\\n/g, '\n')).filter((t) => /[ぁ-ん一-龠]/.test(t));
// 名探偵の心得（2.3.2）：データの中のすべての文
const walk = (v) => { if (typeof v === 'string') add(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
walk(S4.DETECTIVE_TIPS);
walk(S4.DETECTIVE_TIPS_END);
add(S4.SoundTest.UNLOCK_MESSAGE); // 勝ち抜きバトルの初めての優勝で出す案内（2.3.1）
['ui.js', 'story-ui.js', 'mission-ui.js', 'detective-file-ui.js', 'transfer-ui.js', 'tutorial-ui.js', 'main.js', 'sound-test.js'].forEach((f) => {
  src(f).split('\n').forEach((l) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(l)) return;
    const m = l.search(/ruby: |S4\.R\(|confirmDialog\(|lines\('/);
    if (m >= 0) literals(l.slice(m).replace(/(text|label|'aria-label'|title): '[^']*'/g, '')).forEach(add);
  });
});
literals(src('transfer-ui.js').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l) && !/button\(/.test(l)).join('\n').replace(/(text|'aria-label'): '[^']*'/g, '')).forEach(add);
literals(src('ui.js').split('\n').filter((l) => /^\s+(row\(\[|[?:] .*'※)/.test(l)).join('\n').replace(/toggleBtn\(.*|volumeSlider\(.*/gm, '')).forEach(add);
literals(src('detective-file-ui.js').split('\n').filter((l) => /^\s+row\(.*'回', null,/.test(l)).join('\n').replace(/'回', null/g, '')).forEach(add);
Array.from(src('howto.js').matchAll(/tag\('([^']+)'/g)).forEach((m) => add(m[1]));
literals(src('howto.js').split('\n').filter((l) => /^\s+('|title: |\{ id: )/.test(l)).join('\n')).forEach(add);
literals(src('transfer.js').split('\n').filter((l) => /^\s+(less|lost)\(|見た記録/.test(l)).join('\n')).forEach(add);

if (process.argv.includes('--list')) {
  const words = {};
  texts.forEach((t) => { let before = ''; const segs = F.segments(t); segs.forEach((s, i) => {
    if (s.reading) { const k = s.text + ' ' + s.reading; const c = (before.slice(-4) + '【' + s.text + '】' + segs.slice(i + 1).map((x) => x.text).join('').slice(0, 5)).replace(/[\n\u0000]/g, '/'); (words[k] = words[k] || new Set()).add(c); }
    before += s.text;
  }); });
  Object.keys(words).sort().forEach((k) => console.log(k + '\t' + Array.from(words[k]).slice(0, 40).join('  ')));
  process.exit(0);
}

/* ---------- 読みもれ・読みの形 ---------- */
test('小学4年生以降に習う漢字は、ふりがなを付ける文章のすべてで読みが付く', () => {
  ok(texts.length > 500, '文章の数 ' + texts.length);
  const miss = {};
  texts.forEach((t) => F.segments(t).forEach((s) => {
    if (s.reading) return;
    Array.from(s.text.matchAll(/[一-龠々]+/g)).forEach((m) => { if (Array.from(m[0]).some((c) => !EASY.has(c))) (miss[m[0]] = miss[m[0]] || []).push(s.text.slice(Math.max(0, m.index - 3), m.index + m[0].length + 4).replace(/[\n\u0000]/g, '/')); });
  }));
  ok(!Object.keys(miss).length, Object.keys(miss).map((k) => k + '：' + miss[k].slice(0, 3).join(' | ')).join('\n   '));
});
test('学年別の漢字の数（1年80・2年160・3年200）', () => { eq([G1.length, G2.length, G3.length], [80, 160, 200]); });
test('読みの一覧：漢字とひらがなだけ・重複なし・どれも使われている', () => {
  const used = new Set();
  texts.forEach((t) => F.segments(t).forEach((s) => { if (s.reading) used.add(s.text + ':' + s.reading); }));
  const keys = F.WORDS.split(/\s+/).map((x) => { ok(/^[一-龠々ぁ-ん]+(>[ぁ-ん]+)?:[ぁ-ん]+$/.test(x), x); return x.split(':')[0]; });
  eq(keys.filter((k, i) => keys.indexOf(k) !== i), [], '重複');
  eq(F.WORDS.split(/\s+/).map((x) => x.replace(/>[ぁ-ん]+/, '')).filter((x) => !used.has(x) && x !== '撃破:げきは'), [], '使われていない言葉');
});
test('区切った文字をつなぐと、必ず元の文章になる（改行・記号も）', () => {
  texts.forEach((t) => { if (F.segments(t).map((s) => s.text).join('') !== t) throw new Error(t); });
  eq(F.segments(''), []);
  eq(F.segments(null), []);
  eq(F.segments('<b>探偵</b>'), [{ text: '<b>' }, { text: '探偵', reading: 'たんてい' }, { text: '</b>' }], 'タグも文字として扱う');
});
test('指示書 4-2 の言葉の読み', () => {
  const T = { 探偵: 'たんてい', 推理: 'すいり', 秘密: 'ひみつ', 記憶: 'きおく', 攻撃: 'こうげき', 防御: 'ぼうぎょ', 脱落: 'だつらく', 秘宝: 'ひほう', 真相: 'しんそう', 試練: 'しれん', 謎: 'なぞ', 解読: 'かいどく', 究極: 'きゅうきょく', 奇跡: 'きせき', 逆転: 'ぎゃくてん', 撃破: 'げきは', 敏腕: 'びんわん', 三つ巴: 'みつどもえ', 観察眼: 'かんさつがん', 一騎打ち: 'いっきうち', 百戦錬磨: 'ひゃくせんれんま', 好敵手: 'こうてきしゅ', 覇者: 'はしゃ', 絆: 'きずな', 制覇: 'せいは', 鉄壁: 'てっぺき', 驚異: 'きょうい' };
  Object.keys(T).forEach((w) => eq(F.segments(w), [{ text: w, reading: T[w] }], w));
});
test('文脈で変わる読み', () => {
  eq(show('窓も閉まっている'), '窓(まど)も閉(し)まっている');
  eq(show('ブラウザを閉じる'), 'ブラウザを閉(と)じる');
  eq(show('変なことがあった。少し変わった'), '変(へん)なことがあった。少し変(か)わった');
  eq(show('好きな数字と好敵手'), '好(す)きな数字と好敵手(こうてきしゅ)');
  eq(show('事件を解決し、謎を解き明かす'), '事件(じけん)を解決(かいけつ)し、謎(なぞ)を解(と)き明かす');
  eq(show('逃げる・見逃す・見極める・極める'), '逃(に)げる・見逃(みのが)す・見極(みきわ)める・極(きわ)める');
  eq(show('表になったカード・表向き・表す力'), '表(おもて)になったカード・表向(おもてむ)き・表す力');
});
test('数字・英語・カタカナ・ひらがなには付けない', () => {
  texts.forEach((t) => F.segments(t).forEach((s) => { if (s.reading) ok(/[一-龠]/.test(s.text) && !/[0-9A-Za-zァ-ヶ]/.test(s.text), s.text); }));
});

/* ---------- 設定の保存 ---------- */
const KEY = 'secret4.settings.v1';
test('設定：初期値は ON。新しい保存キーは作らない', () => {
  eq(S4.Storage.load().furiganaEnabled, true);
  S4.Storage.save({ furiganaEnabled: false });
  eq(Object.keys(store), [KEY]);
  eq(S4.Storage.load().furiganaEnabled, false);
  S4.Storage.save({ furiganaEnabled: true });
  eq(S4.Storage.load().furiganaEnabled, true);
});
test('設定：以前の保存データ（furiganaEnabled なし）と、正しくない値は ON。ほかの設定は変わらない', () => {
  const old = { bgmEnabled: true, bgmVolume: 0.25, seEnabled: false, seVolume: 0.5, effectMode: 'simple', cpuSpeechEnabled: false, cpuSpeed: 'fast', lastPlayerCount: 3, lastCpuLevel: '5' };
  store[KEY] = JSON.stringify(old);
  const s = S4.Storage.load();
  eq(s.furiganaEnabled, true);
  Object.keys(old).forEach((k) => eq(s[k], old[k], k));
  S4.Storage.save({ furiganaEnabled: false });
  Object.keys(old).forEach((k) => eq(JSON.parse(store[KEY])[k], old[k], k));
  store[KEY] = JSON.stringify({ furiganaEnabled: 'no' });
  eq(S4.Storage.load().furiganaEnabled, true);
});

console.log('ふりがな：' + pass + ' 成功 / ' + fail + ' 失敗（文章 ' + texts.length + '）');
process.exit(fail ? 1 : 0);
