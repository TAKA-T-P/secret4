/* SECRET 4 - 3～4人対戦のブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-multi.js [webkit|chromium] [出力フォルダ]
 *
 * 3人・4人 × 初心者・基本 の4通りを、5種類の画面サイズで、実際にクリック操作して最後まで対戦する。
 * 確認内容：座席ごとの回転、各プレイヤーから見た手札の昇順、画面内に収まること、重なりがないこと、
 * タップ位置の当たり判定、攻撃相手の固定、脱落者を攻撃できないこと、脱落後もレイアウトが変わらないこと、
 * 各座席からのメニューの向き、リザルトの向きと回転ボタン、画面サイズ変更後も続行できること、コンソールエラーがないこと。
 * 正解の数字は window.S4.App.game から取得する（テスト専用の参照）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, shots: true },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, shots: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
  { name: 'pc', width: 1440, height: 900, touch: false }
];
const CONFIGS = [
  { n: 3, diff: 'beginner', max: 7, center: 9 },
  { n: 3, diff: 'basic', max: 8, center: 12 },
  { n: 4, diff: 'beginner', max: 6, center: 8 },
  { n: 4, diff: 'basic', max: 7, center: 12 }
];
// 座席の回転：2人 [0,180]／3人 [0,180,90]／4人 [0,90,180,270]
const ROT = { 3: [0, 180, 90], 4: [0, 90, 180, 270] };
const SEAT = { 3: ['bottom', 'top', 'left'], 4: ['bottom', 'left', 'top', 'right'] };
const ORDER = { 3: [0, 2, 1], 4: [0, 1, 2, 3] };

let failures = 0;
let checks = 0;
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log('    FAIL: ' + msg);
  }
}

const fast = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 200, PAIR_SHOW_MS: 120, FLIP_MS: 100, BATTLE_START_MS: 120,
    TURN_BANNER_MS: 100, BANNER_MS: 100, GUARD_BANNER_MS: 120, COMBO_BANNER_MS: 100, PENALTY_RESULT_MS: 100,
    WIN_BUTTON_DELAY_MS: 150, DECLARE_MS: 150, ELIMINATED_MS: 150 });`;

/** transform 行列から回転角（0/90/180/270）を求める */
function matrixDeg(t) {
  if (!t || t === 'none') return 0;
  const m = t.match(/matrix\(([^)]+)\)/);
  if (!m) return NaN;
  const v = m[1].split(',').map(Number);
  const deg = Math.round(Math.atan2(v[1], v[0]) * 180 / Math.PI);
  return (deg + 360) % 360;
}

async function waitIdle(page) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (g && g.phase === 'game_over') return true;
    return b && !b.locked && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 20000 });
}
const G = (page, fn, arg) => page.evaluate(fn, arg);
const phase = (page) => G(page, () => S4.App.game.phase);

/** 要素の中心をタップしたとき、その要素自身（または子孫）に当たるか */
async function hitTest(page, sel) {
  return G(page, (s) => Array.from(document.querySelectorAll(s)).filter((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return true;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  }).map((el) => el.dataset.player + ':' + (el.dataset.card || el.dataset.slot)), sel);
}

/** 盤面の配置を取得する */
async function snapshot(page) {
  return G(page, () => {
    const rect = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const g = S4.App.game;
    return {
      doc: { w: window.innerWidth, h: window.innerHeight },
      areas: Array.from(document.querySelectorAll('.pa')).map((el) => Object.assign(rect(el), {
        p: +el.dataset.player,
        seat: el.dataset.seat,
        t2: getComputedStyle(el.querySelector('.pa-inner')).transform
      })),
      center: rect(document.querySelector('.center-area')),
      slots: Array.from(document.querySelectorAll('.slot')).map(rect),
      cards: Array.from(document.querySelectorAll('.hand-card')).map((el) => Object.assign(rect(el), { p: +el.dataset.player, c: +el.dataset.card })),
      menus: Array.from(document.querySelectorAll('.pa .menu-btn')).map(rect),
      values: g.players.map((p) => p.hand.map((c) => c.value)),
      squareFront: document.querySelectorAll('.slot .front-square').length,
      squareCards: document.querySelectorAll('.slot .card.square').length,
      cls: document.getElementById('battle').className
    };
  });
}

function layoutChecks(r, cfg, label) {
  const within = (a) => a.l >= -1 && a.t >= -1 && a.r <= r.doc.w + 1 && a.b <= r.doc.h + 1;
  const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
  check(r.areas.length === cfg.n, label + 'area count');
  check(r.areas.every(within), label + 'areas within viewport');
  check(r.slots.every(within), label + 'center slots within viewport');
  check(r.cards.every(within), label + 'hand cards within viewport');
  check(r.menus.every(within), label + 'menu buttons within viewport');
  let ov = false;
  for (let i = 0; i < r.areas.length; i++) {
    for (let j = i + 1; j < r.areas.length; j++) if (overlap(r.areas[i], r.areas[j])) ov = true;
    if (overlap(r.areas[i], r.center)) ov = true;
  }
  check(!ov, label + 'areas/center do not overlap');
  let sov = false;
  for (let i = 0; i < r.slots.length; i++) for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) sov = true;
  check(!sov, label + 'center slots do not overlap');
  check(r.slots.length === cfg.center, label + 'center count ' + r.slots.length);
  check(r.slots.every((s) => Math.abs(s.w - s.h) < 1.5), label + 'center cards are square');
  check(r.squareCards === cfg.center, label + 'square center card views');
  // 手札はそれぞれのエリアの中
  r.cards.forEach((c) => {
    const a = r.areas.find((x) => x.p === c.p);
    if (!(c.l >= a.l - 1 && c.r <= a.r + 1 && c.t >= a.t - 1 && c.b <= a.b + 1)) check(false, label + `card ${c.p}:${c.c} inside its area`);
  });
  // 座席・回転・時計回りの配置
  r.areas.forEach((a) => {
    check(a.seat === SEAT[cfg.n][a.p], label + `P${a.p + 1} seat ${a.seat}`);
    check(matrixDeg(a.t2) === ROT[cfg.n][a.p], label + `P${a.p + 1} rotation ${matrixDeg(a.t2)} (${a.t2})`);
    const cx = (a.l + a.r) / 2;
    const cy = (a.t + a.b) / 2;
    const ccx = (r.center.l + r.center.r) / 2;
    const ccy = (r.center.t + r.center.b) / 2;
    const ok = { bottom: cy > r.center.b, top: cy < r.center.t, left: cx < r.center.l, right: cx > r.center.r }[a.seat];
    check(ok, label + `P${a.p + 1} positioned at ${a.seat}`);
    void ccx; void ccy;
  });
  // 各プレイヤーから見た手札の並び：本人の「右方向」に向かって index が増え、データは昇順
  const dir = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  for (let p = 0; p < cfg.n; p++) {
    const d = dir[ROT[cfg.n][p]];
    const proj = r.cards.filter((c) => c.p === p).sort((a, b) => a.c - b.c).map((c) => (c.l + c.w / 2) * d[0] + (c.t + c.h / 2) * d[1]);
    const inc = proj.every((v, i) => i === 0 || v > proj[i - 1]);
    check(inc, label + `P${p + 1} hand ascending from own view`);
    const vals = r.values[p];
    check(vals.every((v, i) => i === 0 || v > vals[i - 1]), label + `P${p + 1} data ascending ${vals}`);
  }
  check(r.cards.every((c) => Math.min(c.w, c.h) >= 24), label + 'hand cards >= 24px');
}

/** 手札選択（UI操作）。index番目のプレイヤー */
async function chooseHand(page, cfg, idx, vp, shotName) {
  await page.waitForSelector('#screen-pass.is-active .btn-gold');
  const pass = await G(page, () => {
    const el = document.getElementById('pass-inner');
    const box = document.querySelector('#screen-pass .pass-box').getBoundingClientRect();
    return {
      progress: document.querySelector('.pass-progress').textContent,
      warn: document.querySelector('.pass-warn').textContent,
      t: getComputedStyle(el).transform,
      box: { l: box.left, t: box.top, r: box.right, b: box.bottom },
      doc: { w: innerWidth, h: innerHeight }
    };
  });
  check(pass.progress === `PLAYER ${idx + 1} / ${cfg.n}`, 'pass progress ' + pass.progress);
  check(pass.warn.indexOf('ほかのプレイヤーは画面を見ないでください') >= 0, 'pass warning text');
  check(matrixDeg(pass.t) === ROT[cfg.n][idx], `pass screen rotated for P${idx + 1}: ${pass.t}`);
  const inView = (b) => b.l >= -1 && b.t >= -1 && b.r <= pass.doc.w + 1 && b.b <= pass.doc.h + 1;
  check(inView(pass.box), 'pass box within viewport');
  if (shotName) await page.screenshot({ path: path.join(outDir, shotName + '-pass.png') });
  await page.locator('#screen-pass .btn-gold').click();
  await page.waitForSelector('#screen-hand.is-active .hs-card');
  const hs = await G(page, () => {
    const el = document.getElementById('hand-inner');
    const rs = Array.from(document.querySelectorAll('#hand-inner .hs-card, #hand-inner .hs-confirm')).map((x) => {
      const b = x.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom };
    });
    return { t: getComputedStyle(el).transform, rs, n: document.querySelectorAll('.hs-card').length, progress: document.querySelector('.hs-progress').textContent, doc: { w: innerWidth, h: innerHeight } };
  });
  check(hs.n === cfg.max, 'hand select shows 1..' + cfg.max);
  check(matrixDeg(hs.t) === ROT[cfg.n][idx], `hand screen rotated for P${idx + 1}`);
  check(hs.progress === `PLAYER ${idx + 1} / ${cfg.n}`, 'hand progress');
  check(hs.rs.every((b) => b.l >= -1 && b.t >= -1 && b.r <= hs.doc.w + 1 && b.b <= hs.doc.h + 1), 'hand select cards/confirm within viewport');
  // タップ位置の当たり判定（回転した画面でも正しいカードが反応する）
  const miss = await hitTest(page, '#hand-inner .hs-card');
  check(miss.length === 0, 'hand select hit-test ' + miss);
  const values = [];
  while (values.length < 4) {
    const v = 1 + Math.floor(Math.random() * cfg.max);
    if (values.indexOf(v) < 0) values.push(v);
  }
  for (const v of values) await page.locator('.hs-card').nth(v - 1).click();
  const prev = await page.locator('.hs-preview .big').allTextContents();
  check(JSON.stringify(prev.map(Number)) === JSON.stringify(values.slice().sort((a, b) => a - b)), 'preview ascending');
  if (shotName) await page.screenshot({ path: path.join(outDir, shotName + '-hand.png') });
  await page.locator('.hs-confirm').click();
  check((await page.locator('#hand-inner .hs-card').count()) === 0, 'hand cleared after confirm');
  return values.sort((a, b) => a - b);
}

async function flipMemory(page, wantPair) {
  const slots = await G(page, (pair) => {
    const c = S4.App.game.center;
    let fallback = null;
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++) {
        if (!c[i].card || !c[j].card) continue;
        if (!fallback) fallback = [i, j];
        if ((c[i].card.value === c[j].card.value) === pair) return [i, j];
      }
    return fallback;
  }, wantPair);
  await page.locator(`.slot[data-slot="${slots[0]}"]`).click();
  await page.locator(`.slot[data-slot="${slots[1]}"]`).click();
  await waitIdle(page);
}

/** 1回の攻撃をUIで行う */
async function attackOnce(page, def, ci, correct) {
  await page.locator(`.hand-card[data-player="${def}"][data-card="${ci}"]`).click();
  const ok = (await phase(page)) === 'attack_number';
  check(ok, `target ${def}:${ci} selected by tap`);
  if (!ok) return false;
  check(await page.locator('.co-box').isVisible(), 'number panel visible');
  const box = await G(page, () => {
    const b = document.querySelector('.co-box').getBoundingClientRect();
    return { l: b.left, t: b.top, r: b.right, b: b.bottom, t2: getComputedStyle(document.querySelector('.co-box')).transform, doc: { w: innerWidth, h: innerHeight }, rot: S4.App.game.currentPlayer.rotation };
  });
  check(box.l >= -1 && box.t >= -1 && box.r <= box.doc.w + 1 && box.b <= box.doc.h + 1, 'number panel within viewport');
  check(matrixDeg(box.t2) === box.rot, `number panel rotated to current player ${matrixDeg(box.t2)} vs ${box.rot}`);
  const mini = await page.locator('.co-box .ap-mini-lbl').textContent();
  check(mini === '相手の手札（小さい順）', 'mini preview label');
  const truth = await G(page, (a) => S4.App.game.players[a[0]].hand[a[1]].value, [def, ci]);
  const max = await G(page, () => S4.App.game.rule.maxNumber);
  const n = correct ? truth : (truth % max) + 1;
  await page.locator(`.co-box .num-btn[data-n="${n}"]`).click();
  await page.locator('.co-box .btn-attack').click();
  await waitIdle(page);
  return true;
}

async function runConfig(browser, vp, cfg) {
  const label = `${cfg.n}p-${cfg.diff}`;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#screen-title.is-active .title-btn');
  const shotBase = vp.shots ? path.join(outDir, `${engineName}-${vp.name}-${label}`) : null;
  const shot = async (name) => { if (shotBase) await page.screenshot({ path: shotBase + '-' + name + '.png' }); };

  // ---- 対戦設定
  await page.locator('.title-btn[data-menu="versus"]').click();
  await page.waitForSelector('#screen-setup.is-active');
  await page.locator(`.seg-count[data-count="${cfg.n}"]`).click();
  check((await page.locator('.name-input').count()) === cfg.n, label + ' name inputs = ' + cfg.n);
  check((await page.locator('#setup-first .seg-btn').count()) === cfg.n + 1, label + ' first-player options');
  await page.locator(`.choice-card[data-difficulty="${cfg.diff}"]`).click();
  const info = await page.locator(`.choice-card[data-difficulty="${cfg.diff}"]`).textContent();
  check(info.indexOf('1～' + cfg.max) >= 0 && info.indexOf('中央カード：' + cfg.center + '枚') >= 0 && info.indexOf('1人の手札：4枚') >= 0, label + ' difficulty info ' + info);
  // 長い名前・HTMLのような名前も文字として表示される
  await page.locator('.name-input').nth(0).fill('<b>X</b>長い名前のプレイヤー');
  await page.locator('#setup-first .seg-btn').nth(0).click(); // ランダム
  await shot('01-setup');
  await page.locator('#setup-start').click();
  await page.evaluate(fast);

  // ---- 手札選択（プレイヤー番号順）
  for (let i = 0; i < cfg.n; i++) await chooseHand(page, cfg, i, vp, shotBase && i === cfg.n - 1 ? shotBase + '-02-last' : null);
  await page.waitForSelector('#screen-battle.is-active');
  check(await G(page, () => !document.querySelector('#screen-battle b') || !Array.from(document.querySelectorAll('.pa-name-text')).some((e) => e.children.length)), label + ' name not parsed as HTML');
  check(await G(page, () => document.querySelector('.pa[data-player="0"] .pa-name-text').textContent.startsWith('<b>X</b>')), label + ' name shown as text');
  await waitIdle(page);
  check(JSON.stringify(await G(page, () => S4.App.game.turnOrder)) === JSON.stringify(ORDER[cfg.n]), label + ' turn order clockwise');
  const r0 = await snapshot(page);
  layoutChecks(r0, cfg, label + ' ');
  const missHand = await hitTest(page, '.hand-card');
  check(missHand.length === 0, label + ' hand hit-test ' + missHand);
  const missSlot = await hitTest(page, '.slot');
  check(missSlot.length === 0, label + ' slot hit-test ' + missSlot);
  await shot('03-battle');
  console.log(`    ${label}: ${r0.cls.replace(/battle|multi|is-over/g, '').trim()}`);

  // ---- 各座席からのメニュー（向き・画面内）
  for (let p = 0; p < cfg.n; p++) {
    await page.locator(`.pa[data-player="${p}"] .menu-btn`).click();
    await page.waitForSelector('#modal .modal-box');
    await page.waitForTimeout(250);
    const m = await G(page, () => {
      const b = document.querySelector('.modal-box').getBoundingClientRect();
      return { t: getComputedStyle(document.querySelector('.modal-box')).transform, l: b.left, tp: b.top, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight };
    });
    check(matrixDeg(m.t) === ROT[cfg.n][p], `${label} menu from P${p + 1} rotated ${matrixDeg(m.t)}`);
    check(m.l >= -1 && m.tp >= -1 && m.r <= m.w + 1 && m.b <= m.h + 1, `${label} menu from P${p + 1} within viewport`);
    if (p === cfg.n - 1) await shot('04-menu-P' + (p + 1));
    await page.locator('#modal .menu-item').nth(0).click(); // ゲームに戻る
    await page.waitForSelector('#modal', { state: 'hidden' });
  }

  // ---- 対戦（UI操作で最後まで）
  let turns = 0;
  let lockChecked = false;
  let elimChecked = false;
  let resized = false;
  let shotPanel = false;
  let shotCombo = false;
  let shotElim = false;
  while ((await phase(page)) !== 'game_over' && turns < 120) {
    await waitIdle(page);
    let ph = await phase(page);
    if (ph === 'game_over') break;
    const cur = await G(page, () => S4.App.game.currentPlayerIndex);
    if (ph === 'memory_first') {
      await flipMemory(page, Math.random() < 0.4);
      ph = await phase(page);
      if (ph !== 'attack_target') continue; // 不一致でターン終了
    }
    if (ph !== 'attack_target') { turns++; continue; }
    // 攻撃相手：生存している相手からランダム
    const pick = await G(page, () => {
      const g = S4.App.game;
      const alive = g.players.filter((p) => !p.eliminated && p.id !== g.currentPlayerIndex);
      const p = alive[Math.floor(Math.random() * alive.length)];
      const ci = p.hand.findIndex((c) => !c.revealed);
      return [p.id, ci];
    });
    // 脱落者のカードは選べない
    const out = await G(page, () => S4.App.game.players.filter((p) => p.eliminated).map((p) => p.id));
    if (out.length) {
      await page.locator(`.hand-card[data-player="${out[0]}"][data-card="0"]`).click({ force: true });
      check((await phase(page)) === 'attack_target', label + ' eliminated player not targetable');
    }
    if (!shotPanel) {
      await page.locator(`.hand-card[data-player="${pick[0]}"][data-card="${pick[1]}"]`).click();
      await page.waitForTimeout(350);
      await shot('05-panel');
      // キャンセルして選び直し
      await page.locator('.co-box .btn-cancel').click();
      check((await phase(page)) === 'attack_target', label + ' cancel returns to target select');
      shotPanel = true;
    }
    const correct = Math.random() < 0.8;
    if (!(await attackOnce(page, pick[0], pick[1], correct))) break;
    // 連続攻撃
    while ((await phase(page)) === 'combo_choice') {
      if (!shotCombo) { await page.waitForTimeout(300); await shot('06-combo'); shotCombo = true; }
      const lockId = await G(page, () => S4.App.game.turn.turnTargetPlayerId);
      check(lockId === pick[0], label + ' target locked to first attacked player');
      const lockedVis = await G(page, (id) => document.querySelector(`.pa[data-player="${id}"]`).classList.contains('is-locked-target'), lockId);
      check(lockedVis, label + ' locked player highlighted');
      await page.locator('.co-box [data-action="continue"]').click();
      await waitIdle(page);
      // 他の相手は選べない（エンジンでも拒否される）
      const other = await G(page, (id) => {
        const g = S4.App.game;
        const p = g.players.find((x) => !x.eliminated && x.id !== id && x.id !== g.currentPlayerIndex);
        if (!p) return null;
        const ci = p.hand.findIndex((c) => !c.revealed);
        return [p.id, ci, g.canTarget(p.id, ci), g.selectTarget(p.id, ci).ok];
      }, lockId);
      if (other) {
        check(other[2] === false && other[3] === false, label + ' engine rejects other target during combo');
        await page.locator(`.hand-card[data-player="${other[0]}"][data-card="${other[1]}"]`).click({ force: true });
        check((await phase(page)) === 'attack_target', label + ' tap on other player ignored during combo');
        lockChecked = true;
      }
      const ci = await G(page, (id) => S4.App.game.players[id].hand.findIndex((c) => !c.revealed), lockId);
      if (ci < 0) break;
      if (!(await attackOnce(page, lockId, ci, Math.random() < 0.7))) break;
    }
    ph = await phase(page);
    if (ph === 'penalty_select') {
      const mine = await G(page, () => {
        const p = S4.App.game.currentPlayer;
        return [p.id, p.hand.findIndex((c) => !c.revealed)];
      });
      check(await page.locator('.co-box [data-action="penalty"]').isDisabled(), label + ' penalty button disabled before choosing');
      await page.locator(`.hand-card[data-player="${mine[0]}"][data-card="${mine[1]}"]`).click();
      await page.locator('.co-box [data-action="penalty"]').click();
      await waitIdle(page);
    }
    // 脱落後もレイアウトが変わらない
    const elim = await G(page, () => S4.App.game.players.filter((p) => p.eliminated).length);
    if (elim && !elimChecked && (await phase(page)) !== 'game_over') {
      const r1 = await snapshot(page);
      const same = r1.areas.every((a, i) => Math.abs(a.l - r0.areas[i].l) < 1 && Math.abs(a.t - r0.areas[i].t) < 1 && Math.abs(a.w - r0.areas[i].w) < 1 && Math.abs(a.h - r0.areas[i].h) < 1);
      check(same, label + ' layout unchanged after elimination');
      const dim = await G(page, () => Array.from(document.querySelectorAll('.pa.is-eliminated')).length);
      check(dim === elim, label + ' eliminated area dimmed');
      if (!shotElim) { await shot('07-eliminated'); shotElim = true; }
      elimChecked = true;
    }
    // 画面サイズを変更しても続行できる
    if (!resized && turns === 3) {
      await page.waitForTimeout(900); // カードの演出（拡大など）が終わるのを待つ
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(250);
      const rr = await snapshot(page);
      layoutChecks(rr, cfg, label + ' [rotated viewport] ');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(250);
      resized = true;
    }
    turns++;
    void cur;
  }
  check((await phase(page)) === 'game_over', label + ' game finished via UI (turn loops ' + turns + ')');
  void lockChecked;

  // ---- 勝利・リザルト
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 15000 });
  const res = await G(page, () => S4.App.game.result);
  const winRot = await G(page, () => S4.App.game.players[S4.App.game.winnerId].rotation);
  check(matrixDeg(await G(page, () => getComputedStyle(document.querySelector('.win-box')).transform)) === winRot, label + ' win box faces winner');
  await shot('08-win');
  await page.locator('.win-btn').click();
  await page.waitForSelector('#screen-result.is-active .res-ranking');
  const ranks = await page.locator('.res-rank .rk-num').allTextContents();
  check(JSON.stringify(ranks) === JSON.stringify(Array.from({ length: cfg.n }, (_, i) => (i + 1) + '位')), label + ' ranking 1..N ' + ranks);
  check(res.eliminationOrder.length === cfg.n - 1, label + ' elimination order length');
  check(res.players[res.winnerId].rank === 1, label + ' winner rank 1');
  const rt = await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform);
  check(matrixDeg(rt) === winRot, label + ' result faces winner');
  const head = await page.locator('.res-table').textContent();
  check(head.indexOf('撃破人数') >= 0 && head.indexOf('生存ターン数') >= 0, label + ' result has knockouts & survival turns');
  await page.waitForTimeout(300);
  await shot('09-result');
  await page.locator('.res-rotate[data-rotate="right"]').click();
  check(matrixDeg(await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform)) === (winRot + 90) % 360, label + ' result rotate right');
  const fits = await G(page, () => {
    const b = document.querySelector('.res-wrap').getBoundingClientRect();
    const i = document.getElementById('result-inner').getBoundingClientRect();
    return i.left >= -1 && i.top >= -1 && i.right <= innerWidth + 1 && i.bottom <= innerHeight + 1 && b.width > 0;
  });
  check(fits, label + ' rotated result within viewport');
  await page.locator('.res-rotate[data-rotate="left"]').click();
  check(matrixDeg(await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform)) === winRot, label + ' result rotate left');

  // ---- もう一度（同じ設定・すべてリセット）
  await page.locator('.res-actions .btn-gold').click();
  await page.waitForSelector('#screen-pass.is-active');
  const again = await G(page, () => ({ n: S4.App.settings.playerCount, d: S4.App.settings.difficulty, battle: !!S4.App.battle }));
  check(again.n === cfg.n && again.d === cfg.diff && !again.battle, label + ' replay keeps settings and resets');
  const prog = await page.locator('.pass-progress').textContent();
  check(prog === `PLAYER 1 / ${cfg.n}`, label + ' replay starts from PLAYER 1 hand selection');
  const stored = await G(page, () => JSON.parse(localStorage.getItem('secret4.settings.v1')));
  check(stored.lastPlayerCount === cfg.n && !('hands' in stored) && !('center' in stored), label + ' storage: player count only, no secrets');

  check(errors.length === 0, label + ' no console errors: ' + errors.join(' / '));
  await ctx.close();
}

async function run() {
  const engine = engineName === 'chromium' ? chromium : webkit;
  const browser = await engine.launch();
  for (const vp of VIEWPORTS) {
    console.log(`[${engineName}] ${vp.name} ${vp.width}x${vp.height}`);
    for (const cfg of CONFIGS) await runConfig(browser, vp, cfg);
  }
  await browser.close();
  console.log(`\n[${engineName}] ${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
