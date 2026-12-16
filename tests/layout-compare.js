/* SECRET 4 - 対戦画面の寸法を、以前の版と比べる（Ver.2.3.1）
 *   node tests/layout-compare.js <以前の版のフォルダ> [webkit|chromium]
 *     例: git worktree add ../secret4-old 9d74710 && node tests/layout-compare.js ../secret4-old chromium
 * 7種類の画面サイズ × 2人・3人・4人タッグ戦 × ふりがな ON／OFF で、同じ乱数の対戦を両方の版で進め、
 * カード・プレイヤーエリア・操作パネル・数字ボタン・メッセージ欄の位置と大きさ（px）が同じことを確かめる。
 * 場面：場札選択・1枚目の後・攻撃相手の選択・数字の選択・ペナルティか連続攻撃の選択、とタイトル・ステージ選択・探偵ファイルの部品。
 */
'use strict';
const path = require('path');
const { chromium, webkit } = require('playwright');
const engine = process.argv[3] || 'chromium';
const url = (dir) => 'file:///' + path.resolve(dir, 'index.html').replace(/\\/g, '/');
const OLD = url(process.argv[2]);
const NEW = url(path.join(__dirname, '..'));
const SIZES = [[375, 667], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 720], [1920, 1080]];
const BATTLE = ['.pa', '.pa-dock', '.card', '.field', '.battle-board button', '.ap-num', '.num-btn', '.guide', '.field-hint'];

async function rects(page, sels) {
  return page.evaluate((list) => {
    const out = [];
    list.forEach((q) => document.querySelectorAll(q).forEach((e, i) => {
      const r = e.getBoundingClientRect();
      if (r.width && r.height && e.offsetParent) {
        // 案内の文は、文字数が変われば幅も変わるので、位置と高さ（行数）だけを比べる
        const text = e.matches('.guide');
        out.push([q + '#' + i, text ? 0 : Math.round(r.left * 2) / 2, Math.round(r.top * 2) / 2, text ? 0 : Math.round(r.width * 2) / 2, Math.round(r.height * 2) / 2]);
      }
    }));
    return out;
  }, sels);
}
async function run(browser, base, size, count, furigana) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  const page = await ctx.newPage();
  await page.addInitScript((o) => {
    let a = o.c === 4 ? 54321 : 12345; Math.random = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, completed: false, introSeen: true }));
    localStorage.setItem('secret4.settings.v1', JSON.stringify({ effectMode: 'simple', cpuSpeechEnabled: false, furiganaEnabled: o.f, lastCpuPlayerCount: o.c, lastCpuFirstPlayer: 0, lastCpuDifficulty: 'basic' }));
  }, { f: furigana, c: count });
  await page.goto(base);
  const shots = {};
  shots.title = await rects(page, ['.title-btn', '.title-logo']);
  await page.click('.title-btn[data-menu="detective"]');
  shots.detective = await rects(page, ['.df-cell', '.df-cat', '.df-rar']);
  await page.click('#detective-inner .back-btn');
  await page.evaluate(() => { const m = document.getElementById('modal'); if (!m.hidden) S4.UI.closeModal(); S4.MissionStore.load(); S4.MissionStore.markPrologueSeen(); });
  await page.click('.title-btn[data-menu="mission"]');
  await page.waitForSelector('.ms-stage');
  shots.stages = (await page.evaluate(() => Array.from(document.querySelectorAll('.ms-stage')).map((e, i) => ['.ms-stage#' + i, 0, 0, e.offsetWidth, e.offsetHeight])));
  await page.click('#mission-inner .back-btn');
  await page.click('.title-btn[data-menu="cpu"]');
  await page.click('#setup-start');
  await page.click('.hs-sub-actions .btn-ghost');
  shots.hand = await rects(page, ['.hs-card', '.hs-confirm', '.hs-sub-actions button']);
  await page.click('.hs-confirm');
  const phase = (p) => page.waitForFunction((x) => S4.App.game && x.indexOf(S4.App.game.phase) >= 0 && S4.App.game.currentPlayerIndex === 0, p, { timeout: 20000 });
  await phase(['memory_first']); await page.waitForTimeout(700);
  await page.evaluate(() => { const n = document.querySelector('.size-notice button'); if (n) n.click(); });
  await page.waitForTimeout(250);
  shots.memory1 = await rects(page, BATTLE);
  const flip = () => page.evaluate(() => { const c = document.querySelector('.is-legal.is-selectable'); if (c) c.click(); return !!c; });
  shots.flip1 = [['ok', await flip() ? 1 : 0]];
  await page.waitForTimeout(700);
  shots.memory2 = await rects(page, BATTLE);
  await flip();
  await phase(['attack_target']); await page.waitForSelector('.card.is-targetable'); await page.waitForTimeout(500);
  shots.target = await rects(page, BATTLE);
  shots.flip2 = [['ok', await page.evaluate(() => { const c = document.querySelector('.card.is-targetable'); if (c) c.click(); return S4.App.game.phase; })]];
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.num-btn')).some((x) => x.offsetParent)); await page.waitForTimeout(500);
  shots.number = await rects(page, BATTLE);
  // 3つ目に大きい数字を宣言して攻撃する（当たりなら連続攻撃、はずれならペナルティの場面になる。どちらになるかは両方の版で同じ）
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.num-btn')).filter((x) => x.offsetParent && !x.disabled); b[b.length - 3].click(); });
  await page.waitForTimeout(150);
  await page.evaluate(() => Array.from(document.querySelectorAll('[data-action="attack"]')).filter((x) => x.offsetParent)[0].click());
  // ペアでガードが付いていると、はずれてもペナルティにならず次の人の番になる（そのときは、この場面を比べない）
  await page.waitForFunction(() => S4.App.game.currentPlayerIndex !== 0 || ['combo_choice', 'penalty_select'].indexOf(S4.App.game.phase) >= 0, null, { timeout: 20000 });
  const mine = await page.evaluate(() => S4.App.game.currentPlayerIndex === 0);
  await page.waitForTimeout(1500);
  shots.after = mine ? [['phase', await page.evaluate(() => S4.App.game.phase)]].concat(await rects(page, BATTLE.filter((q) => q !== '.guide'))) : [['phase', 'guard']];
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.battle-board .guide, .battle-board .note, .battle-board .btn')).filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  if (process.argv[4]) await page.screenshot({ path: path.join(process.argv[4], `${base === OLD ? 'old' : 'new'}-${size.join('x')}-${count}p.png`) });
  await ctx.close();
  return { shots, overflow };
}
(async () => {
  const browser = await { chromium, webkit }[engine].launch();
  let bad = 0; let n = 0; let afters = 0;
  for (const size of SIZES) for (const count of [2, 3, 4]) {
    const a = await run(browser, OLD, size, count, true);
    for (const f of [true, false]) {
      const b = await run(browser, NEW, size, count, f);
      if (b.shots.after.length > 1) afters++;
      const L = `[${size.join('×')} ${count}人 ふりがな${f ? 'ON' : 'OFF'}] `;
      Object.keys(a.shots).forEach((k) => {
        const x = a.shots[k]; const y = b.shots[k]; n += x.length;
        // 案内の文が短くなって行数が減り、案内の欄が縮む（中央ぞろえで少し下がる）のはよい。高くなる・ほかの部品が動くのは差とする
        const same = (r, q) => q && r.length === q.length && r.every((v, j) => v === q[j] || (typeof v === 'number' && j > 0 && Math.abs(v - q[j]) <= 0.5)); // 0.5px は文字幅による丸めの差
        const shorter = (r, q) => q && /^\.(pa-dock|guide)#/.test(r[0]) && q[0] === r[0] && q[1] === r[1] && q[3] === r[3] && q[4] < r[4] && q[2] >= r[2] && q[2] + q[4] <= r[2] + r[4];
        const diff = x.map((r, i) => (same(r, y[i]) || shorter(r, y[i]) ? null : JSON.stringify(r) + ' → ' + JSON.stringify(y[i]))).filter(Boolean);
        if (x.length !== y.length || diff.length) { bad++; console.log('  差 ' + L + k + '：' + x.length + '/' + y.length + '個中 ' + diff.length + '個 ' + diff.slice(0, 3).join(' | ')); }
      });
      const extra = b.overflow.filter((t) => a.overflow.indexOf(t) < 0);
      if (extra.length && a.overflow.length < b.overflow.length) { bad++; console.log('  はみ出し ' + L + extra.join(' | ')); }
    }
  }
  console.log('ペナルティか連続攻撃の場面まで比べた対戦 ' + afters);
  console.log(`${engine}：比べた部品 ${n}、差のある場面 ${bad}`);
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
