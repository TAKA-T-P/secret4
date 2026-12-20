/* SECRET 4 - エンディング演出（Ver.2.1.0）のブラウザテスト（Playwright）
 *
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-ending.js [webkit|chromium] [出力フォルダ] [画面サイズ名（省略時はすべて）]
 *
 * 曲（ending.mp3）の再生も確認するため、このテストの中で簡単なWebサーバーを起動して開く。
 *   - EXクリア前：王冠なし／EXクリア → ストーリー → エンディング → リザルト → ステージ選択に王冠
 *   - 演出：下から上へ流れる・全キャラクターと全アイテムが画面を通る・最後に製作者名が中央で止まる・約24秒
 *   - 曲：演出の経過時間と合う・BGMがOFFなら鳴らさない・途中でONにすると途中の位置から鳴る
 *   - スキップ・再視聴・画面サイズ変更・以前にEXをクリア済みの記録・リセットで王冠が消える
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const ROOT = path.resolve(__dirname, '..');
const KEY = 'secret4.mission.v2';
const CREDIT = '製作　T.TAKEMOTO / KEC Glows';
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
const active = (page, id, timeout) => page.waitForSelector('#screen-' + id + '.is-active', { timeout: timeout || 15000 });

function save(exCleared, extra) {
  const stages = {};
  const ids = [];
  for (let i = 1; i <= 18; i++) ids.push(i);
  if (exCleared) ids.push('EX');
  ids.forEach((id) => { stages[id] = { attempts: 1, completedBattles: 1, wins: 1, losses: 0, missions: { win: true, defense: false, special: false } }; });
  return Object.assign({ schemaVersion: 2, ruleVersion: '2.0.0', missionRevision: '2.0.1', prologueSeen: true, legacyNoticeSeen: true, stages,
    seenCelebrationIds: ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock'] }, extra || {});
}
async function open(page, url, data) {
  await page.goto(url);
  await page.evaluate((a) => {
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false }));
    localStorage.setItem(a.k, JSON.stringify(a.d));
  }, { k: KEY, d: data });
  await page.reload();
}
const music = (page) => page.evaluate(() => S4.BGM.getState().current);

async function run(browser, vp, url) {
  const L = vp.name + ': ';
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(outDir, `${engineName}-${vp.name}-ending-${n}.png`) });

  /* ---- EXクリア前：王冠なし → EXクリア ---- */
  await open(page, url, save(false));
  for (let i = 0; i < 2; i++) await page.locator('#title-bgm').click(); // ミュート → BGMあり
  // Windows版の Playwright WebKit には Web Audio がないため、曲の確認だけ省く（映像は曲なしで同じように進む）
  const audio = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
  if (!audio) console.log('    （' + vp.name + '：Web Audio がないため曲の確認は省略）');
  await page.locator('.title-btn[data-menu="mission"]').click();
  await active(page, 'mission');
  check(await page.locator('.ms-crown').count() === 0, L + 'no crown before EX clear');
  await page.evaluate(() => {
    // 対戦の操作は省き、EXに勝利した結果を記録してリザルトを開く
    const Mo = S4.MissionMode;
    const st = S4.Mission.exStage();
    Mo.stageId = st.id;
    Mo.attemptId = S4.MissionStorage.newAttemptId();
    const rec = S4.MissionStore;
    const ev = { won: true, missions: { win: true, defense: true, special: false }, conditions: { win: true, defense: true, special: false }, stats: { attacks: 5, hits: 5, maxCombo: 3, pairs: 1, knockouts: 2 }, remaining: 3, remainingCards: 3, turns: 8 };
    const outcome = rec.recordEnd(Mo.attemptId, st.id, ev);
    const game = { result: null };
    Mo.resultInfo = { game: game, info: {}, outcome: outcome, storiesDone: false };
    S4.MissionUI.renderResult(st, game, outcome, {}, Mo.resultHandlers());
    S4.App.show('mission-result');
  });
  await page.locator('.mr-story').click();
  await active(page, 'story');
  for (let i = 0; i < 10; i++) await page.locator('.st-next').click(); // 最後は「NEW MODE！」（勝ち抜きバトルの案内。2.3.1）のページ
  check((await page.locator('.st-next').textContent()) === 'エンディングへ ▶', L + 'last story page leads to ending');
  await page.locator('.st-next').click();

  /* ---- 最後まで見る ---- */
  await active(page, 'ending');
  await page.waitForFunction(() => S4.EndingUI.elapsedSec() > 0);
  const t0 = Date.now() - (await page.evaluate(() => S4.EndingUI.elapsedSec())) * 1000;
  check(await page.evaluate(() => !S4.MissionStore.state.endingSeen), L + 'not marked seen until closed');
  const seen = new Set();
  let lastY = Infinity;
  let up = true;
  let maxGap = 0;
  let gapFrom = null;
  const shots = [1, 5, 9, 13, 17];
  let resized = false;
  while (!(await page.evaluate(() => document.getElementById('screen-ending').classList.contains('is-ended')))) {
    const s = await page.evaluate(() => {
      const H = innerHeight;
      const W = innerWidth;
      const full = (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= H && r.left >= 0 && r.right <= W; };
      return {
        t: S4.EndingUI.elapsedSec(),
        y: document.querySelector('.en-track').getBoundingClientRect().top,
        full: Array.from(document.querySelectorAll('.en-char, .en-treasure, .en-item, .en-you, .en-credit')).filter(full).map((e) => e.dataset.char || e.dataset.item || e.className),
        any: Array.from(document.querySelectorAll('.en-sec, .en-credit')).some((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < H; })
      };
    });
    s.full.forEach((x) => seen.add(x));
    if (s.y > lastY + 1) up = false;
    lastY = s.y;
    if (!s.any) { if (gapFrom == null) gapFrom = s.t; maxGap = Math.max(maxGap, s.t - gapFrom); } else gapFrom = null;
    if (shots.length && s.t >= shots[0]) { await shot(shots.shift() + 's'); }
    if (!resized && s.t > 10) {
      // 途中で画面サイズを変えても、経過時間はそのまま続く
      resized = true;
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(150);
      const t1 = await page.evaluate(() => S4.EndingUI.elapsedSec());
      check(t1 > s.t && t1 < s.t + 3, L + 'time kept on resize ' + s.t + ' -> ' + t1);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      lastY = Infinity;
      if (audio) check(await music(page) === 'ending', L + 'ending music playing ' + await music(page));
    }
    await page.waitForTimeout(60);
  }
  const total = (Date.now() - t0) / 1000;
  check(total > 23 && total < 26, L + 'about 24s: ' + total.toFixed(1));
  check(up, L + 'scrolls upward only');
  check(maxGap < 1.2, L + 'no long empty screen ' + maxGap.toFixed(2) + 's');
  ['pico', 'mimi', 'fox', 'wolf', 'owl', 'phantom', 'clue_spade', 'clue_heart', 'clue_club', 'clue_diamond', 'secret_key', 'case_solved', 'extra_trophy', 'en-you', 'en-credit'].forEach((id) => check(seen.has(id), L + 'fully shown: ' + id));
  const end = await page.evaluate(() => {
    const c = document.querySelector('.en-credit');
    const r = c.getBoundingClientRect();
    const vis = Array.from(document.querySelectorAll('.en-sec')).filter((e) => e.getBoundingClientRect().bottom > 0).length;
    return { text: c.textContent, dy: Math.abs((r.top + r.bottom) / 2 - innerHeight / 2), fit: r.left >= 0 && r.right <= innerWidth && c.scrollWidth <= innerWidth, vis };
  });
  check(end.text === CREDIT && end.dy < 3 && end.fit && end.vis === 0, L + 'credit alone at the center ' + JSON.stringify(end));
  await page.waitForTimeout(400);
  const btn = await page.locator('.en-close').boundingBox();
  check(Math.abs(btn.x + btn.width / 2 - vp.width / 2) < 2, L + 'close button centered ' + JSON.stringify(btn));
  await shot('end');
  await page.locator('.en-close').click();
  await active(page, 'mission-result');
  check(await page.locator('.mr-ending').count() === 0, L + 'no ending button once seen');
  check(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).endingSeen === true, KEY), L + 'seen is saved');

  /* ---- 再読み込み（BGMはOFFに戻る）→ 王冠 → 途中でBGMをON → スキップ ---- */
  await page.reload();
  await page.locator('.title-btn[data-menu="mission"]').click();
  await active(page, 'mission');
  await page.waitForTimeout(400);
  check(await page.locator('.gem-shine').count() === 0, L + 'no shine below legend rank');
  const crown = await page.locator('.ms-crown').boundingBox();
  check(crown && crown.y < 60 && crown.x > vp.width / 2 && crown.x + crown.width <= vp.width && crown.width >= 44, L + 'crown at top right ' + JSON.stringify(crown));
  await shot('crown');
  await page.locator('.ms-crown').click();
  await active(page, 'ending');
  await page.waitForFunction(() => S4.EndingUI.elapsedSec() > 2);
  check(await music(page) === null, L + 'BGM stays OFF');
  check(await page.locator('.en-bgm-hint').isVisible(), L + 'sound hint while OFF');
  if (audio) await page.evaluate(() => {
    const c = S4.Audio.getContext();
    const orig = c.createBufferSource.bind(c);
    c.createBufferSource = () => { const s = orig(); const st = s.start.bind(s); s.start = (w, o) => { if (s.buffer && s.buffer.duration > 20) window.__cue = { off: o, at: S4.EndingUI.elapsedSec(), loop: s.loop }; st(w, o); }; return s; };
  });
  await page.locator('#ending-bgm').click();
  if (audio) await page.waitForFunction(() => S4.BGM.getState().current === 'ending');
  const cue = await page.evaluate(() => window.__cue);
  if (audio) check(cue && cue.off > 2 && Math.abs(cue.off - cue.at) < 0.1 && cue.loop === false, L + 'music joins at the current time ' + JSON.stringify(cue));
  check(!(await page.locator('.en-bgm-hint').isVisible()), L + 'sound hint hidden when ON');
  await page.locator('.en-close').click();
  await active(page, 'mission');
  check(await page.locator('#modal').isHidden(), L + 'no legend screen without 54 stars');
  check(await page.evaluate(() => !S4.EndingUI.isActive() && S4.BGM.getState().desired === 'title'), L + 'skip returns to stage select');
  // 始まる前にスキップしても、後から動き出さない
  await page.locator('.ms-crown').click();
  await page.locator('.en-close').click();
  await page.waitForTimeout(1800);
  check(await page.evaluate(() => S4.EndingUI.elapsedSec() === 0 && S4.BGM.getState().desired === 'title'), L + 'skip before start');
  // リセットで王冠も消える
  await page.evaluate(() => { S4.MissionStore.reset(); S4.MissionMode.openSelect(); });
  check(await page.locator('.ms-crown').count() === 0, L + 'crown removed by reset');

  /* ---- 以前の版でEXをクリア済み：名探偵への道を開いたときに一度だけ流れる ---- */
  await open(page, url, save(true));
  await page.locator('.title-btn[data-menu="mission"]').click();
  await active(page, 'ending');
  await page.locator('.en-close').click();
  await active(page, 'mission');
  check(await page.locator('.ms-crown').count() === 1, L + 'crown for existing EX clear');

  /* ---- 通常ステージの★54個：👑 の演出の最後に「レジェンドマスター認定！」（Ver.2.3.0） ---- */
  // ★の多い記録ではタイトルで実績の獲得演出が出るので、閉じてから進む
  const toMission = async () => {
    const ach = page.locator('[data-action="ach-ok"]');
    await ach.waitFor({ timeout: 4000 }).then(() => ach.click()).catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('.title-btn[data-menu="mission"]').click();
  };
  const all = save(true, { endingSeen: true });
  for (let i = 1; i <= 18; i++) all.stages[i].missions = { win: true, defense: true, special: true };
  all.seenCelebrationIds.push('legend');
  await open(page, url, all);
  await toMission();
  await active(page, 'mission');
  check(await page.locator('#modal').isHidden(), L + 'legend not shown on just opening');
  // 💎 のキラッと光る演出（レジェンドマスターだけ）
  const shine = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && e.textContent === '💎' && getComputedStyle(e, '::before').animationName === 'gem-shine' && getComputedStyle(e, '::after').animationName === 'gem-shine'; }, sel);
  check(await shine('#screen-mission .ms-rank .gem-shine'), L + 'diamond shines on stage select');
  const legend = async (how, name) => {
    const d = await page.evaluate(() => {
      const box = document.querySelector('#modal:not([hidden]) .cel-legend');
      if (!box) return null;
      const r = (e) => e.getBoundingClientRect();
      // ふりがなを除いた本文の行数（WebKit は、ふりがなのある行が高くなるので、高さからは数えない）
      const baseLines = (e) => {
        const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); const ys = [];
        while (w.nextNode()) {
          if (w.currentNode.parentNode.closest('rt') || !w.currentNode.data.trim()) continue;
          const g = document.createRange(); g.selectNodeContents(w.currentNode);
          Array.from(g.getClientRects()).filter((q) => q.width > 1).forEach((q) => { const m = (q.top + q.bottom) / 2; if (!ys.some((y) => Math.abs(y - m) < 8)) ys.push(m); });
        }
        return ys.length;
      };
      const b = r(box);
      const ok = r(box.querySelector('[data-action="celebration-ok"]'));
      const texts = Array.from(box.querySelectorAll('.cel-text')).map((e) => e.innerText);
      return {
        br: texts.indexOf('記憶・勇気・推理・知恵を極めた、\n伝説の名探偵だ！') >= 0,
        lines: baseLines(box.querySelectorAll('.cel-text')[1]),
        chars: Array.from(box.querySelectorAll('.cel-char')).map((c) => {
          const a = r(c.querySelector('.cel-avatar')); const n = r(c.querySelector('b')); const t = r(c.querySelector('.cel-char-text')); const o = r(c);
          return n.left >= a.right && n.top < a.bottom && n.bottom > a.top && t.top >= a.bottom && t.left <= a.left + 1 && n.right <= o.right && t.right <= o.right;
        }),
        okIn: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && ok.top >= b.top && ok.bottom <= b.bottom,
        wide: box.scrollWidth <= box.clientWidth + 1
      };
    });
    check(d && d.br && d.lines === 2 && d.chars.length === 6 && d.chars.every(Boolean) && d.okIn && d.wide, L + 'legend screen (' + how + ') ' + JSON.stringify(d));
    check(await shine('#modal .cel-icon.gem-shine'), L + 'diamond shines on legend screen');
    await page.waitForTimeout(400);
    await shot(name || 'legend');
    await page.locator('[data-action="celebration-ok"]').click();
    check(await page.locator('#modal').isHidden() && await page.locator('#screen-mission.is-active').count() === 1, L + 'legend OK returns to stage select');
  };
  await page.locator('.ms-crown').click();
  await active(page, 'ending');
  await page.locator('.en-close').click();
  await active(page, 'mission');
  await legend('skip');
  check(await page.locator('#modal .gem-shine').count() === 0, L + 'legend closed');
  await page.locator('.ms-crown').click();
  await active(page, 'ending');
  check(await shine('#screen-ending .en-you-icon.gem-shine'), L + 'diamond shines in ending');
  await page.waitForSelector('#screen-ending.is-ended', { timeout: 40000 });
  check((await page.locator('.en-close').textContent()) === 'つぎへ ▶', L + 'end button leads to legend');
  await page.locator('.en-close').click();
  await active(page, 'mission');
  await legend('end');

  /* ---- ★57個：EXTRA PERFECT CLEAR！と、認定画面の合計の文 ---- */
  all.stages.EX.missions = { win: true, defense: true, special: true };
  await open(page, url, all);
  await toMission();
  const texts = () => page.evaluate(() => Array.from(document.querySelectorAll('#modal:not([hidden]) .cel-text')).map((e) => e.innerText));
  const SUM = '通常ステージとEXステージ、\n合計 57／57 の★を達成！';
  await page.waitForSelector('.cel-ex-perfect');
  const ex = await texts();
  check(ex.join('|') === '最強の探偵たちを相手に、\nすべてのミッションを達成した！|' + SUM, L + 'EX perfect text ' + JSON.stringify(ex));
  await page.waitForTimeout(400);
  await shot('ex-perfect');
  await page.locator('[data-action="celebration-ok"]').click();
  await page.locator('.ms-crown').click();
  await active(page, 'ending');
  await page.locator('.en-close').click();
  await active(page, 'mission');
  check((await texts()).indexOf(SUM) >= 0, L + 'legend text with 57 stars');
  await legend('57 stars', 'legend57');

  /* ---- 事件ファイル：レジェンドダイヤ ---- */
  const file = async () => {
    await page.locator('.ms-file-btn').first().click();
    await active(page, 'casefile');
    return page.evaluate(() => Array.from(document.querySelectorAll('.cf-item')).map((e) => e.dataset.item));
  };
  const its = await file();
  check(its.length === 8 && its.slice(-2).join() === 'extra_trophy,legend_diamond', L + 'legend diamond next to EX trophy ' + its.join());
  check(await shine('.cf-item[data-item="legend_diamond"] .gem-shine'), L + 'legend diamond shines');
  await page.locator('.cf-item[data-item="legend_diamond"]').click();
  const dt = await page.locator('.cf-detail').innerText();
  check(/レジェンドダイヤ/.test(dt) && /すべてのミッションを達成した伝説の探偵の証。/.test(dt) && /通常ステージの★54個をすべて集めた/.test(dt), L + 'legend diamond detail ' + dt);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && Array.from(document.querySelectorAll('.cf-item')).every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), L + 'case file fits');
  await page.locator('.cf-detail').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('casefile');
  all.stages[7].missions.special = false;
  await open(page, url, all);
  await toMission();
  await page.locator('[data-action="celebration-ok"]').click({ timeout: 3000 }).catch(() => {});
  check((await file()).indexOf('legend_diamond') < 0, L + 'no legend diamond below 54 stars');

  check(errors.length === 0, L + 'no console errors ' + errors.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  await Promise.all(VIEWPORTS.filter((v) => !process.argv[4] || v.name === process.argv[4]).map(async (vp) => {
    try { await run(browser, vp, url); } catch (e) { failures++; console.log('    ERROR ' + vp.name + ': ' + (e && e.stack || e)); }
  }));
  await browser.close();
  server.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
