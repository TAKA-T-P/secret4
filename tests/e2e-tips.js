/* SECRET 4 - 名探偵の心得のブラウザテスト（Ver.2.3.2・Playwright）
 *   node tests/e2e-tips.js [webkit|chromium] [出力フォルダ]
 * 項目の表示・10ページの移動（ボタン・スワイプ）・最後のメッセージの3つのボタン・図のはみ出しと重なり・
 * 保存データに何も書かないことを、ふりがなON／OFFと8種類の画面サイズで確かめる。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const SIZES = [[360, 640], [375, 667], [390, 844], [844, 390], [820, 1180], [1180, 820], [1280, 720], [1920, 1080]];
let checks = 0; let failures = 0;
function check(ok, msg) { checks++; if (!ok) { failures++; console.log('    FAIL: ' + msg); } }

/** 図・文章・ボタンのはみ出し、カードの折り返し、行どうしの重なり（ふりがなを含む） */
const layout = (page) => page.evaluate(() => {
  const bad = [];
  const slide = document.querySelector('.howto-slide').getBoundingClientRect();
  if (slide.left < 0 || slide.right > innerWidth) bad.push('ページの枠が画面の外 ' + Math.round(slide.right));
  const name = (e) => (e.className || e.tagName) + '「' + e.textContent.slice(0, 14) + '」';
  document.querySelectorAll('.howto-slide *').forEach((e) => {
    if (e.closest('.card') && !e.classList.contains('card')) return;
    const r = e.getBoundingClientRect();
    if (r.width && (r.left < slide.left - 1 || r.right > slide.right + 1)) bad.push('左右 ' + name(e));
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth) bad.push('あふれ ' + name(e));
  });
  document.querySelectorAll('.tip-cards').forEach((c) => {
    if (new Set(Array.from(c.children).map((x) => Math.round(x.getBoundingClientRect().top))).size > 1) bad.push('カードが2段 ' + name(c));
  });
  const illus = document.querySelector('.howto-illus');
  if (illus) {
    const box = illus.getBoundingClientRect();
    illus.querySelectorAll('rt, .card, .tip-item, .tip-caption').forEach((e) => { const r = e.getBoundingClientRect(); if (r.height && (r.top < box.top - 1 || r.bottom > box.bottom + 1)) bad.push('上下 ' + name(e)); });
  }
  // ふりがなが、ほかの文（前の行・上の要素）の文字と重ならない
  const texts = [];
  const w = document.createTreeWalker(document.querySelector('.howto-slide'), NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.nodeValue.trim() || n.parentNode.closest('rt, .card')) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    const fs0 = parseFloat(getComputedStyle(n.parentNode).fontSize);
    Array.from(g.getClientRects()).forEach((r) => { const m = (r.top + r.bottom) / 2; texts.push({ n: n, l: r.left, r: r.right, t: m - fs0 * 0.42, b: m + fs0 * 0.42 }); });
  }
  document.querySelectorAll('.howto-slide rt').forEach((e) => {
    Array.from(e.getClientRects()).forEach((r) => texts.forEach((x) => {
      if (!e.parentNode.contains(x.n) && r.left < x.r - 1 && r.right > x.l + 1 && r.top < x.b - 2 && r.bottom > x.t + 2) bad.push('ふりがなの重なり ' + e.textContent + '×' + x.n.nodeValue.slice(0, 10));
    }));
  });
  document.querySelectorAll('.howto-nav .btn').forEach((b) => {
    const r = b.getBoundingClientRect();
    if (r.width && (r.left < 0 || r.right > innerWidth || r.height < 43 || b.scrollWidth > b.clientWidth + 1)) bad.push('ボタン ' + name(b));
  });
  return bad;
});

async function run(browser, [w, h], furigana) {
  const L = `${w}×${h} ${furigana ? 'ON' : 'OFF'} `;
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((f) => {
    if (localStorage.getItem('secret4.tutorial.v1')) return;
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, completed: false, introSeen: true }));
    localStorage.setItem('secret4.settings.v1', JSON.stringify({ effectMode: 'simple', furiganaEnabled: f }));
  }, furigana);
  await page.goto(URL);
  await page.addStyleTag({ content: '.screen, .howto-slide { animation: none !important; }' }); // 画面写真が途中の明るさにならないように
  const storage = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  const before = await storage();
  const text = (s) => page.locator(s).textContent();
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${engineName}-tips-${w}x${h}-${furigana ? 'on' : 'off'}-${n}.png`) });

  await page.click('[data-menu=howto]');
  const cat = page.locator('.howto-cat').last();
  check(/名探偵の心得勝つための10のコツ10ページ/.test((await cat.textContent()).replace(/^💡/, '')), L + '項目一覧の一番下 ' + await cat.textContent());
  await cat.scrollIntoViewIfNeeded();
  await shot('menu');
  await cat.click();
  check(await page.locator('#howto-prev').isDisabled(), L + '最初のページでは「前へ」が無効');
  for (let i = 1; i <= 10; i++) {
    const p = (i < 10 ? '0' : '') + i;
    check((await text('#howto-page')) === p + ' / 10', L + 'ページ番号 ' + await text('#howto-page'));
    check((await text('.howto-title')) === await page.evaluate((k) => S4.DETECTIVE_TIPS[k].title, i - 1), L + 'タイトル ' + p);
    check(await page.evaluate(() => document.getElementById('screen-howto').scrollTop === 0), L + '上から表示 ' + p);
    check(await page.locator('.tip-point').isVisible() && await page.locator('.tip-speaker').isVisible(), L + 'POINT・解説役 ' + p);
    const bad = await layout(page);
    check(!bad.length, L + '心得' + p + ' ' + bad.slice(0, 5).join(' / '));
    await page.evaluate(() => { document.getElementById('app').style.height = '3000px'; document.querySelector('.howto-wrap').style.cssText = 'height:auto;min-height:0'; });
    await page.locator('.howto-view').screenshot({ path: path.join(outDir, `${engineName}-tips-${w}x${h}-${furigana ? 'on' : 'off'}-${p}.png`) });
    await page.evaluate(() => { document.getElementById('app').style.height = ''; document.querySelector('.howto-wrap').style.cssText = ''; });
    await page.click('#howto-next');
  }
  // 最後のメッセージ
  check((await text('.howto-title')) === '君も名探偵を目指そう！' && !(await page.locator('.howto-nav').isVisible()), L + '最後のメッセージ');
  check(!(await layout(page)).length, L + '最後のメッセージの配置');
  await shot('end');
  await page.click('#howto-tips-again');
  check((await text('#howto-page')) === '01 / 10', L + 'もう一度読む → 心得01');
  await page.click('#howto-next');
  await page.click('#howto-prev');
  check((await text('#howto-page')) === '01 / 10', L + '前へ');
  // スワイプ：10ページ目 → メッセージ → 10ページ目
  const swipe = (dx) => page.evaluate((x) => { const s = document.getElementById('howto-stage'); s.onpointerdown({ clientX: 300 }); s.onpointerup({ clientX: 300 + x }); }, dx);
  for (let i = 0; i < 12; i++) await swipe(-100);
  check(await page.locator('#howto-tips-cpu').isVisible(), L + 'スワイプで最後のメッセージ');
  await swipe(100);
  check((await text('#howto-page')) === '10 / 10' && await page.locator('.howto-nav').isVisible(), L + 'スワイプで10ページ目に戻る');
  await page.click('#howto-close');
  check(await page.locator('#howto-menu').isVisible(), L + 'あそびかたに戻る（項目一覧）');
  // ヘッダー（すべての項目・全ページ）：2段に収まり、読み進めても画面の上に残る
  const cats = await page.evaluate(() => S4.HOWTO_CATEGORIES.map((c) => [c.id, S4.howtoPages(c).length]));
  for (const [id, n] of cats) {
    await page.click('[data-cat=' + id + ']');
    for (let i = 1; i <= n; i++) {
      const r = await page.evaluate(() => {
        const R = (s) => document.querySelector(s).getBoundingClientRect(); const bad = [];
        const scr = document.getElementById('screen-howto');
        if (scr.scrollTop) bad.push('上から表示されない');
        const line = (ids) => {
          const b = ids.map(R);
          b.forEach((x, k) => {
            if (x.left < 0 || x.right > innerWidth) bad.push('画面の外 ' + ids[k]);
            if (k && x.left < b[k - 1].right - 0.5) bad.push('重なり ' + ids[k]);
            if (Math.abs((x.top + x.bottom) / 2 - (b[0].top + b[0].bottom) / 2) > 2) bad.push('同じ段でない ' + ids[k]);
          });
        };
        line(['#howto-close', '#howto-heading', '#howto-page']); line(['#howto-prev', '#howto-dots', '#howto-next']);
        ['#howto-close', '#howto-heading', '#howto-page', '#howto-prev', '#howto-next'].forEach((s) => { const e = document.querySelector(s); const g = document.createRange(); g.selectNodeContents(e); if (g.getBoundingClientRect().height > 34 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth) bad.push('1行でない ' + s); });
        if (R('#howto-prev').top < R('#howto-close').bottom - 1) bad.push('段の重なり');
        if (R('.howto-slide').top < R('#howto-head').bottom) bad.push('本文に重なる');
        scr.scrollTop = 1e6;
        const p = R('#howto-next');
        if (Math.abs(R('#howto-head').top) > 1 || !document.getElementById('howto-next').contains(document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2))) bad.push('スクロールで隠れる');
        if (R('.howto-slide').bottom > innerHeight) bad.push('最後まで読めない');
        return { bad, dots: document.querySelectorAll('#howto-dots .dot').length, on: Array.from(document.querySelectorAll('#howto-dots .dot')).findIndex((d) => d.classList.contains('on')) + 1 };
      });
      check(!r.bad.length && r.dots === n && r.on === i, L + 'ヘッダー ' + id + ' ' + i + ' ' + JSON.stringify(r));
      if (i === n && id === 'tag') await shot('head-' + id);
      if (i < n) await page.click('#howto-next');
    }
    await page.click('#howto-close');
  }
  // ほかの項目
  await page.click('[data-cat=basic]');
  check((await text('#howto-prev')) === '◀ 前へ' && (await text('#howto-close')) === '‹ 項目一覧' && (await text('#howto-next')) === '次へ ▶' && (await text('.howto-step')) === 'STEP 1' && (await text('#howto-page')) === '1 / 9', L + 'ほかの項目のボタン');
  await page.click('#howto-close');
  await page.click('[data-cat=tips]');
  for (let i = 0; i < 10; i++) await page.click('#howto-next');
  await page.click('#howto-tips-menu');
  check(await page.locator('#howto-menu').isVisible(), L + 'あそびかたに戻る（最後）');
  await page.click('[data-cat=tips]');
  for (let i = 0; i < 10; i++) await page.click('#howto-next');
  check((await storage()) === before, L + '保存データは変わらない');
  await page.click('#howto-tips-cpu');
  check(await page.locator('#screen-setup.is-active').isVisible() && await page.evaluate(() => S4.App.mode === 'cpu' && !S4.App.game), L + 'CPU対戦の設定画面（自動では始めない）');
  check(!errors.length, L + 'エラー ' + errors.join());
  await ctx.close();
}

(async () => {
  const browser = await (engineName === 'chromium' ? chromium : webkit).launch();
  for (const s of SIZES) for (const f of [true, false]) await run(browser, s, f);
  await browser.close();
  console.log(`${engineName} 名探偵の心得：${checks} 項目 / ${failures} 失敗`);
  process.exit(failures ? 1 : 0);
})();
