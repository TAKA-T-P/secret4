/* SECRET 4 - 1枚だけめくるターン（Ver.2.2.0）のブラウザテスト（Playwright）
 *   node tests/e2e-single-flip.js [webkit|chromium] [出力フォルダ]
 * 場札が1つの列（タッグ戦は1つのチーム）にしか残っていない状態を作り、人間・CPUの両方が1枚だけめくって攻撃へ進むことを、
 * 5種類の画面サイズ・2～4人で確認する（場札の状態を変えるのは、この使い捨てのブラウザの中だけ）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const VIEWPORTS = [['ipad-portrait', 820, 1180], ['ipad-landscape', 1180, 820], ['phone-portrait', 390, 844], ['phone-landscape', 844, 390], ['pc', 1440, 900]];
let checks = 0;
let failures = 0;
function check(c, m) { checks++; if (!c) { failures++; console.log('    FAIL: ' + m); } }

async function run(browser, [name, width, height], n) {
  const L = `${name} ${n}人: `;
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })));
  await page.goto(URL);
  await page.evaluate((k) => Object.assign(S4.App.modeSettings.cpu, { playerCount: k, difficulty: 'basic', levels: [null, '3', '3', '3'], firstPlayer: 0 }), n);
  await page.locator('.title-btn[data-menu="cpu"]').click();
  await page.locator('#setup-start').click();
  await page.locator('#hand-inner .btn-ghost').first().click();
  // 対戦開始の直後（最初のターンの前）に、最後のグループ以外の場札をペア済みにする
  await page.evaluate(() => {
    const start = S4.Game.prototype.startBattle;
    S4.Game.prototype.startBattle = function () {
      const r = start.call(this);
      const keep = this.slotGroup(this.center[this.center.length - 1]);
      this.center.forEach((s) => { if (this.slotGroup(s) !== keep) { s.matched = true; s.faceUp = true; } });
      return r;
    };
  });
  await page.locator('.hs-confirm').click();
  await page.waitForFunction(() => S4.App.battle && S4.App.battle._inputOpen() && S4.App.game.phase === 'memory_first', null, { timeout: 20000 });
  const a = await page.evaluate(() => {
    const g = S4.App.game;
    const guide = document.querySelector('.pa[data-player="0"] .guide');
    const r = guide && guide.getBoundingClientRect();
    return { single: g.turn.memorySingle, legal: g.getLegalMemorySlots().length, sel: document.querySelectorAll('.slot.is-selectable').length, rows: document.querySelectorAll('.is-legal-row').length,
      guide: guide && guide.textContent, fit: !!r && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 && guide.scrollWidth <= guide.clientWidth + 1 };
  });
  check(a.single && a.sel === a.legal && a.legal > 0, L + 'めくれる場札 ' + JSON.stringify(a));
  check(a.rows === (n === 4 ? 2 : 1), L + '残っている列を強調 ' + a.rows);
  check(a.guide === '残っている場札から1枚だけめくろう！' && a.fit, L + '案内 ' + a.guide);
  await page.screenshot({ path: path.join(outDir, `${engineName}-${name}-single-${n}p.png`) });
  const slot = page.locator('.slot.is-selectable').first();
  const idx = Number(await slot.getAttribute('data-slot'));
  await slot.click();
  await page.waitForTimeout(700);
  const b = await page.evaluate((i) => ({ ph: S4.App.game.phase, up: S4.App.game.center[i].faceUp, sel: document.querySelectorAll('.slot.is-selectable').length }), idx);
  check(b.ph === 'memory_result' && b.up && b.sel === 0, L + '1枚目を表示・2枚目は選べない ' + JSON.stringify(b));
  await page.waitForFunction(() => S4.App.battle._inputOpen() && S4.App.game.phase === 'attack_target', null, { timeout: 8000 });
  check(await page.evaluate((i) => !S4.App.game.center[i].faceUp && !S4.App.game.center[i].matched && !S4.App.game.players[0].guardActive, idx), L + '裏向きに戻って攻撃へ（ペア・ガードなし）');
  // わざと外してCPUの番へ：CPUも1枚だけめくる
  await page.locator('.hand-card.is-targetable').first().click();
  await page.evaluate(() => { const g = S4.App.game; const t = g.turn.target; const v = g.players[t.playerIndex].hand[t.cardIndex].value; window.__miss = v === 1 ? 2 : v - 1; });
  await page.locator('.co-box .num-btn[data-n="' + await page.evaluate(() => window.__miss) + '"]').click();
  await page.locator('.co-box .btn-attack').click();
  await page.waitForFunction(() => S4.App.game.phase === 'penalty_select' && S4.App.battle._inputOpen(), null, { timeout: 10000 });
  await page.locator('.hand-card.is-penalty-selectable').first().click();
  await page.locator('[data-action="penalty"]').click();
  // CPUのターン（2ターン目）が攻撃まで進むのを待つ
  await page.waitForFunction(() => S4.App.game.turnCount > 2 || (S4.App.game.turnCount === 2 && S4.App.game.turn.attackCount > 0), null, { timeout: 30000 });
  const c = await page.evaluate(() => S4.App.game.publicLog.filter((e) => e.type === 'center_flip' && e.turn === 2).length);
  check(c === 1, L + 'CPUも1枚だけめくる ' + c);
  check(!errors.length, L + 'エラーなし ' + errors);
  await page.context().close();
}
(async () => {
  const browser = await (engineName === 'chromium' ? chromium : webkit).launch();
  for (const vp of VIEWPORTS) for (const n of [2, 3, 4]) {
    try { await run(browser, vp, n); } catch (e) { failures++; console.log('    FAIL: ' + vp[0] + n + ' ' + e.message.split('\n').slice(0, 3).join(' / ')); }
  }
  await browser.close();
  console.log(`${engineName}: ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
