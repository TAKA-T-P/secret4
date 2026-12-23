/* SECRET 4 - ブラウザでの通しテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e.js [webkit|chromium] [出力フォルダ]
 *
 * 実際の画面をクリック操作して、タイトル→設定→手札選択→対戦→リザルト→再戦 を確認する。
 * 正解の数字は window.S4.App.game から取得する（テスト専用の参照）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

const ONLY = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null; // 確認用：対象の画面サイズを絞る
const VIEWPORTS_ALL = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
  { name: 'pc', width: 1440, height: 900, touch: false }
];
const VIEWPORTS = ONLY ? VIEWPORTS_ALL.filter((v) => ONLY.indexOf(v.name) >= 0) : VIEWPORTS_ALL;

let failures = 0;
let checks = 0;
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log('    FAIL: ' + msg);
  }
}

async function shot(page, vp, name) {
  await page.waitForTimeout(450); // アニメーションの完了を待つ
  await page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-' + name + '.png') });
}

const fast = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 300, PAIR_SHOW_MS: 150, FLIP_MS: 120, BATTLE_START_MS: 150,
    TURN_BANNER_MS: 120, BANNER_MS: 120, GUARD_BANNER_MS: 150, COMBO_BANNER_MS: 120, PENALTY_RESULT_MS: 120,
    WIN_BUTTON_DELAY_MS: 200 });`;

async function waitUnlocked(page) {
  await page.waitForFunction(() => {
    const b = S4.App.battle;
    if (S4.App.game && S4.App.game.phase === 'game_over') return true;
    return b && !b.locked && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 15000 });
}
async function phase(page) {
  return page.evaluate(() => S4.App.game.phase);
}
async function clickSel(page, sel) {
  await page.locator(sel).first().click();
}

/** 手札選択（index番目のプレイヤー）。values を指定するとその数字を選ぶ */
async function chooseHand(page, values, vp, tag) {
  await page.waitForSelector('#screen-pass.is-active');
  await page.locator('#screen-pass .btn-gold').click();
  await page.waitForSelector('#screen-hand.is-active .hs-card');
  const confirm = page.locator('.hs-confirm');
  check(await confirm.isDisabled(), 'confirm disabled at 0 cards');
  for (let i = 0; i < 3; i++) await page.locator('.hs-card').nth(values[i] - 1).click();
  check((await page.locator('.hs-card.is-selected').count()) === 3, '3 cards selected');
  check(await confirm.isDisabled(), 'confirm disabled at 3 cards');
  // 選択解除
  await page.locator('.hs-card').nth(values[0] - 1).click();
  check((await page.locator('.hs-card.is-selected').count()) === 2, 'deselect works');
  await page.locator('.hs-card').nth(values[0] - 1).click();
  await page.locator('.hs-card').nth(values[3] - 1).click();
  // 5枚目は選べない
  const other = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => values.indexOf(n) < 0);
  await page.locator('.hs-card').nth(other - 1).click();
  check((await page.locator('.hs-card.is-selected').count()) === 4, 'cannot select 5th');
  check((await page.locator('#hand-inner .hs-preview-box').count()) === 0, 'no hand preview box');
  // Ver.2.0.2：「ランダム」「リセット」（「設定に戻る」）が1行に並び、文字が折り返さない
  const sub = await page.evaluate(() => Array.from(document.querySelectorAll('.hs-sub-actions .btn')).map((e) => {
    const r = e.getBoundingClientRect();
    return { t: e.textContent, y: Math.round(r.top), one: e.scrollWidth <= e.clientWidth + 1 && r.height < 60 };
  }));
  check(sub[0].t === 'ランダム' && sub[1].t === 'リセット' && (!sub[2] || sub[2].t === '設定に戻る') &&
    sub.every((b) => b.y === sub[0].y && b.one), 'hand-select sub buttons in one row ' + JSON.stringify(sub));
  // ランダムも試す（その後、指定の手札に戻す）
  await page.locator('.hs-sub-actions .btn-ghost').click();
  check((await page.locator('.hs-card.is-selected').count()) === 4, 'random selects 4');
  await page.locator('.hs-sub-actions .btn-text').click(); // reset
  for (const v of values) await page.locator('.hs-card').nth(v - 1).click();
  check(!(await confirm.isDisabled()), 'confirm enabled at 4');
  if (tag) await shot(page, vp, tag);
  await confirm.click();
  check((await page.locator('#hand-inner .hs-card').count()) === 0, 'hand cleared after confirm');
}

/** 場札を2枚めくる（Ver.2.0.0：2枚目は反対側の列から）。pair=true ならペアを狙う */
async function memory(page, pair) {
  await waitUnlocked(page);
  if ((await phase(page)) !== 'memory_first') return false;
  const slots = await page.evaluate((wantPair) => {
    const c = S4.App.game.center;
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++)
        if (c[i].card && c[j].card && !c[i].matched && !c[j].matched && c[i].ownerId !== c[j].ownerId && (c[i].card.value === c[j].card.value) === wantPair) return [i, j];
    return null;
  }, pair);
  if (!slots) return false;
  // 1枚目を選ぶ前：めくれる場札は減光しない
  check(await page.evaluate((i) => !document.querySelector(`.slot[data-slot="${i}"]`).classList.contains('is-dim'), slots[0]), 'legal 1st slot not dimmed');
  await clickSel(page, `.slot[data-slot="${slots[0]}"]`);
  check((await phase(page)) === 'memory_second', 'after 1st flip -> memory_second');
  await page.locator(`.slot[data-slot="${slots[0]}"]`).click({ force: true }); // 同じカードは無効
  check((await phase(page)) === 'memory_second', 'same card twice ignored');
  // 同じ列の場札は選べない（状態は変わらず、短い案内が出る）。反対側の列は枠線で強調
  const same = await page.evaluate((s) => {
    const c = S4.App.game.center;
    return c.findIndex((x, i) => x.card && !x.faceUp && i !== s && x.ownerId === c[s].ownerId);
  }, slots[0]);
  if (same >= 0) {
    check(await page.evaluate((i) => document.querySelector(`.slot[data-slot="${i}"]`).classList.contains('is-dim'), same), 'same-row slot dimmed');
    await page.locator(`.slot[data-slot="${same}"]`).click({ force: true });
    check((await phase(page)) === 'memory_second', 'same row ignored');
    check(await page.evaluate(() => S4.App.game.center.filter((x) => x.faceUp && !x.matched).length === 1), 'same row: nothing flipped');
    check((await page.locator('.field-hint').count()) === 1, 'hint shown for same row');
    check((await page.locator('.field-hint').textContent()) === '同じ列の場札はえらべません。', 'hint text');
  }
  check(await page.evaluate((s) => {
    const c = S4.App.game.center;
    const row = document.querySelector(`.field-row[data-owner="${c[s[1]].ownerId}"]`);
    const own = document.querySelector(`.field-row[data-owner="${c[s[0]].ownerId}"]`);
    return row.classList.contains('is-legal-row') && !own.classList.contains('is-legal-row');
  }, slots), 'opposite row highlighted');
  check((await page.locator('.pa.is-active .pa-dock .guide').first().textContent()) === '反対の列から1枚えらぼう！', '2nd flip guide');
  await clickSel(page, `.slot[data-slot="${slots[1]}"]`);
  // 3枚目（連打）は無効
  const third = await page.evaluate((s) => S4.App.game.center.findIndex((x, i) => x.card && !x.matched && i !== s[0] && i !== s[1]), slots);
  await page.locator(`.slot[data-slot="${third}"]`).click({ force: true }).catch(() => {});
  const up = await page.evaluate(() => S4.App.game.center.filter((s) => s.faceUp && !s.matched).length);
  check(up <= 2, 'never more than 2 face-up center cards');
  await waitUnlocked(page);
  return slots;
}

/** 攻撃する。correct=true なら正解の数字 */
async function attack(page, defender, cardIndex, correct, opts) {
  await waitUnlocked(page);
  await clickSel(page, `.hand-card[data-player="${defender}"][data-card="${cardIndex}"]`);
  check((await phase(page)) === 'attack_number', 'target selected via click (hit-test ok)');
  const truth = await page.evaluate((a) => S4.App.game.players[a[0]].hand[a[1]].value, [defender, cardIndex]);
  const max = await page.evaluate(() => S4.App.game.rule.maxNumber);
  const n = correct ? truth : (truth % max) + 1;
  const panel = `.pa[data-player="${await page.evaluate(() => S4.App.game.currentPlayerIndex)}"] .attack-panel`;
  check(await page.locator(panel).isVisible(), 'attack panel visible in attacker area');
  check(await page.locator(panel + ' .btn-attack').isDisabled(), 'attack disabled before number');
  if (opts && opts.fiddle) {
    // 数字変更・キャンセル・対象変更
    await clickSel(page, `${panel} .num-btn[data-n="${(n % max) + 1}"]`);
    await clickSel(page, `${panel} .btn-cancel`);
    check((await phase(page)) === 'attack_target', 'cancel -> attack_target');
    await clickSel(page, `.hand-card[data-player="${defender}"][data-card="${cardIndex}"]`);
  }
  await clickSel(page, `${panel} .num-btn[data-n="${n}"]`);
  if (opts && opts.shot) await shot(page, opts.vp, opts.shot);
  const before = await page.evaluate(() => S4.App.game.players[S4.App.game.currentPlayerIndex].stats.attacks);
  // 連打しても1回だけ
  await page.locator(panel + ' .btn-attack').dblclick().catch(() => {});
  const after = await page.evaluate((cp) => S4.App.game.players[cp].stats.attacks, await page.evaluate(() => S4.App.game.currentPlayerIndex));
  check(after === before + 1, 'double-click attack counts once');
}

async function layoutChecks(page, vp) {
  const r = await page.evaluate(() => {
    const rect = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const areas = Array.from(document.querySelectorAll('.pa')).map(rect);
    const center = rect(document.querySelector('.field-grid'));
    const slots = Array.from(document.querySelectorAll('.slot')).map((el) => Object.assign(rect(el), { slot: +el.dataset.slot, owner: +el.dataset.owner, col: +el.dataset.column }));
    const rows = Array.from(document.querySelectorAll('.field-row')).map((el) => Object.assign(rect(el), { owner: +el.dataset.owner, suit: el.querySelector('.fr-suit').textContent }));
    const backs = Array.from(document.querySelectorAll('.slot .card-back')).map((el) => ({ suit: el.dataset.suit, marks: el.querySelectorAll('.back-suit').length }));
    const cards = Array.from(document.querySelectorAll('.hand-card')).map((el) => Object.assign(rect(el), { p: +el.dataset.player, c: +el.dataset.card }));
    const orient = getComputedStyle(document.querySelector('.slot .card-orient')).transform;
    const p2inner = getComputedStyle(document.querySelector('.pa[data-player="1"] .pa-inner')).transform;
    const p1inner = getComputedStyle(document.querySelector('.pa[data-player="0"] .pa-inner')).transform;
    const doc = { w: window.innerWidth, h: window.innerHeight };
    const mode = document.getElementById('battle').className;
    const cw = getComputedStyle(document.getElementById('battle')).getPropertyValue('--cw');
    return { areas, center, slots, rows, backs, cards, orient, p2inner, p1inner, doc, mode, cw };
  });
  // 場札：マークごとの2列（上が2Pの♥、下が1Pの♠）。列内の順番は列番号どおり。裏面に所属マーク
  check(r.rows.length === 2 && r.rows[0].owner === 1 && r.rows[1].owner === 0 && r.rows[0].b <= r.rows[1].t, 'field rows: 2P top, 1P bottom');
  check(r.rows[0].suit === '♥' && r.rows[1].suit === '♠', 'row labels show suits');
  const perRow = await page.evaluate(() => S4.App.game.rule.fieldCardsPerPlayer);
  [0, 1].forEach((o) => {
    const s = r.slots.filter((x) => x.owner === o).sort((a, b) => a.l - b.l);
    check(s.length === perRow, 'row ' + o + ' has ' + perRow + ' cards');
    check(s.every((x, i) => x.col === i), 'row ' + o + ' in column order');
    check(s.every((x) => Math.abs(x.t - s[0].t) < 1), 'row ' + o + ' is one line');
  });
  check(r.backs.every((b) => (b.suit === 'spade' || b.suit === 'heart') && b.marks === 2), 'field backs show owner suit (both directions)');
  const within = (a) => a.l >= -1 && a.t >= -1 && a.r <= r.doc.w + 1 && a.b <= r.doc.h + 1;
  check(r.areas.every(within), 'player areas within viewport');
  check(r.slots.every(within), 'center slots within viewport');
  check(r.cards.every(within), 'hand cards within viewport');
  const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
  let ov = false;
  for (let i = 0; i < r.slots.length; i++) for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) ov = true;
  check(!ov, 'center slots do not overlap');
  check(!r.areas.some((a) => overlap(a, r.center)), 'areas do not overlap center');
  check(r.slots.every((s) => s.w > s.h), 'center slots are landscape');
  // 90° 回転: matrix(0, 1, -1, 0, ...)
  check(/matrix\((-?0|[0-9.e-]+), 1, -1, (-?0|[0-9.e-]+)/.test(r.orient), 'center card rotated 90deg: ' + r.orient);
  check(/matrix\(-1, (-?0|[0-9.e-]+), (-?0|[0-9.e-]+), -1/.test(r.p2inner), '2P area rotated 180: ' + r.p2inner);
  check(r.p1inner === 'none', '1P area 0deg');
  const p1 = r.cards.filter((c) => c.p === 0).sort((a, b) => a.l - b.l).map((c) => c.c);
  const p2 = r.cards.filter((c) => c.p === 1).sort((a, b) => a.l - b.l).map((c) => c.c);
  check(JSON.stringify(p1) === '[0,1,2,3]', '1P left->right ascending index ' + p1);
  check(JSON.stringify(p2) === '[3,2,1,0]', '2P physical left->right reversed ' + p2);
  const p2top = r.cards.filter((c) => c.p === 1)[0].t < r.center.t;
  const p1bottom = r.cards.filter((c) => c.p === 0)[0].t > r.center.b;
  check(p2top && p1bottom, '2P on top, 1P at bottom');
  check(r.cards[0].w >= 34, 'card width >= 34px');
  console.log(`    layout: ${r.mode.replace('battle', '').trim()} cw=${r.cw.trim()}`);
}

async function tapTargets(page) {
  const small = await page.evaluate(() => Array.from(document.querySelectorAll('#screen-battle button, .screen.is-active button'))
    .filter((b) => b.offsetParent !== null)
    .map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), w: r.width, h: r.height }; })
    .filter((x) => x.w > 0 && (x.w < 40 || x.h < 34)));
  check(small.length === 0, 'tap targets large enough: ' + JSON.stringify(small));
}

async function run() {
  const engine = engineName === 'chromium' ? chromium : webkit;
  const browser = await engine.launch();
  for (const vp of VIEWPORTS) {
    console.log(`[${engineName}] ${vp.name} ${vp.width}x${vp.height}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
    await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
    // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
    await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(URL);
    await page.waitForSelector('#screen-title.is-active .title-btn');
    await shot(page, vp, '01-title');
    check(!(await page.locator('.title-btn[data-menu="cpu"]').isDisabled()), 'CPU battle enabled (stage 3)');
    // 右上のスピーカー：効果音のみ（起動時は毎回）→ ミュート → BGMあり → 効果音のみ。対戦設定・ステージ選択の右上にも同じボタン
    {
      const sp = await page.evaluate(() => {
        const b = document.getElementById('title-bgm');
        const r = b.getBoundingClientRect();
        return { off: b.dataset.sound === 'se' && !S4.BGM.isEnabled() && S4.Audio.isEnabled(), topRight: r.right > innerWidth - 80 && r.top < 80, svg: !!b.querySelector('svg') };
      });
      check(sp.off && sp.topRight && sp.svg, 'title speaker (top right, SE only at launch) ' + JSON.stringify(sp));
      const LABEL = { bgm: 'BGMあり', se: '効果音のみ', mute: 'ミュート' };
      const press = async (sel, mode) => {
        await page.locator(sel).click();
        const r = await page.evaluate((s) => {
          const b = document.querySelector(s);
          const q = b.getBoundingClientRect();
          const t = document.getElementById('sound-toast');
          const u = t.getBoundingClientRect();
          const p = JSON.parse(localStorage.getItem('secret4.settings.v1'));
          return { mode: b.dataset.sound, aria: b.getAttribute('aria-label'), bgm: S4.BGM.isEnabled() && p.bgmEnabled, se: S4.Audio.isEnabled() && p.seEnabled, toast: t.classList.contains('is-show') && t.textContent,
            right: q.right <= innerWidth && q.right > innerWidth * 0.5 && q.top >= 0 && q.bottom < 80, size: q.width, clear: u.top >= q.bottom && u.right <= innerWidth,
            fit: document.querySelector('.screen.is-active').scrollWidth <= innerWidth };
        }, sel);
        check(r.mode === mode && r.bgm === (mode === 'bgm') && r.se === (mode !== 'mute') && r.toast === LABEL[mode] && r.aria.includes(LABEL[mode]) && r.right && r.size === 44 && r.clear && r.fit, sel + ' → ' + mode + ' ' + JSON.stringify(r));
      };
      await press('#title-bgm', 'mute');
      await shot(page, vp, '01-sound-mute');
      await press('#title-bgm', 'bgm');
      await shot(page, vp, '01-sound-bgm');
      await page.waitForTimeout(1300);
      check(await page.evaluate(() => getComputedStyle(document.getElementById('sound-toast')).visibility === 'hidden'), 'sound toast closes after about 1s');
      for (const m of ['cpu', 'versus']) {
        await page.locator('.title-btn[data-menu="' + m + '"]').click();
        check(await page.locator('#setup-sound').getAttribute('data-sound') === 'bgm', m + ' setup shows current sound mode');
        await press('#setup-sound', 'se');
        await shot(page, vp, '01-sound-setup-' + m);
        await press('#setup-sound', 'mute');
        await press('#setup-sound', 'bgm');
        await page.locator('#setup-back').click();
      }
      for (const crown of [false, true]) { // 王冠（エンディングの見返し）があるときも並んで収まる
        await page.evaluate((c) => {
          S4.MissionStore.markPrologueSeen();
          if (c) S4.MissionStore.markEndingSeen();
          S4.App.onTitleMenu('mission');
        }, crown);
        check(await page.locator('.ms-crown').count() === (crown ? 1 : 0), 'crown ' + crown);
        await press('.ms-head .sound-btn', 'se');
        await shot(page, vp, '01-sound-mission' + (crown ? '-crown' : ''));
        await press('.ms-head .sound-btn', 'mute');
        await press('.ms-head .sound-btn', 'bgm');
        await page.locator('.ms-head .back-btn').click();
      }
      check(await page.locator('#title-bgm').getAttribute('data-sound') === 'bgm', 'title shows mode changed on other screens');
      await page.locator('.title-btn[data-menu="settings"]').click();
      check(await page.locator('#screen-settings .toggle[data-setting="bgm"]').getAttribute('aria-checked') === 'true', 'settings shows BGM on');
      await page.locator('#settings-back').click();
      await press('#title-bgm', 'se');
      await press('#title-bgm', 'mute');
      await page.reload();
      await page.waitForSelector('#screen-title.is-active .title-btn');
      check(await page.evaluate(() => !S4.BGM.isEnabled() && S4.Audio.isEnabled() && S4.App.soundMode() === 'se' && document.getElementById('title-bgm').dataset.sound === 'se'), 'SE only again after reload (even after mute)');
    }

    // あそびかた
    await page.locator('.title-btn[data-menu="howto"]').click();
    await page.waitForSelector('#screen-howto.is-active');
    const howtoTotal = await page.evaluate(() => S4.HOWTO_SLIDES.length);
    check(howtoTotal === 40, 'howto has 40 slides (Ver.2.3.2：名探偵の心得の10ページ・キングルールの1ページを含む)');
    // 項目の一覧（基本ルール・推理アタック・3人対戦・4人対戦・CPU対戦・名探偵への道）
    const cats = await page.evaluate(() => S4.HOWTO_CATEGORIES.map((c) => ({ id: c.id, n: c.pages.length })));
    check(cats.map((c) => c.id).join() === 'basic,attack,three,tag,cpu,mission,tips', 'howto categories ' + cats.map((c) => c.id).join());
    const covered = await page.evaluate(() => { const u = new Set(); S4.HOWTO_CATEGORIES.forEach((c) => c.pages.forEach((p) => u.add(p))); return u.size; });
    check(covered === howtoTotal, 'every howto slide belongs to a category ' + covered);
    check(await page.locator('#howto-menu').isVisible() && !(await page.locator('#howto-view').isVisible()), 'howto opens with category menu');
    check((await page.locator('.howto-cat').count()) === cats.length, 'howto category buttons');
    await shot(page, vp, '02-howto-menu');
    // 基本ルールを開く
    await page.locator('.howto-cat[data-cat="basic"]').click();
    check(await page.locator('#howto-view').isVisible(), 'howto category opened');
    check((await page.locator('#howto-heading').textContent()) === '基本ルール', 'howto heading = category');
    check((await page.locator('#howto-page').textContent()) === '1 / ' + cats[0].n, 'howto page 1/N in category');
    for (let i = 0; i < 4; i++) await page.locator('#howto-next').click();
    check((await page.locator('#howto-page').textContent()) === '5 / ' + cats[0].n, 'howto next');
    await shot(page, vp, '02-howto');
    for (let i = 5; i < cats[0].n; i++) await page.locator('#howto-next').click();
    check((await page.locator('#howto-page').textContent()) === cats[0].n + ' / ' + cats[0].n, 'howto last page of category');
    check((await page.locator('#howto-next').textContent()) === '次の項目 ▶', 'howto last page shows next category');
    await page.locator('#howto-next').click();
    check((await page.locator('#howto-heading').textContent()) === '推理アタック' && (await page.locator('#howto-page').textContent()) === '1 / ' + cats[1].n, 'howto next category');
    await page.locator('#howto-close').click();
    check(await page.locator('#howto-menu').isVisible(), 'howto back to category menu');
    // 4人対戦（タッグ戦）
    await page.locator('.howto-cat[data-cat="tag"]').click();
    check(/タッグ戦のチーム構成/.test(await page.locator('.howto-title').textContent()), 'tag category first page');
    await shot(page, vp, '02-howto-tag');
    await page.locator('#howto-close').click(); // ‹ 項目一覧
    check(await page.locator('#howto-menu').isVisible(), 'howto header back → menu');
    // 最後の項目の最後のページ →「項目一覧へ」
    await page.locator('.howto-cat[data-cat="mission"]').click();
    for (let i = 1; i < cats[5].n; i++) await page.locator('#howto-next').click();
    check((await page.locator('#howto-next').textContent()) === '次の項目 ▶', 'mission last page shows tips category');
    await page.locator('#howto-next').click();
    check((await page.locator('#howto-heading').textContent()) === '名探偵の心得' && (await page.locator('#howto-page').textContent()) === '01 / 10', 'tips category opened'); // 中身は e2e-tips.js
    await page.locator('#howto-close').click();
    check(await page.locator('#howto-menu').isVisible(), 'howto menu after tips');
    await page.locator('#howto-close').click();
    await page.waitForSelector('#screen-title.is-active');

    // 設定（効果音OFFを保存）
    await page.locator('.title-btn[data-menu="settings"]').click();
    await page.locator('.toggle[data-setting="se"]').click();
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('secret4.settings.v1')).seEnabled === false), 'sound off saved');
    await page.locator('.toggle[data-setting="se"]').click();
    await page.locator('#settings-back').click();

    // 対戦設定
    await page.locator('.title-btn[data-menu="versus"]').click();
    await page.waitForSelector('#screen-setup.is-active');
    check(await page.locator('.seg-count[data-count="2"]').evaluate((b) => b.classList.contains('is-selected')), '2 players selected by default');
    check((await page.locator('.name-input').count()) === 2, '2 name inputs for 2 players');
    await page.locator('.choice-card').nth(1).click(); // 基本
    await page.locator('#setup-first .seg-btn').nth(1).click(); // 1P先攻
    await page.locator('.name-input').nth(0).fill('たろう');
    await page.locator('.name-input').nth(1).fill('');
    await shot(page, vp, '03-setup');
    await page.locator('#setup-start').click();
    await page.evaluate(fast);

    // 手札選択
    const h1 = [2, 4, 7, 9];
    const h2 = [1, 3, 5, 8];
    await chooseHand(page, h1, vp, '04-hand-p1');
    await page.waitForSelector('#screen-pass.is-active');
    const passRot = await page.evaluate(() => getComputedStyle(document.getElementById('pass-inner')).transform);
    check(/matrix\(-1/.test(passRot), '2P pass screen rotated');
    check(!(await page.evaluate(() => document.getElementById('screen-pass').textContent.includes('7'))), 'P1 hand not shown on pass');
    await shot(page, vp, '05-pass-p2');
    await chooseHand(page, h2, vp, null);
    await page.waitForSelector('#screen-battle.is-active');
    const names = await page.evaluate(() => S4.App.game.players.map((p) => p.name));
    check(names[0] === 'たろう' && names[1] === 'PLAYER 2', 'names applied/defaulted: ' + names);

    await waitUnlocked(page);
    await shot(page, vp, '06-battle-start');
    await layoutChecks(page, vp);
    check(await page.evaluate(() => S4.App.game.center.length === 12), 'center 12 cards');
    check(await page.evaluate(() => document.querySelectorAll('.hand-card.is-up').length === 0), 'all hands face-down at start');

    // ---- T1 (1P): ペア → ガード → 攻撃ミス → ノーダメージ
    const s = await memory(page, true);
    check(!!s, 'pair found');
    check(await page.evaluate(() => S4.App.game.players[0].guardActive), 'guard after pair');
    check(await page.waitForFunction((x) => x.every((i) => { const el = document.querySelector(`.slot[data-slot="${i}"]`); return el.classList.contains('is-matched') && el.querySelector('.card').classList.contains('is-up'); }), s, { timeout: 3000 }).then(() => true, () => false), 'pair slots stay face-up (matched)');
    check(await page.evaluate(() => !document.querySelector('.pa-lives, .pa-pairs')), 'no lives / pair chips');
    await shot(page, vp, '07-guard');
    await page.evaluate(() => { window.__menuTest = true; });
    // メニュー → ゲームに戻る
    await clickSel(page, '.pa[data-player="0"] .menu-btn');
    await page.waitForSelector('#modal .menu-item');
    await shot(page, vp, '08-menu');
    await page.locator('#modal .btn-gold').click();
    check(await page.locator('#modal').isHidden(), 'menu closed');
    await attack(page, 1, 0, false, { fiddle: true, vp, shot: '09-attack-panel-p1' });
    await page.waitForFunction(() => S4.App.game.currentPlayerIndex === 1 && S4.App.game.phase === 'memory_first', null, { timeout: 15000 });
    check(await page.evaluate(() => S4.App.game.players[0].hand.every((h) => !h.revealed)), 'guard prevented penalty');
    check(await page.evaluate(() => S4.App.game.players[0].stats.guardSuccesses === 1), 'guard success counted');
    check(await page.evaluate(() => !S4.App.game.players[0].guardActive), 'guard not carried');

    // ---- T2 (2P): 非ペア → 命中 → 連続攻撃 → ミス → ペナルティ
    await memory(page, false);
    check(await page.evaluate(() => S4.App.game.center.every((c) => !c.faceUp || c.matched)), 'non-pair flipped back');
    await attack(page, 0, 0, true, { vp, shot: '10-attack-panel-p2' });
    await waitUnlocked(page);
    check((await phase(page)) === 'combo_choice', 'combo choice after hit');
    await shot(page, vp, '11-combo-choice-p2');
    await clickSel(page, '.pa[data-player="1"] .pa-dock [data-action="continue"]');
    await attack(page, 0, 1, false);
    await waitUnlocked(page);
    check((await phase(page)) === 'penalty_select', 'penalty after miss');
    check(await page.evaluate(() => !S4.App.game.players[0].hand[1].revealed), 'missed card stays hidden');
    const penBtn = '.pa[data-player="1"] .pa-dock .btn-danger';
    check(await page.locator(penBtn).isDisabled(), 'penalty confirm disabled before choose');
    await page.locator('.hand-card[data-player="0"][data-card="2"]').click({ force: true }); // 相手のカードは選べない
    check(await page.evaluate(() => S4.App.game.turn.penaltyCard === null), 'cannot choose opponent card for penalty');
    await clickSel(page, '.hand-card[data-player="1"][data-card="2"]');
    check(await page.evaluate(() => !S4.App.game.players[1].hand[2].revealed), 'tap alone does not reveal');
    await shot(page, vp, '12-penalty-p2');
    await clickSel(page, penBtn);
    await page.waitForFunction(() => S4.App.game.currentPlayerIndex === 0, null, { timeout: 15000 });
    check(await page.evaluate(() => S4.App.game.players[1].hand[2].revealed), 'penalty card revealed');

    // ---- T3 (1P): 残り3枚を連続で当てて勝利
    await memory(page, false);
    const order = [0, 1, 3];
    for (let i = 0; i < order.length; i++) {
      await attack(page, 1, order[i], true);
      if (i < order.length - 1) {
        await waitUnlocked(page);
        await clickSel(page, '.pa[data-player="0"] .pa-dock [data-action="continue"]');
      }
    }
    await page.waitForSelector('.win-btn', { state: 'visible', timeout: 15000 });
    check((await phase(page)) === 'game_over', 'game over');
    check(await page.evaluate(() => document.querySelectorAll('.hand-card.is-up').length === 8), 'all hands revealed at end');
    await page.waitForTimeout(400);
    await shot(page, vp, '13-win');
    await page.locator('.win-btn').click();
    await page.waitForSelector('#screen-result.is-active');
    await shot(page, vp, '14-result');
    const res = await page.evaluate(() => Array.from(document.querySelectorAll('.res-table tbody tr')).map((tr) => Array.from(tr.children).map((c) => c.textContent)));
    const row = (label) => (res.find((r) => r[0] === label) || []).slice(1).join('|');
    check(!res.some((r) => r[0] === '勝者' || r[0] === 'そろえたペア'), 'no winner row (Ver.2.3.1)');
    check(row('ターン数') === '3ターン', 'turns: ' + row('ターン数'));
    check(row('攻撃回数') === '4回|2回', 'attacks: ' + row('攻撃回数'));
    check(row('攻撃成功数') === '3回|1回', 'hits: ' + row('攻撃成功数'));
    check(row('攻撃成功率') === '75%|50%', 'rate: ' + row('攻撃成功率'));
    check(row('コンボ数') === '3 COMBO|1 COMBO', 'maxcombo: ' + row('コンボ数'));
    check(row('ペア獲得数') === '1ペア|0ペア', 'pairs: ' + row('ペア獲得数'));
    check(row('ガード成功回数') === '', 'no guard-success row (Ver.2.0.2)');
    check(row('残りカード') === '3枚|0枚', 'remaining: ' + row('残りカード'));
    check((await page.locator('.res-perfect').count()) === 0, 'not perfect');
    await tapTargets(page);

    // ---- 再戦：PERFECT WIN（1P が1ターンで4枚）
    await page.locator('.res-actions .btn-gold').click();
    await page.evaluate(fast);
    check(await page.evaluate(() => S4.App.game.players.every((p) => p.hand.length === 0 && p.stats.attacks === 0)), 'rematch: fresh data');
    await chooseHand(page, [1, 2, 3, 4], vp, null);
    await chooseHand(page, [6, 7, 8, 9], vp, null);
    await waitUnlocked(page);
    check(await page.evaluate(() => S4.App.game.settings.difficulty === 'basic' && S4.App.game.firstPlayerIndex === 0), 'rematch same settings');
    await memory(page, false);
    for (let i = 0; i < 4; i++) {
      await attack(page, 1, i, true);
      if (i < 3) {
        await waitUnlocked(page);
        await clickSel(page, '.pa[data-player="0"] .pa-dock [data-action="continue"]');
      }
    }
    await page.waitForSelector('.win-perfect', { timeout: 15000 });
    await page.waitForSelector('.win-btn', { state: 'visible' });
    await shot(page, vp, '15-perfect');
    await page.locator('.win-btn').click();
    check((await page.locator('.res-perfect').count()) === 1, 'perfect shown in result');

    // ---- 初心者ルール：2P先攻、2Pがペナルティで敗北
    await page.locator('.res-actions .btn-ghost').nth(0).click(); // 対戦設定へ
    await page.waitForSelector('#screen-setup.is-active');
    await page.locator('.choice-card').nth(0).click();
    await page.locator('#setup-first .seg-btn').nth(2).click();
    await page.locator('#setup-start').click();
    await page.evaluate(fast);
    await chooseHand(page, [1, 3, 5, 7], vp, '16-hand-beginner');
    await chooseHand(page, [2, 4, 6, 8], vp, null);
    await waitUnlocked(page);
    check(await page.evaluate(() => S4.App.game.center.length === 8 && S4.App.game.rule.maxNumber === 8), 'beginner 8 field cards / 1-8');
    check(await page.evaluate(() => S4.App.game.currentPlayerIndex === 1), '2P first');
    check((await page.locator('.pa[data-player="1"] .num-btn').count()) === 8, 'beginner number buttons 1-8');
    await layoutChecks(page, vp);
    // 2P は毎ターン攻撃ミス→自分のカードを公開。1P はペアが取れればガード付きでミス、取れなければ1枚当てて終了。
    let lossByPenalty = false;
    for (let guardTurns = 0; guardTurns < 20; guardTurns++) {
      await waitUnlocked(page);
      if ((await phase(page)) === 'game_over') break;
      const cur = await page.evaluate(() => S4.App.game.currentPlayerIndex);
      if (cur === 1) {
        await memory(page, false);
        await attack(page, 0, 0, false);
        await waitUnlocked(page);
        const own = await page.evaluate(() => S4.App.game.players[1].hand.findIndex((h) => !h.revealed));
        await clickSel(page, `.hand-card[data-player="1"][data-card="${own}"]`);
        await clickSel(page, '.pa[data-player="1"] .pa-dock .btn-danger');
        await page.waitForFunction(() => S4.App.game.phase === 'game_over' || S4.App.game.currentPlayerIndex === 0, null, { timeout: 15000 });
        if (await page.evaluate(() => S4.App.game.phase === 'game_over')) lossByPenalty = true;
      } else {
        const gotPair = await memory(page, true);
        if (gotPair) {
          await attack(page, 1, await page.evaluate(() => S4.App.game.players[1].hand.findIndex((h) => !h.revealed)), false);
        } else {
          await memory(page, false);
          await attack(page, 1, await page.evaluate(() => S4.App.game.players[1].hand.findIndex((h) => !h.revealed)), true);
          await waitUnlocked(page);
          if ((await phase(page)) === 'game_over') break;
          await clickSel(page, '.pa[data-player="0"] .pa-dock [data-action="endturn"]');
        }
        await page.waitForFunction(() => S4.App.game.currentPlayerIndex === 1, null, { timeout: 15000 });
      }
    }
    await page.waitForFunction(() => S4.App.game.phase === 'game_over', null, { timeout: 15000 });
    console.log('    beginner game ended by ' + (lossByPenalty ? '2P penalty (self-reveal loss)' : '1P hit'));
    check(await page.evaluate(() => S4.App.game.winnerId === 0), 'winner after 2P cards all revealed');
    // 勝敗確定後は操作不可
    const clicksBlocked = await page.evaluate(() => {
      const before = JSON.stringify(S4.App.game.players.map((p) => p.hand));
      document.querySelector('.hand-card[data-player="1"]').click();
      return before === JSON.stringify(S4.App.game.players.map((p) => p.hand)) && S4.App.game.phase === 'game_over';
    });
    check(clicksBlocked, 'no actions after game over');

    // 画面サイズ変更で状態が消えない
    const snap = await page.evaluate(() => JSON.stringify(S4.App.game.result));
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(200);
    check(snap === (await page.evaluate(() => JSON.stringify(S4.App.game.result))), 'resize keeps state');
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // ---- メニューからタイトルへ（確認ダイアログ）
    await page.waitForSelector('.win-btn', { state: 'visible' });
    await page.locator('.win-btn').click();
    await page.locator('.res-actions .btn-ghost').nth(1).click();
    await page.waitForSelector('#screen-title.is-active');

    // 対戦途中のメニュー：やり直し・タイトル（キャンセル→実行）
    await page.locator('.title-btn[data-menu="versus"]').click();
    await page.locator('#setup-start').click();
    await page.evaluate(fast);
    await chooseHand(page, [1, 2, 3, 4], vp, null);
    await chooseHand(page, [1, 2, 3, 4], vp, null);
    await waitUnlocked(page);
    await clickSel(page, '.pa[data-player="1"] .menu-btn');
    await page.waitForTimeout(400);
    check(/matrix\(-1/.test(await page.evaluate(() => getComputedStyle(document.querySelector('.modal-box')).transform)), 'menu from 2P side rotated');
    await page.locator('#modal .menu-item').nth(2).click(); // タイトルに戻る
    await page.waitForSelector('#modal .modal-text');
    await page.locator('#modal .btn-ghost').click(); // いいえ → メニューに戻る
    await page.locator('#modal .menu-item').nth(1).click(); // やり直す
    await page.locator('#modal .btn-danger').click();
    await page.waitForSelector('#screen-pass.is-active');
    check(!(await page.evaluate(() => S4.App.battle)), 'battle destroyed on restart');
    await page.locator('#screen-pass .btn-text').click();
    await page.locator('#modal .btn-danger').click();
    await page.waitForSelector('#screen-setup.is-active');
    check(await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('secret4.settings.v1'));
      // 設定のみ（手札・中央カード・CPUの記憶は保存しない）
      const allowed = 'bgmEnabled,bgmVolume,cpuSpeechEnabled,cpuSpeed,effectMode,furiganaEnabled,lastCpuDifficulty,lastCpuFirstPlayer,lastCpuKingRule,lastCpuLevel,lastCpuLevels,lastCpuPlayerCount,' +
        'lastDifficulty,lastFirstPlayer,lastKingRule,lastPlayerCount,lastVersusLevels,lastVersusTypes,seEnabled,seVolume';
      return s.lastDifficulty === 'beginner' && s.lastFirstPlayer === 1 && s.lastPlayerCount === 2 &&
        s.lastVersusTypes.join() === 'human,human,human,human' &&
        Object.keys(s).sort().join() === allowed;
    }), 'storage has only prefs (difficulty/first/types/levels/speed/king)');

    check(errors.length === 0, 'no console errors: ' + errors.join(' / '));
    await ctx.close();
  }
  await browser.close();
  console.log(`\n[${engineName}] ${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
