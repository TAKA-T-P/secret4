/* SECRET 4 - 低い画面での表示のブラウザテスト（Ver.2.3.1・Playwright）
 *   node tests/e2e-fit.js [webkit|chromium] [出力フォルダ] [1/3 のように書くと、画面サイズを分けて実行] [story|battle|spectate（その部分だけ実行。battle は spectate を含む）]
 * 1. ストーリーの全ページ：特別な表示（アイテム獲得・4つの秘宝・認定）が本文の枠に隠れず、はみ出さない。
 *    「13 / 13」「事件ファイルに戻る」「スキップ」が1行で、画面の中にある（ふりがなON／OFF）
 * 2. ペナルティの操作ボックスが、そのプレイヤーの手札に重ならず、画面からはみ出さない（2～4人・全員の席・チュートリアル）
 * 3. 3～4人対戦のバナー（「ファントム②　連続攻撃！」など）の文字が枠で切れず、画面からはみ出さない（全員の向き）
 * 4. CPUの行動の案内（「めくるカードをえらんでいます」など）が、操作欄で切れない。縦並びのエリアでは1行（2.3.2）
 * 5. CPUのセリフの吹き出しが、すべての席・すべてのセリフで切れず、「…」で省略されない（2.3.2）
 * 6. 人間が全員脱落したときの画面（ELIMINATED...）が、スクロールなしで画面内に収まる（個人戦・タッグ戦・ふりがなON／OFF）（2.3.2）
 * 375×517 は、ブラウザの上下のバーが出ている iPhone（4.7インチ）の大きさ。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('playwright');
const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const SIZES = [[375, 517], [320, 454], [360, 560], [375, 667], [390, 844], [667, 331], [844, 390], [768, 954], [820, 1180], [1180, 820], [1440, 900]]
  .filter((_, i) => { const [k, n] = (process.argv[4] || '1/1').split('/').map(Number); return i % n === k - 1; });
let checks = 0; let failures = 0;
function check(ok, msg) { checks++; if (!ok) { failures++; console.log('    FAIL: ' + msg); } }

async function open(browser, [w, h], furigana) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => check(false, 'エラー ' + e.message));
  await page.addInitScript((f) => {
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, completed: false, introSeen: true }));
    localStorage.setItem('secret4.settings.v1', JSON.stringify({ effectMode: 'simple', cpuSpeechEnabled: false, furiganaEnabled: f }));
  }, furigana);
  await page.goto(URL);
  return page;
}

async function story(browser, size, furigana) {
  const page = await open(browser, size, furigana);
  const L = `${size.join('×')} ふりがな${furigana ? 'ON' : 'OFF'} `;
  for (const id of await page.evaluate(() => Object.keys(S4.STORY_DATA))) {
    await page.evaluate((x) => S4.StoryUI.play([x], { onDone() {}, doneLabel: '事件ファイルに戻る' }), id);
    for (;;) {
      await page.waitForTimeout(40);
      const r = await page.evaluate(() => {
        const q = (s) => document.querySelector('#screen-story ' + s); const R = (e) => e.getBoundingClientRect();
        const bad = []; const st = R(q('.st-stage')); const sp = q('.st-special'); const head = R(q('.st-head')); const skip = R(q('.st-skip'));
        if (sp) {
          [sp].concat(Array.from(sp.querySelectorAll('*'))).some((e) => { const c = R(e); const o = c.height && (c.top < st.top - 1 || c.bottom > st.bottom + 1 || c.left < -1 || c.right > innerWidth + 1); if (o) bad.push('はみ出し ' + e.className); return o; });
          const box = sp.querySelector('.item-card') || sp;
          if (Array.from(box.querySelectorAll('*')).some((e) => R(e).bottom > R(box).bottom + 1)) bad.push('カードの中身');
          const c = R(box);
          if ((c.left < head.right && c.top < head.bottom) || (c.right > skip.left && c.top < skip.bottom)) bad.push('見出しかスキップに重なる');
          if ((parseFloat(sp.style.scale) || 1) < 0.7) bad.push('縮みすぎ ' + sp.style.scale);
        }
        ['.st-page', '.st-next', '.st-prev', '.st-skip'].forEach((s) => {
          const g = document.createRange(); g.selectNodeContents(q(s)); const c = R(q(s));
          if (g.getBoundingClientRect().height > 30 || c.right > innerWidth || c.bottom > innerHeight + 1 || q(s).scrollWidth > q(s).clientWidth + 1) bad.push('1行でない ' + s);
        });
        return { bad, pg: q('.st-page').textContent.split('/').map(Number) };
      });
      check(!r.bad.length, L + id + ' ' + r.pg.join('/') + ' ' + r.bad.join('・'));
      if (r.pg[0] >= r.pg[1]) break;
      await page.click('.st-next');
    }
  }
  await page.close();
}

const measure = (page, seat, sel) => page.evaluate(([i, card]) => {
  const g = S4.App.game; const B = S4.App.battle;
  g.currentPlayerIndex = i; g.phase = 'penalty_select'; g.turn.penaltyCard = card; B.locked = false; B.render();
  const R = (e) => e.getBoundingClientRect(); const el = document.querySelector('.co-box'); const x = R(el); const root = R(B.root);
  return {
    shown: !el.hidden,
    over: Math.round(Math.max.apply(null, B.areas[i].cards.map(R).map((k) => Math.min(Math.min(k.right, x.right) - Math.max(k.left, x.left), Math.min(k.bottom, x.bottom) - Math.max(k.top, x.top))))),
    out: x.left < root.left - 1 || x.right > root.right + 1 || x.top < root.top - 1 || x.bottom > root.bottom + 1,
    scroll: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1
  };
}, [seat, sel]);

async function penalty(browser, size, mode, count, tutorial) {
  const page = await open(browser, size, true);
  await page.evaluate(([m, c]) => Object.assign(S4.App.modeSettings[m], { playerCount: c, firstPlayer: 0 }), [mode, count]);
  await page.click(`[data-menu=${mode}]`);
  await page.click('#setup-start');
  for (let i = 0; i < 15 && !(await page.evaluate(() => !!document.querySelector('#screen-battle.is-active'))); i++) {
    await page.evaluate(() => {
      const v = Array.from(document.querySelectorAll('#screen-pass.is-active button, #screen-hand.is-active .hs-sub-actions .btn-ghost, #screen-hand.is-active .hs-confirm')).filter((e) => e.offsetParent && !e.disabled);
      const b = v.find((e) => e.matches('.hs-confirm')) || v[0]; if (b) b.click();
    });
    await page.waitForTimeout(150);
  }
  await page.waitForFunction(() => S4.App.battle && S4.App.game.phase === 'memory_first' && !S4.App.battle.locked, null, { timeout: 20000 });
  if (tutorial) {
    // 説明パネルを出して、対戦画面の高さをチュートリアルと同じにする
    await page.evaluate(() => { document.getElementById('app').classList.add('tut-on'); window.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(500);
  }
  for (let i = 0; i < (mode === 'cpu' ? 1 : count); i++) {
    for (const sel of [null, 0, 3]) {
      const r = await measure(page, i, sel);
      check(r.shown && r.over <= 0 && !r.out && !r.scroll, `${size.join('×')} ${mode}${tutorial ? '（チュートリアルの高さ）' : ''} ${count}人 ${i + 1}P ペナルティ ` + JSON.stringify(r));
    }
    if (size[1] === 517) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(outDir, `${engineName}-fit-penalty-${mode}${tutorial ? '-tut' : ''}-${count}p-P${i + 1}.png`) }); }
  }
  if (count > 2) {
    // バナー：一番長い名前でも、どの席の向きでも、文字が枠で切れず、画面からはみ出さない
    const r = await page.evaluate(() => {
      const B = S4.App.battle; const bad = []; let n = 0;
      const root = B.fx.getBoundingClientRect();
      const L = [['ファントム②　連続攻撃！', 'combo'], ['ファントム②　ターン終了', 'cpu'], ['🐉 ファントム② の攻撃！', 'cpu', '♥ ハート の 4枚目（小さい順）'], ['ファントム② TURN！', 'turn', 'BLACK TEAM'], ['DOUBLE KNOCKOUT！', 'double-ko', '2人の秘密を完全解読！']];
      B.game.players.forEach((p) => L.forEach(([title, kind, sub]) => {
        B._banner({ title, kind, sub, rotation: p.rotation, ms: 60000 });
        const el = B.fx.lastElementChild; const t = el.querySelector('.fx-title');
        el.style.animation = 'none';
        const x = el.getBoundingClientRect(); n++;
        if (t.scrollWidth > t.clientWidth) bad.push(p.rotation + '° 文字切れ ' + title);
        if (x.left < root.left || x.right > root.right || x.top < root.top || x.bottom > root.bottom) bad.push(p.rotation + '° はみ出し ' + title);
        if (parseFloat(getComputedStyle(t).fontSize) < 16) bad.push(p.rotation + '° 小さすぎ ' + title);
        el.remove();
      }));
      if (innerWidth < 400) B._banner({ title: L[0][0], kind: 'combo', rotation: 0, ms: 60000 });
      return { bad, n };
    });
    check(r.n > 0 && !r.bad.length, `${size.join('×')} ${mode} ${count}人 バナー ` + r.bad.join('・'));
    if (size[1] === 517) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-fit-banner-${mode}-${count}p.png`) }); }
  }
  await cpuGuide(page, size, mode, count, tutorial);
  if (!tutorial) await cpuSpeech(page, size, mode, count);
  await winScreen(page, size, mode, count, tutorial);
  await page.close();
}

/** CPUの行動の案内（2.3.2）：すべてのCPUの席・場面で、文字が操作欄から切れず、THINKING と重ねて出さない */
async function cpuGuide(page, size, mode, count, tutorial) {
  for (let i = mode === 'cpu' ? 1 : 0; i < count; i++) {
    const r = await page.evaluate((pi) => {
      const B = S4.App.battle; const g = B.game; const p = g.players[pi]; const bad = []; const fonts = []; let n = 0;
      const old = [p.type, g.currentPlayerIndex, g.phase, B.locked, g.turn.firstSlot];
      // 人間の席で調べるときは、CPUのエリアと同じ形にする（メニューボタンなし）
      B._isCpu = () => true; B.areas[pi].root.classList.add('is-cpu');
      if (p.type !== 'cpu') B.areas[pi].root.querySelector('.menu-btn').remove();
      p.type = 'cpu'; g.currentPlayerIndex = pi; B.locked = true; g.turn.firstSlot = 0;
      ['memory_first', 'memory_second', 'attack_target', 'attack_number', 'combo_choice', 'penalty_select'].forEach((ph) => {
        g.phase = ph; B.render();
        const dock = B.areas[pi].dock; const vis = Array.from(dock.querySelectorAll('.cpu-act span')).filter((e) => e.offsetHeight); const el = vis[0];
        if (vis.length !== 1 || dock.querySelector('.cpu-thinking')) { bad.push(ph + ' 案内の表示'); return; }
        n++;
        const range = document.createRange(); range.selectNodeContents(el);
        const t = range.getBoundingClientRect(); const d = dock.getBoundingClientRect(); const f = parseFloat(getComputedStyle(el).fontSize);
        fonts.push(Math.round(f * 10) / 10);
        if (t.left < d.left - 0.5 || t.right > d.right + 0.5 || t.top < d.top - 0.5 || t.bottom > d.bottom + 0.5) bad.push(ph + ' 切れ ' + [t.width, t.height, d.width, d.height].map(Math.round));
        const a = B.root.getBoundingClientRect();
        if (d.left < a.left || d.right > a.right || d.top < a.top || d.bottom > a.bottom) bad.push(ph + ' 操作欄が画面の外');
        if (dock.closest('.al-tall, .mode-stack') && el.offsetHeight > f * 1.9) bad.push(ph + ' 1行でない');
        if (f < 8.5) bad.push(ph + ' 小さすぎ ' + f);
      });
      [p.type, g.currentPlayerIndex, g.phase, B.locked, g.turn.firstSlot] = old;
      delete B._isCpu; B.render();
      return { bad, n, fonts, cls: B.areas[pi].root.className };
    }, i);
    check(r.n === 6 && !r.bad.length, `${size.join('×')} ${mode}${tutorial ? '（チュートリアルの高さ）' : ''} ${count}人 ${i + 1}P CPUの案内 ` + JSON.stringify(r));
    if (process.env.FIT_LOG) console.log(size.join('x'), mode, count, i + 1, r.cls, r.fonts.join());
    if (size[1] === 517 && mode === 'cpu' && i === 1) {
      await page.evaluate(() => { const B = S4.App.battle; const g = B.game; g.currentPlayerIndex = 1; g.phase = 'memory_first'; B.locked = true; B.render(); });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(outDir, `${engineName}-fit-cpu-guide${tutorial ? '-tut' : ''}-${count}p.png`) });
    }
  }
}

/** CPUのセリフの吹き出し（2.3.2）：すべてのCPUの席で、全キャラクターのセリフが案内欄から切れず、省略されない */
async function cpuSpeech(page, size, mode, count) {
  for (let i = mode === 'cpu' ? 1 : 0; i < count; i++) {
    const r = await page.evaluate((pi) => {
      const B = S4.App.battle; const g = B.game; const p = g.players[pi]; const area = B.areas[pi]; const bad = []; let n = 0; let min = 99;
      const old = [p.type, g.currentPlayerIndex, g.phase, B.locked, area.char, S4.Dialogue.pick, S4.FxPrefs.speech];
      const lines = new Set();
      Object.values(S4.CPU_DIALOGUE).forEach((c) => Object.values(c).forEach((a) => a.forEach((t) => lines.add(t))));
      B._isCpu = () => true; area.root.classList.add('is-cpu');
      p.type = 'cpu'; area.char = area.char || { id: 'fox' }; S4.FxPrefs.speech = true; B.locked = true;
      const root = B.root.getBoundingClientRect(); const dock = area.dock;
      const inside = (x, y) => x.left >= y.left - 0.6 && x.right <= y.right + 0.6 && x.top >= y.top - 0.6 && x.bottom <= y.bottom + 0.6;
      // 自分のターン（行動の案内の上）と、相手のターン（順番待ちの上）
      [[pi, 'attack_target'], [(pi + 1) % g.players.length, 'memory_first']].forEach(([cur, ph]) => {
        g.currentPlayerIndex = cur; g.phase = ph; B._clearBubble(area); B.render();
        lines.forEach((t) => {
          S4.Dialogue.pick = () => t;
          B._clearBubble(area); B._say(pi, 'win');
          const el = area.bubble; el.style.animation = 'none'; const tx = el.querySelector('.sb-text');
          const range = document.createRange(); range.selectNodeContents(tx);
          const b = el.getBoundingClientRect(); const d = dock.getBoundingClientRect(); const f = parseFloat(getComputedStyle(el).fontSize);
          n++; min = Math.min(min, f); const w = [];
          if (!inside(range.getBoundingClientRect(), b) || tx.scrollWidth > tx.clientWidth) w.push('文字切れ');
          if (!inside(b, dock.classList.contains('bubble-over') ? area.root.querySelector('.pa-inner').getBoundingClientRect() : d)) w.push('案内欄で切れる');
          if (!inside(b, root)) w.push('画面の外');
          if (Array.from(area.root.querySelectorAll('.hand-card, .field-card')).some((c) => { const k = c.getBoundingClientRect(); return Math.min(k.right, b.right) - Math.max(k.left, b.left) > 1 && Math.min(k.bottom, b.bottom) - Math.max(k.top, b.top) > 1; })) w.push('カードに重なる');
          if (f < 8.5) w.push('小さすぎ');
          if (w.length) bad.push(t + ' ' + w.join('・') + ' ' + [el.offsetWidth, el.offsetHeight, dock.offsetWidth, dock.offsetHeight, f]);
        });
      });
      B._clearBubble(area);
      [p.type, g.currentPlayerIndex, g.phase, B.locked, area.char, S4.Dialogue.pick, S4.FxPrefs.speech] = old;
      delete B._isCpu; B.render();
      return { n, min, badCount: bad.length, bad: bad.slice(0, 3), cls: area.root.className, dock: [dock.offsetWidth, dock.offsetHeight] };
    }, i);
    check(r.n > 300 && !r.badCount, `${size.join('×')} ${mode} ${count}人 ${i + 1}P CPUのセリフ ` + JSON.stringify(r));
    if (process.env.FIT_LOG) console.log('speech', size.join('x'), mode, count, i + 1, JSON.stringify(r));
    if (size[0] === 375 && mode === 'versus') {
      await page.evaluate((pi) => {
        const B = S4.App.battle; const a = B.areas[pi]; const g = B.game; g.currentPlayerIndex = pi; g.phase = 'attack_target'; B.render();
        const old = [a.char, S4.Dialogue.pick, S4.FxPrefs.speech, g.players[pi].type];
        a.char = { id: 'fox' }; S4.Dialogue.pick = () => '手がかりを組み合わせてみよう。'; S4.FxPrefs.speech = true; g.players[pi].type = 'cpu';
        B._say(pi, 'win'); a.bubble.style.animation = 'none';
        [a.char, S4.Dialogue.pick, S4.FxPrefs.speech, g.players[pi].type] = old;
      }, i);
      await page.screenshot({ path: path.join(outDir, `${engineName}-fit-speech-${size.join('x')}-${count}p-P${i + 1}.png`) });
      await page.evaluate((pi) => { const B = S4.App.battle; B._clearBubble(B.areas[pi]); }, i);
    }
  }
}

/** 勝敗の画面（2.3.2）：一番長い名前・セリフ・バッジでも、どの席の向きでも、枠が画面内に収まり、タイトルが1行で、ボタンが押せる */
async function winScreen(page, size, mode, count, tutorial) {
  const tag = count === 4;
  const mains = tag ? ['teamPerfect', 'teamMiracle', 'teamComeback', 'giant', 'teamWin', 'teamDefeat'] : ['perfect', 'miracle', 'giant', 'winner', 'defeat'];
  for (const main of mains) for (const rot of mode === 'cpu' ? [0] : [0, 90, 180, 270]) {
    const r = await page.evaluate(([m, deg, isTag]) => {
      const B = S4.App.battle; const g = B.game;
      B.fx.querySelectorAll('.win-overlay, .fx-banner').forEach((e) => e.remove());
      g.players.forEach((p, i) => { p.type = 'cpu'; p.level = 'MAX'; p.name = 'ファントム' + '①②③④'[i]; p.rotation = deg; });
      g.result = { battleType: isTag ? 'tag' : 'individual', winnerId: isTag ? null : 0, winnerTeamId: isTag ? g.players[0].teamId : null, players: [] };
      S4.Special.evaluate = () => ({ main: m, badges: ['complete', 'combo8', 'giant'] });
      S4.FxPrefs.set({ mode: 'simple', speech: true });
      const lines = JSON.stringify(S4.CPU_DIALOGUE || {}).match(/[^"]{8,40}/g) || [];
      S4.Dialogue.pick = () => lines.filter((x) => /[ぁ-ん]/.test(x)).sort((a, b) => b.length - a.length)[0] || 'なるほど……そこまで見抜いていたのか。すばらしい推理だ！';
      B._showWinOverlay();
      const R = (s) => B.fx.querySelector(s).getBoundingClientRect(); const box = B.fx.querySelector('.win-box'); const body = box.querySelector('.win-body');
      box.style.animation = 'none';
      const btn = box.querySelector('.win-btn'); btn.style.visibility = 'visible';
      const root = B.fx.getBoundingClientRect(); const b = R('.win-box'); const x = R('.win-btn'); const t = box.querySelector('.win-title'); const bad = [];
      if (b.left < root.left || b.right > root.right || b.top < root.top || b.bottom > root.bottom) bad.push('枠が画面の外');
      if (x.left < b.left || x.right > b.right || x.top < b.top || x.bottom > b.bottom) bad.push('ボタンが枠の外');
      if (!btn.contains(document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2))) bad.push('ボタンが押せない');
      if (t.offsetHeight > parseFloat(getComputedStyle(t).fontSize) * 1.3 || t.offsetWidth > body.clientWidth + 1) bad.push('タイトルが1行でない');
      if (parseFloat(getComputedStyle(t).fontSize) < 20) bad.push('タイトルが小さすぎ');
      if (body.scrollWidth > body.clientWidth + 1) bad.push('横にあふれる');
      const scroll = box.classList.contains('is-scroll');
      if (!scroll && body.scrollHeight > body.clientHeight + 1) bad.push('縦にあふれる');
      return { bad, scroll, box: [box.offsetWidth, box.offsetHeight], font: getComputedStyle(t).fontSize };
    }, [main, rot, tag]);
    check(!r.bad.length, `${size.join('×')} ${mode}${tutorial ? '（チュートリアルの高さ）' : ''} ${count}人 勝敗の画面 ${main} ${rot}° ` + JSON.stringify(r));
    if (r.scroll) scrolls.push(`${size.join('×')} ${main} ${rot}°${tutorial ? ' tut' : ''}`);
    if (rot === 0 && main === mains[0]) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(outDir, `${engineName}-fit-win-${size.join('x')}-${mode}${tutorial ? '-tut' : ''}-${count}p.png`) }); }
  }
}

/** 人間が全員脱落したときの選択の画面（2.3.2）：文とボタンがすべて、スクロールなしで画面内に見える */
async function spectate(browser, size, furigana) {
  const page = await open(browser, size, furigana);
  for (const [tag, noAgain] of [[true, false], [false, false], [true, true], [false, true]]) {
    const r = await page.evaluate(([t, n]) => {
      S4.UI.closeModal(); S4.UI.spectateDialog(0, { tag: t, noAgain: n });
      const box = document.querySelector('.spectate-box'); box.style.animation = 'none'; document.getElementById('modal').style.animation = 'none';
      const b = box.getBoundingClientRect(); const bad = [];
      if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) bad.push('枠が画面の外');
      if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) bad.push('スクロールになる');
      const btns = Array.from(box.querySelectorAll('.menu-item'));
      if (btns.length !== (n ? 2 : 3)) bad.push('ボタンの数');
      btns.forEach((e) => {
        const x = e.getBoundingClientRect();
        if (!e.contains(document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2))) bad.push('押せない ' + e.textContent);
        if (e.scrollWidth > e.clientWidth || x.height < 44) bad.push('ボタンの文字・高さ ' + e.textContent);
      });
      return { bad, box: [box.offsetWidth, box.offsetHeight, box.scrollHeight] };
    }, [tag, noAgain]);
    check(!r.bad.length, `${size.join('×')} ふりがな${furigana ? 'ON' : 'OFF'} 全員脱落の画面 ${tag ? 'タッグ戦' : '個人戦'}${noAgain ? '（勝ち抜き）' : ''} ` + JSON.stringify(r));
    if (tag && !noAgain) await page.screenshot({ path: path.join(outDir, `${engineName}-fit-spectate-${size.join('x')}${furigana ? '' : '-off'}.png`) });
  }
  await page.close();
}
const scrolls = [];

(async () => {
  const browser = await { chromium, webkit }[engineName].launch();
  const guard = async (name, fn) => { try { await fn(); } catch (e) { check(false, name + ' ' + e.message.split('\n').slice(0, 3).join(' / ')); } };
  for (const s of SIZES) {
    if (!['battle', 'spectate'].includes(process.argv[5])) for (const f of [true, false]) await guard(s.join('×') + ' story', () => story(browser, s, f));
    if (process.argv[5] !== 'story') for (const f of [true, false]) for (const z of s[0] === 667 ? [s, [667, 315], [568, 270]] : [s]) await guard(z.join('×') + ' spectate', () => spectate(browser, z, f));
    if (!['story', 'spectate'].includes(process.argv[5])) for (const [m, c, t] of [['versus', 3], ['versus', 4], ['cpu', 2], ['cpu', 2, true], ['cpu', 3], ['cpu', 4]]) await guard(s.join('×') + ' ' + m + c, () => penalty(browser, s, m, c, t));
  }
  await browser.close();
  console.log('勝敗の画面でスクロールになる組み合わせ：' + (scrolls.join('、') || 'なし'));
  console.log(`${engineName}: ${checks} checks, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
