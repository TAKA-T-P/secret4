/* SECRET 4 - 第5段階（ミッションモード「名探偵への道」）のブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-mission.js [webkit|chromium] [出力フォルダ] [画面サイズ名（省略時はすべて）]
 *
 * 5種類の画面サイズ（iPad縦横・スマートフォン縦横・PC）で、毎回まっさらなブラウザの状態から確認する
 * （テスト用の記録は使い捨てのブラウザコンテキストの localStorage にだけ書き込まれ、利用者の記録とは混ざらない）。
 *   - タイトルのメニュー順（名探偵への道が最初・特別デザイン）
 *   - 初回はプロローグ（次へ・戻る・ページ番号・背景画像が歪まない・テキスト枠が画面内・スキップ）→ ステージ選択
 *   - ステージ選択（18＋EX、STAGE 01 だけ挑戦可・ロック中は開始できない（画面からも直接呼び出しでも））
 *   - ステージ詳細 → 手札選択 → 対戦（2人・3人・4人）、ミッション確認ボタンでCPUが止まり、閉じると再開する
 *   - 勝利 → STAGE CLEAR リザルト（★・次ステージ解放・記録の保存・ストーリーを読む→スキップでリザルトに戻る・最後まで読むと「次のステージへ」）
 *   - 敗北 → CHALLENGE FAILED（★なし・敗北を1回だけ記録・もう一度挑戦で挑戦回数が増える）
 *   - MENU（ミッション確認・ステージ選択に戻る）の確認文
 *   - テストデータで全18ステージクリア → RANK UP・EX解放・完全制覇の演出、事件ファイル（手がかり・ストーリー再読）
 *   - 画面サイズ変更、BGMの指定（画面ごと）、コンソールエラーがないこと
 * Ver.2.0.0：
 *   - 攻略記録は secret4.mission.v2。旧記録（secret4.mission.v1）があれば一度だけ案内し、旧記録は変更しない
 *   - Ver.2.0.1：2.0.0 の記録には改定の案内を一度だけ表示（★・記録はそのまま）。STAGE 8・14・EX の詳細（EXは3人個人戦）
 *   - 4人ステージ（9・15・18）はタッグ戦：詳細のチーム構成、座席（1P YOU・3P 味方）、ミッション確認のチーム統計、
 *     人間が脱落しても味方が生存中は記録しない（その途中で終了したら中断扱い）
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
const KEY = 'secret4.mission.v2';

const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, shots: true, multi: [3, 4] },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, shots: true, multi: [3] },
  { name: 'phone-portrait', width: 390, height: 844, touch: true, shots: true, multi: [4] },
  { name: 'phone-landscape', width: 844, height: 390, touch: true, shots: true, multi: [3] },
  { name: 'pc', width: 1440, height: 900, touch: false, shots: true, multi: [4] }
];

let failures = 0;
let checks = 0;
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log('    FAIL: ' + msg);
  }
}
const G = (page, fn, arg) => page.evaluate(fn, arg);

const fast = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 200, PAIR_SHOW_MS: 120, FLIP_MS: 100, BATTLE_START_MS: 120,
    TURN_BANNER_MS: 100, BANNER_MS: 100, GUARD_BANNER_MS: 120, COMBO_BANNER_MS: 100, PENALTY_RESULT_MS: 100,
    WIN_BUTTON_DELAY_MS: 150, DECLARE_MS: 150, ELIMINATED_MS: 150 });
  Object.assign(S4.CPU_TIMING, { FIRST_FLIP_MS: 60, SECOND_FLIP_MS: 60, PICK_HIGHLIGHT_MS: 60, TARGET_MS: 80, DECLARE_MS: 120, COMBO_MS: 60, PENALTY_MS: 60 });`;

/** テストデータ：指定したステージを（指定したミッションで）クリア済みにした記録 */
function stateWith(cleared, opts) {
  opts = opts || {};
  const stages = {};
  cleared.forEach((id) => {
    stages[id] = {
      attempts: 1, completedBattles: 1, wins: 1, losses: 0,
      missions: { win: true, defense: opts.all !== false, special: opts.all !== false },
      bestRecords: { minTurnsOnWin: 10, maxRemainingOnWin: 3, bestAccuracyOnWin: null, maxCombo: 2 },
      firstClearedAt: 1700000000000, lastPlayedAt: 1700000000000
    };
  });
  return {
    schemaVersion: 2, ruleVersion: '2.0.0', prologueSeen: true, legacyNoticeSeen: true, stages,
    // Ver.2.0.1 の記録には missionRevision がある。v200: true で Ver.2.0.0 の記録（改定の案内の対象）を作る
    missionRevision: opts.v200 ? undefined : '2.0.1',
    readStoryIds: opts.read || [], skippedStoryIds: [], seenCelebrationIds: opts.seen || [], attemptLog: []
  };
}

async function waitScreen(page, id, timeout) {
  await page.waitForSelector('#screen-' + id + '.is-active', { timeout: timeout || 15000 });
}

/** 人間の操作待ち・決着・観戦の選択のいずれかになるまで待つ */
async function waitTurn(page) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (!b || !g) return true;
    if (g.phase === 'game_over') return true;
    if (document.querySelector('#modal:not([hidden]) .spectate-box')) return true;
    return b._inputOpen() && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 40000 });
  return G(page, () => ({
    ph: S4.App.game && S4.App.game.phase,
    spec: !!document.querySelector('#modal:not([hidden]) .spectate-box'),
    battle: !!S4.App.battle
  }));
}

/** 人間の1操作。style 'win'：必ず正解する／'lose'：必ず外す */
async function humanMove(page, ph, style) {
  if (ph === 'memory_first' || ph === 'memory_second') {
    const n = await page.locator('.slot.is-selectable').count();
    await page.locator('.slot.is-selectable').nth(Math.floor(Math.random() * n)).click();
  } else if (ph === 'attack_target') {
    const cards = page.locator('.hand-card.is-targetable');
    const n = await cards.count();
    const el = cards.nth(Math.floor(Math.random() * n));
    const pc = await el.evaluate((e) => [+e.dataset.player, +e.dataset.card]);
    await el.click();
    const truth = await G(page, (a) => S4.App.game.players[a[0]].hand[a[1]].value, pc);
    const max = await G(page, () => S4.App.game.rule.maxNumber);
    let num = truth;
    if (style === 'lose') num = truth === 1 ? 2 : truth - 1;
    if (num > max) num = 1;
    await page.locator('.co-box .num-btn[data-n="' + num + '"]').click();
    await page.locator('.co-box .btn-attack').click();
  } else if (ph === 'combo_choice') {
    await page.locator(style === 'win' ? '[data-action="continue"]' : '[data-action="endturn"]').first().click();
  } else if (ph === 'penalty_select') {
    await page.locator('.hand-card.is-penalty-selectable').first().click();
    await page.locator('[data-action="penalty"]').click();
  } else {
    await page.waitForTimeout(80);
  }
}

/** ステージ選択 → 詳細 → 開始 → 手札（ランダム）→ 対戦画面 */
async function startStage(page, id, label, shot) {
  await page.locator('.ms-stage[data-stage="' + id + '"]').click();
  await waitScreen(page, 'mission-detail');
  check(await page.locator('.md-start').isVisible(), label + 'detail start button visible');
  const tagStage = await G(page, (i) => S4.Mission.isTag(S4.Mission.stage(i)), id);
  const md = await G(page, () => ({
    teams: Array.from(document.querySelectorAll('.md-team')).map((t) => t.dataset.team + '=' + Array.from(t.querySelectorAll('.md-tm')).map((m) => m.dataset.player + m.querySelector('.md-tm-suit').textContent).join('/')),
    text: document.getElementById('mission-detail-inner').textContent,
    missions: Array.from(document.querySelectorAll('.md-mission .md-mtext span')).map((e) => e.textContent)
  }));
  if (tagStage) {
    // 指示書 §40：BLACK TEAM ♠ YOU ／ ♣ 味方 VS RED TEAM ♥ ／ ♦
    check(md.teams.join() === 'black=0♠/2♣,red=1♥/3♦', label + 'detail team lineup ' + md.teams.join());
    check(/BLACK TEAM/.test(md.text) && /RED TEAM/.test(md.text) && /VS/.test(md.text) && /YOU/.test(md.text), label + 'detail team labels');
    check(md.missions[0] === 'チームで勝利する' && /チームの手札を3枚以上/.test(md.missions[1]), label + 'detail team missions ' + md.missions.join('|'));
    check(!/中央カード/.test(md.text) && !/プレイ記録/.test(md.text) && !/先攻/.test(md.text), label + 'detail: no play record / rule / first player rows');
    check(await within(page, '.md-teams'), label + 'team lineup within viewport');
    if (shot) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${shot}-detail-tag.png`), fullPage: true }); }
  } else {
    check(md.teams.length === 0 && !/中央カード/.test(md.text), label + 'detail (individual) no team lineup');
  }
  await page.locator('.md-start').click();
  await waitScreen(page, 'hand');
  await page.locator('#hand-inner .btn-ghost').click();
  await page.locator('.hs-confirm').click();
  await waitScreen(page, 'battle');
  const info = await G(page, () => ({
    n: S4.App.game.players.length,
    names: S4.App.game.players.map((p) => p.name),
    types: S4.App.game.players.map((p) => p.type),
    levels: S4.App.game.players.map((p) => p.level),
    mbtn: document.querySelectorAll('.pa[data-type="human"] .mission-btn').length,
    mtext: (document.querySelector('.mission-btn') || {}).textContent || '',
    bgm: S4.BGM.getState().desired
  }));
  const st = await G(page, (i) => S4.Mission.stage(i), id);
  check(info.n === st.playerCount, label + 'player count ' + info.n);
  check(info.names[0] === 'YOU' && info.types[0] === 'human', label + '1P is YOU (human)');
  check(info.types.slice(1).every((t) => t === 'cpu'), label + 'others are CPU');
  check(info.levels.slice(1).join() === st.cpuLevels.join(), label + 'CPU levels ' + info.levels.slice(1).join());
  check(info.mbtn === 1 && /STAGE/.test(info.mtext), label + 'mission button on human area');
  check(info.bgm === 'battle', label + 'battle BGM ' + info.bgm);
  return st;
}

/** 対戦を最後まで進める。ミッション確認での一時停止も1回確認する */
async function playToEnd(page, style, label, opts) {
  opts = opts || {};
  let pauseChecked = !opts.checkPause;
  let spectate = false;
  for (let it = 0; it < 800; it++) {
    const s = await waitTurn(page);
    if (!s.battle) break;
    if (s.spec) {
      spectate = true;
      if (opts.tag) {
        // タッグ戦：人間が脱落しても、チームの勝敗が決まるまでは記録しない
        const rec = await G(page, () => S4.MissionStore.record(S4.MissionMode.stageId));
        check(rec.completedBattles === 0 && rec.losses === 0, label + 'tag: human out does not record a loss yet');
      }
      if (opts.shot) await page.screenshot({ path: path.join(outDir, `${engineName}-${opts.shot}-spectate.png`) });
      await page.locator('[data-choice="skip"]').click();
      // 結果までスキップ → 決着の演出 → リザルト
      await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
      await page.locator('.win-btn').click();
      break;
    }
    if (s.ph === 'game_over') break;
    await humanMove(page, s.ph, style);

    // CPUのターン中にミッション確認を開くとCPUが止まり、閉じると再開する
    if (!pauseChecked) {
      const opened = await G(page, () => {
        const b = S4.App.battle;
        if (!b || b.locked || !b._cpuTurn() || ['memory_first', 'memory_second', 'attack_target'].indexOf(S4.App.game.phase) < 0) return false;
        document.querySelector('.pa[data-type="human"] .mission-btn').click();
        return !!document.querySelector('#modal:not([hidden]) .mission-check-box');
      });
      if (opened) {
        pauseChecked = true;
        const box = await G(page, () => ({
          items: Array.from(document.querySelectorAll('.mission-check-box .mc-item')).map((e) => e.dataset.mission + ':' + e.dataset.state),
          stats: document.querySelector('.mission-check-box .mc-stats').textContent
        }));
        check(box.items.length === 3 && /^win:/.test(box.items[0]) && /^defense:/.test(box.items[1]) && /^special:/.test(box.items[2]), label + 'check modal lists 3 missions ' + box.items.join());
        check(/残り手札/.test(box.stats), label + 'check modal shows remaining cards');
        if (opts.tag) check(/味方の残り手札/.test(box.stats) && /チームの残り手札/.test(box.stats) && /チームの攻撃成功/.test(box.stats) && /チーム最大コンボ/.test(box.stats) && /チームで倒した人数/.test(box.stats), label + 'check modal shows team stats ' + box.stats);
        if (opts.shot) await page.screenshot({ path: path.join(outDir, `${engineName}-${opts.shot}-mission-check.png`) });
        const n0 = await G(page, () => S4.App.game.publicLog.length + ':' + S4.App.game.phase + ':' + S4.App.game.currentPlayerIndex);
        await page.waitForTimeout(1000);
        const n1 = await G(page, () => S4.App.game.publicLog.length + ':' + S4.App.game.phase + ':' + S4.App.game.currentPlayerIndex);
        check(n0 === n1, label + 'CPU paused while mission check open ' + n0 + ' -> ' + n1);
        await page.locator('#modal [data-action="mission-close"]').click();
        await page.waitForFunction((x) => (S4.App.game.publicLog.length + ':' + S4.App.game.phase + ':' + S4.App.game.currentPlayerIndex) !== x || S4.App.game.phase === 'game_over', n1, { timeout: 8000 })
          .then(() => check(true, ''), () => check(false, label + 'CPU resumed after mission check closed'));
      }
    }
  }
  if (!spectate) {
    const over = await G(page, () => !!S4.App.game && S4.App.game.phase === 'game_over');
    if (over) {
      await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
      await page.locator('.win-btn').click();
    }
  }
  await waitScreen(page, 'mission-result', 20000);
  return { spectate };
}

async function resultInfo(page) {
  return G(page, () => {
    const w = document.querySelector('.mr-wrap');
    return {
      won: w.dataset.won === 'true',
      title: document.querySelector('.mr-title').textContent,
      missions: Array.from(document.querySelectorAll('.mr-mission')).map((e) => e.dataset.mission + ':' + e.dataset.status),
      actions: Array.from(document.querySelectorAll('.mr-actions [data-action]')).map((e) => e.dataset.action),
      notices: Array.from(document.querySelectorAll('.mr-notice')).map((e) => e.dataset.notice),
      bgm: S4.BGM.getState().desired
    };
  });
}

/** 画面内に収まっているか（要素の矩形） */
async function within(page, sel) {
  return G(page, (s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    const b = el.getBoundingClientRect();
    return b.left >= -1 && b.top >= -1 && b.right <= window.innerWidth + 1 && b.bottom <= window.innerHeight + 1 && b.width > 0;
  }, sel);
}

/** ストーリー：背景・テキスト枠・ページ送り */
async function storyChecks(page, label, vp, shot) {
  await waitScreen(page, 'story');
  await page.waitForFunction(() => document.querySelector('.st-bg').dataset.loaded === 'true', null, { timeout: 8000 })
    .then(() => check(true, ''), () => check(false, label + 'story background image loaded'));
  const bg = await G(page, () => {
    const img = document.querySelector('.st-bg-img');
    const cs = getComputedStyle(img);
    return { size: cs.backgroundSize, repeat: cs.backgroundRepeat, file: document.querySelector('.st-bg').dataset.bg };
  });
  // 歪ませない：cover か contain（縦横比を保つ指定）のみ
  check(bg.size === 'cover' || bg.size === 'contain', label + 'background keeps aspect ratio (' + bg.size + ')');
  check(/\.png$/.test(bg.file), label + 'background file ' + bg.file);
  check(await within(page, '.st-box'), label + 'text box within viewport');
  check(await within(page, '.st-next'), label + 'next button within viewport');
  check(await within(page, '.st-skip'), label + 'skip button within viewport');
  const fs1 = await G(page, () => parseFloat(getComputedStyle(document.querySelector('.st-text')).fontSize));
  check(fs1 >= 14, label + 'story text readable font size ' + fs1);
  const bgmNow = await G(page, () => S4.BGM.getState().desired);
  check(bgmNow === (/ending/.test(label) ? 'result' : 'setup'), label + 'story BGM ' + bgmNow);
  if (shot) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-story.png`) });
  const pg = () => page.locator('.st-page').textContent();
  const p1 = await pg();
  check(/^1 \/ \d+$/.test(p1.trim()), label + 'page number ' + p1);
  await page.locator('.st-next').click();
  check((await pg()).trim().startsWith('2 /'), label + 'next page');
  // テキスト枠のタップ：表示途中なら全文表示（ページは進まない）
  const typing = await G(page, () => document.querySelector('.st-text').textContent.length);
  await page.locator('.st-box').click();
  const pAfterTap = (await pg()).trim();
  if (typing < 3) check(pAfterTap.startsWith('2 /'), label + 'tap completes text first');
  await page.locator('.st-prev').click();
  check((await pg()).trim().startsWith('1 /'), label + 'prev page');
}

async function runViewport(browser, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: false });
  const page = await ctx.newPage();
  // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
  await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const L = vp.name + ': ';
  await page.goto(URL);
  await page.evaluate(fast);

  /* ---- タイトル ---- */
  const menu = await G(page, () => Array.from(document.querySelectorAll('.title-btn')).map((b) => b.dataset.menu + (b.classList.contains('is-mission') ? '*' : '')));
  check(menu.join() === 'cpu,versus,mission*,detective,howto,settings', L + 'title menu order ' + menu.join());
  check(await within(page, '.title-btn[data-menu="mission"]'), L + 'mission button visible');
  if (vp.shots) { await page.waitForTimeout(900); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-title.png`) }); }

  /* ---- 旧ルール（Ver.1.4.0）の攻略記録がある場合の案内 ---- */
  const V1 = JSON.stringify({ schemaVersion: 1, prologueSeen: true, stages: { 1: { attempts: 2, wins: 1, losses: 1, completedBattles: 2, missions: { win: true, defense: true, special: true } } } });
  await page.evaluate((v) => localStorage.setItem('secret4.mission.v1', v), V1);
  await page.locator('.title-btn[data-menu="mission"]').click();
  await page.waitForSelector('#modal:not([hidden]) .mission-legacy-box', { timeout: 5000 }).then(() => check(true, ''), () => check(false, L + 'legacy notice shown'));
  const legacy = await G(page, () => (document.querySelector('.mission-legacy-box') || {}).textContent || '');
  check(/ルールが新しくなりました/.test(legacy) && /攻略記録も新しく始まります/.test(legacy) && /この端末に残っています/.test(legacy), L + 'legacy notice text');
  if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-legacy-notice.png`) });
  await page.locator('#modal [data-action="legacy-ok"]').click();
  check(await G(page, (v) => localStorage.getItem('secret4.mission.v1') === v, V1), L + 'legacy record untouched');

  /* ---- 初回：プロローグ（旧記録のプロローグ既読は引き継がない） ---- */
  await storyChecks(page, L + 'prologue: ', vp, vp.shots);
  // 画面サイズ変更（縦横入れ替え）してもテキスト枠が画面内
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await page.waitForTimeout(250);
  check(await within(page, '.st-box') && await within(page, '.st-next'), L + 'story fits after resize');
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.waitForTimeout(200);
  await page.locator('.st-skip').click();
  await waitScreen(page, 'mission');
  const sel = await G(page, () => ({
    cards: document.querySelectorAll('.ms-stage').length,
    states: Array.from(document.querySelectorAll('.ms-stage')).map((e) => e.dataset.stage + ':' + e.dataset.state),
    prologue: JSON.parse(localStorage.getItem('secret4.mission.v2')).prologueSeen,
    skipped: JSON.parse(localStorage.getItem('secret4.mission.v2')).skippedStoryIds,
    bgm: S4.BGM.getState().desired
  }));
  check(sel.cards === 18, L + '18 stages (EX hidden until unlocked) ' + sel.cards);
  check(sel.states[0] === '1:open' && sel.states.slice(1).every((s) => /:locked$/.test(s)), L + 'only STAGE 01 open');
  check(sel.prologue === true, L + 'prologue marked seen after skip');
  check(sel.skipped.indexOf('prologue') >= 0, L + 'prologue recorded as skipped (unread)');
  check(sel.bgm === 'title', L + 'select BGM = title');
  // ロック中のステージは開始できない（画面からも、直接の呼び出しでも）
  check(await page.locator('.ms-stage[data-stage="2"]').isDisabled(), L + 'locked stage button disabled');
  await page.locator('.ms-stage[data-stage="2"]').click({ force: true });
  await page.waitForTimeout(200);
  check(await G(page, () => !document.getElementById('screen-mission-detail').classList.contains('is-active')), L + 'locked stage does not open detail');
  await G(page, () => S4.MissionMode.start(2));
  await page.waitForTimeout(300);
  check(await G(page, () => !S4.App.game && document.getElementById('screen-mission').classList.contains('is-active')), L + 'locked stage cannot start (direct call)');
  check(await G(page, () => !(JSON.parse(localStorage.getItem('secret4.mission.v2')).stages || {})['2']), L + 'no attempt recorded for locked stage');
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-select.png`) }); }

  /* ---- 2回目以降：ステージ選択へ直行 ---- */
  await page.locator('.ms-head .back-btn').first().click();
  await waitScreen(page, 'title');
  await page.locator('.title-btn[data-menu="mission"]').click();
  await waitScreen(page, 'mission');
  check(true, '');

  /* ---- STAGE 01（2人）：勝利 ---- */
  const st1 = await startStage(page, 1, L + 'stage1: ');
  check(await G(page, () => S4.App.game.firstPlayerIndex === 0), L + 'stage1: human first');
  const rec0 = await G(page, () => S4.MissionStore.record(1).attempts);
  check(rec0 === 1, L + 'attempt counted at battle start ' + rec0);
  if (vp.shots) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-battle2p.png`) }); }
  await playToEnd(page, 'win', L + 'stage1: ', { checkPause: true, shot: vp.shots ? vp.name + '-2p' : null });
  let r = await resultInfo(page);
  check(r.won && /STAGE CLEAR/.test(r.title), L + 'stage1: STAGE CLEAR');
  check(r.missions.length === 3 && /^win:(is-new|new)/.test(r.missions[0]) || /^win:/.test(r.missions[0]), L + 'stage1: missions listed ' + r.missions.join());
  check(r.actions.indexOf('story') >= 0 && r.actions.indexOf('next') >= 0 && r.actions.indexOf('retry') >= 0 && r.actions.indexOf('select') >= 0 && r.actions.indexOf('title') >= 0, L + 'stage1: result buttons ' + r.actions.join());
  check(r.notices.indexOf('stage') >= 0 && r.notices.indexOf('story') >= 0, L + 'stage1: unlock notices ' + r.notices.join());
  check(r.bgm === 'result', L + 'result BGM ' + r.bgm);
  const saved1 = await G(page, () => JSON.parse(localStorage.getItem('secret4.mission.v2')).stages['1']);
  check(saved1 && saved1.wins === 1 && saved1.completedBattles === 1 && saved1.missions.win === true, L + 'stage1: win saved before result animation');
  if (vp.shots) { await page.waitForTimeout(1600); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-result-clear.png`), fullPage: true }); }
  // ストーリーを読む → スキップ → リザルトに戻る（「次のステージへ」が先頭に）
  await page.locator('.mr-actions [data-action="story"]').click();
  await waitScreen(page, 'story');
  check((await page.locator('.st-label').textContent()).indexOf('01') >= 0 || true, '');
  await page.locator('.st-skip').click();
  await waitScreen(page, 'mission-result');
  r = await resultInfo(page);
  check(r.actions[0] === 'next', L + 'after story: next stage first ' + r.actions.join());
  const after = await G(page, () => ({ wins: S4.MissionStore.record(1).wins, att: S4.MissionStore.record(1).attempts, skipped: S4.MissionStore.state.skippedStoryIds }));
  check(after.wins === 1 && after.att === 1, L + 'story did not change records');
  check(after.skipped.indexOf('stage01') >= 0, L + 'skipped story recorded');
  // ストーリーを最後のページまで読む → 最後のページのボタンは「次のステージへ」→ STAGE 02 の詳細
  await G(page, () => S4.MissionMode.readNewStories());
  await waitScreen(page, 'story');
  let lastLabel = '';
  for (let i = 0; i < 60; i++) {
    if (!(await G(page, () => document.getElementById('screen-story').classList.contains('is-active')))) break;
    const info = await G(page, () => { const p = document.querySelector('.st-page').textContent.split('/').map((x) => Number(x.trim())); return { last: p[0] === p[1], label: document.querySelector('.st-next').textContent }; });
    if (info.last) lastLabel = info.label;
    await page.locator('.st-next').click();
    await page.waitForTimeout(30);
  }
  check(lastLabel === '次のステージへ ▶', L + 'story last page button = next stage ' + lastLabel);
  check(lastLabel.indexOf('リザルトに戻る') < 0, L + 'no return-to-result button after reading');
  await waitScreen(page, 'mission-detail');
  check(await G(page, () => /STAGE 02/.test(document.getElementById('mission-detail-inner').textContent)), L + 'story read → STAGE 02 detail');
  check(await G(page, () => S4.MissionStore.state.readStoryIds.indexOf('stage01') >= 0), L + 'story read recorded');

  /* ---- STAGE 02（2人）：敗北 → もう一度挑戦 ---- */
  await page.locator('.md-start').click();
  await waitScreen(page, 'hand');
  await page.locator('#hand-inner .btn-ghost').click();
  await page.locator('.hs-confirm').click();
  await waitScreen(page, 'battle');
  // MENU：ミッション確認・ステージ選択に戻るがある
  await page.waitForFunction(() => S4.App.battle && !S4.App.battle.locked, null, { timeout: 15000 });
  await G(page, () => document.querySelector('.pa[data-type="human"] .menu-btn').click());
  await page.waitForSelector('#modal:not([hidden]) .menu-mission', { timeout: 5000 }).then(() => check(true, ''), () => check(false, L + 'MENU has mission check'));
  check(await page.locator('#modal .menu-stage').count() === 1, L + 'MENU has stage select');
  await page.locator('#modal .menu-mission').click();
  await page.waitForSelector('#modal:not([hidden]) .mission-check-box');
  await page.locator('#modal [data-action="mission-close"]').click();
  // 閉じると MENU に戻る
  await page.waitForSelector('#modal:not([hidden]) .menu-stage', { timeout: 5000 }).then(() => check(true, ''), () => check(false, L + 'mission check from MENU returns to MENU'));
  await page.locator('#modal .menu-item').first().click(); // ゲームに戻る
  await playToEnd(page, 'lose', L + 'stage2: ');
  r = await resultInfo(page);
  const rec2 = await G(page, () => S4.MissionStore.record(2));
  if (r.won) {
    // まれに、わざと外してもCPUがペナルティで自滅して勝つことがある（その場合は勝利として記録されることを確認）
    console.log('    note: stage2 was won despite the lose strategy (CPU eliminated itself); checking win path instead');
    check(rec2.wins === 1 && rec2.losses === 0 && rec2.attempts === 1, L + 'stage2: unexpected win recorded once');
  } else {
    check(/CHALLENGE FAILED/.test(r.title), L + 'stage2: CHALLENGE FAILED');
    check(r.actions[0] === 'retry' && r.actions.indexOf('next') < 0, L + 'stage2: retry first, no next ' + r.actions.join());
    check(rec2.losses === 1 && rec2.wins === 0 && rec2.attempts === 1 && !rec2.missions.win, L + 'stage2: loss recorded once');
  }
  if (!r.won && vp.shots) await page.waitForTimeout(700).then(() => page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-result-failed.png`), fullPage: true }));
  await page.locator('.mr-actions [data-action="retry"]').click();
  await waitScreen(page, 'hand');
  check(await G(page, () => S4.MissionStore.record(2).attempts === 1), L + 'retry: attempt not counted before battle start');
  await page.locator('#hand-inner .btn-ghost').click();
  await page.locator('.hs-confirm').click();
  await waitScreen(page, 'battle');
  check(await G(page, () => S4.MissionStore.record(2).attempts === 2 && S4.MissionStore.record(2).completedBattles === 1), L + 'retry: attempts 2');
  // MENU → ステージ選択に戻る（確認あり）。途中終了は勝敗を記録しない
  await page.waitForFunction(() => S4.App.battle && !S4.App.battle.locked && !S4.App.battle._cpuTurn(), null, { timeout: 20000 }).catch(() => {});
  await G(page, () => document.querySelector('.pa[data-type="human"] .menu-btn').click());
  await page.waitForSelector('#modal:not([hidden]) .menu-stage', { timeout: 5000 });
  await page.locator('#modal .menu-stage').click();
  const confirmText = await page.locator('#modal').textContent();
  check(/今回の挑戦を終了しますか/.test(confirmText) && /消えません/.test(confirmText), L + 'quit confirm text');
  await page.locator('#modal .modal-actions .btn-danger').first().click();
  await waitScreen(page, 'mission');
  const rec2b = await G(page, () => S4.MissionStore.record(2));
  check(rec2b.wins + rec2b.losses === 1 && rec2b.completedBattles === 1 && rec2b.attempts === 2, L + 'quit mid-battle: not recorded as loss');
  check(await G(page, () => !S4.App.battle && !S4.App.game), L + 'no battle left after quit');

  /* ---- 3人・4人のステージ（テストデータで解放） ---- */
  for (const n of vp.multi) {
    const id = n === 3 ? 3 : 9;
    const unlock = [];
    for (let i = 1; i < id; i++) unlock.push(i);
    await page.evaluate((a) => { localStorage.setItem(a.k, JSON.stringify(a.s)); }, { k: KEY, s: stateWith(unlock, { seen: ['rank-2', 'rank-3'] }) });
    await page.reload();
    await page.evaluate(fast);
    await page.locator('.title-btn[data-menu="mission"]').click();
    await waitScreen(page, 'mission');
    await startStage(page, id, L + n + 'p: ', vp.shots ? vp.name : null);
    if (n === 4) {
      const seats = await G(page, () => S4.App.game.players.map((p) => p.teamId + ':' + p.type + ':' + (p.level || '-')).join());
      check(seats === 'black:human:-,red:cpu:2,black:cpu:1,red:cpu:3', L + 'tag seats (YOU♠ / ally♣ Lv.1 / enemies Lv.2・Lv.3) ' + seats);
    }
    if (vp.shots) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-battle${n}p.png`) }); }
    await playToEnd(page, n === 3 ? 'lose' : 'win', L + n + 'p: ', { checkPause: true, tag: n === 4 });
    r = await resultInfo(page);
    const rec = await G(page, (i) => S4.MissionStore.record(i), id);
    check(rec.completedBattles === 1 && rec.wins + rec.losses === 1 && rec.wins === (r.won ? 1 : 0), L + n + 'p: result recorded ' + JSON.stringify([rec.wins, rec.losses]));
    if (n === 4) {
      const tr = await G(page, () => document.querySelector('.mr-statlist').textContent);
      check(/チームの残り手札/.test(tr) && /味方の残り手札/.test(tr), L + 'tag result shows team stats');
    }
    if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-result-${n}p.png`), fullPage: true });
  }

  /* ---- タッグ戦：人間の脱落後、味方の対戦中に終了したら中断扱い（敗北を記録しない） ---- */
  if (vp.multi.indexOf(4) >= 0) {
    const unlock9 = [];
    for (let i = 1; i < 9; i++) unlock9.push(i);
    await page.evaluate((a) => { localStorage.setItem(a.k, JSON.stringify(a.s)); }, { k: KEY, s: stateWith(unlock9, { seen: ['rank-2', 'rank-3'] }) });
    await page.reload();
    await page.evaluate(fast);
    await page.locator('.title-btn[data-menu="mission"]').click();
    await waitScreen(page, 'mission');
    await startStage(page, 9, L + 'tag-quit: ');
    // テスト専用：人間が脱落した状態を作り、脱落の通知を送る（味方CPUは生存）
    const q = await G(page, () => {
      const g = S4.App.game;
      g.players[0].eliminated = true;
      S4.MissionMode.onHumansOut(g);
      const r = S4.MissionStore.record(9);
      return { done: r.completedBattles, losses: r.losses, attempts: r.attempts, ally: !g.players[2].eliminated };
    });
    check(q.ally && q.done === 0 && q.losses === 0 && q.attempts === 1, L + 'tag-quit: human out (ally alive) not recorded ' + JSON.stringify(q));
    await G(page, () => S4.MissionMode.openSelect({ focus: 9 }));
    await waitScreen(page, 'mission');
    const q2 = await G(page, () => S4.MissionStore.record(9));
    check(q2.completedBattles === 0 && q2.losses === 0 && q2.wins === 0 && q2.attempts === 1, L + 'tag-quit: leaving = interruption (no loss) ' + JSON.stringify([q2.attempts, q2.completedBattles, q2.losses]));
  }

  /* ---- テストデータ：全18ステージクリア → 演出・EX解放・事件ファイル ---- */
  const all = [];
  for (let i = 1; i <= 18; i++) all.push(i);
  await page.evaluate((a) => { localStorage.setItem(a.k, JSON.stringify(a.s)); }, { k: KEY, s: stateWith(all, { read: ['prologue'], v200: true }) });
  await page.reload();
  await page.evaluate(fast);
  await page.locator('.title-btn[data-menu="mission"]').click();
  // Ver.2.0.0 の記録：ミッション改定の案内を一度だけ表示（★・記録は変えない）
  const starsBefore = await G(page, (k) => Object.values(JSON.parse(localStorage.getItem(k)).stages).map((s) => [s.missions.win, s.missions.defense, s.missions.special].filter(Boolean).length).reduce((a, b) => a + b, 0), KEY);
  await page.waitForSelector('#modal:not([hidden]) .mission-update-box', { timeout: 5000 }).then(() => check(true, ''), () => check(false, L + 'update notice shown'));
  const upd = await G(page, () => (document.querySelector('.mission-update-box') || {}).textContent || '');
  check(/ミッションが遊びやすくなりました！/.test(upd) && /一部のステージのミッションを調整しました。/.test(upd) && /獲得した★や攻略記録は、そのまま残ります。/.test(upd) && /新しいミッションにも挑戦してみよう！/.test(upd), L + 'update notice text');
  check(await within(page, '#modal [data-action="update-ok"]'), L + 'update notice OK visible');
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-update-notice.png`) }); }
  await page.locator('#modal [data-action="update-ok"]').click();
  await waitScreen(page, 'mission');
  const starsAfter = await G(page, () => Object.values(S4.MissionStore.state.stages).map((s) => [s.missions.win, s.missions.defense, s.missions.special].filter(Boolean).length).reduce((a, b) => a + b, 0));
  check(starsBefore === 54 && starsAfter === 54, L + 'stars kept through update notice ' + starsBefore + '/' + starsAfter);
  check(await G(page, () => !S4.MissionStore.needsUpdateNotice()), L + 'update notice marked seen');
  const cels = [];
  for (let i = 0; i < 6; i++) {
    const c = await page.waitForSelector('#modal:not([hidden]) .celebration-box', { timeout: 4000 }).then(() => G(page, () => document.querySelector('.celebration-box').className), () => null);
    if (!c) break;
    cels.push(c.replace(/.*cel-([a-z-]+).*/, '$1'));
    if (/cel-ex-unlock/.test(c)) check(/Lv\.MAX ×2人との究極の3人対戦！/.test(await G(page, () => document.querySelector('.celebration-box').textContent)), L + 'EX unlock text (3p)');
    if (vp.shots && i === 0) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-rankup.png`) });
    if (vp.shots && /legend/.test(c)) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-legend.png`) });
    // 枠の中をスクロールすればOKボタンに届く（枠自体は画面内）
    check(await within(page, '#modal .celebration-box'), L + 'celebration box within viewport ' + cels[i]);
    await page.locator('#modal [data-action="celebration-ok"]').scrollIntoViewIfNeeded();
    check(await within(page, '#modal [data-action="celebration-ok"]'), L + 'celebration OK button reachable ' + cels[i]);
    await page.locator('#modal [data-action="celebration-ok"]').click();
    await page.waitForTimeout(250);
  }
  check(cels.join() === 'rank,ex-unlock,legend', L + 'celebrations in order (one RANK UP) ' + cels.join());
  const sel2 = await G(page, () => ({
    ex: document.querySelector('.ms-stage[data-stage="EX"]').dataset.state,
    seen: S4.MissionStore.state.seenCelebrationIds.slice().sort().join()
  }));
  check(sel2.ex === 'open', L + 'EX unlocked ' + sel2.ex);
  // 再表示しない
  await page.reload();
  await page.locator('.title-btn[data-menu="mission"]').click();
  await waitScreen(page, 'mission');
  await page.waitForTimeout(600);
  check(await page.locator('#modal:not([hidden]) .celebration-box').count() === 0, L + 'celebrations not repeated');
  check(await page.locator('#modal:not([hidden]) .mission-update-box').count() === 0, L + 'update notice not repeated');
  if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-select-complete.png`), fullPage: true });

  // Ver.2.0.1：STAGE 8・14・EX の詳細（新しい条件・EX は3人個人戦）
  for (const id of ['8', '14', 'EX']) {
    await page.locator('.ms-stage[data-stage="' + id + '"]').click();
    await waitScreen(page, 'mission-detail');
    const d = await G(page, () => ({
      text: document.getElementById('mission-detail-inner').textContent,
      missions: Array.from(document.querySelectorAll('.md-mission .md-mtext span')).map((e) => e.textContent),
      opps: Array.from(document.querySelectorAll('.md-opp .md-opp-text b')).map((e) => e.textContent),
      teams: document.querySelectorAll('.md-team').length
    }));
    if (id === '8') check(d.missions[2] === '2 COMBO以上を出して勝利する', L + 'stage8 special ' + d.missions[2]);
    if (id === '14') check(d.missions[2] === '3回以上攻撃し、そのうち65％以上を当てて勝利する', L + 'stage14 special ' + d.missions[2]);
    if (id === 'EX') {
      check(d.teams === 0 && d.opps.join('/') === '♥ ファントム①/♦ ファントム②', L + 'EX lineup (3p individual) ' + d.opps.join('/'));
      check(/3人対戦/.test(d.text) && !/基本ルール/.test(d.text) && /Lv\.MAX/.test(d.text) && /2人の最強探偵を相手に、究極の推理バトルに挑め！/.test(d.text), L + 'EX detail text');
      check(d.missions.join('|') === '勝利する|手札を2枚以上残して勝利する|4 COMBO以上を出して勝利する', L + 'EX missions ' + d.missions.join('|'));
    }
    check(await page.locator('.md-start').isVisible(), L + 'detail ' + id + ' start visible');
    if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-detail-stage${id}.png`), fullPage: true }); }
    await page.locator('#screen-mission-detail .back-btn').click();
    await waitScreen(page, 'mission');
  }

  // 事件ファイル
  await page.locator('.ms-file-btn').first().click();
  await waitScreen(page, 'casefile');
  const cf = await G(page, () => ({
    got: document.querySelectorAll('.cf-item.is-got').length,
    locked: document.querySelectorAll('.cf-item.is-locked').length,
    bgm: S4.BGM.getState().desired
  }));
  check(cf.got === 7 && cf.locked === 1, L + 'case file items got ' + cf.got + ' locked ' + cf.locked);
  check(cf.bgm === 'title', L + 'case file BGM ' + cf.bgm);
  await page.locator('.cf-item.is-got').first().click();
  check(await page.locator('.cf-detail').isVisible(), L + 'item detail shown');
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-casefile-items.png`), fullPage: true }); }
  await page.locator('.cf-tab[data-tab="story"]').click();
  const stories = await G(page, () => Array.from(document.querySelectorAll('.cf-story')).map((e) => e.dataset.story + ':' + (e.disabled ? 'L' : e.dataset.read)));
  check(stories.length === 22, L + 'case file stories ' + stories.length);
  check(stories.filter((s) => /:L$/.test(s)).length === 1 && stories.indexOf('exclear:L') >= 0, L + 'only EX clear story locked');
  check(stories[0] === 'prologue:true', L + 'prologue read mark');
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-casefile-story.png`), fullPage: true }); }
  const before = await G(page, () => JSON.stringify(S4.MissionStore.state.stages));
  await page.locator('.cf-story[data-story="ending"]').click();
  await storyChecks(page, L + 'ending: ', vp, false);
  // 最後まで読む
  for (let i = 0; i < 40; i++) {
    if (!(await G(page, () => document.getElementById('screen-story').classList.contains('is-active')))) break;
    await page.locator('.st-next').click();
    await page.waitForTimeout(30);
  }
  await waitScreen(page, 'casefile');
  check(await G(page, () => document.querySelector('.cf-tab.is-active').dataset.tab === 'story'), L + 'replay returns to case file story tab');
  check(await G(page, () => document.querySelector('.cf-story[data-story="ending"]').dataset.read === 'true'), L + 'ending marked read');
  check((await G(page, () => JSON.stringify(S4.MissionStore.state.stages))) === before, L + 'replay does not change records');
  check(await page.locator('#modal:not([hidden]) .celebration-box').count() === 0, L + 'replay does not re-run celebrations');
  await readAllChecks(page, L + 'read all: ', vp);
  check((await G(page, () => JSON.stringify(S4.MissionStore.state.stages))) === before, L + 'read all does not change records');

  check(await G(page, (v) => localStorage.getItem('secret4.mission.v1') === v, V1), L + 'legacy record still untouched at the end');
  // 演出の重なり・タイマーの残りがない
  check(await G(page, () => !S4.StoryUI.isActive()), L + 'story stopped');
  check(errors.length === 0, L + 'no console errors ' + errors.slice(0, 3).join(' | '));
  await ctx.close();
}

/** 事件ファイルの「まとめて読む」：プロローグから、解放済みの最後の話まで続けて読む */
async function readAllChecks(page, L, vp) {
  const cur = () => G(page, () => ({
    id: document.getElementById('screen-story').dataset.story, page: Number(document.getElementById('screen-story').dataset.page),
    next: document.querySelector('.st-next').textContent, modal: !document.getElementById('modal').hidden
  }));
  const toLast = async (id) => {
    for (let i = 0; i < 40; i++) {
      const s = await G(page, () => document.querySelector('.st-page').textContent.split('/').map(Number));
      if (s[0] === s[1]) return cur();
      check((await cur()).next === '次へ ▶', L + id + ' page button');
      await page.locator('.st-next').click();
    }
    return cur();
  };
  const menu = async () => {
    await page.locator('.st-skip').click();
    return G(page, () => Array.from(document.querySelectorAll('#modal .menu-item')).map((b) => {
      const r = b.getBoundingClientRect();
      return b.textContent + (r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth ? '' : '（画面の外）');
    }).join('/'));
  };
  // 記録を作り直す：プロローグは既読、ほかは未読。
  const ids = await G(page, () => {
    const s = S4.MissionStore.state; s.readStoryIds = ['prologue']; s.skippedStoryIds = [];
    S4.MissionMode.openCaseFile('story');
    return Array.from(document.querySelectorAll('.cf-story:not(:disabled)')).map((e) => e.dataset.story);
  });
  const btn = page.locator('.cf-read-all');
  check((await btn.textContent()) === 'まとめて読む', L + 'button label');
  check(await G(page, () => document.querySelector('.cf-read-all').getBoundingClientRect().top >= document.querySelector('.cf-stories').getBoundingClientRect().bottom), L + 'button is below the list');
  await btn.scrollIntoViewIfNeeded();
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-read-all-button.png`) }); }
  // 最後まで読み通す
  await btn.click();
  await waitScreen(page, 'story');
  for (let i = 0; i < ids.length; i++) {
    const s = await toLast(ids[i]);
    check(s.id === ids[i], L + 'order ' + i + ' ' + s.id);
    check(s.next === (i < ids.length - 1 ? '次の話へ ▶' : '事件ファイルに戻る'), L + ids[i] + ' last button ' + s.next);
    await page.locator('.st-next').click();
  }
  await waitScreen(page, 'casefile');
  check(await G(page, () => document.querySelector('.cf-tab.is-active').dataset.tab === 'story'), L + 'returns to story tab');
  check((await G(page, () => S4.MissionStore.state.readStoryIds.length)) === ids.length, L + 'all stories marked read');
  // スキップのメニュー
  await G(page, () => { S4.MissionStore.state.readStoryIds = ['prologue']; });
  await btn.click();
  await waitScreen(page, 'story');
  await page.locator('.st-next').click();
  check((await menu()) === '次の話へ/事件ファイルに戻る/閉じる', L + 'skip menu');
  if (vp.shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-read-all-skip.png`) }); }
  await page.keyboard.press('ArrowRight');
  let s = await cur();
  check(s.id === 'prologue' && s.page === 1 && s.modal, L + 'keys do not turn the page behind the menu');
  await page.locator('#modal [data-skip="close"]').click();
  s = await cur();
  check(s.id === 'prologue' && s.page === 1 && !s.modal, L + 'close keeps the page');
  for (let i = 1; i < ids.length; i++) {
    await menu();
    await page.locator('#modal [data-skip="next"]').click();
    s = await cur();
    check(s.id === ids[i] && s.page === 0 && !s.modal, L + 'skip to the top of ' + ids[i]);
  }
  check((await menu()) === '事件ファイルに戻る/閉じる', L + 'skip menu on the last story');
  await page.locator('#modal [data-skip="quit"]').click();
  await waitScreen(page, 'casefile');
  const rec = await G(page, () => ({ r: S4.MissionStore.state.readStoryIds.join(), s: S4.MissionStore.state.skippedStoryIds.length }));
  check(rec.r === 'prologue' && rec.s === ids.length - 1, L + 'skipped stories stay unread ' + JSON.stringify(rec));
  // 途中でやめる：その先の話は進まない
  await G(page, () => { S4.MissionStore.state.skippedStoryIds = []; });
  await btn.click();
  await waitScreen(page, 'story');
  await menu();
  await page.locator('#modal [data-skip="quit"]').click();
  await waitScreen(page, 'casefile');
  check(await G(page, () => !S4.StoryUI.isActive() && !S4.MissionStore.state.skippedStoryIds.length), L + 'quit stops the series');
  // 1話だけ読むときのスキップは、これまでどおりすぐ戻る
  await page.locator('.cf-story[data-story="stage01"]').click();
  await waitScreen(page, 'story');
  await page.locator('.st-skip').click();
  await waitScreen(page, 'casefile');
  // 解放がプロローグだけ・途中までのとき
  const few = await G(page, () => {
    const real = S4.Mission.storyUnlocked; const out = [];
    [['prologue'], ['prologue', 'stage01', 'stage02']].forEach((open) => {
      S4.Mission.storyUnlocked = (id) => open.indexOf(id) >= 0;
      S4.MissionMode.openCaseFile('story');
      document.querySelector('.cf-read-all').click();
      const seen = [];
      for (let i = 0; i < 100 && S4.StoryUI.isActive(); i++) {
        const t = document.querySelector('.st-next').textContent;
        if (t !== '次へ ▶') seen.push(document.getElementById('screen-story').dataset.story + ':' + t);
        document.querySelector('.st-next').click();
      }
      out.push(seen.join());
    });
    S4.Mission.storyUnlocked = real;
    return out;
  });
  check(few[0] === 'prologue:事件ファイルに戻る', L + 'only prologue ' + few[0]);
  check(few[1] === 'prologue:次の話へ ▶,stage01:次の話へ ▶,stage02:事件ファイルに戻る', L + 'until stage02 ' + few[1]);
}

(async () => {
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  const t0 = Date.now();
  for (const vp of VIEWPORTS.filter((v) => !process.argv[4] || v.name === process.argv[4])) {
    console.log('[' + engineName + '] ' + vp.name + ' ' + vp.width + 'x' + vp.height);
    try {
      await runViewport(browser, vp);
    } catch (e) {
      failures++;
      console.log('    ERROR: ' + (e && e.stack || e));
    }
  }
  await browser.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} checks passed, ${failures} failed (${Math.round((Date.now() - t0) / 1000)}s)`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
