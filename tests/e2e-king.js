/* SECRET 4 - キングルール（2.3.2）のブラウザテスト（Playwright）
 *   node tests/e2e-king.js [webkit|chromium] [出力フォルダ]
 * 1. 対戦設定（CPU対戦・みんなで対戦）：「初心者ルール」「基本ルール」の下に、K の印・「キングルール」・ON/OFF スイッチ・「？」が
 *    1行で並び、画面からはみ出さない（ふりがなON／OFF・11種類の画面）。スイッチの切り替えと保存。「？」の説明のポップアップが画面内に収まり、閉じられる。
 * 2. キングルールONの対戦画面：各列の場札が1枚ずつ増えても、すべての場札と手札が画面内に収まり、重ならない
 *    （CPU対戦 2～4人・みんなで対戦 2～4人（人間だけ）・8種類の画面）。K の表面（金色の縁）。3～4人対戦の K の攻撃の宣言（「3・5・7」）とバナーが切れない。
 * 3. K のペアを揃える操作：「KING GET！」→ ガードの案内 → 数字を3つまで選べる（4つ目で最初の数字が外れる）→ 攻撃。
 * 4. 名探偵への道・勝ち抜きバトルでは、CPU対戦の設定がONでもキングルールを使わない。
 * 5. あそびかたの「CPU対戦」：キングルールのページ（はみ出さない・ふりがなON／OFF）。勝ち抜きバトルのページは STAGE EX が出てから。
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
// KING=off：比べるために、同じ確認をキングルールOFFで行う（対戦画面の部分だけ）
const KING = process.env.KING !== 'off';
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
    await page.waitForSelector('#screen-setup.is-active .king-row .king-switch');
    const m = () => page.evaluate(() => {
      const row = document.querySelector('#setup-king'); const R = (e) => e.getBoundingClientRect();
      row.scrollIntoView({ block: 'center' });
      const r = R(row); const kids = Array.from(row.children).map(R);
      const label = row.querySelector('.king-label'); const lr = R(label);
      const diff = R(document.querySelector('#setup-difficulty'));
      const bad = [];
      if (kids.length !== 3) bad.push('部品の数 ' + kids.length);
      const mid = (k) => (k.top + k.bottom) / 2;
      if (kids.some((k) => Math.abs(mid(k) - mid(r)) > 4)) bad.push('1行でない');
      for (let i = 1; i < kids.length; i++) if (kids[i].left < kids[i - 1].right - 1) bad.push('横に並んでいない');
      if (lr.height > 34 || label.scrollWidth > label.clientWidth + 1) bad.push('ラベルが折り返し・切れ');
      if (r.left < 0 || r.right > innerWidth + 0.5) bad.push('横にはみ出し');
      if (r.top < diff.bottom - 1) bad.push('ルールのボタンの下にない');
      if (Math.abs(r.left - diff.left) > 1 || Math.abs(r.right - diff.right) > 1) bad.push('ルールのボタンと幅がちがう');
      const sw = row.querySelector('.king-switch'); const help = row.querySelector('.king-help-btn');
      if (R(sw).height < 40 || R(help).width < 32) bad.push('押しにくい大きさ');
      return { bad, on: sw.getAttribute('aria-checked'), text: sw.textContent.trim(), h: Math.round(r.height) };
    });
    let r = await m();
    check(!r.bad.length, L + mode + ' キングルールの行 ' + r.bad.join('・') + ' 高さ' + r.h);
    check(r.on === 'false' && r.text === 'OFF', L + mode + ' 既定は OFF ' + r.on + r.text);
    if (size[0] === 375 && size[1] === 517 && furigana) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-king-setup-${mode}.png`) }); }
    await page.click('#setup-king .king-switch');
    r = await m();
    check(r.on === 'true' && r.text === 'ON' && !r.bad.length, L + mode + ' ON に切り替え ' + r.on + r.text + r.bad.join('・'));
    check(await page.evaluate((md) => S4.App.modeSettings[md].kingRule === true, mode), L + mode + ' 設定に反映');
    // 説明のポップアップ
    await page.click('#setup-king .king-help-btn');
    // 画面写真は開いたときのまま（下の確認で「とじる」までスクロールする前）
    if (size[0] === 375 && size[1] === 517 && furigana && mode === 'cpu') { await page.waitForTimeout(400); await page.screenshot({ path: path.join(outDir, `${engineName}-king-help.png`) }); }
    const pop = await page.evaluate(() => {
      const box = document.querySelector('#modal:not([hidden]) .king-help-box'); if (!box) return { shown: false };
      const R = (e) => e.getBoundingClientRect(); const b = R(box); const bad = [];
      if (b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5) bad.push('画面からはみ出し');
      const top = box.scrollTop; // 開いたときは見出しから（スクロールしていない）
      if (top > 1) bad.push('開いたときにスクロールしている');
      const btn = box.querySelector('.btn'); btn.scrollIntoView({ block: 'nearest' }); const c = R(btn);
      if (c.top < b.top - 1 || c.bottom > b.bottom + 1) bad.push('とじるが見えない');
      if (Array.from(box.querySelectorAll('li, p, h3')).some((e) => e.scrollWidth > e.clientWidth + 1)) bad.push('横に切れる');
      const text = box.textContent.replace(/\s+/g, '');
      return { shown: true, bad, items: box.querySelectorAll('li').length, scroll: box.scrollHeight > box.clientHeight + 1, three: /3つ/.test(text), title: box.querySelector('h3').textContent.trim(), ruby: box.querySelectorAll('rt').length };
    });
    check(pop.shown && !pop.bad.length && pop.items === 3 && pop.three && /キングルール/.test(pop.title), L + mode + ' 説明のポップアップ ' + JSON.stringify(pop));
    check(furigana ? pop.ruby > 0 : true, L + mode + ' 説明にふりがな ' + pop.ruby);
    if (pop.scroll) console.log('    （参考）' + L + mode + ' 説明はスクロールして読む');
    await page.click('#modal .king-help-box .btn');
    check(await page.evaluate(() => document.getElementById('modal').hidden && document.activeElement && document.activeElement.classList.contains('king-help-btn')), L + mode + ' 閉じて「？」に戻る');
    // 保存：対戦を始めると保存され、もう一方のモードには影響しない
    await page.click('#setup-start');
    await page.waitForTimeout(200);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('secret4.settings.v1')));
    check(saved[mode === 'cpu' ? 'lastCpuKingRule' : 'lastKingRule'] === true, L + mode + ' 保存 ' + JSON.stringify([saved.lastCpuKingRule, saved.lastKingRule]));
    await page.evaluate(() => S4.App.goTitle());
    await page.waitForSelector('#screen-title.is-active');
  }
  // 再読み込み後も ON のまま
  await page.reload();
  await page.click('[data-menu=cpu]');
  await page.waitForSelector('#screen-setup.is-active .king-switch');
  check(await page.evaluate(() => document.querySelector('#setup-king .king-switch').getAttribute('aria-checked') === 'true'), L + '再読み込み後も ON');
  await page.close();
}

/* ---------------- 2・3. 対戦画面 ---------------- */
async function startBattle(page, mode, count, king) {
  const k = king !== false;
  await page.evaluate(([m, c, k]) => {
    const s = S4.App.modeSettings[m];
    Object.assign(s, { playerCount: c, firstPlayer: 0, kingRule: k });
    if (m === 'versus') s.types = ['human', 'human', 'human', 'human'];
  }, [mode, count, k]);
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
  check(r.rule.kingRule === KING && r.center === n * r.rule.fieldCardsPerPlayer && r.slots.length === r.center, L + '場札の枚数 ' + r.slots.length + '/' + r.center);
  check(r.slots.every(within), L + '場札が画面内');
  check(r.cards.every(within), L + '手札が画面内');
  let ov = 0;
  for (let i = 0; i < r.slots.length; i++) {
    for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) ov++;
    for (const c of r.cards) if (overlap(r.slots[i], c)) ov++;
  }
  check(!ov, L + '場札が重ならない ' + ov);
  let aov = 0;
  for (let i = 0; i < r.areas.length; i++) for (let j = i + 1; j < r.areas.length; j++) if (overlap(r.areas[i], r.areas[j])) aov++;
  check(!aov, L + 'エリアが重ならない');
  check(!r.scroll, L + 'スクロールしない');
  const min = Math.min.apply(null, r.slots.map((s) => Math.min(s.w, s.h)));
  // 320×454 の CPU対戦4人は、キングルールOFFでも 14px（従来どおり）
  check(min >= 14, L + '場札が小さすぎない ' + Math.round(min));
  return Math.round(min);
}

async function battle(browser, size, mode, count) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} ${mode === 'cpu' ? 'CPU対戦' : 'みんなで対戦'} ${count}人 `;
  await startBattle(page, mode, count, KING);
  const minK = await layout(page, L, count);
  if (!KING) { await page.close(); return minK; }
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
  if (count > 2) {
    // 3～4人：K の攻撃の宣言（数字3つ）とバナーが、どの席の向きでも切れない
    const r = await page.evaluate(() => {
      const B = S4.App.battle; const g = B.game; const bad = []; let n = 0;
      const root = B.fx.getBoundingClientRect();
      g.players.forEach((p) => {
        B._banner({ title: 'このカードは 10・9・8 のどれかだ！', kind: 'cpu-declare king', rotation: p.rotation, ms: 60000 });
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
      const def = g.players[1];
      B._showDeclare({ attacker: 0, defender: 1, cardIndex: 0, number: 10, numbers: [10, 9, 8], king: true });
      const tile = B.overlay.declare; const num = tile.querySelector('.dt-num');
      if (num.textContent !== '10・9・8') bad.push('宣言の数字 ' + num.textContent);
      if (num.scrollWidth > tile.clientWidth + 1 || num.getBoundingClientRect().width > tile.getBoundingClientRect().width + 1) bad.push('宣言の数字がはみ出し');
      B._hideDeclare();
      return { bad, n, def: def.name };
    });
    check(r.n === count && !r.bad.length, L + 'K の宣言・バナー ' + r.bad.join('・'));
  }
  if (size[0] === 375 && size[1] === 517 || size[0] === 1180) await page.screenshot({ path: path.join(outDir, `${engineName}-king-battle-${mode}-${count}p-${size.join('x')}.png`) });
  await page.close();
  return minK;
}

/** 人間が K のペアを揃えて、3つの数字で攻撃する（CPU対戦 2人・みんなで対戦 3人） */
async function kingFlow(browser, size, mode, count) {
  const page = await open(browser, size, true);
  const L = `${size.join('×')} ${mode === 'cpu' ? 'CPU対戦' : 'みんなで対戦'} ${count}人 K の操作 `;
  await startBattle(page, mode, count);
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
  check(titles.some((t) => /^GUARD GET！\|最初の攻撃は数字を3つ言える！/.test(t)), L + 'ガードの案内 ' + titles.join(' / '));
  const st = await page.evaluate(() => { const p = S4.App.game.players[0]; const a = S4.App.battle.areas[0]; return { k: p.kingActive, g: p.guardActive, badge: !a.king.hidden && !a.guard.hidden }; });
  check(st.k && st.g && st.badge, L + 'GUARD の横に K ' + JSON.stringify(st));
  // 相手のカードを選ぶ → 数字を3つまで
  await page.click('#battle .hand-card[data-player="1"][data-card="1"]');
  await page.waitForTimeout(200);
  // 数字のパネル：みんなで対戦の2人は手元のエリア、それ以外（CPU対戦・3～4人）は中央の操作ボックス
  const scope = mode === 'versus' && count === 2 ? '#battle .pa[data-player="0"] .attack-panel' : '#battle .co-box .attack-panel';
  const panel = () => page.evaluate((sc) => {
    const p = document.querySelector(sc); const R = (e) => e.getBoundingClientRect();
    const sel = Array.from(p.querySelectorAll('.num-btn.is-selected')).map((b) => +b.dataset.n);
    const box = R(p); const guard = p.querySelector('.ap-guard');
    const bad = [];
    if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) bad.push('パネルがはみ出し');
    if (guard.hidden || !guard.classList.contains('is-king')) bad.push('KING の案内がない');
    if (guard.scrollWidth > guard.clientWidth + 1 && getComputedStyle(guard).overflow !== 'visible') bad.push('案内の文字切れ');
    return { sel, bad, attack: !p.querySelector('.btn-attack').disabled, guide: (document.querySelector('#battle .pa[data-player="0"] .pa-dock .guide') || {}).textContent };
  }, scope);
  for (const n of [2, 5, 7]) { await page.click(`${scope} .num-btn[data-n="${n}"]`); await page.waitForTimeout(60); }
  let p = await panel();
  check(JSON.stringify(p.sel) === '[2,5,7]' && p.attack && !p.bad.length, L + '数字を3つ選ぶ ' + JSON.stringify(p));
  check(/数字を3つまで予想しよう/.test(p.guide || ''), L + '案内「数字を3つまで予想しよう！」 ' + p.guide);
  await page.click(`${scope} .num-btn[data-n="4"]`);
  p = await panel();
  check(JSON.stringify(p.sel) === '[4,5,7]', L + '4つ目で最初の数字が外れる ' + JSON.stringify(p.sel));
  await page.click(`${scope} .num-btn[data-n="5"]`);
  p = await panel();
  check(JSON.stringify(p.sel) === '[4,7]', L + 'もう一度押すと外れる ' + JSON.stringify(p.sel));
  if (size[0] === 375 || size[0] === 1180) await page.screenshot({ path: path.join(outDir, `${engineName}-king-panel-${mode}-${count}p-${size.join('x')}.png`) });
  // 正解（2Pの2枚目）を加えて攻撃
  const v = await page.evaluate(() => S4.App.game.players[1].hand[1].value);
  // 3つ目に正解を加える（正解がすでに選ばれていれば、ほかの数字を加える）
  const third = [4, 7].indexOf(v) < 0 ? v : [1, 2, 3, 5, 6, 8, 9].find((x) => x !== v);
  await page.click(`${scope} .num-btn[data-n="${third}"]`);
  const before = await page.evaluate(() => S4.App.game.publicLog.length);
  await page.click(`${scope} .btn-attack`);
  await page.waitForTimeout(300);
  const res = await page.evaluate((b) => S4.App.game.publicLog.slice(b).find((e) => e.type === 'attack'), before);
  check(res && res.hit && res.king && res.numbers.length === 3 && res.numbers.indexOf(v) >= 0, L + '3つの数字で攻撃成功 ' + JSON.stringify(res));
  await page.close();
}

/* ---------------- 4. 名探偵への道・勝ち抜きバトル ---------------- */
async function otherModes(browser) {
  const page = await open(browser, [1180, 820], true, { lastCpuKingRule: true, lastKingRule: true });
  const r = await page.evaluate(() => {
    const A = S4.App; const out = {};
    out.cpuSetting = A.modeSettings.cpu.kingRule;
    A.startMission(S4.MISSION_STAGES[0]);
    out.mission = A.game.rule.kingRule;
    out.missionCenter = A.game.rule.fieldCardsPerPlayer;
    A.mode = 'gauntlet';
    const s = Object.assign({}, A.modeSettings.cpu, { kingRule: true });
    A.createGame(s, S4.buildLineup(s));
    out.gauntlet = A.game.rule.kingRule;
    A.mode = 'cpu';
    A.createGame(s, S4.buildLineup(s));
    out.cpu = A.game.rule.kingRule;
    A.endBattle();
    return out;
  });
  check(r.cpuSetting === true && r.mission === false && r.gauntlet === false && r.cpu === true, '名探偵への道・勝ち抜きバトルではキングルールを使わない ' + JSON.stringify(r));
  await page.close();
}

/* ---------------- 5. あそびかた ---------------- */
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
  check(menu.count === (shown ? '4ページ' : '3ページ'), L + '項目一覧のページ数 ' + menu.count);
  check(/キングルール/.test(menu.desc) && /勝ち抜きバトル/.test(menu.desc) === shown, L + '項目一覧の説明 ' + menu.desc);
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
      return { title: c.textContent, page: document.getElementById('howto-page').textContent, bad: bad.slice(0, 4) };
    });
    titles.push(r.title);
    check(!r.bad.length, L + r.title + ' はみ出し ' + JSON.stringify(r.bad));
    if (r.title === 'キングルール') {
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(outDir, engineName + '-howto-king-' + size.join('x') + (furigana ? '' : '-off') + '.png'), fullPage: false });
    }
    const pg = r.page.split('/').map(Number);
    if (pg[0] === pg[1]) break;
    await page.click('#howto-next');
  }
  const want = ['CPU対戦・混合対戦', 'CPUの強さ・設定', 'キングルール'].concat(shown ? ['勝ち抜きバトル'] : []);
  check(JSON.stringify(titles) === JSON.stringify(want), L + 'ページ ' + JSON.stringify(titles));
  // 最後のページから「次の項目」で名探偵への道へ進める
  check((await page.textContent('#howto-next')) === '次の項目 ▶', L + '最後のページは「次の項目」');
  await page.close();
}

(async function run() {
  const browser = await (engineName === 'webkit' ? webkit : chromium).launch();
  const t0 = Date.now();
  if (KING) {
    console.log('[1] 対戦設定');
    for (const size of SETUP_SIZES) for (const f of [true, false]) await setup(browser, size, f);
  }
  console.log('[2] 対戦画面（キングルール' + (KING ? 'ON' : 'OFF・比較用') + '）');
  const mins = {};
  for (const size of BATTLE_SIZES) {
    for (const [mode, count] of [['cpu', 2], ['cpu', 3], ['cpu', 4], ['versus', 2], ['versus', 3], ['versus', 4]]) {
      mins[size.join('×') + ' ' + mode + count] = await battle(browser, size, mode, count);
    }
  }
  console.log('    場札の最小の大きさ(px)：' + Object.keys(mins).map((k) => k + '=' + mins[k]).join(' '));
  if (!KING) { await browser.close(); console.log(`\n${engineName}（OFF）: ${checks - failures}/${checks} 成功`); process.exit(failures ? 1 : 0); }
  console.log('[3] K のペアと3つの数字');
  for (const size of [[375, 517], [390, 844], [844, 390], [1180, 820]]) {
    await kingFlow(browser, size, 'cpu', 2);
    await kingFlow(browser, size, 'versus', 3);
  }
  console.log('[4] ほかのモード');
  await otherModes(browser);
  console.log('[5] あそびかた');
  for (const size of [[320, 454], [375, 517], [390, 844], [844, 390], [1180, 820]]) {
    for (const f of [true, false]) await howto(browser, size, f, 'はじめて');
  }
  for (const st of ['STAGE 17まで', 'EXが出た', 'EXクリア']) await howto(browser, [390, 844], true, st);
  await browser.close();
  console.log(`\n${engineName}: ${checks - failures}/${checks} 成功（${Math.round((Date.now() - t0) / 1000)}秒）`);
  process.exit(failures ? 1 : 0);
})();
