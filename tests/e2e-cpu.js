/* SECRET 4 - CPU対戦・人間とCPUの混合対戦のブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-cpu.js [webkit|chromium] [出力フォルダ]
 *
 * 構成：人間1＋CPU1／人間1＋CPU2／人間1＋CPU3（CPU対戦）、人間2＋CPU1／人間2＋CPU2／人間3＋CPU1（みんなで対戦）
 * を5種類の画面サイズで、人間の操作は実際にクリックして最後まで対戦する。
 * 確認内容：対戦設定（人数・種類・レベル・名前・構成表示）、CPUの手札が人間より先に確定していること、
 * CPUの手札選択・交代画面がないこと、人間1人なら交代画面がないこと、人間1人のとき全員0°・通常の中央カード・
 * 手札が左から昇順・画面内に収まり重ならないこと、人間2人以上なら座席の回転、CPUのレベル表示、CPUのエリアにMENUがないこと、
 * CPUのターン中に人間の操作が効かないこと、CPUの演出、MENU中の一時停止と再開、やり直し後に古い処理が動かないこと、
 * 人間全員脱落時の観戦・スキップ・もう一度対戦、リザルト（CPU表示・向き・スキップ表示）、同じ設定での再戦、
 * 設定の保存（CPU対戦と「みんなで対戦」が独立）、画面サイズ変更、コンソールエラーがないこと。
 * 正解の数字は window.S4.App.game から取得する（テスト専用の参照。人間側の操作を決めるためだけに使う）。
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
  { name: 'pc', width: 1440, height: 900, touch: false, shots: true }
];
// mode: cpu = CPU対戦 / versus = みんなで対戦（types: 2P～の種類）
const CONFIGS = [
  { key: 'h1c1', mode: 'cpu', n: 2, humans: 1, diff: 'basic', levels: ['1'] },
  { key: 'h1c2', mode: 'cpu', n: 3, humans: 1, diff: 'beginner', levels: ['2', '5'] },
  { key: 'h1c3', mode: 'cpu', n: 4, humans: 1, diff: 'basic', levels: ['3', '4', 'MAX'] },
  { key: 'h2c1', mode: 'versus', n: 3, humans: 2, diff: 'basic', types: ['human', 'cpu'], levels: [null, '3'] },
  { key: 'h2c2', mode: 'versus', n: 4, humans: 2, diff: 'beginner', types: ['cpu', 'human', 'cpu'], levels: ['5', null, '1'] },
  { key: 'h3c1', mode: 'versus', n: 4, humans: 3, diff: 'basic', types: ['human', 'human', 'cpu'], levels: [null, null, 'MAX'] }
];
const ROT = { 2: [0, 180], 3: [0, 180, 90], 4: [0, 90, 180, 270] };

let failures = 0;
const spectateSeen = {};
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
    WIN_BUTTON_DELAY_MS: 150, DECLARE_MS: 150, ELIMINATED_MS: 150 });
  Object.assign(S4.CPU_TIMING, { FIRST_FLIP_MS: 60, SECOND_FLIP_MS: 60, PICK_HIGHLIGHT_MS: 60, TARGET_MS: 80, DECLARE_MS: 120, COMBO_MS: 60, PENALTY_MS: 60 });
  // バナーの文言を記録（CPUの演出の確認用）
  window.__banners = [];
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) {
      if (n.classList && n.classList.contains('fx-banner')) window.__banners.push(n.textContent);
    }); });
  }).observe(document.getElementById('battle-fx'), { childList: true });`;

function matrixDeg(t) {
  if (!t || t === 'none') return 0;
  const m = t.match(/matrix\(([^)]+)\)/);
  if (!m) return NaN;
  const v = m[1].split(',').map(Number);
  return (Math.round(Math.atan2(v[1], v[0]) * 180 / Math.PI) + 360) % 360;
}
const G = (page, fn, arg) => page.evaluate(fn, arg);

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
    cur: S4.App.game && S4.App.game.currentPlayerIndex,
    spec: !!document.querySelector('#modal:not([hidden]) .spectate-box'),
    battle: !!S4.App.battle
  }));
}

/** 人間の1操作。style 'play'：普通に遊ぶ／'lose'：わざと外して早く脱落する（観戦のテスト用） */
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
    // 数字：'lose' は必ず外れる数字、'play' は半分の確率で正解（テスト用に正解を参照）
    const truth = await G(page, (a) => S4.App.game.players[a[0]].hand[a[1]].value, pc);
    const max = await G(page, () => S4.App.game.rule.maxNumber);
    let num = truth;
    if (style === 'lose' || Math.random() < 0.5) num = truth === 1 ? 2 : truth - 1;
    if (num > max) num = 1;
    await page.locator('.co-box .num-btn[data-n="' + num + '"]').click();
    await page.locator('.co-box .btn-attack').click();
  } else if (ph === 'combo_choice') {
    await page.locator(Math.random() < 0.5 ? '[data-action="continue"]' : '[data-action="endturn"]').first().click();
  } else if (ph === 'penalty_select') {
    await page.locator('.hand-card.is-penalty-selectable').first().click();
    await page.locator('[data-action="penalty"]').click();
  } else {
    await page.waitForTimeout(80);
  }
}

/** 盤面の配置 */
async function snapshot(page) {
  return G(page, () => {
    const rect = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const g = S4.App.game;
    return {
      doc: { w: window.innerWidth, h: window.innerHeight },
      areas: Array.from(document.querySelectorAll('.pa')).map((el) => Object.assign(rect(el), {
        p: +el.dataset.player, type: el.dataset.type,
        t2: getComputedStyle(el.querySelector('.pa-inner')).transform,
        menus: el.querySelectorAll('.menu-btn').length,
        lv: (el.querySelector('.pa-lv') || {}).textContent || ''
      })),
      center: rect(document.querySelector('.center-area')),
      slots: Array.from(document.querySelectorAll('.slot')).map(rect),
      cards: Array.from(document.querySelectorAll('.hand-card')).map((el) => Object.assign(rect(el), { p: +el.dataset.player, c: +el.dataset.card })),
      squareCards: document.querySelectorAll('.slot .card.square').length,
      cls: document.getElementById('battle').className,
      players: g.players.map((p) => ({ type: p.type, level: p.level, name: p.name, rotation: p.rotation, locked: p.handLocked }))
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
  let ov = false;
  for (let i = 0; i < r.areas.length; i++) {
    if (overlap(r.areas[i], r.center)) ov = true;
    for (let j = i + 1; j < r.areas.length; j++) if (overlap(r.areas[i], r.areas[j])) ov = true;
  }
  check(!ov, label + 'no overlap between areas / center');
  // 手札が自分のエリアからはみ出さない
  check(r.cards.every((c) => { const a = r.areas.find((x) => x.p === c.p); return c.l >= a.l - 1 && c.r <= a.r + 1 && c.t >= a.t - 1 && c.b <= a.b + 1; }), label + 'hand cards inside own area');
  // CPUのエリア：レベル表示あり・MENUなし／人間のエリア：MENUあり
  r.areas.forEach((a) => {
    if (a.type === 'cpu') {
      check(/^Lv\.(1|2|3|4|5|MAX)$/.test(a.lv), label + 'CPU level badge P' + (a.p + 1) + ' ' + a.lv);
      check(a.menus === 0, label + 'no MENU on CPU area P' + (a.p + 1));
    } else {
      check(a.menus === 1, label + 'MENU on human area P' + (a.p + 1));
    }
  });
  if (cfg.humans === 1) {
    check(r.cls.indexOf('solo') >= 0, label + 'solo layout');
    check(r.areas.every((a) => matrixDeg(a.t2) === 0), label + 'all areas 0deg (solo)');
    check(r.squareCards === 0, label + 'center cards are normal (not square) in solo');
    // 人間（1P）が一番下
    const me = r.areas.find((a) => a.p === 0);
    check(r.areas.every((a) => a.p === 0 || a.b <= me.t + 1), label + 'human area at bottom');
    check(r.center.b <= me.t + 1, label + 'center above human');
    // 全員の手札が左から昇順（インデックス順に左→右）
    const asc = r.areas.every((a) => {
      const cs = r.cards.filter((c) => c.p === a.p).sort((x, y) => x.c - y.c);
      return cs.every((c, i) => i === 0 || c.l > cs[i - 1].l);
    });
    check(asc, label + 'hands ordered left-to-right (ascending)');
  } else {
    check(r.cls.indexOf('solo') < 0, label + 'seat layout (2+ humans)');
    check(r.areas.every((a) => matrixDeg(a.t2) === ROT[cfg.n][a.p]), label + 'seat rotations');
    check(r.squareCards > 0, label + 'square center cards (seat layout)');
  }
}

/** 対戦設定を行って開始する */
async function setup(page, cfg, label) {
  await page.locator('.title-btn[data-menu="' + cfg.mode + '"]').click();
  await page.waitForSelector('#screen-setup.is-active');
  check((await page.locator('#setup-title').textContent()) === (cfg.mode === 'cpu' ? 'CPU対戦 設定' : '対戦設定'), label + 'setup title');
  await page.locator(`.seg-count[data-count="${cfg.n}"]`).click();
  await page.locator(`#setup-difficulty [data-difficulty="${cfg.diff}"]`).click();
  if (cfg.mode === 'versus') {
    check((await page.locator('.player-row[data-player="0"] .seg-type').count()) === 0, label + '1P type fixed (human)');
    for (let i = 1; i < cfg.n; i++) {
      await page.locator(`.player-row[data-player="${i}"] .type-btn[data-type="${cfg.types[i - 1]}"]`).click();
    }
  } else {
    check((await page.locator('.seg-type').count()) === 0, label + 'no type toggles in CPU mode');
  }
  // CPUのレベル：CPUの行にだけ表示、初期値 Lv.3
  const cpuRows = await page.locator('.player-row.is-cpu').count();
  check(cpuRows === cfg.n - cfg.humans, label + 'cpu rows ' + cpuRows);
  check((await page.locator('.player-row:not(.is-cpu) .seg-level').count()) === 0, label + 'no level for humans');
  check((await page.locator('.name-input').count()) === cfg.humans, label + 'name inputs = humans');
  for (let i = 1; i < cfg.n; i++) {
    const lv = cfg.levels[i - 1];
    if (lv) await page.locator(`.player-row[data-player="${i}"] .lv-btn[data-level="${lv}"]`).click();
  }
  const summary = await page.locator('#setup-summary').textContent();
  const cpus = cfg.n - cfg.humans;
  check(summary.indexOf('人間' + cfg.humans + '人＋CPU' + cpus + '人') >= 0, label + 'summary ' + summary);
  // 第4段階：CPUの名前はキャラクター名（同じキャラクターが複数なら①②③）
  const cpuNames = await page.locator('.player-row.is-cpu .cpu-name .cn-text').allTextContents();
  const expNames = await page.evaluate((c) => {
    const lineup = [{ type: 'human' }];
    for (let i = 1; i < c.n; i++) {
      const cpu = c.types ? c.types[i - 1] === 'cpu' : true;
      lineup.push(cpu ? { type: 'cpu', level: c.levels[i - 1] || '3' } : { type: 'human' });
    }
    return S4.cpuCharacterNames(lineup).filter((x) => x);
  }, { n: cfg.n, types: cfg.types || null, levels: cfg.levels });
  check(cpuNames.join() === expNames.join(), label + 'CPU character names ' + cpuNames.join('/') + ' vs ' + expNames.join('/'));
  check((await page.locator('.player-row.is-cpu .cpu-name .cpu-tag').count()) === cpus, label + 'CPU tag shown');
  await page.locator('#setup-first .seg-btn').nth(0).click();
}

/** 手札選択（人間のみ）。CPUの手札が先に確定していることを確認 */
async function chooseHands(page, cfg, label) {
  for (let k = 0; k < cfg.humans; k++) {
    if (cfg.humans > 1) {
      await page.waitForSelector('#screen-pass.is-active');
      if (k === 0) check((await page.locator('#screen-pass .pass-warn').count()) === 1, label + 'pass screen for humans');
      await page.locator('#screen-pass .btn-gold').click();
    }
    await page.waitForSelector('#screen-hand.is-active');
    if (k === 0) {
      const st = await G(page, () => S4.App.game.players.map((p) => p.type + ':' + p.handLocked));
      check(st.every((s) => !s.startsWith('cpu') || s.endsWith('true')), label + 'CPU hands locked before human selection');
      check(await G(page, () => !document.getElementById('screen-pass').classList.contains('is-active')), label + 'hand screen shown');
      if (cfg.humans === 1) check((await page.locator('.hs-progress').count()) === 0, label + 'no progress label (solo)');
    }
    await page.locator('#hand-inner .btn-ghost').click(); // ランダム
    await page.locator('.hs-confirm').click();
  }
  await page.waitForSelector('#screen-battle.is-active');
  // 交代画面・手札選択の回数 = 人間の人数（CPUの分はない）
}

async function playGame(page, cfg, label, vp, opts) {
  opts = opts || {};
  let shot = false;
  let cpuChecked = false;
  let pauseChecked = false;
  let resized = false;
  let specResult = null;
  for (let it = 0; it < 600; it++) {
    const st = await waitTurn(page);
    if (!st.battle) break;
    if (st.spec) {
      if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-spectate.png`) });
      specResult = opts.onSpectate || 'skip';
      if (specResult === 'watch') {
        await page.locator('[data-choice="watch"]').click();
        // 観戦中：MENU から結果までスキップ
        await page.waitForTimeout(400);
        check(await G(page, () => S4.App.battle.spectating && document.getElementById('battle-blocker').hidden), label + 'spectating: menu reachable');
        await page.locator('.pa[data-type="human"] .menu-btn').first().click();
        await page.waitForSelector('#modal .menu-skip', { timeout: 5000 });
        await page.locator('#modal .menu-skip').click();
      } else {
        await page.locator(`[data-choice="${specResult}"]`).click();
      }
      if (specResult === 'again') return { again: true };
      continue;
    }
    if (st.ph === 'game_over') break;
    if (!shot) {
      const r = await snapshot(page);
      layoutChecks(r, cfg, label);
      if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-battle.png`) });
      shot = true;
    }
    await humanMove(page, st.ph, opts.style || 'play');

    // CPUのターン中のチェック（最初の1回）
    const cpuNow = await G(page, () => S4.App.battle && S4.App.battle._cpuTurn() && ['memory_first', 'memory_second', 'attack_target'].indexOf(S4.App.game.phase) >= 0);
    if (cpuNow && !cpuChecked) {
      cpuChecked = true;
      const r = await G(page, () => {
        const g = S4.App.game;
        const before = g.publicLog.length;
        const cur = g.currentPlayerIndex;
        // 人間の操作（中央・手札のクリック）が効かない
        document.querySelectorAll('.slot').forEach((el) => el.click());
        document.querySelectorAll('.hand-card').forEach((el) => el.click());
        const humanActed = g.publicLog.slice(before).some((e) => e.player !== cur && e.attacker !== cur);
        return {
          humanActed,
          coBox: !document.querySelector('.co-box') || document.querySelector('.co-box').hidden,
          thinking: !!document.querySelector('.pa.is-active .cpu-thinking'),
          selectable: document.querySelectorAll('.slot.is-selectable, .hand-card.is-targetable').length
        };
      });
      check(!r.humanActed, label + 'human input ignored during CPU turn');
      check(r.coBox, label + 'no operation box during CPU turn');
      check(r.selectable === 0, label + 'nothing selectable during CPU turn');
      if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-cpu-turn.png`) });
    }
    // MENU を開くとCPUが止まり、閉じると再開する（1回）
    if (cpuNow && !pauseChecked && opts.checkPause) {
      const opened = await G(page, () => {
        const b = S4.App.battle;
        if (!b || b.locked) return false;
        const btn = document.querySelector('.pa[data-type="human"] .menu-btn');
        btn.click();
        return !document.getElementById('modal').hidden;
      });
      if (opened) {
        pauseChecked = true;
        const n0 = await G(page, () => S4.App.game.publicLog.length + ':' + S4.App.game.phase);
        await page.waitForTimeout(900);
        const n1 = await G(page, () => S4.App.game.publicLog.length + ':' + S4.App.game.phase);
        check(n0 === n1, label + 'CPU paused while MENU open ' + n0 + ' -> ' + n1);
        await page.locator('#modal .menu-item').first().click(); // ゲームに戻る
        await page.waitForFunction((s) => (S4.App.game.publicLog.length + ':' + S4.App.game.phase) !== s || S4.App.game.phase === 'game_over', n1, { timeout: 8000 })
          .then(() => check(true, ''), () => check(false, label + 'CPU resumed after MENU closed'));
      }
    }
    if (!resized && opts.resize && it > 4) {
      resized = true;
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(250);
      const r = await snapshot(page);
      const within = (a) => a.l >= -1 && a.t >= -1 && a.r <= r.doc.w + 1 && a.b <= r.doc.h + 1;
      check(r.areas.every(within) && r.slots.every(within), label + 'layout fits after resize');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(250);
    }
  }
  return { specResult };
}

async function finishAndResult(page, cfg, label, vp, skipped) {
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
  const winRot = await G(page, () => getComputedStyle(document.querySelector('.win-box')).getPropertyValue('--rot').trim());
  const g = await G(page, () => ({ w: S4.App.game.winnerId, types: S4.App.game.players.map((p) => p.type) }));
  if (cfg.humans === 1) check(winRot === '0deg', label + 'win overlay 0deg (solo)');
  else if (g.types[g.w] === 'cpu') check(winRot === '0deg', label + 'CPU winner → 1P orientation');
  await page.locator('.win-btn').click();
  await page.waitForSelector('#screen-result.is-active');
  const res = await G(page, () => ({
    rot: document.getElementById('result-inner').dataset.rot,
    rotBtns: document.querySelectorAll('.res-rotate').length,
    badges: document.querySelectorAll('.res-pname .cpu-badge').length,
    rankText: Array.from(document.querySelectorAll('.res-rank')).map((e) => e.textContent),
    skippedNote: !!document.querySelector('.res-skipped'),
    head: document.querySelector('.res-winner').textContent
  }));
  check(res.badges === cfg.n - cfg.humans, label + 'result CPU badges ' + res.badges);
  if (cfg.humans === 1) {
    check(res.rot === '0', label + 'result 0deg (solo)');
    check(res.rotBtns === 0, label + 'no rotate buttons (solo)');
  } else if (g.types[g.w] === 'cpu') {
    check(res.rot === '0', label + 'result in 1P orientation when CPU wins');
  }
  if (cfg.n > 2) check(res.rankText.some((t) => /CPU ?Lv\.(1|2|3|4|5|MAX)/.test(t)), label + 'ranking shows CPU level');
  check(res.skippedNote === !!skipped, label + 'skip note ' + skipped);
  if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-result.png`) });
}

(async () => {
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  for (const vp of VIEWPORTS) {
    console.log(`[${engineName}] ${vp.name} ${vp.width}x${vp.height}`);
    for (const cfg of CONFIGS) {
      const label = `${vp.name} ${cfg.key}: `;
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(URL);
      await page.evaluate(fast);
      await page.waitForSelector('#screen-title.is-active .title-btn');
      await setup(page, cfg, label);
      if (vp.shots) await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-setup.png`), fullPage: true });
      await page.locator('#setup-start').click();
      await chooseHands(page, cfg, label);
      const snap = await snapshot(page);
      check(snap.players.filter((p) => p.type === 'cpu').map((p) => p.name).join() ===
        (await page.evaluate((pl) => S4.cpuCharacterNames(pl).filter((x) => x), snap.players.map((p) => ({ type: p.type, level: p.level })))).join(),
      label + 'CPU character names in game');
      check(snap.players.every((p, i) => p.type === 'human' || p.level === cfg.levels[i - 1]), label + 'CPU levels applied');

      // 観戦のテスト：人間がわざと負ける（CPUが2人以上残る構成のみ）
      const canSpectate = cfg.n - cfg.humans >= 2;
      const specMode = canSpectate && (vp.name === 'ipad-portrait' || vp.name === 'phone-portrait') ? (cfg.key === 'h1c3' ? 'watch' : 'skip') : null;
      const r = await playGame(page, cfg, label, vp, {
        style: specMode ? 'lose' : 'play',
        onSpectate: specMode || 'skip',
        checkPause: vp.name !== 'phone-landscape',
        resize: vp.name === 'ipad-portrait' && cfg.key === 'h1c2'
      });
      if (specMode) {
        // 最後の人間が脱落した時点で生存者が2人以上なら観戦の選択が出る（1人なら決着）
        const need = await G(page, () => {
          const g = S4.App.game;
          const ord = g.eliminationOrder.map((e) => e.playerId);
          const humans = g.players.filter((p) => p.type === 'human').map((p) => p.id);
          if (!humans.every((id) => ord.indexOf(id) >= 0)) return false;
          const last = Math.max.apply(null, humans.map((id) => ord.indexOf(id)));
          return g.players.length - (last + 1) >= 2;
        });
        check(!!r.specResult === need, label + 'spectate choice shown iff humans out & 2+ CPUs alive (' + need + ')');
        if (r.specResult) spectateSeen[r.specResult] = true;
        const banners = await G(page, () => window.__banners.join('|'));
        check(/の攻撃！/.test(banners) && /このカードは \d+ だ！/.test(banners), label + 'CPU attack banners shown');
      }
      await finishAndResult(page, cfg, label, vp, !!(r.specResult && r.specResult !== 'again'));

      // もう一度対戦：同じ人数・構成・レベル
      await page.locator('#screen-result .btn-gold').click();
      if (cfg.humans > 1) await page.waitForSelector('#screen-pass.is-active');
      else await page.waitForSelector('#screen-hand.is-active');
      const again = await G(page, () => ({ players: S4.App.game.players.map((p) => ({ type: p.type, level: p.level })) }));
      check(again.players.length === cfg.n && again.players.every((p, i) => p.type === snap.players[i].type && p.level === snap.players[i].level), label + 'replay keeps composition & levels');
      check(await G(page, () => S4.App.game.publicLog.length === 0 && S4.App.battle === null), label + 'replay resets game');

      check(errors.length === 0, label + 'no console errors: ' + errors.join(' / '));
      await ctx.close();
    }
  }

  // ---- 観戦：「観戦→MENUからスキップ」「結果までスキップ」が必ず1回は実行されるよう、出るまで繰り返す ----
  for (const choice of ['watch', 'skip']) {
    const cfg = CONFIGS.find((c) => c.key === 'h1c3');
    const vp = VIEWPORTS[0];
    for (let tries = 0; tries < 8 && !spectateSeen[choice]; tries++) {
      const label = 'spectate-' + choice + ' #' + (tries + 1) + ': ';
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(URL);
      await page.evaluate(fast);
      await setup(page, cfg, label);
      await page.locator('#setup-start').click();
      await chooseHands(page, cfg, label);
      const r = await playGame(page, cfg, label, { name: 'spectate' }, { style: 'lose', onSpectate: choice });
      if (r.specResult) {
        spectateSeen[choice] = true;
        await finishAndResult(page, cfg, label, { name: 'spectate' }, true);
      }
      check(errors.length === 0, label + 'no console errors: ' + errors.join(' / '));
      await ctx.close();
    }
    check(!!spectateSeen[choice], 'spectate "' + choice + '" exercised');
  }

  // ---- 共通：設定の保存（CPU対戦と「みんなで対戦」が独立）・やり直し後に古い処理が動かない・CPUの速さ ----
  {
    const label = 'storage/restart: ';
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(URL);
    await page.evaluate(fast);
    // 設定：CPUの速さ
    await page.locator('.title-btn[data-menu="settings"]').click();
    await page.locator('.seg-speed [data-speed="fast"]').click();
    check(await G(page, () => JSON.parse(localStorage.getItem('secret4.settings.v1')).cpuSpeed === 'fast'), label + 'cpu speed saved');
    await page.locator('#settings-back').click();
    // CPU対戦：4人・Lv.5
    await page.locator('.title-btn[data-menu="cpu"]').click();
    await page.locator('.seg-count[data-count="4"]').click();
    await page.locator('.player-row[data-player="2"] .lv-btn[data-level="5"]').click();
    await page.locator('#setup-start').click();
    await page.waitForSelector('#screen-hand.is-active');
    await page.locator('#hand-inner .btn-ghost').click();
    await page.locator('.hs-confirm').click();
    await page.waitForSelector('#screen-battle.is-active');
    // CPUのターン中にやり直し → 古いタイマーが新しい対戦に影響しない
    await page.waitForFunction(() => S4.App.battle && S4.App.battle._cpuTurn() && !S4.App.battle.locked, null, { timeout: 30000 }).catch(() => {});
    await G(page, () => S4.App.startMatch());
    await page.waitForSelector('#screen-hand.is-active');
    await page.waitForTimeout(1500);
    check(await G(page, () => S4.App.game.phase === 'hand_selection' && S4.App.game.publicLog.length === 0 && S4.App.battle === null), label + 'no stale CPU action after restart');
    // みんなで対戦：3人・2PをCPU
    await G(page, () => S4.App.goTitle());
    await page.locator('.title-btn[data-menu="versus"]').click();
    await page.locator('.seg-count[data-count="3"]').click();
    await page.locator('.player-row[data-player="1"] .type-btn[data-type="cpu"]').click();
    await page.locator('#setup-start').click();
    await page.waitForSelector('#screen-pass.is-active, #screen-hand.is-active');
    const saved = await G(page, () => JSON.parse(localStorage.getItem('secret4.settings.v1')));
    check(saved.lastCpuPlayerCount === 4 && saved.lastCpuLevels[2] === '5', label + 'CPU mode settings saved');
    check(saved.lastPlayerCount === 3 && saved.lastVersusTypes[1] === 'cpu' && saved.lastVersusTypes[2] === 'human', label + 'versus settings saved independently');
    check(!JSON.stringify(saved).match(/hand|center|memory/i), label + 'no hands/center/memory saved');
    // 再読み込み後も復元される
    await page.reload();
    await page.locator('.title-btn[data-menu="cpu"]').click();
    check(await page.locator('.seg-count[data-count="4"]').evaluate((b) => b.classList.contains('is-selected')), label + 'CPU mode count restored');
    check(await page.locator('.player-row[data-player="2"] .lv-btn[data-level="5"]').evaluate((b) => b.classList.contains('is-selected')), label + 'CPU level restored');
    await page.locator('#setup-back').click();
    await page.locator('.title-btn[data-menu="versus"]').click();
    check(await page.locator('.seg-count[data-count="3"]').evaluate((b) => b.classList.contains('is-selected')), label + 'versus count restored');
    check((await page.locator('.player-row.is-cpu').count()) === 1, label + 'versus types restored');
    // 古い保存データ（第2段階）でも読み込める
    await G(page, () => localStorage.setItem('secret4.settings.v1', JSON.stringify({ soundEnabled: true, lastDifficulty: 'basic', lastFirstPlayer: 'random', lastPlayerCount: 4 })));
    await page.reload();
    await page.locator('.title-btn[data-menu="cpu"]').click();
    check(await page.locator('.seg-count[data-count="2"]').evaluate((b) => b.classList.contains('is-selected')), label + 'old save → CPU mode defaults');
    check((await page.locator('.lv-btn.is-selected').allTextContents()).every((t) => t === 'Lv.3'), label + 'default level Lv.3');
    check(errors.length === 0, label + 'no console errors: ' + errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  console.log(`\n[${engineName}] ${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
