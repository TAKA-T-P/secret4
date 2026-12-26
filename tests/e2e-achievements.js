/* SECRET 4 - 累積プレイ記録・実績コレクション（Ver.2.2.0）のブラウザテスト（Playwright）
 *
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-achievements.js [webkit|chromium] [出力フォルダ] [画面サイズ名（省略時はすべて）]
 *
 * 毎回まっさらなブラウザの状態から、実際の対戦と、使い捨てのブラウザに書き込んだ保存データの両方で確認する。
 *   1. タイトル（ボタンの並び・高さ・画面内・NEW）と探偵ファイル（初期表示・一覧・絞り込み・全81種類の詳細）
 *   2. CPU対戦の勝利／敗北：確定した瞬間に1回だけ記録・対戦中は演出を出さない・リザルト後に表示・再読み込み後も維持
 *   3. 3人対戦での脱落：脱落の時点で記録し、スキップして決着しても二重に加算しない
 *   4. 途中終了・みんなで対戦（人間1人＋CPU）は記録しない／名探偵への道は記録する
 *   5. 攻略記録からの自動付与・レアリティ別の演出・複数同時獲得・全コンプリート（1回だけ）・シンプル演出
 *   6. リセット（確認2回・ほかの保存データは変えない）・保存できない状態でも対戦を続けられる・壊れたデータからの復旧
 * 正解の数字は window.S4.App.game から取得する（人間側の操作を決めるためだけのテスト専用の参照）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const KEY = 'secret4.records.v1';
const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180, cols: [4, 5] },
  { name: 'ipad-landscape', width: 1180, height: 820, cols: [5, 6] },
  { name: 'phone-portrait', width: 390, height: 844, cols: [3, 3] },
  // ブラウザのバーで表示領域が低くなったスマートフォン縦（iPhone Safari）
  { name: 'phone-portrait-short', width: 375, height: 511, cols: [3, 3] },
  { name: 'phone-landscape', width: 844, height: 390, cols: [5, 6] },
  { name: 'pc', width: 1440, height: 900, cols: [6, 8] }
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

const readKey = (page, k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x)), k);
const saved = (page) => readKey(page, KEY);
const others = (page) => page.evaluate((k) => {
  const o = {};
  Object.keys(localStorage).sort().forEach((x) => { if (x.indexOf(k) !== 0) o[x] = localStorage.getItem(x); });
  return JSON.stringify(o);
}, KEY);
const active = (page, id, ms) => page.waitForSelector('#screen-' + id + '.is-active', { timeout: ms || 20000 });
const layerOpen = (page) => page.evaluate(() => S4.AchievementEffects.isOpen());

/** 要素が画面内に収まり、その中心がほかの要素に隠れていない */
const reachable = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return false;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && (hit === el || el.contains(hit));
}, sel);
const noOverflow = (page) => page.evaluate(() => {
  const s = document.querySelector('.screen.is-active');
  return s.scrollWidth <= s.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1;
});

async function newPage(browser, vp, data, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: vp.width, height: vp.height } }, opts || {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const all = Object.assign({ 'secret4.tutorial.v1': { schemaVersion: 1, introSeen: true, completed: false } }, d);
    Object.keys(all).forEach((k) => localStorage.setItem(k, typeof all[k] === 'string' ? all[k] : JSON.stringify(all[k])));
  }, data || {});
  await page.goto(URL);
  await active(page, 'title');
  await page.evaluate(fast);
  return { ctx, page, errors };
}

/** 保存データを作る。unlocked：獲得済みにする実績 */
function recordsData(edit, unlocked, extra) {
  const { S4 } = require('./records-common.js');
  const s = S4.RecordsStorage.emptyState();
  if (edit) edit(s.records);
  s.achievements.unlockedIds = unlocked || [];
  Object.assign(s.achievements, extra || {});
  return s;
}
function missionData(ids, all) {
  const stages = {};
  ids.forEach((id) => { stages[id] = { attempts: 1, completedBattles: 1, wins: 1, losses: 0, missions: { win: true, defense: all !== false, special: all !== false } }; });
  return { schemaVersion: 2, ruleVersion: '2.0.0', missionRevision: '2.0.1', prologueSeen: true, legacyNoticeSeen: true, stages,
    seenCelebrationIds: ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock', 'complete', 'all-stars'] };
}

/* ---------------- 対戦 ---------------- */

async function startBattle(page, mode, cfg) {
  await page.evaluate((a) => {
    const cur = S4.App.modeSettings[a.mode];
    Object.assign(cur, a.cfg);
  }, { mode, cfg });
  await page.locator('.title-btn[data-menu="' + mode + '"]').click();
  await active(page, 'setup');
  await page.locator('#setup-start').click();
  await active(page, 'hand');
  await chooseHand(page);
}
async function chooseHand(page) {
  await page.locator('#hand-inner .btn-ghost').first().click();
  await page.locator('.hs-confirm').click();
  await active(page, 'battle');
}
async function waitTurn(page) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (!b || !g || g.phase === 'game_over' || document.querySelector('#modal:not([hidden]) .spectate-box')) return true;
    return b._inputOpen() && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 60000 });
  return page.evaluate(() => ({
    ph: S4.App.game && S4.App.game.phase,
    spec: !!document.querySelector('#modal:not([hidden]) .spectate-box'),
    hits: S4.App.game.players[0].stats.hits
  }));
}
async function humanMove(page, ph, win) {
  if (ph === 'memory_first' || ph === 'memory_second') {
    const n = await page.locator('.slot.is-selectable').count();
    await page.locator('.slot.is-selectable').nth(Math.floor(Math.random() * n)).click();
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
/** style：'win' 必ず当て続ける／'lose' 1回だけ当て、あとは外す。決着か観戦の選択まで進める */
async function play(page, style, label) {
  let during = false;
  for (let i = 0; i < 600; i++) {
    const s = await waitTurn(page);
    if (await layerOpen(page)) during = true;
    if (s.spec || s.ph === 'game_over') {
      check(!during, label + '対戦中に獲得演出が出ない');
      return s.spec ? 'spectate' : 'over';
    }
    // 'lose'：最初の1回を当てた直後の「続けて攻撃」は選ばずにターンを終える
    await humanMove(page, s.ph, style === 'win' || (s.ph === 'attack_target' && s.hits === 0));
  }
  throw new Error(label + 'battle did not finish');
}
async function toResult(page, screen) {
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
  await page.locator('.win-btn').click();
  await active(page, screen || 'result');
}
async function closeLayer(page) {
  await page.waitForSelector('.ach-box [data-action="ach-ok"]', { timeout: 15000 });
  await page.waitForTimeout(700); // 登場の動きが終わるのを待つ
  await page.locator('[data-action="ach-ok"]').click();
}

/* ---------------- 本体 ---------------- */

async function run(browser, vp) {
  const L = vp.name + ': ';
  const all80 = Object.keys(recordsDataAll()).length;
  let shotPage = null;
  const shot = async (n) => {
    await shotPage.waitForTimeout(250);
    await shotPage.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-ach-${n}.png`) });
  };

  /* ---- 1. タイトル・探偵ファイル（記録なし） ---- */
  {
    const { ctx, page, errors } = await newPage(browser, vp);
    shotPage = page;
    const menu = await page.evaluate(() => Array.from(document.querySelectorAll('.title-btn')).map((b) => {
      const r = b.getBoundingClientRect();
      const t = b.querySelector('.tb-label').getBoundingClientRect();
      return { id: b.dataset.menu, top: Math.round(r.top), h: Math.round(r.height), in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, label: t.left >= r.left && t.right <= r.right + 0.5, oneLine: t.height < 40 };
    }));
    check(menu.map((m) => m.id).join() === 'cpu,versus,mission,detective,howto,settings', L + 'タイトルの並び ' + menu.map((m) => m.id));
    check(menu.every((m) => m.in && m.label && m.oneLine), L + 'タイトルのボタンと文字が画面内 ' + JSON.stringify(menu));
    const low = menu.slice(3);
    check(low.every((m) => m.top === low[0].top && m.h === low[0].h), L + '探偵ファイル・あそびかた・設定の高さと位置がそろう');
    const foot = await page.evaluate(() => document.querySelector('.title-copy').getBoundingClientRect().bottom <= innerHeight + 1);
    check(foot, L + 'タイトルの一番下まで画面内');
    check(await page.locator('.tb-new').count() === 0 && !(await layerOpen(page)), L + '記録がなければNEW・演出なし');
    check(await page.evaluate(() => S4.App.prefs.bgmEnabled) === false, L + '起動時BGM OFF');

    await page.locator('.title-btn[data-menu="detective"]').click();
    await active(page, 'detective');
    const c = await page.evaluate(() => ({
      tab: document.querySelector('.df-tab.is-active').dataset.tab,
      cells: document.querySelectorAll('.df-cell').length,
      cols: getComputedStyle(document.querySelector('.df-grid')).gridTemplateColumns.split(' ').length,
      cut: Array.from(document.querySelectorAll('.df-name,.df-cat-name,.df-rar span,.df-tab')).filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).map((e) => e.textContent),
      badges: Array.from(document.querySelectorAll('.df-cell .ach-badge svg')).every((s) => s.getBoundingClientRect().width > 50),
      bgm: S4.BGM.getState().desired,
      total: document.querySelector('.df-total b').textContent
    }));
    check(c.tab === 'achievements', L + '初期表示は実績コレクション');
    check(c.cells === 81 && c.total === '0／81', L + '81種類 ' + c.cells + ' ' + c.total);
    check(c.cols >= vp.cols[0] && c.cols <= vp.cols[1], L + '列数 ' + c.cols);
    check(!c.cut.length, L + '名前が切れない ' + c.cut);
    check(c.badges && c.bgm === 'title', L + 'バッジの大きさ・BGM ' + c.bgm);
    check(await noOverflow(page), L + '横にはみ出さない（コレクション）');
    for (const sel of ['.back-btn', '.df-tab[data-tab="records"]', '.df-tab[data-tab="achievements"]']) check(await reachable(page, '#detective-inner ' + sel), L + '見出しのボタンが画面内 ' + sel);
    await shot('collection-empty');

    // 絞り込み
    const ids = () => page.evaluate(() => Array.from(document.querySelectorAll('.df-cell')).map((e) => e.dataset.id));
    const cats = await page.evaluate(() => S4.ACHIEVEMENT_CATEGORIES.map((x) => ({ id: x.id, n: S4.ACHIEVEMENTS.filter((d) => d.category === x.id).length })));
    for (const x of cats) {
      await page.locator('.df-cat[data-category="' + x.id + '"]').click();
      check((await ids()).length === x.n, L + 'カテゴリー ' + x.id);
    }
    await page.locator('.df-cat[data-category="mission"]').click();
    check((await ids()).join() === 'G01,G02,G03,G04,G05,G06,G07,H05,G08,G09,G10,H06', L + '名探偵への道の並び順 ' + await ids());
    // 一番下の説明（2.4.0：Secret5 の記録の説明を2つ目に加えた）
    const noteLast = () => page.evaluate(() => { const b = document.querySelector('.df-body'); const ns = b.querySelectorAll('.df-note'); const t = (e) => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent; }; return ns.length === 2 && b.lastElementChild.matches('.df-notes') && /^CPU対戦と名探偵への道の成果を記録します。/.test(t(ns[0])) && t(ns[1]) === 'Secret5での対戦も、ほかのルールと同じように記録されます。最高コンボだけは、初心者・基本ルールとは別に記録します。'; });
    check(await noteLast(), L + '実績コレクションの一番下の説明');
    await page.locator('.df-notes').scrollIntoViewIfNeeded();
    await shot('category-mission');
    await page.locator('.df-cat[data-category="rivals"]').click();
    await shot('category');
    await page.locator('.df-cat[data-category="all"]').click();
    for (const r of ['normal', 'rare', 'super', 'ultra', 'legend']) {
      await page.locator('.df-rar[data-rarity="' + r + '"]').click();
      const ok = await page.evaluate((q) => Array.from(document.querySelectorAll('.df-cell')).length === S4.ACHIEVEMENTS.filter((d) => d.rarity === q).length && Array.from(document.querySelectorAll('.df-cell .ach-badge')).every((b) => b.dataset.rarity === q), r);
      check(ok, L + 'レアリティ ' + r);
    }
    await shot('filter-legend');
    await page.locator('.df-rar[data-rarity="legend"]').click();
    await page.locator('.df-owned [data-owned="got"]').click();
    check((await ids()).length === 0, L + '獲得済みで絞り込むと0件');
    await page.locator('.df-owned [data-owned="locked"]').click();
    check((await ids()).length === 81, L + '未獲得で絞り込むと81件');

    // 全81種類の詳細：画面内に収まり、閉じられる。名前・条件を隠さない（H07 は勝ち抜きバトルの開放前、H06 は STAGE EX の出現前は条件を「？？？」。2.3.1）
    const bad = await page.evaluate(() => {
      const out = [];
      S4.ACHIEVEMENTS.forEach((d) => {
        document.querySelector('.df-cell[data-id="' + d.id + '"]').click();
        const box = document.querySelector('.df-detail');
        const r = box.getBoundingClientRect();
        const b = box.querySelector('[data-action="detail-close"]').getBoundingClientRect();
        const t = box.textContent;
        if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || b.bottom > r.bottom || t.indexOf(d.name) < 0 || t.indexOf(S4.Achievements.isSecret(d, false) ? '？？？' : d.description) < 0 || S4.Achievements.isSecret(d, false) !== (t.indexOf(d.description) < 0)) out.push(d.id);
        box.querySelector('[data-action="detail-close"]').click();
      });
      return out;
    });
    check(!bad.length, L + '全81種類の詳細が収まる ' + bad);
    const hidden = await page.evaluate(() => S4.ACHIEVEMENTS.filter((d) => S4.Achievements.isSecret(d, false)).map((d) => d.id).sort().join());
    check(hidden === 'H06,H07', L + 'STAGE EX の出現前は H06・H07 の条件が「？？？」 ' + hidden);
    await page.locator('.df-cell[data-id="A05"]').click();
    check(/今の記録：0／20勝/.test(await page.locator('.df-detail').textContent()) && /あと20勝/.test(await page.locator('.df-detail').textContent()), L + '未獲得の進み具合');
    await shot('detail-locked');
    await page.locator('[data-action="detail-close"]').click();

    await page.locator('.df-tab[data-tab="records"]').click();
    check(await noteLast(), L + 'プレイ記録の一番下の説明');
    const desc = await page.locator('.df-row-desc').allTextContents();
    check(desc.join('|') === '初心者・基本ルール|Secret5ルール|自分の手札を1枚も表にせずに勝利する|手札が残り1枚で勝利する|ファントムのいる相手に勝利する|チームの手札を1枚も表にせずに勝利する|チームの手札が残り1枚で勝利する|チームの1人が脱落した状態で勝利する|1ターンに相手を2人脱落させる', L + '特別な成果の説明 ' + desc.join('|'));
    await page.locator('[data-record="doubleKnockout"]').scrollIntoViewIfNeeded();
    await shot('records-special');
    const t = await page.locator('.df-body').textContent();
    check(/ここには、これからの君の成果が記録されるよ/.test(t), L + '記録なしの案内');
    check(!/敗|勝率|失敗|総対戦/.test(t), L + '敗北・勝率・失敗を表示しない');
    // 2.4.1：最高コンボは「初心者・基本ルール」と「Secret5ルール」の2行（21 → 22項目）
    check(await page.locator('.df-row').count() === 22 && await page.locator('[data-record="maxComboSecret5"]').count() === 1 && await noOverflow(page), L + 'プレイ記録の項目 ' + await page.locator('.df-row').count());
    await page.locator('#detective-inner .back-btn').click();
    await active(page, 'title');
    check((await saved(page)) === null || (await saved(page)).records.wins === 0, L + '見ただけでは記録が変わらない');
    check(!errors.length, L + 'エラーなし（1） ' + errors);
    await ctx.close();
  }

  /* ---- 2. CPU対戦：勝利 → リセット → 敗北 ---- */
  {
    const { ctx, page, errors } = await newPage(browser, vp);
    shotPage = page;
    const cpu2 = { playerCount: 2, difficulty: 'basic', levels: [null, '1', '1', '1'], firstPlayer: 0 };
    await startBattle(page, 'cpu', cpu2);
    check(await saved(page) === null, L + '開始しただけでは記録しない');
    await play(page, 'win', L + '勝利: ');
    await page.waitForFunction((k) => !!localStorage.getItem(k), KEY, { timeout: 5000 });
    const s1 = await saved(page);
    check(s1.records.wins === 1 && s1.records.winsByFormat.duel === 1 && s1.records.duelWinsByCpu['1'] === 1 && s1.records.totalHits === 4 && s1.records.totalKnockouts === 1, L + '勝利の記録 ' + JSON.stringify(s1.records));
    check(s1.achievements.unlockedIds.indexOf('A01') >= 0 && s1.achievements.unseenIds.length === s1.achievements.unlockedIds.length, L + '実績も同時に保存');
    check(!await layerOpen(page), L + '勝利演出中に獲得演出を出さない');
    await toResult(page);
    await page.waitForSelector('.ach-box');
    await page.waitForTimeout(900);
    check(await reachable(page, '[data-action="ach-ok"]'), L + '獲得演出のOKが押せる');
    check(await page.evaluate((n) => Array.from(document.querySelectorAll('.ach-box [data-id]')).length === n, s1.achievements.unlockedIds.length), L + '獲得した実績をまとめて1枚で表示');
    check(!/成果につながった/.test(await page.locator('.ach-box').textContent()), L + '勝利時は敗北用の文を出さない');
    await shot('unlock-win');
    // 画面の向きを変えても二重に加算せず、OKも押せる
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(300);
    check(await reachable(page, '[data-action="ach-ok"]'), L + '回転後もOKが押せる');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.locator('[data-action="ach-ok"]').click();
    await page.waitForTimeout(1200);
    check(!await layerOpen(page), L + '獲得演出は1回だけ');
    await page.evaluate(() => S4.App.goTitle());
    await active(page, 'title');
    check(JSON.stringify(await saved(page)) === JSON.stringify(s1), L + '画面の移動で二重に加算しない');
    check(await reachable(page, '.title-btn[data-menu="detective"]') && await page.locator('.tb-new').count() === 1, L + 'タイトルにNEW');
    await shot('title-new');
    await page.reload();
    await active(page, 'title');
    await page.evaluate(fast);
    check(JSON.stringify(await saved(page)) === JSON.stringify(s1) && await page.locator('.tb-new').count() === 1, L + '再読み込み後も記録とNEWを維持');
    await page.waitForTimeout(900);
    check(!await layerOpen(page), L + '再読み込みで演出を繰り返さない');

    // NEW：詳細を開くと消える・すべて確認済み
    await page.locator('.title-btn[data-menu="detective"]').click();
    await page.locator('.df-cell[data-id="A01"] .df-new').waitFor();
    await shot('collection-new');
    await page.locator('.df-cell[data-id="A01"]').click();
    check((await page.locator('.df-detail .dd-got').textContent()) === '達成済み' && await page.locator('.df-detail .ach-badge.is-glow').count() === 1, L + '獲得済みの詳細（達成済み・メダルが光る）');
    check(await page.evaluate(() => { const x = document.querySelector('.df-detail'); return x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 1; }), L + '獲得済みの詳細：光でスクロールが出ない');
    await shot('detail-got');
    await page.locator('[data-action="detail-close"]').click();
    check(await page.locator('.df-cell[data-id="A01"] .df-new').count() === 0 && (await saved(page)).achievements.unseenIds.indexOf('A01') < 0, L + '詳細を見るとNEWが消える');
    await page.locator('[data-action="seen-all"]').click();
    check(await page.locator('.df-new').count() === 0 && (await saved(page)).achievements.unseenIds.length === 0, L + 'すべて確認済み');
    await page.locator('.df-tab[data-tab="records"]').click();
    check(/1/.test(await page.locator('.df-wins b').textContent()), L + '勝利数の表示');
    await page.locator('#detective-inner .back-btn').click();
    check(await page.locator('.tb-new').count() === 0, L + 'タイトルのNEWも消える');

    // リセット：2回の確認。ほかの保存データは変えない
    const ot = await others(page);
    await page.locator('.title-btn[data-menu="settings"]').click();
    await active(page, 'settings');
    await page.locator('[data-action="reset-records"]').scrollIntoViewIfNeeded();
    await page.locator('[data-action="reset-records"]').click();
    const msg = await page.locator('#modal').textContent();
    check(/プレイ記録と実績をリセットしますか？/.test(msg) && /獲得した実績が消えます/.test(msg) && /チュートリアルのクリア記録は消えません/.test(msg), L + 'リセットの確認文');
    check(await reachable(page, '#modal .btn-danger') && await reachable(page, '#modal .btn-ghost'), L + 'リセット確認のボタンが画面内');
    await shot('reset-confirm');
    await page.locator('#modal .btn-ghost').click();
    check((await saved(page)).records.wins === 1, L + 'やめるとそのまま');
    await page.locator('[data-action="reset-records"]').click();
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction(() => /本当にリセット/.test(document.getElementById('modal').textContent));
    check((await saved(page)).records.wins === 1, L + '最終確認の前は消えない');
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).records.wins === 0, KEY);
    const s2 = await saved(page);
    check(s2.achievements.unlockedIds.length === 0 && s2.records.totalHits === 0, L + 'リセット後は空');
    check(await others(page) === ot, L + 'リセットでほかの保存データは変わらない');
    await page.evaluate(() => S4.App.goTitle());

    // 敗北：成功だけ記録する
    // 相手が外し続けて自滅し、まれに勝ってしまうことがある（乱数）。そのときは記録を消してやり直す
    for (let t = 0; t < 5; t++) {
      await startBattle(page, 'cpu', Object.assign({}, cpu2, { levels: [null, '5', '1', '1'] }));
      await play(page, 'lose', L + '敗北: ');
      if (await page.evaluate(() => S4.App.game.winnerId !== 0)) break;
      await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).records.wins > 0, KEY);
      await page.evaluate(() => { S4.AchievementEffects.clear(); S4.RecordsStore.reset(S4.Achievements.context()); S4.App.goTitle(); });
      await active(page, 'title');
    }
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).records.totalHits > 0, KEY, { timeout: 5000 }).catch(() => {});
    const lost = await page.evaluate(() => S4.App.game.winnerId !== 0);
    const s3 = await saved(page);
    check(lost && s3.records.wins === 0 && s3.records.duelWinsByCpu['5'] === 0 && s3.records.totalHits === 1, L + '敗北でも攻撃成功は記録 ' + JSON.stringify(s3.records));
    check(s3.achievements.unlockedIds.indexOf('C01') >= 0, L + '敗北時の実績 ' + s3.achievements.unlockedIds);
    await toResult(page);
    await page.waitForSelector('.ach-box');
    await page.waitForTimeout(900);
    check(/今回の推理の成功が、新しい成果につながったね/.test(await page.locator('.ach-box').textContent()), L + '敗北時の前向きな文');
    check(await reachable(page, '[data-action="ach-ok"]'), L + '敗北時のOK');
    await shot('unlock-lose');
    await page.locator('[data-action="ach-ok"]').click();

    // もう一度対戦 → 途中でタイトルへ：記録しない
    const before = JSON.stringify(await saved(page));
    await page.evaluate(() => S4.App.goTitle());
    await startBattle(page, 'cpu', cpu2);
    await waitTurn(page);
    await page.evaluate(() => S4.App.goTitle());
    await active(page, 'title');
    check(JSON.stringify(await saved(page)) === before, L + '途中終了は記録しない');
    check(!errors.length, L + 'エラーなし（2） ' + errors);
    await ctx.close();
  }

  /* ---- 3. 3人対戦の脱落・みんなで対戦・名探偵への道 ---- */
  {
    const { ctx, page, errors } = await newPage(browser, vp, { 'secret4.mission.v2': missionData([]) });
    shotPage = page;
    await startBattle(page, 'cpu', { playerCount: 3, difficulty: 'basic', levels: [null, '5', '5', '5'], firstPlayer: 0 });
    let end = await play(page, 'lose', L + '3人: ');
    for (let i = 0; i < 15 && end === 'over'; i++) { // CPU同士の決着が先だった場合などはやり直す
      await page.evaluate((k) => { S4.App.goTitle(); localStorage.removeItem(k); }, KEY);
      await startBattle(page, 'cpu', {});
      end = await play(page, 'lose', L + '3人: ');
    }
    check(end === 'spectate', L + '観戦の選択まで進んだ');
    const a = await saved(page);
    check(a && a.records.totalHits === 1 && a.records.wins === 0, L + '脱落の時点で記録');
    if (end === 'spectate') {
      check(!await layerOpen(page), L + '観戦の選択中は演出を出さない');
      await page.locator('[data-choice="skip"]').click();
      await toResult(page);
      check(JSON.stringify((await saved(page)).records) === JSON.stringify(a.records), L + 'スキップして決着しても二重に加算しない');
    }
    await closeLayer(page);
    await page.evaluate(() => S4.App.goTitle());

    // みんなで対戦（人間1人＋CPU）は対象外
    const b = JSON.stringify(await saved(page));
    await startBattle(page, 'versus', { playerCount: 2, difficulty: 'basic', types: ['human', 'cpu', 'cpu', 'cpu'], levels: [null, '1', '1', '1'], firstPlayer: 0 });
    await play(page, 'win', L + 'みんなで対戦: ');
    await toResult(page);
    await page.waitForTimeout(1000);
    check(JSON.stringify(await saved(page)) === b && !await layerOpen(page), L + 'みんなで対戦は記録しない');
    await page.evaluate(() => S4.App.goTitle());

    // 名探偵への道：STAGE 1 に勝利
    await page.locator('.title-btn[data-menu="mission"]').click();
    await active(page, 'mission');
    await page.locator('.ms-stage[data-stage="1"]').click();
    await active(page, 'mission-detail');
    await page.locator('.md-start').click();
    await active(page, 'hand');
    await chooseHand(page);
    await play(page, 'win', L + 'ミッション: ');
    await toResult(page, 'mission-result');
    const m = await saved(page);
    check(m.records.wins === 1 && m.records.winsByFormat.duel === 1 && m.achievements.unlockedIds.indexOf('A01') >= 0, L + '名探偵への道の勝利を記録');
    check(!await layerOpen(page), L + 'ミッションリザルトの★の演出の前に出さない');
    await page.waitForSelector('.ach-box', { timeout: 10000 });
    check(await page.evaluate(() => document.querySelector('#screen-mission-result.is-active') && document.getElementById('modal').hidden), L + 'ミッションリザルトの後に表示');
    await closeLayer(page);
    // 名探偵への道のリセットでは累積記録・実績を消さない
    await page.evaluate(() => S4.MissionStore.reset());
    check(JSON.stringify(await saved(page)) === JSON.stringify(m), L + '攻略記録のリセットで累積記録は変わらない');
    check(!errors.length, L + 'エラーなし（3） ' + errors);
    await ctx.close();
  }

  /* ---- 4. 攻略記録からの自動付与 ---- */
  {
    const { ctx, page, errors } = await newPage(browser, vp, {
      'secret4.tutorial.v1': { schemaVersion: 1, introSeen: true, completed: true },
      'secret4.mission.v2': missionData([...Array(18).keys()].map((i) => i + 1).concat('EX'))
    });
    shotPage = page;
    const mis = await readKey(page, 'secret4.mission.v2');
    await page.waitForSelector('.ach-box.is-legacy');
    await page.waitForTimeout(600);
    const txt = await page.locator('.ach-box').textContent();
    const s = await saved(page);
    check(/これまでの冒険の成果が、実績になりました！/.test(txt) && txt.indexOf('新たに' + s.achievements.unlockedIds.length + '種類') >= 0 && /探偵ファイルで確認してみよう/.test(txt), L + '自動付与の案内');
    check(s.achievements.unlockedIds.slice().sort().join() === 'G01,G02,G03,G04,G05,G06,G07,G08,G09,G10,H05,H06', L + '付与はG01～G10・H05・H06だけ ' + s.achievements.unlockedIds);
    check(s.records.wins === 0, L + '累積記録は推測で増やさない');
    check(await reachable(page, '[data-action="ach-ok"]'), L + '自動付与のOK');
    await shot('legacy');
    await page.locator('[data-action="ach-file"]').click();
    await active(page, 'detective');
    check(await page.locator('.df-cell.is-got').count() === 12, L + '探偵ファイルへ移動できる');
    check(JSON.stringify(await readKey(page, 'secret4.mission.v2')) === JSON.stringify(mis), L + '攻略記録は変わらない');
    await page.evaluate(() => S4.App.goTitle());
    await page.reload();
    await active(page, 'title');
    await page.waitForTimeout(900);
    check(!await layerOpen(page), L + '自動付与の案内は1回だけ');
    // リセットしても攻略記録からの実績は付き直し、NEWや演出は出さない
    await page.evaluate(() => S4.App.goSettings());
    await page.locator('[data-action="reset-records"]').click();
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction(() => /本当にリセット/.test(document.getElementById('modal').textContent));
    await page.locator('#modal .btn-danger').click();
    await page.waitForTimeout(300);
    const r = await saved(page);
    check(r.achievements.unlockedIds.length === 12 && r.achievements.unseenIds.length === 0, L + 'リセット後に攻略記録の実績を付け直す');
    check(!errors.length, L + 'エラーなし（4） ' + errors);
    await ctx.close();
  }

  /* ---- 5. レアリティ別・複数同時・全コンプリート ---- */
  {
    const ids = recordsDataAll();
    const { ctx, page, errors } = await newPage(browser, vp, { [KEY]: recordsData(filled, ids.filter((x) => x !== 'H05' && x[0] !== 'G' && x !== 'H06')) });
    shotPage = page;
    const sounds = await page.evaluate(() => { window.__se = []; const p = S4.Audio.play; S4.Audio.play = function (n) { window.__se.push(n); return p.apply(this, arguments); }; return true; });
    check(sounds, '');
    const by = (r) => page.evaluate((q) => S4.ACHIEVEMENTS.filter((d) => d.rarity === q).map((d) => d.id), r);
    const fire = (list, won) => page.evaluate((a) => S4.AchievementEffects.enqueue({ ids: a[0], source: 'battle', won: a[1], saved: true }), [list, won]);
    const SE = { normal: 'achievementUnlock', rare: 'achievementRare', super: 'achievementRare', ultra: 'achievementUltra', legend: 'achievementLegend' };
    for (const r of Object.keys(SE)) {
      const list = (await by(r)).slice(0, 1);
      await fire(list, true);
      await page.waitForSelector('.ach-box.rar-' + r);
      await page.waitForTimeout(900);
      check(await reachable(page, '[data-action="ach-ok"]'), L + r + ' のOK');
      check((await page.evaluate(() => window.__se)).indexOf(SE[r]) >= 0, L + r + ' の効果音');
      if (r === 'normal') check(await reachable(page, '.title-btn[data-menu="settings"]'), L + 'NORMALの通知は後ろの操作を止めない');
      await shot('rarity-' + r);
      await page.locator('[data-action="ach-ok"]').click();
    }
    // 同時に15種類：1枚にまとまり、OKが押せる
    await fire((await by('legend')).slice(0, 1).concat((await by('rare')).slice(0, 14)), false);
    await page.waitForSelector('.ach-box.rar-legend');
    await page.waitForTimeout(900);
    check(await page.locator('.ach-box [data-id]').count() === 15 && await reachable(page, '[data-action="ach-ok"]'), L + '15種類を1枚で表示');
    await shot('unlock-multi');
    await page.locator('[data-action="ach-ok"]').click();
    await page.waitForTimeout(600);
    check(!await layerOpen(page), L + 'まとめて1回で終わる');
    check(!errors.length, L + 'エラーなし（5a） ' + errors);
    await ctx.close();

    const done = recordsData(filled, ids);
    const c = await newPage(browser, vp, { [KEY]: done });
    shotPage = c.page;
    await c.page.waitForSelector('.ach-box.is-complete');
    await c.page.waitForTimeout(900);
    const t = await c.page.locator('.ach-box').textContent();
    check(/ALL ACHIEVEMENTS COMPLETE！/.test(t) && /実績コレクション完全制覇！/.test(t) && /81／81/.test(t), L + '全コンプリートの演出');
    check(await reachable(c.page, '[data-action="ach-ending"]'), L + '全コンプリートの「エンディングへ」');
    await shot('complete');
    await c.page.locator('[data-action="ach-ending"]').click();
    await active(c.page, 'ending'); // 内容は e2e-ending2.js で確認
    await c.page.locator('.en-close').click();
    await active(c.page, 'title');
    await c.page.locator('.title-btn[data-menu="detective"]').click();
    check(await c.page.locator('.df-complete').isVisible() && await c.page.locator('.df-cell.is-got').count() === 81, L + '探偵ファイルに完全制覇');
    await shot('collection-complete');
    await c.page.evaluate(() => { document.getElementById('screen-detective').scrollTop = 700; });
    await shot('collection-badges');
    await c.page.locator('.df-tab[data-tab="records"]').click();
    check(await noOverflow(c.page), L + '大きい数でもはみ出さない');
    await shot('records');
    await c.page.evaluate(() => { document.getElementById('screen-detective').scrollTop = 99999; });
    await shot('records-bottom');
    await c.page.reload();
    await active(c.page, 'title');
    await c.page.waitForTimeout(900);
    check(!await layerOpen(c.page), L + '全コンプリートの演出は1回だけ');
    check(!c.errors.length, L + 'エラーなし（5b） ' + c.errors);
    await c.ctx.close();

    // 視差効果を減らす設定：光の粒・動きなし
    const q = await newPage(browser, vp, { [KEY]: done }, { reducedMotion: 'reduce' });
    await q.page.waitForSelector('.ach-box.is-complete');
    const still = await q.page.evaluate(() => ({ sparks: document.querySelectorAll('.ach-sparks i').length, anim: getComputedStyle(document.querySelector('.ach-box')).animationName }));
    check(still.sparks === 0 && still.anim === 'none', L + '視差効果を減らす ' + JSON.stringify(still));
    await q.ctx.close();
  }

  /* ---- 6. 保存できない・壊れたデータ ---- */
  {
    const { ctx, page, errors } = await newPage(browser, vp);
    shotPage = page;
    await page.evaluate((k) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (a, b) { if (window.__fail !== false && a === k) throw new Error('QuotaExceededError'); return set.call(this, a, b); };
    }, KEY);
    const cfg = { playerCount: 2, difficulty: 'basic', levels: [null, '1', '1', '1'], firstPlayer: 0 };
    await startBattle(page, 'cpu', cfg);
    await play(page, 'win', L + '保存失敗: ');
    await page.waitForSelector('.ms-toast.is-show');
    check(/保存できませんでした/.test(await page.locator('.ms-toast').first().textContent()), L + '保存失敗の案内');
    await toResult(page);
    await page.waitForSelector('.ach-box .ach-warn');
    check(await saved(page) === null, L + '保存できていない');
    await closeLayer(page);
    // 保存できるようになったら、失敗した分も含めて保存する
    await page.evaluate(() => { window.__fail = false; S4.App.goTitle(); });
    await page.locator('.title-btn[data-menu="detective"]').click();
    const s = await saved(page);
    check(s && s.records.wins === 1 && s.records.totalHits === 4, L + '次の機会に失敗した分も1回だけ保存');
    check(!errors.length, L + 'エラーなし（6a） ' + errors);
    await ctx.close();

    const b = await newPage(browser, vp, { [KEY]: '{"schemaVersion":1,"records":{"wins":-5,"totalHits":12' });
    check(await b.page.evaluate((k) => localStorage.getItem(k + '.corrupt-backup') !== null, KEY), L + '壊れたデータを退避');
    await b.page.locator('.title-btn[data-menu="detective"]').click();
    check(await b.page.locator('.df-cell').count() === 81 && !b.errors.length, L + '壊れたデータでも開ける ' + b.errors);
    await b.ctx.close();
  }
  check(all80 === 81, L + '定義は81種類（2.3.1 で H07 を追加）');
}

function recordsDataAll() {
  return require('./records-common.js').S4.ACHIEVEMENTS.map((d) => d.id);
}
/** すべての記録を大きな値にする */
function filled(r) {
  Object.keys(r).forEach((k) => {
    if (typeof r[k] === 'object') Object.keys(r[k]).forEach((j) => { r[k][j] = 120; });
    else r[k] = k === 'maxCombo' ? 8 : 12345;
  });
}

(async () => {
  const browser = await (engineName === 'chromium' ? chromium : webkit).launch();
  for (const vp of VIEWPORTS) {
    if (process.argv[4] && process.argv[4] !== vp.name) continue;
    const t = Date.now();
    const f = failures;
    try { await run(browser, vp); } catch (e) { failures++; console.log('    FAIL: ' + vp.name + ' ' + e.message.split('\n').slice(0, 3).join(' / ')); }
    console.log((failures === f ? 'ok   ' : 'NG   ') + engineName + ' ' + vp.name + ' (' + Math.round((Date.now() - t) / 1000) + 's)');
  }
  await browser.close();
  console.log(`\n${engineName}: ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
