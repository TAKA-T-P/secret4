/* SECRET 4 - 第4段階（BGM・効果音・演出・CPUキャラクター）のブラウザテスト（Playwright）
 *
 * 実行例: node tests/e2e-effects.js webkit   /   node tests/e2e-effects.js chromium [出力先フォルダ]
 *
 * - テスト用に小さなHTTPサーバーを起動して index.html を http で開く（BGMは file:// では読み込めないため）。
 *   assets/audio/bgm/*.mp3 があればそのファイルを、無ければその場で生成した短いWAVを返す。
 *   S4.AUDIO_CONFIG.bgm[*].enabled を true にして、BGMの読み込み（デコード）・切り替え・再生状態を確認する。
 *   ※ 音が聞こえるか・ループのつなぎ目の品質は、このテストでは確認できない。
 * - 9構成 × 5画面サイズで最後まで対戦し、演出（攻撃の光線・吹き出し・終盤戦・勝利演出・特別勝利）、
 *   設定（BGM／効果音／音量／演出モード／セリフ）、保存、やり直し、結果までスキップ、画面サイズ変更を確認する。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require('./e2e-playwright');

const ROOT = path.resolve(__dirname, '..');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots', 'effects');
fs.mkdirSync(outDir, { recursive: true });

let checks = 0;
let failures = 0;
/** 敗北の主表示（個人戦 defeat・タッグ戦 teamDefeat）：0°で表示する */
function S4_isDefeat(main) {
  return main === 'defeat' || main === 'teamDefeat';
}
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.log('  NG  ' + msg);
  }
}

/* ---------- テスト用の音源（WAV, 0.6秒, 8kHz, ごく小さな音） ---------- */
function makeWav() {
  const rate = 8000;
  const n = Math.floor(rate * 0.6);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i / 10) * 200), 44 + i * 2);
  return buf;
}
const WAV = makeWav();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const bgmRequests = [];
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      if (/^\/assets\/audio\/bgm\/(title|setup|battle|climax|result)\.mp3$/.test(u)) {
        bgmRequests.push(u);
        const real = path.join(ROOT, u);
        if (fs.existsSync(real)) {
          res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
          return fs.createReadStream(real).pipe(res);
        }
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        return res.end(WAV);
      }
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* ---------- 構成と画面サイズ ---------- */
const CONFIGS = [
  { key: 'solo2', mode: 'cpu', n: 2, levels: ['1'] },
  { key: 'solo3', mode: 'cpu', n: 3, levels: ['2', '5'] },
  { key: 'solo4', mode: 'cpu', n: 4, levels: ['MAX', '3', '3'], lose: true },
  { key: 'h2', mode: 'versus', n: 2, types: ['human'] },
  { key: 'h3', mode: 'versus', n: 3, types: ['human', 'human'], restart: true },
  { key: 'h4', mode: 'versus', n: 4, types: ['human', 'human', 'human'] },
  { key: 'h2c1', mode: 'versus', n: 3, types: ['human', 'cpu'], levels: [null, '4'] },
  { key: 'h2c2', mode: 'versus', n: 4, types: ['cpu', 'human', 'cpu'], levels: ['5', null, '1'], resize: true },
  { key: 'h3c1', mode: 'versus', n: 4, types: ['human', 'human', 'cpu'], levels: [null, null, 'MAX'] }
];
const ONLY_VP = process.env.E2E_VP || '';
const ONLY_CFG = process.env.E2E_CFG || '';
const VPS_ALL = [
  { name: 'ipad-p', width: 820, height: 1180 },
  { name: 'ipad-l', width: 1180, height: 820 },
  { name: 'phone-p', width: 390, height: 844 },
  { name: 'phone-l', width: 844, height: 390 },
  { name: 'pc', width: 1440, height: 900 }
];
const VPS = VPS_ALL.filter((v) => !ONLY_VP || ONLY_VP.split(',').indexOf(v.name) >= 0);

// 演出は残し、待ち時間だけ短くする
const FAST = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 500, PAIR_SHOW_MS: 400, BATTLE_START_MS: 1200, TURN_BANNER_MS: 300,
    BANNER_MS: 450, GUARD_BANNER_MS: 500, COMBO_BANNER_MS: 500, PENALTY_RESULT_MS: 450, DECLARE_MS: 600, ELIMINATED_MS: 500,
    WIN_BUTTON_DELAY_MS: 600, PERFECT_EXTRA_MS: 300, CLIMAX_MS: 600 });
  Object.assign(S4.CPU_TIMING, { FIRST_FLIP_MS: 120, SECOND_FLIP_MS: 120, PICK_HIGHLIGHT_MS: 100, TARGET_MS: 200, DECLARE_MS: 600, COMBO_MS: 120, PENALTY_MS: 120 });
  S4.CPU_SPEECH_RATE.thinking = 1; S4.CPU_SPEECH_RATE.attack = 1; S4.CPU_SPEECH_RATE.turnEnd = 1;
  Object.keys(S4.AUDIO_CONFIG.bgm).forEach(function (k) { S4.AUDIO_CONFIG.bgm[k].enabled = true; });
  S4.BGM.refreshTracks();
  while (!S4.App.prefs.bgmEnabled) document.getElementById('title-bgm').click(); // 起動時は効果音のみ → ミュート → BGMあり`;

/** ページ内に演出の監視を仕込む（初めて表示された瞬間の確認・記録） */
function installObserver() {
  const W = window;
  W.__fx = { seen: {}, climaxCount: 0, climaxOk: true, beams: [], bubbles: [], fxPointer: [], bgmAtClimax: null, errors: [] };
  const lastSeen = new Set();
  const SEL = { intro: '.vs-intro', start: '.fx-start', beam: '.fx-beam', hit: '.fx-hit', combo: '.fx-hit.tier-2, .fx-hit.tier-3, .fx-hit.tier-4', bubble: '.speech-bubble', climax: '.fx-climax', guard: '.fx-guard', block: '.fx-guard.block', penalty: '.fx-penalty', elim: '.fx-elim', win: '.win-overlay', pair: '.fx-link', particles: '.fx-particle' };
  function rect(el) { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }
  function overlap(a, b) { return Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)); }
  function onMutate() {
    Object.keys(SEL).forEach(function (k) {
      const el = document.querySelector(SEL[k]);
      if (el && !lastSeen.has(k)) {
        lastSeen.add(k);
        W.__fx.seen[k] = (W.__fx.seen[k] || 0) + 1;
        if (W.__snap) W.__snap(k);
        if (k === 'climax') {
          W.__fx.climaxCount++;
          const g = S4.App.game;
          // 表示された時点で終盤戦の条件を満たしている（決着後には出ない）
          if (!S4.Special.isClimax(g)) W.__fx.climaxOk = false;
          setTimeout(function () { W.__fx.bgmAtClimax = S4.BGM.getState().desired; }, 50);
        }
      } else if (!el) lastSeen.delete(k);
    });
    // 攻撃の光線：終点が狙われているカードの中心（回転表示でも）
    document.querySelectorAll('.fx-beam:not([data-checked])').forEach(function (b) {
      b.setAttribute('data-checked', '1');
      const layer = document.getElementById('battle-fx');
      const aim = document.querySelector('.hand-card.fx-aim');
      if (!aim || !layer) { W.__fx.beams.push({ ok: false, why: 'no aim' }); return; }
      const lr = layer.getBoundingClientRect();
      const ar = aim.getBoundingClientRect();
      const cx = ar.left - lr.left + ar.width / 2;
      const cy = ar.top - lr.top + ar.height / 2;
      const x2 = Number(b.dataset.x2);
      const y2 = Number(b.dataset.y2);
      const rot = aim.closest('.pa') ? aim.closest('.pa').dataset.rot || '' : '';
      W.__fx.beams.push({ ok: Math.abs(cx - x2) <= 3 && Math.abs(cy - y2) <= 3, d: Math.round(Math.hypot(cx - x2, cy - y2)), rot: rot });
      W.__fx.fxPointer.push(getComputedStyle(layer).pointerEvents);
    });
    // 吹き出し：画面内に収まり、カード・操作ボックスを隠さない
    document.querySelectorAll('.speech-bubble:not([data-checked])').forEach(function (bb) {
      bb.setAttribute('data-checked', '1');
      requestAnimationFrame(function () {
        if (!bb.isConnected) return;
        const r = rect(bb);
        const vw = innerWidth;
        const vh = innerHeight;
        const inView = r.l >= -1 && r.t >= -1 && r.r <= vw + 1 && r.b <= vh + 1;
        let cover = 0;
        document.querySelectorAll('.hand-card, .slot, .co-box').forEach(function (c) { cover = Math.max(cover, overlap(r, rect(c))); });
        W.__fx.bubbles.push({ inView: inView, cover: Math.round(cover), text: bb.textContent, r: r });
      });
    });
  }
  new MutationObserver(onMutate).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

async function waitInput(page, label) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (!b || !g) return true;
    if (g.phase === 'game_over') return true;
    if (document.querySelector('#modal:not([hidden]) .spectate-box')) return true;
    return b._inputOpen() && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 180000 });
}

async function setup(page, cfg) {
  await page.locator('.title-btn[data-menu="' + cfg.mode + '"]').click();
  await page.waitForSelector('#screen-setup.is-active');
  await page.locator(`.seg-count[data-count="${cfg.n}"]`).click();
  for (let i = 1; i < cfg.n; i++) {
    if (cfg.types) await page.locator(`.player-row[data-player="${i}"] .type-btn[data-type="${cfg.types[i - 1]}"]`).click();
    const lv = cfg.levels && cfg.levels[i - 1];
    if (lv) { await page.locator(`.player-row[data-player="${i}"] .cpu-pick`).click(); await page.locator(`.cpu-pick-item[data-level="${lv}"]`).click(); await page.locator('.cpu-pick-ok').click(); }
  }
}

async function chooseHands(page) {
  for (let k = 0; k < 5; k++) {
    await page.waitForSelector('#screen-hand.is-active, #screen-pass.is-active, #screen-battle.is-active');
    if (await page.locator('#screen-battle.is-active').count()) return;
    if (await page.locator('#screen-pass.is-active').count()) {
      await page.locator('#screen-pass .btn-gold').click();
      await page.waitForSelector('#screen-hand.is-active .hs-card');
    }
    await page.locator('#hand-inner .btn-ghost').first().click();
    await page.locator('.hs-confirm').click();
  }
  await page.waitForSelector('#screen-battle.is-active');
}

/** メニューの「サウンド・演出設定」：設定の変更・保存・反映を確認 */
async function checkSoundMenu(page, label, vp, shot) {
  const cur = await page.evaluate(() => S4.App.game.currentPlayerIndex);
  await page.locator(`.pa[data-player="${cur}"] .menu-btn`).click();
  await page.locator('#modal .menu-sound').click();
  await page.waitForSelector('#modal .sound-box');
  await page.waitForTimeout(250);
  const fit = await page.evaluate(() => {
    const b = document.querySelector('#modal .sound-box').getBoundingClientRect();
    const all = Array.from(document.querySelectorAll('#modal .sound-box .toggle, #modal .sound-box .vol-range, #modal .sound-box .seg-btn, #modal .menu-sound-back'));
    return { inView: b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1, controls: all.length };
  });
  check(fit.inView, label + 'sound menu fits viewport');
  check(fit.controls >= 7, label + 'sound menu controls ' + fit.controls);
  await shot('menu-sound');
  // 演出モード：シンプル
  await page.locator('#modal [data-setting="effectMode"] .seg-btn[data-value="simple"]').click();
  check(await page.evaluate(() => document.documentElement.classList.contains('fx-simple') && S4.FxPrefs.mode === 'simple'), label + 'simple mode applied');
  // セリフOFF
  await page.locator('#modal .toggle[data-setting="speech"]').click();
  check(await page.evaluate(() => S4.FxPrefs.speech === false), label + 'speech off applied');
  // BGM音量（すぐに反映）
  await page.locator('#modal input.vol-range[data-setting="bgmVolume"]').evaluate((el) => { el.value = '25'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  check(await page.evaluate(() => Math.abs(S4.BGM.getVolume() - 0.25) < 0.011), label + 'bgm volume applied');
  // 効果音OFF → ON
  await page.locator('#modal .toggle[data-setting="se"]').click();
  check(await page.evaluate(() => !S4.Audio.isEnabled()), label + 'se off applied');
  await page.locator('#modal .toggle[data-setting="se"]').click();
  // BGM OFF → 停止 → ON → 再開
  await page.locator('#modal .toggle[data-setting="bgm"]').click();
  check(await page.evaluate(() => S4.BGM.getState().current === null && !S4.BGM.isEnabled()), label + 'bgm off stops');
  await page.locator('#modal .toggle[data-setting="bgm"]').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('secret4.settings.v1')));
  check(saved.effectMode === 'simple' && saved.cpuSpeechEnabled === false && Math.abs(saved.bgmVolume - 0.25) < 0.011 && saved.bgmEnabled === true && saved.seEnabled === true && !('soundEnabled' in saved),
    label + 'sound prefs saved ' + JSON.stringify(saved));
  // 元に戻す
  await page.locator('#modal [data-setting="effectMode"] .seg-btn[data-value="standard"]').click();
  await page.locator('#modal .toggle[data-setting="speech"]').click();
  await page.locator('#modal .menu-sound-back').click();
  await page.locator('#modal .menu-item').first().click(); // ゲームに戻る
  check(await page.evaluate(() => S4.FxPrefs.mode === 'standard' && S4.FxPrefs.speech === true && !document.documentElement.classList.contains('fx-simple')), label + 'prefs restored');
}

(async () => {
  const srv = await startServer();
  const URL = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  const started = Date.now();
  let noAudioEnv = false;

  for (const vp of VPS) {
    for (const cfg of CONFIGS) {
      if (ONLY_CFG && ONLY_CFG.split(',').indexOf(cfg.key) < 0) continue;
      const label = `[${engineName} ${vp.name} ${cfg.key}] `;
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: false });
      const page = await ctx.newPage();
      // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
      await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
      // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
      await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      const taken = new Set();
      const shot = async (name) => {
        if (taken.has(name)) return;
        taken.add(name);
        try { await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-${name}.png`) }); } catch (e) { /* 閉じた後 */ }
      };
      const shotNames = new Set(['intro', 'start', 'bubble', 'combo', 'climax', 'pair', 'beam', 'block', 'penalty']);
      await page.exposeFunction('__snap', async (name) => {
        if (!shotNames.has(name) || taken.has(name)) return;
        await new Promise((r) => setTimeout(r, 220));
        await shot(name);
      });
      await page.goto(URL);
      await page.waitForSelector('#screen-title.is-active .title-btn');
      // Ver.2.0.2：起動時は毎回BGM OFF（前回ONで保存していても）・効果音はON。タイトル右上のスピーカーで切り替える
      check(await page.evaluate(() => !S4.BGM.isEnabled() && !S4.App.prefs.bgmEnabled && S4.Audio.isEnabled() &&
        document.getElementById('title-bgm').dataset.sound === 'se'), label + 'BGM off at launch, SE on');
      await page.evaluate(FAST);
      check(await page.evaluate(() => S4.BGM.isEnabled() && JSON.parse(localStorage.getItem('secret4.settings.v1')).bgmEnabled === true &&
        document.getElementById('title-bgm').dataset.sound === 'bgm'), label + 'speaker button turns BGM on');
      await page.evaluate(installObserver);
      if (cfg.key === 'solo2') {
        await page.waitForTimeout(900);
        await shot('title');
      }
      // タイトル：最初の操作の前は再生しない（自動再生の制限）。最初の操作の後に title
      await page.mouse.click(5, 5);
      // Web Audio が無い環境（Windows版 Playwright WebKit など）では、再生せずにゲームを続けることを確認する
      const hasAudio = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
      if (hasAudio) {
        await page.waitForFunction(() => S4.BGM.getState().current === 'title', null, { timeout: 8000 }).then(() => check(true, ''), () => check(false, label + 'title BGM after first gesture'));
      } else {
        noAudioEnv = true;
        check(await page.evaluate(() => S4.BGM.getState().desired === 'title' && S4.BGM.getState().current === null), label + 'no Web Audio: BGM state kept, nothing played');
      }
      await setup(page, cfg);
      check(await page.evaluate(() => S4.BGM.getState().desired === 'title'), label + 'setup screen keeps title BGM');
      // 設定画面：CPUのプロフィール
      if (cfg.mode === 'cpu') {
        await page.locator('.player-row.is-cpu .cpu-pick').first().click();
        const prof = await page.evaluate(() => ({ icons: document.querySelectorAll('.cpu-pick-item').length, detail: document.querySelectorAll('.cpu-pick-detail').length, text: document.querySelector('.cpu-pick-detail').textContent }));
        check(prof.icons === 6 && prof.detail === 1 && /Lv\./.test(prof.text), label + 'cpu profile shown');
        await page.locator('.cpu-pick-ok').click();
      }
      if (cfg.key === 'solo4' || cfg.key === 'h2c2') await page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-${cfg.key}-setup.png`), fullPage: true });
      const reqBefore = bgmRequests.length;
      await page.locator('#setup-start').click();
      await page.waitForSelector('#screen-hand.is-active, #screen-pass.is-active');
      await page.waitForFunction(() => S4.BGM.getState().desired === 'setup', null, { timeout: 5000 }).then(() => check(true, ''), () => check(false, label + 'hand/pass → setup BGM'));
      await chooseHands(page);
      check(await page.evaluate(() => S4.BGM.getState().desired === 'battle'), label + 'battle BGM');
      // 対戦開始の演出（人間1人：VS、それ以外：SECRET BATTLE → BATTLE START）
      const solo = await page.evaluate(() => S4.App.game.players.filter((p) => p.type === 'human').length === 1 && S4.App.game.players.some((p) => p.type === 'cpu'));
      await page.waitForFunction((s) => (s ? !!document.querySelector('.vs-intro') : !!document.querySelector('.fx-start')) || (window.__fx.seen[s ? 'intro' : 'start'] > 0), solo, { timeout: 5000 })
        .then(() => check(true, ''), () => check(false, label + 'battle intro shown'));
      if (solo) {
        const vsText = await page.evaluate(() => (document.querySelector('.vs-intro') || {}).textContent || '');
        check(/YOU/.test(vsText) && /VS/.test(vsText), label + 'VS intro text ' + vsText.slice(0, 40));
      }
      // 対戦画面：CPUのアイコン・名前（レベルのバッジは表示しない）
      const areas = await page.evaluate(() => Array.from(document.querySelectorAll('.pa.is-cpu')).map((a) => ({ av: !!a.querySelector('.pa-avatar'), name: (a.querySelector('.pa-name') || {}).textContent || '' })));
      check(areas.every((a) => a.av && a.name.length > 2 && !/Lv\./.test(a.name)), label + 'CPU avatar/name (no Lv) in battle ' + areas.map((a) => a.name).join('/'));

      let menuDone = false;
      let restarted = false;
      let resized = false;
      let skipped = false;
      let seAtSkip = null;
      for (let it = 0; it < 800; it++) {
        await waitInput(page, label).catch(async (e) => {
          const d = await page.evaluate(() => ({ ph: S4.App.game && S4.App.game.phase, banners: Array.from(document.querySelectorAll('.fx-banner')).map((x) => x.textContent) }));
          console.log(label + 'STUCK ' + JSON.stringify(d));
          throw e;
        });
        const st = await page.evaluate(() => ({ ph: S4.App.game && S4.App.game.phase, spec: !!document.querySelector('#modal:not([hidden]) .spectate-box'), cur: S4.App.game && S4.App.game.currentPlayerIndex, turn: S4.App.game && S4.App.game.turnCount }));
        if (st.spec) {
          // 人間が全員脱落：PCとiPad縦では結果までスキップ、それ以外は観戦
          if (vp.name === 'pc' || vp.name === 'ipad-p') {
            await page.evaluate(() => S4.Audio.clearHistory());
            await page.locator('[data-choice="skip"]').click();
            skipped = true;
            await page.waitForSelector('.win-overlay', { timeout: 30000 });
            seAtSkip = await page.evaluate(() => S4.Audio.history().map((x) => x.id));
            break;
          }
          await page.locator('[data-choice="watch"]').click();
          continue;
        }
        if (!st.ph || st.ph === 'game_over') break;
        if (!menuDone && st.turn >= 2 && (cfg.key === 'h2c2' || cfg.key === 'solo2' || vp.name === 'phone-l')) {
          menuDone = true;
          await checkSoundMenu(page, label, vp, shot);
          continue;
        }
        if (cfg.restart && !restarted && st.turn >= 3) {
          // やり直し：演出・吹き出し・終盤戦の表示が残らない
          restarted = true;
          await page.locator(`.pa[data-player="${st.cur}"] .menu-btn`).click();
          await page.locator('#modal .menu-item', { hasText: '最初からやり直す' }).click();
          await page.locator('#modal .btn-danger').click();
          await page.waitForSelector('#screen-hand.is-active, #screen-pass.is-active');
          const stale = await page.evaluate(() => ({ fx: document.getElementById('battle-fx') ? document.getElementById('battle-fx').children.length : 0, bubbles: document.querySelectorAll('.speech-bubble').length, banners: document.querySelectorAll('.fx-banner').length, climax: document.querySelectorAll('.is-climax').length, bgm: S4.BGM.getState().desired }));
          check(stale.fx === 0 && stale.bubbles === 0 && stale.banners === 0 && stale.climax === 0, label + 'restart leaves no fx ' + JSON.stringify(stale));
          check(stale.bgm === 'setup', label + 'restart → setup BGM');
          await chooseHands(page);
          await page.evaluate(() => { window.__fx.climaxCount = 0; });
          continue;
        }
        if (cfg.resize && !resized && st.turn >= 2) {
          resized = true;
          await page.setViewportSize({ width: vp.height, height: vp.width });
          await page.waitForTimeout(300);
          await page.evaluate(() => { window.__fx.beams = []; });
        }
        if (st.ph === 'memory_first' || st.ph === 'memory_second') {
          await page.locator('.slot.is-selectable').first().click();
        } else if (st.ph === 'attack_target' || st.ph === 'attack_number') {
          // テスト用に正解を読んで、ときどき当てる（連続攻撃・終盤戦・特別勝利を起こすため）。
          // solo4 は人間がわざと外して脱落し、観戦・スキップを確認する
          const pick = await page.evaluate((lose) => {
            const g = S4.App.game;
            const els = Array.from(document.querySelectorAll('.hand-card.is-targetable'));
            const el = els[0];
            const p = g.players[Number(el.dataset.player)];
            return { p: Number(el.dataset.player), c: Number(el.dataset.card), v: p.hand[Number(el.dataset.card)].value, right: !lose && ((g.turnCount * 7 + Number(el.dataset.card)) % 10) < 7 };
          }, !!cfg.lose);
          await page.locator(`.hand-card[data-player="${pick.p}"][data-card="${pick.c}"]`).click();
          const n = pick.right ? pick.v : (pick.v === 1 ? 2 : 1);
          await page.locator(`.attack-panel:not([hidden]) .num-btn[data-n="${n}"]`).click();
          await page.locator('.attack-panel:not([hidden]) .btn-attack').click();
        } else if (st.ph === 'combo_choice') {
          const txt = await page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('[data-action="continue"]')).find((e) => e.offsetParent !== null);
            const b = btn && (btn.closest('.co-box') || btn.closest('.pa-dock'));
            return b ? b.textContent : 'NONE';
          });
          // Ver.2.0.0：連続攻撃の質問は「次はどの秘密を見破る？」（§21）
          check(/COMBO！|HIT！/.test(txt) && /次はどの秘密を見破る？/.test(txt) && /次の攻撃をはずすと、自分のカードを1枚表にします。/.test(txt), label + 'combo choice text: ' + txt.slice(0, 80));
          await shot('combochoice');
          await page.locator('[data-action="continue"]:visible').first().click();
        } else if (st.ph === 'penalty_select') {
          await page.locator('.hand-card.is-penalty-selectable').first().click();
          await page.locator('[data-action="penalty"]:visible').first().click();
        } else {
          await page.waitForTimeout(80);
        }
      }

      {
        await page.waitForSelector('.win-overlay', { timeout: 20000 });
        await page.waitForTimeout(300);
        await shot('win');
        // 勝利演出：主表示は1種類（特別勝利の優先順位どおり）、人間1人でCPUが勝てば DEFEAT
        const w = await page.evaluate(() => {
          const g = S4.App.game;
          const solo = g.players.filter((p) => p.type === 'human').length === 1 && g.players.some((p) => p.type === 'cpu');
          const sp = S4.Special.evaluate(g.result, { solo: solo });
          const box = document.querySelector('.win-box');
          return {
            main: sp.main,
            // タッグ戦の通常勝利は「BLACK TEAM WIN！」「RED TEAM WIN！」（チーム名つき）
            expTitle: sp.main === 'teamWin' ? S4.getTeam(sp.winnerTeamId).label + ' WIN！' : S4.Special.WIN_INFO[sp.main].title,
            title: (document.querySelector('.win-title') || {}).textContent,
            badges: Array.from(document.querySelectorAll('.win-badge')).map((b) => b.textContent),
            expBadges: sp.badges.map((b) => S4.Special.badgeLabel(b)),
            boxMain: box && box.className,
            rot: getComputedStyle(document.querySelector('.win-overlay > *')).transform,
            bgm: S4.BGM.getState().desired
          };
        });
        check(w.title === w.expTitle, label + 'win title ' + w.title + ' expected ' + w.expTitle);
        check(w.badges.join() === w.expBadges.join(), label + 'win badges ' + w.badges.join('/'));
        if (S4_isDefeat(w.main)) {
          // 0°（回転なし）：変換行列の b・c が0で a が正（拡大縮小のアニメーション中でもよい）
          const m = /^matrix\(([^,]+), ([^,]+), ([^,]+),/.exec(w.rot);
          check(w.rot === 'none' || (m && Number(m[1]) > 0 && Math.abs(Number(m[2])) < 1e-3 && Math.abs(Number(m[3])) < 1e-3), label + 'DEFEAT shown at 0° ' + w.rot);
        }
        check(w.bgm === null, label + 'BGM fades out for win effect');
        await page.locator('.win-btn').click({ timeout: 20000 });
      }
      await page.waitForSelector('#screen-result.is-active', { timeout: 20000 });
      await page.waitForFunction(() => S4.BGM.getState().desired === 'result', null, { timeout: 5000 }).then(() => check(true, ''), () => check(false, label + 'result BGM'));
      await page.waitForTimeout(500);
      await shot('result');
      const r = await page.evaluate(() => {
        const g = S4.App.game;
        const solo = g.players.filter((p) => p.type === 'human').length === 1 && g.players.some((p) => p.type === 'cpu');
        const sp = S4.Special.evaluate(g.result, { solo: solo });
        const special = document.querySelector('.res-special');
        return { main: sp.main, special: special ? special.textContent : null, exp: S4.Special.WIN_INFO[sp.main].title, icons: document.querySelectorAll('#screen-result .cn-avatar, #screen-result .char-avatar').length, cpus: g.players.filter((p) => p.type === 'cpu').length };
      });
      if (r.main !== 'winner' && r.main !== 'perfect' && r.main !== 'teamWin') check(r.special === r.exp, label + 'result special ' + r.special);
      else check(r.special === null, label + 'no special label for ' + r.main);
      check(r.cpus === 0 || r.icons > 0 || (await page.locator('#screen-result').textContent()).match(/[🐣🐰🦊🐺🦉🐉]/u), label + 'character icons in result');
      if (skipped) {
        // 結果までスキップ：途中の効果音・演出は鳴らさない（終了の音だけ）
        check(seAtSkip.every((id) => ['win', 'lose', 'perfectWin', 'tap'].indexOf(id) >= 0), label + 'no SE replayed during skip ' + seAtSkip.join(','));
        check(await page.evaluate(() => !S4.Audio.isSuppressed()), label + 'SE suppression released after skip');
      }

      // 演出の確認結果
      const fx = await page.evaluate(() => window.__fx);
      check(fx.climaxOk, label + 'FINAL PHASE only when condition holds');
      check(fx.climaxCount <= 1, label + 'FINAL PHASE at most once per match ' + fx.climaxCount);
      if (fx.climaxCount === 1 && fx.bgmAtClimax !== null) check(fx.bgmAtClimax === 'climax', label + 'climax BGM ' + fx.bgmAtClimax);
      const badBeams = fx.beams.filter((b) => !b.ok);
      check(badBeams.length === 0, label + 'beam ends at target card centre ' + JSON.stringify(badBeams.slice(0, 3)));
      check(fx.fxPointer.every((p) => p === 'none'), label + 'fx layer pointer-events none');
      const badBubbles = fx.bubbles.filter((b) => !b.inView || b.cover > 4);
      check(badBubbles.length === 0, label + 'speech bubbles in view and not covering cards ' + JSON.stringify(badBubbles.slice(0, 2)));
      const hasCpu = cfg.mode === 'cpu' || (cfg.types || []).indexOf('cpu') >= 0;
      if (hasCpu) check(fx.bubbles.length > 0, label + 'CPU speech shown');
      else check(fx.bubbles.length === 0, label + 'no speech without CPU');
      // セリフはゲームの内部情報を含まない（決まった文言のみ）
      const lines = await page.evaluate(() => {
        const all = new Set();
        Object.keys(S4.CPU_DIALOGUE).forEach((c) => Object.keys(S4.CPU_DIALOGUE[c]).forEach((e) => S4.CPU_DIALOGUE[c][e].forEach((l) => all.add(l))));
        return Array.from(all);
      });
      check(fx.bubbles.every((b) => lines.some((l) => b.text.indexOf(l) >= 0)), label + 'speech lines are fixed texts');
      // BGMは同時に1曲（フェード中を除く）・読み込みは1曲につき1回
      const bs = await page.evaluate(() => S4.BGM.getState());
      check(bs.playing <= 2, label + 'at most one BGM (+fading) ' + bs.playing);
      check(Object.keys(bs.status).every((k) => bs.status[k] !== 'failed'), label + 'no BGM load failure ' + JSON.stringify(bs.status));
      check(bgmRequests.length - reqBefore <= 5, label + 'BGM files loaded at most once each');
      check(errors.length === 0, label + 'no console errors: ' + errors.join(' / '));
      console.log(label + 'effects: ' + Object.keys(fx.seen).join(',') + ' | beams ' + fx.beams.length + ' bubbles ' + fx.bubbles.length + (skipped ? ' | skipped' : ''));
      await ctx.close();
    }
  }

  // ファイルとして直接開いた場合（file://）：BGMは読み込まず（エラー表示なし）、ゲームはBGMなしで続けられる
  {
    const label = `[${engineName} file://] `;
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    const page = await ctx.newPage();
    // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
    await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
    // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
    await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/'));
    await page.waitForSelector('#screen-title.is-active .title-btn');
    for (let i = 0; i < 2; i++) await page.locator('#title-bgm').click(); // ミュート → BGMあり（最初の操作）
    await page.waitForTimeout(600);
    const ac = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
    const s = await page.evaluate(() => S4.BGM.getState());
    check(s.current === null && s.desired === 'title', label + 'no BGM played from file:// ' + JSON.stringify(s.status));
    if (ac) check(s.status.title === 'failed', label + 'title marked failed (not retried): ' + s.status.title);
    await page.locator('.title-btn[data-menu="settings"]').click();
    if (ac) check(/ファイルとして直接開いた場合はBGMを再生できません/.test(await page.locator('#screen-settings').textContent()), label + 'settings shows file:// BGM note');
    await page.locator('#settings-back').click();
    await page.locator('.title-btn[data-menu="cpu"]').click();
    await page.waitForSelector('#screen-setup.is-active');
    await page.locator('#setup-start').click();
    await page.waitForSelector('#screen-hand.is-active .hs-card');
    check(await page.evaluate(() => S4.BGM.getState().desired === 'setup' && S4.BGM.getState().current === null), label + 'game continues without BGM');
    check(errors.length === 0, label + 'no console errors: ' + errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  if (noAudioEnv) console.log(`[${engineName}] この環境には Web Audio API が無いため、BGMの実際の再生は確認していません（再生状態の管理・画面との対応のみ確認）。`);
  console.log(`\n[${engineName}] ${checks - failures}/${checks} checks passed (${Math.round((Date.now() - started) / 1000)}s)`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
