/* SECRET 4 - ふりがなのブラウザテスト（Ver.2.3.1・Playwright）
 *   node tests/e2e-furigana.js [webkit|chromium] [出力フォルダ]
 * 初回はON・設定で切り替え・再読み込みで維持・以前の設定データ・OFFで余白が残らない・途中から表示される文章・
 * 対戦画面にふりがながない・対戦中のメニューに項目がない・本文とボタンが画面に収まる、を7種類の画面サイズで確かめる。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('playwright');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const SIZES = [[375, 667], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 720], [1920, 1080]];
let checks = 0; let failures = 0;
function check(ok, msg) { checks++; if (!ok) { failures++; console.log('    FAIL: ' + msg); } }

/** 表示中のふりがなの数・文字の大きさ・本文 */
const rubyState = (page, sel) => page.evaluate((q) => {
  const root = document.querySelector(q);
  const rts = Array.from(root.querySelectorAll('rt'));
  const c = root.cloneNode(true);
  c.querySelectorAll('rt').forEach((e) => e.remove());
  const shown = rts.filter((e) => getComputedStyle(e).display !== 'none' && e.getClientRects().length);
  const ratio = shown.map((e) => parseFloat(getComputedStyle(e).fontSize) / parseFloat(getComputedStyle(e.parentNode).fontSize));
  return { all: rts.length, shown: shown.length, text: c.textContent, height: Math.round(root.getBoundingClientRect().height),
    min: Math.min.apply(null, ratio), max: Math.max.apply(null, ratio) };
}, sel);
/** 見えているボタンと本文が、画面の左右からはみ出していない */
const inside = (page, sel) => page.evaluate((q) => Array.from(document.querySelectorAll(q)).filter((e) => e.offsetParent).filter((e) => {
  const r = e.getBoundingClientRect();
  return r.left < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1;
}).map((e) => e.className + '：' + e.textContent.slice(0, 30)), sel);

async function run(browser, [w, h]) {
  const L = `${w}×${h} `;
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    if (localStorage.getItem('secret4.tutorial.v1')) return;
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, completed: false, introSeen: true }));
    // 2.3.0 までの設定データ（furiganaEnabled がない）
    localStorage.setItem('secret4.settings.v1', JSON.stringify({ effectMode: 'simple', cpuSpeed: 'fast', bgmVolume: 30 }));
  });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('secret4.settings.v1')));
  const toggle = () => page.locator('#screen-settings [data-setting="furigana"]').first();
  const toggleTo = async (on) => {
    await page.click('[data-menu=settings]');
    if ((await toggle().locator('.toggle-text').textContent()) !== (on ? 'ON' : 'OFF')) await toggle().click();
    check(await page.evaluate(() => document.body.classList.contains('furigana-off')) === !on, L + '設定の切り替えをすぐに反映 ' + on);
  };

  await page.goto(URL);
  await page.click('[data-menu=settings]');
  check((await toggle().locator('.toggle-text').textContent()) === 'ON', L + '以前の設定データでは、初めはON');
  check(/むずかしい漢字に読み方を表示する/.test((await rubyState(page, '#screen-settings')).text), L + '設定の説明');
  check((await rubyState(page, '#screen-settings')).shown > 0, L + '設定画面のふりがな');
  await page.screenshot({ path: path.join(outDir, `${engineName}-furigana-${w}x${h}-settings.png`) });
  await page.click('#settings-back');

  // あそびかた：全ページで、ふりがなの大きさ・はみ出し・本文を確かめ、OFFと比べる
  const readHowto = async () => {
    const out = [];
    await page.click('[data-menu=howto]');
    const cats = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cat]')).map((e) => e.dataset.cat));
    for (const c of cats) {
      await page.click(`[data-cat="${c}"]`);
      for (;;) {
        const s = await rubyState(page, '#screen-howto');
        s.bad = await inside(page, '#screen-howto p, #screen-howto .btn, #screen-howto h2, #screen-howto h3');
        s.body = await page.evaluate(() => Array.from(document.querySelectorAll('#screen-howto p')).reduce((t, e) => t + e.getBoundingClientRect().height, 0));
        out.push(s);
        const pg = (await page.locator('#howto-page').textContent()).split('/').map(Number);
        if (pg[0] === pg[1]) break;
        await page.click('#howto-next');
      }
      await page.click('#howto-close');
    }
    await page.click('#howto-close');
    return out;
  };
  const on = await readHowto();
  check(on.length === 42, L + 'あそびかたの全42ページ（2.3.2 で「名探偵の心得」10ページを追加・2.4.0 でキングルールの1ページを Secret5 の2ページに。STAGE EX の前は勝ち抜きバトルのページを出さない） ' + on.length);
  check(on.every((s) => !s.shown || (s.min >= 0.49 && s.max <= 0.72)), L + 'ふりがなの大きさ ' + Math.min(...on.map((s) => s.min)) + '～' + Math.max(...on.filter((s) => s.shown).map((s) => s.max)));
  check(on.every((s) => !s.bad.length), L + 'あそびかたのはみ出し（ON） ' + JSON.stringify(on.map((s) => s.bad).filter((b) => b.length)));
  await toggleTo(false);
  check((await saved()).furiganaEnabled === false && (await saved()).cpuSpeed === 'fast', L + 'OFFを保存・ほかの設定はそのまま');
  check((await rubyState(page, '#screen-settings')).shown === 0, L + '設定画面のふりがなを消す');
  await page.click('#settings-back');
  await page.reload();
  check(await page.evaluate(() => document.body.classList.contains('furigana-off')), L + '再読み込みの後もOFF');
  const off = await readHowto();
  check(off.every((s) => s.shown === 0), L + 'OFFであそびかたのふりがなが全部消える');
  check(off.every((s, i) => s.text === on[i].text), L + 'OFFでも本文は同じ');
  check(off.every((s) => !s.bad.length), L + 'あそびかたのはみ出し（OFF）');
  check(off.every((s, i) => s.body <= on[i].body), L + 'OFFで行間が元に戻る');
  // OFFの高さは、ふりがなの要素を取り除いたときの高さと同じ（余白が残らない）
  await page.click('[data-menu=howto]'); await page.click('[data-cat=basic]');
  const gap = await page.evaluate(() => {
    const ps = Array.from(document.querySelectorAll('#screen-howto p')); const hs = () => ps.map((e) => e.getBoundingClientRect().height);
    const a = hs(); document.querySelectorAll('#screen-howto ruby').forEach((r) => { r.querySelectorAll('rt').forEach((t) => t.remove()); r.replaceWith(...r.childNodes); });
    const b = hs(); return a.every((v, i) => Math.abs(v - b[i]) < 1);
  });
  check(gap, L + 'OFFで余白が残らない');
  await page.click('#howto-close'); await page.click('#howto-close');

  // ストーリー：途中から表示される文章にも付く／OFFでは付かない。ボタンはいつも画面内
  for (const f of [false, true]) {
    await toggleTo(f); await page.click('#settings-back');
    await page.evaluate(() => { S4.MissionStore.load(); S4.MissionStore.markPrologueSeen(); });
    const ids = await page.evaluate(() => Object.keys(S4.STORY_DATA));
    for (const id of ids) {
      await page.evaluate((x) => S4.StoryUI.play([x], { onDone() {} }), id);
      for (;;) {
        await page.waitForTimeout(30);
        const s = await page.evaluate(() => {
          const t = document.querySelector('.st-text'); const r = (e) => e.getBoundingClientRect();
          const btn = ['.st-next', '.st-skip'].map((q) => document.querySelector(q)).concat([document.querySelector('.st-prev, .st-back')]).filter((e) => e && e.offsetParent);
          const p = document.querySelector('.st-page').textContent.split('/').map(Number);
          const rts = Array.from(document.querySelectorAll('.st-text rt')).filter((e) => getComputedStyle(e).display !== 'none');
          const box = r(t.closest('.st-box') || t);
          return { page: p, rt: rts.length, ok: btn.length >= 2 && btn.every((e) => r(e).top >= -1 && r(e).bottom <= innerHeight + 1 && r(e).right <= innerWidth + 1),
            fit: t.scrollWidth <= t.clientWidth + 1 && (box.bottom <= r(btn[0]).top + 1), cut: t.scrollHeight > t.clientHeight + 2 && !/auto|scroll/.test(getComputedStyle(t).overflowY) && r(t).bottom > box.bottom + 1 };
        });
        if (!s.ok || !s.fit || s.cut || (!f && s.rt)) check(false, L + `ストーリー ${id} ${s.page.join('/')} ふりがな${f ? 'ON' : 'OFF'} ` + JSON.stringify(s)); else checks++;
        if (s.page[0] >= s.page[1]) break;
        await page.click('.st-next');
      }
      if (f && id === 'stage11') await page.screenshot({ path: path.join(outDir, `${engineName}-furigana-${w}x${h}-story.png`) });
    }
    await page.evaluate(() => { S4.StoryUI.stop(); S4.App.goTitle(); });
  }

  // 対戦画面：ふりがなを付けない。対戦中のメニューにふりがなの項目はない
  check(await page.evaluate(() => document.querySelectorAll('.title-btn rt').length) === 0, L + 'タイトルのボタンにふりがななし');
  await page.click('[data-menu=cpu]');
  await page.click('#setup-start');
  await page.click('.hs-sub-actions .btn-ghost');
  check((await rubyState(page, '#screen-hand')).all === 0, L + '作戦タイムにふりがななし');
  await page.click('.hs-confirm');
  await page.waitForFunction(() => S4.App.battle && S4.App.game.phase.indexOf('memory') === 0, null, { timeout: 20000 });
  check(await page.evaluate(() => document.querySelectorAll('#screen-battle rt').length) === 0, L + '対戦画面にふりがななし');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const n = document.querySelector('.size-notice button'); if (n) n.click(); });
  await page.evaluate(() => Array.from(document.querySelectorAll('.menu-btn')).filter((e) => e.offsetParent)[0].click());
  await page.waitForFunction(() => !document.getElementById('modal').hidden);
  check(!/ふりがな/.test(await page.locator('#modal').textContent()), L + '対戦中のメニューに、ふりがなの項目なし');
  check((await saved()).furiganaEnabled === true, L + 'もう一度ONにして保存');
  check(!errors.length, L + 'エラーなし ' + errors);
  await ctx.close();
}
(async () => {
  const browser = await { chromium, webkit }[engineName].launch();
  for (const s of SIZES) {
    try { await run(browser, s); } catch (e) { failures++; console.log('    FAIL: ' + s.join('×') + ' ' + e.message.split('\n').slice(0, 4).join(' / ')); }
  }
  await browser.close();
  console.log(`${engineName}: ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
