/* SECRET 4 - 名探偵の心得（Ver.2.3.2）の内容のテスト（Node.js）
 * 実行: node tests/tips.test.js
 * 図のカードが現行ルールと合っているか（数字の範囲・小さい順・手札と場札の重複・推理の答えが1つに決まるか）を、
 * 考えられる手札をすべて調べて確かめる。
 */
'use strict';
const path = require('path');
['config.js', 'cards.js', 'player.js', 'game.js', 'cpu-config.js', 'cpu-characters.js', 'mission-config.js', 'howto.js'].forEach((f) => require(path.join(__dirname, '..', 'js', f)));
const S4 = global.S4;
const T = S4.DETECTIVE_TIPS;

let pass = 0;
let fail = 0;
function test(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || 'failed'); }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), (msg || '') + ' 期待 ' + JSON.stringify(b) + ' / 実際 ' + JSON.stringify(a)); }

/** 1～max から4枚の手札をすべて作り、見えている数字（known）と、ない数字（out）に合うものだけを残す */
function hands(max, known, out) {
  const r = [];
  for (let a = 1; a <= max; a++) for (let b = a + 1; b <= max; b++) for (let c = b + 1; c <= max; c++) for (let d = c + 1; d <= max; d++) r.push([a, b, c, d]);
  return r.filter((x) => known.every((v, i) => v == null || x[i] === v) && !x.some((v) => (out || []).indexOf(v) >= 0));
}
/** その位置の数字が1つに決まるなら、その数字。決まらないなら null */
function solved(list) {
  return [0, 1, 2, 3].map((i) => { const s = new Set(list.map((x) => x[i])); return s.size === 1 ? list[0][i] : null; });
}
const d = (n) => T[n - 1].diagram;
const bodyOf = (t) => t.text.concat(t.point, t.note || '').join('').replace(/<[^>]+>/g, '');
const DUEL = { beginner: S4.getRule(2, 'beginner'), basic: S4.getRule(2, 'basic') };

test('10ページ・タイトルの順番・解説役（指示書 §6・§7）', () => {
  eq(T.map((t) => t.title), ['カードの並び順に注目しよう', '場札にある数字を消していこう', '2つの手がかりを組み合わせよう', '相手のターンもよく見ておこう', 'ペアをそろえてガードを手に入れよう',
    '連続攻撃は、無理をしない', '手札の数字を工夫しよう', '表にするカードも考えよう', '3人対戦では、自分の秘密を守ろう', 'タッグ戦では仲間と協力しよう']);
  eq(T.map((t) => S4.cpuCharacter(t.speaker).name), ['ピコ', 'ピコ', 'ミミ', 'ミミ', 'フォックス', 'フォックス', 'ウルフ', 'ウルフ', 'アウル', 'ファントム']);
  T.forEach((t) => ok(t.text.length >= 3 && t.point && t.diagram, t.title));
});
const CPU_PAGES = ['CPU対戦・混合対戦', 'CPUの強さ・設定', 'Secret5 ― 5枚の秘密を守りぬけ！', 'Kのペアをそろえよう！'];
test('あそびかたは7項目・43ページ（2.4.0 でキングルールの1ページを Secret5 の2ページに）。心得は最後の項目', () => {
  const c = S4.HOWTO_CATEGORIES;
  eq(c.map((x) => x.id), ['basic', 'attack', 'three', 'tag', 'cpu', 'mission', 'tips']);
  eq(c.map((x) => x.pages.length), [9, 6, 3, 7, 5, 3, 10]);
  eq(c[4].pages.map((p) => S4.HOWTO_SLIDES[p].title), CPU_PAGES.concat(['勝ち抜きバトル']));
  ok(!S4.HOWTO_SLIDES.some((s) => s.title === 'キングルール'), 'キングルールのページはない');
  eq(c.filter((x) => x.tips).map((x) => x.id), ['tips']);
  eq(c[6].pages.map((p) => S4.HOWTO_SLIDES[p].tip), T);
  ok(c.slice(0, 6).every((x) => x.pages.every((p) => !S4.HOWTO_SLIDES[p].tip)));
});
test('勝ち抜きバトルのページは STAGE EX が出てから（2.3.2）。ほかの項目は変わらない', () => {
  const c = S4.HOWTO_CATEGORIES;
  const cpu = c.find((x) => x.id === 'cpu');
  const titles = () => S4.howtoPages(cpu).map((p) => S4.HOWTO_SLIDES[p].title);
  const saved = S4.MissionStore;
  try {
    delete S4.MissionStore; // 名探偵への道の記録が読めないとき
    eq(titles(), CPU_PAGES);
    S4.MissionStore = { progress: () => ({ exUnlocked: false }) };
    eq(titles(), CPU_PAGES);
    ok(S4.howtoDesc(cpu).indexOf('勝ち抜き') < 0, S4.howtoDesc(cpu));
    S4.MissionStore = { progress: () => { throw new Error('broken'); } };
    eq(titles().length, 4);
    S4.MissionStore = { progress: () => ({ exUnlocked: true }) };
    eq(titles(), CPU_PAGES.concat(['勝ち抜きバトル']));
    ok(S4.howtoDesc(cpu).indexOf('勝ち抜きバトル') >= 0);
    c.filter((x) => x !== cpu).forEach((x) => { eq(S4.howtoPages(x), x.pages, x.id); eq(S4.howtoDesc(x), x.desc, x.id); });
  } finally {
    if (saved) S4.MissionStore = saved; else delete S4.MissionStore;
  }
});
test('Secret5 のページ：手札5枚・各列の K・最大10 COMBO・遊べるモード、K の効果（数字2つまで・ガード）と記録の注意書き', () => {
  const text = (title) => S4.HOWTO_SLIDES.find((x) => x.title === title).text.join('').replace(/<[^>]+>/g, '');
  const t1 = text(CPU_PAGES[2]);
  ['手札が4枚から5枚に増える', '連続攻撃の大チャンス', 'K（キング）', '各列にKが1枚', 'Kは手札にはえらべません', '最大10 COMBO', '「CPU対戦」「みんなで対戦」'].forEach((w) => ok(t1.indexOf(w) >= 0, w));
  const t2 = text(CPU_PAGES[3]);
  ['KとKのペア', '最初の攻撃', '数字を2つまで', 'どちらかが当たれば攻撃成功', 'ガードで自分のカードを守れる', '2回目からの攻撃はいつもどおり',
    '※Secret5でのコンボ数は、探偵ファイルの最高コンボ数やコンボに関する実績には反映されません。'].forEach((w) => ok(t2.indexOf(w) >= 0, w));
  ok(t2.indexOf('3つ') < 0, '3つまで の説明は残っていない');
  // 設定画面の「？」の説明も同じ効果
  const help = [S4.SECRET5_HELP.lead].concat(S4.SECRET5_HELP.items, [S4.SECRET5_HELP.note]).join('');
  ['手札が5枚', 'Kは手札にはえらべません', '数字を2つまで', 'ガードでノーダメージ'].forEach((w) => ok(help.indexOf(w) >= 0, w));
  // 2.4.1：数字の範囲と最大コンボの項目は削除した
  ['1～9から5枚', '最大10 COMBO'].forEach((w) => ok(help.indexOf(w) < 0, w + ' の項目はない'));
});
test('Secret5 の追加で誤りになる説明（必ず4枚・最大8 COMBO）に補足がある', () => {
  const all = S4.HOWTO_SLIDES.map((s) => (s.text || []).join('')).join('').replace(/<[^>]+>/g, '');
  ok(all.indexOf('Secret5ルールだけは5枚') >= 0, '手札の枚数');
  ok(all.indexOf('Secret5ルールでは5 COMBO・10 COMBOまで') >= 0, '最大コンボ');
  ok(all.indexOf('どの人数でも、秘密の数字（手札）は1人4枚です。') < 0);
});
test('手札はすべて4枚・小さい順・使う数字の範囲内', () => {
  const list = [[8, d(1).after], [8, d(2).hand], [8, d(3).hand], [8, d(3).answer], [10, d(8).hand]]
    .concat(d(7).items.map((x) => [10, x.hand])).concat(d(8).cases.map((x) => [10, x.known]));
  list.forEach(([max, h]) => { eq(h.length, S4.HAND_SIZE || 4); ok(hands(max, h).length > 0, JSON.stringify(h)); });
  eq([d(2).max, d(3).max], [DUEL.beginner.maxNumber, DUEL.beginner.maxNumber]);
  eq([d(7).max, d(8).max], [DUEL.basic.maxNumber, DUEL.basic.maxNumber]);
  T.forEach((t) => { if (t.diagram.max) ok(t.diagram.rule.indexOf('1～' + t.diagram.max) >= 0, t.title); });
});
test('心得01：3番目が3なら、左の2枚は1と2に決まる（どのルールでも）', () => {
  [8, 9, 10].forEach((max) => eq(solved(hands(max, d(1).before)), d(1).after));
  eq(d(1).gold, [0, 1]);
});
test('心得02：場札4枚（初心者ルールの1列）から、手札が1通りに決まる。手札と場札は重ならない', () => {
  eq(d(2).field.length, DUEL.beginner.fieldCardsPerPlayer);
  eq(hands(8, [null, null, null, null], d(2).field), [d(2).hand]);
  ok(!d(2).hand.some((v) => d(2).field.includes(v)));
});
test('心得03：いちばん左は、手札の4だけなら1・2・3のどれか、場札の1と3が分かると2に決まる', () => {
  eq(Array.from(new Set(hands(8, d(3).hand).map((x) => x[0]))), d(3).candidates);
  eq(solved(hands(8, d(3).hand, d(3).field)), d(3).answer);
});
test('心得05・10：ペアは同じ数字で、めくれる組み合わせ（2人＝相手の列、タッグ戦＝反対のチーム）', () => {
  eq(new Set(d(5).pair.map((c) => c.value)).size, 1);
  eq(d(5).pair.map((c) => c.suit).sort(), DUEL.basic.suits.slice().sort());
  eq(new Set(d(10).pair.map((c) => c.value)).size, 1);
  const team = (suit) => S4.teamOf(S4.getRule(4, 'basic'), [0, 1, 2, 3].find((i) => S4.suitFor(4, i).key === suit));
  ok(team(d(10).pair[0].suit) !== team(d(10).pair[1].suit));
  eq(d(10).talk.map((t) => team(t.suit)), ['black', 'black'], '相談しているのは同じチーム');
});
test('心得05・06：ガードは最初の攻撃だけ・攻撃に成功したあとの判断・残り1枚の注意', () => {
  ok(/ガードで守られるのは、そのターンの最初の攻撃だけ/.test(T[4].note));
  ok(/攻撃に成功したら/.test(bodyOf(T[5])) && /攻撃に成功したあと/.test(d(6).label));
  ok(/残り手札が1枚/.test(d(6).danger.title));
});
test('心得08：9を表にすると10まで分かり、1を表にしてもほかの3枚は決まらない', () => {
  const [bad, good] = d(8).cases;
  eq(solved(hands(10, [null, null, 9, null])), bad.known);
  eq(solved(hands(10, [1, null, null, null])), good.known);
  d(8).cases.forEach((c) => c.known.forEach((v, i) => ok(v == null || v === d(8).hand[i])));
});
test('心得09：3人対戦のマーク・列の枚数・数字の範囲・ちがう列から1枚ずつ', () => {
  const rule = S4.getRule(3, 'basic');
  eq(d(9).rows.map((r) => r.suit).sort(), rule.suits.slice().sort());
  const up = d(9).rows.filter((r) => r.up);
  eq(up.length, 2);
  up.forEach((r) => { const k = Object.keys(r.up); eq(k.length, 1); ok(+k[0] < rule.fieldCardsPerPlayer && r.up[k[0]] <= rule.maxNumber); });
  ok(/自分の場札をめくる作戦も有効/.test(T[8].note));
});
test('必ず勝てると誤解される表現がない', () => {
  T.forEach((t) => ok(!/必ず勝|ぜったい勝|絶対に勝|必勝/.test(bodyOf(t)), t.title));
});

console.log('名探偵の心得：' + pass + ' 成功 / ' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
