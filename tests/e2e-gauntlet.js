/* SECRET 4 - 勝ち抜きバトル（Ver.2.3.1）のブラウザテスト（Playwright）
 *
 *   node tests/e2e-gauntlet.js [webkit|chromium] [出力フォルダ]
 *
 *   1. 解放：STAGE EX をクリアするまで「⚔」は出ない。CPU対戦の設定だけに、スピーカーの左に出る（みんなで対戦には出ない）
 *   2. 確認：「推理力と運で優勝を目指せ！…」いいえで閉じる／はいで抽選の画面へ
 *   3. 抽選：裏向き6枚。めくったカードは表向きで残り、同じカードはめくれない。枚数をめくると開始ボタン
 *   4. 4連勝の通し（実際の対戦）：2人基本 → タッグ（味方は1回戦の相手）→ 3人 → 2人 Secret5（2.4.1）→ CONGRATULATION! → H07 を獲得
 *   5. 負け：GAME OVER・もう一度挑戦は1回戦から・メニューに「やり直す」がない
 *   6. STAGE EX の初回クリア：ミッションリザルトのアイテム獲得の後と、ストーリーのアイテム獲得の後に
 *      「CPU対戦で「勝ち抜きバトル」が遊べるようになりました。」。事件ファイルから読み直すときは出さない
 * 正解の数字は window.S4.App.game から取得する（人間側の操作を決めるためだけのテスト専用の参照）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'chromium';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots', 'gauntlet');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180 },
  { name: 'ipad-landscape', width: 1180, height: 820 },
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-portrait-short', width: 375, height: 517 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'pc', width: 1440, height: 900 }
];

let checks = 0;
let failures = 0;
function check(cond, msg) {
  checks++;
  if (!cond) { failures++; console.log('    FAIL: ' + msg); }
}

const fast = () => {
  const S4 = window.S4;
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 120, PAIR_SHOW_MS: 100, FLIP_MS: 80, BATTLE_START_MS: 100, TURN_BANNER_MS: 80, BANNER_MS: 80,
    GUARD_BANNER_MS: 80, COMBO_BANNER_MS: 80, PENALTY_RESULT_MS: 80, WIN_BUTTON_DELAY_MS: 120, DECLARE_MS: 100, ELIMINATED_MS: 120 });
  Object.assign(S4.CPU_TIMING, { FIRST_FLIP_MS: 40, SECOND_FLIP_MS: 40, PICK_HIGHLIGHT_MS: 40, TARGET_MS: 50, DECLARE_MS: 80, COMBO_MS: 40, PENALTY_MS: 40 });
};
const active = (page, id, ms) => page.waitForSelector('#screen-' + id + '.is-active', { timeout: ms || 20000 });

function missionData(ex) {
  const stages = {};
  const ids = [];
  for (let i = 1; i <= 18; i++) ids.push(i);
  if (ex) ids.push('EX');
  ids.forEach((id) => { stages[id] = { attempts: 1, completedBattles: 1, wins: 1, losses: 0, missions: { win: true, defense: false, special: false } }; });
  return { schemaVersion: 2, ruleVersion: '2.0.0', missionRevision: '2.0.1', prologueSeen: true, legacyNoticeSeen: true, stages, endingSeen: true,
    seenCelebrationIds: ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock'] };
}

async function newPage(browser, vp, ex) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false }));
    localStorage.setItem('secret4.mission.v2', JSON.stringify(d));
  }, missionData(ex));
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  await page.goto(URL);
  await active(page, 'title');
  await page.evaluate(fast);
  return { ctx, page, errors };
}

/** 要素が画面内に収まり、その中心がほかの要素に隠れていない */
const reachable = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (!r.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return false;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && (hit === el || el.contains(hit));
}, sel);

async function openGauntlet(page) {
  await page.locator('.title-btn[data-menu="cpu"]').click();
  await active(page, 'setup');
  await page.locator('#setup-gauntlet').click();
  await page.waitForSelector('#modal:not([hidden]) .is-confirm');
  await page.locator('#modal .btn-danger').click();
  await active(page, 'gauntlet');
}

/** 裏向きのカードを1枚めくる（めくった位置を返す） */
async function flipOne(page) {
  const pos = await page.locator('.gt-card:not(.is-open)').first().getAttribute('data-pos');
  await page.locator('.gt-card[data-pos="' + pos + '"]').click();
  await page.waitForTimeout(800);
  return Number(pos);
}

async function waitTurn(page) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (!b || !g || g.phase === 'game_over' || document.querySelector('#modal:not([hidden]) .spectate-box')) return true;
    return b._inputOpen() && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 60000 });
  return page.evaluate(() => ({ ph: S4.App.game && S4.App.game.phase, spec: !!document.querySelector('#modal:not([hidden]) .spectate-box') }));
}
async function humanMove(page, ph, win) {
  if (ph === 'memory_first' || ph === 'memory_second') {
    await page.locator('.slot.is-selectable').first().click();
  } else if (ph === 'attack_target') {
    const el = page.locator('.hand-card.is-targetable').first();
    const pc = await el.evaluate((e) => [+e.dataset.player, +e.dataset.card]);
    await el.click();
    const truth = await page.evaluate((a) => S4.App.game.players[a[0]].hand[a[1]].value, pc);
    await page.locator('.co-box .num-btn[data-n="' + (win ? truth : (truth === 1 ? 2 : truth - 1)) + '"]').click();
    await page.locator('.co-box .btn-attack').click();
  } else if (ph === 'combo_choice') {
    await page.locator(win ? '[data-action="continue"]' : '[data-action="endturn"]').first().click();
  } else if (ph === 'penalty_select') {
    await page.locator('.hand-card.is-penalty-selectable').first().click();
    await page.locator('[data-action="penalty"]').click();
  } else {
    await page.waitForTimeout(60);
  }
}
/** いま流すことになっているBGM（file:// では音源を読み込まないが、選ばれた曲は分かる） */
const bgm = (page) => page.evaluate(() => S4.BGM.getState().desired);

/** 手札を選んで対戦し、リザルトまで進める */
async function battle(page, win, label, chosen, handBgm) {
  if (!chosen) {
    await active(page, 'hand');
    const want = handBgm || 'tournament';
    check(await bgm(page) === want, label + '作戦タイムのBGMは ' + want);
    await page.locator('#hand-inner .btn-ghost').first().click();
    await page.locator('.hs-confirm').click();
    await active(page, 'battle');
    check(await bgm(page) === 'battle', label + '対戦のBGMは battle');
  }
  for (let i = 0; i < 800; i++) {
    const s = await waitTurn(page);
    if (s.spec) {
      const btns = await page.locator('.spectate-box [data-choice]').evaluateAll((a) => a.map((e) => e.dataset.choice));
      check(btns.indexOf('again') < 0, label + '観戦の選択に「もう一度対戦する」がない');
      await page.locator('.spectate-box [data-choice="skip"]').click();
      break;
    }
    if (s.ph === 'game_over') break;
    await humanMove(page, s.ph, win);
  }
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
  await page.locator('.win-btn').click();
}

/** タイトルから探偵ファイルを開き、H07 の詳細の条件とヒント（ふりがなを除く）を読んでタイトルへ戻る */
async function h07Detail(page) {
  await page.locator('.title-btn[data-menu="detective"]').click();
  await active(page, 'detective');
  await page.locator('.df-cell[data-id="H07"]').scrollIntoViewIfNeeded();
  await page.locator('.df-cell[data-id="H07"]').click();
  await page.locator('.df-detail .dd-desc').waitFor();
  const read = (sel) => page.evaluate((q) => {
    const e = document.querySelector(q);
    if (!e) return '';
    const c = e.cloneNode(true);
    c.querySelectorAll('rt').forEach((r) => r.remove());
    return c.textContent;
  }, sel);
  const out = { desc: await read('.df-detail .dd-desc'), hint: await read('.df-detail .dd-hint'), name: await read('.df-detail .dd-name') };
  await page.locator('.df-detail [data-action="detail-close"]').click();
  await page.locator('#detective-inner .back-btn').click();
  await active(page, 'title');
  return out;
}

async function run(browser, vp, full) {
  const L = vp.name + ': ';
  const shot = (n) => page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-' + n + '.png') });

  /* ---- 1. 解放前は出ない ---- */
  let { ctx, page, errors } = await newPage(browser, vp, false);
  await page.locator('.title-btn[data-menu="cpu"]').click();
  await active(page, 'setup');
  check(await page.locator('#setup-gauntlet').isHidden(), L + 'EXクリア前は⚔なし');
  await page.locator('#setup-back').click();
  await active(page, 'title');
  let d7 = await h07Detail(page);
  check(d7.name === 'グランドチャンピオン' && d7.desc === '？？？', L + '未開放では H07 の条件が？？？ ' + JSON.stringify(d7));
  check(!/勝ち抜き|⚔/.test(d7.desc + d7.hint), L + '未開放ではヒントにもモードの名前がない ' + d7.hint);
  await ctx.close();

  ({ ctx, page, errors } = await newPage(browser, vp, true));
  d7 = await h07Detail(page);
  check(d7.desc === '勝ち抜きバトルで4連勝して優勝する' && /勝ち抜きバトル/.test(d7.hint), L + '開放後は H07 の条件を表示 ' + JSON.stringify(d7));
  await page.locator('.title-btn[data-menu="versus"]').click();
  await active(page, 'setup');
  check(await page.locator('#setup-gauntlet').isHidden(), L + 'みんなで対戦には⚔なし');
  await page.locator('#setup-back').click();
  await active(page, 'title');
  await page.locator('.title-btn[data-menu="cpu"]').click();
  await active(page, 'setup');
  check(await page.locator('#setup-gauntlet').isVisible(), L + 'CPU対戦設定に⚔');
  const pos = await page.evaluate(() => {
    const g = document.getElementById('setup-gauntlet').getBoundingClientRect();
    const s = document.getElementById('setup-sound').getBoundingClientRect();
    return { left: g.right <= s.left + 1, row: Math.abs((g.top + g.bottom) - (s.top + s.bottom)) < 4, inView: g.left >= 0 && g.right <= innerWidth };
  });
  check(pos.left && pos.row && pos.inView, L + '⚔はスピーカーの左隣 ' + JSON.stringify(pos));
  await shot('01-setup');

  /* ---- 2. 確認 ---- */
  await page.locator('#setup-gauntlet').click();
  await page.waitForSelector('#modal:not([hidden]) .is-confirm');
  const txt = await page.locator('#modal .modal-text').innerText();
  check(/推理力と運で優勝を目指せ！/.test(txt) && /勝ち抜きバトルに挑戦しますか？/.test(txt), L + '確認の文 ' + txt);
  const labels = await page.locator('#modal .modal-actions button').allInnerTexts();
  check(labels.join() === 'いいえ,はい', L + 'はい／いいえ ' + labels);
  await shot('02-confirm');
  await page.locator('#modal .btn-ghost').click();
  check(await page.locator('#screen-setup.is-active').count() === 1, L + 'いいえで設定に残る');
  await page.locator('#setup-gauntlet').click();
  await page.locator('#modal .btn-danger').click();
  await active(page, 'gauntlet');
  check(await bgm(page) === 'tournament', L + 'キャラカードのBGMは tournament');

  /* ---- 3. 抽選 ---- */
  check(await page.locator('.gt-card').count() === 6 && await page.locator('.gt-card.is-open').count() === 0, L + '裏向き6枚');
  check(await page.locator('.gt-start').isHidden(), L + 'めくる前は開始ボタンなし');
  check(await page.locator('.gt-round.is-current .gr-label').innerText() === '1回戦', L + '1回戦');
  await shot('03-draw');
  const p1 = await flipOne(page);
  check(await page.locator('.gt-card[data-pos="' + p1 + '"]').evaluate((e) => e.classList.contains('is-open') && e.disabled), L + 'めくったカードは表向き・押せない');
  check(await page.locator('.gt-card.is-open').count() === 1, L + '1回戦は1枚だけ');
  check(await page.locator('.gt-start').isVisible() && await reachable(page, '.gt-start'), L + '開始ボタンが押せる');
  for (const c of await page.locator('.gt-card').all()) check(await c.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }), L + 'カードが画面の幅に収まる');
  await shot('04-drawn');

  if (!full) {
    // 負けの流れ（1回戦）
    await page.locator('.gt-start').click();
    await active(page, 'hand');
    check(await bgm(page) === 'tournament', L + '作戦タイムのBGMは tournament（負けの流れ）');
    await page.locator('#hand-inner .btn-ghost').first().click();
    await page.locator('.hs-confirm').click();
    await active(page, 'battle');
    await page.locator('.menu-btn').first().click();
    await page.waitForSelector('#modal:not([hidden]) .menu-list');
    check(await page.locator('#modal .menu-restart').count() === 0, L + 'メニューに「やり直す」がない');
    check(await page.locator('#modal .menu-title').count() === 1, L + 'メニューに「タイトルに戻る」');
    await page.locator('#modal .menu-item').first().click();
    await battle(page, false, L, true);
    await active(page, 'result');
    check(/GAME OVER/.test(await page.locator('.gt-banner').innerText()), L + 'GAME OVER');
    await shot('05-gameover');
    await page.locator('[data-action="again"]').click();
    await active(page, 'gauntlet');
    check(await page.locator('.gt-card.is-open').count() === 0 && await page.locator('.gt-round.is-current .gr-label').innerText() === '1回戦', L + 'もう一度挑戦は1回戦から・カードは裏向き');
    check(errors.length === 0, L + 'エラーなし ' + errors.join(' / '));
    await ctx.close();
    return;
  }

  /* ---- 4. 4連勝の通し ---- */
  const opp0 = await page.evaluate(() => S4.App.gauntlet.opponents[0][0]);
  for (let r = 0; r < 4; r++) {
    if (r > 0) {
      await active(page, 'gauntlet');
      const need = r === 1 || r === 2 ? 2 : 1;
      check(await page.locator('.gt-start').isHidden(), L + (r + 1) + '回戦：めくる前は開始なし');
      if (r === 1) check(/味方/.test(await page.locator('.gt-ally').innerText()), L + '2回戦の味方の表示');
      for (let k = 0; k < need; k++) await flipOne(page);
      check(await page.locator('.gt-card.is-current').count() === need, L + (r + 1) + '回戦の相手 ' + need + '枚');
      await page.waitForFunction(() => !S4.AchievementEffects.isOpen(), null, { timeout: 15000 });
      await shot('06-round' + (r + 1));
    }
    await page.locator('.gt-start').click();
    const g = await page.waitForFunction(() => S4.App.game && S4.App.game.players.map((p) => p.level), null, { timeout: 10000 }).then((h) => h.jsonValue());
    const exp = [[2, 'basic'], [4, 'basic'], [3, 'basic'], [2, 'secret5']][r];
    const rule = await page.evaluate(() => [S4.App.game.players.length, S4.App.game.rule.difficulty]);
    check(JSON.stringify(rule) === JSON.stringify(exp), L + (r + 1) + '回戦の形式 ' + rule);
    if (r === 1) check(g[2] === opp0, L + '2回戦の味方（3P）は1回戦の相手');
    // 決勝戦（Secret5）の作戦タイムだけ、右上に「？」（2.4.1）。押すと Secret5 の説明が開き、とじると作戦タイムに戻る
    await active(page, 'hand');
    const hq = await page.evaluate(() => {
      const b = document.querySelector('#hand-inner .hs-rule-help'); if (!b) return { n: 0 };
      const R = (e) => e.getBoundingClientRect(); const q = R(b); const bad = [];
      if (q.left < 0 || q.top < 0 || q.right > innerWidth || q.bottom > innerHeight) bad.push('画面の外');
      if (q.left < innerWidth / 2 || q.top > innerHeight / 3) bad.push('右上でない');
      if (q.width < 36 || q.height < 36) bad.push('小さい ' + q.width + 'x' + q.height);
      document.querySelectorAll('#hand-inner .hs-head > *, #hand-inner .hs-card, #hand-inner .btn').forEach((e) => {
        const r = R(e); if (!r.width) return;
        if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) bad.push('重なる ' + e.className);
      });
      return { n: document.querySelectorAll('#hand-inner .hs-rule-help').length, text: b.textContent.trim(), bad };
    });
    if (r < 3) check(hq.n === 0, L + (r + 1) + '回戦の作戦タイムに「？」がない');
    else {
      check(hq.n === 1 && hq.text === '？' && !hq.bad.length, L + '決勝戦の作戦タイムの右上に「？」 ' + JSON.stringify(hq));
      await page.waitForTimeout(400);
      await shot('06b-final-hand');
      await page.locator('#hand-inner .hs-rule-help').click();
      await page.waitForSelector('#modal:not([hidden]) .secret5-help-box', { timeout: 5000 });
      const pop = await page.evaluate(() => { const x = document.querySelector('#modal .secret5-help-box'); const c = x.cloneNode(true); c.querySelectorAll('rt').forEach((e) => e.remove()); return { li: x.querySelectorAll('li').length, t: c.textContent.replace(/\s+/g, '') }; });
      check(pop.li === 2 && /Secret5/.test(pop.t) && /数字を2つまで/.test(pop.t), L + '決勝戦の「？」で Secret5 の説明 ' + JSON.stringify(pop));
      await page.waitForTimeout(400);
      await shot('06c-final-help');
      await page.locator('#modal .secret5-help-box .btn').click();
      await page.waitForSelector('#modal', { state: 'hidden', timeout: 5000 });
      const back = await page.evaluate(() => [document.activeElement && document.activeElement.classList.contains('hs-rule-help'), document.querySelectorAll('#hand-inner .hs-card').length]);
      check(back[0] && back[1] === 10, L + 'とじると作戦タイムに戻る ' + back);
    }
    await battle(page, true, L + (r + 1) + '回戦 ');
    if (r < 3) {
      await active(page, 'result');
      check(/突破/.test(await page.locator('.gt-banner').innerText()), L + (r + 1) + '回戦 突破');
      if (r === 0) await shot('05-next');
      await page.locator('[data-action="next"]').click();
    }
  }
  await active(page, 'gauntlet');
  await page.waitForTimeout(2500);
  check(!(await page.evaluate(() => S4.AchievementEffects.isOpen())), L + '実績の演出は CONGRATULATION! の後');
  await shot('07a-congratulation');
  await page.waitForTimeout(1500);
  check(await page.locator('.gt-congrats').getAttribute('aria-label') === 'CONGRATULATION!', L + 'CONGRATULATION!');
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.gcl-foe')).map((e) => { const r = document.createRange(); r.selectNodeContents(e.firstChild); const a = e.querySelector('.gcl-ally'); const b = a && a.getBoundingClientRect(); return a ? { below: b.top >= r.getBoundingClientRect().bottom - 3, inside: a.scrollWidth <= a.clientWidth + 1 && b.right <= innerWidth, text: a.textContent } : null; }));
  check(rows.length === 4 && rows.every((x, i) => (i === 1 ? x && x.below && x.inside && /^（味方 .+）$/.test(x.text) : !x)), L + '2回戦の味方は、相手の下の行に表示 ' + JSON.stringify(rows));
  const foes = await page.evaluate(() => S4.App.gauntlet.opponents.flat().sort());
  check(JSON.stringify(foes) === JSON.stringify(['1', '2', '3', '4', '5', 'MAX']), L + '6人と1回ずつ ' + foes);
  const ids = await page.evaluate(() => JSON.parse(localStorage.getItem('secret4.records.v1')).achievements.unlockedIds);
  check(ids.indexOf('H07') >= 0, L + '実績 H07 獲得');
  const unlockText = () => page.evaluate(() => { const e = document.querySelector('.gt-unlock[data-notice="soundtest"]'); if (!e) return ''; const c = e.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent; });
  check((await unlockText()).indexOf('サウンドテストがオープン！設定画面からゲーム中の好きな曲を聴けるようになりました。') >= 0, L + '初めての優勝でサウンドテストの解放を案内 ' + await unlockText());
  check(await bgm(page) === 'champion', L + '優勝のBGMは champion');
  await shot('07-champion');
  // 決勝戦のリザルトと行き来しても、champion のまま（途中でほかの曲を指定しない＝最初から流れ直さない）
  await page.evaluate(() => { const B = window.S4.BGM, play = B.play; window.__plays = []; B.play = function (id) { window.__plays.push(id); return play.apply(this, arguments); }; });
  await page.locator('[data-action="result"]').click();
  await active(page, 'result');
  check(await bgm(page) === 'champion', L + '決勝戦のリザルトでも champion のまま ' + await bgm(page));
  await page.locator('[data-action="champion"]').click();
  await active(page, 'gauntlet');
  check(await bgm(page) === 'champion', L + '優勝の画面に戻っても champion');
  const plays = await page.evaluate(() => window.__plays);
  check(plays.length > 0 && plays.every((id) => id === 'champion'), L + '行き来の途中でほかの曲に切り替えない ' + plays);
  check(!!(await unlockText()), L + '優勝の画面に戻っても案内が残る');
  check(errors.length === 0, L + 'エラーなし ' + errors.join(' / '));
  await ctx.close();
}

/* ---- 7. サウンドテスト（勝ち抜きバトルの優勝で解放） ---- */
async function soundTest(browser, vp) {
  const L = vp.name + ' SOUND: ';
  const shot = (n) => page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-' + n + '.png') });
  const { ctx, page, errors } = await newPage(browser, vp, true);
  const openSettings = async () => {
    await page.locator('.title-btn[data-menu="settings"]').click();
    await active(page, 'settings');
  };
  // STAGE EX をクリアしただけでは出ない
  await openSettings();
  check(await page.locator('#settings-soundtest').isHidden(), L + '優勝する前は♬なし');
  await page.locator('#settings-back').click();
  await active(page, 'title');
  // 優勝した記録（H07）にする
  await page.evaluate(() => S4.RecordsStore.syncAchievements(Object.assign(S4.Achievements.context(), { gauntletChampion: true })));
  await openSettings();
  check(await page.locator('#settings-soundtest').isVisible(), L + '優勝したら設定に♬');
  const pos = await page.evaluate(() => {
    const b = document.getElementById('settings-soundtest').getBoundingClientRect();
    const t = document.querySelector('#screen-settings .page-head h2').getBoundingClientRect();
    const head = document.querySelector('#screen-settings .page-head').getBoundingClientRect();
    return { right: b.left >= t.right - 1 && b.right >= head.right - 60, row: b.top < t.bottom && b.bottom > t.top };
  });
  check(pos.right && pos.row, L + '♬は設定の見出しの右上 ' + JSON.stringify(pos));
  check(await reachable(page, '#settings-soundtest'), L + '♬が押せる');
  const prefs = await page.evaluate(() => ({ bgm: S4.App.prefs.bgmEnabled, se: S4.App.prefs.seEnabled }));
  await page.locator('#settings-soundtest').click();
  await active(page, 'soundtest');
  const nos = () => page.locator('.snd-track').evaluateAll((a) => a.map((e) => e.dataset.bgm + ':' + e.querySelector('.snd-no').textContent).join());
  check(await nos() === 'title:01,setup:02,battle:03,climax:04,result:05,tournament:06,ending:07,champion:08', L + 'BGM 8曲（完全制覇の前は エンディング その2 を出さない） ' + await nos());
  const seCount = await page.evaluate(() => S4.Audio.ids().length);
  check(await page.locator('.snd-se').count() === seCount, L + '効果音すべて ' + seCount);
  check(await page.evaluate(() => { const s = document.getElementById('screen-soundtest'); return s.scrollWidth <= s.clientWidth + 1; }), L + '横にはみ出さない');
  check(await page.evaluate(() => S4.BGM.isEnabled() && S4.Audio.isEnabled()), L + '設定の ON/OFF に関係なく鳴らす');
  await page.locator('.snd-track[data-bgm="tournament"]').click();
  check(await bgm(page) === 'tournament' && await page.locator('.snd-track[data-bgm="tournament"].is-playing').count() === 1, L + '曲を再生');
  await page.locator('.snd-track[data-bgm="ending"]').click();
  check(await bgm(page) === 'ending' && await page.locator('.snd-track.is-playing').count() === 1, L + '別の曲に切り替え（再生中は1曲だけ）');
  await shot('10-soundtest');
  await page.locator('[data-action="stop"]').click();
  check(await bgm(page) === null && await page.locator('.snd-track.is-playing').count() === 0, L + '止める');
  await page.evaluate(() => S4.Audio.clearHistory());
  await page.locator('.snd-se[data-se="combo8"]').scrollIntoViewIfNeeded();
  await page.locator('.snd-se[data-se="combo8"]').click();
  await page.locator('.snd-se[data-se="achievementLegend"]').scrollIntoViewIfNeeded();
  await page.locator('.snd-se[data-se="achievementLegend"]').click();
  const hist = await page.evaluate(() => S4.Audio.history().map((x) => x.id));
  check(hist.indexOf('combo8') >= 0 && hist.indexOf('achievementLegend') >= 0, L + '効果音を鳴らす ' + hist);
  await page.locator('#soundtest-inner [data-action="back"]').click();
  await active(page, 'settings');
  // 実績の完全制覇の後は 09 エンディング その2 も出る
  await page.evaluate(() => S4.RecordsStore._update((s) => { s.achievements.unlockedIds = S4.ACHIEVEMENTS.map((d) => d.id); }));
  await page.locator('#settings-soundtest').click();
  await active(page, 'soundtest');
  check(await nos() === 'title:01,setup:02,battle:03,climax:04,result:05,tournament:06,ending:07,champion:08,ending2:09', L + '完全制覇の後は BGM 9曲 ' + await nos());
  await page.locator('#soundtest-inner [data-action="back"]').click();
  await active(page, 'settings');
  const after = await page.evaluate(() => ({ bgm: S4.BGM.isEnabled(), se: S4.Audio.isEnabled() }));
  check(after.bgm === prefs.bgm && after.se === prefs.se, L + 'もどると BGM・効果音の ON/OFF は設定どおり ' + JSON.stringify([prefs, after]));
  check(await bgm(page) === 'title', L + 'もどると設定画面の曲');
  check(errors.length === 0, L + 'エラーなし ' + errors.join(' / '));
  await ctx.close();
}

/* ---- 6. STAGE EX の初回クリア ---- */
async function exFirstClear(browser, vp) {
  const L = vp.name + ' EX: ';
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false }));
    localStorage.setItem('secret4.mission.v2', JSON.stringify(d));
  }, Object.assign(missionData(false), { endingSeen: true }));
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  await page.addLocatorHandler(page.locator('[data-action="celebration-ok"]'), (ok) => ok.click());
  await page.goto(URL);
  await active(page, 'title');
  await page.evaluate(fast);
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.evaluate(() => { S4.App.mode = 'mission'; S4.MissionMode.app = S4.App; S4.MissionMode.openDetail('EX'); });
    await active(page, 'mission-detail');
    await page.locator('[data-action="start"]').click();
    await battle(page, true, L, false, 'setup'); // 名探偵への道の作戦タイムは setup のまま
    await active(page, 'mission-result');
    if (await page.evaluate(() => S4.MissionStore.progress().cleared.EX)) break;
  }
  const notices = await page.locator('.mr-notice').evaluateAll((a) => a.map((e) => e.dataset.notice + ':' + e.textContent));
  const iItem = notices.findIndex((n) => /^item:.*アイテム獲得/.test(n));
  const iMode = notices.findIndex((n) => n.indexOf('gauntlet:') === 0);
  check(iItem >= 0 && iMode === iItem + 1, L + 'リザルト：アイテム獲得の次に案内 ' + notices.join(' / '));
  check(/CPU対戦で「勝ち抜きバトル」が遊べるようになりました。/.test(notices[iMode] || ''), L + '案内の文');
  await page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-08-ex-result.png') });
  // ミッションの文は1つの要素で、ふりがなの断片ごとに改行されない（最初の断片と次の断片が同じ行にある。以前は断片ごとに縦に並んでいた）
  const mlines = await page.evaluate(() => Array.from(document.querySelectorAll('.mr-mission')).map((li) => {
    const t = li.querySelector('.mr-mtext');
    const kids = Array.from(t.children).map((e) => e.className);
    const line = t.querySelector('.mr-mline');
    const parts = Array.from(line.childNodes).map((n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects()[0]; }).filter(Boolean);
    const top = parts.length ? parts[0].bottom : 0;
    return { kids: kids.join(), oneLine: parts.length < 2 || Math.abs(parts[1].bottom - top) < 4, text: line.innerText.replace(/\s+/g, '') };
  }));
  check(mlines.length === 3 && mlines.every((m) => /^mr-mline( has-furigana)?(,mr-hint)?$/.test(m.kids) && m.oneLine), L + 'ミッションの文がふりがなの断片ごとに改行されない ' + JSON.stringify(mlines));
  await page.locator('[data-action="story"]').click();
  await active(page, 'story');
  const kinds = [];
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(80);
    const k = await page.evaluate(() => { const sp = document.querySelector('.st-stage [data-special]'); return (document.getElementById('screen-story').dataset.kind || '-') + (sp ? ':' + sp.dataset.special : ''); });
    if (kinds[kinds.length - 1] !== k) kinds.push(k);
    const last = await page.locator('.st-page').innerText();
    if (/^(\d+) \/ \1$/.test(last)) break;
    await page.locator('.st-next').click();
  }
  check(kinds.slice(-2).join() === 'item,special:gauntlet-unlock', L + 'ストーリー：アイテム獲得の次に案内 ' + kinds.join(' '));
  check(/CPU対戦で「勝ち抜きバトル」が遊べるようになりました。/.test(await page.locator('.st-stage').innerText()), L + 'ストーリーの案内の文');
  await page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-09-ex-story.png') });
  // 事件ファイルから読み直すときは出さない
  await page.evaluate(() => S4.MissionMode.playStories(['exclear'], {}));
  await active(page, 'story');
  const total = await page.locator('.st-page').innerText();
  const n = await page.evaluate(() => S4.STORY_DATA.exclear.pages.length);
  check(total === '1 / ' + (n - 1), L + '読み直しでは案内のページなし ' + total);
  check(errors.length === 0, L + 'エラーなし ' + errors.join(' / '));
  // 解放後は CPU対戦の設定に⚔
  await page.evaluate(() => S4.App.goSetup('cpu'));
  check(await page.locator('#setup-gauntlet').isVisible(), L + 'EXクリア後は⚔が出る');
  await ctx.close();
}

(async function () {
  const browser = await ({ chromium, webkit }[engineName]).launch();
  const only = process.argv[4];
  if (only === 'sound') {
    for (const vp of VIEWPORTS) { console.log('- ' + vp.name + ' sound'); await soundTest(browser, vp); }
    await browser.close();
    console.log('\n' + engineName + ': ' + (checks - failures) + ' / ' + checks + ' 成功');
    process.exit(failures ? 1 : 0);
  }
  for (const vp of VIEWPORTS) {
    if (only && vp.name !== only) continue;
    console.log('- ' + vp.name);
    await run(browser, vp, vp.name === 'ipad-landscape' || vp.name === 'phone-portrait');
    await soundTest(browser, vp);
    if (vp.name !== 'ipad-landscape' && vp.name !== 'phone-portrait') continue;
  }
  // 負けの流れは1つの画面サイズで
  console.log('- lose');
  await run(browser, VIEWPORTS[0], false);
  console.log('- ex first clear');
  await exFirstClear(browser, VIEWPORTS[2]);
  await browser.close();
  console.log('\n' + engineName + ': ' + (checks - failures) + ' / ' + checks + ' 成功');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
