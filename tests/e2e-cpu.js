/* SECRET 4 - CPU対戦・人間とCPUの混合対戦のブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-cpu.js [webkit|chromium] [出力フォルダ]
 *   （E2E_ONLY=ipad-portrait,pc のように指定すると、対象の画面サイズを絞れる）
 *
 * 構成：人間1＋CPU1／人間1＋CPU2／人間1＋味方CPU1＋敵CPU2（タッグ戦）（CPU対戦）、
 * 人間2＋CPU1（個人戦）／人間2＋CPU2（タッグ戦：人間どうしが同じチーム・別のチーム）／人間3＋CPU1（タッグ戦）（みんなで対戦）
 * を5種類の画面サイズで、人間の操作は実際にクリックして最後まで対戦する。
 * Ver.2.0.0：対戦形式の表示、タッグ戦のチーム表示（味方CPU／敵CPU）、チーム単位の手札選択と味方の手札の表示、
 * 人間1人のときの場札の列の並び（CPUの列が上・自分の列が下、タッグ戦は敵チームが上）とチームバー、
 * 神経衰弱の合法性（選べない場札をタップしても変化しない・案内）、味方を攻撃できないこと、SUPPORT MODE、
 * タッグ戦の観戦の案内（残りのCPUが対戦を続けています。）、チームの勝敗（勝利演出・リザルト）も確認する。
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
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

const ONLY = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null; // 確認用：対象の画面サイズを絞る
const VIEWPORTS_ALL = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, shots: true },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, shots: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
  { name: 'pc', width: 1440, height: 900, touch: false, shots: true }
];
const VIEWPORTS = ONLY ? VIEWPORTS_ALL.filter((v) => ONLY.indexOf(v.name) >= 0) : VIEWPORTS_ALL;
// mode: cpu = CPU対戦 / versus = みんなで対戦（types: 2P～の種類）
const CONFIGS = [
  { key: 'h1c1', mode: 'cpu', n: 2, humans: 1, diff: 'basic', levels: ['1'] },
  { key: 'h1c2', mode: 'cpu', n: 3, humans: 1, diff: 'beginner', levels: ['2', '5'] },
  { key: 'h1c3', mode: 'cpu', n: 4, humans: 1, diff: 'basic', levels: ['3', '4', 'MAX'] }, // タッグ戦：3Pが味方CPU
  { key: 'h2c1', mode: 'versus', n: 3, humans: 2, diff: 'basic', types: ['human', 'cpu'], levels: [null, '3'] },
  { key: 'h2c2', mode: 'versus', n: 4, humans: 2, diff: 'beginner', types: ['cpu', 'human', 'cpu'], levels: ['5', null, '1'] }, // 人間（1P・3P）が同じチーム
  { key: 'h2c2d', mode: 'versus', n: 4, humans: 2, diff: 'basic', types: ['human', 'cpu', 'cpu'], levels: [null, '2', '4'] }, // 人間（1P・2P）が別のチーム
  { key: 'h3c1', mode: 'versus', n: 4, humans: 3, diff: 'basic', types: ['human', 'human', 'cpu'], levels: [null, null, 'MAX'] }
];
const ROT = { 2: [0, 180], 3: [0, 180, 90], 4: [0, 90, 180, 270] };
const SUITS = { 2: ['spade', 'heart'], 3: ['spade', 'heart', 'diamond'], 4: ['spade', 'heart', 'club', 'diamond'] };
const SYMBOL = { spade: '♠', heart: '♥', club: '♣', diamond: '♦' };
const PER = { 2: { beginner: 4, basic: 6 }, 3: { beginner: 4, basic: 5 }, 4: { beginner: 4, basic: 5 } };
const TEAM_OF = ['black', 'red', 'black', 'red'];
const TEAM_LABEL = { black: 'BLACK TEAM', red: 'RED TEAM' };
const BTYPE_LABEL = { 2: '1対1の推理バトル', 3: '三つ巴の推理バトル', 4: '2対2のタッグバトル' };
const SAME_HINT = { duel: '同じ列の場札はえらべません。', free: '同じマークの場札はえらべません。', tag: '同じチームの場札はえらべません。' };
const isTag = (cfg) => cfg.n === 4;
/** 種類（人間／CPU）の並び */
const typesOf = (cfg) => [0, 1, 2, 3].slice(0, cfg.n).map((i) => (i === 0 ? 'human' : cfg.types ? cfg.types[i - 1] : 'cpu'));
/** 手札を選ぶ人間の順番（タッグ戦：BLACK の人間 → RED の人間） */
const humanOrder = (cfg) => (isTag(cfg) ? [0, 2, 1, 3] : [0, 1, 2]).filter((i) => i < cfg.n && typesOf(cfg)[i] === 'human');

let failures = 0;
const spectateSeen = {};
let checks = 0;
const printed = new Set(); // 同じ内容の失敗は1回だけ表示する（件数には含める）
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    if (!printed.has(msg)) console.log('    FAIL: ' + msg);
    printed.add(msg);
  }
}

/**
 * 対戦画面のボタン・カードをタップする（target はセレクタまたは Locator）。中心が他の要素に隠れている
 * （または画面外の）場合は「タップできない」として失敗を記録し、要素に直接クリックを送って対戦を続ける。
 */
async function tapSafe(page, target, label) {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  const probe = () => loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && (hit === el || el.contains(hit))) return null;
    const pa = el.closest('.pa');
    const what = el.classList.contains('slot') ? 'field card' : el.classList.contains('hand-card') ? 'hand card' : (el.dataset.action || el.className);
    return (pa ? 'P' + (+pa.dataset.player + 1) + ' ' : '') + what + ' ' + (hit ? 'covered by ' + (hit.closest('.pa') ? 'P' + (+hit.closest('.pa').dataset.player + 1) + ' area' : hit.className) : 'off-screen');
  });
  // 表示アニメーション（操作ボックスの拡大表示など）の途中は隠れて見えることがあるため、少し待って再確認する
  let where = await probe();
  for (let i = 0; where && i < 6; i++) {
    await page.waitForTimeout(150);
    where = await probe();
  }
  if (!where) return loc.click();
  check(false, `${label || ''}${await page.evaluate(() => innerWidth + 'x' + innerHeight)} tap target reachable (${where})`);
  return loc.dispatchEvent('click');
}

const fast = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 200, PAIR_SHOW_MS: 120, FLIP_MS: 100, BATTLE_START_MS: 120,
    TURN_BANNER_MS: 100, BANNER_MS: 100, GUARD_BANNER_MS: 120, COMBO_BANNER_MS: 100, PENALTY_RESULT_MS: 100,
    WIN_BUTTON_DELAY_MS: 150, DECLARE_MS: 150, ELIMINATED_MS: 150, CLIMAX_MS: 150 });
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

/**
 * 神経衰弱の2枚目：選べない場札（1枚目と同じ列／タッグ戦は同じチーム）は減光し、タップしても状態は変わらず案内が出る。
 * 2枚目として選べる列だけを枠線で強調する。
 */
async function probeIllegal(page, label) {
  const st = await G(page, () => {
    const g = S4.App.game;
    const s = g.turn.firstSlot;
    const c = g.center;
    const cand = c.filter((x, i) => x.card && !x.faceUp && i !== s && g.slotGroup(x) === g.slotGroup(c[s]));
    const same = (cand.find((x) => x.ownerId !== c[s].ownerId) || cand[0] || {}).index;
    const rows = g.players.map((p) => {
      const row = document.querySelector(`.field-row[data-owner="${p.id}"]`);
      const exp = c.some((x) => x.ownerId === p.id && x.card && !x.faceUp && g.slotGroup(x) !== g.slotGroup(c[s]));
      return !!row && row.classList.contains('is-legal-row') === exp;
    });
    return { same: same == null ? -1 : same, bt: g.rule.battleType, rows, dim: same == null ? null : document.querySelector(`.slot[data-slot="${same}"]`).classList.contains('is-dim') };
  });
  check(st.rows.every((x) => x), label + 'legal rows highlighted in memory_second ' + st.rows);
  if (st.same < 0) return false;
  check(st.dim, label + 'same-group slot dimmed');
  await page.locator(`.slot[data-slot="${st.same}"]`).click({ force: true });
  check(await G(page, () => S4.App.game.phase === 'memory_second' && S4.App.game.center.filter((x) => x.faceUp && !x.matched).length === 1), label + 'tap on same-group slot changes nothing');
  const hint = await G(page, () => Array.from(document.querySelectorAll('.field-hint')).map((e) => e.textContent));
  check(hint.length === 1 && hint[0] === SAME_HINT[st.bt], label + 'hint for same-group slot: ' + hint);
  return true;
}

/** 人間の1操作。style 'play'：普通に遊ぶ／'lose'：わざと外して早く脱落する（観戦のテスト用） */
async function humanMove(page, ph, style, ctx) {
  ctx = ctx || {};
  if (ph === 'memory_second' && !ctx.probed && ctx.label) ctx.probed = await probeIllegal(page, ctx.label);
  if (ph === 'attack_target' && ctx.tag && !ctx.mateChecked) {
    // タッグ戦：味方のカードは攻撃できない
    const mate = await G(page, () => {
      const g = S4.App.game;
      const me = g.currentPlayerIndex;
      const p = g.players.find((x) => x.id !== me && g.isTeammate(me, x.id) && !x.eliminated);
      if (!p) return null;
      const ci = p.hand.findIndex((c) => !c.revealed);
      return { id: p.id, ci, can: g.canTarget(p.id, ci), ui: document.querySelectorAll(`.hand-card.is-targetable[data-player="${p.id}"]`).length };
    });
    if (mate) {
      ctx.mateChecked = true;
      check(!mate.can && mate.ui === 0, ctx.label + 'teammate not targetable (engine/UI)');
      await page.locator(`.hand-card[data-player="${mate.id}"][data-card="${mate.ci}"]`).click({ force: true });
      check((await G(page, () => S4.App.game.phase)) === 'attack_target', ctx.label + 'tap on teammate card ignored');
    }
  }
  if (ph === 'memory_first' || ph === 'memory_second') {
    const n = await page.locator('.slot.is-selectable').count();
    await tapSafe(page, page.locator('.slot.is-selectable').nth(Math.floor(Math.random() * n)), ctx.label);
  } else if (ph === 'attack_target') {
    const cards = page.locator('.hand-card.is-targetable');
    const n = await cards.count();
    const el = cards.nth(Math.floor(Math.random() * n));
    const pc = await el.evaluate((e) => [+e.dataset.player, +e.dataset.card]);
    await tapSafe(page, el, ctx.label);
    // 数字：'lose' は必ず外れる数字、'play' は半分の確率で正解（テスト用に正解を参照）
    const truth = await G(page, (a) => S4.App.game.players[a[0]].hand[a[1]].value, pc);
    const max = await G(page, () => S4.App.game.rule.maxNumber);
    let num = truth;
    if (style === 'lose' || Math.random() < 0.5) num = truth === 1 ? 2 : truth - 1;
    if (num > max) num = 1;
    await tapSafe(page, '.co-box .num-btn[data-n="' + num + '"]', ctx.label);
    await tapSafe(page, '.co-box .btn-attack', ctx.label);
  } else if (ph === 'combo_choice') {
    await tapSafe(page, Math.random() < 0.5 ? '[data-action="continue"]' : '[data-action="endturn"]', ctx.label);
  } else if (ph === 'penalty_select') {
    await tapSafe(page, '.hand-card.is-penalty-selectable', ctx.label);
    await tapSafe(page, '[data-action="penalty"]', ctx.label);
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
        wide: el.classList.contains('al-wide'),
        tall: el.classList.contains('al-tall'),
        side: el.classList.contains('al-side'),
        dock: rect(el.querySelector('.pa-dock')),
        hand: rect(el.querySelector('.pa-hand')),
        lv: (el.querySelector('.pa-lv') || {}).textContent || ''
      })),
      center: rect(document.querySelector('.center-area')),
      slots: Array.from(document.querySelectorAll('.slot')).map((el) => Object.assign(rect(el), { owner: +el.dataset.owner, col: +el.dataset.column })),
      cards: Array.from(document.querySelectorAll('.hand-card')).map((el) => Object.assign(rect(el), { p: +el.dataset.player, c: +el.dataset.card })),
      // 場札の列（人間1人：中央の .field-grid／人間2人以上：各エリアの中）
      rows: Array.from(document.querySelectorAll('.field-row')).map((el) => Object.assign(rect(el), {
        owner: +el.dataset.owner,
        inGrid: !!el.closest('.center-area .field-grid'),
        area: el.closest('.pa') ? +el.closest('.pa').dataset.player : null,
        name: (el.querySelector('.fr-name') || {}).textContent || null,
        suit: (el.querySelector('.fr-suit') || {}).textContent
      })),
      backs: Array.from(document.querySelectorAll('.slot .card-back')).map((el) => ({ owner: +el.closest('.slot').dataset.owner, suit: el.dataset.suit })),
      teamBar: Array.from(document.querySelectorAll('.team-bar .tb-team')).map((el) => ({ team: el.dataset.team, mine: el.classList.contains('is-mine'), rest: !!el.querySelector('.tb-rest'), alive: el.querySelector('.tb-alive').textContent })),
      squareCards: document.querySelectorAll('.slot .card.square').length,
      cls: document.getElementById('battle').className,
      rule: { per: g.rule.fieldCardsPerPlayer, total: g.rule.fieldCardCount, bt: g.rule.battleType },
      players: g.players.map((p) => ({ type: p.type, level: p.level, name: p.name, rotation: p.rotation, locked: p.handLocked, team: p.teamId }))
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
  // 場札：プレイヤー（マーク）ごとの列。1列の枚数＝最大の数字−4、裏面に所属のマーク
  const per = PER[cfg.n][cfg.diff];
  check(r.rule.per === per && r.rule.total === per * cfg.n && r.slots.length === per * cfg.n, label + `field ${r.slots.length} cards (${per} per player)`);
  check(r.rows.length === cfg.n && r.rows.every((row) => row.suit === SYMBOL[SUITS[cfg.n][row.owner]]), label + 'one field row per player with its suit');
  check(r.backs.length === r.slots.length && r.backs.every((b) => b.suit === SUITS[cfg.n][b.owner]), label + 'field backs show owner suit');
  let sov = false;
  for (let i = 0; i < r.slots.length; i++) for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) sov = true;
  check(!sov, label + 'field slots do not overlap');
  if (cfg.humans === 1) {
    // 列内の順番は列番号どおり（人間1人：全員0°なので左→右）
    for (let p = 0; p < cfg.n; p++) {
      const s = r.slots.filter((x) => x.owner === p).sort((a, b) => a.col - b.col);
      check(s.every((x, i) => i === 0 || x.l > s[i - 1].l), label + `P${p + 1} field row in column order`);
    }
  }
  check(!/\blay-(wide|tall)\b/.test(r.cls), label + 'no old lay-wide/lay-tall class');
  // CPUのエリア：レベル表示なし・MENUなし／人間のエリア：MENUあり
  r.areas.forEach((a) => {
    if (a.type === 'cpu') {
      check(a.lv === '', label + 'no CPU level badge P' + (a.p + 1) + ' ' + a.lv);
      check(a.menus === 0, label + 'no MENU on CPU area P' + (a.p + 1));
    } else {
      check(a.menus === 1, label + 'MENU on human area P' + (a.p + 1));
    }
  });
  if (cfg.humans === 1) {
    check(/\bsolo\b/.test(r.cls) && !/\bfield-in-areas\b/.test(r.cls), label + 'solo layout');
    check(r.areas.every((a) => matrixDeg(a.t2) === 0), label + 'all areas 0deg (solo)');
    check(r.squareCards === 0, label + 'center cards are normal (not square) in solo');
    // 各エリアの並べ方は wide／tall／side のどれか1つ。side は案内・セリフの欄が手札の右（エリアの中）
    check(r.areas.every((a) => (a.wide ? 1 : 0) + (a.tall ? 1 : 0) + (a.side ? 1 : 0) === 1), label + 'each area exactly one of al-wide / al-tall / al-side');
    check(r.areas.every((a) => !a.side || (a.dock.l >= a.hand.r - 1 && a.dock.r <= a.r + 1 && a.dock.t >= a.t - 1 && a.dock.b <= a.b + 1 && a.dock.w >= 60)), label + 'side areas: dock right of hand, inside area ' + JSON.stringify(r.areas.filter((a) => a.side).map((a) => [a.p, a.hand.r, a.dock.l, a.dock.w])));
    // 場札はすべて中央の .field-grid（CPUの列が上、自分の列が一番下。タッグ戦は敵チームの列が上）
    check(r.rows.every((row) => row.inGrid && row.area === null), label + 'all field rows in the centre grid (solo)');
    const mine = r.rows.find((row) => row.owner === 0);
    check(r.rows.every((row) => row.name === null && !!row.suit), label + 'field rows show only the suit (no name)');
    check(!!mine && r.rows.every((row) => row.owner === 0 || row.t <= mine.t + 1), label + 'own field row at the bottom');
    const me = r.areas.find((a) => a.p === 0);
    if (isTag(cfg)) {
      const enemyRows = r.rows.filter((row) => TEAM_OF[row.owner] === 'red');
      const allyRows = r.rows.filter((row) => TEAM_OF[row.owner] === 'black');
      check(enemyRows.every((e) => allyRows.every((a) => e.b <= a.t + 1)), label + 'enemy rows above own team rows');
      // チームバー：敵チームが先（上・左）、自分のチームに is-mine
      const tb = r.teamBar.map((t) => t.team + ':' + t.mine).join();
      check(tb === 'red:false,black:true', label + 'team bar (enemy first, own team marked) ' + tb);
      check(r.teamBar.every((t) => !t.rest && /^生存[012]人$/.test(t.alive)), label + 'team bar: no remaining count, alive ' + JSON.stringify(r.teamBar));
      // エリア：敵チームは中央より上、自分と味方は中央より下
      check(r.areas.every((a) => (TEAM_OF[a.p] === 'red' ? a.b <= r.center.t + 1 : a.t >= r.center.b - 1)), label + 'enemy areas above centre, own team below');
    } else {
      check(r.teamBar.length === 0, label + 'no team bar (not tag)');
      // 人間（1P）が一番下
      check(r.areas.every((a) => a.p === 0 || a.b <= me.t + 1), label + 'human area at bottom');
    }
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
    check(r.areas.every((a) => a.wide !== a.tall), label + 'each area al-wide or al-tall');
    // 3～4人の対人戦：場札の列はそれぞれのエリアの中（正方形カード）
    check(/\bfield-in-areas\b/.test(r.cls), label + 'field-in-areas layout');
    check(r.rows.every((row) => row.area === row.owner && !row.inGrid), label + 'each field row inside its owner area');
    check(r.squareCards === r.slots.length, label + 'square field cards (seat layout)');
    check(r.teamBar.length === 0, label + 'no team bar (2+ humans)');
  }
}

/** 対戦設定を行って開始する */
async function setup(page, cfg, label) {
  await page.locator('.title-btn[data-menu="' + cfg.mode + '"]').click();
  await page.waitForSelector('#screen-setup.is-active');
  check((await page.locator('#setup-title').textContent()) === (cfg.mode === 'cpu' ? 'CPU対戦 設定' : '対戦設定'), label + 'setup title');
  const btypes = await G(page, () => Array.from(document.querySelectorAll('.seg-count')).map((b) => b.dataset.count + ':' + (b.querySelector('.seg-btype') || {}).textContent));
  check(btypes.join() === [2, 3, 4].map((n) => n + ':' + BTYPE_LABEL[n]).join(), label + 'count buttons show battle types ' + btypes);
  await page.locator(`.seg-count[data-count="${cfg.n}"]`).click();
  await page.locator(`#setup-difficulty [data-difficulty="${cfg.diff}"]`).click();
  if (cfg.mode === 'versus') {
    check((await page.locator('.player-row[data-player="0"] .type-btn').allTextContents()).join() === '人間,観戦モード', label + '1P type: human / watch');
    check(await page.locator('.player-row[data-player="0"] .type-btn[data-type="human"]').evaluate((b) => b.classList.contains('is-selected')), label + '1P human by default');
    for (let i = 1; i < cfg.n; i++) {
      await page.locator(`.player-row[data-player="${i}"] .type-btn[data-type="${cfg.types[i - 1]}"]`).click();
    }
  } else {
    check((await page.locator('.seg-type').count()) === 0, label + 'no type toggles in CPU mode');
  }
  // CPUのレベル：CPUの行にだけ表示、初期値 Lv.3
  const cpuRows = await page.locator('.player-row.is-cpu').count();
  check(cpuRows === cfg.n - cfg.humans, label + 'cpu rows ' + cpuRows);
  check((await page.locator('.player-row:not(.is-cpu) .cpu-pick').count()) === 0, label + 'no level for humans');
  check((await page.locator('.name-input').count()) === cfg.humans, label + 'name inputs = humans');
  for (let i = 1; i < cfg.n; i++) {
    const lv = cfg.levels[i - 1];
    if (lv) { await page.locator(`.player-row[data-player="${i}"] .cpu-pick`).click(); await page.locator(`.cpu-pick-item[data-level="${lv}"]`).click(); await page.locator('.cpu-pick-ok').click(); }
  }
  const cpus = cfg.n - cfg.humans;
  // 第4段階：CPUの名前はキャラクター名（同じキャラクターが複数なら①②③）
  // タッグ戦は行がチーム順（1P・3P／2P・4P）に並ぶため、プレイヤー番号順に読む
  const cpuNames = await G(page, () => Array.from(document.querySelectorAll('.player-row.is-cpu'))
    .sort((a, b) => a.dataset.player - b.dataset.player).map((r) => r.querySelector('.cpu-name .cn-text').textContent));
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
  // タッグ戦：BLACK TEAM VS RED TEAM。CPU対戦では CPU に 味方CPU／敵CPU
  const tm = await G(page, () => ({
    heads: Array.from(document.querySelectorAll('#setup-names .team-head')).map((e) => e.querySelector('b').textContent),
    vs: document.querySelectorAll('#setup-names .team-vs').length,
    rows: Array.from(document.querySelectorAll('#setup-names .player-row')).map((e) => e.dataset.player + ':' + e.dataset.team),
    roles: Array.from(document.querySelectorAll('.player-row')).map((e) => e.dataset.player + ':' + ((e.querySelector('.role-tag') || {}).textContent || ''))
  }));
  if (isTag(cfg)) {
    check(tm.heads.join() === 'BLACK TEAM,RED TEAM' && tm.vs === 1, label + 'team heads ' + tm.heads + ' vs ' + tm.vs);
    check(tm.rows.join() === '0:black,2:black,1:red,3:red', label + 'rows grouped by team ' + tm.rows);
    const expRoles = cfg.mode === 'cpu' ? '0:,2:味方CPU,1:相手CPU,3:相手CPU' : '0:,2:,1:,3:';
    check(tm.roles.join() === expRoles, label + 'role tags ' + tm.roles);
  } else {
    check(tm.heads.length === 0 && tm.vs === 0 && tm.roles.every((x) => /:$/.test(x)), label + 'no team heads / role tags (not tag)');
  }
  await page.locator('#setup-first .seg-btn').nth(0).click();
}

/** 手札選択（人間のみ）。CPUの手札が先に確定していることを確認 */
async function chooseHands(page, cfg, label) {
  const order = humanOrder(cfg);
  const types = typesOf(cfg);
  for (let k = 0; k < cfg.humans; k++) {
    const pid = order[k];
    if (cfg.humans > 1) {
      await page.waitForSelector('#screen-pass.is-active');
      if (k === 0) check((await page.locator('#screen-pass .pass-warn').count()) === 1, label + 'pass screen for humans');
      const ps = await G(page, () => ({ name: document.querySelector('.pass-name').textContent, team: (document.querySelector('.pass-team') || {}).textContent || null }));
      const pname = await G(page, (i) => S4.App.game.players[i].name, pid);
      check(ps.name === pname, label + `hand order: step ${k + 1} is P${pid + 1} (${ps.name})`);
      if (isTag(cfg)) {
        const first = k === 0 || TEAM_OF[order[k - 1]] !== TEAM_OF[pid];
        const exp = TEAM_LABEL[TEAM_OF[pid]] + (first ? ' の作戦タイム' : '：味方に交代');
        check(ps.team === exp, label + `pass team "${ps.team}" (expected "${exp}")`);
      } else {
        check(ps.team === null, label + 'no team on pass screen');
      }
      await page.locator('#screen-pass .btn-gold').click();
    }
    await page.waitForSelector('#screen-hand.is-active');
    // タッグ戦の作戦タイム：確定済みの味方（CPU、または先に選んだ人間）の手札だけを表示。敵の手札は表示しない
    const ally = await G(page, () => {
      const el = document.querySelector('.hs-ally');
      return {
        n: document.querySelectorAll('.hs-ally').length,
        pending: !!el && el.classList.contains('is-pending'),
        name: el && el.querySelector('.hs-ally-name') ? el.querySelector('.hs-ally-name').textContent : null,
        cards: el && el.querySelector('.hs-ally-cards') ? el.querySelector('.hs-ally-cards').textContent : null
      };
    });
    if (isTag(cfg)) {
      const mate = (pid + 2) % 4;
      const known = types[mate] === 'cpu' || order.indexOf(mate) < k;
      const info = await G(page, (m) => {
        const p = S4.App.game.players[m];
        return { name: p.name, symbol: p.symbol, values: p.hand.map((c) => c.value), enemyNames: S4.App.game.players.filter((q) => q.teamId !== p.teamId).map((q) => q.name) };
      }, mate);
      check(ally.n === 1, label + `P${pid + 1}: one ally box`);
      if (known) {
        const exp = (types[mate] === 'cpu' ? '味方CPU：' : '味方：') + info.name;
        check(!ally.pending && ally.name === exp, label + `P${pid + 1}: ally shown "${ally.name}" (expected "${exp}")`);
        check(ally.cards === info.symbol + ' ' + info.values.join('・'), label + `P${pid + 1}: ally hand ${ally.cards}`);
      } else {
        check(ally.pending && !ally.cards, label + `P${pid + 1}: ally not fixed yet -> pending note`);
      }
      const txt = await G(page, () => document.getElementById('screen-hand').textContent);
      check(info.enemyNames.every((n) => txt.indexOf('味方CPU：' + n) < 0 && txt.indexOf('味方：' + n) < 0), label + `P${pid + 1}: no enemy hand shown`);
    } else {
      check(ally.n === 0, label + 'no ally box (not tag)');
    }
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

const specInfo = { support: false };
async function playGame(page, cfg, label, vp, opts) {
  opts = opts || {};
  let shot = false;
  let cpuChecked = false;
  let pauseChecked = false;
  let resized = false;
  let specResult = null;
  const mctx = { label, tag: isTag(cfg) };
  for (let it = 0; it < 600; it++) {
    const st = await waitTurn(page);
    if (!st.battle) break;
    if (st.spec) {
      // タッグ戦：味方CPUが生存しているので勝敗は未確定（案内）。脱落した人間は SUPPORT MODE
      const sp = await G(page, () => ({
        tag: (document.querySelector('.spectate-box .spec-tag') || {}).textContent || null,
        q: (document.querySelector('.spectate-box .spec-q') || {}).textContent,
        cheer: (document.querySelector('.spectate-box .spec-cheer') || {}).textContent || null,
        boxText: (document.querySelector('.spectate-box') || {}).textContent || '',
        choices: Array.from(document.querySelectorAll('.spectate-box [data-choice]')).map((b) => b.dataset.choice).join(),
        docks: S4.App.game.players.filter((p) => p.type === 'human').map((p) => ({
          id: p.id, out: p.eliminated,
          mate: S4.App.game.players.some((q) => q.id !== p.id && S4.App.game.isTeammate(p.id, q.id) && !q.eliminated),
          text: document.querySelector(`.pa[data-player="${p.id}"] .pa-dock`).textContent
        }))
      }));
      check(sp.choices === 'watch,skip,again', label + 'spectate choices ' + sp.choices);
      check(sp.docks.every((d) => d.out), label + 'spectate only after all humans are out');
      if (isTag(cfg)) {
        check(sp.tag === '残りのCPUが対戦を続けています。' && sp.q === 'チームの勝敗が決まるまでどうしますか？', label + 'tag spectate message: ' + sp.tag + ' / ' + sp.q);
        // Ver.2.0.1：人間の脱落だけでは DEFEAT にせず、味方の応援を案内する
        check(sp.cheer === 'まだ勝負は終わっていない！味方の探偵を応援しよう！' && !/DEFEAT/.test(sp.boxText), label + 'tag spectate cheer text: ' + sp.cheer);
        const sup = sp.docks.filter((d) => d.mate);
        check(sup.length >= 1 && sup.every((d) => d.text.indexOf('SUPPORT MODE') >= 0 && d.text.indexOf('参謀として味方をサポートしよう！') >= 0), label + 'SUPPORT MODE for eliminated human with living teammate ' + JSON.stringify(sp.docks));
        specInfo.support = true;
      } else {
        check(sp.tag === null && sp.q === '残りのCPUどうしの対戦をどうしますか？' && sp.cheer === null, label + 'free spectate message: ' + sp.q);
      }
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
    await humanMove(page, st.ph, opts.style || 'play', mctx);
    // タッグ戦：人間が脱落しても味方が生存していれば SUPPORT MODE（人間の操作待ちの間に確認）
    if (isTag(cfg) && !mctx.supportChecked) {
      const d = await G(page, () => {
        const g = S4.App.game;
        if (!g || g.phase === 'game_over') return null;
        const p = g.players.find((x) => x.type === 'human' && x.eliminated && g.players.some((q) => q.id !== x.id && g.isTeammate(x.id, q.id) && !q.eliminated));
        return p ? { id: p.id, text: document.querySelector(`.pa[data-player="${p.id}"] .pa-dock`).textContent } : null;
      });
      if (d) {
        mctx.supportChecked = true;
        check(d.text.indexOf('SUPPORT MODE') >= 0, label + `P${d.id + 1} SUPPORT MODE dock: ${d.text}`);
      }
    }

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
          act: (document.querySelector('.pa.is-active .pa-dock .cpu-act span') || {}).textContent,
          thinking: !!document.querySelector('.pa.is-active .cpu-thinking'),
          selectable: document.querySelectorAll('.slot.is-selectable, .hand-card.is-targetable').length
        };
      });
      check(!r.humanActed, label + 'human input ignored during CPU turn');
      check(!!r.act && !r.thinking, label + 'CPU action guide without THINKING: ' + r.act);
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
  // タッグ戦の向き：勝利チームの生存している人間 → 勝利チームの人間 → 1P
  const tagRot = await G(page, () => {
    const gm = S4.App.game;
    if (gm.result.battleType !== 'tag') return null;
    const ws = gm.players.filter((p) => p.teamId === gm.result.winnerTeamId);
    return (ws.filter((p) => p.type === 'human' && !p.eliminated)[0] || ws.filter((p) => p.type === 'human')[0] || gm.players[0]).rotation;
  });
  if (cfg.humans === 1) check(winRot === '0deg', label + 'win overlay 0deg (solo)');
  else if (isTag(cfg)) check(winRot === tagRot + 'deg', label + `tag win overlay faces winning team human (${winRot} vs ${tagRot})`);
  else if (g.types[g.w] === 'cpu') check(winRot === '0deg', label + 'CPU winner → 1P orientation');
  if (isTag(cfg)) {
    const w = await G(page, () => {
      const gm = S4.App.game;
      const res = gm.result;
      return {
        bt: res.battleType, winnerId: res.winnerId, team: res.winnerTeamId, teams: (res.teams || []).map((t) => t.id + ':' + t.won).join(),
        text: (document.querySelector('.win-title') || {}).textContent + '|' + ((document.querySelector('.win-name') || {}).textContent || ''),
        members: (document.querySelector('.win-members') || {}).textContent || '',
        names: gm.players.filter((p) => p.teamId === res.winnerTeamId).map((p) => p.symbol + ' ' + p.name),
        main: document.querySelector('.win-box').dataset.main,
        humanTeamWon: gm.players.some((p) => p.type === 'human' && p.teamId === res.winnerTeamId),
        lostOut: gm.players.filter((p) => p.teamId !== res.winnerTeamId).every((p) => p.eliminated)
      };
    });
    check(w.bt === 'tag' && w.winnerId === null && !!w.team && w.teams.split(',').length === 2, label + `tag result (winnerTeamId ${w.team}, teams ${w.teams})`);
    check(w.lostOut, label + 'losing team fully eliminated');
    check(w.text.indexOf(TEAM_LABEL[w.team] + ' WIN！') >= 0, label + 'win overlay team: ' + w.text);
    check(w.names.every((n) => w.members.indexOf(n) >= 0), label + 'win members: ' + w.members);
    if (cfg.humans === 1) check((w.main === 'teamDefeat') === !w.humanTeamWon, label + `solo tag: DEFEAT iff human team lost (${w.main})`);
  }
  // DOUBLE KNOCKOUT：1ターンで2人を攻撃で脱落させたら表示（スキップした対戦は演出を省略するので対象外）
  if (!skipped) {
    const dko = await G(page, () => {
      const by = {};
      S4.App.game.eliminationOrder.filter((e) => e.cause === 'attack').forEach((e) => { by[e.turn] = (by[e.turn] || 0) + 1; });
      return { happened: Object.keys(by).some((k) => by[k] >= 2), shown: window.__banners.some((b) => b.indexOf('DOUBLE KNOCKOUT') >= 0) };
    });
    check(dko.happened === dko.shown, label + `DOUBLE KNOCKOUT banner iff a turn knocked out 2 (${dko.happened}/${dko.shown})`);
  }
  await page.locator('.win-btn').click();
  await page.waitForSelector('#screen-result.is-active');
  const res = await G(page, () => ({
    rot: document.getElementById('result-inner').dataset.rot,
    rotBtns: document.querySelectorAll('.res-rotate').length,
    badges: document.querySelectorAll('.res-pname .cpu-badge').length,
    rankText: Array.from(document.querySelectorAll('.res-rank')).map((e) => e.textContent),
    rankBadges: document.querySelectorAll('.res-rank .cpu-badge').length,
    rankCut: Array.from(document.querySelectorAll('.rk-name')).filter((e) => e.scrollWidth > e.clientWidth + 1).length,
    skippedNote: !!document.querySelector('.res-skipped'),
    head: document.querySelector('.res-winner').textContent,
    table: (() => {
      const w = document.querySelector('.res-table-wrap');
      const rows = Array.from(document.querySelectorAll('.res-table tbody tr'));
      const rr = rows.find((tr) => tr.children[0].textContent === '結果');
      return { over: w.scrollWidth - w.clientWidth, labels: rows.map((tr) => tr.children[0].textContent), wins: rr ? Array.from(rr.querySelectorAll('td')).every((td) => td.classList.contains('is-win') === (td.textContent === '勝利')) : null };
    })(),
    text: document.getElementById('result-inner').textContent
  }));
  check(res.badges === cfg.n - cfg.humans, label + 'result CPU badges ' + res.badges);
  // 成績表：横スクロールなし・「勝者」の行なし・「勝利」は黄色（2.3.1）
  check(res.table.over <= 0, label + 'result table fits without horizontal scroll ' + res.table.over);
  check(res.table.labels.indexOf('勝者') < 0 && res.table.labels.indexOf('ペア獲得数') >= 0, label + 'result table rows ' + res.table.labels);
  check(res.table.wins === (isTag(cfg) ? true : null), label + 'win cells highlighted');
  // リザルトにはCPUのレベルを表示しない（2.3.1）
  check(!/Lv\./.test(res.text), label + 'result has no CPU level');
  if (cfg.humans === 1) {
    check(res.rot === '0', label + 'result 0deg (solo)');
    check(res.rotBtns === 0, label + 'no rotate buttons (solo)');
  } else if (isTag(cfg)) {
    check(res.rot === String(tagRot), label + `tag result faces winning team human (${res.rot} vs ${tagRot})`);
  } else if (g.types[g.w] === 'cpu') {
    check(res.rot === '0', label + 'result in 1P orientation when CPU wins');
  }
  if (isTag(cfg)) {
    // タッグ戦：個人の順位はなく、チームの勝敗（勝利チームが先）
    const tr = await G(page, () => ({
      ranking: document.querySelectorAll('.res-ranking').length,
      teams: Array.from(document.querySelectorAll('.res-teams .res-team')).map((e) => e.dataset.team + ':' + e.querySelector('.rt-result').textContent),
      team: S4.App.game.result.winnerTeamId
    }));
    const lt = tr.team === 'black' ? 'red' : 'black';
    check(tr.ranking === 0 && tr.teams.join() === `${tr.team}:WIN,${lt}:LOSE`, label + 'result .res-teams ' + tr.teams);
    check(res.head.indexOf(TEAM_LABEL[tr.team]) >= 0, label + 'result winner team ' + res.head);
  } else if (cfg.n > 2) check(res.rankText.length === cfg.n && !res.rankText.some((t) => /探偵|ディテクティブ/.test(t)) && !res.rankBadges && !res.rankCut, label + 'ranking: no CPU badge / title, names not cut ' + res.rankText.join(' | '));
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
      // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
      await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
      // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
      await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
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
        // 最後の人間が脱落したターンの終わりに、まだ決着していなければ観戦の選択が出る
        // （Ver.2.0.0：相手を脱落させてもターンは続くため、同じターンのうちに決着することもある）
        const need = await G(page, () => {
          const g = S4.App.game;
          const ord = g.eliminationOrder;
          const humans = g.players.filter((p) => p.type === 'human').map((p) => p.id);
          const hs = ord.filter((e) => humans.indexOf(e.playerId) >= 0);
          if (hs.length !== humans.length) return false;
          const lastTurn = Math.max.apply(null, hs.map((e) => e.turn));
          const out = ord.filter((e) => e.turn <= lastTurn).map((e) => e.playerId);
          if (g.rule.battleType === 'tag') return !g.rule.teams.some((t) => t.members.every((id) => out.indexOf(id) >= 0));
          return g.players.length - out.length >= 2;
        });
        check(!!r.specResult === need, label + 'spectate choice shown iff all humans out before the game is decided (' + need + ')');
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
      // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
      await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
      // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
      await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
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
  check(specInfo.support, 'tag spectate with SUPPORT MODE exercised');

  // ---- 共通：設定の保存（CPU対戦と「みんなで対戦」が独立）・やり直し後に古い処理が動かない・CPUの速さ ----
  {
    const label = 'storage/restart: ';
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    const page = await ctx.newPage();
    // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
    await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
    // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
    await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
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
    { await page.locator(`.player-row[data-player="2"] .cpu-pick`).click(); await page.locator(`.cpu-pick-item[data-level="5"]`).click(); await page.locator('.cpu-pick-ok').click(); }
    // ポップアップ：アイコンをえらぶと紹介だけが切り替わり、「決定」までは設定に反映しない
    await page.locator('.player-row[data-player="2"] .cpu-pick').click();
    check((await page.locator('.cpu-pick-item').count()) === 6 && (await page.locator('.cpu-pick-detail').count()) === 1, label + 'picker: 6 icons + 1 detail');
    check((await page.locator('.cpu-pick-item.is-selected').getAttribute('data-level')) === '5', label + 'picker: current level selected');
    await page.locator('.cpu-pick-item[data-level="1"]').click();
    check((await page.locator('.cpu-pick-detail').getAttribute('data-level')) === '1' && /ピコ/.test(await page.locator('.cpu-pick-detail').textContent()), label + 'picker: detail switches');
    check(await G(page, () => S4.App.settings.levels[2] === '5' && !document.getElementById('modal').hidden), label + 'picker: not applied before OK');
    await page.locator('.cpu-pick-item[data-level="5"]').click();
    await page.locator('.cpu-pick-ok').click();
    check(await G(page, () => document.getElementById('modal').hidden), label + 'picker: closed by OK');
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
    check(await page.locator('.player-row[data-player="2"] .cpu-pick').evaluate((b) => b.dataset.level === '5'), label + 'CPU level restored');
    await page.locator('#setup-back').click();
    await page.locator('.title-btn[data-menu="versus"]').click();
    check(await page.locator('.seg-count[data-count="3"]').evaluate((b) => b.classList.contains('is-selected')), label + 'versus count restored');
    check((await page.locator('.player-row.is-cpu').count()) === 1, label + 'versus types restored');
    // 観戦モード：1Pを含む全員がCPU。手札選択なしで始まり、操作できるのは MENU だけ
    await page.locator('.player-row[data-player="0"] .type-btn[data-type="cpu"]').click();
    check((await page.locator('.player-row.is-cpu').count()) === 3 && (await page.locator('.name-input').count()) === 0, label + 'watch: all CPU');
    check((await page.locator('.seg-type').count()) === 1 && (await page.locator('.watch-note').count()) === 1, label + 'watch: only 1P toggle + note');
    check((await page.locator('#setup-start').textContent()) === '観戦をはじめる ▶', label + 'watch: start label');
    await page.locator('#setup-start').click();
    await page.waitForSelector('#screen-battle.is-active');
    await page.waitForTimeout(600);
    check(await G(page, () => S4.App.battle.spectating && S4.App.battle.watch && document.getElementById('battle').classList.contains('is-spectating')), label + 'watch: spectating from start');
    check((await page.locator('#battle [data-action="menu"]').count()) === 1, label + 'watch: one MENU');
    const watchBefore = await G(page, () => S4.App.game.publicLog.length);
    await G(page, () => S4.App.battle.pause());
    await page.locator('#battle .hand-card').first().click({ force: true });
    await page.locator('#battle .slot').first().click({ force: true });
    check(await G(page, () => !S4.App.battle._inputOpen()), label + 'watch: no game input');
    await G(page, () => S4.App.battle.resume());
    await page.locator('#battle [data-action="menu"]').click();
    check((await page.locator('#modal .menu-skip').count()) === 1, label + 'watch: menu has skip');
    await page.locator('#modal .menu-skip').click();
    await page.waitForSelector('.win-btn', { state: 'visible', timeout: 60000 });
    check(await G(page, () => S4.App.game.publicLog.length) >= watchBefore, label + 'watch: game progressed');
    await page.locator('.win-btn').click();
    await page.waitForSelector('#screen-result.is-active');
    check((await page.locator('.res-rotate').count()) === 0, label + 'watch: result not rotated');
    await page.locator('#screen-result .btn-ghost', { hasText: '対戦設定に戻る' }).click();
    await page.locator('.player-row[data-player="0"] .type-btn[data-type="human"]').click();
    check(await G(page, () => S4.App.settings.types.slice(0, 3).join()) === 'human,cpu,human', label + 'watch off: types restored');
    const savedW = await G(page, () => JSON.parse(localStorage.getItem('secret4.settings.v1')).lastVersusTypes);
    check(savedW[0] === 'human' && savedW[1] === 'cpu' && savedW[2] === 'human', label + 'watch: not saved as all CPU ' + savedW);
    // 古い保存データ（第2段階）でも読み込める
    await G(page, () => localStorage.setItem('secret4.settings.v1', JSON.stringify({ soundEnabled: true, lastDifficulty: 'basic', lastFirstPlayer: 'random', lastPlayerCount: 4 })));
    await page.reload();
    await page.locator('.title-btn[data-menu="cpu"]').click();
    check(await page.locator('.seg-count[data-count="2"]').evaluate((b) => b.classList.contains('is-selected')), label + 'old save → CPU mode defaults');
    check((await page.locator('.cpu-pick .cpu-pick-lv').allTextContents()).every((t) => t === 'Lv.3'), label + 'default level Lv.3');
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
