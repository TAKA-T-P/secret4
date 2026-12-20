/* SECRET 4 - データ引き継ぎ（Ver.2.3.0）のブラウザテスト（Playwright）
 *
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-transfer.js [webkit|chromium] [出力フォルダ] [画面サイズ名（省略時はすべて）]
 *
 * 独立したブラウザコンテキストを別の端末に見立てる。発行 → 入力 → 確認 → 置き換え → 直前の記録に戻す、
 * 途中で止まった引き継ぎの復旧、ほかのタブ、リセット、もう一方のブラウザとの間の引き継ぎを確認する。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require('./e2e-playwright');
const C = require('./transfer-common.js');
const { K, SAMPLES, raws, payload, codeOf, clone } = C;

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const ENGINES = { chromium, webkit };
const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180 },
  { name: 'ipad-landscape', width: 1180, height: 820 },
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'pc', width: 1440, height: 900 }
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg' };
const ROOT = path.resolve(__dirname, '..');
const server = http.createServer((q, s) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(s);
});
let URL = null;

let checks = 0;
let failures = 0;
function check(cond, msg) {
  checks++;
  if (!cond) { failures++; console.log('    FAIL: ' + msg); }
}
const eqJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const act = (page, a) => page.locator('[data-action="' + a + '"]');
const active = (page, id) => page.waitForSelector('#screen-' + id + '.is-active', { timeout: 20000 });
const view = (page, v) => page.waitForSelector('#transfer-inner[data-view="' + v + '"]', { timeout: 10000 });
const dump = (page) => page.evaluate(() => { const o = {}; Object.keys(localStorage).sort().forEach((k) => { o[k] = localStorage.getItem(k); }); return o; });
const only = (d, keys) => keys.map((k) => (d[k] == null ? null : d[k]));
const THREE = [K.records, K.mission, K.tutorial];
const item = (page, k) => page.locator('#transfer-inner .tr-summary [data-item="' + k + '"] dd').first().textContent();
const row = (page, k) => page.locator('.tr-row[data-item="' + k + '"] > *').allTextContents();
/** 要素が画面内に収まり、ほかの要素に隠れず、文字もはみ出していない */
async function reachable(page, sel) {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  return l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return false;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit)) && el.scrollWidth <= el.clientWidth + 1;
  });
}
const noOverflow = (page) => page.evaluate(() => {
  const s = document.querySelector('.screen.is-active');
  const bad = Array.from(s.querySelectorAll('.tr-row > *, .tr-summary > div, .btn')).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
  return s.scrollWidth > s.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1 ? ['overflow'] : bad;
});

const SETTINGS = { bgmVolume: 0.25, seVolume: 0.35, cpuSpeed: 'fast', effectMode: 'standard' };
const LEGACY = '{"schemaVersion":1,"stages":{"1":{"wins":9}}}';

/** 新しい端末を開く。data：保存領域の初期値 */
async function device(browser, vp, data, opts) {
  const o = Object.assign({ viewport: { width: vp.width, height: vp.height } }, opts || {});
  if (browser.browserType().name() === 'chromium') o.permissions = ['clipboard-read', 'clipboard-write'];
  const ctx = await browser.newContext(o);
  await ctx.addInitScript((d) => {
    if (localStorage.getItem('e2e-seeded')) return;
    localStorage.setItem('e2e-seeded', '1');
    Object.keys(d).forEach((k) => localStorage.setItem(k, typeof d[k] === 'string' ? d[k] : JSON.stringify(d[k])));
  }, Object.assign({ [K.settings]: SETTINGS, [K.legacy]: LEGACY, [K.tutorial]: { schemaVersion: 1, introSeen: true, completed: false } }, data || {}));
  const errors = [];
  const logs = [];
  const open = async () => {
    const page = await ctx.newPage();
    page.on('console', (m) => { logs.push(m.text()); if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL);
    return page;
  };
  const page = await open();
  await page.waitForFunction(() => document.querySelector('.title-btn') || !document.getElementById('modal').hidden);
  return { ctx, page, errors, logs, open };
}
async function openTransfer(page) {
  await page.locator('.title-btn[data-menu="settings"]').click();
  await active(page, 'settings');
  await act(page, 'transfer').click();
  await active(page, 'transfer');
}
async function issue(page) {
  await act(page, 'issue').click();
  await page.waitForSelector('#transfer-code');
  return page.locator('#transfer-code').inputValue();
}
async function enter(page, code) {
  await page.locator('#transfer-input').fill(code);
  await act(page, 'check').click();
}
const message = (page) => page.locator('#transfer-message').textContent();

async function run(browser, vp) {
  const L = engineName + ' ' + vp.name + ' ';
  const shot = async (page, name) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(outDir, engineName + '-' + vp.name + '-transfer-' + name + '.png') }); };
  const mid = settled(SAMPLES.中盤());
  const N = mid.records.achievements.unlockedIds.length;
  let code;

  /* ---- 1. 発行（端末A） ---- */
  const A = await device(browser, vp, raws(mid));
  {
    const page = A.page;
    check(await page.locator('.title-btn').count() === 6, L + 'タイトルのボタンは増えていない');
    await page.locator('.title-btn[data-menu="settings"]').click();
    await active(page, 'settings');
    const order = await page.evaluate(() => {
      const y = (a) => document.querySelector('[data-action="' + a + '"]').getBoundingClientRect();
      return [y('transfer').bottom, y('reset-records').top];
    });
    check(order[0] + 20 < order[1], L + 'リセットより上に離して置く ' + order);
    check(await reachable(page, '[data-action="transfer"]'), L + '設定画面の入口');
    await shot(page, '01-settings');
    await act(page, 'transfer').click();
    await active(page, 'transfer');
    check([await item(page, 'wins'), await item(page, 'achievements'), await item(page, 'stages')].join() === '40勝,' + N + '／81,9／18', L + '現在の記録');
    check((await item(page, 'tutorial')) === 'クリア済み' && /ベテラン探偵/.test(await item(page, 'rank')) && (await item(page, 'exCleared')) === 'まだ', L + 'ランク・EX・チュートリアル');
    check(eqJson(await noOverflow(page), []), L + '引き継ぎ画面がはみ出さない ' + await noOverflow(page));
    check(await act(page, 'undo').count() === 0, L + 'バックアップがなければ「戻す」を出さない');
    await shot(page, '02-main');
    const before = await dump(page);
    code = await issue(page);
    check(eqJson(await dump(page), before), L + '発行しても記録は変わらない');
    const method = code.slice(0, 7);
    check(method === (await page.evaluate(() => !!window.CompressionStream) ? 'S4-1.G.' : 'S4-1.N.'), L + '圧縮方式 ' + method);
    check(eqJson(C.S4.TransferCodec.decode(code).data, mid), L + 'コードの中身（Node.js で読み取り）');
    const info = await page.locator('.tr-issued').textContent();
    check(/引き継ぎコードができました/.test(info) && /40勝/.test(info) && info.indexOf(N + '／81') >= 0 && /／57/.test(info) && /この端末の記録は消えません/.test(info), L + '発行後の表示');
    const box = await page.locator('#transfer-code').evaluate((e) => ({ sw: e.scrollWidth <= e.clientWidth + 1, sh: e.scrollHeight > e.clientHeight, ro: e.readOnly, us: getComputedStyle(e).webkitUserSelect || getComputedStyle(e).userSelect }));
    check(box.sw && box.sh && box.ro && box.us === 'text', L + 'コード欄の中で折り返してスクロール・読み取り専用・選択可能 ' + JSON.stringify(box));
    check(eqJson(await noOverflow(page), []), L + '発行後もはみ出さない');
    await page.locator('#transfer-code').scrollIntoViewIfNeeded();
    await shot(page, '03-issued');
    await act(page, 'select-code').click();
    check(await page.locator('#transfer-code').evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length), L + '全選択');
    await act(page, 'copy').click();
    await page.waitForFunction(() => document.querySelector('.tr-copy-status').textContent);
    check(/コピーしました/.test(await page.locator('.tr-copy-status').textContent()), L + 'コピー成功の表示');
    if (engineName === 'chromium') check((await page.evaluate(() => navigator.clipboard.readText())) === code, L + 'クリップボードの内容');
    await page.locator('.tr-copy-status').scrollIntoViewIfNeeded();
    await shot(page, '04-copied');

    // 自動でコピーできないブラウザ：成功とは表示せず、手で選べる
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('x')), readText: () => Promise.reject(new Error('x')) } });
      document.execCommand = () => false;
    });
    await act(page, 'copy').click();
    await page.waitForFunction(() => /できませんでした/.test(document.querySelector('.tr-copy-status').textContent));
    check(await page.evaluate(() => { const e = document.activeElement; return e.id === 'transfer-code' && e.selectionEnd === e.value.length; }), L + 'コピーできないときは全選択する');
    await act(page, 'paste').click();
    await page.waitForFunction(() => document.querySelector('#transfer-message').textContent);
    check(/長押しして貼り付け/.test(await message(page)), L + '貼り付けできないときの案内');

    // 記録が増えたら、新しいコードに反映される
    await page.evaluate(() => {
      const z = (ks) => ks.reduce((a, k) => { a[k] = 0; return a; }, {});
      S4.RecordsStore.commitBattle({ won: true, format: 'duel', duelCpu: '2', hits: 4, maxCombo: 2, pairs: 1, guardBlocks: 0, knockouts: 1, specials: z(S4.Records.SPECIAL_KEYS), challenges: z(S4.Records.CHALLENGE_KEYS) }, S4.Achievements.context());
    });
    await act(page, 'issue').click();
    await page.waitForFunction((c) => document.querySelector('#transfer-code').value !== c, code);
    const code2 = await page.locator('#transfer-code').inputValue();
    check(C.S4.TransferCodec.decode(code2).data.records.records.wins === 41 && /41勝/.test(await page.locator('.tr-issued').textContent()), L + '最新の記録で作り直す');
  }

  /* ---- 2. 入力・確認・置き換え（端末B） ---- */
  const B = await device(browser, vp);
  {
    const page = B.page;
    await openTransfer(page);
    const start = await dump(page);
    const bad = [['', /入力してね/], ['こんにちは', /シークレット4の引き継ぎコードではありません/], [code.slice(0, 200) + code.slice(201), /もう一度コピーしてね/], ['S4-2.G.AAAA.00000000', /新しいバージョン/],
      ['S4-0.G.AAAA.00000000', /対応していません/], [codeOf(payload(mid, (p) => { p.data.records.records.wins = -1; })), /正しくない記録/], ['<img src=x onerror="window.__x=1">', /ではありません/]];
    for (const b of bad) {
      await enter(page, b[0]);
      check(b[1].test(await message(page)), L + 'エラーの案内 ' + b[0].slice(0, 20) + ' → ' + await message(page));
    }
    check(await page.evaluate(() => window.__x === undefined) && eqJson(await dump(page), start), L + '不正なコードで記録が変わらない');
    await page.locator('#transfer-input').fill(code.slice(0, 200) + code.slice(201));
    await act(page, 'check').click();
    await page.locator('#transfer-message').scrollIntoViewIfNeeded();
    check(await reachable(page, '#transfer-message .tr-note'), L + 'エラーの案内が見える');
    await shot(page, '05-error');
    await act(page, 'clear').click();
    check(await page.locator('#transfer-input').inputValue() === '' && await message(page) === '', L + '入力欄をクリア');

    if (engineName === 'chromium') {
      await page.evaluate((c) => navigator.clipboard.writeText(c), code);
      await act(page, 'paste').click();
      await page.waitForFunction((c) => document.querySelector('#transfer-input').value === c, code);
      check(true, L + 'クリップボードから貼り付け');
    }
    // メモアプリなどで改行が入ったコード。画面を回転しても入力は残る
    const messy = '  ' + code.replace(/(.{50})/g, '$1\n') + '\n';
    await page.locator('#transfer-input').fill(messy);
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(200);
    check(await page.locator('#transfer-input').inputValue() === messy && eqJson(await noOverflow(page), []), L + '回転しても入力が残る');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    check(await reachable(page, '[data-action="check"]'), L + '貼り付け後も確認ボタンが押せる');
    await page.locator('#transfer-input').scrollIntoViewIfNeeded();
    await shot(page, '06-input');
    await act(page, 'check').click();
    await view(page, 'confirm');
    check(eqJson(await row(page, 'wins'), ['合計の勝利数', '0勝', '40勝']) && eqJson((await row(page, 'achievements')).slice(1), ['0／81', N + '／81']), L + '比較 ' + await row(page, 'wins'));
    const t = await page.locator('#transfer-inner').textContent();
    check(/置き換わります/.test(t) && /合わさるわけではありません/.test(t) && /バックアップとして保存/.test(t) && /コードを作った日時：20\d\d\//.test(t), L + '上書きの説明');
    check(await page.locator('.tr-warning').count() === 0, L + '失われる記録がなければ警告なし');
    check(eqJson(await noOverflow(page), []), L + '確認画面がはみ出さない ' + await noOverflow(page));
    const fixed = await page.evaluate(() => { document.getElementById('screen-transfer').scrollTop = 0; const r = document.querySelector('.tr-foot').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top > 0; });
    check(fixed, L + '実行・キャンセルが最初から見える');
    await shot(page, '07-confirm');
    await act(page, 'cancel').click();
    await view(page, 'main');
    check(eqJson(await dump(page), start), L + 'キャンセルで記録が変わらない');
    check(await page.locator('#transfer-input').inputValue() === messy, L + 'キャンセル後も入力が残る');

    await act(page, 'check').click();
    await view(page, 'confirm');
    await act(page, 'apply').dblclick();
    await view(page, 'done');
    const now = await dump(page);
    check(eqJson(only(now, [K.records, K.mission, K.tutorial]).map(JSON.parse), [mid.records, mid.mission, mid.tutorial]), L + '3つの記録がそのまま復元された');
    check(eqJson(only(now, [K.settings, K.legacy]), only(start, [K.settings, K.legacy])), L + '設定・旧ルールの記録は変わらない');
    check(K.backup in now && !(K.pending in now), L + 'バックアップあり・処理中データなし');
    const d = await page.locator('#transfer-inner').textContent();
    check(/DATA TRANSFER COMPLETE！/.test(d) && /これまでの冒険の記録を引き継いだよ！/.test(d) && (await item(page, 'wins')) === '40勝', L + '完了画面');
    for (const a of ['to-detective', 'to-mission', 'to-title']) check(await reachable(page, '[data-action="' + a + '"]'), L + '完了画面のボタン ' + a);
    await page.evaluate(() => { document.getElementById('screen-transfer').scrollTop = 0; });
    await shot(page, '08-done');
    await act(page, 'to-detective').click();
    await active(page, 'detective');
    check(await page.locator('.df-cell.is-got').count() === N && await page.locator('.df-new').count() === 2, L + '探偵ファイル：獲得数・NEW は引き継いだ2つだけ');
    await page.waitForTimeout(900);
    check(!await page.evaluate(() => S4.AchievementEffects.isOpen()), L + '引き継いだ実績の獲得演出は出さない');
    await page.locator('#detective-inner .back-btn').click();
    await page.locator('.title-btn[data-menu="mission"]').click();
    await page.waitForFunction(() => !document.getElementById('modal').hidden || document.querySelector('#screen-mission.is-active'));
    if (await page.locator('[data-action="legacy-ok"]').count()) await page.locator('[data-action="legacy-ok"]').click();
    await active(page, 'mission');
    check(await page.evaluate(() => S4.MissionStore.progress().clearedCount) === 9 && await page.locator('.ms-stage[data-stage="10"]').isEnabled(), L + '名探偵への道：続きから挑戦できる');
    // 復元した後の対戦：記録が正しく増える
    await page.evaluate(() => {
      S4.App.goTitle();
      Object.assign(S4.App.modeSettings.cpu, { playerCount: 2, difficulty: 'beginner', levels: [null, '1', '1', '1'], firstPlayer: 0 });
    });
    await page.locator('.title-btn[data-menu="cpu"]').click();
    await active(page, 'setup');
    await page.locator('#setup-start').click();
    await active(page, 'hand');
    await page.evaluate(() => S4.App.goTransfer());
    check(await page.evaluate(() => document.querySelector('#screen-hand.is-active') !== null), L + '作戦タイム中は引き継ぎを開けない');
    await page.locator('#hand-inner .btn-ghost').first().click();
    await page.locator('.hs-confirm').click();
    await active(page, 'battle');
    await page.evaluate(() => S4.App.goTransfer());
    check(await page.evaluate(() => document.querySelector('#screen-battle.is-active') !== null), L + '対戦中は引き継ぎを開けない');
    await page.evaluate(() => {
      const g = S4.App.game; // 場札をめくった後の状態にして、正解を4回当てる（画面の操作は既存のテストで確認済み）
      S4.App.battle.pause();
      g.beginTurn();
      g.phase = S4.GAME_PHASE.ATTACK_TARGET;
      for (let i = 0; i < 4; i++) {
        g.selectTarget(1, i);
        g.selectNumber(g.players[1].hand[i].value);
        g.confirmAttack();
        if (i < 3) { g.proceedAfterAttack(); g.continueAttack(); }
      }
      S4.App.onGameOver(g);
      S4.App.goTitle();
    });
    const after = JSON.parse((await dump(page))[K.records]).records;
    check(after.wins === mid.records.records.wins + 1 && after.totalHits === mid.records.records.totalHits + 4, L + '復元後の対戦で記録が増える ' + after.wins);
    await page.reload();
    await active(page, 'title');
    check(JSON.parse((await dump(page))[K.records]).records.wins === 41, L + '再読み込み後も残る');
    check(!B.logs.some((x) => x.indexOf(code.slice(10, 60)) >= 0 || /unlockedIds/.test(x)), L + 'コンソールにコード・記録を出さない');
  }
  check((await dump(A.page))[K.mission] === JSON.stringify(mid.mission), L + '発行元の端末の記録は残っている');
  check(!A.errors.length && !B.errors.length, L + 'エラーなし（1・2） ' + A.errors + B.errors);
  await A.ctx.close();
  await B.ctx.close();

  /* ---- 3. 失われる記録がある場合・直前の記録に戻す・リセット ---- */
  {
    const full = SAMPLES.完全攻略();
    const D = await device(browser, vp, raws(full));
    const page = D.page;
    await openTransfer(page);
    const start = await dump(page);
    await enter(page, code);
    await view(page, 'confirm');
    const w = await page.locator('.tr-warning').textContent();
    check(/引き継ぐと、今の記録の一部が消えます/.test(w) && /400勝 → 40勝/.test(w) && w.indexOf('実績のうち' + (81 - N) + '種類') >= 0 && /★のうち/.test(w), L + '古い記録の警告 ' + w.slice(0, 80));
    check(await act(page, 'apply').textContent() === 'それでも引き継ぐ', L + '実行ボタンの文言');
    await shot(page, '09-warning-top');
    await page.locator('.tr-warning').scrollIntoViewIfNeeded();
    await shot(page, '10-warning');
    await act(page, 'issue-current').click();
    await page.waitForSelector('.tr-warning #transfer-code');
    check(eqJson(C.S4.TransferCodec.decode(await page.locator('#transfer-code').inputValue()).data, full) && eqJson(await noOverflow(page), []), L + '確認画面から今の記録のコードを発行');
    await act(page, 'apply').click();
    check(/本当に引き継ぎますか/.test(await page.locator('#modal').textContent()) && await reachable(page, '#modal .btn-danger'), L + '最終確認');
    await page.locator('#modal .btn-ghost').click();
    check(eqJson(await dump(page), start), L + '最終確認でやめると変わらない');
    await act(page, 'apply').click();
    await page.locator('#modal .btn-danger').click();
    await view(page, 'done');
    check(JSON.parse((await dump(page))[K.records]).records.wins === 40, L + '古い記録に置き換えた');
    await act(page, 'to-title').click();
    await active(page, 'title');
    await openTransfer(page);
    check(/バックアップの日時：20\d\d\//.test(await page.locator('.tr-undo').textContent()), L + '「直前の記録に戻す」を表示');
    await act(page, 'undo').click();
    await view(page, 'confirm');
    check(eqJson((await row(page, 'wins')).slice(1), ['40勝', '400勝']) && /引き継ぎ後に増えた記録も/.test(await page.locator('#transfer-inner').textContent()), L + '戻す前の比較');
    await shot(page, '11-undo');
    await act(page, 'apply').click();
    if (await page.locator('#modal .btn-danger').count()) await page.locator('#modal .btn-danger').click();
    await view(page, 'done');
    const back = await dump(page);
    check(eqJson(only(back, THREE), only(start, THREE)) && !(K.backup in back) && !(K.pending in back), L + '引き継ぐ前の記録に戻った');
    await act(page, 'to-title').click();
    await openTransfer(page);
    check(await act(page, 'undo').count() === 0, L + 'バックアップは使い終わり');
    await page.waitForTimeout(800);
    check(!await page.evaluate(() => S4.AchievementEffects.isOpen()), L + '視聴済みの完全制覇の演出を再生しない');

    // リセットするとバックアップも無効になる
    await enter(page, code);
    await view(page, 'confirm');
    await act(page, 'apply').click();
    await page.locator('#modal .btn-danger').click();
    await view(page, 'done');
    await act(page, 'to-title').click();
    await page.locator('.title-btn[data-menu="settings"]').click();
    await act(page, 'reset-records').click();
    check(/直前の記録に戻す/.test(await page.locator('#modal').textContent()) && await reachable(page, '#modal .btn-danger'), L + 'リセットの確認文');
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction(() => /本当にリセット/.test(document.getElementById('modal').textContent));
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction((k) => localStorage.getItem(k) === null, K.backup);
    check(JSON.parse((await dump(page))[K.mission]).stages['1'].missions.win, L + 'プレイ記録のリセットで攻略記録は変わらない');
    await page.evaluate((k) => { localStorage.setItem(k, 'x'); S4.App.onTitleMenu('mission'); }, K.backup);
    await page.waitForFunction(() => !document.getElementById('modal').hidden || document.querySelector('#screen-mission.is-active'));
    if (await page.locator('[data-action="legacy-ok"]').count()) await page.locator('[data-action="legacy-ok"]').click();
    await active(page, 'mission');
    await act(page, 'reset').click();
    check(await reachable(page, '#modal .btn-danger'), L + '攻略記録のリセットの確認');
    await page.locator('#modal .btn-danger').click();
    await page.waitForFunction((k) => localStorage.getItem(k) === null, K.backup);
    check(!D.errors.length, L + 'エラーなし（3） ' + D.errors);
    await D.ctx.close();
  }

  /* ---- 4. 全81実績・全57★のコード ---- */
  {
    const full = SAMPLES.完全攻略();
    const E = await device(browser, vp);
    await openTransfer(E.page);
    await enter(E.page, codeOf(payload(full))); // 圧縮なしの形式
    await view(E.page, 'confirm');
    await act(E.page, 'apply').click();
    await view(E.page, 'done');
    check((await item(E.page, 'achievements')) === '81／81' && (await item(E.page, 'stars')) === '54／54' && (await item(E.page, 'exStars')) === '3／3' && /レジェンドマスター/.test(await item(E.page, 'rank')) && eqJson(await noOverflow(E.page), []), L + '全実績・全★');
    await act(E.page, 'to-title').click();
    await E.page.waitForTimeout(1300);
    check(!await E.page.evaluate(() => S4.AchievementEffects.isOpen()), L + '81種類の演出・完全制覇の演出を出さない');
    check(await E.page.evaluate(() => !S4.MissionStore.needsEnding()), L + 'エンディングは視聴済みのまま');
    // 完全制覇の演出をまだ見ていない記録：安全な画面で1回だけ
    full.records.achievements.completeSeen = false;
    await openTransfer(E.page);
    await enter(E.page, codeOf(payload(full)));
    await act(E.page, 'apply').click();
    await view(E.page, 'done');
    await E.page.waitForTimeout(900);
    check(!await E.page.evaluate(() => S4.AchievementEffects.isOpen()), L + '完了画面の上には出さない');
    await act(E.page, 'to-title').click();
    await E.page.waitForSelector('.ach-box.is-complete');
    check(!E.errors.length, L + 'エラーなし（4） ' + E.errors);
    await E.ctx.close();
  }

  /* ---- 5. 保存の失敗・途中で止まった引き継ぎ ---- */
  {
    const small = C.sample({ wins: 3, stages: [1], ids: ['A01', 'A02', 'B01'] });
    const F = await device(browser, vp, raws(small));
    const page = F.page;
    await openTransfer(page);
    const start = await dump(page);
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      window.__fail = null;
      Storage.prototype.setItem = function (a, b) { if (window.__fail && window.__fail(a)) throw new Error('QuotaExceededError'); return set.call(this, a, b); };
    });
    const attempt = async (f) => {
      await page.evaluate((s) => { window.__n = 0; window.__fail = new Function('k', s); }, f);
      await enter(page, code);
      await view(page, 'confirm');
      await act(page, 'apply').click();
      if (await page.locator('#modal .btn-danger').count()) await page.locator('#modal .btn-danger').click();
    };
    await attempt('return k === "' + K.backup + '"');
    await view(page, 'main');
    check(/バックアップできませんでした/.test(await message(page)) && eqJson(await dump(page), start), L + 'バックアップ失敗');
    await attempt('return k === "' + K.mission + '" && !window.__n++');
    await view(page, 'main');
    check(/元の記録に戻しました/.test(await message(page)) && eqJson(await dump(page), start), L + '書き込み失敗 → 元に戻した');
    await shot(page, '12-write-failed');
    // 元に戻すことにも失敗 → 先へ進めない案内 → 書けるようになったら戻せる
    await attempt('if (k === "' + K.mission + '") window.__n = 1; return window.__n === 1');
    await page.waitForSelector('.tr-recover');
    check(!/元の記録に戻しました/.test(await page.locator('#modal').textContent()) && await reachable(page, '[data-action="recover"]'), L + '復旧できないときの案内');
    await shot(page, '13-recover');
    await act(page, 'recover').click();
    await page.waitForTimeout(200);
    check(await page.locator('.tr-recover').count() === 1 && K.pending in await dump(page), L + 'まだ戻せなければ案内を続ける');
    // そのままページを開き直す：起動時に復旧する
    await page.reload();
    await active(page, 'title');
    await page.waitForSelector('.ms-toast.is-show');
    check(/引き継ぐ前の記録に戻しました/.test(await page.locator('.ms-toast').textContent()) && eqJson(await dump(page), start), L + '起動時の復旧');
    // 完了した後に片付けだけ残っていた場合：新しい記録を残す
    await page.evaluate((a) => localStorage.setItem(a[0], a[1]), [K.pending, '{"schemaVersion":1,"phase":"done","kind":"import","createdAt":"2026-12-15T00:00:00.000Z"}']);
    await page.reload();
    await active(page, 'title');
    await page.waitForSelector('.ms-toast.is-show');
    check(eqJson(await dump(page), start), L + '完了済みの引き継ぎを元に戻さない');
    check(!F.errors.length, L + 'エラーなし（5） ' + F.errors);

    /* ---- 6. ほかのタブ ---- */
    const tab = await F.open();
    await active(tab, 'title');
    await tab.evaluate(() => S4.MissionStore.ensure());
    const locks = await page.evaluate(() => !!(navigator.locks && navigator.locks.query));
    await openTransfer(page);
    await enter(page, code);
    await view(page, 'confirm');
    await act(page, 'apply').click();
    if (await page.locator('#modal .btn-danger').count()) await page.locator('#modal .btn-danger').click();
    if (locks) {
      await view(page, 'main');
      check(/ほかのタブを閉じて/.test(await message(page)) && eqJson(await dump(page), start), L + 'ほかのタブが開いていれば中止');
      await page.evaluate((a) => { a.forEach((x) => localStorage.setItem(x[0], x[1])); }, Object.entries(raws(mid))); // 検出できないブラウザで置き換わった場合の代わり
    } else {
      await view(page, 'done');
      console.log('    （このブラウザには Web Locks がないため、ほかのタブの検出は確認していない）');
    }
    await tab.waitForFunction(() => S4.MissionStore.progress().clearedCount === 9 && S4.RecordsStore.state.records.wins === 40);
    await tab.evaluate(() => S4.MissionStore.markStoryRead('prologue'));
    check(JSON.parse((await dump(page))[K.mission]).stages['9'].missions.win, L + 'ほかのタブが古い記録で上書きしない');
    await tab.close();
    if (locks) {
      await page.waitForFunction(() => navigator.locks.query().then((q) => q.held.filter((x) => x.name === 'secret4-open').length === 1));
      await act(page, 'check').click();
      await view(page, 'confirm');
      await act(page, 'apply').click();
      if (await page.locator('#modal .btn-danger').count()) await page.locator('#modal .btn-danger').click();
      await view(page, 'done');
      check(true, L + 'タブを閉じれば引き継げる');
    }
    await F.ctx.close();
  }
}

/** アプリを起動した後の記録にする（条件を満たす実績が、起動時の判定ですべて付いている状態） */
function settled(d) {
  const a = d.records.achievements;
  const pr = C.S4.Mission.progress(d.mission);
  const ctx = { tutorial: d.tutorial.completed, chapterClears: pr.chapters.map((c) => c.cleared), normalStars: pr.starTotal, exClear: pr.exCleared, exStars: pr.exStars };
  a.unlockedIds = a.unlockedIds.concat(C.S4.Achievements.newlyMet(d.records.records, ctx, a.unlockedIds));
  return d;
}

/** もう一方のブラウザとの間の引き継ぎ（発行する側・受け取る側の両方） */
async function cross(from, to) {
  const vp = VIEWPORTS[2];
  const L = from.browserType().name() + ' → ' + to.browserType().name() + ' ';
  for (const name of Object.keys(SAMPLES)) {
    const src = clone(SAMPLES[name]());
    const A = await device(from, vp, raws(src));
    // 起動時の処理（攻略記録から分かる実績の付与）の後の記録で比べる
    const data = await A.page.evaluate(() => S4.Transfer.current().data);
    await openTransfer(A.page);
    const code = await issue(A.page);
    const B = await device(to, vp);
    await openTransfer(B.page);
    await enter(B.page, code);
    await view(B.page, 'confirm');
    await act(B.page, 'apply').click();
    await view(B.page, 'done');
    const got = await B.page.evaluate(() => S4.Transfer.current().data);
    check(C.S4.TransferValidator.same(data, got), L + name + ' が一致');
    check(!A.errors.length && !B.errors.length, L + name + ' エラーなし ' + A.errors + B.errors);
    await A.ctx.close();
    await B.ctx.close();
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await ENGINES[engineName].launch();
  for (const vp of VIEWPORTS) {
    if (process.argv[4] && process.argv[4] !== vp.name) continue;
    const t = Date.now();
    const f = failures;
    try { await run(browser, vp); } catch (e) { failures++; console.log('    FAIL: ' + vp.name + ' ' + e.stack.split('\n').slice(0, 12).join('\n      ')); }
    console.log((failures === f ? 'ok   ' : 'NG   ') + engineName + ' ' + vp.name + ' (' + Math.round((Date.now() - t) / 1000) + 's)');
  }
  const otherName = engineName === 'chromium' ? 'webkit' : 'chromium';
  const other = await ENGINES[otherName].launch();
  const f = failures;
  try { await cross(browser, other); } catch (e) { failures++; console.log('    FAIL: ブラウザ間 ' + e.message.split('\n').slice(0, 3).join(' / ')); }
  console.log((failures === f ? 'ok   ' : 'NG   ') + engineName + ' → ' + otherName);
  await other.close();
  await browser.close();
  server.close();
  console.log(`\n${engineName}: ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
