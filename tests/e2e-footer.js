/* SECRET 4 - 画面下のボタン（フッター）のブラウザテスト（Ver.2.1.0、Playwright）
 *   node tests/e2e-footer.js [webkit|chromium] [出力フォルダ]
 * スマートフォン縦では、対戦のリザルト・ステージ詳細・ミッションリザルトのボタンが
 * スクロールしても画面の下に固定され、本文の最後がボタンに隠れないことを確認する。ほかの画面サイズでは固定しない。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
let checks = 0;
let failures = 0;
function check(c, m) { checks++; if (!c) { failures++; console.log('    FAIL: ' + m); } }

const SIZES = [['phone', 390, 844], ['phone-bars', 390, 664], ['phone-small', 360, 600], ['ipad', 820, 1180], ['phone-landscape', 844, 390]];

async function measure(page, scroller, footer) {
  return page.evaluate(async (a) => {
    const sc = document.querySelector(a.scroller);
    const f = document.querySelector(a.footer);
    const wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const box = () => { const r = f.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
    sc.scrollTop = 0; await wait();
    const at0 = box();
    sc.scrollTop = 1e6; await wait();
    const atEnd = box();
    const body = f.parentElement.querySelector(':scope > .res-body');
    const prev = Array.from((body || f.parentElement).children).filter((e) => e !== f);
    const lastBottom = Math.max.apply(null, prev.map((e) => e.getBoundingClientRect().bottom));
    const btns = Array.from(f.querySelectorAll('.btn')).map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), fit: b.scrollWidth <= b.clientWidth + 1 }; });
    const clipped = prev.filter((e) => e.scrollHeight > e.clientHeight + 2 && getComputedStyle(e).overflowY !== 'visible').map((e) => e.className);
    return { at0, atEnd, lastBottom, clipped, btns, scrolls: sc.scrollHeight > sc.clientHeight + 1, sideways: sc.scrollWidth > sc.clientWidth + 1, H: innerHeight, W: innerWidth };
  }, { scroller, footer });
}
function checkFooter(m, L, fixed) {
  if (fixed) {
    check(Math.abs(m.at0.bottom - m.H) < 1.5 && Math.abs(m.atEnd.bottom - m.H) < 1.5, L + 'fixed at the bottom ' + JSON.stringify([m.at0, m.atEnd, m.H]));
    check(m.at0.left < 1 && m.at0.right > m.W - 1, L + 'full width');
    check(m.lastBottom <= m.atEnd.top + 1, L + 'content not hidden at the end ' + m.lastBottom + ' / ' + m.atEnd.top);
    check(m.at0.bottom - m.at0.top < 190, L + 'footer height ' + (m.at0.bottom - m.at0.top));
  } else if (m.scrolls) check(m.at0.bottom > m.H + 1 || m.atEnd.bottom !== m.at0.bottom, L + 'not fixed');
  check(m.clipped.length === 0, L + 'content clipped: ' + m.clipped.join());
  check(!m.sideways, L + 'no sideways scroll');
  check(m.btns.every((b) => b.fit), L + 'labels fit ' + JSON.stringify(m.btns));
}
const grid = (b) => new Set(b.map((x) => x.y)).size + 'x' + new Set(b.map((x) => x.x)).size;

async function run(browser, [name, w, h]) {
  const L = name + ': ';
  const fixed = w <= 600;
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })));
  await page.goto(URL);
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${engineName}-${name}-footer-${n}.png`) });

  // ステージ詳細（1対1・3人・タッグ戦）
  await page.evaluate(() => {
    S4.App.mode = 'mission';
    S4.MissionMode.app = S4.App;
    const s = S4.MissionStore.ensure();
    s.prologueSeen = true;
    for (let i = 1; i <= 17; i++) { const r = S4.Mission.emptyRecord(); r.missions.win = true; s.stages[i] = r; }
    S4.MissionStore.markCelebrations(['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock']);
  });
  for (const id of [1, 3, 9]) {
    await page.evaluate((i) => S4.MissionMode.openDetail(i), id);
    await page.waitForTimeout(350);
    checkFooter(await measure(page, '#screen-mission-detail', '.md-foot'), L + 'detail ' + id + ' ', fixed);
    if (id === 9) { await page.evaluate(() => { document.querySelector('#screen-mission-detail').scrollTop = 0; }); await shot('detail'); }
  }
  // ミッションリザルト
  const result = (stage, won, story) => page.evaluate((a) => {
    const st = S4.Mission.stage(a.stage);
    const ev = { won: a.won, missions: { win: a.won, defense: a.won, special: false }, conditions: { win: a.won, defense: a.won, special: false }, stats: { attacks: 5, hits: 4, maxCombo: 2, pairs: 1, knockouts: 1 }, remaining: 3, remainingCards: 3, turns: 8 };
    const p = S4.MissionStore.progress();
    const outcome = { ev, before: p, after: p, newMissions: {}, newStars: 0, bestUpdated: [], saved: true, diff: { newStages: [], newStories: a.story ? ['stage01'] : [], newItems: [], rankUp: null } };
    const noop = () => {};
    S4.MissionUI.renderResult(st, { result: null }, outcome, {}, { onStory: noop, onNext: noop, onRetry: noop, onSelect: noop, onTitle: noop, onEnding: noop });
    S4.App.show('mission-result');
  }, { stage, won, story });
  await result(1, true, false);
  await page.waitForTimeout(350);
  let m = await measure(page, '#screen-mission-result', '.mr-actions');
  checkFooter(m, L + 'win ', fixed);
  check(m.btns.map((b) => b.t).join('|') === '次のステージ ▶|もう一度挑戦|ステージ選択|タイトル' && grid(m.btns) === '2x2', L + '4 buttons 2x2 ' + JSON.stringify(m.btns));
  await page.evaluate(() => { document.querySelector('#screen-mission-result').scrollTop = 0; });
  await shot('mission-result');
  await result(1, true, true);
  m = await measure(page, '#screen-mission-result', '.mr-actions');
  checkFooter(m, L + 'win+story ', fixed);
  check(m.btns.length === 5 && m.btns[0].t === 'ストーリーを読む' && m.btns[0].w > m.btns[1].w * 1.8 && grid(m.btns) === '3x2', L + 'story button on top ' + JSON.stringify(m.btns));
  await result(1, false, false);
  checkFooter(await measure(page, '#screen-mission-result', '.mr-actions'), L + 'lose ', fixed);

  // 対戦のリザルト（2人・3人・タッグ戦）：対戦をエンジンで最後まで進め（毎回正解する）、本物のリザルトを描画する
  for (const n of [2, 3, 4]) {
    const phase = await page.evaluate((c) => {
      const P = S4.GAME_PHASE;
      S4.App.goTitle();
      S4.App.goSetup('cpu');
      S4.App.settings.playerCount = c;
      const players = S4.buildLineup(S4.App.settings);
      const g = new S4.Game({ playerCount: c, difficulty: 'basic', players: players, names: players.map((x) => x.name), firstPlayer: 0 });
      g.players.forEach((x, k) => g.setHand(k, [1, 3, 5, 8]));
      g.rule = Object.assign({}, g.rule, { firstTurnNoCombo: false }); // 1Pが1ターンで全員を当てて勝つため、3人対戦の先攻の制限（2.4.1）を外す
      g.startBattle();
      for (let k = 0; k < 500 && g.phase !== P.GAME_OVER; k++) {
        if (g.phase === P.TURN_START) g.beginTurn();
        else if (g.phase === P.MEMORY_FIRST || g.phase === P.MEMORY_SECOND) g.flipCenter(g.getLegalMemorySlots()[0]);
        else if (g.phase === P.MEMORY_RESULT) g.resolveMemory();
        else if (g.phase === P.ATTACK_TARGET) {
          const t = g.players.findIndex((x, pi) => x.hand.some((card, ci) => g.canTarget(pi, ci)));
          g.selectTarget(t, g.players[t].hand.findIndex((card, ci) => g.canTarget(t, ci)));
        } else if (g.phase === P.ATTACK_NUMBER) {
          const t = g.turn.target;
          g.selectNumber(g.players[t.playerIndex].hand[t.cardIndex].value);
          g.confirmAttack();
        } else if (g.phase === P.ATTACK_RESULT) g.proceedAfterAttack();
        else if (g.phase === P.COMBO_CHOICE) g.continueAttack();
        else return g.phase;
      }
      const noop = () => {};
      S4.UI.renderResult(g, { onAgain: noop, onSetup: noop, onTitle: noop }, { solo: false });
      S4.App.show('result');
      return g.phase;
    }, n);
    check(phase === 'game_over', L + n + 'p finished ' + phase);
    await page.waitForTimeout(350);
    const r = await measure(page, fixed ? '.res-body' : '#result-inner', '.res-actions');
    checkFooter(r, L + 'result ' + n + 'p ', fixed);
    check(r.btns.map((b) => b.t).join('|') === 'もう一度対戦する|対戦設定に戻る|タイトルに戻る', L + 'result buttons');
    await page.evaluate(() => { document.querySelector('#result-inner').scrollTop = 0; document.querySelector('.res-body').scrollTop = 0; });
    if (n !== 4) await shot('result-' + n + 'p');
    // 3～4人の成績表：一番長い名前でも、どの席の向きでも、横スクロールせずに収まる（2.3.2）
    if (n > 2) {
      const sizes = name === 'phone-landscape' ? [[844, 390], [667, 375], [568, 320], [932, 430], [960, 540]] : [[w, h]];
      for (const [sw, sh] of sizes) {
        await page.setViewportSize({ width: sw, height: sh });
        await page.waitForTimeout(200);
        for (let k = 0; k < 4; k++) {
          const t = await page.evaluate(() => {
            document.querySelectorAll('.rt-th-name').forEach((e) => { e.textContent = 'ファントム②'; });
            const x = document.querySelector('.res-table-wrap');
            return { rot: document.getElementById('result-inner').dataset.rot, over: x.scrollWidth - x.clientWidth,
              cut: Array.from(x.querySelectorAll('th, td')).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) };
          });
          check(t.over <= 0 && !t.cut.length, L + n + 'p result table fits ' + sw + 'x' + sh + ' ' + JSON.stringify(t));
          if (n === 4 && sw === 844 && Number(t.rot) === 90) {
            await page.evaluate(() => document.querySelector('.res-table-wrap').scrollIntoView({ block: 'center', inline: 'center' }));
            await shot('result-4p-table-rot90');
          }
          await page.evaluate(() => document.querySelector('.res-rotate[data-rotate="right"]').click());
        }
      }
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(200);
    }
    if (!fixed) continue;
    // 向きを変えても、見ている人から見た下側に固定される
    await page.evaluate(() => { const b = document.querySelector('.res-rotate[data-rotate="right"]') || document.querySelector('.res-rotate'); b.click(); document.querySelector('.res-body').scrollTop = 0; });
    await page.waitForTimeout(200);
    const q = await page.evaluate(() => { const b = document.querySelector('.res-actions').getBoundingClientRect(); return { rot: document.getElementById('result-inner').dataset.rot, l: b.left, t: b.top, r: b.right, b: b.bottom, W: innerWidth, H: innerHeight }; });
    if (n === 2) check(q.rot === '180' && Math.abs(q.t) < 1.5, L + 'rotated 180 ' + JSON.stringify(q));
    else check(q.rot === '90' && Math.abs(q.l) < 1.5 && q.r < q.W / 2, L + 'rotated 90 ' + JSON.stringify(q));
    if (n === 3) await shot('result-rot90');
    // 回転したままスクロールしても動かず、本文の最後まで読める
    const e = await page.evaluate(async () => {
      const sc = document.querySelector('.res-body'); const f = document.querySelector('.res-actions');
      const a = f.getBoundingClientRect(); sc.scrollTop = 1e6;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = f.getBoundingClientRect(); const l = sc.lastElementChild.getBoundingClientRect();
      const x = b.left + b.width / 2; const y = b.top + b.height / 2;
      return { moved: Math.abs(a.left - b.left) + Math.abs(a.top - b.top), l: l.left, t: l.top, fr: b.right, fb: b.bottom, hit: f.contains(document.elementFromPoint(x, y)) };
    });
    check(e.moved < 1 && e.hit && (n === 2 ? e.t >= e.fb - 1 : e.l >= e.fr - 1), L + 'rotated and scrolled ' + JSON.stringify(e));
  }
  check(errors.length === 0, L + 'no errors ' + errors.slice(0, 2).join(' | '));
}

(async () => {
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  for (const s of SIZES) {
    try { await run(browser, s); } catch (e) { failures++; console.log('    ERROR ' + s[0] + ': ' + (e && e.stack || e)); }
  }
  await browser.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
