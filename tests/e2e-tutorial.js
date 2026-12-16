/* SECRET 4 - チュートリアルモードのブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-tutorial.js [webkit|chromium] [出力フォルダ]
 *   （E2E_ONLY=ipad-portrait,pc のように指定すると、対象の画面サイズを絞れる）
 *
 * 5種類の画面サイズで、次の内容を確認する。
 *   - 初回起動の案内（はじめて遊ぶ人へ）：「あとで遊ぶ」で記録され、再読み込みしても再表示されないこと
 *   - あそびかたのチュートリアルボタン（クリア前後の表示）・導入画面の「もどる」で開始した画面へ戻ること
 *   - 最初から最後までの進行（光っている場所・つぎへ だけを実際にクリックする）
 *       光っている場所が説明パネルに隠れていないこと・実際にクリックできること
 *       指定以外の操作（手札選択・場札）が受け付けられず、状態が変わらないこと
 *       つぎへ のダブルクリックで2ステップ進まないこと・途中の画面サイズ変更
 *       ピコのアドバイスの表示・STEPの表示（1～7）・BGMの曲（setup → battle → climax → result）
 *       勝利演出が MIRACLE WIN で、クリア画面（TUTORIAL CLEAR！・学んだこと・ボタン）が表示されること
 *   - 保存：secret4.tutorial.v1 だけが変わり、通常の設定・ミッションの記録が変わらないこと
 *   - クリア画面の「CPU対戦に挑戦する」：2人・初心者ルール・Lv.1 の対戦設定（自動で始まらない・保存済みの設定は変わらない）
 *   - 3人・4人のルール（あそびかたの項目を開く）
 *   - 終了の確認（練習を続ける／終了する → 開始した画面へ）・対戦中のMENU（文言・最初からやり直す）
 *   - 続けられない場合の案内（最初からやり直す）
 *   - コンソールエラーがないこと
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

const ONLY = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null;
const VIEWPORTS_ALL = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, shots: true },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, shots: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true, shots: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true, shots: true },
  { name: 'pc', width: 1440, height: 900, touch: false, shots: true }
];
const VIEWPORTS = ONLY ? VIEWPORTS_ALL.filter((v) => ONLY.indexOf(v.name) >= 0) : VIEWPORTS_ALL;
const TUT_KEY = 'secret4.tutorial.v1';
const OTHER_KEYS = ['secret4.settings.v1', 'secret4.mission.v2'];

let failures = 0;
let checks = 0;
const printed = new Set();
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    if (!printed.has(msg)) console.log('    FAIL: ' + msg);
    printed.add(msg);
  }
}

const storage = (page) => page.evaluate((k) => localStorage.getItem(k), TUT_KEY);
const others = (page) => page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), OTHER_KEYS);
const activeScreen = (page) => page.evaluate(() => (document.querySelector('.screen.is-active') || {}).id);
const stepIndex = (page) => page.evaluate(() => (S4.App.tutorial ? S4.App.tutorial.index : -1));

/** 画面の状態（つぎへ・光っている場所・パネル） */
function readState(page) {
  return page.evaluate(() => {
    const vis = (e) => !!e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]');
    const next = document.querySelector('.tp-next');
    const targets = Array.from(document.querySelectorAll('.tut-target')).filter(vis);
    const panel = document.getElementById('tut-panel');
    const g = S4.App.game;
    const ctrl = S4.App.tutorial;
    return {
      screen: (document.querySelector('.screen.is-active') || {}).id,
      next: vis(next) && !next.disabled,
      targets: targets.length,
      panel: vis(panel),
      modal: !!document.querySelector('.modal-backdrop:not([hidden]), .modal-box'),
      lesson: panel ? panel.dataset.lesson : null,
      stepText: panel ? (panel.querySelector('.tp-step') || {}).textContent : null,
      text: panel ? (panel.querySelector('.tp-text') || {}).textContent : null,
      phase: g ? g.phase : null,
      stepId: ctrl && ctrl.current() ? ctrl.current().id : null,
      winBtn: vis(document.querySelector('.tut-clear-btn'))
    };
  });
}

/** 光っている場所：パネルと重ならず、中心をクリックすると自分（またはその中）に当たるか */
function targetGeometry(page) {
  return page.evaluate(() => {
    const vis = (e) => !!e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
    const t = Array.from(document.querySelectorAll('.tut-target')).filter(vis)[0];
    const panel = document.getElementById('tut-panel');
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const p = panel && vis(panel) ? panel.getBoundingClientRect() : null;
    const overlap = p ? Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left)) * Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top)) : 0;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      overlap: overlap,
      inView: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hits: !!hit && (hit === t || t.contains(hit)),
      w: r.width,
      h: r.height
    };
  });
}

async function newPage(browser, vp, seen) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: false });
  const page = await ctx.newPage();
  // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  if (seen) {
    await page.addInitScript((k) => {
      if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false }));
    }, TUT_KEY);
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#screen-title.is-active');
  return { ctx, page, errors };
}

async function openHowtoTutorial(page) {
  await page.locator('.title-btn[data-menu="howto"]').click();
  await page.waitForSelector('#screen-howto.is-active');
  await page.waitForSelector('.howto-tut-btn');
}

/**
 * 光っている場所・つぎへ を順にクリックして進める。stop(state) が true を返したら止まる。
 * hooks.onState(state) は毎回呼ばれる（確認用）。
 */
async function drive(page, label, stop, hooks) {
  hooks = hooks || {};
  const t0 = Date.now();
  let actions = 0;
  let idle = 0;
  while (Date.now() - t0 < 240000) {
    const st = await readState(page);
    if (stop(st)) return { ok: true, actions, st };
    if (hooks.onState && (await hooks.onState(st))) continue; // 確認で操作した → 状態を読み直す
    if (st.modal) { await page.waitForTimeout(100); continue; }
    if (st.next) {
      try {
        await page.locator('.tp-next').click({ timeout: 3000 });
      } catch (e) {
        continue; // 直前に状態が変わった
      }
      actions++;
      idle = 0;
      continue;
    }
    if (st.targets) {
      const geo = await targetGeometry(page);
      if (geo) {
        check(geo.overlap < 1, label + 'target not covered by the panel (' + st.stepId + ')');
        check(geo.inView, label + 'target inside the screen (' + st.stepId + ')');
        check(geo.hits, label + 'target clickable at its center (' + st.stepId + ')');
        if (hooks.onTarget) await hooks.onTarget(st);
      }
      try {
        await page.locator('.tut-target').filter({ visible: true }).first().click({ timeout: 4000 });
      } catch (e) {
        // 直前に表示が変わった場合があるため、状態を読み直して1回だけやり直す（同じステップで2回失敗したら不具合として扱う）
        const again = await readState(page);
        if (again.stepId !== st.stepId || !again.targets) { idle = 0; continue; }
        try {
          await page.locator('.tut-target').filter({ visible: true }).first().click({ timeout: 4000 });
          console.log('    note: ' + label + 'click retried at ' + st.stepId + ' (' + e.message.split('\n')[0] + ')');
        } catch (e2) {
          check(false, label + 'click target ' + st.stepId + ': ' + e2.message);
          return { ok: false, actions, st };
        }
      }
      actions++;
      idle = 0;
      continue;
    }
    idle++;
    await page.waitForTimeout(120);
  }
  check(false, label + 'tutorial did not finish in time');
  return { ok: false, actions, st: await readState(page) };
}

async function runViewport(browser, vp) {
  const label = `[${engineName} ${vp.name}] `;
  // 画面切り替えのアニメーション（0.25秒）が終わってから撮影する
  const shot = async (page, name) => {
    if (!vp.shots) return;
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-tutorial-${name}.png`) });
  };
  console.log(label + 'start');

  /* ---------- 1. 初回起動の案内 ---------- */
  {
    const { ctx, page, errors } = await newPage(browser, vp, false);
    await page.waitForSelector('.tut-offer', { timeout: 5000 });
    const txt = await page.locator('.tut-offer').textContent();
    check(txt.indexOf('はじめて遊ぶ人へ') >= 0, label + 'offer title');
    check(await page.locator('.tut-offer-play').textContent() === 'チュートリアルで遊ぶ', label + 'offer play button');
    check(await page.locator('.tut-offer-later').textContent() === 'あとで遊ぶ', label + 'offer later button');
    check(await page.locator('.title-btn').count() === 6, label + 'no new title button');
    await shot(page, '01-offer');
    const before = await others(page);
    await page.locator('.tut-offer-later').click();
    await page.waitForTimeout(300);
    check(await page.locator('.tut-offer').count() === 0, label + 'offer closed');
    const s = JSON.parse(await storage(page));
    check(s.introSeen === true && s.completed === false && s.schemaVersion === 1, label + 'later → introSeen saved');
    check(Object.keys(s).sort().join() === 'completed,introSeen,schemaVersion', label + 'tutorial storage holds only the 3 keys');
    await page.reload();
    await page.waitForSelector('#screen-title.is-active');
    await page.waitForTimeout(500);
    check(await page.locator('.tut-offer').count() === 0, label + 'offer not shown again after reload');
    check(JSON.stringify(await others(page)) === JSON.stringify(before), label + 'other storage untouched by offer');
    check(await page.evaluate(() => S4.App.prefs.bgmEnabled) === false, label + 'BGM stays OFF');

    // 「チュートリアルで遊ぶ」：導入画面が開く
    await page.evaluate((k) => localStorage.removeItem(k), TUT_KEY);
    await page.reload();
    await page.waitForSelector('.tut-offer', { timeout: 5000 });
    await page.locator('.tut-offer-play').click();
    await page.waitForSelector('#screen-tutorial.is-active .tut-start');
    check(JSON.parse(await storage(page)).introSeen === true, label + 'play → introSeen saved');
    await shot(page, '02-intro');
    const intro = await page.locator('#screen-tutorial').textContent();
    check(intro.indexOf('はじめてのシークレット4') >= 0 && intro.indexOf('練習相手') >= 0, label + 'intro texts');
    // 導入画面の「もどる」→ タイトルへ
    await page.locator('#screen-tutorial .tut-actions .btn').last().click();
    await page.waitForSelector('#screen-title.is-active');
    check(!(await page.evaluate(() => document.getElementById('app').classList.contains('tut-on'))), label + 'panel off after leaving intro');
    check(errors.length === 0, label + 'no console errors (offer): ' + errors.join(' / '));
    await ctx.close();
  }

  /* ---------- 2. 通し：あそびかた → チュートリアル → クリア ---------- */
  {
    const { ctx, page, errors } = await newPage(browser, vp, true);
    await page.evaluate(() => S4.App.setPref({ cpuSpeed: 'fast' }));
    const keysBefore = await others(page);
    await openHowtoTutorial(page);
    check((await page.locator('.howto-tut-btn').textContent()).indexOf('はじめての人におすすめ！') >= 0, label + 'howto state before clear');
    const order = await page.evaluate(() => {
      const t = document.getElementById('howto-tutorial');
      const c = document.getElementById('howto-cats');
      return !t.hidden && !!(t.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(order, label + 'tutorial button above the categories');
    check(await page.locator('.howto-cat').count() === 6, label + '6 howto categories');
    await shot(page, '03-howto');
    // 導入画面の「もどる」→ あそびかたへ
    await page.locator('.howto-tut-btn').click();
    await page.waitForSelector('#screen-tutorial.is-active .tut-start');
    await page.locator('#screen-tutorial .tut-actions .btn').last().click();
    await page.waitForSelector('#screen-howto.is-active');
    await page.locator('.howto-tut-btn').click();
    await page.waitForSelector('#screen-tutorial.is-active .tut-start');
    check((await page.evaluate(() => S4.BGM.getState().desired)) === 'setup', label + 'intro BGM = setup');
    await page.locator('.tut-start').click();
    await page.waitForSelector('#screen-hand.is-active');

    const seenLessons = new Set();
    const bgm = new Set();
    let handWrongDone = false;
    let fieldWrongDone = false;
    let dblDone = false;
    let backDone = false;
    let resized = false;
    let handShot = false;
    let battleShot = false;
    let deduceShot = false;
    let climaxSeen = false;
    const res = await drive(page, label, (st) => st.screen === 'screen-tutorial-clear' || st.winBtn, {
      onState: async (st) => {
        if (st.lesson) seenLessons.add(st.lesson);
        if (st.panel) {
          check(/^STEP [1-7] \/ 7$/.test((st.stepText || '').trim()), label + 'step label ' + st.stepText);
          check(!!st.text && st.text.length > 0, label + 'advice text shown');
        }
        if (st.screen === 'screen-battle') {
          const s = await page.evaluate(() => ({ d: S4.BGM.getState().desired, c: !!(S4.App.battle && S4.App.battle.climax) }));
          bgm.add(s.d);
          if (s.c) climaxSeen = true;
        }
        if (st.screen === 'screen-hand' && st.next && !handShot) { handShot = true; await shot(page, '04-hand'); }
        if (st.stepId === 't7-q' && st.next && !deduceShot) { deduceShot = true; await page.waitForTimeout(300); await shot(page, '07-deduce'); }
        // つぎへ のダブルクリック：1ステップだけ進む
        if (!dblDone && st.next && st.screen === 'screen-battle' && st.stepId === 't1-rule') {
          dblDone = true;
          const i0 = await stepIndex(page);
          await page.locator('.tp-next').dblclick();
          await page.waitForTimeout(400);
          const i1 = await stepIndex(page);
          check(i1 === i0 + 1, label + 'double-click つぎへ advances one step (' + i0 + '→' + i1 + ')');
          return true;
        }
        // もどる（Ver.2.1.0）：同じ場面の1つ前の説明に戻る。戻った説明でも「つぎへ」で進める
        if (!backDone && dblDone && st.next && st.screen === 'screen-battle') {
          const b = await page.evaluate(() => { const e = document.querySelector('.tp-back'); return { vis: !!e && !e.closest('[hidden]') && e.offsetParent !== null, en: !!e && !e.disabled }; });
          if (b.vis && b.en) {
            backDone = true;
            const i0 = await stepIndex(page);
            const t0 = st.text;
            await page.locator('.tp-back').click();
            await page.waitForTimeout(300);
            const i1 = await stepIndex(page);
            const t1 = await page.evaluate(() => document.querySelector('.tp-text').textContent);
            check(i1 === i0 - 1 && t1 !== t0, label + 'もどる shows the previous explanation (' + i0 + '→' + i1 + ')');
            const geo = await page.evaluate(() => { const bk = document.querySelector('.tp-back').getBoundingClientRect(); const nx = document.querySelector('.tp-next').getBoundingClientRect(); return { left: bk.right <= nx.left + 1, w: bk.width }; });
            check(geo.left && geo.w > 0, label + 'もどる is placed left of つぎへ');
            return true;
          }
        }
        return false;
      },
      onTarget: async (st) => {
        // 手札選択：指定以外の数字をタップしても選ばれない
        if (!handWrongDone && st.screen === 'screen-hand' && st.stepId === 'hand-pick-2') {
          handWrongDone = true;
          await page.locator('.hs-card[aria-label="♠8"]').click();
          await page.waitForTimeout(200);
          check(await page.locator('.hs-card[aria-label="♠8"]').getAttribute('aria-pressed') === 'false', label + 'wrong hand card not selected');
          check(await stepIndex(page) === await page.evaluate(() => S4.App.tutorial.steps.findIndex((s) => s.id === 'hand-pick-2')), label + 'wrong hand tap keeps the step');
        }
        // 場札：指定以外の場札をタップしても状態が変わらない・案内が出る
        if (!fieldWrongDone && st.screen === 'screen-battle' && st.stepId === 't1-flip1') {
          fieldWrongDone = true;
          if (!battleShot) { battleShot = true; await shot(page, '05-battle-target'); }
          const before = await page.evaluate(() => JSON.stringify({ p: S4.App.game.phase, l: S4.App.game.publicLog.length, f: S4.App.game.center.map((c) => !!c.faceUp), i: S4.App.tutorial.index }));
          await page.evaluate(() => {
            const el = Array.from(document.querySelectorAll('[data-action="center"]')).find((e) => !e.classList.contains('tut-target'));
            el.click();
          });
          await page.waitForTimeout(250);
          const hint = await page.locator('.field-hint').count();
          const after = await page.evaluate(() => JSON.stringify({ p: S4.App.game.phase, l: S4.App.game.publicLog.length, f: S4.App.game.center.map((c) => !!c.faceUp), i: S4.App.tutorial.index }));
          check(before === after, label + 'wrong field tap changes nothing');
          check(hint === 1, label + 'wrong field tap shows a hint');
          await shot(page, '06-wrong-hint');
          // 画面サイズを変えても、光っている場所が隠れない
          if (!resized) {
            resized = true;
            await page.setViewportSize({ width: vp.height, height: vp.width });
            await page.waitForTimeout(400);
            const g = await targetGeometry(page);
            check(!!g && g.overlap < 1 && g.hits, label + 'target ok after resize');
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(400);
          }
        }
      }
    });
    check(res.ok, label + 'reached the end');
    check(handWrongDone && fieldWrongDone && dblDone, label + 'restriction checks ran');
    check(['1', '2', '3', '4', '5', '6', '7'].every((l) => seenLessons.has(l)), label + 'all 7 steps shown: ' + Array.from(seenLessons).join(','));
    check(bgm.has('battle'), label + 'battle BGM');
    check(climaxSeen && bgm.has('climax'), label + 'FINAL PHASE / climax BGM');

    if (res.ok) {
      // 勝利演出：MIRACLE WIN・クリア画面へ
      await page.waitForSelector('.tut-clear-btn', { state: 'visible', timeout: 20000 });
      const win = await page.evaluate(() => ({
        main: S4.App.battle && S4.App.battle.winInfo && S4.App.battle.winInfo.main,
        winner: S4.App.game.result && S4.App.game.result.winnerId,
        matched: S4.App.game.players.map((p) => p.hand.filter((c) => c.faceUp).length),
        text: document.querySelector('.tut-clear-btn').textContent
      }));
      check(win.main === 'miracle', label + 'MIRACLE WIN (' + win.main + ')');
      check(win.winner === 0, label + 'YOU win');
      check(win.text.indexOf('クリア画面へ') >= 0, label + 'win button label');
      check(!(await page.locator('.tp-next').isVisible()), label + 'つぎへ hidden after the last explanation');
      check((await page.locator('.tp-do').textContent()).indexOf('クリア画面へ') >= 0, label + 'panel points to the clear button');
      await shot(page, '08-win');
      await page.locator('.tut-clear-btn').click();
      await page.waitForSelector('#screen-tutorial-clear.is-active');
      await page.waitForTimeout(400);
      const clear = await page.locator('#screen-tutorial-clear').textContent();
      check(clear.indexOf('TUTORIAL CLEAR！') >= 0, label + 'clear title');
      check(clear.indexOf('学んだこと') >= 0, label + 'learned list');
      for (const b of ['CPU対戦に挑戦する', '名探偵への道へ', 'もう一度練習する', 'タイトルに戻る', '3人対戦のルール', '4人対戦（タッグ戦）のルール']) {
        check(clear.indexOf(b) >= 0, label + 'clear button ' + b);
      }
      check(!(await page.evaluate(() => document.getElementById('app').classList.contains('tut-on'))), label + 'panel hidden on clear');
      check((await page.evaluate(() => S4.BGM.getState().desired)) === 'result', label + 'clear BGM = result');
      await shot(page, '09-clear');
      const s = JSON.parse(await storage(page));
      check(s.completed === true && s.introSeen === true, label + 'completed saved');
      check(JSON.stringify(await others(page)) === JSON.stringify(keysBefore), label + 'settings / mission storage untouched');

      // 4人対戦のルール → あそびかたの項目
      await page.locator('.tut-howto-tag').click();
      await page.waitForSelector('#screen-howto.is-active');
      check(await page.locator('#howto-view').isVisible(), label + 'tag rules opened directly');
      await page.locator('#howto-close2').click();
      check((await page.locator('.howto-tut-btn').textContent()).indexOf('クリア済み・もう一度練習する') >= 0, label + 'howto state after clear');
      await shot(page, '10-howto-done');

      // もう一度練習する → クリアは消えない。クリア画面の「CPU対戦に挑戦する」
      await page.locator('.howto-tut-btn').click();
      await page.waitForSelector('#screen-tutorial.is-active .tut-start');
      check(JSON.parse(await storage(page)).completed === true, label + 'replay keeps completion');
      await page.locator('.tut-start').click();
      await page.waitForSelector('#screen-hand.is-active');
      // 2回目は通さず、クリア画面を直接開いて「CPU対戦に挑戦する」を確認
      await page.evaluate(() => S4.App.goTitle());
      await page.waitForSelector('#screen-title.is-active');
      check(!(await page.evaluate(() => document.getElementById('app').classList.contains('tut-on'))), label + 'panel off on title');
      await page.evaluate(() => { S4.App.mode = 'tutorial'; S4.TutorialUI.renderClear({ onCpu: () => S4.App.goCpuFromTutorial(), onMission: () => {}, onAgain: () => {}, onTitle: () => {}, onHowto: () => {} }); S4.App.show('tutorial-clear'); });
      const settingsBefore = await page.evaluate(() => localStorage.getItem('secret4.settings.v1'));
      await page.locator('.tut-clear-act').first().click();
      await page.waitForSelector('#screen-setup.is-active');
      check(await page.locator('#setup-title').textContent() === 'CPU対戦 設定', label + 'CPU setup opened');
      check(await page.locator('.seg-count[data-count="2"]').evaluate((b) => b.classList.contains('is-selected')), label + 'preset 2 players');
      check(await page.locator('#setup-difficulty [data-difficulty="beginner"]').evaluate((b) => b.classList.contains('is-selected')), label + 'preset beginner');
      check(await page.locator('.player-row[data-player="1"] .lv-btn[data-level="1"]').evaluate((b) => b.classList.contains('is-selected')), label + 'preset Lv.1');
      check(await page.evaluate(() => localStorage.getItem('secret4.settings.v1')) === settingsBefore, label + 'saved settings not overwritten');
      await page.waitForTimeout(500);
      check(await activeScreen(page) === 'screen-setup', label + 'CPU battle not auto-started');
      await shot(page, '11-cpu-setup');
    }
    check(errors.length === 0, label + 'no console errors (play): ' + errors.join(' / '));
    await ctx.close();
  }

  /* ---------- 3. 終了の確認・MENU・続けられない場合 ---------- */
  {
    const { ctx, page, errors } = await newPage(browser, vp, true);
    await page.evaluate(() => S4.App.setPref({ cpuSpeed: 'fast' }));
    await openHowtoTutorial(page);
    await page.locator('.howto-tut-btn').click();
    await page.locator('.tut-start').click();
    await page.waitForSelector('#screen-hand.is-active');
    await page.waitForSelector('.tp-quit', { state: 'visible' });
    // 終了 → 練習を続ける
    await page.locator('.tp-quit').click();
    await page.waitForSelector('.modal-box');
    const msg = await page.locator('.modal-box').textContent();
    check(msg.indexOf('チュートリアルを終了しますか？') >= 0 && msg.indexOf('次に遊ぶときは、最初からになります。') >= 0, label + 'quit confirm text');
    await shot(page, '12-quit-confirm');
    await page.locator('.modal-box .btn', { hasText: '練習を続ける' }).click();
    await page.waitForTimeout(300);
    check(await activeScreen(page) === 'screen-hand', label + 'continue keeps the tutorial');
    // 終了する → あそびかたへ
    await page.locator('.tp-quit').click();
    await page.locator('.modal-box .btn', { hasText: '終了する' }).click();
    await page.waitForSelector('#screen-howto.is-active');
    check(!(await page.evaluate(() => document.getElementById('app').classList.contains('tut-on'))), label + 'panel off after quit');
    check(await page.evaluate(() => S4.App.tutorial) === null, label + 'controller disposed after quit');

    // 対戦画面まで進めて MENU
    await page.locator('.howto-tut-btn').click();
    await page.locator('.tut-start').click();
    await page.waitForSelector('#screen-hand.is-active');
    const r = await drive(page, label + 'menu ', (st) => st.screen === 'screen-battle' && st.stepId === 't1-flip1' && st.targets > 0);
    check(r.ok, label + 'reached battle for MENU');
    await page.locator('.menu-btn').first().click();
    await page.waitForSelector('.menu-list');
    const items = await page.locator('.menu-list .menu-item').allTextContents();
    check(items.join('|') === '練習に戻る|最初からやり直す|チュートリアルを終了する|サウンド・演出設定', label + 'MENU items: ' + items.join('|'));
    await shot(page, '13-menu');
    // 練習に戻る
    await page.locator('.menu-list .menu-item').first().click();
    await page.waitForTimeout(300);
    check(await activeScreen(page) === 'screen-battle', label + 'back to practice');
    // チュートリアルを終了する → 練習を続ける → MENUへ戻る
    await page.locator('.menu-btn').first().click();
    await page.locator('.menu-title').click();
    const m2 = await page.locator('.modal-box').textContent();
    check(m2.indexOf('チュートリアルを終了しますか？') >= 0, label + 'menu quit confirm');
    await page.locator('.modal-box .btn', { hasText: '練習を続ける' }).click();
    await page.waitForSelector('.menu-list');
    // 最初からやり直す → 導入画面
    await page.locator('.menu-restart').click();
    await page.locator('.modal-box .btn-danger').click();
    await page.waitForSelector('#screen-tutorial.is-active .tut-start');
    check(await page.evaluate(() => S4.App.battle === null || S4.App.battle === undefined || S4.App.battle.destroyed), label + 'battle destroyed on restart');

    // 続けられない場合の案内
    await page.locator('.tut-start').click();
    await page.waitForSelector('#screen-hand.is-active');
    const r2 = await drive(page, label + 'err ', (st) => st.screen === 'screen-battle' && st.stepId === 't1-flip1' && st.targets > 0);
    check(r2.ok, label + 'reached battle for error');
    await page.evaluate(() => { console.error = () => {}; S4.App.tutorial.reject('e2e'); });
    await page.waitForSelector('.tut-error');
    const em = await page.locator('.tut-error').textContent();
    check(em.indexOf('チュートリアルを続けられませんでした。最初からやり直してください。') >= 0, label + 'error dialog text');
    await shot(page, '14-error');
    await page.locator('.tut-err-again').click();
    await page.waitForSelector('#screen-tutorial.is-active .tut-start');
    check(errors.length === 0, label + 'no console errors (menu): ' + errors.join(' / '));
    await ctx.close();
  }
  console.log(label + 'done');
}

(async () => {
  const browserType = engineName === 'chromium' ? chromium : webkit;
  const browser = await browserType.launch();
  try {
    for (const vp of VIEWPORTS) await runViewport(browser, vp);
  } catch (e) {
    failures++;
    console.log('ERROR', e);
  } finally {
    await browser.close();
  }
  console.log(`${engineName}: ${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
})();
