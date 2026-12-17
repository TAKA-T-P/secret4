/* SECRET 4 - 実績の完全制覇のエンディング演出（Ver.2.3.0）のブラウザテスト（Playwright）
 *
 *   node tests/e2e-ending2.js [webkit|chromium] [出力フォルダ] [画面サイズ名（省略時はすべて）]
 *
 * 約100秒の演出を最後まで見るため、画面サイズごとのページを同時に動かす。曲も確認するので、簡単なWebサーバーを起動して開く。
 *   - 最後の1種類の獲得 → 完全制覇の画面 → エンディング → 元の画面（リザルト）／探偵ファイルに王冠
 *   - 演出：全種類（81）の名前・条件が画面を通り、読める時間がある・下から上だけ・最後に製作者名が中央で止まる・約100秒
 *   - 曲：ending2・演出の経過時間と合う・止まった後も鳴り続ける
 *   - スキップ・見返し・以前に完全制覇した記録（探偵ファイルで一度だけ）・記録のリセットで王冠が消える
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require('./e2e-playwright');
const { S4 } = require('./records-common.js');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const ROOT = path.resolve(__dirname, '..');
const KEY = 'secret4.records.v1';
const CREDIT = '製作　T.TAKEMOTO / KEC Glows';
const IDS = S4.ACHIEVEMENTS.map((d) => d.id);
const VIEWPORTS = [
  { name: 'ipad-portrait', width: 820, height: 1180 },
  { name: 'ipad-landscape', width: 1180, height: 820 },
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-portrait-short', width: 375, height: 518 },
  { name: 'phone-narrow', width: 320, height: 500 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'pc', width: 1440, height: 900 }
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.png': 'image/png' };

let checks = 0;
let failures = 0;
function check(cond, msg) {
  checks++;
  if (!cond) { failures++; console.log('    FAIL: ' + msg); }
}
const active = (page, id) => page.waitForSelector('#screen-' + id + '.is-active', { timeout: 15000 });

function records(unlocked, extra) {
  const s = S4.RecordsStorage.emptyState();
  s.achievements.unlockedIds = unlocked;
  Object.assign(s.achievements, extra || {});
  return s;
}
async function open(page, url, data) {
  await page.goto(url);
  await page.evaluate((a) => {
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false }));
    localStorage.setItem(a.k, JSON.stringify(a.d));
  }, { k: KEY, d: data });
  await page.reload();
}
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).achievements, KEY);

async function run(browser, vp, url) {
  const L = vp.name + ': ';
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-ending2-${n}.png`) });

  /* ---- 80種類：王冠なし → リザルトで81種類目 → 完全制覇の画面 → エンディング ---- */
  await open(page, url, records(IDS.filter((x) => x !== 'A01')));
  for (let i = 0; i < 2; i++) await page.locator('#title-bgm').click(); // ミュート → BGMあり
  const audio = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
  if (!audio) console.log('    （' + vp.name + '：Web Audio がないため曲の確認は省略）');
  if (audio) await page.evaluate(() => {
    const c = S4.Audio.getContext();
    const orig = c.createBufferSource.bind(c);
    c.createBufferSource = () => { const s = orig(); const st = s.start.bind(s); s.start = (w, o) => { if (s.buffer && S4.EndingUI.isActive() && s.buffer.duration > 100) window.__cue = { off: o || 0, at: S4.EndingUI.elapsedSec(), loop: s.loop, dur: s.buffer.duration }; st(w, o); }; return s; };
  });
  await page.locator('.title-btn[data-menu="detective"]').click();
  await active(page, 'detective');
  check(await page.locator('.ms-crown').count() === 0, L + '1つ足りないときは王冠なし');
  await page.evaluate(() => {
    document.getElementById('result-inner').innerHTML = '<p id="mark">result</p>';
    S4.App.show('result');
    const r = S4.RecordsStore.commitBattle(Object.assign(S4.Records.empty(), { won: true, format: 'duel', duelCpu: '1', hits: 4, maxCombo: 1, pairs: 0, guardBlocks: 0, knockouts: 1 }), S4.Achievements.context());
    S4.App.afterRecord(Object.assign({ won: true }, r), 'battle');
  });
  await page.locator('[data-action="ach-ok"]').click();
  await page.locator('[data-action="ach-ending"]').click();
  await active(page, 'ending');
  check(!(await saved(page)).endingSeen, L + '閉じるまでは見た印を付けない');
  await page.waitForFunction(() => S4.EndingUI.elapsedSec() > 0);
  const t0 = Date.now() - (await page.evaluate(() => S4.EndingUI.elapsedSec())) * 1000;

  /* ---- 最後まで見る ---- */
  const first = {};
  const last = {};
  let lastY = Infinity;
  let up = true;
  let empty = 0;
  const shots = [1, 6, 30, 60, 88];
  let resized = false;
  for (;;) {
    const s = await page.evaluate(() => {
      const H = innerHeight;
      const W = innerWidth;
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= H && r.left >= 0 && r.right <= W && e.scrollWidth <= e.clientWidth + 1; };
      return {
        ended: document.getElementById('screen-ending').classList.contains('is-ended'),
        t: S4.EndingUI.elapsedSec(),
        y: document.querySelector('.en-track').getBoundingClientRect().top,
        full: Array.from(document.querySelectorAll('.en-ach')).filter(vis).map((e) => e.dataset.ach),
        any: Array.from(document.querySelectorAll('.en-sec, .en-credit')).some((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < H; })
      };
    });
    if (s.ended) break;
    s.full.forEach((x) => { if (first[x] == null) first[x] = s.t; last[x] = s.t; });
    if (s.y > lastY + 1) up = false;
    lastY = s.y;
    if (!s.any) empty++;
    if (shots.length && s.t >= shots[0]) await shot(shots.shift() + 's');
    if (!resized && s.t > 92) {
      // 画面の向きを変えても、経過時間はそのまま続く
      resized = true;
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(150);
      const t1 = await page.evaluate(() => S4.EndingUI.elapsedSec());
      check(t1 > s.t && t1 < s.t + 4, L + '向きを変えても続く ' + s.t + ' -> ' + t1);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      lastY = Infinity;
      if (audio) check(await page.evaluate(() => S4.BGM.getState().current) === 'ending2', L + '曲は ending2');
    }
    await page.waitForTimeout(250);
  }
  const total = (Date.now() - t0) / 1000;
  check(total > 99 && total < 103, L + '約100秒 ' + total.toFixed(1));
  check(up, L + '下から上だけに流れる');
  check(empty === 0, L + '何も見えない時間がない ' + empty);
  const missing = IDS.filter((x) => first[x] == null);
  check(!missing.length, L + '全81種類が画面を通る ' + missing);
  const shortest = Math.min(...IDS.map((x) => last[x] - first[x]));
  check(shortest > 1.8, L + '読める時間がある（最短 ' + shortest.toFixed(1) + '秒）');
  console.log('    ' + L + '1つの実績が全部見えている時間 最短 ' + shortest.toFixed(1) + '秒');
  const texts = await page.evaluate(() => Array.from(document.querySelectorAll('.en-ach')).every((e) => { const d = S4.Achievements.get(e.dataset.ach); return e.textContent.includes(d.name) && e.textContent.includes(d.description); }));
  check(texts && await page.locator('.en-ach').count() === 81, L + '名前と条件');
  const end = await page.evaluate(() => {
    const c = document.querySelector('.en-credit');
    const r = c.getBoundingClientRect();
    return { text: c.textContent, dy: Math.abs((r.top + r.bottom) / 2 - innerHeight / 2), fit: r.left >= 0 && r.right <= innerWidth, vis: Array.from(document.querySelectorAll('.en-sec')).filter((e) => e.getBoundingClientRect().bottom > 0).length };
  });
  check(end.text === CREDIT && end.dy < 3 && end.fit && end.vis === 0, L + '製作者名だけが中央 ' + JSON.stringify(end));
  if (audio) {
    const cue = await page.evaluate(() => window.__cue);
    check(cue && cue.loop === false && Math.abs(cue.off - cue.at) < 0.3 && cue.dur > 110, L + '曲の位置 ' + JSON.stringify(cue));
    await page.waitForTimeout(1500);
    check(await page.evaluate(() => S4.BGM.getState().current) === 'ending2', L + '止まった後も曲が続く');
  }
  await shot('end');
  await page.locator('.en-close').click();
  await active(page, 'result');
  check(await page.locator('#mark').count() === 1, L + '元のリザルトに戻る');
  check((await saved(page)).endingSeen === true, L + '見た印を保存');

  /* ---- 王冠 → 見返す → スキップ ---- */
  await page.reload();
  await page.waitForTimeout(900);
  check(!await page.evaluate(() => S4.AchievementEffects.isOpen() || S4.EndingUI.isActive()), L + '自動では1回だけ');
  await page.locator('.title-btn[data-menu="detective"]').click();
  await active(page, 'detective');
  await page.waitForTimeout(300);
  const box = await page.evaluate(() => {
    const r = document.querySelector('#screen-detective .ms-crown').getBoundingClientRect();
    const t = document.querySelector('.df-top h2');
    const q = t.getBoundingClientRect();
    const b = document.querySelector('.df-top .back-btn').getBoundingClientRect();
    return { x: r.left, right: r.right, y: r.top, w: r.width, title: q.right <= r.left + 1 && q.left >= b.left && t.scrollWidth <= t.clientWidth + 1, back: document.querySelector('.df-top .back-btn').getClientRects().length === 1 && b.height < 60, wide: document.querySelector('#screen-detective').scrollWidth - innerWidth };
  });
  check(box.y < 60 && box.w >= 44 && box.right <= vp.width && box.title && box.wide <= 0 && box.right > vp.width - 160 && box.back, L + '王冠は右上 ' + JSON.stringify(box));
  await shot('crown');
  await page.locator('.df-tab[data-tab="records"]').click();
  check(await page.locator('#screen-detective .ms-crown').isVisible(), L + 'プレイ記録のタブでも王冠');
  await page.locator('#screen-detective .ms-crown').click();
  await active(page, 'ending');
  await page.waitForFunction(() => S4.EndingUI.elapsedSec() > 1);
  check(await page.evaluate(() => S4.BGM.getState().current) === null && await page.locator('.en-bgm-hint').isVisible(), L + 'BGMがOFFならOFFのまま');
  await page.locator('.en-close').click();
  await active(page, 'detective');
  check(await page.evaluate(() => !S4.EndingUI.isActive() && S4.BGM.getState().desired === 'title'), L + 'スキップで探偵ファイルに戻る');
  // リセットで王冠も消える
  await page.evaluate(() => { S4.RecordsStore.reset(S4.Achievements.context()); S4.App.goDetective(); });
  check(await page.locator('#screen-detective .ms-crown').count() === 0, L + 'リセットで王冠が消える');

  /* ---- 以前に完全制覇した記録：探偵ファイルを開いたときに一度だけ ---- */
  await open(page, url, records(IDS, { completeSeen: true }));
  await page.waitForTimeout(900);
  check(await page.locator('#screen-title.is-active').count() === 1, L + '起動しただけでは流れない');
  await page.locator('.title-btn[data-menu="detective"]').click();
  await active(page, 'ending');
  await page.locator('.en-close').click(); // 始まる前のスキップ
  await active(page, 'detective');
  check(await page.locator('#screen-detective .ms-crown').count() === 1, L + '以前の記録でも王冠');
  await page.waitForTimeout(1800);
  check(await page.evaluate(() => S4.EndingUI.elapsedSec() === 0 && S4.BGM.getState().desired === 'title'), L + '始まる前のスキップの後に動き出さない');
  check(!errors.length, L + 'エラーなし ' + errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const server = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    fs.readFile(f.startsWith(ROOT) ? f : ROOT, (e, b) => {
      r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      r.end(b || '');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  const list = VIEWPORTS.filter((v) => !process.argv[4] || v.name === process.argv[4]);
  await Promise.all(list.map((vp) => run(browser, vp, url).catch((e) => { failures++; console.log('    ERROR ' + vp.name + ': ' + (e && e.stack || e)); })));
  await browser.close();
  server.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
