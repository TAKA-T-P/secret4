/* SECRET 4 - Secret5ルール（2.4.0）のブラウザテスト（Playwright）
 *   node tests/e2e-secret5.js [webkit|chromium] [出力フォルダ]
 * 1. 対戦設定（CPU対戦・みんなで対戦）：「初心者ルール」「基本ルール」「Secret5」の3つが1行に並び、画面からはみ出さない
 *    （ふりがなON／OFF・11種類の画面）。Secret5 は手札5枚・Kカードあり。キングルールのスイッチはない。
 *    えらんだルールのひとこと説明と、Secret5 のときだけ「？」（文字なし。2.4.1）が1行。説明のポップアップが画面内に収まり、閉じられる。
 *    ルールは CPU対戦・みんなで対戦で別々に保存し、再読み込み後も残る。
 * 2. 作戦タイム：5枚えらぶ（「0 / 5」～「5 / 5」・「この5枚で決定！」・ランダムも5枚）。画面内に収まる。基本ルールは4枚のまま。
 * 3. 対戦画面：手札5枚・各列の K。すべての場札と手札が画面内に収まり、重ならない（CPU対戦 2～4人・みんなで対戦 2～4人・8種類の画面）。
 *    3～4人対戦の K の攻撃の宣言（「3・5」）・10 COMBO のバナーが切れない。
 * 4. K のペアを揃える操作：「KING GET！」→ ガードの案内 → 数字を2つまで選べる（3つ目で最初の数字が外れる）→ 攻撃。
 * 5. 結果の画面：10 COMBO・チーム残り手札「X / 10」・ELIMINATED の文言。
 * 6. 名探偵への道・チュートリアルは、CPU対戦の設定が Secret5 でも Secret5 を使わない。勝ち抜きバトルは回戦ごとのルール（決勝戦だけ Secret5。2.4.1）。
 * 7. あそびかたの「CPU対戦」：Secret5 の2ページ（はみ出さない・ふりがなON／OFF）。勝ち抜きバトルのページは STAGE EX が出てから。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('playwright');
const engineName = process.argv[2] || 'chromium';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const SETUP_SIZES = [[375, 517], [320, 454], [360, 560], [375, 667], [390, 844], [667, 331], [844, 390], [768, 954], [820, 1180], [1180, 820], [1440, 900]];
const BATTLE_SIZES = [[375, 517], [320, 454], [390, 844], [667, 331], [844, 390], [768, 954], [1180, 820], [1440, 900]];
// RULE=basic：比べるために、同じ確認を基本ルールで行う（対戦画面の部分だけ）
const RULE = process.env.RULE || 'secret5';
const S5 = RULE === 'secret5';
let checks = 0; let failures = 0;
function check(ok, msg) { checks++; if (!ok) { failures++; console.log('    FAIL: ' + msg); } }

async function open(browser, [w, h], furigana, extra, mission) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => check(false, 'エラー ' + e.message));
  await page.addInitScript(([f, x, m]) => {
    if (sessionStorage.getItem('e2e-init')) return; // 再読み込みでは保存した設定を残す
    sessionStorage.setItem('e2e-init', '1');
    localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, completed: false, introSeen: true }));
    localStorage.setItem('secret4.settings.v1', JSON.stringify(Object.assign({ effectMode: 'simple', cpuSpeechEnabled: false, furiganaEnabled: f }, x || {})));
    if (m) localStorage.setItem('secret4.mission.v2', JSON.stringify(m));
  }, [furigana, extra || null, mission || null]);
  await page.goto(URL);
  return page;
}

/* ---------------- 1. 対戦設定 ---------------- */
async function setup(browser, size, furigana) {
  const page = await open(browser, size, furigana);
  const L = `${size.join('×')} ふりがな${furigana ? 'ON' : 'OFF'} `;
  for (const mode of ['cpu', 'versus']) {
    await page.click(`[data-menu=${mode}]`);
    await page.waitForSelector('#screen-setup.is-active #setup-difficulty .choice-card');
    const m = () => page.evaluate(() => {
      const box = document.querySelector('#setup-difficulty'); const note = document.querySelector('#setup-rule-note');
      const R = (e) => e.getBoundingClientRect();
      box.scrollIntoView({ block: 'center' });
      const cards = Array.from(box.querySelectorAll('.choice-card')); const cr = cards.map(R);
      const bad = [];
      if (cards.length !== 3) bad.push('ルールの数 ' + cards.length);
      if (cr.some((c) => Math.abs(c.top - cr[0].top) > 1)) bad.push('1行でない');
      for (let i = 1; i < cr.length; i++) if (cr[i].left < cr[i - 1].right - 1) bad.push('横に並んでいない');
      if (cr.some((c) => c.left < -0.5 || c.right > innerWidth + 0.5)) bad.push('横にはみ出し');
      cards.forEach((c) => c.querySelectorAll('span').forEach((s) => { if (s.scrollWidth > s.clientWidth + 1) bad.push('文字が切れる ' + s.textContent); }));
      if (cr.some((c) => c.height < 44)) bad.push('押しにくい大きさ');
      const info = cards.map((c) => ({ d: c.dataset.difficulty, title: c.querySelector('.cc-title').textContent, hand: c.querySelector('.cc-hand-n').textContent,
        pips: c.querySelectorAll('.cc-pip').length, line: c.querySelector('.cc-line').textContent, king: !!c.querySelector('.cc-king'),
        kingText: c.querySelector('.cc-king') ? c.querySelector('.cc-king').textContent.replace(/^K/, '') : '', sel: c.classList.contains('is-selected') }));
      // ひとこと説明の行。「？」は Secret5 のときだけで、文字は「？」だけ（2.4.1）
      const nr = R(note); const kids = Array.from(note.children).map(R); const help = note.querySelector('.rule-help-btn');
      const s5sel = note.classList.contains('is-secret5');
      const mid = (k) => (k.top + k.bottom) / 2;
      if (kids.length !== (s5sel ? 2 : 1)) bad.push('説明の行の部品 ' + kids.length);
      if (!!help !== s5sel) bad.push('「？」は Secret5 のときだけ ' + !!help);
      if (kids.length === 2 && kids[1].left < kids[0].right - 1) bad.push('説明の行が横に並んでいない');
      if (help && Math.abs(mid(R(help)) - mid(nr)) > 4) bad.push('「？」が行の中央にない');
      if (nr.left < -0.5 || nr.right > innerWidth + 0.5) bad.push('説明の行がはみ出し');
      if (nr.top < cr[0].bottom - 1) bad.push('説明の行がルールの下にない');
      if (help && (R(help).height < 36 || R(help).width < 36)) bad.push('「？」が押しにくい');
      if (help && help.textContent !== '？') bad.push('「？」の文字 ' + help.textContent);
      if (help && help.scrollWidth > help.clientWidth + 1) bad.push('「？」が切れる');
      const txt = (e) => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent; };
      return { bad, info, note: txt(note.querySelector('.rule-note-text')), king: !!document.querySelector('#setup-king, .king-switch'), noteS5: note.classList.contains('is-secret5') };
    });
    let r = await m();
    check(!r.bad.length, L + mode + ' ルールの行 ' + r.bad.join('・'));
    check(!r.king, L + mode + ' キングルールのスイッチはない');
    const s5 = r.info[2];
    check(JSON.stringify(r.info.map((x) => x.d)) === '["beginner","basic","secret5"]' && r.info[0].title === '初心者ルール' && r.info[1].title === '基本ルール' && s5.title === 'Secret5', L + mode + ' ルールの名前 ' + JSON.stringify(r.info.map((x) => x.title)));
    check(r.info[0].hand === '手札4枚' && r.info[0].pips === 4 && r.info[1].pips === 4 && s5.hand === '手札5枚' && s5.pips === 5 && s5.king && s5.kingText === 'Kカードあり' && !r.info[1].king,
      L + mode + ' 手札の枚数・K ' + JSON.stringify(r.info));
    check(r.info[1].sel && /^基本ルール：記憶と推理で真剣勝負！/.test(r.note), L + mode + ' 既定は基本ルール ' + r.note);
    if (size[0] === 375 && size[1] === 517 && furigana) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-setup-${mode}-basic.png`) }); }
    await page.click('#setup-difficulty .choice-card[data-difficulty=secret5]');
    r = await m();
    check(!r.bad.length && r.info[2].sel && r.noteS5 && r.note === 'Secret5：5枚の秘密を守りながら、キングの力で相手の秘密を見破ろう！', L + mode + ' Secret5 をえらぶ ' + r.note + r.bad.join('・'));
    check(await page.evaluate((md) => S4.App.modeSettings[md].difficulty === 'secret5', mode), L + mode + ' 設定に反映');
    if (size[0] === 375 && size[1] === 517 && furigana) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-setup-${mode}.png`) }); }
    // 説明のポップアップ
    await page.click('#setup-rule-note .rule-help-btn');
    if (size[0] === 375 && size[1] === 517 && furigana && mode === 'cpu') { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-help.png`) }); }
    const pop = await page.evaluate(() => {
      const box = document.querySelector('#modal:not([hidden]) .secret5-help-box'); if (!box) return { shown: false };
      const R = (e) => e.getBoundingClientRect(); const b = R(box); const bad = [];
      if (b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5) bad.push('画面からはみ出し');
      if (box.scrollTop > 1) bad.push('開いたときにスクロールしている');
      const btn = box.querySelector('.btn'); btn.scrollIntoView({ block: 'nearest' }); const c = R(btn);
      if (c.top < b.top - 1 || c.bottom > b.bottom + 1) bad.push('とじるが見えない');
      if (Array.from(box.querySelectorAll('li, p, h3')).some((e) => e.scrollWidth > e.clientWidth + 1)) bad.push('横に切れる');
      const c2 = box.cloneNode(true); c2.querySelectorAll('rt').forEach((x) => x.remove());
      const text = c2.textContent.replace(/\s+/g, '');
      return { shown: true, bad, items: box.querySelectorAll('li').length, scroll: box.scrollHeight > box.clientHeight + 1, two: /数字を2つまで/.test(text), three: /3つ/.test(text), five: /手札が5枚/.test(text), gone: !/1～9から5枚|最大10 ?COMBO/.test(text), title: box.querySelector('h3').textContent.trim(), ruby: Array.from(box.querySelectorAll('rt')).filter((x) => getComputedStyle(x).display !== 'none' && x.getBoundingClientRect().height > 0).length };
    });
    check(pop.shown && !pop.bad.length && pop.items === 2 && pop.two && !pop.three && pop.five && pop.gone && /Secret5/.test(pop.title), L + mode + ' 説明のポップアップ ' + JSON.stringify(pop));
    check(furigana ? pop.ruby > 0 : pop.ruby === 0, L + mode + ' 説明のふりがな ' + pop.ruby);
    if (pop.scroll) console.log('    （参考）' + L + mode + ' 説明はスクロールして読む');
    await page.click('#modal .secret5-help-box .btn');
    check(await page.evaluate(() => document.getElementById('modal').hidden && document.activeElement && document.activeElement.classList.contains('rule-help-btn')), L + mode + ' 閉じて「？」に戻る');
    // 保存：対戦を始めると保存され、もう一方のモードには影響しない
    await page.click('#setup-start');
    await page.waitForTimeout(200);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('secret4.settings.v1')));
    check(saved[mode === 'cpu' ? 'lastCpuDifficulty' : 'lastDifficulty'] === 'secret5' && (mode === 'versus' || saved.lastDifficulty !== 'secret5') && !('lastKingRule' in saved) && !('lastCpuKingRule' in saved),
      L + mode + ' 保存 ' + JSON.stringify([saved.lastCpuDifficulty, saved.lastDifficulty]));
    await page.evaluate(() => S4.App.goTitle());
    await page.waitForSelector('#screen-title.is-active');
  }
  // 再読み込み後も Secret5 のまま
  await page.reload();
  await page.click('[data-menu=cpu]');
  await page.waitForSelector('#screen-setup.is-active #setup-difficulty .choice-card');
  check(await page.evaluate(() => document.querySelector('#setup-difficulty .choice-card.is-selected').dataset.difficulty === 'secret5'), L + '再読み込み後も Secret5');
  await page.close();
}

/* ---------------- 2. 作戦タイム ---------------- */
async function handSelect(browser, size, rule) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} 作戦タイム ${rule} `;
  const n = rule === 'secret5' ? 5 : 4;
  await page.evaluate((d) => Object.assign(S4.App.modeSettings.cpu, { playerCount: 2, difficulty: d, firstPlayer: 0 }), rule);
  await page.click('[data-menu=cpu]');
  await page.click('#setup-start');
  await page.waitForSelector('#screen-hand.is-active .hs-card');
  const st = () => page.evaluate(() => {
    const R = (e) => e.getBoundingClientRect(); const bad = [];
    const inner = document.querySelector('#screen-hand.is-active');
    inner.querySelectorAll('.hs-card, .hs-confirm, .hs-count, .hs-head h2, .hs-sub-actions .btn').forEach((e) => {
      const b = R(e); if (b.width && (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1)) bad.push('はみ出し ' + (e.className || e.tagName));
    });
    return { bad, count: inner.querySelector('.hs-count').textContent, confirm: inner.querySelector('.hs-confirm').textContent, disabled: inner.querySelector('.hs-confirm').disabled,
      title: inner.querySelector('.hs-head h2').textContent.replace(/\s/g, ''), selected: inner.querySelectorAll('.hs-card.is-selected').length, cards: inner.querySelectorAll('.hs-card').length,
      scroll: document.scrollingElement.scrollHeight > innerHeight + 1 };
  });
  let r = await st();
  const max = rule === 'secret5' ? 10 : 10;
  check(!r.bad.length && r.cards === max && r.count === `0 / ${n}` && r.confirm === `この${n}枚で決定！` && r.disabled && r.title.indexOf(`秘密の数字を${n}つえらぼう`) >= 0, L + '最初 ' + JSON.stringify(r));
  const cards = await page.$$('#screen-hand.is-active .hs-card');
  for (let i = 0; i < n + 1; i++) {
    await cards[i].click();
    r = await st();
    const want = Math.min(i + 1, n);
    check(r.count === `${want} / ${n}` && r.selected === want && r.disabled === (want !== n), L + `${i + 1}枚目を押す ` + r.count + ' ' + r.selected);
  }
  await page.click('#screen-hand.is-active .hs-sub-actions .btn-ghost'); // ランダム
  r = await st();
  check(r.count === `${n} / ${n}` && r.selected === n && !r.disabled, L + 'ランダム ' + r.count);
  if (rule === 'secret5' && (size[0] === 375 || size[0] === 1180 || size[0] === 667)) await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-hand-${size.join('x')}.png`) });
  await page.click('#screen-hand.is-active .hs-confirm');
  await page.waitForFunction(() => S4.App.game && S4.App.game.players[0].handLocked, null, { timeout: 5000 });
  const h = await page.evaluate(() => S4.App.game.players.map((p) => p.hand.length));
  check(JSON.stringify(h) === JSON.stringify([n, n]), L + '手札の枚数 ' + h);
  await page.close();
}

/* ---------------- 3・4. 対戦画面 ---------------- */
async function startBattle(page, mode, count, rule) {
  await page.evaluate(([m, c, d]) => {
    const s = S4.App.modeSettings[m];
    Object.assign(s, { playerCount: c, firstPlayer: 0, difficulty: d });
    if (m === 'versus') s.types = ['human', 'human', 'human', 'human'];
  }, [mode, count, rule || RULE]);
  await page.click(`[data-menu=${mode}]`);
  await page.click('#setup-start');
  for (let i = 0; i < 20 && !(await page.evaluate(() => !!document.querySelector('#screen-battle.is-active'))); i++) {
    await page.evaluate(() => {
      const v = Array.from(document.querySelectorAll('#screen-pass.is-active button, #screen-hand.is-active .hs-sub-actions .btn-ghost, #screen-hand.is-active .hs-confirm')).filter((e) => e.offsetParent && !e.disabled);
      const b = v.find((e) => e.matches('.hs-confirm')) || v[0]; if (b) b.click();
    });
    await page.waitForTimeout(150);
  }
  await page.waitForFunction(() => S4.App.battle && S4.App.game.phase === 'memory_first' && !S4.App.battle.locked, null, { timeout: 20000 });
}

async function layout(page, L, n) {
  const r = await page.evaluate(() => {
    const R = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const g = S4.App.game;
    return {
      rule: g.rule, center: g.center.length,
      slots: Array.from(document.querySelectorAll('#battle .slot')).map(R),
      cards: Array.from(document.querySelectorAll('#battle .hand-card')).map(R),
      areas: Array.from(document.querySelectorAll('#battle .pa')).map(R),
      W: innerWidth, H: innerHeight, scroll: document.scrollingElement.scrollHeight > innerHeight + 1
    };
  });
  const within = (a) => a.l >= -1 && a.t >= -1 && a.r <= r.W + 1 && a.b <= r.H + 1;
  const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
  const hand = S5 ? 5 : 4;
  check(r.rule.kingRule === S5 && r.rule.handSize === hand && r.center === n * r.rule.fieldCardsPerPlayer && r.slots.length === r.center, L + '場札の枚数 ' + r.slots.length + '/' + r.center);
  check(r.cards.length === n * hand, L + '手札の枚数 ' + r.cards.length);
  check(r.slots.every(within), L + '場札が画面内');
  check(r.cards.every(within), L + '手札が画面内');
  let ov = 0;
  for (let i = 0; i < r.slots.length; i++) {
    for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) ov++;
    for (const c of r.cards) if (overlap(r.slots[i], c)) ov++;
  }
  let hov = 0;
  for (let i = 0; i < r.cards.length; i++) for (let j = i + 1; j < r.cards.length; j++) if (overlap(r.cards[i], r.cards[j])) hov++;
  check(!ov, L + '場札が重ならない ' + ov);
  check(!hov, L + '手札が重ならない ' + hov);
  let aov = 0;
  for (let i = 0; i < r.areas.length; i++) for (let j = i + 1; j < r.areas.length; j++) if (overlap(r.areas[i], r.areas[j])) aov++;
  check(!aov, L + 'エリアが重ならない');
  check(!r.scroll, L + 'スクロールしない');
  const min = Math.min.apply(null, r.slots.map((s) => Math.min(s.w, s.h)));
  const minHand = Math.min.apply(null, r.cards.map((s) => s.w));
  check(min >= 14, L + '場札が小さすぎない ' + Math.round(min));
  check(minHand >= 20, L + '手札が小さすぎない ' + Math.round(minHand));
  return Math.round(min) + '/' + Math.round(minHand);
}

async function battle(browser, size, mode, count) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} ${mode === 'cpu' ? 'CPU対戦' : 'みんなで対戦'} ${count}人 `;
  await startBattle(page, mode, count);
  const min = await layout(page, L, count);
  if (!S5) { await page.close(); return min; }
  // K の表面（どの列の K も表にして確かめる）
  const face = await page.evaluate(() => {
    const B = S4.App.battle; const g = B.game;
    const ks = g.center.filter((s) => s.card.value === 'K');
    ks.forEach((s) => { s.faceUp = true; });
    B.render();
    const out = ks.map((s) => { const f = B.centerEls[s.index].querySelector('.card-front'); return { king: f.classList.contains('face-king'), text: f.textContent.replace(/[♠♥♣♦]/g, '').trim() }; });
    ks.forEach((s) => { s.faceUp = false; });
    B.render();
    return out;
  });
  check(face.length === count && face.every((f) => f.king && /^K+$/.test(f.text)), L + 'K の表面 ' + JSON.stringify(face));
  // 10 COMBO（3～4人）・5 COMBO（2人）のバナーと、連続攻撃の表示の文字が切れない
  const cb = await page.evaluate((n) => {
    const B = S4.App.battle; const g = B.game; const bad = []; const titles = [];
    const root = B.fx.getBoundingClientRect();
    const top = n > 2 ? 10 : 5;
    [8, 9, top].forEach((c) => {
      const ci = S4.Special.comboInfo(c);
      (n > 2 ? g.players : [g.players[0]]).forEach((p) => {
        B._banner({ title: ci.title, sub: ci.sub, sub2: 'COMPLETE！', kind: 'hit tier-' + ci.tier + ' is-complete', rotation: p.rotation, ms: 60000 });
        const el = B.fx.lastElementChild; el.style.animation = 'none';
        const t = el.querySelector('.fx-title'); const x = el.getBoundingClientRect();
        titles.push(t.textContent);
        if (t.scrollWidth > t.clientWidth + 1) bad.push(c + ' COMBO の文字切れ ' + p.rotation);
        if (x.left < root.left - 1 || x.right > root.right + 1 || x.top < root.top - 1 || x.bottom > root.bottom + 1) bad.push(c + ' COMBO のバナーがはみ出し ' + p.rotation);
        el.remove();
      });
    });
    return { bad, titles: Array.from(new Set(titles)) };
  }, count);
  check(!cb.bad.length && cb.titles.indexOf(count > 2 ? '10 COMBO！' : '5 COMBO！') >= 0, L + 'COMBO のバナー ' + cb.bad.join('・') + ' ' + cb.titles.join(','));
  if (count > 2) {
    // 3～4人：K の攻撃の宣言（数字2つ）とバナーが、どの席の向きでも切れない
    const r = await page.evaluate(() => {
      const B = S4.App.battle; const g = B.game; const bad = []; let n = 0;
      const root = B.fx.getBoundingClientRect();
      g.players.forEach((p) => {
        B._banner({ title: 'このカードは 8・9 のどちらかだ！', kind: 'cpu-declare king', rotation: p.rotation, ms: 60000 });
        const el = B.fx.lastElementChild; const t = el.querySelector('.fx-title'); el.style.animation = 'none';
        const x = el.getBoundingClientRect(); n++;
        if (t.scrollWidth > t.clientWidth + 1) bad.push(p.rotation + '° 宣言のバナーの文字切れ');
        if (x.left < root.left - 1 || x.right > root.right + 1 || x.top < root.top - 1 || x.bottom > root.bottom + 1) bad.push(p.rotation + '° 宣言のバナーがはみ出し');
        el.remove();
        B._banner({ title: 'KING GET！', sub: 'Kのペアがそろった！', kind: 'pair king', rotation: p.rotation, ms: 60000 });
        const k = B.fx.lastElementChild; k.style.animation = 'none';
        const kt = k.querySelector('.fx-title'); if (kt.scrollWidth > kt.clientWidth + 1) bad.push(p.rotation + '° KING GET の文字切れ');
        k.remove();
      });
      B._showDeclare({ attacker: 0, defender: 1, cardIndex: 4, number: 8, numbers: [8, 9], king: true });
      const tile = B.overlay.declare; const num = tile.querySelector('.dt-num');
      if (num.textContent !== '8・9') bad.push('宣言の数字 ' + num.textContent);
      if (num.scrollWidth > tile.clientWidth + 1 || num.getBoundingClientRect().width > tile.getBoundingClientRect().width + 1) bad.push('宣言の数字がはみ出し');
      B._hideDeclare();
      return { bad, n };
    });
    check(r.n === count && !r.bad.length, L + 'K の宣言・バナー ' + r.bad.join('・'));
  }
  if (size[0] === 375 && size[1] === 517 || size[0] === 1180 || size[0] === 320) await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-battle-${mode}-${count}p-${size.join('x')}.png`) });
  await page.close();
  return min;
}

/** 人間が K のペアを揃えて、2つの数字で攻撃する（CPU対戦 2人・みんなで対戦 3人） */
async function kingFlow(browser, size, mode, count) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} ${mode === 'cpu' ? 'CPU対戦' : 'みんなで対戦'} ${count}人 K の操作 `;
  await startBattle(page, mode, count, 'secret5');
  const ks = await page.evaluate(() => { const g = S4.App.game; return [0, 1].map((o) => g.center.find((s) => s.ownerId === o && s.card.value === 'K').index); });
  await page.click(`#battle .slot[data-slot="${ks[0]}"]`);
  await page.waitForTimeout(500);
  await page.click(`#battle .slot[data-slot="${ks[1]}"]`);
  const titles = [];
  for (let i = 0; i < 60; i++) {
    const t = await page.evaluate(() => Array.from(document.querySelectorAll('#battle .fx-banner .fx-title')).map((e) => e.textContent + '|' + (e.parentElement.querySelector('.fx-sub') || {}).textContent));
    t.forEach((x) => { if (titles.indexOf(x) < 0) titles.push(x); });
    if (await page.evaluate(() => S4.App.game.phase === 'attack_target' && !S4.App.battle.locked)) break;
    await page.waitForTimeout(100);
  }
  check(titles.some((t) => /^KING GET！\|Kのペアがそろった！/.test(t)), L + '「KING GET！」 ' + titles.join(' / '));
  check(!titles.some((t) => /^PAIR GET/.test(t)), L + '「PAIR GET！」は出ない');
  check(titles.some((t) => /^GUARD GET！\|最初の攻撃は数字を2つ言える！/.test(t)), L + 'ガードの案内 ' + titles.join(' / '));
  const st = await page.evaluate(() => { const p = S4.App.game.players[0]; const a = S4.App.battle.areas[0]; return { k: p.kingActive, g: p.guardActive, badge: !a.king.hidden && !a.guard.hidden, title: a.king.title }; });
  check(st.k && st.g && st.badge && /2つまで/.test(st.title), L + 'GUARD の横に K ' + JSON.stringify(st));
  // 相手の5枚目のカードを選ぶ → 数字を2つまで
  await page.click('#battle .hand-card[data-player="1"][data-card="4"]');
  await page.waitForTimeout(200);
  const scope = mode === 'versus' && count === 2 ? '#battle .pa[data-player="0"] .attack-panel' : '#battle .co-box .attack-panel';
  const panel = () => page.evaluate((sc) => {
    const p = document.querySelector(sc); const R = (e) => e.getBoundingClientRect();
    const sel = Array.from(p.querySelectorAll('.num-btn.is-selected')).map((b) => +b.dataset.n);
    const box = R(p); const guard = p.querySelector('.ap-guard');
    const bad = [];
    if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) bad.push('パネルがはみ出し');
    if (guard.hidden || !guard.classList.contains('is-king')) bad.push('KING の案内がない');
    if (guard.scrollWidth > guard.clientWidth + 1 && getComputedStyle(guard).overflow !== 'visible') bad.push('案内の文字切れ');
    return { sel, bad, guardText: guard.textContent, attack: !p.querySelector('.btn-attack').disabled, guide: (document.querySelector('#battle .pa[data-player="0"] .pa-dock .guide') || {}).textContent };
  }, scope);
  for (const n of [2, 5]) { await page.click(`${scope} .num-btn[data-n="${n}"]`); await page.waitForTimeout(60); }
  let p = await panel();
  check(JSON.stringify(p.sel) === '[2,5]' && p.attack && !p.bad.length, L + '数字を2つ選ぶ ' + JSON.stringify(p));
  check(p.guardText === 'KING！数字2つまで・ノーダメージ', L + 'パネルの案内 ' + p.guardText);
  check(/数字を2つまで予想しよう/.test(p.guide || ''), L + '案内「数字を2つまで予想しよう！」 ' + p.guide);
  await page.click(`${scope} .num-btn[data-n="4"]`);
  p = await panel();
  check(JSON.stringify(p.sel) === '[4,5]', L + '3つ目で最初の数字が外れる ' + JSON.stringify(p.sel));
  await page.click(`${scope} .num-btn[data-n="5"]`);
  p = await panel();
  check(JSON.stringify(p.sel) === '[4]', L + 'もう一度押すと外れる ' + JSON.stringify(p.sel));
  if (size[0] === 375 || size[0] === 1180) await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-panel-${mode}-${count}p-${size.join('x')}.png`) });
  // 正解（2Pの5枚目）を加えて攻撃
  const v = await page.evaluate(() => S4.App.game.players[1].hand[4].value);
  if (v === 4) await page.click(`${scope} .num-btn[data-n="3"]`); else await page.click(`${scope} .num-btn[data-n="${v}"]`);
  const before = await page.evaluate(() => S4.App.game.publicLog.length);
  await page.click(`${scope} .btn-attack`);
  await page.waitForTimeout(300);
  const res = await page.evaluate((b) => S4.App.game.publicLog.slice(b).find((e) => e.type === 'attack'), before);
  check(res && res.hit && res.king && res.numbers.length === 2 && res.numbers.indexOf(v) >= 0, L + '2つの数字で攻撃成功 ' + JSON.stringify(res));
  // 宣言の表示（3～4人は中央のタイル）
  if (count > 2) {
    const dt = await page.evaluate(() => { const t = document.querySelector('#battle .declare-tile .dt-num'); return t ? t.textContent : null; });
    check(dt === null || /^\d+・\d+$/.test(dt), L + '宣言の表示 ' + dt);
  }
  await page.close();
}

/* ---------------- 5. 結果の画面 ---------------- */
async function result(browser, size, count) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} 結果 ${count}人 `;
  const r = await page.evaluate((n) => {
    const A = S4.App;
    A.mode = 'cpu';
    const g = new S4.Game({ playerCount: n, difficulty: 'secret5', firstPlayer: 0, types: ['human'].concat(new Array(n - 1).fill('cpu')), levels: [null].concat(new Array(n - 1).fill('3')) });
    const H = [[1, 3, 5, 7, 9], [2, 4, 6, 8, 9], [1, 2, 7, 8, 9], [3, 4, 5, 6, 7]];
    for (let i = 0; i < n; i++) g.setHand(i, H[i]);
    g.rule = Object.assign({}, g.rule, { firstTurnNoCombo: false }); // 1ターンで全員を当てるため、3人対戦の先攻の制限（2.4.1）を外す
    g.startBattle();
    g.beginTurn();
    const nm = g.center.filter((s) => s.card.value !== 'K');
    const a = nm.find((s) => s.ownerId === 0); const b = g.center.find((s) => s.ownerId !== 0 && s.card.value !== a.card.value && (n < 4 || s.ownerId !== 2));
    g.flipCenter(a.index); g.flipCenter(b.index); g.resolveMemory();
    const foes = n === 4 ? [1, 3] : [1, 2].slice(0, n - 1);
    let first = true;
    foes.forEach((f) => g.players[f].hand.forEach((c, ci) => {
      if (!first) { g.proceedAfterAttack(); g.continueAttack(); }
      first = false;
      g.selectTarget(f, ci); g.selectNumber(c.value); g.confirmAttack();
    }));
    A.game = g;
    A.record = S4.Records.createSession('cpu', g);
    A.showResult(g, {});
    const txt = (e) => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach((x) => x.remove()); return c.textContent; };
    const scr = document.querySelector('#screen-result');
    const R = (e) => e.getBoundingClientRect();
    const bad = [];
    scr.querySelectorAll('.res-table td, .res-table th, .rt-stats span, .res-badge').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) bad.push('文字切れ ' + e.textContent); const x = R(e); if (x.width && (x.left < -1 || x.right > innerWidth + 1)) bad.push('はみ出し ' + e.textContent); });
    return { over: g.phase, combo: g.result.players[0].stats.maxCombo, text: txt(scr), bad: bad.slice(0, 4), rec: JSON.parse(localStorage.getItem('secret4.records.v1') || 'null') };
  }, count);
  const max = count === 2 ? 5 : 10;
  check(r.over === 'game_over' && r.combo === max, L + '決着・' + max + ' COMBO ' + r.over + ' ' + r.combo);
  check(r.text.indexOf(max + ' COMBO') >= 0, L + '結果に ' + max + ' COMBO');
  if (count === 4) check(/チーム残り手札：10 \/ 10/.test(r.text) && /チーム最大コンボ：10/.test(r.text), L + 'チームの残り手札「10 / 10」・最大コンボ ' + (r.text.match(/チーム残り手札：[^チ]*/g) || []).join(','));
  check(!r.bad.length, L + '結果の画面 ' + r.bad.join('・'));
  if (size[0] === 375 || size[0] === 1180) await page.screenshot({ path: path.join(outDir, `${engineName}-secret5-result-${count}p-${size.join('x')}.png`) });
  await page.close();
}

/* ---------------- 6. 名探偵への道・勝ち抜きバトル・チュートリアル ---------------- */
async function otherModes(browser) {
  const page = await open(browser, [1180, 820], true, { lastCpuDifficulty: 'secret5', lastDifficulty: 'secret5', lastKingRule: true, lastCpuKingRule: true });
  const r = await page.evaluate(() => {
    const A = S4.App; const out = {};
    out.cpuSetting = A.modeSettings.cpu.difficulty;
    out.versusSetting = A.modeSettings.versus.difficulty;
    A.startMission(S4.MISSION_STAGES[0]);
    out.mission = A.game.rule.difficulty;
    out.missionHand = A.game.rule.handSize;
    // 勝ち抜きバトル（2.4.1）：ルールは回戦ごとに決まる（CPU対戦の設定は使わない）。1回戦は基本ルール、決勝戦だけ Secret5
    A.mode = 'gauntlet';
    const s = Object.assign({}, A.modeSettings.cpu);
    const run = S4.Gauntlet.create();
    out.gauntlet = [0, 3].map(function (k) {
      run.round = k; run.opponents[k] = ['3']; run.status = 'ready';
      const gs = S4.Gauntlet.settings(run, 'YOU');
      A.createGame(gs, S4.buildLineup(gs));
      return A.game.rule.difficulty + ':' + A.game.rule.handSize;
    }).join(',');
    A.mode = 'tutorial';
    A.createGame(s, S4.buildLineup(s));
    out.tutorial = A.game.rule.difficulty;
    A.mode = 'cpu';
    A.createGame(s, S4.buildLineup(s));
    out.cpu = [A.game.rule.difficulty, A.game.rule.handSize, A.game.rule.kingRule];
    A.endBattle();
    return out;
  });
  check(r.cpuSetting === 'secret5' && r.versusSetting === 'secret5' && r.mission !== 'secret5' && r.missionHand === 4 && r.gauntlet === 'basic:4,secret5:5' && r.tutorial === 'basic' && JSON.stringify(r.cpu) === '["secret5",5,true]',
    '名探偵への道・チュートリアルでは Secret5 を使わない・勝ち抜きバトルは決勝戦だけ Secret5 ' + JSON.stringify(r));
  await page.close();
  // 2.3.2 のキングルール ON だけの保存データは、Secret5 にならない
  const p2 = await open(browser, [390, 844], true, { lastCpuDifficulty: 'basic', lastKingRule: true, lastCpuKingRule: true });
  const k = await p2.evaluate(() => [S4.App.modeSettings.cpu.difficulty, S4.App.modeSettings.versus.difficulty]);
  check(JSON.stringify(k) === '["basic","basic"]', 'キングルール ON は Secret5 に移行しない ' + JSON.stringify(k));
  await p2.close();
}

/* ---------------- 7. あそびかた ---------------- */
/** 名探偵への道の記録：upTo のステージまでクリア（18＝STAGE EX が出る・'EX'＝EX もクリア） */
function missionData(upTo) {
  const stages = {};
  const ids = [];
  for (let i = 1; i <= Math.min(+upTo || 18, 18); i++) ids.push(i);
  if (upTo === 'EX') ids.push('EX');
  ids.forEach((id) => { stages[id] = { attempts: 1, completedBattles: 1, wins: 1, losses: 0, missions: { win: true, defense: false, special: false } }; });
  return { schemaVersion: 2, ruleVersion: '2.0.0', missionRevision: '2.0.1', prologueSeen: true, legacyNoticeSeen: true, stages, endingSeen: true,
    seenCelebrationIds: ['rank-2', 'rank-3', 'rank-4', 'rank-5', 'rank-6', 'rank-7', 'ex-unlock'] };
}
const S5_PAGES = ['Secret5 ― 5枚の秘密を守りぬけ！', 'Kのペアをそろえよう！'];
async function howto(browser, size, furigana, state) {
  const L = '[あそびかた ' + size.join('×') + ' ' + (furigana ? 'ふりがなON' : 'OFF') + ' ' + state + '] ';
  const mission = state === 'はじめて' ? null : missionData(state === 'STAGE 17まで' ? 17 : state === 'EXが出た' ? 18 : 'EX');
  const page = await open(browser, size, furigana, null, mission);
  if (mission) await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click()); // 記録から付く実績の獲得演出を閉じる
  const shown = state === 'EXが出た' || state === 'EXクリア';
  await page.click('[data-menu=howto]');
  await page.waitForSelector('#screen-howto.is-active');
  const menu = await page.evaluate(() => {
    const b = document.querySelector('.howto-cat[data-cat=cpu]');
    const txt = (e) => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent; };
    return { desc: txt(b.querySelector('.howto-cat-desc')), count: b.querySelector('.howto-cat-count').textContent };
  });
  check(menu.count === (shown ? '5ページ' : '4ページ'), L + '項目一覧のページ数 ' + menu.count);
  check(/Secret5ルール/.test(menu.desc) && !/キングルール/.test(menu.desc) && /勝ち抜きバトル/.test(menu.desc) === shown, L + '項目一覧の説明 ' + menu.desc);
  await page.click('.howto-cat[data-cat=cpu]');
  const titles = [];
  for (;;) {
    const r = await page.evaluate(() => {
      const t = document.querySelector('.howto-title'); const c = t.cloneNode(true); c.querySelectorAll('rt').forEach((x) => x.remove());
      const bad = [];
      document.querySelectorAll('#screen-howto .howto-slide *').forEach((e) => {
        const b = e.getBoundingClientRect();
        if (b.width && (b.left < -0.5 || b.right > innerWidth + 0.5)) bad.push((e.className || e.tagName) + ' ' + Math.round(b.left) + '～' + Math.round(b.right));
      });
      document.querySelectorAll('#screen-howto .illus .tag, #screen-howto .illus span').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) bad.push('文字が切れる ' + e.textContent); });
      const s = document.querySelector('#screen-howto .howto-slide'); const sc = s.cloneNode(true); sc.querySelectorAll('rt').forEach((x) => x.remove());
      return { title: c.textContent, page: document.getElementById('howto-page').textContent, bad: bad.slice(0, 4), text: sc.textContent, ruby: Array.from(s.querySelectorAll('rt')).filter((x) => getComputedStyle(x).display !== 'none' && x.getBoundingClientRect().height > 0).length,
        kings: s.querySelectorAll('.illus .face-king').length };
    });
    titles.push(r.title);
    check(!r.bad.length, L + r.title + ' はみ出し ' + JSON.stringify(r.bad));
    if (S5_PAGES.indexOf(r.title) >= 0) {
      check(furigana ? r.ruby > 0 : r.ruby === 0, L + r.title + ' ふりがな ' + r.ruby);
      check(r.kings >= 1, L + r.title + ' K のカードの絵 ' + r.kings);
      if (r.title === S5_PAGES[1]) check(r.text.indexOf('※Secret5でのコンボ数は、探偵ファイルの最高コンボ数やコンボに関する実績には反映されません。') >= 0, L + '注意書き');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(outDir, engineName + '-howto-secret5-' + (S5_PAGES.indexOf(r.title) + 1) + '-' + size.join('x') + (furigana ? '' : '-off') + '.png'), fullPage: false });
    }
    const pg = r.page.split('/').map(Number);
    if (pg[0] === pg[1]) break;
    await page.click('#howto-next');
  }
  const want = ['CPU対戦・混合対戦', 'CPUの強さ・設定'].concat(S5_PAGES, shown ? ['勝ち抜きバトル'] : []);
  check(JSON.stringify(titles) === JSON.stringify(want), L + 'ページ ' + JSON.stringify(titles));
  check((await page.textContent('#howto-next')) === '次の項目 ▶', L + '最後のページは「次の項目」');
  await page.close();
}

(async function run() {
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  const t0 = Date.now();
  if (S5) {
    console.log('[1] 対戦設定');
    for (const size of SETUP_SIZES) for (const f of [true, false]) await setup(browser, size, f);
    console.log('[2] 作戦タイム');
    for (const size of [[320, 454], [375, 517], [390, 844], [667, 331], [844, 390], [1180, 820]]) {
      await handSelect(browser, size, 'secret5');
      await handSelect(browser, size, 'basic');
    }
  }
  console.log('[3] 対戦画面（' + RULE + '）');
  const mins = {};
  for (const size of BATTLE_SIZES) {
    for (const [mode, count] of [['cpu', 2], ['cpu', 3], ['cpu', 4], ['versus', 2], ['versus', 3], ['versus', 4]]) {
      mins[size.join('×') + ' ' + mode + count] = await battle(browser, size, mode, count);
    }
  }
  console.log('    場札／手札の最小の大きさ(px)：' + Object.keys(mins).map((k) => k + '=' + mins[k]).join(' '));
  if (!S5) { await browser.close(); console.log(`\n${engineName}（${RULE}）: ${checks - failures}/${checks} 成功`); process.exit(failures ? 1 : 0); }
  console.log('[4] K のペアと2つの数字');
  for (const size of [[375, 517], [390, 844], [844, 390], [1180, 820]]) {
    await kingFlow(browser, size, 'cpu', 2);
    await kingFlow(browser, size, 'versus', 3);
  }
  console.log('[5] 結果の画面');
  for (const size of [[320, 454], [375, 517], [844, 390], [1180, 820]]) for (const n of [2, 3, 4]) await result(browser, size, n);
  console.log('[6] ほかのモード');
  await otherModes(browser);
  console.log('[7] あそびかた');
  for (const size of [[320, 454], [375, 517], [390, 844], [844, 390], [1180, 820]]) {
    for (const f of [true, false]) await howto(browser, size, f, 'はじめて');
  }
  for (const st of ['STAGE 17まで', 'EXが出た', 'EXクリア']) await howto(browser, [390, 844], true, st);
  await browser.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} 成功（${Math.round((Date.now() - t0) / 1000)}秒）`);
  process.exit(failures ? 1 : 0);
})();
